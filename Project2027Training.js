// Project 2027 / Training v1.0 — today's routine, muscle map, last session, progression and weekly
// coverage from the Fitness & Workout Log app (SWEProject1/apps/speckit) via its Supabase sync.
// Large widget first; medium and small show a compact version. Tapping opens today's workout.
//
// Reads only. Signs in as you, so row-level security limits every query to your own records.
// The Supabase URL and publishable key are public values; the session and (optionally) the
// password stay in the iOS Keychain. Never paste a service-role / secret key here.

const VERSION = '1.0';
const KC = { config: 'project2027.gym.config', password: 'project2027.gym.password', session: 'project2027.gym.session' };
const CATALOG_URL = 'https://raw.githubusercontent.com/SebasLopez2005/SWEProject1/main/apps/speckit/assets/catalog/exercises.json';
const APP_TODAY = 'fitnesslog://start/today';
const APP_HOME = 'fitnesslog://';
const DATA_TTL = 15 * 60 * 1000;
const CATALOG_TTL = 30 * 24 * 3600 * 1000;
const HISTORY_DAYS = 180;
const LB = 0.45359237;

const white = '#EEEEEE', silver = '#AAAAAA', dim = '#666666', gray = '#282828', bg = '#090909';
const MUSCLE_ON = '#EEEEEE', MUSCLE_HALF = '#8A8A8A', MUSCLE_OFF = '#2E2E2E', BODY = '#1C1C1C';

// ---------------------------------------------------------------------------------------------
// Dates (local calendar days, as the app stores workoutDate)

const day = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return day(d); };
/** Expo weekday, as the app's schedule keys: 1 = Sunday … 7 = Saturday. */
const expoWeekday = (s) => parseDay(s).getDay() + 1;
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (s) => { const d = parseDay(s); return MONTHS[d.getMonth()] + ' ' + d.getDate(); };
const monday = (s) => { const d = parseDay(s); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return day(d); };
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

// ---------------------------------------------------------------------------------------------
// Muscles: catalog names → body regions (same table as the app's src/domain/muscles.ts)

const MUSCLE_TO_SLUGS = {
  abdominals: ['abs', 'obliques'], abductors: [], adductors: ['adductors'], biceps: ['biceps'], calves: ['calves'],
  chest: ['chest'], forearms: ['forearm'], glutes: ['gluteal'], hamstrings: ['hamstring'], lats: ['upper-back'],
  'lower back': ['lower-back'], 'middle back': ['upper-back'], neck: ['neck'], quadriceps: ['quadriceps'],
  shoulders: ['deltoids'], traps: ['trapezius'], triceps: ['triceps'],
};
const GROUPS = [
  ['CHEST', ['chest']], ['BACK', ['lats', 'middle back', 'lower back', 'traps']], ['SHLDR', ['shoulders']],
  ['ARMS', ['biceps', 'triceps', 'forearms']], ['QUADS', ['quadriceps']], ['POST', ['hamstrings', 'glutes', 'adductors', 'abductors']],
  ['CALF', ['calves']], ['CORE', ['abdominals']],
];
/** Weekly working sets per group drawn as a full bar; a display scale only. */
const WEEKLY_REFERENCE = 10;

