#!/usr/bin/env node
// Local development static server for the dashboard (NOT for production; Nginx serves it there).
//   node dashboard/serve-dev.mjs [port] [backendUrl]
// Open http://localhost:8088/?demo=1 for synthetic demo data, or pass a backend URL
// (e.g. http://127.0.0.1:3000) to proxy /api/* to a locally running backend.
import { createServer, request as httpRequest } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 8088);
const backend = process.argv[3] ? new URL(process.argv[3]) : null;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/') && backend) {
    const p = httpRequest({ hostname: backend.hostname, port: backend.port, path: url.pathname + url.search, method: req.method, headers: req.headers },
      (r) => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
    p.on('error', () => { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end('{"error":"unavailable","message":"backend unreachable"}'); });
    req.pipe(p);
    return;
  }
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '') || 'index.html';
  const file = join(root, rel);
  if (!file.startsWith(root)) { res.writeHead(403); res.end(); return; }
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`dashboard dev server http://127.0.0.1:${port}/  (demo: /?demo=1)`));
