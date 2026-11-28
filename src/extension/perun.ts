// PerunGate: the OpenAI-compatible API of the open models running on the PERUN supercomputer (Hackathon TelIT,
// TU Košice). The extension starts with it configured, so it works without setting up a provider: the key comes from
// the build's environment (WXT_PERUN_API_KEY in .env), never from the source.
import { createStorage } from '@src/store/storage';
import { keysStorage, providersStorage, settingsStorage } from '@src/store/settings';
import type { ModelEntry, ProviderConfig } from '@src/store/settings';

export const PERUN_PROVIDER_ID = 'perun';
export const PERUN_BASE_URL = import.meta.env.WXT_PERUN_BASE_URL || 'https://api.telit-hackathon2026.com/v1';
export const PERUN_DEFAULT_MODEL = import.meta.env.WXT_PERUN_MODEL || 'deepseek-v4.1-flash';

/** The chat models of the PerunGate catalog (start.telit-hackathon2026.com/api/models), with their stated limits. */
const MODELS: Array<{ name: string; contextWindow: number; vision: boolean; reasons: boolean }> = [
  { name: 'deepseek-v4.1-flash', contextWindow: 262_144, vision: false, reasons: true },
  { name: 'glm-5.3-flash', contextWindow: 262_144, vision: true, reasons: true },
  { name: 'gpt-oss-120b', contextWindow: 131_072, vision: false, reasons: false },
];

/** Set once the provider was added, so a user who removes it does not get it back at the next start. */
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

/** Adds PerunGate as a provider, its key and the default model, once per install. Runs at every worker start. */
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