function regionsFor(exercises) {
  const out = {};
  for (const x of exercises) {
    for (const m of x.secondary) for (const s of MUSCLE_TO_SLUGS[m] || []) out[s] = Math.max(out[s] || 0, 1);
    for (const m of x.primary) for (const s of MUSCLE_TO_SLUGS[m] || []) out[s] = 2;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Pure model: sync records → what the widget shows. No Scriptable APIs, so it runs in tests.

function toKg(tenths, unit) { return unit === 'lb' ? (tenths / 10) * LB : tenths / 10; }
function inUnit(tenths, from, to) { const kg = toKg(tenths, from); return to === 'lb' ? kg / LB : kg; }
function fmtLoad(v) { const r = Math.round(v * 2) / 2; return Number.isInteger(r) ? String(r) : r.toFixed(1); }
const workSets = (entry) => (entry.sets || []).filter((s) => s.state === 'done' && s.phase !== 'warmup');

function exerciseInfo(id, catalog, custom) {
  const c = custom[id];
  if (c) return { id, name: c.name, type: c.loggingType || 'weight_reps', primary: c.primaryMuscles || [], secondary: c.secondaryMuscles || [] };
  const k = catalog[id];
  if (k) return { id, name: k.n, type: { w: 'weight_reps', r: 'reps', s: 'seconds' }[k.t] || 'weight_reps', primary: k.p || [], secondary: k.s || [] };
  return { id, name: 'Exercise', type: 'weight_reps', primary: [], secondary: [] };
}

/** One number per session for the sparkline: estimated 1RM (Epley), best reps or best hold. */
function sessionMetric(sets, type) {
  if (!sets.length) return null;
  const loaded = sets.filter((s) => s.actualLoadTenths != null && s.actualLoadTenths > 0 && s.actualReps);
  if (type === 'weight_reps' && loaded.length) return Math.max(...loaded.map((s) => toKg(s.actualLoadTenths, s.actualUnit) * (1 + Math.min(s.actualReps, 12) / 30)));
  if (type === 'seconds') return Math.max(...sets.map((s) => s.actualSeconds || 0)) || null;
  return Math.max(...sets.map((s) => s.actualReps || 0)) || null;
}

function sessionText(sets, type, unit) {
  if (type === 'seconds') return sets.map((s) => (s.actualSeconds || 0) + 's').join('·');
  const loaded = sets.filter((s) => s.actualLoadTenths != null && s.actualLoadTenths > 0);
  if (type !== 'weight_reps' || !loaded.length) return sets.map((s) => s.actualReps || 0).join('·') + ' reps';
  const loads = sets.map((s) => fmtLoad(inUnit(s.actualLoadTenths || 0, s.actualUnit || unit, unit)));
  if (new Set(loads).size === 1) return loads[0] + '×' + sets.map((s) => s.actualReps || 0).join('·');
  let top = 0;
  sets.forEach((s, i) => { if (inUnit(s.actualLoadTenths || 0, s.actualUnit || unit, unit) > inUnit(sets[top].actualLoadTenths || 0, sets[top].actualUnit || unit, unit)) top = i; });
  return loads[top] + '×' + (sets[top].actualReps || 0) + ' +' + (sets.length - 1);
}

function deltaText(a, b, type) {
  if (a == null || b == null) return '';
  if (type === 'weight_reps') {
    const pct = Math.round(((a - b) / b) * 100);
    return pct > 0 ? '▲' + pct + '%' : pct < 0 ? '▼' + -pct + '%' : '=';
  }
  const d = Math.round(a - b);
  const u = type === 'seconds' ? 's' : '';
  return d > 0 ? '▲' + d + u : d < 0 ? '▼' + -d + u : '=';
}

function targetText(item, unit) {
  const n = item.setCount || 1;
  if (item.targetSeconds) return n + '×' + item.targetSeconds + 's';
  const reps = item.targetReps ? n + '×' + item.targetReps : n + ' sets';
  if (item.targetLoadTenths) return reps + ' @' + fmtLoad(inUnit(item.targetLoadTenths, item.targetUnit || unit, unit)) + unit;
  return reps;
}

/**
 * raw: { settings, routines: {id: payload}, exercises: {id: payload}, workouts: [{id, payload}] }
 * catalog: {id: {n, t, p, s}}; options.weeklyGoal from Project 2027's own goals when present.
 */
function buildModel(raw, catalog, today, options = {}) {
  const settings = raw.settings || {};
  const unit = settings.unit === 'lb' ? 'lb' : 'kg';
  const schedule = settings.schedule || {};
  const routines = raw.routines || {};
  const custom = raw.exercises || {};
  const info = (id) => exerciseInfo(id, catalog, custom);
  const all = (raw.workouts || []).map((w) => ({ id: w.id, ...w.payload }));
  const finished = all.filter((w) => w.state === 'finished')
    .sort((a, b) => b.workoutDate.localeCompare(a.workoutDate) || (b.finishedAt || 0) - (a.finishedAt || 0));
  const active = all.find((w) => w.state === 'active') || null;

  const routineAt = (date) => { const id = schedule[String(expoWeekday(date))]; return id && routines[id] ? { id, ...routines[id] } : null; };
  const planned = routineAt(today);
  const doneToday = finished.find((w) => w.workoutDate === today && (!planned || w.routineId === planned.id)) || null;
  let next = null;
  for (let i = 1; i <= 7 && !next; i++) { const d = addDays(today, i); const r = routineAt(d); if (r) next = { routine: r, date: d }; }

  // What the widget is about, in priority order.
  let mode, focus, url = APP_TODAY;
  if (active) {
    mode = 'active';
    const r = active.routineId && routines[active.routineId];
    focus = { name: active.routineName || 'Workout', items: r ? r.items : (active.entries || []).map((e) => ({ exerciseId: e.exerciseId, setCount: (e.sets || []).length })) };
  } else if (doneToday) {
    mode = 'done'; url = APP_HOME;
    focus = { name: doneToday.routineName || (planned && planned.name) || 'Workout', items: planned ? planned.items : (doneToday.entries || []).map((e) => ({ exerciseId: e.exerciseId, setCount: workSets(e).length })) };
  } else if (planned) {
    mode = 'planned'; focus = { name: planned.name, items: planned.items };
  } else if (next) {
    mode = 'rest'; url = APP_HOME; focus = { name: 'Rest day', items: next.routine.items, nextName: next.routine.name, nextDate: next.date };
  } else {
    mode = 'noplan'; url = APP_HOME; focus = { name: 'No weekly plan', items: [] };
  }

  const items = (focus.items || []).slice().sort((a, b) => (a.position || 0) - (b.position || 0));
  const rows = items.map((item) => {
    const x = info(item.exerciseId);
    const sessions = [];
    for (const w of finished) {
      const sets = (w.entries || []).filter((e) => e.exerciseId === item.exerciseId).flatMap(workSets);
      if (sets.length) sessions.push({ date: w.workoutDate, sets });
      if (sessions.length >= 6) break;
    }
    const metrics = sessions.map((s) => sessionMetric(s.sets, x.type)).filter((v) => v != null).reverse();
    const last = sessions[0];
    return {
      id: x.id, name: x.name, type: x.type, target: targetText(item, unit),
      last: last ? sessionText(last.sets, x.type, unit) : 'first time',
      lastDate: last ? last.date : null,
      delta: metrics.length > 1 ? deltaText(metrics[metrics.length - 1], metrics[metrics.length - 2], x.type) : '',
      points: metrics,
      primary: x.primary, secondary: x.secondary,
    };
  });

  // This week (Monday start): sessions and working sets per muscle group.
  const weekStart = monday(today);
  const thisWeek = all.filter((w) => w.workoutDate >= weekStart && w.workoutDate <= today);
  const sessions = new Set(thisWeek.filter((w) => w.state === 'finished').map((w) => w.workoutDate)).size;
  const muscleSets = {};
  for (const w of thisWeek) for (const e of w.entries || []) {
    const n = workSets(e).length;
    if (!n) continue;
    const x = info(e.exerciseId);
    for (const m of x.primary) muscleSets[m] = (muscleSets[m] || 0) + n;
    for (const m of x.secondary) muscleSets[m] = (muscleSets[m] || 0) + n / 2;
  }
  const coverage = GROUPS.map(([label, muscles]) => ({ label, sets: muscles.reduce((a, m) => a + (muscleSets[m] || 0), 0) }));

  const activeDone = active ? (active.entries || []).reduce((a, e) => a + workSets(e).length, 0) : 0;
  const totalSets = items.reduce((a, i) => a + (i.setCount || 0), 0);
  const lastRun = mode !== 'noplan' && (planned || next) ? finished.find((w) => w.routineId === (mode === 'rest' ? next.routine.id : (planned || {}).id)) : null;

  return {
    mode, url, unit, today, title: focus.name, rows,
    regions: regionsFor(rows),
    status: {
      active: 'IN PROGRESS · ' + activeDone + (activeDone === 1 ? ' SET' : ' SETS'),
      done: 'DONE TODAY ✓',
      planned: 'PLANNED · ' + DOW_LONG[parseDay(today).getDay()].toUpperCase(),
      rest: next ? 'REST DAY · NEXT ' + DOW[parseDay(next.date).getDay()] : 'REST DAY',
      noplan: 'SET ONE IN PROFILE → WEEKLY PLAN',
    }[mode],
    subtitle: mode === 'rest'
      ? 'Next: ' + focus.nextName + ' on ' + DOW_LONG[parseDay(focus.nextDate).getDay()]
      : mode === 'noplan' ? 'Assign routines to weekdays in the app'
      : rows.length + (rows.length === 1 ? ' exercise' : ' exercises') + ' · ' + totalSets + ' sets' + (lastRun && lastRun.workoutDate !== today ? ' · last ' + shortDate(lastRun.workoutDate) : ''),
    week: { sessions, goal: options.weeklyGoal || 4, coverage },
  };
}

// ---------------------------------------------------------------------------------------------
// Drawing

function text(parent, str, size, color = white, bold = false) {
  const t = parent.addText(String(str));
  t.font = bold ? Font.boldSystemFont(size) : Font.systemFont(size);
  t.textColor = new Color(color);
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.6;
  return t;
}
function header(w, left, right) { const r = w.addStack(); r.layoutHorizontally(); text(r, left, 10, silver, true); r.addSpacer(); if (right) text(r, right, 10, white, true); }
function canvas(width, height) { const c = new DrawContext(); c.size = new Size(width, height); c.opaque = false; c.respectScreenScale = true; return c; }
// getImage() returns null for a canvas with nothing drawn on it; a blank spacer keeps the layout instead of crashing.
function image(parent, c, width, height) {
  const img = c.getImage();
  if (!img) { const s = parent.addStack(); s.size = new Size(width, height); return s; }
  const im = parent.addImage(img); im.imageSize = new Size(width, height); return im;
}

// Figures are drawn in a 60 × 130 box per side and scaled. [kind, x, y, w, h, radius, slug?]
const FRONT = [
  ['e', 24, 0, 12, 14, 0], ['r', 27, 12, 6, 6, 2, 'neck'],
  ['e', 10, 17, 12, 11, 0, 'deltoids'], ['e', 38, 17, 12, 11, 0, 'deltoids'],
  ['r', 18, 19, 11.5, 13, 4, 'chest'], ['r', 30.5, 19, 11.5, 13, 4, 'chest'],
  ['r', 8, 29, 8, 15, 4, 'biceps'], ['r', 44, 29, 8, 15, 4, 'biceps'],
  ['r', 5, 45, 7, 18, 3, 'forearm'], ['r', 48, 45, 7, 18, 3, 'forearm'],
  ['e', 4, 63, 7, 8, 0], ['e', 49, 63, 7, 8, 0],
  ['r', 24.5, 34, 11, 23, 3, 'abs'], ['r', 18, 35, 5.5, 20, 3, 'obliques'], ['r', 36.5, 35, 5.5, 20, 3, 'obliques'],
  ['r', 19, 57, 22, 9, 4],
  ['r', 17, 66, 11, 30, 5, 'quadriceps'], ['r', 32, 66, 11, 30, 5, 'quadriceps'], ['r', 28.5, 67, 3, 18, 1.5, 'adductors'],
  ['e', 18, 96, 10, 6, 0], ['e', 32, 96, 10, 6, 0],
  ['r', 19, 102, 8, 22, 4], ['r', 33, 102, 8, 22, 4],
  ['e', 17, 124, 10, 5, 0], ['e', 33, 124, 10, 5, 0],
];
const BACK = [
  ['e', 24, 0, 12, 14, 0], ['r', 22, 13, 16, 14, 5, 'trapezius'],
  ['e', 10, 17, 12, 11, 0, 'deltoids'], ['e', 38, 17, 12, 11, 0, 'deltoids'],
  ['r', 17, 26, 11.5, 19, 4, 'upper-back'], ['r', 31.5, 26, 11.5, 19, 4, 'upper-back'],
  ['r', 8, 29, 8, 15, 4, 'triceps'], ['r', 44, 29, 8, 15, 4, 'triceps'],
  ['r', 5, 45, 7, 18, 3, 'forearm'], ['r', 48, 45, 7, 18, 3, 'forearm'],
  ['e', 4, 63, 7, 8, 0], ['e', 49, 63, 7, 8, 0],
  ['r', 24, 44, 12, 13, 3, 'lower-back'],
  ['r', 18, 56, 11.5, 13, 5, 'gluteal'], ['r', 30.5, 56, 11.5, 13, 5, 'gluteal'],
  ['r', 17, 70, 11, 26, 5, 'hamstring'], ['r', 32, 70, 11, 26, 5, 'hamstring'],
  ['e', 18, 96, 10, 6, 0], ['e', 32, 96, 10, 6, 0],
  ['r', 18, 102, 10, 22, 5, 'calves'], ['r', 32, 102, 10, 22, 5, 'calves'],
  ['e', 17, 124, 10, 5, 0], ['e', 33, 124, 10, 5, 0],
];

function bodyMap(regions, width, height) {
  const c = canvas(width, height);
  const gap = 6, s = Math.min((width - gap) / 120, height / 130), ox = (width - (120 * s + gap)) / 2, oy = (height - 130 * s) / 2;
  [FRONT, BACK].forEach((shapes, side) => {
    const dx = ox + side * (60 * s + gap);
    for (const [kind, x, y, w, h, rad, slug] of shapes) {
      const level = slug ? regions[slug] || 0 : -1;
      c.setFillColor(new Color(level === 2 ? MUSCLE_ON : level === 1 ? MUSCLE_HALF : level === 0 ? MUSCLE_OFF : BODY));
      const rect = new Rect(dx + x * s, oy + y * s, w * s, h * s);
      if (kind === 'e') c.fillEllipse(rect);
      else { const p = new Path(); p.addRoundedRect(rect, rad * s, rad * s); c.addPath(p); c.fillPath(); }
    }
  });
  return c;
}

function sparkline(points, width, height) {
  const c = canvas(width, height);
  if (points.length < 2) {
    if (points.length === 1) { c.setFillColor(new Color(silver)); c.fillEllipse(new Rect(width / 2 - 1.5, height / 2 - 1.5, 3, 3)); }
    else { c.setFillColor(new Color(dim)); c.fillRect(new Rect(width / 2 - 4, height / 2 - 0.5, 8, 1)); } // no history yet
    return c;
  }
  const lo = Math.min(...points), hi = Math.max(...points), range = hi - lo || 1;
  const pt = (v, i) => new Point(1.5 + (i * (width - 3)) / (points.length - 1), height - 1.5 - ((v - lo) / range) * (height - 3));
  const p = new Path();
  points.forEach((v, i) => (i ? p.addLine(pt(v, i)) : p.move(pt(v, i))));
  c.addPath(p); c.setStrokeColor(new Color(silver)); c.setLineWidth(1.2); c.strokePath();
  const end = pt(points[points.length - 1], points.length - 1);
  c.setFillColor(new Color(white)); c.fillEllipse(new Rect(end.x - 1.8, end.y - 1.8, 3.6, 3.6));
  return c;
}

function coverageBars(coverage, width, height) {
  const c = canvas(width, height);
  const n = coverage.length, colW = width / n, barW = Math.min(26, colW - 8), barTop = 11, barH = height - 22;
  c.setFont(Font.boldSystemFont(8));
  coverage.forEach((g, i) => {
    const x = i * colW + (colW - barW) / 2;
    c.setFillColor(new Color(gray)); c.fillRect(new Rect(x, barTop, barW, barH));
    const p = Math.max(0, Math.min(1, g.sets / WEEKLY_REFERENCE));
    if (p > 0) { c.setFillColor(new Color(g.sets >= WEEKLY_REFERENCE ? white : MUSCLE_HALF)); c.fillRect(new Rect(x, barTop + barH * (1 - p), barW, barH * p)); }
    c.setTextAlignedCenter();
    c.setTextColor(new Color(g.sets ? white : dim)); c.drawTextInRect(String(Math.round(g.sets)), new Rect(i * colW, 0, colW, 10));
    c.setTextColor(new Color(silver)); c.drawTextInRect(g.label, new Rect(i * colW, height - 10, colW, 10));
  });
  return c;
}

function exerciseRow(parent, r, width) {
  const row = parent.addStack(); row.layoutVertically(); row.spacing = 1;
  const top = row.addStack(); top.layoutHorizontally(); top.centerAlignContent();
  const name = text(top, r.name, 11, white, true); name.minimumScaleFactor = 0.75;
  top.addSpacer();
  image(top, sparkline(r.points, 30, 11), 30, 11);
  const line = row.addStack(); line.layoutHorizontally();
  text(line, r.target + '  ·  ' + r.last, 9, silver);
  line.addSpacer();
  if (r.delta) text(line, r.delta, 9, r.delta.startsWith('▲') ? white : silver, true);
  row.size = new Size(width, 0);
}

function renderLarge(m, meta) {
  const w = new ListWidget(); w.backgroundColor = new Color(bg); w.setPadding(13, 14, 12, 14); w.url = m.url;
  header(w, '05 / TRAINING', DOW[parseDay(m.today).getDay()] + ' · ' + m.week.sessions + ' / ' + m.week.goal + ' WK');
  w.addSpacer(4);
  text(w, m.status, 9, m.mode === 'active' || m.mode === 'done' ? white : silver, true);
  const t = text(w, m.title, 24, m.mode === 'rest' || m.mode === 'noplan' ? silver : white, true); t.minimumScaleFactor = 0.6;
  text(w, m.subtitle, 10, silver);
  w.addSpacer(8);

  const body = w.addStack(); body.layoutHorizontally(); body.topAlignContent();
  image(body, bodyMap(m.regions, 108, 124), 108, 124);
  body.addSpacer(10);
  const list = body.addStack(); list.layoutVertically(); list.spacing = 6;
  const shown = m.rows.slice(0, m.rows.length > 6 ? 5 : 6);
  for (const r of shown) exerciseRow(list, r, 192);
  if (m.rows.length > shown.length) text(list, '+' + (m.rows.length - shown.length) + ' more', 9, dim, true);
  if (!m.rows.length) text(list, m.mode === 'noplan' ? 'Profile → Weekly plan' : 'No exercises', 11, silver);

  w.addSpacer();
  header(w, 'WEEKLY SETS / MUSCLE', meta.offline ? 'OFFLINE · ' + clock(meta.updated) : 'SYNC ' + clock(meta.updated));
  w.addSpacer(4);
  image(w, coverageBars(m.week.coverage, 310, 36), 310, 36);
  return w;
}

function renderMedium(m, meta) {
  const w = new ListWidget(); w.backgroundColor = new Color(bg); w.setPadding(12, 14, 12, 14); w.url = m.url;
  header(w, '05 / TRAINING', m.week.sessions + ' / ' + m.week.goal + ' WK');
  const top = w.addStack(); top.layoutHorizontally(); top.bottomAlignContent();
  text(top, m.title, 19, m.mode === 'rest' || m.mode === 'noplan' ? silver : white, true);
  top.addSpacer(6); text(top, m.status, 8, silver, true);
  w.addSpacer(4);
  for (const r of m.rows.slice(0, 3)) {
    const line = w.addStack(); line.layoutHorizontally();
    text(line, r.name, 10, white, true); line.addSpacer(6); text(line, r.last, 10, silver); if (r.delta) { line.addSpacer(4); text(line, r.delta, 9, white, true); }
  }
  if (!m.rows.length) text(w, m.subtitle, 10, silver);
  w.addSpacer();
  if (meta.offline) text(w, 'OFFLINE · CACHED ' + clock(meta.updated), 8, dim, true);
  return w;
}

function renderSmall(m) {
  const w = new ListWidget(); w.backgroundColor = new Color(bg); w.setPadding(12, 12, 12, 12); w.url = m.url;
  text(w, '05 / TRAINING', 9, silver, true); w.addSpacer();
  text(w, m.title, 18, m.mode === 'rest' || m.mode === 'noplan' ? silver : white, true);
  text(w, m.mode === 'rest' || m.mode === 'noplan' ? m.status : m.rows.length + ' exercises', 10, silver);
  w.addSpacer(4);
  text(w, m.week.sessions + ' / ' + m.week.goal + ' this week', 10, white, true);
  return w;
}

function messageWidget(title, detail) {
  const w = new ListWidget(); w.backgroundColor = new Color(bg); w.setPadding(13, 14, 13, 14);
  text(w, '05 / TRAINING', 10, silver, true); w.addSpacer();
  text(w, title, 17, white, true); const d = text(w, detail, 11, silver); d.lineLimit = 3;
  w.addSpacer();
  return w;
}

// ---------------------------------------------------------------------------------------------
// Supabase (Auth + PostgREST over HTTPS; reads only)

class AuthError extends Error {}

function savedConfig() { return Keychain.contains(KC.config) ? JSON.parse(Keychain.get(KC.config)) : null; }

async function http(url, { method = 'GET', headers = {}, body } = {}) {
  const req = new Request(url);
  req.method = method; req.timeoutInterval = 12; req.headers = headers;
  if (body !== undefined) req.body = JSON.stringify(body);
  const raw = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  let json = null; try { json = raw ? JSON.parse(raw) : null; } catch (e) { /* not JSON */ }
  return { status, json };
}

async function token(cfg, grant, body) {
  const r = await http(cfg.url + '/auth/v1/token?grant_type=' + grant, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body });
  if (r.status !== 200 || !r.json || !r.json.access_token) {
    const why = (r.json && (r.json.error_description || r.json.msg || r.json.message)) || 'HTTP ' + r.status;
    if (r.status >= 400 && r.status < 500) throw new AuthError(why);
    throw new Error(why);
  }
  const s = { access_token: r.json.access_token, refresh_token: r.json.refresh_token, expires_at: r.json.expires_at || Math.floor(Date.now() / 1000) + (r.json.expires_in || 3600) };
  Keychain.set(KC.session, JSON.stringify(s));
  return s;
}

/** A valid access token: cached, else refreshed, else a fresh sign-in if the password is remembered. */
async function session(cfg, forceRefresh = false) {
  let s = Keychain.contains(KC.session) ? JSON.parse(Keychain.get(KC.session)) : null;
  if (s && !forceRefresh && s.expires_at * 1000 > Date.now() + 60 * 1000) return s;
  if (s && s.refresh_token) {
    try { return await token(cfg, 'refresh_token', { refresh_token: s.refresh_token }); } catch (e) { if (!(e instanceof AuthError)) throw e; }
  }
  if (Keychain.contains(KC.password)) return token(cfg, 'password', { email: cfg.email, password: Keychain.get(KC.password) });
  throw new AuthError('Session expired. Run the script and choose Connect.');
}

/** `auth` is shared by parallel queries so they reuse one session and at most one refresh. */
async function rest(cfg, auth, query) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const s = await auth.session;
    const r = await http(cfg.url + '/rest/v1/sync_record?' + query, { headers: { apikey: cfg.key, Authorization: 'Bearer ' + s.access_token, Accept: 'application/json' } });
    if (r.status === 200 && Array.isArray(r.json)) return r.json;
    if (r.status === 401 && attempt === 0) {
      if (!auth.refreshed) { auth.refreshed = true; auth.session = session(cfg, true); }
      continue;
    }
    throw new Error((r.json && (r.json.message || r.json.hint)) || 'HTTP ' + r.status);
  }
}

