import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config.js';
import type { Database, ForecastDoc, RawTelemetryDoc } from './db.js';
import { computeOnline, isForecastStale } from './logic.js';
import { topics, type Broker } from './mqtt.js';
import type { DeviceDoc, ResetDoc } from './types.js';
import type { ContractValidator, SchemaName } from './validation.js';

/**
 * Publishes backend-confirmed, retained current state for browsers (aqua/<dev>/live/*).
 * Everything published here has already been validated and committed to MongoDB.
 */
export class LivePublisher {
  constructor(
    private readonly cfg: AppConfig,
    private readonly db: Database,
    private readonly broker: Broker,
    private readonly validator: ContractValidator,
    private readonly log: FastifyBaseLogger,
    private readonly strictOutbound: boolean,
  ) {}

  /** Validates an outbound message against its contract schema before publishing. */
  async send(schema: SchemaName, topic: string, body: unknown, retain: boolean): Promise<void> {
    const v = this.validator.validate(schema, body);
    if (!v.ok) {
      this.log.error({ schema, topic, errors: v.errors }, 'outbound message violates contract');
      if (this.strictOutbound) throw new Error(`outbound ${schema} invalid: ${v.errors}`);
    }
    await this.broker.publish(topic, body, retain);
  }

  async telemetry(deviceId: string, generation: number, doc: RawTelemetryDoc | null): Promise<void> {
    await this.send('live_telemetry', topics.liveTelemetry(deviceId), {
      v: 1, kind: 'live_telemetry', deviceId, generation,
      sessionId: doc ? doc.sessionId : null,
      publishedAt: new Date().toISOString(),
      record: doc ? doc.data : null,
      receivedAt: doc ? doc.receivedAt.toISOString() : null,
      simulated: doc ? doc.simulated : false,
    }, true);
  }

  async forecast(deviceId: string, generation: number, sessionId: number | null, doc: ForecastDoc | null): Promise<void> {
    await this.send('live_forecast', topics.liveForecast(deviceId), {
      v: 1, kind: 'live_forecast', deviceId, generation, sessionId,
      publishedAt: new Date().toISOString(),
      forecast: doc ? doc.data : null,
      receivedAt: doc ? doc.receivedAt.toISOString() : null,
      stale: doc ? isForecastStale(doc.data.originTime, new Date(), this.cfg.forecastStaleAfterSec) : false,
    }, true);
  }

  async reset(r: ResetDoc): Promise<void> {
    await this.send('live_reset', topics.liveReset(r.deviceId), {
      v: 1, kind: 'live_reset', deviceId: r.deviceId, publishedAt: new Date().toISOString(),
      resetId: r._id, state: r.state, generation: r.newGeneration ?? r.expectedGeneration, message: r.message,
    }, true);
  }

  async status(deviceId: string): Promise<void> {
    const body = await this.buildStatus(deviceId);
    if (body) await this.send('live_status', topics.liveStatus(deviceId), body, true);
  }

  /** Shared by the live topic and GET /api/status. */
  async buildStatus(deviceId: string): Promise<Record<string, unknown> | null> {
    const dev = await this.db.c.devices.findOne({ _id: deviceId });
    if (!dev) return null;
    const resetDoc = dev.lastResetId ? await this.db.c.resets.findOne({ _id: dev.lastResetId }) : null;
    return statusBody(dev, resetDoc, computeOnline(dev, new Date(), this.cfg.offlineAfterSec));
  }
}

export function statusBody(dev: DeviceDoc, resetDoc: ResetDoc | null, online: boolean): Record<string, unknown> {
  return {
    v: 1, kind: 'live_status', deviceId: dev._id, publishedAt: new Date().toISOString(),
    online,
    lastSeenAt: dev.lastSeenAt ? dev.lastSeenAt.toISOString() : null,
    device: dev.lastStatus,
    activeProfile: {
      profileId: dev.profileId, profileVersion: dev.profileVersion, sessionId: dev.activeSessionId,
      generation: dev.activeGeneration, approvedHorizonDays: dev.approvedHorizonDays,
    },
    pendingConfig: dev.pendingConfig
      ? {
          requestId: dev.pendingConfig.requestId, profileId: dev.pendingConfig.profileId,
          approvedHorizonDays: dev.pendingConfig.approvedHorizonDays,
          requestedAt: dev.pendingConfig.requestedAt.toISOString(), state: dev.pendingConfig.state,
          reason: dev.pendingConfig.reason,
        }
      : null,
    reset: resetDoc
      ? { resetId: resetDoc._id, state: resetDoc.state, generation: resetDoc.newGeneration ?? resetDoc.expectedGeneration, message: resetDoc.message }
      : null,
  };
}
