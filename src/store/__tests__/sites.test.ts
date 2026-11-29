import { describe, expect, it } from 'vitest';
import { addSite, countryOfSite, pageOf, siteLines, sitesMarkdown } from '../sites';
import type { SavedSites } from '../sites';

const booking = {
  task: 'Записаться на термин ВНЖ',
  url: 'https://portal.minv.sk/rezervacia?session=1',
  title: 'Elektronická rezervácia',
  evidence: 'Termín bol úspešne rezervovaný',
  steps: ['Открыть сайт МВД', 'Выбрать отделение', 'Подтвердить термин'],
};

describe('sites that worked', () => {
  it('keeps a site under the country of its domain, else the user’s', () => {
    expect(countryOfSite('https://portal.minv.sk/x', 'DE')).toBe('SK');
    expect(countryOfSite('https://www.example.com/x', 'DE')).toBe('DE');
    expect(countryOfSite('https://www.example.com/x', undefined)).toBe('INTL');
  });

  it('counts the same page for the same task again, whatever its query', () => {
    let sites: SavedSites = {};
    sites = addSite(sites, booking, 'SK', new Date('2026-11-01')).sites;
    sites = addSite(
      sites,
      { ...booking, url: 'https://portal.minv.sk/rezervacia?session=2' },
      'SK',
      new Date('2026-11-20'),
    ).sites;
    expect(sites.SK).toHaveLength(1);
    expect(sites.SK[0]).toMatchObject({
      successes: 2,
      firstAt: '2026-11-01T00:00:00.000Z',
      lastAt: '2026-11-20T00:00:00.000Z',
    });
    sites = addSite(sites, { ...booking, task: 'Продлить ВНЖ' }, 'SK', new Date('2026-11-21')).sites;
    expect(sites.SK).toHaveLength(2);
    expect(pageOf('https://portal.minv.sk/rezervacia/?a=1#x')).toBe('https://portal.minv.sk/rezervacia');
  });

  it('gives the agent the pages that worked most often first', () => {
    let sites: SavedSites = {};
    sites = addSite(sites, { ...booking, task: 'A', url: 'https://a.sk/' }, 'SK', new Date('2026-11-01')).sites;
    sites = addSite(sites, { ...booking, task: 'B', url: 'https://b.sk/' }, 'SK', new Date('2026-11-02')).sites;
    sites = addSite(sites, { ...booking, task: 'A', url: 'https://a.sk/' }, 'SK', new Date('2026-11-03')).sites;
    const lines = siteLines(sites.SK);
    expect(lines[0]).toBe('- A: https://a.sk/ («Elektronická rezervácia»), worked 2×');
    expect(lines).toHaveLength(2);
  });

  it('writes a country’s text file', () => {
    const { sites } = addSite({}, booking, 'SK', new Date('2026-11-29'));
    const md = sitesMarkdown('SK', sites.SK);
    expect(md).toContain('# Slovakia (SK): sites that worked');
    expect(md).toContain('## Записаться на термин ВНЖ');
    expect(md).toContain('- Proof on the page: «Termín bol úspešne rezervovaný»');
    expect(md).toContain('  3. Подтвердить термин');
  });
});
