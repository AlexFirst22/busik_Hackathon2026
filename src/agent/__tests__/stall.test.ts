// A reply without a tool call: an answer ends the run; an empty reply, an announcement, or a reply that leaves the plan
// unfinished makes the agent go on, and after two such replies in a row the run pauses with Continue.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ScriptedModel, resolveProfile } from '@src/llm';
import type { ScriptedReply } from '@src/llm';
import { activeBranch, appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { RUN_STALLED } from '@src/store/types';
import { AgentLoop, promisesMore } from '../loop';
import { toolsForRun } from '../tools';
import { FakeHost, FakeLayer } from '../testing/fake-layer';

afterEach(() => {
  closeDb();
  globalThis.indexedDB = new IDBFactory();
});

async function setup(script: ScriptedReply[]) {
  const c = await createConversation({ mode: 'ask' });
  await appendEntry(c.id, {
    type: 'message',
    message: { role: 'user', parts: [{ type: 'text', text: 'Найди термины ВНЖ в Словакии' }] },
  });
  const loop = new AgentLoop({
    conversationId: c.id,
    runId: 'r1',
    model: {
      ref: { providerId: 'p', model: 'm' },
      chat: new ScriptedModel(script).chat(),
      profile: resolveProfile({ kind: 'openai-compatible', modelName: 'm' }),
      reasoning: 'none',
    },
    system: 'sys',
    tools: toolsForRun({ vision: false }),
    layer: new FakeLayer(),
    host: new FakeHost(),
    signal: new AbortController().signal,
    emit: () => undefined,
    turnCap: 100,
    // The worker's tools: plan_steps goes through.
    agentTool: async call => ({ text: `${call.toolName} · ok`, isError: false }),
  });
  return { c, loop };
}

const plan = (status: 'active' | 'done') => ({
  toolCalls: [
    { name: 'plan_steps', input: { goal: 'g', steps: [{ title: 'Найти термины', status }] }, id: `p-${status}` },
  ],
});
const done = { toolCalls: [{ name: 'done', input: { outcome: 'success', summary: 'Готово.' }, id: 'd' }] };

async function notes(conversationId: string): Promise<string[]> {
  return (await activeBranch(conversationId)).flatMap(e =>
    e.type === 'message' && e.appOwned ? e.message.parts.flatMap(p => (p.type === 'text' ? [p.text] : [])) : [],
  );
}

describe('a reply without a tool call', () => {
  it('ends the run when it is an answer', async () => {
    const { loop } = await setup([{ text: 'ВНЖ — это вид на жительство.' }]);
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success', turns: 1 });
  });

  it('goes on after an empty reply, and the task finishes', async () => {
    const { c, loop } = await setup([{ text: '' }, plan('active'), plan('done'), done]);
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success' });
    expect((await notes(c.id)).some(n => n.includes('your reply had no tool call'))).toBe(true);
  });

  it('goes on after a reply that only announces the work', async () => {
    const { loop } = await setup([{ text: 'Сейчас найду термины на сайте МВД.' }, plan('done'), done]);
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success' });
  });

  it('does not end with an answer while its plan is unfinished', async () => {
    const { loop } = await setup([plan('active'), { text: 'Термины есть на портале.' }, done]);
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success', turns: 3 });
  });

  it('pauses with Continue after replies that keep doing nothing', async () => {
    const { loop } = await setup([{ text: '' }, { text: '' }, { text: '' }]);
    expect(await loop.run()).toMatchObject({ status: 'capped', outcome: 'partial', reason: RUN_STALLED, turns: 3 });
  });
});

describe('promisesMore', () => {
  it('tells an announcement from an answer', () => {
    expect(promisesMore('')).toBe(true);
    expect(promisesMore("I'll open the reservation system now.")).toBe(true);
    expect(promisesMore('Сначала открою сайт МВД')).toBe(true);
    expect(promisesMore('Вот список терминов:')).toBe(true);
    expect(promisesMore('Ближайший свободный термин — 3 декабря в 9:00.')).toBe(false);
    expect(promisesMore('A residence permit is called prechodný pobyt.')).toBe(false);
  });
});
