// Tab snoozing: close a tab now, get it back later.
// A snoozed tab is just a saved record {id, url, title, wakeAt, created} in storage.
// The background worker checks once a minute (and when Chrome starts) for any
// whose time has come, and reopens them.
import { get, set, update, uid, isWebUrl } from './store.js';

const HOUR = 3600e3;

function atHour(date, hour) {
  const d = new Date(date);
  d.setHours(hour, 0, 0, 0);
  return d;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setDate(d.getDate() + n);
  return d;
}

// When each preset wakes up, counted from `now`.
export function wakeTime(key, now = new Date()) {
  const day = now.getDay(); // 0 = Sunday … 6 = Saturday
  switch (key) {
    case 'hour': return +now + HOUR;
    case 'later': return +now + 3 * HOUR;
    case 'evening': return +atHour(now, 19);
    case 'tomorrow': return +atHour(addDays(now, 1), 9);
    case 'weekend': return +atHour(addDays(now, (6 - day + 7) % 7 || 7), 9); // the next Saturday
    case 'week': return +atHour(addDays(now, (8 - day) % 7 || 7), 9); // the next Monday
  }
  return null;
}

export const PRESET_LABELS = {
  hour: 'In an hour',
  later: 'Later today',
  evening: 'This evening',
  tomorrow: 'Tomorrow',
  weekend: 'This weekend',
  week: 'Next week',
};

// The presets that make sense right now (no "this evening" at 10 pm,
// no "this weekend" on a Saturday).
export function snoozeOptions(now = new Date()) {
  const hour = now.getHours();
  const day = now.getDay();
  const keys = ['hour'];
  if (hour < 15) keys.push('later');
  if (hour < 17) keys.push('evening');
  keys.push('tomorrow');
  if (day >= 1 && day <= 4) keys.push('weekend');
  keys.push('week');
  const seen = new Set();
  return keys.map((key) => ({ key, label: PRESET_LABELS[key], at: wakeTime(key, now) }))
    .filter((o) => !seen.has(o.at) && seen.add(o.at)); // on Sunday, "next week" is tomorrow
}

// "Today, 7:00 PM" / "Tomorrow, 9:00 AM" / "Sat, 9:00 AM" / "Jan 4, 9:00 AM"
export function fmtWake(ts, now = new Date()) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = Math.round((atHour(d, 0) - atHour(now, 0)) / (24 * HOUR));
  if (days <= 0) return `Today, ${time}`;
  if (days === 1) return `Tomorrow, ${time}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'short' })}, ${time}`;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
}

// Remember the tab. Closing it is a separate step (closeTab) so the popup can
// show its confirmation first.
export async function snoozeTab(tab, wakeAt) {
  if (!isWebUrl(tab?.url) || !(wakeAt > Date.now())) return null;
  const item = { id: uid(), url: tab.url, title: tab.title || tab.url, wakeAt, created: Date.now() };
  await update('snoozed', (list) => [...list, item].sort((a, b) => a.wakeAt - b.wakeAt));
  return item;
}

export async function closeTab(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) return;
  // Closing the last tab would close the window (and maybe the browser), so
  // leave a new tab behind in that case.
  const siblings = await chrome.tabs.query({ windowId: tab.windowId });
  if (siblings.length === 1) await chrome.tabs.create({ windowId: tab.windowId });
  await chrome.tabs.remove(tabId);
}

// Reopen everything that's due. Returns the tabs that were opened.
export async function wakeDue(now = Date.now()) {
  const list = await get('snoozed');
  const due = list.filter((i) => i.wakeAt <= now + 20000);
  if (!due.length) return [];
  await set('snoozed', list.filter((i) => !due.includes(i)));
  return reopen(due);
}

async function reopen(items) {
  const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
  if (!win) {
    const created = await chrome.windows.create({ url: items.map((i) => i.url), focused: false });
    return created.tabs || [];
  }
  const tabs = [];
  for (const i of items) tabs.push(await chrome.tabs.create({ windowId: win.id, url: i.url, active: false }));
  return tabs;
}

export const removeSnoozed = (id) => update('snoozed', (list) => list.filter((i) => i.id !== id));
