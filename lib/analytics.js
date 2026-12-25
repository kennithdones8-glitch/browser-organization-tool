// Analytics: what your weeks look like, kept on this computer only.
//
// Raw time history (timeStats) is detailed but only kept for two weeks. So
// once a day is over, it's boiled down to a small summary in `dayLog`: total
// time, top sites, and how each daily limit went. Summaries, the focus log
// and the task count are kept for `historyDays` (90 by default).
//
//   dayLog:   {'2026-12-24': {total, sites: [[domain, ms], ...], goals: {domain: {limit, used}}}}
//   focusLog: [{id, start, end, plannedMin, completed}]
//   taskLog:  {'2026-12-24': 3}   (tasks ticked off that day)
import { usedOn, limitMs } from './goals.js';

const MIN = 60000;
export const TOP_SITES = 10;

// ---------- Dates as 'YYYY-MM-DD' in your time zone ----------
export const keyOf = (date) => new Date(date).toLocaleDateString('en-CA');
export function addDays(key, n) {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return keyOf(d);
}
export const daysUpTo = (endKey, n) => Array.from({ length: n }, (_, i) => addDays(endKey, i - n + 1));

// ---------- Boiling a day down ----------
export function daySummary(dayStats = {}, goals = [], extraForDay = {}) {
  const sites = Object.entries(dayStats).sort((a, b) => b[1] - a[1]);
  const out = { total: sites.reduce((s, [, ms]) => s + ms, 0), sites: sites.slice(0, TOP_SITES) };
  if (goals.length) {
    out.goals = {};
    for (const g of goals) out.goals[g.domain] = { limit: limitMs(g, extraForDay), used: usedOn(dayStats, g.domain) };
  }
  return out;
}

// Keeps only days within the last `keep` days (counting today).
export function pruneDays(obj, today, keep) {
  const oldest = addDays(today, -(keep - 1));
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) if (k >= oldest) out[k] = v;
  return out;
}

// Adds a summary for every finished day that doesn't have one yet.
// Days already summarized are never redone (limits may have changed since).
export function rollupDays(dayLog, timeStats, goals, goalExtra, today, keep) {
  const out = { ...dayLog };
  for (const [day, stats] of Object.entries(timeStats || {})) {
    if (day < today && !out[day]) out[day] = daySummary(stats, goals, goalExtra?.[day]);
  }
  return pruneDays(out, today, keep);
}

export const pruneFocus = (log, today, keep) => log.filter((f) => keyOf(f.start) >= addDays(today, -(keep - 1)));

// A finished focus session, for the log. "Completed" means it ran to the end.
export function focusEntry(focus, now) {
  if (!focus?.active || !focus.startedAt) return null;
  const plannedMin = focus.plannedMin || Math.round((focus.endsAt - focus.startedAt) / MIN);
  const end = Math.min(now, focus.endsAt);
  return { id: `f-${focus.startedAt}`, start: focus.startedAt, end, plannedMin, completed: now >= focus.endsAt - 5000 };
}

// ---------- The weekly review ----------
// data: {dayLog, timeStats, focusLog, taskLog, timeGoals, goalExtra}
// Returns everything the review cards show, for the 7 days ending `endKey`,
// compared with the 7 days before.
export function weekReview(data, endKey, today = keyOf(Date.now())) {
  const { dayLog = {}, timeStats = {}, focusLog = [], taskLog = {}, timeGoals = [], goalExtra = {} } = data;
  const summaryFor = (k) => {
    if (k === today) return timeStats[k] ? daySummary(timeStats[k], timeGoals, goalExtra[k]) : null;
    return dayLog[k] || (timeStats[k] ? daySummary(timeStats[k], timeGoals, goalExtra[k]) : null);
  };
  const focusByDay = {};
  for (const f of focusLog) {
    const k = keyOf(f.start);
    const d = (focusByDay[k] ??= { minutes: 0, sessions: 0, completed: 0 });
    d.minutes += Math.max(0, (f.end - f.start) / MIN);
    d.sessions += 1;
    d.completed += f.completed ? 1 : 0;
  }
  const dayInfo = (k) => {
    const s = summaryFor(k);
    const f = focusByDay[k] || { minutes: 0, sessions: 0, completed: 0 };
    return { key: k, total: s?.total || 0, tracked: !!s, sites: s?.sites || [], goals: s?.goals || {}, focus: f, tasks: taskLog[k] || 0 };
  };
  const days = daysUpTo(endKey, 7).filter((k) => k <= today).map(dayInfo);
  const prev = daysUpTo(addDays(endKey, -7), 7).map(dayInfo);
  const sum = (list, f) => list.reduce((s, d) => s + f(d), 0);
  const best = (list, f) => { const b = [...list].sort((a, z) => f(z) - f(a))[0]; return b && f(b) > 0 ? b.key : null; };

  const tracked = days.filter((d) => d.tracked);
  const time = {
    total: sum(days, (d) => d.total), prev: sum(prev, (d) => d.total), prevTracked: prev.filter((d) => d.tracked).length,
    average: tracked.length ? sum(tracked, (d) => d.total) / tracked.length : 0, busiest: best(days, (d) => d.total),
  };
  const focus = {
    minutes: Math.round(sum(days, (d) => d.focus.minutes)), prev: Math.round(sum(prev, (d) => d.focus.minutes)),
    sessions: sum(days, (d) => d.focus.sessions), completed: sum(days, (d) => d.focus.completed), best: best(days, (d) => d.focus.minutes),
  };
  const tasks = { done: sum(days, (d) => d.tasks), prev: sum(prev, (d) => d.tasks), best: best(days, (d) => d.tasks) };

  // Limits: on how many tracked days did you stay within each one?
  const limits = {};
  for (const d of days) {
    for (const [domain, g] of Object.entries(d.goals)) {
      const l = (limits[domain] ??= { domain, kept: 0, of: 0, over: 0 });
      if (d.key === today && g.used <= g.limit) continue; // today isn't over yet, unless you've already gone past
      l.of += 1;
      if (g.used <= g.limit) l.kept += 1; else l.over = Math.max(l.over, g.used - g.limit);
    }
  }

  // Top sites over the week, with last week for comparison. Older days only
  // keep their top sites, so smaller sites can be slightly undercounted.
  const tally = (list) => { const t = {}; for (const d of list) for (const [s, ms] of d.sites) t[s] = (t[s] || 0) + ms; return t; };
  const now = tally(days);
  const before = tally(prev);
  const sites = Object.entries(now).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([domain, ms]) => ({ domain, ms, prev: before[domain] || 0 }));

  return {
    start: daysUpTo(endKey, 7)[0], end: endKey, days, time, focus, tasks, sites,
    limits: Object.values(limits).filter((l) => l.of > 0),
    hasData: days.some((d) => d.tracked || d.focus.sessions || d.tasks),
  };
}

// "12% more than last week", or null when there isn't enough to compare.
export function change(now, before) {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  if (Math.abs(pct) < 3) return 'about the same as last week';
  return `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than last week`;
}
