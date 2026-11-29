import { siteOf } from './site';

export interface UrlPolicy {
  allow: string[];
  deny: string[];
  blocked?: string[];
}

export const EMPTY_POLICY: UrlPolicy = { allow: [], deny: [], blocked: [] };

export function siteKey(entry: string): string {
  const e = entry.trim();
  if (!e) return '';
  return siteOf(/^[a-z][a-z0-9+.-]*:\/\//i.test(e) ? e : `http://${e}`);
}

export function isBlockedSite(url: string, blocked: readonly string[] | undefined): boolean {
  if (!blocked?.length) return false;
  const trimmed = url.trim();
  const site = siteOf(trimmed.toLowerCase().startsWith('blob:') ? trimmed.slice(5) : trimmed);
  return !!site && blocked.includes(site);
}

const DANGEROUS_PREFIXES = [
  'https://chromewebstore.google.com',
  'chrome-extension://',
  'chrome://',
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'ws:',
  'wss:',
  'edge://',
  'view-source:',
  'devtools://',
  'chrome-untrusted://',
  'chrome-search://',
  'filesystem:',
];

export function isUrlAllowed(url: string, allowList: string[], denyList: string[]): boolean {
  const trimmedUrl = url.trim();
  if (trimmedUrl.length === 0) return false;
  const lowerCaseUrl = trimmedUrl.toLowerCase();
  if (DANGEROUS_PREFIXES.some(prefix => lowerCaseUrl.startsWith(prefix))) return false;
  if (allowList.length === 0 && denyList.length === 0) return true;
  if (lowerCaseUrl.startsWith('blob:')) return isUrlAllowed(trimmedUrl.slice(5), allowList, denyList);
  if (trimmedUrl === 'about:blank') return true;
  try {
    const parsedUrl = new URL(trimmedUrl);
    const urlWithoutProtocol = lowerCaseUrl.replace(/^https?:\/\//, '');
    for (const deniedEntry of denyList) if (urlWithoutProtocol === deniedEntry) return false;
    for (const allowedEntry of allowList) if (urlWithoutProtocol === allowedEntry) return true;
    let domain = parsedUrl.hostname.toLowerCase().replace(/\.$/, '');
    const portIndex = domain.indexOf(':');
    if (portIndex > -1 && !domain.startsWith('[')) domain = domain.substring(0, portIndex);
    for (const deniedEntry of denyList) {
      if (domain === deniedEntry || domain.endsWith(`.${deniedEntry}`)) return false;
    }
    for (const allowedEntry of allowList) {
      if (domain === allowedEntry || domain.endsWith(`.${allowedEntry}`)) return true;
    }
    return allowList.length === 0;
  } catch {
    return false;
  }
}

export function normalizePolicy(policy: UrlPolicy): UrlPolicy {
  const clean = (list: string[]) => [
    ...new Set(
      list
        .map(e =>
          e
            .trim()
            .toLowerCase()
            .replace(/^https?:\/\//, '')
            .replace(/\/$/, '')
            .replace(/^([^/]+)\.$/, '$1'),
        )
        .filter(Boolean),
    ),
  ];
  return {
    allow: clean(policy.allow),
    deny: clean(policy.deny),
    blocked: [...new Set((policy.blocked ?? []).map(siteKey).filter(Boolean))],
  };
}

export function allows(policy: UrlPolicy, url: string): boolean {
  return !isBlockedSite(url, policy.blocked) && isUrlAllowed(url, policy.allow, policy.deny);
}

export function hasLists(policy: UrlPolicy): boolean {
  return policy.allow.length > 0 || policy.deny.length > 0 || (policy.blocked?.length ?? 0) > 0;
}

export function combinePolicies(policies: UrlPolicy[]): (url: string) => boolean {
  return url => policies.every(p => allows(p, url)) && isUrlAllowed(url, [], []);
}
