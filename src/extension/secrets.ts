import { siteOf } from '@src/browser-control';
import type { Result, Session } from '@src/browser-control';

const PLACEHOLDER = /\{\{secret:([a-z][a-z0-9_]{0,39})\}\}/;
const EXACT = /^\{\{secret:([a-z][a-z0-9_]{0,39})\}\}$/;

export const placeholder = (key: string) => `{{secret:${key}}}`;

export type SecretKind = 'password' | 'code';

interface Secret {
  value: string;
  kind: SecretKind;
  site?: string;
}

export class SecretVault {
  #secrets = new Map<string, Secret>();

  #seen = new Set<string>();

  put(key: string, value: string, kind: SecretKind = 'password', site?: string): void {
    this.#secrets.set(key, { value, kind, ...(site ? { site } : {}) });
    if (kind === 'code') this.#seen.add(value);
  }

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

  redactResult(result: Result): Result {
    if (!this.#secrets.size) return result;
    const data = result.data === undefined ? undefined : JSON.parse(this.redact(JSON.stringify(result.data)));
    return { ...result, text: this.redact(result.text), ...(data !== undefined ? { data } : {}) };
  }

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

async function tabUrl(session: Session, args: Record<string, unknown>): Promise<string> {
  const target = args.target as { ref?: unknown } | undefined;
  const fromRef = typeof target?.ref === 'string' ? session.controller.registry.get(target.ref)?.tabId : undefined;
  const tabId = fromRef ?? (typeof args.tabId === 'number' ? args.tabId : session.activeTabId);
  if (tabId == null) return '';
  return (await chrome.tabs.get(tabId).catch(() => undefined))?.url ?? '';
}
