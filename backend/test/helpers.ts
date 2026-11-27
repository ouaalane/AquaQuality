import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PACKAGE_ROOT } from '../src/config.js';

export const SCHEMAS_DIR = path.resolve(PACKAGE_ROOT, '..', 'contracts', 'schemas');
export const PROFILES_PATH = path.resolve(PACKAGE_ROOT, '..', 'contracts', 'profiles.json');
const SIM_PATH = path.resolve(PACKAGE_ROOT, '..', 'tools', 'device-sim', 'device-sim.mjs');

// The simulator is plain JS outside the TS project; load it dynamically.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Sim = any;
export async function loadSimClass(): Promise<new (o: Record<string, unknown>) => Sim> {
  const mod = (await import(pathToFileURL(SIM_PATH).href)) as { SimDevice: new (o: Record<string, unknown>) => Sim };
  return mod.SimDevice;
}

/** A simulator instance used only to generate contract-conformant payloads (never connected). */
export async function offlineSim(opts: Record<string, unknown> = {}): Promise<Sim> {
  const SimDevice = await loadSimClass();
  return new SimDevice({ deviceId: 'aqua-01', url: 'mqtt://unused', connect: () => { throw new Error('offline sim'); }, ...opts });
}

export async function waitFor<T>(fn: () => Promise<T | undefined | null | false> | T | undefined | null | false, timeoutMs = 10_000, label = 'condition'): Promise<T> {
  const start = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v as T;
    if (Date.now() - start > timeoutMs) throw new Error(`timeout waiting for ${label}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}
