// AQua Quality dashboard — main controller.
// REST for the initial state and history, MQTT.js (read-only) for the device messages
// telemetry / forecast / status (contracts/README.md). An older message never replaces a
// newer one: readings are ordered by `time`, forecasts by (originTime, createdAt).
import { createApi, ApiError } from './api.js';
import { connectLive, storedMqttPassword, storeMqttPassword } from './live.js';
import { renderChart } from './charts.js';
import { createDemoBackend } from './demo.js';
import {
  PARAMS, FORECAST_PARAMS, PARAM_LABEL, UNIT_OF, STATUS_TEXT, SEVERITY_TEXT, SEVERITY_RANK, ENV_TEXT, FORECAST_REASON_TEXT, LEVEL_TEXT,
  esc, num, parseTime, fmtTime, fmtAgo, fmtHorizon, worst, problemText,
} from './format.js';

const CFG = Object.assign({
  deviceId: 'aqua-01', apiBase: '/api', mqttUrl: null, mqttPath: '/mqtt', mqttUsername: 'aqua-dashboard',
  mqttPassword: '', staleTelemetrySec: 180, staleForecastSec: 7200, deviceOfflineSec: 180,
}, window.AQUA_CONFIG || {});
const DEMO = new URLSearchParams(location.search).get('demo') === '1';

const $ = (id) => document.getElementById(id);
const icon = (id, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#${id}"/></svg>`;

const RANGES = {
  '6h': { ms: 6 * 3600e3, interval: 'raw', expectedSec: 60 },
  '24h': { ms: 24 * 3600e3, interval: '15m', expectedSec: 900 },
  '7d': { ms: 7 * 86400e3, interval: '1h', expectedSec: 3600 },
  '30d': { ms: 30 * 86400e3, interval: '1h', expectedSec: 3600 },
};
const PROFILE_ICON = { normal_water: 'i-tap', aquarium: 'i-fish', aquaculture: 'i-pond', swimming_pool: 'i-pool' };
const RF_NOTE = 'Random Forest forecast computed on the device';

// ---------------------------------------------------------------- state
const S = {
  profiles: null, profilesError: null,
  device: null,           // { status, online, lastSeenAt } (status = latest status message)
  statusError: null,
  reading: null,          // latest telemetry message
  latestLoaded: false, latestError: null,
  forecast: null,         // latest forecast message
  forecastLoaded: false, forecastError: null,
  floor: 0,               // ms: after "water replaced" in this tab, older data is ignored
  pendingProfile: null,   // { profileId, state: 'submitting'|'pending'|'applied'|'error', message }
  reset: null,            // { state: 'submitting'|'done'|'error', message, at }
  live: DEMO ? 'demo' : 'connecting', liveDetail: '',
  history: { range: '24h', loading: false, error: null, data: null, from: 0, to: 0 },
  recent: null,           // last 24 h at 1 h interval, drawn before the predicted values
};

const backend = DEMO ? createDemoBackend((kind, msg) => onLive(kind, msg)) : createApi(CFG.apiBase);
const deviceId = DEMO ? backend.deviceId : CFG.deviceId;

const activeProfileId = () => S.device?.status?.profileId ?? S.reading?.profileId ?? null;
const profileById = (id) => (S.profiles || []).find((p) => p.id === id) || null;

// ---------------------------------------------------------------- apply (ordering-safe)
function applyReading(r) {
  const t = parseTime(r?.time);
  if (t === null || t < S.floor) return false;
  if (S.reading && t <= parseTime(S.reading.time)) return false;
  S.reading = r;
  return true;
}

/** Forecast order: originTime, then createdAt. */
function forecastKey(f) {
  const created = parseTime(f.createdAt) ?? 0;
  // originTime is null in an unavailable forecast: rank it at the start of its hour (like the backend)
  return [parseTime(f.originTime) ?? Math.floor(created / 3600e3) * 3600e3, created];
}
function applyForecast(f) {
  if (!f) return false;
  const [o, c] = forecastKey(f);
  // 30 s margin: S.floor is the browser's clock, createdAt the device's (NTP); a small offset between
  // the two must not throw away the device's first forecast after "water replaced".
  if (c < S.floor - 30e3) return false;
  // A retained forecast computed for another profile is outdated (the profile was changed). The device
  // sends the forecast of a NEW profile before the status that confirms it: accept the pending one.
  const active = activeProfileId();
  if (active && f.profileId !== active && f.profileId !== S.pendingProfile?.profileId) return false;
  if (S.forecast) {
    const [o0, c0] = forecastKey(S.forecast);
    if (o < o0 || (o === o0 && c <= c0)) return false;
  }
  S.forecast = f;
  return true;
}

/** Live status message (the last will only contains {deviceId, online:false}). */
function applyStatusMessage(msg) {
  const status = msg.firmware === undefined ? { ...S.device?.status, ...msg } : msg;
  S.device = { status, online: msg.online === true, lastSeenAt: new Date().toISOString() };
  afterStatus();
  return true;
}
function afterStatus() {
  const st = S.device?.status;
  // the device confirms a profile change by publishing a status with the new profileId
  const pp = S.pendingProfile;
  if (pp?.state === 'pending' && st?.profileId === pp.profileId) {
    const done = { ...pp, state: 'applied' };
    S.pendingProfile = done;
    setTimeout(() => { if (S.pendingProfile === done) { S.pendingProfile = null; render(); } }, 6000);
  }
  if (S.forecast && st?.profileId && S.forecast.profileId !== st.profileId) S.forecast = null;
}

function onLive(kind, msg) {
  let changed = false;
  if (kind === 'telemetry') {
    changed = applyReading(msg);
    if (changed && S.device) S.device.lastSeenAt = new Date().toISOString();
  } else if (kind === 'forecast') changed = applyForecast(msg);
  else if (kind === 'status') changed = applyStatusMessage(msg);
  if (changed) render();
}

// ---------------------------------------------------------------- loading
async function loadCore() {
  const [p, st, la, fc] = await Promise.allSettled([
    S.profiles ? Promise.resolve(null) : backend.profiles(), backend.status(), backend.latest(), backend.forecast(),
  ]);
  if (p.status === 'fulfilled' && p.value) { S.profiles = (p.value.profiles || []).filter((x) => x && x.id); S.profilesError = null; }
  else if (p.status === 'rejected') S.profilesError = errText(p.reason);
  if (st.status === 'fulfilled') { S.device = st.value; S.statusError = null; afterStatus(); } else S.statusError = errText(st.reason);
  if (la.status === 'fulfilled') { if (la.value?.reading) applyReading(la.value.reading); S.latestLoaded = true; S.latestError = null; }
  else S.latestError = errText(la.reason);
  if (fc.status === 'fulfilled') { if (fc.value?.forecast) applyForecast(fc.value.forecast); S.forecastLoaded = true; S.forecastError = null; }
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
    const iso = (t) => new Date(t).toISOString();
    const [data, recent] = await Promise.all([
      backend.history({ from: iso(from), to: iso(to), interval: r.interval }),
      backend.history({ from: iso(to - 24 * 3600e3), to: iso(to), interval: '1h' }),
    ]);
    if (my !== historyReq) return; // a newer request superseded this one
    S.history = { ...S.history, data, from, to, loading: false, error: null };
    S.recent = recent;
  } catch (e) {
    if (my !== historyReq) return;
    S.history.loading = false; S.history.error = errText(e);
  }
  renderHistory(); renderForecast();
}

