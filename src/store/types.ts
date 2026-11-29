import type { ReasoningEffort, WireEffort } from '../llm/catalogue';

export type PermissionMode = 'ask' | 'auto';

export const CUSTOM_INSTRUCTIONS_MAX = 1500;

export interface ModelRef {
  providerId: string;
  model: string;
}

export interface LivePair {
  model: ModelRef;
  reasoning: ReasoningEffort;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning?: number;
  cost?: number;
}

export const ZERO_USAGE: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

export function addUsage(a: Usage, b: Usage): Usage {
  const cost = a.cost !== undefined || b.cost !== undefined ? (a.cost ?? 0) + (b.cost ?? 0) : undefined;
  const reasoning = (a.reasoning ?? 0) + (b.reasoning ?? 0);
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    ...(reasoning ? { reasoning } : {}),
    ...(cost !== undefined ? { cost } : {}),
  };
}

export interface Attached {
  kind: 'outline' | 'file' | 'selection';
  label: string;
}

export type MessagePart =
  | { type: 'text'; text: string; attached?: Attached }
  | {
      type: 'image';
      data: string;
      mediaType: string;
      note: string;
      thumb?: string;
    }
  | {
      type: 'tool-call';
      toolCallId: string;
      toolName: string;
      input: unknown;
      providerOptions?: Record<string, unknown>;
    }
  | { type: 'tool-result'; toolCallId: string; toolName: string; text: string; isError: boolean }
  | { type: 'attachment'; id: string; name: string; mimeType: string; size: number; inlined?: boolean }
  | { type: 'selection'; text: string; url: string; title: string; inlined?: boolean };

export interface StoredMessage {
  role: 'user' | 'assistant' | 'tool';
  parts: MessagePart[];
}

export interface MessageMeta {
  model?: ModelRef;
  reasoning?: WireEffort;
  usage?: Usage;
  durationMs?: number;
  stopReason?: string;
  runId?: string;
  runStartedAt?: string;
}

export interface LedgerLine {
  turn: number;
  tabId?: number;
  kind: 'action' | 'read' | 'write' | 'declined' | 'blocked' | 'handover' | 'file' | 'visit' | 'merged';
  text: string;
  toolCallId?: string;
}

export type EntryBody =
  | {
      type: 'message';
      message: StoredMessage;
      result?: unknown;
      appOwned?: { kind: 'notice' | 'header' };
      meta?: MessageMeta;
    }
  | { type: 'ui'; kind: 'write-card' | 'handover' | 'notice' | 'download' | 'plan'; data: unknown }
  | { type: 'intent'; toolCallId: string; tool: string; args: unknown }
  | { type: 'context_edit'; targetId: string; replacement: string | null }
  | {
      type: 'compaction';
      ledger: LedgerLine[];
      summary: string | null;
      firstKeptId: string;
      cutUpTo?: string;
      tokensBefore: number;
      tokensAfter: number;
    }
  | { type: 'model_change'; model: ModelRef }
  | { type: 'mode_change'; mode: PermissionMode };

export type Entry = EntryBody & {
  id: string;
  parentId: string | null;
  conversationId: string;
  at: string;
};

export type EntryOf<T extends EntryBody['type']> = Extract<Entry, { type: T }>;

export type RunStatus = 'idle' | 'running' | 'awaiting_user' | 'interrupted' | 'done' | 'failed' | 'stopped' | 'capped';

export interface Conversation {
  id: string;
  title: string;
  titleByUser?: boolean;
  createdAt: string;
  updatedAt: string;
  leafId: string | null;
  mode: PermissionMode;
  tabs: number[];
  status: RunStatus;
  card?: TaskCard;
}

export interface TaskCard {
  outcome: 'success' | 'partial' | 'failed' | 'answer' | 'stopped';
  line: string;
  site?: string;
  files: string[];
  dates: number;
  at: string;
}

export interface QueuedMessage {
  id: string;
  text: string;
  attachments: string[];
  at: string;
}

export interface GuardState {
  recent: string[];
  noEffect: Record<string, number>;
  errorsInRow: number;
  plainEndings: number;
  doneRefusals: number;
}

export const EMPTY_GUARDS: GuardState = { recent: [], noEffect: {}, errorsInRow: 0, plainEndings: 0, doneRefusals: 0 };

export interface DebtItem {
  toolCallId: string;
  tabId: number;
  state: 'open' | 'unverifiable';
  label: string;
}

export interface PendingPrompt {
  kind: 'write-card' | 'handover' | 'ask-user' | 'save-file';
  request: unknown;
  openedAt: string;
  answers?: { toolCallId: string; partialResult: unknown };
}

export interface RunRecord {
  conversationId: string;
  runId: string;
  leafEntryId: string | null;
  status: RunStatus;
  outcome?: 'success' | 'partial' | 'failed';
  reason?: string;
  steering: QueuedMessage[];
  turns: number;
  usage: Usage;
  debt: DebtItem[];
  guards: GuardState;
  tabs: number[];
  pendingPrompt?: PendingPrompt;
  startedAt: string;
  updatedAt: string;
}

export const UNFINISHED: ReadonlySet<RunStatus> = new Set(['running', 'awaiting_user', 'interrupted']);

export interface StoredBlob {
  id: string;
  conversationId: string;
  name: string;
  mimeType: string;
  size: number;
  data: Blob;
  createdAt: string;
}

export interface StoredShortcut {
  id: string;
  text: string;
  pinned: boolean;
  updatedAt: string;
}

export type StepStatus = 'pending' | 'active' | 'done' | 'failed';

export interface PlanStep {
  title: string;
  status: StepStatus;
  note?: string;
}

export type FieldType = 'text' | 'email' | 'tel' | 'date' | 'number' | 'textarea' | 'select' | 'password' | 'code';

export interface FormField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options?: string[];
  hint?: string;
  known?: string;
}

export const RUN_STALLED = 'The agent stopped without finishing the task.';
