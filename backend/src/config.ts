import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Backend package root (…/backend), whether we run from src or dist/src. */
export const PACKAGE_ROOT = findPackageRoot(import.meta.dirname);

function findPackageRoot(start: string): string {
  let dir = start;
  for (let i = 0; i < 6; i++) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
    dir = path.dirname(dir);
  }
  return process.cwd();
}

export interface AppConfig {
  deviceIds: string[];
  http: { host: string; port: number };
  mqtt: { url: string; username?: string; password?: string; caFile?: string; clientId: string };
  mongo: { url: string; dbName: string; writeConcernW: number | 'majority' };
  /** Empty = POST routes disabled. */
  profilesPath: string;
  schemasDir: string;
  /** The device is offline when its last status is older than this (contract: 3 minutes). */
  offlineAfterSec: number;
}

function str(name: string, def?: string): string | undefined {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? def : raw;
}

/** Reads the configuration from environment variables (and backend/.env); tests pass overrides. */
export function loadConfig(overrides: Partial<AppConfig> = {}, readDotEnv = true): AppConfig {
  if (readDotEnv) {
    const envPath = process.env.AQUA_ENV_FILE ?? path.join(PACKAGE_ROOT, '.env');
    if (existsSync(envPath)) process.loadEnvFile(envPath);
  }
  const w = str('MONGO_WRITE_CONCERN_W', '1')!;
  const cfg: AppConfig = {
    deviceIds: str('AQUA_DEVICE_IDS', 'aqua-01')!.split(',').map((s) => s.trim()).filter(Boolean),
    http: { host: str('HTTP_HOST', '127.0.0.1')!, port: Number(str('HTTP_PORT', '8080')) },
    mqtt: {
      url: str('MQTT_URL', 'mqtt://127.0.0.1:1883')!,
      username: str('MQTT_USERNAME'),
      password: str('MQTT_PASSWORD'),
      caFile: str('MQTT_CA_FILE'),
      clientId: str('MQTT_CLIENT_ID', 'aqua-backend')!,
    },
    mongo: {
      url: str('MONGO_URL', 'mongodb://127.0.0.1:27017')!,
      dbName: str('MONGO_DB', 'aqua_quality')!,
      writeConcernW: w === 'majority' ? 'majority' : Number(w),
    },
    profilesPath: str('AQUA_PROFILES_PATH', path.resolve(PACKAGE_ROOT, '..', 'contracts', 'profiles.json'))!,
    schemasDir: str('AQUA_SCHEMAS_DIR', path.resolve(PACKAGE_ROOT, '..', 'contracts', 'schemas'))!,
    offlineAfterSec: Number(str('AQUA_OFFLINE_AFTER_SEC', '180')),
    ...overrides,
  };
  for (const id of cfg.deviceIds) {
    if (!/^[a-z0-9-]{1,32}$/.test(id)) throw new Error(`Invalid device id in AQUA_DEVICE_IDS: ${id}`);
  }
  if (cfg.deviceIds.length === 0) throw new Error('AQUA_DEVICE_IDS is empty');
  return cfg;
}

export function readCaFile(cfg: AppConfig): Buffer | undefined {
  return cfg.mqtt.caFile ? readFileSync(cfg.mqtt.caFile) : undefined;
}
