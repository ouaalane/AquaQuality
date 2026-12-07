// Formatting helpers and shared constants (no DOM state).

export const PARAMS = [
  { key: 'ph', label: 'pH', unitLabel: '', icon: 'i-ph', digits: 2 },
  { key: 'temperature', label: 'Temperature', unitLabel: '°C', icon: 'i-temp', digits: 1 },
  { key: 'tds', label: 'TDS', unitLabel: 'ppm', icon: 'i-tds', digits: 0 },
  { key: 'turbidity', label: 'Turbidity', unitLabel: 'NTU', icon: 'i-turbidity', digits: 1 },
];
// Forecast charts also include the water level (in cm, from the level strip).
export const FORECAST_PARAMS = [...PARAMS, { key: 'waterLevel', label: 'Water level', unitLabel: 'cm', icon: 'i-level', digits: 1 }];
export const PARAM_LABEL = { ph: 'pH', temperature: 'Temperature', tds: 'TDS', turbidity: 'Turbidity', waterLevel: 'Water level' };
export const UNIT_OF = { ph: '', temperature: '°C', tds: 'ppm', turbidity: 'NTU', waterLevel: '' };

/** telemetry sensorStatus */
export const STATUS_TEXT = { ok: 'Valid', error: 'Sensor error', missing: 'Not detected' };

export const SEVERITY_TEXT = { normal: 'Normal', warning: 'Warning', critical: 'Critical', fault: 'Fault' };
export const SEVERITY_RANK = { normal: 0, warning: 1, fault: 2, critical: 3 };

export const PROBLEM_TEXT = { too_low: 'too low', too_high: 'too high', sensor_error: 'sensor error', level_low: 'water level low' };

/** Random Forest environment ids (one model set per environment). */
export const ENV_TEXT = {
  natural_freshwater: 'Natural freshwater', aquarium: 'Aquarium', aquaculture: 'Aquaculture', swimming_pool: 'Swimming pool',
};

/** Why a sensor (or the whole forecast) has no prediction. */
export const FORECAST_REASON_TEXT = {
  not_enough_history: 'Not enough history of the current water yet (at least 3 days are needed).',
  time_unknown: 'Device clock not synchronised.',
  no_model: 'No trained model for this environment and sensor.',
  model_missing: 'Model file not found on the SD card.',
  model_invalid: 'Model file corrupted or of the wrong version.',
  sd_unavailable: 'SD card not available.',
  invalid_input: 'Recent measurements are invalid.',
};

export const LEVEL_TEXT = { low: 'Low', normal: 'Normal' };

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function num(v, digits = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function parseTime(iso) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export function fmtTime(iso, withDate = true) {
  const t = typeof iso === 'number' ? iso : parseTime(iso);
  if (t === null) return '—';
  const opts = withDate
    ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' };
  return new Date(t).toLocaleString(undefined, opts);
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

export function worst(sevs) {
  let best = null;
  for (const s of sevs) if (s && (best === null || (SEVERITY_RANK[s] ?? 0) > (SEVERITY_RANK[best] ?? 0))) best = s;
  return best;
}

/** {parameter:'ph', problem:'too_high'} -> "pH too high" */
export function problemText(d) {
  if (d.problem === 'level_low') return 'Water level low';
  return `${PARAM_LABEL[d.parameter] || d.parameter} ${PROBLEM_TEXT[d.problem] || d.problem}`;
}
