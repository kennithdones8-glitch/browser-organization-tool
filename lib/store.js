// Shared helpers used by every part of the extension.
// All data lives in chrome.storage.local (on this computer only).

// Starter quick links. Add, remove and reorder your own from the dashboard.
export const DEFAULT_LINKS = [
  { id: 'd-youtube', title: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'd-gmail', title: 'Gmail', url: 'https://mail.google.com/' },
  { id: 'd-google', title: 'Google', url: 'https://www.google.com/' },
  { id: 'd-maps', title: 'Maps', url: 'https://maps.google.com/' },
  { id: 'd-drive', title: 'Drive', url: 'https://drive.google.com/' },
  { id: 'd-calendar', title: 'Calendar', url: 'https://calendar.google.com/' },
];

export const DEFAULTS = {
  quickLinks: DEFAULT_LINKS, // [{id, title, url}]
  todos: [],           // [{id, text, done, created, due?, project?, repeat?, completedAt?}] (see lib/tasks.js)
  todoView: 'today',   // the To-do panel shows 'today' | 'upcoming' | 'all'
  todoProject: null,   // show only this #project, or null for all
  notes: '',           // 1.1 and earlier: one notes box. Kept in step with the first note (see lib/migrate.js)
  notesV2: [],         // [{id, title, body, tags, pinned, created, updated}] (see lib/notes.js)
  noteCurrent: null,   // the note open in the Notes panel
  sessions: [],        // [{id, name, created, tabs: [{url, title}]}]
  readLater: [],       // [{id, url, title, note, added, tags?: [], readAt?: ms}] (readAt = archived)
  readView: 'unread',  // the Read later panel shows 'unread' or 'archive'
  readTag: null,       // show only pages with this tag
  snoozed: [],         // [{id, url, title, wakeAt, created}], soonest first
  blockedSites: ['youtube.com', 'reddit.com', 'x.com', 'facebook.com', 'instagram.com', 'tiktok.com'],
  focus: { active: false, endsAt: 0, startedAt: 0 },
  openOnStartup: true, // show the dashboard every time Chrome opens
  zen: false,          // panels hidden so you can enjoy the view
  scenePlace: 'lake',  // 'lake' | 'coast'
  sceneSeason: 'auto', // 'auto' follows the date (flipped south of the equator), or 'spring' | 'summer' | 'autumn' | 'winter'
  sceneMode: 'auto',   // 'auto' follows the time of day, or pin 'dawn' | 'day' | 'sunset' | 'night'
  layout: null,        // null = the standard three columns; see lib/layout.js
  theme: { accent: 'amber', glass: 'normal' }, // accent color and how see-through the panels are
  weatherSettings: { enabled: true, place: null, units: null }, // place: {name, region, lat, lon}; units 'C' | 'F' (null = your region's usual)
  weather: null,       // latest reading, refreshed every 30 min (see lib/weather.js)
  timeGoals: [],       // daily limits: [{id, domain, minutes, block}]
  goalAlerts: { day: '', sent: {} }, // which limit notifications went out today
  goalExtra: {},       // {'2026-12-24': {'youtube.com': ms}}: "10 more minutes" granted today
  googleIcons: false,  // fetch icons Chrome doesn't have from Google (it then sees those sites' addresses)
  timeView: 'today',   // the Time panel shows 'today' or 'week'
  dayLog: {},          // a small summary of each finished day (see lib/analytics.js)
  focusLog: [],        // [{id, start, end, plannedMin, completed}]
  taskLog: {},         // {'2026-12-24': 3}: tasks ticked off each day
  aiSettings: { mode: 'off' }, // 'off' | 'local' (Chrome's built-in model, on this computer); see lib/ai.js
  historyDays: 90,     // how long summaries, the focus log and task counts are kept
  channelLast: null,   // the video studio's last summary: {data, at, open} (see lib/channel.js)
  timeStats: {},       // {'2026-12-24': {'github.com': ms, ...}}
};

// What kind of value each key holds. A stored value of the wrong kind (from a
// bug, or a hand-edited backup) would crash the panel that draws it, so get()
// sets it aside under "quarantine:<key>" and hands back the default instead.
const kindOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
export function isValid(key, value) {
  if (!(key in DEFAULTS)) return true;
  const want = kindOf(DEFAULTS[key]);
  if (want === 'null') return true; // "nothing yet" defaults (weather, todoProject) can hold any kind
  return kindOf(value) === want;
}

