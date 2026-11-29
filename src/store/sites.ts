// The sites that worked: after a run whose success the loop checked against the page, the page where the goal was
// reached is kept under its country (by the address's domain, else the country the user is in). The same page for the
// same task is counted, not added again. The agent gets the user's country's list, so next time it goes straight to a
// page that worked; Settings shows the lists and exports each country as a text file, Migra Perun/<code>/sites.md.
import { countryName, countryOfUrl } from './countries';
import { isOfficialUrl } from './official-sites';
import { createStorage } from './storage';

export interface SavedSite {
  id: string;
  /** What the user wanted, as the plan named it. */
  task: string;
  url: string;
  /** The page's title when the goal was reached. */
  title: string;
  /** The text on the page that proved it. */
  evidence: string;
  /** The plan's steps, in order. */
  steps: string[];
  successes: number;
  firstAt: string;
  lastAt: string;
}

/** By country code; `INTL` for a site of no country. */
export type SavedSites = Record<string, SavedSite[]>;

export const SITES_KEY = 'nb.sites';
export const sitesStorage = createStorage<SavedSites>(SITES_KEY, {}, { liveUpdate: true });

/** At most this many sites per country: the least recent go first. */
export const MAX_PER_COUNTRY = 50;

const sameTask = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The page without its query and fragment: a session id or a date in the address is not another site. */
export function pageOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

/** The country a site is kept under. */
export function countryOfSite(url: string, userCountry?: string): string {
  return countryOfUrl(url) ?? userCountry ?? 'INTL';
}

/** Adds a site that worked, or counts it again; returns the country it is kept under. */
export function addSite(
  sites: SavedSites,
  site: { task: string; url: string; title: string; evidence: string; steps: string[] },
  userCountry: string | undefined,
  now: Date,
): { sites: SavedSites; country: string } {
  const country = countryOfSite(site.url, userCountry);
  const at = now.toISOString();
  const list = [...(sites[country] ?? [])];
  const i = list.findIndex(s => pageOf(s.url) === pageOf(site.url) && sameTask(s.task, site.task));
  if (i >= 0) {
    list[i] = { ...list[i], ...site, successes: list[i].successes + 1, lastAt: at };
  } else {
    list.push({
      id: `${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      ...site,
      successes: 1,
      firstAt: at,
      lastAt: at,
    });
  }
  list.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
  return { sites: { ...sites, [country]: list.slice(0, MAX_PER_COUNTRY) }, country };
}

export async function rememberSite(
  site: { task: string; url: string; title: string; evidence: string; steps: string[] },
  userCountry: string | undefined,
): Promise<void> {
  if (!/^https?:\/\//i.test(site.url)) return;
  await sitesStorage.set(sites => addSite(sites, site, userCountry, new Date()).sites);
}

export async function removeSite(country: string, id: string): Promise<void> {
  await sitesStorage.set(sites => {
    const list = (sites[country] ?? []).filter(s => s.id !== id);
    const next = { ...sites, [country]: list };
    if (!list.length) delete next[country];
    return next;
  });
}

/**
 * Text a page wrote (its title) or a task the model named, as data in the prompt: one line, inside «…» (the prompt's
 * contract for untrusted text), with no « or » of its own, so it cannot close the quote and read as an instruction.
 */
function quoted(text: string, max: number): string {
  const clean = text
    .replace(/[«»<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
  return clean ? `«${clean}»` : '';
}

/** The address as the browser writes it (no spaces or line breaks), or none when it is not an http(s) address. */
function cleanUrl(url: string): string {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.href.slice(0, 200) : '';
  } catch {
    return '';
  }
}

/** The agent's lines for a country: the pages that worked most often, then most recently; at most `max`. A page on
 * the country's official domains says so. Task and title are quoted as untrusted data. */
export function siteLines(list: SavedSite[] | undefined, country?: string, max = 8): string[] {
  return [...(list ?? [])]
    .sort((a, b) => b.successes - a.successes || b.lastAt.localeCompare(a.lastAt))
    .flatMap(s => {
      const url = cleanUrl(s.url);
      if (!url) return [];
      const what = quoted(s.task, 100) || '«Task»';
      const title = quoted(s.title, 80);
      const official = isOfficialUrl(url, country) ? ', official site' : '';
      return [`- ${what}: ${url}${title ? ` (${title})` : ''}${official}, worked ${s.successes}×`];
    })
    .slice(0, max);
}

/** A country's text file: each site with its task, page, proof, steps, and how often it worked. */
export function sitesMarkdown(country: string, list: SavedSite[]): string {
  const name = country === 'INTL' ? 'International sites' : `${countryName(country)} (${country})`;
  const lines = [
    `# ${name}: sites that worked`,
    '',
    `Saved by Migra Perun. ${list.length} site${list.length === 1 ? '' : 's'}.`,
    '',
  ];
  for (const s of list) {
    lines.push(
      `## ${s.task}`,
      '',
      `- Page: ${s.url}${isOfficialUrl(s.url, country) ? ' (official site)' : ''}`,
      ...(s.title ? [`- Title: ${s.title}`] : []),
      ...(s.evidence ? [`- Proof on the page: «${s.evidence}»`] : []),
      `- Worked: ${s.successes} time${s.successes === 1 ? '' : 's'}, first ${s.firstAt.slice(0, 10)}, last ${s.lastAt.slice(0, 10)}`,
      ...(s.steps.length ? ['- Steps:', ...s.steps.map((step, i) => `  ${i + 1}. ${step}`)] : []),
      '',
    );
  }
  return lines.join('\n');
}
