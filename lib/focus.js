// Focus mode: while active, blocked sites redirect to blocked/blocked.html.
// Blocking uses Chrome's declarativeNetRequest rules, which the browser applies itself,
// so it works even while the background script is asleep.
import { get, set, hostOf } from './store.js';

const RULE_BASE = 1000;

const blockedPage = (site) => `/blocked/blocked.html?site=${encodeURIComponent(site)}`;

export const matchesSite = (host, site) => host === site || host.endsWith('.' + site);

export async function applyRules(sites) {
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const addRules = sites.map((site, i) => ({
    id: RULE_BASE + i,
    priority: 1,
    action: { type: 'redirect', redirect: { extensionPath: blockedPage(site) } },
    condition: { requestDomains: [site], resourceTypes: ['main_frame'] },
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
  await set('focus', { active: true, endsAt, startedAt: Date.now() });
  await applyRules(sites);
  await chrome.alarms.create('focusEnd', { when: endsAt });
  await chrome.action.setBadgeBackgroundColor({ color: '#e8664f' });
  await chrome.action.setBadgeText({ text: 'F' });

  // Tabs already open on a blocked site get sent to the blocked page too.
  const tabs = await chrome.tabs.query({});
  for (const t of tabs) {
    const host = hostOf(t.url);
    const site = host && sites.find((s) => matchesSite(host, s));
    if (site) chrome.tabs.update(t.id, { url: chrome.runtime.getURL(blockedPage(site)) });
  }
}

export async function stopFocus() {
  await set('focus', { active: false, endsAt: 0, startedAt: 0 });
  await applyRules([]);
  await chrome.alarms.clear('focusEnd');
  await chrome.action.setBadgeText({ text: '' });
}

export async function setBlockedSites(sites) {
  await set('blockedSites', sites);
  const focus = await get('focus');
  if (focus.active) await applyRules(sites);
}
