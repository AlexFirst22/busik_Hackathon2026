import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { jsonSchema, streamText, tool } from 'ai';
import {
  defaults,
  findRow,
  isCloudEndpoint,
  MIN_OUTPUT_LIMIT,
  OUTPUT_LIMIT,
  OUTPUT_LIMIT_NAMES,
  REASONING_EFFORTS,
  sendRule,
} from '../src/llm/catalogue.ts';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const LOCAL = new Set(['ollama', 'lmstudio']);
const BASE = {
  ollama: 'http://localhost:11434/v1',
  lmstudio: 'http://localhost:1234/v1',
  openrouter: 'https://openrouter.ai/api/v1',
};

const TOOLS = {
  report_status: tool({
    description: 'Report the status of the task.',
    inputSchema: jsonSchema({
      type: 'object',
      properties: { status: { type: 'string', enum: ['ok'] } },
      required: ['status'],
      additionalProperties: false,
    }),
  }),
};
const SYSTEM = 'You are testing a tool connection. Call the tool report_status with status "ok", then say "done".';

let lastBody;
const fetch = async (input, init) => {
  lastBody = typeof init?.body === 'string' ? init.body : undefined;
  return globalThis.fetch(input, init);
};

function model(entry, apiKey) {
  const { kind, modelName, baseUrl } = entry;
  if (kind === 'anthropic') {
    const anthropic = createAnthropic({ apiKey, ...(baseUrl ? { baseURL: baseUrl } : {}), fetch });
    return { model: anthropic(modelName), providerOptions: { anthropic: { cacheControl: { type: 'ephemeral' } } } };
  }
  if (kind === 'gemini') {
    return { model: createGoogle({ apiKey, ...(baseUrl ? { baseURL: baseUrl } : {}), fetch })(modelName) };
  }
  if (kind === 'openai') {
    const openai = createOpenAI({ apiKey, ...(baseUrl ? { baseURL: baseUrl } : {}), fetch });
    return {
      model: openai.responses(modelName),
      providerOptions: { openai: { strictJsonSchema: false, store: false } },
    };
  }
  let url = (baseUrl || BASE[kind] || '').replace(/\/+$/, '');
  if (LOCAL.has(kind) && !url.endsWith('/v1')) url += '/v1';
  const openai = createOpenAI({ apiKey: apiKey || kind, baseURL: url, fetch });
  return { model: openai.chat(modelName), providerOptions: { openai: { strictJsonSchema: false } } };
}

async function request(made, messages, reasoning, limit) {
  for (;;) {
    const r = await requestOnce(made, messages, reasoning, limit.now);
    const said = `${r.error ?? ''} ${r.responseBody ?? ''}`;
    const refused = !r.ok && (r.status === 400 || r.status === 422) && OUTPUT_LIMIT_NAMES.test(said);
    if (!refused || limit.now <= MIN_OUTPUT_LIMIT) return r;
    limit.refusals.push(said.trim().slice(0, 300));
    limit.now = Math.max(MIN_OUTPUT_LIMIT, Math.floor(limit.now / 2));
  }
}

async function requestOnce(made, messages, reasoning, maxOutputTokens) {
  lastBody = undefined;
  const started = Date.now();
  try {
    const result = streamText({
      ...made,
      system: SYSTEM,
      messages,
      tools: TOOLS,
      maxOutputTokens,
      maxRetries: 0,
      ...(reasoning ? { reasoning } : {}),
      onError: () => undefined,
    });
    let error;
    for await (const part of result.fullStream) if (part.type === 'error') error = part.error;
    if (error) throw error;
    return {
      ok: true,
      finish: await result.finishReason,
      toolCalls: (await result.toolCalls).map(c => ({
        toolCallId: c.toolCallId,
        toolName: c.toolName,
        input: c.input,
        ...(c.providerMetadata ? { providerOptions: c.providerMetadata } : {}),
      })),
      text: (await result.text).slice(0, 200),
      usage: await result.usage,
      warnings: await result.warnings,
      serialised: serialised(lastBody),
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      status: error?.statusCode,
      error: String(error?.message ?? error).slice(0, 500),
      responseBody: typeof error?.responseBody === 'string' ? error.responseBody.slice(0, 500) : undefined,
      serialised: serialised(lastBody),
      ms: Date.now() - started,
    };
  }
}

