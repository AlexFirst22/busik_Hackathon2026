// The latest task of a conversation, as the panel shows it instead of the chat's history: what the user asked last,
// what the agent did for it (its tool rows), what it is saying while it works, and the outcome once it stopped.
import type { DisplayEntry, ToolRow } from '@src/ui/protocol';
import { runRows } from '@src/ui/protocol';

type AssistantEntry = Extract<DisplayEntry, { kind: 'assistant' }>;
type NoticeEntry = Extract<DisplayEntry, { kind: 'notice' }>;
type DownloadEntry = Extract<DisplayEntry, { kind: 'download' }>;

export type Outcome = 'success' | 'partial' | 'failed' | 'answer';

export interface Task {
  /** The user's latest message: the task. */
  request?: { id: string; text: string; at: string };
  /** The task's tool rows, oldest first, without `done`. */
  rows: ToolRow[];
  /** The agent's latest words in this task: what it says it is doing, while it works. */
  narration?: string;
  /** When the task began and when its latest reply came, in ms. */
  start: number;
  end?: number;
  /** The outcome: from `done`, else the plain answer to a question. None while nothing was said. */
  result?: { outcome: Outcome; text: string };
  /** Notices of this task (an error, a stop) and files it saved. */
  notices: NoticeEntry[];
  downloads: DownloadEntry[];
}

const OUTCOMES = new Set(['success', 'partial', 'failed']);

/** The task since the user's latest message. */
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
  // The `done` that ended the task: the last one accepted (a refused one is a failed row and the run went on).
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
  };
}
