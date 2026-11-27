import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config.js';
import { isDuplicateKeyError, type Database, type ForecastDoc, type RawTelemetryDoc, type SummaryTelemetryDoc } from './db.js';
import type { DeviceRepo } from './devices.js';
import { payloadHash } from './equivalence.js';
import type { LivePublisher } from './live.js';
import {
  expectedRecordId, forecastDecision, forecastIdMatches, forecastSessionVerdict, generationVerdict, isNewerLive, summaryIdValid,
} from './logic.js';
import { parseInboundTopic, topics, type InboundKind } from './mqtt.js';
import type {
  AckResult, ConfigAckPayload, DeviceDoc, Envelope, ForecastPayload, ResetAckPayload, StatusPayload, SummaryPayload, SyncPayload, TelemetryPayload,
} from './types.js';
import type { ContractValidator } from './validation.js';

export interface CommandHooks {
  onConfigAck(env: Envelope<ConfigAckPayload>): Promise<void>;
  onResetAck(env: Envelope<ResetAckPayload>): Promise<void>;
  onDeviceOnline(deviceId: string): Promise<void>;
}

type AckFor = 'telemetry' | 'sync' | 'forecast';

/**
 * Device → backend ingestion: validation, idempotent durable persistence, application ACKs and
 * live-state publication. ACKs are only published after the MongoDB write was acknowledged
 * with a journaled write concern (MQTT PUBACK is not a storage ACK).
 */
export class Ingestor {
  hooks: CommandHooks | null = null;

  constructor(
    private readonly cfg: AppConfig,
    private readonly db: Database,
    private readonly devices: DeviceRepo,
    private readonly validator: ContractValidator,
    private readonly live: LivePublisher,
    private readonly log: FastifyBaseLogger,
  ) {}

