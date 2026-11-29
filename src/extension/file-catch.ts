import { base64Bytes, fileName, isFileResponse, MAX_CAUGHT_FILE, responseBase64 } from '@src/browser-control';
import type { CaughtFile } from '@src/browser-control';

interface Paused {
  requestId: string;
  request: { url: string };
  responseStatusCode?: number;
  responseHeaders?: Array<{ name: string; value: string }>;
}

export interface Armed {
  frames(): Promise<Array<{ url: string; mimeType: string }>>;
  stop(): Promise<void>;
}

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
        Number(header('content-length') ?? 0) <= MAX_CAUGHT_FILE &&
        isFileResponse(type, disposition)
      ) {
        const body = await send<{ body: string; base64Encoded: boolean }>('Fetch.getResponseBody', {
          requestId: e.requestId,
        });
        const base64 = responseBase64(body);
        if (base64Bytes(base64) > MAX_CAUGHT_FILE) return;
        caught({
          url: e.request.url,
          name: fileName(disposition, e.request.url, type),
          mimeType: (type ?? 'application/octet-stream').split(';')[0].trim(),
          base64,
          bytes: base64Bytes(base64),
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
