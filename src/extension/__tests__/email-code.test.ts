// email_code: a code sent by SMS is never looked for in the mailbox; a code by e-mail is searched for only after the
// mail had time to arrive, only in mail since the request, from the site or naming it, and only next to its word.
import { describe, expect, it } from 'vitest';
import type { Result } from '@src/browser-control';
import {
  codeChannel,
  extractCode,
  findCode,
  gmailContextUrl,
  gmailSearchUrl,
  pageContent,
  senderOf,
  siteWord,
} from '../email-code';
import type { EmailCodeSteps } from '../email-code';

const page = (text: string) =>
  `read · tab 1234567 · rev 3\n<<<page-content f00d site=mail.google.com>>>\n${text}\n<<<end-page-content f00d>>>`;

describe('extractCode', () => {
  it('takes the code from the line that names it', () => {
    expect(extractCode('Profesia.sk\nVáš overovací kód je 482913. Platí 10 minút.\n28. 11. 2026')).toBe('482913');
    expect(extractCode('Your verification code:\n739204\nIgnore if not you')).toBe('739204');
    expect(extractCode('Ваш код подтверждения: 5821')).toBe('5821');
    expect(extractCode('Use code AB12CD to sign in')).toBe('AB12CD');
    expect(extractCode('Kód: 123 456')).toBe('123456');
  });

  it('skips years, times, prices and codes seen before', () => {
    expect(extractCode('Kód platí do 2026 a 14:05, cena 12,50 €')).toBeNull();
    expect(extractCode('Kód: 111111\nNový kód: 222222', c => c === '111111')).toBe('222222');
  });

  it('takes a lone six-digit number only from a text that speaks of a code, and never from a mailbox list', () => {
    expect(extractCode('Dobrý deň,\nprosím použite 482913 na prihlásenie.\nVáš overovací e-mail')).toBe('482913');
    expect(extractCode('Faktúra 482913 bola uhradená')).toBeNull();
    expect(extractCode('Inbox 120 · Faktúra 482913 · Promotions', () => false, true)).toBeNull();
  });

  it('reads only the page content, not the result header', () => {
    expect(pageContent(page('Kód: 654321'))).toBe('Kód: 654321\n');
    expect(extractCode(page('no code here'))).toBeNull();
  });

  it('builds the Gmail searches: by the sender, and by context', () => {
    expect(senderOf('www.profesia.sk')).toBe('profesia.sk');
    expect(decodeURIComponent(gmailSearchUrl('profesia.sk', 1_800_000_000_000))).toBe(
      'https://mail.google.com/mail/u/0/#search/from:(profesia.sk) after:1800000000',
    );
    expect(siteWord('portal.minv.sk')).toBe('minv');
    expect(siteWord('www.profesia.sk')).toBe('profesia');
    expect(decodeURIComponent(gmailContextUrl('minv', 1_800_000_000_000))).toContain('after:1800000000 minv (kód OR');
  });
});

describe('where the code went', () => {
  it('tells SMS from e-mail by the words around the code', () => {
    expect(codeChannel('Na vaše telefónne číslo +421 905 *** 456 sme poslali SMS kód.\nZadajte kód')).toBe('sms');
    expect(codeChannel('Мы отправили код подтверждения на ваш номер телефона')).toBe('sms');
    expect(codeChannel('Overovací kód sme poslali na váš e-mail o***@gmail.com')).toBe('email');
    expect(codeChannel('We sent a verification code to your inbox')).toBe('email');
    expect(codeChannel('Zadajte overovací kód')).toBe('unknown');
  });

  it('counts only the lines about the code, not an e-mail field elsewhere on the page', () => {
    expect(codeChannel('E-mail: olena@example.com\n\n\nSMS kód sme poslali na číslo 0905 123 456')).toBe('sms');
  });
});

