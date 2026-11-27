// DEMO mode (?demo=1): a local, in-browser fake backend producing SYNTHETIC data.
// It never contacts the server or broker and is labelled prominently in the UI.
// Shapes follow contracts/README.md so the same rendering code is exercised.

const DEV = 'demo-01';

const PROFILES = [
  { id: 'normal_water', version: 1, label: 'Normal Water', summary: 'General physicochemical monitoring of fresh water. Not a drinking-water certification.',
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

const iso = (t) => new Date(t).toISOString();
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

export function createDemoBackend(emit) {
  const st = { generation: 1, sessionId: 3, profileId: 'aquarium', seq: 5000, fseq: 40, sessionStart: Date.now() - 9 * 86400e3, resets: 0 };
  const series = (t) => {
    const h = t / 3600e3;
    return {
      ph: 7.15 + 0.12 * Math.sin(h / 5) + 0.02 * Math.sin(h * 3.1),
      temperature: 25.6 + 1.1 * Math.sin((h - 6) * Math.PI / 12) + 0.08 * Math.sin(h * 7),
      tds: 280 + 0.4 * ((t - st.sessionStart) / 3600e3) + 6 * Math.sin(h / 3),
      turbidity: 3.2 + 1.2 * Math.max(0, Math.sin(h / 9)) + 0.3 * Math.sin(h * 2.3),
    };
  };
  const profile = () => PROFILES.find((p) => p.id === st.profileId);

  function record(t) {
    const v = series(t);
    const prof = profile();
    const diags = [];
    for (const [k, unit] of [['ph', 'pH'], ['temperature', 'degC'], ['tds', 'ppm'], ['turbidity', 'NTU']]) {
      const d = prof.diagnostics[k] || {};
      if (Number.isFinite(d.warnHigh) && v[k] > d.warnHigh) {
        diags.push({ code: `${k === 'temperature' ? 'TEMP' : k.toUpperCase()}_TOO_HIGH`, parameter: k, value: +v[k].toFixed(2), unit,
          severity: Number.isFinite(d.critHigh) && v[k] > d.critHigh ? 'critical' : 'warning', boundary: d.warnHigh,
          message: `${k} above the profile warning boundary` });
      }
    }
    const sev = diags.some((d) => d.severity === 'critical') ? 'critical' : diags.length ? 'warning' : 'normal';
    st.seq += 1;
    return {
      recordId: `${DEV}:${st.seq}`, seq: st.seq, generation: st.generation, sessionId: st.sessionId,
      profileId: st.profileId, profileVersion: 1, time: iso(t), timeUnknown: false, timeReconstructed: false,
      bootId: 7, uptimeMs: 3600e3,
      measurements: {
        ph: { value: +v.ph.toFixed(2), unit: 'pH', status: 'ok', rawMv: 1510 },
        temperature: { value: +v.temperature.toFixed(1), unit: 'degC', status: 'ok', rawMv: null },
        tds: { value: Math.round(v.tds), unit: 'ppm', status: 'ok', rawMv: 640 },
        turbidity: { value: +v.turbidity.toFixed(1), unit: 'NTU', status: 'ok', rawMv: 2890 },
      },
      waterLevel: { rawMv: 1710, immersionPct: null, state: 'normal', status: 'ok' },
      assessment: {
        qualityIndex: sev === 'normal' ? 84.2 : sev === 'warning' ? 52.0 : 28.0, severity: sev, fisStatus: 'ok',
        rules: [{ id: 'R41', strength: 0.71 }, { id: 'R42', strength: 0.22 }], diagnostics: diags,
      },
      alarm: { active: sev !== 'normal', recoveryCount: 0, recoveryRequired: 3 },
    };
  }

  function forecast() {
    const now = Date.now();
    const origin = Math.floor(now / 900e3) * 900e3;
    const labels = [['+1h', 4], ['+2h', 8], ['+3h', 12], ['+15h', 60], ...[1, 2, 3, 4, 5, 6, 7].map((d) => [`+${d}d`, d * 96])];
    st.fseq += 1;
    const cps = labels.map(([label, steps]) => {
      const t = origin + steps * 900e3; const v = series(t);
      const tdsHigh = v.tds > profile().diagnostics.tds.warnHigh;
      return { label, steps, targetTime: iso(t),
        values: { ph: +v.ph.toFixed(2), temperature: +v.temperature.toFixed(1), tds: Math.round(v.tds), turbidity: +v.turbidity.toFixed(1) },
        status: 'ok', assessment: { qualityIndex: tdsHigh ? 51 : 80, severity: tdsHigh ? 'warning' : 'normal', codes: tdsHigh ? ['TDS_TOO_HIGH'] : [] } };
    });
    const first = cps.find((c) => c.assessment.severity !== 'normal');
    return {
      forecastId: `${DEV}:g${st.generation}:s${st.sessionId}:f${st.fseq}`, forecastSeq: st.fseq,
      generation: st.generation, sessionId: st.sessionId, profileId: st.profileId, profileVersion: 1,
      policyVersion: 'holt-adaptive-1', status: 'available', unavailableReason: null,
      originTime: iso(origin), createdAt: iso(origin + 4000),
      history: { validBuckets: 864, durationHours: 216, limitingParameter: 'tds' },
      candidateHorizonHours: 72, enabledHorizonHours: 72, evaluatedHorizonHours: 72,
      validation: { status: 'provisional', approvedHorizonDays: 7, criterionId: null },
      model: { fittedAt: iso(origin - 5 * 3600e3), params: {} },
      checkpoints: cps.filter((c) => c.steps <= 72 * 4),
      urgent: first && first.steps <= 288
        ? { type: 'predicted', label: first.label, targetTime: first.targetTime, severity: 'warning', reason: 'TDS predicted above the profile warning boundary', horizonHours: first.steps / 4 }
        : { type: 'none', label: null, targetTime: null, severity: null, reason: null, horizonHours: null },
    };
  }

  function status(online = true) {
    return {
      v: 1, kind: 'live_status', deviceId: DEV, publishedAt: iso(Date.now()), online, lastSeenAt: iso(Date.now() - 20e3),
      generation: st.generation,
      activeProfile: { profileId: st.profileId, profileVersion: 1, sessionId: st.sessionId, generation: st.generation },
      pendingConfig: st.pendingConfig || null,
      reset: st.reset || { state: 'idle' },
      device: {
        online: true, firmware: '1.0.0-demo', timeSynced: true, wifiRssi: -58,
        storage: { mounted: true, fault: null, totalBytes: 1967128576, usedBytes: 14_200_000, utilization: 0.0072, pressure: false,
          compaction: 'idle', pendingRecords: 0, pendingSummaries: 0, note: null },
        alarm: { active: false, recoveryCount: 0 },
        sensors: { ph: 'ok', temperature: 'ok', tds: 'ok', turbidity: 'ok', waterLevel: 'ok' },
        forecast: { lastForecastSeq: st.fseq, pendingSync: false }, reset: { lastResetId: null, phase: 'idle' }, heapFree: 81234,
      },
    };
  }

  function wrapTelemetry(rec) {
    return { v: 1, kind: 'live_telemetry', deviceId: DEV, generation: st.generation, sessionId: st.sessionId,
      publishedAt: iso(Date.now()), record: rec, receivedAt: iso(Date.now()), simulated: true };
  }

  let latest = record(Date.now() - 30e3);
  let fc = forecast();
  const timers = [];
  timers.push(setInterval(() => { latest = record(Date.now()); emit('telemetry', wrapTelemetry(latest)); }, 5000));
  timers.push(setInterval(() => emit('status', status()), 15000));
  timers.push(setInterval(() => { fc = forecast(); emit('forecast', { v: 1, kind: 'live_forecast', deviceId: DEV, generation: st.generation, sessionId: st.sessionId, publishedAt: iso(Date.now()), forecast: fc, receivedAt: iso(Date.now()), stale: false }); }, 60000));

  return {
    deviceId: DEV,
    async profiles() { await delay(150); return { profiles: PROFILES }; },
    async status() { await delay(150); return status(); },
    async latest() { await delay(200); return latest ? wrapTelemetry(latest) : null; },
    async forecast() { await delay(200); return fc ? { forecast: fc, stale: false, receivedAt: fc.createdAt } : null; },
    async history({ from, to, resolution }) {
      await delay(300);
      const a = Math.max(Date.parse(from), st.sessionStart); const b = Date.parse(to);
      const step = { raw: 60, '5m': 300, '15m': 900, '1h': 3600, '1d': 86400 }[resolution] * 1000;
      const points = [];
      for (let t = Math.ceil(a / step) * step; t < b; t += step) {
        if (t > Date.now() - 6 * 3600e3 && t < Date.now() - 5.2 * 3600e3) continue; // synthetic gap
        const v = series(t); const params = {};
        for (const k of Object.keys(v)) {
          const spread = { ph: 0.04, temperature: 0.2, tds: 4, turbidity: 0.6 }[k] * (resolution === 'raw' ? 0 : 1);
          params[k] = { mean: v[k], min: v[k] - spread, max: v[k] + spread, validCount: step / 60000 };
        }
        points.push({ t0: iso(t), t1: iso(t + step), source: resolution === 'raw' ? 'raw' : 'aggregate', count: step / 60000, params, worstSeverity: 'normal', overlapUnreconciled: false });
      }
      return { deviceId: DEV, generation: st.generation, from, to, resolution, points, gaps: [{ from: iso(Date.now() - 6 * 3600e3), to: iso(Date.now() - 5.2 * 3600e3) }], nextCursor: null };
    },
    async postConfig(body) {
      await delay(200);
      const requestId = `c-demo-${Date.now()}`;
      st.pendingConfig = { requestId, profileId: body.profileId, state: 'pending' };
      emit('status', status());
      setTimeout(() => {
        st.profileId = body.profileId; st.sessionId += 1; st.pendingConfig = null; st.sessionStart = Date.now();
        emit('status', status());
        latest = record(Date.now()); emit('telemetry', wrapTelemetry(latest));
        fc = null;
        emit('forecast', { v: 1, kind: 'live_forecast', deviceId: DEV, generation: st.generation, sessionId: st.sessionId, publishedAt: iso(Date.now()),
          forecast: { ...forecast(), status: 'unavailable', unavailableReason: 'insufficient_history', checkpoints: [], candidateHorizonHours: 0, enabledHorizonHours: 0, evaluatedHorizonHours: 0, urgent: { type: 'none' } }, stale: false });
      }, 3000);
      return { requestId, state: 'pending' };
    },
    async postReset() {
      await delay(200);
      const resetId = `r-demo-${Date.now()}`;
      const pub = (state, message) => emit('reset', { v: 1, kind: 'live_reset', deviceId: DEV, publishedAt: iso(Date.now()), resetId, state, generation: st.generation, message });
      st.reset = { resetId, state: 'pending' };
      setTimeout(() => pub('pending', 'Waiting for device acknowledgement'), 100);
      setTimeout(() => pub('device_applied', 'Device SD archive cleared; database cleanup running'), 2500);
      setTimeout(() => {
        st.generation += 1; st.sessionId += 1; st.sessionStart = Date.now(); latest = null; fc = null; st.reset = { resetId, state: 'applied' };
        pub('applied', 'Previous monitoring history removed from device and database');
        emit('telemetry', { v: 1, kind: 'live_telemetry', deviceId: DEV, generation: st.generation, sessionId: st.sessionId, publishedAt: iso(Date.now()), record: null });
        emit('forecast', { v: 1, kind: 'live_forecast', deviceId: DEV, generation: st.generation, sessionId: st.sessionId, publishedAt: iso(Date.now()), forecast: null, stale: false });
        emit('status', status());
      }, 5000);
      return { resetId, state: 'pending' };
    },
    stop() { timers.forEach(clearInterval); },
  };
}