async function fetchRecords(cfg, today) {
  const since = addDays(today, -HISTORY_DAYS);
  const auth = { session: session(cfg), refreshed: false };
  const [meta, workouts] = await Promise.all([
    rest(cfg, auth, 'select=aggregate_type,aggregate_id,payload&deleted=is.false&aggregate_type=in.(routine,settings,exercise)'),
    rest(cfg, auth, 'select=aggregate_id,payload&deleted=is.false&aggregate_type=eq.workout&' + encodeURIComponent('payload->>workoutDate') + '=gte.' + since + '&limit=1000'),
  ]);
  const raw = { settings: null, routines: {}, exercises: {}, workouts: workouts.map((r) => ({ id: r.aggregate_id, payload: r.payload })) };
  for (const r of meta) {
    if (r.aggregate_type === 'settings') raw.settings = r.payload;
    else if (r.aggregate_type === 'routine' && !r.payload.deleted) raw.routines[r.aggregate_id] = r.payload;
    else if (r.aggregate_type === 'exercise' && !r.payload.archived) raw.exercises[r.aggregate_id] = r.payload;
  }
  return raw;
}

// ---------------------------------------------------------------------------------------------
// Local caches (Scriptable's Documents folder, next to Project 2027's own files)

const fm = FileManager.local();
const docPath = (name) => fm.joinPath(fm.documentsDirectory(), name);
const readJSON = (name, fallback) => { try { const p = docPath(name); return fm.fileExists(p) ? JSON.parse(fm.readString(p)) : fallback; } catch (e) { return fallback; } };
const writeJSON = (name, v) => fm.writeString(docPath(name), JSON.stringify(v));

