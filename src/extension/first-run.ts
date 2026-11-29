import { saveShortcut } from '@src/store';
import { setLanguage, t } from '@src/ui/i18n';

export async function addFirstShortcuts(id?: string): Promise<void> {
  await setLanguage('auto');
  await saveShortcut({
    ...(id ? { id } : {}),
    name: 'summarize',
    description: t('panel.starter.summarize'),
    text: t('panel.starter.summarizeText'),
  });
}
