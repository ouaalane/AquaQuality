/** TypeScript views of the wire contract (contracts/README.md). Runtime validation is done by ajv. */

export const PARAMS = ['ph', 'temperature', 'tds', 'turbidity'] as const;
export type Param = (typeof PARAMS)[number];
export type Severity = 'normal' | 'warning' | 'critical' | 'unknown';
export type AckOutcome = 'persisted' | 'duplicate' | 'obsolete' | 'rejected' | 'retry';

export interface Envelope<P = unknown> {
  v: 1;
  kind: string;
  deviceId: string;
  generation: number;
  sessionId: number;
  profileId: string;
  profileVersion: number;
  messageId: string;
  producedAt: string | null;
  bootId: number;
  uptimeMs: number;
  simulated: boolean;
  fw?: string;
  payload: P;
}

export interface Measurement {
  value: number | null;
  unit: string;
  status: string;
  rawMv: number | null;
}

export interface Diagnostic {
  code: string;
  parameter: string | null;
  value: number | null;
  unit: string | null;
  severity: 'info' | 'warning' | 'critical' | 'fault';
  boundary: number | null;
  message: string;
}

export interface TelemetryPayload {
  recordId: string;
  seq: number;
  generation: number;
  sessionId: number;
  profileId: string;
  profileVersion: number;
  time: string | null;
  timeUnknown: boolean;
  timeReconstructed: boolean;
  bootId: number;
  uptimeMs: number;
  measurements: Record<Param, Measurement>;
  waterLevel: { rawMv: number | null; immersionPct: number | null; state: string; status: string };
  assessment: {
    qualityIndex: number | null;
    severity: Severity;
    fisStatus: string;
    rules: { id: string; strength: number }[];
    diagnostics: Diagnostic[];
  };
  alarm: { active: boolean; recoveryCount: number; recoveryRequired: number };
}

export interface SummaryParam {
  mean: number | null;
  min: number | null;
  max: number | null;
  validCount: number;
  invalidCount: number;
}

export interface SummaryPayload {
  summaryId: string;
  generation: number;
  sessionId: number;
  profileId: string;
  profileVersion: number;
  from: string;
  to: string;
  intervalSec: number;
  recordCount: number;
  coverage: { firstSeq: number; lastSeq: number };
  params: Record<Param, SummaryParam>;
  missingCount: number;
  worstSeverity: Severity;
  anomalies: { code: string; count: number }[];
  levelLowCount: number;
}

export interface SyncPayload {
  batchId: string;
  records: TelemetryPayload[];
  summaries: SummaryPayload[];
}

export interface ForecastPayload {
  forecastId: string;
  forecastSeq: number;
  generation: number;
  sessionId: number;
  profileId: string;
  profileVersion: number;
  policyVersion: string;
  status: 'available' | 'unavailable';
  unavailableReason: string | null;
  originTime: string | null;
  createdAt: string | null;
  [k: string]: unknown;
}

export interface StatusPayload {
  online: boolean;
  firmware: string;
  timeSynced: boolean;
  storage: Record<string, unknown>;
  alarm: { active: boolean; recoveryCount: number };
  sensors: Record<string, string>;
  [k: string]: unknown;
}

export interface ConfigAckPayload {
  requestId: string;
  outcome: 'applied' | 'rejected' | 'unchanged';
  reason: string | null;
  profileId: string;
  profileVersion: number;
  sessionId: number;
  generation: number;
  approvedHorizonDays: number;
}

export interface ResetAckPayload {
  resetId: string;
  outcome: 'applied' | 'in_progress' | 'rejected';
  reason: string | null;
  previousGeneration: number;
  generation: number;
  sessionId: number;
}

export interface AckResult {
  id: string;
  outcome: AckOutcome;
  reason: string | null;
  forecastSeq?: number;
}

export type ResetState = 'pending' | 'device_applied' | 'applied' | 'failed';

export interface ResetDoc {
  _id: string; // resetId
  deviceId: string;
  state: ResetState;
  expectedGeneration: number;
  newGeneration: number | null;
  newSessionId: number | null;
  createdAt: Date;
  updatedAt: Date;
  lastSentAt: Date | null;
  attempts: number;
  message: string | null;
  cleanup: { telemetryDeleted: number; forecastsDeleted: number; completedAt: Date | null } | null;
}

export interface PendingConfig {
  requestId: string;
  profileId: string | null;
  approvedHorizonDays: number | null;
  requestedAt: Date;
  lastSentAt: Date | null;
  state: 'pending' | 'rejected';
  reason: string | null;
}

export interface LiveKey {
  generation: number;
  seq: number;
}

export interface DeviceDoc {
  _id: string; // deviceId
  activeGeneration: number;
  activeSessionId: number | null;
  profileId: string | null;
  profileVersion: number | null;
  approvedHorizonDays: number | null;
  lastSeenAt: Date | null;
  lastStatus: StatusPayload | null;
  lastStatusAt: Date | null;
  statusOnline: boolean;
  pendingConfig: PendingConfig | null;
  activeResetId: string | null;
  lastResetId: string | null;
  liveKey: LiveKey | null;
  createdAt: Date;
  updatedAt: Date;
}
