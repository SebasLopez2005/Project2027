// Regenerates the BODY_PATHS block in Project2027Training.js from react-native-body-highlighter
// (MIT, © 2022 ELABBASSI Hicham), the package the gym app's muscle map uses, so the widget draws
// the same figure. Paths are made absolute, arcs become cubic curves, numbers are rounded.
// Usage: node tools/body-paths.mjs <path to react-native-body-highlighter> > /tmp/body.json
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pkg = process.argv[2];
if (!pkg) { console.error('usage: node tools/body-paths.mjs <package dir>'); process.exit(1); }

// Scanner: arc flags may be packed ("a2 2 0 011 1"), so they are read one character at a time.
function scanner(d) {
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  return {
    done: () => { skip(); return i >= d.length; },
    isCmd: () => { skip(); return /[a-zA-Z]/.test(d[i]); },
    cmd: () => { skip(); return d[i++]; },
    flag: () => { skip(); return d[i++] === '1' ? 1 : 0; },
    num: () => { skip(); const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(d.slice(i)); if (!m) throw new Error('bad path at ' + i + ': ' + d.slice(i, i + 20)); i += m[0].length; return parseFloat(m[0]); },
  };
}
const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

function arcToCubics(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]];
  const rad = (phi * Math.PI) / 180, cos = Math.cos(rad), sin = Math.sin(rad);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
  let co = Math.sqrt(Math.max(0, num / den)); if (fa === fs) co = -co;
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => { const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy); return a; };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI; else if (fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2))), seg = dt / n, k = (4 / 3) * Math.tan(seg / 4);
  const pt = (t) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dpt = (t) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = t1 + i * seg, b = a + seg, p0 = pt(a), p1 = pt(b), d0 = dpt(a), d1 = dpt(b);
    out.push([p0[0] + k * d0[0], p0[1] + k * d0[1], p1[0] - k * d1[0], p1[1] - k * d1[1], p1[0], p1[1]]);
  }
  return out;
}

/** → absolute M/L/C/Q/Z commands as [cmd, ...numbers]. */
function absolutize(d) {
  const sc = scanner(d); let cmd = null, x = 0, y = 0, sx = 0, sy = 0, lc = null, lq = null;
  const out = [];
  while (!sc.done()) {
    if (sc.isCmd()) cmd = sc.cmd();
    else if (cmd === 'M') cmd = 'L'; else if (cmd === 'm') cmd = 'l';
    const lo = cmd.toLowerCase(), rel = cmd !== cmd.toUpperCase();
    const a = []; for (let j = 0; j < ARGS[lo]; j++) a.push(lo === 'a' && (j === 3 || j === 4) ? sc.flag() : sc.num());
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let nlc = null, nlq = null;
    if (lo === 'm') { x = a[0] + ox; y = a[1] + oy; sx = x; sy = y; out.push(['M', x, y]); }
    else if (lo === 'l') { x = a[0] + ox; y = a[1] + oy; out.push(['L', x, y]); }
    else if (lo === 'h') { x = a[0] + ox; out.push(['L', x, y]); }
    else if (lo === 'v') { y = a[0] + oy; out.push(['L', x, y]); }
    else if (lo === 'c') { const c = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy, a[4] + ox, a[5] + oy]; out.push(['C', ...c]); nlc = [c[2], c[3]]; x = c[4]; y = c[5]; }
    else if (lo === 's') { const r = lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y]; const c = [r[0], r[1], a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy]; out.push(['C', ...c]); nlc = [c[2], c[3]]; x = c[4]; y = c[5]; }
    else if (lo === 'q') { const c = [a[0] + ox, a[1] + oy, a[2] + ox, a[3] + oy]; out.push(['Q', ...c]); nlq = [c[0], c[1]]; x = c[2]; y = c[3]; }
    else if (lo === 't') { const r = lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y]; const c = [r[0], r[1], a[0] + ox, a[1] + oy]; out.push(['Q', ...c]); nlq = r; x = c[2]; y = c[3]; }
    else if (lo === 'a') { const ex = a[5] + ox, ey = a[6] + oy; for (const c of arcToCubics(x, y, a[0], a[1], a[2], a[3], a[4], ex, ey)) out.push(['C', ...c]); x = ex; y = ey; }
    else if (lo === 'z') { out.push(['Z']); x = sx; y = sy; }
    lc = nlc; lq = nlq;
  }
  return out;
}

const r = (v) => Math.round(v * 10) / 10;
const result = {};
for (const [side, file, dx] of [['front', 'bodyFront', 0], ['back', 'bodyBack', -724]]) {
  const parts = require(pkg + '/dist/assets/' + file + '.js')[file];
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  const shapes = [];
  for (const p of parts) for (const d of Object.values(p.path).flat()) {
    const cmds = absolutize(d).map(([c, ...n]) => c + n.map((v, i) => { const s = r(i % 2 === 0 ? v + dx : v); if (i % 2 === 0) { minX = Math.min(minX, s); maxX = Math.max(maxX, s); } else { minY = Math.min(minY, s); maxY = Math.max(maxY, s); } return s; }).join(',')).join('');
    shapes.push([p.slug, cmds]);
  }
  result[side] = { box: [Math.floor(minX), Math.floor(minY), Math.ceil(maxX), Math.ceil(maxY)], shapes };
}
process.stdout.write(JSON.stringify(result));
