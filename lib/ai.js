// Optional AI, using the model built into Chrome (Gemini Nano), on this computer.
// Off until you turn it on. Nothing is sent to any AI company: the model runs
// locally, and Chrome downloads it once the first time.
//
// Every feature that uses this also works without it; the AI only words
// things more nicely or suggests, and nothing changes until you accept.
import { get } from './store.js';

const LM = () => globalThis.LanguageModel;
const SUM = () => globalThis.Summarizer;
const OPTS = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

export const aiOn = async () => (await get('aiSettings'))?.mode === 'local';

// 'unsupported' (this browser has no built-in AI), 'unavailable' (it does, but
// not on this computer), 'downloadable', 'downloading', or 'available'.
export async function modelStatus() {
  if (!LM()) return 'unsupported';
  try { return await LM().availability(OPTS); } catch { return 'unavailable'; }
}

// True when it's on and ready to use without a download.
export const aiReady = async () => (await aiOn()) && (await modelStatus()) === 'available';

// Starts the one-time download. Must be called from a click.
// onProgress gets a number from 0 to 1.
export async function downloadModel(onProgress = () => {}) {
  const s = await LM().create({ ...OPTS, monitor(m) { m.addEventListener('downloadprogress', (e) => onProgress(e.loaded)); } });
  s.destroy?.();
}

// One question, one answer. With a schema, the answer is parsed JSON.
export async function ask({ system, prompt, schema, signal }) {
  if (!(await aiOn())) throw new Error('Smart features are off.');
  const session = await LM().create({ ...OPTS, signal, initialPrompts: system ? [{ role: 'system', content: system }] : [] });
  try {
    const out = await session.prompt(prompt, { signal, ...(schema ? { responseConstraint: schema } : {}) });
    if (!schema) return String(out).trim();
    try { return JSON.parse(out); } catch { return null; } // a garbled answer is ignored, never applied
  } finally { session.destroy?.(); }
}

// A few key points about a long text. Uses Chrome's summarizer when there is
// one, and the general model otherwise.
export async function summarize(text, { signal } = {}) {
  if (!(await aiOn())) throw new Error('Smart features are off.');
  if (SUM()) {
    try {
      if ((await SUM().availability()) === 'available') {
        const s = await SUM().create({ type: 'key-points', format: 'plain-text', length: 'short', signal });
        try { return tidy(await s.summarize(text, { signal })); } finally { s.destroy?.(); }
      }
    } catch (e) { if (e?.name === 'AbortError') throw e; }
  }
  return tidy(await ask({ system: 'Summarize the text in three short bullet points starting with "- ". Use only what the text says.', prompt: text, signal }));
}
const tidy = (s) => String(s).replace(/^\s*[*•]\s+/gm, '- ').replace(/\n{2,}/g, '\n').trim().slice(0, 900);

// The readable text of a page you saved, for summarizing. The request is like
// visiting the page, without your cookies.
export async function pageText(url, { signal } = {}) {
  const res = await fetch(url, { credentials: 'omit', signal });
  if (!res.ok) throw new Error(`the page answered ${res.status}`);
  if (!/html|text\/plain/.test(res.headers.get('content-type') || '')) throw new Error('it isn’t a web page');
  const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
  doc.querySelectorAll('script, style, noscript, nav, header, footer, aside, form, svg, iframe').forEach((n) => n.remove());
  const main = doc.querySelector('article, main, [role=main]') || doc.body;
  main?.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, div, br, td, blockquote').forEach((n) => n.append(' ')); // keep words apart
  const text = (main?.innerText || main?.textContent || '').replace(/\s+/g, ' ').trim();
  if (text.length < 40) throw new Error('there wasn’t enough text on it');
  return text.slice(0, 12000);
}
