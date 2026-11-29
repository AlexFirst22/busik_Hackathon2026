import type { ReasoningEffort } from '@src/llm/catalogue';
import type {
  Conversation,
  PlanStep,
  LivePair,
  ModelRef,
  PermissionMode,
  QueuedMessage,
  RunStatus,
  TaskCard,
  Usage,
} from '@src/store/types';

export const PANEL_PORT_NAME = 'nb-panel';

export interface AttachmentRef {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}

export type ContextRef =
  { kind: 'tab'; tabId: number } | { kind: 'selection'; text: string; url: string; title: string };

export type PanelCommand =
  | { type: 'subscribe'; tabId: number; conversationId?: string | null; sinceSeq?: number }
  | {
      type: 'send';
      tabId: number;
      conversationId: string | null;
      text: string;
      attachments: AttachmentRef[];
      context: ContextRef[];
      mode: PermissionMode;
      model: ModelRef | null;
      reasoning: ReasoningEffort;
      startUrl?: string;
      shortcut?: true;
    }
  | {
      type: 'queue';
      conversationId: string;
      id: string;
      text: string;
      attachments: AttachmentRef[];
      context: ContextRef[];
    }
  | { type: 'unqueue'; conversationId: string; id: string }
  | { type: 'new-chat'; tabId: number }
  | { type: 'compact'; conversationId: string }
  | { type: 'stop' | 'resume' | 'continue'; conversationId: string }
  | { type: 'answer'; promptId: string; answer: unknown }
  | { type: 'edit' | 'restart'; conversationId: string; entryId: string; text?: string }
  | { type: 'retry'; conversationId: string }
  | { type: 'set-mode'; conversationId: string; mode: PermissionMode }
  | { type: 'set-model'; conversationId: string; model: ModelRef; reasoning: ReasoningEffort }
  | { type: 'history'; query?: string }
  | { type: 'open'; conversationId: string; tabId: number }
  | { type: 'rename'; conversationId: string; title: string }
  | { type: 'delete'; conversationId: string; closeAgentTabs?: boolean }
  | { type: 'export'; conversationId: string }
  | { type: 'share-tab' | 'unshare-tab'; conversationId: string; tabId: number }
  | { type: 'screenshot-tab'; tabId: number; conversationId: string | null }
  | { type: 'voice-used' };

export interface ToolRow {
  toolCallId: string;
  tool: string;
  args: unknown;
  status: 'running' | 'done' | 'failed' | 'skipped' | 'waiting';
  result?: unknown;
  text?: string;
  allowedBy?: 'user' | 'site-rule' | 'auto';
  thumbnail?: string;
}

export function runRows(tools: ToolRow[], opened?: { messageId: string }): ToolRow[] {
  const rows = tools.filter(r => r.tool !== 'done' || r.status === 'failed' || r.status === 'skipped');
  if (!opened) return rows;
  const read: ToolRow = {
    toolCallId: `opened:${opened.messageId}`,
    tool: 'opened',
    args: undefined,
    status: 'done',
  };
  return [read, ...rows];
}

export type DisplayEntry =
  | {
      kind: 'user';
      id: string;
      text: string;
      attachments?: AttachmentRef[];
      quotes?: Array<{ text: string; url: string; title: string }>;
      opened?: true;
      at: string;
    }
  | {
      kind: 'assistant';
      id: string;
      text: string;
      at: string;
      model?: ModelRef;
      usage?: Usage;
      durationMs?: number;
      runStartedAt?: string;
      stopReason?: string;
      tools: ToolRow[];
    }
  | { kind: 'notice'; id: string; text: string; tone: 'info' | 'warn' | 'error'; at: string }
  | { kind: 'download'; id: string; name: string; downloadId: number; bytes: number; at: string }
  | { kind: 'plan'; id: string; goal: string; steps: PlanStep[]; finished?: 'success'; summary?: string; at: string };

export interface OpenPrompt {
  id: string;
  kind: 'write-card' | 'handover' | 'ask-takeover' | 'ask-input' | 'save-file' | 'confirm' | 'form';
  conversationId: string;
  tabId?: number;
  data: Record<string, unknown>;
  openedAt: string;
}

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
  status: RunStatus;
  agentTabs: number;
  tabs: number[];
  card?: TaskCard;
}

export interface ScopeTab {
  tabId: number;
  title: string;
  url: string;
  favIconUrl?: string;
  origin: 'agent' | 'user' | 'start';
}

export type AgentEvent =
  | { type: 'agent_start'; runId: string }
  | { type: 'agent_end'; runId: string }
  | { type: 'turn_start'; turn: number }
  | { type: 'turn_end'; turn: number }
  | { type: 'message_start'; id: string }
  | { type: 'message_update'; id: string; text: string }
  | { type: 'message_end'; entry: DisplayEntry }
  | { type: 'tool_execution_start'; messageId: string; row: ToolRow }
  | { type: 'tool_execution_update'; messageId: string; row: ToolRow }
  | { type: 'tool_execution_end'; messageId: string; row: ToolRow }
  | { type: 'compacted'; tokensBefore: number; tokensAfter: number };

export type PanelEventBody =
  | AgentEvent
  | { type: 'run_status'; status: RunStatus; reason?: string; startedAt?: string }
  | { type: 'conversation'; conversation: Conversation }
  | { type: 'live'; pair: LivePair }
  | { type: 'prompt_open'; prompt: OpenPrompt }
  | { type: 'prompt_closed'; id: string; outcome: string }
  | {
      type: 'snapshot';
      conversation: Conversation | null;
      entries: DisplayEntry[];
      status: RunStatus;
      reason?: string;
      startedAt?: string;
      queue: QueuedMessage[];
      prompts: OpenPrompt[];
      streaming?: { id: string; text: string };
      live?: LivePair;
    }
  | { type: 'queue'; items: QueuedMessage[]; returned?: QueuedMessage[] }
  | { type: 'usage'; turn: Usage; total: Usage }
  | { type: 'history'; items: ConversationSummary[] }
  | { type: 'tabs'; tabs: ScopeTab[] }
  | { type: 'selection'; text: string; url: string; title: string }
  | { type: 'attached'; ref: AttachmentRef; preview?: string }
  | { type: 'bound'; conversationId: string | null }
  | { type: 'export'; conversationId: string; filename: string; markdown: string }
  | { type: 'error'; message: string };

export type PanelEvent = PanelEventBody & { seq: number; conversationId: string | null };

export const DATA_REQUEST = 'nb.data';
