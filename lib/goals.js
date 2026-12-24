// Daily time limits ("no more than 1 hour of YouTube a day").
// The background worker calls checkGoals() every minute, right after it adds up
// your time. It sends a heads-up when 10 minutes are left, another when you hit
// the limit, and (if you asked for it) blocks the site until midnight.
import { get, set, hostOf, todayKey, fmtDuration } from './store.js';
import { matchesSite } from './focus.js';

const RULE_BASE = 2000; // focus mode uses 1000+, so the two never clash
const MIN = 60000;

export const limitPage = (site) => `/blocked/blocked.html?reason=limit&site=${encodeURIComponent(site)}`;

// Time spent today on a site, including its sub-sites (m.youtube.com counts as youtube.com).
export function usedOn(day = {}, domain) {
  let ms = 0;
  for (const [host, t] of Object.entries(day)) if (matchesSite(host, domain)) ms += t;
  return ms;
}

export const limitMs = (goal, extraToday = {}) => goal.minutes * MIN + (extraToday[goal.domain] || 0);
export const warnAt = (goal) => Math.min(10 * MIN, goal.minutes * MIN * 0.25); // heads-up this long before the limit

// Where each goal stands today: [{goal, used, limit, left, state: 'ok' | 'near' | 'over'}]
export function goalStatus(goals, stats, extraAll) {
  const today = todayKey();
  const day = stats[today] || {};
  const extra = extraAll[today] || {};
  return goals.map((goal) => {
    const used = usedOn(day, goal.domain);
    const limit = limitMs(goal, extra);
    const left = limit - used;
    return { goal, used, limit, left, state: left <= 0 ? 'over' : left <= warnAt(goal) ? 'near' : 'ok' };
  });
}

export async function checkGoals() {
  const [goals, stats, extraAll, alerts] = await Promise.all([get('timeGoals'), get('timeStats'), get('goalExtra'), get('goalAlerts')]);
  const today = todayKey();
  const sent = alerts.day === today ? { ...alerts.sent } : {};
  const status = goalStatus(goals, stats, extraAll);

  for (const s of status) {
    const d = s.goal.domain;
    if (s.state === 'over' && sent[d] !== 'over') {
      notify(d, `Time’s up for ${d}`, s.goal.block
        ? `You’ve used your ${fmtDuration(s.limit)} for today. It’s blocked until midnight.`
        : `You’ve used your ${fmtDuration(s.limit)} for today.`);
      sent[d] = 'over';
    } else if (s.state === 'near' && !sent[d]) {
      notify(d, `${fmtDuration(s.left)} of ${d} left today`, `Your daily limit is ${fmtDuration(s.limit)}.`);
      sent[d] = 'near';
    }
  }
  if (JSON.stringify(sent) !== JSON.stringify(alerts.sent) || alerts.day !== today) await set('goalAlerts', { day: today, sent });

  await applyLimitRules(status.filter((s) => s.state === 'over' && s.goal.block).map((s) => s.goal.domain));
}

function notify(domain, title, message) {
  chrome.notifications.create(`goal:${domain}:${Date.now()}`, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title,
    message,
    contextMessage: 'Homebase · daily limits',
  });
}

// Keep Chrome's block list in step with which sites are over their limit.
export async function applyLimitRules(sites) {
  const existing = (await chrome.declarativeNetRequest.getDynamicRules()).filter((r) => r.id >= RULE_BASE && r.id < RULE_BASE + 1000);
  const before = existing.map((r) => r.condition.requestDomains?.[0]).sort().join(',');
  if (before === [...sites].sort().join(',')) return;
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: existing.map((r) => r.id),
    addRules: sites.map((site, i) => ({
      id: RULE_BASE + i,
      priority: 1,
      // Remember the page you were going to (after &from=), so "10 more minutes" can take you there.
      action: { type: 'redirect', redirect: { regexSubstitution: `${chrome.runtime.getURL(limitPage(site))}&from=\\0` } },
      condition: { regexFilter: '^https?://.*', requestDomains: [site], resourceTypes: ['main_frame'] },
    })),
  });
  // Pages already open on a newly blocked site go to the "done for today" page.
  const newly = sites.filter((s) => !before.split(',').includes(s));
  if (!newly.length) return;
  for (const t of await chrome.tabs.query({})) {
    const host = hostOf(t.url);
    const site = host && newly.find((s) => matchesSite(host, s));
    if (site) chrome.tabs.update(t.id, { url: `${chrome.runtime.getURL(limitPage(site))}&from=${t.url}` });
  }
}

// "Give me 10 more minutes": raises today's limit for that site only.
export async function grantExtra(domain, minutes = 10) {
  const today = todayKey();
  const [goals, stats, extraAll] = await Promise.all([get('timeGoals'), get('timeStats'), get('goalExtra')]);
  const day = { ...(extraAll[today] || {}) };
  const s = goalStatus(goals.filter((g) => g.domain === domain), stats, extraAll)[0];
  // Enough to leave `minutes` from now, even if you were already well over.
  day[domain] = (day[domain] || 0) + minutes * MIN + Math.max(0, -(s?.left ?? 0));
  await set('goalExtra', { [today]: day }); // older days are dropped
  const alerts = await get('goalAlerts');
  if (alerts.day === today && alerts.sent[domain] === 'over') {
    alerts.sent[domain] = 'near'; // so you're told again when the extra time runs out
    await set('goalAlerts', alerts);
  }
  // Let the background worker apply it (it owns notifications and block rules).
  await chrome.runtime.sendMessage({ type: 'checkGoals' });
}
