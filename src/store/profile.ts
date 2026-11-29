// The user's local profile: answers they agreed to keep (name, e-mail, phone…), so the next form offers them instead of
// asking again. Kept only in chrome.storage.local on this computer, written only after the user said yes on the form,
// and never holds a password, a card number or a code: those go to the in-memory vault (src/extension/secrets.ts).
import { createStorage } from './storage';

export interface ProfileValue {
  /** The label the form showed, for Settings. */
  label: string;
  value: string;
  updatedAt: string;
  /** Where it came from: read from About me, or answered in a form (none). */
  source?: 'about';
}

export type Profile = Record<string, ProfileValue>;

export const PROFILE_KEY = 'nb.profile';

export const profileStorage = createStorage<Profile>(PROFILE_KEY, {}, { liveUpdate: true });

/** A field key: lower-case letters, digits and underscores, such as `email` or `date_of_birth`. */
export const FIELD_KEY = /^[a-z][a-z0-9_]{0,39}$/;

/** A field for a password or a one-time code: asked as a secret field, never stored. Card fields count too. */
export function isSecretField(key: string, label: string): boolean {
  return (
    isCardField(key, label) ||
    /(pass(word|wd)?\b|password|passwd|pwd|heslo|парол|\bpin\b|\botp\b|one.?time|2fa|secret|sms.?k[oó]d|код из sms|overovac)/i.test(
      `${key} ${label}`,
    )
  );
}

/** A card number or security code field: never asked in a form; paying is the user's step on the page. */
export function isCardField(key: string, label: string): boolean {
  return /(cvv|cvc|csc|card.?num|credit.?card|číslo karty|номер карты|платёжн|платежн)/i.test(`${key} ${label}`);
}

/** Stores answers the user agreed to keep; empty answers are skipped. */
export async function saveToProfile(values: Array<{ key: string; label: string; value: string }>): Promise<number> {
  const keep = values.filter(v => FIELD_KEY.test(v.key) && v.value.trim() && !isSecretField(v.key, v.label));
  if (!keep.length) return 0;
  const at = new Date().toISOString();
  await profileStorage.set(profile => {
    const next = { ...profile };
    for (const v of keep)
      next[v.key] = { label: v.label.slice(0, 80), value: v.value.trim().slice(0, 2000), updatedAt: at };
    return next;
  });
  return keep.length;
}

/** Other keys forms use for the same data, by the profile's own key. */
const ALIASES: Record<string, string[]> = {
  first_name: ['given_name', 'firstname', 'name_first', 'forename', 'meno', 'krstne_meno', 'imya', 'imia'],
  last_name: ['surname', 'family_name', 'lastname', 'name_last', 'priezvisko', 'familiya', 'prizvyshche'],
  full_name: ['name', 'fullname', 'meno_a_priezvisko', 'applicant_name'],
  date_of_birth: ['birth_date', 'birthdate', 'dob', 'datum_narodenia', 'born'],
  place_of_birth: ['birth_place', 'birthplace', 'miesto_narodenia'],
  nationality: ['citizenship', 'statna_prislusnost', 'state_citizenship', 'country_of_citizenship'],
  phone: ['phone_number', 'telephone', 'tel', 'mobile', 'mobile_phone', 'telefon', 'telefonne_cislo'],
  email: ['e_mail', 'email_address', 'mail'],
  passport_number: ['document_number', 'travel_document_number', 'passport_no', 'cislo_pasu', 'cislo_dokladu'],
  address: ['street_address', 'residence_address', 'adresa', 'home_address'],
  sex: ['gender', 'pohlavie'],
};

const CANONICAL = new Map<string, string>(
  Object.entries(ALIASES).flatMap(([key, others]) => [[key, key] as const, ...others.map(o => [o, key] as const)]),
);

/**
 * The saved value for a form's key: the key itself, the same data under another key (`surname` is `last_name`), or a
 * name made from its parts: a full name from first and last, or the first and last from a full name of two words or
 * more (the last word is the surname).
 */
export function profileValue(profile: Profile, key: string): string | undefined {
  const own = profile[key]?.value;
  if (own) return own;
  const canonical = CANONICAL.get(key) ?? key;
  const same = [canonical, ...(ALIASES[canonical] ?? [])].map(k => profile[k]?.value).find(Boolean);
  if (same) return same;
  const get = (k: string) => [k, ...(ALIASES[k] ?? [])].map(a => profile[a]?.value?.trim()).find(Boolean);
  if (canonical === 'full_name') {
    const first = get('first_name');
    const last = get('last_name');
    return first && last ? `${first} ${last}` : undefined;
  }
  const words = get('full_name')?.split(/\s+/).filter(Boolean) ?? [];
  if (words.length < 2) return undefined;
  if (canonical === 'first_name') return words.slice(0, -1).join(' ');
  if (canonical === 'last_name') return words.at(-1);
  return undefined;
}

export async function removeFromProfile(key: string): Promise<void> {
  await profileStorage.set(({ [key]: _removed, ...rest }) => rest);
}
