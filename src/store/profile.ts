// The user's local profile: answers they agreed to keep (name, e-mail, phone…), so the next form offers them instead of
// asking again. Kept only in chrome.storage.local on this computer, written only after the user said yes on the form,
// and never holds a password, a card number or a code: those go to the in-memory vault (src/extension/secrets.ts).
import { createStorage } from './storage';

export interface ProfileValue {
  /** The label the form showed, for Settings. */
  label: string;
  value: string;
  updatedAt: string;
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

export async function removeFromProfile(key: string): Promise<void> {
  await profileStorage.set(({ [key]: _removed, ...rest }) => rest);
}
