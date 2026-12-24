// Tab tools: duplicates, grouping, saved sessions.
import { update, uid, hostOf, isWebUrl } from './store.js';

const cleanUrl = (u) => u.split('#')[0];

// Returns the ids of tabs that repeat an earlier tab's URL.
// Pinned and active tabs are always the ones kept.
export async function findDuplicates() {
  const tabs = await chrome.tabs.query({});
  tabs.sort((a, b) => (b.pinned - a.pinned) || (b.active - a.active));
  const seen = new Set();
  const dups = [];
  for (const t of tabs) {
    if (!isWebUrl(t.url)) continue;
    const key = cleanUrl(t.url);
    if (seen.has(key)) dups.push(t.id);
    else seen.add(key);
  }
  return dups;
}

export async function closeDuplicates() {
  const dups = await findDuplicates();
  if (dups.length) await chrome.tabs.remove(dups);
  return dups.length;
}

// Puts tabs from the same site into a named tab group (current window only).
export async function groupBySite() {
  const tabs = await chrome.tabs.query({ currentWindow: true, pinned: false });
  const bySite = {};
  for (const t of tabs) {
    if (!isWebUrl(t.url)) continue;
    (bySite[hostOf(t.url)] ??= []).push(t.id);
  }
  let groups = 0;
  for (const [host, ids] of Object.entries(bySite)) {
    if (ids.length < 2) continue;
    const groupId = await chrome.tabs.group({ tabIds: ids });
    await chrome.tabGroups.update(groupId, { title: host });
    groups++;
  }
  return groups;
}

export async function saveWindowSession(name) {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const items = tabs.filter((t) => isWebUrl(t.url)).map((t) => ({ url: t.url, title: t.title }));
  if (!items.length) return null;
  const when = new Date().toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const session = { id: uid(), name: name?.trim() || `Window · ${when}`, created: Date.now(), tabs: items };
  await update('sessions', (list) => [session, ...list]);
  return session;
}

export async function restoreSession(session) {
  await chrome.windows.create({ url: session.tabs.map((t) => t.url), focused: true });
}
