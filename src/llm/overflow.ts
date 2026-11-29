import { MAX_CONTEXT_WINDOW } from './catalogue';
import { errorText, getApiCallStatusCode } from './errors';

const OVERFLOW_PATTERNS: RegExp[] = [
  /prompt is too long/i,
  /input is too long/i,
  /exceeds the context window/i,
  /maximum context length is \d+/i,
  /context[_ ]length[_ ]exceeded/i,
  /input token count.*exceeds the maximum/i,
  /exceeds the maximum number of tokens/i,
  /maximum prompt length is \d+/i,
  /reduce the length of the messages/i,
  /exceeds the available context size/i,
  /greater than the context length/i,
  /context (window|length) (exceeds|exceeded)/i,
  /prompt too long/i,
  /exceeded max context length/i,
  /too many tokens/i,
  /token limit (exceeded|reached)/i,
  /request too large/i,
  /exceeds the limit of \d+ tokens/i,
  /exceeds? (the )?context limit/i,
];

export function isContextOverflow(error: unknown): boolean {
  const status = getApiCallStatusCode(error);
  if (status === 413) return true;
  const text = errorText(error);
  return OVERFLOW_PATTERNS.some(pattern => pattern.test(text));
}

export function isSilentOverflow(reportedInput: number | undefined, contextWindow: number): boolean {
  return reportedInput !== undefined && contextWindow > 0 && reportedInput > contextWindow;
}

const STATED_LIMIT: RegExp[] = [/maximum context length is (\d+)/i, /maximum prompt length is (\d+)/i];

export function statedContextLimit(text: string): number | undefined {
  for (const pattern of STATED_LIMIT) {
    const n = Number(pattern.exec(text)?.[1]);
    if (Number.isInteger(n) && n >= 1000 && n <= MAX_CONTEXT_WINDOW) return n;
  }
  return undefined;
}
