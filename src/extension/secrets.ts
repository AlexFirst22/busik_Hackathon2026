// The secret vault: passwords and one-time codes the user typed into a `request_fields` form, and codes read from the
// user's e-mail (`email_code`). The model never sees them: it gets a placeholder, `{{secret:password}}`, and writes
// that into a page's field with `set` or `type`. The layer port puts the real value in (a password only into a
// password or code field, a code into a text field: the layer's gate checks that), only on the site the secret is for,
// and takes it out of every result the model reads. Kept in memory for the browser
// session only, per conversation; never written to storage.
import { siteOf } from '@src/browser-control';
import type { Result, Session } from '@src/browser-control';

const PLACEHOLDER = /\{\{secret:([a-z][a-z0-9_]{0,39})\}\}/;
const EXACT = /^\{\{secret:([a-z][a-z0-9_]{0,39})\}\}$/;

export const placeholder = (key: string) => `{{secret:${key}}}`;

export type SecretKind = 'password' | 'code';

interface Secret {
  value: string;
  kind: SecretKind;
  /** The site it was first typed on; later uses must be on the same site. */
  site?: string;
}

export class SecretVault {
  #secrets = new Map<string, Secret>();

  /** Codes this vault held before, so `email_code` with `fresh` can skip one the site already refused. */
  #seen = new Set<string>();

  /** A new secret; without `site`, it is for the site it is first used on. */
  put(key: string, value: string, kind: SecretKind = 'password', site?: string): void {
    this.#secrets.set(key, { value, kind, ...(site ? { site } : {}) });
    if (kind === 'code') this.#seen.add(value);
  }

  /** Whether this code was given before in this conversation. */
  seen(value: string): boolean {
    return this.#seen.has(value);
  }

  get size(): number {
    return this.#secrets.size;
  }

  clear(): void {
    this.#secrets.clear();
    this.#seen.clear();
  }

  /** Every secret value in `text` becomes its placeholder; values shorter than 4 characters are left alone. */
  redact(text: string): string {
    let out = text;
    for (const [key, s] of [...this.#secrets].sort((a, b) => b[1].value.length - a[1].value.length)) {
      if (s.value.length < 4) continue;
      out = out.split(s.value).join(placeholder(key));
      const json = JSON.stringify(s.value).slice(1, -1);
      if (json !== s.value) out = out.split(json).join(placeholder(key));
    }
    return out;
  }

  /** A result with every secret taken out of its text and data. */
  redactResult(result: Result): Result {
    if (!this.#secrets.size) return result;
    const data = result.data === undefined ? undefined : JSON.parse(this.redact(JSON.stringify(result.data)));
    return { ...result, text: this.redact(result.text), ...(data !== undefined ? { data } : {}) };
  }

  /**
   * Runs a layer call. A call that names a secret must be `set` or `type` with the placeholder as its whole value
   * and no submit; the value is put in, and the session allows it into a password or code field for this call only.
   */
  async call(
    session: Session,
    tool: string,
    args: Record<string, unknown>,
    run: (args: Record<string, unknown>) => Promise<Result>,
  ): Promise<Result> {
    if (!PLACEHOLDER.test(JSON.stringify(args))) return this.redactResult(await run(args));
    const field = tool === 'set' ? 'value' : tool === 'type' ? 'text' : null;
    const named = field ? EXACT.exec(String(args[field] ?? '')) : null;
    if (!field || !named || args.submit) {
      return refused(
        'A secret placeholder goes alone as the value of `set` or `text` of `type`, one field per call, without submit. Nothing was sent.',
      );
    }
    const key = named[1];
    const secret = this.#secrets.get(key);
    if (!secret) {
      return refused(
        `There is no secret ${key}. Ask the user for it with request_fields, a field with key ${key} and type "password" or "code". Nothing was sent.`,
      );
    }
    const site = siteOf(await tabUrl(session, args));
    if (secret.site && secret.site !== site) {
      return refused(
        `The secret ${key} was given for ${secret.site}, and this tab is on ${site || 'no site'}. Ask the user again with request_fields if this site needs it. Nothing was sent.`,
      );
    }
    session.secretInput = secret.kind;
    let result: Result;
    try {
      result = await run({ ...args, [field]: secret.value });
    } finally {
      session.secretInput = false;
    }
    if (result.ok && !secret.site) secret.site = site;
    return this.redactResult(result);
  }
}

function refused(reason: string): Result {
  return { ok: false, text: `error INVALID_ARGUMENT (nothing sent)\n${reason}` };
}

/** The address of the tab a call acts on: a ref's own tab, then `tabId`, then the session's active tab. */
async function tabUrl(session: Session, args: Record<string, unknown>): Promise<string> {
  const target = args.target as { ref?: unknown } | undefined;
  const fromRef = typeof target?.ref === 'string' ? session.controller.registry.get(target.ref)?.tabId : undefined;
  const tabId = fromRef ?? (typeof args.tabId === 'number' ? args.tabId : session.activeTabId);
  if (tabId == null) return '';
  return (await chrome.tabs.get(tabId).catch(() => undefined))?.url ?? '';
}
