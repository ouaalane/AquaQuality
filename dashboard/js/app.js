// AQua Quality dashboard — main controller.
// REST for initial state + history, MQTT.js (read-only) for confirmed live state.
// All incoming data is ordered by (generation, sessionId, seq|forecastSeq) and
// older data never overwrites newer displayed state.
import { createApi, ApiError, getToken, setToken } from './api.js';
import { connectLive, storedMqttPassword, storeMqttPassword } from './live.js';
import { renderChart } from './charts.js';
import { createDemoBackend } from './demo.js';
import {
  PARAMS, STATUS_TEXT, SEVERITY_TEXT, SEVERITY_RANK, FIS_TEXT, FORECAST_REASON_TEXT, LEVEL_TEXT,
  esc, num, unitLabel, parseTime, fmtTime, fmtAgo, fmtHorizon, fmtBytes, cmpKey, worst, reasonText,
} from './format.js';

const CFG = Object.assign({
  deviceId: 'aqua-01', apiBase: '/api', mqttUrl: null, mqttPath: '/mqtt', mqttUsername: 'aqua-dashboard',
  mqttPassword: '', staleTelemetrySec: 180, staleForecastSec: 2700, deviceOfflineSec: 300,
}, window.AQUA_CONFIG || {});
const DEMO = new URLSearchParams(location.search).get('demo') === '1';

const $ = (id) => document.getElementById(id);
const icon = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

const RANGES = {
  '6h': { ms: 6 * 3600e3, resolution: 'raw', expectedSec: 60 },
  '24h': { ms: 24 * 3600e3, resolution: '5m', expectedSec: 300 },
  '7d': { ms: 7 * 86400e3, resolution: '15m', expectedSec: 900 },
  '30d': { ms: 30 * 86400e3, resolution: '1h', expectedSec: 3600 },
};
const PROFILE_ICON = { normal_water: 'i-tap', aquarium: 'i-fish', aquaculture: 'i-pond', swimming_pool: 'i-pool' };

// ---------------------------------------------------------------- state
const S = {
  profiles: null, profilesError: null,
  status: null, statusError: null,
  latest: null,           // { key:[g,s,seq], generation, sessionId, record|null, simulated, receivedAt }
  latestLoaded: false, latestError: null,
  forecast: null,         // { key:[g,s,fseq], generation, sessionId, forecast|null, stale, receivedAt }
  forecastLoaded: false, forecastError: null,
  reset: null,            // { resetId, state, generation, message, publishedAt }
  resetLocal: null,       // { state:'submitting'|'error', message }
  pendingConfig: null,    // { requestId, profileId, state, message }
  live: DEMO ? 'demo' : 'idle', liveDetail: '',
  generationFloor: 0,
  history: { range: '24h', loading: false, error: null, data: null, from: 0, to: 0, generation: null },
};

const backend = DEMO ? createDemoBackend((kind, payload) => onLive(kind, payload, false)) : createApi(CFG.apiBase);
const deviceId = DEMO ? backend.deviceId : CFG.deviceId;

// ---------------------------------------------------------------- normalisers
function normLatest(resp) {
  if (!resp) return null;
  if (resp.record !== undefined) return resp;
  if (resp.latest !== undefined) return normLatest(resp.latest);
  if (resp.recordId) return { record: resp, generation: resp.generation, sessionId: resp.sessionId };
  return null;
}
function normForecast(resp) {
  if (!resp) return null;
  if (resp.forecast !== undefined) return resp;
  if (resp.forecastId || resp.status) return { forecast: resp };
  return null;
}
function normProfiles(resp) {
  const arr = Array.isArray(resp) ? resp : (resp?.profiles || []);
  return arr.filter((p) => p && p.id);
}
function statusGeneration(st) {
  return st?.generation ?? st?.activeProfile?.generation ?? st?.device?.generation ?? null;
}
function activeProfileId() {
  return S.status?.activeProfile?.profileId ?? S.latest?.record?.profileId ?? null;
}
function resetInProgress() {
  const st = S.reset?.state;
  return st === 'pending' || st === 'device_applied' || S.resetLocal?.state === 'submitting';
}

// ---------------------------------------------------------------- apply (ordering-safe)
function raiseFloor(g) {
  if (!Number.isFinite(g) || g <= S.generationFloor) return;
  S.generationFloor = g;
  if (S.latest && S.latest.generation < g) S.latest = null;
  if (S.forecast && S.forecast.generation < g) S.forecast = null;
  if (S.history.generation !== null && S.history.generation < g) { S.history.data = null; loadHistory(); }
}

function applyTelemetry(msg) {
  const m = normLatest(msg);
  if (!m) return false;
  const rec = m.record;
  const g = rec?.generation ?? m.generation; const s = rec?.sessionId ?? m.sessionId;
  if (!Number.isFinite(g) || g < S.generationFloor) return false;
  if (!rec) { // backend cleared live state for a (new) generation
    if (!S.latest || g > S.latest.generation || (g === S.latest.generation && (s ?? 0) > S.latest.sessionId)) {
      S.latest = { key: [g, s ?? 0, -1], generation: g, sessionId: s ?? 0, record: null };
      return true;
    }
    return false;
  }
  const key = [g, s, rec.seq ?? -1];
  if (S.latest && cmpKey(key, S.latest.key) <= 0) return false;
  S.latest = { key, generation: g, sessionId: s, record: rec, simulated: !!(m.simulated ?? rec.simulated), receivedAt: m.receivedAt };
  raiseFloor(g);
  return true;
}

