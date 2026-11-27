#!/usr/bin/env node
/**
 * SIMULATED AQua Quality device for demos and backend/dashboard testing.
 * All published data carries "simulated": true and is synthetic — never real water data.
 *
 *   node tools/device-sim/cli.mjs --url mqtt://127.0.0.1:1883 --device aqua-01 \
 *        --username aqua-device-aqua-01 --password '...' [--interval 5] [--profile aquarium] [--generation 1]
 *
 * For TLS brokers use mqtts://host:8883 and --ca /path/to/ca.crt. Credentials may also come from
 * AQUA_SIM_USERNAME / AQUA_SIM_PASSWORD environment variables.
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import mqtt from 'mqtt';
import { SimDevice } from './device-sim.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string', default: 'mqtt://127.0.0.1:1883' },
    device: { type: 'string', default: 'aqua-01' },
    username: { type: 'string', default: process.env.AQUA_SIM_USERNAME },
    password: { type: 'string', default: process.env.AQUA_SIM_PASSWORD },
    ca: { type: 'string' },
    interval: { type: 'string', default: '5' },
    profile: { type: 'string', default: 'aquarium' },
    generation: { type: 'string', default: '1' },
    session: { type: 'string', default: '1' },
    seq: { type: 'string', default: String(Math.floor(Date.now() / 1000)) },
  },
});

const ca = values.ca ? readFileSync(values.ca) : undefined;
const sim = new SimDevice({
  deviceId: values.device,
  url: values.url,
  username: values.username,
  password: values.password,
  profileId: values.profile,
  generation: Number(values.generation),
  sessionId: Number(values.session),
  seqStart: Number(values.seq),
  connect: (url, opts) => mqtt.connect(url, { ...opts, ca, rejectUnauthorized: true }),
  log: (m) => console.log(m),
});

console.log(`[SIMULATED DEVICE] ${values.device} -> ${values.url} every ${values.interval}s (synthetic data, simulated=true)`);
await sim.start();
const stop = sim.runLoop({ intervalMs: Number(values.interval) * 1000 });
const quit = async () => {
  stop();
  await sim.stop();
  process.exit(0);
};
process.on('SIGINT', quit);
process.on('SIGTERM', quit);
