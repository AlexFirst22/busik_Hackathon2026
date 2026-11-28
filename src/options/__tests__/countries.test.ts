import { describe, expect, it } from 'vitest';
import { COUNTRY_CODES } from '../countries';

describe('countries', () => {
  it('lists each country once, and the browser names every one', () => {
    expect(new Set(COUNTRY_CODES).size).toBe(COUNTRY_CODES.length);
    const names = new Intl.DisplayNames(['en'], { type: 'region' });
    expect(COUNTRY_CODES.filter(code => names.of(code) === code)).toEqual([]);
  });
});
