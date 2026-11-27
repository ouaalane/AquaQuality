import { timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { CommandError, type Commands } from './commands.js';
import type { AppConfig } from './config.js';
import type { Database } from './db.js';
import type { DeviceRepo } from './devices.js';
import { HistoryError, queryHistory, type HistoryQuery } from './history-service.js';
import type { LivePublisher } from './live.js';
import { isForecastStale } from './logic.js';
import type { Broker } from './mqtt.js';
import type { ContractValidator } from './validation.js';

export interface RouteDeps {
  cfg: AppConfig;
  db: Database;
  devices: DeviceRepo;
  commands: Commands;
  live: LivePublisher;
  broker: Broker;
  validator: ContractValidator;
}

function sendError(reply: FastifyReply, status: number, error: string, message: string) {
  return reply.code(status).send({ error, message });
}

function tokenMatches(expected: string, provided: string | undefined): boolean {
  if (!expected || !provided) return false;
  // Hash both sides so lengths match and comparison is constant-time.
  const a = createHash('sha256').update(expected).digest();
  const b = createHash('sha256').update(provided).digest();
  return timingSafeEqual(a, b);
}

export function registerRoutes(app: FastifyInstance, d: RouteDeps): void {
  const { cfg, db, devices, commands, live, broker, validator } = d;
  const profilesJson = readFileSync(cfg.profilesPath, 'utf8');
  JSON.parse(profilesJson); // fail fast on a broken profile file

  const deviceIdOf = (req: FastifyRequest): string => {
    const q = req.query as Record<string, unknown>;
    return typeof q.deviceId === 'string' ? q.deviceId : cfg.deviceIds[0]!;
  };
  const stripDeviceId = (q: unknown): Record<string, unknown> => {
    const { deviceId: _ignored, ...rest } = (q ?? {}) as Record<string, unknown>;
    return rest;
  };

  /** Mutating endpoints: admin token required; disabled entirely when no token is configured. */
  const requireAdmin = async (req: FastifyRequest, reply: FastifyReply) => {
    if (!cfg.adminToken) return sendError(reply, 503, 'unavailable', 'mutating endpoints disabled: AQUA_ADMIN_TOKEN not configured');
    const h = req.headers['x-aqua-admin-token'];
    if (!tokenMatches(cfg.adminToken, Array.isArray(h) ? h[0] : h)) return sendError(reply, 401, 'unauthorized', 'missing or invalid admin token');
  };

  app.get('/api/health', async () => ({ ok: true, mongo: await db.ping(), mqtt: broker.connected, time: new Date().toISOString() }));

  app.get('/api/profiles', async (_req, reply) => reply.type('application/json').send(profilesJson));

  app.get('/api/latest', async (req, reply) => {
    const deviceId = deviceIdOf(req);
    if (!cfg.deviceIds.includes(deviceId)) return sendError(reply, 404, 'not_found', 'unknown device');
    const dev = await devices.get(deviceId);
    if (!dev) return { deviceId, generation: null, sessionId: null, record: null, receivedAt: null, simulated: false };
    const resetActive = dev.activeResetId !== null;
    const doc = await db.c.telemetry.find({ deviceId, kind: 'raw', generation: dev.activeGeneration }).sort({ seq: -1 }).limit(1).next();
    const rec = doc && doc.kind === 'raw' ? doc : null;
    return {
      deviceId, generation: dev.activeGeneration, sessionId: rec?.sessionId ?? dev.activeSessionId,
      record: rec ? rec.data : null, receivedAt: rec ? rec.receivedAt.toISOString() : null, simulated: rec?.simulated ?? false,
      resetPending: resetActive,
    };
  });

  app.get('/api/history', async (req, reply) => {
    const deviceId = deviceIdOf(req);
    if (!cfg.deviceIds.includes(deviceId)) return sendError(reply, 404, 'not_found', 'unknown device');
    const q = stripDeviceId(req.query);
    const v = validator.validate('rest_history_query', q);
    if (!v.ok) return sendError(reply, 400, 'bad_request', v.errors ?? 'invalid query');
    const dev = await devices.get(deviceId);
    if (!dev) return { deviceId, generation: null, points: [], gaps: [], nextCursor: null };
    try {
      return await queryHistory(db, dev, q as HistoryQuery, cfg.rawGapSec * 1000, dev.activeResetId !== null);
    } catch (err) {
      if (err instanceof HistoryError) return sendError(reply, 400, err.code, err.message);
      throw err;
    }
  });

  app.get('/api/forecast', async (req, reply) => {
    const deviceId = deviceIdOf(req);
    if (!cfg.deviceIds.includes(deviceId)) return sendError(reply, 404, 'not_found', 'unknown device');
    const dev = await devices.get(deviceId);
    if (!dev || dev.activeSessionId === null) return { deviceId, generation: dev?.activeGeneration ?? null, sessionId: null, forecast: null, receivedAt: null, stale: false, ageSec: null };
    const fc = await db.c.forecasts.findOne({ deviceId, generation: dev.activeGeneration, sessionId: dev.activeSessionId });
    const now = new Date();
    const origin = fc?.data.originTime ? Date.parse(fc.data.originTime) : null;
    return {
      deviceId, generation: dev.activeGeneration, sessionId: dev.activeSessionId,
      forecast: fc ? fc.data : null,
      receivedAt: fc ? fc.receivedAt.toISOString() : null,
      stale: fc ? isForecastStale(fc.data.originTime, now, cfg.forecastStaleAfterSec) : false,
      ageSec: origin !== null ? Math.round((now.getTime() - origin) / 1000) : null,
      note: 'Edge-generated provisional forecast; the cloud copy can lag the device while offline.',
    };
  });

  app.get('/api/status', async (req, reply) => {
    const deviceId = deviceIdOf(req);
    if (!cfg.deviceIds.includes(deviceId)) return sendError(reply, 404, 'not_found', 'unknown device');
    const body = await live.buildStatus(deviceId);
    return {
      ...(body ?? { deviceId, online: false, lastSeenAt: null, device: null, activeProfile: null, pendingConfig: null, reset: null }),
      kind: 'status', generation: (body?.activeProfile as { generation?: number } | null)?.generation ?? null,
      backend: { mqttConnected: broker.connected, mongo: await db.ping() },
    };
  });

  app.post('/api/config', { preHandler: requireAdmin }, async (req, reply) => {
    const v = validator.validate('rest_config_request', req.body ?? {});
    if (!v.ok) return sendError(reply, 400, 'bad_request', v.errors ?? 'invalid body');
    try {
      const r = await commands.requestConfig(deviceIdOf(req), req.body as { profileId?: string; approvedHorizonDays?: number | null });
      return reply.code(202).send(r);
    } catch (err) {
      if (err instanceof CommandError) return sendError(reply, err.status, err.code, err.message);
      throw err;
    }
  });

  app.post('/api/reset', { preHandler: requireAdmin }, async (req, reply) => {
    const v = validator.validate('rest_reset_request', req.body ?? {});
    if (!v.ok) return sendError(reply, 400, 'bad_request', 'explicit confirmation {"confirm":"WATER_REPLACED"} required');
    try {
      const r = await commands.requestReset(deviceIdOf(req));
      return reply.code(202).send(r);
    } catch (err) {
      if (err instanceof CommandError) return sendError(reply, err.status, err.code, err.message);
      throw err;
    }
  });

  app.setNotFoundHandler((_req, reply) => sendError(reply, 404, 'not_found', 'route not found'));
  app.setErrorHandler((err, _req, reply) => {
    const status = (err as { statusCode?: number }).statusCode ?? 500;
    if (status >= 500) app.log.error({ err }, 'request failed');
    return sendError(reply, status, status === 400 ? 'bad_request' : status >= 500 ? 'internal' : 'bad_request', status >= 500 ? 'internal error' : (err as Error).message);
  });
}
