import { detectContext, isCloudEndpoint, probeAsk, readModelInfo, testConnection } from '@src/llm';
import type { ConnectionResult, LearntFacts } from '@src/llm';
import { providersStorage } from '@src/store/settings';
import type { ModelEntry, ProviderConfig } from '@src/store/settings';
import { t } from '@src/ui/i18n';

export interface ModelTest {
  result?: ConnectionResult;
  patch: Pick<ModelEntry, 'fromApi' | 'detectedContext' | 'detectedLoaded' | 'noToolCalling'> & {
    tested?: Omit<LearntFacts, 'at'>;
  };
}

export function listProblem(error: unknown, local: boolean): { message: string; originRefused: boolean } {
  const e = error as Error & { status?: number; originRefused?: boolean };
  return { originRefused: !!e.originRefused && local, message: e.status === 401 ? t('models.keyRefused') : e.message };
}

export const wholeTestOnAdd = (provider: ProviderConfig) => isCloudEndpoint(provider.kind, provider.baseUrl);

export async function testModel(
  provider: ProviderConfig,
  modelName: string,
  apiKey: string,
  whole: boolean,
): Promise<ModelTest> {
  const spec = { kind: provider.kind, modelName, apiKey, baseUrl: provider.baseUrl };
  const at = new Date().toISOString();
  const api = await readModelInfo(spec);
  const patch: ModelTest['patch'] = { fromApi: api ? { ...api, at } : undefined };
  if (provider.kind === 'ollama' || provider.kind === 'lmstudio') {
    const stored = provider.models.find(m => m.name === modelName);
    const detected = await detectContext(spec);
    patch.detectedContext = detected ? (detected.window ?? stored?.detectedContext) : stored?.detectedContext;
    patch.detectedLoaded = detected ? detected.loaded : stored?.detectedLoaded;
  }
  if (!whole) return { patch };
  const stored = provider.models.find(m => m.name === modelName);
  const ask = probeAsk({ ...spec, overrides: stored?.overrides, tested: stored?.tested, fromApi: patch.fromApi });
  const result = await testConnection(spec, {}, ask);
  if (result.ok) {
    patch.noToolCalling = !result.toolCalling;
    if (result.tested) patch.tested = result.tested;
  }
  return { result, patch };
}

export async function saveTest(providerId: string, baseUrl: string | undefined, modelName: string, test: ModelTest) {
  const { tested, ...patch } = test.patch;
  await providersStorage.set(list =>
    list.map(p =>
      p.id !== providerId || (p.baseUrl ?? '') !== (baseUrl ?? '')
        ? p
        : {
            ...p,
            models: p.models.map(m => {
              if (m.name !== modelName) return m;
              const { reasoningSupport, ...model } = m;
              const kept = test.result || !reasoningSupport ? model : { ...model, reasoningSupport };
              const before = test.result && m.tested ? { ...m.tested } : m.tested;
              if (before !== m.tested) {
                delete before?.contextWindow;
                delete before?.maxOutput;
              }
              const merged =
                tested && Object.keys(tested).length ? { ...before, ...tested, at: new Date().toISOString() } : before;
              return { ...kept, ...patch, ...(merged ? { tested: merged } : {}) };
            }),
          },
    ),
  );
}
