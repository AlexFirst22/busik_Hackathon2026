// A finished task in brief, for Recent tasks; and what the Summary card shows besides the answer: the pages it worked
// on (official ones first), the proof, the dates it added.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { firstLine, latestTask, taskCard } from '../task';
import type { DisplayEntry, ToolRow } from '../protocol';
import { closeDb } from '@src/store/db';
import { createConversation, listConversations, updateConversation } from '@src/store/conversations';

afterEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

const row = (id: string, tool: string, args: object, page?: { url: string; title: string }): ToolRow => ({
  toolCallId: id,
  tool,
  args,
  status: 'done',
  ...(page ? { result: { ok: true, page } } : {}),
});

const ENTRIES: DisplayEntry[] = [
  { kind: 'user', id: 'u', text: 'Predĺž mi pobyt', at: '2026-11-29T10:00:00.000Z' },
  {
    kind: 'assistant',
    id: 'a',
    text: '',
    at: '2026-11-29T10:05:00.000Z',
    tools: [
      row('1', 'navigate', { url: 'https://www.google.com/search?q=pobyt' }),
      row('2', 'click', {}, { url: 'https://www.minv.sk/?ziadost', title: 'Žiadosť o obnovenie pobytu' }),
      row('3', 'add_event', { title: 'Cudzinecká polícia', date: '2026-12-03' }),
      row('4', 'done', {
        outcome: 'success',
        summary: '## Hotovo\n**Žiadosť** podajte do 15. 1. 2027 na OCP Košice.',
        evidence: 'Termín: 3. 12. 2026 o 9:00',
      }),
    ],
  },
  { kind: 'download', id: 'f', name: 'report8204.pdf', downloadId: 7, bytes: 900, at: '2026-11-29T10:06:00.000Z' },
];

describe('the task in brief', () => {
  it('gives the pages it worked on, official first, the proof and the dates', () => {
    const task = latestTask(ENTRIES);
    expect(task.sources.map(s => [s.site, s.official])).toEqual([
      ['minv.sk', true],
      ['google.com', false],
    ]);
    expect(task.sources[0].title).toBe('Žiadosť o obnovenie pobytu');
    expect(task.evidence).toBe('Termín: 3. 12. 2026 o 9:00');
    expect(task.dates).toEqual([{ title: 'Cudzinecká polícia', date: '2026-12-03' }]);
  });

  it('makes the card Recent tasks shows', () => {
    expect(taskCard(ENTRIES, 'done', new Date('2026-11-29T10:07:00.000Z'))).toEqual({
      outcome: 'success',
      line: 'Hotovo',
      site: 'minv.sk',
      files: ['report8204.pdf'],
      dates: 1,
      at: '2026-11-29T10:07:00.000Z',
    });
    expect(firstLine('> **Termín** je [voľný](https://x)')).toBe('Termín je voľný');
  });

  it('says a stopped task stopped, and a failed one by its error', () => {
    const asked: DisplayEntry[] = [{ kind: 'user', id: 'u', text: 'Rezervuj termín', at: '' }];
    expect(taskCard(asked, 'stopped').outcome).toBe('stopped');
    const failed = taskCard(
      [...asked, { kind: 'notice', id: 'n', text: 'The model is not available.', tone: 'error', at: '' }],
      'failed',
    );
    expect(failed).toMatchObject({ outcome: 'failed', line: 'The model is not available.' });
  });

  it('is found by search: its line, its site, its files', async () => {
    const c = await createConversation({ mode: 'ask' });
    await updateConversation(c.id, { title: 'MAIS', card: taskCard(ENTRIES, 'done') });
    expect((await listConversations('report8204')).map(x => x.id)).toEqual([c.id]);
    expect((await listConversations('minv')).map(x => x.id)).toEqual([c.id]);
    expect(await listConversations('profesia')).toEqual([]);
  });
});
