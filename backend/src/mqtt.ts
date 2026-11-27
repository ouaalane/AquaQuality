import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';
import type { FastifyBaseLogger } from 'fastify';
import { readCaFile, type AppConfig } from './config.js';

/** Topic names (contracts/README.md §2). */
export const topics = {
  telemetry: (d: string) => `aqua/${d}/telemetry`,
  sync: (d: string) => `aqua/${d}/sync`,
  forecast: (d: string) => `aqua/${d}/forecast`,
  status: (d: string) => `aqua/${d}/status`,
  configAck: (d: string) => `aqua/${d}/config/ack`,
  resetAck: (d: string) => `aqua/${d}/reset/ack`,
  ack: (d: string) => `aqua/${d}/ack`,
  config: (d: string) => `aqua/${d}/config`,
  reset: (d: string) => `aqua/${d}/reset`,
  liveTelemetry: (d: string) => `aqua/${d}/live/telemetry`,
  liveForecast: (d: string) => `aqua/${d}/live/forecast`,
  liveStatus: (d: string) => `aqua/${d}/live/status`,
  liveReset: (d: string) => `aqua/${d}/live/reset`,
};

/** Inbound (device → backend) subscriptions, wildcarded over device ids. */
export const INBOUND_SUBSCRIPTIONS = [
  'aqua/+/telemetry', 'aqua/+/sync', 'aqua/+/forecast', 'aqua/+/status', 'aqua/+/config/ack', 'aqua/+/reset/ack',
];

export type InboundKind = 'telemetry' | 'sync' | 'forecast' | 'status' | 'config_ack' | 'reset_ack';

export function parseInboundTopic(topic: string): { deviceId: string; kind: InboundKind } | null {
  const m = /^aqua\/([a-z0-9-]{1,32})\/(telemetry|sync|forecast|status|config\/ack|reset\/ack)$/.exec(topic);
  if (!m) return null;
  const map: Record<string, InboundKind> = {
    telemetry: 'telemetry', sync: 'sync', forecast: 'forecast', status: 'status', 'config/ack': 'config_ack', 'reset/ack': 'reset_ack',
  };
  return { deviceId: m[1]!, kind: map[m[2]!]! };
}

const MIN_BACKOFF_MS = 1_000;
const MAX_BACKOFF_MS = 30_000;

export type MessageHandler = (topic: string, payload: Buffer) => Promise<void>;

/** MQTT.js wrapper: QoS 1 everywhere, bounded exponential reconnect backoff, awaitable publish. */
export class Broker {
  private client: MqttClient | null = null;
  private backoff = MIN_BACKOFF_MS;
  private connectedListeners: (() => void)[] = [];
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly cfg: AppConfig, private readonly log: FastifyBaseLogger) {}

  get connected(): boolean {
    return this.client?.connected ?? false;
  }

  onConnected(fn: () => void): void {
    this.connectedListeners.push(fn);
  }

  async connect(handler: MessageHandler): Promise<void> {
    const opts: IClientOptions = {
      clientId: this.cfg.mqtt.clientId,
      username: this.cfg.mqtt.username,
      password: this.cfg.mqtt.password,
      clean: false, // persistent session: QoS1 messages queued by the broker while we restart
      protocolVersion: 4,
      keepalive: 30,
      reconnectPeriod: MIN_BACKOFF_MS,
      connectTimeout: 15_000,
      rejectUnauthorized: true,
      ca: readCaFile(this.cfg),
    };
    const client = mqtt.connect(this.cfg.mqtt.url, opts);
    this.client = client;

    client.on('connect', () => {
      this.backoff = MIN_BACKOFF_MS;
      client.options.reconnectPeriod = MIN_BACKOFF_MS;
      this.log.info({ url: this.cfg.mqtt.url }, 'mqtt connected');
      client.subscribe(INBOUND_SUBSCRIPTIONS.map((t) => t), { qos: 1 }, (err) => {
        if (err) this.log.error({ err }, 'mqtt subscribe failed');
      });
      for (const fn of this.connectedListeners) fn();
    });
    client.on('close', () => {
      this.backoff = Math.min(MAX_BACKOFF_MS, this.backoff * 2);
      client.options.reconnectPeriod = this.backoff;
    });
    client.on('offline', () => this.log.warn('mqtt offline'));
    client.on('error', (err) => this.log.error({ err: err.message }, 'mqtt error'));

    // Messages are handled strictly in arrival order (serialised) so ordering decisions are deterministic.
    client.on('message', (topic, payload) => {
      this.chain = this.chain.then(() => handler(topic, payload)).catch((err) => this.log.error({ err, topic }, 'message handler failed'));
    });

    await new Promise<void>((resolve) => {
      if (client.connected) resolve();
      else client.once('connect', () => resolve());
    });
  }

  async publish(topic: string, body: unknown, retain = false): Promise<void> {
    if (!this.client) throw new Error('mqtt not connected');
    await this.client.publishAsync(topic, JSON.stringify(body), { qos: 1, retain });
  }

  async close(): Promise<void> {
    const client = this.client;
    if (!client) return;
    // Stop accepting new messages, let in-flight handlers (DB write + ACK publish) finish while
    // the connection is still up (bounded wait), then disconnect.
    client.removeAllListeners('message');
    await Promise.race([this.chain, new Promise((r) => setTimeout(r, 5000).unref())]);
    await client.endAsync(true);
    this.client = null;
  }
}
