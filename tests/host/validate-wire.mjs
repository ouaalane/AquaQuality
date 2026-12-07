// Validates the JSON messages produced by the REAL firmware code (written by the host tests into
// build/host/wire/) with the backend's own validator. Run: node tests/host/validate-wire.mjs
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { Validator, forecastProblem } from '../../backend/dist/src/validation.js';

const root = path.resolve(import.meta.dirname, '../..');
const dir = path.join(root, 'build/host/wire');
const v = new Validator(path.join(root, 'contracts/schemas'));
let failures = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  const kind = file.split('_')[0];  // forecast_*, telemetry_*, status_*
  const msg = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
  const problem = v.check(kind, msg) ?? (kind === 'forecast' ? forecastProblem(msg) : null);
  const size = Buffer.byteLength(JSON.stringify(msg));
  console.log(`${problem ? 'FAIL' : 'PASS'}  ${file} (${size} B)${problem ? ': ' + problem : ''}`);
  if (problem) failures++;
  if (size > 10240) { console.log(`FAIL  ${file} exceeds the 10 KB MQTT send buffer`); failures++; }
}
console.log(failures ? `\nWIRE CHECK FAILED (${failures})` : '\nALL FIRMWARE MESSAGES VALID');
process.exit(failures ? 1 : 0);
