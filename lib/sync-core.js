// Sync: the merging rules, with no browser code (so they're tested on their own).
//
// Every change on this computer is noted in a small journal:
//   journal = { items:  {key: {id: time}},   when each list item last changed here
//               gone:   {key: {id: time}},   when each list item was deleted (kept 30 days)
//               values: {key: time} }        when each setting or whole list last changed
// When two copies meet, each item's newest version wins, and an item deleted
// after its last change stays deleted, even if the other copy still has it.

export const DAY = 864e5;
export const GONE_KEEP = 30 * DAY;

// Small settings that go through your Chrome account (chrome.storage.sync).
export const CHROME_KEYS = ['quickLinks', 'timeGoals', 'blockedSites', 'layout', 'theme', 'scenePlace', 'sceneSeason', 'sceneMode', 'weatherSettings', 'googleIcons', 'openOnStartup', 'historyDays'];
// Everything that goes through the sync file.
export const LIST_KEYS = ['quickLinks', 'todos', 'sessions', 'readLater', 'snoozed', 'timeGoals', 'notesV2', 'focusLog'];
export const COUNT_KEYS = ['timeStats', 'dayLog', 'taskLog']; // per-day numbers: the larger one wins
export const VALUE_KEYS = ['blockedSites', 'layout', 'theme', 'scenePlace', 'sceneSeason', 'sceneMode', 'weatherSettings', 'googleIcons', 'openOnStartup', 'historyDays'];
export const FILE_KEYS = [...LIST_KEYS, ...COUNT_KEYS, ...VALUE_KEYS];
export const TRACKED = [...new Set([...FILE_KEYS, ...CHROME_KEYS])];

export const emptyJournal = () => ({ items: {}, gone: {}, values: {} });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const byId = (list) => new Map((Array.isArray(list) ? list : []).filter((x) => x && x.id != null).map((x) => [String(x.id), x]));

// Notes what changed between two versions of one key.
export function trackChange(journal, key, before, after, now = Date.now()) {
  const j = { items: { ...journal.items }, gone: { ...journal.gone }, values: { ...journal.values } };
  if (same(before, after)) return j;
  j.values[key] = now;
  if (LIST_KEYS.includes(key)) {
    const items = { ...(j.items[key] || {}) };
    const gone = { ...(j.gone[key] || {}) };
    const old = byId(before);
    const next = byId(after);
    for (const [id, item] of next) if (!same(old.get(id), item)) { items[id] = now; delete gone[id]; }
    for (const id of old.keys()) if (!next.has(id)) { gone[id] = now; delete items[id]; }
    j.items[key] = items;
    j.gone[key] = gone;
  }
  return j;
}

// Forgets deletions older than 30 days.
export function pruneJournal(journal, now = Date.now()) {
  const gone = {};
  for (const [key, ids] of Object.entries(journal.gone || {})) {
    gone[key] = Object.fromEntries(Object.entries(ids).filter(([, t]) => now - t < GONE_KEEP));
  }
  return { items: journal.items || {}, gone, values: journal.values || {} };
}

function mergeList(key, mine, theirs, jm, jt) {
  const im = jm.items[key] || {}, it = jt.items[key] || {};
  const gm = jm.gone[key] || {}, gt = jt.gone[key] || {};
  const a = byId(mine), b = byId(theirs);
  const out = [];
  const decide = (id) => {
    const x = a.get(id), y = b.get(id);
    const tx = x ? im[id] || 0 : -1, ty = y ? it[id] || 0 : -1;
    const item = ty > tx ? y : x ?? y; // newest wins; a tie keeps yours
    const changed = Math.max(tx, ty);
    const deleted = Math.max(gm[id] || 0, gt[id] || 0);
    return deleted > changed ? null : item;
  };
  for (const id of a.keys()) { const v = decide(id); if (v) out.push(v); }
  for (const id of b.keys()) if (!a.has(id)) { const v = decide(id); if (v) out.push(v); }
  return key === 'snoozed' ? out.sort((p, q) => p.wakeAt - q.wakeAt) : out;
}

function mergeCounts(mine = {}, theirs = {}) {
  const out = structuredClone(mine);
  for (const [day, v] of Object.entries(theirs)) {
    if (typeof v === 'number') out[day] = Math.max(out[day] || 0, v);
    else if (v && typeof v === 'object') {
      if (!out[day] || typeof out[day] !== 'object') { out[day] = structuredClone(v); continue; }
      if ('total' in v) { if ((v.total || 0) > (out[day].total || 0)) out[day] = structuredClone(v); continue; } // a day summary
      for (const [site, ms] of Object.entries(v)) out[day][site] = Math.max(out[day][site] || 0, ms);
    }
  }
  return out;
}

const maxTimes = (x = {}, y = {}) => {
  const out = { ...x };
  for (const [k, t] of Object.entries(y)) out[k] = Math.max(out[k] || 0, t);
  return out;
};
function mergeJournals(a, b) {
  const j = emptyJournal();
  for (const part of ['items', 'gone']) {
    for (const key of new Set([...Object.keys(a[part] || {}), ...Object.keys(b[part] || {})])) j[part][key] = maxTimes(a[part]?.[key], b[part]?.[key]);
  }
  j.values = maxTimes(a.values, b.values);
  return j;
}

// Merges another copy into yours. Returns the merged data, the merged
// journal, and which keys changed here.
export function mergeSync(local, remote, keys = FILE_KEYS) {
  const jm = local.journal || emptyJournal();
  const jt = remote.journal || emptyJournal();
  const data = {};
  const changed = [];
  for (const key of keys) {
    const mine = local.data[key], theirs = remote.data?.[key];
    let v;
    if (theirs === undefined) v = mine;
    else if (mine === undefined) v = theirs;
    else if (LIST_KEYS.includes(key)) v = mergeList(key, mine, theirs, jm, jt);
    else if (COUNT_KEYS.includes(key)) v = mergeCounts(mine, theirs);
    else v = (jt.values[key] || 0) > (jm.values[key] || 0) ? theirs : mine;
    if (v === undefined) continue;
    data[key] = v;
    if (!same(v, mine)) changed.push(key);
  }
  return { data, journal: pruneJournal(mergeJournals(jm, jt)), changed };
}

export const SYNC_FILE = 'homebase-sync.json';
// Cloud folders sometimes keep both versions when two computers save at once
// ("homebase-sync (1).json"). Homebase reads those too.
export const isSyncFile = (name) => /^homebase-sync( ?\(\d+\)|[-_ ].*)?\.json$/i.test(name);
