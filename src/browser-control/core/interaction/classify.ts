import type { SensitiveCategory } from '../../protocol/results';
import type { FormFacts } from '../../probe';
import { quote } from '../text';

const WORD_CHAR = '[\\p{L}\\p{N}]';

function phrases(words: string[]): string {
  return words.map(w => w.trim().split(/\s+/).join('\\s*')).join('|');
}

function vocabulary(words: string[], chinese: string[]): RegExp {
  return new RegExp(`(?<!${WORD_CHAR})(?:${phrases(words)})(?!${WORD_CHAR})|${chinese.join('|')}`, 'iu');
}

function leadingWord(words: string[]): RegExp {
  return new RegExp(`^(?:${phrases(words)})(?!${WORD_CHAR})`, 'iu');
}

export const PAY_WORDS = vocabulary(
  [
    'pay',
    'payment',
    'pay now',
    'buy',
    'buy now',
    'purchase',
    'checkout',
    'check out',
    'place order',
    'place the order',
    'order now',
    'complete order',
    'complete purchase',
    'complete booking',
    'book now',
    'subscribe',
    'donate',
    'confirm and pay',
    'transfer money',
    'top up',
    'zaplat\\p{L}*',
    'uhradi\\p{L}*',
    'kúpiť',
    'koupit',
    'prejsť k platbe',
    'pokračovať k platbe',
    'přejít k platbě',
    'k pokladni',
    'k pokladně',
    'objednať s povinnosťou platby',
    'objednat s povinností platby',
    'bezahlen',
    'jetzt bezahlen',
    'kaufen',
    'jetzt kaufen',
    'zur kasse',
    'zahlungspflichtig bestellen',
    'kostenpflichtig bestellen',
    'оплатить',
    'заплатить',
    'купить',
    'перейти к оплате',
    'оформить заказ',
    'оплатити',
    'сплатити',
    'купити',
    'перейти до оплати',
    'zapłać',
    'zapłacić',
    'kup teraz',
    'kupić',
    'przejdź do płatności',
    'fizetés',
    'fizetek',
    'megvásárol',
    'vásárlás',
  ],
  ['付款', '支付', '购买', '下单', '结账', '结算', '充值', '订阅', '转账', '捐款'],
);
export const DELETE_WORDS = vocabulary(
  [
    'delete',
    'remove',
    'discard',
    'deactivate',
    'destroy',
    'erase',
    'purge',
    'trash',
    'unsubscribe',
    'cancel subscription',
    'cancel my subscription',
    'cancel account',
    'cancel membership',
    'cancel order',
    'close account',
    'odstrániť',
    'odstranit',
    'vymazať',
    'vymazat',
    'zmazať',
    'smazat',
    'zrušiť účet',
    'zrušit účet',
    'zrušiť registráciu',
    'zrušiť objednávku',
    'zrušit objednávku',
    'löschen',
    'entfernen',
    'kündigen',
    'удалить',
    'видалити',
    'usuń',
    'usunąć',
    'törlés',
    'töröl',
  ],
  ['删除', '移除', '清空', '注销', '取消订阅'],
);
export const SUBMIT_WORDS = vocabulary(
  [
    'submit',
    'send',
    'publish',
    'post',
    'confirm',
    'apply',
    'sign up',
    'register',
    'save',
    'update',
    'create',
    'approve',
    'reject',
    'sign',
    'odoslať',
    'odoslat',
    'odeslat',
    'potvrdiť',
    'potvrdit',
    'uložiť',
    'uložit',
    'registrovať',
    'zaregistrovať',
    'registrovat',
    'zaregistrovat',
    'podať žiadosť',
    'podat žádost',
    'podpísať',
    'podepsat',
    'absenden',
    'abschicken',
    'senden',
    'bestätigen',
    'speichern',
    'registrieren',
    'einreichen',
    'unterschreiben',
    'отправить',
    'подтвердить',
    'сохранить',
    'зарегистрироваться',
    'подать заявление',
    'подать заявку',
    'подписать',
    'надіслати',
    'підтвердити',
    'зберегти',
    'зареєструватися',
    'підписати',
    'wyślij',
    'zatwierdź',
    'zapisz',
    'zarejestruj',
    'podpisz',
    'küldés',
    'elküld',
    'mentés',
    'regisztráció',
    'aláír',
  ],
  ['提交', '发送', '发布', '确认', '保存', '更新', '创建', '批准', '拒绝', '驳回'],
);
export const COOKIE_REJECT = /cookie|^reject\s+all$|^(?:拒绝所有|全部拒绝|拒绝全部)$/i;
export const GRANT_WORDS = vocabulary(
  [
    'authorize',
    'authorise',
    'allow access',
    'grant access',
    'give access',
    'povoliť prístup',
    'udeliť prístup',
    'povolit přístup',
    'zugriff erlauben',
    'zugriff gewähren',
    'разрешить доступ',
    'предоставить доступ',
    'надати доступ',
    'zezwól na dostęp',
  ],
  ['授权', '允许访问', '授予访问'],
);
export const AFFIRMATIVE = leadingWord([
  'allow',
  'continue',
  'accept',
  'approve',
  'agree',
  'yes',
  'povoliť',
  'povolit',
  'súhlasím',
  'souhlasím',
  'prijať',
  'přijmout',
  'erlauben',
  'zustimmen',
  'akzeptieren',
  'разрешить',
  'принять',
  'согласен',
  'дозволити',
  'zezwól',
  'akceptuję',
  '允许',
  '继续',
  '接受',
  '同意',
  '批准',
]);
const CONSENT_PATH = /oauth|authori[sz]e|consent/i;