async function catalog(force = false) {
  const c = readJSON('project2027-gym-catalog.json', null);
  if (c && !force && Date.now() - c.updated < CATALOG_TTL) return c.byId;
  try {
    const r = await http(CATALOG_URL);
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.exercises)) throw new Error('Catalog HTTP ' + r.status);
    const byId = {};
    for (const e of r.json.exercises) byId[e.id] = { n: e.name, t: (e.loggingType || 'w')[0], p: e.primaryMuscles, s: e.secondaryMuscles };
    writeJSON('project2027-gym-catalog.json', { updated: Date.now(), revision: r.json.revision, byId });
    return byId;
  } catch (e) {
    return c ? c.byId : {};
  }
}

async function load(force = false) {
  const cfg = savedConfig();
  if (!cfg) return { error: ['Not connected', 'Run Project2027Training in Scriptable and choose Connect.'] };
  const today = day();
  const cache = readJSON('project2027-gym-cache.json', null);
  const cat = await catalog();
  let raw = cache && cache.raw, updated = cache ? cache.updated : 0, offline = false, problem = null;
  if (force || !cache || Date.now() - cache.updated > DATA_TTL) {
    try { raw = await fetchRecords(cfg, today); updated = Date.now(); writeJSON('project2027-gym-cache.json', { updated, raw }); }
    catch (e) { offline = true; problem = e; }
  }
  if (!raw) return { error: problem instanceof AuthError ? ['Sign in again', String(problem.message)] : ['Gym data unavailable', problem ? String(problem.message || problem) : 'No cached data yet.'] };
  // Read-only link to Project 2027's weekly workout target, when that script has saved data.
  const p27 = readJSON('project2027-data.json', null);
  const weeklyGoal = p27 && p27.goals && Number(p27.goals.workouts) > 0 ? Number(p27.goals.workouts) : 4;
  return { model: buildModel(raw, cat, today, { weeklyGoal }), meta: { updated, offline, problem } };
}