function applyForecast(msg) {
  const m = normForecast(msg);
  if (!m) return false;
  const f = m.forecast;
  const g = f?.generation ?? m.generation; const s = f?.sessionId ?? m.sessionId;
  if (!Number.isFinite(g) || g < S.generationFloor) return false;
  if (!f) {
    if (!S.forecast || g > S.forecast.generation || (g === S.forecast.generation && (s ?? 0) > S.forecast.sessionId)) {
      S.forecast = { key: [g, s ?? 0, -1], generation: g, sessionId: s ?? 0, forecast: null };
      return true;
    }
    return false;
  }
  const key = [g, s, f.forecastSeq ?? -1];
  if (S.forecast && cmpKey(key, S.forecast.key) < 0) return false;
  if (S.forecast && cmpKey(key, S.forecast.key) === 0 && S.forecast.forecast) {
    S.forecast.stale = !!m.stale; // freshness flag may change for the same snapshot
    return true;
  }
  S.forecast = { key, generation: g, sessionId: s, forecast: f, stale: !!m.stale, receivedAt: m.receivedAt };
  return true;
}

function applyStatus(st) {
  if (!st || typeof st !== 'object') return false;
  const prev = parseTime(S.status?.publishedAt); const cur = parseTime(st.publishedAt);
  if (prev !== null && cur !== null && cur < prev) return false;
  S.status = st;
  raiseFloor(statusGeneration(st));
  // Resolve pending environment change only from device-confirmed state.
  const pc = S.pendingConfig;
  if (pc && pc.state === 'pending') {
    const sp = st.pendingConfig;
    if (sp && sp.requestId === pc.requestId && sp.state === 'rejected') {
      S.pendingConfig = { ...pc, state: 'rejected', message: sp.reason || sp.message || 'Rejected by device' };
    } else if (!sp && st.activeProfile?.profileId === pc.profileId) {
      S.pendingConfig = { ...pc, state: 'applied' };
      setTimeout(() => { if (S.pendingConfig?.requestId === pc.requestId) { S.pendingConfig = null; render(); } }, 6000);
      loadHistory();
    }
  } else if (!pc && st.pendingConfig && st.pendingConfig.state !== 'rejected') {
    S.pendingConfig = { requestId: st.pendingConfig.requestId, profileId: st.pendingConfig.profileId, state: 'pending' };
  }
  if (st.reset && st.reset.resetId && (st.reset.state || st.reset.status)) applyReset({ ...st.reset, state: st.reset.state || st.reset.status, publishedAt: st.publishedAt }, true);
  return true;
}

function applyReset(msg, fromStatus = false) {
  if (!msg || !msg.resetId) return false;
  const old = S.reset;
  if (old && old.resetId === msg.resetId) {
    const p0 = parseTime(old.publishedAt); const p1 = parseTime(msg.publishedAt);
    if (p0 !== null && p1 !== null && p1 < p0) return false;
    if (old.state === 'applied' && msg.state !== 'applied') return false;
  } else if (old && fromStatus) {
    const p0 = parseTime(old.publishedAt); const p1 = parseTime(msg.publishedAt);
    if (p0 !== null && p1 !== null && p1 < p0) return false;
  }
  const wasApplied = old?.resetId === msg.resetId && old.state === 'applied';
  S.reset = { resetId: msg.resetId, state: msg.state, generation: msg.generation, message: msg.message, publishedAt: msg.publishedAt };
  if (msg.state === 'applied' && !wasApplied) {
    S.resetLocal = null;
    if (Number.isFinite(msg.generation)) raiseFloor(msg.generation);
    if (old) { // only refresh when we observed the transition in this page
      S.latest = S.latest && S.latest.generation >= (msg.generation ?? 0) ? S.latest : null;
      S.forecast = S.forecast && S.forecast.generation >= (msg.generation ?? 0) ? S.forecast : null;
      refreshAll();
    }
  }
  return true;
}

function onLive(kind, payload) {
  let changed = false;
  if (kind === 'telemetry') changed = applyTelemetry(payload);
  else if (kind === 'forecast') changed = applyForecast(payload);
  else if (kind === 'status') changed = applyStatus(payload);
  else if (kind === 'reset') changed = applyReset(payload);
  if (changed) { render(); if (kind === 'reset') renderHistory(); }
}

// ---------------------------------------------------------------- loading
async function loadCore() {
  const [p, st, la, fc] = await Promise.allSettled([
    S.profiles ? Promise.resolve(null) : backend.profiles(), backend.status(), backend.latest(), backend.forecast(),
  ]);
  if (p.status === 'fulfilled' && p.value) { S.profiles = normProfiles(p.value); S.profilesError = null; }
  else if (p.status === 'rejected') S.profilesError = errText(p.reason);
  if (st.status === 'fulfilled') { applyStatus(st.value); S.statusError = null; } else S.statusError = errText(st.reason);
  if (la.status === 'fulfilled') { if (la.value) applyTelemetry(la.value); S.latestLoaded = true; S.latestError = null; }
  else S.latestError = errText(la.reason);
  if (fc.status === 'fulfilled') { if (fc.value) applyForecast(fc.value); S.forecastLoaded = true; S.forecastError = null; }
  else S.forecastError = errText(fc.reason);
  render();
}

let historyReq = 0;
async function loadHistory() {
  const r = RANGES[S.history.range];
  const to = Date.now(); const from = to - r.ms;
  const my = ++historyReq;
  S.history.loading = true; S.history.error = null;
  renderHistory();
  try {
    const data = await backend.history({ from: new Date(from).toISOString(), to: new Date(to).toISOString(), resolution: r.resolution });
    if (my !== historyReq) return; // a newer request superseded this one
    const g = data?.generation ?? null;
    if (g !== null && g < S.generationFloor) { S.history.data = null; S.history.error = 'History belongs to a previous generation; refreshing…'; return; }
    S.history = { ...S.history, data, from, to, generation: g, loading: false, error: null };
  } catch (e) {
    if (my !== historyReq) return;
    S.history.loading = false; S.history.error = errText(e);
  }
  renderHistory();
}

