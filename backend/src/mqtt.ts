import mqtt, { type MqttClient } from 'mqtt';
import type { FastifyBaseLogger } from 'fastify';
import { readCaFile, type AppConfig } from './config.js';

/** Topics read by the backend (contracts/README.md "MQTT topics"). */
const SUBSCRIPTIONS = ['aqua/+/telemetry', 'aqua/+/forecast', 'aqua/+/status'];

/** Stores one message. `retained` = replayed by the broker on (re)subscription, not newly sent. */
export type MessageHandler = (topic: string, payload: Buffer, retained: boolean) => Promise<unknown>;

/** Small MQTT.js wrapper: QoS 1, persistent session, automatic reconnect. */
export class Broker {
  private client: MqttClient | null = null;

  constructor(private readonly cfg: AppConfig, private readonly log: FastifyBaseLogger) {}

  get connected(): boolean {
    return this.client?.connected ?? false;
  }

  async connect(onMessage: MessageHandler): Promise<void> {
    const client = mqtt.connect(this.cfg.mqtt.url, {
      clientId: this.cfg.mqtt.clientId,
      username: this.cfg.mqtt.username,
      password: this.cfg.mqtt.password,
      clean: false, // the broker keeps QoS 1 messages for us while the backend restarts
      keepalive: 30,
      reconnectPeriod: 2000,
      ca: readCaFile(this.cfg),
    });
    this.client = client;
    client.on('connect', () => {
      this.log.info({ url: this.cfg.mqtt.url }, 'mqtt connected');
      client.subscribe(SUBSCRIPTIONS, { qos: 1 }, (err) => {
        if (err) this.log.error({ err }, 'mqtt subscribe failed');
      });
    });
    client.on('offline', () => this.log.warn('mqtt offline'));
    client.on('error', (err) => this.log.error({ err: err.message }, 'mqtt error'));
    // Acknowledge a QoS 1 message only AFTER it is stored: if storing fails (e.g. MongoDB briefly
    // down), no PUBACK is sent and the broker delivers it again, so the reading is not lost.
    client.handleMessage = (packet, done) => {
      onMessage(packet.topic, packet.payload as Buffer, packet.retain === true).then(() => done(), (err) => done(err));
    };
    if (!client.connected) await new Promise((resolve) => client.once('connect', resolve));
  }

  /** Sends a command to the device (QoS 1, not retained). */
  async sendCommand(deviceId: string, command: object): Promise<void> {
    if (!this.client) throw new Error('mqtt not connected');
    await this.client.publishAsync(`aqua/${deviceId}/command`, JSON.stringify(command), { qos: 1 });
  }

  async close(): Promise<void> {
    await this.client?.endAsync(true);
    this.client = null;
  }
}
