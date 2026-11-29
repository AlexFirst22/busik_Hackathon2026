import { AgentLoop, REASONING_DROPPED, STOPPED_BY_USER, STOPPED_NOTE } from '@src/agent/loop';
import type { LoopEnd } from '@src/agent/loop';
import type { HostPort } from '@src/agent/ports';
import type { CaughtFile, Session, UserStepDetails } from '@src/browser-control';
import { agentSystemPrompt } from '@src/agent/prompt';
import { toolsForRun } from '@src/agent/tools';
import { planDisplay, toDisplay } from '@src/agent/display';
import { taskCard } from '@src/ui/task';
import { checkForm, checkPlan, finishPlan, planLine, SECRET_TYPES } from '@src/agent/migrant';
import type { PlanData } from '@src/agent/migrant';
import { FIELD_KEY, profileStorage, profileValue, saveToProfile } from '@src/store/profile';
import { countryCode } from '@src/store/countries';
import { rememberSite, siteLines, sitesStorage } from '@src/store/sites';
import { walletLines, walletStorage } from '@src/store/wallet';
import { syncAbout } from '@src/agent/about-profile';
import { addEvent } from '@src/store/radar';
import { placeholder, SecretVault } from './secrets';
import { codeChannel, findCode, senderOf } from './email-code';
import { fileKey, savedNote, tabIsFile, unsavedNote } from './file-capture';
import { armTab } from './file-catch';
import type { Armed } from './file-catch';
import {
  activeBranch,
  appendEntry,
  createConversation,
  deleteConversation,
  deleteEverything,
  getConversation,
  listConversations,
  getRun,
  listRuns,
  newId,
  putRun,
  setLeaf,
  getBlob,
  listBlobs,
  putBlob,
  titleFrom,
  updateConversation,
} from '@src/store/conversations';
import { DEFAULT_SETTINGS, getLive, removeLive, setLive, settingsStorage } from '@src/store/settings';
import { NOTE_LABEL, RunWriter } from '@src/agent/records';
import { planRestore, RESTART_NOTE, takenOver } from '@src/agent/restore';
import { runCompaction } from '@src/agent/compaction';
import { attachmentKind, MAX_CONVERSATION, MAX_FILE, MAX_FILES } from '@src/agent/attachments';
import { toModelMessages } from '@src/agent/context';
import type {
  Conversation,
  EntryOf,
  LivePair,
  MessagePart,
  QueuedMessage,
  RunRecord,
  RunStatus,
} from '@src/store/types';
import { EMPTY_GUARDS, UNFINISHED, ZERO_USAGE, addUsage } from '@src/store/types';
import type { AttachmentRef, PanelCommand, PanelEventBody } from '@src/ui/protocol';
import { createAgentSession, layerPort } from './agent-session';
import { TabScope } from './bindings';
import { PageBorder, injectBorder, listenForBorder } from './border';
import { addPromptRoute, controllerReady } from './layer';
import { Permissions } from './permissions';
import { PromptBroker } from './prompt-broker';
import { notifyFinished, notifyNeeds } from './notify';
import { thumbnail } from './thumbnail';
import { downloadInfo, downloadUrl, follow, isNumberedCopy, saveBytes, saveText } from './downloads';
import { checkSave } from '@src/agent/save-file';
import { conversationMarkdown, exportName } from '@src/agent/export';
import { isBlockedSite, quote, siteOf } from '@src/browser-control';
import { clearShortcuts, isStartUrl } from '@src/store/shortcuts';
import type { ToolCallRequest } from '@src/llm';
import type { DebtEntry } from '@src/agent/completion';
import { Journal } from './journal';
import type { Sink } from './journal';
import { livePair, ModelUnavailable, resolveModel } from './models';

export interface PanelConnection {
  tabId: number | null;
  conversationId: string | null;
  sink: Sink;
  unsubscribe?: () => void;
}

interface ActiveRun {
  runId: string;
  controller: AbortController;
  done: Promise<void>;
  loop?: AgentLoop;
}

export class RunManager {
  readonly journal = new Journal();
  readonly permissions = new Permissions();
  readonly broker: PromptBroker;
  #runs = new Map<string, ActiveRun>();
  #sessions = new Map<string, Session>();
  #modes = new Map<string, Conversation['mode']>();
  #records = new Map<string, RunRecord>();
  #plans = new Map<string, PlanData>();
  #emailTries = new Map<string, number>();
  #notes = new Map<string, string[]>();
  #files = new Map<string, Set<string>>();
  #caughtTabs = new Map<number, number>();
  #armed = new Map<number, Armed>();
  #ownDownloads = new Set<number>();
  #secrets = new Map<string, SecretVault>();

