// Sync, part 2: everything, through a file in a folder your cloud drive
// already syncs (Google Drive, OneDrive, Dropbox, iCloud Drive).
// Runs in the dashboard page, because only a page can be given a folder.
//
// The file holds your data and the change journal. Syncing reads every
// homebase-sync*.json in the folder (cloud drives sometimes keep two copies
// when two computers save at once), merges them with what's here, saves the
// result here, and writes one up-to-date file back.
import { withLock } from './store.js';
import { mergeSync, FILE_KEYS, SYNC_FILE, isSyncFile, pruneJournal } from './sync-core.js';
import { syncSettings, setSyncSettings, journal, applyRemote } from './sync-chrome.js';
import { snapshot, userData, SCHEMA_VERSION } from './migrate.js';

// ---------- Remembering the folder (a folder handle can only live in IndexedDB) ----------

function db() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('homebase', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction('handles', mode);
    const req = fn(tx.objectStore('handles'));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}
const loadFolder = () => idb('readonly', (s) => s.get('syncFolder'));
const saveFolder = (h) => idb('readwrite', (s) => s.put(h, 'syncFolder'));
const forgetFolder = () => idb('readwrite', (s) => s.delete('syncFolder'));

// ---------- Permission ----------

// 'granted', 'prompt' (Chrome needs you to click to allow it again, e.g. after
// a restart), or 'missing' (no folder chosen).
export async function folderAccess() {
  const h = await loadFolder();
  if (!h) return 'missing';
  return h.queryPermission ? h.queryPermission({ mode: 'readwrite' }) : 'granted';
}

// Must be called from a click.
export async function chooseFolder() {
  const h = await window.showDirectoryPicker({ id: 'homebase-sync', mode: 'readwrite', startIn: 'documents' });
  return connectFolder(h);
}
export async function connectFolder(handle) {
  await saveFolder(handle);
  await setSyncSettings({ folder: true, folderName: handle.name, error: '' });
  return syncNow({ first: true });
}
export async function reconnect() { // from a click
  const h = await loadFolder();
  if (h && (await h.requestPermission({ mode: 'readwrite' })) === 'granted') return syncNow();
  return null;
}
export async function disconnectFolder() {
  await forgetFolder();
  await setSyncSettings({ folder: false, folderName: '', error: '' });
}

// ---------- Syncing ----------

async function readCopies(dir) {
  const copies = [];
  for await (const [name, entry] of dir.entries()) {
    if (entry.kind !== 'file' || !isSyncFile(name)) continue;
    try {
      const parsed = JSON.parse(await (await entry.getFile()).text());
      if (parsed?.app !== 'homebase-sync' || typeof parsed.data !== 'object') continue;
      if ((parsed.schemaVersion || 0) > SCHEMA_VERSION) throw new Error('newer');
      copies.push({ name, ...parsed });
    } catch (e) {
      if (e.message === 'newer') throw new Error('The sync file was saved by a newer Homebase. Update Homebase on this computer first.');
      // An unreadable copy (half-synced, say) is skipped; the next sync tries again.
    }
  }
  return copies;
}

// Returns {changed: [keys], copies: n} or null when the folder needs permission.
export async function syncNow({ first = false } = {}) {
  const settings = await syncSettings();
  const dir = await loadFolder();
  if (!settings.folder || !dir) return null;
  if ((await folderAccess()) !== 'granted') {
    await setSyncSettings({ error: 'Chrome needs your OK to use the sync folder again. Click Reconnect.' });
    return null;
  }
  return withLock('sync-file', async () => {
    try {
      const all = await chrome.storage.local.get(null);
      let merged = { data: Object.fromEntries(FILE_KEYS.filter((k) => k in all).map((k) => [k, all[k]])), journal: await journal(), changed: [] };
      const changed = new Set();
      const copies = await readCopies(dir);
      for (const copy of copies) {
        const m = mergeSync(merged, copy);
        m.changed.forEach((k) => changed.add(k));
        merged = m;
      }
      if (changed.size) {
        if (first) await snapshot('pre-sync', userData(all)); // the first sync can be undone from the menu
        const values = Object.fromEntries([...changed].map((k) => [k, merged.data[k]]));
        // The notes list leads; keep the old single notes box in step with the first note.
        const main = merged.data.notesV2?.find?.((n) => n?.id === 'n-main');
        if (changed.has('notesV2') && main) values.notes = main.body || '';
        await applyRemote(values, {}, pruneJournal(merged.journal));
      } else {
        await withLock('journal', async () => chrome.storage.local.set({ 'sync:journal': pruneJournal(merged.journal) }));
      }
      // Write one up-to-date file (only if it differs from what's there).
      const file = { app: 'homebase-sync', schemaVersion: SCHEMA_VERSION, written: Date.now(), data: merged.data, journal: pruneJournal(merged.journal) };
      const main = copies.find((c) => c.name === SYNC_FILE);
      if (!main || JSON.stringify(main.data) !== JSON.stringify(file.data) || JSON.stringify(main.journal) !== JSON.stringify(file.journal)) {
        const w = await (await dir.getFileHandle(SYNC_FILE, { create: true })).createWritable();
        await w.write(JSON.stringify(file));
        await w.close();
      }
      await setSyncSettings({ lastFolder: Date.now(), error: '' });
      return { changed: [...changed], copies: copies.length };
    } catch (e) {
      await setSyncSettings({ error: `Couldn't sync with the folder: ${e.message || e}` });
      throw e;
    }
  });
}
