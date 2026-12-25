// Commands you can type into the dashboard's search box ("focus 25",
// "add Call mom tomorrow", "limit reddit.com 15", "help"). This file only
// works out what you meant; the dashboard carries it out. Pure, so it's tested.
import { parseTask, describe } from './tasks.js';
import { normalizeSite } from './store.js';

const SCENES = { dawn: 'dawn', sunrise: 'dawn', day: 'day', daytime: 'day', sunset: 'sunset', night: 'night', auto: 'auto' };

// Each command: words to recognize it while you're still typing, an example
// for "help", and match(q, ctx) → {title, hint, args} or null.
export const COMMANDS = [
  {
    id: 'add', words: ['add', 'todo', 'task'], example: 'add Call mom tomorrow #home',
    match(q, ctx) {
      const m = /^(?:add|todo|task)\s+(.+)$/.exec(q.raw);
      if (!m) return null;
      const task = parseTask(m[1], ctx.now);
      if (!task.text) return null;
      return { title: `Add task “${task.text}”`, hint: describe(task, ctx.now), args: task };
    },
  },
  {
    id: 'focus', words: ['focus', 'start focus'], example: 'focus 50',
    match(q, ctx) {
      const m = /^(?:start\s+)?focus(?:\s+(?:for\s+)?(\d{1,3})\s*(?:m|min|mins|minutes)?)?$/.exec(q.lower);
      if (!m) return null;
      const minutes = Math.min(600, Math.max(1, Number(m[1] || 25)));
      return { title: ctx.focusActive ? `Restart focus: ${minutes} minutes` : `Start a ${minutes}-minute focus session`, hint: 'Blocks your distracting sites until it ends', args: { minutes } };
    },
  },
  {
    id: 'stopFocus', words: ['stop focus', 'end focus'], example: 'stop focus',
    match(q, ctx) { return ctx.focusActive && /^(stop|end)(\s+focus)?$/.test(q.lower) ? { title: 'End the focus session', args: {} } : null; },
  },
  {
    id: 'save', words: ['save window'], example: 'save window Trip planning',
    match(q) {
      const m = /^save(?:\s+(?:this\s+)?window)?(?:\s+(?:as\s+)?(.+))?$/.exec(q.raw);
      if (!m || (/^save\s+\S/i.test(q.raw) && !/^save\s+(this\s+)?window/i.test(q.raw))) return null;
      return { title: m[1] ? `Save this window as “${m[1]}”` : 'Save this window', hint: 'Keeps its tabs to reopen later', args: { name: m[1] || '' } };
    },
  },
  { id: 'dups', words: ['close duplicates', 'duplicates'], example: 'close duplicates', match: (q) => (/^(close\s+)?dup(e|es|licate|licates)?s?$/.test(q.lower) ? { title: 'Close duplicate tabs', args: {} } : null) },
  { id: 'group', words: ['group tabs'], example: 'group tabs', match: (q) => (/^group(\s+(my\s+)?tabs)?(\s+by\s+site)?$/.test(q.lower) ? { title: 'Group this window’s tabs by site', args: {} } : null) },
  {
    id: 'zen', words: ['hide panels', 'show panels', 'zen'], example: 'zen',
    match: (q, ctx) => (/^(zen|(hide|show)( panels)?)$/.test(q.lower) ? { title: ctx.zen ? 'Show the panels' : 'Hide the panels and enjoy the view', args: {} } : null),
  },
  {
    id: 'scene', words: ['scene night', 'night', 'sunset', 'daytime', 'sunrise'], example: 'scene sunset',
    match(q) {
      const m = /^(?:scene\s+)?(dawn|sunrise|day|daytime|sunset|night|auto)$/.exec(q.lower);
      if (!m) return null;
      const mode = SCENES[m[1]];
      return { title: mode === 'auto' ? 'Scene: follow the time of day' : `Scene: ${{ dawn: 'sunrise', day: 'daytime', sunset: 'sunset', night: 'night' }[mode]}`, args: { mode } };
    },
  },
  {
    id: 'limit', words: ['limit'], example: 'limit youtube.com 30',
    match(q) {
      const m = /^limit\s+(\S+)(?:\s+(?:to\s+)?(\d{1,3})\s*(m|min|mins|minutes|h|hr|hrs|hour|hours)?)?(\s+(?:and\s+)?block)?$/.exec(q.lower);
      if (!m) return null;
      const domain = normalizeSite(m[1]);
      if (!domain || !domain.includes('.')) return null;
      const minutes = Math.min(720, Number(m[2] || 60) * (/^h/.test(m[3] || '') ? 60 : 1));
      return { title: `Limit ${domain} to ${minutes < 60 || minutes % 60 ? `${minutes} min` : `${minutes / 60} h`} a day${m[4] ? ', then block it' : ''}`, hint: 'Add “block” to block it when time’s up', args: { domain, minutes, block: !!m[4] } };
    },
  },
  {
    id: 'note', words: ['note'], example: 'note Buy stamps',
    match(q) { const m = /^note\s+(.+)$/.exec(q.raw); return m ? { title: `Add to notes: “${m[1]}”`, args: { text: m[1] } } : null; },
  },
  {
    id: 'open', words: ['open'], example: 'open Trip planning',
    match(q, ctx) {
      const m = /^(?:open|restore)\s+(.+)$/.exec(q.lower);
      if (!m) return null;
      const s = (ctx.sessions || []).find((x) => x.name.toLowerCase().includes(m[1]));
      return s ? { title: `Open saved window “${s.name}”`, hint: `${s.tabs.length} tabs, in a new window`, args: { id: s.id } } : null;
    },
  },
  { id: 'brief', words: ['today', 'briefing'], example: 'today', match: (q) => (/^(today|brief(ing)?|today'?s briefing|my day)$/.test(q.lower) ? { title: 'Today’s briefing', args: {} } : null) },
  { id: 'ai', words: ['ai', 'smart features'], example: 'ai', match: (q) => (/^(ai|smart( features)?|ai settings)$/.test(q.lower) ? { title: 'Smart features (optional AI)', args: {} } : null) },
  { id: 'sync', words: ['sync'], example: 'sync', match: (q) => (/^(sync( now)?|sync settings)$/.test(q.lower) ? { title: 'Sync between computers', args: {} } : null) },
  { id: 'customize', words: ['customize', 'layout', 'colors'], example: 'customize', match: (q) => (/^(customi[sz]e|edit layout|layout|colou?rs|theme)$/.test(q.lower) ? { title: 'Customize layout and colors', args: {} } : null) },
  { id: 'review', words: ['review', 'weekly review', 'stats'], example: 'review', match: (q) => (/^((my\s+)?week(ly)?(\s+review)?|review|stats)$/.test(q.lower) ? { title: 'Open your weekly review', args: {} } : null) },
  { id: 'backup', words: ['back up', 'backup', 'export'], example: 'back up', match: (q) => (/^(back\s*up|export)(\s+(my\s+)?data)?$/.test(q.lower) ? { title: 'Back up everything to a file', args: {} } : null) },
];

const HELP = /^(help|\?|commands)$/;

// Commands for what's typed so far: full matches, then ones you seem to be starting.
export function matchCommands(input, ctx = {}) {
  const raw = (input || '').trim().replace(/\s+/g, ' ');
  if (!raw) return [];
  const q = { raw, lower: raw.toLowerCase() };
  ctx = { now: new Date(), ...ctx };
  if (HELP.test(q.lower)) return COMMANDS.map((c) => ({ id: 'help', title: c.example, hint: 'Try it', args: { fill: c.example } }));
  const out = [];
  for (const c of COMMANDS) {
    const hit = c.match(q, ctx);
    if (hit) { out.push({ id: c.id, ...hit }); continue; }
    // Starting to type a command word ("foc", "lim"): offer the example.
    if (q.lower.length >= 3 && c.words.some((w) => w.startsWith(q.lower) && w !== q.lower)) {
      const ex = c.match({ raw: c.example, lower: c.example.toLowerCase() }, { ...ctx, sessions: [{ id: '', name: 'Trip planning', tabs: [] }] });
      if (ex) out.push({ id: 'help', title: c.example, hint: 'Command · press Enter to try it', args: { fill: c.example } });
    }
  }
  return out.slice(0, 5);
}
