/**
 * Pure decision functions (no I/O) for ingestion ordering, forecast replacement,
 * reset state transitions and connectivity. Unit-tested in test/unit.
 */
import type { DeviceDoc, LiveKey, ResetAckPayload, ResetState } from './types.js';

export function expectedRecordId(deviceId: string, seq: number): string {
  return `${deviceId}:${seq}`;
}

export function forecastIdMatches(deviceId: string, p: { forecastId: string; generation: number; sessionId: number; forecastSeq: number }): boolean {
  return p.forecastId === `${deviceId}:g${p.generation}:s${p.sessionId}:f${p.forecastSeq}`;
}

export function summaryIdValid(deviceId: string, summaryId: string): boolean {
  return summaryId.startsWith(`${deviceId}:S`) && /^\d+$/.test(summaryId.slice(deviceId.length + 2));
}

/**
 * A message/record whose generation is older than the device's active generation belongs to
 * history that was (or is being) deleted by a confirmed water replacement → `obsolete`.
 */
export function generationVerdict(itemGeneration: number, activeGeneration: number | null): 'current' | 'obsolete' | 'newer' {
  if (activeGeneration === null) return 'current';
  if (itemGeneration < activeGeneration) return 'obsolete';
  if (itemGeneration > activeGeneration) return 'newer';
  return 'current';
}

/** True when candidate record is strictly newer than what live state currently shows. */
export function isNewerLive(current: LiveKey | null, cand: LiveKey): boolean {
  if (!current) return true;
  if (cand.generation !== current.generation) return cand.generation > current.generation;
  return cand.seq > current.seq;
}

export type ForecastDecision = 'insert' | 'replace' | 'duplicate' | 'conflict' | 'obsolete';

/** Latest-only forecast replacement within one (device, generation, session). */
export function forecastDecision(
  existing: { forecastSeq: number; payloadHash: string } | null,
  incoming: { forecastSeq: number; payloadHash: string },
): ForecastDecision {
  if (!existing) return 'insert';
  if (incoming.forecastSeq > existing.forecastSeq) return 'replace';
  if (incoming.forecastSeq < existing.forecastSeq) return 'obsolete';
  return incoming.payloadHash === existing.payloadHash ? 'duplicate' : 'conflict';
}

/** A forecast for an older session than the device's active session is superseded. */
export function forecastSessionVerdict(sessionId: number, activeSessionId: number | null): 'current' | 'obsolete' {
  return activeSessionId !== null && sessionId < activeSessionId ? 'obsolete' : 'current';
}

export type ResetEvent =
  | { type: 'device_ack'; ack: ResetAckPayload }
  | { type: 'cleanup_done' }
  | { type: 'cleanup_failed'; message: string };

export interface ResetTransition {
  next: ResetState;
  /** Whether MongoDB cleanup (deletion of generations < newGeneration) must run now. */
  runCleanup: boolean;
  /** Whether this event changed anything (false → duplicate / ignored). */
  changed: boolean;
  message: string | null;
}

/**
 * Reset state machine:
 *   pending --device applied--> device_applied --cleanup done--> applied
 *   pending --device rejected--> failed
 *   device_applied --cleanup failed--> device_applied (retried; never creates another session)
 * Duplicate acks for completed resets never restart deletion.
 */
export function resetTransition(state: ResetState, ev: ResetEvent): ResetTransition {
  switch (ev.type) {
    case 'device_ack': {
      const { outcome, reason } = ev.ack;
      if (state === 'applied') return { next: 'applied', runCleanup: false, changed: false, message: null };
      if (state === 'device_applied') {
        // Repeated device ack while cloud cleanup still running/retrying: re-run cleanup (idempotent).
        return { next: 'device_applied', runCleanup: outcome === 'applied', changed: false, message: null };
      }
      if (state === 'failed') {
        if (outcome === 'applied') return { next: 'device_applied', runCleanup: true, changed: true, message: 'device applied after earlier failure' };
        return { next: 'failed', runCleanup: false, changed: false, message: null };
      }
      // pending
      if (outcome === 'applied') return { next: 'device_applied', runCleanup: true, changed: true, message: 'device cleanup verified; deleting cloud history' };
      if (outcome === 'rejected') return { next: 'failed', runCleanup: false, changed: true, message: `device rejected reset: ${reason ?? 'unspecified'}` };
      return { next: 'pending', runCleanup: false, changed: true, message: 'device cleanup in progress' };
    }
    case 'cleanup_done':
      if (state === 'device_applied') return { next: 'applied', runCleanup: false, changed: true, message: 'water replacement reset complete' };
      return { next: state, runCleanup: false, changed: false, message: null };
    case 'cleanup_failed':
      if (state === 'device_applied') return { next: 'device_applied', runCleanup: false, changed: true, message: `cloud cleanup failed, will retry: ${ev.message}` };
      return { next: state, runCleanup: false, changed: false, message: null };
  }
}

/** Device connectivity: last status says online AND a message was seen recently. */
export function computeOnline(device: Pick<DeviceDoc, 'statusOnline' | 'lastSeenAt'> | null, now: Date, offlineAfterSec: number): boolean {
  if (!device || !device.lastSeenAt) return false;
  if (!device.statusOnline) return false;
  return now.getTime() - device.lastSeenAt.getTime() <= offlineAfterSec * 1000;
}

export function isForecastStale(originTime: string | null, now: Date, staleAfterSec: number): boolean {
  if (!originTime) return true;
  const t = Date.parse(originTime);
  if (!Number.isFinite(t)) return true;
  return now.getTime() - t > staleAfterSec * 1000;
}

export const ALLOWED_HORIZON_DAYS = [7, 10, 15, 20, 30, 60] as const;
