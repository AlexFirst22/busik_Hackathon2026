// Settings → Data: how much is stored, where to delete one conversation, the saved personal data, and Delete
// everything, which the worker carries out so that running tasks stop first.
import { useEffect, useState } from 'react';
import { Button, Notice } from '@src/ui/components';
import { SettingsCard } from './SettingsCard';
import { ProfileCard } from './ProfileCard';
import { SitesCard } from './SitesCard';
import { t } from '@src/ui/i18n';
import { DATA_REQUEST } from '@src/ui/protocol';

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function DataSection() {
  const [used, setUsed] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const measure = () =>
    void navigator.storage
      ?.estimate()
      .then(e => setUsed(e.usage ?? null))
      .catch(() => setUsed(null));
  useEffect(measure, []);
  return (
    <div className="flex flex-col gap-6">
      <h2 className="sr-only">{t('settings.nav.data')}</h2>
      <SettingsCard
        title={t('data.usage')}
        description={used === null ? '…' : t('data.usageLine', { used: size(used) })}
      />
      <SettingsCard title={t('data.conversations')} description={t('data.conversationsHint')} />
      <ProfileCard />
      <SitesCard />
      <SettingsCard title={t('data.everything')} description={t('data.everythingHint')} className="flex flex-col gap-2">
        {deleted ? <Notice tone="ok">{t('data.deleted')}</Notice> : null}
        {confirming ? (
          <div className="flex gap-2">
            <Button
              variant="danger"
              onClick={() =>
                void chrome.runtime.sendMessage({ type: DATA_REQUEST, op: 'delete-all' }).then(() => {
                  setConfirming(false);
                  setDeleted(true);
                  measure();
                })
              }>
              {t('data.everythingConfirm')}
            </Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t('common.cancel')}
            </Button>
          </div>
        ) : (
          <Button className="self-start" variant="danger" onClick={() => setConfirming(true)}>
            {t('data.everything')}
          </Button>
        )}
      </SettingsCard>
    </div>
  );
}
