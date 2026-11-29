// The OCP booking form: the model typed the day and the year of birth as numbers, the layer refused the whole
// fill_form, and nothing was filled. The loop now sends them as text.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ScriptedModel, resolveProfile } from '@src/llm';
import { appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { TOOL_SPECS } from '@src/browser-control';
import { AgentLoop } from '../loop';
import { textValues, toolsForRun } from '../tools';
import { FakeHost, FakeLayer } from '../testing/fake-layer';

/** The layer's own argument check for a tool. */
const accepts = (tool: string, args: unknown) => TOOL_SPECS.find(s => s.name === tool)!.args.safeParse(args).success;

afterEach(() => {
  closeDb();
  globalThis.indexedDB = new IDBFactory();
});

/** The fields exactly as DeepSeek sent them on the booking page. */
const FIELDS = [
  { target: { ref: 'a10' }, value: 'Ivan' },
  { target: { ref: 'a11' }, value: 'Petrenko' },
  { target: { ref: 'a12' }, value: 17 },
  { target: { ref: 'a13' }, value: '05' },
  { target: { ref: 'a14' }, value: 1990 },
  { target: { ref: 'a16' }, value: 'FA123456' },
];

describe('typed numbers', () => {
  it('become text the layer takes, and nothing else changes', () => {
    const fill = textValues('fill_form', { fields: FIELDS });
    expect((fill.fields as Array<{ value: unknown }>).map(f => f.value)).toEqual([
      'Ivan',
      'Petrenko',
      '17',
      '05',
      '1990',
      'FA123456',
    ]);
    expect(accepts('fill_form', fill)).toBe(true);
    expect(accepts('set', textValues('set', { target: { ref: 'a14' }, value: 1990 }))).toBe(true);
    expect(accepts('type', textValues('type', { text: 421901234567 }))).toBe(true);
    // A checkbox's true stays true; another tool's numbers are not touched.
    expect(textValues('set', { target: { ref: 'a19' }, value: true }).value).toBe(true);
    expect(textValues('scroll', { by: { px: 300 } })).toEqual({ by: { px: 300 } });
  });

  it('reach the page as text through the loop', async () => {
    const c = await createConversation({ mode: 'auto' });
    await appendEntry(c.id, {
      type: 'message',
      message: { role: 'user', parts: [{ type: 'text', text: 'Fill it in' }] },
    });
    const layer = new FakeLayer();
    const loop = new AgentLoop({
      conversationId: c.id,
      runId: 'r1',
      model: {
        ref: { providerId: 'p', model: 'm' },
        chat: new ScriptedModel([
          { toolCalls: [{ name: 'fill_form', input: { fields: FIELDS }, id: 'f' }] },
          { toolCalls: [{ name: 'done', input: { outcome: 'partial', summary: 'Filled.' }, id: 'd' }] },
        ]).chat(),
        profile: resolveProfile({ kind: 'openai-compatible', modelName: 'm' }),
        reasoning: 'none',
      },
      system: 'sys',
      tools: toolsForRun({ vision: false }),
      layer,
      host: new FakeHost(),
      signal: new AbortController().signal,
      emit: () => undefined,
      turnCap: 10,
    });
    await loop.run();
    const sent = layer.calls.find(call => call.tool === 'fill_form')!.args as { fields: Array<{ value: unknown }> };
    expect(sent.fields.map(f => f.value)).toEqual(['Ivan', 'Petrenko', '17', '05', '1990', 'FA123456']);
  });
});
