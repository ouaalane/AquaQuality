// Minimal hand-written SVG history chart: min/max band + mean line, gaps shown as breaks.
// No interpolation across gaps, no fabricated samples between summary bounds.
import { esc, num, fmtTime, parseTime } from './format.js';

const NS = 'http://www.w3.org/2000/svg';
const H = 170;
const PAD = { l: 44, r: 10, t: 10, b: 24 };

function niceTicks(lo, hi, count = 4) {
  const span = hi - lo || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || step0;
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * @param {HTMLElement} el container (chart is rendered at its current width)
 * @param {object} o
 * @param {Array} o.points history points (t0,t1,source,params,…)
 * @param {object} o.param PARAMS entry
 * @param {number} o.from ms, o.to ms
 * @param {number} o.expectedSec nominal interval for gap detection
 * @param {Array} o.gaps [{from,to}]
 * @param {object|null} o.thresholds {warnLow,warnHigh,critLow,critHigh}
 */
export function renderChart(el, o) {
  const W = Math.max(280, Math.floor(el.clientWidth || 600));
  const pts = [];
  for (const p of o.points) {
    const v = p.params?.[o.param.key];
    if (!v || v.mean === null || v.mean === undefined || !Number.isFinite(v.mean)) continue;
    const t0 = parseTime(p.t0); const t1 = parseTime(p.t1) ?? t0;
    if (t0 === null) continue;
    pts.push({
      t: (t0 + t1) / 2, t0, t1, mean: v.mean,
      min: Number.isFinite(v.min) ? v.min : v.mean, max: Number.isFinite(v.max) ? v.max : v.mean,
      n: v.validCount ?? p.count, summary: p.source === 'summary', unrec: !!p.overlapUnreconciled,
    });
  }
  pts.sort((a, b) => a.t - b.t);
  el.innerHTML = '';
  if (pts.length === 0) {
    el.innerHTML = `<div class="chart-empty">No valid ${esc(o.param.label)} values in this range</div>`;
    return;
  }

  let lo = Math.min(...pts.map((p) => p.min)); let hi = Math.max(...pts.map((p) => p.max));
  const th = o.thresholds || {};
  const thLines = [['warnLow', 'warn'], ['warnHigh', 'warn'], ['critLow', 'crit'], ['critHigh', 'crit']]
    .filter(([k]) => Number.isFinite(th[k])).map(([k, cls]) => ({ v: th[k], cls, k }));
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const x = (t) => PAD.l + ((t - o.from) / (o.to - o.from)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);

  // Split into contiguous segments.
  const declared = (o.gaps || []).map((g) => [parseTime(g.from), parseTime(g.to)]).filter((g) => g[0] !== null);
  const maxGap = Math.max(1, o.expectedSec || 60) * 1000 * 1.6;
  const segs = []; let cur = [];
  for (const p of pts) {
    const prev = cur[cur.length - 1];
    const broken = prev && (p.t0 - prev.t1 > maxGap * 0.5 && p.t - prev.t > maxGap
      || declared.some(([a, b]) => a >= prev.t && b <= p.t + 1));
    if (broken) { segs.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${o.param.label} history, ${pts.length} points`);
  let s = '';
  const yTicks = niceTicks(lo, hi);
  // Enough decimals that adjacent tick labels never collapse to the same text (e.g. 25.8 vs 26.0).
  const yStep = yTicks.length > 1 ? yTicks[1] - yTicks[0] : 1;
  const yDigits = Math.min(4, Math.max(0, Math.ceil(-Math.log10(yStep) - 1e-9) + (/\.\d*[25]$/.test(String(yStep)) ? 1 : 0)));
  for (const v of yTicks) {
    s += `<line class="grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="axis" x="${PAD.l - 6}" y="${y(v) + 4}" text-anchor="end">${esc(num(v, yDigits))}</text>`;
  }
  const spanMs = o.to - o.from;
  // ~140 px per date-time label so neighbouring labels never overlap.
  const nX = Math.max(1, Math.min(5, Math.floor((W - PAD.l - PAD.r) / 140)));
  for (let i = 0; i <= nX; i++) {
    const t = o.from + (spanMs * i) / nX;
    const label = fmtTime(t, spanMs > 20 * 3600e3);
    s += `<text class="axis" x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nX ? 'end' : 'middle'}">${esc(label)}</text>`;
  }
  for (const l of thLines) {
    if (l.v < lo || l.v > hi) continue;
    s += `<line class="th th-${l.cls}" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(l.v)}" y2="${y(l.v)}"><title>${esc(l.k)} ${esc(l.v)}</title></line>`;
  }
  for (const seg of segs) {
    if (seg.length === 1) {
      const p = seg[0];
      s += `<line class="band-line" x1="${x(p.t)}" x2="${x(p.t)}" y1="${y(p.max)}" y2="${y(p.min)}"/>`;
      s += `<circle class="${p.summary ? 'pt pt-summary' : 'pt'}" cx="${x(p.t)}" cy="${y(p.mean)}" r="2.5"/>`;
      continue;
    }
    const up = seg.map((p) => `${x(p.t).toFixed(1)},${y(p.max).toFixed(1)}`);
    const dn = seg.slice().reverse().map((p) => `${x(p.t).toFixed(1)},${y(p.min).toFixed(1)}`);
    s += `<polygon class="band" points="${up.concat(dn).join(' ')}"/>`;
    const summary = seg.some((p) => p.summary);
    s += `<polyline class="mean${summary ? ' mean-summary' : ''}" points="${seg.map((p) => `${x(p.t).toFixed(1)},${y(p.mean).toFixed(1)}`).join(' ')}"/>`;
  }
  s += `<line class="cursor" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/>`;
  s += `<rect class="hit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}"/>`;
  svg.innerHTML = s;
  el.appendChild(svg);

  const tip = document.createElement('div');
  tip.className = 'chart-tip'; tip.hidden = true;
  el.appendChild(tip);
  const cursor = svg.querySelector('.cursor');
  const hit = svg.querySelector('.hit');
  const unit = o.param.unitLabel ? ` ${o.param.unitLabel}` : '';
  hit.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const t = o.from + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (o.to - o.from);
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    cursor.setAttribute('x1', x(best.t)); cursor.setAttribute('x2', x(best.t));
    cursor.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<strong>${esc(num(best.mean, o.param.digits))}${esc(unit)}</strong> mean`
      + `<br>min ${esc(num(best.min, o.param.digits))} · max ${esc(num(best.max, o.param.digits))}`
      + `<br>${esc(fmtTime(best.t0))}${best.t1 - best.t0 > 61e3 ? ` – ${esc(fmtTime(best.t1, false))}` : ''}`
      + `${best.n !== undefined ? ` · n=${esc(best.n)}` : ''}${best.summary ? '<br><em>compacted summary</em>' : ''}`;
    const left = Math.min(Math.max(0, (x(best.t) / W) * r.width - 70), r.width - 150);
    tip.style.left = `${left}px`;
  });
  hit.addEventListener('pointerleave', () => { cursor.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}
