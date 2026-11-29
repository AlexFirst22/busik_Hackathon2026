import type { DisplayEntry, ToolRow } from '@src/ui/protocol';
import { runRows } from '@src/ui/protocol';
import { siteOf } from '@src/browser-control';
import { isOfficialAnywhere } from '@src/store/official-sites';
import type { RunStatus, TaskCard } from '@src/store/types';

type AssistantEntry = Extract<DisplayEntry, { kind: 'assistant' }>;
type NoticeEntry = Extract<DisplayEntry, { kind: 'notice' }>;
type DownloadEntry = Extract<DisplayEntry, { kind: 'download' }>;

export type Outcome = 'success' | 'partial' | 'failed' | 'answer';

export interface Task {
  request?: { id: string; text: string; at: string };
  rows: ToolRow[];
  narration?: string;
  start: number;
  end?: number;
  result?: { outcome: Outcome; text: string };
  notices: NoticeEntry[];
  downloads: DownloadEntry[];
  sources: Source[];
  evidence?: string;
  dates: Array<{ title: string; date: string }>;
}

export interface Source {
  url: string;
  site: string;
  title?: string;
  official: boolean;
}

function sourcesOf(rows: ToolRow[]): Source[] {
  const bySite = new Map<string, Source>();
  for (const row of rows) {
    const page = (row.result as { page?: { url?: string; title?: string } } | undefined)?.page;
    const args = (row.args ?? {}) as { url?: unknown };
    const url = page?.url ?? (row.tool === 'navigate' && typeof args.url === 'string' ? args.url : '');
    if (!/^https?:\/\//i.test(url)) continue;
    const site = siteOf(url);
    if (!site) continue;
    const known = bySite.get(site);
    bySite.set(site, { url, site, title: page?.title || known?.title, official: isOfficialAnywhere(url) });
  }
  return [...bySite.values()].sort((a, b) => Number(b.official) - Number(a.official)).slice(0, 5);
}

const OUTCOMES = new Set(['success', 'partial', 'failed']);

export function latestTask(entries: DisplayEntry[], streaming?: { id: string; text: string } | null): Task {
  const from = entries.findLastIndex(e => e.kind === 'user');
  const request = from >= 0 ? (entries[from] as Extract<DisplayEntry, { kind: 'user' }>) : undefined;
  const since = entries.slice(from + 1);
  const replies = since.filter((e): e is AssistantEntry => e.kind === 'assistant');
  const tools = replies.flatMap(r => r.tools);
  const rows = runRows(tools, request?.opened ? { messageId: request.id } : undefined);
  const texts = replies.map(r => (streaming?.id === r.id ? streaming.text : r.text).trim()).filter(Boolean);
  if (streaming && !replies.some(r => r.id === streaming.id) && streaming.text.trim())
    texts.push(streaming.text.trim());
  const done = tools.findLast(r => r.tool === 'done' && r.status === 'done');
  const args = (done?.args ?? {}) as { outcome?: string; summary?: string };
  const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
  const result = done
    ? {
        outcome: (OUTCOMES.has(String(args.outcome)) ? args.outcome : 'partial') as Outcome,
        text: summary || texts.at(-1) || '',
      }
    : texts.length
      ? { outcome: 'answer' as const, text: texts.join('\n\n') }
      : undefined;
  const first = replies[0];
  const start = first?.runStartedAt
    ? Date.parse(first.runStartedAt)
    : request
      ? Date.parse(request.at)
      : first
        ? Date.parse(first.at)
        : Date.now();
  const last = replies.at(-1);
  return {
    ...(request ? { request: { id: request.id, text: request.text, at: request.at } } : {}),
    rows,
    ...(texts.length ? { narration: texts.at(-1) } : {}),
    start,
    ...(last ? { end: Date.parse(last.at) } : {}),
    ...(result ? { result } : {}),
    notices: since.filter((e): e is NoticeEntry => e.kind === 'notice'),
    downloads: since.filter((e): e is DownloadEntry => e.kind === 'download'),
    sources: sourcesOf(tools),
    ...(typeof (done?.args as { evidence?: unknown } | undefined)?.evidence === 'string'
      ? { evidence: String((done!.args as { evidence: string }).evidence).trim() }
      : {}),
    dates: tools
      .filter(r => r.tool === 'add_event' && r.status === 'done')
      .map(r => r.args as { title?: unknown; date?: unknown })
      .map(a => ({ title: String(a.title ?? ''), date: String(a.date ?? '') }))
      .filter(d => d.title && d.date),
  };
}

export function firstLine(text: string, max = 140): string {
  const line =
    text
      .split('\n')
      .map(l =>
        l
          .replace(/^[#>*\-\s]+/, '')
          .replace(/[*_`]/g, '')
          .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
          .trim(),
      )
      .find(Boolean) ?? '';
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function taskCard(entries: DisplayEntry[], status: RunStatus, at = new Date()): TaskCard {
  const task = latestTask(entries);
  const outcome: TaskCard['outcome'] =
    status === 'stopped' && !task.result
      ? 'stopped'
      : (task.result?.outcome ?? (status === 'failed' ? 'failed' : 'partial'));
  const error = task.notices.findLast(n => n.tone === 'error')?.text;
  return {
    outcome,
    line: firstLine(task.result?.text || error || task.request?.text || ''),
    ...(task.sources[0] ? { site: task.sources[0].site } : {}),
    files: task.downloads.map(d => d.name).slice(0, 3),
    dates: task.dates.length,
    at: at.toISOString(),
  };
}
