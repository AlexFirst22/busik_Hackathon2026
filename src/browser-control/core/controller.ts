import { isLayerError, LayerError } from '../protocol/errors';
import type { ErrorCode, ProtocolError } from '../protocol/errors';
import { isReadOnly, listTools, toolSpec } from '../protocol/catalogue';
import type { Capability, ToolSpec } from '../protocol/catalogue';
import type { Observe, Target } from '../protocol/schemas';
import { resolveTarget } from './interaction/resolve';
import { waitForActionable } from './interaction/actionability';
import type { ActionReceipt, PageState, PendingModal, Result } from '../protocol/results';
import { TabLocks } from './lock';
import type { Attacher, EpochStore, TabAttachment, TabHost, UserPrompt, WriteDecision, WriteQuestion } from './ports';
import type { ConfirmPolicy } from './interaction/gate';
import { KnownSet, RefRegistry, reserveEpoch } from './refs';
import type { Epoch } from './refs';
import type { CaptureState } from './perception/capture';
import type { Observation } from './perception/observe';
import { NavigationGuard } from './navigation-guard';
import type { CaughtFile } from './files';
import { ProbeClient } from './probe-client';
import { combinePolicies, EMPTY_POLICY, hasLists, isBlockedSite, normalizePolicy } from './url-policy';
import type { UrlPolicy } from './url-policy';
import { defuseQuotes, dialogDetail, errorLine, newNonce, pendingLines, quote, receiptLines, untrusted } from './text';
import type { ContentSource, DefuseOptions } from './text';
import { siteOf } from './site';
import { TOOL_HANDLERS } from './tools';
import { maskSecrets, redactArgs } from './redact';
import { MASK } from './perception/masking';

export interface ControllerHost {
  attacher: Attacher;
  tabs: TabHost;
  epochStore: EpochStore;
  prompt?: UserPrompt;
}

export interface SessionConfig {
  capabilities?: Capability[];
  observeDefault?: Observe;
  budget?: number;
  urlPolicy?: UrlPolicy;
  confirm?: ConfirmPolicy;
  confirmTimeoutMs?: number;
  askTimeoutMs?: number;
  boundary?: DefuseOptions;
  handover?: boolean;
  decideWrite?: (question: WriteQuestion) => WriteDecision | Promise<WriteDecision>;
  reveal?: (tabId: number | null) => boolean | Promise<boolean>;
  onTabJoined?: (tabId: number, how: 'shared' | 'opened' | 'page-opened') => void;
  uploadSources?: Array<'paths' | 'attachments'>;
  onFile?: (file: CaughtFile) => void;
}

export interface AuditEntry {
  at: string;
  sessionId: string;
  tool: string;
  args: unknown;
  ok: boolean;
  error?: ProtocolError;
  receipt?: ActionReceipt;
  tabId?: number;
  ms: number;
}

export interface TabState {
  tabId: number;
  attachment: TabAttachment | null;
  attaching: Promise<TabAttachment> | null;
  capture: CaptureState;
  rev: number;
  actionSeq: number;
  last?: { observation: Observation; actionSeq: number; at: number; loaders: Array<[string, string]> };
  detachedByUser: boolean;
  pending: PendingModal[];
  guard: NavigationGuard | null;
  probe: ProbeClient | null;
  pendingRelease: (() => Promise<string | undefined>) | null;
  released: Promise<string | undefined> | null;
  secrets: Set<string>;
  dialog: {
    sessionId: string | undefined;
    type: string;
    message: string;
    defaultPrompt?: string;
    hasBrowserHandler: boolean;
  } | null;
  fileChooser: { frameId: string; backendNodeId: number; mode: 'selectSingle' | 'selectMultiple' } | null;
  interceptFileChooser: boolean;
}

export interface ToolOutcome<T = unknown> {
  data?: T;
  receipt?: ActionReceipt;
  page?: PageState;
  pageError?: ProtocolError;
  lines?: string[];
  pageText?: string;
  notices?: string[];
}

