// The daily briefing and task suggestions: the parts that don't need AI.
// The briefing is always built from your own data, as plain facts; AI (if you
// turn it on) only rewrites those facts as a short paragraph. Suggestions from
// AI are checked here before you ever see them.
import { dayKey, fmtDue } from './tasks.js';

const MIN = 60000;
const list = (items, max = 3) => {
  const names = items.slice(0, max).map((t) => `“${t}”`);
  const more = items.length - names.length;
  return more > 0 ? `${names.join(', ')} and ${more} more` : names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
};

// data: {todos, snoozed, goals: goalStatus() result, weather: {label, temp}, focusYesterdayMin, now}
// Returns [{kind, text}] in order of importance. Never empty.
export function briefingFacts({ todos = [], snoozed = [], goals = [], weather = null, focusYesterdayMin = 0, now = new Date() }) {
  const today = dayKey(now);
  const tomorrow = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const open = todos.filter((t) => !t.done);
  const overdue = open.filter((t) => t.due && t.due < today);
  const dueToday = open.filter((t) => t.due === today);
  const dueTomorrow = open.filter((t) => t.due === tomorrow);
  const undated = open.filter((t) => !t.due);
  const facts = [];
  if (overdue.length) facts.push({ kind: 'overdue', text: `${overdue.length === 1 ? 'One task is' : `${overdue.length} tasks are`} overdue: ${list(overdue.map((t) => t.text))}.` });
  if (dueToday.length) facts.push({ kind: 'today', text: `Due today: ${list(dueToday.map((t) => t.text))}.` });
  else if (!overdue.length && undated.length) facts.push({ kind: 'today', text: `Nothing is due today. ${undated.length === 1 ? 'One task has' : `${undated.length} tasks have`} no date, like ${list(undated.map((t) => t.text), 2)}.` });
  if (dueTomorrow.length) facts.push({ kind: 'tomorrow', text: `Tomorrow: ${list(dueTomorrow.map((t) => t.text), 2)}.` });
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const waking = snoozed.filter((s) => s.wakeAt < endOfDay);
  if (waking.length) facts.push({ kind: 'snoozed', text: `${waking.length === 1 ? 'A snoozed tab comes' : `${waking.length} snoozed tabs come`} back today: ${list(waking.map((s) => s.title || s.url), 2)}.` });
  for (const g of goals) {
    if (g.state === 'over') facts.push({ kind: 'limit', text: `You’ve used today’s ${Math.round(g.limit / MIN)} minutes on ${g.goal.domain}.` });
    else if (g.used > 0) facts.push({ kind: 'limit', text: `${Math.max(0, Math.round(g.left / MIN))} of ${Math.round(g.limit / MIN)} minutes left on ${g.goal.domain} today.` });
  }
  if (focusYesterdayMin >= 1) facts.push({ kind: 'focus', text: `You focused for ${Math.round(focusYesterdayMin)} minutes yesterday.` });
  if (weather?.label) facts.push({ kind: 'weather', text: `Weather: ${weather.label.toLowerCase()}${weather.temp ? `, ${weather.temp}` : ''}.` });
  if (!facts.length) facts.push({ kind: 'empty', text: 'Nothing on your list today. A clear day.' });
  return facts;
}

export const BRIEFING_SYSTEM = 'You write a short, warm morning briefing for one person from facts about their day. '
  + 'Use only the facts given; never invent tasks, times or numbers. Two to four sentences, plain text, no lists, no greeting line, no emojis. '
  + 'Mention overdue and due-today tasks first. Address the person as "you".';
export const briefingPrompt = (facts, now = new Date()) =>
  `Today is ${now.toLocaleDateString('en', { weekday: 'long', month: 'long', day: 'numeric' })}. Facts:\n${facts.map((f) => `- ${f.text}`).join('\n')}`;

// ---------- Task suggestions ----------

export const TASKS_SYSTEM = 'You help organize a to-do list. For each task you are given, suggest a short project name it belongs to, '
  + 'reusing an existing project when one fits, and a due date only when the task text clearly implies one. '
  + 'Project names are one or two lowercase words joined by a hyphen. Use null when unsure. Never rewrite task text.';

export const TASKS_SCHEMA = {
  type: 'object',
  properties: {
    suggestions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          project: { type: ['string', 'null'] },
          due: { type: ['string', 'null'], description: 'YYYY-MM-DD' },
        },
        required: ['id', 'project', 'due'],
      },
    },
  },
  required: ['suggestions'],
};

// The tasks worth asking about: open ones missing a project or a date.
export const tasksToOrganize = (todos) => todos.filter((t) => !t.done && (!t.project || !t.due)).slice(0, 25);

export function tasksPrompt(todos, now = new Date()) {
  const projects = [...new Set(todos.map((t) => t.project).filter(Boolean))];
  return `Today is ${dayKey(now)} (${now.toLocaleDateString('en', { weekday: 'long' })}). Existing projects: ${projects.length ? projects.join(', ') : 'none yet'}.\n`
    + `Tasks (JSON): ${JSON.stringify(tasksToOrganize(todos).map((t) => ({ id: t.id, text: t.text, project: t.project || null, due: t.due || null })))}`;
}

// Keeps only sensible suggestions: real task ids, fields the task doesn't
// already have, tidy project names, real dates from today up to two years out.
export function checkSuggestions(raw, todos, now = new Date()) {
  const byId = new Map(todos.map((t) => [t.id, t]));
  const today = dayKey(now);
  const latest = dayKey(new Date(now.getFullYear() + 2, now.getMonth(), now.getDate()));
  const out = [];
  for (const s of Array.isArray(raw?.suggestions) ? raw.suggestions : []) {
    const t = byId.get(s?.id);
    if (!t || t.done) continue;
    const change = {};
    if (!t.project && typeof s.project === 'string') {
      const p = s.project.toLowerCase().trim().replace(/^#/, '').replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '');
      if (p && p.length <= 24) change.project = p;
    }
    if (!t.due && typeof s.due === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.due) && s.due >= today && s.due <= latest) {
      const d = new Date(`${s.due}T12:00`);
      if (!Number.isNaN(d.getTime()) && dayKey(d) === s.due) change.due = s.due;
    }
    if (Object.keys(change).length && !out.some((o) => o.id === t.id)) out.push({ id: t.id, text: t.text, ...change, label: [change.due && fmtDue(change.due, now).label, change.project && `#${change.project}`].filter(Boolean).join(' · ') });
  }
  return out;
}

export const WEEK_SYSTEM = 'You write a two or three sentence reflection on someone’s week in their browser, from numbers you are given. '
  + 'Be encouraging and specific, use only the numbers given, no lists, no emojis, address them as "you".';
