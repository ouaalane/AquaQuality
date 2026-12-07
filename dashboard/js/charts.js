// Minimal hand-written SVG chart: measured values as a solid line (gaps shown as breaks),
// optional predicted hourly values as a dashed line, optional profile limit lines.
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
 * @param {Array} o.points history points [{ time, ph, temperature, tds, turbidity, qualityIndex }]
 * @param {object} o.param PARAMS entry
 * @param {number} o.from ms, o.to ms
 * @param {number} o.expectedSec nominal interval of the points (longer gaps break the line)
 * @param {object|null} o.thresholds {warnLow,warnHigh,critLow,critHigh}
 * @param {Array} [o.predicted] [{ t: ms, v }] predicted values, drawn dashed
 * @param {boolean} [o.experimental] predicted values come from an experimental model
 */
export function renderChart(el, o) {
  const W = Math.max(280, Math.floor(el.clientWidth || 600));
  const pts = o.points
    .map((p) => ({ t: parseTime(p.time), v: p[o.param.key] }))
    .filter((p) => p.t !== null && Number.isFinite(p.v) && p.t >= o.from && p.t <= o.to) // only the drawn range
    .sort((a, b) => a.t - b.t);
  const pred = (o.predicted || []).filter((p) => Number.isFinite(p.v));
  el.innerHTML = '';
  if (pts.length === 0 && pred.length === 0) {
    el.innerHTML = `<div class="chart-empty">No valid ${esc(o.param.label)} values in this range</div>`;
    return;
  }

  const all = [...pts, ...pred].map((p) => p.v);
  let lo = Math.min(...all); let hi = Math.max(...all);
  const th = o.thresholds || {};
  const thLines = [['warnLow', 'warn'], ['warnHigh', 'warn'], ['critLow', 'crit'], ['critHigh', 'crit']]
    .filter(([k]) => Number.isFinite(th[k])).map(([k, cls]) => ({ v: th[k], cls, k }));
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const x = (t) => PAD.l + ((t - o.from) / (o.to - o.from)) * (W - PAD.l - PAD.r);
  const y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const line = (seg) => seg.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');

  // Split measured points into contiguous segments: a missing interval is never bridged.
  const maxGap = Math.max(1, o.expectedSec || 60) * 1000 * 2.5;
  const segs = []; let cur = [];
  for (const p of pts) {
    if (cur.length && p.t - cur[cur.length - 1].t > maxGap) { segs.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) segs.push(cur);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W); svg.setAttribute('height', H);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${o.param.label}: ${pts.length} measured${pred.length ? `, ${pred.length} predicted` : ''} values`);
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
    s += `<text class="axis" x="${x(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nX ? 'end' : 'middle'}">${esc(fmtTime(t, spanMs > 20 * 3600e3))}</text>`;
  }
  for (const l of thLines) {
    if (l.v < lo || l.v > hi) continue;
    s += `<line class="th th-${l.cls}" x1="${PAD.l}" x2="${W - PAD.r}" y1="${y(l.v)}" y2="${y(l.v)}"><title>${esc(l.k)} ${esc(l.v)}</title></line>`;
  }
  for (const seg of segs) {
    if (seg.length === 1) s += `<circle class="pt" cx="${x(seg[0].t)}" cy="${y(seg[0].v)}" r="2.5"/>`;
    else {
      // soft filled area under the measured line, closed along the bottom axis
      const base = H - PAD.b;
      s += `<path class="area" d="M ${x(seg[0].t).toFixed(1)},${base} L ${line(seg)} L ${x(seg[seg.length - 1].t).toFixed(1)},${base} Z"/>`;
      s += `<polyline class="mean" points="${line(seg)}"/>`;
    }
  }
  if (pred.length) {
    // dashed prediction, starting from the last measured value when there is one
    const last = pts[pts.length - 1];
    const start = last && pred[0].t - last.t <= 3 * 3600e3 ? [last] : [];
    s += `<polyline class="predicted${o.experimental ? ' predicted-exp' : ''}" points="${line([...start, ...pred])}"/>`;
  }
  s += `<line class="cursor" x1="0" x2="0" y1="${PAD.t}" y2="${H - PAD.b}" visibility="hidden"/>`;
  s += `<rect class="hit" x="${PAD.l}" y="${PAD.t}" width="${W - PAD.l - PAD.r}" height="${H - PAD.t - PAD.b}"/>`;
  svg.innerHTML = s;
  el.appendChild(svg);

  // hover tooltip: nearest measured or predicted value
  const tip = document.createElement('div');
  tip.className = 'chart-tip'; tip.hidden = true;
  el.appendChild(tip);
  const cursor = svg.querySelector('.cursor');
  const hit = svg.querySelector('.hit');
  const unit = o.param.unitLabel ? ` ${o.param.unitLabel}` : '';
  const hover = [...pts, ...pred.map((p) => ({ ...p, predicted: true }))];
  hit.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const t = o.from + ((px - PAD.l) / (W - PAD.l - PAD.r)) * (o.to - o.from);
    let best = hover[0];
    for (const p of hover) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p;
    cursor.setAttribute('x1', x(best.t)); cursor.setAttribute('x2', x(best.t));
    cursor.setAttribute('visibility', 'visible');
    tip.hidden = false;
    tip.innerHTML = `<strong>${esc(num(best.v, o.param.digits))}${esc(unit)}</strong> ${best.predicted ? 'predicted' : 'measured'}<br>${esc(fmtTime(best.t))}`;
    tip.style.left = `${Math.min(Math.max(0, (x(best.t) / W) * r.width - 70), r.width - 150)}px`;
  });
  hit.addEventListener('pointerleave', () => { cursor.setAttribute('visibility', 'hidden'); tip.hidden = true; });
}
