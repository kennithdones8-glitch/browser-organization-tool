import { get, el, todayKey, fmtDuration } from '../lib/store.js';
import { limitMs, grantExtra } from '../lib/goals.js';
import { stopFocus } from '../lib/focus.js';
import { hydrateIcons } from '../lib/ui.js';
import { mountScene } from '../lib/scene.js';
import { loadSceneWeather } from '../lib/weather.js';

const $ = (s) => document.querySelector(s);
mountScene($('#scene'), { mode: await get('sceneMode'), weather: await loadSceneWeather() });
hydrateIcons();

const site = new URLSearchParams(location.search).get('site') || 'This site';
const dashboard = () => { location.href = chrome.runtime.getURL('newtab/newtab.html'); };
// The page you were heading to comes last in the address, after "&from=".
const raw = location.href.split('&from=')[1] || '';
const from = /^https?:\/\//.test(raw) ? raw : `https://${site}`;
$('#headline').replaceChildren(el('em', {}, site), document.createElement('br'), 'can wait.');

$('#back').addEventListener('click', dashboard);
$('#end').addEventListener('click', async () => {
  if (confirm('End your focus session early?')) { await stopFocus(); showDone(); }
});

let timer;
function showDone() {
  clearInterval(timer);
  $('#tag').querySelector('span').textContent = 'Session complete';
  $('#headline').replaceChildren('Nicely done.');
  $('#sub').textContent = `${site} is unblocked again.`;
  $('#countdown').textContent = '';
  $('#bar').hidden = true;
  $('#actions').replaceChildren(
    el('a', { class: 'primary', href: from }, raw ? 'Back to your page' : `Continue to ${site}`),
    el('button', { class: 'quiet', onclick: dashboard }, 'Dashboard'));
}

// Daily limit reached (rather than focus mode): show "done for today" instead.
if (new URLSearchParams(location.search).get('reason') === 'limit') {
  const [goals, extraAll] = await Promise.all([get('timeGoals'), get('goalExtra')]);
  const goal = goals.find((g) => g.domain === site);
  const limit = goal ? limitMs(goal, extraAll[todayKey()]) : 0;
  document.title = 'Daily limit';
  $('#tag').querySelector('span').textContent = 'Daily limit';
  $('#headline').replaceChildren(el('em', {}, site), document.createElement('br'), 'is done for today.');
  $('#sub').textContent = `You’ve used your ${limit ? fmtDuration(limit) : 'time'} today. It opens again at midnight.`;
  $('#bar').hidden = true;
  const untilMidnight = () => {
    const m = new Date(); m.setHours(24, 0, 0, 0);
    const mins = Math.ceil((m - Date.now()) / 60000);
    $('#countdown').textContent = `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
    if (mins <= 0) location.href = from;
  };
  untilMidnight();
  setInterval(untilMidnight, 15000);
  $('#countdown').after(el('p', { class: 'until' }, 'until midnight'));
  $('#actions').replaceChildren(
    el('button', { class: 'primary', onclick: dashboard }, 'Back to dashboard'),
    el('button', { class: 'quiet', onclick: async () => {
      await grantExtra(site, 10);
      location.href = from;
    } }, '10 more minutes'));
} else {
  showFocus(await get('focus'));
}

function showFocus(focus) {
  const total = Math.max(1, focus.endsAt - (focus.startedAt || focus.endsAt - 25 * 60000));
  function tick() {
    const left = focus.endsAt - Date.now();
    if (!focus.active || left <= 0) return showDone();
    const s = Math.ceil(left / 1000);
    $('#countdown').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    $('#bar').firstElementChild.style.width = `${(1 - left / total) * 100}%`;
  }
  timer = setInterval(tick, 1000);
  tick();
  // Focus can end elsewhere (the popup, the dashboard, the timer in the background).
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.focus) { focus = changes.focus.newValue || { active: false, endsAt: 0 }; tick(); }
  });
}