function refreshAll() {
  S.history.data = null;
  render();
  loadCore().then(loadHistory);
}

function errText(e) {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'Server unreachable.';
    if (e.status === 401 || e.status === 403) return 'Not authorised.';
    if (e.status === 503) return 'Backend temporarily unavailable.';
    return e.message || `Error ${e.status}`;
  }
  return String(e?.message || e);
}

// ---------------------------------------------------------------- render helpers
function sevBadge(sev, extra = '') {
  const s = sev || 'unknown';
  return `<span class="badge sev-${esc(s)} ${extra}">${esc(SEVERITY_TEXT[s] || s)}</span>`;
}
function statusBadge(st) {
  return `<span class="badge st-${st === 'ok' ? 'ok' : 'bad'}">${esc(STATUS_TEXT[st] || st || 'Unknown')}</span>`;
}
function telemetryAgeMs() {
  const t = parseTime(S.latest?.record?.time) ?? parseTime(S.latest?.receivedAt);
  return t === null ? null : Date.now() - t;
}
function isTelemetryStale() {
  const a = telemetryAgeMs();
  return a === null || a > CFG.staleTelemetrySec * 1000;
}
function deviceOnline() {
  const st = S.status;
  if (!st) return null;
  const seen = parseTime(st.lastSeenAt);
  if (st.online === false) return false;
  if (seen !== null && Date.now() - seen > CFG.deviceOfflineSec * 1000) return false;
  return st.online === true;
}
function profileById(id) { return (S.profiles || []).find((p) => p.id === id) || null; }

// ---------------------------------------------------------------- render
function render() {
  renderHeader(); renderBanners(); renderUrgent(); renderProfiles(); renderAssessment(); renderAlarm();
  renderTiles(); renderDiagnosis(); renderForecast(); renderDevice(); renderResetCard();
}

function renderHeader() {
  $('device-label').textContent = `Device ${deviceId}`;
  const live = $('pill-live');
  const lmap = {
    demo: ['DEMO data', 'pill-warn'], connected: ['Live link', 'pill-ok'], connecting: ['Connecting…', 'pill-neutral'],
    offline: ['Live link offline', 'pill-bad'], error: ['Live link error', 'pill-bad'], auth_error: ['Live link: auth refused', 'pill-bad'],
    idle: ['REST only', 'pill-neutral'],
  };
  const [lt, lc] = lmap[S.live] || lmap.idle;
  live.className = `pill ${lc}`;
  live.innerHTML = `${icon(S.live === 'connected' || S.live === 'demo' ? 'i-signal' : 'i-signal-off')}<span>${esc(lt)}</span>`;
  live.title = S.liveDetail || '';
  const dev = $('pill-device');
  const on = deviceOnline();
  const seen = parseTime(S.status?.lastSeenAt);
  const dtxt = on === null ? 'Device: unknown' : on ? 'Device online' : 'Device offline';
  dev.className = `pill ${on === null ? 'pill-neutral' : on ? 'pill-ok' : 'pill-bad'}`;
  dev.innerHTML = `${icon('i-chip')}<span>${esc(dtxt)}${seen !== null ? ` · seen ${esc(fmtAgo(Date.now() - seen))}` : ''}</span>`;
  $('pill-sim').hidden = !(S.latest?.simulated);
  $('demo-banner').hidden = !DEMO;
}

function renderBanners() {
  const msgs = [];
  if (!DEMO && (S.live === 'offline' || S.live === 'error' || S.live === 'auth_error' || S.live === 'idle')) {
    msgs.push(`Live updates unavailable${S.liveDetail ? ` (${esc(S.liveDetail)})` : ''}. Showing the last state confirmed by the server, refreshed every minute.`);
  }
  if (S.statusError && S.latestError) msgs.push(`Backend unreachable: ${esc(S.statusError)}`);
  const g = $('global-msg');
  g.hidden = msgs.length === 0; g.innerHTML = msgs.map((m) => `<div>${icon('i-info')} ${m}</div>`).join('');
  const rb = $('reset-banner');
  if (resetInProgress()) {
    rb.hidden = false; rb.className = 'notice notice-warn';
    rb.innerHTML = `${icon('i-refresh')} Water replacement reset in progress. Previous data is no longer presented as current.`;
  } else rb.hidden = true;
}

function currentIssue() {
  const rec = S.latest?.record;
  if (!rec || isTelemetryStale()) return null;
  const a = rec.assessment || {};
  const sev = a.severity;
  const diags = (a.diagnostics || []).filter((d) => d.severity !== 'info');
  if (sev === 'warning' || sev === 'critical' || sev === 'unknown' || diags.some((d) => d.severity === 'critical' || d.severity === 'fault')) {
    const top = diags.slice().sort((x, y) => (SEVERITY_RANK[y.severity] ?? 0) - (SEVERITY_RANK[x.severity] ?? 0));
    return { sev: sev === 'unknown' ? 'fault' : worst([sev, ...top.map((d) => d.severity)]), top };
  }
  return null;
}

