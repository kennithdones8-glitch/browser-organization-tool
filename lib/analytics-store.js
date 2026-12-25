// The parts of analytics that read and write storage (the rest is in analytics.js).
import { get, update, todayKey } from './store.js';
import { rollupDays, pruneDays, pruneFocus, focusEntry } from './analytics.js';

// Summarizes finished days and drops anything older than your history setting.
// Cheap when there's nothing new, so it runs every minute.
export async function rollup() {
  const today = todayKey();
  const [timeStats, goals, goalExtra, keep] = await Promise.all([get('timeStats'), get('timeGoals'), get('goalExtra'), get('historyDays')]);
  await update('dayLog', (log) => rollupDays(log, timeStats, goals, goalExtra, today, keep));
  await update('taskLog', (log) => pruneDays(log, today, keep));
  await update('focusLog', (log) => pruneFocus(log, today, keep));
}

export async function logFocus(focus, now = Date.now()) {
  const entry = focusEntry(focus, now);
  if (!entry) return;
  await update('focusLog', (log) => (log.some((f) => f.id === entry.id) ? log : [...log, entry]));
}

// One more (or one fewer) task done on a day.
export async function countTask(day, by) {
  await update('taskLog', (log) => {
    const n = Math.max(0, (log[day] || 0) + by);
    if (n) log[day] = n; else delete log[day];
  });
}
