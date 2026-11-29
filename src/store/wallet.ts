import { createStorage } from './storage';
import { FIELD_KEY, isSecretField, saveToProfile } from './profile';

export const DOC_KINDS = ['certificate', 'diploma', 'language', 'residence', 'insurance', 'work', 'other'] as const;
export type DocKind = (typeof DOC_KINDS)[number];

export interface WalletField {
  key: string;
  label: string;
  value: string;
}

export interface WalletDoc {
  id: string;
  kind: DocKind;
  title: string;
  fields: WalletField[];
  issued?: string;
  expires?: string;
  thumb?: string;
  addedAt: string;
  updatedAt: string;
}

export const WALLET_KEY = 'nb.wallet';
export const walletStorage = createStorage<WalletDoc[]>(WALLET_KEY, [], { liveUpdate: true });

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isoDate(text: string | undefined): string | undefined {
  const t = (text ?? '').trim();
  if (DATE.test(t)) return t;
  const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(t);
  if (!m) return undefined;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return Number.isNaN(Date.parse(iso)) ? undefined : iso;
}

export function fieldKey(raw: string): string {
  const key = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, 'f_$1')
    .slice(0, 40);
  return FIELD_KEY.test(key) ? key : 'field';
}

export function cleanDoc(
  doc: Omit<WalletDoc, 'id' | 'addedAt' | 'updatedAt'>,
): Omit<WalletDoc, 'id' | 'addedAt' | 'updatedAt'> {
  const seen = new Set<string>();
  const fields: WalletField[] = [];
  for (const f of doc.fields) {
    let key = fieldKey(f.key || f.label);
    const value = f.value.trim().slice(0, 500);
    if (!value || isSecretField(key, f.label)) continue;
    for (let n = 2; seen.has(key); n++) key = `${key.slice(0, 36)}_${n}`;
    seen.add(key);
    fields.push({ key, label: (f.label || key).trim().slice(0, 80), value });
  }
  return {
    kind: (DOC_KINDS as readonly string[]).includes(doc.kind) ? doc.kind : 'other',
    title: doc.title.trim().slice(0, 120) || 'Document',
    fields,
    ...(isoDate(doc.issued) ? { issued: isoDate(doc.issued) } : {}),
    ...(isoDate(doc.expires) ? { expires: isoDate(doc.expires) } : {}),
    ...(doc.thumb ? { thumb: doc.thumb } : {}),
  };
}

export async function addDoc(doc: Omit<WalletDoc, 'id' | 'addedAt' | 'updatedAt'>, now = new Date()): Promise<string> {
  const clean = cleanDoc(doc);
  const at = now.toISOString();
  const id = `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await walletStorage.set(list => [{ id, ...clean, addedAt: at, updatedAt: at }, ...list]);
  await saveToProfile(clean.fields);
  return id;
}

export async function removeDoc(id: string): Promise<void> {
  await walletStorage.set(list => list.filter(d => d.id !== id));
}

export function walletLines(docs: WalletDoc[], max = 12): string[] {
  return docs.slice(0, max).map(d => {
    const title = d.title.replace(/[«»<>\n]/g, ' ').slice(0, 80);
    const dates = [d.issued ? `issued ${d.issued}` : '', d.expires ? `valid until ${d.expires}` : '']
      .filter(Boolean)
      .join(', ');
    return `- «${title}» (${d.kind}${dates ? `, ${dates}` : ''}): ${d.fields.map(f => f.key).join(', ')}`;
  });
}
