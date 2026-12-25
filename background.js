// Background service worker. Chrome starts it when an event happens and
// puts it to sleep when idle, so all state is kept in storage, not variables.
import { get, update, uid, hostOf, isWebUrl, todayKey, addReadLater, DEFAULT_LINKS } from './lib/store.js';
import { stopFocus, reconcileFocus } from './lib/focus.js';
import { migrate } from './lib/migrate.js';
import { refreshWeather } from './lib/weather.js';
import { checkGoals } from './lib/goals.js';
import { rollup } from './lib/analytics-store.js';
import { onLocalChange, onSyncChange, chromeStatus, enableChrome, disableChrome, reconcileChrome } from './lib/sync-chrome.js';
import { wakeTime, snoozeTab, closeTab, wakeDue, PRESET_LABELS } from './lib/snooze.js';

// ---------- Setup ----------

// Right-click items that only make sense on web pages (not chrome:// pages).
const WEB_PAGES = ['http://*/*', 'https://*/*'];

function setup() {
  chrome.alarms.create('tick', { periodInMinutes: 1 });
  chrome.idle.setDetectionInterval(60);
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'save-page', title: 'Save page to Read later', contexts: ['page'], documentUrlPatterns: WEB_PAGES });
    chrome.contextMenus.create({ id: 'save-link', title: 'Save link to Read later', contexts: ['link'], targetUrlPatterns: WEB_PAGES });
    chrome.contextMenus.create({ id: 'snooze', title: 'Snooze this tab', contexts: ['page'], documentUrlPatterns: WEB_PAGES });
    for (const key of ['hour', 'later', 'tomorrow', 'weekend', 'week']) {
      const title = key === 'later' ? 'In 3 hours' : key === 'tomorrow' ? 'Tomorrow morning' : PRESET_LABELS[key];
      chrome.contextMenus.create({ id: `snooze:${key}`, parentId: 'snooze', title, contexts: ['page'], documentUrlPatterns: WEB_PAGES });
    }
  });
}

// Adds the starter quick links (YouTube, Gmail, ...) once, keeping any you added.
async function seedLinks() {
  const { linksSeeded } = await chrome.storage.local.get('linksSeeded');
  if (linksSeeded) return;
  await update('quickLinks', (links) => {
    const have = new Set(links.map((l) => hostOf(l.url)));
    return [...links, ...DEFAULT_LINKS.filter((d) => !have.has(hostOf(d.url))).map((d) => ({ ...d, id: uid() }))];
  });
  await chrome.storage.local.set({ linksSeeded: true });
}

// Upgrade stored data first (see lib/migrate.js), then put Chrome's block
// rules and timers back in line with it. Runs every time the worker wakes.
const ready = migrate().catch(console.error).then(() => serial(reconcileFocus)).then(() => serial(rollup)).then(() => reconcileChrome().catch(console.error));

chrome.runtime.onInstalled.addListener(async () => {
  setup();
  await ready;
  seedLinks();
});
chrome.runtime.onStartup.addListener(() => {
  setup();
  checkLaunch();
  serial(wakeSnoozed); // anything that came due while Chrome was closed
});

// ---------- Open the dashboard every time Chrome opens ----------

const DASHBOARD = chrome.runtime.getURL('newtab/newtab.html');
const isDashboard = (t) => /^(chrome|edge):\/\/newtab/.test(t.pendingUrl || t.url || '') || (t.pendingUrl || t.url || '').startsWith(DASHBOARD);

// Put the dashboard in front in this window: reuse one if it's already open.
async function showDashboardIn(windowId) {
  const tabs = await chrome.tabs.query({ windowId });
  const existing = tabs.find(isDashboard);
  if (existing) await chrome.tabs.update(existing.id, { active: true });
  else await chrome.tabs.create({ windowId, url: DASHBOARD, index: 0, active: true });
}

// Whether the dashboard has been shown yet is kept in session storage, which
// Chrome wipes every time it fully quits. So the first time this worker wakes up
// after Chrome starts (for any reason: the startup event, a window opening, tabs
// being restored, the minute timer), the dashboard comes to the front. This
// doesn't rely on one particular event, which Chrome doesn't always send.
let launchCheck = null;
const checkLaunch = () => (launchCheck ??= showIfNotShownYet().catch(console.error).finally(() => (launchCheck = null)));

async function showIfNotShownYet() {
  if (!(await get('openOnStartup'))) return;
  const { dashboardShown } = await chrome.storage.session.get('dashboardShown');
  if (dashboardShown) return;
  if (!(await chrome.windows.getAll({ windowTypes: ['normal'] })).length) return; // wait for a window
  await chrome.storage.session.set({ dashboardShown: true });
  await new Promise((r) => setTimeout(r, 1200)); // let Chrome restore last time's tabs first
  const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  const win = wins.find((w) => w.focused) || wins[0];
  if (win) await showDashboardIn(win.id);
}

// Closing every window can leave Chrome running in the background (Windows
// "background apps", Edge "startup boost", or a Mac). Opening a window again
// counts as opening Chrome, so reset when the last window closes.
chrome.windows.onRemoved.addListener(async () => {
  const wins = await chrome.windows.getAll({ windowTypes: ['normal'] });
  if (!wins.length) await chrome.storage.session.set({ dashboardShown: false });
});
chrome.windows.onCreated.addListener(checkLaunch, { windowTypes: ['normal'] });
chrome.tabs.onActivated.addListener(checkLaunch);
checkLaunch(); // runs whenever the worker starts

// ---------- Read later: right-click menu and keyboard shortcut ----------

