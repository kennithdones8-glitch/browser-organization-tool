// Shared visual pieces: line icons and site icons.
import { el, hostOf, faviconUrl, siteHue } from './store.js';

// Simple 24×24 line icons (drawn for Homebase; stroke follows the text color).
const PATHS = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M7 7l10 10M17 7L7 17"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  list: '<path d="M10 6.5h10M10 12h10M10 17.5h10"/><path d="M4 6.5l1.2 1.2L7.5 5.3M4 12l1.2 1.2 2.3-2.4M4 17.5l1.2 1.2 2.3-2.4"/>',
  note: '<path d="M6 3.5h8.5L19 8v12.5H6z"/><path d="M14 3.5V8.5h5M9 13h7M9 16.5h4.5"/>',
  tabs: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M7 7V5.5A1.5 1.5 0 0 1 8.5 4h7A1.5 1.5 0 0 1 17 5.5V7"/>',
  bookmark: '<path d="M7 4h10a1 1 0 0 1 1 1v15.5l-6-4-6 4V5a1 1 0 0 1 1-1z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="0.8" fill="currentColor"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V5.5a1.5 1.5 0 0 0-1.5-1.5H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>',
  layers: '<path d="M12 3.5l8.5 4.5L12 12.5 3.5 8z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.5L12 21l8.5-4.5"/>',
  save: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/>',
  open: '<path d="M14 4h6v6M20 4l-8.5 8.5"/><path d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  trash: '<path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l1 12.5a1.5 1.5 0 0 0 1.5 1.5h6a1.5 1.5 0 0 0 1.5-1.5L17.5 7M9.5 7V4.5h5V7"/>',
  panels: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 13h18"/>',
  mountain: '<path d="M3 19l6.5-10 4 6 2.5-3.5L21 19z"/><circle cx="16.5" cy="6.5" r="1.8"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
  horizon: '<path d="M3 18.5h18M6.5 18.5a5.5 5.5 0 0 1 11 0M12 4.5v3M5.2 10.2l1.6 1.6M18.8 10.2l-1.6 1.6M8 21.5h8"/>',
  auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>',
  snooze: '<path d="M18 14.5A7.5 7.5 0 0 1 9.5 6a7.5 7.5 0 1 0 8.5 8.5z"/><path d="M14.5 3.5h5l-5 5h5"/>',
  cloud: '<path d="M7.5 18.5h9.5a3.75 3.75 0 0 0 .5-7.47A5.25 5.25 0 0 0 7.4 9.6a4.45 4.45 0 0 0 .1 8.9z"/>',
  partly: '<path d="M9 3v1.5M4.2 5.2l1 1M2.8 10h1.5M13.8 5.2l-1 1"/><path d="M6.3 12a3.5 3.5 0 0 1 6.2-3.6"/><path d="M9.5 20.5h8a3.5 3.5 0 0 0 .4-6.97 5 5 0 0 0-9.6-.9 3.95 3.95 0 0 0 1.2 7.87z"/>',
  rain: '<path d="M7.5 14.5h9.5a3.5 3.5 0 0 0 .4-6.97A5 5 0 0 0 7.8 6.4 4 4 0 0 0 7.5 14.5z"/><path d="M9 17.5l-1.2 3M13 17.5l-1.2 3M17 17.5l-1.2 3"/>',
  snow: '<path d="M7.5 14.5h9.5a3.5 3.5 0 0 0 .4-6.97A5 5 0 0 0 7.8 6.4 4 4 0 0 0 7.5 14.5z"/><circle cx="8.5" cy="18" r="0.9" fill="currentColor"/><circle cx="12.5" cy="19.5" r="0.9" fill="currentColor"/><circle cx="16.5" cy="18" r="0.9" fill="currentColor"/><circle cx="10.5" cy="21.5" r="0.9" fill="currentColor"/><circle cx="14.5" cy="21.5" r="0.9" fill="currentColor"/>',
  fog: '<path d="M7.5 14.5h9.5a3.5 3.5 0 0 0 .4-6.97A5 5 0 0 0 7.8 6.4 4 4 0 0 0 7.5 14.5z"/><path d="M4.5 17.5h15M7 20.5h10"/>',
  storm: '<path d="M7.5 14.5h9.5a3.5 3.5 0 0 0 .4-6.97A5 5 0 0 0 7.8 6.4 4 4 0 0 0 7.5 14.5z"/><path d="M13 15.5l-2.2 3.3h3.2l-2.2 3.4"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5M5 19.5h14"/>',
  repeat: '<path d="M17 3.5l3 3-3 3"/><path d="M4 11.5v-1a4 4 0 014-4h12"/><path d="M7 20.5l-3-3 3-3"/><path d="M20 12.5v1a4 4 0 01-4 4H4"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6.1A9.8 9.8 0 0112 6c5 0 9 6 9 6a17 17 0 01-2.6 3.2M6.6 6.6C4.3 8.2 3 12 3 12s4 6 9 6c1.6 0 3-.4 4.3-1"/><path d="M9.9 9.9a3 3 0 004.2 4.2"/>',
  eye: '<path d="M3 12s4-6 9-6 9 6 9 6-4 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.6"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  pin: '<path d="M9 4h6l-1 6 3 3H7l3-3z"/><path d="M12 13v7"/>',
  sparkle: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  tag: '<path d="M3.5 12.5V4.5a1 1 0 011-1h8l8 8-9 9z"/><circle cx="8" cy="8" r="1.3"/>',
  undo: '<path d="M9 14.5L4.5 10 9 5.5"/><path d="M4.5 10H14a5.5 5.5 0 010 11h-3"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M10 9v6l5-3z"/>',
  play: '<path d="M8.5 5.5v13l10-6.5z"/>',
  grip: '<circle cx="9" cy="7" r="1"/><circle cx="15" cy="7" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="9" cy="17" r="1"/><circle cx="15" cy="17" r="1"/>',
};

