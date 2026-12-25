// The new-tab dashboard. Each panel has a render function that reads from
// storage and redraws itself. When storage changes (from this page, the popup,
// or another tab), the matching panel redraws automatically.
import { get, set, update, withLock, uid, hostOf, todayKey, normalizeSite, el, timeAgo, fmtDuration } from '../lib/store.js';
import { findDuplicates, closeDuplicates, saveWindowSession, restoreSession, groupBySite } from '../lib/tabs.js';
import { startFocus, stopFocus, setBlockedSites } from '../lib/focus.js';
import { icon, hydrateIcons, siteIcon } from '../lib/ui.js';
import { mountScene, PLACES } from '../lib/scene.js';
import { MODES, SEASONS, seasonOf, rgba } from '../lib/sky-time.js';
import { fmtWake, removeSnoozed } from '../lib/snooze.js';
import { goalStatus } from '../lib/goals.js';
import { MAIN_NOTE, tagsOf, noteName, sortNotes, makeNote, appendLine } from '../lib/notes.js';
import { rank } from '../lib/search.js';
import { PANELS, normalizeLayout, movePanel, placePanel, hidePanel, showPanel, findPanel, ACCENTS, GLASS } from '../lib/layout.js';
import { weekReview, change, addDays, keyOf } from '../lib/analytics.js';
import { countTask, rollup } from '../lib/analytics-store.js';
import { FILE_KEYS } from '../lib/sync-core.js';
import { aiReady, modelStatus, downloadModel, ask, summarize as summarizeText, pageText } from '../lib/ai.js';
import { briefingFacts, briefingPrompt, BRIEFING_SYSTEM, TASKS_SYSTEM, TASKS_SCHEMA, tasksPrompt, tasksToOrganize, checkSuggestions, WEEK_SYSTEM } from '../lib/briefing.js';
import { syncSettings } from '../lib/sync-chrome.js';
import { syncNow, chooseFolder, reconnect, disconnectFolder, folderAccess } from '../lib/sync-file.js';
import { parseTask, describe, fmtDue, nextDue, taskView, projectsOf, REPEAT_LABEL } from '../lib/tasks.js';
import { STUDIO, refreshChannel, nowLine, fmtCount } from '../lib/channel.js';
import { matchCommands } from '../lib/commands.js';
import { migrate, getSnapshot, restoreSnapshot } from '../lib/migrate.js';
import { exportData, backupFileName, parseBackup, summarize, importData } from '../lib/backup.js';
import { refreshWeather, sceneWeather, loadSceneWeather, searchPlaces, fmtTemp, defaultUnits, WEATHER_ICON } from '../lib/weather.js';

const $ = (s) => document.querySelector(s);

// Panels pick up a tint that matches the sky (bluer by day, deeper at night).
let glassScale = 1; // from the theme: clear, normal or solid panels
let lastSky = null;
function applySkyTheme(state) {
  lastSky = state;
  const [r, g, b, a] = state.palette.glass;
  document.documentElement.style.setProperty('--glass', rgba([r, g, b, Math.min(0.94, a * glassScale)]));
  document.documentElement.dataset.phase = state.phase;
  renderSceneButton(state);
}

hydrateIcons();

function debounce(fn, ms) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

const iconBtn = (name, title, onclick) =>
  el('button', { class: 'quiet round', title, 'aria-label': title, onclick }, icon(name, 16));

const empty = (headline, text) => el('p', { class: 'empty' }, el('em', {}, headline), text);

function flash(button, text, ms = 1800) {
  const label = button.querySelector('span') || button;
  const original = label.textContent;
  label.textContent = text;
  setTimeout(() => (label.textContent = original), ms);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- Toasts: "Removed · Undo", and problems you should know about ----------

let toastTimer;
function toast(text, { action, error = false, ms = 6000 } = {}) {
  $('.toast')?.remove();
  clearTimeout(toastTimer);
  const box = el('div', { class: `toast${error ? ' error' : ''}`, role: error ? 'alert' : 'status' },
    el('span', {}, text),
    action && el('button', { class: 'quiet small', onclick: async () => { box.remove(); await action.run(); } }, action.label),
    el('button', { class: 'quiet round', title: 'Dismiss', 'aria-label': 'Dismiss', onclick: () => box.remove() }, icon('x', 14)));
  (document.querySelector('dialog[open]') || document.body).append(box); // inside an open window, or it couldn't be clicked
  toastTimer = setTimeout(() => box.remove(), ms);
}

// Redraws a window's contents, keeping a message that's showing in it.
function refill(dialog, ...children) {
  const t = dialog.querySelector(':scope > .toast');
  dialog.replaceChildren(...children.filter((c) => c != null && c !== false));
  if (t) dialog.append(t);
}

// Removes items from a list with `change`, then offers to put them back.
async function withUndo(key, change, message, after) {
  let before = [];
  const next = await update(key, (list) => { before = structuredClone(list); return change(list); });
  const kept = new Set(next.map((x) => x.id));
  const gone = before.map((item, index) => ({ item, index })).filter(({ item }) => !kept.has(item.id));
  if (!gone.length) return;
  toast(message(gone.length, gone[0].item), {
    action: {
      label: 'Undo',
      run: async () => {
        await update(key, (list) => {
          for (const { item, index } of gone) if (!list.some((x) => x.id === item.id)) list.splice(Math.min(index, list.length), 0, item);
          if (key === 'snoozed') list.sort((a, b) => a.wakeAt - b.wakeAt);
        });
        after?.();
      },
    },
  });
  after?.();
}
const short = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Anything that goes wrong without being handled (most likely: storage full).
window.addEventListener('unhandledrejection', (e) => {
  const msg = String(e.reason?.message || e.reason || '');
  console.error(e.reason);
  toast(/quota/i.test(msg)
    ? 'Homebase’s storage is full, so that change wasn’t saved. Back up to a file, then clear out old saved pages or windows.'
    : `Something went wrong: ${short(msg, 120)}`, { error: true, ms: 12000 });
});

// ---------- Clock, date, greeting ----------

function renderClock() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).formatToParts(now);
  $('#clock-time').textContent = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  $('#clock-period').textContent = parts.find((p) => p.type === 'dayPeriod')?.value ?? '';
  $('#date').textContent = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const h = now.getHours();
  $('#greeting').textContent =
    h < 5 ? 'Still up? The stars are out.' :
    h < 12 ? 'Good morning.' :
    h < 17 ? 'Good afternoon.' :
    h < 21 ? 'Good evening.' : 'A quiet night.';
}

// ---------- Scene picker: follow the time of day, or pin a favorite ----------

const PHASE_ICON = { night: 'moon', dusk: 'horizon', dawn: 'horizon', sunrise: 'horizon', sunset: 'horizon', day: 'sun' };
const MODE_ICON = { auto: 'auto', dawn: 'horizon', day: 'sun', sunset: 'horizon', night: 'moon' };
const PHASE_NAME = { night: 'Night', dusk: 'Dusk', dawn: 'Dawn', sunrise: 'Sunrise', sunset: 'Golden hour', day: 'Daytime' };

function renderSceneButton(state) {
  const btn = $('#scene-btn');
  btn.replaceChildren(icon(PHASE_ICON[state.phase] || 'sun', 18));
  btn.title = `Scene: ${PHASE_NAME[state.phase] || ''}`;
}

async function renderSceneMenu() {
  const mode = await get('sceneMode');
  const menu = $('#scene-menu');
  const option = (key) => el('button', {
    role: 'menuitemradio', 'aria-checked': String(mode === key),
    onclick: () => { set('sceneMode', key); closeSceneMenu(); },
  }, icon(MODE_ICON[key], 17), MODES[key], mode === key && el('span', { class: 'tick' }, icon('check', 15)));
  const now = scene.state;
  menu.replaceChildren(
    el('div', { class: 'menu-title' }, 'Scene'),
    el('div', { class: 'menu-sub' }, `Right now: ${PHASE_NAME[now.phase]}${now.weather ? `, ${now.weather.label.toLowerCase()}` : ''}`),
    option('auto'),
    el('hr'),
    ...['dawn', 'day', 'sunset', 'night'].map(option),
    el('hr'),
    await placeSection(),
    el('button', { role: 'menuitem', onclick: () => { closeSceneMenu(); setCustomizing(true); } }, icon('panels', 17), 'Customize layout & colors…'),
    el('button', { role: 'menuitem', onclick: () => { closeSceneMenu(); openSync(); } }, icon('repeat', 17), 'Sync between computers…'),
    el('button', { role: 'menuitem', onclick: () => { closeSceneMenu(); openBrief(); } }, icon('sun', 17), 'Today’s briefing'),
    el('button', { role: 'menuitem', onclick: () => { closeSceneMenu(); openAI(); } }, icon('sparkle', 17), 'Smart features…'),
    el('hr'),
    await weatherSection(),
    el('hr'),
    await startupOption(),
    el('hr'),
    await dataSection(),
    versionLine());
}

// ---------- Your data: back up to a file, restore from one ----------

let restoreState = null; // {backup, lines} while you look at what a file holds, or {error}
let restoreDone = '';

const fileInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const backup = parseBackup(await file.text());
    const current = await chrome.storage.local.get(null);
    restoreState = { backup, lines: summarize(backup.data, current) };
  } catch (err) {
    restoreState = { error: err.message };
  }
  restoreDone = '';
  openSceneMenu();
} });
document.body.append(fileInput);

