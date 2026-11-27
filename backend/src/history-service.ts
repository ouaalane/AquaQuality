import type { Database, SummaryTelemetryDoc } from './db.js';
import { autoResolution, mergeHistory, RESOLUTIONS, rawRecordToBucket, SEVERITY_RANK, type RawBucket, type SummaryInput } from './history.js';
import { PARAMS, type DeviceDoc, type Param, type Severity } from './types.js';

export interface HistoryQuery {
  from?: string;
  to?: string;
  resolution?: string;
  sessionId?: string;
  limit?: string;
  cursor?: string;
}

export class HistoryError extends Error {
  constructor(readonly code: string, message: string) {
    super(message);
  }
}

const MAX_SPAN_MS = 400 * 86_400_000;
const MAX_SUMMARIES = 5000;

/** GET /api/history implementation for the active generation of one device. */
export async function queryHistory(db: Database, dev: DeviceDoc, q: HistoryQuery, rawGapMs: number, resetPending: boolean): Promise<Record<string, unknown>> {
  const now = Date.now();
  const to = q.to ? Date.parse(q.to) : now;
  const from = q.from ? Date.parse(q.from) : to - 86_400_000;
  if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) throw new HistoryError('bad_request', 'from must be before to');
  if (to - from > MAX_SPAN_MS) throw new HistoryError('bad_request', 'range too large (max 400 days)');
  const limit = Math.min(10_000, Math.max(1, q.limit ? Number(q.limit) : 2000));
  const resolution = !q.resolution || q.resolution === 'auto' ? autoResolution(from, to, limit) : q.resolution;
  const resolutionMs = RESOLUTIONS[resolution];
  if (resolutionMs === undefined) throw new HistoryError('bad_request', 'unknown resolution');
  if (resolutionMs > 0 && (to - from) / resolutionMs > limit) throw new HistoryError('bad_request', 'too many buckets for limit; choose a coarser resolution');

  const base = {
    deviceId: dev._id, generation: dev.activeGeneration, from: new Date(from).toISOString(), to: new Date(to).toISOString(), resolution,
  };
  if (resetPending) {
    // While a water replacement reset is pending, pre-reset history is not presented as current.
    return { ...base, points: [], gaps: [], nextCursor: null, notice: 'reset_pending' };
  }

  const match: Record<string, unknown> = { deviceId: dev._id, generation: dev.activeGeneration };
  if (q.sessionId !== undefined) match.sessionId = Number(q.sessionId);

  let rawBuckets: RawBucket[];
  let nextCursor: string | null = null;
  let effectiveTo = to;
  if (resolutionMs === 0) {
    const start = q.cursor ? Date.parse(q.cursor) : from;
    const timeFilter = q.cursor ? { $gt: new Date(start), $lt: new Date(to) } : { $gte: new Date(from), $lt: new Date(to) };
    type RawRow = {
      recordId: string;
      time: Date;
      data: { measurements: Record<Param, { value: number | null; status: string }>; assessment: { severity: Severity } };
    };
    const docs = (await db.c.telemetry
      .find({ ...match, kind: 'raw', time: timeFilter }, { projection: { recordId: 1, time: 1, 'data.measurements': 1, 'data.assessment.severity': 1 } })
      .sort({ time: 1, seq: 1 })
      .limit(limit + 1)
      .toArray()) as unknown as RawRow[];
    if (docs.length > limit) {
      docs.length = limit;
      const last = docs[docs.length - 1]!;
      nextCursor = last.time.toISOString();
      effectiveTo = last.time.getTime() + 60_000;
    }
    rawBuckets = docs.map((d) => rawRecordToBucket(d.recordId, d.time.getTime(), d.data.measurements, d.data.assessment.severity));
  } else {
    rawBuckets = await aggregateRaw(db, match, from, to, resolutionMs);
  }

  const summaryDocs = (await db.c.telemetry
    .find({ ...match, kind: 'summary', from: { $lt: new Date(effectiveTo) }, to: { $gt: new Date(q.cursor && resolutionMs === 0 ? Date.parse(q.cursor) : from) } })
    .sort({ from: 1 })
    .limit(MAX_SUMMARIES)
    .toArray()) as SummaryTelemetryDoc[];
  const summaries: SummaryInput[] = [];
  for (const s of summaryDocs) {
    const rawCoverageCount = await db.c.telemetry.countDocuments({
      deviceId: dev._id, kind: 'raw', generation: s.generation, sessionId: s.sessionId, seq: { $gte: s.firstSeq, $lte: s.lastSeq },
    });
    summaries.push({
      summaryId: s.summaryId, from: s.from.getTime(), to: s.to.getTime(), recordCount: s.data.recordCount,
      rawCoverageCount, params: s.data.params, worstSeverity: s.data.worstSeverity,
    });
  }

  const merged = mergeHistory({ rawBuckets, summaries, resolutionMs, from: q.cursor && resolutionMs === 0 ? Date.parse(q.cursor) : from, to: effectiveTo, rawGapMs });
  const timeUnknownCount = await db.c.telemetry.countDocuments({ ...match, kind: 'raw', time: null });
  return { ...base, points: merged.points, gaps: merged.gaps, nextCursor, skippedSummaries: merged.skippedSummaries, timeUnknownCount };
}

