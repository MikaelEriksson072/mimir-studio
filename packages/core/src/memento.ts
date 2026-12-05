/* =====================================================================
 * A thing's state kept, and put back in place (the whole C64 set back in time: c64/time-travel.ts).
 *
 * keep(root) walks everything `root` holds (its own fields and theirs: objects of classes, arrays, Maps, Sets and
 * typed arrays) and keeps a copy of what each holds; putBack() writes that back into the same objects, so that
 * whatever else has one of them (a closure, a hook, a view) goes on with it. A field that held another object then
 * holds it again (objects made since are let go), an array has its elements again, a typed array its bytes.
 *
 * What is kept is shared with the copy before it (`before`) where nothing changed: an object with the same fields has
 * the same record, and a typed array is kept in pieces of 4 KB, each piece the one before's when its bytes are the
 * same. So a second copy of a C64 costs what changed since the first: the pages of memory written, the logs' new
 * entries.
 *
 * Not walked: functions (a field keeps the function it had), WeakMaps and WeakSets (caches), what `leave` says is
 * somebody else's (kept as the reference it is), and what settle() was told will not change any more (a log's
 * finished entry, a picture taken: the field keeps it, its content is not looked at).
 * ===================================================================== */

/** the bytes of a piece of a typed array */
const PIECE = 4096;

/** what an object held: its own fields (`keys`, `vals`), an array's or a Set's elements (`vals`), a Map's entries
 *  (`keys`, `vals`), or a typed array's bytes in pieces */
interface Kept {
  kind: 0 | 1 | 2 | 3 | 4;
  keys: readonly unknown[] | null;
  vals: readonly unknown[] | null;
  pieces: readonly Uint8Array[] | null;
}

/** A state kept (keep): what each object held, and the bytes this one took that the one before it did not have. */
export interface Memento {
  readonly of: Map<object, Kept>;
  bytes: number;
}

const settled = new WeakSet<object>();
/** `o` will not change any more, nor what it holds: a state kept has it as it is and does not look into it. */
export function settle<T extends object>(o: T): T { settled.add(o); return o; }

type View = ArrayBufferView & { readonly byteLength: number };
const isView = (o: object): o is View => ArrayBuffer.isView(o) && !(o instanceof DataView);
/** (what is kept as the reference it is, not looked into) */
const opaque = (o: object): boolean =>
  typeof o === 'function' || settled.has(o) || o instanceof WeakMap || o instanceof WeakSet || o instanceof ArrayBuffer || o instanceof DataView
  || o instanceof Date || o instanceof RegExp || o instanceof Promise || o instanceof Error;

/** the bytes of `piece` are those of `live` from `off` on */
function sameBytes(live: Uint8Array, off: number, piece: Uint8Array): boolean {
  const n = piece.length;
  if (((live.byteOffset + off) & 3) === 0 && (n & 3) === 0 && (piece.byteOffset & 3) === 0) {
    const a = new Uint32Array(live.buffer, live.byteOffset + off, n >> 2), b = new Uint32Array(piece.buffer, piece.byteOffset, n >> 2);
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  for (let i = 0; i < n; i++) if (live[off + i] !== piece[i]) return false;
  return true;
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!Object.is(a[i], b[i])) return false;
  return true;
};

/**
 * The state of `root` and of all it holds, kept. `before`: the state kept last (what did not change since is shared
 * with it); `leave`: objects that are not the root's own (kept as the references they are).
 */