async function downloadBackup() {
  const blob = new Blob([JSON.stringify(await exportData(), null, 2)], { type: 'application/json' });
  const a = el('a', { href: URL.createObjectURL(blob), download: backupFileName() });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function runRestore(mode) {
  if (mode === 'replace' && !confirm('Replace everything in Homebase with this backup?\n\nYour current data is kept, so you can undo this from the same menu.')) return;
  const { backup } = restoreState;
  restoreState = null;
  await importData(backup, mode);
  restoreDone = mode === 'replace' ? 'Restored. Homebase now matches the backup.' : 'Merged. New items from the backup were added.';
  renderSceneMenu();
}

// Off by default: then site icons come only from Chrome's own store.
async function googleIconsOption() {
  const on = await get('googleIcons');
  return el('button', {
    role: 'menuitemcheckbox', 'aria-checked': String(on),
    title: 'Icons for sites Chrome has no icon for come from Google, which then sees those sites’ addresses. When off, they show as a colored letter.',
    onclick: async () => { await set('googleIcons', !on); renderSceneMenu(); }, // icons redraw via the googleIcons renderer
  }, icon('globe', 17), 'Get missing icons from Google', on && el('span', { class: 'tick' }, icon('check', 15)));
}

async function dataSection() {
  const box = el('div', { class: 'wx data' }, el('div', { class: 'menu-section' }, 'Your data'));
  if (restoreState?.error) {
    box.append(el('div', { class: 'wx-text wx-error' }, restoreState.error),
      el('button', { onclick: () => { restoreState = null; renderSceneMenu(); } }, icon('x', 17), 'Close'));
    return box;
  }
  if (restoreState) {
    const { backup, lines } = restoreState;
    const when = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'an unknown date';
    box.append(
      el('div', { class: 'wx-text' }, `Backup from ${when}:`),
      el('ul', { class: 'restore-list' }, ...(lines.length ? lines.map((l) => el('li', {}, l.text, l.added ? el('small', {}, l.key === 'notes' ? ' · added below yours' : ` · ${l.added} new`) : '')) : [el('li', {}, 'No lists or notes, just settings.')])),
      el('div', { class: 'restore-actions' },
        el('button', { class: 'primary small', title: 'Add what’s new in the backup and keep everything you have', onclick: () => runRestore('merge') }, 'Merge'),
        el('button', { class: 'quiet small', title: 'Make Homebase exactly what the backup holds', onclick: () => runRestore('replace') }, 'Replace'),
        el('button', { class: 'quiet small', onclick: () => { restoreState = null; renderSceneMenu(); } }, 'Cancel')));
    return box;
  }
  const undo = await getSnapshot('pre-import');
  box.append(...[
    restoreDone && el('div', { class: 'wx-text' }, restoreDone),
    el('button', { onclick: downloadBackup }, icon('download', 17), 'Back up to a file'),
    el('button', { onclick: () => fileInput.click() }, icon('upload', 17), 'Restore from a file…'),
    await googleIconsOption(),
    undo && el('button', {
      title: `Put back what you had before the restore on ${new Date(undo.at).toLocaleString()}`,
      onclick: async () => {
        if (!confirm('Undo the last restore? Homebase goes back to how it was just before it.')) return;
        await restoreSnapshot('pre-import');
        await chrome.storage.local.remove('backup:pre-import');
        await chrome.runtime.sendMessage({ type: 'reconcile' }).catch(() => {});
        restoreDone = 'Undone. Your data is back to how it was.';
        renderSceneMenu();
      },
    }, icon('undo', 17), 'Undo last restore')].filter(Boolean));
  return box;
}

// Open the dashboard every time Chrome starts (on by default).
async function startupOption() {
  const on = await get('openOnStartup');
  return el('button', {
    role: 'menuitemcheckbox', 'aria-checked': String(on),
    onclick: async () => { await set('openOnStartup', !on); renderSceneMenu(); },
  }, icon('mountain', 17), 'Open when Chrome starts', on && el('span', { class: 'tick' }, icon('check', 15)));
}
const versionLine = () => el('div', { class: 'menu-version' }, `Homebase ${chrome.runtime.getManifest().version}`);

// This page is showing, so Chrome's launch doesn't need to open another one.
chrome.storage.session.set({ dashboardShown: true }).catch(() => {});

// ---------- Weather: real rain, snow, fog and clouds in the scene ----------

const wxOverride = new URLSearchParams(location.search).get('weather') || undefined; // e.g. ?weather=snow
let wxError = null;
let wxEditing = false;

const wxIcon = (wx) => {
  const night = ['night', 'dusk'].includes(scene.state.phase);
  return wx.kind === 'clear' && night ? 'moon' : WEATHER_ICON[wx.kind];
};

async function weatherSection() {
  const [settings, weather] = await Promise.all([get('weatherSettings'), get('weather')]);
  const units = settings.units || defaultUnits();
  const box = el('div', { class: 'wx' }, el('div', { class: 'menu-section' }, 'Weather'));

  if (!settings.place || wxEditing) {
    const list = el('div', { class: 'place-list' });
    const search = debounce(async (q) => {
      if (q.trim().length < 2) return list.replaceChildren();
      try {
        const places = await searchPlaces(q.trim());
        list.replaceChildren(...(places.length ? places.map((p) => el('button', {
          onclick: async () => {
            wxEditing = false;
            await set('weatherSettings', { ...settings, enabled: true, place: p });
            renderSceneMenu();
            updateWeather(true);
          },
        }, p.name, el('small', {}, p.region))) : [el('div', { class: 'wx-text' }, 'No places found. Try a nearby city.')]));
      } catch {
        list.replaceChildren(el('div', { class: 'wx-text wx-error' }, 'Couldn’t search right now. Check your connection.'));
      }
    }, 250);
    box.append(
      el('div', { class: 'wx-text' }, 'Show the weather where you are: clouds, rain, snow and fog in the scene, and your exact sunrise and sunset. Only your city is sent to Open-Meteo, a free weather service.'),
      el('input', { placeholder: 'Your city, e.g. Portland', 'aria-label': 'Your city', oninput: (e) => search(e.target.value), autofocus: true }),
      list);
    if (settings.place) box.append(el('button', { onclick: () => { wxEditing = false; renderSceneMenu(); } }, icon('x', 16), 'Keep ' + settings.place.name));
    return box;
  }

  const wx = sceneWeather(settings, weather);
  if (settings.enabled) {
    box.append(wx
      ? el('div', { class: 'wx-now' }, icon(wxIcon(wx), 30), el('b', {}, fmtTemp(weather.tempC, units)),
          el('span', {}, el('strong', {}, wx.label), `${settings.place.name} · updated ${timeAgo(weather.fetched)}`))
      : el('div', { class: `wx-text${wxError ? ' wx-error' : ''}` }, wxError
          ? `Couldn’t get the weather for ${settings.place.name} (${wxError}). Homebase will keep trying.`
          : `Getting the weather for ${settings.place.name}…`));
  } else {
    box.append(el('div', { class: 'wx-text' }, `Weather is off. The scene shows clear skies.`));
  }
  const unitBtn = (u) => el('button', { 'aria-pressed': String(units === u), onclick: async () => { await set('weatherSettings', { ...settings, units: u }); renderSceneMenu(); } }, `°${u}`);
  box.append(el('div', { class: 'wx-row' },
    el('div', { class: 'seg' }, unitBtn('F'), unitBtn('C')),
    el('button', { onclick: () => { wxEditing = true; renderSceneMenu(); } }, 'Change city'),
    el('button', { title: settings.enabled ? 'Turn weather off' : 'Turn weather on', onclick: () => set('weatherSettings', { ...settings, enabled: !settings.enabled }) }, settings.enabled ? 'Turn off' : 'Turn on')));
  return box;
}

async function renderWeather() {
  const [settings, weather] = await Promise.all([get('weatherSettings'), get('weather')]);
  const wx = sceneWeather(settings, weather, wxOverride);
  scene.setWeather(wx);
  const chip = $('#weather-chip');
  chip.hidden = !wx;
  if (wx) {
    const temp = wxOverride ? '' : fmtTemp(weather.tempC, settings.units || defaultUnits());
    chip.replaceChildren(icon(wxIcon(wx), 18), temp && el('b', {}, temp), el('span', {}, wx.label));
    chip.title = wxOverride ? 'Weather preview' : `${settings.place.name} · updated ${timeAgo(weather.fetched)}`;
  }
  const menu = $('#scene-menu');
  if (!menu.hidden && !menu.querySelector('input:focus')) renderSceneMenu();
}

async function updateWeather(force = false) {
  try {
    await refreshWeather(force);
    wxError = null;
  } catch (e) {
    wxError = e.message;
    const menu = $('#scene-menu');
    if (!menu.hidden && !menu.querySelector('input:focus')) renderSceneMenu();
  }
}

$('#weather-chip').addEventListener('click', () => $('#scene-btn').click());

function closeSceneMenu() {
  $('#scene-menu').hidden = true;
  $('#scene-btn').setAttribute('aria-expanded', 'false');
}
async function openSceneMenu() {
  await renderSceneMenu();
  $('#scene-menu').hidden = false;
  $('#scene-btn').setAttribute('aria-expanded', 'true');
}
$('#scene-btn').addEventListener('click', () => ($('#scene-menu').hidden ? openSceneMenu() : closeSceneMenu()));
document.addEventListener('mousedown', (e) => {
  if (!$('#scene-menu').hidden && !e.target.closest('.scene-picker')) closeSceneMenu();
});

async function renderSceneMode() {
  if (!preview) scene.setMode(await get('sceneMode'));
}

// South of the equator (judged from your weather city) the seasons flip.
const isSouthern = async () => ((await get('weatherSettings')).place?.lat ?? 1) < 0;

// ?place=coast&season=winter in the address previews a look without saving it.
const previewLook = Object.fromEntries(['place', 'season'].map((k) => [k, new URLSearchParams(location.search).get(k)]));

async function renderPlace() {
  const [place, season, south] = await Promise.all([get('scenePlace'), get('sceneSeason'), isSouthern()]);
  scene.setPlace(previewLook.place || place);
  scene.setSeason(previewLook.season || season, south);
  if (!$('#scene-menu').hidden) renderSceneMenu();
}

// Where the scene is, and what season it shows: small chips in the menu.
async function placeSection() {
  const [place, season, south] = await Promise.all([get('scenePlace'), get('sceneSeason'), isSouthern()]);
  const chips = (label, options, current, key) => el('div', { class: 'menu-row' },
    el('span', { class: 'menu-label' }, label),
    el('div', { class: 'menu-chips', role: 'radiogroup', 'aria-label': label },
      ...Object.entries(options).map(([k, name]) => el('button', {
        role: 'radio', 'aria-checked': String(current === k), class: 'menu-chip',
        title: k === 'auto' ? `Follow the date (now ${SEASONS[seasonOf(new Date(), south)].toLowerCase()})` : name,
        onclick: () => set(key, k),
      }, k === 'auto' ? 'Auto' : name))));
  return el('div', {},
    chips('Place', PLACES, place, 'scenePlace'),
    chips('Season', SEASONS, season, 'sceneSeason'));
}

// Preview any time of day by opening this page with ?time=HH:MM (e.g. ?time=6:45).
function previewClock() {
  const m = /^(\d{1,2}):(\d{2})$/.exec(new URLSearchParams(location.search).get('time') || '');
  if (!m) return undefined;
  return () => { const d = new Date(); d.setHours(Number(m[1]), Number(m[2]), 0, 0); return d; };
}
const preview = previewClock();
const scene = mountScene($('#scene'), {
  mode: preview ? 'auto' : await get('sceneMode'),
  place: previewLook.place || await get('scenePlace'),
  season: previewLook.season || await get('sceneSeason'),
  southern: await isSouthern(),
  weather: await loadSceneWeather(new URLSearchParams(location.search).get('weather') || undefined),
  onState: applySkyTheme,
  now: preview,
});

// ---------- Zen mode: hide panels to enjoy the view ----------

async function renderZen() {
  const zen = await get('zen');
  document.body.classList.toggle('zen', zen);
  $('#zen-btn').title = zen ? 'Show panels (Z)' : 'Hide panels to enjoy the view (Z)';
}
const toggleZen = async () => set('zen', !(await get('zen')));
$('#zen-btn').addEventListener('click', toggleZen);

// ---------- Quick links dock ----------

let editing = false;
let dragId = null;
let refocusLink = null; // keep focus on a link moved with the arrow keys

async function renderDock() {
  const links = await get('quickLinks');
  const dock = $('#dock');
  dock.classList.toggle('editing', editing);

  const items = links.map((l) => {
    const item = el('a', {
      class: 'dock-item', href: l.url, title: l.url, draggable: editing ? 'true' : 'false',
      onclick: (e) => { if (editing) e.preventDefault(); },
    },
      el('span', { class: 'dock-tile glass' }, siteIcon(l.url, 30)),
      el('span', { class: 'dock-label' }, l.title || hostOf(l.url)),
      editing && el('button', {
        class: 'remove', title: `Remove ${l.title}`, 'aria-label': `Remove ${l.title}`,
        onclick: (e) => { e.preventDefault(); withUndo('quickLinks', (ls) => ls.filter((x) => x.id !== l.id), () => `Removed ${l.title}`); },
      }, icon('x', 12)));
    item.dataset.id = l.id;

    if (editing) {
      // Keyboard alternative to dragging: arrow keys move the focused link.
      item.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const step = e.key === 'ArrowLeft' ? -1 : 1;
        refocusLink = l.id;
        update('quickLinks', (ls) => {
          const i = ls.findIndex((x) => x.id === l.id);
          const j = i + step;
          if (i < 0 || j < 0 || j >= ls.length) return ls;
          [ls[i], ls[j]] = [ls[j], ls[i]];
          return ls;
        });
      });
      item.addEventListener('dragstart', (e) => { dragId = l.id; item.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; });
      item.addEventListener('dragend', () => { dragId = null; renderDock(); });
      item.addEventListener('dragover', (e) => {
        e.preventDefault();
        dock.querySelectorAll('.drop-before').forEach((n) => n.classList.remove('drop-before'));
        if (dragId !== l.id) item.classList.add('drop-before');
      });
      item.addEventListener('drop', (e) => {
        e.preventDefault();
        if (!dragId || dragId === l.id) return;
        update('quickLinks', (ls) => {
          const moving = ls.find((x) => x.id === dragId);
          const rest = ls.filter((x) => x.id !== dragId);
          rest.splice(rest.findIndex((x) => x.id === l.id), 0, moving);
          return rest;
        });
      });
    }
    return item;
  });

  const addTile = el('button', { class: 'dock-item ghost-tile', type: 'button', onclick: openLinkForm },
    el('span', { class: 'dock-tile glass' }, icon('plus', 22)),
    el('span', { class: 'dock-label' }, 'Add'));

  const editTile = el('button', {
    class: 'dock-item ghost-tile', type: 'button',
    onclick: () => { editing = !editing; renderDock(); },
  },
    el('span', { class: 'dock-tile glass' }, icon(editing ? 'check' : 'pencil', 20)),
    el('span', { class: 'dock-label' }, editing ? 'Done' : 'Edit'));

  dock.replaceChildren(...items, addTile, links.length ? editTile : null);
  if (refocusLink) { dock.querySelector(`[data-id="${refocusLink}"]`)?.focus(); refocusLink = null; }
}

function openLinkForm() {
  const form = $('#link-form');
  const dock = $('#dock');
  form.style.top = `${dock.offsetTop + dock.offsetHeight + 12}px`;
  form.hidden = false;
  form.url.focus();
}
function closeLinkForm() {
  $('#link-form').hidden = true;
  $('#link-form').reset();
}
$('#link-cancel').addEventListener('click', closeLinkForm);
$('#link-form').addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLinkForm(); });

$('#link-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  let url = f.url.value.trim();
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  let host;
  try { host = new URL(url).hostname; } catch { f.url.select(); return; }
  if (!host.includes('.')) { f.url.select(); return; }
  const fallback = host.replace(/^www\./, '').split('.')[0];
  const title = f.title.value.trim() || fallback.charAt(0).toUpperCase() + fallback.slice(1);
  await update('quickLinks', (ls) => [...ls, { id: uid(), title, url }]);
  closeLinkForm();
});

// ---------- To-do ----------
// Tasks understand plain words: "Call mom tomorrow #home", "Pay rent every
// month" (see lib/tasks.js). Today shows undated, due and overdue tasks;
// Upcoming shows what's scheduled later; All shows everything.

let editingTask = null; // id of the task whose text is being edited
let flashTask = null;   // id of a task to highlight (picked from search)

const todoHint = $('#todo-hint');
const todoInput = $('#todo-form').text;

todoInput.addEventListener('input', () => {
  const parsed = parseTask(todoInput.value);
  const text = todoInput.value.trim() ? describe(parsed) : '';
  todoHint.textContent = text;
  todoHint.hidden = !text;
});