function errText(e) {
  if (e instanceof ApiError) {
    if (e.status === 0) return 'Server unreachable.';
    if (e.status === 401 || e.status === 403) return 'Not authorised.';
    if (e.status === 503) return e.message || 'Backend temporarily unavailable.';
    return e.message || `Error ${e.status}`;
  }
  return String(e?.message || e);
}

// ---------------------------------------------------------------- render helpers
function sevBadge(sev) {
  const s = sev || 'fault';
  return `<span class="badge sev-${esc(s)}">${esc(SEVERITY_TEXT[s] || s)}</span>`;
}
function statusBadge(st) {
  return `<span class="badge st-${st === 'ok' ? 'ok' : 'bad'}">${esc(STATUS_TEXT[st] || st || 'Unknown')}</span>`;
}
function telemetryAgeMs() {
  const t = parseTime(S.reading?.time);
  return t === null ? null : Date.now() - t;
}
function isTelemetryStale() {
  const a = telemetryAgeMs();
  return a === null || a > CFG.staleTelemetrySec * 1000;
}
function forecastStale() {
  const t = parseTime(S.forecast?.createdAt);
  return t === null || Date.now() - t > CFG.staleForecastSec * 1000;
}
function deviceOnline() {
  const d = S.device;
  if (!d) return null;
  const seen = parseTime(d.lastSeenAt);
  if (!d.online) return false;
  return seen === null || Date.now() - seen <= CFG.deviceOfflineSec * 1000;
}

// ---------------------------------------------------------------- render
function render() {
  renderHeader(); renderBanners(); renderUrgent(); renderProfiles(); renderAssessment(); renderAlarm();
  renderTiles(); renderForecast(); renderDevice(); renderResetCard();
}

function renderHeader() {
  const ap = profileById(activeProfileId());
  $('device-label').textContent = `Device ${deviceId}${ap ? `, ${ap.label} profile` : ''}`;
  // "Data": how this page receives updates. Short words: the small label above says what they are about.
  const live = $('pill-live');
  const lmap = {
    demo: ['Demo', 'pill-warn'], connected: ['Live', 'pill-ok'], connecting: ['Connecting…', 'pill-neutral'],
    offline: ['Offline', 'pill-bad'], error: ['Error', 'pill-bad'], auth_error: ['Password refused', 'pill-bad'],
    idle: ['Every minute', 'pill-neutral'],
  };
  const [lt, lc] = lmap[S.live] || lmap.idle;
  const canConnect = !DEMO && (S.live === 'auth_error' || S.live === 'idle'); // click opens the password dialog
  live.className = `pill ${lc}${canConnect ? ' pill-action' : ''}`;
  live.innerHTML = `<span>${esc(lt)}</span>`;
  live.title = canConnect ? 'Enter the dashboard password to get live updates' : (S.liveDetail || '');
  // "Device": online state and when the device was last heard from
  const dev = $('pill-device');
  const on = deviceOnline();
  const seen = parseTime(S.device?.lastSeenAt);
  dev.className = `pill ${on === null ? 'pill-neutral' : on ? 'pill-ok' : 'pill-bad'}`;
  dev.innerHTML = `<span>${esc(on === null ? 'Unknown' : on ? 'Online' : 'Offline')}${seen !== null ? `, seen ${esc(fmtAgo(Date.now() - seen))}` : ''}</span>`;
  $('pill-sim').hidden = !(S.reading?.simulated || S.device?.status?.simulated);
  $('demo-banner').hidden = !DEMO;
}

function renderBanners() {
  const msgs = [];
  if (!DEMO && ['offline', 'error', 'auth_error', 'idle'].includes(S.live)) {
    msgs.push(`Live updates unavailable${S.liveDetail ? ` (${esc(S.liveDetail)})` : ''}. Showing the last state stored by the server, refreshed every minute.`);
  }
  if (S.statusError && S.latestError) msgs.push(`Backend unreachable: ${esc(S.statusError)}`);
  const g = $('global-msg');
  g.hidden = msgs.length === 0; g.innerHTML = msgs.map((m) => `<div>${icon('i-info')} ${m}</div>`).join('');
  const rb = $('reset-banner');
  if (S.reset?.state === 'done' && Date.now() - S.reset.at < 10 * 60e3) {
    rb.hidden = false; rb.className = 'notice notice-warn';
    rb.innerHTML = `${icon('i-refresh')} Water replaced: previous readings and forecast were deleted. Monitoring restarts from an empty history.`;
  } else rb.hidden = true;
}

