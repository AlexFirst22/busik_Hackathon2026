import { daysUntil, eventsStorage } from '@src/store/radar';
import { walletStorage } from '@src/store/wallet';
import { createStorage } from '@src/store/storage';
import { notifyRadar } from './notify';

export const RADAR_ALARM = 'nb-radar';
const DUE_DAYS = 3;

const lastReminder = createStorage<string>('nb.radarReminded', '');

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