function dueChip(t) {
  if (!t.due) return null;
  const d = fmtDue(t.due);
  return el('span', { class: `due ${t.done ? '' : d.state}`, title: new Date(t.due + 'T12:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) },
    icon('clock', 12), d.label);
}

async function setTodoFilter(view, project) {
  if (view !== undefined) await set('todoView', view);
  if (project !== undefined) await set('todoProject', project);
}

function taskRow(t) {
  const save = (fn) => update('todos', fn);
  const date = el('input', {
    type: 'date', class: 'todo-date', value: t.due || '', tabindex: '-1', 'aria-hidden': 'true',
    onchange: (e) => save((ts) => { const x = ts.find((y) => y.id === t.id); if (!x) return; if (e.target.value) x.due = e.target.value; else delete x.due; }),
  });
  const title = editingTask === t.id
    ? el('input', {
      class: 'todo-edit', value: t.text, 'aria-label': 'Edit task',
      onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { editingTask = null; renderTodos(); } },
      onblur: (e) => { if (editingTask === t.id) saveEdit(t.id, e.target.value); },
    })
    : el('span', {
      class: 'grow title', tabindex: '0', role: 'button', title: 'Click to edit',
      onclick: () => { editingTask = t.id; renderTodos(); },
      onkeydown: (e) => { if (e.key === 'Enter') { editingTask = t.id; renderTodos(); } },
    }, t.text);
  const meta = (t.due || t.project || t.repeat) && el('div', { class: 'todo-meta' },
    dueChip(t),
    t.repeat && el('span', { class: 'rep', title: REPEAT_LABEL[t.repeat] }, icon('repeat', 12), REPEAT_LABEL[t.repeat]),
    t.project && el('button', { class: 'proj', title: `Show only #${t.project}`, onclick: () => setTodoFilter(undefined, t.project) }, `#${t.project}`));
  return el('li', { class: 'todo' + (t.done ? ' done' : '') + (flashTask === t.id ? ' flash' : ''), 'data-id': t.id },
    el('button', {
      class: 'check', title: t.done ? 'Mark as not done' : 'Mark as done', 'aria-pressed': String(t.done),
      onclick: () => toggleTask(t.id),
    }, icon('check', 13)),
    el('div', { class: 'grow todo-body' }, title, meta),
    el('span', { class: 'row-actions' },
      el('span', { class: 'date-wrap' },
        iconBtn('clock', t.due ? 'Change the date' : 'Add a date', () => { try { date.showPicker(); } catch { date.focus(); } }), date),
      iconBtn('trash', 'Delete task', () => withUndo('todos', (ts) => ts.filter((x) => x.id !== t.id), () => `Deleted “${short(t.text)}”`))));
}

// Ticking off a repeating task brings the next one back, due on its next date.
// Unticking it again takes that next one away (if you haven't touched it).
async function toggleTask(id) {
  let counted = null; // [day, +1 or -1] for the weekly review's task count
  await update('todos', (ts) => {
    const i = ts.findIndex((x) => x.id === id);
    if (i < 0) return;
    const t = ts[i];
    t.done = !t.done;
    if (t.done) {
      t.completedAt = Date.now();
      counted = [todayKey(), 1];
      if (t.repeat) {
        const next = { id: uid(), text: t.text, done: false, created: Date.now(), due: nextDue(t), repeat: t.repeat };
        if (t.project) next.project = t.project;
        t.spawned = next.id;
        ts.splice(i + 1, 0, next);
      }
    } else {
      if (t.completedAt) counted = [new Date(t.completedAt).toLocaleDateString('en-CA'), -1];
      delete t.completedAt;
      const j = t.spawned ? ts.findIndex((x) => x.id === t.spawned && !x.done) : -1;
      if (j >= 0) ts.splice(j, 1);
      delete t.spawned;
    }
  });
  if (counted) await countTask(...counted);
}

async function saveEdit(id, value) {
  editingTask = null;
  const p = parseTask(value);
  if (!p.text) return renderTodos();
  await update('todos', (ts) => {
    const t = ts.find((x) => x.id === id);
    if (!t) return;
    t.text = p.text;
    if (p.due) t.due = p.due;       // typing a new date, tag or repeat changes it;
    if (p.project) t.project = p.project; // otherwise they stay as they were
    if (p.repeat) t.repeat = p.repeat;
  });
  renderTodos();
}

let todoRender = 0; // several redraws can overlap; only the newest one is shown
async function renderTodos() {
  const mine = ++todoRender;
  const [todos, view, wanted] = await Promise.all([get('todos'), get('todoView'), get('todoProject')]);
  if (mine !== todoRender) return;
  const projects = projectsOf(todos);
  const project = projects.includes(wanted) ? wanted : null;

  document.querySelectorAll('.todo-seg button').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === view));
    const n = b.querySelector('.n');
    if (n) { const open = taskView(todos, b.dataset.view, project).filter((t) => !t.done).length; n.textContent = open ? ` ${open}` : ''; }
  });

  const chip = (label, value) => el('button', {
    class: 'proj-filter', 'aria-pressed': String(project === value), onclick: () => setTodoFilter(undefined, value),
  }, label);
  $('#todo-projects').replaceChildren(...(projects.length ? [chip('All projects', null), ...projects.map((p) => chip(`#${p}`, p))] : []));

  const list = taskView(todos, view, project);
  const rows = [];
  let lastDay = null;
  for (const t of list) {
    if (view === 'upcoming' && t.due !== lastDay) {
      lastDay = t.due;
      const { label } = fmtDue(t.due);
      const relative = !/\d/.test(label); // "Tomorrow", "Wed": add the date beside it
      rows.push(el('li', { class: 'day-head' }, label, relative && el('small', {}, new Date(t.due + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))));
    }
    rows.push(taskRow(t));
  }
  $('#todos').replaceChildren(...rows);
  const editor = $('#todos .todo-edit');
  if (editor) { editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length); }
  if (flashTask) {
    const row = $(`#todos [data-id="${flashTask}"]`);
    if (row) { row.scrollIntoView({ block: 'nearest' }); const id = flashTask; setTimeout(() => { if (flashTask === id) flashTask = null; }, 1700); }
  }

  const open = list.filter((t) => !t.done).length;
  $('#todo-count').textContent = list.length ? (open ? `${open} to go` : 'All done') : '';
  $('#todo-clear').hidden = !todos.some((t) => t.done);
  if (!list.length) {
    const tag = project ? ` in #${project}` : '';
    $('#todos').append(
      view === 'upcoming' ? empty(`Nothing scheduled${tag}.`, 'Give a task a date, like “Dentist fri” or “Report next week”.')
        : view === 'all' ? empty(`No tasks${tag}.`, 'Add one above. Try “Pay rent every month”.')
          : empty('A clear list.', 'Add the few things that matter today.'));
  }
}

document.querySelectorAll('.todo-seg button').forEach((b) => b.addEventListener('click', () => setTodoFilter(b.dataset.view)));

// Adds a task from what you typed (or from an already-parsed one, from a command).
async function addTask(input) {
  const p = typeof input === 'string' ? parseTask(input) : input;
  if (!p.text) return null;
  const [view, project] = await Promise.all([get('todoView'), get('todoProject')]);
  const task = { id: uid(), text: p.text, done: false, created: Date.now() };
  if (p.due) task.due = p.due;
  if (p.repeat) task.repeat = p.repeat;
  if (p.project || project) task.project = p.project || project; // added while viewing #work → #work
  await update('todos', (ts) => [...ts, task]);
  return { task, visible: taskView([task], view, project).length > 0 };
}

$('#todo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = e.target.text.value;
  e.target.reset(); // clear it now, so a next task typed quickly isn't wiped later
  todoHint.textContent = '';
  todoHint.hidden = true;
  const added = await addTask(value);
  if (!added) return;
  if (!added.visible) toast(`Added “${short(added.task.text)}” to ${added.task.due ? 'Upcoming' : 'Today'}`);
});
$('#todo-clear').addEventListener('click', () => withUndo('todos', (ts) => ts.filter((t) => !t.done), (n) => `Cleared ${plural(n, 'finished task')}`));
todoHint.hidden = true;

// ---------- Notes ----------
// Several notes; the tabs above the editor switch between them. Any #word is
// a tag you can search for. Notes can be open in several tabs: `synced` is
// what this tab last loaded or saved, so if a note changes somewhere else
// while you have unsaved typing here, you choose which version to keep.

const notesEl = $('#notes');
const titleEl = $('#note-title');
const notesStatus = $('#notes-status');
let currentId = null; // the note in the editor
let synced = null;    // {title, body} as last loaded or saved
let conflict = null;  // the other tab's version, while you decide

const fields = () => ({ title: titleEl.value, body: notesEl.value });
const same = (a, b) => a && b && a.title === b.title && a.body === b.body;
const blank = (n) => !(n.title || '').trim() && !(n.body || '').trim();

async function saveNow() {
  const mine = fields();
  if (conflict || same(mine, synced)) return;
  if (!currentId) {
    if (blank(mine)) return;
    const note = makeNote({ ...mine, id: (await get('notesV2')).length ? undefined : MAIN_NOTE });
    currentId = note.id;
    synced = mine;
    await update('notesV2', (list) => [...list, note]);
    await set('noteCurrent', note.id);
    if (note.id === MAIN_NOTE) await set('notes', mine.body);
    return flashSaved();
  }
  let clash = null;
  await update('notesV2', (list) => {
    const n = list.find((x) => x.id === currentId);
    if (!n) { list.push({ ...makeNote(mine), id: currentId }); return; }
    if (synced && !same(n, synced) && !same(n, mine)) { clash = n; return; }
    Object.assign(n, mine, { tags: tagsOf(`${mine.title} ${mine.body}`), updated: Date.now() });
  });
  if (clash) return showConflict(clash);
  synced = mine;
  if (currentId === MAIN_NOTE) await set('notes', mine.body); // keeps version 1.1 working after a rollback
  flashSaved();
}
const saveNotes = debounce(saveNow, 400);
function flashSaved() {
  notesStatus.textContent = 'Saved';
  setTimeout(() => { if (notesStatus.textContent === 'Saved') notesStatus.textContent = ''; }, 1400);
}
for (const field of [notesEl, titleEl]) field.addEventListener('input', () => { if (!conflict) { notesStatus.textContent = 'Saving…'; saveNotes(); } });

function showConflict(theirs) {
  conflict = theirs;
  notesStatus.textContent = '';
  let bar = $('#notes-conflict');
  if (!bar) { bar = el('div', { id: 'notes-conflict', class: 'notes-conflict', role: 'alert' }); notesEl.after(bar); }
  bar.replaceChildren(
    el('span', {}, 'This note was changed in another tab.'),
    el('button', { class: 'quiet small', onclick: () => resolveConflict('theirs') }, 'Load theirs'),
    el('button', { class: 'primary small', onclick: () => resolveConflict('mine') }, 'Keep mine'));
}

async function resolveConflict(choice) {
  const theirs = conflict;
  conflict = null;
  $('#notes-conflict')?.remove();
  if (choice === 'theirs') {
    titleEl.value = theirs.title || '';
    notesEl.value = theirs.body || '';
    synced = { title: theirs.title || '', body: theirs.body || '' };
  } else {
    synced = { title: theirs.title || '', body: theirs.body || '' }; // write over theirs, on purpose
    await saveNow();
  }
}

async function openNote(id) {
  await saveNow();
  // Leaving a note you never wrote anything in: tidy it away.
  const list = await get('notesV2');
  const left = list.find((n) => n.id === currentId);
  if (left && blank(left) && left.id !== id) await update('notesV2', (l) => l.filter((n) => n.id !== left.id));
  await set('noteCurrent', id);
}

async function newNote() {
  const note = makeNote({ id: (await get('notesV2')).length ? undefined : MAIN_NOTE });
  await saveNow();
  await update('notesV2', (list) => [...list, note]);
  await openNote(note.id);
  titleEl.focus();
}

let noteRender = 0;
async function renderNotes() {
  const mine = ++noteRender;
  const [list, wanted] = await Promise.all([get('notesV2'), get('noteCurrent')]);
  if (mine !== noteRender) return;
  const sorted = sortNotes(list);
  const note = list.find((n) => n.id === wanted) || sorted[0] || null;

  $('#note-tabs').replaceChildren(
    ...sorted.map((n) => el('button', {
      role: 'tab', class: 'note-tab', 'aria-selected': String(n.id === note?.id), title: noteName(n),
      onclick: () => openNote(n.id),
    }, n.pinned && icon('pin', 12), noteName(n))),
    el('button', { class: 'note-tab new', title: 'New note', 'aria-label': 'New note', onclick: newNote }, icon('plus', 14)));
  $('#note-tabs').hidden = !list.length;

  const stored = note ? { title: note.title || '', body: note.body || '' } : null;
  if ((note?.id ?? null) !== currentId) {
    // Another note was opened (here or in another tab).
    currentId = note?.id ?? null;
    conflict = null;
    $('#notes-conflict')?.remove();
    titleEl.value = stored?.title ?? '';
    notesEl.value = stored?.body ?? '';
    synced = stored ?? { title: '', body: '' };
  } else if (stored && !same(stored, synced)) {
    if (same(stored, fields())) synced = stored;
    else if (!same(fields(), synced)) showConflict(note); // unsaved typing here that the other tab didn't see
    else { titleEl.value = stored.title; notesEl.value = stored.body; synced = stored; }
  }

  $('#note-tags').replaceChildren(...(note?.tags || []).map((t) => el('button', {
    class: 'proj', title: `Find everything tagged #${t}`, onclick: () => { searchEl.value = `#${t}`; searchEl.focus(); runSearch(); },
  }, `#${t}`)));
  $('.note-actions').replaceChildren(...(note ? [
    iconBtn('pin', note.pinned ? 'Unpin this note' : 'Pin this note to the front', () => update('notesV2', (l) => { const n = l.find((x) => x.id === note.id); if (n) n.pinned = !n.pinned; })),
    iconBtn('trash', 'Delete this note', () => withUndo('notesV2', (l) => l.filter((x) => x.id !== note.id), () => `Deleted “${short(noteName(note))}”`)),
  ] : []));
  $('.note-actions button')?.setAttribute('aria-pressed', String(!!note?.pinned));
}

// From the command bar ("note Buy stamps"): add a line to the open note.
async function appendToNote(text) {
  await saveNow();
  const [list, wanted] = await Promise.all([get('notesV2'), get('noteCurrent')]);
  const target = list.find((n) => n.id === wanted) || sortNotes(list)[0];
  if (!target) {
    const note = makeNote({ body: text, id: MAIN_NOTE });
    await update('notesV2', (l) => [...l, note]);
    await set('notes', text);
    return set('noteCurrent', note.id);
  }
  await update('notesV2', (l) => {
    const n = l.find((x) => x.id === target.id);
    if (!n) return;
    n.body = appendLine(n.body || '', text);
    n.tags = tagsOf(`${n.title} ${n.body}`);
    n.updated = Date.now();
    if (n.id === MAIN_NOTE) set('notes', n.body);
  });
}

// ---------- Tabs and sessions ----------

async function renderTabStats() {
  const [tabs, windows, dups] = await Promise.all([chrome.tabs.query({}), chrome.windows.getAll(), findDuplicates()]);
  $('#tab-count').textContent = `${plural(tabs.length, 'tab')} · ${plural(windows.length, 'window')}`;
  const btn = $('#dup-btn');
  btn.disabled = !dups.length;
  btn.querySelector('span').textContent = dups.length ? `Close ${plural(dups.length, 'duplicate')}` : 'No duplicates';
}