// Severity mark used inline: coloured text led by a shape (circle / triangle / square).
const mark = (sev, text) => `<span class="badge sev-${esc(sev)}">${esc(text)}</span>`;
// Data age, said once per card: a clock and plain text, amber when the data is old.
const asOf = (stale) => `<span class="asof${stale ? ' asof-stale' : ''}">${icon('i-clock')}${stale ? 'Last reading ' : 'Updated '}${esc(fmtAgo(telemetryAgeMs()))}</span>`;

// Status card: the headline first, a status mark beside it, then the numbers as a row of facts
// (label above a value), then one short note. Warning / critical cards get a full amber / red outline.
// Time left until a predicted crossing, from NOW (the forecast may be up to 2 h old): ["5", "h"].
function expectedIn(time) {
  const left = (parseTime(time) - Date.now()) / 3600e3;
  if (!(left > 0)) return ['now', ''];
  const [n, unit] = fmtHorizon(Math.max(1, Math.round(left))).split(' ');
  return [esc(n), unit];
}

function renderUrgent() {
  const el = $('urgent');
  const fact = (label, value, unit = '', over = false) =>
    `<div><dt>${esc(label)}</dt><dd${over ? ' class="over"' : ''}>${value}${unit ? `<small>${esc(unit)}</small>` : ''}</dd></div>`;
  const set = (tone, title, markHtml, facts = [], note = '') => {
    el.className = `card urgent u-${tone}`;
    el.innerHTML = `<div class="urgent-head"><h2 class="urgent-title">${title}</h2>${markHtml}</div>
      ${facts.length ? `<dl class="urgent-facts">${facts.join('')}</dl>` : ''}
      ${note ? `<p class="urgent-note">${note}</p>` : ''}`;
  };
  // "47 h" -> ["47", "h"], "2 days" -> ["2", "days"]: number large, unit small
  const split = (txt) => { const m = /^([\d.,]+)\s*(.*)$/.exec(txt); return m ? [esc(m[1]), m[2]] : [esc(txt), '']; };
  if (!S.latestLoaded && !S.latestError) { el.className = 'card urgent'; el.innerHTML = '<div class="skeleton">Loading…</div>'; return; }
  const r = S.reading;

  // 1. a current problem in the latest reading
  if (r && !isTelemetryStale() && r.severity !== 'normal') {
    const diags = (r.diagnostics || []).slice().sort((a, b) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0));
    const d = diags[0];
    const unit = d ? (UNIT_OF[d.parameter] || '') : '';
    const others = diags.slice(1).map((x) => esc(problemText(x))).join(', ');
    set(r.severity === 'warning' ? 'warn' : 'crit', d ? esc(problemText(d)) : 'A reading is outside its range',
      mark(r.severity, `${SEVERITY_TEXT[r.severity] || r.severity} now`),
      d ? [fact('Measured', esc(num(d.value, 2)), unit, true), fact('Limit', esc(d.limit ?? '—'), unit), fact('Other problems', String(diags.length - 1))] : [],
      `${others ? `Also: ${others}. ` : ''}Check the sensor and the water before acting.`);
    return;
  }
  // 2. no recent reading: say so plainly and point to the likely cause
  if (!r || isTelemetryStale()) {
    if (!r) { set('neutral', 'Waiting for the first reading', ''); return; }
    const on = deviceOnline();
    set('neutral', 'No recent data from the device', mark('none', 'No data'),
      [fact('Last reading', ...split(fmtAgo(telemetryAgeMs()))), fact('Device', on === null ? 'Unknown' : on ? 'Online' : 'Offline'),
        fact('Last state', esc(SEVERITY_TEXT[r.severity] || r.severity))],
      'The current condition is unknown. Check that the device is powered and connected to Wi-Fi.');
    return;
  }
  // 3. current reading normal: show the single urgent forecast result (device-side, validated sensors only)
  const f = S.forecast;
  const notGuarantee = 'A forecast is not a guarantee.';
  if (f?.simulated && !r.simulated) {
    set('neutral', 'Demo forecast', '<span class="badge sev-warning">Demo</span>', [],
      'Forecasts use generated history for testing. Live measurements remain real.');
    return;
  }
  if (!f || !f.available || forecastStale()) {
    const why = !f ? 'no forecast received yet.' : forecastStale() ? 'the latest forecast is outdated.'
      : (FORECAST_REASON_TEXT[f.reason] || `unavailable (${f.reason || 'unknown reason'}).`);
    set('ok', 'All readings are within range', mark('normal', 'Normal'), [], `Forecast: ${esc(why)}`);
    return;
  }
  const u = f.urgent;
  if (u) {
    const unit = UNIT_OF[u.parameter] || '';
    set(u.severity === 'critical' ? 'crit' : 'warn',
      `${esc(problemText(u))} predicted around ${esc(fmtTime(u.time))}`,
      mark(u.severity, SEVERITY_TEXT[u.severity] || u.severity),
      [fact('Predicted', esc(num(u.value, 1)), unit, true), fact('Limit', esc(num(u.limit, 0)), unit), fact('Expected in', ...expectedIn(u.time))],
      `${esc(RF_NOTE)}. ${notGuarantee}`);
    return;
  }
  set('ok', 'All readings are within range', mark('normal', 'Normal'), [],
    `No limit crossing predicted in the next ${esc(fmtHorizon(f.horizonHours))}. ${notGuarantee}`);
}

