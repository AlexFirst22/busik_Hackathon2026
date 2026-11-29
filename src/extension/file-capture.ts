// Files a site gives during a task: a contract, a certificate, a PDF. A site often opens one in a new tab, or starts a
// download. Moving such a tab into the chat's tab would leave the site's page and open the file again, and the agent,
// seeing nothing happen, would click again. So a page-opened tab that is a file is saved through Chrome's downloads
// (the browser's own request, with the user's sign-in), its tab closes, the file shows in the chat, and the agent gets a
// note that it is done.

/** File extensions of documents a site gives. */
const FILE_EXTENSION = /\.(pdf|docx?|odt|rtf|xlsx?|ods|csv|zip|jpe?g|png|tiff?|p7s|asice|xml)$/i;

/** Content types that are files, not pages. */
const FILE_TYPE = /^(application\/(?!xhtml|json|javascript|x-www-form)|image\/|text\/csv|text\/xml)/i;

/** Whether an address names a file by its extension: `/print/zmluva.pdf`, `/download?f=x.docx`. */
export function fileByName(url: string): boolean {
  try {
    const u = new URL(url);
    if (FILE_EXTENSION.test(u.pathname)) return true;
    return [...u.searchParams.values()].some(v => FILE_EXTENSION.test(v));
  } catch {
    return false;
  }
}

/** Whether response headers describe a file: an attachment, or a type that is not a page. */
export function fileByHeaders(contentType: string | null, disposition: string | null): boolean {
  if (disposition && /attachment|filename/i.test(disposition)) return true;
  return !!contentType && FILE_TYPE.test(contentType.trim());
}

/**
 * Whether the page a tab shows is a file: the document's own type, read in the tab (a PDF Chrome shows is
 * `application/pdf`), else the address's headers, else its name. Unknown counts as a page.
 */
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

/** The page without its query and fragment: the same file asked twice, with another token, is one file. */
export function fileKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

/** The note the agent gets once a file is in the chat. */
export function savedNote(name: string): string {
  return `the site gave the file «${name.replace(/[«»\n]/g, ' ').slice(0, 120)}». Byrokrat saved it to the user's Downloads and showed it in the chat: this step is done. Do not open or download it again; go on with the task, or finish.`;
}

/** The note when the file cannot be saved: the user has not allowed saving files. */
export function unsavedNote(tabId: number): string {
  return `the site opened a file in tab ${tabId}. Byrokrat cannot save files until the user allows "Save files" in Settings → Permissions. Do not open it again: tell the user the file is open in that tab.`;
}
