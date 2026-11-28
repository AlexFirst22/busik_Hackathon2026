// `email_code`: a verification code a site sent by e-mail, read from the user's Gmail by the extension itself. It opens
// Gmail in a new tab of the conversation, searches for the newest message from the site, finds the code in the
// message list or in the newest message, closes the tab and goes back to the tab the agent worked in. The model gets a
// placeholder only: neither the code nor anything else from the mailbox reaches it.
import type { Result } from '@src/browser-control';

/** How long the e-mail may take to arrive, and how often Gmail is searched again. */
export const WAIT_MS = 120_000;
export const POLL_MS = 7_000;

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
 * The first code in a message text, preferring a line that names it ("Váš overovací kód je 482913"), skipping the
 * codes in `skip`. Null when the text holds none.
 */
export function extractCode(text: string, skip: (code: string) => boolean = () => false): string | null {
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
  for (const m of text.matchAll(SIX)) if (!skip(m[0])) return m[0];
  return null;
}

/**
 * Only the page's own text of a layer result: what lies between its content markers, without the markers and the
 * result's header lines (tab ids and revisions are numbers too).
 */
export function pageContent(text: string): string {
  const parts = [...text.matchAll(/<<<page-content[^>]*>>>\n?([\s\S]*?)<<<end-page-content[^>]*>>>/g)].map(m => m[1]);
  return parts.length ? parts.join('\n') : text;
}

/** Only messages that came this recently: an older code is from an earlier attempt. */
export const RECENT_MS = 15 * 60_000;

/**
 * The Gmail search for the messages from a sender (a domain such as profesia.sk, or a name) since `since` (ms), as
 * Gmail's `after:` takes it, in whole seconds.
 */
export function gmailSearchUrl(from: string, since: number): string {
  const term = from.includes(' ') ? `"${from}"` : from;
  const query = `from:(${term}) after:${Math.floor(since / 1000)}`;
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(query)}`;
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

/** Searches Gmail in tab `gmailTab` until a code appears or the wait ends. */
export async function findCode(
  steps: EmailCodeSteps,
  gmailTab: number,
  from: string,
  skip: (code: string) => boolean,
  waitMs = WAIT_MS,
): Promise<EmailCodeOutcome> {
  const until = steps.now() + waitMs;
  const search = gmailSearchUrl(from, steps.now() - RECENT_MS);
  for (let round = 0; ; round++) {
    if (steps.signal.aborted) return { ok: false, reason: 'cancelled' };
    if (round > 0) {
      await steps.wait(POLL_MS);
      if (steps.signal.aborted) return { ok: false, reason: 'cancelled' };
      // Back to the search: Gmail shows a new message there without a reload only sometimes.
      await steps.call('navigate', { tabId: gmailTab, url: search });
    }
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
    if (list.ok) {
      const code = extractCode(list.text, skip);
      if (code) return { ok: true, code };
      // The list shows only the start of each message: open the newest one and read all of it.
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
