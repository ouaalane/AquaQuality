/**
 * AQua Quality SIMULATED device (contract v1, see contracts/README.md).
 *
 * Every message it produces carries `"simulated": true`. It reproduces the device side of the
 * protocol (telemetry, sync backfill, summaries, latest-only forecasts, status + LWT,
 * config_ack, reset_ack, durable-ACK bookkeeping) so the backend and dashboard can be exercised
 * without hardware. Measurement values are synthetic random walks, NOT real water data, and the
 * "forecast" is a naive linear extrapolation used only to exercise the data path – it is not the
 * firmware's Holt model.
 *
 * This module has no runtime dependencies: pass an MQTT.js-compatible `connect` function.
 */

const PARAMS = ['ph', 'temperature', 'tds', 'turbidity'];
const UNITS = { ph: 'pH', temperature: 'degC', tds: 'ppm', turbidity: 'NTU' };
const iso = (ms) => new Date(ms).toISOString();

export class SimDevice {
  /**
   * @param {object} o
   * @param {string} o.deviceId
   * @param {(url: string, opts: object) => any} o.connect  MQTT.js `connect`
   * @param {string} o.url
   * @param {string} [o.username]
   * @param {string} [o.password]
   * @param {string} [o.profileId]
   * @param {number} [o.generation]
   * @param {number} [o.sessionId]
   * @param {number} [o.seqStart]
   * @param {() => number} [o.now]   clock (ms) – injectable for tests
   * @param {(msg: string) => void} [o.log]
   */
  constructor(o) {
    this.o = o;
    this.deviceId = o.deviceId;
    this.generation = o.generation ?? 1;
    this.sessionId = o.sessionId ?? 1;
    this.profileId = o.profileId ?? 'aquarium';
    this.profileVersion = 1;
    this.approvedHorizonDays = 7;
    this.bootId = Math.floor(Math.random() * 1e6);
    this.seq = o.seqStart ?? 1;
    this.summarySeq = 1;
    this.forecastSeq = 0;
    this.msgCounter = 0;
    this.now = o.now ?? (() => Date.now());
    this.bootAt = this.now();
    this.log = o.log ?? (() => {});
    /** recordId -> payload awaiting durable ACK */
    this.pending = new Map();
    /** summaryId -> summary awaiting durable ACK */
    this.pendingSummaries = new Map();
    /** id -> sentAt for in-flight items */
    this.inFlight = new Map();
    /** id -> reason for items the backend rejected (kept recoverable) */
    this.rejected = new Map();
    this.acked = new Set();
    this.ackLog = [];
    /** latest forecast snapshot + its sync state (latest-only policy) */
    this.latestForecast = null;
    this.forecastSynced = false;
    this.appliedResets = new Map();
    this.configAcks = new Map();
    this.offline = false;
    this.state = { ph: 7.1, temperature: 25.5, tds: 320, turbidity: 3.0 };
    this.events = [];
  }

  async start() {
    const will = { topic: this.t('status'), payload: JSON.stringify({ v: 1, kind: 'status', deviceId: this.deviceId, online: false, lwt: true }), qos: 1, retain: true };
    this.client = this.o.connect(this.o.url, {
      clientId: `${this.deviceId}-sim-${this.bootId}`, username: this.o.username, password: this.o.password,
      clean: true, will, reconnectPeriod: 1000, protocolVersion: 4,
    });
    this.client.on('message', (topic, buf) => this.onMessage(topic, buf).catch((e) => this.log(`sim handler error: ${e.message}`)));
    await new Promise((resolve, reject) => {
      this.client.once('connect', resolve);
      this.client.once('error', reject);
    });
    await this.client.subscribeAsync([this.t('ack'), this.t('config'), this.t('reset')], { qos: 1 });
    await this.publishStatus(true);
  }

  async stop({ graceful = true } = {}) {
    if (!this.client) return;
    if (graceful) await this.publishStatus(false);
    await this.client.endAsync(!graceful);
  }

  /** Simulates an abrupt connection loss (broker publishes the LWT). */
  async crash() {
    this.client.stream.destroy();
    await this.client.endAsync(true);
  }

  t(suffix) {
    return `aqua/${this.deviceId}/${suffix}`;
  }