function renderUrgent() {
  const el = $('urgent');
  if (!S.latestLoaded && !S.latestError) { el.className = 'card urgent'; el.innerHTML = '<div class="skeleton">Loading…</div>'; return; }
  if (resetInProgress()) {
    el.className = 'card urgent u-neutral';
    el.innerHTML = `<div class="u-icon">${icon('i-refresh')}</div><div><div class="u-kicker">Reset in progress</div><div class="u-title">Waiting for the device and database to finish removing previous history.</div></div>`;
    return;
  }
  const issue = currentIssue();
  if (issue) {
    const cls = issue.sev === 'warning' ? 'u-warn' : 'u-crit';
    const lines = issue.top.slice(0, 3).map((d) => `<li>${esc(d.message || d.code)}</li>`).join('');
    el.className = `card urgent ${cls}`;
    el.innerHTML = `<div class="u-icon">${icon('i-alert')}</div><div>
      <div class="u-kicker">Current ${esc(SEVERITY_TEXT[issue.sev] || issue.sev)} · now</div>
      <div class="u-title">${issue.top.length ? esc(issue.top[0].message || issue.top[0].code) : 'Current assessment is not normal'}</div>
      ${issue.top.length > 1 ? `<ul class="u-list">${lines}</ul>` : ''}
      <div class="u-foot">Inspect the affected parameter(s) and the sensors. This system does not prescribe dosing or water replacement.</div></div>`;
    return;
  }
  if (!S.latest?.record || isTelemetryStale()) {
    el.className = 'card urgent u-neutral';
    el.innerHTML = `<div class="u-icon">${icon('i-clock')}</div><div><div class="u-kicker">No current measurement</div>
      <div class="u-title">${S.latest?.record ? `Last measurement ${esc(fmtAgo(telemetryAgeMs()))}; current condition unknown.` : 'Waiting for the first measurement of this session.'}</div></div>`;
    return;
  }
  const f = S.forecast?.forecast;
  const fStale = forecastStale();
  if (!f || f.status !== 'available' || fStale) {
    const reason = !f ? 'No forecast received yet for this session.'
      : fStale ? 'The latest confirmed forecast is stale.'
        : (FORECAST_REASON_TEXT[f.unavailableReason] || `Unavailable (${f.unavailableReason || 'unknown reason'}).`);
    el.className = 'card urgent u-ok';
    el.innerHTML = `<div class="u-icon">${icon('i-check')}</div><div><div class="u-kicker">Current assessment normal · forecast unavailable</div>
      <div class="u-title">No current anomaly detected.</div><div class="u-foot">Prediction: ${esc(reason)}</div></div>`;
    return;
  }
  const u = f.urgent || {};
  if (u.type === 'predicted') {
    el.className = `card urgent ${u.severity === 'critical' ? 'u-crit' : 'u-warn'}`;
    el.innerHTML = `<div class="u-icon">${icon('i-trend')}</div><div>
      <div class="u-kicker">Predicted ${esc(SEVERITY_TEXT[u.severity] || u.severity || '')} · ${esc(u.label || '')} · <span class="tag">provisional</span></div>
      <div class="u-title">${esc(reasonText(u.reason) || 'Predicted abnormal condition')}</div>
      <div class="u-foot">Expected around ${esc(fmtTime(u.targetTime))}${Number.isFinite(u.horizonHours) ? ` (in ${esc(fmtHorizon(u.horizonHours))})` : ''}. Forecasts are experimental and not validated.</div></div>`;
    return;
  }
  const evalH = f.evaluatedHorizonHours; const enH = f.enabledHorizonHours;
  const complete = Number.isFinite(evalH) && Number.isFinite(enH) && evalH >= enH && enH > 0;
  el.className = 'card urgent u-ok';
  el.innerHTML = `<div class="u-icon">${icon('i-check')}</div><div>
    <div class="u-kicker">Current assessment normal · <span class="tag">provisional forecast</span></div>
    <div class="u-title">${complete
      ? `No anomaly predicted at the evaluated checkpoints within ${esc(fmtHorizon(evalH))}.`
      : `No anomaly predicted at the checkpoints evaluated so far (${esc(fmtHorizon(evalH))}).`}</div>
    <div class="u-foot">This is not a guarantee that the water stays within range. Forecasts are experimental.</div></div>`;
}

function renderProfiles() {
  const grid = $('env-grid');
  if (!S.profiles) {
    grid.innerHTML = S.profilesError ? `<div class="err">Profiles unavailable: ${esc(S.profilesError)} <button class="btn btn-sm" data-act="retry">Retry</button></div>` : '<div class="skeleton">Loading profiles…</div>';
    return;
  }
  const active = activeProfileId();
  const pc = S.pendingConfig;
  const busy = resetInProgress() || pc?.state === 'pending' || pc?.state === 'submitting';
  grid.innerHTML = S.profiles.map((p) => {
    const isActive = p.id === active;
    const isPending = pc && pc.profileId === p.id && (pc.state === 'pending' || pc.state === 'submitting');
    const state = isActive ? '<span class="badge st-ok">Active</span>'
      : isPending ? '<span class="badge sev-warning">Pending device confirmation</span>' : '';
    return `<button type="button" class="env${isActive ? ' env-active' : ''}${isPending ? ' env-pending' : ''}" data-profile="${esc(p.id)}"
      aria-pressed="${isActive}" ${busy || isActive ? 'disabled' : ''}>
      ${icon(PROFILE_ICON[p.id] || 'i-drop', 'env-ic')}
      <span class="env-name">${esc(p.label || p.id)}</span>${state}</button>`;
  }).join('');
  const ap = profileById(active);
  const note = $('env-note');
  if (pc?.state === 'rejected') note.innerHTML = `<span class="err-text">Change to ${esc(profileById(pc.profileId)?.label || pc.profileId)} rejected: ${esc(pc.message || '')}</span>`;
  else if (pc?.state === 'error') note.innerHTML = `<span class="err-text">${esc(pc.message)}</span>`;
  else if (pc?.state === 'applied') note.textContent = 'Environment change confirmed by device.';
  else if (pc?.state === 'pending') note.textContent = 'Waiting for the device to confirm…';
  else note.textContent = ap ? `v${ap.version ?? '?'}` : '';
  $('env-detail').innerHTML = ap
    ? `${esc(ap.summary || '')}${(ap.limitations || []).length ? `<br><span class="lim">${icon('i-info')} ${esc(ap.limitations[0])}</span>` : ''}`
    : (S.status ? 'Active environment not yet confirmed by the device.' : '');
}

