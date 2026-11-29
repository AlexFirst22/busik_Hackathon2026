export type KeyMode = 'activate' | 'enter' | 'none';

export interface KeyElement {
  tag: string;
  type: string;
  contentEditable?: boolean;
}

export function splitChord(keys: string): { modifiers: string[]; key: string } {
  const parts = keys
    .split('+')
    .map(p => p.trim())
    .filter(Boolean);
  const key = parts.pop() ?? '';
  return { modifiers: parts, key };
}

export function dispatchedKey(key: string): string {
  if (key === 'Enter' || key === 'NumpadEnter' || key === '\r' || key === '\n') return 'Enter';
  if (key === ' ' || key === 'Space') return 'Space';
  return key;
}

export function releaseActivates(key: string): boolean {
  return dispatchedKey(key) === 'Space';
}

const BUTTON_TYPES = ['button', 'submit', 'image', 'reset'];
const TOGGLE_TYPES = ['checkbox', 'radio'];

export function keyMode(key: string, el: KeyElement): KeyMode {
  const k = dispatchedKey(key);
  if (k !== 'Enter' && k !== 'Space') return 'none';
  const button = el.tag === 'input' && BUTTON_TYPES.includes(el.type);
  if ((el.tag === 'input' && !button) || el.tag === 'select' || el.tag === 'textarea') {
    if (k === 'Enter') return 'enter';
    return el.tag === 'input' && TOGGLE_TYPES.includes(el.type) ? 'activate' : 'none';
  }
  return 'activate';
}

export function typedKey(text: string): 'Enter' | 'Space' | null {
  if (/[\r\n]/.test(text)) return 'Enter';
  if (text.includes(' ')) return 'Space';
  return null;
}

const STRENGTH: Record<KeyMode, number> = { none: 0, activate: 1, enter: 2 };

export function typedMode(text: string, submit: boolean, el: KeyElement): KeyMode {
  const typed = typedKey(text);
  const editsText = el.tag === 'textarea' || !!el.contentEditable;
  const fromText = typed && !editsText ? keyMode(typed, el) : 'none';
  const fromSubmit = submit ? keyMode('Enter', el) : 'none';
  return STRENGTH[fromSubmit] >= STRENGTH[fromText] ? fromSubmit : fromText;
}
