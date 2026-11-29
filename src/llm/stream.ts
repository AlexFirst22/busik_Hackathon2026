import { jsonSchema, streamText, tool } from 'ai';
import type { JSONSchema7, ModelMessage, ToolSet } from 'ai';
import type { ChatModel } from './providers';
import type { WireEffort } from './catalogue';
import { errorText, getApiCallStatusCode, isRetryable, retryAfterMs, unwrapError } from './errors';
import { MIN_OUTPUT_LIMIT, OUTPUT_LIMIT_NAMES } from './catalogue';
import { isContextOverflow, statedContextLimit } from './overflow';
import { withSlot } from './limiter';

export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  cost?: number;
}

export interface ToolDefinition {
  description: string;
  parameters: unknown;
}

export interface ToolCallRequest {
  toolCallId: string;
  toolName: string;
  input: unknown;
  invalid?: string;
  providerOptions?: Record<string, unknown>;
}

export type TurnFinish =
  'stop' | 'length' | 'tool-calls' | 'content-filter' | 'error' | 'interrupted' | 'other' | 'aborted';

export interface TurnResult {
  text: string;
  toolCalls: ToolCallRequest[];
  finish: TurnFinish;
  usage: TokenUsage | null;
  error?: {
    message: string;
    status?: number;
    overflow: boolean;
    limit?: number;
    network?: boolean;
  };
  durationMs: number;
  attempts: number;
  reasoningDropped?: boolean;
  noneRefused?: boolean;
  imagesDropped?: boolean;
  reasoningIgnored?: boolean;
  outputLimit?: number;
}

