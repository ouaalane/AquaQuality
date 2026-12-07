import { MongoClient, MongoServerError, type Collection, type Db } from 'mongodb';
import type { AppConfig } from './config.js';

/** One telemetry message, stored exactly as received. Unique per (deviceId, time). */
export interface TelemetryDoc {
  deviceId: string;
  time: Date;
  receivedAt: Date;
  data: Record<string, any>;
}

/** Latest forecast of a device (only one per device: _id = deviceId). */
export interface ForecastDoc {
  _id: string;
  originTime: Date;
  createdAt: Date;
  receivedAt: Date;
  data: Record<string, any>;
}

/** Per-device state kept by the backend. */
export interface DeviceDoc {
  _id: string;
  /** latest status message (the last will is merged into the previous status) */
  status?: Record<string, any>;
  statusAt?: Date;
  /** last time any message was received from the device */
  lastSeenAt?: Date;
  /** last POST /api/water-replaced: older telemetry/forecasts are ignored */
  resetAt?: Date;
  /** last POST /api/profile: forecasts for another profile or created earlier are ignored */
  profileId?: string;
  profileChangedAt?: Date;
}

export class Database {
  readonly client: MongoClient;
  telemetry!: Collection<TelemetryDoc>;
  forecasts!: Collection<ForecastDoc>;
  devices!: Collection<DeviceDoc>;
  private db!: Db;

  constructor(private readonly cfg: AppConfig) {
    this.client = new MongoClient(cfg.mongo.url, { serverSelectionTimeoutMS: 10_000, appName: 'aqua-backend' });
  }

  async connect(): Promise<void> {
    await this.client.connect();
    this.db = this.client.db(this.cfg.mongo.dbName);
    // Every write is acknowledged only once it is in the journal (survives a crash).
    const writeConcern = { w: this.cfg.mongo.writeConcernW, journal: true } as const;
    this.telemetry = this.db.collection<TelemetryDoc>('telemetry', { writeConcern });
    this.forecasts = this.db.collection<ForecastDoc>('forecasts', { writeConcern });
    this.devices = this.db.collection<DeviceDoc>('devices', { writeConcern });
    // Readings re-sent from the SD outbox are recognised by (device, time).
    await this.telemetry.createIndex({ deviceId: 1, time: 1 }, { unique: true, name: 'uniq_device_time' });
  }

  async ping(): Promise<boolean> {
    try {
      await this.db.command({ ping: 1 });
      return true;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    await this.client.close();
  }
}

export function isDuplicateKeyError(err: unknown): boolean {
  return err instanceof MongoServerError && err.code === 11000;
}
