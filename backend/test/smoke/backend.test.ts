/**
 * Backend test with a SIMULATED device (test-only infrastructure):
 *   in-process aedes broker + mongodb-memory-server + the real backend + tools/device-sim.
 * Production uses Mosquitto and MongoDB; aedes / mongodb-memory-server are devDependencies only.
 */
import assert from 'node:assert/strict';
import net, { type AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { Aedes } from 'aedes';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mqtt from 'mqtt';
import { createApp, type AquaApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { newSim, PROFILES_PATH, SCHEMAS_DIR, waitFor, type Sim } from '../helpers.js';

const DEV = 'aqua-01';
const HOUR = 3_600_000;
let mongod: MongoMemoryServer;
let broker: Aedes;
let server: net.Server;
let app: AquaApp;
let sim: Sim;

/** Feeds a message straight into the ingestion code (same path as an MQTT message). */
const ingest = (kind: string, msg: unknown, dev = DEV) => app.ingest.handle(`aqua/${dev}/${kind}`, Buffer.from(JSON.stringify(msg)));

async function api(method: 'GET' | 'POST', url: string, body?: object) {
  const res = await app.http.inject({ method, url, payload: body });
  return { status: res.statusCode, body: res.json() as Record<string, any> };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  broker = await Aedes.createBroker();
  server = net.createServer(broker.handle);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cfg = loadConfig({
    deviceIds: [DEV],
    mqtt: { url, clientId: 'aqua-backend-test' },
    mongo: { url: mongod.getUri(), dbName: 'aqua_test', writeConcernW: 1 },
    profilesPath: PROFILES_PATH, schemasDir: SCHEMAS_DIR, offlineAfterSec: 180,
  }, false);
  app = createApp(cfg, { logLevel: 'silent', noListen: true });
  await app.start();
  sim = await newSim({ url, connect: mqtt.connect, profileId: 'aquarium' });
  await sim.start();
});

after(async () => {
  await sim?.stop().catch(() => undefined);
  await app?.stop();
  await new Promise<void>((r) => broker.close(() => r()));
  server?.close();
  await mongod?.stop();
});

test('telemetry over MQTT is stored as received; status makes the device online', async () => {
  const sent = await sim.tick();
  const latest = await waitFor(async () => (await api('GET', '/api/latest')).body.reading, 5000, 'latest');
  assert.deepEqual(latest, sent);
  const st = await waitFor(async () => { const s = await api('GET', '/api/status'); return s.body.online ? s : null; }, 5000, 'online');
  assert.equal(st.body.status.profileId, 'aquarium');
  assert.ok(st.body.lastSeenAt);
});

test('telemetry is deduplicated by (deviceId, time)', async () => {
  const msg = sim.reading(Date.now() - 2 * HOUR);
  assert.equal(await ingest('telemetry', msg), 'stored');
  assert.equal(await ingest('telemetry', msg), 'duplicate'); // re-sent from the SD outbox
  assert.equal(await ingest('telemetry', { ...msg, qualityIndex: 1 }), 'duplicate'); // first copy kept
  assert.equal(await app.db.telemetry.countDocuments({ deviceId: DEV, time: new Date(msg.time) }), 1);
});

test('invalid messages are dropped', async () => {
  const msg = sim.reading(Date.now() - 3 * HOUR);
  assert.equal(await app.ingest.handle(`aqua/${DEV}/telemetry`, Buffer.from('{not json')), 'invalid');
  assert.equal(await ingest('telemetry', { ...msg, severity: 'bad' }), 'invalid');
  assert.equal(await ingest('telemetry', { ...msg, deviceId: 'aqua-02' }), 'invalid'); // topic / body mismatch
  assert.equal(await ingest('telemetry', { ...msg, deviceId: 'aqua-99' }, 'aqua-99'), 'ignored'); // unknown device
  const f = sim.forecast();
  f.sensors.ph.values.pop();
  assert.equal(await ingest('forecast', f), 'invalid');
  assert.equal(await app.db.telemetry.countDocuments({ time: new Date(msg.time) }), 0);
});

test('history returns raw points and averages', async () => {
  const t0 = Math.floor(Date.now() / HOUR) * HOUR - 5 * HOUR;
  for (const [i, ph] of [[0, 7.0], [10, 7.2], [70, 8.0]] as const) {
    const m = sim.reading(t0 + i * 60_000);
    m.values.ph = ph;
    await ingest('telemetry', m);
  }
  const from = new Date(t0).toISOString();
  const to = new Date(t0 + 2 * HOUR).toISOString();
  const raw = await api('GET', `/api/history?from=${from}&to=${to}&interval=raw`);
  assert.equal(raw.body.interval, 'raw');
  assert.deepEqual(raw.body.points.map((p: any) => p.ph), [7.0, 7.2, 8.0]);
  assert.deepEqual(Object.keys(raw.body.points[0]).sort(), ['ph', 'qualityIndex', 'tds', 'temperature', 'time', 'turbidity']);
  const hourly = await api('GET', `/api/history?from=${from}&to=${to}&interval=1h`);
  assert.equal(hourly.body.points.length, 2);
  assert.equal(hourly.body.points[0].time, from);
  assert.ok(Math.abs(hourly.body.points[0].ph - 7.1) < 1e-9);
  assert.equal((await api('GET', `/api/history?interval=5m`)).status, 400);
  assert.equal((await api('GET', `/api/history?from=${to}&to=${from}`)).status, 400);
});

test('forecast: only the latest is kept, older ones are rejected, re-delivery is idempotent', async () => {
  const now = Date.now();
  const f1 = sim.forecast({ createdAt: now - HOUR });
  const f2 = sim.forecast({ createdAt: now });
  assert.equal(await ingest('forecast', f1), 'stored');
  assert.equal(await ingest('forecast', f2), 'stored');
  assert.equal(await ingest('forecast', f1), 'not_newer'); // delayed older forecast
  assert.equal(await ingest('forecast', f2), 'not_newer'); // identical re-delivery changes nothing
  // same originTime, created earlier (e.g. a re-computation) -> rejected as well
  const sameHourEarlier = { ...f2, createdAt: new Date(Math.floor(now / HOUR) * HOUR).toISOString() };
  if (sameHourEarlier.createdAt !== f2.createdAt) assert.equal(await ingest('forecast', sameHourEarlier), 'not_newer');
  assert.equal(await app.db.forecasts.countDocuments(), 1);
  assert.deepEqual((await api('GET', '/api/forecast')).body.forecast, f2);
});

test('POST routes need no token but still validate the body', async () => {
  assert.equal((await api('POST', '/api/profile', { profileId: 'drinking' })).status, 400);
  assert.equal((await api('POST', '/api/water-replaced', {})).status, 400); // explicit confirmation still required
  assert.equal((await api('GET', '/api/latest?deviceId=aqua-99')).status, 404);
});

test('profile change: command sent, old forecast deleted, forecasts for the old profile ignored', async () => {
  const old = sim.forecast({ createdAt: Date.now() }); // still for "aquarium"
  const r = await api('POST', '/api/profile', { profileId: 'aquaculture' });
  assert.equal(r.status, 202);
  await waitFor(() => sim.commands.some((c: any) => c.command === 'set_profile' && c.profileId === 'aquaculture'), 5000, 'command');
  // the device confirms with a status and publishes a forecast for the new profile
  await waitFor(async () => (await api('GET', '/api/status')).body.status.profileId === 'aquaculture', 5000, 'status');
  const fc = await waitFor(async () => (await api('GET', '/api/forecast')).body.forecast, 5000, 'new forecast');
  assert.equal(fc.profileId, 'aquaculture');
  assert.equal(await ingest('forecast', old), 'ignored'); // delayed forecast of the previous profile
  const createdBefore = { ...sim.forecast({ createdAt: Date.now() - HOUR }) };
  assert.equal(await ingest('forecast', createdBefore), 'ignored'); // right profile, but created before the change
});

test('water replaced: data deleted, delayed telemetry and forecasts of the old water ignored', async () => {
  const before = sim.reading(Date.now() - 10 * 60_000);
  await ingest('telemetry', before);
  const oldForecast = sim.forecast({ createdAt: Date.now() - 60_000 });
  const r = await api('POST', '/api/water-replaced', { confirm: 'WATER_REPLACED' });
  assert.equal(r.status, 202);
  assert.equal(await app.db.telemetry.countDocuments({ deviceId: DEV }), 0);
  await waitFor(() => sim.commands.some((c: any) => c.command === 'water_replaced'), 5000, 'command');

  assert.equal(await ingest('telemetry', sim.reading(Date.now() - 5 * 60_000)), 'ignored'); // delayed outbox reading
  assert.equal(await ingest('forecast', oldForecast), 'ignored');
  assert.equal((await api('GET', '/api/latest')).body.reading, null);

  // the device answers with an "unavailable" forecast for the new water; new readings are stored
  const fc = await waitFor(async () => (await api('GET', '/api/forecast')).body.forecast, 5000, 'new forecast');
  assert.equal(fc.available, false);
  assert.equal(fc.reason, 'not_enough_history');
  await new Promise((res) => setTimeout(res, 1000)); // next whole second after the reset
  const fresh = await sim.tick();
  await waitFor(async () => (await api('GET', '/api/latest')).body.reading?.time === fresh.time, 5000, 'fresh reading');
});

test('connection loss: the last will marks the device offline, last status details are kept', async () => {
  await sim.crash();
  const st = await waitFor(async () => { const s = await api('GET', '/api/status'); return s.body.online === false ? s : null; }, 5000, 'offline');
  assert.equal(st.body.status.online, false);
  assert.equal(st.body.status.firmware, 'sim-2.0.0');
});

test('impossible dates are refused; a retained replay does not make the device "seen just now"', async () => {
  const bad = { ...sim.reading(Date.now()), time: '2026-13-01T00:00:00Z' }; // matches the pattern, not a date
  assert.equal(await ingest('telemetry', bad), 'invalid');
  assert.equal((await api('GET', '/api/history?from=2026-02-30T00:00:00Z')).status, 400);
  // the broker replays the retained status when the backend (re)connects: old news, not a sign of life
  const before = (await app.db.devices.findOne({ _id: DEV }))?.lastSeenAt;
  await app.ingest.handle(`aqua/${DEV}/status`, Buffer.from(JSON.stringify({ deviceId: DEV, online: false })), true);
  assert.deepEqual((await app.db.devices.findOne({ _id: DEV }))?.lastSeenAt, before);
});

test('health and profiles', async () => {
  const h = await api('GET', '/api/health');
  assert.deepEqual(h.body, { ok: true, mqtt: true, mongo: true });
  const p = await api('GET', '/api/profiles');
  assert.equal(p.body.profiles.length, 4);
  assert.equal(p.body.profiles[0].label, 'Natural Freshwater');
});