  async handle(topic: string, buf: Buffer): Promise<void> {
    const parsed = parseInboundTopic(topic);
    if (!parsed) return;
    const { deviceId, kind } = parsed;
    if (!this.cfg.deviceIds.includes(deviceId)) {
      this.log.warn({ topic }, 'message from unconfigured device ignored');
      return;
    }
    if (buf.length > this.cfg.mqtt.maxPayloadBytes) {
      this.log.warn({ topic, bytes: buf.length }, 'oversized message rejected');
      return; // cannot be trusted enough to identify records; device keeps them pending
    }
    let msg: unknown;
    try {
      msg = JSON.parse(buf.toString('utf8'));
    } catch {
      this.log.warn({ topic }, 'malformed JSON rejected');
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const obj = msg as Record<string, unknown>;

    // Retained empty payloads (topic clean-up) are ignored.
    if (Object.keys(obj).length === 0) return;

    if (obj.v !== 1) return this.rejectAll(deviceId, kind, obj, 'unsupported_version');
    if (obj.deviceId !== deviceId) return this.rejectAll(deviceId, kind, obj, 'device_id_mismatch');

    const schema = kind;
    const v = this.validator.validate(schema, obj);
    if (!v.ok) {
      this.log.warn({ topic, errors: v.errors }, 'contract validation failed');
      return this.rejectAll(deviceId, kind, obj, `schema: ${v.errors}`);
    }

    if (kind === 'status' && obj.lwt === true) return this.handleLwt(deviceId);

    const env = obj as unknown as Envelope;
    const before = await this.devices.get(deviceId);
    const dev = await this.devices.noteEnvelope(env);
    if (before && !before.statusOnline && kind !== 'status') {
      // Any message proves the device is reachable again (status may be retained/late).
      await this.devices.update(deviceId, { statusOnline: true });
      dev.statusOnline = true;
      await this.hooks?.onDeviceOnline(deviceId);
    }

    switch (kind) {
      case 'telemetry': return this.handleTelemetry(env as Envelope<TelemetryPayload>, dev);
      case 'sync': return this.handleSync(env as Envelope<SyncPayload>, dev);
      case 'forecast': return this.handleForecast(env as Envelope<ForecastPayload>, dev);
      case 'status': return this.handleStatus(env as Envelope<StatusPayload>, before);
      case 'config_ack': return this.hooks?.onConfigAck(env as Envelope<ConfigAckPayload>);
      case 'reset_ack': return this.hooks?.onResetAck(env as Envelope<ResetAckPayload>);
    }
  }

  // ---------------------------------------------------------------- telemetry / sync

  private async handleTelemetry(env: Envelope<TelemetryPayload>, dev: DeviceDoc): Promise<void> {
    const p = env.payload;
    let result: AckResult;
    if (p.generation !== env.generation || p.sessionId !== env.sessionId) {
      result = { id: p.recordId, outcome: 'rejected', reason: 'envelope_identity_mismatch' };
    } else {
      result = await this.persistRaw(env, p, 'live', dev);
    }
    await this.sendAck(env.deviceId, env.generation, 'telemetry', env.messageId, [result]);
  }

  private async handleSync(env: Envelope<SyncPayload>, dev: DeviceDoc): Promise<void> {
    const { records, summaries } = env.payload;
    if (records.length + summaries.length > 10) {
      const results: AckResult[] = [
        ...records.map((r) => ({ id: r.recordId, outcome: 'rejected' as const, reason: 'batch_too_large' })),
        ...summaries.map((s) => ({ id: s.summaryId, outcome: 'rejected' as const, reason: 'batch_too_large' })),
      ];
      return this.sendAck(env.deviceId, env.generation, 'sync', env.messageId, results.slice(0, 20));
    }
    const results: AckResult[] = [];
    // Oldest first so live state can only move forward.
    const sorted = [...records].sort((a, b) => a.seq - b.seq);
    for (const r of sorted) {
      if (r.generation !== env.generation) {
        results.push({ id: r.recordId, outcome: r.generation < env.generation ? 'obsolete' : 'rejected', reason: 'generation_mismatch' });
        continue;
      }
      results.push(await this.persistRaw(env, r, 'sync', dev));
    }
    for (const s of summaries) {
      if (s.generation !== env.generation) {
        results.push({ id: s.summaryId, outcome: s.generation < env.generation ? 'obsolete' : 'rejected', reason: 'generation_mismatch' });
        continue;
      }
      results.push(await this.persistSummary(env, s, dev));
    }
    await this.sendAck(env.deviceId, env.generation, 'sync', env.messageId, results);
  }

  /** Idempotent durable insert of one raw minute record. */
  async persistRaw(env: Envelope, p: TelemetryPayload, source: 'live' | 'sync', dev: DeviceDoc): Promise<AckResult> {
    const id = p.recordId;
    if (generationVerdict(p.generation, dev.activeGeneration) === 'obsolete') {
      return { id, outcome: 'obsolete', reason: 'generation_superseded_by_reset' };
    }
    if (id !== expectedRecordId(env.deviceId, p.seq)) return { id, outcome: 'rejected', reason: 'record_id_mismatch' };
    if (p.time === null && !p.timeUnknown) return { id, outcome: 'rejected', reason: 'time_missing_without_timeUnknown' };
    if (p.time !== null && p.timeUnknown) return { id, outcome: 'rejected', reason: 'time_present_with_timeUnknown' };

    const hash = payloadHash(p);
    const doc: RawTelemetryDoc = {
      deviceId: env.deviceId, kind: 'raw', recordId: id, seq: p.seq,
      generation: p.generation, sessionId: p.sessionId, profileId: p.profileId, profileVersion: p.profileVersion,
      time: p.time ? new Date(p.time) : null, // device measurement time, never reception time
      timeUnknown: p.timeUnknown,
      data: p, payloadHash: hash, receivedAt: new Date(), source, messageId: env.messageId, simulated: env.simulated,
    };
    try {
      await this.db.c.telemetry.insertOne(doc);
    } catch (err) {
      if (isDuplicateKeyError(err)) return this.duplicateOutcome(env, { kind: 'raw', recordId: id }, id, hash);
      this.log.error({ err, id }, 'raw insert failed');
      return { id, outcome: 'retry', reason: 'storage_unavailable' };
    }
    await this.maybePublishLive(env.deviceId, doc);
    return { id, outcome: 'persisted', reason: null };
  }

  private async persistSummary(env: Envelope, s: SummaryPayload, dev: DeviceDoc): Promise<AckResult> {
    const id = s.summaryId;
    if (generationVerdict(s.generation, dev.activeGeneration) === 'obsolete') {
      return { id, outcome: 'obsolete', reason: 'generation_superseded_by_reset' };
    }
    if (!summaryIdValid(env.deviceId, id)) return { id, outcome: 'rejected', reason: 'summary_id_mismatch' };
    const from = new Date(s.from);
    const to = new Date(s.to);
    if (!(from < to)) return { id, outcome: 'rejected', reason: 'empty_interval' };
    if (s.coverage.firstSeq > s.coverage.lastSeq) return { id, outcome: 'rejected', reason: 'invalid_coverage' };

    // ACK-loss reconciliation: count raw records already stored for exactly this coverage.
    const rawOverlap = await this.db.c.telemetry.countDocuments({
      deviceId: env.deviceId, kind: 'raw', generation: s.generation, sessionId: s.sessionId,
      seq: { $gte: s.coverage.firstSeq, $lte: s.coverage.lastSeq },
    });
    const hash = payloadHash(s);
    const doc: SummaryTelemetryDoc = {
      deviceId: env.deviceId, kind: 'summary', summaryId: id,
      generation: s.generation, sessionId: s.sessionId, profileId: s.profileId, profileVersion: s.profileVersion,
      from, to, firstSeq: s.coverage.firstSeq, lastSeq: s.coverage.lastSeq,
      rawOverlapAtIngest: rawOverlap,
      coveredByRaw: s.recordCount > 0 && rawOverlap >= s.recordCount,
      overlapUnreconciled: rawOverlap > 0 && rawOverlap < s.recordCount,
      data: s, payloadHash: hash, receivedAt: new Date(), source: 'sync', messageId: env.messageId, simulated: env.simulated,
    };
    try {
      await this.db.c.telemetry.insertOne(doc);
    } catch (err) {
      if (isDuplicateKeyError(err)) return this.duplicateOutcome(env, { kind: 'summary', summaryId: id }, id, hash);
      this.log.error({ err, id }, 'summary insert failed');
      return { id, outcome: 'retry', reason: 'storage_unavailable' };
    }
    return { id, outcome: 'persisted', reason: null };
  }

  /** Re-delivery: equivalent payload → duplicate; different payload → flagged conflict, rejected. */
  private async duplicateOutcome(
    env: Envelope, filter: { kind: 'raw'; recordId: string } | { kind: 'summary'; summaryId: string }, id: string, hash: string,
  ): Promise<AckResult> {
    const existing = await this.db.c.telemetry.findOne({ deviceId: env.deviceId, ...filter });
    if (!existing) return { id, outcome: 'retry', reason: 'duplicate_race' };
    if (existing.payloadHash === hash) return { id, outcome: 'duplicate', reason: null };
    await this.db.c.telemetry.updateOne(
      { _id: existing._id },
      { $inc: { 'conflict.count': 1 }, $set: { 'conflict.lastAt': new Date(), 'conflict.lastHash': hash, 'conflict.lastMessageId': env.messageId } },
    );
    this.log.warn({ id }, 'conflicting duplicate flagged');
    return { id, outcome: 'rejected', reason: 'conflicting_duplicate' };
  }

  /** Publishes a committed raw record as live state only if it is newer than what is shown. */
  private async maybePublishLive(deviceId: string, doc: RawTelemetryDoc): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const dev = await this.devices.get(deviceId);
      if (!dev || doc.generation < dev.activeGeneration) return;
      const cand = { generation: doc.generation, seq: doc.seq };
      if (!isNewerLive(dev.liveKey, cand)) return;
      if (await this.devices.advanceLiveKey(deviceId, dev.liveKey, cand)) {
        await this.live.telemetry(deviceId, doc.generation, doc);
        return;
      }
    }
  }

  // ---------------------------------------------------------------- forecast

  private async handleForecast(env: Envelope<ForecastPayload>, dev: DeviceDoc): Promise<void> {
    const result = await this.persistForecast(env, dev);
    await this.sendAck(env.deviceId, env.generation, 'forecast', env.messageId, [result]);
  }

  private async persistForecast(env: Envelope<ForecastPayload>, dev: DeviceDoc): Promise<AckResult> {
    const p = env.payload;
    const base = { id: p.forecastId, forecastSeq: p.forecastSeq };
    if (generationVerdict(p.generation, dev.activeGeneration) === 'obsolete') {
      return { ...base, outcome: 'obsolete', reason: 'generation_superseded_by_reset' };
    }
    if (p.generation !== env.generation || p.sessionId !== env.sessionId) return { ...base, outcome: 'rejected', reason: 'envelope_identity_mismatch' };
    if (!forecastIdMatches(env.deviceId, p)) return { ...base, outcome: 'rejected', reason: 'forecast_id_mismatch' };
    if (p.status === 'available' && (p as { checkpoints?: unknown[] }).checkpoints?.length === 0) {
      return { ...base, outcome: 'rejected', reason: 'available_without_checkpoints' };
    }
    if (forecastSessionVerdict(p.sessionId, dev.activeSessionId) === 'obsolete') {
      return { ...base, outcome: 'obsolete', reason: 'session_superseded' };
    }

    const key = `${env.deviceId}:g${p.generation}:s${p.sessionId}`;
    const hash = payloadHash(p);
    const doc: ForecastDoc = {
      _id: key, deviceId: env.deviceId, generation: p.generation, sessionId: p.sessionId,
      forecastSeq: p.forecastSeq, forecastId: p.forecastId, payloadHash: hash, data: p, receivedAt: new Date(), simulated: env.simulated,
    };

    for (let attempt = 0; attempt < 3; attempt++) {
      const existing = await this.db.c.forecasts.findOne({ _id: key }, { projection: { forecastSeq: 1, payloadHash: 1 } });
      const decision = forecastDecision(existing, { forecastSeq: p.forecastSeq, payloadHash: hash });
      try {
        if (decision === 'duplicate') return { ...base, outcome: 'duplicate', reason: null };
        if (decision === 'conflict') return { ...base, outcome: 'rejected', reason: 'conflicting_forecast_same_sequence' };
        if (decision === 'obsolete') return { ...base, outcome: 'obsolete', reason: 'superseded_by_newer_forecast' };
        if (decision === 'insert') {
          await this.db.c.forecasts.insertOne(doc);
        } else {
          // Atomic conditional replace: only if the stored snapshot is still older.
          const r = await this.db.c.forecasts.replaceOne({ _id: key, forecastSeq: { $lt: p.forecastSeq } }, doc);
          if (r.matchedCount === 0) continue; // raced with another write; re-evaluate
        }
      } catch (err) {
        if (isDuplicateKeyError(err)) continue;
        this.log.error({ err, id: p.forecastId }, 'forecast persist failed');
        return { ...base, outcome: 'retry', reason: 'storage_unavailable' };
      }
      const fresh = await this.devices.get(env.deviceId);
      if (fresh && fresh.activeGeneration === p.generation && fresh.activeSessionId === p.sessionId) {
        await this.live.forecast(env.deviceId, p.generation, p.sessionId, doc);
      }
      return { ...base, outcome: 'persisted', reason: null };
    }
    return { ...base, outcome: 'retry', reason: 'concurrent_update' };
  }

  // ---------------------------------------------------------------- status

  private async handleStatus(env: Envelope<StatusPayload>, before: DeviceDoc | null): Promise<void> {
    const now = new Date();
    const set: Partial<DeviceDoc> = { lastStatusAt: now, statusOnline: env.payload.online };
    const dev = await this.devices.get(env.deviceId);
    if (dev && env.generation >= dev.activeGeneration) set.lastStatus = env.payload;
    await this.devices.update(env.deviceId, set);
    await this.live.status(env.deviceId);
    const wasOnline = before?.statusOnline ?? false;
    if (env.payload.online && !wasOnline) await this.hooks?.onDeviceOnline(env.deviceId);
  }

  private async handleLwt(deviceId: string): Promise<void> {
    const dev = await this.devices.get(deviceId);
    if (!dev) return;
    await this.devices.update(deviceId, { statusOnline: false });
    await this.live.status(deviceId);
  }

  // ---------------------------------------------------------------- acks

  private async sendAck(deviceId: string, generation: number | null, ackFor: AckFor, messageId: string | null, results: AckResult[]): Promise<void> {
    if (results.length === 0) return;
    await this.live.send('ack', topics.ack(deviceId), { v: 1, kind: 'ack', deviceId, generation, ackFor, messageId, results }, false);
  }

  /** Rejects every identifiable item of a message that failed version/identity/schema checks. */
  private async rejectAll(deviceId: string, kind: InboundKind, obj: Record<string, unknown>, reason: string): Promise<void> {
    if (kind !== 'telemetry' && kind !== 'sync' && kind !== 'forecast') return;
    const payload = (obj.payload ?? {}) as Record<string, unknown>;
    const ids: AckResult[] = [];
    const str = (x: unknown) => (typeof x === 'string' && x.length <= 96 ? x : null);
    if (kind === 'telemetry') {
      const id = str(payload.recordId);
      if (id) ids.push({ id, outcome: 'rejected', reason });
    } else if (kind === 'forecast') {
      const id = str(payload.forecastId);
      const seq = typeof payload.forecastSeq === 'number' && Number.isInteger(payload.forecastSeq) && payload.forecastSeq >= 0 ? payload.forecastSeq : undefined;
      if (id) ids.push({ id, outcome: 'rejected', reason, ...(seq !== undefined ? { forecastSeq: seq } : {}) });
    } else {
      for (const r of Array.isArray(payload.records) ? payload.records : []) {
        const id = str((r as Record<string, unknown>)?.recordId);
        if (id) ids.push({ id, outcome: 'rejected', reason });
      }
      for (const s of Array.isArray(payload.summaries) ? payload.summaries : []) {
        const id = str((s as Record<string, unknown>)?.summaryId);
        if (id) ids.push({ id, outcome: 'rejected', reason });
      }
    }
    const gen = typeof obj.generation === 'number' && Number.isInteger(obj.generation) && obj.generation >= 0 ? obj.generation : null;
    const mid = str(obj.messageId);
    await this.sendAck(deviceId, gen, kind, mid, ids.slice(0, 20));
  }
}
