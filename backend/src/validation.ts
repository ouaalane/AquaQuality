import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import Ajv2020Module from 'ajv/dist/2020.js';
import type { ErrorObject, ValidateFunction } from 'ajv';

// ajv ships CommonJS; under NodeNext the default import is the module.exports object.
const Ajv2020 = (Ajv2020Module as unknown as { default: typeof Ajv2020Module.default }).default ?? Ajv2020Module;

export const SCHEMA_BASE = 'https://aqua-quality.local/schemas/';

export type SchemaName =
  | 'telemetry' | 'sync' | 'summary' | 'forecast' | 'status' | 'config_ack' | 'reset_ack'
  | 'ack' | 'config' | 'reset' | 'live_telemetry' | 'live_forecast' | 'live_status' | 'live_reset'
  | 'rest_config_request' | 'rest_reset_request' | 'rest_history_query';

export interface ValidationResult {
  ok: boolean;
  errors: string | null;
}

/** Loads every JSON Schema from contracts/schemas (the single source of truth) and compiles validators. */
export class ContractValidator {
  private readonly validators = new Map<string, ValidateFunction>();

  constructor(schemasDir: string) {
    const ajv = new Ajv2020({ allErrors: false, strict: false });
    const files = readdirSync(schemasDir).filter((f) => f.endsWith('.json'));
    if (!files.includes('common.json')) throw new Error(`contracts schema directory incomplete: ${schemasDir}`);
    for (const f of files) ajv.addSchema(JSON.parse(readFileSync(path.join(schemasDir, f), 'utf8')));
    for (const f of files) {
      if (f === 'common.json') continue;
      const fn = ajv.getSchema(SCHEMA_BASE + f);
      if (!fn) throw new Error(`schema not compiled: ${f}`);
      this.validators.set(f.replace(/\.json$/, ''), fn);
    }
  }

  validate(name: SchemaName, data: unknown): ValidationResult {
    const fn = this.validators.get(name);
    if (!fn) throw new Error(`unknown schema ${name}`);
    const ok = fn(data) as boolean;
    return { ok, errors: ok ? null : formatErrors(fn.errors) };
  }

  has(name: string): boolean {
    return this.validators.has(name);
  }
}

export function formatErrors(errors: ErrorObject[] | null | undefined): string {
  if (!errors || errors.length === 0) return 'invalid';
  return errors
    .slice(0, 3)
    .map((e) => `${e.instancePath || '/'} ${e.message ?? 'invalid'}`)
    .join('; ')
    .slice(0, 180);
}
