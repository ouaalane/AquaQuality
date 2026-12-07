/**
 * AQua Quality SIMULATED device (messages of contracts/README.md).
 *
 * Every message carries `"simulated": true`. Measurements are synthetic random walks, NOT real
 * water data. The "forecast" only imitates the shape of the firmware's Random Forest forecast
 * (a straight trend line per sensor) to exercise the data path; it predicts nothing.
 *
 * No runtime dependency: pass an MQTT.js-compatible `connect` function.
 */
import { readFileSync } from 'node:fs';

const PARAMS = ['ph', 'temperature', 'tds', 'turbidity'];
const SENSORS = [...PARAMS, 'waterLevel'];
/** Firmware profile -> Random Forest environment (tools/ml/aqua_ml/config.py). */
export const ENVIRONMENT = {
  normal_water: 'natural_freshwater', aquarium: 'aquarium', aquaculture: 'aquaculture', swimming_pool: 'swimming_pool',
};
/** Simulated model status per sensor (shows every case on the dashboard). */
const SENSOR_STATUS = {
  ph: ['available', null], temperature: ['available', null], tds: ['experimental', 'out_of_training_range'],
  turbidity: ['experimental', null], waterLevel: ['unavailable', 'no_model'],
};
const PROFILES = JSON.parse(readFileSync(new URL('../../contracts/profiles.json', import.meta.url), 'utf8')).profiles;
const HOUR = 3_600_000;
const iso = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
const round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class SimDevice {
  /**
   * @param {object} o
   * @param {string} o.deviceId
   * @param {string} o.url
   * @param {(url: string, opts: object) => any} o.connect  MQTT.js `connect`
   * @param {string} [o.username] @param {string} [o.password]
   * @param {string} [o.profileId]
   * @param {(msg: string) => void} [o.log]
   */
  constructor(o) {
    this.o = o;
    this.deviceId = o.deviceId;
    this.profileId = o.profileId ?? 'aquarium';
    this.log = o.log ?? (() => {});
    this.state = { ph: 7.1, temperature: 25.5, tds: 320, turbidity: 3.0 };
    /** change per hour used by the simulated forecast (tests set it to provoke an urgent warning) */
    this.trend = { ph: 0, temperature: 0, tds: 0, turbidity: 0 };
    /** readings kept while `offline` is true (the firmware keeps them on the SD card) */
    this.offline = false;
    this.outbox = [];
    this.historyStart = Date.now() - 4 * 24 * HOUR; // pretend 4 days of history at start
    this.commands = [];
    this.startedAt = Date.now();
  }

  topic(name) {
    return `aqua/${this.deviceId}/${name}`;
  }

  async start() {
    const will = { topic: this.topic('status'), payload: JSON.stringify({ deviceId: this.deviceId, online: false }), qos: 1, retain: true };
    this.client = this.o.connect(this.o.url, {
      clientId: `${this.deviceId}-sim`, username: this.o.username, password: this.o.password,
      clean: false, will, reconnectPeriod: 1000, // persistent session, like the firmware
    });
    this.client.on('message', (topic, buf) => this.onCommand(buf).catch((e) => this.log(`command error: ${e.message}`)));
    await new Promise((resolve, reject) => {
      this.client.once('connect', resolve);
      this.client.once('error', reject);
    });
    await this.client.subscribeAsync(this.topic('command'), { qos: 1 });
    await this.publishStatus();
  }

  async stop() {
    await this.client?.endAsync(true);
  }

  /** Abrupt connection loss: the broker publishes the last will. */
  async crash() {
    this.client.stream.destroy();
    await this.client.endAsync(true);
  }

  async publish(name, msg, retain = false) {
    await this.client.publishAsync(this.topic(name), JSON.stringify(msg), { qos: 1, retain });
  }

  // ------------------------------------------------------------------ telemetry

  /** One simulated reading (telemetry message). */
  reading(timeMs = Date.now()) {
    const s = this.state;
    const r = () => Math.random() - 0.5;
    s.ph = clamp(s.ph + r() * 0.04, 6.6, 7.6);
    s.temperature = clamp(s.temperature + r() * 0.1, 24.2, 27.5);
    s.tds = clamp(s.tds + r() * 4, 200, 380);
    s.turbidity = clamp(s.turbidity + r() * 0.3, 0.5, 8);
    return {
      deviceId: this.deviceId, simulated: true, time: iso(timeMs), profileId: this.profileId,
      values: { ph: round(s.ph), temperature: round(s.temperature, 1), tds: round(s.tds, 0), turbidity: round(s.turbidity, 1) },
      sensorStatus: { ph: 'ok', temperature: 'ok', tds: 'ok', turbidity: 'ok' },
      waterLevel: { state: 'normal', rawMv: 1710 },
      qualityIndex: round(78 + Math.random() * 10, 1), severity: 'normal', alarm: false, diagnostics: [],
    };
  }

  /** Measures one reading and sends it (or keeps it in the outbox while offline). */
  async tick(timeMs = Date.now()) {
    const msg = this.reading(timeMs);
    if (this.offline) this.outbox.push(msg);
    else await this.publish('telemetry', msg);
    return msg;
  }

  /** Sends the readings kept while offline (oldest first). */
  async flushOutbox() {
    while (this.outbox.length) await this.publish('telemetry', this.outbox.shift());
  }

  // ------------------------------------------------------------------ forecast

  /**
   * Builds a forecast message. Values follow `state + trend × hours` (simulated, not a model).
   * @param {{ createdAt?: number, available?: boolean, reason?: string }} [o]
   */
  forecast({ createdAt = Date.now(), available = true, reason = 'not_enough_history' } = {}) {
    const originMs = Math.floor(createdAt / HOUR) * HOUR;
    const historyHours = Math.max(0, Math.floor((originMs - this.historyStart) / HOUR));
    const horizonHours = !available ? 0 : historyHours >= 14 * 24 ? 168 : historyHours >= 7 * 24 ? 72 : historyHours >= 3 * 24 ? 24 : 0;
    const env = ENVIRONMENT[this.profileId];
    const sensors = {};
    for (const name of SENSORS) {
      const [status, why] = horizonHours > 0 ? SENSOR_STATUS[name] : ['unavailable', reason];
      const values = status === 'unavailable' ? []
        : Array.from({ length: horizonHours }, (_, i) => round(this.state[name] + this.trend[name] * (i + 1), 3));
      sensors[name] = { status, reason: why, model: status === 'unavailable' ? null : `${env}/${name}@1`, values };
    }
    const ok = horizonHours > 0;
    return {
      deviceId: this.deviceId, simulated: true, createdAt: iso(createdAt), profileId: this.profileId, environment: env,
      available: ok, reason: ok ? null : reason, historyHours, originTime: iso(originMs), stepHours: 1,
      horizonHours, sensors, urgent: this.urgent(sensors, originMs),
    };
  }

  /** Earliest predicted crossing of a profile warning/critical limit, from `available` sensors only. */
  urgent(sensors, originMs) {
    const limits = PROFILES.find((p) => p.id === this.profileId).diagnostics;
    let best = null;
    for (const name of PARAMS) {
      if (sensors[name].status !== 'available') continue;
      const d = limits[name];
      const i = sensors[name].values.findIndex((v) => v > (d.warnHigh ?? Infinity) || v < (d.warnLow ?? -Infinity));
      if (i < 0 || (best && best.hoursAhead <= i + 1)) continue;
      const v = sensors[name].values[i];
      const high = v > (d.warnHigh ?? Infinity);
      const critical = high ? v > (d.critHigh ?? Infinity) : v < (d.critLow ?? -Infinity);
      best = {
        hoursAhead: i + 1, time: iso(originMs + (i + 1) * HOUR), parameter: name, problem: high ? 'too_high' : 'too_low',
        severity: critical ? 'critical' : 'warning', value: v, limit: critical ? (high ? d.critHigh : d.critLow) : (high ? d.warnHigh : d.warnLow),
      };
    }
    return best;
  }

  /** Builds and publishes a forecast (retained, like the firmware). */
  async publishForecast(o) {
    const f = this.forecast(o);
    await this.publish('forecast', f, true);
    return f;
  }

  // ------------------------------------------------------------------ status / commands

  async publishStatus() {
    await this.publish('status', {
      deviceId: this.deviceId, simulated: true, online: true, firmware: 'sim-2.0.0', profileId: this.profileId,
      alarm: false, timeSynced: true, wifiRssi: -60, uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      sd: { mounted: true, usedPercent: 0.5, outboxPending: this.outbox.length > 0 },
    }, true);
  }

  async onCommand(buf) {
    const cmd = JSON.parse(buf.toString());
    this.commands.push(cmd);
    if (cmd.command === 'set_profile') {
      this.profileId = cmd.profileId;
    } else if (cmd.command === 'water_replaced') {
      this.outbox = [];
      this.historyStart = Date.now(); // forecast history restarts from zero
    } else return;
    await this.publishStatus(); // confirms the profile
    await this.publishForecast(); // replaces the retained forecast of the old water/profile
  }

  /** Demo loop: one reading per `intervalMs`, a forecast every `forecastEvery` readings. */
  runLoop({ intervalMs = 5000, forecastEvery = 12, statusEvery = 6 } = {}) {
    let n = 0;
    const id = setInterval(async () => {
      try {
        n++;
        await this.tick();
        if (!this.offline) await this.flushOutbox();
        if (n % forecastEvery === 0) await this.publishForecast();
        if (n % statusEvery === 0) await this.publishStatus();
      } catch (e) {
        this.log(`loop error: ${e.message}`);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }
}
