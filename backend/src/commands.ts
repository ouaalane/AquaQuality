import { randomUUID } from 'node:crypto';
import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config.js';
import type { Database } from './db.js';
import type { DeviceRepo } from './devices.js';
import type { LivePublisher } from './live.js';
import { computeOnline, resetTransition } from './logic.js';
import { topics } from './mqtt.js';
import type { ConfigAckPayload, DeviceDoc, Envelope, ResetAckPayload, ResetDoc } from './types.js';

export class CommandError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

/**
 * Backend-initiated device commands: profile/approval configuration and the coordinated
 * "Water replaced" reset (spec §07). Nothing is shown as applied until the ESP32 confirms.
 */
export class Commands {
  private timer: NodeJS.Timeout | null = null;
  private lastOnline = new Map<string, boolean>();

  constructor(
    private readonly cfg: AppConfig,
    private readonly db: Database,
    private readonly devices: DeviceRepo,
    private readonly live: LivePublisher,
    private readonly log: FastifyBaseLogger,
  ) {}

  // ------------------------------------------------------------------ configuration

  async requestConfig(deviceId: string, body: { profileId?: string; approvedHorizonDays?: number | null }): Promise<{ requestId: string; state: 'pending' }> {
    const dev = await this.requireDevice(deviceId);
    const profileId = body.profileId ?? dev.profileId;
    if (!profileId) throw new CommandError(409, 'conflict', 'device profile unknown; specify profileId');
    const approved = body.approvedHorizonDays === undefined ? null : body.approvedHorizonDays;
    const requestId = `c-${randomUUID()}`;
    const now = new Date();
    if (dev.pendingConfig) {
      await this.db.c.configRequests.updateOne({ _id: dev.pendingConfig.requestId, state: 'pending' }, { $set: { state: 'superseded', updatedAt: now } });
    }
    await this.db.c.configRequests.insertOne({
      _id: requestId, deviceId, profileId, approvedHorizonDays: approved, state: 'pending', createdAt: now, updatedAt: now, ack: null,
    });
    await this.devices.update(deviceId, {
      pendingConfig: { requestId, profileId, approvedHorizonDays: approved, requestedAt: now, lastSentAt: now, state: 'pending', reason: null },
    });
    await this.sendConfig(deviceId, requestId, profileId, approved);
    await this.live.status(deviceId);
    return { requestId, state: 'pending' };
  }

  private async sendConfig(deviceId: string, requestId: string, profileId: string, approved: number | null): Promise<void> {
    await this.live.send('config', topics.config(deviceId), {
      v: 1, kind: 'config', deviceId, requestId, profileId, approvedHorizonDays: approved,
    }, false);
  }

  async onConfigAck(env: Envelope<ConfigAckPayload>): Promise<void> {
    const p = env.payload;
    const now = new Date();
    await this.db.c.configRequests.updateOne({ _id: p.requestId }, { $set: { state: p.outcome, ack: p, updatedAt: now } });
    const dev = await this.devices.get(env.deviceId);
    if (!dev) return;
    const set: Partial<DeviceDoc> = {};
    if (p.outcome === 'applied' || p.outcome === 'unchanged') {
      // Device is the source of truth for what is actually active.
      if (p.generation >= dev.activeGeneration) {
        set.profileId = p.profileId;
        set.profileVersion = p.profileVersion;
        set.approvedHorizonDays = p.approvedHorizonDays;
        set.activeGeneration = Math.max(dev.activeGeneration, p.generation);
        if (dev.activeSessionId === null || p.sessionId >= dev.activeSessionId) set.activeSessionId = p.sessionId;
      }
      if (dev.pendingConfig?.requestId === p.requestId) set.pendingConfig = null;
    } else if (dev.pendingConfig?.requestId === p.requestId) {
      set.pendingConfig = { ...dev.pendingConfig, state: 'rejected', reason: p.reason ?? 'rejected by device' };
    }
    await this.devices.update(env.deviceId, set);
    const sessionChanged = set.activeSessionId !== undefined && set.activeSessionId !== dev.activeSessionId;
    if (sessionChanged) {
      // New session: previous session forecast must not stay presented as current.
      const fc = await this.db.c.forecasts.findOne({ deviceId: env.deviceId, generation: p.generation, sessionId: p.sessionId });
      await this.live.forecast(env.deviceId, p.generation, p.sessionId, fc);
    }
    await this.live.status(env.deviceId);
  }

