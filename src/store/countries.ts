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

const NAME_LANGUAGES = ['en', 'ru', 'uk', 'sk', 'cs', 'de', 'pl', 'hu', 'ro', 'zh-CN', 'zh-TW'];

export function countryName(code: string, language = 'en'): string {
  try {
    return new Intl.DisplayNames([language.replace('_', '-')], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

let byName: Map<string, string> | null = null;

const key = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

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

export function countryDomain(code: string): string {
  return code === 'GB' ? '.uk' : `.${code.toLowerCase()}`;
}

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
