// One search across everything: tabs, tasks, notes, saved pages, saved
// windows (and the tabs inside them), snoozed tabs, quick links, bookmarks.
// Every word you type has to appear somewhere in an item (in any order).
// Matches at the start of a title count most. Pure, so it's tested.

const norm = (s) => (s || '').toLowerCase();

// How well one field matches one word: 0 (not at all) up to 3 (title starts with it).
function fieldScore(text, word) {
  const t = norm(text);
  const i = t.indexOf(word);
  if (i < 0) return 0;
  if (i === 0) return 3;
  return /[\s\-_/.#:(]/.test(t[i - 1]) ? 2 : 1; // start of a word beats the middle of one
}

// item: {title, fields: [text, ...], weight?} → a score, or 0 if some word is missing.
export function scoreItem(item, words) {
  let total = 0;
  for (const w of words) {
    let best = fieldScore(item.title, w) * 2; // the title counts double
    for (const f of item.fields || []) best = Math.max(best, fieldScore(f, w));
    if (!best) return 0;
    total += best;
  }
  return total * (item.weight ?? 1);
}

export const queryWords = (q) => norm(q).split(/\s+/).filter(Boolean);

// Best matches first; at most `perKind` of each kind, `limit` in all.
export function rank(items, q, { perKind = 4, limit = 14 } = {}) {
  const words = queryWords(q);
  if (!words.length) return [];
  const scored = items.map((item, order) => ({ item, order, score: scoreItem(item, words) })).filter((x) => x.score > 0);
  scored.sort((a, b) => b.score - a.score || a.order - b.order);
  const count = {};
  const out = [];
  for (const { item } of scored) {
    count[item.kind] = (count[item.kind] || 0) + 1;
    if (count[item.kind] > perKind) continue;
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}
