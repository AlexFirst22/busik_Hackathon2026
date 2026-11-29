const OFFSCREEN = 'offscreen.html';
const held = new Set<string>();
const naming = new Map<string, string>();

async function ensureOffscreen(): Promise<void> {
  const url = chrome.runtime.getURL(OFFSCREEN);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  if (contexts.length) return;
  await chrome.offscreen.createDocument({
    url: OFFSCREEN,
    reasons: [chrome.offscreen.Reason.BLOBS],
    justification: 'Make blob URLs for files the agent saves',
  });
}

async function revoke(url: string): Promise<void> {
  if (!held.delete(url)) return;
  const answer = (await chrome.runtime.sendMessage({ target: 'offscreen', type: 'revoke', url }).catch(() => null)) as {
    held?: number;
  } | null;
  if (!held.size && (answer?.held ?? 0) === 0) await chrome.offscreen.closeDocument().catch(() => undefined);
}

async function bytesUrl(base64: string, mimeType: string): Promise<string> {
  await ensureOffscreen();
  const answer = (await chrome.runtime.sendMessage({
    target: 'offscreen',
    type: 'blob-url-base64',
    base64,
    mimeType,
  })) as {
    url: string;
  };
  held.add(answer.url);
  setTimeout(() => void revoke(answer.url), 10 * 60_000);
  return answer.url;
}

export async function blobUrl(content: string, mimeType: string): Promise<string> {
  await ensureOffscreen();
  const answer = (await chrome.runtime.sendMessage({ target: 'offscreen', type: 'blob-url', content, mimeType })) as {
    url: string;
  };
  held.add(answer.url);
  setTimeout(() => void revoke(answer.url), 10 * 60_000);
  return answer.url;
}

export interface SavedFile {
  downloadId: number;
  name: string;
  state: 'complete' | 'interrupted';
  error?: string;
}

export function follow(downloadId: number): Promise<{ state: 'complete' | 'interrupted'; error?: string }> {
  return new Promise(resolve => {
    const done = (state: 'complete' | 'interrupted', error?: string) => {
      chrome.downloads.onChanged.removeListener(listener);
      resolve({ state, ...(error ? { error } : {}) });
    };
    const listener = (delta: chrome.downloads.DownloadDelta) => {
      if (delta.id !== downloadId || !delta.state?.current) return;
      if (delta.state.current === 'complete') done('complete');
      else if (delta.state.current === 'interrupted') done('interrupted', delta.error?.current);
    };
    chrome.downloads.onChanged.addListener(listener);
    void chrome.downloads.search({ id: downloadId }).then(([item]) => {
      if (item?.state === 'complete') done('complete');
      else if (item?.state === 'interrupted') done('interrupted', item.error);
    });
  });
}

function suggestName(
  item: chrome.downloads.DownloadItem,
  suggest: (suggestion?: chrome.downloads.FilenameSuggestion) => void,
): void {
  const filename = item.byExtensionId === chrome.runtime.id ? naming.get(item.url) : undefined;
  if (!filename) return suggest();
  suggest({ filename, conflictAction: 'uniquify' });
  stopNaming(item.url);
}

function stopNaming(url: string): void {
  naming.delete(url);
  if (!naming.size) chrome.downloads.onDeterminingFilename.removeListener(suggestName);
}

export function isNumberedCopy(saved: string, asked: string): boolean {
  const dot = asked.lastIndexOf('.');
  const [stem, ext] = dot > 0 ? [asked.slice(0, dot), asked.slice(dot)] : [asked, ''];
  const middle = saved.slice(stem.length, saved.length - ext.length);
  return saved.startsWith(stem) && saved.endsWith(ext) && /^ \(\d+\)$/.test(middle);
}

export async function downloadUrl(url: string): Promise<SavedFile> {
  const downloadId = await chrome.downloads.download({ url, conflictAction: 'uniquify' });
  const end = await follow(downloadId);
  const [item] = await chrome.downloads.search({ id: downloadId });
  const name = item?.filename ? item.filename.split(/[/\\]/).pop()! : 'file';
  if (end.state === 'complete' && /^text\/html/i.test(item?.mime ?? '')) {
    await chrome.downloads.removeFile(downloadId).catch(() => undefined);
    await chrome.downloads.erase({ id: downloadId }).catch(() => undefined);
    return { downloadId, name, state: 'interrupted', error: 'the site answered with a page, not the file' };
  }
  return { downloadId, name, ...end };
}

export async function saveBytes(file: { filename: string; base64: string; mimeType: string }): Promise<SavedFile> {
  const url = await bytesUrl(file.base64, file.mimeType);
  naming.set(url, file.filename);
  chrome.downloads.onDeterminingFilename.addListener(suggestName);
  try {
    const downloadId = await chrome.downloads.download({ url, filename: file.filename, conflictAction: 'uniquify' });
    const end = await follow(downloadId);
    const [item] = await chrome.downloads.search({ id: downloadId });
    const name = item?.filename ? item.filename.split(/[/\\]/).pop()! : file.filename;
    return { downloadId, name, ...end };
  } finally {
    stopNaming(url);
    await revoke(url);
  }
}

export async function downloadInfo(downloadId: number): Promise<{ name: string; bytes: number }> {
  const [item] = await chrome.downloads.search({ id: downloadId });
  return { name: item?.filename ? item.filename.split(/[/\\]/).pop()! : 'file', bytes: item?.fileSize ?? 0 };
}

export async function saveText(
  file: { filename: string; content: string; mimeType: string },
  saveAs = false,
): Promise<SavedFile> {
  const url = await blobUrl(file.content, file.mimeType);
  naming.set(url, file.filename);
  chrome.downloads.onDeterminingFilename.addListener(suggestName);
  try {
    const downloadId = await chrome.downloads.download({
      url,
      filename: file.filename,
      conflictAction: 'uniquify',
      saveAs,
    });
    const end = await follow(downloadId);
    const [item] = await chrome.downloads.search({ id: downloadId });
    const name = item?.filename ? item.filename.split(/[/\\]/).pop()! : file.filename;
    return { downloadId, name, ...end };
  } finally {
    stopNaming(url);
    await revoke(url);
  }
}