  envelope(kind, payload) {
    return {
      v: 1, kind, deviceId: this.deviceId, generation: this.generation, sessionId: this.sessionId,
      profileId: this.profileId, profileVersion: this.profileVersion,
      messageId: `${this.deviceId}:m:${this.bootId}-${++this.msgCounter}`,
      producedAt: iso(this.now()), bootId: this.bootId, uptimeMs: Math.max(0, this.now() - this.bootAt),
      simulated: true, fw: 'sim-1.0.0', payload,
    };
  }

  async pub(suffix, body, retain = false) {
    await this.client.publishAsync(this.t(suffix), JSON.stringify(body), { qos: 1, retain });
  }

  // --------------------------------------------------------------- measurements

  step() {
    const s = this.state;
    const r = () => Math.random() - 0.5;
    s.ph = clamp(s.ph + r() * 0.04, 6.6, 7.6);
    s.temperature = clamp(s.temperature + r() * 0.1, 24.2, 27.5);
    s.tds = clamp(s.tds + r() * 4, 200, 380);
    s.turbidity = clamp(s.turbidity + r() * 0.3, 0.5, 8);
  }

  /** Builds one simulated raw minute record (contract §3.1). */
  makeRecord(timeMs = this.now()) {
    this.step();
    const seq = this.seq++;
    const m = {};
    for (const p of PARAMS) m[p] = { value: round(this.state[p], p === 'tds' ? 0 : 2), unit: UNITS[p], status: 'ok', rawMv: p === 'temperature' ? null : 1000 + Math.floor(Math.random() * 1000) };
    const qi = round(78 + Math.random() * 10, 1);
    return {
      recordId: `${this.deviceId}:${seq}`, seq,
      generation: this.generation, sessionId: this.sessionId, profileId: this.profileId, profileVersion: this.profileVersion,
      time: iso(Math.floor(timeMs / 1000) * 1000), timeUnknown: false, timeReconstructed: false,
      bootId: this.bootId, uptimeMs: Math.max(0, timeMs - this.bootAt),
      measurements: m,
      waterLevel: { rawMv: 1700, immersionPct: null, state: 'normal', status: 'ok' },
      assessment: { qualityIndex: qi, severity: 'normal', fisStatus: 'ok', rules: [{ id: 'R41', strength: round(0.5 + Math.random() * 0.4, 2) }], diagnostics: [] },
      alarm: { active: false, recoveryCount: 0, recoveryRequired: 3 },
    };
  }

  /** Acquire one record: persist locally (pending) then publish live unless offline. */
  async tick(timeMs = this.now()) {
    const rec = this.makeRecord(timeMs);
    this.pending.set(rec.recordId, rec);
    if (!this.offline) {
      this.inFlight.set(rec.recordId, this.now());
      await this.pub('telemetry', this.envelope('telemetry', rec));
    }
    return rec;
  }

  /** Sends up to 10 pending (not in-flight) records/summaries as one sync batch. Returns item count. */
  async backfill(inFlightTimeoutMs = 10_000) {
    const now = this.now();
    const ready = (id) => !this.inFlight.has(id) || now - this.inFlight.get(id) > inFlightTimeoutMs;
    const records = [...this.pending.values()].filter((r) => r.generation === this.generation && ready(r.recordId) && !this.rejected.has(r.recordId)).slice(0, 10);
    const summaries = [...this.pendingSummaries.values()].filter((s) => s.generation === this.generation && ready(s.summaryId)).slice(0, 10 - records.length);
    if (records.length + summaries.length === 0) return 0;
    for (const r of records) this.inFlight.set(r.recordId, now);
    for (const s of summaries) this.inFlight.set(s.summaryId, now);
    await this.pub('sync', this.envelope('sync', { batchId: `${this.deviceId}:b:${this.bootId}-${this.msgCounter + 1}`, records, summaries }));
    return records.length + summaries.length;
  }

