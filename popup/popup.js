import { get, addReadLater, hostOf, isWebUrl, el } from '../lib/store.js';
import { findDuplicates, closeDuplicates, saveWindowSession, groupBySite } from '../lib/tabs.js';
import { startFocus, stopFocus } from '../lib/focus.js';
import { icon, hydrateIcons, siteIcon } from '../lib/ui.js';
import { mountScene } from '../lib/scene.js';
import { loadSceneWeather } from '../lib/weather.js';
import { snoozeOptions, fmtWake } from '../lib/snooze.js';

const $ = (s) => document.querySelector(s);
mountScene($('#scene'), { parallax: false, life: false, mode: await get('sceneMode'), weather: await loadSceneWeather() });
hydrateIcons();

$('#time').textContent = new Date().toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

const label = (btn, text) => { btn.querySelector('span').textContent = text; };

// Current page
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const savable = isWebUrl(tab?.url);

$('#page-title').textContent = savable ? tab.title : 'This page can’t be saved';
$('#page-host').textContent = savable ? hostOf(tab.url) : 'Only regular web pages can be saved for later.';
$('#page-icon').append(savable ? siteIcon(tab.url, 22) : icon('globe', 20));
for (const id of ['#save', '#save-close', '#note', '#snooze-open']) $(id).disabled = !savable;

async function save(closeAfter) {
  const added = await addReadLater({ url: tab.url, title: tab.title, note: $('#note').value.trim() });
  label($('#save'), added ? 'Saved ✓' : 'Already saved');
  if (closeAfter) await chrome.tabs.remove(tab.id);
  setTimeout(() => window.close(), 650);
}
$('#save').addEventListener('click', () => save(false));
$('#save-close').addEventListener('click', () => save(true));
$('#note').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); save(false); } });

// Snooze: close this tab and have it reopen later
function showSnooze(show) {
  $('#save-view').hidden = show;
  $('#snooze-view').hidden = !show;
  if (show) $('#snooze-grid button')?.focus();
  else $('#note').focus();
}
$('#snooze-open').addEventListener('click', () => showSnooze(true));
$('#snooze-back').addEventListener('click', () => showSnooze(false));

async function snooze(wakeAt) {
  const res = await chrome.runtime.sendMessage({ type: 'snooze', tabId: tab.id, wakeAt, delay: 900 });
  if (!res?.ok) return;
  $('#snooze-view').replaceChildren(el('div', { class: 'snooze-done' },
    icon('snooze', 26),
    el('div', {}, el('b', {}, 'Snoozed'), el('span', {}, `Back ${fmtWake(wakeAt).replace(/^(Today|Tomorrow)/, (w) => w.toLowerCase())}`))));
  setTimeout(() => window.close(), 900);
}

// "9:51 PM" today, otherwise "Fri, 9:00 AM"
function shortWake(ts) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(undefined, { weekday: 'short' })}, ${time}`;
}

$('#snooze-grid').append(...snoozeOptions().map((o) =>
  el('button', { type: 'button', onclick: () => snooze(o.at) },
    el('b', {}, o.label),
    el('small', {}, shortWake(o.at)))));

// Pick-a-time: defaults to tomorrow 9 AM, can't be in the past.
const localValue = (d) => new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const tomorrow9 = new Date(); tomorrow9.setDate(tomorrow9.getDate() + 1); tomorrow9.setHours(9, 0, 0, 0);
$('#snooze-at').value = localValue(tomorrow9);
$('#snooze-at').min = localValue(new Date());
$('#snooze-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const at = new Date($('#snooze-at').value).getTime();
  if (at > Date.now()) snooze(at);
});

// Tab tools
const dups = await findDuplicates();
$('#dups').disabled = !dups.length;
label($('#dups'), dups.length ? `Close ${dups.length} duplicate${dups.length === 1 ? '' : 's'}` : 'No duplicates');
$('#dups').addEventListener('click', async () => {
  await closeDuplicates();
  label($('#dups'), 'Closed ✓');
  $('#dups').disabled = true;
});
$('#session').addEventListener('click', async () => {
  const s = await saveWindowSession();
  label($('#session'), s ? `Saved ${s.tabs.length} tabs` : 'No web pages');
});
$('#group').addEventListener('click', async () => {
  const n = await groupBySite();
  label($('#group'), n ? `Made ${n} group${n === 1 ? '' : 's'}` : 'Nothing to group');
});

// Focus
async function renderFocus() {
  const focus = await get('focus');
  const box = $('#focus');
  if (focus.active && focus.endsAt > Date.now()) {
    const mins = Math.ceil((focus.endsAt - Date.now()) / 60000);
    box.replaceChildren(
      icon('target', 22),
      el('div', { class: 'label' }, el('b', {}, `${mins} min left`), el('span', {}, 'Distractions are blocked')),
      el('button', { class: 'small', onclick: async () => { await stopFocus(); renderFocus(); } }, 'End'));
  } else {
    box.replaceChildren(
      icon('target', 22),
      el('div', { class: 'label' }, el('b', {}, 'Focus for 25 min'), el('span', {}, 'Blocks your distracting sites')),
      el('button', { class: 'primary small', onclick: async () => { await startFocus(25); renderFocus(); } }, 'Start'));
  }
}
renderFocus();

$('#open-dash').addEventListener('click', (e) => {
  e.preventDefault();
  chrome.tabs.create({});
  window.close();
});

if (savable) $('#note').focus();