/** Server-side downsampling: count-weighted sums, min/max and worst severity per UTC-aligned bucket. */
async function aggregateRaw(db: Database, match: Record<string, unknown>, from: number, to: number, res: number): Promise<RawBucket[]> {
  const group: Record<string, unknown> = {
    _id: { $subtract: [{ $toLong: '$time' }, { $mod: [{ $toLong: '$time' }, res] }] },
    count: { $sum: 1 },
    tFirst: { $min: '$time' },
    tLast: { $max: '$time' },
    worst: {
      $max: {
        $switch: {
          branches: [
            { case: { $eq: ['$data.assessment.severity', 'critical'] }, then: SEVERITY_RANK.critical },
            { case: { $eq: ['$data.assessment.severity', 'warning'] }, then: SEVERITY_RANK.warning },
            { case: { $eq: ['$data.assessment.severity', 'unknown'] }, then: SEVERITY_RANK.unknown },
          ],
          default: SEVERITY_RANK.normal,
        },
      },
    },
  };
  for (const p of PARAMS) {
    const ok = { $and: [{ $eq: [`$data.measurements.${p}.status`, 'ok'] }, { $isNumber: `$data.measurements.${p}.value` }] };
    group[`${p}_sum`] = { $sum: { $cond: [ok, `$data.measurements.${p}.value`, 0] } };
    group[`${p}_n`] = { $sum: { $cond: [ok, 1, 0] } };
    group[`${p}_min`] = { $min: { $cond: [ok, `$data.measurements.${p}.value`, null] } };
    group[`${p}_max`] = { $max: { $cond: [ok, `$data.measurements.${p}.value`, null] } };
  }
  const rows = await db.c.telemetry
    .aggregate<Record<string, unknown>>([
      { $match: { ...match, kind: 'raw', time: { $gte: new Date(from), $lt: new Date(to) } } },
      { $group: group },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  return rows.map((r) => {
    const t0 = Number(r._id);
    const params = {} as RawBucket['params'];
    for (const p of PARAMS) {
      params[p] = {
        sum: Number(r[`${p}_sum`] ?? 0),
        validCount: Number(r[`${p}_n`] ?? 0),
        min: (r[`${p}_min`] as number | null) ?? null,
        max: (r[`${p}_max`] as number | null) ?? null,
      };
    }
    return {
      t0, t1: t0 + res, tFirst: (r.tFirst as Date).getTime(), tLast: (r.tLast as Date).getTime(),
      count: Number(r.count), params, worstRank: Number(r.worst ?? 0),
    };
  });
}