function renderProfiles() {
  const grid = $('env-grid');
  if (!S.profiles) {
    grid.innerHTML = S.profilesError ? `<div class="err">Profiles unavailable: ${esc(S.profilesError)} <button class="btn btn-sm" data-act="retry">Retry</button></div>` : '<div class="skeleton">Loading profiles…</div>';
    return;
  }
  const active = activeProfileId();
  const pp = S.pendingProfile;
  const busy = pp?.state === 'pending' || pp?.state === 'submitting';
  grid.innerHTML = S.profiles.map((p) => {
    const isActive = p.id === active;
    const isPending = busy && pp.profileId === p.id;
    const state = isActive ? '<span class="badge st-ok">Active</span>'
      : isPending ? '<span class="badge sev-warning">Pending device confirmation</span>' : '';
    return `<button type="button" class="env${isActive ? ' env-active' : ''}${isPending ? ' env-pending' : ''}" data-profile="${esc(p.id)}"
      aria-pressed="${isActive}" ${busy || isActive ? 'disabled' : ''}>
      ${icon(PROFILE_ICON[p.id] || 'i-drop', 'env-ic')}
      <span class="env-name">${esc(p.label || p.id)}</span>${state}</button>`;
  }).join('');
  const ap = profileById(active);
  const note = $('env-note');
  if (pp?.state === 'error') note.innerHTML = `<span class="err-text">${esc(pp.message)}</span>`;
  else if (pp?.state === 'applied') note.textContent = 'Environment change confirmed by device.';
  else if (pp?.state === 'pending') note.textContent = 'Waiting for the device to confirm…';
  else note.textContent = ap ? `v${ap.version ?? '?'}` : '';
  $('env-detail').innerHTML = ap
    ? `${esc(ap.summary || '')}${(ap.limitations || []).length ? `<br><span class="lim">${icon('i-info')} ${esc(ap.limitations[0])}</span>` : ''}`
    : (S.device ? 'Active environment not yet reported by the device.' : '');
}

function emptyReading() {
  return S.latestError ? `<div class="err">${esc(S.latestError)}</div>`
    : S.latestLoaded ? '<div class="empty">No measurement yet.</div>' : '<div class="skeleton">Loading…</div>';
}

// Quality index as a ring (share of the circle = score), coloured by the reading's severity.
function renderAssessment() {
  const el = $('assessment');
  const r = S.reading;
  if (!r) { el.innerHTML = emptyReading(); return; }
  const qi = r.qualityIndex;
  const has = Number.isFinite(qi);
  const C = 2 * Math.PI * 30; // ring circumference (r = 30)
  const share = has ? Math.max(0, Math.min(100, qi)) / 100 : 0;
  el.innerHTML = `<div class="stat-h"><span class="stat-title">Quality index</span></div>
    <div class="stat-body${isTelemetryStale() ? ' is-stale' : ''}">
      <svg class="ring sev-ring-${esc(r.severity)}" viewBox="0 0 72 72" role="meter" aria-label="Quality index" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${has ? qi : 0}">
        <circle class="ring-track" cx="36" cy="36" r="30"/>
        <circle class="ring-fill" cx="36" cy="36" r="30" stroke-dasharray="${(share * C).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 36 36)"/>
      </svg>
      <div><div class="stat-num">${has ? esc(num(qi, 0)) : '—'}<small>/100</small></div>${sevBadge(r.severity)}</div>
    </div>
    <div class="stat-f" title="Fuzzy (Mamdani) index. A critical reading overrides a good index.">${has ? `Fuzzy score for the ${esc(profileById(r.profileId)?.label || r.profileId)} profile` : 'Withheld: a sensor value is missing'}</div>`;
}

// Alarm state (the real LED/buzzer output reported by the device), with a round icon badge.
function renderAlarm() {
  const el = $('alarm');
  const on = S.reading?.alarm ?? S.device?.status?.alarm;
  if (on === undefined) { el.innerHTML = S.latestLoaded ? '<div class="empty">Alarm state not reported yet.</div>' : '<div class="skeleton">Loading…</div>'; return; }
  el.innerHTML = `<div class="stat-h"><span class="stat-title">Device alarm</span></div>
    <div class="stat-body ${on ? 'alarm-on' : 'alarm-off'}${S.reading && isTelemetryStale() ? ' is-stale' : ''}">
      <span class="badge-ic">${icon(on ? 'i-bell' : 'i-bell-off')}</span>
      <div><div class="stat-num">${on ? 'On' : 'Off'}</div><div class="small">LED and buzzer</div></div>
    </div>
    <div class="stat-f">Only a Critical reading turns it on. Forecasts never do.</div>`;
}

// Safe-range text for one parameter, from the active profile's warning limits.
function rangeText(t, unit) {
  if (!t) return '';
  const u = unit ? ` ${unit}` : '';
  if (t.warnLow != null && t.warnHigh != null) return `Safe range ${t.warnLow}–${t.warnHigh}${u}`;
  if (t.warnHigh != null) return `Safe below ${t.warnHigh}${u}`;
  if (t.warnLow != null) return `Safe above ${t.warnLow}${u}`;
  return '';
}

