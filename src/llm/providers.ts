import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';

export type ProviderKind =
  'anthropic' | 'openai' | 'gemini' | 'openai-compatible' | 'ollama' | 'lmstudio' | 'openrouter' | 'bedrock';

export interface ModelSpec {
  kind: ProviderKind;
  modelName: string;
  apiKey?: string;
  baseUrl?: string;
  maxOutputTokens?: number;
  maxConcurrent?: number;
}

export type ProviderOptions = Record<string, Record<string, unknown>>;

export interface ChatModel {
  spec: ModelSpec;
  model: LanguageModel;
  providerOptions?: ProviderOptions;
  takeCost?: () => Promise<number | undefined>;
}

export interface CreateModelOptions {
  fetch?: typeof fetch;
}

export const DEFAULT_BASE_URLS: Partial<Record<ProviderKind, string>> = {
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

export const CHAT_COMPLETIONS_KINDS: readonly ProviderKind[] = [
  'openai-compatible',
  'ollama',
  'lmstudio',
  'openrouter',
];

const AWS_REGION = /^(?!cn-|us-iso|eu-isoe-)[a-z]{2}(-[a-z]+)+-\d+$/;

export function bedrockEndpoint(service: 'bedrock' | 'bedrock-runtime', region: string): string {
  return `https://${service}.${region}.amazonaws.com`;
}

export function bedrockRegion(baseUrl?: string): string | undefined {
  const text = baseUrl?.trim().toLowerCase() || 'us-east-1';
  const fromHost = /^(?:https?:\/\/)?bedrock(?:-runtime)?\.([a-z0-9-]+)\.amazonaws\.com\/?$/.exec(text)?.[1];
  const region = fromHost ?? text;
  return AWS_REGION.test(region) ? region : undefined;
}

export function parseBedrockKey(apiKey?: string): {
  apiKey?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  sessionToken?: string;
} {
  const raw = apiKey?.trim() ?? '';
  if (!raw) return {};
  const first = raw.indexOf(':');
  if (first === -1) return { apiKey: raw };
  const accessKeyId = raw.slice(0, first).trim();
  const rest = raw.slice(first + 1);
  const second = rest.indexOf(':');
  if (second === -1) return { accessKeyId, secretAccessKey: rest.trim() };
  const sessionToken = rest.slice(second + 1).trim();
  return { accessKeyId, secretAccessKey: rest.slice(0, second).trim(), ...(sessionToken ? { sessionToken } : {}) };
}

export function redactingFetch(apiKey: string | undefined, base?: typeof fetch): typeof fetch {
  const creds = parseBedrockKey(apiKey);
  const parts = [creds.apiKey, creds.accessKeyId, creds.secretAccessKey, creds.sessionToken]
    .filter((part): part is string => !!part && part.length >= 8)
    .flatMap(part => [part, encodeURIComponent(part), JSON.stringify(part).slice(1, -1).replaceAll('/', '\\/')]);
  const unique = [...new Set(parts)].sort((a, b) => b.length - a.length);
  const send: typeof fetch = base ?? ((input, init) => globalThis.fetch(input, init));
  if (unique.length === 0) return send;
  return async (input, init) => {
    const response = await send(input, init);
    if (response.ok) return response;
    let body = await response.text();
    for (const part of unique) body = body.split(part).join('[redacted]');
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    headers.delete('content-encoding');
    return new Response(body, { status: response.status, statusText: response.statusText, headers });
  };
}

export function bedrockProblem(baseUrl?: string, apiKey?: string): string | undefined {
  if (!bedrockRegion(baseUrl)) return 'The Bedrock region must be an AWS region, such as us-east-1.';
  const creds = parseBedrockKey(apiKey);
  if (creds.apiKey || (creds.accessKeyId && creds.secretAccessKey)) return undefined;
  return 'Bedrock needs an API key, or an access key ID and secret separated by a colon.';
}

export function openAICompatibleBaseUrl(kind: ProviderKind, baseUrl?: string): string | undefined {
  const fallback = DEFAULT_BASE_URLS[kind];
  if (kind === 'openrouter') return fallback;
  const url = (baseUrl?.trim() || fallback)?.replace(/\/+$/, '');
  if (!url) return undefined;
  if (kind === 'ollama' || kind === 'lmstudio') return url.endsWith('/v1') ? url : `${url}/v1`;
  return url;
}

export function createModel(spec: ModelSpec, options: CreateModelOptions = {}): ChatModel {
  const { kind, modelName, apiKey } = spec;
  const fetch = options.fetch;
  switch (kind) {
    case 'anthropic': {
      const anthropic = createAnthropic({
        apiKey,
        ...(spec.baseUrl ? { baseURL: spec.baseUrl } : {}),
        headers: { 'anthropic-dangerous-direct-browser-access': 'true' },
        fetch,
      });
      return {
        spec,
        model: anthropic(modelName),
        providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } },
      };
    }
    case 'gemini': {
      const google = createGoogle({ apiKey, ...(spec.baseUrl ? { baseURL: spec.baseUrl } : {}), fetch });
      return { spec, model: google(modelName) };
    }
    case 'openai': {
      const openai = createOpenAI({ apiKey, ...(spec.baseUrl ? { baseURL: spec.baseUrl } : {}), fetch });
      return {
        spec,
        model: openai.responses(modelName),
        providerOptions: { openai: { strictJsonSchema: false, store: false } },
      };
    }
    case 'bedrock': {
      const problem = bedrockProblem(spec.baseUrl, apiKey);
      if (problem) {
        const refused = createAmazonBedrock({
          region: 'us-east-1',
          baseURL: bedrockEndpoint('bedrock-runtime', 'us-east-1'),
          apiKey: 'none',
          fetch: () => Promise.reject(new Error(problem)),
        });
        return { spec, model: refused(modelName) };
      }
      const region = bedrockRegion(spec.baseUrl)!;
      const creds = parseBedrockKey(apiKey);
      const bedrock = createAmazonBedrock({
        region,
        baseURL: bedrockEndpoint('bedrock-runtime', region),
        ...creds,
        apiKey: creds.apiKey ?? '',
        fetch: redactingFetch(apiKey, fetch),
      });
      return { spec, model: bedrock(modelName) };
    }
    default: {
      const accounting = kind === 'openrouter' ? usageAccounting(fetch ?? globalThis.fetch) : null;
      const openai = createOpenAI({
        apiKey: apiKey || kind,
        baseURL: openAICompatibleBaseUrl(kind, spec.baseUrl),
        ...(kind === 'openrouter' ? { headers: { 'X-Title': 'Byrokrat' } } : {}),
        fetch: accounting?.fetch ?? fetch,
      });
      return {
        spec,
        model: openai.chat(modelName),
        providerOptions: { openai: { strictJsonSchema: false } },
        ...(accounting ? { takeCost: accounting.takeCost } : {}),
      };
    }
  }
}

