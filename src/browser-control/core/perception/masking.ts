import type { FieldFacts } from './capture';
import type { ProbeState } from '../../probe';
import { quote } from '../text';

const SENSITIVE_TYPES = new Set(['password', 'hidden', 'file']);
const SENSITIVE_AUTOCOMPLETE = /(^|\s)(cc-|one-time-code|current-password|new-password)/;
const SENSITIVE_NAME = new RegExp(
  [
    'card.?num',
    'cc.?num',
    'credit.?card',
    'cvv',
    'cvc',
    'csc',
    'security.?code',
    'one.?time',
    'otp',
    'totp',
    '2fa',
    'mfa',
    'two.?factor',
    'verif(?:y|ication).?code',
    'auth(?:entication|enticator|orization)?.?code',
    'passcode',
    'password',
    'passwd',
    'heslo',
    'hesla',
    'passwort',
    'kennwort',
    'парол',
    'hasło',
    'haslo',
    'jelszó',
    'č[íi]slo.?karty',
    'cislo.?karty',
    'kartennummer',
    'kreditkarte',
    'номер.?карт',
    'overovac[íi].?k[óo]d',
    'ověřovac[íi].?k[óo]d',
    'jednorazov[ýy].?k[óo]d',
    'sms.?k[óo]d',
    'k[óo]d.?z.?sms',
    'best[äa]tigungscode',
    'код.?подтвержд',
    'код.?из.?sms',
    'код.?підтвердж',
    'kod.?weryfikacyjny',
  ].join('|'),
  'iu',
);

export function looksLikeCardNumber(value: string): boolean {
  if (!/^[\d\s-]+$/.test(value)) return false;
  const digits = value.replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

export function isSensitiveField(facts: FieldFacts | undefined, name: string, value: string): boolean {
  if (facts?.type && SENSITIVE_TYPES.has(facts.type)) return true;
  if (facts?.autocomplete && SENSITIVE_AUTOCOMPLETE.test(facts.autocomplete)) return true;
  if (SENSITIVE_NAME.test(facts?.name ?? '') || SENSITIVE_NAME.test(facts?.id ?? '') || SENSITIVE_NAME.test(name)) {
    return true;
  }
  if (/^[•●*]+$/.test(value)) return true;
  return looksLikeCardNumber(value);
}

export const CARD_FIELD =
  /(card.?num|cc.?num|credit.?card|cvv|cvc|csc|č[íi]slo.?karty|cislo.?karty|kartennummer|kreditkarte|номер.?карт)/iu;

export function isSecretField(state: ProbeState | null | undefined, name: string): boolean {
  if (!state) return false;
  if (state.type === 'password') return true;
  if (state.autocomplete && SENSITIVE_AUTOCOMPLETE.test(state.autocomplete)) return true;
  return SENSITIVE_NAME.test(state.name ?? '') || SENSITIVE_NAME.test(state.id ?? '') || SENSITIVE_NAME.test(name);
}

export function isSensitiveState(state: ProbeState | null | undefined, name: string): boolean {
  if (!state) return false;
  return isSensitiveField(
    { tag: state.tag, type: state.type, autocomplete: state.autocomplete, name: state.name, id: state.id },
    name,
    state.value ?? '',
  );
}

export const MASK = '••••••';

export interface OptionFacts {
  index: number;
  value: string;
  label: string;
}

export function isSensitiveOption(option: OptionFacts, sensitiveSelect: boolean): boolean {
  return sensitiveSelect || looksLikeCardNumber(option.value) || looksLikeCardNumber(option.label);
}

export function isSensitiveLabel(option: OptionFacts, sensitiveSelect: boolean): boolean {
  const label = option.label.trim();
  if (looksLikeCardNumber(label)) return true;
  if (!sensitiveSelect || !label) return false;
  const value = option.value.trim().toLowerCase();
  const shown = label.toLowerCase();
  const repeats = /\d/.test(value) && (shown === value || (value.length >= 4 && shown.includes(value)));
  return repeats || !/\p{L}/u.test(label);
}

function optionLabel(option: OptionFacts, sensitiveSelect: boolean): string {
  return isSensitiveLabel(option, sensitiveSelect) ? MASK : option.label;
}

export function listedOption(option: OptionFacts, sensitiveSelect: boolean): string {
  return isSensitiveOption(option, sensitiveSelect)
    ? `${quote(optionLabel(option, sensitiveSelect))} (option ${option.index + 1}, value masked)`
    : `${quote(option.label)} (${quote(option.value)})`;
}

export function quotedOption(option: OptionFacts, sensitiveSelect: boolean, tellApart: boolean): string {
  const masked = isSensitiveLabel(option, sensitiveSelect);
  if (!tellApart && !masked) return quote(option.label);
  return isSensitiveOption(option, sensitiveSelect)
    ? `${quote(optionLabel(option, sensitiveSelect))} (option ${option.index + 1})`
    : `${quote(option.label)} (${quote(option.value)})`;
}
