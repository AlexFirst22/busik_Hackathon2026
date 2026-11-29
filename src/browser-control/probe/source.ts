/* eslint-disable @typescript-eslint/no-explicit-any */

export interface ProbeState {
  connected: boolean;
  tag: string;
  type: string;
  role: string;
  visible: boolean;
  enabled: boolean;
  editable: boolean;
  contentEditable: boolean;
  checked: boolean | 'mixed' | null;
  value: string | null;
  inShadow: boolean;
  autocomplete: string;
  name: string;
  id: string;
  multiple: boolean;
  focused: boolean;
}

export interface FormFacts {
  tag: string;
  type: string;
  classes: string;
  isLink: boolean;
  submitter: boolean;
  field: boolean;
  form: null | {
    method: string;
    action: string;
    search: boolean;
    fields: number;
    blockingFields: number;
    hasSubmitButton: boolean;
    defaultButton: null | { name: string; disabled: boolean; accessibleName?: string };
  };
  money: string;
  textEntry: boolean;
  searchField: boolean;
}

export interface NavigationTarget {
  kind: 'link' | 'form';
  url: string;
  method: string;
  newTab: boolean;
}

export interface OptionResult {
  ok: boolean;
  error?: 'NO_SUCH_OPTION' | 'AMBIGUOUS_OPTION';
  options: SelectedOption[];
  selected: string[];
  requested?: SelectedOption[];
  problem?: string;
}

export interface SelectedOption {
  index: number;
  value: string;
  label: string;
}

export interface HitVerdict {
  accepted: boolean;
  kind: 'inside' | 'label' | 'nested' | 'ancestor' | 'other';
}

export interface GuardReport {
  verdict: 'none' | 'passed' | 'cancelled';
  hit: string;
  seen: string[];
  accepted?: number;
  strayKeyups?: number;
}

export interface GuardStep extends GuardReport {
  armed: boolean;
  focusOk: boolean;
  focus: string;
}

export interface ScrollInfo {
  top: number;
  left: number;
  height: number;
  width: number;
  clientHeight: number;
  clientWidth: number;
}

export interface PageFacts {
  alerts: string[];
  invalid: string[];
  layers: string[];
  notices: Array<{ text: string; error: boolean }>;
}

export interface ProbeApi {
  version: number;
  state(el: Element): ProbeState;
  textDigest(el: Element, max?: number): string;
  nameSources(el: Element): string;
  mutations(): number;
  hitAccepts(target: Element, hit: Node): HitVerdict;
  describe(el: Node): string;
  armGuard(target: Element, mode: 'pointer' | 'text', lifetimeMs?: number, unfocused?: boolean): void;
  armAncestorGuard(lifetimeMs?: number): void;
  armAwayGuard(lifetimeMs?: number): void;
  armDocumentGuard(lifetimeMs?: number): void;
  armBlockGuard(kind: 'pointer' | 'text', lifetimeMs?: number): void;
  stepGuard(lifetimeMs?: number): GuardStep;
  renewGuard(lifetimeMs?: number): boolean;
  readGuard(): GuardReport;
  disarm(): void;
  scrollInfo(el: Element | null): ScrollInfo;
  viewport(): { width: number; height: number };
  selectOption(el: Element, values: string[]): OptionResult;
  selectedOptions(el: Element): SelectedOption[];
  selectContents(el: Element): boolean;
  watchBlock(el: Element): string;
  blockMutations(): number;
  hasText(text: string): boolean;
  navigationTarget(el: Element, mode: 'activate' | 'enter'): NavigationTarget | null;
  focused(): Element | null;
  activeIn(root: Node): Element | null;
  documentFocused(): boolean;
  formFacts(el: Element): FormFacts;
  defaultButtonOf(el: Element): Element | null;
  approximateName(el: Element): string;
  labelFor(input: Element): Element | null;
  labelPoint(input: Element): { fx: number; fy: number } | null;
  pageFacts(): PageFacts;
  notices(): PageFacts['notices'];
  contextOf(container: Element, target: Element): { inside: boolean; text: string; shown: string };
  setNativeValue(el: Element, value: string): string;
  fileInputFacts(el: Element): FileInputFacts;
  fileChunk(el: Element, key: string, chunk: string): number;
  setFiles(el: Element, specs: Array<{ key: string; name: string; mimeType: string }>): FileInfo[];
  fileList(el: Element): FileInfo[];
}

export interface FileInputFacts {
  isFileInput: boolean;
  multiple: boolean;
  accept: string;
  disabled: boolean;
}

export interface FileInfo {
  name: string;
  size: number;
  type: string;
}