function renderAssessment() {
  const el = $('assessment');
  if (resetInProgress()) { el.innerHTML = '<div class="empty">Hidden while the reset is pending.</div>'; $('as-time').textContent = ''; return; }
  const rec = S.latest?.record;
  if (!rec) {
    el.innerHTML = S.latestError ? `<div class="err">${esc(S.latestError)}</div>` : (S.latestLoaded ? '<div class="empty">No measurement yet in this session.</div>' : '<div class="skeleton">Loading…</div>');
    $('as-time').textContent = '';
    return;
  }
  const a = rec.assessment || {};
  const qi = a.qualityIndex;
  const stale = isTelemetryStale();
  $('as-time').textContent = `${fmtTime(rec.time)}${rec.timeUnknown ? ' (device time unknown)' : ''}`;
  el.innerHTML = `<div class="qi${stale ? ' is-stale' : ''}">
      <div class="qi-num">${Number.isFinite(qi) ? esc(num(qi, 0)) : '—'}<span>/100</span></div>
      <div class="qi-side">${sevBadge(a.severity)}${stale ? ' <span class="badge st-bad">Stale</span>' : ''}
        <div class="small muted">${esc(FIS_TEXT[a.fisStatus] || a.fisStatus || '')}</div></div>
    </div>
    <div class="bar" role="meter" aria-label="Quality index" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Number.isFinite(qi) ? qi : 0}">
      <span class="bar-fill sevbg-${esc(a.severity || 'unknown')}" style="width:${Number.isFinite(qi) ? Math.max(0, Math.min(100, qi)) : 0}%"></span></div>
    <p class="small muted">Fuzzy (Mamdani) quality index for the <strong>${esc(profileById(rec.profileId)?.label || rec.profileId)}</strong> profile. A critical diagnostic overrides a favourable index. Not a certification.</p>`;
}

function renderAlarm() {
  const el = $('alarm');
  const rec = S.latest?.record;
  const al = rec?.alarm || S.status?.device?.alarm;
  if (!al) { el.innerHTML = S.latestLoaded ? '<div class="empty">Alarm state not reported yet.</div>' : '<div class="skeleton">Loading…</div>'; return; }
  const req = al.recoveryRequired ?? 3;
  el.innerHTML = `<div class="alarm ${al.active ? 'alarm-on' : 'alarm-off'}">
      ${icon(al.active ? 'i-bell' : 'i-bell-off', 'alarm-ic')}
      <div><div class="alarm-state">${al.active ? 'ON' : 'OFF'}</div>
      <div class="small">${al.active ? `Recovery ${esc(al.recoveryCount ?? 0)}/${esc(req)} consecutive valid normal readings` : 'LED and buzzer off'}</div></div>
    </div>
    <p class="small muted">Actual device output state. It switches on immediately for a current Warning/Critical or sensor fault and off only after ${esc(req)} consecutive valid recovery readings. Forecasts never trigger it.${isTelemetryStale() && rec ? ' <strong>Last reported state — may have changed since.</strong>' : ''}</p>`;
}

function renderTiles() {
  const el = $('tiles');
  const rec = S.latest?.record;
  $('ms-time').textContent = rec ? `${fmtTime(rec.time)} · ${fmtAgo(telemetryAgeMs())}` : '';
  if (resetInProgress()) { el.innerHTML = '<div class="empty">Hidden while the reset is pending.</div>'; return; }
  if (!rec) {
    el.innerHTML = S.latestError ? `<div class="err">${esc(S.latestError)}</div>` : (S.latestLoaded ? '<div class="empty">No measurement yet in this session.</div>' : '<div class="skeleton">Loading…</div>');
    return;
  }
  const diags = rec.assessment?.diagnostics || [];
  const stale = isTelemetryStale();
  const tiles = PARAMS.map((p) => {
    const m = rec.measurements?.[p.key] || { value: null, status: 'missing' };
    const d = worst(diags.filter((x) => x.parameter === p.key).map((x) => x.severity));
    const has = m.value !== null && m.value !== undefined && Number.isFinite(m.value);
    const u = unitLabel(m.unit || p.unit);
    return `<div class="tile${d ? ` tile-${d}` : ''}${stale ? ' is-stale' : ''}">
      <div class="tile-h">${icon(p.icon)}<span>${esc(p.label)}</span>${statusBadge(m.status)}</div>
      <div class="tile-v">${has ? esc(num(m.value, p.digits)) : '—'}${has && u ? `<span class="unit">${esc(u)}</span>` : ''}</div>
      <div class="tile-f small muted">${has ? (d ? esc(SEVERITY_TEXT[d]) : 'Within profile range')
        : esc(STATUS_TEXT[m.status] || 'No value')}${!has && Number.isFinite(m.rawMv) ? ` · raw signal ${esc(m.rawMv)} mV (not a ${esc(p.label)} value)` : ''}</div>
    </div>`;
  });
  const wl = rec.waterLevel || { state: 'unknown', status: 'missing' };
  const ld = worst(diags.filter((x) => x.parameter === 'waterLevel' || /^LEVEL_/.test(x.code)).map((x) => x.severity));
  tiles.push(`<div class="tile${ld ? ` tile-${ld}` : ''}${stale ? ' is-stale' : ''}">
    <div class="tile-h">${icon('i-level')}<span>Water level</span>${statusBadge(wl.status)}</div>
    <div class="tile-v">${esc(LEVEL_TEXT[wl.state] || wl.state || '—')}</div>
    <div class="tile-f small muted">Analog strip state${Number.isFinite(wl.immersionPct) ? ` · relative probe immersion ${esc(num(wl.immersionPct, 0))} %` : ''}${Number.isFinite(wl.rawMv) ? ` · raw ${esc(wl.rawMv)} mV` : ''}<br>Measures the wetted strip only, not tank volume.</div>
  </div>`);
  el.innerHTML = tiles.join('');
}