  /**
   * Simulates local SD compaction of unsynchronised raw records into one summary
   * (count-weighted means, min/max). The raw records leave the pending set.
   */
  compactPending(ids) {
    const recs = (ids ?? [...this.pending.keys()]).map((id) => this.pending.get(id)).filter(Boolean).sort((a, b) => a.seq - b.seq);
    if (recs.length === 0) return null;
    const params = {};
    for (const p of PARAMS) {
      const vals = recs.map((r) => r.measurements[p]).filter((m) => m.status === 'ok' && typeof m.value === 'number').map((m) => m.value);
      params[p] = vals.length
        ? { mean: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals), validCount: vals.length, invalidCount: recs.length - vals.length }
        : { mean: null, min: null, max: null, validCount: 0, invalidCount: recs.length };
    }
    const fromMs = Date.parse(recs[0].time);
    const toMs = Date.parse(recs[recs.length - 1].time) + 60_000;
    const s = {
      summaryId: `${this.deviceId}:S${this.summarySeq++}`,
      generation: recs[0].generation, sessionId: recs[0].sessionId, profileId: recs[0].profileId, profileVersion: recs[0].profileVersion,
      from: iso(fromMs), to: iso(toMs), intervalSec: Math.max(60, Math.round((toMs - fromMs) / 1000)),
      recordCount: recs.length, coverage: { firstSeq: recs[0].seq, lastSeq: recs[recs.length - 1].seq },
      params, missingCount: Math.max(0, Math.round((toMs - fromMs) / 60_000) - recs.length),
      worstSeverity: 'normal', anomalies: [], levelLowCount: 0,
    };
    for (const r of recs) this.pending.delete(r.recordId);
    this.pendingSummaries.set(s.summaryId, s);
    return s;
  }

  // --------------------------------------------------------------- forecast (latest only)

  /** Creates a new latest snapshot (replacing the previous one) and publishes it unless offline. */
  async forecastCycle(available = true) {
    const originMs = Math.floor(this.now() / 900_000) * 900_000;
    const seq = ++this.forecastSeq;
    const checkpoints = [];
    if (available) {
      for (const [label, steps] of [['+1h', 4], ['+2h', 8], ['+3h', 12], ['+15h', 60], ['+1d', 96]]) {
        const values = {};
        for (const p of PARAMS) values[p] = round(this.state[p], 3);
        checkpoints.push({ label, steps, targetTime: iso(originMs + steps * 900_000), values, status: 'ok', assessment: { qualityIndex: 80, severity: 'normal', codes: [] } });
      }
    }
    this.latestForecast = {
      forecastId: `${this.deviceId}:g${this.generation}:s${this.sessionId}:f${seq}`, forecastSeq: seq,
      generation: this.generation, sessionId: this.sessionId, profileId: this.profileId, profileVersion: this.profileVersion,
      policyVersion: 'holt-adaptive-1', status: available ? 'available' : 'unavailable',
      unavailableReason: available ? null : 'insufficient_history',
      originTime: iso(originMs), createdAt: iso(this.now()),
      history: { validBuckets: available ? 96 : 0, durationHours: available ? 24 : 0, limitingParameter: available ? 'ph' : null },
      candidateHorizonHours: available ? 24 : 0, enabledHorizonHours: available ? 24 : 0, evaluatedHorizonHours: available ? 24 : 0,
      validation: { status: 'provisional', approvedHorizonDays: this.approvedHorizonDays, criterionId: null },
      model: { fittedAt: available ? iso(originMs) : null, params: available ? { ph: { alpha: 0.3, beta: 0.05, phi: 0.95, fitRmse: 0.02, n: 96 } } : {} },
      checkpoints,
      urgent: { type: 'none', label: null, targetTime: null, severity: null, reason: null, horizonHours: null },
    };
    this.forecastSynced = false;
    if (!this.offline) await this.publishLatestForecast();
    return this.latestForecast;
  }

  async publishLatestForecast() {
    if (!this.latestForecast || this.forecastSynced) return;
    await this.pub('forecast', this.envelope('forecast', this.latestForecast));
  }

  // --------------------------------------------------------------- status / commands

  async publishStatus(online) {
    await this.pub('status', this.envelope('status', {
      online, firmware: 'sim-1.0.0', timeSynced: true, wifiRssi: -60,
      storage: { mounted: true, fault: null, totalBytes: 1_967_128_576, usedBytes: 1_000_000, utilization: 0.0005, pressure: false, compaction: 'idle', pendingRecords: this.pending.size, pendingSummaries: this.pendingSummaries.size, note: 'simulated device' },
      alarm: { active: false, recoveryCount: 0 },
      sensors: { ph: 'ok', temperature: 'ok', tds: 'ok', turbidity: 'ok', waterLevel: 'ok' },
      forecast: { lastForecastSeq: this.forecastSeq || null, pendingSync: !this.forecastSynced },
      reset: { lastResetId: [...this.appliedResets.keys()].pop() ?? null, phase: 'idle' },
      heapFree: 100000,
    }), true);
  }

  async onMessage(topic, buf) {
    const msg = JSON.parse(buf.toString());
    this.events.push({ topic, msg });
    if (topic === this.t('ack')) return this.onAck(msg);
    if (topic === this.t('config')) return this.onConfig(msg);
    if (topic === this.t('reset')) return this.onReset(msg);
  }

  onAck(msg) {
    this.ackLog.push(msg);
    for (const r of msg.results ?? []) {
      this.inFlight.delete(r.id);
      if (msg.ackFor === 'forecast') {
        // Only the exact current id+seq can be marked synchronized (late ACKs are ignored).
        if (this.latestForecast && r.id === this.latestForecast.forecastId && r.forecastSeq === this.latestForecast.forecastSeq
            && ['persisted', 'duplicate', 'obsolete'].includes(r.outcome)) this.forecastSynced = true;
        continue;
      }
      if (['persisted', 'duplicate', 'obsolete'].includes(r.outcome)) {
        this.pending.delete(r.id);
        this.pendingSummaries.delete(r.id);
        this.acked.add(r.id);
      } else if (r.outcome === 'rejected') {
        this.rejected.set(r.id, r.reason);
      }
    }
  }

  async onConfig(msg) {
    if (msg.deviceId !== this.deviceId) return;
    let ack = this.configAcks.get(msg.requestId);
    if (!ack) {
      let outcome = 'unchanged';
      if (msg.profileId !== this.profileId) {
        this.profileId = msg.profileId;
        this.sessionId++;
        this.forecastSeq = 0;
        this.latestForecast = null;
        outcome = 'applied';
      }
      if (msg.approvedHorizonDays !== null && msg.approvedHorizonDays !== undefined) {
        this.approvedHorizonDays = msg.approvedHorizonDays;
        outcome = 'applied';
      }
      ack = { requestId: msg.requestId, outcome, reason: null, profileId: this.profileId, profileVersion: this.profileVersion, sessionId: this.sessionId, generation: this.generation, approvedHorizonDays: this.approvedHorizonDays };
      this.configAcks.set(msg.requestId, ack);
    }
    await this.pub('config/ack', this.envelope('config_ack', ack));
  }

  async onReset(msg) {
    if (msg.deviceId !== this.deviceId) return;
    const done = this.appliedResets.get(msg.resetId);
    if (done) return this.pub('reset/ack', this.envelope('reset_ack', done)); // idempotent duplicate
    if (msg.expectedGeneration !== this.generation) {
      return this.pub('reset/ack', this.envelope('reset_ack', { resetId: msg.resetId, outcome: 'rejected', reason: 'generation_mismatch', previousGeneration: this.generation, generation: this.generation, sessionId: this.sessionId }));
    }
    const previousGeneration = this.generation;
    this.generation++;
    this.sessionId++;
    this.forecastSeq = 0;
    this.latestForecast = null;
    this.pending.clear();
    this.pendingSummaries.clear();
    this.inFlight.clear();
    this.rejected.clear();
    const ack = { resetId: msg.resetId, outcome: 'applied', reason: null, previousGeneration, generation: this.generation, sessionId: this.sessionId };
    this.appliedResets.set(msg.resetId, ack);
    await this.pub('reset/ack', this.envelope('reset_ack', ack));
  }

  // --------------------------------------------------------------- continuous demo loop

  /** Runs a demo loop: one record per `intervalMs`, backfill, forecast every `forecastEvery` records. */
  runLoop({ intervalMs = 5000, forecastEvery = 15, statusEvery = 12 } = {}) {
    let n = 0;
    const id = setInterval(async () => {
      try {
        n++;
        await this.tick();
        await this.backfill(intervalMs * 3);
        if (n % forecastEvery === 1) await this.forecastCycle(n > forecastEvery);
        else if (!this.forecastSynced) await this.publishLatestForecast();
        if (n % statusEvery === 0) await this.publishStatus(true);
      } catch (e) {
        this.log(`loop error: ${e.message}`);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}
function round(v, d) {
  const f = 10 ** d;
  return Math.round(v * f) / f;
}
