export const MIN_EVIDENCE = 8;

export function normalized(text: string): string {
  return text
    .toLowerCase()
    .replace(/[«»“”„"'‚‘’`]/g, '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
}

export function evidenceFound(evidence: string, texts: readonly string[]): boolean {
  const needle = normalized(evidence);
  if (needle.length < MIN_EVIDENCE) return false;
  const parts = evidence
    .split(/\r?\n|\s[|•·]\s/)
    .map(normalized)
    .filter(p => p.length >= 4);
  return texts.some(text => {
    const page = normalized(text);
    return page.includes(needle) || (parts.length > 1 && parts.every(p => page.includes(p)));
  });
}

const words = (alternatives: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alternatives})(?![\\p{L}\\d])`, 'iu');

const ERROR_CODE =
  /(?:^\s*(?:http\s*)?|(?:error|chyba|fehler|błąd|ошибка|помилка)\s*[:\-–—]?\s*)(?:40[0134]|50[0234])(?!\d)/iu;

const ERROR_WORDS = words(
  [
    'error',
    'not found',
    'access denied',
    'forbidden',
    'service unavailable',
    'chyba',
    'nenájdené',
    'nebola nájdená',
    'sa nenašla',
    'prístup zamietnutý',
    'nenalezeno',
    'nebyla nalezena',
    'ошибка',
    'не найдена',
    'не найдено',
    'доступ запрещ[её]н',
    'помилка',
    'не знайдено',
    'fehler',
    'nicht gefunden',
    'zugriff verweigert',
    'błąd',
    'nie znaleziono',
  ].join('|'),
);

export function looksLikeError(title: string): boolean {
  return ERROR_CODE.test(title) || ERROR_WORDS.test(title);
}

export interface Evidence {
  quote: string;
  url: string;
  title: string;
}

export function proofRefusal(reasons: string[]): string {
  return [
    'refused: done(success) needs proof that the goal is reached.',
    ...reasons.map(r => `- ${r}`),
    'Fix what is missing and call done again with evidence copied from the page; if the goal was not reached, call done with "partial" or "failed" and say honestly what is missing.',
  ].join('\n');
}
