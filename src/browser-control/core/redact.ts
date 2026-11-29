export function redacted(value: string): string {
  return `‹redacted, ${value.length} character${value.length === 1 ? '' : 's'}›`;
}

function redactValue(value: unknown): unknown {
  if (typeof value === 'string') return redacted(value);
  if (Array.isArray(value)) return value.map(v => (typeof v === 'string' ? redacted(v) : v));
  return value;
}

function redactExpect(expect: unknown): unknown {
  if (!expect || typeof expect !== 'object' || !('value' in expect)) return expect;
  return { ...expect, value: redactValue((expect as { value: unknown }).value) };
}

export function redactArgs(tool: string, args: unknown): unknown {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  const out: Record<string, unknown> = { ...(args as Record<string, unknown>) };
  if ('expect' in out) out.expect = redactExpect(out.expect);
  if (tool === 'set' && 'value' in out) out.value = redactValue(out.value);
  if (tool === 'type' && 'text' in out) out.text = redactValue(out.text);
  if (tool === 'handle_dialog' && 'promptText' in out) out.promptText = redactValue(out.promptText);
  if (tool === 'fill_form' && Array.isArray(out.fields)) {
    out.fields = out.fields.map(f =>
      f && typeof f === 'object' && 'value' in f ? { ...f, value: redactValue((f as { value: unknown }).value) } : f,
    );
  }
  return out;
}

export const MIN_FILTERED_SECRET = 6;
const MAX_SECRETS = 500;

export function rememberSecret(secrets: Set<string>, value: string): void {
  const text = value.replace(/\s+/g, ' ').trim();
  if (text.length < MIN_FILTERED_SECRET) return;
  secrets.delete(text);
  secrets.add(text);
  while (secrets.size > MAX_SECRETS) secrets.delete(secrets.values().next().value!);
}

export function maskSecrets<T>(value: T, secrets: ReadonlySet<string>, mask: string): T {
  if (!secrets.size) return value;
  const list = [...secrets].sort((a, b) => b.length - a.length);
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === 'string') {
      if (key === 'base64') return v;
      let out = v;
      for (const secret of list) if (out.includes(secret)) out = out.split(secret).join(mask);
      return out;
    }
    if (Array.isArray(v)) return v.map(item => walk(item));
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
      return Object.fromEntries(Object.entries(v).map(([k, item]) => [k, walk(item, k)]));
    }
    return v;
  };
  return walk(value) as T;
}