  #vault(conversationId: string): SecretVault {
    let vault = this.#secrets.get(conversationId);
    if (!vault) this.#secrets.set(conversationId, (vault = new SecretVault()));
    return vault;
  }
  readonly scope: TabScope;
  readonly border: PageBorder;
  #queues = new Map<string, QueuedMessage[]>();
  readonly connections = new Set<PanelConnection>();
  #selections = new Map<number, Array<{ text: string; url: string; title: string }>>();
  #returned = new Map<string, QueuedMessage[]>();

  constructor() {
    this.scope = new TabScope({
      blocked: () => this.permissions.blockedSites(),
      changed: (conversationId, added, removed) => void this.#scopeChanged(conversationId, added, removed),
    });
    this.border = new PageBorder({
      conversationOf: tabId => this.scope.conversationOf(tabId),
      tabsOf: conversationId => this.scope.tabsOf(conversationId),
      scopedTabs: () => this.scope.scopedTabs(),
      enabled: async () => ((await settingsStorage.get()) ?? DEFAULT_SETTINGS).pageBorder,
      inject: injectBorder,
    });
    listenForBorder(this.border);
    void this.border.start().catch(() => undefined);
    this.broker = new PromptBroker({
      emit: (conversationId, body) => this.emit(conversationId, body),
      waiting: (conversationId, open) => void this.#waiting(conversationId, open.length > 0),
      conversationOf: tabId => this.#conversationOfSessionTab(tabId),
      tabUrl: async tabId => (await chrome.tabs.get(tabId).catch(() => null))?.url ?? '',
      remember: site => this.permissions.allow(site),
    });
    addPromptRoute({ owns: tabId => this.#conversationOfSessionTab(tabId) !== null, prompt: this.broker.userPrompt() });
    chrome.debugger.onDetach.addListener((source, reason) => {
      if (reason !== 'canceled_by_user' || source.tabId === undefined) return;
      const conversationId = this.#conversationOfSessionTab(source.tabId);
      if (conversationId) this.#stop(conversationId);
    });
    this.permissions.onBlockedChange(() => {
      for (const session of this.#sessions.values()) {
        void session.setUrlPolicy({ allow: [], deny: [], blocked: this.permissions.blockedSites() });
      }
    });
  }

  async #scopeChanged(conversationId: string, added: number[], removed: number[]): Promise<void> {
    void this.border.tabsChanged(added, removed).catch(() => undefined);
    const session = this.#sessions.get(conversationId);
    if (session) {
      for (const tabId of added) if (!session.hasTab(tabId)) await session.share(tabId).catch(() => undefined);
      for (const tabId of removed) if (session.hasTab(tabId)) await session.unshareTab(tabId).catch(() => undefined);
    }
    this.emit(conversationId, { type: 'tabs', tabs: await this.scope.scopeTabs(conversationId) });
    for (const connection of this.connections) {
      if (connection.tabId !== null && added.includes(connection.tabId) && connection.conversationId !== conversationId)
        await this.#subscribe(connection, connection.tabId, conversationId);
    }
  }

  async #inView(conversationId: string): Promise<boolean> {
    return this.journal.hasSubscribers(conversationId) && (await this.scope.watching(conversationId));
  }

  #queueWrites: Promise<void> = Promise.resolve();

  #emitQueue(conversationId: string, returned?: QueuedMessage[]): void {
    const items = [...(this.#queues.get(conversationId) ?? [])];
    this.#queueWrites = this.#queueWrites
      .then(async () => {
        const run = await getRun(conversationId);
        if (run && UNFINISHED.has(run.status)) await putRun({ ...run, steering: items });
      })
      .catch(() => undefined);
    this.emit(conversationId, {
      type: 'queue',
      items: [...(this.#queues.get(conversationId) ?? [])],
      ...(returned ? { returned } : {}),
    });
  }

  #stop(conversationId: string): void {
    this.#runs.get(conversationId)?.controller.abort();
    this.broker.withdrawAll(conversationId);
    const returned = this.#queues.get(conversationId)?.splice(0) ?? [];
    this.#emitQueue(conversationId, returned);
  }

  #conversationOfSessionTab(tabId: number): string | null {
    for (const [conversationId, session] of this.#sessions) if (session.hasTab(tabId)) return conversationId;
    return null;
  }

  async #waiting(conversationId: string, open: boolean): Promise<void> {
    const record = this.#records.get(conversationId);
    if (!record || !this.#runs.has(conversationId)) return;
    const newest = this.broker.promptsOf(conversationId).at(-1);
    const stored = await getRun(conversationId);
    if (stored && stored.runId === record.runId && stored.pendingPrompt?.kind !== 'handover') {
      const pendingPrompt =
        newest?.kind === 'write-card'
          ? { kind: 'write-card' as const, request: newest.data, openedAt: newest.openedAt }
          : newest?.kind === 'ask-takeover' || newest?.kind === 'ask-input'
            ? {
                kind: 'ask-user' as const,
                request: {
                  kind: newest.kind === 'ask-takeover' ? 'takeover' : 'input',
                  ...newest.data,
                  tabId: newest.tabId,
                },
                openedAt: newest.openedAt,
              }
            : undefined;
      await putRun({ ...stored, pendingPrompt });
    }
    const status: RunStatus = open ? 'awaiting_user' : 'running';
    if (record.status !== status && (record.status === 'running' || record.status === 'awaiting_user')) {
      await this.#setStatus(record, status);
      const prompt = this.broker.promptsOf(conversationId).at(-1);
      if (open && prompt && !(await this.#inView(conversationId))) {
        await notifyNeeds(prompt, (await this.scope.tabsOf(conversationId))[0]);
      }
    }
  }

  #host(conversationId: string, session: Session): HostPort {
    return {
      handover: async (request, signal) => {
        const details: UserStepDetails = request.details;
        await session.controller.setFileChooserInterception(request.tabId, false);
        try {
          const answer = await this.broker.open<'given-back' | 'cancelled'>(
            conversationId,
            'handover',
            { ...details, tabId: request.tabId },
            signal,
            {
              tabId: request.tabId,
              check: async a => {
                if (a !== 'given-back' || details.reason !== 'prompt') return null;
                const pending = session.controller.tabState(request.tabId).pending;
                return pending.some(p => p.kind === 'dialog') ? 'dialog-waiting' : null;
              },
            },
          );
          return answer === 'given-back' ? 'given-back' : 'cancelled';
        } finally {
          await session.controller.setFileChooserInterception(request.tabId, true);
        }
      },
    };
  }

  async #openSession(conversationId: string): Promise<Session> {
    const controller = await controllerReady;
    await this.permissions.ready();
    const session = createAgentSession(controller, {
      decideWrite: question => this.permissions.decide(this.#modes.get(conversationId) ?? 'ask', question),
      urlPolicy: { allow: [], deny: [], blocked: this.permissions.blockedSites() },
      reveal: async () => false,
      onFile: file => void this.#caught(conversationId, file).catch(error => console.error('[files] not kept', error)),
      onTabJoined: (tabId, how) => {
        if (how === 'shared') return;
        void (async () => {
          await this.scope.add(conversationId, tabId, 'agent');
          if (how === 'page-opened') {
            await this.#showChat(conversationId);
            await this.#intoChatTab(conversationId, tabId);
          }
        })();
      },
    });
    this.#sessions.set(conversationId, session);
    for (const tabId of await this.scope.tabsOf(conversationId)) {
      await session.share(tabId).catch(() => undefined);
    }
    return session;
  }

  async #closeSession(conversationId: string): Promise<void> {
    const session = this.#sessions.get(conversationId);
    this.#sessions.delete(conversationId);
    if (session) await (await controllerReady).closeSession(session);
  }

  isRunning(conversationId: string): boolean {
    return this.#runs.has(conversationId);
  }

  emit(conversationId: string, body: PanelEventBody): void {
    this.journal.emit(conversationId, body);
  }

  async restore(): Promise<void> {
    for (const run of await listRuns()) {
      if (this.#runs.has(run.conversationId)) continue;
      if (!(UNFINISHED.has(run.status) || takenOver(run))) {
        if (run.steering.length) this.#returned.set(run.conversationId, run.steering);
        continue;
      }
      const conversationId = run.conversationId;
      const branch = await activeBranch(conversationId);
      const plan = planRestore(run, branch);
      const writer = new RunWriter(conversationId, run.runId);
      for (const r of plan.results) {
        const delivered = r.text.includes('delivery unknown') ? 'unknown' : false;
        await writer.toolResult(r.toolCallId, r.toolName, r.text, true, {
          ok: false,
          error: { code: 'INTERRUPTED', message: r.text, delivered, hint: '' },
        });
      }
      const last = [...branch].reverse().find(e => e.type === 'message');
      const noted =
        last?.type === 'message' &&
        !!last.appOwned &&
        last.message.parts.some(p => p.type === 'text' && p.text === `${NOTE_LABEL} ${RESTART_NOTE}]`);
      if (!noted && (plan.results.length > 0 || plan.reopen || run.status === 'running'))
        await writer.appNote(plan.note);
      if (run.steering.length) this.#returned.set(conversationId, run.steering);
      const record: RunRecord = {
        ...run,
        status: plan.status,
        reason: plan.reason,
        pendingPrompt: plan.reopen ? run.pendingPrompt : undefined,
      };
      await putRun(record);
      await updateConversation(conversationId, { status: plan.status });
      await this.scope.status(conversationId, plan.status, (await getConversation(conversationId))?.title ?? '');
      this.emit(conversationId, {
        type: 'run_status',
        status: plan.status,
        reason: plan.reason,
        startedAt: run.startedAt,
      });
      this.#handBack(
        conversationId,
        [...this.connections].find(c => c.conversationId === conversationId),
      );
      if (plan.reopen) void this.#reopen(conversationId, record, plan.reopen);
    }
    await this.#watchdog();
  }

  async #watchdog(): Promise<void> {
    if (!globalThis.chrome?.alarms) return;
    const unfinished = this.#runs.size > 0 || (await listRuns()).some(r => UNFINISHED.has(r.status));
    if (unfinished) await chrome.alarms.create('nb-watchdog', { periodInMinutes: 0.5 });
    else await chrome.alarms.clear('nb-watchdog');
  }

  async #reopen(
    conversationId: string,
    record: RunRecord,
    prompt: NonNullable<RunRecord['pendingPrompt']> & { toolCallId?: string },
  ): Promise<void> {
    const writer = new RunWriter(conversationId, record.runId);
    const request = (prompt.request ?? {}) as Record<string, unknown>;
    const tabId = request.tabId as number | undefined;
    const toolCallId = prompt.toolCallId!;
    const branch = await activeBranch(conversationId);
    let toolName = prompt.kind === 'ask-user' ? 'ask_user' : 'fill_form';
    for (const e of branch) {
      if (e.type !== 'message' || e.message.role !== 'assistant') continue;
      for (const p of e.message.parts) if (p.type === 'tool-call' && p.toolCallId === toolCallId) toolName = p.toolName;
    }
    if (prompt.kind === 'handover') {
      const details = (request.details ?? {}) as Record<string, unknown>;
      const answer = await this.broker.open<string>(
        conversationId,
        'handover',
        { ...details, tabId, restarted: true },
        new AbortController().signal,
        { tabId },
      );
      const partial = prompt.answers?.partialResult;
      const fields = (partial as { data?: { receipts?: unknown[] } } | undefined)?.data?.receipts?.length;
      const before = fields ? `fill_form: ${fields} fields were set before the step.` : '';
      const tab = tabId !== undefined ? await chrome.tabs.get(tabId).catch(() => null) : null;
      if (!tab) {
        await writer.toolResult(
          toolCallId,
          toolName,
          [
            before,
            'outcome unknown: the tab is gone, and the step may have been completed; do not repeat it; ask the user.',
          ]
            .filter(Boolean)
            .join('\n'),
          true,
          partial,
        );
        await this.#setStatus(
          { ...record, pendingPrompt: undefined },
          'interrupted',
          'The tab of the hand-over is gone.',
        );
        return;
      }
      let text: string;
      if (answer === 'given-back') {
        const controller = await controllerReady;
        const session = createAgentSession(controller, {
          urlPolicy: { allow: [], deny: [], blocked: this.permissions.blockedSites() },
        });
        session.shareTab(tab.id!);
        const seen = await session.call('snapshot', { tabId: tab.id });
        await controller.closeSession(session);
        text = [
          before,
          `hand-over: the user did the step (${String(details.reason)}) and gave the tab back.`,
          seen.text,
        ]
          .filter(Boolean)
          .join('\n');
      } else {
        text = [
          before,
          'hand-over: the user cancelled the step. Do not try to do it another way: ask the user, or finish.',
        ]
          .filter(Boolean)
          .join('\n');
      }
      await writer.toolResult(toolCallId, toolName, text, answer !== 'given-back', partial);
      await putRun({ ...record, pendingPrompt: undefined });
      if (answer === 'given-back' || answer === 'cancelled') this.#launch(conversationId, record);
      return;
    }
    if (prompt.kind === 'ask-user') {
      const kind = request.kind === 'takeover' ? 'ask-takeover' : 'ask-input';
      const answer = await this.broker.open<{ outcome: string; data?: string }>(
        conversationId,
        kind,
        { message: request.message, site: request.site },
        new AbortController().signal,
        { tabId },
      );
      const continued = answer !== 'withdrawn' && answer.outcome === 'continue';
      const text = continued
        ? ['ask_user · the user continued', ...(answer.data !== undefined ? [`answer: ${answer.data}`] : [])].join('\n')
        : 'error USER_DECLINED (nothing dispatched)\nThe user cancelled the step.';
      await writer.toolResult(toolCallId, toolName, text, !continued);
      await putRun({ ...record, pendingPrompt: undefined });
      if (answer !== 'withdrawn') this.#launch(conversationId, record);
    }
  }

  async handle(connection: PanelConnection, command: PanelCommand): Promise<void> {
    switch (command.type) {
      case 'subscribe':
        return this.#subscribe(connection, command.tabId, command.conversationId, command.sinceSeq);
      case 'send':
        return this.#send(connection, command);
      case 'stop':
        this.#stop(command.conversationId);
        return;
      case 'queue': {
        const queue = this.#queues.get(command.conversationId) ?? [];
        queue.push({ id: command.id, text: command.text, attachments: [], at: new Date().toISOString() });
        this.#queues.set(command.conversationId, queue);
        this.#emitQueue(command.conversationId);
        return;
      }
      case 'unqueue': {
        const queue = this.#queues.get(command.conversationId) ?? [];
        this.#queues.set(
          command.conversationId,
          queue.filter(q => q.id !== command.id),
        );
        this.#emitQueue(command.conversationId);
        return;
      }
      case 'continue':
        if (!(await this.#takeUp(connection, command.conversationId))) return;
        return this.#continue(command.conversationId, 'capped', 'the user pressed Continue; go on with the task.');
      case 'resume':
        if (!(await this.#takeUp(connection, command.conversationId))) return;
        return this.#continue(
          command.conversationId,
          'interrupted',
          'the user resumed the run; observe before acting.',
        );
      case 'answer':
        await this.broker.answer(command.promptId, command.answer);
        return;
      case 'compact':
        return this.#compact(command.conversationId);
      case 'export': {
        const conversation = await getConversation(command.conversationId);
        if (!conversation) return;
        this.journal.direct(command.conversationId, connection.sink, {
          type: 'export',
          conversationId: command.conversationId,
          filename: exportName(conversation),
          markdown: conversationMarkdown(conversation, await activeBranch(command.conversationId)),
        });
        return;
      }
      case 'screenshot-tab':
        return this.#screenshotTab(connection, command.tabId, command.conversationId);
      case 'edit':
      case 'restart':
        return this.#rebranch(connection, command.conversationId, command.type, command.entryId, command.text);
      case 'retry':
        return this.#rebranch(connection, command.conversationId, 'retry');
      case 'new-chat': {
        const owner = await this.scope.conversationOf(command.tabId);
        if (owner && owner !== connection.conversationId && this.#runs.has(owner)) {
          this.journal.direct(connection.conversationId, connection.sink, {
            type: 'error',
            message: 'scope.ownerRunning',
          });
          return;
        }
        await this.scope.detach(command.tabId);
        return this.#subscribe(connection, command.tabId, null);
      }
      case 'set-mode':
        if (!(await getConversation(command.conversationId))) return;
        await this.#setMode(command.conversationId, command.mode);
        await settingsStorage.set(s => ({ ...s, defaultMode: command.mode }));
        return;
      case 'set-model':
        await this.#setModel(command.conversationId, { model: command.model, reasoning: command.reasoning });
        return;
      case 'history':
        return this.#history(connection, command.query);
      case 'rename': {
        const title = command.title.replace(/\s+/g, ' ').trim();
        if (!title) return;
        const updated = await updateConversation(command.conversationId, { title, titleByUser: true });
        if (updated) this.emit(command.conversationId, { type: 'conversation', conversation: updated });
        return this.#history(connection);
      }
      case 'delete':
        await this.#delete(command.conversationId, !!command.closeAgentTabs);
        return this.#history(connection);
      case 'share-tab':
        await this.#shareTab(connection, command.conversationId, command.tabId, 'user');
        return;
      case 'unshare-tab':
        await this.scope.remove(command.conversationId, command.tabId);
        return;
      case 'open': {
        const own = await this.scope.tabsOf(command.conversationId);
        if (own.length && !own.includes(command.tabId)) {
          for (const other of [...this.connections]) {
            if (other.tabId === own[0] && other.conversationId !== command.conversationId)
              await this.#subscribe(other, own[0], command.conversationId);
          }
          return;
        }
        const owner = await this.scope.conversationOf(command.tabId);
        if (owner && owner !== command.conversationId && this.#runs.has(owner)) {
          this.journal.direct(connection.conversationId, connection.sink, {
            type: 'error',
            message: 'scope.ownerRunning',
          });
          return;
        }
        return this.#subscribe(connection, command.tabId, command.conversationId);
      }
      default:
        this.journal.direct(connection.conversationId, connection.sink, {
          type: 'error',
          message: `The command ${(command as { type: string }).type} is not available.`,
        });
    }
  }

  async #takeUp(connection: PanelConnection, conversationId: string): Promise<boolean> {
    const tabId = connection.tabId;
    if (tabId === null || connection.conversationId !== conversationId) return true;
    const owner = await this.scope.conversationOf(tabId);
    if (owner === conversationId) return true;
    if (owner && this.#runs.has(owner)) {
      this.journal.direct(conversationId, connection.sink, { type: 'error', message: 'scope.ownerRunning' });
      return false;
    }
    const result = await this.scope.add(conversationId, tabId, 'start', { move: true });
    if (!result.ok) {
      this.journal.direct(conversationId, connection.sink, {
        type: 'error',
        message: result.reason === 'blocked' ? 'scope.blocked' : 'scope.gone',
      });
      return false;
    }
    return true;
  }

  async #subscribe(
    connection: PanelConnection,
    tabId: number,
    requested?: string | null,
    sinceSeq?: number,
  ): Promise<void> {
    connection.tabId = tabId;
    const conversationId =
      requested !== undefined && requested !== null ? requested : await this.scope.conversationOf(tabId);
    connection.unsubscribe?.();
    connection.unsubscribe = undefined;
    connection.conversationId = conversationId;
    if (!conversationId || !(await getConversation(conversationId))) {
      connection.conversationId = null;
      this.journal.direct(null, connection.sink, { type: 'bound', conversationId: null });
      this.journal.direct(null, connection.sink, {
        type: 'snapshot',
        conversation: null,
        entries: [],
        status: 'idle',
        queue: [],
        prompts: [],
      });
      this.#deliverSelections(connection, tabId);
      return;
    }
    await this.journal.ready(conversationId);
    if (connection.conversationId !== conversationId) return;
    const current: PanelConnection = connection;
    current.unsubscribe?.();
    connection.unsubscribe = this.journal.subscribe(conversationId, connection.sink);
    const missed = sinceSeq !== undefined ? this.journal.since(conversationId, sinceSeq) : null;
    if (missed) {
      for (const event of missed) connection.sink(event);
      const streaming = this.journal.streaming(conversationId);
      if (streaming) this.journal.direct(conversationId, connection.sink, { type: 'message_update', ...streaming });
      return;
    }
    this.journal.direct(conversationId, connection.sink, { type: 'bound', conversationId });
    this.journal.direct(conversationId, connection.sink, await this.snapshot(conversationId));
    this.journal.direct(conversationId, connection.sink, {
      type: 'tabs',
      tabs: await this.scope.scopeTabs(conversationId),
    });
    this.#deliverSelections(connection, tabId);
    this.#handBack(conversationId, connection);
  }

  #handBack(conversationId: string, connection: PanelConnection | undefined): void {
    const returned = this.#returned.get(conversationId);
    if (!returned?.length || !connection) return;
    this.#returned.delete(conversationId);
    this.journal.direct(conversationId, connection.sink, { type: 'queue', items: [], returned });
    this.#queueWrites = this.#queueWrites
      .then(async () => {
        const run = await getRun(conversationId);
        if (run?.steering.length && !this.#runs.has(conversationId)) await putRun({ ...run, steering: [] });
      })
      .catch(() => undefined);
  }

  async #saveCard(conversationId: string, status: RunStatus): Promise<void> {
    try {
      const card = taskCard(toDisplay(await activeBranch(conversationId)), status);
      await updateConversation(conversationId, { card });
    } catch (error) {
      console.error('[history] card not kept', error);
    }
  }

  async #history(connection: PanelConnection, query?: string): Promise<void> {
    const items = (await listConversations(query)).map(c => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      status: c.status,
      ...(c.card ? { card: c.card } : {}),
      agentTabs: 0,
      tabs: [] as number[],
    }));
    for (const item of items) {
      item.agentTabs = await this.scope.agentTabCount(item.id);
      item.tabs = await this.scope.tabsOf(item.id);
    }
    this.journal.direct(connection.conversationId, connection.sink, { type: 'history', items });
  }

  async deleteAll(): Promise<void> {
    for (const c of await listConversations()) await this.#delete(c.id, false);
    await deleteEverything();
    await clearShortcuts();
    await chrome.storage.local.remove([
      'nb.settings',
      'nb.providers',
      'nb.keys',
      'nb.siteRules',
      'nb.profile',
      'nb.perunSeeded',
      'nb.sites',
      'nb.wallet',
      'nb.events',
      'nb.aboutSync',
      'nb.radarReminded',
    ]);
  }

  async #delete(conversationId: string, closeAgentTabs: boolean): Promise<void> {
    this.#secrets.get(conversationId)?.clear();
    this.#secrets.delete(conversationId);
    this.#plans.delete(conversationId);
    const run = this.#runs.get(conversationId);
    if (run) {
      run.controller.abort();
      await run.done.catch(() => undefined);
    }
    const showing = [...this.connections].filter(c => c.conversationId === conversationId);
    await this.scope.release(conversationId, closeAgentTabs);
    await deleteConversation(conversationId);
    await removeLive(conversationId);
    for (const connection of showing) {
      if (connection.tabId !== null) await this.#subscribe(connection, connection.tabId, null);
    }
    this.emit(conversationId, { type: 'bound', conversationId: null });
    this.emit(conversationId, {
      type: 'snapshot',
      conversation: null,
      entries: [],
      status: 'idle',
      queue: [],
      prompts: [],
    });
    this.journal.forget(conversationId);
  }

  async snapshot(conversationId: string): Promise<PanelEventBody> {
    const conversation = (await getConversation(conversationId)) ?? null;
    const live = await getLive(conversationId);
    const branch = await activeBranch(conversationId);
    const run = await getRun(conversationId);
    return {
      type: 'snapshot',
      conversation,
      entries: toDisplay(branch),
      status: run?.status ?? 'idle',
      reason: run?.reason,
      ...(run ? { startedAt: run.startedAt } : {}),
      queue: this.#queues.get(conversationId) ?? [],
      prompts: this.broker.promptsOf(conversationId),
      streaming: this.journal.streaming(conversationId),
      ...(live ? { live } : {}),
    };
  }

  async #send(connection: PanelConnection, command: Extract<PanelCommand, { type: 'send' }>): Promise<void> {
    const text = command.text.trim();
    if (!text && !command.attachments.length && !command.context.some(c => c.kind === 'selection')) return;
    const startUrl = command.startUrl;
    if (startUrl) {
      await this.permissions.ready();
      if (!isStartUrl(startUrl) || isBlockedSite(startUrl, this.permissions.blockedSites())) {
        this.journal.direct(command.conversationId, connection.sink, { type: 'error', message: 'shortcut.blocked' });
        return;
      }
    }
    let conversation: Conversation | undefined;
    if (command.conversationId) {
      conversation = await getConversation(command.conversationId);
      if (conversation && !(await this.#takeUp(connection, conversation.id))) return;
    }
    if (!conversation) {
      conversation = await createConversation({ mode: command.mode, tabs: [command.tabId] });
      if (command.model) await setLive(conversation.id, { model: command.model, reasoning: command.reasoning });
      await this.#subscribe(connection, command.tabId, conversation.id);
      await this.scope.add(conversation.id, command.tabId, 'start', { move: true });
    }
    const conversationId = conversation.id;
    if (command.model) await this.#writeLive(conversationId, { model: command.model, reasoning: command.reasoning });
    for (const c of command.context) {
      if (c.kind === 'tab' && c.tabId !== command.tabId)
        await this.#shareTab(connection, conversationId, c.tabId, 'user');
    }
    if (this.#runs.has(conversationId)) {
      return this.handle(connection, {
        type: 'queue',
        conversationId,
        id: newId(),
        text,
        attachments: [],
        context: [],
      });
    }
    if (command.mode !== conversation.mode) await this.#setMode(conversationId, command.mode);
    const { files, warnings } = await this.#takeAttachments(conversationId, conversation, command.attachments);
    const quotes = command.context.flatMap(c =>
      c.kind === 'selection'
        ? [{ type: 'selection' as const, text: c.text.slice(0, 20_000), url: c.url, title: c.title }]
        : [],
    );
    if (!text && !files.length && !quotes.length) return;
    const entry = await appendEntry(conversationId, {
      type: 'message',
      message: { role: 'user', parts: [...(text ? [{ type: 'text' as const, text }] : []), ...quotes, ...files] },
    });
    if (!conversation.title && !conversation.titleByUser) {
      const updated = await updateConversation(conversationId, {
        title: titleFrom(text || quotes[0]?.text || files[0]?.name || 'Conversation'),
      });
      if (updated) this.emit(conversationId, { type: 'conversation', conversation: updated });
    }
    this.emit(conversationId, {
      type: 'message_end',
      entry: {
        kind: 'user',
        id: entry.id,
        text,
        ...(files.length
          ? { attachments: files.map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType, size: f.size })) }
          : {}),
        ...(quotes.length ? { quotes: quotes.map(q => ({ text: q.text, url: q.url, title: q.title })) } : {}),
        at: entry.at,
      },
    });
    for (const warning of warnings) await this.#notice(conversationId, warning, 'warn');
    if (startUrl) await openStartPage(command.tabId, startUrl);
    this.#launch(
      conversationId,
      undefined,
      command.model ? { model: command.model, reasoning: command.reasoning } : undefined,
    );
  }

  async #takeAttachments(
    conversationId: string,
    conversation: Conversation,
    refs: AttachmentRef[],
  ): Promise<{ files: Array<Extract<MessagePart, { type: 'attachment' }>>; warnings: string[] }> {
    const warnings: string[] = [];
    if (!refs.length) return { files: [], warnings };
    const out: Array<Extract<MessagePart, { type: 'attachment' }>> = [];
    let total = (await listBlobs(conversationId)).reduce((n, b) => n + b.size, 0);
    const vision = await resolveModel(await livePair(conversationId))
      .then(m => m.profile.vision)
      .catch(() => true);
    for (const ref of refs) {
      const blob = await getBlob(ref.id);
      if (!blob || (blob.conversationId && blob.conversationId !== conversationId)) continue;
      const kind = attachmentKind(blob.name, blob.mimeType);
      if ('refused' in kind) {
        warnings.push(`${blob.name}: ${kind.refused}`);
        continue;
      }
      if (blob.size > MAX_FILE) {
        warnings.push(`${blob.name} is larger than 25 MB and was not attached.`);
        continue;
      }
      if (out.length >= MAX_FILES) {
        warnings.push(`${blob.name} was not attached: a message holds at most ${MAX_FILES} files.`);
        continue;
      }
      if (blob.conversationId !== conversationId) {
        if (total + blob.size > MAX_CONVERSATION) {
          warnings.push(`${blob.name} was not attached: a conversation holds at most 100 MB of files.`);
          continue;
        }
        total += blob.size;
        await putBlob({ ...blob, conversationId });
      }
      if (kind.kind === 'image' && !vision) {
        warnings.push(`This model cannot see images: ${blob.name} is kept with the conversation but not sent.`);
      }
      out.push({ type: 'attachment', id: blob.id, name: blob.name, mimeType: blob.mimeType, size: blob.size });
    }
    return { files: out, warnings };
  }

  async #rebranch(
    connection: PanelConnection,
    conversationId: string,
    kind: 'edit' | 'restart' | 'retry',
    entryId?: string,
    text?: string,
  ): Promise<void> {
    if (this.#runs.has(conversationId)) {
      this.journal.direct(conversationId, connection.sink, { type: 'error', message: 'run.stopFirst' });
      return;
    }
    if (!(await this.#takeUp(connection, conversationId))) return;
    const branch = await activeBranch(conversationId);
    const userMessages = branch.filter(
      (e): e is EntryOf<'message'> => e.type === 'message' && e.message.role === 'user' && !e.appOwned,
    );
    if (kind === 'edit') {
      const entry = userMessages.find(e => e.id === entryId);
      const edited = text?.trim();
      if (!entry || !edited) return;
      await setLeaf(conversationId, entry.parentId);
      const files = entry.message.parts.flatMap(p => (p.type === 'attachment' ? [{ ...p, inlined: false }] : []));
      await appendEntry(conversationId, {
        type: 'message',
        message: { role: 'user', parts: [{ type: 'text', text: edited }, ...files] },
      });
    } else {
      const user = kind === 'restart' ? userMessages.find(e => e.id === entryId) : userMessages.at(-1);
      if (!user) return;
      await setLeaf(conversationId, user.id);
    }
    this.emit(conversationId, await this.snapshot(conversationId));
    this.#launch(conversationId);
  }

  #deliverSelections(connection: PanelConnection, tabId: number): void {
    const selections = this.#selections.get(tabId);
    if (!selections?.length) return;
    this.#selections.delete(tabId);
    for (const s of selections)
      this.journal.direct(connection.conversationId, connection.sink, { type: 'selection', ...s });
  }

  addSelection(tabId: number, selection: { text: string; url: string; title: string }): void {
    const open = [...this.connections].filter(c => c.tabId === tabId);
    if (!open.length) {
      this.#selections.set(tabId, [...(this.#selections.get(tabId) ?? []), selection]);
      return;
    }
    for (const c of open) this.journal.direct(c.conversationId, c.sink, { type: 'selection', ...selection });
  }

  async #agentTool(
    conversationId: string,
    call: ToolCallRequest,
    signal: AbortSignal,
  ): Promise<{ text: string; isError: boolean }> {
    if (call.toolName === 'plan_steps') return this.#planSteps(conversationId, call);
    if (call.toolName === 'request_fields') return this.#requestFields(conversationId, call, signal);
    if (call.toolName === 'email_code') return this.#emailCode(conversationId, call, signal);
    if (call.toolName === 'add_event') return this.#addEvent(call);
    if (call.toolName !== 'save_file') return { text: `error: ${call.toolName} is not available.`, isError: true };
    const args = (call.input ?? {}) as Record<string, unknown>;
    const check = checkSave(args);
    if (!check.ok) return { text: `error INVALID_ARGUMENT (nothing saved)\n${check.reason}`, isError: true };
    const content = String(args.content);
    let saveAs = false;
    const canSave = () => chrome.permissions.contains({ permissions: ['downloads'] }).catch(() => false);
    if ((this.#modes.get(conversationId) ?? 'ask') === 'ask' || !(await canSave())) {
      const answer = await this.broker.open<'save' | 'save-as' | 'discard'>(
        conversationId,
        'save-file',
        {
          filename: check.filename,
          mimeType: check.mimeType,
          bytes: check.bytes,
          preview: content.split('\n').slice(0, 8).join('\n').slice(0, 800),
        },
        signal,
      );
      if (answer !== 'save' && answer !== 'save-as') {
        return { text: 'save_file · the user discarded the file; nothing was saved.', isError: true };
      }
      saveAs = answer === 'save-as';
    }
    if (!(await canSave())) {
      return {
        text: "error SAVE_FAILED (not saved)\nSaving files needs Chrome's downloads permission, which the user has not allowed.",
        isError: true,
      };
    }
    const saved = await saveText({ filename: check.filename, content, mimeType: check.mimeType }, saveAs).catch(
      (error: Error) => ({ state: 'interrupted' as const, error: error.message, name: check.filename, downloadId: -1 }),
    );
    if (saved.state !== 'complete') {
      return {
        text: `error SAVE_FAILED (not saved)\nThe download did not complete: ${saved.error ?? 'interrupted'}.`,
        isError: true,
      };
    }
    const entry = await appendEntry(conversationId, {
      type: 'ui',
      kind: 'download',
      data: { name: saved.name, downloadId: saved.downloadId, bytes: check.bytes },
    });
    this.emit(conversationId, {
      type: 'message_end',
      entry: {
        kind: 'download',
        id: entry.id,
        name: saved.name,
        downloadId: saved.downloadId,
        bytes: check.bytes,
        at: entry.at,
      },
    });
    const note =
      saved.name === check.filename
        ? ''
        : isNumberedCopy(saved.name, check.filename)
          ? `; a file named ${quote(check.filename, 120)} was already there, so a number was added`
          : `; it was saved under that name instead of ${quote(check.filename, 120)}`;
    return {
      text: `save_file · saved ${quote(saved.name, 120)} (${check.bytes} bytes)${saveAs ? '' : ' in the Downloads folder'}${note}.`,
      isError: false,
    };
  }

  async #showChat(conversationId: string): Promise<void> {
    const tabs = await this.scope.tabsOf(conversationId);
    const home = tabs[0];
    if (home === undefined) return;
    const tab = await chrome.tabs.get(home).catch(() => null);
    if (!tab || tab.active) return;
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId });
    if (active?.id === undefined || !tabs.includes(active.id)) return;
    await chrome.tabs.update(home, { active: true }).catch(() => undefined);
  }

  async #intoChatTab(conversationId: string, tabId: number): Promise<void> {
    const session = this.#sessions.get(conversationId);
    const home = (await this.scope.tabsOf(conversationId))[0];
    if (!session || home === undefined || home === tabId) return;
    const url = await settledUrl(tabId);
    const armed = this.#armed.get(tabId);
    this.#armed.delete(tabId);
    if (!url || !/^https?:\/\//i.test(url)) return void (await armed?.stop());
    await new Promise(resolve => setTimeout(resolve, 800));
    if (this.#caughtTabs.has(tabId)) {
      this.#caughtTabs.delete(tabId);
      await armed?.stop();
      await session.call('tabs', { action: 'close', tabId }).catch(() => undefined);
      await session.call('tabs', { action: 'select', tabId: home }).catch(() => undefined);
      return;
    }
    const fileFrame = (await armed?.frames())?.find(f => /^https?:/i.test(f.url) && !/^text\/html/i.test(f.mimeType));
    await armed?.stop();
    if (fileFrame) return this.#takeFile(conversationId, fileFrame.url, tabId);
    if (await tabIsFile(tabId, url)) return this.#takeFile(conversationId, url, tabId);
    const moved = await session.call('navigate', { tabId: home, url }).catch(() => null);
    if (!moved?.ok) return;
    await session.call('tabs', { action: 'close', tabId }).catch(() => undefined);
    await session.call('tabs', { action: 'select', tabId: home }).catch(() => undefined);
    console.info(`[tabs] moved a page-opened tab into the chat's tab ${home}`);
  }

  async #canDownload(): Promise<boolean> {
    return (
      !!globalThis.chrome?.downloads &&
      (await chrome.permissions.contains({ permissions: ['downloads'] }).catch(() => false))
    );
  }

  async #takeFile(conversationId: string, url: string, tabId?: number): Promise<void> {
    const session = this.#sessions.get(conversationId);
    const seen = this.#files.get(conversationId) ?? new Set<string>();
    this.#files.set(conversationId, seen);
    const home = (await this.scope.tabsOf(conversationId))[0];
    const closeTab = async () => {
      if (tabId === undefined || tabId === home) return;
      await session?.call('tabs', { action: 'close', tabId }).catch(() => undefined);
      if (home !== undefined) await session?.call('tabs', { action: 'select', tabId: home }).catch(() => undefined);
    };
    const key = fileKey(url);
    if (seen.has(key)) {
      await closeTab();
      this.#note(conversationId, savedNote(url.split(/[/?#]/).filter(Boolean).pop() ?? 'file'));
      return;
    }
    if (!(await this.#canDownload())) {
      this.#note(conversationId, unsavedNote(tabId ?? -1));
      return;
    }
    seen.add(key);
    const saved = await downloadUrl(url).catch((error: Error) => ({
      state: 'interrupted' as const,
      error: error.message,
      name: '',
      downloadId: -1,
    }));
    if (saved.downloadId >= 0) this.#ownDownloads.add(saved.downloadId);
    if (saved.state !== 'complete') {
      seen.delete(key);
      this.#note(
        conversationId,
        `the site opened a file in tab ${tabId}, but saving it failed (${saved.error ?? 'interrupted'}). Do not click it again; tell the user the file is open in that tab.`,
      );
      return;
    }
    await closeTab();
    await this.#showFile(conversationId, saved.downloadId);
    console.info(`[files] saved a file the site opened in tab ${tabId}`);
  }

  async #caught(conversationId: string, file: CaughtFile): Promise<void> {
    this.#caughtTabs.set(file.tabId, Date.now());
    const seen = this.#files.get(conversationId) ?? new Set<string>();
    this.#files.set(conversationId, seen);
    const key = fileKey(file.url);
    if (seen.has(key)) {
      this.#note(conversationId, savedNote(file.name));
      return;
    }
    if (file.attachment) return;
    if (!(await this.#canDownload())) {
      this.#note(conversationId, unsavedNote(file.tabId));
      return;
    }
    seen.add(key);
    const saved = await saveBytes({ filename: file.name, base64: file.base64, mimeType: file.mimeType }).catch(
      (error: Error) => ({ state: 'interrupted' as const, error: error.message, name: file.name, downloadId: -1 }),
    );
    if (saved.downloadId >= 0) this.#ownDownloads.add(saved.downloadId);
    if (saved.state !== 'complete') {
      seen.delete(key);
      this.#note(
        conversationId,
        `the site gave the file «${file.name}», but saving it failed (${saved.error ?? 'interrupted'}). Do not open it again; tell the user it is open in tab ${file.tabId}.`,
      );
      return;
    }
    await this.#showFile(conversationId, saved.downloadId);
    console.info(`[files] kept ${file.name} (${file.bytes} bytes) from tab ${file.tabId}`);
  }

  async #showFile(conversationId: string, downloadId: number): Promise<void> {
    const { name, bytes } = await downloadInfo(downloadId);
    const entry = await appendEntry(conversationId, {
      type: 'ui',
      kind: 'download',
      data: { name, downloadId, bytes },
    });
    this.emit(conversationId, {
      type: 'message_end',
      entry: { kind: 'download', id: entry.id, name, downloadId, bytes, at: entry.at },
    });
    this.#note(conversationId, savedNote(name));
  }

  #note(conversationId: string, text: string): void {
    const list = this.#notes.get(conversationId) ?? [];
    list.push(text);
    this.#notes.set(conversationId, list);
  }

  async #siteDownload(item: chrome.downloads.DownloadItem): Promise<void> {
    if (item.byExtensionId === chrome.runtime.id || this.#ownDownloads.has(item.id)) return;
    const running = [...this.#runs.keys()];
    if (running.length !== 1) return;
    const [conversationId] = running;
    if (!(await this.#fromConversationSite(conversationId, item))) return;
    const seen = this.#files.get(conversationId) ?? new Set<string>();
    this.#files.set(conversationId, seen);
    const key = fileKey(item.finalUrl || item.url);
    if (seen.has(key)) return;
    seen.add(key);
    const end = await follow(item.id);
    if (end.state === 'complete') await this.#showFile(conversationId, item.id);
    else seen.delete(key);
  }

  async #fromConversationSite(conversationId: string, item: chrome.downloads.DownloadItem): Promise<boolean> {
    const source = siteOf(item.referrer || item.finalUrl || item.url);
    if (!source) return false;
    const tabIds = this.#sessions.get(conversationId)?.tabIds() ?? [];
    const sites = await Promise.all(
      tabIds.map(id =>
        chrome.tabs.get(id).then(
          tab => siteOf(tab.url ?? ''),
          () => '',
        ),
      ),
    );
    return sites.includes(source);
  }

  async #activeSite(conversationId: string): Promise<string> {
    const tabId = this.#sessions.get(conversationId)?.activeTabId;
    if (tabId == null) return '';
    return siteOf((await chrome.tabs.get(tabId).catch(() => undefined))?.url ?? '');
  }

  listenForOpenedTabs(): void {
    chrome.webNavigation?.onCreatedNavigationTarget.addListener(details => {
      const conversationId = [...this.#sessions.entries()].find(
        ([id, s]) => this.#runs.has(id) && s.hasTab(details.sourceTabId),
      )?.[0];
      if (!conversationId) return;
      void armTab(
        details.tabId,
        file =>
          void this.#caught(conversationId, { ...file, tabId: details.tabId }).catch(error =>
            console.error('[files] not kept', error),
          ),
      ).then(armed => {
        if (armed) this.#armed.set(details.tabId, armed);
      });
    });
  }

  listenForDownloads(): void {
    const listen = () => {
      if (!globalThis.chrome?.downloads || chrome.downloads.onCreated.hasListener(this.#onDownload)) return;
      chrome.downloads.onCreated.addListener(this.#onDownload);
    };
    listen();
    chrome.permissions?.onAdded.addListener(listen);
  }

  #onDownload = (item: chrome.downloads.DownloadItem) =>
    void this.#siteDownload(item).catch(error => console.error('[files] not followed', error));

  async #addEvent(call: ToolCallRequest): Promise<{ text: string; isError: boolean }> {
    const a = (call.input ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
    const added = await addEvent({
      title: str(a.title) ?? '',
      date: str(a.date) ?? '',
      time: str(a.time),
      place: str(a.place),
      note: str(a.note),
      prompt: str(a.prompt),
      source: 'agent',
    });
    if (!added)
      return {
        text: 'error INVALID_ARGUMENT (nothing added)\nadd_event needs a title and a date as YYYY-MM-DD.',
        isError: true,
      };
    return {
      text: `add_event · «${added.title}» on ${added.date}${added.time ? ` ${added.time}` : ''} is on the user's deadline radar. Say so in your summary.`,
      isError: false,
    };
  }

  async #rememberSite(
    conversationId: string,
    runId: string,
    evidence: { quote: string; url: string; title: string },
    title: string,
  ): Promise<void> {
    const plan = this.#plans.get(conversationId);
    const ours = plan?.planId === `plan-${runId}` ? plan : undefined;
    const profile = await profileStorage.get();
    await rememberSite(
      {
        task: ours?.goal || title || 'Task',
        url: evidence.url,
        title: evidence.title,
        evidence: evidence.quote,
        steps: ours?.steps.map(s => s.title) ?? [],
      },
      countryCode(profile.current_country?.value),
    ).catch(error => console.error('[sites] not kept', error));
  }

  async #writePlan(conversationId: string, plan: PlanData): Promise<void> {
    this.#plans.set(conversationId, plan);
    const entry = await appendEntry(conversationId, { type: 'ui', kind: 'plan', data: plan });
    this.emit(conversationId, { type: 'message_end', entry: planDisplay(plan, entry.at) });
  }

  async #planSteps(conversationId: string, call: ToolCallRequest): Promise<{ text: string; isError: boolean }> {
    const check = checkPlan((call.input ?? {}) as Record<string, unknown>);
    if (!check.ok) return { text: `error INVALID_ARGUMENT (plan not shown)\n${check.reason}`, isError: true };
    const runId = this.#runs.get(conversationId)?.runId ?? 'run';
    await this.#writePlan(conversationId, { planId: `plan-${runId}`, goal: check.goal, steps: check.steps });
    return { text: planLine(check.steps), isError: false };
  }

  async #finishPlan(conversationId: string, runId: string, summary?: string): Promise<void> {
    const plan = this.#plans.get(conversationId);
    if (!plan || plan.planId !== `plan-${runId}` || plan.finished) return;
    await this.#writePlan(conversationId, finishPlan(plan, summary)).catch(error =>
      console.error('[plan] finish failed', error),
    );
  }

  async #requestFields(
    conversationId: string,
    call: ToolCallRequest,
    signal: AbortSignal,
  ): Promise<{ text: string; isError: boolean }> {
    const check = checkForm((call.input ?? {}) as Record<string, unknown>);
    if (!check.ok) return { text: `error INVALID_ARGUMENT (no form shown)\n${check.reason}`, isError: true };
    const { form } = check;
    const profile = await profileStorage.get();
    const plan = this.#plans.get(conversationId);
    const answer = await this.broker.open<{
      outcome: 'continue' | 'cancel';
      values?: Record<string, unknown>;
      save?: boolean;
    }>(
      conversationId,
      'form',
      {
        step: form.step,
        title: form.title,
        planId: plan?.planId,
        fields: form.fields.map(f => {
          const saved = SECRET_TYPES.includes(f.type) ? undefined : profileValue(profile, f.key);
          return { ...f, ...(saved ? { saved } : {}) };
        }),
      },
      signal,
    );
    if (answer === 'withdrawn')
      return { text: 'request_fields · the form was closed before the user answered.', isError: true };
    if (answer.outcome !== 'continue') {
      return {
        text: 'error USER_DECLINED\nrequest_fields · the user closed the form without answering.',
        isError: true,
      };
    }
    const values = form.fields.map(f => ({
      key: f.key,
      label: f.label,
      secret: SECRET_TYPES.includes(f.type),
      kind: f.type,
      value:
        typeof answer.values?.[f.key] === 'string'
          ? (SECRET_TYPES.includes(f.type) ? String(answer.values[f.key]) : String(answer.values[f.key]).trim()).slice(
              0,
              f.type === 'textarea' ? 5000 : 1000,
            )
          : '',
    }));
    const vault = this.#vault(conversationId);
    const site = (await this.#activeSite(conversationId)) || undefined;
    for (const v of values)
      if (v.secret && v.value) vault.put(v.key, v.value, v.kind === 'code' ? 'code' : 'password', site);
    const plainValues = values.filter(v => !v.secret);
    const saved = answer.save ? await saveToProfile(plainValues) : 0;
    const lines = values.map(v =>
      v.secret
        ? `- ${v.key} (${quote(v.label, 80)}): ${v.value ? `hidden; put ${placeholder(v.key)} as the value of set into the page's ${v.key} field` : 'left empty'}`
        : `- ${v.key} (${quote(v.label, 80)}): ${!v.value ? 'left empty' : v.kind === 'textarea' ? JSON.stringify(v.value) : quote(v.value, 300)}`,
    );
    return {
      text: [
        `request_fields · step ${form.step} · the user answered:`,
        ...lines,
        !plainValues.length
          ? 'Secrets are kept in memory for this conversation only; nothing was saved.'
          : saved
            ? `The user agreed to keep the answers on this computer: ${saved} saved in the local profile (never the secrets). Next time ask with the same keys; they will be offered.`
            : 'The user chose not to keep these; nothing was saved.',
      ].join('\n'),
      isError: false,
    };
  }

  async #emailCode(
    conversationId: string,
    call: ToolCallRequest,
    signal: AbortSignal,
  ): Promise<{ text: string; isError: boolean }> {
    const session = this.#sessions.get(conversationId);
    if (!session) return { text: 'error: email_code needs a working run.', isError: true };
    const args = (call.input ?? {}) as Record<string, unknown>;
    const key = typeof args.key === 'string' && FIELD_KEY.test(args.key) ? args.key : 'email_code';
    const back = session.activeTabId;
    const backUrl = back == null ? '' : ((await chrome.tabs.get(back).catch(() => undefined))?.url ?? '');
    const site = siteOf(backUrl);
    const given = typeof args.from === 'string' ? args.from.replace(/[()"]/g, ' ').trim().slice(0, 80) : '';
    const from = given || senderOf(site);
    if (!from) {
      return {
        text: 'error INVALID_ARGUMENT\nemail_code · this tab is on no site; say whose e-mail to look for with from.',
        isError: true,
      };
    }
    const vault = this.#vault(conversationId);
    const layer = (tool: string, a: Record<string, unknown>) => session.call(tool, a, { signal });
    const byPhone =
      'Ask the user for it with request_fields: one field of type code, labelled as the page names it. Never guess a code.';
    const tries = this.#emailTries.get(conversationId) ?? 0;
    if (tries >= 2) {
      return {
        text: `error LIMIT\nemail_code · Gmail was searched twice in this task already. ${byPhone}`,
        isError: true,
      };
    }
    const page =
      back == null ? null : await layer('read', { tabId: back, format: 'text', maxChars: 20_000 }).catch(() => null);
    if (page?.ok && codeChannel(page.text) === 'sms') {
      return {
        text: `error WRONG_CHANNEL\nemail_code · not searched: the page says the code was sent by SMS to the user's phone, not by e-mail. ${byPhone}`,
        isError: true,
      };
    }
    const allowed = await this.broker.open<'yes' | 'sms' | 'no'>(
      conversationId,
      'confirm',
      { variant: 'email-code', title: from, from },
      signal,
    );
    if (allowed === 'sms') {
      return { text: `email_code · the user says the code came by SMS, not by e-mail. ${byPhone}`, isError: true };
    }
    if (allowed !== 'yes') {
      return {
        text: `error USER_DECLINED\nemail_code · the user did not want Gmail searched. ${byPhone}`,
        isError: true,
      };
    }
    this.#emailTries.set(conversationId, tries + 1);
    const since = Date.now() - 3 * 60_000;
    const opened = await layer('tabs', { action: 'open', url: 'https://mail.google.com/mail/u/0/' });
    const gmailTab = (opened.data as { opened?: number } | undefined)?.opened;
    if (!opened.ok || gmailTab === undefined) {
      return { text: 'error OPEN_FAILED\nemail_code · Gmail could not be opened.', isError: true };
    }
    const outcome = await findCode(
      {
        call: layer,
        tabUrl: id =>
          chrome.tabs.get(id).then(
            t => t.url ?? '',
            () => '',
          ),
        wait: ms =>
          new Promise<void>(resolve => {
            const timer = setTimeout(resolve, ms);
            signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          }),
        now: () => Date.now(),
        signal,
      },
      gmailTab,
      { from, since, skip: code => vault.seen(code) },
    ).catch((error: unknown) => ({ ok: false as const, reason: 'failed' as const, detail: String(error) }));
    const leave = outcome.ok || outcome.reason !== 'signed-out';
    if (leave) await layer('tabs', { action: 'close', tabId: gmailTab }).catch(() => undefined);
    else await this.scope.remove(conversationId, gmailTab).catch(() => undefined);
    if (leave && back != null) {
      await layer('tabs', { action: 'select', tabId: back }).catch(() => undefined);
      await this.#showChat(conversationId);
    }
    if (outcome.ok) {
      vault.put(key, outcome.code, 'code', site || undefined);
      return {
        text: `email_code · found the code from ${from} in the user's Gmail and came back to tab ${back}. It is ${placeholder(key)}: put it into the page's code field with set (the placeholder alone as the value), then continue.`,
        isError: false,
      };
    }
    const why: Record<string, string> = {
      'signed-out': `The user is not signed in to Gmail. Its sign-in page is open in a tab of the user's own, outside this conversation. Ask the user with ask_user, kind "input", to sign in to Gmail in that tab and answer when done, then call email_code again.`,
      'not-found': `No message with a code from ${from} or naming it came since the code was asked for. If the page offers "send again", press it and call email_code once more; otherwise ${byPhone}`,
      cancelled: 'The run was stopped.',
      failed: `Reading Gmail failed: ${'detail' in outcome ? (outcome.detail ?? '') : ''}`,
    };
    return { text: `error CODE_NOT_FOUND\nemail_code · ${why[outcome.reason]}`, isError: true };
  }

  async #screenshotTab(connection: PanelConnection, tabId: number, conversationId: string | null): Promise<void> {
    const say = (message: string) => this.journal.direct(conversationId, connection.sink, { type: 'error', message });
    const owner = await this.scope.conversationOf(tabId);
    if ((owner && this.#runs.has(owner)) || (conversationId && this.#runs.has(conversationId))) {
      return say('The agent is working in this tab. Stop it first, or wait until it finishes.');
    }
    const controller = await controllerReady;
    await this.permissions.ready();
    const session = createAgentSession(controller, {
      urlPolicy: { allow: [], deny: [], blocked: this.permissions.blockedSites() },
    });
    let result;
    try {
      session.shareTab(tabId);
      result = await session.call('screenshot', { tabId });
    } catch (error) {
      result = { ok: false, text: String((error as Error)?.message ?? error) };
    } finally {
      await controller.closeSession(session);
    }
    const data = result.ok ? (result as { data?: { base64?: string; mimeType?: string } }).data : undefined;
    if (!data?.base64) return say('This tab cannot be captured: Chrome does not let extensions capture its own pages.');
    const mimeType = data.mimeType ?? 'image/png';
    const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0));
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const ref = { id: newId(), name: `screenshot-${stamp}.png`, mimeType, size: bytes.length };
    await putBlob({
      ...ref,
      conversationId: '',
      data: new Blob([bytes], { type: mimeType }),
      createdAt: new Date().toISOString(),
    });
    this.journal.direct(conversationId, connection.sink, {
      type: 'attached',
      ref,
      preview: await thumbnail(data.base64, mimeType),
    });
  }

  async #compact(conversationId: string): Promise<void> {
    const run = this.#runs.get(conversationId);
    if (run) {
      run.loop?.requestCompaction();
      return;
    }
    const conversation = await getConversation(conversationId);
    if (!conversation) return;
    try {
      const model = await resolveModel(await livePair(conversationId));
      const settings = (await settingsStorage.get()) ?? DEFAULT_SETTINGS;
      const tools = toolsForRun({ vision: model.profile.vision });
      const system = agentSystemPrompt({
        responseLanguage: settings.responseLanguage,
        tools: tools.map(t => t.name),
        customInstructions: settings.customInstructions,
      });
      const unverified = new Set(((await getRun(conversationId))?.debt ?? []).map(d => d.toolCallId));
      const result = await runCompaction({
        conversationId,
        model,
        fixedChars: system.length + JSON.stringify(tools.map(t => [t.name, t.description, t.parameters])).length,
        unverified,
        messages: branch => toModelMessages(branch, { vision: model.profile.vision, unverified }),
      });
      if (model.reasoningDropped) await this.#notice(conversationId, REASONING_DROPPED, 'info');
      if (!result) {
        await this.#notice(conversationId, 'Nothing to compact yet: the conversation is still short.', 'info');
        return;
      }
      this.emit(conversationId, {
        type: 'compacted',
        tokensBefore: result.tokensBefore,
        tokensAfter: result.tokensAfter,
      });
      for (const n of result.notices)
        this.emit(conversationId, { type: 'message_end', entry: { kind: 'notice', ...n } });
    } catch (error) {
      const message = error instanceof ModelUnavailable ? error.message : String((error as Error)?.message ?? error);
      await this.#notice(conversationId, message, 'error');
    }
  }

  async #setMode(conversationId: string, mode: Conversation['mode']): Promise<void> {
    const conversation = await getConversation(conversationId);
    if (!conversation || conversation.mode === mode) return;
    const updated = await updateConversation(conversationId, { mode });
    if (this.#modes.has(conversationId)) this.#modes.set(conversationId, mode);
    await appendEntry(conversationId, { type: 'mode_change', mode });
    if (updated) this.emit(conversationId, { type: 'conversation', conversation: updated });
  }

  async #setModel(conversationId: string, pair: LivePair): Promise<void> {
    if (!(await getConversation(conversationId))) return;
    await this.#writeLive(conversationId, pair);
    await settingsStorage.set(s => ({ ...s, defaultModel: pair.model, reasoning: pair.reasoning }));
  }

  async #writeLive(conversationId: string, pair: LivePair): Promise<void> {
    const pairOf = (p: LivePair): LivePair => ({
      model: { providerId: p.model.providerId, model: p.model.model },
      reasoning: p.reasoning,
    });
    const next = pairOf(pair);
    const stored = await getLive(conversationId);
    if (stored && JSON.stringify(pairOf(stored)) === JSON.stringify(next)) return;
    await setLive(conversationId, next);
    this.emit(conversationId, { type: 'live', pair: next });
  }

  async #shareTab(
    connection: PanelConnection,
    conversationId: string,
    tabId: number,
    origin: 'user',
  ): Promise<boolean> {
    let result = await this.scope.add(conversationId, tabId, origin);
    if (!result.ok && result.reason === 'owned') {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      const answer = await this.broker.open<string>(
        conversationId,
        'confirm',
        { question: 'move-tab', title: tab?.title ?? '' },
        new AbortController().signal,
        { tabId },
      );
      if (answer !== 'yes') return false;
      if (result.owner && this.#runs.has(result.owner)) {
        this.journal.direct(conversationId, connection.sink, { type: 'error', message: 'scope.ownerRunning' });
        return false;
      }
      result = await this.scope.add(conversationId, tabId, origin, { move: true });
    }
    if (!result.ok) {
      this.journal.direct(conversationId, connection.sink, {
        type: 'error',
        message: result.reason === 'blocked' ? 'scope.blocked' : 'scope.gone',
      });
      return false;
    }
    return true;
  }

  async #setStatus(record: RunRecord, status: RunStatus, reason?: string): Promise<void> {
    record.status = status;
    record.reason = reason;
    await putRun(record);
    const conversation = await updateConversation(record.conversationId, { status });
    this.emit(record.conversationId, { type: 'run_status', status, reason, startedAt: record.startedAt });
    await this.scope.status(record.conversationId, status, conversation?.title ?? '');
    void this.border.status(record.conversationId, status).catch(() => undefined);
  }

  async #continue(conversationId: string, from: RunStatus, note: string): Promise<void> {
    if (this.#runs.has(conversationId)) return;
    const previous = await getRun(conversationId);
    if (previous?.status !== from) return;
    await this.#start(conversationId, { note, restore: previous });
  }

  async #start(conversationId: string, options: { note?: string; restore?: RunRecord } = {}): Promise<void> {
    if (options.note) await new RunWriter(conversationId, 'note').appNote(options.note);
    this.#launch(conversationId, options.restore);
  }

  #launch(conversationId: string, restore?: RunRecord, pair?: LivePair): void {
    if (this.#runs.has(conversationId)) return;
    const starting = pair ? Promise.resolve(pair) : livePair(conversationId);
    starting.catch(() => undefined);
    const controller = new AbortController();
    const runId = newId();
    let loopRef: AgentLoop | undefined;
    const done = (async () => {
      const conversation = await getConversation(conversationId);
      if (!conversation) {
        if (this.#runs.get(conversationId)?.runId === runId) this.#runs.delete(conversationId);
        return;
      }
      const now = new Date().toISOString();
      const record: RunRecord = {
        conversationId,
        runId,
        leafEntryId: conversation.leafId,
        status: 'running',
        steering: [],
        turns: 0,
        usage: ZERO_USAGE,
        debt: restore?.debt ?? [],
        guards: restore?.guards ?? EMPTY_GUARDS,
        tabs: conversation.tabs,
        startedAt: now,
        updatedAt: now,
      };
      this.#records.set(conversationId, record);
      this.#emailTries.delete(conversationId);
      let end: LoopEnd | undefined;
      try {
        await this.#setStatus(record, 'running');
        const model = await resolveModel(await starting);
        await Promise.race([
          syncAbout(async () => model.chat),
          new Promise(resolve => setTimeout(resolve, 30_000)),
        ]).catch(error => console.error('[about] not read', error));
        const settings = (await settingsStorage.get()) ?? DEFAULT_SETTINGS;
        this.#modes.set(conversationId, conversation.mode);
        const session = await this.#openSession(conversationId);
        record.tabs = session.tabIds();
        const tools = toolsForRun({ vision: model.profile.vision });
        const loop = new AgentLoop({
          conversationId,
          runId,
          startedAt: record.startedAt,
          model,
          system: agentSystemPrompt({
            responseLanguage: settings.responseLanguage,
            tools: tools.map(t => t.name),
            customInstructions: settings.customInstructions,
            ...(await (async () => {
              const profile = await profileStorage.get();
              const country = countryCode(profile.current_country?.value);
              const sites = country ? (await sitesStorage.get())[country] : undefined;
              return {
                ...(country && sites?.length ? { knownSites: { country, lines: siteLines(sites, country) } } : {}),
                wallet: walletLines(await walletStorage.get()),
                profileKeys: Object.keys(profile),
                aboutUser: {
                  nativeCountry: profile.native_country?.value,
                  currentCountry: profile.current_country?.value,
                  about: profile.about_me?.value,
                },
              };
            })()),
          }),
          tools,
          mode: () => this.#modes.get(conversationId) ?? conversation.mode,
          layer: layerPort(session, this.border, this.#vault(conversationId)),
          host: this.#host(conversationId, session),
          signal: controller.signal,
          emit: event => this.emit(conversationId, event),
          turnCap: settings.turnCap,
          thumbnail,
          agentTool: (call, signal) => this.#agentTool(conversationId, call, signal),
          requireEvidence: true,
          restore: restore ? { debt: restore.debt as DebtEntry[], guards: restore.guards } : undefined,
          takeNotes: () => this.#notes.get(conversationId)?.splice(0) ?? [],
          takeSteering: () => {
            const queue = this.#queues.get(conversationId)?.splice(0) ?? [];
            if (queue.length) this.#emitQueue(conversationId);
            return queue.map(q => q.text);
          },
        });
        const active = this.#runs.get(conversationId);
        if (active?.runId === runId) active.loop = loop;
        loopRef = loop;
        loop.hasSteering = () => (this.#queues.get(conversationId)?.length ?? 0) > 0;
        end = await loop.run();
        record.turns += end.turns;
        record.usage = addUsage(record.usage, end.usage);
        record.outcome = end.outcome;
        record.debt = loop.debt;
        record.guards = loop.guards.state;
        if (end.outcome === 'success') {
          if (end.evidence) await this.#rememberSite(conversationId, runId, end.evidence, conversation.title);
          await this.#finishPlan(conversationId, runId, end.summary);
        }
        if (end.status === 'failed' && end.reason) await this.#notice(conversationId, end.reason, 'error');
        if (end.status === 'stopped') {
          await this.#notice(conversationId, STOPPED_BY_USER, 'info');
          await new RunWriter(conversationId, runId).appNote(STOPPED_NOTE);
        }
        await this.#setStatus(record, end.status, end.reason);
        await this.#saveCard(conversationId, end.status);
        if (end.status !== 'stopped' && !(await this.#inView(conversationId))) {
          await notifyFinished(conversationId, end.outcome === 'success', (await this.scope.tabsOf(conversationId))[0]);
        }
      } catch (error) {
        const message = error instanceof ModelUnavailable ? error.message : `The run failed: ${String(error)}`;
        await this.#notice(conversationId, message, 'error');
        record.outcome = 'failed';
        await this.#setStatus(record, 'failed', message);
      } finally {
        await this.#showChat(conversationId).catch(() => undefined);
        this.broker.withdrawAll(conversationId);
        await this.#closeSession(conversationId).catch(error => console.error('[runs] session not closed', error));
        if (this.#runs.get(conversationId)?.runId === runId) this.#runs.delete(conversationId);
        this.#records.delete(conversationId);
        if (!controller.signal.aborted) await this.#sendQueued(conversationId);
        if (loopRef?.compactionPending && !this.#runs.has(conversationId)) await this.#compact(conversationId);
      }
    })();
    this.#runs.set(conversationId, { runId, controller, done });
    void this.#watchdog();
    void done.catch(error => console.error('[runs] run ended with an error', error)).then(() => this.#watchdog());
  }

  async #sendQueued(conversationId: string): Promise<void> {
    if (this.#runs.has(conversationId) || !(await getConversation(conversationId))) return;
    const left = this.#queues.get(conversationId)?.splice(0) ?? [];
    if (!left.length) return;
    this.#emitQueue(conversationId);
    for (const item of left) {
      const entry = await appendEntry(conversationId, {
        type: 'message',
        message: { role: 'user', parts: [{ type: 'text', text: item.text }] },
      });
      this.emit(conversationId, {
        type: 'message_end',
        entry: { kind: 'user', id: entry.id, text: item.text, at: entry.at },
      });
    }
    this.#launch(conversationId);
  }

  async #notice(conversationId: string, text: string, tone: 'info' | 'warn' | 'error'): Promise<void> {
    const entry = await appendEntry(conversationId, { type: 'ui', kind: 'notice', data: { text, tone } });
    this.emit(conversationId, {
      type: 'message_end',
      entry: { kind: 'notice', id: entry.id, text, tone, at: entry.at },
    });
  }
}

export function isUnfinished(status: RunStatus): boolean {
  return UNFINISHED.has(status);
}

async function openStartPage(tabId: number, url: string): Promise<void> {
  await new Promise<void>(resolve => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    const listener = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === 'complete') done();
    };
    const timer = setTimeout(done, 15_000);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.update(tabId, { url }).catch(done);
  });
}

async function settledUrl(tabId: number, waitMs = 10_000): Promise<string> {
  const until = Date.now() + waitMs;
  for (;;) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return '';
    const url = tab.url || tab.pendingUrl || '';
    if (url && url !== 'about:blank' && tab.status === 'complete') return url;
    if (Date.now() >= until) return url === 'about:blank' ? '' : url;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
}
