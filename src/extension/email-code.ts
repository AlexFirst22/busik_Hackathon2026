import type { Result } from '@src/browser-control';

export const WAIT_MS = 120_000;
export const POLL_MS = 7_000;
export const FIRST_WAIT_MS = 10_000;

const NEAR =
  /(k[oó]d|code|код|pin\b|overovac|overenie|verif|potvrd|confirm|подтвер|jednorazov|one.?time|otp|heslo|пароль|token|zugang|best[aä]tig)/i;

const CODE = /(?<![\w/-]|\w[.,:])(?:\d{4,8}|(?=[A-Z0-9-]*\d)[A-Z0-9]{5,8}|\d{3}[ -]\d{3})(?![\w/-]|[.,:]\w)/g;

const SIX = /(?<![\w/-]|\w[.,:])\d{6}(?![\w/-]|[.,:]\w)/g;

const YEAR = /^(19|20)\d\d$/;

export function extractCode(
  text: string,
  skip: (code: string) => boolean = () => false,
  strict = false,
): string | null {
  text = pageContent(text);
  const lines = text.split(/\r?\n|(?<=[.!?])\s+/);
  const pick = (line: string): string | null => {
    for (const m of line.matchAll(CODE)) {
      const code = m[0].replace(/[ -]/g, '');
      if (YEAR.test(code) || skip(code)) continue;
      return code;
    }
    return null;
  };
  for (let i = 0; i < lines.length; i++) {
    if (!NEAR.test(lines[i])) continue;
    const found = pick(lines[i]) ?? (lines[i + 1] !== undefined ? pick(lines[i + 1]) : null);
    if (found) return found;
  }
  if (strict || !NEAR.test(text)) return null;
  for (const m of text.matchAll(SIX)) if (!skip(m[0])) return m[0];
  return null;
}

const SMS = /\bsms\b|смс|text message|mobil|telef[oó]n|phone|na (va[šs]e |v[áa][šs] )?[čc][íi]slo|телефон|номер/i;
const MAIL = /e-?mail|\bmail\b|schr[áa]nk|inbox|po[šs]t[uy]|почт|пошт|ел\. ?адрес/i;

export function codeChannel(text: string): 'sms' | 'email' | 'unknown' {
  const lines = pageContent(text).split(/\r?\n|(?<=[.!?])\s+/);
  let sms = false;
  let mail = false;
  lines.forEach((line, i) => {
    if (!NEAR.test(line)) return;
    const around = [lines[i - 1] ?? '', line, lines[i + 1] ?? ''].join(' ');
    sms ||= SMS.test(around);
    mail ||= MAIL.test(around);
  });
  return sms && !mail ? 'sms' : mail && !sms ? 'email' : 'unknown';
}

export function pageContent(text: string): string {
  const parts = [...text.matchAll(/<<<page-content[^>]*>>>\n?([\s\S]*?)<<<end-page-content[^>]*>>>/g)].map(m => m[1]);
  return parts.length ? parts.join('\n') : text;
}

export function gmailSearchUrl(from: string, since: number): string {
  const term = from.includes(' ') ? `"${from}"` : from;
  const query = `from:(${term}) after:${Math.floor(since / 1000)}`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query)}`;
}

export function gmailContextUrl(word: string, since: number): string {
  const query = `after:${Math.floor(since / 1000)} ${word} (kód OR kod OR code OR код OR overovací OR overenie OR verification OR potvrdenie)`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query)}`;
}

export function siteWord(domain: string): string {
  const parts = domain
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.');
  return (parts.length >= 2 ? parts[parts.length - 2] : parts[0]) ?? '';
}

export function senderOf(site: string): string {
  return site.replace(/^www\./, '');
}

export interface EmailCodeSteps {
  call(tool: string, args: Record<string, unknown>): Promise<Result>;
  tabUrl(tabId: number): Promise<string>;
  wait(ms: number): Promise<void>;
  now(): number;
  signal: AbortSignal;
}

export type EmailCodeOutcome =
  | { ok: true; code: string }
  | { ok: false; reason: 'signed-out' | 'not-found' | 'cancelled' | 'failed'; detail?: string };

export interface FindOptions {
  from: string;
  skip: (code: string) => boolean;
  since: number;
  firstWaitMs?: number;
  waitMs?: number;
}

export async function findCode(
  steps: EmailCodeSteps,
  gmailTab: number,
  { from, skip, since, firstWaitMs = FIRST_WAIT_MS, waitMs = WAIT_MS }: FindOptions,
): Promise<EmailCodeOutcome> {
  const until = steps.now() + firstWaitMs + waitMs;
  const word = from.includes(' ') ? '' : siteWord(from);
  const searches = [gmailSearchUrl(from, since), ...(word.length >= 3 ? [gmailContextUrl(word, since)] : [])];
  for (let round = 0; ; round++) {
    if (steps.signal.aborted) return { ok: false, reason: 'cancelled' };
    await steps.wait(round === 0 ? firstWaitMs : POLL_MS);
    if (steps.signal.aborted) return { ok: false, reason: 'cancelled' };
    await steps.call('navigate', { tabId: gmailTab, url: searches[round % searches.length] });
    await steps.wait(2_500);
    const url = await steps.tabUrl(gmailTab);
    if (
      /^https:\/\/accounts\.google\.com\//.test(url) ||
      /mail\.google\.com\/mail\/.*(ServiceLogin|signin)/.test(url)
    ) {
      return { ok: false, reason: 'signed-out' };
    }
    const list = await steps.call('read', { tabId: gmailTab, format: 'text', maxChars: 30_000 });
    if (list.ok && !/no messages matched|nenašli sa žiadne|žiadne správy|ничего не найдено/i.test(list.text)) {
      const code = extractCode(list.text, skip, true);
      if (code) return { ok: true, code };
      const rows = await steps.call('find', { tabId: gmailTab, role: 'row', limit: 3 });
      const ref = /\[([a-z]\d+)\]/i.exec(rows.text)?.[1];
      if (ref) {
        const opened = await steps.call('click', { target: { ref } });
        if (opened.ok) {
          await steps.wait(1_500);
          const message = await steps.call('read', { tabId: gmailTab, format: 'text', maxChars: 30_000 });
          const inMessage = message.ok ? extractCode(message.text, skip) : null;
          if (inMessage) return { ok: true, code: inMessage };
        }
      }
    }
    if (steps.now() >= until) return { ok: false, reason: 'not-found' };
  }
}
