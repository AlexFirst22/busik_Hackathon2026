// The RunManager: one run per active conversation, the panel commands, run records and statuses. The worker owns the
// run; panels are views that can close and reopen.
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
  /** Set once the loop exists: `/compact` asks it for compaction at the next turn boundary. */
  loop?: AgentLoop;
}

export class RunManager {
  readonly journal = new Journal();
  readonly permissions = new Permissions();
  readonly broker: PromptBroker;
  #runs = new Map<string, ActiveRun>();
  #sessions = new Map<string, Session>();
  /** The mode of a conversation with a run, read by the page header each turn (the user may change it). */
  #modes = new Map<string, Conversation['mode']>();
  #records = new Map<string, RunRecord>();
  /** Each conversation's plan of its latest run (`plan_steps`), to update in place and finish when the run succeeds. */
  #plans = new Map<string, PlanData>();
  /** How many times Gmail was searched for a code in each conversation's current run (two at most). */
  #emailTries = new Map<string, number>();
  /** Notes for each conversation's agent, delivered at its next turn. */
  #notes = new Map<string, string[]>();
  /** The files each conversation already received, by address: the same file is not saved twice. */
  #files = new Map<string, Set<string>>();
  /** Tabs whose file was caught, and when: such a tab is a file, whatever its page says. */
  #caughtTabs = new Map<number, number>();
  /** Tabs a site opened during a task, watched for a file from the moment they were created. */
  #armed = new Map<number, Armed>();
  /** Downloads this extension started itself: not taken for the site's. */
  #ownDownloads = new Set<number>();
  /** Each conversation's passwords and codes from its forms, in memory only (src/extension/secrets.ts). */
  #secrets = new Map<string, SecretVault>();