$('#dup-btn').addEventListener('click', closeDuplicates);
$('#group-btn').addEventListener('click', async (e) => {
  const n = await groupBySite();
  flash(e.currentTarget, n ? `Made ${plural(n, 'group')}` : 'Nothing to group');
});

$('#session-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const s = await saveWindowSession(e.target.name.value);
  const btn = e.target.querySelector('button');
  btn.lastChild.textContent = s ? `Saved ${s.tabs.length}` : 'No pages';
  setTimeout(() => (btn.lastChild.textContent = 'Save'), 1800);
  e.target.reset();
});

async function renderSessions() {
  const sessions = await get('sessions');
  const box = $('#sessions');
  box.replaceChildren(...sessions.map((s) =>
    el('li', { class: 'session' },
      el('details', {},
        el('summary', {},
          el('span', { class: 'title' }, el('span', { class: 'chev' }, '›'), s.name),
          el('span', { class: 'sub' }, `${plural(s.tabs.length, 'tab')} · saved ${timeAgo(s.created)}`)),
        el('ul', { class: 'session-tabs' }, s.tabs.map((t) =>
          el('li', {}, siteIcon(t.url, 14), el('a', { href: t.url, title: t.url }, t.title || t.url))))),
      el('span', { class: 'stack' }, s.tabs.slice(0, 3).map((t) => siteIcon(t.url, 20))),
      el('span', { class: 'row-actions' },
        iconBtn('open', 'Open all in a new window', () => restoreSession(s)),
        iconBtn('trash', 'Delete session', () => {
          withUndo('sessions', (l) => l.filter((x) => x.id !== s.id), () => `Deleted “${short(s.name)}”`);
        })))));
  if (!sessions.length) box.append(empty('Nothing saved yet.', 'Save a window of tabs, close it, and bring it all back later.'));
}

// ---------- Read later ----------
// "Done" moves a page to the Archive (still searchable) instead of deleting it.
// Tags come from #words in the note you save with, or the tag button.

let editingTags = null; // id of the page whose tags are being edited

const setReadFilter = async (view, tag) => { if (view !== undefined) await set('readView', view); if (tag !== undefined) await set('readTag', tag); };
document.querySelectorAll('.read-seg button').forEach((b) => b.addEventListener('click', () => setReadFilter(b.dataset.view)));

async function archivePage(i, archived) {
  const at = Date.now();
  await update('readLater', (l) => { const x = l.find((y) => y.id === i.id); if (!x) return; if (archived) x.readAt = at; else delete x.readAt; });
  if (archived) toast(`Archived “${short(i.title)}”`, { action: { label: 'Undo', run: () => archivePage(i, false) } });
}

async function saveTags(id, text) {
  editingTags = null;
  const tags = [...new Set(text.split(/[\s,]+/).map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean))];
  await update('readLater', (l) => { const x = l.find((y) => y.id === id); if (!x) return; if (tags.length) x.tags = tags; else delete x.tags; });
  renderReadLater();
}

let readRender = 0;
async function renderReadLater() {
  const mine = ++readRender;
  const [items, view, wanted] = await Promise.all([get('readLater'), get('readView'), get('readTag')]);
  if (mine !== readRender) return;
  const inView = items.filter((i) => (view === 'archive' ? i.readAt : !i.readAt));
  const tags = [...new Set(inView.flatMap((i) => i.tags || []))].sort();
  const tag = tags.includes(wanted) ? wanted : null;
  let list = tag ? inView.filter((i) => i.tags?.includes(tag)) : inView;
  if (view === 'archive') list = [...list].sort((a, b) => b.readAt - a.readAt);

  document.querySelectorAll('.read-seg button').forEach((b) => {
    b.setAttribute('aria-selected', String(b.dataset.view === view));
    const n = b.querySelector('.n');
    if (n) { const c = items.filter((i) => !i.readAt).length; n.textContent = c ? ` ${c}` : ''; }
  });
  const chip = (label, value) => el('button', { class: 'proj-filter', 'aria-pressed': String(tag === value), onclick: () => setReadFilter(undefined, value) }, label);
  $('#read-tags').replaceChildren(...(tags.length ? [chip('All tags', null), ...tags.map((t) => chip(`#${t}`, t))] : []));

  const box = $('#readlater');
  box.replaceChildren(...list.map((i) =>
    el('li', { 'data-id': i.id },
      el('span', { class: 'icon-tile' }, siteIcon(i.url, 18)),
      el('div', { class: 'grow' },
        el('a', { class: 'title', href: i.url, title: i.url }, i.title),
        i.note && el('div', { class: 'note-line' }, i.note),
        i.summary && el('div', { class: 'summary' }, icon('sparkle', 12), el('span', {}, i.summary), iconBtn('x', 'Hide summary', () => clearSummary(i.id))),
        editingTags === i.id
          ? el('input', {
            class: 'todo-edit tag-edit', value: (i.tags || []).map((t) => `#${t}`).join(' '), placeholder: '#recipes #work', 'aria-label': 'Tags',
            onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { editingTags = null; renderReadLater(); } },
            onblur: (e) => { if (editingTags === i.id) saveTags(i.id, e.target.value); },
          })
          : el('div', { class: 'sub' }, `${hostOf(i.url)} · ${i.readAt ? `read ${timeAgo(i.readAt)}` : timeAgo(i.added)}`,
            ...(i.tags || []).map((t) => el('button', { class: 'proj', onclick: () => setReadFilter(undefined, t) }, `#${t}`)))),
      el('span', { class: 'row-actions' },
        aiUsable && !i.summary && (summarizing.has(i.id)
          ? el('span', { class: 'spin', title: 'Summarizing…' }, icon('sparkle', 16))
          : iconBtn('sparkle', 'Summarize with AI', () => summarizePage(i))),
        iconBtn('tag', 'Tags', () => { editingTags = i.id; renderReadLater(); }),
        i.readAt
          ? iconBtn('undo', 'Back to your reading list', () => archivePage(i, false))
          : iconBtn('check', 'Done: move to the archive', () => archivePage(i, true)),
        i.readAt && iconBtn('trash', 'Delete', () => withUndo('readLater', (l) => l.filter((x) => x.id !== i.id), () => `Deleted “${short(i.title)}”`))))));
  const editor = box.querySelector('.tag-edit');
  if (editor) { editor.focus(); editor.setSelectionRange(editor.value.length, editor.value.length); }
  $('#rl-count').textContent = list.length ? plural(list.length, 'page') : '';
  if (!list.length) {
    box.append(view === 'archive'
      ? empty('Nothing archived yet.', 'Pages you mark as done land here, so you can find them again.')
      : empty('Your reading list is empty.', 'Save pages from the toolbar button, the right-click menu, or Alt+Shift+S. Add #tags in the note.'));
  }
}

// ---------- Snoozed tabs ----------

async function wakeNow(item) {
  await removeSnoozed(item.id);
  chrome.tabs.create({ url: item.url });
}

async function renderSnoozed() {
  const items = await get('snoozed');
  const box = $('#snoozed');
  box.replaceChildren(...items.map((i) =>
    el('li', {},
      el('span', { class: 'icon-tile' }, siteIcon(i.url, 18)),
      el('div', { class: 'grow' },
        el('a', { class: 'title', href: i.url, title: i.url, onclick: (e) => { e.preventDefault(); wakeNow(i); } }, i.title),
        el('div', { class: 'sub' }, el('span', { class: 'wake' }, fmtWake(i.wakeAt)), ` · ${hostOf(i.url)}`)),
      el('span', { class: 'row-actions' },
        iconBtn('open', 'Open it now', () => wakeNow(i)),
        iconBtn('x', 'Cancel: forget this tab', () => withUndo('snoozed', (l) => l.filter((x) => x.id !== i.id), () => `Forgot “${short(i.title)}”`))))));
  $('#snooze-count').textContent = items.length ? plural(items.length, 'tab') : '';
  if (!items.length) box.append(empty('Nothing snoozed.', 'Done with a tab for now? Click the Homebase button and pick Snooze, or right-click the page. It closes and comes back when you choose.'));
}

// ---------- Focus ----------

let focusTimer;
const R = 58;
const CIRC = 2 * Math.PI * R;

function mmss(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function ringSvg() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('width', '132');
  svg.setAttribute('height', '132');
  svg.setAttribute('viewBox', '0 0 132 132');
  svg.innerHTML = `
    <defs><linearGradient id="sunsetStroke" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffcf86"/><stop offset="0.5" stop-color="#ff9a6b"/><stop offset="1" stop-color="#e9607a"/>
    </linearGradient></defs>
    <circle class="track" cx="66" cy="66" r="${R}" fill="none" stroke-width="7"/>
    <circle class="bar" cx="66" cy="66" r="${R}" fill="none" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${CIRC}" stroke-dashoffset="0"/>`;
  return svg;
}

async function renderFocus() {
  const focus = await get('focus');
  const body = $('#focus-body');
  const pill = $('#focus-pill');
  clearInterval(focusTimer);

  if (focus.active && focus.endsAt > Date.now()) {
    const total = Math.max(1, focus.endsAt - (focus.startedAt || focus.endsAt - 25 * 60000));
    const svg = ringSvg();
    const bar = svg.querySelector('.bar');
    const time = el('div', { class: 'time' });
    const tick = () => {
      const left = focus.endsAt - Date.now();
      time.textContent = mmss(left);
      bar.setAttribute('stroke-dashoffset', String(CIRC * (1 - Math.max(0, left) / total)));
      pill.textContent = `Focusing · ${mmss(left)}`;
      if (left <= 0) { clearInterval(focusTimer); setTimeout(renderFocus, 1200); }
    };
    tick();
    focusTimer = setInterval(tick, 1000);
    const ends = new Date(focus.endsAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    body.replaceChildren(el('div', { class: 'focus-active' },
      el('div', { class: 'ring' }, svg, time),
      el('div', { class: 'info' },
        el('em', {}, 'Deep work.'),
        el('p', {}, `Distractions are blocked until ${ends}.`),
        el('button', { class: 'small', onclick: () => confirm('End this focus session early?') && stopFocus() }, 'End early'))));
    pill.hidden = false;
  } else {
    const custom = el('input', { type: 'number', min: '1', max: '480', placeholder: '—', 'aria-label': 'Custom minutes' });
    const startCustom = () => { const m = Number(custom.value); if (m > 0) startFocus(m); else custom.focus(); };
    custom.addEventListener('keydown', (e) => { if (e.key === 'Enter') startCustom(); });
    body.replaceChildren(el('div', { class: 'focus-idle' },
      el('p', {}, el('em', {}, 'Give one thing your full attention.'), 'Pick a length. The sites below stay blocked until the timer ends.'),
      el('div', { class: 'durations' },
        ...[25, 50, 90].map((m, i) => el('button', { class: i === 0 ? 'primary' : '', onclick: () => startFocus(m) },
          el('b', {}, String(m)), el('span', {}, 'MIN'))),
        el('div', { class: 'custom-dur' }, custom, el('button', { title: 'Start custom timer', onclick: startCustom }, icon('play', 14))))));
    pill.hidden = true;
  }
}
$('#focus-pill').addEventListener('click', () => $('#focus-card').scrollIntoView({ behavior: 'smooth', block: 'center' }));

async function renderSites() {
  const sites = await get('blockedSites');
  $('#sites-count').textContent = plural(sites.length, 'site');
  $('#sites').replaceChildren(...sites.map((s) =>
    el('span', { class: 'chip' }, siteIcon('https://' + s, 14), s,
      el('button', { title: `Unblock ${s}`, 'aria-label': `Unblock ${s}`, onclick: () => setBlockedSites(sites.filter((x) => x !== s)) }, icon('x', 12)))));
}

$('#site-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const site = normalizeSite(e.target.site.value);
  if (!site || !site.includes('.')) return e.target.site.select();
  const sites = await get('blockedSites');
  if (!sites.includes(site)) await setBlockedSites([...sites, site]);
  e.target.reset();
});

// ---------- Time: today, or the last 7 days ----------

const dayKey = (offset) => { const d = new Date(); d.setDate(d.getDate() - offset); return d.toLocaleDateString('en-CA'); };
const sumDay = (day = {}) => Object.values(day).reduce((a, b) => a + b, 0);

// Add up each site's time across several days: [[domain, ms], ...] biggest first.
function sitesOver(stats, keys) {
  const totals = {};
  for (const k of keys) for (const [domain, ms] of Object.entries(stats[k] || {})) totals[domain] = (totals[domain] || 0) + ms;
  return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}

document.querySelectorAll('.time-seg button').forEach((b) => b.addEventListener('click', () => set('timeView', b.dataset.view)));

