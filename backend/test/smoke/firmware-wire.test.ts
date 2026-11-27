/**
 * Firmware wire conformance through the REAL backend ingestion path (test-only infrastructure):
 * the JSON files are produced by the ESP32 firmware's own encoder (firmware/AQuaQuality/wire_json.cpp
 * compiled on the host by tests/host/run.sh, SIMULATED inputs). They are published to an in-process
 * aedes broker and must be durably persisted and ACKed by the backend.
 * Skipped when build/host/wire does not exist (run `bash tests/host/run.sh` first).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import net, { type AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { Aedes } from 'aedes';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mqtt, { type MqttClient } from 'mqtt';
import { createApp, type AquaApp } from '../../src/app.js';
import { loadConfig, PACKAGE_ROOT } from '../../src/config.js';
import { PROFILES_PATH, SCHEMAS_DIR, waitFor } from '../helpers.js';

const WIRE = path.resolve(PACKAGE_ROOT, '..', 'build', 'host', 'wire');
const DEV = 'aqua-01';
const skip = !existsSync(path.join(WIRE, 'telemetry_normal.json'));

let mongod: MongoMemoryServer;
let broker: Aedes;
let server: net.Server;
let app: AquaApp;
let device: MqttClient;
const acks: { ackFor: string; results: { id: string; outcome: string; reason: string | null }[] }[] = [];

const load = (n: string) => readFileSync(path.join(WIRE, `${n}.json`), 'utf8');

before(async () => {
  if (skip) return;
  mongod = await MongoMemoryServer.create();
  broker = await Aedes.createBroker();
  server = net.createServer(broker.handle);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `mqtt://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cfg = loadConfig({
    deviceIds: [DEV],
    mqtt: { url, clientId: 'aqua-backend-fw-test', maxPayloadBytes: 32768 },
    mongo: { url: mongod.getUri(), dbName: 'aqua_fw', writeConcernW: 1 },
    adminToken: 'x', profilesPath: PROFILES_PATH, schemasDir: SCHEMAS_DIR, commandRetrySec: 30, offlineAfterSec: 60,
  }, false);
  app = createApp(cfg, { strictOutbound: true, logLevel: 'warn', noListen: true });
  await app.start();
  device = await mqtt.connectAsync(url, { clientId: 'fw-wire-device' });
  device.on('message', (_t, buf) => acks.push(JSON.parse(buf.toString())));
  await device.subscribeAsync(`aqua/${DEV}/ack`, { qos: 1 });
});

after(async () => {
  if (skip) return;
  await device?.endAsync(true);
  await app?.stop();
  await new Promise<void>((r) => broker.close(() => r()));
  server?.close();
  await mongod?.stop();
});

const outcomeOf = (id: string) => acks.flatMap((a) => a.results).filter((r) => r.id === id).at(-1);

test('firmware-encoded telemetry, sync batch and forecasts are persisted and ACKed', { skip }, async () => {
  // The firmware sample uses generation 2; establish it the way a device would after a reset.
  await device.publishAsync(`aqua/${DEV}/status`, load('status'), { qos: 1, retain: true });
  for (const n of ['telemetry_normal', 'telemetry_faults', 'telemetry_critical']) {
    await device.publishAsync(`aqua/${DEV}/telemetry`, load(n), { qos: 1 });
  }
  await device.publishAsync(`aqua/${DEV}/sync`, load('sync'), { qos: 1 });
  await device.publishAsync(`aqua/${DEV}/forecast`, load('forecast_7d'), { qos: 1 });

  await waitFor(() => outcomeOf('aqua-01:1003') && outcomeOf('aqua-01:S18') && acks.some((a) => a.ackFor === 'forecast'), 15_000, 'acks');
  for (const id of ['aqua-01:1001', 'aqua-01:1002', 'aqua-01:1003']) {
    const o = outcomeOf(id);
    assert.ok(o && ['persisted', 'duplicate'].includes(o.outcome), `${id}: ${JSON.stringify(o)}`);
  }
  for (const id of ['aqua-01:S17', 'aqua-01:S18']) {
    const o = outcomeOf(id);
    assert.ok(o && ['persisted', 'duplicate'].includes(o.outcome), `${id}: ${JSON.stringify(o)}`);
  }
  const fc = acks.filter((a) => a.ackFor === 'forecast').flatMap((a) => a.results)[0];
  assert.equal(fc?.outcome, 'persisted', JSON.stringify(fc));

  // Larger snapshot (owner-approved extended tier) replaces the latest forecast of the session.
  await device.publishAsync(`aqua/${DEV}/forecast`, load('forecast_15d_approved'), { qos: 1 });
  await waitFor(() => acks.filter((a) => a.ackFor === 'forecast').length >= 2, 10_000, 'second forecast ack');
  const res = await app.http.inject({ method: 'GET', url: '/api/latest' });
  assert.equal(res.statusCode, 200);
  const hist = await app.http.inject({ method: 'GET', url: '/api/history?resolution=raw' });
  assert.equal(hist.statusCode, 200);
});