export function keep(root: object, before: Memento | null = null, leave: ((o: object) => boolean) | null = null): Memento {
  const of = new Map<object, Kept>(), was = before?.of ?? null;
  let bytes = 0;
  const todo: object[] = [root];
  const see = (v: unknown) => { if (v !== null && typeof v === 'object' && !of.has(v)) todo.push(v); };
  while (todo.length) {
    const o = todo.pop()!;
    if (of.has(o) || opaque(o) || (o !== root && leave?.(o))) continue;
    const p = was?.get(o) ?? null;
    if (isView(o)) {
      const live = new Uint8Array(o.buffer, o.byteOffset, o.byteLength), n = live.length, old = p?.kind === 4 ? p.pieces! : null;
      const pieces: Uint8Array[] = [];
      let same = !!old;
      for (let off = 0, k = 0; off < n; off += PIECE, k++) {
        const len = Math.min(PIECE, n - off), q = old?.[k];
        if (q && q.length === len && sameBytes(live, off, q)) pieces.push(q);
        else { pieces.push(live.slice(off, off + len)); bytes += len; same = false; }
      }
      of.set(o, same && old!.length === pieces.length ? p! : { kind: 4, keys: null, vals: null, pieces });
      continue;
    }
    let kind: Kept['kind'] = 0, keys: unknown[] | null = null, vals: unknown[];
    if (Array.isArray(o)) { kind = 1; vals = o.slice(); }
    else if (o instanceof Map) { kind = 2; keys = [...o.keys()]; vals = [...o.values()]; }
    else if (o instanceof Set) { kind = 3; vals = [...o]; }
    else { const ks = Object.keys(o); keys = ks; vals = ks.map(k => (o as Record<string, unknown>)[k]); }
    if (p && p.kind === kind && sameList(vals, p.vals!) && (keys == null || sameList(keys, p.keys!))) of.set(o, p);
    else { of.set(o, { kind, keys, vals, pieces: null }); bytes += 8 * (vals.length + (keys?.length ?? 0)) + 48; }
    if (keys && kind === 2) for (const k of keys) see(k);
    for (const v of vals) see(v);
  }
  return { of, bytes };
}

/** Everything a state kept has is as it was then: written back into the objects themselves. */
export function putBack(m: Memento): void {
  for (const [o, k] of m.of) {
    if (k.kind === 4) {
      const live = new Uint8Array((o as View).buffer, (o as View).byteOffset, (o as View).byteLength);
      let off = 0;
      for (const p of k.pieces!) { live.set(p, off); off += p.length; }
    } else if (k.kind === 1) {
      const a = o as unknown[], v = k.vals!;
      a.length = v.length;
      for (let i = 0; i < v.length; i++) a[i] = v[i];
    } else if (k.kind === 2) {
      const map = o as Map<unknown, unknown>, ks = k.keys!, v = k.vals!;
      // (a Map keeps the order its keys went in: made again unless it is as it was)
      let same = map.size === ks.length, i = 0;
      if (same) for (const [key, val] of map) { if (!Object.is(key, ks[i]) || !Object.is(val, v[i])) { same = false; break; } i++; }
      if (!same) { map.clear(); for (let j = 0; j < ks.length; j++) map.set(ks[j], v[j]); }
    } else if (k.kind === 3) {
      const set = o as Set<unknown>, v = k.vals!;
      let same = set.size === v.length, i = 0;
      if (same) for (const val of set) { if (!Object.is(val, v[i])) { same = false; break; } i++; }
      if (!same) { set.clear(); for (const val of v) set.add(val); }
    } else {
      const rec = o as Record<string, unknown>, ks = k.keys as string[], v = k.vals!;
      for (let i = 0; i < ks.length; i++) if (!Object.is(rec[ks[i]], v[i])) rec[ks[i]] = v[i];
      // (a field it has got since)
      const now = Object.keys(rec);
      if (now.length !== ks.length) { const had = new Set(ks); for (const key of now) if (!had.has(key)) delete rec[key]; }
    }
  }
}

/** The bytes the state `m` has that `before` (the one kept before it; null: none) does not share with it: what letting
 *  go of `m` gives back when `before` is the one before it, and the one after it shares nothing only `m` has. */
export function ownBytes(m: Memento, before: Memento | null): number {
  let bytes = 0;
  for (const [o, k] of m.of) {
    const p = before?.of.get(o) ?? null;
    if (p === k) continue;
    if (k.kind === 4) {
      const old = p?.kind === 4 ? p.pieces! : null;
      k.pieces!.forEach((q, i) => { if (old?.[i] !== q) bytes += q.length; });
    } else bytes += 8 * (k.vals!.length + (k.keys?.length ?? 0)) + 48;
  }
  return bytes;
}
