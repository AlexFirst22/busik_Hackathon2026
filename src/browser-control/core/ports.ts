export type SessionId = string | undefined;

export interface CdpPort {
  readonly tabId: number;
  send<T = unknown>(sessionId: SessionId, method: string, params?: object, timeoutMs?: number): Promise<T>;
  on(
    method: string,
    handler: (params: unknown, sessionId: SessionId) => void,
    only?: { sessionId: SessionId },
  ): () => void;
}

export interface FrameRecord {
  frameId: string;
  parentFrameId: string | undefined;
  sessionId: SessionId;
  loaderId: string;
  url: string;
  depth: number;
  adFrame: boolean;
}

export type FrameEvent =
  | { type: 'attached'; frameId: string; parentFrameId: string | undefined }
  | { type: 'navigated'; frameId: string; url: string }
  | { type: 'detached'; frameId: string };

export interface TopologyPort {
  mainFrameId(): string;
  frames(): Promise<FrameRecord[]>;
  onFrameEvent(handler: (event: FrameEvent) => void): () => void;
}

export interface ScreenshotOptions {
  fullPage?: boolean;
  clip?: { x: number; y: number; width: number; height: number };
}

export interface PagePort {
  screenshot(options: ScreenshotOptions): Promise<{ base64: string; width: number; height: number }>;
  chord(keys: string): { modifiers: string[]; key: string };
  keyDown(key: string): Promise<void>;
  keyUp(key: string): Promise<void>;
  isKey(char: string): boolean;
  insertCharacter(char: string): Promise<void>;
  goto(url: string, timeoutMs: number): Promise<void>;
  goBack(timeoutMs: number): Promise<void>;
  goForward(timeoutMs: number): Promise<void>;
  reload(timeoutMs: number): Promise<void>;
}

export interface DetachInfo {
  reason: string;
}

export interface TabAttachment {
  readonly tabId: number;
  readonly cdp: CdpPort;
  readonly topology: TopologyPort;
  readonly page: PagePort;
  readonly detached: DetachInfo | null;
  onDetach(handler: (info: DetachInfo) => void): () => void;
  close(): Promise<void>;
}

export interface Attacher {
  attach(tabId: number): Promise<TabAttachment>;
}

export interface HostTab {
  tabId: number;
  windowId: number;
  url: string;
  title: string;
  active: boolean;
  openerTabId?: number;
  status: 'loading' | 'complete' | 'unloaded';
}

export interface TabHost {
  get(tabId: number): Promise<HostTab | null>;
  list(): Promise<HostTab[]>;
  open(url: string, options?: { active?: boolean; openerTabId?: number }): Promise<HostTab>;
  load?(tabId: number, url: string, timeoutMs: number): Promise<void>;
  activate(tabId: number): Promise<void>;
  setDiscardable?(tabId: number, discardable: boolean): Promise<void>;
  close(tabId: number): Promise<void>;
  onRemoved(handler: (tabId: number) => void): () => void;
  onCreated(handler: (tab: HostTab) => void): () => void;
  onNavigationTarget(handler: (event: { sourceTabId: number; tabId: number; url: string }) => void): () => void;
}

export interface ConfirmRequest {
  id: string;
  tabId: number;
  category: 'submit' | 'pay' | 'delete' | 'grant' | 'upload' | 'script' | 'action';
  action: string;
  target: string;
  origin: string;
  site: string;
  frameHost?: string;
  destinationHost?: string;
  intent?: string;
  reason: string;
  canRemember: boolean;
}

export interface WriteQuestion {
  category: 'submit' | 'delete' | 'upload';
  site: string;
  tabId: number;
}

export interface WriteDecision {
  decision: 'run' | 'ask';
  by?: 'site-rule' | 'auto';
  canRemember: boolean;
}

export type ConfirmAnswer = 'approve' | 'approve-remember' | 'decline';

export interface AskRequest {
  id: string;
  tabId: number;
  kind: 'takeover' | 'input';
  message: string;
  origin: string;
}

export type AskAnswer = { outcome: 'continue'; data?: string } | { outcome: 'cancel' };

export interface UserPrompt {
  confirm(request: ConfirmRequest, signal: AbortSignal): Promise<ConfirmAnswer>;
  ask(request: AskRequest, signal: AbortSignal): Promise<AskAnswer>;
}

export interface EpochStore {
  read(): Promise<number | null>;
  write(epoch: number): Promise<void>;
}
