import { LayerError } from '../protocol/errors';
import type { EpochStore, SessionId } from './ports';

export interface RefPrint {
  role: string;
  name: string;
  shown?: string;
  tag: string;
  text: string;
  names?: string;
  nth: number | null;
  context: { backendNodeId: number; digest: string } | null;
}

export function shownName(print: Pick<RefPrint, 'name' | 'shown'>): string {
  return print.shown ?? print.name;
}

export type StaleReason = 'document' | 'frame-detached' | 'debugger-detached';

export interface RefRecord {
  ref: string;
  tabId: number;
  sessionId: SessionId;
  frameId: string;
  loaderId: string;
  backendNodeId: number;
  source: 'ax' | 'layout';
  print: RefPrint;
  stale: StaleReason | null;
}

export interface NodeKey {
  tabId: number;
  sessionId: SessionId;
  frameId: string;
  loaderId: string;
  backendNodeId: number;
}

function keyOf(k: NodeKey): string {
  return `${k.tabId}|${k.sessionId ?? ''}|${k.frameId}|${k.loaderId}|${k.backendNodeId}`;
}

export function epochLabel(epoch: number): string {
  if (!Number.isInteger(epoch) || epoch < 0) throw new Error(`Invalid epoch ${epoch}`);
  let n = epoch;
  let out = '';
  do {
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  } while (n > 0);
  return out;
}

export function randomEpochLabel(random: (n: number) => Uint8Array = defaultRandom): string {
  const bytes = random(12);
  let out = '';
  for (let i = 0; i < 12; i++) out += String.fromCharCode(65 + (bytes[i] % 26));
  return out;
}

function defaultRandom(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n));
}

export interface Epoch {
  prefix: string;
  persisted: boolean;
}

export async function reserveEpoch(store: EpochStore, random?: (n: number) => Uint8Array): Promise<Epoch> {
  try {
    const last = await store.read();
    const next = last === null ? 0 : last + 1;
    await store.write(next);
    return { prefix: epochLabel(next), persisted: true };
  } catch {
    return { prefix: randomEpochLabel(random), persisted: false };
  }
}

const MAX_STALE = 20_000;

export class RefRegistry {
  readonly prefix: string;
  #counter = 0;
  #byKey = new Map<string, RefRecord>();
  #byRef = new Map<string, RefRecord>();
  #stale: string[] = [];
  #mainLoader = new Map<number, { frameId: string; loaderId: string }>();

  constructor(epoch: Epoch | string) {
    this.prefix = typeof epoch === 'string' ? epoch : epoch.prefix;
  }

  assign(key: NodeKey, source: RefRecord['source'], print: RefPrint): RefRecord {
    const k = keyOf(key);
    const existing = this.#byKey.get(k);
    if (existing && !existing.stale) {
      existing.print = print;
      existing.source = source;
      return existing;
    }
    const record: RefRecord = { ref: `${this.prefix}${++this.#counter}`, ...key, source, print, stale: null };
    this.#byKey.set(k, record);
    this.#byRef.set(record.ref, record);
    return record;
  }

  get(ref: string): RefRecord | undefined {
    return this.#byRef.get(ref);
  }

  findLive(tabId: number, frameId: string, loaderId: string, backendNodeId: number): RefRecord | undefined {
    for (const record of this.#byKey.values()) {
      if (
        record.tabId === tabId &&
        record.frameId === frameId &&
        record.loaderId === loaderId &&
        record.backendNodeId === backendNodeId &&
        !record.stale
      ) {
        return record;
      }
    }
    return undefined;
  }

  get counter(): number {
    return this.#counter;
  }