  // ------------------------------------------------------------------ water replacement reset

  async requestReset(deviceId: string): Promise<{ resetId: string; state: ResetDoc['state']; existing: boolean }> {
    const dev = await this.requireDevice(deviceId);
    if (dev.activeResetId) {
      const active = await this.db.c.resets.findOne({ _id: dev.activeResetId });
      if (active && (active.state === 'pending' || active.state === 'device_applied')) {
        return { resetId: active._id, state: active.state, existing: true };
      }
    }
    const now = new Date();
    const doc: ResetDoc = {
      _id: `r-${randomUUID()}`, deviceId, state: 'pending', expectedGeneration: dev.activeGeneration,
      newGeneration: null, newSessionId: null, createdAt: now, updatedAt: now, lastSentAt: null, attempts: 0,
      message: 'waiting for device acknowledgement', cleanup: null,
    };
    await this.db.c.resets.insertOne(doc); // persisted before the command is sent
    await this.devices.update(deviceId, { activeResetId: doc._id, lastResetId: doc._id });
    await this.live.reset(doc);
    await this.sendReset(doc);
    await this.live.status(deviceId);
    return { resetId: doc._id, state: doc.state, existing: false };
  }

  private async sendReset(r: ResetDoc): Promise<void> {
    await this.live.send('reset', topics.reset(r.deviceId), {
      v: 1, kind: 'reset', deviceId: r.deviceId, resetId: r._id, expectedGeneration: r.expectedGeneration,
    }, false); // never retained
    await this.db.c.resets.updateOne({ _id: r._id }, { $set: { lastSentAt: new Date() }, $inc: { attempts: 1 } });
  }

  async onResetAck(env: Envelope<ResetAckPayload>): Promise<void> {
    const p = env.payload;
    const doc = await this.db.c.resets.findOne({ _id: p.resetId, deviceId: env.deviceId });
    if (!doc) {
      this.log.warn({ resetId: p.resetId }, 'reset ack for unknown reset ignored');
      return;
    }
    const t = resetTransition(doc.state, { type: 'device_ack', ack: p });
    if (t.changed) {
      const set: Partial<ResetDoc> = { state: t.next, updatedAt: new Date(), message: t.message };
      if (p.outcome === 'applied') {
        set.newGeneration = p.generation;
        set.newSessionId = p.sessionId;
      }
      await this.db.c.resets.updateOne({ _id: doc._id }, { $set: set });
      if (t.next === 'failed') await this.devices.update(env.deviceId, { activeResetId: null });
    }
    if (p.outcome === 'applied') {
      const dev = await this.devices.get(env.deviceId);
      if (dev && p.generation >= dev.activeGeneration) {
        const set: Partial<DeviceDoc> = { activeGeneration: p.generation };
        if (p.generation > dev.activeGeneration || dev.activeSessionId === null || p.sessionId > dev.activeSessionId) set.activeSessionId = p.sessionId;
        await this.devices.update(env.deviceId, set);
      }
    }
    const fresh = (await this.db.c.resets.findOne({ _id: doc._id }))!;
    if (t.changed) await this.live.reset(fresh);
    if (t.runCleanup) await this.runCleanup(fresh);
    await this.live.status(env.deviceId);
  }