async function renderTime() {
  const [stats, view] = await Promise.all([get('timeStats'), get('timeView')]);
  document.querySelectorAll('.time-seg button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === view)));
  $('#time-week').hidden = view !== 'week';
  $('#goals').hidden = view === 'week';
  if (view !== 'week') await renderGoals(stats);

  if (view === 'week') {
    const week = [6, 5, 4, 3, 2, 1, 0].map(dayKey);
    const before = [13, 12, 11, 10, 9, 8, 7].map(dayKey);
    const totals = week.map((k) => sumDay(stats[k]));
    const total = totals.reduce((a, b) => a + b, 0);
    const lastWeek = before.reduce((a, k) => a + sumDay(stats[k]), 0);
    const comparable = before.filter((k) => sumDay(stats[k]) > 0).length >= 3;
    const activeDays = totals.filter(Boolean).length || 1;
    let change = '';
    if (comparable && lastWeek > 0) {
      const pct = Math.round(((total - lastWeek) / lastWeek) * 100);
      change = Math.abs(pct) < 3 ? 'about the same as last week' : `${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'} than last week`;
    }
    $('#time-total').replaceChildren(total ? el('div', {},
      el('span', { class: 'time-total big' }, fmtDuration(total)),
      el('span', { class: 'time-sub' }, [`about ${fmtDuration(total / activeDays)} a day`, change].filter(Boolean).join(' · '))) : '');

    // One bar per day; hover or focus a day for its total and top site.
    const max = Math.max(...totals, 1);
    $('#time-week').replaceChildren(el('div', { class: 'week-chart', role: 'list', 'aria-label': 'Time per day, last 7 days' },
      ...week.map((k, i) => {
        const date = new Date(`${k}T12:00`);
        const name = i === 6 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'short' });
        const top = sitesOver(stats, [k])[0];
        const tip = `${date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}: ${totals[i] ? fmtDuration(totals[i]) : 'no time tracked'}${top ? `, mostly ${top[0]}` : ''}`;
        return el('div', { class: `day${i === 6 ? ' today' : ''}`, role: 'listitem', tabindex: 0, 'aria-label': tip },
          el('div', { class: 'col' }, el('div', { class: 'bar', style: `height:${totals[i] ? Math.max(4, (totals[i] / max) * 100) : 0}%` })),
          el('span', { class: 'lbl' }, name),
          el('span', { class: 'tip', role: 'tooltip' }, tip));
      })));
    if (!total) { $('#time').replaceChildren(empty('No time tracked this week yet.', 'Each day’s browsing adds up here.')); return; }
    drawSiteBars(sitesOver(stats, week).slice(0, 5));
    return;
  }

  const today = Object.entries(stats[todayKey()] || {}).sort((a, b) => b[1] - a[1]);
  const total = today.reduce((sum, [, ms]) => sum + ms, 0);
  $('#time-total').replaceChildren(total ? el('div', {}, el('span', { class: 'time-total big' }, fmtDuration(total)), el('span', { class: 'time-sub' }, 'on the web today')) : '');
  drawSiteBars(today.slice(0, 7), true);
  if (!today.length) $('#time').append(empty('Nothing yet today.', 'Time on each site appears here as you browse. It pauses when you step away.'));
}

// ---------- Daily limits ----------

let goalEditing = null; // the limit being added or changed, or null

const LIMIT_CHOICES = [15, 30, 45, 60, 90, 120, 180];
const fmtLimit = (m) => (m < 60 ? `${m} min` : m === 60 ? '1 hour' : `${m / 60} hours`);

function editGoal(goal) {
  goalEditing = goal;
  goalDraft = null;
  renderTime();
}

// What you've typed in the limit form so far. The Time panel redraws whenever
// your browsing time updates (every tab switch, and each minute), so the form
// is rebuilt from this instead of starting over.
let goalDraft = null;
const keepDraft = (form) => { goalDraft = { domain: form.site.value, minutes: Number(form.minutes.value), block: form.block.checked }; };

async function saveGoal(form) {
  const domain = normalizeSite(form.site.value);
  if (!domain) { form.site.focus(); return; }
  const minutes = Number(form.minutes.value);
  const block = form.block.checked;
  await update('timeGoals', (goals) => {
    const existing = goals.find((g) => g.domain === domain || g.id === goalEditing?.id);
    if (existing) Object.assign(existing, { domain, minutes, block });
    else goals.push({ id: uid(), domain, minutes, block });
    return goals;
  });
  goalEditing = null;
  goalDraft = null;
  chrome.runtime.sendMessage({ type: 'checkGoals' }); // apply right away (blocks now if you're already past it)
}

async function removeGoal(id) {
  await withUndo('timeGoals', (goals) => goals.filter((g) => g.id !== id), (_n, g) => `Removed the limit for ${g.domain}`,
    () => chrome.runtime.sendMessage({ type: 'checkGoals' }));
}

async function renderGoals(stats) {
  const [goals, extra] = await Promise.all([get('timeGoals'), get('goalExtra')]);
  const box = $('#goals');
  const rows = goalStatus(goals, stats, extra).map(({ goal, used, limit, left, state }) =>
    el('li', { class: `goal ${state}` },
      siteIcon('https://' + goal.domain, 18),
      el('span', { class: 'name' }, goal.domain, goal.block && el('span', { class: 'lock', title: 'Blocked when the limit is reached' }, ' · blocks')),
      el('span', { class: 'dur' }, state === 'over' ? `${fmtDuration(-left) === '<1m' ? 'at' : fmtDuration(-left) + ' over'} limit` : `${fmtDuration(used)} of ${fmtDuration(limit)}`),
      el('span', { class: 'goal-actions' },
        iconBtn('pencil', 'Change this limit', () => editGoal({ ...goal })),
        iconBtn('x', 'Remove this limit', () => removeGoal(goal.id))),
      el('div', { class: 'track' }, el('div', { class: 'fill', style: `width:${Math.min(100, Math.max(2, (used / limit) * 100))}%` }))));

  let form = null;
  let hadFocus = null;
  if (goalEditing) {
    const g = { ...goalEditing, ...goalDraft };
    const old = box.querySelector('.goal-form');
    if (old?.contains(document.activeElement)) hadFocus = document.activeElement.name;
    const minutes = g.minutes || 60;
    const choices = LIMIT_CHOICES.includes(minutes) ? LIMIT_CHOICES : [...LIMIT_CHOICES, minutes].sort((a, b) => a - b);
    const today = Object.keys(stats[todayKey()] || {});
    form = el('form', { class: 'goal-form', onsubmit: (e) => { e.preventDefault(); saveGoal(e.target); },
      oninput: (e) => keepDraft(e.currentTarget), onchange: (e) => keepDraft(e.currentTarget) },
      el('div', { class: 'goal-form-title' }, goalEditing.id ? 'Change daily limit' : 'Set a daily limit'),
      el('div', { class: 'goal-fields' },
        el('input', { name: 'site', placeholder: 'Site, e.g. youtube.com', value: g.domain || '', list: 'goal-sites', required: true, 'aria-label': 'Site' }),
        el('select', { name: 'minutes', 'aria-label': 'Daily limit' },
          ...choices.map((m) => el('option', { value: m, selected: m === minutes }, fmtLimit(m))))),
      el('datalist', { id: 'goal-sites' }, ...today.map((d) => el('option', { value: d }))),
      el('label', { class: 'goal-check' }, el('input', { type: 'checkbox', name: 'block', checked: !!g.block }), 'Block it when I reach the limit'),
      el('div', { class: 'goal-form-actions' },
        el('button', { type: 'button', class: 'quiet small', onclick: () => editGoal(null) }, 'Cancel'),
        el('button', { class: 'primary small' }, 'Save limit')));
  }

  box.replaceChildren(
    (rows.length || form) ? el('div', { class: 'goals-title' }, 'Daily limits') : '',
    rows.length ? el('ul', { class: 'bars goal-list' }, ...rows) : '',
    form || el('button', { class: 'quiet small add-limit', onclick: () => editGoal({}) }, icon('plus', 14), rows.length ? 'Add a limit' : 'Set a daily limit'));
  if (form && hadFocus) {
    const field = form.elements[hadFocus];
    field.focus();
    if (field.setSelectionRange && field.type === 'text') field.setSelectionRange(field.value.length, field.value.length);
  } else if (form && !goalEditing.domain && !goalDraft) form.site.focus();
}

function drawSiteBars(rows, canLimit = false) {
  const max = rows[0]?.[1] || 1;
  $('#time').replaceChildren(...rows.map(([domain, ms]) =>
    el('li', {},
      siteIcon('https://' + domain, 18),
      el('span', { class: 'name' }, domain),
      el('span', { class: 'dur' }, fmtDuration(ms),
        canLimit && el('button', { class: 'set-limit', title: `Set a daily limit for ${domain}`, 'aria-label': `Set a daily limit for ${domain}`,
          onclick: () => editGoal({ domain: domain.replace(/^(m|mobile)\./, '') }) }, icon('target', 14))),
      el('div', { class: 'track' }, el('div', { class: 'fill', style: `width:${Math.max(3, (ms / max) * 100)}%` })))));
}

// ---------- Search ----------

const searchEl = $('#search');
const resultsEl = $('#results');
let results = [];
let selected = 0;

async function focusTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}
const openUrl = (url) => { location.href = url; };

// One search across everything. Every word has to appear (any order);
// titles and word starts rank higher. "#tag" finds tagged notes, pages and tasks.
async function runSearch() {
  const q = searchEl.value.trim();
  if (!q) { resultsEl.hidden = true; results = []; return; }

  const [tabs, saved, links, bookmarks, me, snoozed, todos, sessions, focus, zen, notes] = await Promise.all([
    chrome.tabs.query({}), get('readLater'), get('quickLinks'), chrome.bookmarks.search(q.replace(/#/g, '')).catch(() => []), chrome.tabs.getCurrent(),
    get('snoozed'), get('todos'), get('sessions'), get('focus'), get('zen'), get('notesV2'),
  ]);
  if (searchEl.value.trim() !== q) return; // you kept typing; a newer search is coming

  const commands = matchCommands(q, { focusActive: focus.active, zen, sessions }).map((c) => ({
    kind: c.id === 'help' ? 'Try' : 'Do', title: c.title, hint: c.hint, command: c, go: () => runCommand(c),
  }));
  const tagText = (tags) => (tags || []).map((t) => `#${t}`).join(' ');
  const firstWord = q.toLowerCase().split(/\s+/)[0];
  const snippet = (body) => { // the line of a note where your search shows up
    const lines = (body || '').split('\n').map((l) => l.trim()).filter(Boolean);
    return (lines.find((l) => l.toLowerCase().includes(firstWord)) || lines[0] || '').slice(0, 70);
  };

  const items = [
    ...tabs.filter((t) => t.id !== me?.id)
      .map((t) => ({ kind: 'Tab', title: t.title, fields: [t.url], url: t.url, weight: 1.2, go: () => focusTab(t) })),
    ...todos.filter((t) => !t.done)
      .map((t) => ({ kind: 'Task', title: t.text, fields: [t.project && `#${t.project}`], hint: [t.due && fmtDue(t.due).label, t.project && `#${t.project}`].filter(Boolean).join(' · '), task: t, go: () => showTask(t) })),
    ...notes.map((n) => ({ kind: 'Note', title: noteName(n), fields: [n.body, tagText(n.tags)], hint: snippet(n.body), note: n, go: () => showNote(n) })),
    ...saved.map((i) => ({ kind: i.readAt ? 'Archived' : 'Saved', title: i.title, fields: [i.url, i.note, tagText(i.tags)], url: i.url, weight: i.readAt ? 0.8 : 1, go: () => openUrl(i.url) })),
    ...links.map((l) => ({ kind: 'Link', title: l.title || hostOf(l.url), fields: [l.url], url: l.url, go: () => openUrl(l.url) })),
    ...snoozed.map((i) => ({ kind: 'Snoozed', title: i.title, fields: [i.url], url: i.url, go: () => { removeSnoozed(i.id); openUrl(i.url); } })),
    ...sessions.map((s) => ({ kind: 'Window', title: s.name, fields: [], hint: plural(s.tabs.length, 'tab'), go: () => restoreSession(s) })),
    ...sessions.flatMap((s) => s.tabs.map((t) => ({ kind: 'In window', title: t.title || t.url, fields: [t.url, s.name], url: t.url, weight: 0.7, go: () => openUrl(t.url) }))),
    ...bookmarks.filter((b) => b.url)
      .map((b) => ({ kind: 'Bookmark', title: b.title || b.url, fields: [b.url], url: b.url, weight: 0.9, go: () => openUrl(b.url) })),
  ];
  results = [
    ...commands,
    ...rank(items, q),
    { kind: 'Web', title: `Search the web for “${q}”`, go: () => chrome.search.query({ text: q, disposition: 'CURRENT_TAB' }) },
  ];
  selected = 0;
  drawResults();
}

// Open a note picked from search.
async function showNote(n) {
  clearSearch();
  await openNote(n.id);
  if (await get('zen')) toggleZen();
  notesEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  notesEl.focus();
}

function drawResults() {
  resultsEl.replaceChildren(...results.map((r, i) =>
    el('li', {
      class: i === selected ? 'sel' : '',
      onmousedown: (e) => { e.preventDefault(); r.go(); },
      onmouseenter: (e) => { // just move the highlight: redrawing would replace the row under the mouse
        selected = i;
        resultsEl.querySelectorAll('li.sel').forEach((n) => n.classList.remove('sel'));
        e.currentTarget.classList.add('sel');
      },
    },
      r.url ? siteIcon(r.url, 20) : el('span', { class: 'web-icon' }, icon(r.command ? 'play' : r.task ? 'check' : r.note ? 'note' : r.kind === 'Window' ? 'layers' : 'search', 18)),
      el('span', { class: 't' }, r.title),
      (r.url || r.hint) && el('span', { class: 'u' }, r.url ? hostOf(r.url) : r.hint),
      el('span', { class: 'kind' }, r.kind))));
  resultsEl.hidden = !results.length;
  resultsEl.children[selected]?.scrollIntoView({ block: 'nearest' });
}

searchEl.addEventListener('input', debounce(runSearch, 90));
searchEl.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    if (!results.length) return;
    selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
    drawResults();
  } else if (e.key === 'Enter') {
    results[selected]?.go();
  } else if (e.key === 'Escape') {
    searchEl.value = '';
    resultsEl.hidden = true;
    searchEl.blur();
  }
});
searchEl.addEventListener('blur', () => setTimeout(() => (resultsEl.hidden = true), 120));
searchEl.addEventListener('focus', () => { if (results.length) resultsEl.hidden = false; });

// ---------- Layout and look: move, hide and restyle the panels ----------
// The panels stay in the page (so everything keeps working); they're just
// moved between the three columns, or hidden.

const columnsEl = [...document.querySelectorAll('#panels > .col')];
const panelEl = (id) => document.querySelector(`[data-panel="${id}"]`);
let layoutNow = normalizeLayout(null);

