import type { ModelMessage } from '@src/llm';
import type { Entry, EntryOf, MessagePart, StoredMessage } from '@src/store/types';
import { MAX_FILES } from '@src/store/attachments';
import { applyCompaction, latestCompaction } from './compaction';
import { NOTE_LABEL } from './records';

type UserPart = { type: 'text'; text: string } | { type: 'image'; image: string; mediaType: string };
type AssistantPart =
  | { type: 'text'; text: string }
  | { type: 'tool-call'; toolCallId: string; toolName: string; input: unknown; providerOptions?: never };
type ToolPart = {
  type: 'tool-result';
  toolCallId: string;
  toolName: string;
  output: { type: 'text'; value: string } | { type: 'error-text'; value: string };
};

export interface ContextOptions {
  vision: boolean;
  unverified?: ReadonlySet<string>;
}

export function messageEntries(branch: Entry[]): Array<EntryOf<'message'>> {
  const edits = new Map<string, string | null>();
  for (const e of branch) if (e.type === 'context_edit') edits.set(e.targetId, e.replacement);
  const out: Array<EntryOf<'message'>> = [];
  for (const e of branch) {
    if (e.type !== 'message') continue;
    const replacement = edits.get(e.id);
    if (replacement === undefined) {
      out.push(e);
      continue;
    }
    if (replacement === null) continue;
    out.push({ ...e, message: elide(e.message, replacement) });
  }
  return out;
}

function elide(message: StoredMessage, stub: string): StoredMessage {
  return {
    ...message,
    parts: message.parts.map(p => {
      if (p.type === 'text' && p.attached) return { ...p, text: stub };
      if (p.type === 'tool-result') return { ...p, text: stub };
      return p;
    }),
  };
}

const isFile = (p: MessagePart) =>
  p.type === 'image' || (p.type === 'text' && p.attached?.kind === 'file' && !p.text.startsWith(NOTE_LABEL));

function userParts(parts: MessagePart[], sent: { keep: Set<MessagePart>; drop?: Set<MessagePart> }): UserPart[] {
  const out: UserPart[] = [];
  for (const p of parts) {
    if (p.type === 'text') {
      const left = p.attached && sent.drop?.has(p);
      out.push({ type: 'text', text: left ? `[file ${p.attached!.label}: content left out]` : p.text });
    } else if (p.type === 'image' && sent.keep.has(p)) {
      out.push({ type: 'text', text: p.note });
      out.push({ type: 'image', image: p.data, mediaType: p.mediaType });
    }
  }
  return out;
}

export function groupResults(entries: Array<EntryOf<'message'>>): Array<EntryOf<'message'>> {
  const out: Array<EntryOf<'message'>> = [];
  let waiting = new Set<string>();
  let held: Array<EntryOf<'message'>> = [];
  const flush = () => {
    out.push(...held);
    held = [];
  };
  for (const e of entries) {
    const m = e.message;
    if (m.role === 'tool' && waiting.size) {
      out.push(e);
      for (const p of m.parts) if (p.type === 'tool-result') waiting.delete(p.toolCallId);
      if (!waiting.size) flush();
      continue;
    }
    if (m.role === 'assistant') {
      flush();
      out.push(e);
      waiting = new Set(m.parts.filter(p => p.type === 'tool-call').map(p => (p as { toolCallId: string }).toolCallId));
      continue;
    }
    if (waiting.size) held.push(e);
    else out.push(e);
  }
  flush();
  return out;
}

export const KEEP_SCREENSHOTS = 3;

export function toModelMessages(branch: Entry[], options: ContextOptions): ModelMessage[] {
  let entries = groupResults(messageEntries(branch));
  const compaction = latestCompaction(branch);
  if (compaction) entries = applyCompaction(entries, compaction, options.unverified ?? new Set());
  const elided = new Set(branch.flatMap(e => (e.type === 'context_edit' ? [e.targetId] : [])));
  const found = entries.flatMap(e =>
    e.message.parts
      .filter(p => isFile(p) && (p.type === 'image' ? options.vision : !elided.has(e.id)))
      .map(p => ({ p, screenshot: e.message.role === 'tool' })),
  );
  const shots = new Set(found.filter(i => i.screenshot).slice(-KEEP_SCREENSHOTS));
  const keep = new Set<MessagePart>(
    found
      .filter(i => !i.screenshot || shots.has(i))
      .slice(-MAX_FILES)
      .map(i => i.p),
  );
  const drop = new Set(found.filter(i => i.p.type === 'text' && !keep.has(i.p)).map(i => i.p));

  const out: ModelMessage[] = [];
  const push = (message: ModelMessage) => {
    const last = out[out.length - 1];
    if (last && last.role === message.role && Array.isArray(last.content) && Array.isArray(message.content)) {
      (last.content as unknown[]).push(...(message.content as unknown[]));
      return;
    }
    out.push(message);
  };
  let images: UserPart[] = [];
  const flushImages = () => {
    if (images.length) push({ role: 'user', content: images } as ModelMessage);
    images = [];
  };
  for (const e of entries) {
    const m = e.message;
    if (m.role !== 'tool') flushImages();
    if (m.role === 'user') {
      const content = userParts(m.parts, { keep, drop });
      if (content.length) push({ role: 'user', content } as ModelMessage);
    } else if (m.role === 'assistant') {
      const content: AssistantPart[] = [];
      for (const p of m.parts) {
        if (p.type === 'text' && p.text) content.push({ type: 'text', text: p.text });
        if (p.type === 'tool-call') {
          content.push({
            type: 'tool-call',
            toolCallId: p.toolCallId,
            toolName: p.toolName,
            input: p.input,
            ...(p.providerOptions ? { providerOptions: p.providerOptions as never } : {}),
          });
        }
      }
      if (content.length) push({ role: 'assistant', content } as ModelMessage);
    } else {
      const content: ToolPart[] = m.parts
        .filter((p): p is Extract<MessagePart, { type: 'tool-result' }> => p.type === 'tool-result')
        .map(p => ({
          type: 'tool-result',
          toolCallId: p.toolCallId,
          toolName: p.toolName,
          output: p.isError ? { type: 'error-text', value: p.text } : { type: 'text', value: p.text },
        }));
      if (content.length) push({ role: 'tool', content } as ModelMessage);
      images.push(
        ...userParts(
          m.parts.filter(p => p.type === 'image'),
          { keep },
        ),
      );
    }
  }
  flushImages();
  return out;
}

export function contextChars(messages: ModelMessage[], system = ''): number {
  let chars = system.length;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
      continue;
    }
    for (const p of m.content as Array<Record<string, unknown>>) {
      if (p.type === 'text') chars += String(p.text).length;
      else if (p.type === 'image' || p.type === 'file') chars += 6000;
      else if (p.type === 'tool-call') chars += JSON.stringify(p.input ?? {}).length + String(p.toolName).length;
      else if (p.type === 'tool-result') chars += String((p.output as { value?: unknown })?.value ?? '').length;
    }
  }
  return chars;
}
