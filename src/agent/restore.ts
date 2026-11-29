import type { Entry, EntryOf, PendingPrompt, RunRecord, RunStatus } from '@src/store/types';
import { openCalls } from './records';
import { kindOf } from './tools';

export const INTERRUPTED_READ =
  'error INTERRUPTED (nothing dispatched; safe to retry)\nThe extension restarted during this call; nothing was changed. Call it again if needed.';
export const INTERRUPTED_MUTATION =
  'error INTERRUPTED (delivery unknown; look before retrying)\nThe extension restarted during this action; delivered: unknown. Observe before retrying.';
export const SKIPPED_RESTART = 'skipped: the extension restarted before this call ran.';
export const RESTART_NOTE = 'the browser connection restarted; all refs are invalid; take a snapshot first.';

export interface RestorePlan {
  results: Array<{ toolCallId: string; toolName: string; text: string; isError: true }>;
  status: RunStatus;
  reason?: string;
  reopen?: PendingPrompt & { toolCallId?: string };
  note: string;
}

export function takenOver(run: RunRecord): boolean {
  return (run.status as string) === 'paused';
}

export function planRestore(run: RunRecord, branch: Entry[]): RestorePlan {
  const prompt = run.pendingPrompt;
  const handoverCall = prompt?.kind === 'handover' ? prompt.answers?.toolCallId : undefined;
  const calls = openCalls(branch);
  const lastReply = [...branch]
    .reverse()
    .find((e): e is EntryOf<'message'> => e.type === 'message' && e.message.role === 'assistant');
  const inputOf = (toolCallId: string) =>
    (
      lastReply?.message.parts.find(p => p.type === 'tool-call' && p.toolCallId === toolCallId) as
        { input?: unknown } | undefined
    )?.input ?? {};
  const results: RestorePlan['results'] = [];
  let reopen: RestorePlan['reopen'];
  for (const call of calls) {
    if (call.toolCallId === handoverCall) continue;
    if (
      call.toolName === 'ask_user' &&
      call.hasIntent &&
      prompt?.kind === 'ask-user' &&
      run.status === 'awaiting_user'
    ) {
      reopen = { ...prompt, toolCallId: call.toolCallId };
      continue;
    }
    if (!call.hasIntent) {
      results.push({ toolCallId: call.toolCallId, toolName: call.toolName, text: SKIPPED_RESTART, isError: true });
      continue;
    }
    const kind = kindOf(call.toolName, inputOf(call.toolCallId) as Record<string, unknown>);
    results.push({
      toolCallId: call.toolCallId,
      toolName: call.toolName,
      text: kind === 'read' ? INTERRUPTED_READ : INTERRUPTED_MUTATION,
      isError: true,
    });
  }
  let status: RunStatus = run.status;
  let reason = run.reason;
  if (takenOver(run)) {
    status = 'stopped';
    reason = undefined;
  } else if (run.status === 'running') {
    status = 'interrupted';
    reason = 'The extension restarted during this run.';
  } else if (run.status === 'awaiting_user') {
    if (prompt?.kind === 'handover' && handoverCall) {
      reopen = { ...prompt, toolCallId: handoverCall };
    } else if (!reopen) {
      status = 'interrupted';
      reason = 'The extension restarted while a card was open.';
    }
  }
  return { results, status, reason, reopen, note: RESTART_NOTE };
}
