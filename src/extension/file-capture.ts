const FILE_EXTENSION = /\.(pdf|docx?|odt|rtf|xlsx?|ods|csv|zip|jpe?g|png|tiff?|p7s|asice|xml)$/i;

const FILE_TYPE = /^(application\/(?!xhtml|json|javascript|x-www-form)|image\/|text\/csv|text\/xml)/i;

export function fileByName(url: string): boolean {
  try {
    const u = new URL(url);
    if (FILE_EXTENSION.test(u.pathname)) return true;
    return [...u.searchParams.values()].some(v => FILE_EXTENSION.test(v));
  } catch {
    return false;
  }
}

export function fileByHeaders(contentType: string | null, disposition: string | null): boolean {
  if (disposition && /attachment|filename/i.test(disposition)) return true;
  return !!contentType && FILE_TYPE.test(contentType.trim());
}

export async function tabIsFile(tabId: number, url: string): Promise<boolean> {
  try {
    const [run] = await chrome.scripting.executeScript({ target: { tabId }, func: () => document.contentType });
    const type = typeof run?.result === 'string' ? run.result : '';
    if (type) return !/^text\/html|xhtml/i.test(type);
  } catch {
    // Chrome may not let a script into a file's viewer: the headers tell.
  }
  try {
    const head = await fetch(url, { method: 'HEAD', credentials: 'include', signal: AbortSignal.timeout(5_000) });
    if (head.ok) return fileByHeaders(head.headers.get('content-type'), head.headers.get('content-disposition'));
  } catch {
    // No answer: the name tells.
  }
  return fileByName(url);
}

export function fileKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

export function savedNote(name: string): string {
  return `the site gave the file «${name.replace(/[«»\n]/g, ' ').slice(0, 120)}». Byrokrat saved it to the user's Downloads and showed it in the chat: this step is done. Do not open or download it again; go on with the task, or finish.`;
}

export function unsavedNote(tabId: number): string {
  return `the site opened a file in tab ${tabId}. Byrokrat cannot save files until the user allows "Save files" in Settings → Permissions. Do not open it again: tell the user the file is open in that tab.`;
}
