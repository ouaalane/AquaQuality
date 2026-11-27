// Formatting helpers and shared constants (no DOM state).

export const PARAMS = [
  { key: 'ph', label: 'pH', unit: 'pH', unitLabel: '', icon: 'i-ph', digits: 2 },
  { key: 'temperature', label: 'Temperature', unit: 'degC', unitLabel: '°C', icon: 'i-temp', digits: 1 },
  { key: 'tds', label: 'TDS', unit: 'ppm', unitLabel: 'ppm', icon: 'i-tds', digits: 0 },
  { key: 'turbidity', label: 'Turbidity', unit: 'NTU', unitLabel: 'NTU', icon: 'i-turbidity', digits: 1 },
];

export const UNIT_LABEL = { pH: '', degC: '°C', ppm: 'ppm', NTU: 'NTU', '%': '%', mV: 'mV' };

export const STATUS_TEXT = {
  ok: 'Valid',
  unconfigured: 'Not configured',
  uncalibrated: 'Uncalibrated',
  invalid: 'Invalid reading',
  saturated: 'Signal saturated',
  disconnected: 'Not detected',
  out_of_range: 'Outside verified range',
  missing: 'No sample',
};

export const SEVERITY_TEXT = {
  normal: 'Normal', warning: 'Warning', critical: 'Critical', unknown: 'Unknown',
  fault: 'Fault', info: 'Info',
};

export const SEVERITY_RANK = { info: 0, normal: 0, warning: 1, unknown: 2, fault: 2, critical: 3 };

export const FIS_TEXT = {
  ok: 'Inference complete',
  incomplete_input: 'Incomplete input — score withheld',
  zero_activation: 'No rule activated — score withheld',
};

export const FORECAST_REASON_TEXT = {
  insufficient_history: 'Not enough contiguous valid history yet (at least 1 day of 15-minute buckets is needed).',
  time_unknown: 'Device clock not synchronised; time-aligned forecasting is paused.',
  sensor_unavailable: 'One or more required sensors are unavailable.',
  model_not_fitted: 'Forecast model has not been fitted yet.',
  stale_model: 'Forecast model is stale.',
  session_changed: 'Monitoring session changed; forecasting restarted.',
  numerical_failure: 'Forecast computation failed numerically.',
  reset_pending: 'Water replacement reset in progress.',
};

export const LEVEL_TEXT = { low: 'Low', normal: 'Normal', unknown: 'Unknown' };

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function num(v, digits = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function unitLabel(u) { return UNIT_LABEL[u] ?? u ?? ''; }

export function parseTime(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export function fmtTime(iso, withDate = true) {
  const t = typeof iso === 'number' ? iso : parseTime(iso);
  if (t === null) return '—';
  const d = new Date(t);
  const opts = withDate
    ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' };
  return d.toLocaleString(undefined, opts);
}

export function fmtAgo(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
}

export function fmtHorizon(hours) {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return '—';
  if (hours < 48) return `${num(hours, hours % 1 ? 1 : 0)} h`;
  const d = hours / 24;
  return `${num(d, d % 1 ? 1 : 0)} days`;
}

export function fmtBytes(b) {
  if (!Number.isFinite(b)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0; let v = b;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 100 || i === 0 ? 0 : 1)} ${u[i]}`;
}

/** Lexicographic compare of numeric ordering keys, e.g. [generation, sessionId, seq]. */
export function cmpKey(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? -1; const y = b[i] ?? -1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

export function worst(sevs) {
  let best = null;
  for (const s of sevs) if (s && (best === null || (SEVERITY_RANK[s] ?? 0) > (SEVERITY_RANK[best] ?? 0))) best = s;
  return best;
}

// Stable diagnostic codes (contracts/README.md §3.1) -> short human text.
export const CODE_TEXT = {
  PH_TOO_LOW: 'pH too low', PH_TOO_HIGH: 'pH too high',
  TEMP_TOO_LOW: 'Temperature too low', TEMP_TOO_HIGH: 'Temperature too high',
  TDS_TOO_LOW: 'TDS too low', TDS_TOO_HIGH: 'TDS too high',
  TURBIDITY_TOO_HIGH: 'Turbidity too high', TURBIDITY_TOO_LOW: 'Turbidity too low',
  LEVEL_LOW: 'Water level low', LEVEL_UNKNOWN: 'Water level unknown',
  SENSOR_INVALID: 'Sensor reading invalid', SENSOR_UNCONFIGURED: 'Sensor not configured',
  SENSOR_UNCALIBRATED: 'Sensor not calibrated', SENSOR_SATURATED: 'Sensor saturated',
  SENSOR_DISCONNECTED: 'Sensor disconnected', SENSOR_OUT_OF_RANGE: 'Outside verified sensor range',
  SENSOR_RANGE_INSUFFICIENT: 'Sensor range may be insufficient', FIS_ZERO_ACTIVATION: 'No fuzzy rule activated',
  FIS_INCOMPLETE_INPUT: 'Incomplete input', STORAGE_FAULT: 'Storage fault',
};
/** "TEMP_TOO_HIGH, PH_TOO_HIGH" -> "Temperature too high, pH too high"; free text passes through. */
export function reasonText(reason) {
  if (!reason) return '';
  const parts = String(reason).split(/\s*,\s*/);
  return parts.every((p) => /^[A-Z_]+$/.test(p)) ? parts.map((p) => CODE_TEXT[p] || p).join(', ') : String(reason);
}
