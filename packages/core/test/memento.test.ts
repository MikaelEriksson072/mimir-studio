import { describe, expect, it } from 'vitest';
import { keep, ownBytes, putBack, settle } from '../src/memento';

class Counter {
  n = 0;
  readonly bytes = new Uint8Array(10_000);
  list: { v: number }[] = [];
  readonly byName = new Map<string, { v: number }>();
  readonly seen = new Set<number>();
  other: Counter | null = null;
  hook: (() => number) | null = null;
}

describe('a state kept and put back in place', () => {
  it('puts back fields, arrays, Maps, Sets and typed arrays into the same objects', () => {
    const c = new Counter(), first = { v: 1 };
    c.list.push(first); c.byName.set('a', first); c.seen.add(1); c.bytes[5000] = 7;
    c.hook = () => c.n;
    const bytes = c.bytes, list = c.list, hook = c.hook;
    const k = keep(c);
    c.n = 5; first.v = 9; c.list.push({ v: 2 }); c.list = [{ v: 3 }]; c.byName.set('b', { v: 4 }); c.byName.delete('a'); c.seen.add(2); c.seen.delete(1);
    c.bytes[5000] = 8; c.bytes[9999] = 1; (c as { late?: number }).late = 3; c.hook = null;
    putBack(k);
    expect(c.n).toBe(0);
    expect(c.list).toBe(list);
    expect(c.list).toEqual([{ v: 1 }]);
    expect(c.list[0]).toBe(first);
    expect([...c.byName]).toEqual([['a', first]]);
    expect([...c.seen]).toEqual([1]);
    expect(c.bytes).toBe(bytes);
    expect([c.bytes[5000], c.bytes[9999]]).toEqual([7, 0]);
    // (a field it got since is gone; a function is the one it had: what it closes over is the same objects)
    expect('late' in c).toBe(false);
    expect(c.hook).toBe(hook);
    expect(c.hook!()).toBe(0);
  });

  it('follows objects that hold each other, and keeps an object two fields share as one', () => {
    const a = new Counter(), b = new Counter();
    a.other = b; b.other = a;
    const shared = { v: 1 };
    a.list.push(shared); b.list.push(shared);
    const k = keep(a);
    b.n = 3; shared.v = 2; b.other = null;
    putBack(k);
    expect(b.n).toBe(0);
    expect(b.other).toBe(a);
    expect(a.list[0]).toBe(b.list[0]);
    expect(shared.v).toBe(1);
  });

  it('shares with the state kept before what did not change: a typed array by pieces of 4 KB', () => {
    const c = new Counter();
    c.list.push({ v: 1 }, { v: 2 });
    const k1 = keep(c);
    expect(k1.bytes).toBeGreaterThanOrEqual(10_000);
    // nothing changed: nothing new is kept
    expect(keep(c, k1).bytes).toBe(0);
    // a byte of the second piece: that piece only (4096 bytes), and no object
    c.bytes[4100] = 1;
    const k2 = keep(c, k1);
    expect(k2.bytes).toBe(4096);
    expect(ownBytes(k2, k1)).toBe(4096);
    expect(ownBytes(k2, null)).toBe(k1.bytes);
    // the last piece is the 1808 bytes left
    c.bytes[9999] = 1;
    expect(keep(c, k2).bytes).toBe(10_000 - 2 * 4096);
    // each state puts back its own
    putBack(k1);
    expect([c.bytes[4100], c.bytes[9999]]).toEqual([0, 0]);
    putBack(k2);
    expect([c.bytes[4100], c.bytes[9999]]).toEqual([1, 0]);
  });

  it('leaves alone what is settled and what is not its own', () => {
    const c = new Counter(), done = settle({ v: 1 }), theirs = { v: 1 }, mine = { v: 1 };
    c.list.push(done, theirs, mine);
    const k = keep(c, null, o => o === theirs);
    expect(k.of.has(done)).toBe(false);
    expect(k.of.has(theirs)).toBe(false);
    done.v = 2; theirs.v = 2; mine.v = 2; c.list.length = 0;
    putBack(k);
    // (the list has them again; only the one that is its own, and not settled, is as it was)
    expect(c.list).toEqual([{ v: 2 }, { v: 2 }, { v: 1 }]);
  });
});