  #vault(conversationId: string): SecretVault {
    let vault = this.#secrets.get(conversationId);
    if (!vault) this.#secrets.set(conversationId, (vault = new SecretVault()));
    return vault;
  }
  readonly scope: TabScope;
  /** The glow on the pages a working run acts on. */
  readonly border: PageBorder;
  /** Messages typed while the agent works: one queue per conversation, in the worker. */
  #queues = new Map<string, QueuedMessage[]>();
  /** The open panels, for what goes to one tab's panel only (a selection). */
  readonly connections = new Set<PanelConnection>();
  /** Selections for a tab whose panel is not open yet, delivered when it subscribes. */
  #selections = new Map<number, Array<{ text: string; url: string; title: string }>>();
  /**
   * Queued messages of runs restored after a restart: they go back to the composer. The stored record keeps them too
   * until a panel has them, so a second restart before that does not lose them.
   */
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
    // A worker that stopped during a run leaves its pages with a border, and the extension id they check is still
    // there: no run works at worker start, so every scoped tab loses it.
    void this.border.start().catch(() => undefined);
    this.broker = new PromptBroker({
      emit: (conversationId, body) => this.emit(conversationId, body),
      waiting: (conversationId, open) => void this.#waiting(conversationId, open.length > 0),
      conversationOf: tabId => this.#conversationOfSessionTab(tabId),
      tabUrl: async tabId => (await chrome.tabs.get(tabId).catch(() => null))?.url ?? '',
      remember: site => this.permissions.allow(site),
    });
    // The layer's prompts for tabs a conversation's session holds come to the broker.
    addPromptRoute({ owns: tabId => this.#conversationOfSessionTab(tabId) !== null, prompt: this.broker.userPrompt() });
    // Cancel on Chrome's debugger bar is Stop.
    chrome.debugger.onDetach.addListener((source, reason) => {
      if (reason !== 'canceled_by_user' || source.tabId === undefined) return;
      const conversationId = this.#conversationOfSessionTab(source.tabId);
      if (conversationId) this.#stop(conversationId);
    });
    // A site the user blocks is refused in every open session at once.
    this.permissions.onBlockedChange(() => {
      for (const session of this.#sessions.values()) {
        void session.setUrlPolicy({ allow: [], deny: [], blocked: this.permissions.blockedSites() });
      }
    });
  }

  /** The scope changed: the panels get the new list, and a session in a run gains or loses the tab. */
  async #scopeChanged(conversationId: string, added: number[], removed: number[]): Promise<void> {
    void this.border.tabsChanged(added, removed).catch(() => undefined);
    const session = this.#sessions.get(conversationId);
    if (session) {
      for (const tabId of added) if (!session.hasTab(tabId)) await session.share(tabId).catch(() => undefined);
      for (const tabId of removed) if (session.hasTab(tabId)) await session.unshareTab(tabId).catch(() => undefined);
    }
    this.emit(conversationId, { type: 'tabs', tabs: await this.scope.scopeTabs(conversationId) });
    // A tab that joined, by @ or by a drag, brings its open panel along: the panel shows the tab's conversation,
    // whichever it showed before.
    for (const connection of this.connections) {
      if (connection.tabId !== null && added.includes(connection.tabId) && connection.conversationId !== conversationId)
        await this.#subscribe(connection, connection.tabId, conversationId);
    }
  }

  /** A panel of the conversation is open and the user is on one of its tabs. */
  async #inView(conversationId: string): Promise<boolean> {
    return this.journal.hasSubscribers(conversationId) && (await this.scope.watching(conversationId));
  }

  #queueWrites: Promise<void> = Promise.resolve();

  #emitQueue(conversationId: string, returned?: QueuedMessage[]): void {
    // The queue is kept in the run record too, so a worker restart hands it back to the composer.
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

  /**
   * Stop: the run aborts; queued messages go back to the composer rather than being sent. It is also how the user takes
   * the page back: there is no Take over, and a message afterwards carries the task on.
   */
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

  /** A card opened or closed: the run waits for the user while one is open. */
  async #waiting(conversationId: string, open: boolean): Promise<void> {
    const record = this.#records.get(conversationId);
    if (!record || !this.#runs.has(conversationId)) return;
    // The card a run waits on is kept in its record, so a restart knows what to open again. The hand-over's own record,
    // with the call's partial result, is written by the loop.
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
      // Out of view, the user hears about it.
      const prompt = this.broker.promptsOf(conversationId).at(-1);
      if (open && prompt && !(await this.#inView(conversationId))) {
        await notifyNeeds(prompt, (await this.scope.tabsOf(conversationId))[0]);
      }
    }
  }

  /** The loop's hand-over, as a card. A page prompt must be answered before Done is taken. */
  #host(conversationId: string, session: Session): HostPort {
    return {
      handover: async (request, signal) => {
        const details: UserStepDetails = request.details;
        // While the user holds the tab, a file chooser they open is Chrome's own dialog.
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

  /** The conversation's layer session for a run, holding the tabs bound to it. */
  async #openSession(conversationId: string): Promise<Session> {
    const controller = await controllerReady;
    await this.permissions.ready();
    const session = createAgentSession(controller, {
      decideWrite: question => this.permissions.decide(this.#modes.get(conversationId) ?? 'ask', question),
      urlPolicy: { allow: [], deny: [], blocked: this.permissions.blockedSites() },
      // The chat's panel belongs to its tab, so the agent never brings another tab forward: its other tabs work in
      // the background, and the user keeps the chat in view.
      reveal: async () => false,
      // The files the conversation's tabs receive, with their bytes: a file a server gives once is kept as it came.
      onFile: file => void this.#caught(conversationId, file).catch(error => console.error('[files] not kept', error)),
      onTabJoined: (tabId, how) => {
        if (how === 'shared') return;
        void (async () => {
          await this.scope.add(conversationId, tabId, 'agent');
          // Chrome brings a page-opened tab forward, which would hide the chat: the chat's tab goes back on top, and
          // the page moves into it.
          if (how === 'page-opened') {
            await this.#showChat(conversationId);
            await this.#intoChatTab(conversationId, tabId);
          }
        })();
      },
    });
    this.#sessions.set(conversationId, session);
    for (const tabId of await this.scope.tabsOf(conversationId)) {
      // A tab on a blocked site stays out; the run says so through the layer's refusals.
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

  /**
   * Worker start: every run that has not finished is restored by the restore table. The worker calls no model and runs
   * no tool on its own; a card that was open opens again with a new ID, and the run continues only when the user
   * answers it, or presses Resume.
   */
  async restore(): Promise<void> {
    for (const run of await listRuns()) {
      if (this.#runs.has(run.conversationId)) continue;
      if (!(UNFINISHED.has(run.status) || takenOver(run))) {
        // Restored before, and its queued messages have not reached a panel yet.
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
      // One note per restart, not one per wake-up of the worker: an interrupted run can wait a long time.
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
      // A panel that subscribed before the restore got the stored status; it gets the restored one, and the queued
      // messages, now.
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

  /** One alarm, while any run is unfinished, wakes the worker so an interrupted run is found. */
  async #watchdog(): Promise<void> {
    if (!globalThis.chrome?.alarms) return;
    const unfinished = this.#runs.size > 0 || (await listRuns()).some(r => UNFINISHED.has(r.status));
    if (unfinished) await chrome.alarms.create('nb-watchdog', { periodInMinutes: 0.5 });
    else await chrome.alarms.clear('nb-watchdog');
  }

  /** A card that was open when the worker stopped opens again; its answer continues the run. */
  async #reopen(
    conversationId: string,
    record: RunRecord,
    prompt: NonNullable<RunRecord['pendingPrompt']> & { toolCallId?: string },
  ): Promise<void> {
    const writer = new RunWriter(conversationId, record.runId);
    const request = (prompt.request ?? {}) as Record<string, unknown>;
    const tabId = request.tabId as number | undefined;
    const toolCallId = prompt.toolCallId!;
    // The result answers the call that met the step, under that call's own tool name.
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
      // The call that met the step is answered by the hand-over and never sent again: its partial result, the
      // outcome, and on Done a fresh observation.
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
        // The panel asks first when its own conversation works; a panel that shows another one, opened from Recent
        // tasks, cannot know, so the worker refuses while the tab's conversation works in it.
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
        // A mode chosen in the composer is the default for new conversations too.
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
        // A conversation with tabs of its own is shown there: the panel brings its first tab to the front, and a panel
        // on that tab that shows another conversation goes back to it. This panel stays as it is.
        const own = await this.scope.tabsOf(command.conversationId);
        if (own.length && !own.includes(command.tabId)) {
          for (const other of [...this.connections]) {
            if (other.tabId === own[0] && other.conversationId !== command.conversationId)
              await this.#subscribe(other, own[0], command.conversationId);
          }
          return;
        }
        // Otherwise Recent tasks shows the conversation in this panel and leaves the tab, its group and its panel as
        // they are. The panel keeps Recent tasks closed while the tab's own conversation works; this is the worker's
        // side of that rule.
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

  /**
   * A conversation opened from Recent tasks is only shown until the user takes it up in this panel: then the tab moves
   * to it from the conversation it belonged to, keeping its panel, and the run has this tab. The tab stays where it is
   * while that conversation works in it, or when it is on a blocked site. Returns whether the command may go on.
   */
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
      // A tab on a blocked site stays out, and the run does not start without it.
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
    // A later subscribe of the same panel, made while this one waited, has the last word.
    if (connection.conversationId !== conversationId) return;
    // Another subscribe to the same conversation may have finished meanwhile; its subscription goes.
    // (Read through a second reference: the compiler keeps the `undefined` it saw before the await.)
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

  /**
   * The queued messages of a restored run go back to one panel's composer, and then out of the stored record, so a
   * later restart does not hand them back again.
   */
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

  /** What the task came to, in a line, kept on the conversation for Recent tasks. */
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

  /**
   * Settings → Data → Delete everything: every conversation as above, then the stores, the shortcuts, the profile,
   * and the settings, models, keys and site rules. The layer's own state is not the user's data and stays.
   */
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
    ]);
  }

  /**
   * Deletes a conversation: its run stops and its tabs are unbound. Its panels go back to an empty chat, and a panel
   * that only showed it, opened from Recent tasks, goes back to its tab's own conversation.
   */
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
    // A shortcut's start page is a web address on a site the user has not blocked.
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
      // The live pair is written before the conversation's state is published.
      if (command.model) await setLive(conversation.id, { model: command.model, reasoning: command.reasoning });
      await this.#subscribe(connection, command.tabId, conversation.id);
      await this.scope.add(conversation.id, command.tabId, 'start', { move: true });
    }
    const conversationId = conversation.id;
    // Every send writes the live pair it carries; a run started now uses it, a run going on keeps its own (5.2).
    if (command.model) await this.#writeLive(conversationId, { model: command.model, reasoning: command.reasoning });
    // Tabs picked with @ before the first message join now.
    for (const c of command.context) {
      if (c.kind === 'tab' && c.tabId !== command.tabId)
        await this.#shareTab(connection, conversationId, c.tabId, 'user');
    }
    if (this.#runs.has(conversationId)) {
      // A message sent while the agent works joins the queue.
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
    // Quotes from "Ask Migra Perun about this" go with the message, as page text.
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
    // What happened to the files is said after the message they came with.
    for (const warning of warnings) await this.#notice(conversationId, warning, 'warn');
    if (startUrl) await openStartPage(command.tabId, startUrl);
    // The run takes the pair this message carried, whatever was chosen since.
    this.#launch(
      conversationId,
      undefined,
      command.model ? { model: command.model, reasoning: command.reasoning } : undefined,
    );
  }

  /**
   * The files sent with a message. The panel wrote each one to the blob store; here each is checked again (it exists,
   * belongs to no other conversation, is an image or a text file, 25 MB at most, 100 MB at most for the conversation)
   * and moved to the conversation. A refused file gets a notice and is left out.
   */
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

  /**
   * Edit, Restart from here and Retry: a new branch from a user message, run with the conversation's mode and model.
   * The old branch stays in the tree.
   */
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
      // The edited message keeps its files; they are added again at the start of the run.
      const files = entry.message.parts.flatMap(p => (p.type === 'attachment' ? [{ ...p, inlined: false }] : []));
      await appendEntry(conversationId, {
        type: 'message',
        message: { role: 'user', parts: [{ type: 'text', text: edited }, ...files] },
      });
    } else {
      // Restart answers the given user message again, dropping what came after it; Retry, the last one.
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

  /** "Ask Migra Perun about this": the selection becomes a quote chip in the tab's panel. */
  addSelection(tabId: number, selection: { text: string; url: string; title: string }): void {
    const open = [...this.connections].filter(c => c.tabId === tabId);
    if (!open.length) {
      this.#selections.set(tabId, [...(this.#selections.get(tabId) ?? []), selection]);
      return;
    }
    for (const c of open) this.journal.direct(c.conversationId, c.sink, { type: 'selection', ...selection });
  }

  /**
   * The agent tools the worker runs: `save_file`. It follows the mode: in Ask mode the Save file card asks; in Auto
   * mode the file is saved. Either way an existing file is never overwritten. Saving needs Chrome's downloads
   * permission, which only a user's click can allow: until it is allowed, the card asks in Auto mode too, and the file
   * is never saved without it.
   */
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
    // The name can differ for other reasons too: the user chose another in Save as…, or Chrome changed it.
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

  /**
   * Brings the conversation's first tab, where its chat panel is, back to the front, when the window shows another of
   * the conversation's tabs. A tab of another conversation, or any other tab the user went to, is left alone.
   */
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

  /**
   * Moves a page a site opened in a new tab into the chat's tab: once the new tab has its address, the chat's tab is
   * navigated there through the session (so its policies apply), the new tab closes, and the session works in the
   * chat's tab again. A page that has no address to open again (not http or https, such as a form's POST result) stays
   * in its own tab, in the background.
   */
  async #intoChatTab(conversationId: string, tabId: number): Promise<void> {
    const session = this.#sessions.get(conversationId);
    const home = (await this.scope.tabsOf(conversationId))[0];
    if (!session || home === undefined || home === tabId) return;
    const url = await settledUrl(tabId);
    const armed = this.#armed.get(tabId);
    this.#armed.delete(tabId);
    if (!url || !/^https?:\/\//i.test(url)) return void (await armed?.stop());
    // A file is saved and shown in the chat, not opened in the chat's tab over the site's page. Its bytes were caught
    // as the tab received them (a PDF in a frame of a report page too): the tab only has to close.
    await new Promise(resolve => setTimeout(resolve, 800));
    if (this.#caughtTabs.has(tabId)) {
      this.#caughtTabs.delete(tabId);
      await armed?.stop();
      await session.call('tabs', { action: 'close', tabId }).catch(() => undefined);
      await session.call('tabs', { action: 'select', tabId: home }).catch(() => undefined);
      return;
    }
    // Not caught: a frame that is a file is fetched again by its own address (not the report page's), which a
    // session link allows; a one-time link does not, and that is said.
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

  /** Whether Chrome lets this extension save files: the optional `downloads` permission. */
  async #canDownload(): Promise<boolean> {
    return (
      !!globalThis.chrome?.downloads &&
      (await chrome.permissions.contains({ permissions: ['downloads'] }).catch(() => false))
    );
  }

  /**
   * A file the site gave in a tab of its own: saved through Chrome's downloads (with the user's sign-in), its tab closed,
   * shown in the chat, and a note for the agent. The same file twice in a run is not saved again. Without the
   * permission to save files, the tab stays open in the background and the agent is told so.
   */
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

  /**
   * A file a tab received, caught by the layer with its bytes: saved in Downloads under its name and shown in the chat,
   * once per file. An attachment the browser downloads itself is shown when its download completes (siteDownload).
   */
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

  /** A saved file in the chat, with Open and Show in folder, and the agent's note. */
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

  /**
   * A download the site started itself, in any tab, while exactly one task runs: it belongs to that task. Once it
   * completes it is shown in the chat and the agent is told, so it does not click again.
   */
  async #siteDownload(item: chrome.downloads.DownloadItem): Promise<void> {
    if (item.byExtensionId === chrome.runtime.id || this.#ownDownloads.has(item.id)) return;
    const running = [...this.#runs.keys()];
    if (running.length !== 1) return;
    const [conversationId] = running;
    const seen = this.#files.get(conversationId) ?? new Set<string>();
    this.#files.set(conversationId, seen);
    const key = fileKey(item.finalUrl || item.url);
    if (seen.has(key)) return;
    seen.add(key);
    const end = await follow(item.id);
    if (end.state === 'complete') await this.#showFile(conversationId, item.id);
    else seen.delete(key);
  }

  /**
   * A tab a page opens during a task is watched for a file from the moment it is created, before its first request:
   * the file is then kept as the server sent it, even when the server gives it only once.
   */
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

  /** Listens for the site's own downloads, once Chrome lets the extension see them. */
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

  /** `add_event`: a date on the user's deadline radar, kept on this computer. */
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

  /** Keeps the page where a run reached its goal, with the plan's goal and steps, under its country. */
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

  /** Writes a plan entry and shows it; a plan of the same run replaces the earlier one in place. */
  async #writePlan(conversationId: string, plan: PlanData): Promise<void> {
    this.#plans.set(conversationId, plan);
    const entry = await appendEntry(conversationId, { type: 'ui', kind: 'plan', data: plan });
    this.emit(conversationId, { type: 'message_end', entry: planDisplay(plan, entry.at) });
  }

  /** `plan_steps`: the stages of the user's goal, shown in the panel. */
  async #planSteps(conversationId: string, call: ToolCallRequest): Promise<{ text: string; isError: boolean }> {
    const check = checkPlan((call.input ?? {}) as Record<string, unknown>);
    if (!check.ok) return { text: `error INVALID_ARGUMENT (plan not shown)\n${check.reason}`, isError: true };
    const runId = this.#runs.get(conversationId)?.runId ?? 'run';
    await this.#writePlan(conversationId, { planId: `plan-${runId}`, goal: check.goal, steps: check.steps });
    return { text: planLine(check.steps), isError: false };
  }

  /** The run finished well: every step of its plan is ticked, and the plan says the task is done. */
  async #finishPlan(conversationId: string, runId: string, summary?: string): Promise<void> {
    const plan = this.#plans.get(conversationId);
    if (!plan || plan.planId !== `plan-${runId}` || plan.finished) return;
    await this.#writePlan(conversationId, finishPlan(plan, summary)).catch(error =>
      console.error('[plan] finish failed', error),
    );
  }

  /**
   * `request_fields`: a form under a plan step. Values from the local profile are offered; the answers are kept only
   * when the user chose "save" on the form.
   */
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
        // Secrets are never offered from the profile: it holds none. A saved value comes first; else what the agent
        // knows from the user's own words.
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
      // A password keeps its spaces; other answers are trimmed.
      value:
        typeof answer.values?.[f.key] === 'string'
          ? (SECRET_TYPES.includes(f.type) ? String(answer.values[f.key]) : String(answer.values[f.key]).trim()).slice(
              0,
              f.type === 'textarea' ? 5000 : 1000,
            )
          : '',
    }));
    // Passwords and codes go to the vault, never to the model or the profile.
    const vault = this.#vault(conversationId);
    for (const v of values) if (v.secret && v.value) vault.put(v.key, v.value, v.kind === 'code' ? 'code' : 'password');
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

  /**
   * `email_code`: the code a site sent by e-mail, read from the user's Gmail in a tab of the conversation's session.
   * The Gmail tab is shown while it searches, then closed, and the tab the agent worked in is shown again. The code
   * goes to the vault for the site of that tab; the model gets its placeholder and nothing from the mailbox.
   */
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
    // Twice per task at most: after that the user types the code.
    const tries = this.#emailTries.get(conversationId) ?? 0;
    if (tries >= 2) {
      return {
        text: `error LIMIT\nemail_code · Gmail was searched twice in this task already. ${byPhone}`,
        isError: true,
      };
    }
    // Where the page says the code went: a code sent by SMS is not in the mailbox.
    const page =
      back == null ? null : await layer('read', { tabId: back, format: 'text', maxChars: 20_000 }).catch(() => null);
    if (page?.ok && codeChannel(page.text) === 'sms') {
      return {
        text: `error WRONG_CHANNEL\nemail_code · not searched: the page says the code was sent by SMS to the user's phone, not by e-mail. ${byPhone}`,
        isError: true,
      };
    }
    // The user says whether to look in their mailbox: every time, in every mode.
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
    // Mail from a little before the request on: an older code is from an earlier attempt.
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
    // A signed-out Gmail stays open for the user to sign in; otherwise the tab closes and the work tab comes back.
    const leave = outcome.ok || outcome.reason !== 'signed-out';
    if (leave) await layer('tabs', { action: 'close', tabId: gmailTab }).catch(() => undefined);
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
      'signed-out': `The user is not signed in to Gmail; its sign-in page is open in tab ${gmailTab}. Ask the user with ask_user, kind "takeover", to sign in to Gmail there and press Done, then call email_code again.`,
      'not-found': `No message with a code from ${from} or naming it came since the code was asked for. If the page offers "send again", press it and call email_code once more; otherwise ${byPhone}`,
      cancelled: 'The run was stopped.',
      failed: `Reading Gmail failed: ${'detail' in outcome ? (outcome.detail ?? '') : ''}`,
    };
    return { text: `error CODE_NOT_FOUND\nemail_code · ${why[outcome.reason]}`, isError: true };
  }

  /**
   * "Screenshot of this tab": taken through the layer's `screenshot`, so its masking applies, in a session of its own
   * that ends with the capture. It becomes an image attachment for the next message. A tab a working run holds is not
   * captured.
   */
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

  /**
   * `/compact`: during a run, compaction at the next turn boundary; otherwise now, with the conversation's model and
   * the settings a run would use.
   */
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

  /**
   * A model or effort chosen in a picker: the conversation's live pair, and the settings, so the latest choice is the
   * default for new conversations. A run going on keeps its own; the next run takes it.
   */
  async #setModel(conversationId: string, pair: LivePair): Promise<void> {
    if (!(await getConversation(conversationId))) return;
    await this.#writeLive(conversationId, pair);
    await settingsStorage.set(s => ({ ...s, defaultModel: pair.model, reasoning: pair.reasoning }));
  }

  /** Writes a live pair to `storage.session` and tells the conversation's panels. */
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

  /**
   * Shares a tab the user chose (@, Continue here) with a conversation. A tab another conversation holds is moved only
   * after the user agrees; a tab on a blocked site stays out, and the panel says why.
   */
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

  /** Continue and Resume: a new run on the same context, opened by a note. */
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

  /**
   * Starts a run. Its model and effort are the pair given (the message's), or the live pair read now, before anything
   * awaits, so a choice made while the run starts applies to the next run.
   */
  #launch(conversationId: string, restore?: RunRecord, pair?: LivePair): void {
    const starting = pair ? Promise.resolve(pair) : livePair(conversationId);
    starting.catch(() => undefined);
    const controller = new AbortController();
    const runId = newId();
    let loopRef: AgentLoop | undefined;
    const done = (async () => {
      const conversation = (await getConversation(conversationId))!;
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
      await this.#setStatus(record, 'running');
      let end: LoopEnd | undefined;
      try {
        const model = await resolveModel(await starting);
        // About me is read into the profile's fields before the task starts, if it changed (at most 30 s).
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
          // A success the loop checked against the page: the page is kept as a site that worked.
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
        // A run ends with the chat's tab in front, if the user is on one of the conversation's tabs.
        await this.#showChat(conversationId).catch(() => undefined);
        this.#runs.delete(conversationId);
        this.#records.delete(conversationId);
        this.broker.withdrawAll(conversationId);
        // When a run ends the debugger is detached; the next run attaches again and starts fresh.
        await this.#closeSession(conversationId);
        // A message queued as the run was ending is sent now, as the next message. Stop gave the queue back already.
        if (!controller.signal.aborted) await this.#sendQueued(conversationId);
        // `/compact` that reached the run after its last turn is done now.
        if (loopRef?.compactionPending && !this.#runs.has(conversationId)) await this.#compact(conversationId);
      }
    })();
    this.#runs.set(conversationId, { runId, controller, done });
    void this.#watchdog();
    void done.then(() => this.#watchdog());
  }

  async #sendQueued(conversationId: string): Promise<void> {
    const left = this.#queues.get(conversationId)?.splice(0) ?? [];
    if (!left.length || this.#runs.has(conversationId) || !(await getConversation(conversationId))) return;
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

/** Opens a shortcut's start page in the tab and waits for it to load, at most 15 seconds. */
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

/**
 * The address a newly opened tab settles on: a page opened with window.open starts at about:blank and gets its address
 * a moment later. Empty when it has none within the wait, or the tab is gone.
 */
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
