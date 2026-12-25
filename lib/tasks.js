// Tasks: due dates, projects and repeats, typed in plain words.
//   "Call mom tomorrow #home"   → due tomorrow, project "home"
//   "Pay rent every month"      → repeats monthly, first due today
//   "Report fri #work"          → due this Friday
// Dates are only read from the END of what you type, so a task like
// "Watch Friday Night Lights" keeps its name. Everything here is pure (no
// Chrome calls), so it's easy to test.

// A task: {id, text, done, created, due?: 'YYYY-MM-DD', project?: string,
//          repeat?: 'daily'|'weekdays'|'weekly'|'monthly', completedAt?: ms}

export const dayKey = (d) => d.toLocaleDateString('en-CA'); // local date, YYYY-MM-DD
export const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
const daysBetween = (a, b) => Math.round((fromKey(dayKey(b)) - fromKey(dayKey(a))) / 864e5); // b − a, in calendar days

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const SHORT_DAYS = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY_WORD = `(${WEEKDAYS.join('|')}|${Object.keys(SHORT_DAYS).join('|')})`;
const MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

const weekdayIndex = (w) => { const i = WEEKDAYS.indexOf(w); return i >= 0 ? i : SHORT_DAYS[w]; };
// The next time it's that weekday: today counts.
const nextWeekday = (now, i) => addDays(now, (i - now.getDay() + 7) % 7);

// Date phrases, tried against the end of the text. Each returns a Date.
const DATE_PHRASES = [
  [/^(today|tonight)$/, (m, now) => now],
  [/^(tomorrow|tmrw|tmr)$/, (m, now) => addDays(now, 1)],
  [/^next week$/, (m, now) => addDays(now, ((8 - now.getDay()) % 7) || 7)], // next Monday
  // "next tue": that day in next week (weeks start on Monday)
  [new RegExp(`^next ${DAY_WORD}$`), (m, now) => addDays(addDays(now, ((8 - now.getDay()) % 7) || 7), (weekdayIndex(m[1]) + 6) % 7)],
  [new RegExp(`^(?:on |this )?${DAY_WORD}$`), (m, now) => nextWeekday(now, weekdayIndex(m[1]))],
  [/^in (\d{1,3}) (day|days|week|weeks)$/, (m, now) => addDays(now, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1))],
  [new RegExp(`^(?:on )?${MONTH_WORD} (\\d{1,2})(?:st|nd|rd|th)?$`), (m, now) => monthDay(now, m[1], Number(m[2]))],
  [new RegExp(`^(?:on )?(\\d{1,2})(?:st|nd|rd|th)? ${MONTH_WORD}$`), (m, now) => monthDay(now, m[2], Number(m[1]))],
];

// "dec 31": this year, or next year if it has passed.
function monthDay(now, monthWord, day) {
  const month = MONTHS.indexOf(monthWord.slice(0, 3));
  const d = new Date(now.getFullYear(), month, day);
  if (d.getMonth() !== month) return null; // e.g. feb 30
  return daysBetween(now, d) < 0 ? new Date(now.getFullYear() + 1, month, day) : d;
}

const REPEATS = [
  [/^(every day|daily)$/, () => ({ repeat: 'daily' })],
  [/^(every weekday|weekdays)$/, () => ({ repeat: 'weekdays' })],
  [/^(every week|weekly)$/, () => ({ repeat: 'weekly' })],
  [/^(every month|monthly)$/, () => ({ repeat: 'monthly' })],
  [new RegExp(`^every ${DAY_WORD}$`), (m, now) => ({ repeat: 'weekly', due: nextWeekday(now, weekdayIndex(m[1])) })],
];

// Tries each pattern against the last 1–4 words of `text`.
function takeFromEnd(text, patterns, now) {
  const words = text.split(/\s+/);
  for (let n = Math.min(4, words.length - 1); n >= 1; n--) {
    const tail = words.slice(-n).join(' ').toLowerCase();
    for (const [re, fn] of patterns) {
      const m = re.exec(tail);
      if (!m) continue;
      const value = fn(m, now);
      if (value) return { value, rest: words.slice(0, -n).join(' ') };
    }
  }
  return null;
}

