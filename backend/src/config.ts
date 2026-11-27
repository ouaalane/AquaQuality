import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Backend package root (…/backend), independent of whether we run from src or dist/src. */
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
  mqtt: {
    url: string;
    username?: string;
    password?: string;
    caFile?: string;
    clientId: string;
    maxPayloadBytes: number;
  };
  mongo: { url: string; dbName: string; writeConcernW: number | 'majority' };
  adminToken: string;
  profilesPath: string;
  schemasDir: string;
  /** Device is considered offline when no message was received for this long. */
  offlineAfterSec: number;
  /** A forecast whose originTime is older than this is reported as stale. */
  forecastStaleAfterSec: number;
  /** Interval for re-sending pending reset / config commands (same ids). */
  commandRetrySec: number;
  /** Raw gaps longer than this are reported as gaps in history responses. */
  rawGapSec: number;
}

function loadDotEnv(): void {
  const envPath = process.env.AQUA_ENV_FILE ?? path.join(PACKAGE_ROOT, '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
}

function num(name: string, def: number, min = 0): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return def;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < min) throw new Error(`Invalid numeric environment variable ${name}=${raw}`);
  return v;
}

function str(name: string, def?: string): string | undefined {
  const raw = process.env[name];
  return raw === undefined || raw === '' ? def : raw;
}

/** Builds configuration from environment variables (optionally overridden, e.g. by tests). */
export function loadConfig(overrides: Partial<AppConfig> = {}, readDotEnv = true): AppConfig {
  if (readDotEnv) loadDotEnv();
  const adminToken = str('AQUA_ADMIN_TOKEN') ?? '';
  const w = str('MONGO_WRITE_CONCERN_W', '1')!;
  const cfg: AppConfig = {
    deviceIds: (str('AQUA_DEVICE_IDS', 'aqua-01')!).split(',').map((s) => s.trim()).filter(Boolean),
    http: { host: str('HTTP_HOST', '127.0.0.1')!, port: num('HTTP_PORT', 8080, 1) },
    mqtt: {
      url: str('MQTT_URL', 'mqtt://127.0.0.1:1883')!,
      username: str('MQTT_USERNAME'),
      password: str('MQTT_PASSWORD'),
      caFile: str('MQTT_CA_FILE'),
      clientId: str('MQTT_CLIENT_ID', 'aqua-backend')!,
      maxPayloadBytes: num('MQTT_MAX_PAYLOAD_BYTES', 32768, 1024),
    },
    mongo: {
      url: str('MONGO_URL', 'mongodb://127.0.0.1:27017')!,
      dbName: str('MONGO_DB', 'aqua_quality')!,
      writeConcernW: w === 'majority' ? 'majority' : Number(w),
    },
    adminToken,
    profilesPath: str('AQUA_PROFILES_PATH', path.resolve(PACKAGE_ROOT, '..', 'contracts', 'profiles.json'))!,
    schemasDir: str('AQUA_SCHEMAS_DIR', path.resolve(PACKAGE_ROOT, '..', 'contracts', 'schemas'))!,
    offlineAfterSec: num('AQUA_OFFLINE_AFTER_SEC', 180, 10),
    forecastStaleAfterSec: num('AQUA_FORECAST_STALE_AFTER_SEC', 2700, 60),
    commandRetrySec: num('AQUA_COMMAND_RETRY_SEC', 30, 1),
    rawGapSec: num('AQUA_RAW_GAP_SEC', 150, 61),
    ...overrides,
  };
  for (const id of cfg.deviceIds) {
    if (!/^[a-z0-9-]{1,32}$/.test(id)) throw new Error(`Invalid device id in AQUA_DEVICE_IDS: ${id}`);
  }
  if (typeof cfg.mongo.writeConcernW === 'number' && !Number.isInteger(cfg.mongo.writeConcernW)) {
    throw new Error('MONGO_WRITE_CONCERN_W must be an integer or "majority"');
  }
  return cfg;
}

export function readCaFile(cfg: AppConfig): Buffer | undefined {
  return cfg.mqtt.caFile ? readFileSync(cfg.mqtt.caFile) : undefined;
}