// Dial gauge (a 240° arc): critical / warning / safe zones from the profile limits and a needle
// at the value. A value beyond the scale pins the needle at the end; the number in the middle stays exact.
function dialSvg(v, t, canBeNegative = false) {
  if (!t || !Number.isFinite(v)) return '';
  const lo0 = t.critLow ?? t.warnLow ?? 0;
  const hi0 = t.critHigh ?? t.warnHigh;
  if (!Number.isFinite(hi0)) return '';
  const span = hi0 - lo0;
  const step = span >= 10 ? 1 : 0.5;
  let lo = t.critLow == null && t.warnLow == null ? 0 : Math.floor((lo0 - span * 0.25) / step) * step;
  if (!canBeNegative && lo < 0) lo = 0; // pH, TDS and turbidity scales never go below zero
  const hi = Math.ceil((hi0 + span * 0.25) / step) * step;
  const R = 50; const CX = 64; const CY = 60; // viewBox 128 x 112
  const ang = (x) => ((150 + (240 * (Math.min(hi, Math.max(lo, x)) - lo)) / (hi - lo)) * Math.PI) / 180;
  const pt = (a, r = R) => `${(CX + r * Math.cos(a)).toFixed(1)} ${(CY + r * Math.sin(a)).toFixed(1)}`;
  const arc = (a, b, cls) => (b <= a ? '' : `<path class="${cls}" d="M ${pt(ang(a))} A ${R} ${R} 0 ${ang(b) - ang(a) > Math.PI ? 1 : 0} 1 ${pt(ang(b))}"/>`);
  const cl = t.critLow ?? lo; const wl = t.warnLow ?? cl; const wh = t.warnHigh ?? hi; const ch = t.critHigh ?? hi;
  const a = ang(v);
  return `<svg class="dial-svg" viewBox="0 0 128 112" aria-hidden="true">
    ${arc(lo, cl, 'z-crit')}${arc(cl, wl, 'z-warn')}${arc(wl, wh, 'z-ok')}${arc(wh, ch, 'z-warn')}${arc(ch, hi, 'z-crit')}
    <path class="needle" d="M ${pt(a, R - 7)} L ${pt(a, R + 8)}"/>
    <text class="dial-lim" x="${(CX + R * Math.cos(ang(lo))).toFixed(1)}" y="110" text-anchor="middle">${esc(lo)}</text>
    <text class="dial-lim" x="${(CX + R * Math.cos(ang(hi))).toFixed(1)}" y="110" text-anchor="middle">${esc(hi)}</text>
  </svg>`;
}

function renderTiles() {
  const el = $('tiles');
  const r = S.reading;
  const stale = isTelemetryStale();
  // The header says plainly when the values are old instead of only fading them.
  $('ms-time').innerHTML = r ? asOf(stale) : '';
  if (!r) { el.innerHTML = `<div class="card">${emptyReading()}</div>`; return; }
  const diags = r.diagnostics || [];
  const limits = profileById(r.profileId)?.diagnostics || {};
  const tiles = PARAMS.map((p) => {
    const v = r.values?.[p.key];
    const st = r.sensorStatus?.[p.key] || 'missing';
    const mine = diags.filter((x) => x.parameter === p.key);
    const d = worst(mine.map((x) => x.severity));
    const has = Number.isFinite(v);
    const hit = mine.find((x) => x.severity === d);
    const unit = p.unitLabel ? ` ${esc(p.unitLabel)}` : '';
    const foot = !has ? esc(STATUS_TEXT[st] || 'No value')
      : d ? `<strong>${esc(SEVERITY_TEXT[d])}</strong>, limit ${Number.isFinite(hit?.limit) ? `${esc(hit.limit)}${unit}` : '—'}`
      : esc(rangeText(limits[p.key], p.unitLabel) || 'Within range');
    return `<div class="card tile${d ? ` tile-${d}` : ''}${stale ? ' is-stale' : ''}">
      <div class="tile-h"><span class="tile-title">${esc(p.label)}</span>${st !== 'ok' ? statusBadge(st) : ''}<span class="badge-ic">${icon(p.icon)}</span></div>
      <div class="dial">${dialSvg(v, limits[p.key], p.key === 'temperature')}
        <div class="dial-v"><span class="tile-v">${has ? esc(num(v, p.digits)) : '—'}</span>${has && p.unitLabel ? `<span class="unit">${esc(p.unitLabel)}</span>` : ''}</div></div>
      <div class="tile-f small">${foot}</div>
    </div>`;
  });
  // Water level: a round "fill" gauge (the strip gives only Normal / Low, so the fill is illustrative).
  const wl = r.waterLevel || {};
  const ld = worst(diags.filter((x) => x.parameter === 'waterLevel').map((x) => x.severity));
  const fillY = wl.state === 'low' ? 84 : wl.state === 'normal' ? 66 : 100;
  tiles.push(`<div class="card tile${ld ? ` tile-${ld}` : ''}${stale ? ' is-stale' : ''}">
    <div class="tile-h"><span class="tile-title">Water level</span><span class="badge-ic">${icon('i-level')}</span></div>
    <div class="dial">
      <svg class="level-svg" viewBox="0 0 128 112" aria-hidden="true">
        <defs><clipPath id="lv-clip"><circle cx="64" cy="56" r="40"/></clipPath></defs>
        <circle class="level-ring" cx="64" cy="56" r="47"/>
        <rect class="level-fill" x="0" y="${fillY}" width="128" height="112" clip-path="url(#lv-clip)"/>
      </svg>
      <div class="dial-v"><span class="tile-v">${esc(LEVEL_TEXT[wl.state] || wl.state || '—')}</span></div></div>
    <div class="tile-f small" title="The strip measures how much of it is wet, not the tank volume.${Number.isFinite(wl.rawMv) ? ` Raw ${esc(wl.rawMv)} mV.` : ''}">
      ${Number.isFinite(wl.cm) ? `${esc(num(wl.cm, 1))} cm on the level strip` : 'Level strip state'}</div>
  </div>`);
  el.innerHTML = tiles.join('');
}

/** Short mark for one forecast sensor (the full reason lives in "How this forecast works"). */
function sensorMark(s) {
  if (s.status === 'available') return mark('normal', 'Used');
  if (s.status === 'experimental') return mark('warning', 'Experimental');
  return '<span class="badge st-bad">Unavailable</span>';
}
/** Full sentence for one forecast sensor, shown inside the details. */
function sensorWhy(s) {
  if (s.status === 'experimental') {
    return s.reason === 'out_of_training_range'
      ? 'Experimental – current value outside the training range, not used for warnings.'
      : 'Experimental – not validated, not used for warnings.';
  }
  if (s.status !== 'available') return `Unavailable: ${FORECAST_REASON_TEXT[s.reason] || s.reason || 'no reason given.'}`;
  return '';
}

