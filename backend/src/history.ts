/**
 * Pure history merge: combines raw minute data (already bucketed by MongoDB for coarse
 * resolutions) with compacted summaries without double counting and without inventing
 * sub-interval values.
 *
 * Rules (spec §09 "MongoDB retention and history"):
 *  - raw data is preferred wherever it exists;
 *  - a summary whose source coverage is fully present as raw records is skipped;
 *  - a summary with no raw overlap is used as-is (merged into a coarser bucket only when it
 *    fits entirely inside that bucket, otherwise returned as its own interval);
 *  - a summary that partially overlaps raw data is returned as a separate interval marked
 *    `overlapUnreconciled: true` (never split, never expanded into minute samples);
 *  - means are merged count-weighted: sum(mean_i * n_i) / sum(n_i).
 */
import { PARAMS, type Param, type Severity, type SummaryParam } from './types.js';

export const SEVERITY_RANK: Record<Severity, number> = { normal: 0, unknown: 1, warning: 2, critical: 3 };
const RANK_TO_SEVERITY: Severity[] = ['normal', 'unknown', 'warning', 'critical'];

export const RESOLUTIONS: Record<string, number> = {
  raw: 0,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
};

export const RAW_RECORD_SPAN_MS = 60_000;

export interface ParamAcc {
  sum: number;
  validCount: number;
  min: number | null;
  max: number | null;
}

export interface RawBucket {
  /** bucket start (or record time for raw resolution), epoch ms */
  t0: number;
  /** bucket end (exclusive) — equals t0 for raw resolution */
  t1: number;
  /** time of first and last record in the bucket (for gap detection) */
  tFirst: number;
  tLast: number;
  count: number;
  params: Record<Param, ParamAcc>;
  worstRank: number;
  recordId?: string;
}

export interface SummaryInput {
  summaryId: string;
  from: number;
  to: number;
  recordCount: number;
  /** number of raw records stored for the summary's (session, seq range) coverage */
  rawCoverageCount: number;
  params: Record<Param, SummaryParam>;
  worstSeverity: Severity;
}

export interface HistoryPoint {
  t0: string;
  t1: string;
  source: 'raw' | 'summary' | 'aggregate';
  count: number;
  params: Record<Param, { mean: number | null; min: number | null; max: number | null; validCount: number }>;
  worstSeverity: Severity;
  overlapUnreconciled: boolean;
  recordId?: string;
  summaryId?: string;
}

export interface MergeInput {
  rawBuckets: RawBucket[];
  summaries: SummaryInput[];
  resolutionMs: number;
  from: number;
  to: number;
  rawGapMs: number;
}

export interface MergeOutput {
  points: HistoryPoint[];
  gaps: { from: string; to: string }[];
  skippedSummaries: number;
}

export type SummaryClass = 'covered' | 'clean' | 'unreconciled';

export function classifySummary(s: SummaryInput): SummaryClass {
  if (s.rawCoverageCount <= 0) return 'clean';
  if (s.rawCoverageCount >= s.recordCount) return 'covered';
  return 'unreconciled';
}

function emptyAcc(): Record<Param, ParamAcc> {
  return { ph: zero(), temperature: zero(), tds: zero(), turbidity: zero() };
  function zero(): ParamAcc {
    return { sum: 0, validCount: 0, min: null, max: null };
  }
}

function addSummaryParam(acc: ParamAcc, p: SummaryParam): void {
  if (p.validCount <= 0 || p.mean === null) return;
  acc.sum += p.mean * p.validCount;
  acc.validCount += p.validCount;
  if (p.min !== null) acc.min = acc.min === null ? p.min : Math.min(acc.min, p.min);
  if (p.max !== null) acc.max = acc.max === null ? p.max : Math.max(acc.max, p.max);
}

function addAcc(acc: ParamAcc, other: ParamAcc): void {
  if (other.validCount <= 0) return;
  acc.sum += other.sum;
  acc.validCount += other.validCount;
  if (other.min !== null) acc.min = acc.min === null ? other.min : Math.min(acc.min, other.min);
  if (other.max !== null) acc.max = acc.max === null ? other.max : Math.max(acc.max, other.max);
}

function finish(params: Record<Param, ParamAcc>): HistoryPoint['params'] {
  const out = {} as HistoryPoint['params'];
  for (const k of PARAMS) {
    const a = params[k];
    out[k] = { mean: a.validCount > 0 ? a.sum / a.validCount : null, min: a.min, max: a.max, validCount: a.validCount };
  }
  return out;
}

