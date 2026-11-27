/**
 * End-to-end smoke test (SIMULATED device, test-only infrastructure):
 *   in-process aedes broker + mongodb-memory-server + the real backend + tools/device-sim.
 * Production uses Mosquitto and MongoDB; aedes/mongodb-memory-server are devDependencies only.
 */
import assert from 'node:assert/strict';
import net, { type AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { Aedes } from 'aedes';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mqtt, { type MqttClient } from 'mqtt';
import { createApp, type AquaApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { loadSimClass, PROFILES_PATH, SCHEMAS_DIR, waitFor, type Sim } from '../helpers.js';

const DEV = 'aqua-01';
const TOKEN = 'test-admin-token';
let mongod: MongoMemoryServer;
let broker: Aedes;
let server: net.Server;
let url: string;
let app: AquaApp;
let sim: Sim;
let cfg: ReturnType<typeof loadConfig>;
let browser: MqttClient;
let backendSide: MqttClient;
const live: Record<string, { topic: string; msg: Record<string, unknown> }[]> = {};

const lastLive = (k: string) => live[k]?.[live[k]!.length - 1]?.msg;
const resultsFor = (id: string) => sim.ackLog.flatMap((a: { results: { id: string }[] }) => a.results).filter((r: { id: string }) => r.id === id);

async function inject(method: 'GET' | 'POST', path: string, body?: unknown, token?: string) {
  const res = await app.http.inject({ method, url: path, payload: body as object | undefined, headers: token ? { 'x-aqua-admin-token': token } : {} });
  return { status: res.statusCode, body: res.json() as Record<string, any> };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  broker = await Aedes.createBroker();
  server = net.createServer(broker.handle);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;

  cfg = loadConfig({
    deviceIds: [DEV],
    mqtt: { url, clientId: 'aqua-backend-test', maxPayloadBytes: 16384 },
    mongo: { url: mongod.getUri(), dbName: 'aqua_test', writeConcernW: 1 },
    adminToken: TOKEN, profilesPath: PROFILES_PATH, schemasDir: SCHEMAS_DIR,
    commandRetrySec: 1, offlineAfterSec: 60,
  }, false);
  app = createApp(cfg, { strictOutbound: true, logLevel: 'warn', noListen: true });
  await app.start();

  browser = await mqtt.connectAsync(url, { clientId: 'browser-test' });
  browser.on('message', (topic, buf) => {
    if (buf.length === 0) return;
    const k = topic.split('/').pop()!;
    (live[k] ??= []).push({ topic, msg: JSON.parse(buf.toString()) });
  });
  await browser.subscribeAsync(`aqua/${DEV}/live/#`, { qos: 1 });
  backendSide = await mqtt.connectAsync(url, { clientId: 'test-injector' });

  const SimDevice = await loadSimClass();
  sim = new SimDevice({ deviceId: DEV, url, connect: mqtt.connect, profileId: 'aquarium', seqStart: 100 });
  await sim.start();
});

after(async () => {
  await sim?.stop({ graceful: false }).catch(() => undefined);
  await browser?.endAsync(true);
  await backendSide?.endAsync(true);
  await app?.stop();
  await new Promise<void>((r) => broker.close(() => r()));
  server?.close();
  await mongod?.stop();
});

test('live telemetry is durably persisted, ACKed and published as live state', async () => {
  const recs = [await sim.tick(), await sim.tick(), await sim.tick()];
  await waitFor(() => recs.every((r: { recordId: string }) => sim.acked.has(r.recordId)), 10_000, 'acks');
  for (const r of recs) assert.equal(resultsFor(r.recordId)[0].outcome, 'persisted');
  const latest = await inject('GET', '/api/latest');
  assert.equal(latest.body.record.seq, recs[2].seq);
  assert.equal(latest.body.simulated, true);
  await waitFor(() => (lastLive('telemetry')?.record as { seq?: number } | null)?.seq === recs[2].seq, 5000, 'live telemetry');
  const status = await inject('GET', '/api/status');
  assert.equal(status.body.online, true);
  assert.equal(status.body.activeProfile.profileId, 'aquarium');
});

test('duplicate delivery is idempotent; conflicting re-delivery is flagged and rejected', async () => {
  const rec = await sim.tick();
  await waitFor(() => sim.acked.has(rec.recordId), 5000, 'ack');
  await sim.pub('telemetry', sim.envelope('telemetry', rec));
  await waitFor(() => resultsFor(rec.recordId).length >= 2, 5000, 'dup ack');
  assert.equal(resultsFor(rec.recordId)[1].outcome, 'duplicate');
  const altered = structuredClone(rec);
  altered.measurements.ph.value = 9.9;
  await sim.pub('telemetry', sim.envelope('telemetry', altered));
  await waitFor(() => resultsFor(rec.recordId).length >= 3, 5000, 'conflict ack');
  const r3 = resultsFor(rec.recordId)[2];
  assert.equal(r3.outcome, 'rejected');
  assert.equal(r3.reason, 'conflicting_duplicate');
  const stored = await app.db.c.telemetry.findOne({ deviceId: DEV, recordId: rec.recordId });
  assert.equal((stored as any).data.measurements.ph.value, rec.measurements.ph.value); // original kept
  assert.equal((stored as any).conflict.count, 1);
});

test('schema-invalid record is rejected explicitly (device keeps it recoverable)', async () => {
  const rec = sim.makeRecord();
  rec.measurements.ph.unit = 'mV';
  await sim.pub('telemetry', sim.envelope('telemetry', rec));
  await waitFor(() => resultsFor(rec.recordId).length >= 1, 5000, 'reject ack');
  assert.equal(resultsFor(rec.recordId)[0].outcome, 'rejected');
  assert.match(resultsFor(rec.recordId)[0].reason, /^schema/);
  assert.equal(await app.db.c.telemetry.countDocuments({ recordId: rec.recordId }), 0);
});

test('offline backfill: older records never overwrite fresher live state', async () => {
  sim.offline = true;
  const older = await sim.tick(); // stored locally only
  sim.offline = false;
  const newer = await sim.tick();
  await waitFor(() => sim.acked.has(newer.recordId), 5000, 'newer ack');
  const n = await sim.backfill(0);
  assert.ok(n >= 1);
  await waitFor(() => sim.acked.has(older.recordId), 5000, 'backfill ack');
  const dev = await app.db.c.devices.findOne({ _id: DEV });
  assert.equal(dev!.liveKey!.seq, newer.seq);
  assert.equal((lastLive('telemetry')?.record as { seq: number }).seq, newer.seq);
});

test('summaries: unsynchronised coverage stored; ACK-loss overlap is reconciled without double counting', async () => {
  sim.offline = true;
  for (let i = 0; i < 4; i++) await sim.tick();
  const s = sim.compactPending();
  sim.offline = false;
  await sim.backfill(0);
  await waitFor(() => sim.acked.has(s.summaryId), 5000, 'summary ack');
  assert.equal(resultsFor(s.summaryId)[0].outcome, 'persisted');

  // ACK-loss: raw records were persisted, device compacted them anyway and uploads a summary.
  const persisted = [await sim.tick(), await sim.tick()];
  await waitFor(() => persisted.every((r: { recordId: string }) => sim.acked.has(r.recordId)), 5000, 'raw acks');
  for (const r of persisted) sim.pending.set(r.recordId, r);
  const s2 = sim.compactPending(persisted.map((r: { recordId: string }) => r.recordId));
  await sim.backfill(0);
  await waitFor(() => sim.acked.has(s2.summaryId), 5000, 'summary2 ack');
  const doc = await app.db.c.telemetry.findOne({ deviceId: DEV, summaryId: s2.summaryId });
  assert.equal((doc as any).coveredByRaw, true);

  const from = new Date(Date.now() - 3600_000).toISOString();
  const to = new Date(Date.now() + 120_000).toISOString();
  const h = await inject('GET', `/api/history?resolution=raw&from=${from}&to=${to}`);
  assert.equal(h.status, 200);
  assert.equal(h.body.skippedSummaries, 1);
  assert.ok(h.body.points.some((p: { summaryId?: string }) => p.summaryId === s.summaryId));
  assert.ok(!h.body.points.some((p: { summaryId?: string }) => p.summaryId === s2.summaryId));
  const agg = await inject('GET', `/api/history?resolution=15m&from=${from}&to=${to}`);
  assert.equal(agg.status, 200);
  const total = agg.body.points.reduce((a: number, p: { count: number }) => a + p.count, 0);
  const rawCount = await app.db.c.telemetry.countDocuments({ deviceId: DEV, kind: 'raw', generation: 1 });
  assert.equal(total, rawCount + s.recordCount); // covered summary not double counted
});

test('forecast: latest-only per session, obsolete and conflicting snapshots handled', async () => {
  const f1 = await sim.forecastCycle(true);
  await waitFor(() => sim.forecastSynced, 5000, 'f1 ack');
  const f2 = await sim.forecastCycle(true);
  await waitFor(() => sim.forecastSynced, 5000, 'f2 ack');
  // delayed older snapshot must not replace the newer one
  await sim.pub('forecast', sim.envelope('forecast', f1));
  await waitFor(() => resultsFor(f1.forecastId).length >= 2, 5000, 'obsolete ack');
  assert.equal(resultsFor(f1.forecastId)[1].outcome, 'obsolete');
  const conflicting = structuredClone(f2);
  conflicting.checkpoints[0].values.ph = 4.2;
  await sim.pub('forecast', sim.envelope('forecast', conflicting));
  await waitFor(() => resultsFor(f2.forecastId).length >= 2, 5000, 'conflict ack');
  assert.equal(resultsFor(f2.forecastId)[1].outcome, 'rejected');
  assert.equal(await app.db.c.forecasts.countDocuments({ deviceId: DEV }), 1);
  const fc = await inject('GET', '/api/forecast');
  assert.equal(fc.body.forecast.forecastSeq, f2.forecastSeq);
  assert.equal(fc.body.stale, false);
  assert.equal((lastLive('forecast')?.forecast as { forecastSeq: number }).forecastSeq, f2.forecastSeq);
});

test('configuration: token required, pending until device ACK, new session afterwards', async () => {
  assert.equal((await inject('POST', '/api/config', { profileId: 'aquaculture' })).status, 401);
  assert.equal((await inject('POST', '/api/config', { profileId: 'aquaculture' }, 'wrong')).status, 401);
  assert.equal((await inject('POST', '/api/config', { profileId: 'drinking' }, TOKEN)).status, 400);
  const before = await inject('GET', '/api/status');
  const r = await inject('POST', '/api/config', { profileId: 'aquaculture' }, TOKEN);
  assert.equal(r.status, 202);
  assert.equal(r.body.state, 'pending');
  const st = await waitFor(async () => {
    const s = await inject('GET', '/api/status');
    return s.body.pendingConfig === null && s.body.activeProfile.profileId === 'aquaculture' ? s : null;
  }, 5000, 'config applied');
  assert.ok(st.body.activeProfile.sessionId > before.body.activeProfile.sessionId);
  // forecast of the previous session is no longer presented as current
  const fc = await inject('GET', '/api/forecast');
  assert.equal(fc.body.forecast, null);
});

test('water replacement reset: coordinated deletion, new generation survives, late old messages rejected', async () => {
  const oldGenRecord = await sim.tick();
  await waitFor(() => sim.acked.has(oldGenRecord.recordId), 5000, 'pre-reset ack');
  await sim.forecastCycle(true);
  await waitFor(() => sim.forecastSynced, 5000, 'pre-reset forecast');
  assert.equal((await inject('POST', '/api/reset', {}, TOKEN)).status, 400);
  assert.equal((await inject('POST', '/api/reset', { confirm: 'WATER_REPLACED' })).status, 401);

  const r = await inject('POST', '/api/reset', { confirm: 'WATER_REPLACED' }, TOKEN);
  assert.equal(r.status, 202);
  const resetId = r.body.resetId;
  const done = await waitFor(async () => {
    const s = await inject('GET', '/api/status');
    return s.body.reset?.state === 'applied' ? s : null;
  }, 10_000, 'reset applied');
  assert.equal(done.body.generation, 2);
  assert.equal(await app.db.c.telemetry.countDocuments({ deviceId: DEV, generation: { $lt: 2 } }), 0);
  assert.equal(await app.db.c.forecasts.countDocuments({ deviceId: DEV, generation: { $lt: 2 } }), 0);
  assert.equal(lastLive('reset')?.state, 'applied');

  // new-generation data
  const fresh = await sim.tick();
  await waitFor(() => sim.acked.has(fresh.recordId), 5000, 'new gen ack');
  assert.equal(fresh.generation, 2);

  // duplicate reset command for the same resetId must not erase new data
  await backendSide.publishAsync(`aqua/${DEV}/reset`, JSON.stringify({ v: 1, kind: 'reset', deviceId: DEV, resetId, expectedGeneration: 1 }), { qos: 1 });
  await new Promise((res) => setTimeout(res, 500));
  assert.equal(await app.db.c.telemetry.countDocuments({ deviceId: DEV, recordId: fresh.recordId }), 1);
  assert.equal((await app.db.c.resets.findOne({ _id: resetId }))!.state, 'applied');

  // a late message from the deleted generation is obsolete and not resurrected
  const late = structuredClone(oldGenRecord);
  late.seq = oldGenRecord.seq + 100000;
  late.recordId = `${DEV}:${late.seq}`;
  const env = sim.envelope('telemetry', late);
  env.generation = 1;
  env.sessionId = late.sessionId;
  await sim.pub('telemetry', env);
  await waitFor(() => resultsFor(late.recordId).length >= 1, 5000, 'late ack');
  assert.equal(resultsFor(late.recordId)[0].outcome, 'obsolete');
  assert.equal(await app.db.c.telemetry.countDocuments({ deviceId: DEV, generation: 1 }), 0);

  // history only shows the new generation; a second reset request creates a new id (previous completed)
  const h = await inject('GET', '/api/history?resolution=raw');
  assert.ok(h.body.points.every((p: { recordId?: string }) => p.recordId !== oldGenRecord.recordId));
});

test('connection loss: LWT marks the device offline', async () => {
  await sim.crash();
  await waitFor(async () => (await inject('GET', '/api/status')).body.online === false, 5000, 'offline');
  assert.equal(lastLive('status')?.online, false);
});

test('offline reset stays pending across a backend restart and is retried with the same resetId on reconnect', async () => {
  const st = await inject('GET', '/api/status');
  assert.equal(st.body.online, false);
  const r = await inject('POST', '/api/reset', { confirm: 'WATER_REPLACED' }, TOKEN);
  assert.equal(r.status, 202);
  const resetId = r.body.resetId;
  // a second request while pending returns the same reset instead of issuing a new one
  const again = await inject('POST', '/api/reset', { confirm: 'WATER_REPLACED' }, TOKEN);
  assert.equal(again.body.resetId, resetId);
  assert.equal(again.body.existing, true);
  assert.equal((await inject('GET', '/api/status')).body.reset.state, 'pending'); // not falsely reported as deleted

  // backend restart while the reset is pending
  await app.stop();
  app = createApp(cfg, { strictOutbound: true, logLevel: 'warn', noListen: true });
  await app.start();

  const SimDevice = await loadSimClass();
  sim = new SimDevice({ deviceId: DEV, url, connect: mqtt.connect, profileId: st.body.activeProfile.profileId,
    generation: st.body.activeProfile.generation, sessionId: st.body.activeProfile.sessionId, seqStart: 10_000 });
  await sim.start();
  await waitFor(async () => (await inject('GET', '/api/status')).body.reset?.state === 'applied', 10_000, 'reset applied after reconnect');
  assert.ok(sim.appliedResets.has(resetId));
  assert.equal(sim.generation, 3);
  assert.equal(await app.db.c.telemetry.countDocuments({ deviceId: DEV, generation: { $lt: 3 } }), 0);
});

test('health and profiles endpoints', async () => {
  const h = await inject('GET', '/api/health');
  assert.equal(h.body.mongo, true);
  assert.equal(h.body.mqtt, true);
  const p = await inject('GET', '/api/profiles');
  assert.equal(p.body.profiles.length, 4);
});
