export const LAYOUT_STYLES = [
  'display',
  'visibility',
  'opacity',
  'cursor',
  'pointer-events',
  'overflow-x',
  'overflow-y',
  'position',
  'z-index',
  'content-visibility',
] as const;

type Rect = [number, number, number, number];

interface RareString {
  index: number[];
  value: number[];
}
interface RareBoolean {
  index: number[];
}
interface RareInteger {
  index: number[];
  value: number[];
}

export interface RawDocument {
  documentURL: number;
  frameId: number;
  scrollOffsetX?: number;
  scrollOffsetY?: number;
  contentWidth?: number;
  contentHeight?: number;
  nodes: {
    parentIndex?: number[];
    nodeType?: number[];
    shadowRootType?: RareString;
    nodeName?: number[];
    nodeValue?: number[];
    backendNodeId?: number[];
    attributes?: number[][];
    inputChecked?: RareBoolean;
    contentDocumentIndex?: RareInteger;
    isClickable?: RareBoolean;
  };
  layout: {
    nodeIndex: number[];
    styles: number[][];
    bounds: Rect[];
    clientRects?: Rect[];
    scrollRects?: Rect[];
  };
}

export interface RawSnapshot {
  documents: RawDocument[];
  strings: string[];
}

export interface LayoutNode {
  index: number;
  backendNodeId: number;
  parent: number;
  tag: string;
  attrs: Record<string, string>;
  bounds: Rect | null;
  client: Rect | null;
  styles: Record<string, string>;
  clickable: boolean;
  scrollable: boolean;
  checked: boolean;
}

export interface LayoutDocument {
  frameId: string;
  url: string;
  scrollX: number;
  scrollY: number;
  contentWidth: number;
  contentHeight: number;
  byIndex: LayoutNode[];
  byBackendId: Map<number, LayoutNode>;
  ownerOfDocument: Map<number, number>;
  digest(index: number, max?: number): string;
  text(index: number, max?: number): string;
}

export function digestText(raw: string, max = 80): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, max);
}

const UNQUOTED = new Set(['select', 'textarea', 'datalist', 'option', 'optgroup']);

export function decodeSnapshot(snapshot: RawSnapshot, scale = 1): LayoutDocument[] {
  const css = (rect: Rect | undefined): Rect | null =>
    !rect ? null : scale === 1 ? rect : [rect[0] / scale, rect[1] / scale, rect[2] / scale, rect[3] / scale];
  const S = snapshot.strings;
  const str = (i: number | undefined) => (i === undefined || i < 0 ? '' : (S[i] ?? ''));
  const docs: LayoutDocument[] = snapshot.documents.map(doc => {
    const n = doc.nodes;
    const count = n.nodeName?.length ?? 0;
    const parent = n.parentIndex ?? [];
    const type = n.nodeType ?? [];
    const clickable = new Set(n.isClickable?.index ?? []);
    const checked = new Set(n.inputChecked?.index ?? []);
    const children: number[][] = Array.from({ length: count }, () => []);
    for (let i = 0; i < count; i++) if (parent[i] >= 0) children[parent[i]].push(i);
    const layoutOf = new Map<number, number>();
    doc.layout.nodeIndex.forEach((nodeIndex, i) => layoutOf.set(nodeIndex, i));

    const inShadow = new Set(n.shadowRootType?.index ?? []);
    const ownTree = (i: number) => children[i].filter(c => type[c] !== 11);
    const digestOf = (root: number, max: number): string => {
      let out = '';
      const own = inShadow.has(root);
      const stack = [root];
      while (stack.length && out.length <= max) {
        const i = stack.pop()!;
        if (type[i] === 3) {
          if (inShadow.has(i) === own) out = (out + str(n.nodeValue?.[i])).replace(/\s+/g, ' ').trimStart();
        } else for (const c of ownTree(i).reverse()) stack.push(c);
      }
      return out.trim().slice(0, max);
    };
    const textCache = new Map<string, string>();
    const textOf = (root: number, separator: string): string => {
      const key = (i: number) => `${separator}${i}`;
      const stack: Array<[number, boolean]> = [[root, false]];
      while (stack.length) {
        const [i, ready] = stack.pop()!;
        if (textCache.has(key(i))) continue;
        const kids = ownTree(i);
        if (!ready) {
          stack.push([i, true]);
          for (const c of kids) if (!textCache.has(key(c))) stack.push([c, false]);
          continue;
        }
        if (separator && (UNQUOTED.has(str(n.nodeName?.[i]).toLowerCase()) || byIndex[i]?.attrs.role === 'option')) {
          textCache.set(key(i), '');
          continue;
        }
        const parts: string[] = type[i] === 3 ? [str(n.nodeValue?.[i])] : [];
        let length = 0;
        for (const c of kids) {
          const t = textCache.get(key(c)) ?? '';
          parts.push(t);
          length += t.length;
          if (length > 8000) break;
        }
        textCache.set(key(i), parts.join(separator));
      }
      return textCache.get(key(root)) ?? '';
    };

    const byIndex: LayoutNode[] = [];
    const byBackendId = new Map<number, LayoutNode>();
    for (let i = 0; i < count; i++) {
      if (type[i] === 3) {
        const text: LayoutNode = {
          index: i,
          backendNodeId: n.backendNodeId?.[i] ?? 0,
          parent: parent[i] ?? -1,
          tag: '#text',
          attrs: {},
          bounds: layoutOf.has(i) ? css(doc.layout.bounds[layoutOf.get(i)!]) : null,
          client: null,
          styles: {},
          clickable: false,
          scrollable: false,
          checked: false,
        };
        byIndex[i] = text;
        byBackendId.set(text.backendNodeId, text);
        continue;
      }
      if (type[i] !== 1) continue;
      const attrs: Record<string, string> = {};
      const list = n.attributes?.[i] ?? [];
      for (let a = 0; a + 1 < list.length; a += 2) attrs[str(list[a]).toLowerCase()] = str(list[a + 1]);
      const li = layoutOf.get(i);
      const styles: Record<string, string> = {};
      if (li !== undefined) LAYOUT_STYLES.forEach((name, k) => (styles[name] = str(doc.layout.styles[li]?.[k])));
      const client = li !== undefined ? doc.layout.clientRects?.[li] : undefined;
      const scroll = li !== undefined ? doc.layout.scrollRects?.[li] : undefined;
      const overflowing =
        !!client &&
        !!scroll &&
        (scroll[3] > client[3] + 1 || scroll[2] > client[2] + 1) &&
        client[3] > 0 &&
        client[2] > 0;
      const scrollable =
        overflowing && /(auto|scroll)/.test(`${styles['overflow-x'] ?? ''} ${styles['overflow-y'] ?? ''}`);
      const node: LayoutNode = {
        index: i,
        backendNodeId: n.backendNodeId?.[i] ?? 0,
        parent: parent[i] ?? -1,
        tag: str(n.nodeName?.[i]).toLowerCase(),
        attrs,
        bounds: li !== undefined ? css(doc.layout.bounds[li]) : null,
        client: client ?? null,
        styles,
        clickable: clickable.has(i),
        scrollable,
        checked: checked.has(i),
      };
      byIndex[i] = node;
      byBackendId.set(node.backendNodeId, node);
    }
    const ownerOfDocument = new Map<number, number>();
    const cdi = n.contentDocumentIndex;
    cdi?.index.forEach((ownerIndex, k) => ownerOfDocument.set(cdi.value[k], ownerIndex));
    return {
      frameId: str(doc.frameId),
      url: str(doc.documentURL),
      scrollX: (doc.scrollOffsetX ?? 0) / scale,
      scrollY: (doc.scrollOffsetY ?? 0) / scale,
      contentWidth: (doc.contentWidth ?? 0) / scale,
      contentHeight: (doc.contentHeight ?? 0) / scale,
      byIndex,
      byBackendId,
      ownerOfDocument,
      digest: (index: number, max = 80) => digestOf(index, max),
      text: (index: number, max = 120) => digestText(textOf(index, ' '), max),
    };
  });
  return docs;
}

