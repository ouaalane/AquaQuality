// DEMO mode (?demo=1): a local, in-browser fake backend producing SYNTHETIC data.
// It never contacts the server or broker and is labelled prominently in the UI.
// Message shapes follow contracts/README.md so the same rendering code is exercised.

const DEV = 'demo-01';
const HOUR = 3600e3;
const ENV = { normal_water: 'natural_freshwater', aquarium: 'aquarium', aquaculture: 'aquaculture', swimming_pool: 'swimming_pool' };

const PROFILES = [
  { id: 'normal_water', version: 1, label: 'Natural Freshwater', summary: 'General physicochemical monitoring of fresh water. Not a drinking-water certification.',
    limitations: ['No microbiological or chemical-contaminant measurement: never indicates potable water.'],
    diagnostics: { ph: { warnLow: 6.5, warnHigh: 8.5, critLow: 6.0, critHigh: 9.0 }, temperature: { warnLow: 2, warnHigh: 25, critHigh: 35 }, tds: { warnHigh: 600, critHigh: 1000 }, turbidity: { warnHigh: 5, critHigh: 25 } } },
  { id: 'aquarium', version: 1, label: 'Aquarium', summary: 'Representative tropical freshwater community aquarium prototype ranges.',
    limitations: ['Species tolerances vary widely; representative prototype ranges only.'],
    diagnostics: { ph: { warnLow: 6.5, warnHigh: 7.8, critLow: 6.0, critHigh: 8.3 }, temperature: { warnLow: 24, warnHigh: 28, critLow: 21, critHigh: 31 }, tds: { warnLow: 100, warnHigh: 400, critHigh: 600 }, turbidity: { warnHigh: 10, critHigh: 25 } } },
  { id: 'aquaculture', version: 1, label: 'Aquaculture', summary: 'Representative warm-water freshwater pond/tank prototype ranges.',
    limitations: ['No dissolved oxygen or ammonia measurement.'],
    diagnostics: { ph: { warnLow: 6.5, warnHigh: 8.5, critLow: 6.0, critHigh: 9.0 }, temperature: { warnLow: 20, warnHigh: 30, critLow: 15, critHigh: 34 }, tds: { warnLow: 60, warnHigh: 800, critHigh: 1000 }, turbidity: { warnHigh: 50, critHigh: 100 } } },
  { id: 'swimming_pool', version: 1, label: 'Swimming Pool', summary: 'Physicochemical indicators for a chlorinated freshwater pool.',
    limitations: ['No chlorine or microbiological measurement: cannot assess disinfection.'],
    diagnostics: { ph: { warnLow: 7.2, warnHigh: 7.8, critLow: 7.0, critHigh: 8.0 }, temperature: { warnLow: 20, warnHigh: 30, critHigh: 35 }, tds: { warnHigh: 1500, critHigh: 3000 }, turbidity: { warnHigh: 0.5, critHigh: 3.0 } } },
];

const iso = (t) => new Date(Math.floor(t / 1000) * 1000).toISOString().replace('.000Z', 'Z');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