/**
 * First predicted hour that leaves the profile's safe (warning) range.
 * Display only: it reads the predicted line the device sent; it never changes a forecast or an alarm.
 * The device's own `urgent` (validated sensors only) wins when present.
 */
function forecastCrossing(f, prof) {
  const origin = parseTime(f.originTime);
  const u = f.urgent;
  if (u && parseTime(u.time) !== null) {
    return {
      hours: Math.max(0, (parseTime(u.time) - (origin ?? Date.now())) / 3600e3),
      parameter: u.parameter, value: u.value, limit: u.limit,
      severity: u.severity || 'warning', validated: true,
    };
  }
  const step = f.stepHours || 1;
  let best = null;
  for (const p of FORECAST_PARAMS) {
    const sn = f.sensors?.[p.key];
    const th = prof?.diagnostics?.[p.key];
    if (!sn?.values?.length || !th) continue;
    for (let i = 0; i < sn.values.length; i++) {
      const v = sn.values[i];
      if (!Number.isFinite(v)) continue;
      const critLow = Number.isFinite(th.critLow) && v < th.critLow;
      const critHigh = Number.isFinite(th.critHigh) && v > th.critHigh;
      const warnLow = Number.isFinite(th.warnLow) && v < th.warnLow;
      const warnHigh = Number.isFinite(th.warnHigh) && v > th.warnHigh;
      if (!critLow && !critHigh && !warnLow && !warnHigh) continue;
      const crit = critLow || critHigh;
      const limit = critLow ? th.critLow : critHigh ? th.critHigh : warnLow ? th.warnLow : th.warnHigh;
      const hours = (i + 1) * step;
      if (!best || hours < best.hours) {
        best = { hours, parameter: p.key, value: v, limit, severity: crit ? 'critical' : 'warning', validated: sn.status === 'available' };
      }
      break;
    }
  }
  return best;
}

function renderForecast() {
  const el = $('forecast');
  const f = S.forecast;
  $('fc-time').textContent = f ? `Updated ${fmtTime(f.createdAt)}` : '';
  if (!f) {
    el.innerHTML = S.forecastError ? `<div class="err">${esc(S.forecastError)}</div>`
      : (S.forecastLoaded ? '<div class="empty">No forecast received yet.</div>' : '<div class="skeleton">Loading…</div>');
    return;
  }
  const stale = forecastStale();
  // Status line first; a missing forecast says why right away (not hidden in the details).
  const [title, status] = stale ? ['Forecast outdated', '<span class="badge st-bad">Outdated</span>']
    : f.available ? [f.simulated ? 'Demo forecast' : 'Forecast ready', f.simulated ? '<span class="badge sev-warning">Demo</span>' : mark('normal', 'Available')]
      : [f.simulated ? 'Demo forecast unavailable' : 'No forecast yet', '<span class="badge st-bad">Unavailable</span>'];
  const demoNote = f.simulated ? '<p class="fc-reason"><strong>Demo forecast from generated history.</strong> These predictions are for testing; live readings are shown separately above.</p>' : '';
  const reason = !f.available ? `<p class="fc-reason">${esc(FORECAST_REASON_TEXT[f.reason] || f.reason || '')}</p>` : '';
  const sensors = Object.entries(f.sensors || {});
  const grid = sensors.map(([k, sn]) => `<dt>${esc(PARAM_LABEL[k] || k)}</dt><dd>${sensorMark(sn)}</dd>`).join('');
  const whys = sensors.filter(([, sn]) => sensorWhy(sn)).map(([k, sn]) => `<li><strong>${esc(PARAM_LABEL[k] || k)}</strong>: ${esc(sensorWhy(sn))}</li>`).join('');
  const details = `<details class="fc-more"${S.fcOpen ? ' open' : ''}><summary>How this forecast works</summary>
      <dl class="kv"><dt>Environment</dt><dd>${esc(ENV_TEXT[f.environment] || f.environment)}</dd>
        <dt>Model</dt><dd>${esc(RF_NOTE)}</dd><dt>History</dt><dd>${esc(fmtHorizon(f.historyHours))}</dd>
        ${f.available ? `<dt>Horizon</dt><dd>${esc(fmtHorizon(f.horizonHours))}, hour by hour</dd>` : ''}</dl>
      ${whys ? `<ul class="fc-whys">${whys}</ul>` : ''}
      <p>Experimental sensors are drawn on the charts but never raise a warning.</p></details>`;
  const charted = FORECAST_PARAMS.filter((p) => f.sensors?.[p.key]?.values?.length);
  const prof = profileById(f.profileId);

  // "After X hours the water will not be good": first predicted crossing of the safe range.
  const cross = f.available && !stale && prof ? forecastCrossing(f, prof) : null;
  const cp = cross ? FORECAST_PARAMS.find((p) => p.key === cross.parameter) : null;
  const unit = cp?.unitLabel ? ` ${cp.unitLabel}` : '';
  const digits = cp?.digits ?? 1;
  const eta = !f.available || !prof ? ''
    : cross
      ? `<p class="fc-eta ${cross.severity === 'critical' ? 'fc-eta-crit' : 'fc-eta-warn'}">${icon('i-clock')}<span>Water is predicted to leave the safe range in <strong>${esc(fmtHorizon(Math.max(1, Math.round(cross.hours))))}</strong> — ${esc(PARAM_LABEL[cross.parameter] || cross.parameter)} ${esc(num(cross.value, digits))}${esc(unit)} (limit ${esc(num(cross.limit, digits))}${esc(unit)}).</span></p>`
      : `<p class="fc-eta fc-eta-ok">${icon('i-check')}<span>Water is predicted to stay within the safe range for the next <strong>${esc(fmtHorizon(f.horizonHours))}</strong>.</span></p>`;
  const etaNote = cross && !cross.validated
    ? `<p class="fc-note">${f.simulated ? 'Demo data: this is not a prediction of your water. ' : ''}This uses an experimental sensor, so it is shown for information only and never raises an alarm.</p>`
    : '';

  // Readable predicted values at +1 h / +6 h / +24 h (no hover needed).
  const picks = [1, 6, 24].filter((h) => h <= (f.horizonHours || 0));
  const rows = charted.map((p) => {
    const sn = f.sensors[p.key];
    const cells = picks.map((h) => {
      const v = sn.values[h - 1];
      return `<td>${Number.isFinite(v) ? esc(num(v, p.digits)) : '—'}</td>`;
    }).join('');
    return `<tr><th scope="row">${esc(p.label)}${p.unitLabel ? ` <span class="muted">(${esc(p.unitLabel)})</span>` : ''}</th>${cells}</tr>`;
  }).join('');
  const valuesTable = rows && picks.length
    ? `<div class="fc-values-wrap"><table class="fc-values"><caption>Predicted values</caption>
        <thead><tr><th scope="col">Sensor</th>${picks.map((h) => `<th scope="col">+${h} h</th>`).join('')}</tr></thead>
        <tbody>${rows}</tbody></table></div>`
    : '';

  // Two columns on wide screens: status + sensor marks (details on request) on the left, values and charts on the right.
  el.innerHTML = `${eta}${etaNote}<div class="fc-layout"><div class="fc-meta">
    <div class="fc-status"><b>${title}</b>${status}</div>${demoNote}${reason}
    ${grid ? `<dl class="fc-grid">${grid}</dl>` : ''}${details}</div>
    ${charted.length ? `<div class="fc-body">${valuesTable}<p class="small muted"><span class="legend-line"></span> measured (hourly mean, last 24 h) &nbsp; <span class="legend-dash"></span> ${f.simulated ? 'demo predicted' : 'predicted'}</p>
      <div class="fc-charts">${charted.map((p) => `<figure class="chart"><figcaption>${icon(p.icon)} ${esc(p.label)}${p.unitLabel ? ` <span class="muted">(${esc(p.unitLabel)})</span>` : ''}${f.sensors[p.key].status === 'experimental' ? ' <span class="tag">experimental</span>' : ''}</figcaption><div class="chart-body" data-fc="${p.key}"></div></figure>`).join('')}</div></div>` : ''}</div>`;
  el.querySelector('.fc-more').addEventListener('toggle', (e) => { S.fcOpen = e.target.open; });
  const origin = parseTime(f.originTime);
  const step = (f.stepHours || 1) * 3600e3;
  for (const p of charted) {
    const s = f.sensors[p.key];
    renderChart(el.querySelector(`[data-fc="${p.key}"]`), {
      points: S.recent?.points || [], param: p, expectedSec: 3600, thresholds: prof?.diagnostics?.[p.key] || null,
      from: origin - 24 * 3600e3, to: origin + s.values.length * step,
      predicted: s.values.map((v, i) => ({ t: origin + (i + 1) * step, v })), experimental: s.status === 'experimental',
    });
  }
}