function render(result, family) {
  if (result.error) return messageWidget(result.error[0], result.error[1]);
  const w = family === 'small' ? renderSmall(result.model) : family === 'medium' ? renderMedium(result.model, result.meta) : renderLarge(result.model, result.meta);
  w.refreshAfterDate = new Date(Date.now() + DATA_TTL);
  return w;
}

// ---------------------------------------------------------------------------------------------
// In-app menu

async function message(title, body) { const a = new Alert(); a.title = title; a.message = body; a.addAction('OK'); await a.presentAlert(); }
async function choose(title, items, msg) { const a = new Alert(); a.title = title; if (msg) a.message = msg; items.forEach((x) => a.addAction(x)); a.addCancelAction('Cancel'); return a.presentSheet(); }

async function connect() {
  const old = savedConfig() || {};
  const a = new Alert();
  a.title = 'Connect gym account';
  a.message = 'Use the same project URL, publishable key and account as the Fitness & Workout Log app. Never use a secret or service-role key.';
  a.addTextField('https://<project-ref>.supabase.co', old.url || '');
  a.addTextField('Publishable key (sb_publishable_…)', old.key || '');
  a.addTextField('Email', old.email || '');
  a.addSecureTextField('Password', '');
  a.addAction('Sign in'); a.addCancelAction('Cancel');
  if ((await a.presentAlert()) !== 0) return;
  const url = a.textFieldValue(0).trim().replace(/\/+$/, ''), key = a.textFieldValue(1).trim(), email = a.textFieldValue(2).trim(), password = a.textFieldValue(3);
  if (!/^https:\/\/[^/?#\s]+$/.test(url)) throw new Error('Expected an https project URL with no path.');
  if (/^sb_secret_/.test(key) || /service_role/.test(atobSafe(key.split('.')[1] || ''))) throw new Error('That is a secret key. Use the publishable (anon) key instead.');
  if (!key || !email || !password) throw new Error('Fill in the key, email and password.');
  const cfg = { url, key, email };
  await token(cfg, 'password', { email, password });
  Keychain.set(KC.config, JSON.stringify(cfg));
  const keep = await choose('Remember password?', ['Remember in Keychain', 'Don’t remember'],
    'Remembering lets the widget sign in again by itself if its session is ever revoked. It is stored only in this iPhone’s Keychain.');
  if (keep === 0) Keychain.set(KC.password, password); else if (Keychain.contains(KC.password)) Keychain.remove(KC.password);
  const r = await load(true);
  await message('Connected', r.error ? r.error.join('\n') : (r.model.rows.length + ' exercises today · ' + r.model.week.sessions + ' sessions this week'));
}

function atobSafe(s) { try { return Data.fromBase64String(s.replace(/-/g, '+').replace(/_/g, '/')).toRawString() || ''; } catch (e) { return ''; } }

async function disconnect() {
  for (const k of Object.values(KC)) if (Keychain.contains(k)) Keychain.remove(k);
  for (const f of ['project2027-gym-cache.json', 'project2027-gym-catalog.json']) if (fm.fileExists(docPath(f))) fm.remove(docPath(f));
  await message('Disconnected', 'Keychain entries and cached gym data removed.');
}

async function main() {
  if (config.runsInWidget) {
    Script.setWidget(render(await load(), config.widgetFamily));
    return;
  }
  const i = await choose('PROJECT 2027 / TRAINING v' + VERSION, ['Preview large', 'Preview medium', 'Preview small', 'Refresh now', 'Open today’s workout', 'Connect gym account', 'Disconnect']);
  if (i >= 0 && i <= 2) { const w = render(await load(), ['large', 'medium', 'small'][i]); await [w.presentLarge, w.presentMedium, w.presentSmall][i].call(w); }
  if (i === 3) { const r = await load(true); await message('Refresh', r.error ? r.error.join('\n') : r.meta.offline ? 'Offline: ' + String(r.meta.problem && r.meta.problem.message) : 'Synced ' + clock(r.meta.updated)); }
  if (i === 4) Safari.open(APP_TODAY);
  if (i === 5) await connect();
  if (i === 6) await disconnect();
}

if (typeof module !== 'undefined' && module.exports && globalThis.__P27_TEST__) {
  module.exports = { buildModel, render, regionsFor, sessionMetric, sessionText, deltaText, expoWeekday };
} else {
  try { await main(); } catch (e) {
    console.log(String(e));
    if (config.runsInWidget) Script.setWidget(messageWidget('Training widget error', String(e.message || e)));
    else await message('Training widget error', String(e.message || e));
  }
  Script.complete();
}
