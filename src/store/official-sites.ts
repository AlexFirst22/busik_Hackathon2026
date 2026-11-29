import data from './official-sites.json';

export interface OfficialSites {
  code: string;
  name: string;
  portals: string[];
  domains: string[];
  dedicatedGovDomain: boolean;
  pattern: RegExp;
}

interface Row {
  iso_code: string;
  name_en: string;
  central_portals: string[];
  has_dedicated_gov_tld: boolean;
  domain_regex: string;
}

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

export function officialSites(code: string | undefined): OfficialSites | undefined {
  return code ? BY_CODE.get(code.toUpperCase()) : undefined;
}

export function isOfficialAnywhere(url: string): boolean {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  return [...BY_CODE.values()].some(c => c.pattern.test(host));
}

export function isOfficialUrl(url: string, code: string | undefined): boolean {
  const sites = officialSites(code);
  if (!sites) return false;
  try {
    return sites.pattern.test(new URL(url).hostname);
  } catch {
    return false;
  }
}
