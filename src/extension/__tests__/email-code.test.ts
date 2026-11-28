import { describe, expect, it } from 'vitest';
import type { Result } from '@src/browser-control';
import { extractCode, findCode, gmailSearchUrl, pageContent, senderOf } from '../email-code';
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

  it('reads only the page content, not the result header', () => {
    expect(pageContent(page('Kód: 654321'))).toBe('Kód: 654321\n');
    expect(extractCode(page('no code here'))).toBeNull();
  });

  it('builds the Gmail search for recent mail from the site', () => {
    expect(senderOf('www.profesia.sk')).toBe('profesia.sk');
    const url = gmailSearchUrl('profesia.sk', 1_800_000_000_000);
    expect(decodeURIComponent(url)).toBe(
      'https://mail.google.com/mail/u/0/#search/from:(profesia.sk) after:1800000000',
    );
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

describe('findCode', () => {
  it('finds the code in the message list', async () => {
    const { steps } = fakeGmail([{ list: 'Profesia.sk – Overenie: váš kód je 482913' }]);
    expect(await findCode(steps, 5, 'profesia.sk', () => false)).toEqual({ ok: true, code: '482913' });
  });

  it('opens the newest message when the list does not show the code', async () => {
    const { steps, calls } = fakeGmail([{ list: 'Profesia.sk Overenie e-mailu', message: 'Overovací kód: 907311' }]);
    expect(await findCode(steps, 5, 'profesia.sk', () => false)).toEqual({ ok: true, code: '907311' });
    expect(calls).toContain('click');
  });

  it('waits for a new message, skipping a code given before', async () => {
    const { steps } = fakeGmail([{ list: 'Kód: 111111' }, { list: 'Kód: 222222\nKód: 111111' }]);
    expect(await findCode(steps, 5, 'profesia.sk', c => c === '111111')).toEqual({ ok: true, code: '222222' });
  });

  it('says when Gmail is signed out', async () => {
    const { steps } = fakeGmail([{ list: '', url: 'https://accounts.google.com/v3/signin/identifier' }]);
    expect(await findCode(steps, 5, 'profesia.sk', () => false)).toEqual({ ok: false, reason: 'signed-out' });
  });

  it('gives up after the wait', async () => {
    const { steps } = fakeGmail([{ list: 'Nothing yet' }]);
    let t = 0;
    steps.now = () => (t += 50_000);
    expect(await findCode(steps, 5, 'profesia.sk', () => false, 120_000)).toEqual({ ok: false, reason: 'not-found' });
  });
});
