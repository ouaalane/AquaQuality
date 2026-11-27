#!/usr/bin/env node
/**
 * DEVELOPMENT/TEST-ONLY: drives the dashboard in LIVE mode against the real backend
 * (tools/dev-stack.mjs: in-memory MongoDB, test broker, SIMULATED device) with headless Chrome.
 *
 *   PUPPETEER_CORE=/path/to/node_modules/puppeteer-core CHROME=/path/to/chrome node tools/dashboard-e2e.mjs
 *
 * puppeteer-core is intentionally not a project dependency; install it anywhere (npm i puppeteer-core).
 */
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { startDevStack } from './dev-stack.mjs';

const pptrDir = process.env.PUPPETEER_CORE;
if (!pptrDir) { console.error('set PUPPETEER_CORE to a puppeteer-core package directory'); process.exit(2); }
const puppeteer = (await import(pathToFileURL(path.join(pptrDir, 'lib', 'esm', 'puppeteer', 'puppeteer-core.js')).href)).default;
const chrome = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const shots = process.env.SHOTS_DIR || null;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, step = 250) {
  const t0 = Date.now();
  for (;;) { const v = await fn().catch(() => null); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(step); }
}

const stack = await startDevStack({ port: 0, tickSec: 2, prefillMinutes: 360, log: () => {} });
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
const errors = [];
try {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.setViewport({ width: 1280, height: 900 });
  await page.goto(stack.url, { waitUntil: 'domcontentloaded' });
  const text = (sel) => page.$eval(sel, (e) => e.innerText).catch(() => '');

  // 1. Live connection + latest measurements with units/status.
  check('live MQTT-over-WebSocket connected', await until(async () => /live|connected/i.test(await text('#pill-live')) && !/offline|connecting|error/i.test(await text('#pill-live'))), await text('#pill-live'));
  const tiles = await until(async () => { const t = await text('#tiles'); return /pH/.test(t) && /ppm/.test(t) && /NTU/.test(t) && /°C/.test(t) ? t : null; });
  check('latest measurements render with units', tiles, (tiles || await text('#tiles')).replace(/\s+/g, ' ').slice(0, 160));
  check('SIMULATED badge visible', await page.$eval('#pill-sim', (e) => !e.hidden && getComputedStyle(e).display !== 'none' && /simulated/i.test(e.innerText)).catch(() => false));
  check('device online shown', await until(async () => /online/i.test(await text('#pill-device'))), await text('#pill-device'));
  const seq1 = await page.evaluate(() => document.querySelector('#ms-time')?.innerText);
  await sleep(5000);
  const seq2 = await page.evaluate(() => document.querySelector('#ms-time')?.innerText);
  check('live telemetry updates without reload', seq1 !== seq2, `${seq1} -> ${seq2}`);
  // 2. History charts from /api/history.
  const charts = await until(async () => page.$$eval('#charts svg polyline.mean', (p) => p.filter((x) => (x.getAttribute('points') || '').split(' ').length > 10).length));
  check('history charts drawn from /api/history', charts >= 4, `${charts} mean lines with >10 points`);
  const labels = await page.$$eval('#charts svg', (svgs) => svgs.map((svg) => {
    const ys = [...svg.querySelectorAll('text.axis[text-anchor="end"]')].filter((t) => t.getAttribute('x') < 60).map((t) => t.textContent);
    const xs = [...svg.querySelectorAll('text.axis')].filter((t) => +t.getAttribute('y') > 150).map((t) => t.getBBox());
    const overlap = xs.some((b, i) => i > 0 && xs[i - 1].x + xs[i - 1].width > b.x);
    return { dupY: new Set(ys).size !== ys.length, overlap };
  }));
  check('chart axis labels distinct and non-overlapping', labels.every((l) => !l.dupY && !l.overlap), JSON.stringify(labels));

  // 3. Forecast urgent card from live_forecast: publish a predicted Warning (SIMULATED).
  const sim = stack.sim;
  sim.offline = true;
  const f = await sim.forecastCycle(true);
  f.checkpoints[3].assessment = { qualityIndex: 52, severity: 'warning', codes: ['TEMP_TOO_HIGH'] };
  f.urgent = { type: 'predicted', label: '+15h', targetTime: f.checkpoints[3].targetTime, severity: 'warning', reason: 'TEMP_TOO_HIGH', horizonHours: 15 };
  sim.offline = false;
  await sim.publishLatestForecast();
  const urgent = await until(async () => { const t = await text('#urgent'); return /15\s?h|TEMP|temperature/i.test(t) ? t : null; });
  check('urgent card shows earliest predicted anomaly (live_forecast)', urgent, (urgent || await text('#urgent')).replace(/\s+/g, ' ').slice(0, 160));
  check('forecast panel labelled provisional', /provisional|experimental/i.test(await text('#forecast')));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const urgent2 = await until(async () => { const t = await text('#urgent'); return /15\s?h|TEMP|temperature/i.test(t) ? t : null; });
  check('urgent card restored from /api/forecast after reload', urgent2);
  if (shots) await page.screenshot({ path: path.join(shots, 'live-desktop.png'), fullPage: true });

  // 4. Environment change: pending until the device config_ack, then applied.
  await page.click('#env-grid button[data-profile="aquaculture"]');
  await page.waitForSelector('#dlg-config[open]');
  await page.click('#dlg-config button[value="confirm"]');
  await page.waitForSelector('#dlg-token[open]');
  await page.type('#token-input', stack.adminToken);
  await page.click('#dlg-token button[value="ok"]');
  const sawPending = await until(async () => /pending|waiting|submitting|confirm/i.test(await text('#env-note') + await text('#env-grid')), 5000, 20);
  console.log(`INFO  environment pending state ${sawPending ? 'observed' : 'not observed (device ACK faster than polling)'}`);
  const applied = await until(async () => {
    const st = await page.evaluate(() => fetch('/api/status').then((r) => r.json()));
    const ui = await text('#env-grid');
    return st.activeProfile?.profileId === 'aquaculture' && !st.pendingConfig && /aquaculture/i.test(ui) ? ui : null;
  });
  check('environment applied after device ACK (backend + UI)', applied);
  check('UI marks aquaculture active', await page.$eval('#env-grid button[data-profile="aquaculture"]', (b) => b.getAttribute('aria-pressed') === 'true' || /active/i.test(b.className + b.innerText)).catch(() => false));

  // 5. Water replaced: cancel does nothing.
  const genBefore = (await page.evaluate(() => fetch('/api/status').then((r) => r.json()))).generation;
  await page.click('#btn-reset');
  await page.waitForSelector('#dlg-reset[open]');
  await page.click('#dlg-reset button[value="cancel"]');
  await sleep(1500);
  const afterCancel = await page.evaluate(() => fetch('/api/status').then((r) => r.json()));
  check('Cancel has no effect', afterCancel.generation === genBefore && !afterCancel.reset, `generation ${afterCancel.generation}`);
  // Confirm.
  await page.click('#btn-reset');
  await page.waitForSelector('#dlg-reset[open]');
  const disabled = await page.$eval('#reset-confirm', (b) => b.disabled);
  check('destructive confirm disabled until acknowledged', disabled);
  await page.click('#reset-ack');
  await page.click('#reset-confirm');
  const pendingSeen = await until(async () => /pending|progress|waiting|removing/i.test(await text('#reset-state') + await text('#reset-banner') + await text('#urgent')), 8000, 20);
  console.log(`INFO  reset pending state ${pendingSeen ? 'observed' : 'not observed (device ACK faster than polling)'}`);
  const done = await until(async () => /complete|applied|done/i.test(await text('#reset-state')), 30000);
  check('reset completed (SD + MongoDB confirmed)', done, (await text('#reset-state')).replace(/\s+/g, ' ').slice(0, 140));
  const st2 = await page.evaluate(() => fetch('/api/status').then((r) => r.json()));
  check('new generation active', st2.generation === genBefore + 1, `generation ${st2.generation}`);
  const hist = await page.evaluate(() => fetch(`/api/history?resolution=raw&from=${new Date(Date.now() - 864e5).toISOString()}&to=${new Date().toISOString()}`).then((r) => r.json()));
  check('pre-reset history deleted (history now belongs to the new generation)', hist.generation === st2.generation && hist.points.length < 30, `${hist.points.length} raw points in generation ${hist.generation}`);
  const fresh = await until(async () => { const t = await text('#tiles'); return /pH/.test(t) && /ppm/.test(t) ? t : null; }, 20000);
  check('new data arrives after reset', fresh);

  // 6. Mobile 360 px.
  await page.setViewport({ width: 360, height: 800 });
  await sleep(800);
  const sw = await page.evaluate(() => document.documentElement.scrollWidth);
  check('no horizontal overflow at 360 px', sw <= 360, `scrollWidth ${sw}`);
  if (shots) await page.screenshot({ path: path.join(shots, 'live-mobile.png'), fullPage: true });

  check('no console/page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  await stack.stop();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
