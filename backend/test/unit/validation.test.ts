import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastProblem, Validator } from '../../src/validation.js';
import { newSim, SCHEMAS_DIR } from '../helpers.js';

const v = new Validator(SCHEMAS_DIR);

/** Example messages copied from contracts/README.md. */
const CONTRACT_TELEMETRY = {
  deviceId: 'aqua-01', simulated: false, time: '2026-11-27T10:15:00Z', profileId: 'aquarium',
  values: { ph: 7.12, temperature: 25.4, tds: null, turbidity: 3.1 },
  sensorStatus: { ph: 'ok', temperature: 'ok', tds: 'error', turbidity: 'ok' },
  waterLevel: { state: 'normal', rawMv: 1710 }, qualityIndex: 82.4, severity: 'normal', alarm: false,
  diagnostics: [{ parameter: 'tds', problem: 'sensor_error', severity: 'fault', value: null, limit: null }],
};
const CONTRACT_FORECAST = {
  deviceId: 'aqua-01', simulated: false, createdAt: '2026-11-27T10:00:04Z', profileId: 'normal_water',
  environment: 'natural_freshwater', available: true, reason: null, historyHours: 80,
  originTime: '2026-11-27T10:00:00Z', stepHours: 1, horizonHours: 3,
  sensors: {
    ph: { status: 'available', reason: null, model: 'natural_freshwater/ph@1', values: [7.81, 7.82, 7.82] },
    temperature: { status: 'experimental', reason: null, model: 'natural_freshwater/temperature@1', values: [14.2, 14.0, 13.9] },
    tds: { status: 'unavailable', reason: 'not_enough_history', model: null, values: [] },
    turbidity: { status: 'experimental', reason: 'out_of_training_range', model: 'natural_freshwater/turbidity@1', values: [3, 3, 3] },
    waterLevel: { status: 'unavailable', reason: 'no_model', model: null, values: [] },
  },
  urgent: { hoursAhead: 2, time: '2026-11-27T12:00:00Z', parameter: 'ph', problem: 'too_high', severity: 'warning', value: 8.53, limit: 8.5 },
};
const STATUS = {
  deviceId: 'aqua-01', simulated: false, online: true, firmware: '2.0.0', profileId: 'aquarium', alarm: false,
  timeSynced: true, wifiRssi: -61, uptimeSec: 3600, sd: { mounted: true, usedPercent: 12.5, outboxPending: false },
};
const clone = <T>(x: T): T => structuredClone(x);

test('contract examples are valid', () => {
  assert.equal(v.check('telemetry', CONTRACT_TELEMETRY), null);
  assert.equal(v.check('forecast', CONTRACT_FORECAST), null);
  assert.equal(forecastProblem(CONTRACT_FORECAST), null);
  assert.equal(v.check('status', STATUS), null);
  assert.equal(v.check('status', { deviceId: 'aqua-01', online: false }), null); // last will
  assert.equal(v.check('command', { command: 'set_profile', profileId: 'aquaculture' }), null);
  assert.equal(v.check('command', { command: 'water_replaced' }), null);
});

test('simulated messages are valid', async () => {
  const sim = await newSim();
  assert.equal(v.check('telemetry', sim.reading()), null);
  for (const f of [sim.forecast(), sim.forecast({ available: false })]) {
    assert.equal(v.check('forecast', f), null);
    assert.equal(forecastProblem(f), null);
  }
});

test('invalid messages are rejected by the schemas', () => {
  const t = clone(CONTRACT_TELEMETRY) as any;
  t.values.ph = '7.1';
  assert.notEqual(v.check('telemetry', t), null);
  assert.notEqual(v.check('telemetry', { ...CONTRACT_TELEMETRY, time: '27/11/2026' }), null);
  assert.notEqual(v.check('telemetry', { ...CONTRACT_TELEMETRY, profileId: 'drinking' }), null);
  assert.notEqual(v.check('telemetry', { ...CONTRACT_TELEMETRY, extra: 1 }), null);
  assert.notEqual(v.check('status', { deviceId: 'aqua-01', online: true }), null);
  assert.notEqual(v.check('command', { command: 'reboot' }), null);
  assert.notEqual(v.check('rest_water_replaced_request', { confirm: 'yes' }), null);
  assert.equal(v.check('rest_profile_request', { profileId: 'swimming_pool' }), null);

  const f = clone(CONTRACT_FORECAST) as any;
  f.sensors.tds.reason = 'because';
  assert.notEqual(v.check('forecast', f), null, 'unknown unavailable reason');
  const g = clone(CONTRACT_FORECAST) as any;
  g.sensors.ph.reason = 'out_of_training_range';
  assert.notEqual(v.check('forecast', g), null, 'only experimental sensors may be out of the training range');
});

test('forecast consistency beyond the schema', async () => {
  const wrongLength = clone(CONTRACT_FORECAST) as any;
  wrongLength.sensors.ph.values.pop();
  assert.match(forecastProblem(wrongLength)!, /ph: 2 values, expected 3/);

  const unavailableWithValues = clone(CONTRACT_FORECAST) as any;
  unavailableWithValues.sensors.tds.values = [300];
  assert.match(forecastProblem(unavailableWithValues)!, /unavailable sensor has values/);

  const missing = clone(CONTRACT_FORECAST) as any;
  delete missing.sensors.waterLevel;
  assert.match(forecastProblem(missing)!, /waterLevel missing/);
  assert.notEqual(v.check('forecast', missing), null);

  const urgentFromExperimental = clone(CONTRACT_FORECAST) as any;
  urgentFromExperimental.urgent.parameter = 'temperature';
  assert.match(forecastProblem(urgentFromExperimental)!, /urgent/);

  // the firmware sends originTime null when no hour is complete yet: allowed only when unavailable
  const noOrigin = await newSim().then((sim) => ({ ...sim.forecast({ available: false }), originTime: null }));
  assert.equal(v.check('forecast', noOrigin), null);
  assert.equal(forecastProblem(noOrigin), null);
  assert.match(forecastProblem({ ...CONTRACT_FORECAST, originTime: null })!, /originTime/);

  const wrongAvailable = clone(CONTRACT_FORECAST) as any;
  wrongAvailable.available = false;
  assert.match(forecastProblem(wrongAvailable)!, /available/);
});