function renderDiagnosis() {
  const el = $('diagnosis');
  const rec = S.latest?.record;
  const rw = $('rules-wrap');
  if (resetInProgress() || !rec) {
    el.innerHTML = resetInProgress() ? '<div class="empty">Hidden while the reset is pending.</div>' : (S.latestLoaded ? '<div class="empty">No measurement yet.</div>' : '<div class="skeleton">Loading…</div>');
    rw.hidden = true; return;
  }
  const diags = (rec.assessment?.diagnostics || []).slice()
    .sort((a, b) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0));
  el.innerHTML = diags.length === 0
    ? `<div class="ok-line">${icon('i-check')} No abnormal parameter detected in the latest reading.</div>`
    : `<ul class="diag">${diags.map((d) => `<li class="diag-${esc(d.severity)}">
        ${sevBadge(d.severity)} <code>${esc(d.code)}</code>
        <div class="diag-msg">${esc(d.message || '')}</div>
        <div class="small muted">${d.parameter ? esc(d.parameter) : ''}${Number.isFinite(d.value) ? ` · value ${esc(num(d.value, 2))} ${esc(unitLabel(d.unit))}` : ''}${Number.isFinite(d.boundary) ? ` · boundary ${esc(d.boundary)} ${esc(unitLabel(d.unit))}` : ''}</div>
      </li>`).join('')}</ul>`;
  const rules = rec.assessment?.rules || [];
  rw.hidden = rules.length === 0;
  $('rules').innerHTML = `<p class="small muted">Activated rules of the profile's 81-rule base (min for AND/implication, max aggregation, centroid defuzzification).</p>
    <ul class="rules-list">${rules.slice().sort((a, b) => b.strength - a.strength).map((r) => `<li><code>${esc(r.id)}</code>
      <span class="bar bar-sm"><span class="bar-fill sevbg-normal" style="width:${Math.round((r.strength || 0) * 100)}%"></span></span>
      <span class="small">${esc(num(r.strength, 2))}</span></li>`).join('')}</ul>`;
}

function forecastStale() {
  const fx = S.forecast;
  if (!fx?.forecast) return false;
  if (fx.stale) return true;
  const t = parseTime(fx.forecast.originTime) ?? parseTime(fx.forecast.createdAt);
  return t === null || Date.now() - t > CFG.staleForecastSec * 1000;
}

function renderForecast() {
  const el = $('forecast');
  const f = S.forecast?.forecast;
  $('fc-time').textContent = f?.originTime ? `origin ${fmtTime(f.originTime)}` : '';
  if (resetInProgress()) { el.innerHTML = '<div class="empty">Forecasting restarts after the reset.</div>'; return; }
  if (!f) {
    el.innerHTML = S.forecastError ? `<div class="err">${esc(S.forecastError)}</div>` : (S.forecastLoaded || S.forecast ? '<div class="empty">No forecast confirmed by the server yet for this session.</div>' : '<div class="skeleton">Loading…</div>');
    return;
  }
  const stale = forecastStale();
  const rows = [];
  rows.push(['Status', f.status === 'available' && !stale ? '<span class="badge st-ok">Available</span>'
    : stale ? '<span class="badge st-bad">Stale</span>' : '<span class="badge st-bad">Unavailable</span>']);
  if (f.status !== 'available') rows.push(['Reason', esc(FORECAST_REASON_TEXT[f.unavailableReason] || f.unavailableReason || '—')]);
  rows.push(['Freshness', esc(fmtAgo(Date.now() - (parseTime(f.originTime) ?? Date.now())))]);
  if (f.history) rows.push(['Valid history', `${esc(fmtHorizon(f.history.durationHours))} (${esc(f.history.validBuckets ?? '—')} × 15 min)`]);
  if (f.status === 'available') {
    rows.push(['Enabled horizon', esc(fmtHorizon(f.enabledHorizonHours))]);
    rows.push(['Evaluated horizon', esc(fmtHorizon(f.evaluatedHorizonHours))]);
  }
  rows.push(['Validation', f.validation?.status === 'owner_approved'
    ? `Owner-approved extended tier (${esc(f.validation.approvedHorizonDays)} d)` : 'Provisional — not validated']);
  el.innerHTML = `<dl class="kv">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>
    <p class="small muted">Holt damped-trend forecast computed on the device and evaluated with the same profile rules (water level excluded). Shows the latest forecast confirmed by the server; while the device is offline it may hold a newer one. Only one urgent result is shown above.</p>`;
}

