// Panel layout: which panels sit in which of the three columns, in what
// order, and which are hidden. Pure functions, so they're easy to test.
//   layout: {columns: [[panelId, ...], [...], [...]], hidden: [panelId, ...]}

export const PANELS = {
  todo: 'To-do', notes: 'Notes', tabs: 'Tabs', snoozed: 'Snoozed', read: 'Read later', focus: 'Focus', time: 'Time', channel: 'Channel',
};
export const DEFAULT_LAYOUT = { columns: [['todo', 'notes'], ['tabs', 'snoozed', 'read'], ['focus', 'time', 'channel']], hidden: [] };

const clone = (l) => ({ columns: l.columns.map((c) => [...c]), hidden: [...l.hidden] });

// Makes any stored layout safe: three columns, every panel exactly once
// (panels added in a later version appear where they are by default).
export function normalizeLayout(layout) {
  if (!layout || !Array.isArray(layout.columns)) return clone(DEFAULT_LAYOUT);
  const seen = new Set();
  const keep = (id) => id in PANELS && !seen.has(id) && seen.add(id);
  const columns = [0, 1, 2].map((i) => (Array.isArray(layout.columns[i]) ? layout.columns[i] : []).filter(keep));
  const hidden = (Array.isArray(layout.hidden) ? layout.hidden : []).filter(keep);
  DEFAULT_LAYOUT.columns.forEach((col, i) => col.forEach((id) => { if (!seen.has(id)) { seen.add(id); columns[i].push(id); } }));
  return { columns, hidden };
}

export function findPanel(layout, id) {
  for (let c = 0; c < layout.columns.length; c++) {
    const i = layout.columns[c].indexOf(id);
    if (i >= 0) return { col: c, index: i };
  }
  return null;
}

// Moves a panel one step: 'up' / 'down' within its column, 'left' / 'right' to
// the next column (keeping roughly the same height in it).
export function movePanel(layout, id, dir) {
  const out = clone(layout);
  const at = findPanel(out, id);
  if (!at) return out;
  const col = out.columns[at.col];
  if (dir === 'up' || dir === 'down') {
    const to = at.index + (dir === 'up' ? -1 : 1);
    if (to < 0 || to >= col.length) return out;
    [col[at.index], col[to]] = [col[to], col[at.index]];
    return out;
  }
  const target = at.col + (dir === 'left' ? -1 : 1);
  if (target < 0 || target > 2) return out;
  col.splice(at.index, 1);
  out.columns[target].splice(Math.min(at.index, out.columns[target].length), 0, id);
  return out;
}

// Drops a panel at a spot (from dragging).
export function placePanel(layout, id, col, index) {
  const out = clone(layout);
  const at = findPanel(out, id);
  out.hidden = out.hidden.filter((x) => x !== id);
  if (at) {
    out.columns[at.col].splice(at.index, 1);
    if (at.col === col && at.index < index) index -= 1;
  }
  out.columns[col].splice(Math.max(0, Math.min(index, out.columns[col].length)), 0, id);
  return out;
}

export function hidePanel(layout, id) {
  const out = clone(layout);
  const at = findPanel(out, id);
  if (!at) return out;
  out.columns[at.col].splice(at.index, 1);
  out.hidden.push(id);
  return out;
}

// Shows a hidden panel again, at the bottom of the shortest column.
export function showPanel(layout, id) {
  const out = clone(layout);
  if (!out.hidden.includes(id)) return out;
  out.hidden = out.hidden.filter((x) => x !== id);
  const shortest = out.columns.reduce((best, c, i) => (c.length < out.columns[best].length ? i : best), 0);
  out.columns[shortest].push(id);
  return out;
}

export const ACCENTS = {
  amber: { name: 'Amber', color: '#ffbe76', swatch: 'linear-gradient(135deg, #ffcf86 0%, #ff9a6b 48%, #e9607a 100%)' }, // the original look (lib/base.css)
  rose: { name: 'Rose', color: '#ffa3b5', gradient: 'linear-gradient(135deg, #ffc0cc, #ff7f9a)', ink: '#3a0c18' },
  sky: { name: 'Sky', color: '#93d2ff', gradient: 'linear-gradient(135deg, #b0e0ff, #5ea9ff)', ink: '#0b2340' },
  mint: { name: 'Mint', color: '#92e6c3', gradient: 'linear-gradient(135deg, #b2f2d6, #4fcf9a)', ink: '#0b3326' },
  lilac: { name: 'Lilac', color: '#cdb6ff', gradient: 'linear-gradient(135deg, #ddcbff, #a17dff)', ink: '#23124a' },
};
export const GLASS = { clear: { name: 'Clear', scale: 0.55 }, normal: { name: 'Normal', scale: 1 }, solid: { name: 'Solid', scale: 1.75 } };