export function isRendered(node: LayoutNode): boolean {
  if (!node.bounds) return false;
  const [, , w, h] = node.bounds;
  return (
    w > 0 &&
    h > 0 &&
    node.styles.visibility !== 'hidden' &&
    node.styles.display !== 'none' &&
    node.styles.opacity !== '0'
  );
}

const NATIVE_CONTROLS = new Set(['button', 'select', 'textarea', 'summary']);

export function nameSources(doc: LayoutDocument, node: LayoutNode): string {
  const attrs = ['aria-label', 'aria-labelledby', 'title'].map(a => node.attrs[a] ?? '');
  const labelled = ['input', 'select', 'textarea'].includes(node.tag)
    ? labelsOf(doc, node)
        .map(l => doc.digest(l.index))
        .sort()
    : [];
  return [...attrs, ...labelled].join('\u001f');
}

export function isNativeControl(node: LayoutNode): boolean {
  if (NATIVE_CONTROLS.has(node.tag)) return true;
  if (node.tag === 'a' && 'href' in node.attrs) return true;
  return node.tag === 'input' && node.attrs.type !== 'hidden';
}

export function layoutSignal(node: LayoutNode, parent: LayoutNode | undefined): string | null {
  if (node.tag === 'body' || node.tag === 'html' || node.tag === 'label') return null;
  if (isNativeControl(node)) return 'native control';
  if ('contenteditable' in node.attrs && node.attrs.contenteditable !== 'false') return 'contenteditable';
  const tabindex = Number(node.attrs.tabindex);
  if ('tabindex' in node.attrs && Number.isFinite(tabindex) && tabindex >= 0) return 'tabindex';
  if (node.clickable) return 'click listener';
  if (node.styles.cursor === 'pointer' && parent?.styles.cursor !== 'pointer') return 'pointer cursor';
  if (node.scrollable) return 'scrollable';
  return null;
}

export function layoutRole(node: LayoutNode, signal: string): string {
  if (signal === 'scrollable') return 'scrollable';
  if (node.tag === 'input')
    return node.attrs.type === 'checkbox' ? 'checkbox' : node.attrs.type === 'radio' ? 'radio' : 'textbox';
  if (node.tag === 'a') return 'link';
  if (node.tag === 'select') return 'combobox';
  if (node.tag === 'textarea') return 'textbox';
  if (signal === 'contenteditable') return 'textbox';
  return 'clickable';
}

export function layoutHint(node: LayoutNode): string {
  let out = node.tag;
  if (node.attrs.id) out += `#${node.attrs.id}`;
  const classes = (node.attrs.class ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 2);
  if (classes.length) out += `.${classes.join('.')}`;
  return out;
}

export function labelsOf(doc: LayoutDocument, input: LayoutNode): LayoutNode[] {
  const out: LayoutNode[] = [];
  for (let p = doc.byIndex[input.parent]; p; p = doc.byIndex[p.parent]) {
    if (p.tag === 'label') {
      out.push(p);
      break;
    }
  }
  if (input.attrs.id) {
    for (const node of doc.byIndex)
      if (node?.tag === 'label' && node.attrs.for === input.attrs.id && !out.includes(node)) out.push(node);
  }
  return out;
}
