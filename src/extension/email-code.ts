// `email_code`: a verification code a site sent by e-mail, read from the user's Gmail by the extension itself. First the
// page is read for where the code went: a code sent by SMS is never looked for in the mailbox. The user is asked before
// Gmail opens. Then it opens Gmail in a new tab of the conversation, waits at least 10 seconds for the message, searches
// for mail that came after the request, from the site or naming it, finds the code next to the word for it, closes the
// tab and goes back to the tab the agent worked in. The model gets a placeholder only: neither the code nor anything
// else from the mailbox reaches it.
import type { Result } from '@src/browser-control';

/** How long the e-mail may take to arrive, how often Gmail is searched again, and the wait before the first search. */
export const WAIT_MS = 120_000;
export const POLL_MS = 7_000;
export const FIRST_WAIT_MS = 10_000;

/** Words that sit next to a code, in the languages of the sites the users meet. */
const NEAR =
  /(k[oó]d|code|код|pin\b|overovac|overenie|verif|potvrd|confirm|подтвер|jednorazov|one.?time|otp|heslo|пароль|token|zugang|best[aä]tig)/i;

/** A code: 4 to 8 digits, or 5 to 8 capitals and digits with at least one digit. */
const CODE = /(?<![\w/-]|\w[.,:])(?:\d{4,8}|(?=[A-Z0-9-]*\d)[A-Z0-9]{5,8}|\d{3}[ -]\d{3})(?![\w/-]|[.,:]\w)/g;

/** Six digits standing alone: a sentence's full stop may follow, a decimal or a time may not. */
const SIX = /(?<![\w/-]|\w[.,:])\d{6}(?![\w/-]|[.,:]\w)/g;

/** A number that is a year, not a code. */
const YEAR = /^(19|20)\d\d$/;

/**
 * The first code in a message text, from a line that names it ("Váš overovací kód je 482913") or the line after it,
 * skipping the codes in `skip`. A six-digit number elsewhere counts only when the text speaks of a code, and never in
 * `strict` mode (a mailbox's list, where other mail and Gmail's own numbers are). Null when the text holds none.
 */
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
  // A line with a code word first, then the line after it ("Your code:\n482913"), then a six-digit number anywhere.
  for (let i = 0; i < lines.length; i++) {
    if (!NEAR.test(lines[i])) continue;
    const found = pick(lines[i]) ?? (lines[i + 1] !== undefined ? pick(lines[i + 1]) : null);
    if (found) return found;
  }
  if (strict || !NEAR.test(text)) return null;
  for (const m of text.matchAll(SIX)) if (!skip(m[0])) return m[0];
  return null;
}

/** Words that say a code goes to the phone, and words that say it goes to the mailbox. */
const SMS = /\bsms\b|смс|text message|mobil|telef[oó]n|phone|na (va[šs]e |v[áa][šs] )?[čc][íi]slo|телефон|номер/i;
const MAIL = /e-?mail|\bmail\b|schr[áa]nk|inbox|po[šs]t[uy]|почт|пошт|ел\. ?адрес/i;

/**
 * Where a page says its code went: by SMS, by e-mail, or not said. Only the lines that speak of a code count, with the
 * lines around them; a page whose words point both ways says nothing.
 */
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

/**
 * Only the page's own text of a layer result: what lies between its content markers, without the markers and the
 * result's header lines (tab ids and revisions are numbers too).
 */
export function pageContent(text: string): string {
  const parts = [...text.matchAll(/<<<page-content[^>]*>>>\n?([\s\S]*?)<<<end-page-content[^>]*>>>/g)].map(m => m[1]);
  return parts.length ? parts.join('\n') : text;
}

/**
 * The Gmail search for the messages from a sender (a domain such as profesia.sk, or a name) since `since` (ms), as
 * Gmail's `after:` takes it, in whole seconds.
 */
export function gmailSearchUrl(from: string, since: number): string {
  const term = from.includes(' ') ? `"${from}"` : from;
  const query = `from:(${term}) after:${Math.floor(since / 1000)}`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query)}`;
}

/**
 * The Gmail search by context, for mail that comes from another sender than the site: messages since `since` that
 * name the site and speak of a code.
 */
export function gmailContextUrl(word: string, since: number): string {
  const query = `after:${Math.floor(since / 1000)} ${word} (kód OR kod OR code OR код OR overovací OR overenie OR verification OR potvrdenie)`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query)}`;
}

/** The site's own name in a domain, as mail names it: `portal.minv.sk` → `minv`, `profesia.sk` → `profesia`. */
export function siteWord(domain: string): string {
  const parts = domain
    .toLowerCase()
    .replace(/^www\./, '')
    .split('.');
  return (parts.length >= 2 ? parts[parts.length - 2] : parts[0]) ?? '';
}

/** The domain a site's mail usually comes from: `www.profesia.sk` → `profesia.sk`. */
export function senderOf(site: string): string {
  return site.replace(/^www\./, '');
}

export interface EmailCodeSteps {
  /** A layer call in the conversation's session. */
  call(tool: string, args: Record<string, unknown>): Promise<Result>;
  /** The address of a tab now. */
  tabUrl(tabId: number): Promise<string>;
  wait(ms: number): Promise<void>;
  now(): number;
  signal: AbortSignal;
}

export type EmailCodeOutcome =
  | { ok: true; code: string }
  | { ok: false; reason: 'signed-out' | 'not-found' | 'cancelled' | 'failed'; detail?: string };

export interface FindOptions {
  /** The site's domain or the sender the agent gave. */
  from: string;
  /** Codes given before, never given again. */
  skip: (code: string) => boolean;
  /** Only mail since this time (ms): the moment the code was asked for, a little before. */
  since: number;
  /** The wait before the first search: the message needs time to arrive. */
  firstWaitMs?: number;
  waitMs?: number;
}

/**
 * Searches Gmail in tab `gmailTab` until a code appears or the wait ends: first after `firstWaitMs`, then every few
 * seconds, by the sender and by context in turn. The code is taken only next to the word for it.
 */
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
    // The message takes a moment to arrive: the first search waits for it, the next ones wait less.
    await steps.wait(round === 0 ? firstWaitMs : POLL_MS);
    if (steps.signal.aborted) return { ok: false, reason: 'cancelled' };
    await steps.call('navigate', { tabId: gmailTab, url: searches[round % searches.length] });
    // Gmail draws its list a moment after the page loads.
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
      // A snippet in the list may show the code next to its word.
      const code = extractCode(list.text, skip, true);
      if (code) return { ok: true, code };
      // Otherwise the newest message of the search, read whole.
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
