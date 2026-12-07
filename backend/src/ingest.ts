import type { FastifyBaseLogger } from 'fastify';
import type { AppConfig } from './config.js';
import { isDuplicateKeyError, type Database } from './db.js';
import { forecastProblem, hasImpossibleTime, type Validator } from './validation.js';

export type Outcome = 'stored' | 'duplicate' | 'not_newer' | 'ignored' | 'invalid';

/**
 * Device -> backend messages (telemetry, forecast, status) and the two operator actions that
 * delete data. Everything is stored in MongoDB; the backend never computes a forecast.
 * The caller runs all of these one at a time (see app.ts), so they never interleave.
 */
export class Ingestor {
  constructor(
    private readonly cfg: AppConfig,
    private readonly db: Database,
    private readonly validator: Validator,
    private readonly log: FastifyBaseLogger,
  ) {}

  async handle(topic: string, payload: Buffer, retained = false): Promise<Outcome> {
    const m = /^aqua\/([a-z0-9-]{1,32})\/(telemetry|forecast|status)$/.exec(topic);
    if (!m || payload.length === 0) return 'ignored'; // empty payload = cleared retained message
    const deviceId = m[1]!;
    const kind = m[2] as 'telemetry' | 'forecast' | 'status';
    if (!this.cfg.deviceIds.includes(deviceId)) {
      this.log.warn({ topic }, 'message from an unknown device ignored');
      return 'ignored';
    }

    let msg: any;
    try {
      msg = JSON.parse(payload.toString('utf8'));
    } catch {
      msg = undefined;
    }
    const problem = msg === undefined ? 'not JSON'
      : this.validator.check(kind, msg)
        ?? (msg.deviceId !== deviceId ? 'deviceId does not match the topic' : null)
        ?? (hasImpossibleTime(msg) ? 'impossible date or time' : null)
        ?? (kind === 'forecast' ? forecastProblem(msg) : null);
    if (problem) {
      this.log.warn({ topic, problem }, 'invalid message dropped');
      return 'invalid';
    }

    const now = new Date();
    // A retained message replayed by the broker (backend restart/reconnect) is old news: it must not
    // make the device look "seen just now".
    const dev = retained
      ? await this.db.devices.findOne({ _id: deviceId })
      : await this.db.devices.findOneAndUpdate(
        { _id: deviceId }, { $set: { lastSeenAt: now } }, { upsert: true, returnDocument: 'after' },
      );
    if (kind === 'status') {
      // The last will only says {deviceId, online:false}: keep the other fields of the last status.
      const status = msg.firmware === undefined ? { ...dev?.status, ...msg } : msg;
      await this.db.devices.updateOne({ _id: deviceId }, { $set: retained ? { status } : { status, statusAt: now } }, { upsert: true });
      return 'stored';
    }

    if (kind === 'telemetry') {
      const time = new Date(msg.time);
      // A reading measured before "water replaced" describes the old water: never restore it.
      if (dev?.resetAt && time < dev.resetAt) return this.skip(topic, 'measured before the water was replaced');
      try {
        await this.db.telemetry.insertOne({ deviceId, time, receivedAt: now, data: msg });
        return 'stored';
      } catch (err) {
        if (isDuplicateKeyError(err)) return 'duplicate'; // re-sent from the SD outbox
        throw err;
      }
    }

    // forecast
    // originTime is null in an unavailable forecast: use the start of its hour, so the available
    // forecast of that same hour (originTime = hour start) ties and then wins by createdAt.
    const originTime = msg.originTime ? new Date(msg.originTime) : startOfHour(new Date(msg.createdAt));
    const createdAt = new Date(msg.createdAt);
    if (dev?.resetAt && createdAt < dev.resetAt) return this.skip(topic, 'created before the water was replaced');
    if (dev?.profileChangedAt && (msg.profileId !== dev.profileId || createdAt < dev.profileChangedAt)) {
      return this.skip(topic, 'created for the previous profile');
    }
    // Keep only the latest forecast: replace the stored one only if it is older (originTime, then
    // createdAt). If the stored one is newer or the same, the filter does not match, the upsert
    // tries to insert the same _id and fails: an older forecast never overwrites a newer one.
    try {
      await this.db.forecasts.replaceOne(
        { _id: deviceId, $or: [{ originTime: { $lt: originTime } }, { originTime, createdAt: { $lt: createdAt } }] },
        { originTime, createdAt, receivedAt: now, data: msg },
        { upsert: true },
      );
      return 'stored';
    } catch (err) {
      if (isDuplicateKeyError(err)) return 'not_newer';
      throw err;
    }
  }

  /** POST /api/water-replaced: forget the old water and refuse delayed messages about it. */
  async waterReplaced(deviceId: string): Promise<void> {
    await this.db.devices.updateOne({ _id: deviceId }, { $set: { resetAt: wholeSecond() } }, { upsert: true });
    await this.db.telemetry.deleteMany({ deviceId });
    await this.db.forecasts.deleteOne({ _id: deviceId });
  }

  /** POST /api/profile: the stored forecast was computed for the old profile. */
  async profileRequested(deviceId: string, profileId: string): Promise<void> {
    await this.db.devices.updateOne({ _id: deviceId }, { $set: { profileId, profileChangedAt: wholeSecond() } }, { upsert: true });
    await this.db.forecasts.deleteOne({ _id: deviceId });
  }

  private skip(topic: string, why: string): Outcome {
    this.log.info({ topic, why }, 'message ignored');
    return 'ignored';
  }
}

/** 10:42:17 -> 10:00:00 (UTC). */
function startOfHour(d: Date): Date {
  return new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);
}

/** Device times have a 1 s resolution: a message created in the same second as an action is accepted. */
function wholeSecond(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}