function serialised(body) {
  let b;
  try {
    b = body ? JSON.parse(body) : undefined;
  } catch {
    return undefined;
  }
  if (!b) return undefined;
  return (
    b.reasoning_effort ??
    b.reasoning?.effort ??
    b.output_config?.effort ??
    (b.thinking ? JSON.stringify(b.thinking) : undefined) ??
    (b.generationConfig?.thinkingConfig ? JSON.stringify(b.generationConfig.thinkingConfig) : undefined)
  );
}

async function check(entry) {
  const apiKey = entry.keyEnv ? process.env[entry.keyEnv] : undefined;
  const row = findRow(entry.kind, entry.modelName, undefined, isCloudEndpoint(entry.kind, entry.baseUrl));
  const base = { ...entry, row: row?.id ?? null, capability: row?.reasoning ?? null };
  if (entry.keyEnv && !apiKey) return { ...base, status: 'not checked', why: `${entry.keyEnv} is not set` };
  if (!entry.keyEnv && !LOCAL.has(entry.kind)) return { ...base, status: 'not checked', why: 'no keyEnv' };
  const made = model(entry, apiKey);
  const cloud = isCloudEndpoint(entry.kind, entry.baseUrl);
  const window = row?.contextWindow ?? (cloud ? defaults.cloud : defaults.local).contextWindow;
  const sent = Math.max(MIN_OUTPUT_LIMIT, Math.min(OUTPUT_LIMIT, Math.floor(window / 4)));
  const limit = { now: sent, refusals: [] };
  const efforts = [];
  for (const effort of REASONING_EFFORTS) {
    const wire = sendRule(row?.reasoning, effort, row?.wire);
    const messages = [{ role: 'user', content: 'Call report_status now.' }];
    const first = await request(made, messages, wire, limit);
    const out = { effort, wire: wire ?? null, first };
    const callMade = first.ok && first.toolCalls?.[0];
    if (first.ok && !callMade) out.result = 'no tool call';
    if (callMade) {
      const c = first.toolCalls[0];
      messages.push(
        {
          role: 'assistant',
          content: [
            {
              type: 'tool-call',
              toolCallId: c.toolCallId,
              toolName: c.toolName,
              input: c.input,
              ...(c.providerOptions ? { providerOptions: c.providerOptions } : {}),
            },
          ],
        },
        {
          role: 'tool',
          content: [
            {
              type: 'tool-result',
              toolCallId: c.toolCallId,
              toolName: c.toolName,
              output: { type: 'text', value: 'ok' },
            },
          ],
        },
      );
      const second = await request(made, messages, wire, limit);
      out.second = second;
      out.result = second.ok ? 'passed' : 'second request failed';
    } else if (!first.ok) out.result = 'first request failed';
    efforts.push(out);
  }
  const status = efforts.every(e => e.result === 'passed') ? 'passed' : 'failed';
  return { ...base, status, outputLimit: { sent, taken: limit.now, refusals: limit.refusals }, efforts };
}

const [matrixPath] = process.argv.slice(2);
if (!matrixPath) {
  console.error('usage: node fixtures/smoke-models.mjs <matrix.json>');
  process.exit(2);
}
const matrix = JSON.parse(await readFile(matrixPath, 'utf8'));
const versions = Object.fromEntries(
  ['ai', '@ai-sdk/anthropic', '@ai-sdk/google', '@ai-sdk/openai'].map(p => [p, require(`${p}/package.json`).version]),
);
const results = [];
for (const entry of matrix) {
  const r = await check(entry);
  const halved =
    r.outputLimit && r.outputLimit.taken < r.outputLimit.sent ? `, output limit ${r.outputLimit.taken}` : '';
  console.log(`${r.status.padEnd(12)} ${entry.kind} ${entry.modelName} (row ${r.row ?? 'none'}${halved})`);
  for (const e of r.efforts ?? []) console.log(`    ${e.effort.padEnd(7)} → ${String(e.wire).padEnd(8)} ${e.result}`);
  results.push(r);
}
const date = new Date().toISOString().slice(0, 10);
const out = join(here, '.results', `smoke-models-${date}.json`);
await mkdir(dirname(out), { recursive: true });
await writeFile(out, JSON.stringify({ date, versions, results }, null, 2));
console.log(`report: ${out}`);
