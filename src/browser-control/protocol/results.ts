import type { ProtocolError } from './errors';

export type ModalKind = 'dialog' | 'file-chooser' | 'confirmation' | 'user-request';

export interface PendingModal {
  kind: ModalKind;
  detail: string;
}

export interface PageState {
  tabId: number;
  url: string;
  title: string;
  rev: number;
  changed: 'none' | 'diff' | 'full';
  snapshot?: string;
  diff?: { since: number; ops: Array<number | { add: string } | { remove: string }> };
}

export type Mechanism = 'pointer' | 'keyboard' | 'insert-text' | 'set-value' | 'select-option' | 'file-input';
export type SensitiveCategory = 'submit' | 'pay' | 'delete' | 'grant' | 'upload' | 'script';

export interface ActionReceipt {
  action: string;
  target?: string;
  mechanism: Mechanism;
  dispatched: boolean | 'unknown';
  reachedTarget?: boolean;
  effect: { verdict: 'changed' | 'unattributable' | 'none'; signals: string[] };
  postcondition?: { status: 'met' | 'unmet' | 'not_checked'; detail?: string };
  navigation?: { url: string; kind: 'new-document' | 'same-document' };
  newTab?: { tabId: number; url: string };
  sensitive?: SensitiveCategory;
  confirmedByUser?: boolean;
  allowedBy?: 'user' | 'site-rule' | 'auto';
  downloads?: Array<{ name: string; url: string }>;
}

export interface UserStepDetails {
  reason: 'pay' | 'grant' | 'secret' | 'prompt';
  target: string;
  site: string;
  hasBrowserHandler?: boolean;
}

export interface Result<T = unknown> {
  ok: boolean;
  error?: ProtocolError;
  receipt?: ActionReceipt;
  page?: PageState;
  pageError?: ProtocolError;
  pending?: PendingModal[];
  data?: T;
  text: string;
}

export interface SnapshotData {
  status: 'complete' | 'partial';
  diff?: {
    since: number;
    ops: Array<number | { add: string } | { remove: string }>;
    added: string[];
    removed: string[];
  };
  refs: number;
  frames: { captured: number; skipped: number; failed: number };
  notices: string[];
  captureMs: number;
}

export interface FindMatch {
  ref: string;
  line: string;
  tabId: number;
}

export interface ScreenshotData {
  mimeType: 'image/png';
  base64: string;
  width: number;
  height: number;
  scale: number;
  origin: { x: number; y: number };
}

export interface TabInfo {
  tabId: number;
  url: string;
  title: string;
  active: boolean;
}

export interface TabsData {
  tabs: TabInfo[];
  activeTabId: number | null;
}
