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
  const time1 = await page.evaluate(() => document.querySelector('#ms-time')?.innerText);
  await sleep(5000);
  const time2 = await page.evaluate(() => document.querySelector('#ms-time')?.innerText);
  check('live telemetry updates without reload', time1 !== time2, `${time1} -> ${time2}`);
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

  // 3. Forecast from the device topic: make the SIMULATED forecast cross the aquarium warning limit (28 °C).
  const sim = stack.sim;
  sim.state.temperature = 27;
  sim.trend.temperature = 0.3; // +0.3 °C per hour -> 28.2 °C after 4 h
  await sim.publishForecast();
  const urgentRe = /temperature too high/i;
  const urgent = await until(async () => { const t = await text('#urgent'); return urgentRe.test(t) ? t : null; });
  check('urgent card shows the predicted limit crossing (live forecast)', urgent, (urgent || await text('#urgent')).replace(/\s+/g, ' ').slice(0, 160));
  check('urgent card says a forecast is not a guarantee', /not a guarantee/i.test(await text('#urgent')));
  // reasons, model and environment sit behind "How this forecast works": open it like a user would
  await page.evaluate(() => document.querySelector('#forecast .fc-more summary').click()); // in-page click: the panel re-renders on live data
  const fcText = await text('#forecast');
  check('forecast panel: Random Forest computed on the device', /Random Forest forecast computed on the device/i.test(fcText));
  check('forecast panel: no Holt wording', !/holt/i.test(await page.evaluate(() => document.body.innerText)));
  check('forecast panel: experimental and unavailable sensors labelled',
    /experimental – not validated, not used for warnings/i.test(fcText) && /outside the training range/i.test(fcText) && /unavailable/i.test(fcText) && /no trained model/i.test(fcText),
    fcText.replace(/\s+/g, ' ').slice(0, 200));
  check('forecast panel: environment shown', /Environment\s*Aquarium/i.test(fcText));
  const dashed = await page.$$eval('#forecast svg polyline.predicted', (p) => p.length);
  check('predicted values drawn as dashed lines', dashed >= 2, `${dashed} predicted lines`);
  await page.reload({ waitUntil: 'domcontentloaded' });
  const urgent2 = await until(async () => urgentRe.test(await text('#urgent')));
  check('urgent card restored from /api/forecast after reload', urgent2);
  if (shots) await page.screenshot({ path: path.join(shots, 'live-desktop.png'), fullPage: true });

  // 4. Environment change: pending until the device status confirms it.
  await page.evaluate(() => document.querySelector('#forecast .fc-more summary').click()); // in-page click: the panel re-renders on live data // reopen the details after the reload (state survives re-renders)
  await page.click('#env-grid button[data-profile="aquaculture"]');
  await page.waitForSelector('#dlg-config[open]');
  await page.click('#dlg-config button[value="confirm"]');
  const applied = await until(async () => {
    const st = await page.evaluate(() => fetch('/api/status').then((r) => r.json()));
    return st.status?.profileId === 'aquaculture'
      && await page.$eval('#env-grid button[data-profile="aquaculture"]', (b) => b.getAttribute('aria-pressed') === 'true').catch(() => false);
  });
  check('environment applied after the device status confirms it (backend + UI)', applied);
  const envShown = await until(async () => /Environment\s*Aquaculture/i.test(await text('#forecast')));
  check('forecast of the new environment shown', envShown, (await text('#forecast')).replace(/\s+/g, ' ').slice(0, 120));

  // 5. Water replaced: cancel does nothing.
  await page.click('#btn-reset');
  await page.waitForSelector('#dlg-reset[open]');
  await page.click('#dlg-reset button[value="cancel"]');
  await sleep(1000);
  const histOf = () => page.evaluate(() => fetch(`/api/history?interval=raw&from=${new Date(Date.now() - 864e5).toISOString()}`).then((r) => r.json()));
  const beforeCount = (await histOf()).points.length;
  check('Cancel has no effect', beforeCount > 100 && !(await text('#reset-state')), `${beforeCount} readings kept`);
  // Confirm.
  await page.click('#btn-reset');
  await page.waitForSelector('#dlg-reset[open]');
  check('destructive confirm disabled until acknowledged', await page.$eval('#reset-confirm', (b) => b.disabled));
  await page.click('#reset-ack');
  await page.click('#reset-confirm');
  const done = await until(async () => /completed/i.test(await text('#reset-state')), 15000);
  check('water replaced completed', done, (await text('#reset-state')).replace(/\s+/g, ' ').slice(0, 140));
  const after = (await histOf()).points.length;
  check('previous readings deleted', after < 30 && after < beforeCount, `${after} readings left (new ones only)`);
  const unavailable = await until(async () => /not enough history/i.test(await text('#forecast')), 15000);
  check('forecast restarts (unavailable: not enough history)', unavailable);
  const fresh = await until(async () => { const t = await text('#tiles'); return /pH/.test(t) && /ppm/.test(t) ? t : null; }, 20000);
  check('new data arrives after water replaced', fresh);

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
