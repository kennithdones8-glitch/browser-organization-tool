// Back up everything to a file, and restore it, here or on another computer.
import { DEFAULTS, update, hostOf, todayKey } from './store.js';
import { SCHEMA_VERSION, migrateData, snapshot, userData } from './migrate.js';

const SKIP = new Set(['weather']); // a cached forecast; fetched again anyway

export async function exportData() {
  const data = userData(await chrome.storage.local.get(null));
  for (const k of SKIP) delete data[k];
  return {
    app: 'homebase',
    format: 1,
    version: chrome.runtime.getManifest().version,
    schemaVersion: data.schemaVersion ?? SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data,
  };
}

export const backupFileName = () => `homebase-backup-${todayKey()}.json`;

// Reads a backup file's text. Throws an Error with a message you can show.
export function parseBackup(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('That file isn’t a Homebase backup (it isn’t valid JSON).'); }
  if (file?.app !== 'homebase' || typeof file.data !== 'object' || !file.data) throw new Error('That file isn’t a Homebase backup.');
  const from = file.schemaVersion ?? 1;
  if (from > SCHEMA_VERSION) throw new Error(`That backup is from a newer Homebase (${file.version || 'unknown'}). Update Homebase first.`);
  const data = migrateData(file.data, from);
  data.schemaVersion = SCHEMA_VERSION;
  return { ...file, data };
}

// ---------- Merging: add what's new, keep what you have ----------

const byId = { quickLinks: (i) => hostOf(i.url), readLater: (i) => i.url, timeGoals: (i) => i.domain };
const LISTS = ['quickLinks', 'todos', 'sessions', 'readLater', 'snoozed', 'timeGoals', 'notesV2', 'focusLog'];

// Pure: what `key` would hold after merging `incoming` into `current`.
export function mergeValue(key, current, incoming) {
  if (current === undefined) return incoming;
  if (incoming === undefined) return current;
  if (key === 'notesV2') {
    // Same note in both, but written differently: keep yours, add theirs as a copy.
    const mine = new Map(current.map((n) => [n.id, n]));
    const out = [...current];
    for (const n of incoming) {
      if (!n) continue;
      const have = mine.get(n.id);
      if (!have) out.push(n);
      else if (have.body !== n.body || have.title !== n.title) out.push({ ...n, id: `${n.id}-backup`, title: `${n.title || 'Note'} (from backup)` });
    }
    return out.filter((n, i, all) => all.findIndex((x) => x.id === n.id) === i);
  }
  if (LISTS.includes(key)) {
    const alt = byId[key];
    const ids = new Set(current.map((i) => i.id));
    const alts = alt ? new Set(current.map(alt)) : null;
    const added = incoming.filter((i) => i && !ids.has(i.id) && !(alts && alts.has(alt(i))));
    const out = [...current, ...added];
    return key === 'snoozed' ? out.sort((a, b) => a.wakeAt - b.wakeAt) : out;
  }
  if (key === 'blockedSites') return [...new Set([...current, ...incoming])];
  if (key === 'notes') {
    if (!current.trim()) return incoming;
    if (!incoming.trim() || current.includes(incoming.trim())) return current;
    return `${current}\n\n— From backup —\n${incoming}`;
  }
  if (key === 'timeStats') {
    const out = structuredClone(current);
    for (const [day, sites] of Object.entries(incoming)) {
      const d = (out[day] ??= {});
      for (const [site, ms] of Object.entries(sites)) d[site] = Math.max(d[site] || 0, ms);
    }
    return out;
  }
  if (key === 'dayLog') return { ...incoming, ...current }; // days you have stay; days only in the file are added
  if (key === 'taskLog') {
    const out = { ...current };
    for (const [day, n] of Object.entries(incoming)) out[day] = Math.max(out[day] || 0, n);
    return out;
  }
  return current; // settings and state: yours win
}

const LABELS = {
  quickLinks: ['quick link', 'quick links'],
  todos: ['to-do', 'to-dos'],
  readLater: ['saved page', 'saved pages'],
  sessions: ['saved window', 'saved windows'],
  snoozed: ['snoozed tab', 'snoozed tabs'],
  timeGoals: ['daily limit', 'daily limits'],
  timeStats: ['day of time history', 'days of time history'],
  notesV2: ['note', 'notes'],
};
const count = (key, v) => (Array.isArray(v) ? v.length : key === 'timeStats' && v ? Object.keys(v).length : 0);
const phrase = (key, n) => `${n} ${LABELS[key][n === 1 ? 0 : 1]}`;

// For the preview: what's in the file, and what a merge would add.
export function summarize(data, current = {}) {
  const lines = [];
  for (const key of Object.keys(LABELS)) {
    const n = count(key, data[key]);
    if (!n) continue;
    const added = count(key, mergeValue(key, current[key], data[key])) - count(key, current[key]);
    lines.push({ key, text: phrase(key, n), added: Math.max(0, added) });
  }
  if (!data.notesV2 && data.notes?.trim()) lines.push({ key: 'notes', text: 'notes', added: mergeValue('notes', current.notes, data.notes) !== (current.notes ?? '') ? 1 : 0 });
  return lines;
}

// mode 'merge': add what's new and keep everything you have.
// mode 'replace': make Homebase exactly what the file holds.
// Either way, your data first goes to a snapshot ("Undo restore").
export async function importData(backup, mode) {
  const current = userData(await chrome.storage.local.get(null));
  await snapshot('pre-import', current);
  const data = backup.data;
  if (mode === 'replace') {
    const keep = new Set(['weather']); // the cached forecast can stay
    await chrome.storage.local.remove(Object.keys(current).filter((k) => !(k in data) && !keep.has(k)));
    await chrome.storage.local.set(data);
  } else {
    for (const key of Object.keys(data)) {
      if (key === 'schemaVersion') continue;
      if (key === 'notes' && Array.isArray(data.notesV2)) continue; // the notes list has it; the old box follows the first note below
      if (key in DEFAULTS) await update(key, (cur) => mergeValue(key, current[key] === undefined ? undefined : cur, data[key]));
      else if (current[key] === undefined) await chrome.storage.local.set({ [key]: data[key] });
    }
  }
  // Keep the old single notes box in step with the first note (for rolling back to 1.1).
  const main = (await chrome.storage.local.get('notesV2')).notesV2?.find?.((n) => n?.id === 'n-main');
  if (main) await chrome.storage.local.set({ notes: main.body || '' });
  // Blocking rules follow the data (e.g. a focus session that has since ended).
  await chrome.runtime.sendMessage({ type: 'reconcile' }).catch(() => {});
}