function renderDevice() {
  const el = $('device');
  const st = S.device?.status;
  if (!st) { el.innerHTML = S.statusError ? `<div class="err">Status unavailable: ${esc(S.statusError)}</div>` : (S.device ? '<div class="empty">No status received yet.</div>' : '<div class="skeleton">Loading…</div>'); return; }
  const sd = st.sd || {};
  const used = Number.isFinite(sd.usedPercent) ? sd.usedPercent : null;
  const seen = S.device.lastSeenAt;
  el.innerHTML = `
    <div class="storage">
      <div class="small">${icon('i-db')} SD card ${sd.mounted === false ? '<span class="badge st-bad">Not mounted</span>' : ''}${sd.outboxPending ? ' <span class="badge sev-warning">Unsent readings waiting</span>' : ''}</div>
      <div class="bar" role="meter" aria-label="SD usage" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${used ?? 0}">
        <span class="bar-fill ${used !== null && used >= 90 ? 'sevbg-warning' : 'sevbg-normal'}" style="width:${used !== null ? Math.max(1, used) : 0}%"></span></div>
      <div class="small muted">${used !== null ? `${esc(num(used, 1))} % used` : 'usage unknown'}</div>
    </div>
    <dl class="kv">
      <dt>Device clock</dt><dd>${st.timeSynced === undefined ? '—' : st.timeSynced ? 'NTP synchronised' : '<span class="badge st-bad">Not synchronised</span>'}</dd>
      <dt>Wi-Fi</dt><dd>${Number.isFinite(st.wifiRssi) ? `${esc(st.wifiRssi)} dBm` : '—'}</dd>
      <dt>Uptime</dt><dd>${Number.isFinite(st.uptimeSec) ? esc(fmtHorizon(st.uptimeSec / 3600)) : '—'}</dd>
      <dt>Firmware</dt><dd>${esc(st.firmware || '—')}</dd>
      <dt>Last seen</dt><dd>${esc(seen ? `${fmtTime(seen)} (${fmtAgo(Date.now() - parseTime(seen))})` : '—')}</dd>
    </dl>`;
}

function renderResetCard() {
  const el = $('reset-state');
  const r = S.reset;
  $('btn-reset').disabled = r?.state === 'submitting';
  if (!r) { el.innerHTML = ''; return; }
  if (r.state === 'submitting') el.innerHTML = '<span class="badge sev-warning">Submitting…</span>';
  else if (r.state === 'error') el.innerHTML = `<span class="err-text">${icon('i-alert')} ${esc(r.message)}</span>`;
  else el.innerHTML = `<div class="reset-st"><span class="badge st-ok">Completed</span> <span class="muted">${esc(fmtTime(r.at))}</span>
    <div>Readings and forecast deleted on the server. The device deletes its SD data when it receives the command (kept by the broker while it is offline).</div></div>`;
}