export function icon(name, size = 18) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  svg.innerHTML = PATHS[name] ?? ''; // fixed strings above, never user data
  return svg;
}

// Fill <svg data-icon="name"> placeholders written in HTML.
export function hydrateIcons(root = document) {
  for (const ph of root.querySelectorAll('[data-icon]')) {
    ph.replaceWith(icon(ph.dataset.icon, Number(ph.dataset.size) || 18));
  }
}

// ---------- Site icons ----------
// Icons come from Chrome's own icon store (sites in your history), so no one
// else learns which sites you use. Chrome answers with a plain globe for sites
// it has no icon for; those get a colored letter instead, or, if you turned on
// "Get missing icons from Google", Google's copy.

let googleIcons = false;
chrome.storage.local.get('googleIcons').then((r) => { googleIcons = !!r.googleIcons; }).catch(() => {});
chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.googleIcons) googleIcons = !!c.googleIcons.newValue; });

const localIcon = (url, px) => chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=${px}`);

// A tiny fingerprint of an image, to tell Chrome's "no icon" globe apart.
function fingerprint(img) {
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 8, 8);
  return g.getImageData(0, 0, 8, 8).data.join(',');
}
const placeholders = {}; // size → fingerprint of Chrome's globe at that size
function placeholderFor(px) {
  return (placeholders[px] ??= new Promise((resolve) => {
    const probe = new Image();
    probe.onload = () => resolve(fingerprint(probe));
    probe.onerror = () => resolve(null);
    probe.src = localIcon('https://homebase-no-icon.invalid/', px);
  }));
}

// A site's icon, or a colored monogram if there isn't one.
export function siteIcon(url, size = 16) {
  const host = hostOf(url);
  const letter = () => {
    const span = el('span', { class: 'site-icon letter' }, (host[0] || '•').toUpperCase());
    span.style.setProperty('--hue', siteHue(host));
    span.style.width = span.style.height = `${size}px`;
    span.style.fontSize = `${Math.round(size * 0.55)}px`;
    return span;
  };
  if (!/^https?:/.test(url || '')) return letter();
  const px = size * 2 <= 32 ? 32 : 64; // sharp on high-resolution screens
  const img = el('img', { class: 'site-icon', src: localIcon(url, px), alt: '', width: size, height: size, loading: 'lazy' });
  const fallback = () => {
    const remote = googleIcons && faviconUrl(url);
    if (!remote) return img.replaceWith(letter());
    img.referrerPolicy = 'no-referrer';
    img.onload = null;
    img.onerror = () => img.replaceWith(letter());
    img.src = remote;
  };
  img.onerror = fallback;
  img.onload = async () => {
    if (!img.src.startsWith('chrome-extension:')) return;
    const globe = await placeholderFor(px);
    if (globe && fingerprint(img) === globe) fallback();
  };
  return img;
}
