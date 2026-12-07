import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv';

// ajv ships CommonJS; under NodeNext the default import is the module.exports object.
const Ajv2020 = (Ajv2020Module as unknown as { default: typeof Ajv2020Module.default }).default ?? Ajv2020Module;

const SCHEMA_BASE = 'https://aqua-quality.local/schemas/';

export type SchemaName = 'telemetry' | 'forecast' | 'status' | 'command' | 'rest_profile_request'
  | 'rest_water_replaced_request' | 'rest_history_query';

/** Compiles every JSON Schema of contracts/schemas (the single source of truth). */
export class Validator {
  private readonly fns = new Map<string, ValidateFunction>();

  constructor(schemasDir: string) {
    const ajv = new Ajv2020({ strict: false });
    const files = readdirSync(schemasDir).filter((f) => f.endsWith('.json'));
    for (const f of files) ajv.addSchema(JSON.parse(readFileSync(path.join(schemasDir, f), 'utf8')));
    for (const f of files) this.fns.set(f.replace(/\.json$/, ''), ajv.getSchema(SCHEMA_BASE + f)!);
  }

  /** Returns null when valid, otherwise a short error text. */
  check(name: SchemaName, data: unknown): string | null {
    const fn = this.fns.get(name);
    if (!fn) throw new Error(`unknown schema ${name}`);
    if (fn(data)) return null;
    const e = fn.errors?.[0];
    return e ? `${e.instancePath || '/'} ${e.message ?? 'invalid'}` : 'invalid';
  }
}

export const FORECAST_SENSORS = ['ph', 'temperature', 'tds', 'turbidity', 'waterLevel'] as const;

/**
 * Forecast rules a JSON Schema cannot express (contracts/README.md "forecast").
 * Returns null when consistent, otherwise the problem.
 */
/**
 * The schema pattern accepts any digits ("2026-13-01T00:00:00Z", "2026-02-30T..."); JavaScript would
 * turn those into an invalid or rolled-over date. True only for a real calendar date and time.
 */
export function isRealTime(s: string): boolean {
  const d = new Date(s);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 19) === s.slice(0, 19);
}

/** True if a message carries an impossible date in time / createdAt / originTime. */
export function hasImpossibleTime(msg: any): boolean {
  return [msg?.time, msg?.createdAt, msg?.originTime].some((t) => typeof t === 'string' && !isRealTime(t));
}

export function forecastProblem(f: any): string | null {
  if (f.horizonHours % f.stepHours !== 0) return 'horizonHours is not a multiple of stepHours';
  const n = f.horizonHours / f.stepHours;
  let withValues = 0;
  for (const name of FORECAST_SENSORS) {
    const s = f.sensors?.[name];
    if (!s) return `sensor ${name} missing`;
    if (s.status === 'unavailable' && s.values.length !== 0) return `${name}: unavailable sensor has values`;
    if (s.status !== 'unavailable') {
      if (s.values.length !== n) return `${name}: ${s.values.length} values, expected ${n}`;
    }
    if (s.values.length > 0) withValues++;
  }
  if (f.available !== withValues > 0) return 'available does not match the sensors';
  if (f.available && f.originTime === null) return 'available forecast without originTime';
  // urgent is computed from available sensors only
  if (f.urgent && f.sensors[f.urgent.parameter]?.status !== 'available') return 'urgent uses a sensor that is not available';
  return null;
}
