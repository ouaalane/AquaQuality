import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ContractValidator } from '../../src/validation.js';
import { offlineSim, SCHEMAS_DIR } from '../helpers.js';

const v = new ContractValidator(SCHEMAS_DIR);

test('all contract schemas compile', () => {
  for (const name of ['telemetry', 'sync', 'summary', 'forecast', 'status', 'config_ack', 'reset_ack', 'ack', 'config', 'reset',
    'live_telemetry', 'live_forecast', 'live_status', 'live_reset', 'rest_config_request', 'rest_reset_request', 'rest_history_query']) {
    assert.ok(v.has(name), name);
  }
});

test('simulated telemetry envelope conforms to the contract', async () => {
  const sim = await offlineSim();
  const env = sim.envelope('telemetry', sim.makeRecord());
  const r = v.validate('telemetry', env);
  assert.equal(r.ok, true, r.errors ?? '');
});

test('telemetry with raw voltage placed in value / bad unit / wrong version is rejected', async () => {
  const sim = await offlineSim();
  const rec = sim.makeRecord();
  rec.measurements.ph.value = 1520; // a millivolt number is not a pH
  assert.equal(v.validate('telemetry', sim.envelope('telemetry', rec)).ok, false);

  const rec2 = sim.makeRecord();
  rec2.measurements.tds.unit = 'mV';
  assert.equal(v.validate('telemetry', sim.envelope('telemetry', rec2)).ok, false);

  const env = sim.envelope('telemetry', sim.makeRecord());
  env.v = 2;
  assert.equal(v.validate('telemetry', env).ok, false);
});

test('null physical values with a status are accepted (no fabricated values)', async () => {
  const sim = await offlineSim();
  const rec = sim.makeRecord();
  rec.measurements.ph = { value: null, unit: 'pH', status: 'unconfigured', rawMv: null };
  rec.assessment = { qualityIndex: null, severity: 'unknown', fisStatus: 'incomplete_input', rules: [], diagnostics: [
    { code: 'SENSOR_UNCONFIGURED', parameter: 'ph', value: null, unit: 'pH', severity: 'fault', boundary: null, message: 'pH conditioning board not confirmed' },
  ] };
  const r = v.validate('telemetry', sim.envelope('telemetry', rec));
  assert.equal(r.ok, true, r.errors ?? '');
});

test('unknown-time record shape accepted', async () => {
  const sim = await offlineSim();
  const rec = sim.makeRecord();
  rec.time = null;
  rec.timeUnknown = true;
  assert.equal(v.validate('telemetry', sim.envelope('telemetry', rec)).ok, true);
});

test('LWT marker and full status both validate; forecast snapshots validate', async () => {
  const sim = await offlineSim();
  assert.equal(v.validate('status', { v: 1, kind: 'status', deviceId: 'aqua-01', online: false, lwt: true }).ok, true);
  sim.offline = true;
  const f = await sim.forecastCycle(true);
  const r = v.validate('forecast', sim.envelope('forecast', f));
  assert.equal(r.ok, true, r.errors ?? '');
  const u = await sim.forecastCycle(false);
  assert.equal(v.validate('forecast', sim.envelope('forecast', u)).ok, true);
});

test('sync batch above 10 items is rejected by schema', async () => {
  const sim = await offlineSim();
  const records = Array.from({ length: 11 }, () => sim.makeRecord());
  assert.equal(v.validate('sync', sim.envelope('sync', { batchId: 'b1', records, summaries: [] })).ok, false);
});

test('REST bodies: reset requires explicit confirmation; config validates profile and approval tiers', () => {
  assert.equal(v.validate('rest_reset_request', {}).ok, false);
  assert.equal(v.validate('rest_reset_request', { confirm: 'yes' }).ok, false);
  assert.equal(v.validate('rest_reset_request', { confirm: 'WATER_REPLACED' }).ok, true);
  assert.equal(v.validate('rest_config_request', { profileId: 'aquarium' }).ok, true);
  assert.equal(v.validate('rest_config_request', { profileId: 'drinking' }).ok, false);
  assert.equal(v.validate('rest_config_request', { approvedHorizonDays: 8 }).ok, false);
  assert.equal(v.validate('rest_config_request', { approvedHorizonDays: 10 }).ok, true);
  assert.equal(v.validate('rest_config_request', {}).ok, false);
});