function renderHistory() {
  const box = $('charts');
  const note = $('hs-note');
  document.querySelectorAll('#range button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.range === S.history.range)));
  const h = S.history;
  if (h.error) { box.innerHTML = `<div class="err">History unavailable: ${esc(h.error)} <button class="btn btn-sm" data-act="history">Retry</button></div>`; note.textContent = ''; return; }
  if (!h.data) { box.innerHTML = '<div class="skeleton tall">Loading history…</div>'; note.textContent = ''; return; }
  const pts = h.data.points || [];
  note.textContent = `${h.data.interval === 'raw' ? 'Every reading' : `${h.data.interval} averages`} · ${pts.length} points · missing data shown as breaks${h.loading ? ' · refreshing…' : ''}`;
  if (pts.length === 0) { box.innerHTML = '<div class="empty">No history in this range yet. Charts fill as new data arrives.</div>'; return; }
  const prof = profileById(activeProfileId());
  box.innerHTML = PARAMS.map((p) => `<figure class="chart"><figcaption>${icon(p.icon)} ${esc(p.label)}${p.unitLabel ? ` <span class="muted">(${esc(p.unitLabel)})</span>` : ''}</figcaption><div class="chart-body" data-param="${p.key}"></div></figure>`).join('');
  for (const p of PARAMS) {
    renderChart(box.querySelector(`[data-param="${p.key}"]`), {
      points: pts, param: p, from: h.from, to: h.to, expectedSec: RANGES[h.range].expectedSec, thresholds: prof?.diagnostics?.[p.key] || null,
    });
  }
}

// ---------------------------------------------------------------- actions
function requestProfile(pid) {
  const p = profileById(pid);
  const dlg = $('dlg-config');
  $('dlg-config-text').innerHTML = `Switch monitoring environment to <strong>${esc(p?.label || pid)}</strong>?${p?.limitations?.length ? `<br><span class="small">${esc(p.limitations[0])}</span>` : ''}`;
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'confirm') return;
    S.pendingProfile = { profileId: pid, state: 'submitting' };
    render();
    try {
      await backend.postProfile(pid);
      const pending = { profileId: pid, state: 'pending' };
      S.pendingProfile = pending;
      setTimeout(() => {
        if (S.pendingProfile !== pending) return; // confirmed or replaced meanwhile
        S.pendingProfile = { profileId: pid, state: 'error', message: 'The device did not confirm the change within 2 minutes (offline?). Try again.' };
        render();
      }, 120e3);
      // drop a forecast of the previous environment only: the device may already have sent the new one
      if (S.forecast?.profileId !== pid) S.forecast = null;
      afterStatus(); // the device may already have confirmed
    } catch (e) {
      S.pendingProfile = { profileId: pid, state: 'error', message: `Request failed: ${errText(e)}` };
    }
    render();
  }, { once: true });
  dlg.returnValue = ''; // Esc keeps the previous value: never reuse an old "confirm"
  dlg.showModal();
}

function requestWaterReplaced() {
  const dlg = $('dlg-reset'); const ack = $('reset-ack'); const go = $('reset-confirm');
  ack.checked = false; go.disabled = true;
  ack.onchange = () => { go.disabled = !ack.checked; };
  dlg.addEventListener('close', async () => {
    if (dlg.returnValue !== 'confirm' || !ack.checked) return; // Cancel: no effect at all
    S.reset = { state: 'submitting' };
    render();
    try {
      const at = Math.floor(Date.now() / 1000) * 1000;
      await backend.postWaterReplaced();
      // Everything older belongs to the old water: also ignore delayed or retained MQTT messages.
      S.floor = at;
      S.reset = { state: 'done', at };
      S.reading = null; S.forecast = null; S.history.data = null;
      loadCore().then(loadHistory);
    } catch (e) {
      S.reset = { state: 'error', message: `Request failed: ${errText(e)}. Nothing was deleted.` };
    }
    render(); renderHistory();
  }, { once: true });
  dlg.returnValue = ''; // Esc keeps the previous value: never reuse an old "confirm"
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
    onMessage: onLive,
  });
}
function askMqttPassword() {
  const dlg = $('dlg-mqtt'); const inp = $('mqtt-input');
  if (dlg.open) return; // already asking
  inp.value = '';
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'ok' && inp.value) { storeMqttPassword(inp.value); startLive(); } else { S.live = 'idle'; render(); }
  }, { once: true });
  dlg.returnValue = ''; // Esc keeps the previous value: never reuse an old "confirm"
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
  else if (t.id === 'btn-reset') requestWaterReplaced();
  else if (t.id === 'pill-live' && !DEMO && (S.live === 'auth_error' || S.live === 'idle')) askMqttPassword();
});

// Section tabs in the header: underline the tab of the section currently on screen.
const navLinks = [...document.querySelectorAll('.topnav a')];
const inView = new Set();
const navObserver = new IntersectionObserver((entries) => {
  for (const e of entries) { if (e.isIntersecting) inView.add(e.target.id); else inView.delete(e.target.id); }
  // the topmost section in view wins (several can be in view, e.g. while the page is still loading)
  const current = navLinks.find((a) => inView.has(a.hash.slice(1)));
  if (current) navLinks.forEach((a) => (a === current ? a.setAttribute('aria-current', 'location') : a.removeAttribute('aria-current')));
}, { rootMargin: '-120px 0px -65% 0px' }); // the band just under the sticky header
navLinks.forEach((a) => { const sec = document.querySelector(a.hash); if (sec) navObserver.observe(sec); });

let resizeTimer = null;
new ResizeObserver(() => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { renderHistory(); renderForecast(); }, 150); }).observe($('charts'));

// Freshness labels tick; REST polling only while the live link is down.
setInterval(() => {
  if (!DEMO && S.live !== 'connected') loadCore(); else render();
}, 60000);
setInterval(() => render(), 15000);
setInterval(() => loadHistory(), 5 * 60000);

render();
loadCore().then(() => { loadHistory(); startLive(); });