  live(tabId: number): RefRecord[] {
    return [...this.#byRef.values()].filter(r => r.tabId === tabId && !r.stale);
  }

  #markStale(predicate: (r: RefRecord) => boolean, reason: StaleReason): number {
    let n = 0;
    for (const record of this.#byRef.values()) {
      if (record.stale || !predicate(record)) continue;
      record.stale = reason;
      this.#byKey.delete(keyOf(record));
      this.#stale.push(record.ref);
      n++;
    }
    while (this.#stale.length > MAX_STALE) this.#byRef.delete(this.#stale.shift()!);
    return n;
  }

  reconcile(tabId: number, frames: ReadonlyArray<{ frameId: string; loaderId: string; parentFrameId?: string }>): void {
    const main = frames.find(f => !f.parentFrameId);
    if (main) {
      const previous = this.#mainLoader.get(tabId);
      if (previous && previous.frameId === main.frameId && previous.loaderId !== main.loaderId) {
        this.#markStale(r => r.tabId === tabId, 'document');
      }
      this.#mainLoader.set(tabId, { frameId: main.frameId, loaderId: main.loaderId });
    }
    const current = new Map(frames.map(f => [f.frameId, f.loaderId]));
    this.#markStale(r => r.tabId === tabId && !current.has(r.frameId), 'frame-detached');
    this.#markStale(r => r.tabId === tabId && current.get(r.frameId) !== r.loaderId, 'document');
  }

  documentChanged(tabId: number, frameIds: ReadonlyArray<string>): void {
    const ids = new Set(frameIds);
    this.#markStale(r => r.tabId === tabId && ids.has(r.frameId), 'document');
  }

  framesDetached(tabId: number, frameIds: ReadonlyArray<string>): void {
    const ids = new Set(frameIds);
    this.#markStale(r => r.tabId === tabId && ids.has(r.frameId), 'frame-detached');
  }

  tabDetached(tabId: number): void {
    this.#mainLoader.delete(tabId);
    this.#markStale(r => r.tabId === tabId, 'debugger-detached');
  }
}

export interface Shown {
  source: RefRecord['source'];
  print: RefPrint;
}

export class KnownSet {
  #byTab = new Map<number, Map<string, Shown>>();

  replace(tabId: number, shown: Iterable<[string, Shown]>): void {
    this.#byTab.set(tabId, new Map(shown));
  }

  add(tabId: number, shown: Iterable<[string, Shown]>): void {
    let map = this.#byTab.get(tabId);
    if (!map) this.#byTab.set(tabId, (map = new Map()));
    for (const [ref, what] of shown) map.set(ref, what);
  }

  shown(tabId: number, ref: string): Shown | undefined {
    return this.#byTab.get(tabId)?.get(ref);
  }

  remove(tabId: number, refs: Iterable<string>): void {
    const set = this.#byTab.get(tabId);
    if (set) for (const ref of refs) set.delete(ref);
  }

  forget(tabId: number): void {
    this.#byTab.delete(tabId);
  }

  has(tabId: number, ref: string): boolean {
    return this.#byTab.get(tabId)?.has(ref) ?? false;
  }

  size(tabId: number): number {
    return this.#byTab.get(tabId)?.size ?? 0;
  }
}

const STALE_ERRORS: Record<StaleReason, 'STALE_DOCUMENT' | 'FRAME_DETACHED' | 'DEBUGGER_DETACHED'> = {
  document: 'STALE_DOCUMENT',
  'frame-detached': 'FRAME_DETACHED',
  'debugger-detached': 'DEBUGGER_DETACHED',
};

export function lookupRef(registry: RefRegistry, known: KnownSet, ref: string, tabId?: number): RefRecord {
  const record = registry.get(ref);
  if (!record) throw new LayerError('REF_UNKNOWN', `Ref ${ref} is not known`);
  if (tabId !== undefined && tabId !== record.tabId) {
    throw new LayerError('REF_TAB_MISMATCH', `Ref ${ref} belongs to tab ${record.tabId}, not tab ${tabId}`);
  }
  if (record.stale) {
    const code = STALE_ERRORS[record.stale];
    const what =
      record.stale === 'document'
        ? 'its frame has loaded a new document'
        : record.stale === 'frame-detached'
          ? 'its frame is gone'
          : 'the debugger detached from its tab';
    throw new LayerError(code, `Ref ${ref} is no longer valid: ${what}`);
  }
  if (!known.has(record.tabId, ref)) {
    throw new LayerError('REF_NOT_PRESENTED', `Ref ${ref} was not in the latest observation of tab ${record.tabId}`);
  }
  const shown = known.shown(record.tabId, ref);
  return shown ? { ...record, ...shown } : record;
}
