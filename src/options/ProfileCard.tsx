// Settings → Data → Saved personal data: what the user agreed to keep from Migra Perun's forms, with Delete for each
// answer and for all of them. The data stays in chrome.storage.local on this computer.
import { Button } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { profileStorage, removeFromProfile } from '@src/store/profile';
import type { Profile } from '@src/store/profile';
import { SettingsCard } from './SettingsCard';
import { Flag } from '@src/ui/flag';
import { countryCode } from '@src/store/countries';

const EMPTY: Profile = {};

export function ProfileCard() {
  const profile = useStorage(profileStorage, EMPTY);
  const entries = Object.entries(profile);
  return (
    <SettingsCard title={t('profile.title')} description={t('profile.hint')} className="flex flex-col gap-2">
      <button
        type="button"
        className="self-start text-sm text-nb-link underline-offset-2 hover:underline"
        onClick={() => void chrome.tabs.create({ url: chrome.runtime.getURL('/welcome.html') })}>
        {t('profile.welcome')}
      </button>
      {entries.length ? (
        <>
          <ul className="flex flex-col divide-y divide-nb-border/60 text-sm">
            {entries.map(([key, v]) => (
              <li key={key} className="flex items-center gap-3 py-1.5">
                <span className="w-40 shrink-0 truncate text-nb-muted" title={key}>
                  {v.label || key}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {key.endsWith('_country') || key === 'nationality' ? (
                    <Flag code={countryCode(v.value)} width={18} />
                  ) : null}
                  <span className="truncate">{v.value}</span>
                  {v.source === 'about' ? (
                    <span className="shrink-0 rounded-full bg-nb-surface px-2 py-px text-[10px] text-nb-muted">
                      {t('form.fromAbout')}
                    </span>
                  ) : null}
                </span>
                <Button variant="secondary" onClick={() => void removeFromProfile(key)}>
                  {t('profile.delete')}
                </Button>
              </li>
            ))}
          </ul>
          <Button variant="danger" className="self-start" onClick={() => void profileStorage.set({})}>
            {t('profile.deleteAll')}
          </Button>
        </>
      ) : (
        <p className="text-sm text-nb-muted">{t('profile.empty')}</p>
      )}
    </SettingsCard>
  );
}
