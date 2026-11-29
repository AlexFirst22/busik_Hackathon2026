import type { AskAnswer, AskRequest, ConfirmAnswer, ConfirmRequest, UserPrompt } from '@src/browser-control';
import { emit, register } from './rpc';

export type OpenPrompt =
  | { id: string; kind: 'confirm'; request: ConfirmRequest; openedAt: string }
  | { id: string; kind: 'ask'; request: AskRequest; openedAt: string };

type Answer = ConfirmAnswer | AskAnswer;

const open = new Map<string, { prompt: OpenPrompt; resolve: (answer: Answer) => void }>();
const history: Array<OpenPrompt & { outcome: string; closedAt: string }> = [];

export type Responder = (prompt: OpenPrompt, answer: (a: Answer) => boolean) => void;
let responder: Responder | null = null;

export function setResponder(r: Responder | null): Responder | null {
  const previous = responder;
  responder = r;
  return previous;
}

export const approveAll: Responder = (p, a) => void a(p.kind === 'confirm' ? 'approve' : { outcome: 'continue' });

function close(id: string, outcome: string): void {
  const entry = open.get(id);
  if (!entry) return;
  open.delete(id);
  history.push({ ...entry.prompt, outcome, closedAt: new Date().toISOString() });
  if (history.length > 100) history.shift();
  emit('prompt.closed', { id, outcome });
}

export function answer(id: string, a: Answer): boolean {
  const entry = open.get(id);
  if (!entry) return false;
  entry.resolve(a);
  close(id, typeof a === 'string' ? a : a.outcome);
  return true;
}

function show<T extends Answer>(prompt: OpenPrompt, signal: AbortSignal): Promise<T> {
  return new Promise<T>(resolve => {
    open.set(prompt.id, { prompt, resolve: a => resolve(a as T) });
    emit('prompt.opened', prompt);
    signal.addEventListener('abort', () => close(prompt.id, 'withdrawn'));
    responder?.(prompt, a => answer(prompt.id, a));
  });
}

export const panelPrompt: UserPrompt = {
  confirm: (request, signal) =>
    show<ConfirmAnswer>({ id: request.id, kind: 'confirm', request, openedAt: new Date().toISOString() }, signal),
  ask: (request, signal) =>
    show<AskAnswer>({ id: request.id, kind: 'ask', request, openedAt: new Date().toISOString() }, signal),
};

register('prompt.list', async () => [...open.values()].map(e => e.prompt));
register('prompt.history', async () => history);
register('prompt.answer', async params => {
  const { id, answer: a } = params as { id: string; answer: Answer };
  return { accepted: answer(id, a) };
});
