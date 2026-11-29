import type { TabAttachment } from './ports';
import { quote } from './text';
import { base64Bytes, fileName, isFileResponse, MAX_CAUGHT_FILE, responseBase64 } from './files';
import type { CaughtFile } from './files';

export const SAFE_URL = 'about:blank';

export interface PolicyEvent {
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
  responseStatusCode?: number;
  responseHeaders?: Array<{ name: string; value: string }>;
}

export class NavigationGuard {
  #events: PolicyEvent[] = [];
  #patterns = '';
  #offs: Array<() => void> = [];

  constructor(
    private readonly attachment: TabAttachment,
    private readonly allowed: (url: string) => boolean,
    private readonly listsConfigured: () => boolean,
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

  report(event: PolicyEvent): void {
    this.#events.push(event);
  }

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
      allow = false;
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
        size <= MAX_CAUGHT_FILE &&
        isFileResponse(type, disposition)
      ) {
        const body = await cdp.send<{ body: string; base64Encoded: boolean }>(undefined, 'Fetch.getResponseBody', {
          requestId: event.requestId,
        });
        const base64 = responseBase64(body);
        if (base64Bytes(base64) > MAX_CAUGHT_FILE) return;
        this.files.caught({
          url: event.request.url,
          name: fileName(disposition, event.request.url, type),
          mimeType: (type ?? 'application/octet-stream').split(';')[0].trim(),
          base64,
          bytes: base64Bytes(base64),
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
