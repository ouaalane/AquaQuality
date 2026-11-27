import { MongoClient, MongoServerError, type Collection, type Db, type ObjectId } from 'mongodb';
import type { AppConfig } from './config.js';
import type { DeviceDoc, ForecastPayload, ResetDoc, SummaryPayload, TelemetryPayload } from './types.js';

export interface ConflictInfo {
  count: number;
  lastAt: Date;
  lastHash: string;
  lastMessageId: string;
}

interface TelemetryBase {
  _id?: ObjectId;
  deviceId: string;
  generation: number;
  sessionId: number;
  profileId: string;
  profileVersion: number;
  payloadHash: string;
  receivedAt: Date;
  source: 'live' | 'sync';
  messageId: string;
  simulated: boolean;
  conflict?: ConflictInfo;
}

export interface RawTelemetryDoc extends TelemetryBase {
  kind: 'raw';
  recordId: string;
  seq: number;
  /** measurement time as reported by the device (never the reception time); null if unknown */
  time: Date | null;
  timeUnknown: boolean;
  data: TelemetryPayload;
}

export interface SummaryTelemetryDoc extends TelemetryBase {
  kind: 'summary';
  summaryId: string;
  from: Date;
  to: Date;
  firstSeq: number;
  lastSeq: number;
  /** raw records already stored for the summary coverage at ingestion time */
  rawOverlapAtIngest: number;
  overlapUnreconciled: boolean;
  coveredByRaw: boolean;
  data: SummaryPayload;
}

export type TelemetryDoc = RawTelemetryDoc | SummaryTelemetryDoc;

export interface ForecastDoc {
  _id: string; // `${deviceId}:g${generation}:s${sessionId}`
  deviceId: string;
  generation: number;
  sessionId: number;
  forecastSeq: number;
  forecastId: string;
  payloadHash: string;
  data: ForecastPayload;
  receivedAt: Date;
  simulated: boolean;
}

export interface ConfigRequestDoc {
  _id: string; // requestId
  deviceId: string;
  profileId: string | null;
  approvedHorizonDays: number | null;
  state: 'pending' | 'applied' | 'unchanged' | 'rejected' | 'superseded';
  createdAt: Date;
  updatedAt: Date;
  ack: unknown;
}

export interface Collections {
  telemetry: Collection<TelemetryDoc>;
  forecasts: Collection<ForecastDoc>;
  devices: Collection<DeviceDoc>;
  resets: Collection<ResetDoc>;
  configRequests: Collection<ConfigRequestDoc>;
}

export class Database {
  readonly client: MongoClient;
  db!: Db;
  c!: Collections;

  constructor(private readonly cfg: AppConfig) {
    this.client = new MongoClient(cfg.mongo.url, { serverSelectionTimeoutMS: 10_000, appName: 'aqua-backend' });
  }

  async connect(): Promise<void> {
    await this.client.connect();
    this.db = this.client.db(this.cfg.mongo.dbName);
    // Durable (journaled) acknowledged writes: ACKs to the device are only sent after these complete.
    const writeConcern = { w: this.cfg.mongo.writeConcernW, journal: true } as const;
    this.c = {
      telemetry: this.db.collection<TelemetryDoc>('telemetry', { writeConcern }),
      forecasts: this.db.collection<ForecastDoc>('forecasts', { writeConcern }),
      devices: this.db.collection<DeviceDoc>('devices', { writeConcern }),
      resets: this.db.collection<ResetDoc>('resets', { writeConcern }),
      configRequests: this.db.collection<ConfigRequestDoc>('config_requests', { writeConcern }),
    };
    await this.ensureIndexes();
  }

  private async ensureIndexes(): Promise<void> {
    const t = this.c.telemetry;
    await t.createIndex({ deviceId: 1, recordId: 1 }, { unique: true, name: 'uniq_record', partialFilterExpression: { kind: 'raw' } });
    await t.createIndex({ deviceId: 1, summaryId: 1 }, { unique: true, name: 'uniq_summary', partialFilterExpression: { kind: 'summary' } });
    await t.createIndex({ deviceId: 1, generation: 1, sessionId: 1, time: 1 }, { name: 'dev_gen_session_time' });
    await t.createIndex({ deviceId: 1, generation: 1, kind: 1, time: 1 }, { name: 'dev_gen_kind_time' });
    await t.createIndex({ deviceId: 1, generation: 1, sessionId: 1, seq: 1 }, { name: 'dev_gen_session_seq' });
    await t.createIndex({ deviceId: 1, generation: 1, kind: 1, from: 1, to: 1 }, { name: 'dev_gen_summary_range', partialFilterExpression: { kind: 'summary' } });
    await this.c.forecasts.createIndex({ deviceId: 1, generation: 1, sessionId: 1 }, { name: 'dev_gen_session' });
    await this.c.resets.createIndex({ deviceId: 1, state: 1 }, { name: 'dev_state' });
    await this.c.configRequests.createIndex({ deviceId: 1, createdAt: -1 }, { name: 'dev_created' });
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