export function createDemoBackend(emit) {
  const st = { profileId: 'aquarium', waterSince: Date.now() - 9 * 86400e3 };
  // Smooth synthetic signals (TDS slowly rises so that a predicted warning appears).
  const series = (t) => {
    const h = t / HOUR;
    return {
      ph: 7.15 + 0.12 * Math.sin(h / 5) + 0.02 * Math.sin(h * 3.1),
      temperature: 25.6 + 1.1 * Math.sin((h - 6) * Math.PI / 12) + 0.08 * Math.sin(h * 7),
      tds: 330 + 0.25 * ((t - st.waterSince) / HOUR) + 6 * Math.sin(h / 3),
      turbidity: 3.2 + 1.2 * Math.max(0, Math.sin(h / 9)) + 0.3 * Math.sin(h * 2.3),
    };
  };
  const limits = () => PROFILES.find((p) => p.id === st.profileId).diagnostics;

  function reading(t) {
    const v = series(t);
    const diagnostics = [];
    for (const k of Object.keys(v)) {
      const d = limits()[k];
      if (Number.isFinite(d.warnHigh) && v[k] > d.warnHigh) {
        const critical = Number.isFinite(d.critHigh) && v[k] > d.critHigh;
        diagnostics.push({ parameter: k, problem: 'too_high', severity: critical ? 'critical' : 'warning', value: round(v[k]), limit: critical ? d.critHigh : d.warnHigh });
      }
    }
    const severity = diagnostics.some((d) => d.severity === 'critical') ? 'critical' : diagnostics.length ? 'warning' : 'normal';
    return {
      deviceId: DEV, simulated: true, time: iso(t), profileId: st.profileId,
      values: { ph: round(v.ph), temperature: round(v.temperature, 1), tds: Math.round(v.tds), turbidity: round(v.turbidity, 1) },
      sensorStatus: { ph: 'ok', temperature: 'ok', tds: 'ok', turbidity: 'ok' },
      waterLevel: { state: 'normal', rawMv: 1710, cm: 3.8 },
      qualityIndex: severity === 'normal' ? 84.2 : severity === 'warning' ? 52 : 28, severity, alarm: severity !== 'normal', diagnostics,
    };
  }

  function forecast(now = Date.now()) {
    const origin = Math.floor(now / HOUR) * HOUR;
    const historyHours = Math.floor((origin - st.waterSince) / HOUR);
    const horizonHours = historyHours >= 14 * 24 ? 168 : historyHours >= 7 * 24 ? 72 : historyHours >= 3 * 24 ? 24 : 0;
    const env = ENV[st.profileId];
    const status = { ph: ['available', null], temperature: ['experimental', null], tds: ['available', null], turbidity: ['experimental', 'out_of_training_range'], waterLevel: ['experimental', null] };
    const sensors = {};
    for (const [k, [s, reason]] of Object.entries(status)) {
      const ok = horizonHours > 0 && s !== 'unavailable';
      sensors[k] = {
        status: horizonHours > 0 ? s : 'unavailable', reason: horizonHours > 0 ? reason : 'not_enough_history', model: ok ? `${env}/${k}@1` : null,
        // water level (cm): slow evaporation; the other sensors follow the demo signals
        values: ok ? Array.from({ length: horizonHours }, (_, i) => (k === 'waterLevel'
          ? round(3.8 - 0.004 * (i + 1), 2) : round(series(origin + (i + 1) * HOUR)[k], 2))) : [],
      };
    }
    // urgent: earliest warning crossing among AVAILABLE sensors only
    let urgent = null;
    for (const k of ['ph', 'tds']) {
      const d = limits()[k];
      const i = sensors[k].values.findIndex((v) => v > (d.warnHigh ?? Infinity));
      if (sensors[k].status === 'available' && i >= 0 && (!urgent || i + 1 < urgent.hoursAhead)) {
        urgent = { hoursAhead: i + 1, time: iso(origin + (i + 1) * HOUR), parameter: k, problem: 'too_high', severity: 'warning', value: sensors[k].values[i], limit: d.warnHigh };
      }
    }
    return {
      deviceId: DEV, simulated: true, profileId: st.profileId, environment: env,
      // like the device: an unavailable forecast has originTime null and is created now
      createdAt: iso(horizonHours > 0 ? origin + 4000 : Date.now()), originTime: horizonHours > 0 ? iso(origin) : null,
      available: horizonHours > 0, reason: horizonHours > 0 ? null : 'not_enough_history', historyHours,
      stepHours: 1, horizonHours, sensors, urgent,
    };
  }

  function status() {
    return {
      deviceId: DEV, simulated: true, online: true, firmware: '2.0.0-demo', profileId: st.profileId, alarm: latest?.alarm ?? false,
      timeSynced: true, wifiRssi: -58, uptimeSec: 86400, sd: { mounted: true, usedPercent: 0.7, outboxPending: false },
    };
  }

  let latest = reading(Date.now() - 30e3);
  let fc = forecast();
  const timers = [];
  timers.push(setInterval(() => { latest = reading(Date.now()); emit('telemetry', latest); }, 5000));
  timers.push(setInterval(() => emit('status', status()), 15000));
  timers.push(setInterval(() => { fc = forecast(); emit('forecast', fc); }, 60000));

  return {
    deviceId: DEV,
    async profiles() { await delay(150); return { profiles: PROFILES }; },
    async status() { await delay(150); return { online: true, lastSeenAt: iso(Date.now() - 20e3), status: status() }; },
    async latest() { await delay(200); return { reading: latest }; },
    async forecast() { await delay(200); return { forecast: fc }; },
    async history({ from, to, interval }) {
      await delay(300);
      const a = Math.max(Date.parse(from), st.waterSince); const b = Math.min(Date.parse(to), Date.now());
      const step = { raw: 60, '15m': 900, '1h': 3600, '1d': 86400 }[interval] * 1000;
      const points = [];
      for (let t = Math.ceil(a / step) * step; t < b; t += step) {
        if (t > Date.now() - 6 * HOUR && t < Date.now() - 5.2 * HOUR) continue; // synthetic gap
        points.push({ time: iso(t), ...series(t), qualityIndex: 84 });
      }
      return { interval, points };
    },
    async postProfile(profileId) {
      await delay(200);
      setTimeout(() => {
        st.profileId = profileId;
        emit('status', status());
        latest = reading(Date.now()); emit('telemetry', latest);
        fc = forecast(); emit('forecast', fc);
      }, 3000);
      return { ok: true };
    },
    async postWaterReplaced() {
      await delay(200);
      st.waterSince = Date.now();
      setTimeout(() => { fc = forecast(); emit('forecast', fc); latest = reading(Date.now()); emit('telemetry', latest); }, 2000);
      return { ok: true };
    },
    stop() { timers.forEach(clearInterval); },
  };
}