function renderDevice() {
  const el = $('device');
  const st = S.status;
  if (!st) { el.innerHTML = S.statusError ? `<div class="err">Status unavailable: ${esc(S.statusError)}</div>` : '<div class="skeleton">Loading…</div>'; return; }
  const d = st.device || {};
  const sto = d.storage || {};
  const util = Number.isFinite(sto.utilization) ? sto.utilization : (Number.isFinite(sto.usedBytes) && sto.totalBytes ? sto.usedBytes / sto.totalBytes : null);
  const sensors = d.sensors || {};
  el.innerHTML = `
    <div class="storage">
      <div class="small">${icon('i-db')} SD archive ${sto.mounted === false ? '<span class="badge st-bad">Not mounted</span>' : ''}${sto.fault ? ` <span class="badge st-bad">${esc(sto.fault)}</span>` : ''}${sto.pressure ? ' <span class="badge sev-warning">Storage pressure</span>' : ''}</div>
      <div class="bar" role="meter" aria-label="SD utilisation" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${util !== null ? Math.round(util * 100) : 0}">
        <span class="bar-fill ${util !== null && util >= 0.9 ? 'sevbg-warning' : 'sevbg-normal'}" style="width:${util !== null ? Math.max(1, util * 100) : 0}%"></span></div>
      <div class="small muted">${esc(fmtBytes(sto.usedBytes))} of ${esc(fmtBytes(sto.totalBytes))} used${util !== null ? ` (${esc(num(util * 100, 1))} %)` : ''} · compaction ${esc(sto.compaction || '—')} · pending ${esc(sto.pendingRecords ?? '—')} records / ${esc(sto.pendingSummaries ?? '—')} summaries${sto.note ? `<br>${esc(sto.note)}` : ''}</div>
    </div>
    <dl class="kv">
      <dt>Sensors</dt><dd>${Object.keys(sensors).length ? Object.entries(sensors).map(([k, v]) => `${esc(k)} ${statusBadge(v)}`).join(' ') : '—'}</dd>
      <dt>Device clock</dt><dd>${d.timeSynced === undefined ? '—' : d.timeSynced ? 'NTP synchronised' : '<span class="badge st-bad">Not synchronised</span>'}</dd>
      <dt>Wi-Fi</dt><dd>${Number.isFinite(d.wifiRssi) ? `${esc(d.wifiRssi)} dBm` : '—'}</dd>
      <dt>Forecast sync</dt><dd>${d.forecast ? (d.forecast.pendingSync ? 'Latest forecast pending upload' : 'Latest forecast synchronised') : '—'}</dd>
      <dt>Firmware</dt><dd>${esc(d.firmware || '—')}</dd>
      <dt>Generation / session</dt><dd>${esc(statusGeneration(st) ?? '—')} / ${esc(st.activeProfile?.sessionId ?? S.latest?.sessionId ?? '—')}</dd>
      <dt>Last seen</dt><dd>${esc(st.lastSeenAt ? `${fmtTime(st.lastSeenAt)} (${fmtAgo(Date.now() - parseTime(st.lastSeenAt))})` : '—')}</dd>
    </dl>
    <p class="small muted">Device status is the last report received; retained data does not prove the device is currently connected.</p>`;
}

function renderResetCard() {
  const el = $('reset-state');
  const btn = $('btn-reset');
  const r = S.reset; const loc = S.resetLocal;
  btn.disabled = resetInProgress();
  if (loc?.state === 'submitting') { el.innerHTML = '<span class="badge sev-warning">Submitting…</span>'; return; }
  if (loc?.state === 'error') { el.innerHTML = `<span class="err-text">${icon('i-alert')} ${esc(loc.message)}</span>`; return; }
  if (!r || !r.state || r.state === 'idle') { el.innerHTML = ''; return; }
  const map = {
    pending: ['sev-warning', 'Pending', 'Waiting for the device to clear its SD archive. If the device is offline, the same reset is retried when it reconnects. Nothing has been reported as deleted yet.'],
    device_applied: ['sev-warning', 'Device cleared', 'The device archive was cleared; database cleanup is in progress.'],
    applied: ['st-ok', 'Completed', 'Previous history was removed from the device and the database. A new session has started.'],
    failed: ['st-bad', 'Failed (retryable)', 'The reset did not complete; the backend retries with the same reset id.'],
  };
  const [cls, label, text] = map[r.state] || ['st-bad', r.state, ''];
  el.innerHTML = `<div class="reset-st"><span class="badge ${cls}">${esc(label)}</span> <span class="muted">${esc(r.resetId)}</span>
    <div>${esc(r.message || text)}</div></div>`;
}

