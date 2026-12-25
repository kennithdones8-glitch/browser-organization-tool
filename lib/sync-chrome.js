// Sync, part 1: the change journal, and small settings through your Chrome
// account (chrome.storage.sync). Runs in the background. Off until you turn it on.
//
// Each setting is stored in Chrome sync as "hb:<key>": {v: value, t: when it changed}.
// The newer one wins, here or there.
import { withLock, DEFAULTS } from './store.js';
import { trackChange, emptyJournal, CHROME_KEYS, TRACKED } from './sync-core.js';
import { snapshot, userData } from './migrate.js';

const PER_ITEM = 8192; // Chrome sync's limit for one setting, in bytes
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const effective = (stored, key) => (stored[key] === undefined ? DEFAULTS[key] : stored[key]); // a setting you never changed is its default

export const SETTINGS_KEY = 'sync:settings';
export const JOURNAL_KEY = 'sync:journal';
export const defaultSyncSettings = () => ({ chrome: false, folder: false, folderName: '', lastChrome: 0, lastFolder: 0, error: '' });

export async function syncSettings() {
  return { ...defaultSyncSettings(), ...(await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY] };
}
export async function setSyncSettings(change) {
  await withLock('sync-settings', async () => {
    const cur = await syncSettings();
    await chrome.storage.local.set({ [SETTINGS_KEY]: { ...cur, ...change } });
  });
}
export async function journal() {
  return { ...emptyJournal(), ...(await chrome.storage.local.get(JOURNAL_KEY))[JOURNAL_KEY] };
}

// Writes values that came from another computer, together with their times.
// Because the journal is in the same write, the change tracker knows this
// isn't a new change made here.
export async function applyRemote(values, times = {}, fullJournal = null) {
  await withLock('journal', async () => {
    const j = fullJournal || await journal();
    for (const [k, t] of Object.entries(times)) j.values[k] = Math.max(j.values[k] || 0, t);
    await chrome.storage.local.set({ ...values, [JOURNAL_KEY]: j });
  });
}

// ---------- The change journal (runs on every change, only while sync is on) ----------

export async function onLocalChange(changes) {
  if (JOURNAL_KEY in changes) return chromeKeysChanged(changes, true); // a sync apply, not a change made here
  const keys = Object.keys(changes).filter((k) => TRACKED.includes(k));
  if (!keys.length) return;
  const settings = await syncSettings();
  if (!settings.chrome && !settings.folder) return;
  await withLock('journal', async () => {
    let j = await journal();
    const now = Date.now();
    for (const k of keys) j = trackChange(j, k, changes[k].oldValue, changes[k].newValue, now);
    await chrome.storage.local.set({ [JOURNAL_KEY]: j });
  });
  if (settings.chrome) chromeKeysChanged(changes);
}

// ---------- Chrome account sync ----------

const timers = {};
function chromeKeysChanged(changes, fromSync = false) {
  for (const k of Object.keys(changes).filter((x) => CHROME_KEYS.includes(x))) {
    clearTimeout(timers[k]);
    timers[k] = setTimeout(() => pushKey(k, fromSync).catch(console.error), 800); // several quick edits become one write
  }
}

async function pushKey(key, onlyIfOn = false) {
  const settings = await syncSettings();
  if (!settings.chrome) return;
  const [local, j, remote] = await Promise.all([chrome.storage.local.get(key), journal(), chrome.storage.sync.get(`hb:${key}`)]);
  const value = effective(local, key);
  const t = j.values[key] || Date.now();
  const there = remote[`hb:${key}`];
  if (value === undefined || same(there?.v, value)) return;
  if (there && there.t > t) return applyRemote({ [key]: there.v }, { [key]: there.t }); // theirs is newer
  const item = { v: value, t };
  if (new TextEncoder().encode(JSON.stringify(item)).length + key.length + 3 > PER_ITEM) {
    return setSyncSettings({ error: `Your ${NAMES[key] || key} are too big for Chrome sync, so they stay on this computer. The sync folder can carry them.` });
  }
  await chrome.storage.sync.set({ [`hb:${key}`]: item });
  await setSyncSettings({ lastChrome: Date.now(), error: '' });
}
const NAMES = { quickLinks: 'quick links', timeGoals: 'daily limits', blockedSites: 'blocked sites' };

// Another computer changed something.
export async function onSyncChange(changes) {
  const settings = await syncSettings();
  if (!settings.chrome) return;
  const j = await journal();
  const local = await chrome.storage.local.get(CHROME_KEYS);
  const values = {}, times = {};
  for (const [name, { newValue }] of Object.entries(changes)) {
    const key = name.slice(3);
    if (!name.startsWith('hb:') || !CHROME_KEYS.includes(key) || !newValue) continue;
    if (newValue.t > (j.values[key] || 0) && !same(newValue.v, effective(local, key))) { values[key] = newValue.v; times[key] = newValue.t; }
  }
  if (Object.keys(values).length) {
    await applyRemote(values, times);
    await setSyncSettings({ lastChrome: Date.now() });
  }
}

async function remoteSettings() {
  const all = await chrome.storage.sync.get(null);
  return Object.fromEntries(Object.entries(all).filter(([k, v]) => k.startsWith('hb:') && CHROME_KEYS.includes(k.slice(3)) && v && 't' in v).map(([k, v]) => [k.slice(3), v]));
}

// Before turning it on: is there anything from another computer, and does it differ?
export async function chromeStatus() {
  const [remote, local] = await Promise.all([remoteSettings(), chrome.storage.local.get(CHROME_KEYS)]);
  const differs = Object.keys(remote).filter((k) => !same(remote[k].v, effective(local, k)));
  return { remote: Object.keys(remote).length, differs };
}

// use: 'theirs' (take the other computer's settings; a snapshot is saved first)
// or 'mine' (this computer's settings go up and win).
export async function enableChrome(use = 'mine') {
  const remote = await remoteSettings();
  const local = await chrome.storage.local.get(null);
  if (use === 'theirs') {
    const values = {}, times = {};
    for (const [k, r] of Object.entries(remote)) if (!same(r.v, effective(local, k))) { values[k] = r.v; times[k] = r.t; }
    if (Object.keys(values).length) {
      await snapshot('pre-sync', userData(local));
      await applyRemote(values, times);
    }
  } else {
    await withLock('journal', async () => { // make this computer's settings the newest
      const j = await journal();
      const now = Date.now();
      for (const k of CHROME_KEYS) j.values[k] = now;
      await chrome.storage.local.set({ [JOURNAL_KEY]: j });
    });
  }
  await setSyncSettings({ chrome: true, error: '' });
  for (const k of CHROME_KEYS) await pushKey(k);
  await setSyncSettings({ lastChrome: Date.now() });
}

export const disableChrome = () => setSyncSettings({ chrome: false, error: '' });

// When the background starts: catch up with anything that changed while it was asleep.
export async function reconcileChrome() {
  if (!(await syncSettings()).chrome) return;
  await onSyncChange(Object.fromEntries(Object.entries(await chrome.storage.sync.get(null)).map(([k, v]) => [k, { newValue: v }])));
  for (const k of CHROME_KEYS) await pushKey(k);
}
