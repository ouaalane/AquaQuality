#!/usr/bin/env node
/**
 * DEVELOPMENT/TEST-ONLY local stack (never used in production; production = Mosquitto + MongoDB +
 * Nginx + systemd, see docs/deployment.md):
 *
 *   mongodb-memory-server  +  aedes broker (plain TCP for backend/device, MQTT-over-WebSocket at /mqtt)
 *   + the REAL backend (backend/dist, createApp)  +  the SIMULATED device (tools/device-sim, fast tick)
 *   + a single-origin HTTP server: dashboard/ static files, /api -> backend, /mqtt -> broker (like Nginx).
 *
 *   cd backend && npm run build && cd .. && node tools/dev-stack.mjs [--port 8090] [--tick 2]
 *
 * Everything the simulated device produces carries simulated:true (synthetic data). No auth on the
 * dev broker; the admin token is printed. Uses backend devDependencies (aedes, mongodb-memory-server,
 * ws via mqtt) — run `npm ci` in backend/ first.
 */
import { createServer, request as httpRequest } from 'node:http';
import { readFile } from 'node:fs/promises';
import net from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backendDir = path.join(root, 'backend');
const req = createRequire(path.join(backendDir, 'package.json'));
const fromBackend = (m) => import(pathToFileURL(req.resolve(m)).href);

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };

export async function startDevStack({ port = 8090, tickSec = 2, deviceId = 'aqua-01', adminToken = 'dev-admin-token', prefillMinutes = 360, log = console.log } = {}) {
  const { Aedes } = await fromBackend('aedes');
  // Reuse the binary cached by the backend test-suite instead of downloading again.
  process.env.MONGOMS_DOWNLOAD_DIR ??= path.join(backendDir, 'node_modules', '.cache', 'mongodb-memory-server');
  const { MongoMemoryServer } = await fromBackend('mongodb-memory-server');
  const mqtt = (await fromBackend('mqtt')).default;
  const wsMod = await fromBackend('ws');
  const { WebSocketServer, createWebSocketStream } = wsMod.default ?? wsMod;
  const { createApp } = await import(pathToFileURL(path.join(backendDir, 'dist/src/app.js')).href);
  const { loadConfig } = await import(pathToFileURL(path.join(backendDir, 'dist/src/config.js')).href);
  const { SimDevice } = await import(pathToFileURL(path.join(root, 'tools/device-sim/device-sim.mjs')).href);

  const mongod = await MongoMemoryServer.create();
  const broker = await Aedes.createBroker();
  const tcp = net.createServer(broker.handle);
  await new Promise((r) => tcp.listen(0, '127.0.0.1', r));
  const mqttUrl = `mqtt://127.0.0.1:${tcp.address().port}`;

  const cfg = loadConfig({
    deviceIds: [deviceId],
    http: { host: '127.0.0.1', port: 0 },
    mqtt: { url: mqttUrl, clientId: 'aqua-backend-dev', maxPayloadBytes: 32768 },
    mongo: { url: mongod.getUri(), dbName: 'aqua_dev', writeConcernW: 1 },
    adminToken, commandRetrySec: 5, offlineAfterSec: 30,
  }, false);
  const app = createApp(cfg, { logLevel: 'warn' });
  await app.start();
  const backendPort = app.http.server.address().port;

  const sim = new SimDevice({ deviceId, url: mqttUrl, connect: mqtt.connect, profileId: 'aquarium', seqStart: 1000, log: (m) => log(`[sim] ${m}`) });
  await sim.start();
  await sim.publishStatus(true);
  // Prefill history: one SIMULATED record per minute for the last `prefillMinutes`, delivered as backfill.
  sim.offline = true;
  const now = Date.now();
  for (let m = prefillMinutes; m > 0; m--) await sim.tick(now - m * 60_000);
  sim.offline = false;
  for (let i = 0; i < 400 && sim.pending.size > 0; i++) {
    await sim.backfill(3000);
    await new Promise((r) => setTimeout(r, 40));
  }
  await sim.forecastCycle(true);
  const stopLoop = sim.runLoop({ intervalMs: tickSec * 1000, forecastEvery: 30, statusEvery: 5 });

  const dashDir = path.join(root, 'dashboard');
  const server = createServer(async (rq, rs) => {
    const url = new URL(rq.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      const p = httpRequest({ hostname: '127.0.0.1', port: backendPort, path: url.pathname + url.search, method: rq.method, headers: rq.headers },
        (r) => { rs.writeHead(r.statusCode, r.headers); r.pipe(rs); });
      p.on('error', () => { rs.writeHead(502, { 'Content-Type': 'application/json' }); rs.end('{"error":"unavailable","message":"backend unreachable"}'); });
      rq.pipe(p);
      return;
    }
    if (url.pathname === '/config.js') {
      // Dev override of the runtime config: the dev broker has no auth, so no password prompt.
      const base = await readFile(path.join(dashDir, 'config.js'), 'utf8');
      rs.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-store' });
      rs.end(`${base}
window.AQUA_CONFIG.mqttPassword = 'dev-no-auth';
`);
      return;
    }
    const rel = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html';
    const file = path.join(dashDir, rel);
    if (!file.startsWith(dashDir)) { rs.writeHead(403); rs.end(); return; }
    try {
      const body = await readFile(file);
      rs.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      rs.end(body);
    } catch { rs.writeHead(404); rs.end('not found'); }
  });
  const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => (protocols.has('mqtt') ? 'mqtt' : false) });
  server.on('upgrade', (rq, socket, head) => {
    if (new URL(rq.url, 'http://localhost').pathname !== '/mqtt') { socket.destroy(); return; }
    wss.handleUpgrade(rq, socket, head, (ws) => broker.handle(createWebSocketStream(ws), rq));
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;

  return {
    url, adminToken, sim, app, mqttUrl,
    async stop() {
      stopLoop();
      await sim.stop({ graceful: false }).catch(() => {});
      wss.close();
      await new Promise((r) => server.close(r));
      await app.stop();
      await new Promise((r) => broker.close(r));
      tcp.close();
      await mongod.stop();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parseArgs } = await import('node:util');
  const { values } = parseArgs({ options: { port: { type: 'string', default: '8090' }, tick: { type: 'string', default: '2' } } });
  const s = await startDevStack({ port: Number(values.port), tickSec: Number(values.tick) });
  console.log(`\n[DEV STACK — SIMULATED DEVICE, in-memory DB, test-only broker]\n  dashboard: ${s.url}\n  admin token (POST /api/config, /api/reset): ${s.adminToken}\n  MQTT password: any (dev broker has no auth)\n  Ctrl+C to stop`);
  const quit = async () => { await s.stop(); process.exit(0); };
  process.on('SIGINT', quit);
  process.on('SIGTERM', quit);
}