export function parseTask(input, now = new Date()) {
  let text = (input || '').trim().replace(/\s+/g, ' ');
  let project = null;
  text = text.replace(/(^|\s)#([\p{L}\p{N}_-]+)/gu, (all, sp, name) => { project ??= name.toLowerCase(); return sp; }).trim().replace(/\s+/g, ' ');
  if (!text && project) { text = `#${project}`; project = null; } // just a tag: keep it as the text
  let repeat = null;
  let due = null;
  const r = takeFromEnd(text, REPEATS, now);
  if (r) { repeat = r.value.repeat; due = r.value.due || null; text = r.rest; }
  const d = takeFromEnd(text, DATE_PHRASES, now);
  if (d) { due = d.value; text = d.rest; }
  if (repeat && !due) due = repeat === 'weekdays' && [0, 6].includes(now.getDay()) ? nextWeekday(now, 1) : now;
  text = text.replace(/\s+(on|by|due)$/i, ''); // "pay rent by" ← "pay rent by friday"
  return { text, due: due ? dayKey(due) : null, project, repeat };
}

// ---------- Repeats ----------

function step(date, repeat, anchorDay) {
  if (repeat === 'daily') return addDays(date, 1);
  if (repeat === 'weekly') return addDays(date, 7);
  if (repeat === 'weekdays') { let d = addDays(date, 1); while ([0, 6].includes(d.getDay())) d = addDays(d, 1); return d; }
  if (repeat === 'monthly') {
    const y = date.getFullYear(), m = date.getMonth() + 1;
    const last = new Date(y, m + 1, 0).getDate(); // keeps "the 31st" as the last day in short months
    return new Date(y, m, Math.min(anchorDay, last));
  }
  return null;
}

// When a repeating task comes back after you tick it off: the next date
// after its due date that's later than today.
export function nextDue(task, now = new Date()) {
  if (!task.repeat) return null;
  const start = task.due ? fromKey(task.due) : now;
  const anchor = start.getDate();
  let next = step(start, task.repeat, anchor);
  while (daysBetween(now, next) <= 0) next = step(next, task.repeat, anchor);
  return dayKey(next);
}

// ---------- Showing dates ----------

export function fmtDue(key, now = new Date()) {
  const d = fromKey(key);
  const days = daysBetween(now, d);
  const short = (opts) => d.toLocaleDateString(undefined, opts);
  if (days === 0) return { label: 'Today', state: 'today' };
  if (days === 1) return { label: 'Tomorrow', state: 'soon' };
  if (days === -1) return { label: 'Yesterday', state: 'overdue' };
  if (days > 1 && days < 7) return { label: short({ weekday: 'short' }), state: 'soon' };
  const sameYear = d.getFullYear() === now.getFullYear();
  return { label: short(sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' }), state: days < 0 ? 'overdue' : 'later' };
}

export const REPEAT_LABEL = { daily: 'Every day', weekdays: 'Every weekday', weekly: 'Every week', monthly: 'Every month' };

// What "Call mom tomorrow #home" will become, in words, for the hint under the box.
export function describe(parsed, now = new Date()) {
  const bits = [];
  if (parsed.due) { const { label } = fmtDue(parsed.due, now); bits.push(`Due ${/^(Today|Tomorrow|Yesterday)$/.test(label) ? label.toLowerCase() : label}`); }
  if (parsed.repeat) bits.push(REPEAT_LABEL[parsed.repeat].toLowerCase());
  if (parsed.project) bits.push(`#${parsed.project}`);
  return bits.join(' · ');
}

// ---------- Views ----------

// today: undated, due today and overdue (so a plain list looks as it always did)
// upcoming: due after today, soonest first
// all: everything, in your order
export function taskView(todos, view, project = null, now = new Date()) {
  const today = dayKey(now);
  let list = project ? todos.filter((t) => t.project === project) : todos;
  if (view === 'today') list = list.filter((t) => !t.due || t.due <= today);
  else if (view === 'upcoming') list = list.filter((t) => t.due && t.due > today).sort((a, b) => a.due.localeCompare(b.due));
  return list;
}

export const projectsOf = (todos) => [...new Set(todos.map((t) => t.project).filter(Boolean))].sort();