async function renderLayout() {
  layoutNow = normalizeLayout(await get('layout'));
  layoutNow.columns.forEach((ids, c) => {
    const col = columnsEl[c];
    ids.forEach((id, i) => {
      const p = panelEl(id);
      p.hidden = false;
      if (col.children[i] !== p) col.insertBefore(p, col.children[i] || null); // only moves what changed
    });
  });
  for (const id of layoutNow.hidden) panelEl(id).hidden = true;
  if (document.body.classList.contains('customizing')) renderStudio();
}
const saveLayout = (next) => set('layout', next);

// Each panel gets a small toolbar, shown only while customizing.
for (const id of Object.keys(PANELS)) {
  const p = panelEl(id);
  const name = PANELS[id];
  const tool = (iconName, label, fn) => el('button', { class: 'quiet round', title: label, 'aria-label': label, onclick: fn }, icon(iconName, 15));
  p.prepend(el('div', { class: 'panel-tools', role: 'toolbar', 'aria-label': `Move or hide ${name}` },
    el('span', { class: 'grip-label' }, icon('grip', 14), name),
    tool('prev', `Move ${name} left`, () => saveLayout(movePanel(layoutNow, id, 'left'))),
    tool('up', `Move ${name} up`, () => saveLayout(movePanel(layoutNow, id, 'up'))),
    tool('down', `Move ${name} down`, () => saveLayout(movePanel(layoutNow, id, 'down'))),
    tool('next', `Move ${name} right`, () => saveLayout(movePanel(layoutNow, id, 'right'))),
    tool('eyeOff', `Hide ${name}`, () => saveLayout(hidePanel(layoutNow, id)))));

  // Drag by the panel while customizing.
  p.addEventListener('dragstart', (e) => {
    if (e.target !== p) return; // a link or text being dragged out of the panel
    e.dataTransfer.setData('text/homebase-panel', id);
    e.dataTransfer.effectAllowed = 'move';
    p.classList.add('dragging');
  });
  p.addEventListener('dragend', () => { p.classList.remove('dragging'); columnsEl.forEach((c) => c.classList.remove('drop-here')); });
}
columnsEl.forEach((col, c) => {
  const indexAt = (y) => {
    const panels = [...col.children].filter((x) => x.dataset.panel && !x.hidden && !x.classList.contains('dragging'));
    const i = panels.findIndex((x) => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
    const before = i < 0 ? null : panels[i].dataset.panel;
    const ids = layoutNow.columns[c];
    return before ? ids.indexOf(before) : ids.length;
  };
  col.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('text/homebase-panel')) return;
    e.preventDefault();
    columnsEl.forEach((x) => x.classList.toggle('drop-here', x === col));
  });
  col.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('text/homebase-panel');
    if (!id) return;
    e.preventDefault();
    col.classList.remove('drop-here');
    saveLayout(placePanel(layoutNow, id, c, indexAt(e.clientY)));
  });
});

async function renderTheme() {
  const theme = { accent: 'amber', glass: 'normal', ...(await get('theme')) };
  const a = ACCENTS[theme.accent] || ACCENTS.amber;
  const root = document.documentElement.style;
  if (a.gradient) { root.setProperty('--amber', a.color); root.setProperty('--sunset', a.gradient); root.setProperty('--accent-ink', a.ink); }
  else for (const v of ['--amber', '--sunset', '--accent-ink']) root.removeProperty(v); // the original look
  glassScale = (GLASS[theme.glass] || GLASS.normal).scale;
  document.documentElement.dataset.glass = theme.glass;
  if (lastSky) applySkyTheme(lastSky);
  if (document.body.classList.contains('customizing')) renderStudio();
}

async function renderStudio() {
  const theme = { accent: 'amber', glass: 'normal', ...(await get('theme')) };
  const setTheme = (change) => set('theme', { ...theme, ...change });
  $('#studio').replaceChildren(
    el('div', { class: 'studio-main' },
      el('div', {},
        el('h2', {}, 'Customize your dashboard'),
        el('p', { class: 'time-sub' }, 'Drag a panel by its title bar, or use its arrows. Hidden panels wait here until you bring them back.')),
      el('div', { class: 'studio-actions' },
        el('button', { class: 'quiet small', onclick: resetLayout }, 'Reset layout'),
        el('button', { class: 'primary small', onclick: () => setCustomizing(false) }, 'Done'))),
    el('div', { class: 'studio-row' },
      el('span', { class: 'menu-label' }, 'Hidden'),
      layoutNow.hidden.length
        ? el('div', { class: 'menu-chips' }, ...layoutNow.hidden.map((id) => el('button', {
          class: 'menu-chip', title: `Show ${PANELS[id]}`, onclick: () => saveLayout(showPanel(layoutNow, id)),
        }, icon('eye', 13), PANELS[id])))
        : el('span', { class: 'time-sub' }, 'Nothing hidden')),
    el('div', { class: 'studio-row' },
      el('span', { class: 'menu-label' }, 'Accent'),
      el('div', { class: 'menu-chips', role: 'radiogroup', 'aria-label': 'Accent color' }, ...Object.entries(ACCENTS).map(([k, a]) => el('button', {
        class: 'menu-chip swatch', role: 'radio', 'aria-checked': String(theme.accent === k), onclick: () => setTheme({ accent: k }),
      }, el('span', { class: 'dot', style: `background:${a.gradient || a.swatch}` }), a.name)))),
    el('div', { class: 'studio-row' },
      el('span', { class: 'menu-label' }, 'Panels'),
      el('div', { class: 'menu-chips', role: 'radiogroup', 'aria-label': 'How see-through the panels are' }, ...Object.entries(GLASS).map(([k, g]) => el('button', {
        class: 'menu-chip', role: 'radio', 'aria-checked': String(theme.glass === k), onclick: () => setTheme({ glass: k }),
      }, g.name)))));
}

async function resetLayout() {
  const before = await get('layout');
  await set('layout', null);
  toast('Layout reset to the standard columns.', { action: { label: 'Undo', run: () => set('layout', before) } });
}

async function setCustomizing(on) {
  document.body.classList.toggle('customizing', on);
  $('#studio').hidden = !on;
  for (const id of Object.keys(PANELS)) panelEl(id).draggable = on;
  if (on) {
    if (await get('zen')) await set('zen', false);
    await renderStudio();
    $('#studio').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    $('#studio button.primary')?.focus();
  }
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('customizing') && !e.target.closest('input, textarea')) setCustomizing(false);
});

// ---------- Sync between computers (off until you turn it on) ----------

const syncEl = $('#sync');
let syncChoice = null; // {differs} while asking which settings to keep
let syncBusy = false;

async function openSync() {
  syncChoice = null;
  await renderSync();
  if (!syncEl.open) syncEl.showModal();
}
syncEl.addEventListener('click', (e) => { if (e.target === syncEl) syncEl.close(); });

const ago = (t) => (t ? timeAgo(t) : 'not yet');
const bg = (msg) => chrome.runtime.sendMessage({ type: 'sync', ...msg });

async function turnOnChrome(use) {
  syncBusy = true; renderSync();
  const r = await bg({ op: 'chromeEnable', use });
  syncBusy = false; syncChoice = null;
  if (r?.error) toast(r.error, { error: true }); else toast('Settings sync is on.');
  renderSync();
}

async function syncFolderNow(fn = () => syncNow()) {
  syncBusy = true; renderSync();
  try {
    const r = await fn();
    if (r) toast(r.changed.length ? `Synced. Brought in changes to your ${r.changed.map((k) => SYNC_NAMES[k] || k).join(', ')}.` : 'Synced. Everything was already up to date.');
  } catch (e) {
    if (e?.name !== 'AbortError') toast(`Couldn't sync: ${e.message || e}`, { error: true }); // AbortError: you closed the folder picker
  }
  syncBusy = false;
  renderSync();
}
const SYNC_NAMES = {
  quickLinks: 'quick links', todos: 'tasks', sessions: 'saved windows', readLater: 'saved pages', snoozed: 'snoozed tabs', timeGoals: 'daily limits',
  notesV2: 'notes', focusLog: 'focus history', timeStats: 'time history', dayLog: 'day summaries', taskLog: 'task counts', blockedSites: 'blocked sites',
  layout: 'layout', theme: 'colors', scenePlace: 'scene', sceneSeason: 'season', sceneMode: 'scene', weatherSettings: 'weather city', googleIcons: 'site icon setting',
  openOnStartup: 'startup setting', historyDays: 'history setting',
};

async function renderSync() {
  const [s, access, undo] = await Promise.all([syncSettings(), folderAccess().catch(() => 'missing'), getSnapshot('pre-sync')]);
  const canPick = 'showDirectoryPicker' in window;

  const chromePart = s.chrome
    ? [el('p', {}, el('strong', {}, 'On.'), ` Last synced ${ago(s.lastChrome)}.`),
      el('div', { class: 'sync-actions' }, el('button', { class: 'quiet small', onclick: async () => { await bg({ op: 'chromeDisable' }); renderSync(); } }, 'Turn off'))]
    : syncChoice
      ? [el('p', {}, `Your Chrome account already has Homebase settings from another computer, and ${syncChoice.differs.length === 1 ? 'one of them differs' : `${syncChoice.differs.length} of them differ`} from this one (${syncChoice.differs.map((k) => SYNC_NAMES[k] || k).join(', ')}). Which should win?`),
        el('div', { class: 'sync-actions' },
          el('button', { class: 'primary small', disabled: syncBusy, onclick: () => turnOnChrome('theirs') }, 'Use the other computer’s'),
          el('button', { class: 'small', disabled: syncBusy, onclick: () => turnOnChrome('mine') }, 'Use this computer’s'),
          el('button', { class: 'quiet small', onclick: () => { syncChoice = null; renderSync(); } }, 'Cancel'))]
      : [el('div', { class: 'sync-actions' }, el('button', {
        class: 'primary small', disabled: syncBusy,
        onclick: async () => {
          const st = await bg({ op: 'chromeStatus' });
          if (st?.differs?.length) { syncChoice = st; renderSync(); } else turnOnChrome('mine');
        },
      }, 'Turn on'))];

  const folderPart = !s.folder
    ? [el('div', { class: 'sync-actions' }, el('button', { class: 'primary small', disabled: syncBusy || !canPick, onclick: () => syncFolderNow(chooseFolder) }, 'Choose a folder…')),
      !canPick && el('p', { class: 'time-sub' }, 'This browser can’t give Homebase a folder. Chrome and Edge on a computer can.')]
    : [el('p', {}, el('strong', {}, `“${s.folderName}”.`), ` Last synced ${ago(s.lastFolder)}.`),
      el('div', { class: 'sync-actions' },
        access === 'granted'
          ? el('button', { class: 'primary small', disabled: syncBusy, onclick: () => syncFolderNow() }, syncBusy ? 'Syncing…' : 'Sync now')
          : el('button', { class: 'primary small', disabled: syncBusy, onclick: () => syncFolderNow(reconnect) }, 'Reconnect'),
        el('button', { class: 'quiet small', onclick: async () => { await disconnectFolder(); renderSync(); } }, 'Disconnect'))];

  refill(syncEl, 
    el('header', { class: 'review-head' },
      el('div', {},
        el('h2', { id: 'sync-title' }, 'Sync between computers'),
        el('div', { class: 'time-sub' }, 'Optional. Nothing goes to any Homebase server; there isn’t one.')),
      el('div', { class: 'review-nav' }, iconBtn('x', 'Close', () => syncEl.close()))),
    el('div', { class: 'review-cards sync-cards' },
      el('article', { class: 'review-card' },
        el('h3', {}, icon('globe', 14), 'Settings, through your Chrome account'),
        el('p', { class: 'time-sub' }, 'Quick links, daily limits, blocked sites, layout and colors, scene and weather city. Works when you’re signed in to Chrome with sync on. Chrome keeps these small, so notes and lists go through a folder instead.'),
        ...chromePart.filter(Boolean)),
      el('article', { class: 'review-card' },
        el('h3', {}, icon('layers', 14), 'Everything, through a folder'),
        el('p', { class: 'time-sub' }, 'Pick a folder that Google Drive, OneDrive, Dropbox or iCloud already syncs, and do the same on your other computer. Homebase keeps a file called homebase-sync.json there. The newest change to each item wins, and deleted items stay deleted. It syncs while a Homebase tab is open.'),
        ...folderPart.filter(Boolean))),
    s.error && el('p', { class: 'sync-error', role: 'alert' }, s.error),
    el('footer', { class: 'review-foot' },
      el('span', {}, 'The sync file is plain text. Anyone who can open that folder can read it.'),
      undo && el('button', {
        class: 'quiet small', title: `Put back your data from ${new Date(undo.at).toLocaleString()}, just before syncing first brought in changes`,
        onclick: async () => {
          if (!confirm('Undo the first sync? Sync is turned off, and your data goes back to how it was just before it.')) return;
          await bg({ op: 'chromeDisable' });
          await disconnectFolder();
          await restoreSnapshot('pre-sync');
          await chrome.storage.local.remove('backup:pre-sync');
          await chrome.runtime.sendMessage({ type: 'reconcile' }).catch(() => {});
          toast('Undone. Sync is off, and your data is back to how it was.');
          renderSync();
        },
      }, icon('undo', 14), 'Undo first sync')));
}

// Keep the folder in step while this page is open: at start, a few seconds
// after you change something, every two minutes, and when you come back to the tab.
// Time history changes every minute; it rides along with the regular sync instead.
const FILE_SYNCED = new Set(FILE_KEYS.filter((k) => !['timeStats', 'dayLog'].includes(k)));
const syncSoon = debounce(() => syncNow().catch(() => {}), 4000);
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || 'sync:journal' in changes) return; // changes that came from syncing
  if (Object.keys(changes).some((k) => FILE_SYNCED.has(k))) syncSettings().then((s) => s.folder && syncSoon());
});
setInterval(() => { if (!document.hidden) syncNow().catch(() => {}); }, 2 * 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow().catch(() => {}); });

