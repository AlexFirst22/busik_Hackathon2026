// Files a page receives: a response that is a document to keep (a PDF, an attachment) rather than a page. The guard
// catches such a response's bytes as the browser receives them, so a file the server gives once (a report made by a
// POST, a one-time link) is kept without asking the server again.

/** A file a tab received, with its bytes. */
export interface CaughtFile {
  tabId: number;
  url: string;
  name: string;
  mimeType: string;
  /** The bytes, base64. */
  base64: string;
  bytes: number;
  /** The server sent it as an attachment: the browser downloads it itself. */
  attachment: boolean;
}

/** Content types that are files, not pages. */
const FILE_TYPE = /^(application\/(?!xhtml|json|javascript|x-www-form|xml)|image\/|text\/csv)/i;

/** Whether response headers describe a file: an attachment, or a type that is not a page. */
export function isFileResponse(
  contentType: string | null | undefined,
  disposition: string | null | undefined,
): boolean {
  if (disposition && /attachment|filename/i.test(disposition)) return true;
  return !!contentType && FILE_TYPE.test(contentType.trim());
}

const EXTENSIONS: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
  'application/vnd.oasis.opendocument.text': '.odt',
  'application/vnd.ms-excel': '.xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/zip': '.zip',
  'image/jpeg': '.jpg',
  'image/png': '.png',
};

/**
 * A file's name: the server's (`filename*=UTF-8''…` or `filename="…"`), else the address's last part, with the type's
 * extension when it has none. Never a path, never characters a file system refuses.
 */
export function fileName(disposition: string | null | undefined, url: string, contentType: string | null | undefined) {
  let name = '';
  const star = /filename\*\s*=\s*[^']*'[^']*'([^;]+)/i.exec(disposition ?? '');
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition ?? '');
  try {
    name = star ? decodeURIComponent(star[1].trim()) : plain ? plain[1].trim() : '';
  } catch {
    name = plain ? plain[1].trim() : '';
  }
  if (!name) {
    try {
      name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? '');
    } catch {
      name = '';
    }
  }
  // Control characters out, then what a file system refuses.
  name = [...name]
    .filter(c => c.charCodeAt(0) >= 32)
    .join('')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim()
    .slice(0, 120);
  const type = (contentType ?? '').split(';')[0].trim().toLowerCase();
  const ext = EXTENSIONS[type];
  if (!name) name = 'file';
  if (ext && !name.toLowerCase().endsWith(ext) && !(ext === '.jpg' && /\.jpe?g$/i.test(name))) {
    name = `${name.replace(/\.(htm|html|php|aspx?|jsp|do)$/i, '')}${ext}`;
  }
  return name;
}
