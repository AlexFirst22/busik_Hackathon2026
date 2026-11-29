// Catching the file in a tab a site opens: the moment the tab is created, this extension's debugger attaches to it and
// pauses each document response before the browser shows it. A file's bytes (a PDF in a report page's frame, an
// attachment) are read there, as the server sent them once, and the response goes on unchanged. Measured with Chrome:
// attaching at creation is on within a few milliseconds, before the tab's first request; the layer attaches later, and
// only if the agent acts on the tab, after this has let go.
import { fileName, isFileResponse } from '@src/browser-control';
import type { CaughtFile } from '@src/browser-control';

interface Paused {
  requestId: string;
  request: { url: string };
  responseStatusCode?: number;
  responseHeaders?: Array<{ name: string; value: string }>;
}

export interface Armed {
  /** The tab's frames now, with their document types: a frame that is a PDF shows where the file came from. */
  frames(): Promise<Array<{ url: string; mimeType: string }>>;
  /** Lets go of the tab: Fetch off, the debugger detached. */
  stop(): Promise<void>;
}

/** Files larger than this are let through without being kept. */
const MAX_FILE = 50 * 1024 * 1024;

/**
 * Watches a newly created tab for files, for at most `ms`. Null when Chrome does not let the debugger attach (another
 * debugger is on the tab, or its page cannot be debugged).
 */
export async function armTab(
  tabId: number,
  caught: (file: Omit<CaughtFile, 'tabId'>) => void,
  ms = 60_000,
): Promise<Armed | null> {
  const target = { tabId };
  try {
    await chrome.debugger.attach(target, '1.3');
  } catch {
    return null;
  }
  let stopped = false;
  const send = <T>(method: string, params?: object) =>
    chrome.debugger.sendCommand(target, method, params) as Promise<T>;
  const onEvent = (source: chrome.debugger.Debuggee, method: string, params?: object) => {
    if (source.tabId !== tabId || method !== 'Fetch.requestPaused') return;
    void paused(params as Paused);
  };
  const onDetach = (source: chrome.debugger.Debuggee) => {
    if (source.tabId === tabId) cleanup();
  };
  const cleanup = () => {
    stopped = true;
    chrome.debugger.onEvent.removeListener(onEvent);
    chrome.debugger.onDetach.removeListener(onDetach);
    clearTimeout(timer);
  };
  async function paused(e: Paused): Promise<void> {
    try {
      const header = (name: string) => e.responseHeaders?.find(h => h.name.toLowerCase() === name)?.value ?? null;
      const type = header('content-type');
      const disposition = header('content-disposition');
      const status = e.responseStatusCode ?? 0;
      if (
        status >= 200 &&
        status < 300 &&
        Number(header('content-length') ?? 0) <= MAX_FILE &&
        isFileResponse(type, disposition)
      ) {
        const body = await send<{ body: string; base64Encoded: boolean }>('Fetch.getResponseBody', {
          requestId: e.requestId,
        });
        const base64 = body.base64Encoded ? body.body : btoa(unescape(encodeURIComponent(body.body)));
        caught({
          url: e.request.url,
          name: fileName(disposition, e.request.url, type),
          mimeType: (type ?? 'application/octet-stream').split(';')[0].trim(),
          base64,
          bytes: Math.floor((base64.length * 3) / 4),
          attachment: !!disposition && /attachment/i.test(disposition),
        });
      }
    } catch {
      // The body could not be read: the page gets the response all the same.
    } finally {
      await send('Fetch.continueRequest', { requestId: e.requestId }).catch(() => undefined);
    }
  }
  chrome.debugger.onEvent.addListener(onEvent);
  chrome.debugger.onDetach.addListener(onDetach);
  const stop = async () => {
    if (stopped) return;
    cleanup();
    await send('Fetch.disable').catch(() => undefined);
    await chrome.debugger.detach(target).catch(() => undefined);
  };
  const timer = setTimeout(() => void stop(), ms);
  try {
    await send('Fetch.enable', { patterns: [{ resourceType: 'Document', requestStage: 'Response' }] });
  } catch {
    await stop();
    return null;
  }
  return {
    async frames() {
      if (stopped) return [];
      type Node = { frame: { url: string; mimeType: string }; childFrames?: Node[] };
      const tree = await send<{ frameTree: Node }>('Page.getFrameTree').catch(() => null);
      const out: Array<{ url: string; mimeType: string }> = [];
      const walk = (n: Node) => {
        out.push({ url: n.frame.url, mimeType: n.frame.mimeType });
        for (const c of n.childFrames ?? []) walk(c);
      };
      if (tree) walk(tree.frameTree);
      return out;
    },
    stop,
  };
}