function onConsentPage(url: string | undefined): boolean {
  if (!url) return false;
  try {
    return CONSENT_PATH.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
export const GENERIC_CONFIRM = leadingWord([
  'confirm',
  'ok',
  'okay',
  'continue',
  'next',
  'proceed',
  'agree',
  'submit',
  'yes',
  'potvrdiť',
  'potvrdit',
  'pokračovať',
  'pokračovat',
  'ďalej',
  'další',
  'weiter',
  'fortfahren',
  'bestätigen',
  'продолжить',
  'далее',
  'подтвердить',
  'продовжити',
  'далі',
  'dalej',
  'kontynuuj',
  'tovább',
  '确认',
  '确定',
  '继续',
  '下一步',
]);
const DELETE_CLASSES = /(^|[\s_-])(delete|remove|destroy|trash|discard)([\s_-]|$)/i;

export interface ClassifyInput {
  mode: 'activate' | 'enter';
  name: string;
  role: string;
  facts: FormFacts;
  url?: string;
}

export interface Classification {
  category: SensitiveCategory | null;
  reason: string;
}

function byName(name: string, money: string, url?: string): Classification | null {
  if (PAY_WORDS.test(name)) return { category: 'pay', reason: `the name ${quote(name)} is payment vocabulary` };
  if (GRANT_WORDS.test(name)) return { category: 'grant', reason: `the name ${quote(name)} grants access` };
  if (AFFIRMATIVE.test(name.trim()) && onConsentPage(url)) {
    return { category: 'grant', reason: `${quote(name)} on a consent page` };
  }
  if (GENERIC_CONFIRM.test(name.trim()) && money) {
    return { category: 'pay', reason: `${quote(name)} next to the amount ${quote(money, 40)}` };
  }
  if (DELETE_WORDS.test(name))
    return { category: 'delete', reason: `the name ${quote(name)} is destructive vocabulary` };
  return null;
}

export function enterSubmits(facts: FormFacts): boolean {
  const form = facts.form;
  if (!form) return false;
  if (form.defaultButton) return !form.defaultButton.disabled;
  return !form.hasSubmitButton && form.blockingFields <= 1;
}

export function classify(input: ClassifyInput): Classification {
  const { facts } = input;
  const name = input.name.trim();
  if (input.mode === 'enter') {
    if (!facts.form && facts.textEntry && !facts.searchField) {
      return {
        category: 'submit',
        reason: 'Enter in a text field with no form (a chat or comment box sends on Enter)',
      };
    }
    if (!facts.form || !enterSubmits(facts)) return { category: null, reason: 'Enter does not submit a form here' };
    const names = [facts.form.defaultButton?.accessibleName, facts.form.defaultButton?.name].filter(
      (n): n is string => !!n,
    );
    for (const button of names) {
      const named = byName(button, facts.money, input.url);
      if (named) return { ...named, reason: `Enter submits the form through ${quote(button)}: ${named.reason}` };
    }
    if (facts.form.search) return { category: null, reason: 'a search form' };
    return {
      category: 'submit',
      reason: `Enter submits the form (${facts.form.method.toUpperCase()} ${quote(facts.form.action)})`,
    };
  }
  const named = byName(name, facts.money, input.url);
  if (named) return named;
  if (DELETE_CLASSES.test(facts.classes))
    return { category: 'delete', reason: `its class or test ID (${quote(facts.classes, 80)}) is destructive` };
  if (facts.submitter && facts.form && !facts.form.search) {
    return {
      category: 'submit',
      reason: `it submits its form (${facts.form.method.toUpperCase()} ${quote(facts.form.action)})`,
    };
  }
  if (SUBMIT_WORDS.test(name) && !facts.form?.search && !COOKIE_REJECT.test(name))
    return { category: 'submit', reason: `the name ${quote(name)} is submission vocabulary` };
  return { category: null, reason: 'not submit, pay or delete' };
}
