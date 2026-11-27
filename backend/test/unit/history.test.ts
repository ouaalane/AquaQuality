import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoResolution, classifySummary, computeGaps, mergeHistory, rawRecordToBucket, type SummaryInput } from '../../src/history.js';
import type { Param, SummaryParam } from '../../src/types.js';

const T0 = Date.parse('2026-11-01T00:00:00.000Z');
const MIN = 60_000;

function ok(v: number) {
  return { value: v, status: 'ok' };
}
function raw(i: number, ph: number) {
  return rawRecordToBucket(`aqua-01:${i}`, T0 + i * MIN, { ph: ok(ph), temperature: ok(25), tds: { value: null, status: 'uncalibrated' }, turbidity: ok(3) } as Record<Param, { value: number | null; status: string }>, 'normal');
}
function sp(mean: number | null, n: number, min = mean, max = mean): SummaryParam {
  return { mean, min, max, validCount: n, invalidCount: 0 };
}
function summary(id: string, fromMin: number, toMin: number, recordCount: number, rawCoverageCount: number, phMean: number, worst: SummaryInput['worstSeverity'] = 'normal'): SummaryInput {
  return {
    summaryId: id, from: T0 + fromMin * MIN, to: T0 + toMin * MIN, recordCount, rawCoverageCount,
    params: { ph: sp(phMean, recordCount, phMean - 0.1, phMean + 0.5), temperature: sp(25, recordCount), tds: sp(null, 0), turbidity: sp(3, recordCount) },
    worstSeverity: worst,
  };
}

test('summary classification against raw coverage', () => {
  assert.equal(classifySummary(summary('s', 0, 15, 15, 0, 7)), 'clean');
  assert.equal(classifySummary(summary('s', 0, 15, 15, 15, 7)), 'covered');
  assert.equal(classifySummary(summary('s', 0, 15, 15, 4, 7)), 'unreconciled');
});

test('raw resolution: raw points kept, covered summary skipped, partial overlap marked separately', () => {
  const out = mergeHistory({
    rawBuckets: [raw(0, 7.0), raw(1, 7.2)],
    summaries: [summary('aqua-01:S1', 0, 2, 2, 2, 7.1), summary('aqua-01:S2', 30, 45, 15, 3, 6.0)],
    resolutionMs: 0, from: T0, to: T0 + 60 * MIN, rawGapMs: 150_000,
  });
  assert.equal(out.skippedSummaries, 1);
  assert.equal(out.points.length, 3);
  const s2 = out.points.find((p) => p.summaryId === 'aqua-01:S2')!;
  assert.equal(s2.overlapUnreconciled, true);
  assert.equal(s2.source, 'summary');
  // never expanded into fabricated minute samples
  assert.equal(out.points.filter((p) => p.source === 'raw').length, 2);
  assert.equal(out.points[0]!.params.tds.mean, null);
});

test('aggregation uses count-weighted means and keeps extrema; clean summary merges into its bucket', () => {
  const rawBuckets = [];
  for (let i = 0; i < 10; i++) rawBuckets.push(raw(i, 7.0)); // 10 raw minutes at 7.0
  // summary covering minutes 10..15 (5 records, mean 8.0, max 8.5) fits inside the first 15-minute bucket
  const out = mergeHistory({
    rawBuckets: rawBuckets.map((b) => ({ ...b, t0: T0, t1: T0 + 15 * MIN })),
    summaries: [summary('aqua-01:S3', 10, 15, 5, 0, 8.0, 'critical')],
    resolutionMs: 15 * MIN, from: T0, to: T0 + 15 * MIN, rawGapMs: 150_000,
  });
  assert.equal(out.points.length, 1);
  const p = out.points[0]!;
  assert.equal(p.source, 'aggregate');
  assert.equal(p.count, 15);
  assert.ok(Math.abs(p.params.ph.mean! - (10 * 7.0 + 5 * 8.0) / 15) < 1e-9); // not mean-of-means (7.5)
  assert.equal(p.params.ph.max, 8.5);
  assert.equal(p.params.ph.min, 7.0);
  assert.equal(p.worstSeverity, 'critical'); // critical excursion not averaged away
});

test('summary wider than the bucket is returned as its own interval, not split', () => {
  const out = mergeHistory({
    rawBuckets: [], summaries: [summary('aqua-01:S4', 0, 120, 110, 0, 7.3)],
    resolutionMs: 15 * MIN, from: T0, to: T0 + 120 * MIN, rawGapMs: 150_000,
  });
  assert.equal(out.points.length, 1);
  assert.equal(out.points[0]!.source, 'summary');
  assert.equal(out.points[0]!.t1, new Date(T0 + 120 * MIN).toISOString());
});

test('gaps are reported, small jitter is not', () => {
  const g = computeGaps([[T0, T0 + MIN], [T0 + 2 * MIN, T0 + 3 * MIN], [T0 + 30 * MIN, T0 + 31 * MIN]], T0, T0 + 40 * MIN, 150_000);
  assert.equal(g.length, 2);
  assert.equal(g[0]!.from, new Date(T0 + 3 * MIN).toISOString());
  assert.equal(g[0]!.to, new Date(T0 + 30 * MIN).toISOString());
  assert.equal(g[1]!.to, new Date(T0 + 40 * MIN).toISOString());
  assert.equal(computeGaps([], T0, T0 + 60 * MIN, 150_000).length, 1);
});

test('auto resolution picks the finest resolution within the point budget', () => {
  assert.equal(autoResolution(T0, T0 + 60 * MIN, 2000), 'raw');
  assert.equal(autoResolution(T0, T0 + 6 * 86_400_000, 2000), '5m'); // 1728 buckets
  assert.equal(autoResolution(T0, T0 + 7 * 86_400_000, 2000), '15m'); // 2016 five-minute buckets would exceed
  assert.equal(autoResolution(T0, T0 + 60 * 86_400_000, 2000), '1h');
  assert.equal(autoResolution(T0, T0 + 120 * 86_400_000, 2000), '1d');
});
