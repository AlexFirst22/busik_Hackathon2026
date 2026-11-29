// The panel shows the latest task, not the chat's history: the task, its steps, what the agent does now, and once it
// stopped, a summary with the outcome.
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { latestTask } from '@src/ui/task';
import { TaskView } from '../TaskView';
import type { DisplayEntry, ToolRow } from '@src/ui/protocol';

const user = (id: string, text: string, at = '2026-11-29T10:00:00.000Z'): DisplayEntry => ({
  kind: 'user',
  id,
  text,
  at,
});
const reply = (id: string, text: string, tools: ToolRow[] = [], at = '2026-11-29T10:00:10.000Z'): DisplayEntry => ({
  kind: 'assistant',
  id,
  text,
  at,
  runStartedAt: '2026-11-29T10:00:01.000Z',
  tools,
});
const tool = (id: string, name: string, status: ToolRow['status'], args: Record<string, unknown> = {}): ToolRow => ({
  toolCallId: id,
  tool: name,
  args,
  status,
});
const done = (outcome: string, summary: string, status: ToolRow['status'] = 'done') =>
  tool(`d-${outcome}`, 'done', status, { outcome, summary });
const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const OLD = [user('u0', 'Preložiť stránku'), reply('a0', 'Stará odpoveď o preklade')];

describe('the latest task', () => {
  it('is everything since the user’s last message, with the outcome from done', () => {
    const task = latestTask([
      ...OLD,
      user('u1', 'Rezervuj termín'),
      reply('a1', 'Otváram rezerváciu.', [tool('c1', 'click', 'done')]),
      reply('a2', '', [done('failed', 'Stránka povedala: Porušili ste pravidlá.')]),
    ]);
    expect(task.request?.text).toBe('Rezervuj termín');
    expect(task.rows.map(r => r.tool)).toEqual(['click']);
    expect(task.result).toEqual({ outcome: 'failed', text: 'Stránka povedala: Porušili ste pravidlá.' });
  });

  it('takes a refused done for a step, not the outcome', () => {
    const task = latestTask([
      user('u1', 'Rezervuj termín'),
      reply('a1', '', [done('success', 'Hotovo', 'failed')]),
      reply('a2', '', [done('partial', 'Termín som nenašiel.')]),
    ]);
    expect(task.result).toEqual({ outcome: 'partial', text: 'Termín som nenašiel.' });
  });

  it('is a plain answer when the agent answered without done', () => {
    const task = latestTask([user('u1', 'Čo je VšZP?'), reply('a1', 'Verejná zdravotná poisťovňa.')]);
    expect(task.result).toEqual({ outcome: 'answer', text: 'Verejná zdravotná poisťovňa.' });
  });
});

describe('the task view', () => {
  it('shows the task and the summary, and no earlier message', () => {
    const html = text(
      renderToStaticMarkup(
        <TaskView
          entries={[...OLD, user('u1', 'Rezervuj termín'), reply('a1', '', [done('success', 'Termín: 3. 12. o 9:00')])]}
          streaming={null}
        />,
      ),
    );
    expect(html).toContain('Rezervuj termín');
    expect(html).toContain('Summary');
    expect(html).toContain('Done');
    expect(html).toContain('Termín: 3. 12. o 9:00');
    expect(html).not.toContain('Stará odpoveď');
    expect(html).not.toContain('Preložiť stránku');
  });

  it('while working, says what the agent does now and has no summary yet', () => {
    const html = text(
      renderToStaticMarkup(
        <TaskView
          entries={[
            user('u1', 'Rezervuj termín'),
            reply('a1', 'Vyplním formulár.', [
              tool('c1', 'navigate', 'done', { url: 'https://portal.minv.sk/' }),
              tool('c2', 'fill_form', 'running', { fields: [{}, {}] }),
            ]),
          ]}
          streaming={null}
          live={{ waiting: false }}
        />,
      ),
    );
    expect(html).toContain('Working…');
    expect(html).toContain('Vyplním formulár.');
    expect(html).toContain('portal.minv.sk');
    expect(html).not.toContain('Summary');
  });

  it('marks a task that failed', () => {
    const html = text(
      renderToStaticMarkup(
        <TaskView
          entries={[user('u1', 'Rezervuj termín'), reply('a1', '', [done('failed', 'Porušili ste pravidlá.')])]}
          streaming={null}
        />,
      ),
    );
    expect(html).toContain('Not done');
    expect(html).toContain('Porušili ste pravidlá.');
  });
});