function renderHistory() {
  const box = $('charts');
  const note = $('hs-note');
  document.querySelectorAll('#range button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.range === S.history.range)));
  if (resetInProgress()) { box.innerHTML = '<div class="empty">History is hidden while the reset is pending.</div>'; note.textContent = ''; return; }
  const h = S.history;
  if (h.error) { box.innerHTML = `<div class="err">History unavailable: ${esc(h.error)} <button class="btn btn-sm" data-act="history">Retry</button></div>`; note.textContent = ''; return; }
  if (!h.data) { box.innerHTML = '<div class="skeleton tall">Loading history…</div>'; note.textContent = ''; return; }
  const pts = h.data.points || [];
  const res = h.data.resolution || RANGES[h.range].resolution;
  const unrec = pts.some((p) => p.overlapUnreconciled);
  note.innerHTML = `Resolution ${esc(res)} · ${esc(pts.length)} intervals · shaded band = min/max, line = mean${(h.data.gaps || []).length ? ` · ${esc(h.data.gaps.length)} gap(s) shown as breaks` : ''}${pts.some((p) => p.source === 'summary') ? ' · dashed = compacted device summaries' : ''}${unrec ? ' · some summary intervals overlap raw data and could not be reconciled' : ''}${h.loading ? ' · refreshing…' : ''}`;
  if (pts.length === 0) { box.innerHTML = '<div class="empty">No history in this range for the current generation yet. Charts fill as new data arrives.</div>'; return; }
  const prof = profileById(activeProfileId());
  box.innerHTML = PARAMS.map((p) => `<figure class="chart"><figcaption>${icon(p.icon)} ${esc(p.label)}${p.unitLabel ? ` <span class="muted">(${esc(p.unitLabel)})</span>` : ''}</figcaption><div class="chart-body" data-param="${p.key}"></div></figure>`).join('');
  for (const p of PARAMS) {
    const body = box.querySelector(`[data-param="${p.key}"]`);
    renderChart(body, { points: pts, param: p, from: h.from, to: h.to, expectedSec: RANGES[h.range].expectedSec, gaps: h.data.gaps, thresholds: prof?.diagnostics?.[p.key] || null });
  }
}

// ---------------------------------------------------------------- actions
function askToken() {
  return new Promise((resolve) => {
    const dlg = $('dlg-token'); const inp = $('token-input');
    inp.value = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok' && inp.value ? inp.value : null), { once: true });
    dlg.showModal();
  });
}

async function withToken(fn) {
  if (DEMO) return fn('');
  let tok = getToken();
  if (!tok) { tok = await askToken(); if (!tok) return null; setToken(tok); }
  try { return await fn(tok); } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
      setToken('');
      tok = await askToken(); if (!tok) throw e;
      setToken(tok);
      return fn(tok);
    }
    throw e;
  }
}

function requestProfile(pid) {
  const p = profileById(pid);
  const dlg = $('dlg-config');
  $('dlg-config-text').innerHTML = `Switch monitoring environment to <strong>${esc(p?.label || pid)}</strong>?${p?.limitations?.length ? `<br><span class="small">${esc(p.limitations[0])}</span>` : ''}`;
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'confirm') return;
    S.pendingConfig = { profileId: pid, state: 'submitting' };
    render();
    try {
      const r = await withToken((tok) => backend.postConfig({ profileId: pid }, tok));
      if (!r) { S.pendingConfig = null; render(); return; }
      S.pendingConfig = { requestId: r.requestId, profileId: pid, state: r.state === 'applied' ? 'applied' : 'pending' };
      if (r.state === 'applied') loadCore();
    } catch (e) {
      S.pendingConfig = { profileId: pid, state: 'error', message: `Request failed: ${errText(e)}` };
    }
    render();
  }, { once: true });
  dlg.showModal();
}

function requestReset() {
  const dlg = $('dlg-reset'); const ack = $('reset-ack'); const go = $('reset-confirm');
  ack.checked = false; go.disabled = true;
  ack.onchange = () => { go.disabled = !ack.checked; };
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'confirm' || !ack.checked) return; // Cancel: no effect at all
    S.resetLocal = { state: 'submitting' };
    render(); renderHistory();
    try {
      const r = await withToken((tok) => backend.postReset(tok));
      if (!r) { S.resetLocal = null; render(); renderHistory(); return; }
      S.resetLocal = null;
      S.reset = { resetId: r.resetId, state: r.state || 'pending', generation: r.generation, message: null, publishedAt: new Date().toISOString() };
      if (r.state === 'applied') applyReset({ ...S.reset, state: 'applied' });
    } catch (e) {
      S.resetLocal = { state: 'error', message: `Reset request failed: ${errText(e)}. Nothing was deleted.` };
    }
    render(); renderHistory();
  }, { once: true });
  dlg.showModal();
}

// ---------------------------------------------------------------- live link
let liveConn = null;
function startLive() {
  if (DEMO) return;
  const pw = CFG.mqttPassword || storedMqttPassword();
  if (!pw) { askMqttPassword(); return; }
  liveConn?.close();
  liveConn = connectLive({ ...CFG, deviceId }, pw, {
    onState: (s, detail) => {
      S.live = s; S.liveDetail = detail || '';
      if (s === 'auth_error' && !CFG.mqttPassword) { storeMqttPassword(''); liveConn?.close(); liveConn = null; }
      if (s === 'connected') loadCore(); // resync anything missed while disconnected
      renderHeader(); renderBanners();
    },
    onMessage: (kind, payload) => onLive(kind, payload),
  });
}
function askMqttPassword() {
  const dlg = $('dlg-mqtt'); const inp = $('mqtt-input');
  inp.value = '';
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'ok' && inp.value) { storeMqttPassword(inp.value); startLive(); } else { S.live = 'idle'; render(); }
  }, { once: true });
  dlg.showModal();
}

// ---------------------------------------------------------------- wiring
document.addEventListener('click', (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.dataset.profile) requestProfile(t.dataset.profile);
  else if (t.dataset.range) { S.history.range = t.dataset.range; S.history.data = null; loadHistory(); }
  else if (t.dataset.act === 'retry') loadCore();
  else if (t.dataset.act === 'history') loadHistory();
  else if (t.id === 'btn-reset') requestReset();
  else if (t.id === 'pill-live' && !DEMO && (S.live === 'auth_error' || S.live === 'idle')) askMqttPassword();
});

let resizeTimer = null;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderHistory, 150); }).observe($('charts'));

// Freshness labels tick; REST polling only while live link is down.
setInterval(() => {
  if (!DEMO && S.live !== 'connected') loadCore(); else render();
}, 60000);
setInterval(() => render(), 15000);
setInterval(() => { if (!resetInProgress()) loadHistory(); }, 5 * 60000);

render();
loadCore().then(() => { loadHistory(); startLive(); });
