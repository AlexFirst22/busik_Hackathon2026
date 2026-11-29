export interface CaughtFile {
  tabId: number;
  url: string;
  name: string;
  mimeType: string;
  base64: string;
  bytes: number;
  attachment: boolean;
}

const FILE_TYPE = /^(application\/(?!xhtml|json|javascript|x-www-form|xml)|image\/|text\/csv)/i;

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

export const MAX_CAUGHT_FILE = 50 * 1024 * 1024;

export function responseBase64(body: { body: string; base64Encoded: boolean }): string {
  if (body.base64Encoded) return body.body;
  const bytes = new TextEncoder().encode(body.body);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function base64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - padding;
}