// ---------- Smart features (optional AI, on this computer) ----------

const aiEl = $('#ai');
const briefEl = $('#brief');
let aiUsable = false;   // on, and the model is ready
let aiDownload = null;  // 0..1 while downloading
const aiText = {};      // answers already written this visit, so reopening doesn't ask again

async function refreshAI() {
  const was = aiUsable;
  aiUsable = await aiReady();
  if (was !== aiUsable) { renderReadLater(); if (reviewEl.open) renderReview(); if (briefEl.open) renderBrief(); }
}
for (const d of [aiEl, briefEl]) d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

async function openAI() { await renderAI(); if (!aiEl.open) aiEl.showModal(); }

const MODEL_TEXT = {
  unsupported: 'This browser doesn’t have built-in AI yet. It’s in Chrome 138 and newer on Windows, Mac and Linux (and coming to Edge). Everything else in Homebase works the same without it.',
  unavailable: 'Chrome’s built-in AI isn’t available here. Check that “On-device AI” is on at chrome://settings/ai. It also needs about 22 GB of free disk space and either a graphics card with more than 4 GB of memory or 16 GB of RAM.',
  downloadable: 'Chrome needs to download its AI model once (a few GB). After that it works offline.',
  downloading: 'Chrome is downloading its AI model…',
  available: 'Ready. It runs on this computer.',
};

async function renderAI() {
  const [mode, status] = [(await get('aiSettings')).mode, await modelStatus()];
  const on = mode === 'local';
  const setMode = async (m) => { await set('aiSettings', { mode: m }); renderAI(); };
  const seg = el('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Smart features' },
    ...[['off', 'Off'], ['local', 'On this computer']].map(([m, label]) =>
      el('button', { role: 'radio', 'aria-checked': String(mode === m), disabled: m === 'local' && ['unsupported', 'unavailable'].includes(status), onclick: () => setMode(m) }, label)));
  const statusPart = on && [
    el('p', {}, aiDownload !== null ? `Downloading… ${Math.round(aiDownload * 100)}%` : MODEL_TEXT[status]),
    status === 'downloadable' && aiDownload === null && el('div', { class: 'sync-actions' }, el('button', {
      class: 'primary small',
      onclick: async () => {
        aiDownload = 0; renderAI();
        try { await downloadModel((p) => { aiDownload = p; if (aiEl.open) renderAI(); }); toast('The AI model is ready.'); }
        catch (e) { toast(`The download didn’t finish: ${e.message || e}`, { error: true }); }
        aiDownload = null; await refreshAI(); renderAI();
      },
    }, icon('download', 14), 'Download the model')),
  ];
  refill(aiEl, 
    el('header', { class: 'review-head' },
      el('div', {},
        el('h2', { id: 'ai-title' }, 'Smart features'),
        el('div', { class: 'time-sub' }, 'Optional AI. Off unless you turn it on.')),
      el('div', { class: 'review-nav' }, iconBtn('x', 'Close', () => aiEl.close()))),
    el('div', { class: 'review-cards sync-cards' },
      el('article', { class: 'review-card' },
        el('h3', {}, icon('sparkle', 14), 'Chrome’s built-in AI'),
        el('p', { class: 'time-sub' }, 'Uses the AI model that comes with Chrome. It runs on this computer: nothing you write is sent to an AI company, and it costs nothing.'),
        seg, ...(statusPart || [!on && el('p', { class: 'time-sub' }, MODEL_TEXT[status])]).filter(Boolean)),
      el('article', { class: 'review-card' },
        el('h3', {}, icon('list', 14), 'What it does'),
        el('ul', { class: 'ai-list' },
          el('li', {}, el('b', {}, 'Today’s briefing'), ' is written as a short paragraph. Without AI you get the same facts as a list.'),
          el('li', {}, el('b', {}, 'Organize tasks'), ' suggests a project and a date for tasks that have none. You pick which to apply, and can undo.'),
          el('li', {}, el('b', {}, 'Summarize'), ' a saved page in three points, from the Read later list.'),
          el('li', {}, el('b', {}, 'Reflect'), ' on your week, at the bottom of the weekly review.')))),
    el('footer', { class: 'review-foot' }, el('span', {}, 'The AI only suggests. It never changes or deletes anything without your click.')));
}

// ----- Today's briefing -----

async function briefingData() {
  const [todos, snoozed, goals, stats, extra, wset, weather, focusLog] = await Promise.all(
    ['todos', 'snoozed', 'timeGoals', 'timeStats', 'goalExtra', 'weatherSettings', 'weather', 'focusLog'].map((k) => get(k)));
  const yesterday = addDays(todayKey(), -1);
  const wx = sceneWeather(wset, weather);
  return {
    todos, snoozed,
    goals: goalStatus(goals, stats, extra),
    weather: wx && { label: wx.label, temp: fmtTemp(weather.tempC, wset.units || defaultUnits()) },
    focusYesterdayMin: focusLog.filter((f) => keyOf(f.start) === yesterday).reduce((s, f) => s + (f.end - f.start) / 60000, 0),
  };
}

let briefSuggest = null; // {state: 'asking' | 'ready', items, picked: Set}

async function openBrief() { briefSuggest = null; await renderBrief(); if (!briefEl.open) briefEl.showModal(); }

function aiParagraph(cacheKey, makePrompt, rerender) {
  if (aiText[cacheKey] === undefined) {
    aiText[cacheKey] = null; // asking
    makePrompt().then((t) => { aiText[cacheKey] = t || ''; }, (e) => { aiText[cacheKey] = ''; console.warn('AI:', e); }).then(rerender);
  }
  const t = aiText[cacheKey];
  return el('p', { class: `ai-text${t === null ? ' busy' : ''}` }, icon('sparkle', 14), t === null ? 'Writing…' : t || 'The AI couldn’t write this just now.');
}

async function renderBrief() {
  const data = await briefingData();
  const facts = briefingFacts(data);
  const now = new Date();
  const key = `brief:${JSON.stringify(facts)}`;
  const toOrganize = tasksToOrganize(data.todos);

  let suggestPart = null;
  if (aiUsable && toOrganize.length) {
    if (!briefSuggest) {
      suggestPart = el('div', { class: 'sync-actions' }, el('button', {
        class: 'small',
        onclick: async () => {
          briefSuggest = { state: 'asking' }; renderBrief();
          try {
            const raw = await ask({ system: TASKS_SYSTEM, prompt: tasksPrompt(data.todos, now), schema: TASKS_SCHEMA });
            const items = checkSuggestions(raw, data.todos, now);
            briefSuggest = { state: 'ready', items, picked: new Set(items.map((i) => i.id)) };
          } catch (e) { briefSuggest = null; toast(`The AI couldn’t do that just now: ${e.message || e}`, { error: true }); }
          renderBrief();
        },
      }, icon('sparkle', 14), `Suggest projects & dates for ${plural(toOrganize.length, 'task')}`));
    } else if (briefSuggest.state === 'asking') {
      suggestPart = el('p', { class: 'ai-text busy' }, icon('sparkle', 14), 'Looking at your tasks…');
    } else if (!briefSuggest.items.length) {
      suggestPart = el('p', { class: 'time-sub' }, 'No suggestions: nothing obvious to add.');
    } else {
      const { items, picked } = briefSuggest;
      suggestPart = el('div', { class: 'suggest' },
        el('div', { class: 'time-sub' }, 'Suggestions. Untick any you don’t want:'),
        el('ul', { class: 'suggest-list' }, ...items.map((s) => el('li', {},
          el('label', {},
            el('input', { type: 'checkbox', checked: picked.has(s.id), onchange: (e) => { if (e.target.checked) picked.add(s.id); else picked.delete(s.id); } }),
            el('span', { class: 't' }, s.text), el('span', { class: 'proj' }, s.label))))),
        el('div', { class: 'sync-actions' },
          el('button', { class: 'primary small', onclick: () => applySuggestions(items.filter((s) => picked.has(s.id))) }, 'Apply selected'),
          el('button', { class: 'quiet small', onclick: () => { briefSuggest = null; renderBrief(); } }, 'Dismiss')));
    }
  }

  refill(briefEl, 
    el('header', { class: 'review-head' },
      el('div', {},
        el('h2', { id: 'brief-title' }, 'Today'),
        el('div', { class: 'time-sub' }, now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }))),
      el('div', { class: 'review-nav' }, iconBtn('x', 'Close', () => briefEl.close()))),
    aiUsable && aiParagraph(key, () => ask({ system: BRIEFING_SYSTEM, prompt: briefingPrompt(facts, now) }), () => briefEl.open && renderBrief()),
    el('ul', { class: 'brief-facts' }, ...facts.map((f) => el('li', { 'data-kind': f.kind }, f.text))),
    suggestPart,
    el('footer', { class: 'review-foot' },
      el('span', {}, aiUsable ? 'Written on this computer from your own lists.' : 'From your own lists.'),
      !aiUsable && el('button', { class: 'quiet small', onclick: () => { briefEl.close(); openAI(); } }, icon('sparkle', 14), 'Smart features…')));
}

async function applySuggestions(chosen) {
  if (!chosen.length) return;
  const before = {};
  await update('todos', (list) => {
    for (const s of chosen) {
      const t = list.find((x) => x.id === s.id);
      if (!t) continue;
      before[t.id] = { project: t.project, due: t.due };
      if (s.project && !t.project) t.project = s.project;
      if (s.due && !t.due) t.due = s.due;
    }
    return list;
  });
  briefSuggest = null;
  renderBrief();
  toast(`Updated ${plural(Object.keys(before).length, 'task')}`, {
    action: {
      label: 'Undo',
      run: () => update('todos', (list) => {
        for (const t of list) {
          const b = before[t.id];
          if (!b) continue;
          for (const f of ['project', 'due']) { if (b[f] === undefined) delete t[f]; else t[f] = b[f]; }
        }
        return list;
      }),
    },
  });
}

// ----- Summaries of saved pages -----

const summarizing = new Set();
async function summarizePage(item) {
  summarizing.add(item.id); renderReadLater();
  try {
    const summary = await summarizeText(await pageText(item.url));
    await update('readLater', (l) => { const x = l.find((y) => y.id === item.id); if (x) x.summary = summary; return l; });
  } catch (e) {
    toast(`Couldn’t summarize “${short(item.title)}”: ${e.message || e}`, { error: true });
  }
  summarizing.delete(item.id); renderReadLater();
}
const clearSummary = (id) => update('readLater', (l) => { const x = l.find((y) => y.id === id); if (x) delete x.summary; return l; });

// ----- A reflection on the week -----

function reflectionPrompt(r) {
  const lines = [
    `Time online: ${r.time.total ? fmtDuration(r.time.total) : 'none tracked'}${r.time.prevTracked >= 3 ? ` (the week before: ${fmtDuration(r.time.prev)})` : ''}.`,
    `Focus: ${r.focus.minutes} minutes in ${r.focus.sessions} sessions, ${r.focus.completed} finished (the week before: ${r.focus.prev} minutes).`,
    `Tasks done: ${r.tasks.done} (the week before: ${r.tasks.prev}).`,
    ...r.limits.map((l) => `Daily limit on ${l.domain}: kept ${l.kept} of ${l.of} days.`),
    r.sites.length && `Top sites: ${r.sites.slice(0, 3).map((s) => `${s.domain} ${fmtDuration(s.ms)}`).join(', ')}.`,
  ];
  return lines.filter(Boolean).join('\n');
}

// ---------- Weekly review ----------
// Cards for the 7 days ending `reviewEnd`, compared with the week before.
// The arrows step back through older weeks, as far as your history goes.

const reviewEl = $('#review');
let reviewEnd = null;

