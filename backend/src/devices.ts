import type { Database } from './db.js';
import type { DeviceDoc, Envelope, LiveKey } from './types.js';

/** Device metadata repository (collection `devices`, one document per device id). */
export class DeviceRepo {
  constructor(private readonly db: Database) {}

  get(deviceId: string): Promise<DeviceDoc | null> {
    return this.db.c.devices.findOne({ _id: deviceId });
  }

  /**
   * Creates the device document on first contact. The first generation the backend ever sees
   * becomes the active one; afterwards the generation only moves forward.
   */
  async ensure(deviceId: string, generation: number): Promise<DeviceDoc> {
    const now = new Date();
    await this.db.c.devices.updateOne(
      { _id: deviceId },
      {
        $setOnInsert: {
          activeGeneration: generation, activeSessionId: null, profileId: null, profileVersion: null,
          approvedHorizonDays: null, lastSeenAt: null, lastStatus: null, lastStatusAt: null, statusOnline: false,
          pendingConfig: null, activeResetId: null, lastResetId: null, liveKey: null, createdAt: now, updatedAt: now,
        },
      },
      { upsert: true },
    );
    return (await this.get(deviceId))!;
  }

  /**
   * Records contact with the device and advances generation/session identity from a message
   * envelope. Messages from an older generation only refresh `lastSeenAt`.
   * Returns the updated document.
   */
  async noteEnvelope(env: Envelope): Promise<DeviceDoc> {
    const dev = await this.ensure(env.deviceId, env.generation);
    const now = new Date();
    const set: Partial<DeviceDoc> = { lastSeenAt: now, updatedAt: now };
    if (env.generation > dev.activeGeneration) {
      set.activeGeneration = env.generation;
      set.activeSessionId = env.sessionId;
      set.profileId = env.profileId;
      set.profileVersion = env.profileVersion;
    } else if (env.generation === dev.activeGeneration && (dev.activeSessionId === null || env.sessionId >= dev.activeSessionId)) {
      set.activeSessionId = env.sessionId;
      set.profileId = env.profileId;
      set.profileVersion = env.profileVersion;
    }
    await this.db.c.devices.updateOne({ _id: env.deviceId }, { $set: set });
    return { ...dev, ...set };
  }

  async touch(deviceId: string): Promise<void> {
    await this.db.c.devices.updateOne({ _id: deviceId }, { $set: { lastSeenAt: new Date() } });
  }

  /** Atomically advances the live pointer only if it still equals `expected` (optimistic concurrency). */
  async advanceLiveKey(deviceId: string, expected: LiveKey | null, next: LiveKey): Promise<boolean> {
    const r = await this.db.c.devices.updateOne({ _id: deviceId, liveKey: expected }, { $set: { liveKey: next, updatedAt: new Date() } });
    return r.modifiedCount === 1;
  }

  async update(deviceId: string, set: Partial<DeviceDoc>): Promise<void> {
    await this.db.c.devices.updateOne({ _id: deviceId }, { $set: { ...set, updatedAt: new Date() } });
  }
}
