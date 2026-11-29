import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { ScriptedModel, resolveProfile } from '@src/llm';
import type { ScriptedReply } from '@src/llm';
import { appendEntry, createConversation } from '@src/store/conversations';
import { closeDb } from '@src/store/db';
import { AgentLoop, withoutTypedValues } from '../loop';
import { evidenceFound, looksLikeError } from '../evidence';
import { toolsForRun } from '../tools';
import { FakeHost, FakeLayer, ok } from '../testing/fake-layer';
import type { Result } from '@src/browser-control';

afterEach(() => {
  closeDb();
  globalThis.indexedDB = new IDBFactory();
});

const PAGE = 'heading "Rezervácia"\ntext "Termín bol úspešne rezervovaný na 3. 12. 2026 o 9:00."';

async function setup(script: ScriptedReply[], layer: FakeLayer) {
  const c = await createConversation({ mode: 'auto' });
  await appendEntry(c.id, {
    type: 'message',
    message: { role: 'user', parts: [{ type: 'text', text: 'Zarezervuj termín' }] },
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
    layer,
    host: new FakeHost(),
    signal: new AbortController().signal,
    emit: () => undefined,
    turnCap: 100,
    requireEvidence: true,
    agentTool: async call => ({ text: `${call.toolName} · ok`, isError: false }),
  });
  return loop;
}

const read = { toolCalls: [{ name: 'read', input: {}, id: 'r' }] };
const done = (evidence?: string, id = 'd') => ({
  toolCalls: [
    { name: 'done', input: { outcome: 'success', summary: 'Hotovo.', ...(evidence ? { evidence } : {}) }, id },
  ],
});
const pageLayer = (title = 'Rezervácia termínu', extra: Record<string, () => Result> = {}) => {
  const layer = new FakeLayer({ read: () => ok(PAGE), ...extra });
  layer.tabsData = {
    tabs: [{ tabId: 1, url: 'https://portal.minv.sk/rezervacia', title, active: true }],
    activeTabId: 1,
  };
  return layer;
};

describe('proof of success', () => {
  it('accepts evidence that is on the page, and keeps it with the run', async () => {
    const loop = await setup([read, done('Termín bol úspešne rezervovaný')], pageLayer());
    const end = await loop.run();
    expect(end).toMatchObject({ status: 'done', outcome: 'success' });
    expect(end.evidence).toEqual({
      quote: 'Termín bol úspešne rezervovaný',
      url: 'https://portal.minv.sk/rezervacia',
      title: 'Rezervácia termínu',
    });
  });

  it('refuses success without evidence, then with evidence the page does not have; the run ends partial', async () => {
    const loop = await setup([read, done(), done('Your appointment is confirmed', 'd2')], pageLayer());
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'partial' });
  });

  it('refuses success on an error page', async () => {
    const loop = await setup(
      [read, done('Termín bol úspešne rezervovaný'), done('Termín bol úspešne rezervovaný', 'd2')],
      pageLayer('404 – Stránka nenájdená'),
    );
    expect(await loop.run()).toMatchObject({ outcome: 'partial' });
  });

  it('refuses success right after a failed action, and accepts it once the page was checked', async () => {
    const layer = pageLayer('Rezervácia termínu', {
      click: () => ({ ok: false, text: 'error NOT_FOUND (nothing dispatched)\n[a4] is gone' }),
    });
    const loop = await setup(
      [
        read,
        { toolCalls: [{ name: 'click', input: { target: { ref: 'a4' } }, id: 'c' }] },
        done('Termín bol úspešne rezervovaný'),
        read,
        done('Termín bol úspešne rezervovaný', 'd2'),
      ],
      layer,
    );
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success' });
  });

  it('needs no page proof for a run that never touched a page', async () => {
    const loop = await setup([done()], pageLayer());
    expect(await loop.run()).toMatchObject({ status: 'done', outcome: 'success' });
  });
});

describe('evidence helpers', () => {
  it('finds evidence regardless of case, quotes and spacing', () => {
    expect(evidenceFound('«termín bol  úspešne rezervovaný»', [PAGE])).toBe(true);
    expect(evidenceFound('OK', [PAGE])).toBe(false);
  });

  it('finds evidence of several lines, each on the same page, with the outline’s words between them', () => {
    const outline = 'heading "Voľné termíny – Bratislava"\ntext "3. 12. 2026 o 9:00"\ntext "5. 12. 2026 o 13:30"';
    expect(evidenceFound('Voľné termíny – Bratislava\n3. 12. 2026 o 9:00\n5. 12. 2026 o 13:30', [outline])).toBe(true);
    expect(evidenceFound('Voľné termíny – Bratislava\n7. 12. 2026 o 8:00', [outline])).toBe(false);
  });

  it('tells error titles', () => {
    expect(looksLikeError('404 Not Found')).toBe(true);
    expect(looksLikeError('Chyba – Ministerstvo vnútra SR')).toBe(true);
    expect(looksLikeError('Ошибка сервера')).toBe(true);
    expect(looksLikeError('Elektronická rezervácia termínu')).toBe(false);
    expect(looksLikeError('Termíny 2026')).toBe(false);
    expect(looksLikeError('HTTP 500 – Internal Server Error')).toBe(true);
    expect(looksLikeError('Error 403')).toBe(true);
    expect(looksLikeError('Stránka nebola nájdená | slovensko.sk')).toBe(true);
    expect(looksLikeError('Сторінку не знайдено')).toBe(true);
    expect(looksLikeError('Seite nicht gefunden')).toBe(true);
  });

  it('does not take pages about errors or invalid documents, or numbers, for error pages', () => {
    expect(looksLikeError('Overenie neplatných dokladov – Ministerstvo vnútra SR')).toBe(false);
    expect(looksLikeError('Časté chyby v žiadosti o pobyt')).toBe(false);
    expect(looksLikeError('Formulár 401 – žiadosť o prechodný pobyt')).toBe(false);
    expect(looksLikeError('Izba 500, Bratislava')).toBe(false);
    expect(looksLikeError('Типичные ошибки при подаче')).toBe(false);
    expect(looksLikeError('Chýba vám doklad?')).toBe(false);
  });
});

describe('typed values are not evidence', () => {
  it('drops the read-back of a value the agent typed', () => {
    const text = 'set [a3] · effect: changed · postcondition met: read back «Application submitted»';
    expect(withoutTypedValues('set', text)).not.toContain('Application submitted');
    expect(withoutTypedValues('read', text)).toBe(text);
  });
});
