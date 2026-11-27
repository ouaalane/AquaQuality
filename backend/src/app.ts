import Fastify, { type FastifyInstance } from 'fastify';
import { Commands } from './commands.js';
import type { AppConfig } from './config.js';
import { Database } from './db.js';
import { DeviceRepo } from './devices.js';
import { Ingestor } from './ingest.js';
import { LivePublisher } from './live.js';
import { Broker } from './mqtt.js';
import { registerRoutes } from './routes.js';
import { ContractValidator } from './validation.js';

export interface AquaApp {
  http: FastifyInstance;
  db: Database;
  broker: Broker;
  commands: Commands;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface AppOptions {
  /** Throw on outbound contract violations (used by tests). */
  strictOutbound?: boolean;
  logLevel?: string;
  /** Do not bind the HTTP port (tests use fastify.inject). */
  noListen?: boolean;
}

export function createApp(cfg: AppConfig, opts: AppOptions = {}): AquaApp {
  const http = Fastify({
    logger: { level: opts.logLevel ?? process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 16 * 1024,
    trustProxy: '127.0.0.1',
  });
  const log = http.log;
  const validator = new ContractValidator(cfg.schemasDir);
  const db = new Database(cfg);
  const broker = new Broker(cfg, log);
  const devices = new DeviceRepo(db);
  const live = new LivePublisher(cfg, db, broker, validator, log, opts.strictOutbound ?? false);
  const ingest = new Ingestor(cfg, db, devices, validator, live, log);
  const commands = new Commands(cfg, db, devices, live, log);
  ingest.hooks = {
    onConfigAck: (env) => commands.onConfigAck(env),
    onResetAck: (env) => commands.onResetAck(env),
    onDeviceOnline: (id) => commands.onDeviceOnline(id),
  };
  registerRoutes(http, { cfg, db, devices, commands, live, broker, validator });

  return {
    http, db, broker, commands,
    async start() {
      await db.connect();
      await broker.connect((topic, payload) => ingest.handle(topic, payload));
      commands.start();
      if (!opts.noListen) await http.listen({ host: cfg.http.host, port: cfg.http.port });
      log.info({ devices: cfg.deviceIds }, 'aqua backend started');
    },
    async stop() {
      commands.stop();
      await http.close();
      await broker.close();
      await db.close();
    },
  };
}