export function probeMain(): void {
  const g = globalThis as any;
  if (g.__nbProbe) return;

  let mutationCount = 0;
  const fileChunks = new Map<string, string[]>();
  try {
    new MutationObserver(records => {
      mutationCount += records.length;
    }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  } catch {
    // A document without a root yet; counting starts with the next document.
  }

  const disabledByAncestor = (el: Element): boolean => {
    for (let node: Element | null = el; node;) {
      if ((node as HTMLElement).inert) return true;
      if (node.getAttribute('aria-disabled') === 'true') return true;
      if (node.tagName === 'FIELDSET' && node !== el) {
        if ((node as HTMLFieldSetElement).disabled) {
          const legend = node.querySelector(':scope > legend');
          if (!legend || !legend.contains(el)) return true;
        }
      } else if ((node as any).disabled === true && 'disabled' in node) return true;
      const parent: Node | null = node.parentNode;
      node = parent instanceof ShadowRoot ? parent.host : (parent as Element | null);
      if (node && node.nodeType !== 1) node = null;
    }
    return false;
  };

  const composedParent = (n: Node): Node | null => {
    const p = n.parentNode;
    return p instanceof ShadowRoot ? p.host : p;
  };
  const INTERACTIVE =
    'a[href], button, input, select, textarea, summary, [contenteditable=""], [contenteditable="true"], [tabindex]';
  const NESTED_CONTROL =
    'a[href], button, input:not([type=hidden]), select, textarea, summary, iframe, frame, object, embed, [role=button], [role=link], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option]';
  const formProp = <K extends 'action' | 'method' | 'target' | 'elements'>(form: HTMLFormElement, name: K) =>
    Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, name)!.get!.call(form) as HTMLFormElement[K];
  const formAttr = (form: HTMLFormElement, name: string) => Element.prototype.getAttribute.call(form, name);
  const BLOCKING = ['text', 'search', 'url', 'tel', 'email', 'password', 'number'];
  const isTextField = (e: Element) =>
    e.tagName === 'INPUT' && BLOCKING.includes((e as HTMLInputElement).type || 'text');
  const isSubmitterEl = (e: Element) =>
    (e.tagName === 'BUTTON' && ((e as HTMLButtonElement).type || 'submit') === 'submit') ||
    (e.tagName === 'INPUT' && ['submit', 'image'].includes((e as HTMLInputElement).type));
  const submittersOf = (owner: HTMLFormElement): Element[] => {
    const root = owner.getRootNode() as Document | ShadowRoot;
    const images = [...root.querySelectorAll('input[type=image]')].filter(i => (i as HTMLInputElement).form === owner);
    const all = [...new Set([...(formProp(owner, 'elements') as unknown as Element[]), ...images])].filter(
      isSubmitterEl,
    );
    return all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  };

  const enterButtonOf = (el: Element, owner: HTMLFormElement): Element | undefined => {
    const all = submittersOf(owner);
    return isTextField(el) ? all[0] : all.find(b => !b.matches(':disabled'));
  };

  const UNQUOTED = new Set(['SELECT', 'TEXTAREA', 'DATALIST', 'OPTION', 'OPTGROUP', 'SCRIPT', 'STYLE', 'TEMPLATE']);

  const unquoted = (el: Element) => UNQUOTED.has(el.tagName) || el.getAttribute('role') === 'option';
  const shownText = (el: Element, max: number): string => {
    if (unquoted(el)) return '';
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: n =>
        n.nodeType !== Node.ELEMENT_NODE
          ? NodeFilter.FILTER_ACCEPT
          : unquoted(n as Element) || (n as Element).checkVisibility?.() === false
            ? NodeFilter.FILTER_REJECT
            : NodeFilter.FILTER_SKIP,
    });
    let out = '';
    for (let n = walker.nextNode(); n && out.length <= max * 2; n = walker.nextNode()) out += ` ${n.nodeValue ?? ''}`;
    out = out.replace(/\s+/g, ' ').trim();
    return out.length > max ? `${out.slice(0, max - 1)}…` : out;
  };

  const holdsValue = (e: Element) =>
    e.tagName === 'TEXTAREA' ||
    e.tagName === 'SELECT' ||
    (e.tagName === 'INPUT' &&
      !['checkbox', 'radio', 'button', 'submit', 'reset', 'image'].includes((e as HTMLInputElement).type));

  const nameOf = (e: Element) =>
    (
      e.getAttribute('aria-label') ||
      (holdsValue(e)
        ? [...((e as HTMLInputElement).labels ?? [])].map(l => shownText(l, 100)).join(' ')
        : (e as HTMLElement).innerText || (e as HTMLInputElement).value) ||
      e.getAttribute('alt') ||
      e.getAttribute('title') ||
      ''
    ).trim();

  const POINTER_EVENTS = [
    'pointerdown',
    'mousedown',
    'pointerup',
    'mouseup',
    'click',
    'auxclick',
    'dblclick',
    'contextmenu',
  ];
  const PRESSES = ['pointerdown', 'mousedown'];
  const TEXT_EVENTS = ['keydown', 'keypress', 'beforeinput', 'input', 'keyup'];
  let guard: {
    report: GuardReport;
    remove: () => void;
    renew: (lifetimeMs: number) => void;
    text?: { target: Element; roots: ShadowRoot[]; accepts: (hit: Element | null) => boolean };
  } | null = null;
  let lastReport: GuardReport = { verdict: 'none', hit: '', seen: [] };

  const rootsOf = (el: Element): ShadowRoot[] => {
    const roots: ShadowRoot[] = [];
    for (let root = el.getRootNode(); root instanceof ShadowRoot; root = root.host.getRootNode()) roots.unshift(root);
    return roots;
  };
  const deepElementFromPoint = (x: number, y: number, roots: ShadowRoot[]): Element | null => {
    let el = document.elementFromPoint(x, y);
    for (const root of roots) {
      if (!el || el !== root.host) break;
      el = root.elementFromPoint(x, y) ?? el;
    }
    return el;
  };
  const deepActiveElement = (roots: ShadowRoot[]): Element | null => {
    let el = document.activeElement;
    for (const root of roots) {
      if (!el || el !== root.host) break;
      el = root.activeElement ?? el;
    }
    return el;
  };

  const install = (
    types: string[],
    handler: (e: Event) => void,
    lifetimeMs: number,
    report: GuardReport,
    text?: { target: Element; roots: ShadowRoot[]; accepts: (hit: Element | null) => boolean },
  ) => {
    for (const type of types) window.addEventListener(type, handler, true);
    const remove = () => {
      for (const type of types) window.removeEventListener(type, handler, true);
      clearTimeout(timer);
      if (guard?.remove === remove) guard = null;
    };
    let timer = setTimeout(remove, lifetimeMs);
    const renew = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(remove, ms);
    };
    guard = { report, remove, renew, text };
    lastReport = report;
  };
  const note = (report: GuardReport, type: string) => {
    if (report.seen.length < 100) report.seen.push(type);
  };

  let blockCount = 0;
  let blockObserver: MutationObserver | null = null;
  const BLOCKS =
    'form, dialog, [role=dialog], [role=alertdialog], [role=menu], [role=listbox], article, section, li, tr, table, main, nav';

  const api = {
    version: 1,

    state(el: Element) {
      const tag = el.tagName.toLowerCase();
      const input = el as HTMLInputElement;
      const type = tag === 'input' ? (input.type || 'text').toLowerCase() : '';
      const textInput =
        tag === 'textarea' ||
        (tag === 'input' &&
          !['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'hidden', 'range', 'color'].includes(
            type,
          ));
      const contentEditable = (el as HTMLElement).isContentEditable === true;
      const enabled = !disabledByAncestor(el);
      const readOnly = textInput && (input.readOnly || el.getAttribute('aria-readonly') === 'true');
      const editable = enabled && ((textInput && !readOnly) || contentEditable);
      let checked: boolean | 'mixed' | null = null;
      if (tag === 'input' && (type === 'checkbox' || type === 'radio'))
        checked = input.indeterminate ? 'mixed' : input.checked;
      else if (el.hasAttribute('aria-checked')) {
        const a = el.getAttribute('aria-checked');
        checked = a === 'mixed' ? 'mixed' : a === 'true';
      }
      let value: string | null = null;
      if (tag === 'input' || tag === 'textarea' || tag === 'select') value = (el as HTMLInputElement).value;
      else if (contentEditable) value = (el as HTMLElement).innerText;
      const visible =
        typeof (el as any).checkVisibility === 'function'
          ? (el as any).checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })
          : true;
      return {
        connected: el.isConnected,
        tag,
        type,
        role: el.getAttribute('role') ?? '',
        visible,
        enabled,
        editable,
        contentEditable,
        checked,
        value,
        inShadow: el.getRootNode() instanceof ShadowRoot,
        autocomplete: (el.getAttribute('autocomplete') ?? '').toLowerCase(),
        name: el.getAttribute('name') ?? '',
        id: el.id,
        multiple: tag === 'select' && (el as HTMLSelectElement).multiple,
        focused: (() => {
          let a: Element | null = document.activeElement;
          while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
          const own = el.getRootNode() as Document | ShadowRoot;
          return a === el || own.activeElement === el;
        })(),
      };
    },

    selectOption(el: Element, values: string[]) {
      const select = el as HTMLSelectElement;
      const options = [...select.options];
      const norm = (t: string) => t.replace(/\s+/g, ' ').trim().toLowerCase();
      const listing = options.map(o => ({ index: o.index, value: o.value, label: o.label }));
      const picked: HTMLOptionElement[] = [];
      for (const value of values) {
        let matches = options.filter(o => o.value === value);
        if (!matches.length) matches = options.filter(o => o.label === value);
        if (!matches.length) matches = options.filter(o => norm(o.text) === norm(value));
        if (!matches.length)
          return { ok: false, error: 'NO_SUCH_OPTION' as const, options: listing, selected: [], problem: value };
        if (matches.length > 1)
          return { ok: false, error: 'AMBIGUOUS_OPTION' as const, options: listing, selected: [], problem: value };
        picked.push(matches[0]);
      }
      if (!select.multiple && picked.length > 1) {
        return {
          ok: false,
          error: 'AMBIGUOUS_OPTION' as const,
          options: listing,
          selected: [],
          problem: values.join(', '),
        };
      }
      const requested = picked.map(o => ({ index: o.index, value: o.value, label: o.label }));
      for (const o of options) o.selected = picked.includes(o);
      select.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        ok: true,
        options: listing,
        selected: [...select.selectedOptions].map(o => o.label),
        requested,
      };
    },

    fileInputFacts(el: Element) {
      const input = el as HTMLInputElement;
      const isFileInput = el instanceof HTMLInputElement && input.type === 'file';
      return {
        isFileInput,
        multiple: isFileInput && input.multiple,
        accept: isFileInput ? input.accept : '',
        disabled: isFileInput && input.disabled,
      };
    },

    fileChunk(_el: Element, key: string, chunk: string) {
      const chunks = fileChunks.get(key) ?? [];
      chunks.push(chunk);
      fileChunks.set(key, chunks);
      return chunks.reduce((n, c) => n + c.length, 0);
    },

    setFiles(el: Element, specs: Array<{ key: string; name: string; mimeType: string }>) {
      const input = el as HTMLInputElement;
      const transfer = new DataTransfer();
      for (const spec of specs) {
        const binary = atob((fileChunks.get(spec.key) ?? []).join(''));
        fileChunks.delete(spec.key);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        transfer.items.add(new File([bytes], spec.name, { type: spec.mimeType }));
      }
      input.files = transfer.files;
      input.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      return [...(input.files ?? [])].map(f => ({ name: f.name, size: f.size, type: f.type }));
    },

    fileList(el: Element) {
      return [...((el as HTMLInputElement).files ?? [])].map(f => ({ name: f.name, size: f.size, type: f.type }));
    },

    selectedOptions(el: Element) {
      return [...((el as HTMLSelectElement).selectedOptions ?? [])].map(o => ({
        index: o.index,
        value: o.value,
        label: o.label,
      }));
    },

    watchBlock(el: Element) {
      blockObserver?.disconnect();
      blockCount = 0;
      let block: Element | null = el.closest(BLOCKS);
      if (!block) {
        const root = el.getRootNode();
        block = root instanceof ShadowRoot ? root.host : document.body;
      }
      blockObserver = new MutationObserver(records => {
        blockCount += records.length;
      });
      blockObserver.observe(block ?? document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true,
      });
      return api.describe(block ?? document.documentElement);
    },

    blockMutations() {
      return blockCount;
    },

    navigationTarget(el: Element, mode: 'activate' | 'enter') {
      for (let n: Node | null = el; n; n = composedParent(n)) {
        if (n.nodeType !== 1) continue;
        const e = n as HTMLAnchorElement;
        if ((e.tagName === 'A' || e.tagName === 'AREA') && e.hasAttribute('href')) {
          const url = e.href;
          if (url.toLowerCase().startsWith('javascript:')) return null;
          return { kind: 'link' as const, url, method: 'GET', newTab: !!e.target && e.target !== '_self' };
        }
      }
      const control = el as HTMLButtonElement;
      const form = (control as any).form as HTMLFormElement | null | undefined;
      if (!form) return null;
      const submitter = isSubmitterEl(el);
      if (mode === 'activate' && !submitter) return null;
      const via = (submitter ? el : mode === 'enter' ? enterButtonOf(el, form) : undefined) as
        HTMLButtonElement | undefined;
      const url = via?.hasAttribute('formaction') ? via.formAction : formProp(form, 'action');
      const method = (via?.getAttribute('formmethod') || formProp(form, 'method') || 'get').toUpperCase();
      const target = via?.getAttribute('formtarget') || formProp(form, 'target');
      return { kind: 'form' as const, url, method, newTab: !!target && target !== '_self' };
    },

    defaultButtonOf(el: Element) {
      const owner = (el as any).form as HTMLFormElement | null | undefined;
      return owner ? (enterButtonOf(el, owner) ?? null) : null;
    },

    approximateName(el: Element) {
      return nameOf(el);
    },

    formFacts(el: Element) {
      const tag = el.tagName.toLowerCase();
      const type = ((el as HTMLInputElement).type ?? '').toLowerCase();
      const testIds = ['data-testid', 'data-test', 'data-qa', 'data-test-id']
        .map(a => el.getAttribute(a) ?? '')
        .join(' ');
      const classes = `${typeof el.className === 'string' ? el.className : ''} ${testIds} ${el.id}`.trim();
      const DATES = ['date', 'month', 'week', 'time', 'datetime-local'];
      const owner = (el as any).form as HTMLFormElement | null | undefined;
      const field = (tag === 'input' && [...BLOCKING, ...DATES].includes(type || 'text')) || tag === 'select';
      let form: FormFacts['form'] = null;
      if (owner) {
        const elements = [...formProp(owner, 'elements')] as Element[];
        const fieldEls = elements.filter(
          e =>
            ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.tagName) &&
            !['hidden', 'submit', 'image', 'button', 'reset'].includes((e as HTMLInputElement).type),
        );
        const blocking = elements.filter(isTextField);
        const submitters = submittersOf(owner);
        const first = enterButtonOf(el, owner) as HTMLButtonElement | HTMLInputElement | undefined;
        const via = (isSubmitterEl(el) ? el : first) as HTMLButtonElement | HTMLInputElement | undefined;
        const method = (via?.getAttribute('formmethod') || formAttr(owner, 'method') || 'get').toLowerCase();
        const action = via?.hasAttribute('formaction') ? via.formAction : formProp(owner, 'action');
        const search =
          formAttr(owner, 'role') === 'search' ||
          !!owner.closest('[role=search], search') ||
          elements.some(e => e.tagName === 'INPUT' && (e as HTMLInputElement).type === 'search') ||
          (method === 'get' && fieldEls.length === 1 && fieldEls[0].tagName !== 'TEXTAREA');
        form = {
          method,
          action,
          search,
          fields: fieldEls.length,
          blockingFields: blocking.length,
          hasSubmitButton: submitters.length > 0,
          defaultButton: first ? { name: nameOf(first), disabled: first.matches(':disabled') } : null,
        };
      }
      const findMoney = (text: string): string => {
        const signs = '$€£¥￥₹₩₽₴';
        const codes = [
          'USD',
          'EUR',
          'GBP',
          'JPY',
          'CNY',
          'RMB',
          'CZK',
          'PLN',
          'HUF',
          'UAH',
          'RUB',
          'CHF',
          'Kč',
          'zł',
          'Ft',
          'руб',
          'грн',
          '元',
          '円',
        ];
        const number = '\\d[\\d.,\\u00a0\\u202f ]*\\d|\\d';
        const before = new RegExp(`[${signs}]\\s?(?:${number})`);
        const after = new RegExp(`(?:${number})\\s?(?:[${signs}]|(?:${codes.join('|')})(?![\\p{L}]))`, 'iu');
        return (before.exec(text) ?? after.exec(text))?.[0] ?? '';
      };
      let money = '';
      for (const box of [el, el.parentElement]) {
        if (!money && box) money = findMoney(((box as HTMLElement).innerText ?? '').trim());
      }
      const html = el as HTMLElement;
      const textEntry =
        tag === 'textarea' ||
        html.isContentEditable === true ||
        (tag === 'input' && [...BLOCKING, ''].includes(type) && type !== 'password');
      const role = (el.getAttribute('role') ?? '').toLowerCase();
      const words = [el.getAttribute('name'), el.getAttribute('placeholder'), el.getAttribute('aria-label'), el.id]
        .filter(Boolean)
        .join(' ');
      const searchField =
        type === 'search' ||
        role === 'searchbox' ||
        role === 'combobox' ||
        !!el.closest('[role=search], search') ||
        /\b(search|query|find|lookup)\b|^q$|搜索|查找|検索/i.test(words);
      return {
        tag,
        type,
        classes,
        textEntry,
        searchField,
        isLink: !!el.closest('a[href], area[href]'),
        submitter: isSubmitterEl(el) && !!owner,
        field,
        form,
        money,
      };
    },

    labelFor(input: Element) {
      const labels = [...((input as HTMLInputElement).labels ?? [])];
      return labels.find(l => l.getClientRects().length > 0 && l.getBoundingClientRect().width > 0) ?? null;
    },

    labelPoint(input: Element) {
      const label = api.labelFor(input);
      if (!label) return null;
      const r = label.getBoundingClientRect();
      const roots = rootsOf(label);
      for (const fy of [0.5, 0.3, 0.7]) {
        for (const fx of [0.5, 0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.8, 0.9, 0.05, 0.95]) {
          const hit = deepElementFromPoint(r.left + fx * r.width, r.top + fy * r.height, roots);
          if (hit && api.hitAccepts(input, hit).accepted) return { fx, fy };
        }
      }
      return null;
    },

    pageFacts() {
      const text = (el: Element) => shownText(el, 120);
      const visible = (el: Element) => (el as HTMLElement).getClientRects().length > 0;
      const alerts = [
        ...document.querySelectorAll('[role=alert], [role=status], [aria-live=assertive], [aria-live=polite], output'),
      ]
        .filter(visible)
        .map(text)
        .filter(Boolean);
      const invalid = [...document.querySelectorAll(':invalid')]
        .filter(el => 'validationMessage' in el && (el as HTMLInputElement).validationMessage && el.tagName !== 'FORM')
        .map(el => (el as HTMLInputElement).validationMessage);
      const layers = [
        ...document.querySelectorAll('dialog[open], [role=dialog], [role=alertdialog], [aria-modal=true]'),
      ]
        .filter(visible)
        .map(
          el =>
            `${el.getAttribute('role') ?? el.tagName.toLowerCase()} "${el.getAttribute('aria-label') ?? shownText(el, 60)}"`,
        );
      for (const field of document.querySelectorAll('[aria-invalid=true]')) {
        for (const id of `${field.getAttribute('aria-errormessage') ?? ''} ${field.getAttribute('aria-describedby') ?? ''}`
          .split(/\s+/)
          .filter(Boolean)) {
          const message = document.getElementById(id);
          const t = message && visible(message) ? shownText(message, 120) : '';
          if (t && !invalid.includes(t)) invalid.push(t);
        }
      }
      return { alerts, invalid, layers, notices: api.notices() };
    },

    notices() {
      const ERROR_NAME =
        /(^|[-_\s])(errors?|err|danger|alert|warn(ing)?|invalid|fail(ed|ure)?|negative|critical|blocked|denied|chyba)([-_\s]|$)/i;
      const MESSAGE_NAME =
        /(^|[-_\s])(notice|notification|message|msg|flash|toast|callout|feedback|banner|status|info)([-_\s]|$)/i;
      const rgb = (value: string): number[] | null => {
        const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+))?/.exec(value);
        if (!m || (m[4] !== undefined && Number(m[4]) < 0.3)) return null;
        return [Number(m[1]), Number(m[2]), Number(m[3])];
      };
      const reddish = (c: number[] | null, box: boolean) =>
        !!c &&
        (box
          ? c[0] >= 190 && c[0] - c[1] >= 25 && c[0] - c[2] >= 20
          : c[0] >= 140 && c[0] >= c[1] * 1.7 && c[0] >= c[2] * 1.7);
      const shown = (el: Element) => el.getClientRects().length > 0 && (el as any).checkVisibility?.() !== false;
      const ownText = (el: Element) =>
        [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && (n.nodeValue ?? '').trim().length > 1);
      const found: Array<{ el: Element; error: boolean }> = [];
      const all = document.body ? document.body.querySelectorAll('*') : [];
      const limit = Math.min(all.length, 6000);
      for (let i = 0; i < limit; i++) {
        const el = all[i];
        const tag = el.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE' || tag === 'NOSCRIPT' || tag === 'OPTION')
          continue;
        const role = el.getAttribute('role') ?? '';
        const live = el.getAttribute('aria-live') ?? '';
        const names = `${typeof el.className === 'string' ? el.className : ''} ${el.id}`;
        let error = role === 'alert' || role === 'alertdialog' || live === 'assertive' || ERROR_NAME.test(names);
        let message = error || role === 'status' || live === 'polite' || MESSAGE_NAME.test(names);
        if (!message && !ownText(el)) continue;
        const style = getComputedStyle(el);
        if (reddish(rgb(style.backgroundColor), true) || reddish(rgb(style.borderLeftColor), false)) error = true;
        if (ownText(el) && reddish(rgb(style.color), false)) error = true;
        message ||= error;
        if (message && shown(el)) found.push({ el, error });
      }
      const fit = found
        .map(f => ({ ...f, text: shownText(f.el, 401) }))
        .filter(f => f.text.length >= 3 && f.text.length <= 400 && !f.el.querySelector('input, select, textarea'));
      const notices: Array<{ text: string; error: boolean }> = [];
      for (const { el, error, text: full } of fit) {
        if (fit.some(f => f.el !== el && f.el.contains(el))) continue;
        const text = full.length > 200 ? `${full.slice(0, 199)}…` : full;
        const inner = error || found.some(f => f.error && el.contains(f.el));
        const known = notices.find(n => n.text === text);
        if (known) known.error ||= inner;
        else notices.push({ text, error: inner });
        if (notices.length >= 8) break;
      }
      return notices;
    },

    contextOf(container: Element, target: Element) {
      let inside = false;
      for (let n: Node | null = target; n; n = composedParent(n)) if (n === container) inside = true;
      return { inside, text: api.textDigest(container, 2000), shown: shownText(container, 80) };
    },

    focused() {
      let a: Element | null = document.activeElement;
      while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
      return a;
    },

    documentFocused() {
      const active = document.activeElement;
      return document.hasFocus() && (!active || active === document.body || active === document.documentElement);
    },

    activeIn(root: Node) {
      return (root as ShadowRoot).activeElement ?? null;
    },

    hasText(text: string) {
      const norm = (t: string) => t.replace(/\s+/g, ' ').trim();
      return norm(document.body?.innerText ?? '').includes(norm(text));
    },

    selectContents(el: Element) {
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') {
        try {
          (el as HTMLInputElement).select();
          return true;
        } catch {
          return false;
        }
      }
      const selection = (el.getRootNode() as Document).getSelection?.() ?? document.getSelection();
      if (!selection) return false;
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      return true;
    },

    setNativeValue(el: Element, value: string) {
      const proto = Object.getPrototypeOf(el);
      const setter =
        Object.getOwnPropertyDescriptor(proto, 'value')?.set ??
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return (el as HTMLInputElement).value;
    },

    textDigest(el: Element, max = 80) {
      let out = '';
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n && out.length <= max; n = walker.nextNode())
        out = (out + (n.nodeValue ?? '')).replace(/\s+/g, ' ').trimStart();
      return out.trim().slice(0, max);
    },

    nameSources(el: Element) {
      const attrs = ['aria-label', 'aria-labelledby', 'title'].map(a => el.getAttribute(a) ?? '');
      const labelled = ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)
        ? [...((el as HTMLInputElement).labels ?? [])].map(l => api.textDigest(l)).sort()
        : [];
      return [...attrs, ...labelled].join('\u001f');
    },

    mutations() {
      return mutationCount;
    },

    hitAccepts(target: Element, hit: Node) {
      let nested: Element | null = null;
      for (let n: Node | null = hit; n; n = composedParent(n)) {
        if (n === target) {
          return nested ? { accepted: false, kind: 'nested' as const } : { accepted: true, kind: 'inside' as const };
        }
        if (n.nodeType === 1) {
          const el = n as Element;
          if (!nested && el.matches(NESTED_CONTROL) && !(el as HTMLElement).isContentEditable) nested = el;
        }
        if (n.parentNode instanceof ShadowRoot) nested = null;
      }
      for (let n: Node | null = hit; n; n = composedParent(n)) {
        if (n.nodeType !== 1) continue;
        const el = n as Element;
        if (el.tagName === 'LABEL') {
          if ((el as HTMLLabelElement).control === target) return { accepted: true, kind: 'label' as const };
          break;
        }
        if (el.matches(INTERACTIVE)) break;
      }
      for (let n: Node | null = target; n; n = composedParent(n)) {
        if (n === hit) return { accepted: false, kind: 'ancestor' as const };
      }
      return { accepted: false, kind: 'other' as const };
    },

    armGuard(target: Element, mode: 'pointer' | 'text', lifetimeMs = 4000, unfocused = false) {
      guard?.remove();
      const roots = rootsOf(target);
      const accepts = (hit: Element | null) =>
        hit === target || (unfocused && (!hit || hit === document.documentElement));
      const report: GuardReport =
        mode === 'text'
          ? { verdict: 'none', hit: '', seen: [], accepted: 0, strayKeyups: 0 }
          : { verdict: 'none', hit: '', seen: [], accepted: 0 };
      const cancel = (e: Event) => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const handler = (e: Event) => {
        if (!e.isTrusted) return;
        note(report, e.type);
        if (report.verdict === 'cancelled') return cancel(e);
        let hit: Element | null = null;
        if (mode === 'pointer') {
          if (!PRESSES.includes(e.type)) return;
          const m = e as MouseEvent;
          hit = deepElementFromPoint(m.clientX, m.clientY, roots);
        } else {
          hit = deepActiveElement(roots);
        }
        const accepted = mode === 'pointer' ? !!hit && api.hitAccepts(target, hit).accepted : accepts(hit);
        if (accepted) {
          report.verdict = 'passed';
          if (mode === 'pointer' || e.type === 'keydown' || e.type === 'beforeinput') report.accepted!++;
          return;
        }
        if (mode === 'text' && e.type === 'keyup') {
          report.strayKeyups!++;
          return cancel(e);
        }
        report.verdict = 'cancelled';
        report.hit = hit ? api.describe(hit) : 'nothing';
        cancel(e);
      };
      install(
        mode === 'pointer' ? POINTER_EVENTS : TEXT_EVENTS,
        handler,
        lifetimeMs,
        report,
        mode === 'text' ? { target, roots, accepts } : undefined,
      );
    },

    armDocumentGuard(lifetimeMs = 4000) {
      api.armGuard(document.body ?? document.documentElement, 'text', lifetimeMs, true);
    },

    armAwayGuard(lifetimeMs = 4000) {
      guard?.remove();
      const report: GuardReport = { verdict: 'none', hit: '', seen: [], strayKeyups: 0 };
      const handler = (e: Event) => {
        if (!e.isTrusted) return;
        note(report, e.type);
        if (report.verdict === 'none' && e.type !== 'keyup') {
          report.verdict = 'cancelled';
          report.hit = document.activeElement ? api.describe(document.activeElement) : 'nothing';
        }
        if (report.verdict !== 'cancelled') report.strayKeyups!++;
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      install(TEXT_EVENTS, handler, lifetimeMs, report);
    },

    armBlockGuard(kind: 'pointer' | 'text', lifetimeMs = 4000) {
      guard?.remove();
      const report: GuardReport = { verdict: 'cancelled', hit: 'withheld', seen: [] };
      const handler = (e: Event) => {
        if (!e.isTrusted) return;
        note(report, e.type);
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      install(kind === 'pointer' ? POINTER_EVENTS : TEXT_EVENTS, handler, lifetimeMs, report);
    },

    stepGuard(lifetimeMs = 4000) {
      const g = guard;
      const copy = (r: GuardReport) => ({ ...r, seen: [...r.seen] });
      if (!g?.text) return { ...copy(lastReport), armed: false, focusOk: false, focus: '' };
      g.renew(lifetimeMs);
      const hit = deepActiveElement(g.text.roots);
      const focusOk = g.text.accepts(hit);
      return { ...copy(g.report), armed: true, focusOk, focus: hit ? api.describe(hit) : 'nothing' };
    },

    renewGuard(lifetimeMs = 4000) {
      if (!guard) return false;
      guard.renew(lifetimeMs);
      return true;
    },

    armAncestorGuard(lifetimeMs = 4000) {
      guard?.remove();
      const report: GuardReport = { verdict: 'none', hit: '', seen: [] };
      const handler = (e: Event) => {
        if (!e.isTrusted) return;
        note(report, e.type);
        if (report.verdict === 'none' && PRESSES.includes(e.type)) {
          report.verdict = 'cancelled';
          const m = e as MouseEvent;
          const hit = document.elementFromPoint(m.clientX, m.clientY);
          report.hit = hit ? api.describe(hit) : 'nothing';
        }
        if (report.verdict === 'cancelled') {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      };
      install(POINTER_EVENTS, handler, lifetimeMs, report);
    },

    readGuard() {
      return { ...lastReport, seen: [...lastReport.seen] };
    },

    disarm() {
      guard?.remove();
    },

    viewport() {
      return { width: window.innerWidth, height: window.innerHeight };
    },

    scrollInfo(el: Element | null) {
      const e = (el ?? document.scrollingElement ?? document.documentElement) as Element;
      return {
        top: e.scrollTop,
        left: e.scrollLeft,
        height: e.scrollHeight,
        width: e.scrollWidth,
        clientHeight: e.clientHeight,
        clientWidth: e.clientWidth,
      };
    },

    describe(node: Node) {
      const el = (node.nodeType === 1 ? node : node.parentElement) as Element | null;
      if (!el) return node.nodeName.toLowerCase();
      let out = el.tagName.toLowerCase();
      if (el.id) out += `#${el.id}`;
      const classes = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : [];
      if (classes.length) out += `.${classes.slice(0, 3).join('.')}`;
      const role = el.getAttribute('role');
      if (role) out += `[role=${role}]`;
      const text = shownText(el, 60);
      if (text) out += ` "${text}"`;
      return out;
    },
  };

  Object.defineProperty(g, '__nbProbe', { value: api, enumerable: false, configurable: false, writable: false });
}
