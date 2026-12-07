import { readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from './config.js';
import type { Database } from './db.js';
import type { Ingestor } from './ingest.js';
import type { Broker } from './mqtt.js';
import { isRealTime, type Validator } from './validation.js';

export interface RouteDeps {
  cfg: AppConfig;
  db: Database;
  broker: Broker;
  validator: Validator;
  ingest: Ingestor;
  /** runs a task after the MQTT messages already being processed (see app.ts) */
  serial: <T>(fn: () => Promise<T>) => Promise<T>;
}

/** History bucket sizes for MongoDB $dateTrunc. */
const BUCKETS: Record<string, { unit: 'minute' | 'hour' | 'day'; binSize: number }> = {
  '15m': { unit: 'minute', binSize: 15 },
  '1h': { unit: 'hour', binSize: 1 },
  '1d': { unit: 'day', binSize: 1 },
};
const MAX_RAW_POINTS = 10_000;
const HOUR = 3_600_000;

/** Default interval: about 1000 points or fewer for the requested range. */
function defaultInterval(spanMs: number): string {
  if (spanMs <= 12 * HOUR) return 'raw';
  if (spanMs <= 7 * 24 * HOUR) return '15m';
  if (spanMs <= 60 * 24 * HOUR) return '1h';
  return '1d';
}

export function registerRoutes(app: FastifyInstance, d: RouteDeps): void {
  const { cfg, db, broker, validator, ingest, serial } = d;
  const profilesJson = readFileSync(cfg.profilesPath, 'utf8');
  JSON.parse(profilesJson); // fail at startup on a broken profiles file

  const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error });

  /** ?deviceId= (default: first device). Sends 404 and returns null for an unknown device. */
  const device = (req: FastifyRequest, reply: FastifyReply): string | null => {
    const q = req.query as { deviceId?: string };
    const id = q.deviceId ?? cfg.deviceIds[0]!;
    if (cfg.deviceIds.includes(id)) return id;
    fail(reply, 404, 'unknown device');
    return null;
  };

  app.get('/api/health', async () => ({ ok: true, mqtt: broker.connected, mongo: await db.ping() }));

  app.get('/api/profiles', async (_req, reply) => reply.type('application/json').send(profilesJson));

  app.get('/api/latest', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    const doc = await db.telemetry.find({ deviceId }).sort({ time: -1 }).limit(1).next();
    return { reading: doc?.data ?? null };
  });

  app.get('/api/history', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    const { deviceId: _ignored, ...q } = req.query as Record<string, string>;
    const problem = validator.check('rest_history_query', q);
    if (problem) return fail(reply, 400, `bad query: ${problem}`);
    if ((q.from && !isRealTime(q.from)) || (q.to && !isRealTime(q.to))) return fail(reply, 400, 'from/to is not a real date');
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - 24 * HOUR);
    if (from >= to) return fail(reply, 400, 'from must be before to');
    const interval = q.interval ?? defaultInterval(to.getTime() - from.getTime());
    const match = { deviceId, time: { $gte: from, $lt: to } };

    if (interval === 'raw') {
      // newest first + limit, then back to oldest first: a long raw range keeps the most recent points
      const docs = (await db.telemetry.find(match).sort({ time: -1 }).limit(MAX_RAW_POINTS).toArray()).reverse();
      const points = docs.map((doc) => ({ time: doc.time.toISOString(), ...doc.data.values, qualityIndex: doc.data.qualityIndex }));
      return { interval, points };
    }
    // Averages per bucket ($avg ignores null values).
    const rows = await db.telemetry.aggregate<Record<string, any>>([
      { $match: match },
      {
        $group: {
          _id: { $dateTrunc: { date: '$time', ...BUCKETS[interval] } },
          ph: { $avg: '$data.values.ph' },
          temperature: { $avg: '$data.values.temperature' },
          tds: { $avg: '$data.values.tds' },
          turbidity: { $avg: '$data.values.turbidity' },
          qualityIndex: { $avg: '$data.qualityIndex' },
        },
      },
      { $sort: { _id: 1 } },
    ]).toArray();
    const points = rows.map(({ _id, ...avg }) => ({ time: (_id as Date).toISOString(), ...avg }));
    return { interval, points };
  });

  app.get('/api/forecast', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    const doc = await db.forecasts.findOne({ _id: deviceId });
    return { forecast: doc?.data ?? null };
  });

  app.get('/api/status', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    const dev = await db.devices.findOne({ _id: deviceId });
    const recent = dev?.statusAt !== undefined && Date.now() - dev.statusAt.getTime() < cfg.offlineAfterSec * 1000;
    return {
      online: dev?.status?.online === true && recent,
      lastSeenAt: dev?.lastSeenAt?.toISOString() ?? null,
      status: dev?.status ?? null,
    };
  });

  /** Validates a command, applies the backend side, then publishes it to the device. */
  const sendCommand = async (reply: FastifyReply, deviceId: string, command: Record<string, string>, apply: () => Promise<void>) => {
    if (validator.check('command', command)) return fail(reply, 400, 'invalid command');
    if (!broker.connected) return fail(reply, 503, 'MQTT broker not connected, nothing was changed');
    await serial(apply);
    await broker.sendCommand(deviceId, command);
    return reply.code(202).send({ ok: true, command });
  };

  // POST routes are open (no admin token): anyone who can reach the API can use them.
  app.post('/api/profile', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    const problem = validator.check('rest_profile_request', req.body ?? {});
    if (problem) return fail(reply, 400, `bad body: ${problem}`);
    const { profileId } = req.body as { profileId: string };
    return sendCommand(reply, deviceId, { command: 'set_profile', profileId }, () => ingest.profileRequested(deviceId, profileId));
  });

  app.post('/api/water-replaced', async (req, reply) => {
    const deviceId = device(req, reply);
    if (!deviceId) return reply;
    if (validator.check('rest_water_replaced_request', req.body ?? {})) {
      return fail(reply, 400, 'explicit confirmation {"confirm":"WATER_REPLACED"} required');
    }
    return sendCommand(reply, deviceId, { command: 'water_replaced' }, () => ingest.waterReplaced(deviceId));
  });

  app.setNotFoundHandler((_req, reply) => fail(reply, 404, 'route not found'));
  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error({ err }, 'request failed');
    return fail(reply, status, status >= 500 ? 'internal error' : (err as Error).message);
  });
}