export async function get(key) {
  const result = await chrome.storage.local.get(key);
  const value = result[key];
  if (value === undefined) return structuredClone(DEFAULTS[key]);
  if (!isValid(key, value)) {
    console.warn(`Homebase: "${key}" held unexpected data; using the default. The original is kept as quarantine:${key}.`);
    chrome.storage.local.set({ [`quarantine:${key}`]: value }).catch(() => {});
    return structuredClone(DEFAULTS[key]);
  }
  return value;
}

export function set(key, value) {
  return chrome.storage.local.set({ [key]: value });
}

// Runs fn while holding a lock named after `name`. The dashboard, popup,
// blocked page and background worker are separate programs; the lock makes
// them take turns, so two changes made at the same moment can't overwrite
// each other. (Web Locks are shared by every page of the extension.)
export function withLock(name, fn) {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(`homebase:${name}`, fn) : fn();
}

// Read a value, change it with fn, and save it, all in one turn. fn may change
// the value in place or return a new one, and may be async. Don't call
// update() for the same key from inside fn: it would wait for itself.
export function update(key, fn) {
  return withLock(key, async () => {
    const value = await get(key);
    const before = JSON.stringify(value);
    const next = (await fn(value)) ?? value;
    if (JSON.stringify(next) !== before) await set(key, next); // skip writes that change nothing
    return next;
  });
}

export const uid = () => crypto.randomUUID();

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export const isWebUrl = (url) => /^https?:\/\//.test(url || '');

// Local date as YYYY-MM-DD
export const todayKey = () => new Date().toLocaleDateString('en-CA');

// "https://www.YouTube.com/watch?v=1" -> "youtube.com"
export function normalizeSite(input) {
  let s = (input || '').trim().toLowerCase();
  if (!s) return '';
  if (!/^[a-z]+:\/\//.test(s)) s = 'http://' + s;
  try {
    return new URL(s).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Saves a page. #words in the note become tags ("great read #recipes").
export async function addReadLater({ url, title, note = '' }) {
  if (!isWebUrl(url)) return false;
  const tags = [...new Set([...(note || '').matchAll(/(^|\s)#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)].map((m) => m[2].toLowerCase()))];
  note = (note || '').replace(/(^|\s)#[\p{L}\p{N}][\p{L}\p{N}_-]*/gu, '').trim().replace(/\s+/g, ' ');
  let added = false;
  await update('readLater', (list) => {
    const existing = list.find((i) => i.url === url);
    if (existing) {
      if (note) existing.note = note;
      if (tags.length) existing.tags = [...new Set([...(existing.tags || []), ...tags])];
      delete existing.readAt; // saving it again puts it back on your list
      return list;
    }
    added = true;
    const item = { id: uid(), url, title: title || url, note, added: Date.now() };
    if (tags.length) item.tags = tags;
    return [item, ...list];
  });
  return added;
}

// Site icons come from Google's public favicon service, which returns the right
// icon even for sub-sites like Drive or Calendar. It only receives the site's
// address (e.g. https://drive.google.com), never the full page URL.
// If an icon can't be found, pages fall back to a colored letter.
export function faviconUrl(pageUrl) {
  let origin;
  try { origin = new URL(pageUrl).origin; } catch { return ''; }
  if (!/^https?:/.test(origin)) return '';
  return `https://www.google.com/s2/favicons?sz=64&domain_url=${encodeURIComponent(origin)}`;
}

// A stable warm color per site, for letter icons.
export function siteHue(host) {
  let n = 0;
  for (const ch of host) n = (n * 31 + ch.charCodeAt(0)) % 360;
  return n;
}

export function timeAgo(ts) {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60;
  if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24;
  if (d < 7) return `${Math.floor(d)}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function fmtDuration(ms) {
  const m = Math.round(ms / 60000);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m / 60}h`;
}

// Tiny DOM builder: el('a', {href: '#', class: 'x'}, 'text', childNode)
// Text is always inserted as text, never as HTML, so page titles can't inject code.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k in node && typeof v !== 'string') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
