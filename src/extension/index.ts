// The product's wiring in the service worker. Listener registration stays synchronous at worker start.
import './panel';
import { addFirstShortcuts } from './first-run';
import { listenForPanels } from './panel-port';
import { RunManager } from './run-manager';
import { listenForSelections } from './selection';
import { seedPerun } from './perun';
import { checkRadar, RADAR_ALARM, startRadarAlarm } from './radar-alarm';
import { syncAbout } from '@src/agent/about-profile';
import { PROFILE_KEY } from '@src/store/profile';
import { livePair, resolveModel } from './models';
import { DATA_REQUEST } from '@src/ui/protocol';

export const runManager = new RunManager();
runManager.listenForDownloads();
runManager.listenForOpenedTabs();
listenForPanels(runManager);
listenForSelections(runManager);
// The welcome page and the first shortcut on install. Unattended check builds are installed on every run, so they
// skip both.
chrome.runtime.onInstalled.addListener(details => {
  if (details.reason === 'update') console.info(`[install] updated from ${details.previousVersion}`);
  if (details.reason !== 'install' || import.meta.env.WXT_AUTORUN_URL) return;
  void addFirstShortcuts().catch(error => console.error('[install] first shortcut failed', error));
  void chrome.tabs.create({ url: chrome.runtime.getURL('/welcome.html') });
});
// Settings → Data → Delete everything goes through the RunManager, which stops running tasks first.
chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  const m = message as { type?: string; op?: 'delete-all' };
  if (m?.type !== DATA_REQUEST || sender.id !== chrome.runtime.id) return;
  const done = m.op === 'delete-all' ? runManager.deleteAll() : Promise.reject(new Error('unknown request'));
  done.then(
    () => reply({ ok: true }),
    error => reply({ ok: false, error: String(error) }),
  );
  return true;
});
// The watchdog alarm only wakes the worker; starting it is what restores an unfinished run. The radar's alarm looks for
// deadlines due soon.
chrome.alarms?.onAlarm.addListener(alarm => {
  if (alarm.name === RADAR_ALARM) void checkRadar().catch(error => console.error('[radar] check failed', error));
});
startRadarAlarm();

/** Reads About me into the profile's fields with the default model, when it changed. */
function readAboutMe(): void {
  void syncAbout(async () => (await resolveModel(await livePair(null))).chat).catch(error =>
    console.error('[about] not read', error),
  );
}
// Whenever About me changes (the welcome page, Settings), and once at start in case it changed while the worker slept.
chrome.storage?.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !(PROFILE_KEY in changes)) return;
  const before = (changes[PROFILE_KEY].oldValue as Record<string, { value?: string }> | undefined)?.about_me?.value;
  const after = (changes[PROFILE_KEY].newValue as Record<string, { value?: string }> | undefined)?.about_me?.value;
  if (before !== after) readAboutMe();
});
readAboutMe();
// PerunGate is the built-in provider: added once, before anything reads the providers.
void seedPerun().catch(error => console.error('[perun] seed failed', error));
void runManager.restore().catch(error => console.error('[runs] restore failed', error));