export interface ToolContext {
  controller: Controller;
  session: Session;
  tabId: number | null;
  tab(): TabState;
  attach(): Promise<TabAttachment>;
  signal?: AbortSignal;
}

export function checkCancelled(ctx: ToolContext): void {
  if (ctx.signal?.aborted) throw new LayerError('CANCELLED', 'The call was cancelled before anything was dispatched.');
}

export interface CallOptions {
  signal?: AbortSignal;
}

export type ToolHandler = (ctx: ToolContext, args: Record<string, unknown>) => Promise<ToolOutcome>;

export class Controller {
  readonly registry: RefRegistry;
  readonly locks = new TabLocks();
  #tabs = new Map<number, TabState>();
  #sessions = new Map<string, Session>();
  #audit = new Set<(entry: AuditEntry) => void>();
  #nextSession = 1;

  private constructor(
    readonly host: ControllerHost,
    readonly epoch: Epoch,
  ) {
    this.registry = new RefRegistry(epoch);
    host.tabs.onRemoved(tabId => this.#tabRemoved(tabId));
    host.tabs.onNavigationTarget(event => void this.#pageOpenedTab(event));
  }

  static async create(host: ControllerHost): Promise<Controller> {
    return new Controller(host, await reserveEpoch(host.epochStore));
  }

  createSession(config: SessionConfig = {}): Session {
    const session = new Session(this, `s${this.#nextSession++}`, config);
    this.#sessions.set(session.id, session);
    return session;
  }

  sessions(): Session[] {
    return [...this.#sessions.values()];
  }

  async closeSession(session: Session): Promise<void> {
    this.#sessions.delete(session.id);
    for (const tabId of session.tabIds()) {
      session.forgetTab(tabId);
      await this.release(tabId);
    }
  }

  onAudit(listener: (entry: AuditEntry) => void): () => void {
    this.#audit.add(listener);
    return () => this.#audit.delete(listener);
  }

  audit(entry: AuditEntry): void {
    const safe = { ...entry, args: redactArgs(entry.tool, entry.args) };
    for (const listener of this.#audit) listener(safe);
  }

  tabState(tabId: number): TabState {
    let state = this.#tabs.get(tabId);
    if (!state) {
      state = {
        tabId,
        attachment: null,
        attaching: null,
        capture: { enabledSessions: new Set() },
        rev: 0,
        actionSeq: 0,
        detachedByUser: false,
        pending: [],
        guard: null,
        probe: null,
        pendingRelease: null,
        released: null,
        secrets: new Set(),
        dialog: null,
        fileChooser: null,
        interceptFileChooser: true,
      };
      this.#tabs.set(tabId, state);
    }
    return state;
  }

  async setFileChooserInterception(tabId: number, enabled: boolean): Promise<void> {
    const state = this.tabState(tabId);
    state.interceptFileChooser = enabled;
    if (!enabled) {
      state.fileChooser = null;
      state.pending = state.pending.filter(m => m.kind !== 'file-chooser');
    }
    const attachment = state.attachment;
    if (attachment && !attachment.detached) {
      await attachment.cdp.send(undefined, 'Page.setInterceptFileChooserDialog', { enabled }).catch(() => undefined);
    }
  }

  async attach(tabId: number): Promise<TabAttachment> {
    if (!this.sessions().some(s => s.hasTab(tabId))) {
      throw new LayerError(
        'TAB_NOT_IN_SESSION',
        `Tab ${tabId} is not shared with any session; it was not attached. It may have been unshared during the call.`,
        { delivered: 'unknown' },
      );
    }
    const state = this.tabState(tabId);
    if (state.attachment && !state.attachment.detached) return state.attachment;
    if (state.detachedByUser) {
      throw new LayerError(
        'DEBUGGER_DETACHED',
        `The user detached the debugger from tab ${tabId}. The tab must be shared again before it can be controlled.`,
      );
    }
    if (!state.attaching) {
      state.attaching = this.host.attacher
        .attach(tabId)
        .then(async attachment => {
          if (this.#tabs.get(tabId) !== state) {
            await attachment.close().catch(() => undefined);
            throw new LayerError('DEBUGGER_DETACHED', `Tab ${tabId} was released while it was being attached.`);
          }
          state.attachment = attachment;
          state.capture = { enabledSessions: new Set() };
          state.probe = new ProbeClient(attachment.cdp);
          attachment.topology.onFrameEvent(event => {
            if (event.type !== 'attached') state.last = undefined;
            if (event.type !== 'attached' && state.fileChooser?.frameId === event.frameId) {
              state.fileChooser = null;
              state.pending = state.pending.filter(m => m.kind !== 'file-chooser');
            }
          });
          attachment.cdp.on('Page.javascriptDialogOpening', (params, sessionId) => {
            const p = params as { type: string; message: string; defaultPrompt?: string; hasBrowserHandler?: boolean };
            state.dialog = {
              sessionId,
              type: p.type,
              message: p.message,
              defaultPrompt: p.defaultPrompt,
              hasBrowserHandler: p.hasBrowserHandler ?? true,
            };
            const detail = dialogDetail(p);
            if (!state.pending.some(m => m.kind === 'dialog')) state.pending.push({ kind: 'dialog', detail });
          });
          attachment.cdp.on('Page.fileChooserOpened', params => {
            const p = params as { frameId: string; backendNodeId?: number; mode: 'selectSingle' | 'selectMultiple' };
            if (p.backendNodeId === undefined) return;
            state.fileChooser = { frameId: p.frameId, backendNodeId: p.backendNodeId, mode: p.mode };
            state.pending = state.pending.filter(m => m.kind !== 'file-chooser');
            state.pending.push({
              kind: 'file-chooser',
              detail: p.mode === 'selectMultiple' ? 'several files may be chosen' : 'one file may be chosen',
            });
          });
          if (state.interceptFileChooser) {
            await attachment.cdp
              .send(undefined, 'Page.setInterceptFileChooserDialog', { enabled: true })
              .catch(() => undefined);
          }
          attachment.cdp.on('Page.javascriptDialogClosed', () => {
            state.dialog = null;
            state.pending = state.pending.filter(m => m.kind !== 'dialog');
            const release = state.pendingRelease;
            state.pendingRelease = null;
            state.released = release ? release().catch(() => undefined) : null;
          });
          attachment.onDetach(info => {
            if (state.attachment !== attachment) return;
            state.guard?.dispose();
            state.guard = null;
            state.probe = null;
            state.attachment = null;
            state.last = undefined;
            state.pending = [];
            state.dialog = null;
            state.fileChooser = null;
            state.pendingRelease = null;
            state.released = null;
            if (info.reason === 'canceled_by_user') state.detachedByUser = true;
            this.registry.tabDetached(tabId);
          });
          return attachment;
        })
        .then(async attachment => {
          state.guard = new NavigationGuard(
            attachment,
            url => this.allowedFor(tabId)(url),
            () => this.#policiesFor(tabId).some(hasLists),
            {
              wanted: () => this.sessions().some(s => s.hasTab(tabId) && !!s.hooks.onFile),
              caught: file => {
                for (const s of this.sessions()) if (s.hasTab(tabId)) s.hooks.onFile?.({ ...file, tabId });
              },
            },
          );
          await state.guard.sync();
          return attachment;
        })
        .finally(() => {
          state.attaching = null;
        });
    }
    return state.attaching;
  }

  #policiesFor(tabId: number): UrlPolicy[] {
    return this.sessions()
      .filter(s => s.hasTab(tabId))
      .map(s => s.urlPolicy);
  }

  allowedFor(tabId: number): (url: string) => boolean {
    return combinePolicies(this.#policiesFor(tabId));
  }

  async syncPolicies(): Promise<void> {
    await Promise.all([...this.#tabs.values()].map(state => state.guard?.sync().catch(() => undefined)));
  }

  held(tabId: number): void {
    void this.host.tabs.setDiscardable?.(tabId, false);
  }

  async release(tabId: number): Promise<void> {
    if (this.sessions().some(s => s.hasTab(tabId))) return;
    void this.host.tabs.setDiscardable?.(tabId, true);
    const state = this.#tabs.get(tabId);
    this.#tabs.delete(tabId);
    if (state?.attachment) await state.attachment.close().catch(() => undefined);
    this.registry.tabDetached(tabId);
  }

  async #pageOpenedTab(event: { sourceTabId: number; tabId: number; url: string }): Promise<void> {
    const holders = this.sessions().filter(s => s.hasTab(event.sourceTabId));
    if (!holders.length) return;
    const source = this.tabState(event.sourceTabId);
    if (!this.allowedFor(event.sourceTabId)(event.url)) {
      await this.host.tabs.close(event.tabId).catch(() => undefined);
      source.guard?.report({
        layer: 2,
        url: event.url,
        at: Date.now(),
        detail: `The page opened a new tab for ${quote(event.url)}, which is not allowed; the tab was closed. Its first request may already have been sent.`,
      });
      return;
    }
    for (const session of holders) session.adoptTab(event.tabId);
    await this.attach(event.tabId).catch(() => undefined);
  }

  #tabRemoved(tabId: number): void {
    for (const session of this.#sessions.values()) session.forgetTab(tabId);
    this.registry.tabDetached(tabId);
    this.#tabs.delete(tabId);
  }
}

export function toProtocolError(error: unknown, readOnly: boolean): ProtocolError {
  if (isLayerError(error)) return error.toProtocol();
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  if (name === 'CdpTimeoutError' || name === 'TimeoutError') {
    return new LayerError('TIMEOUT', message, { delivered: readOnly ? false : 'unknown' }).toProtocol();
  }
  console.error(
    `[layer] internal error: ${(error instanceof Error ? error.stack : String(error))?.replace(/\n\s*/g, ' | ')}`,
  );
  return new LayerError('INTERNAL', message, { delivered: readOnly ? false : 'unknown' }).toProtocol();
}

export class Session {
  readonly nonce = newNonce();
  readonly known = new KnownSet();
  readonly seen = new Map<number, { rev: number; lines: string[] }>();
  readonly capabilities: Set<Capability>;
  readonly config: Required<
    Omit<
      SessionConfig,
      | 'capabilities'
      | 'urlPolicy'
      | 'confirm'
      | 'boundary'
      | 'handover'
      | 'decideWrite'
      | 'reveal'
      | 'onTabJoined'
      | 'onFile'
    >
  >;
  readonly hooks: Pick<SessionConfig, 'reveal' | 'onTabJoined' | 'onFile'>;
  readonly decideWrite: SessionConfig['decideWrite'];
  readonly handover: boolean;
  secretInput: false | 'password' | 'code' = false;
  #boundary: DefuseOptions;
  #urlPolicy: UrlPolicy;
  #confirm: ConfirmPolicy;
  readonly rememberedSubmitOrigins = new Set<string>();
  #tabs = new Set<number>();
  #active: number | null = null;

  constructor(
    readonly controller: Controller,
    readonly id: string,
    config: SessionConfig,
  ) {
    this.handover = config.handover ?? false;
    this.decideWrite = config.decideWrite;
    this.hooks = { reveal: config.reveal, onTabJoined: config.onTabJoined, onFile: config.onFile };
    this.capabilities = new Set(this.#allowed(config.capabilities ?? []));
    this.config = {
      observeDefault: config.observeDefault ?? 'none',
      budget: config.budget ?? 30_000,
      confirmTimeoutMs: config.confirmTimeoutMs ?? 120_000,
      askTimeoutMs: config.askTimeoutMs ?? 300_000,
      uploadSources: config.uploadSources ?? ['paths', 'attachments'],
    };
    this.#urlPolicy = normalizePolicy(config.urlPolicy ?? EMPTY_POLICY);
    this.#confirm = config.confirm ?? 'sensitive';
    this.#boundary = config.boundary ?? {};
  }

  get boundary(): DefuseOptions {
    return this.#boundary;
  }

  setBoundary(boundary: DefuseOptions): void {
    this.#boundary = boundary;
  }

  wrap(content: string, source?: ContentSource): string {
    return untrusted(this.nonce, content, { ...this.#boundary, source });
  }

  get confirmPolicy(): ConfirmPolicy {
    return this.#confirm;
  }

  setConfirmPolicy(policy: ConfirmPolicy): void {
    this.#confirm = policy;
    if (policy !== 'sensitive') this.rememberedSubmitOrigins.clear();
  }

  setCapabilities(capabilities: Capability[]): void {
    this.capabilities.clear();
    for (const c of this.#allowed(capabilities)) this.capabilities.add(c);
  }

  #allowed(capabilities: Capability[]): Capability[] {
    return this.handover ? capabilities.filter(c => c !== 'eval' && c !== 'devtools') : capabilities;
  }

  async checkTabSite(tabId: number): Promise<void> {
    if (!this.#urlPolicy.blocked?.length) return;
    const tab = await this.controller.host.tabs.get(tabId);
    if (tab && isBlockedSite(tab.url, this.#urlPolicy.blocked)) {
      throw new LayerError(
        'URL_NOT_ALLOWED',
        `Tab ${tabId} is on ${quote(siteOf(tab.url))}, a site the user blocked. Nothing was done on it.`,
      );
    }
  }

  async share(tabId: number): Promise<void> {
    await this.checkTabSite(tabId);
    this.shareTab(tabId);
  }

  get urlPolicy(): UrlPolicy {
    return this.#urlPolicy;
  }

  async setUrlPolicy(policy: UrlPolicy): Promise<void> {
    this.#urlPolicy = normalizePolicy(policy);
    await this.controller.syncPolicies();
  }

  get activeTabId(): number | null {
    return this.#active;
  }

  tabIds(): number[] {
    return [...this.#tabs];
  }

  hasTab(tabId: number): boolean {
    return this.#tabs.has(tabId);
  }

  shareTab(tabId: number, how: 'shared' | 'opened' = 'shared'): void {
    this.#tabs.add(tabId);
    this.#active = tabId;
    this.controller.tabState(tabId).detachedByUser = false;
    void this.controller.syncPolicies();
    this.controller.held(tabId);
    this.hooks.onTabJoined?.(tabId, how);
  }

  adoptTab(tabId: number): void {
    this.#tabs.add(tabId);
    if (this.#active === null) this.#active = tabId;
    void this.controller.syncPolicies();
    this.controller.held(tabId);
    this.hooks.onTabJoined?.(tabId, 'page-opened');
  }

  async shouldReveal(tabId: number | null): Promise<boolean> {
    return this.hooks.reveal ? await this.hooks.reveal(tabId) : true;
  }

  async unshareTab(tabId: number): Promise<void> {
    this.forgetTab(tabId);
    await this.controller.release(tabId);
  }

  forgetTab(tabId: number): void {
    this.#tabs.delete(tabId);
    this.known.forget(tabId);
    this.seen.delete(tabId);
    if (this.#active === tabId) this.#active = this.#tabs.values().next().value ?? null;
  }

  setActive(tabId: number): void {
    if (!this.#tabs.has(tabId)) throw new LayerError('TAB_NOT_IN_SESSION', `Tab ${tabId} is not in the session`);
    this.#active = tabId;
  }

  async inspectTarget(target: Target, needs: { pointer: boolean; editable?: boolean; budgetMs?: number }) {
    const tabId = this.#resolveTab('inspect', { target });
    if (tabId === null) throw new LayerError('TAB_NOT_IN_SESSION', 'No tab');
    const ctx: ToolContext = {
      controller: this.controller,
      session: this,
      tabId,
      tab: () => this.controller.tabState(tabId),
      attach: () => this.controller.attach(tabId),
    };
    return this.controller.locks.run(tabId, async () => {
      try {
        const resolved = await resolveTarget(ctx, target);
        try {
          const actionable = await waitForActionable(ctx, resolved, needs);
          return {
            ok: true as const,
            description: resolved.description,
            point: actionable.point,
            state: actionable.state,
          };
        } finally {
          await this.controller.tabState(tabId).probe?.release(resolved.frame, resolved.objectId);
        }
      } catch (error) {
        return { ok: false as const, error: toProtocolError(error, true) };
      }
    });
  }

  listTools(): ToolSpec[] {
    return listTools(this.capabilities);
  }

  #resolveTab(tool: string, args: Record<string, unknown>): number | null {
    if (tool === 'tabs') return null;
    const explicit = typeof args.tabId === 'number' ? args.tabId : undefined;
    const target = args.target as { ref?: string } | undefined;
    const ref = target?.ref ?? ((args.ref ?? args.scope ?? args.within) as string | undefined);
    if (ref) {
      const record = this.controller.registry.get(ref);
      if (!record) throw new LayerError('REF_UNKNOWN', `Ref ${ref} is not known`);
      if (explicit !== undefined && explicit !== record.tabId) {
        throw new LayerError('REF_TAB_MISMATCH', `Ref ${ref} belongs to tab ${record.tabId}, not tab ${explicit}`);
      }
      if (!this.#tabs.has(record.tabId)) {
        throw new LayerError(
          'TAB_NOT_IN_SESSION',
          `Ref ${ref} belongs to tab ${record.tabId}, which is not in the session`,
        );
      }
      return record.tabId;
    }
    const tabId = explicit ?? this.#active;
    if (tabId === null)
      throw new LayerError('TAB_NOT_IN_SESSION', 'The session has no tab. Share or open a tab first.');
    if (!this.#tabs.has(tabId)) throw new LayerError('TAB_NOT_IN_SESSION', `Tab ${tabId} is not in the session`);
    return tabId;
  }

  async call(tool: string, rawArgs: unknown = {}, options: CallOptions = {}): Promise<Result> {
    const start = performance.now();
    const spec = toolSpec(tool);
    let args: Record<string, unknown> = (rawArgs ?? {}) as Record<string, unknown>;
    let tabId: number | null = null;
    const readOnly = spec ? isReadOnly(spec, args) : true;
    let result: Result;
    try {
      if (!spec || !spec.available) throw new LayerError('INVALID_ARGUMENT', `Unknown tool ${tool}`);
      if (this.handover && (spec.capability === 'eval' || spec.capability === 'devtools')) {
        throw new LayerError('CAPABILITY_DISABLED', `Tool ${tool} is not available in this session`);
      }
      if (spec.capability !== 'core' && !this.capabilities.has(spec.capability)) {
        throw new LayerError('CAPABILITY_DISABLED', `Tool ${tool} needs the capability "${spec.capability}"`);
      }
      const parsed = spec.args.safeParse(rawArgs ?? {});
      if (!parsed.success) {
        const issues = parsed.error.issues.map(i => `${i.path.join('.') || '(arguments)'}: ${i.message}`).join('; ');
        throw new LayerError('INVALID_ARGUMENT', `Invalid arguments for ${tool}: ${issues}`);
      }
      args = parsed.data as Record<string, unknown>;
      tabId = this.#resolveTab(tool, args);
      if (tabId !== null) await this.checkTabSite(tabId);
      if (tabId !== null) {
        const pending = this.controller.tabState(tabId).pending;
        const dialog = pending.find(m => m.kind === 'dialog');
        if (dialog && tool !== 'handle_dialog') {
          throw new LayerError('MODAL_PENDING', `A dialog is open on this tab: ${dialog.detail}. Use handle_dialog.`);
        }
        const person = pending.find(m => m.kind === 'confirmation' || m.kind === 'user-request');
        if (person)
          throw new LayerError(
            'MODAL_PENDING',
            `The user is being asked on this tab (${person.kind}: ${person.detail}).`,
          );
      }
      const handler = TOOL_HANDLERS[tool];
      if (!handler) throw new LayerError('INVALID_ARGUMENT', `Tool ${tool} is not implemented`);
      const ctx: ToolContext = {
        controller: this.controller,
        session: this,
        tabId,
        tab: () => this.controller.tabState(tabId!),
        attach: () => this.controller.attach(tabId!),
        signal: options.signal,
      };
      const run = () => {
        checkCancelled(ctx);
        return handler(ctx, args);
      };
      const outcome = tabId === null ? await run() : await this.controller.locks.run(tabId, run);
      result = this.#render(tool, outcome, tabId);
    } catch (error) {
      const protocolError = toProtocolError(error, readOnly);
      const pending = tabId !== null ? this.controller.tabState(tabId).pending : [];
      const partial = isLayerError(error) ? error.partial : undefined;
      result = {
        ok: false,
        error: protocolError,
        data: partial?.data,
        pending: pending.length ? pending : undefined,
        text: [
          errorLine(protocolError),
          ...(partial?.lines ?? []),
          ...this.#policyNotices(tabId),
          ...pendingLines(pending),
        ].join('\n'),
      };
    }
    if (tabId !== null) result = maskSecrets(result, this.controller.tabState(tabId).secrets, MASK);
    result = { ...result, text: defuseQuotes(result.text, this.#boundary) };
    this.controller.audit({
      at: new Date().toISOString(),
      sessionId: this.id,
      tool,
      args,
      ok: result.ok,
      error: result.error,
      receipt: result.receipt,
      tabId: tabId ?? undefined,
      ms: Math.round(performance.now() - start),
    });
    return result;
  }

  #policyNotices(tabId: number | null): string[] {
    const tabs = tabId !== null ? [tabId, ...this.tabIds().filter(t => t !== tabId)] : this.tabIds();
    return tabs.flatMap(t =>
      (this.controller.tabState(t).guard?.drain() ?? []).map(
        e => `policy: URL_NOT_ALLOWED${t === tabId ? '' : ` on tab ${t}`} · ${e.detail}`,
      ),
    );
  }

  #render(tool: string, outcome: ToolOutcome, tabId: number | null): Result {
    const pending = tabId !== null ? this.controller.tabState(tabId).pending : [];
    const text: string[] = [];
    const policy = this.#policyNotices(tabId);
    if (outcome.receipt) text.push(...receiptLines(outcome.receipt));
    text.push(...(outcome.lines ?? []));
    if (outcome.pageError) {
      text.push(
        `page: ${outcome.pageError.code} · ${outcome.pageError.message} The page state could not be read after the action; the receipt above says what was dispatched.`,
      );
    }
    if (outcome.pageText !== undefined) {
      const url = outcome.page?.url ?? (tabId !== null ? this.controller.tabState(tabId).last?.observation.url : '');
      text.push(untrusted(this.nonce, outcome.pageText, { ...this.#boundary, source: { site: siteOf(url ?? '') } }));
    }
    text.push(...(outcome.notices ?? []));
    text.push(...policy);
    text.push(...pendingLines(pending));
    return {
      ok: true,
      receipt: outcome.receipt,
      page: outcome.page,
      pageError: outcome.pageError,
      pending: pending.length ? [...pending] : undefined,
      data: outcome.data,
      text: text.join('\n') || `${tool}: ok`,
    };
  }
}

export type { ErrorCode };
