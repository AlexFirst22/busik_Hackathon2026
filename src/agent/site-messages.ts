export interface SiteMessage {
  text: string;
  error: boolean;
  refusal: boolean;
}

const REFUSAL = new RegExp(
  [
    'violat',
    'breach of',
    'against (?:our|the) (?:rules|terms|policy)',
    'not (?:allowed|permitted)',
    'forbidden',
    'prohibited',
    'blocked',
    'banned',
    'suspended',
    'too many',
    'limit (?:has been )?(?:reached|exceeded)',
    'rate limit',
    'exceeded',
    'suspicious',
    'unusual (?:activity|traffic)',
    'automated (?:access|requests|queries|traffic)',
    'access (?:is |has been )?denied',
    'already (?:booked|reserved|registered for|have an? (?:appointment|reservation|booking))',
    'try again later',
    'poru[šs]en',
    'poru[šs]il',
    'poru[šs]ujete',
    'v rozpore s',
    'nie je (?:povolen|dovolen|mo[žz]n)',
    'nepovolen',
    'zak[áa]zan',
    'zablokovan',
    'pr[íi]li[šs] (?:ve[ľl]a|mnoho|ve[ľl]k[ýy] po[čc]et|[čc]asto)',
    'prekro[čc]',
    'podozriv',
    'automatizovan',
    'u[žz] (?:m[áa]te|existuje|bol[ao]?) (?:\\S+ )?(?:rezerv|term[íi]n|[žz]iados)',
    'sk[úu]ste (?:to )?(?:znova |opäť |opat )?nesk[ôo]r',
    'pr[íi]stup (?:bol )?(?:zamietnut|odmietnut)',
    'poru[šs]en[íi]',
    'nen[íi] (?:povolen|dovolen|mo[žz]n)',
    'zak[áa]z[áa]n',
    'zablokov[áa]n',
    'p[řr][íi]li[šs] mnoho',
    'p[řr]ekro[čc]',
    'zkuste (?:to )?(?:znovu )?pozd[ěe]ji',
    'наруш',
    'запрещ',
    'не разрешен',
    'недопустим',
    'заблокирован',
    'слишком (?:много|часто)',
    'превышен',
    'подозрительн',
    'попробуйте (?:снова |еще раз |ещё раз )?позже',
    'уже (?:есть|существует|записан|забронир)',
    'доступ (?:запрещ|ограничен)',
    'поруш',
    'заборон',
    'заблоковано',
    'забагато',
    'перевищено',
    'спробуйте (?:ще раз )?пізніше',
    'versto(?:ß|ss)',
    'nicht (?:erlaubt|gestattet|zul[äa]ssig)',
    'gesperrt',
    'blockiert',
    'zu viele',
    '[üu]berschritten',
    'versuchen sie es sp[äa]ter',
    'narusz',
    'niedozwolon',
    'zabronion',
    'zablokowan',
    'zbyt wiele',
    'przekroczon',
    'spr[óo]buj (?:ponownie )?p[óo][źz]niej',
    'megs[ée]rt',
    'nem enged[ée]lyezett',
    'letiltva',
    't[úu]l sok',
  ].join('|'),
  'iu',
);

export function isRefusal(text: string): boolean {
  return REFUSAL.test(text);
}

const SIGNAL = /(?:^|[\s·:])(alert|site error|notice|validation) «([^«»\n]{3,})»/g;

function addedTexts(result: string): string[] {
  const out: string[] = [];
  for (const line of result.split('\n')) {
    if (!line.startsWith('+ ')) continue;
    const m = /"([^"]{3,250})"/.exec(line);
    if (m) out.push(m[1]);
  }
  return out;
}

export function siteMessages(result: string): SiteMessage[] {
  const out: SiteMessage[] = [];
  const add = (text: string, error: boolean) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t.length < 3) return;
    const known = out.find(m => m.text === t);
    if (known) known.error ||= error;
    else out.push({ text: t, error, refusal: false });
  };
  for (const m of result.matchAll(SIGNAL)) add(m[2], m[1] !== 'notice');
  for (const text of addedTexts(result)) if (isRefusal(text)) add(text, false);
  for (const m of out) m.refusal = m.error && isRefusal(m.text);
  return out;
}

export function refusalNote(message: string, site: string): string {
  return `the site ${site} refused: «${message}». This is the site's decision, not an obstacle to work around. Stop now: do not try again, and do not try other sites, other forms or other ways to the same goal. Call done with outcome "failed", quote the site's message to the user word for word in their language, and say what they can do (wait, contact the office, check their data). If only the user can resolve it here, ask them with ask_user instead.`;
}

export function errorNote(message: string, site: string): string {
  return `the page on ${site} shows an error: «${message}». Read it. If it names something you can correct on this page (a field, a format), correct it. Otherwise, or if it says the site will not do it, tell the user: do not go to other sites or try other ways to the same goal before the user knows (ask_user, or done "failed" quoting the message).`;
}
