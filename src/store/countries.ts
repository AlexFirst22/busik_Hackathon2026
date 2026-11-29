// Every country and territory by its ISO 3166-1 alpha-2 code. The browser names them in any language
// (Intl.DisplayNames), so the list carries no names of its own. The welcome page picks from it, the agent learns which
// country's sites to prefer, and the saved sites are kept per country.
export const COUNTRY_CODES = (
  'AF AX AL DZ AS AD AO AI AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BA BW BR IO VG BN BG BF BI KH CM CA ' +
  'CV KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FK FO FJ FI FR GF ' +
  'PF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI XK ' +
  'KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC ' +
  'NZ NI NE NG NU NF KP MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW BL SH KN LC MF PM VC WS SM ST ' +
  'SA SN RS SC SL SG SX SK SI SB SO ZA KR SS ES LK SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UG UA ' +
  'AE GB US UY UZ VU VA VE VN WF EH YE ZM ZW'
).split(' ');

const CODES = new Set(COUNTRY_CODES);

/** The languages a country's name may have been typed in: the interface's, and those of the users and their hosts. */
const NAME_LANGUAGES = ['en', 'ru', 'uk', 'sk', 'cs', 'de', 'pl', 'hu', 'ro', 'zh-CN', 'zh-TW'];

/** A country's name in a language, from the browser; the code itself when the browser does not know it. */
export function countryName(code: string, language = 'en'): string {
  try {
    return new Intl.DisplayNames([language.replace('_', '-')], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

let byName: Map<string, string> | null = null;

const key = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/**
 * The code of a country named in any of the users' languages ("Slovakia", "Словакия", "Slovensko", "SK"); undefined
 * for a name no language knows.
 */
export function countryCode(name: string | undefined): string | undefined {
  const typed = (name ?? '').trim();
  if (!typed) return undefined;
  if (/^[a-z]{2}$/i.test(typed) && CODES.has(typed.toUpperCase())) return typed.toUpperCase();
  if (!byName) {
    byName = new Map();
    for (const language of NAME_LANGUAGES) {
      for (const code of COUNTRY_CODES) {
        const n = countryName(code, language);
        if (n !== code) byName.set(key(n), code);
      }
    }
  }
  return byName.get(key(typed));
}

/** The country's top-level domain: `.sk`, `.de`; the United Kingdom's is `.uk`. */
export function countryDomain(code: string): string {
  return code === 'GB' ? '.uk' : `.${code.toLowerCase()}`;
}

/** The country a site's address belongs to by its top-level domain (`portal.minv.sk` → SK), if it is a country's. */
export function countryOfUrl(url: string): string | undefined {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  const tld = host.split('.').pop() ?? '';
  const code = tld === 'uk' ? 'GB' : tld.toUpperCase();
  return tld.length === 2 && CODES.has(code) ? code : undefined;
}