  /**
   * Deletes every pre-reset monitoring record of the device in MongoDB (all generations older
   * than the acknowledged new generation). Idempotent and resumable: re-running only deletes
   * data that is still older than the boundary, so new-generation records always survive.
   */
  async runCleanup(r: ResetDoc): Promise<void> {
    if (r.state !== 'device_applied' || r.newGeneration === null) return;
    const boundary = r.newGeneration;
    try {
      const tel = await this.db.c.telemetry.deleteMany({ deviceId: r.deviceId, generation: { $lt: boundary } });
      const fc = await this.db.c.forecasts.deleteMany({ deviceId: r.deviceId, generation: { $lt: boundary } });
      const dev = await this.devices.get(r.deviceId);
      if (dev?.liveKey && dev.liveKey.generation < boundary) await this.devices.update(r.deviceId, { liveKey: null });
      const t = resetTransition('device_applied', { type: 'cleanup_done' });
      const prev = r.cleanup ?? { telemetryDeleted: 0, forecastsDeleted: 0, completedAt: null };
      await this.db.c.resets.updateOne({ _id: r._id, state: 'device_applied' }, {
        $set: {
          state: t.next, message: t.message, updatedAt: new Date(),
          cleanup: { telemetryDeleted: prev.telemetryDeleted + tel.deletedCount, forecastsDeleted: prev.forecastsDeleted + fc.deletedCount, completedAt: new Date() },
        },
      });
      const devAfter = await this.devices.get(r.deviceId);
      if (devAfter?.activeResetId === r._id) await this.devices.update(r.deviceId, { activeResetId: null });
      // Invalidate retained pre-reset live state unless new-generation data already replaced it.
      const d = (await this.devices.get(r.deviceId))!;
      if (!d.liveKey) await this.live.telemetry(r.deviceId, boundary, null);
      const fcNew = d.activeSessionId === null ? null
        : await this.db.c.forecasts.findOne({ deviceId: r.deviceId, generation: d.activeGeneration, sessionId: d.activeSessionId });
      await this.live.forecast(r.deviceId, d.activeGeneration, d.activeSessionId, fcNew);
      await this.live.reset((await this.db.c.resets.findOne({ _id: r._id }))!);
      await this.live.status(r.deviceId);
      this.log.info({ resetId: r._id, telemetryDeleted: tel.deletedCount, forecastsDeleted: fc.deletedCount }, 'water replacement reset applied');
    } catch (err) {
      const t = resetTransition('device_applied', { type: 'cleanup_failed', message: (err as Error).message });
      await this.db.c.resets.updateOne({ _id: r._id }, { $set: { message: t.message, updatedAt: new Date() } }).catch(() => undefined);
      this.log.error({ err, resetId: r._id }, 'reset cleanup failed; will retry');
    }
  }

  // ------------------------------------------------------------------ retries & connectivity

  /** Called when a device transitions to online: re-send pending commands with their same ids. */
  async onDeviceOnline(deviceId: string): Promise<void> {
    const dev = await this.devices.get(deviceId);
    if (!dev) return;
    if (dev.activeResetId) {
      const r = await this.db.c.resets.findOne({ _id: dev.activeResetId });
      if (r?.state === 'pending') await this.sendReset(r);
    }
    if (dev.pendingConfig?.state === 'pending' && dev.pendingConfig.profileId) {
      await this.sendConfig(deviceId, dev.pendingConfig.requestId, dev.pendingConfig.profileId, dev.pendingConfig.approvedHorizonDays);
    }
  }

  /** Periodic maintenance: resume interrupted cleanups, retry resets, publish connectivity changes. */
  async tick(): Promise<void> {
    const now = new Date();
    for (const r of await this.db.c.resets.find({ state: 'device_applied' }).toArray()) await this.runCleanup(r);
    for (const deviceId of this.cfg.deviceIds) {
      const dev = await this.devices.get(deviceId);
      if (!dev) continue;
      const online = computeOnline(dev, now, this.cfg.offlineAfterSec);
      if (this.lastOnline.get(deviceId) !== online) {
        this.lastOnline.set(deviceId, online);
        await this.live.status(deviceId);
      }
      if (online && dev.activeResetId) {
        const r = await this.db.c.resets.findOne({ _id: dev.activeResetId });
        if (r?.state === 'pending' && (!r.lastSentAt || now.getTime() - r.lastSentAt.getTime() >= this.cfg.commandRetrySec * 1000)) {
          await this.sendReset(r);
        }
      }
    }
  }

  start(): void {
    const run = () => this.tick().catch((err) => this.log.error({ err }, 'maintenance tick failed'));
    void run();
    this.timer = setInterval(run, Math.min(this.cfg.commandRetrySec, 30) * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async requireDevice(deviceId: string): Promise<DeviceDoc> {
    if (!this.cfg.deviceIds.includes(deviceId)) throw new CommandError(404, 'not_found', 'unknown device');
    const dev = await this.devices.get(deviceId);
    if (!dev) throw new CommandError(409, 'conflict', 'device has not connected yet; its generation is unknown');
    return dev;
  }
}