function summaryAcc(s: SummaryInput): Record<Param, ParamAcc> {
  const acc = emptyAcc();
  for (const k of PARAMS) addSummaryParam(acc[k], s.params[k]);
  return acc;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function mergeHistory(input: MergeInput): MergeOutput {
  const { resolutionMs, from, to } = input;
  const points: HistoryPoint[] = [];
  const coverage: [number, number][] = [];
  let skipped = 0;

  interface Agg { t0: number; t1: number; count: number; params: Record<Param, ParamAcc>; worstRank: number; hasSummary: boolean }
  const buckets = new Map<number, Agg>();

  for (const b of input.rawBuckets) {
    coverage.push([b.tFirst, b.tLast + RAW_RECORD_SPAN_MS]);
    if (resolutionMs === 0) {
      points.push({
        t0: iso(b.t0), t1: iso(b.t1), source: 'raw', count: b.count, params: finish(b.params),
        worstSeverity: RANK_TO_SEVERITY[b.worstRank] ?? 'unknown', overlapUnreconciled: false,
        ...(b.recordId ? { recordId: b.recordId } : {}),
      });
      continue;
    }
    const agg = buckets.get(b.t0) ?? { t0: b.t0, t1: b.t1, count: 0, params: emptyAcc(), worstRank: 0, hasSummary: false };
    agg.count += b.count;
    for (const k of PARAMS) addAcc(agg.params[k], b.params[k]);
    agg.worstRank = Math.max(agg.worstRank, b.worstRank);
    buckets.set(b.t0, agg);
  }

  for (const s of input.summaries) {
    const cls = classifySummary(s);
    if (cls === 'covered') {
      skipped++;
      continue;
    }
    coverage.push([s.from, s.to]);
    const rank = SEVERITY_RANK[s.worstSeverity] ?? 1;
    if (cls === 'clean' && resolutionMs > 0) {
      const start = Math.floor(s.from / resolutionMs) * resolutionMs;
      if (s.to - start <= resolutionMs) {
        const agg = buckets.get(start) ?? { t0: start, t1: start + resolutionMs, count: 0, params: emptyAcc(), worstRank: 0, hasSummary: false };
        agg.count += s.recordCount;
        const sa = summaryAcc(s);
        for (const k of PARAMS) addAcc(agg.params[k], sa[k]);
        agg.worstRank = Math.max(agg.worstRank, rank);
        agg.hasSummary = true;
        buckets.set(start, agg);
        continue;
      }
    }
    points.push({
      t0: iso(s.from), t1: iso(s.to), source: 'summary', count: s.recordCount, params: finish(summaryAcc(s)),
      worstSeverity: s.worstSeverity, overlapUnreconciled: cls === 'unreconciled', summaryId: s.summaryId,
    });
  }

  for (const agg of buckets.values()) {
    points.push({
      t0: iso(agg.t0), t1: iso(agg.t1), source: 'aggregate', count: agg.count, params: finish(agg.params),
      worstSeverity: RANK_TO_SEVERITY[agg.worstRank] ?? 'unknown', overlapUnreconciled: false,
    });
  }

  points.sort((a, b) => (a.t0 < b.t0 ? -1 : a.t0 > b.t0 ? 1 : 0));
  return { points, gaps: computeGaps(coverage, from, to, input.rawGapMs), skippedSummaries: skipped };
}

/** Reports uncovered spans longer than `gapMs` within [from, to]. */
export function computeGaps(coverage: [number, number][], from: number, to: number, gapMs: number): { from: string; to: string }[] {
  const sorted = coverage.filter(([a, b]) => b > from && a < to).sort((x, y) => x[0] - y[0]);
  const gaps: { from: string; to: string }[] = [];
  let cursor = from;
  for (const [a, b] of sorted) {
    if (a - cursor > gapMs) gaps.push({ from: iso(cursor), to: iso(Math.min(a, to)) });
    cursor = Math.max(cursor, b);
  }
  if (to - cursor > gapMs) gaps.push({ from: iso(cursor), to: iso(to) });
  return gaps;
}

/** Picks the finest resolution whose bucket count stays within `maxPoints`. */
export function autoResolution(from: number, to: number, maxPoints: number): string {
  const span = Math.max(0, to - from);
  if (span / RAW_RECORD_SPAN_MS <= maxPoints) return 'raw';
  for (const r of ['5m', '15m', '1h', '1d'] as const) {
    if (span / RESOLUTIONS[r]! <= maxPoints) return r;
  }
  return '1d';
}

/** Converts one raw telemetry document into a single-record bucket. */
export function rawRecordToBucket(
  recordId: string,
  timeMs: number,
  measurements: Record<Param, { value: number | null; status: string }>,
  severity: Severity,
): RawBucket {
  const params = emptyAcc();
  for (const k of PARAMS) {
    const m = measurements[k];
    if (m && m.status === 'ok' && typeof m.value === 'number') {
      params[k] = { sum: m.value, validCount: 1, min: m.value, max: m.value };
    }
  }
  return { t0: timeMs, t1: timeMs, tFirst: timeMs, tLast: timeMs, count: 1, params, worstRank: SEVERITY_RANK[severity] ?? 1, recordId };
}
