// Settings → Data → Sites that worked: the pages where tasks reached their goal, with proof, by country and flag.
// Export saves one text file per country into the Downloads folder: Migra Perun/<code>/sites.md.
import { useState } from 'react';
import { Button, Notice } from '@src/ui/components';
import { useStorage } from '@src/ui/hooks';
import { t } from '@src/ui/i18n';
import { Flag } from '@src/ui/flag';
import { requestOptionalPermissions } from '@src/ui/optional-permissions';
import { countryName } from '@src/store/countries';
import { removeSite, sitesMarkdown, sitesStorage } from '@src/store/sites';
import { isOfficialUrl } from '@src/store/official-sites';
import type { SavedSites } from '@src/store/sites';
import { SettingsCard } from './SettingsCard';

const EMPTY: SavedSites = {};

/** Saves each country's file under Downloads/Migra Perun/<code>/sites.md, replacing an older export. */
async function exportSites(sites: SavedSites): Promise<number> {
  let saved = 0;
  for (const [country, list] of Object.entries(sites)) {
    if (!list.length) continue;
    const url = `data:text/markdown;charset=utf-8,${encodeURIComponent(sitesMarkdown(country, list))}`;
    await chrome.downloads.download({
      url,
      filename: `Migra Perun/${country.toLowerCase()}/sites.md`,
      conflictAction: 'overwrite',
      saveAs: false,
    });
    saved++;
  }
  return saved;
}

export function SitesCard() {
  const sites = useStorage(sitesStorage, EMPTY);
  const [message, setMessage] = useState<{ tone: 'ok' | 'warn'; text: string } | null>(null);
  const countries = Object.entries(sites)
    .filter(([, list]) => list.length)
    .sort(([a], [b]) => countryName(a).localeCompare(countryName(b)));
  return (
    <SettingsCard title={t('sites.title')} description={t('sites.hint')} className="flex flex-col gap-4">
      {countries.length ? (
        countries.map(([country, list]) => (
          <section key={country} className="flex flex-col gap-1.5">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Flag code={country === 'INTL' ? undefined : country} width={20} />
              {country === 'INTL' ? t('sites.international') : countryName(country)}
              <span className="font-normal text-nb-muted">· {list.length}</span>
            </h3>
            <ul className="flex flex-col divide-y divide-nb-border/60 text-sm">
              {list.map(site => (
                <li key={site.id} className="flex items-start gap-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1.5 truncate font-medium">
                      <span className="truncate">{site.task}</span>
                      {isOfficialUrl(site.url, country) ? (
                        <span className="shrink-0 rounded-full border border-nb-border px-1.5 text-[10px] font-medium text-nb-muted">
                          {t('sites.official')}
                        </span>
                      ) : null}
                    </p>
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noreferrer"
                      className="block truncate text-xs text-nb-link underline-offset-2 hover:underline">
                      {site.url}
                    </a>
                    {site.evidence ? <p className="truncate text-xs text-nb-muted">✓ «{site.evidence}»</p> : null}
                  </div>
                  <span className="shrink-0 rounded-full bg-nb-positive-faint px-2 py-0.5 text-xs font-medium tabular-nums text-nb-positive-text dark:bg-nb-positive-soft">
                    {t('sites.worked', { count: site.successes })}
                  </span>
                  <Button variant="secondary" onClick={() => void removeSite(country, site.id)}>
                    {t('profile.delete')}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))
      ) : (
        <p className="text-sm text-nb-muted">{t('sites.empty')}</p>
      )}
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}
      {countries.length ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            onClick={() =>
              // The permission is asked inside the click, before anything is awaited: Chrome needs the gesture.
              void requestOptionalPermissions(['downloads']).then(async allowed => {
                if (!allowed) return setMessage({ tone: 'warn', text: t('sites.needDownloads') });
                const saved = await exportSites(sites).catch(() => 0);
                setMessage(
                  saved
                    ? { tone: 'ok', text: t('sites.exported', { count: saved }) }
                    : { tone: 'warn', text: t('sites.exportFailed') },
                );
              })
            }>
            {t('sites.export')}
          </Button>
          <Button variant="danger" onClick={() => void sitesStorage.set({})}>
            {t('profile.deleteAll')}
          </Button>
        </div>
      ) : null}
    </SettingsCard>
  );
}
