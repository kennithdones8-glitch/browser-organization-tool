// Notes: several notes instead of one box. Any #word in a note is a tag.
// A note: {id, title, body, tags: [], pinned, created, updated}
// Pure helpers only, so they're easy to test.

export const MAIN_NOTE = 'n-main'; // the note your old single notes box became

// Words like #recipes or #work-trip, lowercased, in order, without repeats.
export function tagsOf(text) {
  const out = [];
  for (const m of (text || '').matchAll(/(^|[\s(])#([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu)) {
    const tag = m[2].toLowerCase();
    if (!out.includes(tag)) out.push(tag);
  }
  return out;
}

// What a note is called in lists: its title, or else its first line.
export function noteName(note) {
  const t = (note.title || '').trim();
  if (t) return t;
  const first = (note.body || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  return first ? first.replace(/^#+\s*/, '').slice(0, 48) : 'Untitled';
}

// Pinned notes first, then the most recently changed.
export const sortNotes = (notes) => [...notes].sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));

export function makeNote({ id, title = '', body = '', pinned = false, now = Date.now() } = {}) {
  return { id: id || `n-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`, title, body, tags: tagsOf(`${title} ${body}`), pinned, created: now, updated: now };
}

// Adds a line at the end of a note's body.
export const appendLine = (body, line) => (body.trim() ? `${body.replace(/\s+$/, '')}\n${line}` : line);
