/* Two things hold the same (time-travel.test.ts: a whole C64 set back in time against one run straight there): every
 * field of theirs, and of what they hold, walked side by side. Returns where the first difference is, null: none. */

const isView = (o: object): o is Uint8Array => ArrayBuffer.isView(o) && !(o instanceof DataView);

/** `skip`: fields left out by name (a clock's time, the past kept itself) */
export function sameState(a: unknown, b: unknown, skip: readonly string[] = []): string | null {
  const pairs = new Map<object, object>(), left = new Set(skip);
  const todo: [unknown, unknown, string][] = [[a, b, '']];
  while (todo.length) {
    const [x, y, at] = todo.pop()!;
    if (Object.is(x, y)) continue;
    if (typeof x !== typeof y) return `${at}: ${typeof x} and ${typeof y}`;
    if (typeof x === 'function') continue;
    if (typeof x !== 'object' || x === null || y === null) return `${at}: ${String(x)} and ${String(y)}`;
    const p = x as object, q = y as object;
    if (pairs.has(p)) { if (pairs.get(p) !== q) return `${at}: another object than before`; continue; }
    pairs.set(p, q);
    if (p instanceof WeakMap || p instanceof WeakSet) continue;
    if (Object.getPrototypeOf(p) !== Object.getPrototypeOf(q)) return `${at}: ${p.constructor?.name} and ${q.constructor?.name}`;
    if (isView(p)) {
      const u = new Uint8Array(p.buffer, p.byteOffset, p.byteLength), v = new Uint8Array((q as Uint8Array).buffer, (q as Uint8Array).byteOffset, (q as Uint8Array).byteLength);
      if (u.length !== v.length) return `${at}: ${u.length} and ${v.length} bytes`;
      for (let i = 0; i < u.length; i++) if (u[i] !== v[i]) return `${at}[byte ${i} of ${u.length}]: ${u[i]} and ${v[i]}`;
      continue;
    }
    if (Array.isArray(p)) {
      const r = q as unknown[];
      if (p.length !== r.length) return `${at}: ${p.length} and ${r.length} long`;
      for (let i = 0; i < p.length; i++) todo.push([p[i], r[i], `${at}[${i}]`]);
      continue;
    }
    if (p instanceof Map) {
      const r = q as Map<unknown, unknown>;
      if (p.size !== r.size) return `${at}: ${p.size} and ${r.size} entries`;
      const ks = [...p.keys()], rs = [...r.keys()];
      ks.forEach((k, i) => { todo.push([k, rs[i], `${at}.key${i}`], [p.get(k), r.get(rs[i]), `${at}.get(${typeof k === 'object' ? i : String(k)})`]); });
      continue;
    }
    if (p instanceof Set) {
      const r = q as Set<unknown>;
      if (p.size !== r.size) return `${at}: ${p.size} and ${r.size} members`;
      const ks = [...p], rs = [...r];
      ks.forEach((k, i) => todo.push([k, rs[i], `${at}.member${i}`]));
      continue;
    }
    const ks = Object.keys(p).filter(k => !left.has(k)), rs = Object.keys(q).filter(k => !left.has(k));
    if (ks.length !== rs.length || ks.some((k, i) => k !== rs[i])) return `${at}: fields ${ks.join(',')} and ${rs.join(',')}`;
    for (const k of ks) todo.push([(p as Record<string, unknown>)[k], (q as Record<string, unknown>)[k], `${at}.${k}`]);
  }
  return null;
}
