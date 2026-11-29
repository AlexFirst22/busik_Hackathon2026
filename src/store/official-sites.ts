// The official sites of a country: its central e-Government portals and the domains its government's sites are on
// (official-sites.json: the EU-27 and Ukraine). The agent looks there after the sites that worked before, and before
// any other site on the country's domain.
import data from './official-sites.json';

export interface OfficialSites {
  code: string;
  name: string;
  /** The central portals, where most of a country's services start. */
  portals: string[];
  /** The domains the government's sites are on, readable: `gov.sk`, `minv.sk`. */
  domains: string[];
  /** Whether the country has a domain for its government alone (`gov.pl`, `gv.at`). */
  dedicatedGovDomain: boolean;
  /** Matches a host on one of those domains, the domain itself or any site under it. */
  pattern: RegExp;
}

interface Row {
  iso_code: string;
  name_en: string;
  central_portals: string[];
  has_dedicated_gov_tld: boolean;
  domain_regex: string;
}

/**
 * The domains a host pattern allows, written as a person reads them: `^([a-z0-9-]+\.)*(gov\.sk|minv\.sk)$` is
 * gov.sk and minv.sk.
 */
export function domainsOf(regex: string): string[] {
  const body = regex
    .replace(/^\^/, '')
    .replace(/\$$/, '')
    .replace(/^\(\[a-z0-9-\]\+\\\.\)\*/, '');
  const inner = body.startsWith('(') && body.endsWith(')') ? body.slice(1, -1) : body;
  return inner.split('|').map(d => d.replace(/\\\./g, '.'));
}

const BY_CODE = new Map<string, OfficialSites>(
  (data.countries as Row[]).map(row => [
    row.iso_code,
    {
      code: row.iso_code,
      name: row.name_en,
      portals: row.central_portals,
      domains: domainsOf(row.domain_regex),
      dedicatedGovDomain: row.has_dedicated_gov_tld,
      pattern: new RegExp(row.domain_regex, 'i'),
    },
  ]),
);

/** A country's official sites, or undefined for a country the list does not have. */
export function officialSites(code: string | undefined): OfficialSites | undefined {
  return code ? BY_CODE.get(code.toUpperCase()) : undefined;
}

/** Whether an address is on the official domains of any country on the list. */
export function isOfficialAnywhere(url: string): boolean {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return [...BY_CODE.values()].some(c => c.pattern.test(host));
}

/** Whether an address is on one of a country's official domains. */
export function isOfficialUrl(url: string, code: string | undefined): boolean {
  const sites = officialSites(code);
  if (!sites) return false;
  try {
    return sites.pattern.test(new URL(url).hostname);
  } catch {
    return false;
  }
}
