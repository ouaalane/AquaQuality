import assert from 'node:assert/strict';
import { test } from 'node:test';
import { payloadHash, stableStringify } from '../../src/equivalence.js';
import {
  computeOnline, expectedRecordId, forecastDecision, forecastIdMatches, forecastSessionVerdict, generationVerdict, isForecastStale,
  isNewerLive, resetTransition, summaryIdValid,
} from '../../src/logic.js';
import type { ResetAckPayload } from '../../src/types.js';

test('stable hashing ignores key order but not values', () => {
  assert.equal(stableStringify({ b: 1, a: [1, { y: 2, x: 1 }] }), '{"a":[1,{"x":1,"y":2}],"b":1}');
  assert.equal(payloadHash({ a: 1, b: 2 }), payloadHash({ b: 2, a: 1 }));
  assert.notEqual(payloadHash({ a: 1 }), payloadHash({ a: 1.0001 }));
});

test('identifier formats', () => {
  assert.equal(expectedRecordId('aqua-01', 12), 'aqua-01:12');
  assert.ok(forecastIdMatches('aqua-01', { forecastId: 'aqua-01:g2:s7:f3', generation: 2, sessionId: 7, forecastSeq: 3 }));
  assert.ok(!forecastIdMatches('aqua-01', { forecastId: 'aqua-01:g1:s7:f3', generation: 2, sessionId: 7, forecastSeq: 3 }));
  assert.ok(summaryIdValid('aqua-01', 'aqua-01:S5'));
  assert.ok(!summaryIdValid('aqua-01', 'aqua-02:S5'));
  assert.ok(!summaryIdValid('aqua-01', 'aqua-01:Sx'));
});

test('generation verdict: older generations are obsolete after a reset', () => {
  assert.equal(generationVerdict(1, 2), 'obsolete');
  assert.equal(generationVerdict(2, 2), 'current');
  assert.equal(generationVerdict(3, 2), 'newer');
  assert.equal(generationVerdict(1, null), 'current');
});

test('live state only moves forward (backfill never overwrites fresher state)', () => {
  assert.ok(isNewerLive(null, { generation: 1, seq: 5 }));
  assert.ok(isNewerLive({ generation: 1, seq: 5 }, { generation: 1, seq: 6 }));
  assert.ok(!isNewerLive({ generation: 1, seq: 6 }, { generation: 1, seq: 5 }));
  assert.ok(!isNewerLive({ generation: 1, seq: 6 }, { generation: 1, seq: 6 }));
  assert.ok(isNewerLive({ generation: 1, seq: 900 }, { generation: 2, seq: 1 }));
  assert.ok(!isNewerLive({ generation: 2, seq: 1 }, { generation: 1, seq: 900 }));
});

test('forecast latest-only decisions', () => {
  assert.equal(forecastDecision(null, { forecastSeq: 1, payloadHash: 'a' }), 'insert');
  assert.equal(forecastDecision({ forecastSeq: 1, payloadHash: 'a' }, { forecastSeq: 2, payloadHash: 'b' }), 'replace');
  assert.equal(forecastDecision({ forecastSeq: 2, payloadHash: 'b' }, { forecastSeq: 1, payloadHash: 'a' }), 'obsolete');
  assert.equal(forecastDecision({ forecastSeq: 2, payloadHash: 'b' }, { forecastSeq: 2, payloadHash: 'b' }), 'duplicate');
  assert.equal(forecastDecision({ forecastSeq: 2, payloadHash: 'b' }, { forecastSeq: 2, payloadHash: 'c' }), 'conflict');
  assert.equal(forecastSessionVerdict(3, 4), 'obsolete');
  assert.equal(forecastSessionVerdict(4, 4), 'current');
  assert.equal(forecastSessionVerdict(4, null), 'current');
});

const ack = (outcome: ResetAckPayload['outcome']): ResetAckPayload => ({ resetId: 'r1', outcome, reason: outcome === 'rejected' ? 'generation_mismatch' : null, previousGeneration: 1, generation: 2, sessionId: 9 });

test('reset state machine', () => {
  let t = resetTransition('pending', { type: 'device_ack', ack: ack('in_progress') });
  assert.deepEqual([t.next, t.runCleanup], ['pending', false]);
  t = resetTransition('pending', { type: 'device_ack', ack: ack('applied') });
  assert.deepEqual([t.next, t.runCleanup, t.changed], ['device_applied', true, true]);
  t = resetTransition('device_applied', { type: 'cleanup_failed', message: 'x' });
  assert.equal(t.next, 'device_applied');
  t = resetTransition('device_applied', { type: 'cleanup_done' });
  assert.equal(t.next, 'applied');
  // duplicate ack after completion: no change, no new deletion
  t = resetTransition('applied', { type: 'device_ack', ack: ack('applied') });
  assert.deepEqual([t.next, t.runCleanup, t.changed], ['applied', false, false]);
  t = resetTransition('pending', { type: 'device_ack', ack: ack('rejected') });
  assert.equal(t.next, 'failed');
  assert.match(t.message ?? '', /generation_mismatch/);
  // cleanup_done in any state other than device_applied is ignored
  assert.equal(resetTransition('pending', { type: 'cleanup_done' }).changed, false);
});

test('connectivity uses status + freshness (retained status is not proof of connectivity)', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  assert.equal(computeOnline({ statusOnline: true, lastSeenAt: new Date('2026-11-27T09:59:00Z') }, now, 180), true);
  assert.equal(computeOnline({ statusOnline: true, lastSeenAt: new Date('2026-11-27T09:50:00Z') }, now, 180), false);
  assert.equal(computeOnline({ statusOnline: false, lastSeenAt: new Date('2026-11-27T09:59:59Z') }, now, 180), false);
  assert.equal(computeOnline(null, now, 180), false);
});

test('forecast staleness', () => {
  const now = new Date('2026-11-27T10:00:00Z');
  assert.equal(isForecastStale('2026-11-27T09:45:00.000Z', now, 2700), false);
  assert.equal(isForecastStale('2026-11-27T09:00:00.000Z', now, 2700), true);
  assert.equal(isForecastStale(null, now, 2700), true);
});
