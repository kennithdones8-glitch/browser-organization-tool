// The Channel panel's data: a short summary from The Unknown Files studio, the
// video maker that runs on this same computer. Nothing is fetched from the
// internet here; the studio is asked at 127.0.0.1 and only answers this computer.
import { get, set } from './store.js';

export const STUDIO = 'http://127.0.0.1:8765';
const PORTS = [8765, 8766, 8767, 8768, 8769]; // the studio moves up when another program owns its usual address

const num = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);

// Keeps only what the panel shows, in the shape it expects. null = not a summary.
export function cleanSummary(d) {
  if (!d || typeof d !== 'object' || d.version !== 1) return null;
  const y = d.youtube || {};
  const p = d.now?.progress;
  return {
    channel: String(d.channel || 'Channel').slice(0, 80),
    autopilot: !!d.autopilot, paused: !!d.paused, working: !!d.working,
    now: d.now ? {
      title: String(d.now.title || '').slice(0, 120), stage: String(d.now.stage || ''),
      done: num(p?.done), total: num(p?.total),
    } : null,
    scripts: num(d.stock?.scripts) ?? 0, review: num(d.stock?.review) ?? 0, ready: num(d.stock?.ready) ?? 0,
    next: d.next && num(d.next.at) ? { title: String(d.next.title || '').slice(0, 120), at: d.next.at * 1000 } : null,
    youtube: num(y.synced) === null ? null : {
      subs: num(y.subs), views: num(y.views), views28: num(y.views28), synced: y.synced * 1000, error: y.error ? String(y.error).slice(0, 200) : '',
      days: (Array.isArray(y.days) ? y.days : []).filter((x) => Array.isArray(x) && /^\d{4}-\d\d-\d\d$/.test(x[0]) && num(x[1]) !== null).slice(-28),
      top: (Array.isArray(y.top) ? y.top : []).filter((v) => /^[\w-]{11}$/.test(v?.id)).slice(0, 3)
        .map((v) => ({ id: v.id, title: String(v.title || '').slice(0, 120), views: num(v.views), watched: num(v.watched_pct) })),
    },
  };
}

export const fmtCount = (n) => (n === null ? '–' : n < 10000 ? n.toLocaleString() : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n));

const STAGES = { research: 'Researching', script: 'Writing', storyboard: 'Planning scenes', narration: 'Recording the narrator', previews: 'Previewing scenes', animation: 'Animating', edit: 'Editing', quality: 'Checking' };
export function nowLine(s) {
  if (!s.now) return s.paused ? 'Paused' : s.autopilot ? 'Autopilot is on, nothing to do right now' : 'Nothing is being made right now';
  const pct = s.now.total ? ` · ${Math.floor((100 * s.now.done) / s.now.total)}%` : '';
  return `${STAGES[s.now.stage] || 'Working'}${pct}`;
}

// Asks the studio. When it's closed, the last answer is kept and marked as old.
export async function refreshChannel() {
  const before = await get('channelLast');
  let data = null;
  let url = STUDIO;
  const last = PORTS.find((p) => before?.url === `http://127.0.0.1:${p}`);
  for (const port of new Set([last ?? PORTS[0], ...PORTS])) {
    url = `http://127.0.0.1:${port}`;
    try {
      const res = await fetch(`${url}/api/summary`, { signal: AbortSignal.timeout(2500), cache: 'no-store', credentials: 'omit' });
      if (res.ok) data = cleanSummary(await res.json());
    } catch { /* nothing here, or another program */ }
    if (data) break;
  }
  if (data) await set('channelLast', { data, at: Date.now(), open: true, url });
  else if (before?.open) await set('channelLast', { ...before, open: false });
}
