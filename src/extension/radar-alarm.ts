// The deadline radar's reminder: a few times a day the worker looks at the radar, and when something is due within
// three days, or overdue, a system notification says how many, once a day. Its text is the extension's own words, not
// the events' titles (which come from photos, pages and the model). Without the notifications permission, nothing.
import { daysUntil, eventsStorage } from '@src/store/radar';
import { walletStorage } from '@src/store/wallet';
import { createStorage } from '@src/store/storage';
import { notifyRadar } from './notify';

export const RADAR_ALARM = 'nb-radar';
const DUE_DAYS = 3;

/** The day the last reminder went out, so there is one a day at most. */
const lastReminder = createStorage<string>('nb.radarReminded', '');

/** How many dates are due within three days or overdue: wallet documents' expiry and stored events. */
export async function dueCount(today = new Date()): Promise<number> {
  const [docs, events] = await Promise.all([walletStorage.get(), eventsStorage.get()]);
  const dates = [...docs.flatMap(d => (d.expires ? [d.expires] : [])), ...events.map(e => e.date)];
  return dates.filter(date => daysUntil(date, today) <= DUE_DAYS).length;
}

export async function checkRadar(today = new Date()): Promise<void> {
  const day = today.toISOString().slice(0, 10);
  if ((await lastReminder.get()) === day) return;
  const due = await dueCount(today);
  if (!due) return;
  await lastReminder.set(day);
  await notifyRadar(due);
}

export function startRadarAlarm(): void {
  if (!globalThis.chrome?.alarms) return;
  void chrome.alarms.get(RADAR_ALARM).then(existing => {
    if (!existing) void chrome.alarms.create(RADAR_ALARM, { delayInMinutes: 1, periodInMinutes: 240 });
  });
}
