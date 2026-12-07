import Fastify, { type FastifyInstance } from 'fastify';
import type { AppConfig } from './config.js';
import { Database } from './db.js';
import { Ingestor } from './ingest.js';
import { Broker } from './mqtt.js';
import { registerRoutes } from './routes.js';
import { Validator } from './validation.js';

export interface AquaApp {
  http: FastifyInstance;
  db: Database;
  broker: Broker;
  ingest: Ingestor;
  /** resolves when every message received so far has been processed */
  idle(): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
}

export interface AppOptions {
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
  const db = new Database(cfg);
  const broker = new Broker(cfg, http.log);
  const validator = new Validator(cfg.schemasDir);
  const ingest = new Ingestor(cfg, db, validator, http.log);

  // MQTT messages and the "delete data" actions run one at a time, in order, so a reset can never
  // interleave with the storage of a message that arrived just before it.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = chain.then(fn);
    chain = next.catch((err) => http.log.error({ err }, 'task failed'));
    return next;
  };

  registerRoutes(http, { cfg, db, broker, validator, ingest, serial });

  return {
    http, db, broker, ingest,
    idle: () => serial(async () => undefined),
    async start() {
      await db.connect();
      // HTTP first: if the broker is unreachable, /api/health still answers (mqtt: false).
      if (!opts.noListen) await http.listen({ host: cfg.http.host, port: cfg.http.port });
      await broker.connect((topic, payload, retained) => serial(() => ingest.handle(topic, payload, retained)));
      http.log.info({ devices: cfg.deviceIds }, 'aqua backend started');
    },
    async stop() {
      await http.close();
      await broker.close();
      await serial(async () => undefined); // let the message being stored finish
      await db.close();
    },
  };
}
