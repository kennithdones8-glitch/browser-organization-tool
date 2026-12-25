// Focus mode: while active, blocked sites redirect to blocked/blocked.html.
// Blocking uses Chrome's declarativeNetRequest rules, which the browser applies itself,
// so it works even while the background script is asleep.
import { get, set, hostOf } from './store.js';
import { logFocus } from './analytics-store.js';

const RULE_BASE = 1000;

const blockedPage = (site) => `/blocked/blocked.html?site=${encodeURIComponent(site)}`;

export const matchesSite = (host, site) => host === site || host.endsWith('.' + site);

export async function applyRules(sites) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = sites.map((site, i) => ({
    id: RULE_BASE + i,
    priority: 1,
    // Remember the page you were going to (after &from=), so you can go back when focus ends.
    action: { type: 'redirect', redirect: { regexSubstitution: `${chrome.runtime.getURL(blockedPage(site))}&from=\\0` } },
    condition: { regexFilter: '^https?://.*', requestDomains: [site], resourceTypes: ['main_frame'] },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    // Only focus mode's own rules (1000–1999); daily limits keep theirs.
    removeRuleIds: existing.filter((r) => r.id >= RULE_BASE && r.id < RULE_BASE + 1000).map((r) => r.id),
    addRules,
  });
}

export async function startFocus(minutes) {
  const sites = await get('blockedSites');
  const endsAt = Date.now() + minutes * 60000;
  await set('focus', { active: true, endsAt, startedAt: Date.now(), plannedMin: minutes });
  await applyRules(sites);
  await chrome.alarms.create('focusEnd', { when: endsAt });
  await chrome.action.setBadgeBackgroundColor({ color: '#e8664f' });
  await chrome.action.setBadgeText({ text: 'F' });

  // Tabs already open on a blocked site get sent to the blocked page too.
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    const host = hostOf(t.url);
    const site = host && sites.find((s) => matchesSite(host, s));
    if (site) chrome.tabs.update(t.id, { url: `${chrome.runtime.getURL(blockedPage(site))}&from=${t.url}` });
  }
}

export async function stopFocus() {
  await logFocus(await get('focus')).catch(console.error); // keep a record for your weekly review
  await set('focus', { active: false, endsAt: 0, startedAt: 0 });
  await applyRules([]);
  await chrome.alarms.clear('focusEnd');
  await chrome.action.setBadgeText({ text: '' });
}

// Makes Chrome's state match what's stored. Chrome can drop the end-of-focus
// timer (on restart or update), so this runs every minute and whenever the
// background wakes up: an expired session ends, a running one gets its timer
// and block rules back, and no stray focus rules are left behind.
export async function reconcileFocus() {
  const focus = await get('focus');
  if (focus.active && focus.endsAt <= Date.now()) return stopFocus();
  const rules = (await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => r.id >= RULE_BASE && r.id < RULE_BASE + 1000);
  if (!focus.active) {
    if (rules.length) await applyRules([]);
    return;
  }
  const sites = await get('blockedSites');
  const have = rules.map((r) => r.condition.requestDomains?.[0]).sort().join(',');
  if (have !== [...sites].sort().join(',')) await applyRules(sites);
  if (!(await chrome.alarms.get('focusEnd'))) await chrome.alarms.create('focusEnd', { when: focus.endsAt });
}

export async function setBlockedSites(sites) {
  await set('blockedSites', sites);
  const focus = await get('focus');
  if (focus.active) await applyRules(sites);
}
