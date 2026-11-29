import { describe, expect, it } from 'vitest';
import { COUNTRY_CODES, countryCode, countryDomain, countryName, countryOfUrl } from '../countries';

describe('countries', () => {
  it('lists each country once, and the browser names every one', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    expect(COUNTRY_CODES.filter(code => countryName(code) === code)).toEqual([]);
  });

  it('finds the code of a name in the users’ languages', () => {
    expect(['Slovakia', 'Словакия', 'Slovensko', 'slovakia ', 'SK'].map(countryCode)).toEqual([
      'SK',
      'SK',
      'SK',
      'SK',
      'SK',
    ]);
    expect(countryCode('Германия')).toBe('DE');
    expect(countryCode('Ukraine')).toBe('UA');
    expect(countryCode('Atlantis')).toBeUndefined();
  });

  it('gives the country domain, and the country of an address', () => {
    expect(countryDomain('SK')).toBe('.sk');
    expect(countryDomain('GB')).toBe('.uk');
    expect(countryOfUrl('https://portal.minv.sk/rezervacia')).toBe('SK');
    expect(countryOfUrl('https://www.gov.uk/')).toBe('GB');
    expect(countryOfUrl('https://www.example.com/')).toBeUndefined();
  });
});
