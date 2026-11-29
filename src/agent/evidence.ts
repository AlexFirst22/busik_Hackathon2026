// Proof of success. done(success) after work on pages carries `evidence`: text copied from the page that shows the goal
// is reached (a confirmation, the dates found, a booking number). The loop accepts it only when the text really is on
// a page the run saw, the last page action did not fail unchecked, the plan is finished, and the page is not an error
// page. Otherwise success is refused with the reasons, and the agent goes on or reports partial or failed.

/** Shorter evidence proves nothing: "OK" or "Done" is on every page. */
export const MIN_EVIDENCE = 8;

/** Text compared without case, quote marks, or differences in spacing. */
export function normalized(text: string): string {
  return text
    .toLowerCase()
    .replace(/[«»“”„"'‚‘’`]/g, '')
    .replace(/[\s\u00a0\u202f]+/g, ' ')
    .trim();
}

/**
 * Whether the evidence is in one of the texts the run saw: as a whole, or, for evidence of several lines (a heading
 * and the dates under it), each line in the same text, since the page's outline puts its own words between them.
 */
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

/** Whole words or phrases, in any script: `\b` knows only ASCII letters. */
const words = (alternatives: string) => new RegExp(`(?<![\\p{L}\\d])(?:${alternatives})(?![\\p{L}\\d])`, 'iu');

/** An HTTP error's code: the title starts with it ("404", "HTTP 500 –"), or it stands next to an error word. */
const ERROR_CODE =
  /(?:^\s*(?:http\s*)?|(?:error|chyba|fehler|błąd|ошибка|помилка)\s*[:\-–—]?\s*)(?:40[0134]|50[0234])(?!\d)/iu;

/**
 * Words that say the page is an error, in the languages of the sites the users meet. Whole words only, so pages about
 * errors or invalid documents ("Overenie neplatných dokladov", "Časté chyby v žiadosti") are not error pages, and no
 * bare number counts ("Formulár 401", "Izba 500").
 */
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

/** A page title that says the page is an error: an HTTP error code, or an error word in the users' languages. */
export function looksLikeError(title: string): boolean {
  return ERROR_CODE.test(title) || ERROR_WORDS.test(title);
}

/** What the run proved, for the run's end and the saved sites. */
export interface Evidence {
  quote: string;
  url: string;
  title: string;
}

/** The refusal of done(success), with each reason on its own line. */
export function proofRefusal(reasons: string[]): string {
  return [
    'refused: done(success) needs proof that the goal is reached.',
    ...reasons.map(r => `- ${r}`),
    'Fix what is missing and call done again with evidence copied from the page; if the goal was not reached, call done with "partial" or "failed" and say honestly what is missing.',
  ].join('\n');
}
