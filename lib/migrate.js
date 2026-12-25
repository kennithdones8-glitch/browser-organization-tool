// Data versions. Homebase stores a version number (schemaVersion) next to your
// data. When a new release needs data in a new shape, it adds a step below,
// and the step runs once, on update, before anything else reads the data.
//
// Rules for steps (so an older version can still read your data after a rollback):
//   - only add: give new fields a default, never rename or delete a key;
//   - a change of shape goes under a new key (e.g. notesV2), and the old key
//     stays readable for at least one more release.
import { DEFAULTS, withLock, isValid } from './store.js';
import { tagsOf } from './notes.js';

export const SCHEMA_VERSION = 5;

export const MIGRATIONS = [
  // 0.9: starts versioning. Nothing changes shape; this just records version 2.
  { to: 2, up: (data) => data },
  // 1.1: tasks can have due dates, projects and repeats. Those are optional;
  // this only records when each existing task was created (now, as a best guess).
  {
    to: 3,
    up: (data) => {
      if (Array.isArray(data.todos)) {
        const now = Date.now();
        data.todos = data.todos.map((t) => (t && typeof t === 'object' && !t.created ? { ...t, created: now } : t));
      }
      return data;
    },
  },
  // 1.2: several notes. Your single notes box becomes the first note
  // ("n-main"). The old `notes` key stays, and Homebase keeps it in step with
  // that note, so going back to 1.1 still shows your notes.
  // Read later items can now have tags and be archived; both are optional.
  {
    to: 4,
    up: (data) => {
      if (!Array.isArray(data.notesV2)) {
        const body = typeof data.notes === 'string' ? data.notes : '';
        const now = Date.now();
        data.notesV2 = body.trim() ? [{ id: 'n-main', title: '', body, tags: tagsOf(body), pinned: false, created: now, updated: now }] : [];
      }
      return data;
    },
  },
  // 1.3: analytics. Start the task count from tasks already ticked off.
  // Day summaries are made by the background from the time history it has.
  {
    to: 5,
    up: (data) => {
      if (!data.taskLog || typeof data.taskLog !== 'object') {
        data.taskLog = {};
        for (const t of Array.isArray(data.todos) ? data.todos : []) {
          if (t?.done && t.completedAt) { const k = new Date(t.completedAt).toLocaleDateString('en-CA'); data.taskLog[k] = (data.taskLog[k] || 0) + 1; }
        }
      }
      return data;
    },
  },
];

// Pure: runs every step newer than `from` on a copy of the data.
export function migrateData(data, from = 1) {
  let next = structuredClone(data);
  for (const step of MIGRATIONS) if (step.to > from) next = step.up(next) ?? next;
  return next;
}

const isInternal = (key) => key.startsWith('backup:') || key.startsWith('quarantine:') || key.startsWith('sync:');
export const userData = (all) => Object.fromEntries(Object.entries(all).filter(([k]) => !isInternal(k)));

// ---------- Snapshots: copies of all your data, kept inside Homebase ----------

const KEEP = 2; // automatic snapshots taken before upgrades

export async function snapshot(name, data) {
  const key = `backup:${name}`;
  await chrome.storage.local.set({ [key]: { at: Date.now(), schemaVersion: data.schemaVersion ?? 1, data } });
  if (!name.startsWith('pre-v')) return;
  const all = await chrome.storage.local.get(null);
  const old = Object.keys(all).filter((k) => k.startsWith('backup:pre-v')).sort((a, b) => all[b].at - all[a].at).slice(KEEP);
  if (old.length) await chrome.storage.local.remove(old);
}

export async function getSnapshot(name) {
  return (await chrome.storage.local.get(`backup:${name}`))[`backup:${name}`] || null;
}

// Puts a snapshot back in place of everything you have now.
export async function restoreSnapshot(name) {
  const snap = await getSnapshot(name);
  if (!snap) return false;
  await withLock('migrate', async () => {
    const current = userData(await chrome.storage.local.get(null));
    await chrome.storage.local.remove(Object.keys(current).filter((k) => !(k in snap.data)));
    await chrome.storage.local.set(snap.data);
  });
  await migrate(); // in case the snapshot came from an older version
  return true;
}

// ---------- Upgrading ----------

// Safe to call any number of times, from anywhere: it only does work once.
export function migrate() {
  return withLock('migrate', async () => {
    const all = await chrome.storage.local.get(null);
    const from = all.schemaVersion ?? 1;
    if (from >= SCHEMA_VERSION) return { from, to: from, migrated: false };
    const data = userData(all);
    const hasData = Object.keys(data).some((k) => k in DEFAULTS);
    if (hasData) await snapshot(`pre-v${SCHEMA_VERSION}`, data);
    const next = migrateData(data, from);
    const bad = Object.keys(next).filter((k) => !isValid(k, next[k]));
    if (bad.length) {
      // Leave everything as it was. Nothing is lost; the snapshot is there too.
      console.error('Homebase: upgrade stopped, these keys failed checks:', bad);
      return { from, to: from, migrated: false, error: bad };
    }
    // Write back only what changed, so nothing else is disturbed.
    const changed = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k])));
    await chrome.storage.local.set({ ...changed, schemaVersion: SCHEMA_VERSION });
    return { from, to: SCHEMA_VERSION, migrated: true };
  });
}
