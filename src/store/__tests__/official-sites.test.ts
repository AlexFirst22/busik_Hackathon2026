import { describe, expect, it } from 'vitest';
import data from '../official-sites.json';
import { COUNTRY_CODES } from '../countries';
import { domainsOf, isOfficialUrl, officialSites } from '../official-sites';
import { siteLines, addSite } from '../sites';

describe('official sites', () => {
  it('has the EU-27 and Ukraine, each with official domains in a pattern that compiles', () => {
    expect(data.countries).toHaveLength(28);
    for (const c of data.countries) {
      expect(COUNTRY_CODES).toContain(c.iso_code);
      // A portal may be left out (Slovakia's slovensko.sk needs an eID); the domains are always there.
      expect(domainsOf(c.domain_regex).length).toBeGreaterThan(0);
      expect(() => new RegExp(c.domain_regex)).not.toThrow();
    }
  });

  it('reads the domains of a pattern as a person would', () => {
    expect(domainsOf('^([a-z0-9-]+\\.)*(gov\\.sk|slovensko\\.sk|minv\\.sk)$')).toEqual([
      'gov.sk',
      'slovensko.sk',
      'minv.sk',
    ]);
    expect(domainsOf('^([a-z0-9-]+\\.)*gv\\.at$')).toEqual(['gv.at']);
    expect(officialSites('sk')?.portals).toEqual([
      'https://portal.minv.sk/wps/portal/domov/ecu/ecu_elektronicke_sluzby/ECU-VYSYS',
    ]);
    expect(officialSites('sk')?.domains).toEqual(['gov.sk', 'minv.sk']);
    expect(officialSites('US')).toBeUndefined();
  });

  it('tells an official address from a look-alike', () => {
    expect(isOfficialUrl('https://portal.minv.sk/rezervacia', 'SK')).toBe(true);
    expect(isOfficialUrl('https://www.slovensko.sk/', 'SK')).toBe(false);
    expect(isOfficialUrl('https://portal.minv.sk/', 'SK')).toBe(true);
    expect(isOfficialUrl('https://minv.sk.example.com/', 'SK')).toBe(false);
    expect(isOfficialUrl('https://www.profesia.sk/', 'SK')).toBe(false);
    expect(isOfficialUrl('https://diia.gov.ua/', 'UA')).toBe(true);
  });

  it('marks saved official sites for the agent', () => {
    const { sites } = addSite(
      {},
      { task: 'Термин', url: 'https://portal.minv.sk/r', title: 'Rezervácia', evidence: 'x', steps: [] },
      'SK',
      new Date('2026-11-29'),
    );
    expect(siteLines(sites.SK, 'SK')[0]).toBe(
      '- «Термин»: https://portal.minv.sk/r («Rezervácia»), official site, worked 1×',
    );
  });
});