const dayName = (k, style = 'long') => new Date(`${k}T12:00`).toLocaleDateString(undefined, { weekday: style });
const shortDate = (k) => new Date(`${k}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

async function openReview(end = todayKey()) {
  reviewEnd = end;
  await rollup().catch(() => {}); // make sure days that just ended are summarized
  await renderReview();
  if (!reviewEl.open) reviewEl.showModal();
}
$('#review-open').addEventListener('click', () => openReview());
reviewEl.addEventListener('click', (e) => { if (e.target === reviewEl) reviewEl.close(); }); // click outside to close

function card(title, iconName, big, sub, extra) {
  return el('article', { class: 'review-card' },
    el('h3', {}, icon(iconName, 14), title),
    el('div', { class: 'review-big' }, big),
    sub && el('div', { class: 'time-sub' }, sub),
    extra);
}

let reflectKey = null; // the week you asked to reflect on
async function renderReview() {
  if (!reviewEnd) return;
  const keys = ['dayLog', 'timeStats', 'focusLog', 'taskLog', 'timeGoals', 'goalExtra', 'historyDays'];
  const data = Object.fromEntries(await Promise.all(keys.map(async (k) => [k, await get(k)])));
  const today = todayKey();
  const r = weekReview(data, reviewEnd, today);
  const oldest = addDays(today, -(data.historyDays - 1));
  const isThisWeek = reviewEnd >= today;

  const chartMax = Math.max(...r.days.map((d) => d.total), 1);
  const chart = el('div', { class: 'week-chart', role: 'list', 'aria-label': 'Time per day' },
    ...r.days.map((d) => {
      const tip = `${dayName(d.key)}, ${shortDate(d.key)}: ${d.total ? fmtDuration(d.total) : 'no time tracked'}`
        + `${d.focus.minutes >= 1 ? ` · ${Math.round(d.focus.minutes)} min focus` : ''}${d.tasks ? ` · ${plural(d.tasks, 'task')} done` : ''}`;
      return el('div', { class: `day${d.key === today ? ' today' : ''}`, role: 'listitem', tabindex: 0, 'aria-label': tip },
        el('div', { class: 'col' }, el('div', { class: 'bar', style: `height:${d.total ? Math.max(4, (d.total / chartMax) * 100) : 0}%` })),
        el('span', { class: 'lbl' }, d.key === today ? 'Today' : dayName(d.key, 'short')),
        el('span', { class: 'tip', role: 'tooltip' }, tip));
    }));

  const cards = r.hasData ? [
    card('Time online', 'clock', r.time.total ? fmtDuration(r.time.total) : '—',
      [r.time.average && `about ${fmtDuration(r.time.average)} a day`, r.time.prevTracked >= 3 && change(r.time.total, r.time.prev),
        r.time.busiest && `most on ${dayName(r.time.busiest)}`].filter(Boolean).join(' · ')),
    card('Focus', 'target', r.focus.minutes ? (r.focus.minutes < 60 ? `${r.focus.minutes} min` : fmtDuration(r.focus.minutes * 60000)) : 'None yet',
      r.focus.sessions
        ? [`${plural(r.focus.sessions, 'session')}, ${r.focus.completed} finished`, change(r.focus.minutes, r.focus.prev), r.focus.best && `best on ${dayName(r.focus.best)}`].filter(Boolean).join(' · ')
        : 'Start a focus session from the Focus panel, or type “focus 25”.'),
    card('Tasks done', 'check', String(r.tasks.done),
      [change(r.tasks.done, r.tasks.prev), r.tasks.best && r.tasks.done > 1 && `most on ${dayName(r.tasks.best)}`].filter(Boolean).join(' · ') || (r.tasks.done ? '' : 'Ticked-off tasks are counted here.')),
    r.limits.length && card('Daily limits', 'snooze', `${r.limits.reduce((s, l) => s + l.kept, 0)} of ${r.limits.reduce((s, l) => s + l.of, 0)} days`, 'stayed within your limits',
      el('ul', { class: 'review-list' }, ...r.limits.map((l) => el('li', {}, siteIcon(`https://${l.domain}`, 16), el('span', { class: 't' }, l.domain),
        el('span', { class: l.kept === l.of ? 'ok' : 'over' }, l.kept === l.of ? `kept all ${l.of} days` : `${l.kept} of ${l.of} days`))))),
    r.sites.length && card('Top sites', 'globe', r.sites[0].domain, `${fmtDuration(r.sites[0].ms)} this week`,
      el('ul', { class: 'review-list' }, ...r.sites.map((s) => {
        const diff = s.prev ? Math.round(((s.ms - s.prev) / s.prev) * 100) : null;
        return el('li', {}, siteIcon(`https://${s.domain}`, 16), el('span', { class: 't' }, s.domain), el('span', {}, fmtDuration(s.ms)),
          el('small', { title: 'Compared with the week before' }, diff === null ? 'new' : Math.abs(diff) < 3 ? '≈' : `${diff > 0 ? '↑' : '↓'}${Math.abs(diff)}%`));
      }))),
  ].filter(Boolean) : [empty('Nothing recorded for this week.', isThisWeek ? 'Browse, focus and tick off tasks, and your week shows up here.' : 'Homebase only keeps what happened after you installed 1.3 (and up to your history setting).')];

  const keep = el('select', { 'aria-label': 'How long to keep history', onchange: (e) => set('historyDays', Number(e.target.value)) },
    ...[[30, '30 days'], [90, '90 days'], [365, 'a year']].map(([v, t]) => el('option', { value: v, selected: data.historyDays === v }, t)));

  refill(reviewEl, 
    el('header', { class: 'review-head' },
      el('div', {},
        el('h2', { id: 'review-title' }, isThisWeek ? 'Your week' : 'Week in review'),
        el('div', { class: 'time-sub' }, `${shortDate(r.start)} – ${shortDate(r.end)}`)),
      el('div', { class: 'review-nav' },
        iconBtn('prev', 'Previous week', () => { reviewEnd = addDays(reviewEnd, -7); renderReview(); }),
        iconBtn('next', 'Next week', () => { reviewEnd = addDays(reviewEnd, 7) > today ? today : addDays(reviewEnd, 7); renderReview(); }),
        iconBtn('x', 'Close', () => reviewEl.close()))),
    r.hasData ? chart : '',
    aiUsable && r.hasData && reflectKey === `${reviewEnd}` && aiParagraph(`week:${reflectionPrompt(r)}`, () => ask({ system: WEEK_SYSTEM, prompt: reflectionPrompt(r) }), () => reviewEl.open && renderReview()),
    el('div', { class: 'review-cards' }, ...cards),
    el('footer', { class: 'review-foot' },
      el('span', {}, 'Kept on this computer only. Keep summaries for ', keep, '.'),
      aiUsable && r.hasData && reflectKey !== `${reviewEnd}` && el('button', { class: 'quiet small', onclick: () => { reflectKey = `${reviewEnd}`; renderReview(); } }, icon('sparkle', 14), 'Reflect on this week'),
      el('span', { class: 'time-sub' }, `History from ${shortDate(oldest)}`)));
  reviewEl.querySelector('[aria-label="Previous week"]').disabled = addDays(reviewEnd, -7) < oldest;
  reviewEl.querySelector('[aria-label="Next week"]').disabled = isThisWeek;
}

// ---------- Commands typed in the search box ----------

function clearSearch() {
  searchEl.value = '';
  results = [];
  resultsEl.hidden = true;
  searchEl.blur();
}

async function runCommand(c) {
  const a = c.args;
  if (c.id === 'help') { // fill in the example so you can see and change it
    searchEl.value = a.fill;
    searchEl.focus();
    return runSearch();
  }
  clearSearch();
  switch (c.id) {
    case 'add': {
      await addTask(a);
      return toast(`Added “${short(a.text)}”${a.due ? ` · due ${fmtDue(a.due).label.toLowerCase()}` : ''}`);
    }
    case 'focus': await startFocus(a.minutes); return toast(`Focus for ${a.minutes} minutes. Distracting sites are blocked.`);
    case 'stopFocus': await stopFocus(); return toast('Focus session ended.');
    case 'save': { const s = await saveWindowSession(a.name); return toast(s ? `Saved ${plural(s.tabs.length, 'tab')} as “${short(s.name)}”` : 'No web pages in this window to save.'); }
    case 'dups': { const n = await closeDuplicates(); return toast(n ? `Closed ${plural(n, 'duplicate tab')}` : 'No duplicate tabs.'); }
    case 'group': { const n = await groupBySite(); return toast(n ? `Made ${plural(n, 'tab group')}` : 'Nothing to group: no site has two tabs here.'); }
    case 'zen': return toggleZen();
    case 'scene': return set('sceneMode', a.mode);
    case 'limit': {
      await update('timeGoals', (goals) => {
        const g = goals.find((x) => x.domain === a.domain);
        if (g) Object.assign(g, { minutes: a.minutes, block: a.block || g.block });
        else goals.push({ id: uid(), domain: a.domain, minutes: a.minutes, block: a.block });
      });
      chrome.runtime.sendMessage({ type: 'checkGoals' });
      return toast(`Daily limit set for ${a.domain}.`);
    }
    case 'note': {
      await appendToNote(a.text);
      return toast('Added to your note.');
    }
    case 'open': { const s = (await get('sessions')).find((x) => x.id === a.id); if (s) restoreSession(s); return; }
    case 'backup': return downloadBackup();
    case 'review': return openReview();
    case 'customize': return setCustomizing(true);
    case 'sync': return openSync();
    case 'brief': return openBrief();
    case 'ai': return openAI();
  }
}

// Show a task picked from search: switch to a list that has it, and highlight it.
async function showTask(t) {
  clearSearch();
  flashTask = t.id;
  const view = await get('todoView');
  const fits = taskView([t], view).length > 0;
  await setTodoFilter(fits ? undefined : 'all', null);
  if (fits) renderTodos();
  if (await get('zen')) toggleZen();
}

// Ctrl+K (⌘K on a Mac) jumps to the search box from anywhere on the page.
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    searchEl.focus();
    searchEl.select();
  }
});

// ---------- Channel: the video studio on this computer ----------

async function renderChannel() {
  const box = $('#channel');
  const last = await get('channelLast');
  const s = last?.data;
  $('#channel-when').textContent = !s ? '' : last.open ? nowLine(s) : `Studio closed · from ${timeAgo(last.at)}`;
  if (!s) {
    box.replaceChildren(empty('Your video studio isn’t open.', 'Start The Unknown Files on this computer and its videos and numbers show up here.'));
    return;
  }
  const y = s.youtube;
  const waiting = s.scripts + s.review;
  const stat = (n, label) => el('div', { class: 'channel-stat' }, el('b', {}, fmtCount(n)), el('span', {}, label));
  const top = y ? Math.max(1, ...y.days.map((d) => d[1])) : 1;
  const day = (d) => new Date(`${d}T12:00`).toLocaleDateString([], { month: 'short', day: 'numeric' });
  box.replaceChildren(...[
    y && el('div', { class: 'channel-stats' }, stat(y.subs, 'subscribers'), stat(y.views28, 'views in 28 days'), stat(y.views, 'views in total')),
    y && y.days.length > 0 && el('div', { class: 'channel-days', role: 'img', 'aria-label': `Views a day, ${day(y.days[0][0])} to ${day(y.days.at(-1)[0])}. Busiest day: ${fmtCount(top)} views.` },
      ...y.days.map(([d, v]) => {
        const bar = el('i');
        bar.style.height = v ? `${Math.max(4, (100 * v) / top)}%` : '0';
        return el('span', { title: `${day(d)}: ${v.toLocaleString()} views` }, bar);
      })),
    y && y.top.length > 0 && el('ul', { class: 'list channel-top' }, ...y.top.map((v) => el('li', {},
      el('a', { href: `https://www.youtube.com/shorts/${v.id}` }, v.title),
      el('span', { class: 'meta' }, `${fmtCount(v.views)} views${v.watched === null ? '' : ` · ${Math.round(v.watched)}% watched`}`)))),
    y?.error && el('p', { class: 'time-sub' }, y.error),
    !y && el('p', { class: 'time-sub' }, 'YouTube isn’t connected in the studio yet, so there are no views to show.'),
    s.now && el('div', { class: 'channel-now' }, el('span', {}, s.now.title),
      s.now.total ? el('progress', { max: s.now.total, value: s.now.done, 'aria-label': `${nowLine(s)}: ${s.now.title}` }) : null),
    s.next && el('p', { class: 'time-sub' }, `Next to post: ${s.next.title}, ${new Date(s.next.at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`),
    el('div', { class: 'todo-foot' },
      el('span', { class: 'meta' }, waiting ? `${waiting} waiting for your OK` : `${s.ready} ready to post`),
      last.open && el('a', { class: 'channel-open', href: `${last.url || STUDIO}/#${waiting ? 'approval' : y ? 'analytics' : 'overview'}` }, waiting ? 'Review' : 'Open studio', icon('open', 14))),
  ].filter(Boolean));
}
const channelShown = () => !document.hidden && !panelEl('channel').hidden;
const updateChannel = () => { if (channelShown()) refreshChannel().catch(() => {}); };
renderChannel();
updateChannel();
setInterval(updateChannel, 30000);

// Keyboard: "/" to search, "Z" to hide/show panels (when not typing).
document.addEventListener('keydown', (e) => {
  const typing = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); searchEl.focus(); }
  if (e.key === 'z' || e.key === 'Z') toggleZen();
  if (e.key === 'Escape' && editing) { editing = false; renderDock(); }
  if (e.key === 'Escape') closeSceneMenu();
});

// Close the add-link form when clicking elsewhere.
document.addEventListener('mousedown', (e) => {
  const form = $('#link-form');
  if (!form.hidden && !form.contains(e.target) && !e.target.closest('.ghost-tile')) closeLinkForm();
});

// ---------- Wiring ----------

const renderers = {
  quickLinks: renderDock,
  todos: renderTodos,
  todoView: renderTodos,
  todoProject: renderTodos,
  notesV2: renderNotes,
  noteCurrent: renderNotes,
  sessions: renderSessions,
  readLater: renderReadLater,
  readView: renderReadLater,
  readTag: renderReadLater,
  snoozed: renderSnoozed,
  focus: renderFocus,
  blockedSites: renderSites,
  timeStats: renderTime,
  historyDays: () => reviewEl.open && renderReview(),
  timeView: renderTime,
  timeGoals: renderTime,
  goalExtra: renderTime,
  zen: renderZen,
  sceneMode: renderSceneMode,
  scenePlace: renderPlace,
  layout: renderLayout,
  'sync:settings': () => syncEl.open && renderSync(),
  aiSettings: async () => { await refreshAI(); if (aiEl.open) renderAI(); },
  theme: renderTheme,
  sceneSeason: renderPlace,
  weatherSettings: () => { renderWeather(); renderPlace(); },
  weather: renderWeather,
  channelLast: renderChannel,
  googleIcons: () => { renderDock(); renderReadLater(); renderSessions(); renderSnoozed(); renderSites(); renderTime(); },
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  for (const key of Object.keys(changes)) renderers[key]?.();
});

const refreshTabs = debounce(renderTabStats, 150);
chrome.tabs.onCreated.addListener(refreshTabs);
chrome.tabs.onRemoved.addListener(refreshTabs);
chrome.tabs.onUpdated.addListener((_id, change) => { if (change.url) refreshTabs(); });

// Refresh "5m ago" labels and the clock when you come back to this tab.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { renderClock(); renderTabStats(); renderSessions(); renderReadLater(); renderSnoozed(); renderTime(); renderWeather(); updateWeather(); renderChannel(); updateChannel(); }
});

renderClock();
// Tick exactly on the minute, so the clock changes when your computer's does.
(function tickClock() {
  renderClock();
  setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50);
})();
renderTabStats();
await migrate().catch(console.error); // usually already done by the background; this is just in case
syncNow().catch(() => {}); // bring in changes from your other computers (only if a sync folder is set up)
Object.entries(renderers).forEach(([key, r]) => !['sceneMode', 'scenePlace', 'sceneSeason', 'weather', 'googleIcons'].includes(key) && r());
updateWeather();
