import { createStorage } from '@src/store/storage';
import { keysStorage, providersStorage, settingsStorage } from '@src/store/settings';
import type { ModelEntry, ProviderConfig } from '@src/store/settings';

export const PERUN_PROVIDER_ID = 'perun';
export const PERUN_BASE_URL = import.meta.env.WXT_PERUN_BASE_URL || 'https://api.telit-hackathon2026.com/v1';
export const PERUN_DEFAULT_MODEL = import.meta.env.WXT_PERUN_MODEL || 'deepseek-v4.1-flash';

const MODELS: Array<{ name: string; contextWindow: number; vision: boolean; reasons: boolean }> = [
  { name: 'deepseek-v4.1-flash', contextWindow: 262_144, vision: false, reasons: true },
  { name: 'glm-5.3-flash', contextWindow: 262_144, vision: true, reasons: true },
  { name: 'gpt-oss-120b', contextWindow: 131_072, vision: false, reasons: false },
];

const seeded = createStorage<boolean>('nb.perunSeeded', false);

function perunProvider(): ProviderConfig {
  const at = new Date().toISOString();
  const models: ModelEntry[] = MODELS.map(m => ({
    name: m.name,
    fromApi: { contextWindow: m.contextWindow, maxOutput: 32_768, vision: m.vision, reasons: m.reasons, at },
  }));
  return {
    id: PERUN_PROVIDER_ID,
    kind: 'openai-compatible',
    name: 'PERUN (Hackathon TelIT)',
    baseUrl: PERUN_BASE_URL,
    models,
  };
}

export async function seedPerun(): Promise<void> {
  if (await seeded.get()) return;
  const apiKey = import.meta.env.WXT_PERUN_API_KEY?.trim();
  await providersStorage.set(list => (list.some(p => p.id === PERUN_PROVIDER_ID) ? list : [perunProvider(), ...list]));
  if (apiKey)
    await keysStorage.set(keys => (keys[PERUN_PROVIDER_ID] ? keys : { ...keys, [PERUN_PROVIDER_ID]: apiKey }));
  await settingsStorage.set(s =>
    s.defaultModel ? s : { ...s, defaultModel: { providerId: PERUN_PROVIDER_ID, model: PERUN_DEFAULT_MODEL } },
  );
  await seeded.set(true);
  console.info(`[perun] provider added${apiKey ? ' with its key' : ', no key in the build (WXT_PERUN_API_KEY)'}`);
}