export interface RetryPolicy {
  attempts: number;
  baseMs: number;
  maxMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = { attempts: 3, baseMs: 1000, maxMs: 30_000 };

export interface TurnRequest {
  chat: ChatModel;
  system: string;
  messages: ModelMessage[];
  tools?: Record<string, ToolDefinition>;
  toolChoice?: 'auto' | 'none' | 'required';
  maxOutputTokens?: number;
  reasoning?: WireEffort;
  noneRetry?: WireEffort;
  fallback?: false;
  signal?: AbortSignal;
  onTextDelta?: (delta: string) => void;
  retry?: RetryPolicy;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export function toToolSet(tools: Record<string, ToolDefinition>): ToolSet {
  return Object.fromEntries(
    Object.entries(tools).map(([name, t]) => [
      name,
      tool({ description: t.description, inputSchema: jsonSchema(t.parameters as JSONSchema7) }),
    ]),
  );
}

function sleepFor(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export function backoffMs(attempt: number, policy: RetryPolicy, error: unknown, random = Math.random): number {
  const asked = retryAfterMs(error);
  if (asked !== undefined) return Math.min(asked, policy.maxMs);
  const exp = policy.baseMs * 2 ** (attempt - 1);
  return Math.min(policy.maxMs, exp / 2 + random() * (exp / 2));
}

export function toUsage(usage: {
  inputTokens: number | undefined;
  outputTokens: number | undefined;
  inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number };
  outputTokenDetails?: { reasoningTokens?: number };
  raw?: unknown;
}): TokenUsage | null {
  if (usage.inputTokens === undefined && usage.outputTokens === undefined) return null;
  const cost = (usage.raw as { cost?: unknown } | undefined)?.cost;
  const reasoning = usage.outputTokenDetails?.reasoningTokens;
  return {
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0,
    cacheRead: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWrite: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
    ...(reasoning ? { reasoning } : {}),
    ...(typeof cost === 'number' && cost >= 0 ? { cost } : {}),
  };
}

export function refusesReasoning(status: number | undefined, message: string): boolean {
  return status === 400 && /reasoning|thinking|effort/i.test(message);
}

export function refusesOutputLimit(status: number | undefined, message: string): boolean {
  return (status === 400 || status === 422) && OUTPUT_LIMIT_NAMES.test(message);
}

export function refusesImages(status: number | undefined, message: string): boolean {
  return status === 400 && /image|vision|multimodal/i.test(message);
}

export const IMAGE_NOT_SENT = '[An image was here; this model does not take images.]';

const isImagePart = (part: unknown) => {
  const p = part as { type?: string; mediaType?: string };
  return p?.type === 'image' || (p?.type === 'file' && !!p.mediaType?.startsWith('image/'));
};

export function withoutImages(messages: ModelMessage[]): ModelMessage[] | null {
  let found = false;
  const out = messages.map(m => {
    if (!Array.isArray(m.content)) return m;
    const content = (m.content as unknown[]).map(part => {
      if (!isImagePart(part)) return part;
      found = true;
      return { type: 'text', text: IMAGE_NOT_SENT };
    });
    return { ...m, content } as ModelMessage;
  });
  return found ? out : null;
}

export async function streamTurn(request: TurnRequest): Promise<TurnResult> {
  const { maxConcurrent, baseUrl, kind } = request.chat.spec;
  if (!maxConcurrent) return streamTurnNow(request);
  try {
    return await withSlot(`${kind} ${baseUrl ?? ''}`, maxConcurrent, () => streamTurnNow(request), request.signal);
  } catch {
    return { text: '', toolCalls: [], finish: 'aborted', usage: null, durationMs: 0, attempts: 0 };
  }
}

async function streamTurnNow(request: TurnRequest): Promise<TurnResult> {
  const policy = request.retry ?? DEFAULT_RETRY;
  const sleep = request.sleep ?? sleepFor;
  const start = Date.now();
  const tools = request.tools && Object.keys(request.tools).length ? toToolSet(request.tools) : undefined;
  let attempt = 0;
  let reasoning = request.reasoning;
  let reasoningDropped = false;
  let noneRetry = request.noneRetry;
  let noneRefused = false;
  let messages = request.messages;
  let imagesDropped = false;
  let reasoningIgnored = false;
  let maxOutputTokens = request.maxOutputTokens ?? request.chat.spec.maxOutputTokens;
  let outputLimit: number | undefined;
  for (;;) {
    attempt++;
    let text = '';
    let started = false;
    const toolCalls: ToolCallRequest[] = [];
    let finish: TurnFinish = 'other';
    let usage: TokenUsage | null = null;
    let failure: unknown;
    try {
      const result = streamText({
        model: request.chat.model,
        system: request.system,
        messages,
        tools,
        toolChoice: tools ? (request.toolChoice ?? 'auto') : undefined,
        maxOutputTokens,
        ...(reasoning ? { reasoning } : {}),
        maxRetries: 0,
        abortSignal: request.signal,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        providerOptions: request.chat.providerOptions as any,
        onError: () => undefined,
      });
      for await (const part of result.fullStream) {
        switch (part.type) {
          case 'text-delta':
            started = true;
            text += part.text;
            request.onTextDelta?.(part.text);
            break;
          case 'reasoning-delta':
            started = true;
            break;
          case 'tool-call': {
            started = true;
            const invalid = 'invalid' in part && part.invalid ? errorText(part.error) : undefined;
            toolCalls.push({
              toolCallId: part.toolCallId,
              toolName: part.toolName,
              input: part.input,
              invalid,
              ...(part.providerMetadata ? { providerOptions: part.providerMetadata } : {}),
            });
            break;
          }
          case 'start-step':
            if (part.warnings.some(w => /reasoning|effort|thinking/i.test(JSON.stringify(w)))) reasoningIgnored = true;
            break;
          case 'finish-step':
            usage = toUsage(part.usage);
            break;
          case 'finish':
            finish = part.finishReason;
            usage = usage ?? toUsage(part.totalUsage);
            break;
          case 'abort':
            finish = 'aborted';
            break;
          case 'error':
            failure = part.error;
            break;
        }
      }
    } catch (error) {
      failure = error;
    }
    if (request.signal?.aborted) {
      return { text, toolCalls: [], finish: 'aborted', usage, durationMs: Date.now() - start, attempts: attempt };
    }
    if (failure === undefined) {
      const cost = usage && usage.cost === undefined ? await request.chat.takeCost?.() : undefined;
      if (usage && cost !== undefined) usage = { ...usage, cost };
      return {
        text,
        toolCalls,
        finish,
        usage,
        durationMs: Date.now() - start,
        attempts: attempt,
        ...(reasoningDropped ? { reasoningDropped } : {}),
        ...(noneRefused && !reasoningDropped ? { noneRefused } : {}),
        ...(imagesDropped ? { imagesDropped } : {}),
        ...(reasoningIgnored ? { reasoningIgnored } : {}),
        ...(outputLimit ? { outputLimit } : {}),
      };
    }
    const status = getApiCallStatusCode(failure);
    const fallback = !started && request.fallback !== false;
    if (fallback && reasoning !== undefined && refusesReasoning(status, errorText(failure))) {
      if (noneRetry !== undefined) {
        reasoning = noneRetry;
        noneRetry = undefined;
        noneRefused = true;
      } else {
        reasoning = undefined;
        reasoningDropped = true;
      }
      attempt--;
      continue;
    }
    if (
      fallback &&
      maxOutputTokens !== undefined &&
      maxOutputTokens > MIN_OUTPUT_LIMIT &&
      refusesOutputLimit(status, errorText(failure)) &&
      !isContextOverflow(failure)
    ) {
      maxOutputTokens = Math.max(MIN_OUTPUT_LIMIT, Math.floor(maxOutputTokens / 2));
      outputLimit = maxOutputTokens;
      attempt--;
      continue;
    }
    const stripped = fallback && refusesImages(status, errorText(failure)) ? withoutImages(messages) : null;
    if (stripped) {
      messages = stripped;
      imagesDropped = true;
      attempt--;
      continue;
    }
    if (!started && attempt < policy.attempts && isRetryable(failure)) {
      await sleep(backoffMs(attempt, policy, failure), request.signal);
      if (request.signal?.aborted) {
        return { text, toolCalls: [], finish: 'aborted', usage, durationMs: Date.now() - start, attempts: attempt };
      }
      continue;
    }
    const overflow = isContextOverflow(failure);
    const limit = overflow && status !== 413 ? statedContextLimit(errorText(failure)) : undefined;
    return {
      text,
      toolCalls: [],
      finish: 'error',
      usage,
      error: {
        message: errorText(failure),
        status: getApiCallStatusCode(failure),
        overflow,
        ...(limit ? { limit } : {}),
        network: unwrapError(failure) instanceof TypeError,
      },
      durationMs: Date.now() - start,
      attempts: attempt,
      ...(reasoningDropped ? { reasoningDropped } : {}),
      ...(imagesDropped ? { imagesDropped } : {}),
      ...(outputLimit && !refusesOutputLimit(status, errorText(failure)) ? { outputLimit } : {}),
    };
  }
}