export function usageAccounting(base: typeof fetch): {
  fetch: typeof fetch;
  takeCost: () => Promise<number | undefined>;
} {
  let latest: Promise<number | undefined> = Promise.resolve(undefined);
  const wrapped: typeof fetch = async (input, init) => {
    if (typeof init?.body === 'string') {
      try {
        const body = JSON.parse(init.body) as Record<string, unknown>;
        init = { ...init, body: JSON.stringify({ ...body, usage: { include: true } }) };
      } catch {
        // Not JSON: sent as it is.
      }
    }
    const response = await base(input, init);
    if (!response.body) return response;
    const [forSdk, forCost] = response.body.tee();
    latest = (async () => {
      const reader = forCost.getReader();
      const decoder = new TextDecoder();
      let text = '';
      let cost: number | undefined;
      for (;;) {
        const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
        if (done) break;
        text += decoder.decode(value, { stream: true });
        const lines = text.split('\n');
        text = lines.pop() ?? '';
        for (const line of lines) {
          const found = /"usage"\s*:\s*\{[^}]*"cost"\s*:\s*([0-9.eE+-]+)/.exec(line)?.[1];
          if (found !== undefined && Number.isFinite(Number(found))) cost = Number(found);
        }
      }
      return cost;
    })();
    return new Response(forSdk, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };
  return {
    fetch: wrapped,
    takeCost: async () => {
      const cost = await latest;
      latest = Promise.resolve(undefined);
      return cost;
    },
  };
}