async function flashBadge(text) {
  const focus = await get('focus');
  await chrome.action.setBadgeBackgroundColor({ color: '#d9822b' });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => chrome.action.setBadgeText({ text: focus.active ? 'F' : '' }), 1500);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId.startsWith('snooze:')) {
    const item = await snoozeTab(tab, wakeTime(info.menuItemId.slice(7)));
    if (item) await closeTab(tab.id);
    return;
  }
  if (info.menuItemId === 'snooze') return;
  const ok = info.menuItemId === 'save-link'
    ? await addReadLater({ url: info.linkUrl, title: info.selectionText || info.linkUrl })
    : await addReadLater({ url: tab.url, title: tab.title });
  flashBadge(ok ? '✓' : '=');
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'save-page') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;
  const ok = await addReadLater({ url: tab.url, title: tab.title });
  flashBadge(ok ? '✓' : '=');
});

// ---------- Focus timer ----------

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === 'focusEnd') stopFocus();
  if (alarm.name === 'tick') {
    serial(reconcileFocus); // ends a focus session even if Chrome dropped its timer
    serial(refreshTracking);
    serial(checkGoals);
    serial(rollup); // summarizes days that just ended, for the weekly review
    serial(wakeSnoozed);
    refreshWeather().catch(() => {}); // only fetches when the last reading is 30+ min old
  }
});

// ---------- Snoozed tabs ----------

// The popup asks us to snooze, so the tab still closes even if the popup
// disappears mid-way. `delay` lets it show "Snoozed ✓" first.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'checkGoals') { serial(checkGoals).then(() => reply(true)); return true; }
  if (msg?.type === 'reconcile') { serial(reconcileFocus); serial(checkGoals).then(() => reply(true)); return true; }
  if (msg?.type === 'sync') {
    const ops = { chromeStatus, chromeEnable: () => enableChrome(msg.use), chromeDisable: disableChrome };
    Promise.resolve(ops[msg.op]?.()).then((r) => reply(r ?? true), (e) => reply({ error: String(e?.message || e) }));
    return true;
  }
  if (msg?.type !== 'snooze') return;
  (async () => {
    const tab = await chrome.tabs.get(msg.tabId);
    const item = await snoozeTab(tab, msg.wakeAt);
    reply({ ok: !!item });
    if (item) setTimeout(() => closeTab(tab.id), msg.delay || 0);
  })().catch((e) => { console.error(e); reply({ ok: false }); });
  return true; // we'll reply asynchronously
});

async function wakeSnoozed() {
  const tabs = await wakeDue();
  if (!tabs.length) return;
  const first = tabs[0];
  const message = tabs.length === 1
    ? (first.title || first.pendingUrl || first.url || '')
    : `${tabs.length} tabs are back, including ${hostOf(first.pendingUrl || first.url) || 'one'}.`;
  chrome.notifications.create(`woke:${first.id}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: tabs.length === 1 ? 'A snoozed tab is back' : 'Snoozed tabs are back',
    message: message.slice(0, 180),
    contextMessage: 'Homebase · click to open',
  });
}

chrome.notifications.onClicked.addListener(async (id) => {
  if (id.startsWith('goal:')) {
    chrome.notifications.clear(id);
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] }).catch(() => null);
    if (win) { await showDashboardIn(win.id); await chrome.windows.update(win.id, { focused: true }); }
    return;
  }
  if (!id.startsWith('woke:')) return;
  chrome.notifications.clear(id);
  const tab = await chrome.tabs.get(Number(id.slice(5))).catch(() => null);
  if (!tab) return;
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
});

// ---------- Time tracking ----------
// We remember which site is in front and when it got there. Every time that
// changes (or once a minute), the elapsed time is added to today's total.

let queue = Promise.resolve();
const serial = (fn) => (queue = queue.then(fn).catch(console.error));

const MAX_SLICE = 3 * 60000; // never count more than 3 min at once (e.g. after sleep)

async function flush(nextDomain) {
  const { track } = await chrome.storage.session.get('track');
  const now = Date.now();
  if (track?.domain) {
    const delta = Math.min(now - track.start, MAX_SLICE);
    if (delta > 1000) {
      await update('timeStats', (stats) => {
        const day = (stats[todayKey()] ??= {});
        day[track.domain] = (day[track.domain] || 0) + delta;
        const days = Object.keys(stats).sort();
        while (days.length > 14) delete stats[days.shift()]; // keep two weeks
      });
    }
  }
  await chrome.storage.session.set({ track: nextDomain ? { domain: nextDomain, start: now } : null });
}

async function refreshTracking() {
  let domain = null;
  const state = await chrome.idle.queryState(60);
  // "Idle" means no keyboard or mouse for a minute. A video or call playing
  // in the tab in front still counts as time on that site; a locked screen never does.
  if (state !== 'locked') {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (tab && isWebUrl(tab.url) && (state === 'active' || tab.audible)) {
      const win = await chrome.windows.get(tab.windowId);
      if (win.focused) domain = hostOf(tab.url);
    }
  }
  await flush(domain);
}

const track = () => { serial(refreshTracking); serial(checkGoals); };
chrome.tabs.onActivated.addListener(track);
chrome.tabs.onUpdated.addListener((_id, change, tab) => { if ((change.url || 'audible' in change) && tab.active) track(); });
chrome.windows.onFocusChanged.addListener(track);
chrome.idle.onStateChanged.addListener(track);

// ---------- Sync (off unless you turn it on; see lib/sync-chrome.js) ----------

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local') onLocalChange(changes).catch(console.error);
  if (area === 'sync') onSyncChange(changes).catch(console.error);
});

