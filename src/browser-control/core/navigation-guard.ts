// Layers 3 and 4 of the navigation policy, per attached tab; and, for a host that asks, the files the tab receives.
// The guard owns the tab's Fetch domain: one set of patterns serves both.
//  3. Block at the network: with a list configured, Fetch pauses every document request of the main frame at the
//     request stage, redirect hops included; a disallowed one is failed with `Aborted` before it is sent, so the page
//     stays (BlockedByClient would commit an error page).
//  4. Detect afterwards: a committed main-frame URL that is not allowed (a back-forward cache restore issues no
//     request) is replaced with about:blank and reported.
import type { TabAttachment } from './ports';
import { quote } from './text';
import { fileName, isFileResponse } from './files';
import type { CaughtFile } from './files';

export const SAFE_URL = 'about:blank';

export interface PolicyEvent {
  /** 2: a tab the page opened for a disallowed URL; 3: blocked at the network; 4: detected after commit. */
  layer: 2 | 3 | 4;
  url: string;
  at: number;
  detail: string;
}

interface RequestPaused {
  requestId: string;
  request: { url: string; method: string };
  frameId: string;
  resourceType: string;
  /** Set at the response stage. */
  responseStatusCode?: number;
  responseHeaders?: Array<{ name: string; value: string }>;
}

/** Files larger than this are let through without being kept. */
const MAX_FILE = 50 * 1024 * 1024;

export class NavigationGuard {
  #events: PolicyEvent[] = [];
  /** The patterns Fetch runs with now, as a key; empty when it is off. */
  #patterns = '';
  #offs: Array<() => void> = [];

  constructor(
    private readonly attachment: TabAttachment,
    /** Whether a URL is allowed for the main frame of this tab, under every session that holds it. */
    private readonly allowed: (url: string) => boolean,
    /** Whether layer 3 must run: a list is configured in a session that holds the tab. */
    private readonly listsConfigured: () => boolean,
    /** Whether a session that holds the tab keeps the files it receives, and where they go. */
    private readonly files?: { wanted: () => boolean; caught: (file: Omit<CaughtFile, 'tabId'>) => void },
  ) {
    const { cdp, topology } = attachment;
    this.#offs.push(
      cdp.on('Fetch.requestPaused', params => void this.#onPaused(params as RequestPaused), { sessionId: undefined }),
      topology.onFrameEvent(event => {
        if (event.type === 'navigated' && event.frameId === topology.mainFrameId()) void this.#onCommitted(event.url);
      }),
    );
  }

  get intercepting(): boolean {
    return this.#patterns.includes('Request');
  }

  /**
   * Switches Fetch to match: document requests paused before they are sent for layer 3, and document responses paused
   * before the browser shows them when files are kept (a PDF a page frames, an attachment).
   */
  async sync(): Promise<void> {
    const patterns = [
      ...(this.listsConfigured() ? [{ resourceType: 'Document', requestStage: 'Request' }] : []),
      ...(this.files?.wanted() ? [{ resourceType: 'Document', requestStage: 'Response' }] : []),
    ];
    const key = JSON.stringify(patterns);
    if (key === (this.#patterns || '[]')) return;
    if (patterns.length) await this.attachment.cdp.send(undefined, 'Fetch.enable', { patterns });
    else await this.attachment.cdp.send(undefined, 'Fetch.disable').catch(() => undefined);
    this.#patterns = patterns.length ? key : '';
  }

  /** Records an event found elsewhere (a tab the page opened), reported with the others. */
  report(event: PolicyEvent): void {
    this.#events.push(event);
  }

  /** Events since the last drain, oldest first. */
  drain(): PolicyEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }

  dispose(): void {
    this.#offs.forEach(off => off());
  }

  async #onPaused(event: RequestPaused): Promise<void> {
    if (event.responseStatusCode !== undefined) return this.#onResponse(event);
    const { cdp, topology } = this.attachment;
    const mainFrame = event.frameId === topology.mainFrameId();
    let allow = true;
    try {
      allow = !mainFrame || event.resourceType !== 'Document' || this.allowed(event.request.url);
    } catch {
      allow = false; // fail closed
    }
    try {
      if (allow) {
        await cdp.send(undefined, 'Fetch.continueRequest', { requestId: event.requestId });
      } else {
        this.#events.push({
          layer: 3,
          url: event.request.url,
          at: Date.now(),
          detail: `The request to ${quote(event.request.url)} was stopped before it was sent.`,
        });
        await cdp.send(undefined, 'Fetch.failRequest', { requestId: event.requestId, errorReason: 'Aborted' });
      }
    } catch {
      // The request went away (navigation replaced, tab closed); nothing to answer.
    }
  }

  /** A document response: a file's bytes are kept, then the response goes on to the page unchanged. */
  async #onResponse(event: RequestPaused): Promise<void> {
    const { cdp } = this.attachment;
    try {
      const header = (name: string) => event.responseHeaders?.find(h => h.name.toLowerCase() === name)?.value ?? null;
      const type = header('content-type');
      const disposition = header('content-disposition');
      const status = event.responseStatusCode ?? 0;
      const size = Number(header('content-length') ?? 0);
      if (
        this.files?.wanted() &&
        status >= 200 &&
        status < 300 &&
        size <= MAX_FILE &&
        isFileResponse(type, disposition)
      ) {
        const body = await cdp.send<{ body: string; base64Encoded: boolean }>(undefined, 'Fetch.getResponseBody', {
          requestId: event.requestId,
        });
        const base64 = body.base64Encoded
          ? body.body
          : btoa(String.fromCharCode(...new TextEncoder().encode(body.body)));
        this.files.caught({
          url: event.request.url,
          name: fileName(disposition, event.request.url, type),
          mimeType: (type ?? 'application/octet-stream').split(';')[0].trim(),
          base64,
          bytes: Math.floor((base64.length * 3) / 4),
          attachment: !!disposition && /attachment/i.test(disposition),
        });
      }
    } catch {
      // The body could not be read (the request went away): the page gets the response all the same.
    } finally {
      await cdp.send(undefined, 'Fetch.continueRequest', { requestId: event.requestId }).catch(() => undefined);
    }
  }

  async #onCommitted(url: string): Promise<void> {
    if (!url || url === SAFE_URL || this.allowed(url)) return;
    this.#events.push({
      layer: 4,
      url,
      at: Date.now(),
      detail: `${quote(url)} was loaded although it is not allowed; the tab was sent to ${SAFE_URL}.`,
    });
    await this.attachment.cdp.send(undefined, 'Page.navigate', { url: SAFE_URL }).catch(() => undefined);
  }
}
