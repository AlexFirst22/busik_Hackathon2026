import { createModel, detectContext, makePair, resolveProfile } from '@src/llm';
import {
  capabilityOf,
  findModel,
  getLive,
  keysStorage,
  learnFacts,
  learnt,
  LOCAL_KINDS,
  providersStorage,
  settingsStorage,
  usableModel,
} from '@src/store/settings';
import type { LivePair } from '@src/store/types';
import type { ResolvedModel } from '@src/agent/run';

export class ModelUnavailable extends Error {}

export async function livePair(conversationId: string | null): Promise<LivePair | null> {
  const [stored, settings, providers] = await Promise.all([
    conversationId ? getLive(conversationId) : undefined,
    settingsStorage.get(),
    providersStorage.get(),
  ]);
  const model = usableModel(providers, stored?.model, settings.defaultModel);
  if (!model) return null;
  if (stored) return { model, reasoning: stored.reasoning };
  return makePair(model, settings.reasoning, capabilityOf(providers, model));
}

export async function resolveModel(pair: LivePair | null): Promise<ResolvedModel> {
  if (!pair) throw new ModelUnavailable('No model is chosen. Add one in Settings → Providers.');
  const ref = pair.model;
  const providers = await providersStorage.get();
  const found = findModel(providers, ref);
  if (!found) throw new ModelUnavailable(`The model ${ref.model} is no longer configured. Choose another one.`);
  if (found.model.noToolCalling) {
    throw new ModelUnavailable(`${ref.model} did not pass the tool-calling test and cannot run the agent.`);
  }
  const keys = await keysStorage.get();
  let { detectedContext, detectedLoaded } = found.model;
  if (found.provider.kind === 'ollama' || found.provider.kind === 'lmstudio') {
    const spec = { kind: found.provider.kind, modelName: found.model.name, baseUrl: found.provider.baseUrl };
    const fresh = await Promise.race([
      detectContext(spec),
      new Promise<undefined>(resolve => setTimeout(() => resolve(undefined), 2_000)),
    ]);
    const window = fresh?.window ?? detectedContext;
    if (fresh && (window !== detectedContext || fresh.loaded !== !!detectedLoaded)) {
      detectedContext = window;
      detectedLoaded = fresh.loaded;
      const detected = { detectedContext: window, detectedLoaded: fresh.loaded };
      await providersStorage.set(list =>
        list.map(p =>
          p.id === found.provider.id && (p.baseUrl ?? '') === (found.provider.baseUrl ?? '')
            ? { ...p, models: p.models.map(m => (m.name === found.model.name ? { ...m, ...detected } : m)) }
            : p,
        ),
      );
    }
  }
  const profile = resolveProfile({
    kind: found.provider.kind,
    modelName: found.model.name,
    baseUrl: found.provider.baseUrl,
    overrides: found.model.overrides,
    detectedContext,
    detectedLoaded,
    ...learnt(found.model),
  });
  const chat = createModel({
    kind: found.provider.kind,
    modelName: found.model.name,
    apiKey: keys[found.provider.id],
    baseUrl: found.provider.baseUrl,
    maxOutputTokens: profile.maxOutput,
    ...(LOCAL_KINDS.has(found.provider.kind) ? { maxConcurrent: 1 } : {}),
  });
  const learn = (facts: Parameters<NonNullable<ResolvedModel['learn']>>[0]) =>
    void learnFacts(found.provider.id, found.provider.baseUrl, found.model.name, facts);
  return { ref, chat, profile, reasoning: pair.reasoning, learn };
}