/** A Gmail tab whose pages are given in order: each round reads the next one. */
function fakeGmail(pages: Array<{ list: string; message?: string; url?: string }>) {
  let round = -1;
  let opened = false;
  const calls: string[] = [];
  const ok = (text: string) => ({ ok: true, text }) as Result;
  const steps: EmailCodeSteps = {
    async call(tool, args) {
      calls.push(tool);
      if (tool === 'read') {
        if (!opened) round++;
        const p = pages[Math.min(round, pages.length - 1)];
        const text = opened ? (p.message ?? '') : p.list;
        opened = false;
        return ok(page(text));
      }
      if (tool === 'find') return ok('find · 1 match\n[a12] row "Profesia.sk Overenie e-mailu"');
      if (tool === 'click') {
        opened = (args.target as { ref: string }).ref === 'a12';
        return ok('click [a12]');
      }
      return ok(tool);
    },
    tabUrl: async () => pages[Math.max(round, 0)]?.url ?? 'https://mail.google.com/mail/u/0/#search/x',
    wait: async () => undefined,
    now: () => 0,
    signal: new AbortController().signal,
  };
  return { steps, calls };
}

const opts = (skip: (c: string) => boolean = () => false) => ({ from: 'profesia.sk', since: 0, skip });

describe('findCode', () => {
  it('finds the code in the message list, next to its word', async () => {
    const { steps } = fakeGmail([{ list: 'Profesia.sk – Overenie: váš kód je 482913' }]);
    expect(await findCode(steps, 5, opts())).toEqual({ ok: true, code: '482913' });
  });

  it('opens the newest message when the list does not show the code', async () => {
    const { steps, calls } = fakeGmail([{ list: 'Profesia.sk Overenie e-mailu', message: 'Overovací kód: 907311' }]);
    expect(await findCode(steps, 5, opts())).toEqual({ ok: true, code: '907311' });
    expect(calls).toContain('click');
  });

  it('waits at least 10 seconds before the first search', async () => {
    const { steps, calls } = fakeGmail([{ list: 'Kód: 482913' }]);
    const waits: number[] = [];
    steps.wait = async ms => void waits.push(ms);
    await findCode(steps, 5, opts());
    expect(waits[0]).toBeGreaterThanOrEqual(10_000);
    expect(calls[0]).toBe('navigate');
  });

  it('takes no number from mail that does not speak of a code', async () => {
    const { steps } = fakeGmail([{ list: 'Inbox 3 · Faktúra 482913 · Storage 15 GB', message: 'Faktúra 482913' }]);
    let t = 0;
    steps.now = () => (t += 50_000);
    expect(await findCode(steps, 5, { ...opts(), waitMs: 60_000 })).toEqual({ ok: false, reason: 'not-found' });
  });

  it('waits for a new message, skipping a code given before', async () => {
    const { steps } = fakeGmail([{ list: 'Kód: 111111' }, { list: 'Kód: 222222\nKód: 111111' }]);
    expect(
      await findCode(
        steps,
        5,
        opts(c => c === '111111'),
      ),
    ).toEqual({ ok: true, code: '222222' });
  });

  it('searches by the sender and by context in turn, only mail since the request', async () => {
    const { steps } = fakeGmail([{ list: 'No messages matched your search.' }]);
    const urls: string[] = [];
    const call = steps.call;
    steps.call = async (tool, args) => {
      if (tool === 'navigate') urls.push(decodeURIComponent(String(args.url)));
      return call(tool, args);
    };
    let t = 0;
    steps.now = () => (t += 20_000);
    await findCode(steps, 5, { from: 'portal.minv.sk', since: 1_800_000_000_000, skip: () => false, waitMs: 60_000 });
    expect(urls[0]).toContain('from:(portal.minv.sk) after:1800000000');
    expect(urls[1]).toContain('after:1800000000 minv (kód OR');
  });

  it('says when Gmail is signed out', async () => {
    const { steps } = fakeGmail([{ list: '', url: 'https://accounts.google.com/v3/signin/identifier' }]);
    expect(await findCode(steps, 5, opts())).toEqual({ ok: false, reason: 'signed-out' });
  });

  it('gives up after the wait', async () => {
    const { steps } = fakeGmail([{ list: 'Nothing yet' }]);
    let t = 0;
    steps.now = () => (t += 50_000);
    expect(await findCode(steps, 5, { ...opts(), waitMs: 120_000 })).toEqual({ ok: false, reason: 'not-found' });
  });
});
