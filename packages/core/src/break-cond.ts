/* =====================================================================
 * Conditions on a debugger's breakpoints (spec 13.2c): a breakpoint with one stops the run only when its expression
 * holds as the instruction is about to run (`when`), and only every n-th time it would (`every`).
 *
 * The expression is read once into a function. In it:
 *   a x y s p pc          the registers (pc: the breakpoint's own address)
 *   n v b d i z c         the flags, 1 or 0
 *   raster cycle          the VIC's raster line and the cycle in it (the whole C64; 0 in memory only)
 *   value old addr        a watchpoint's condition only (spec 13.2f): the byte's value (the one written, or the one
 *                         about to be read), what it was before the write, and the byte's address
 *   mem(e)  [e]           the byte at an address, as the CPU sees it;  word(e): the two bytes there, low first
 *   $d020 %1010 53280     numbers; a name of the program or the hardware (VIC_RASTER, loop) is its address
 *   == = != < <= > >=     comparisons, 1 or 0;  && || !  and, or, not
 *   + - * & | ^ << >> ~   arithmetic and bits;  ( ) groups
 * The registers and the flags are read in any case (A, a); a program's own name spelled like one of them is the
 * register. A value that is not 0 holds.
 * ===================================================================== */
import type { Addr } from './types';

/** A breakpoint's condition (Project.breakConds, by the breakpoint's address): the expression that must hold, and how
 *  many times it must be reached for each stop (missing or 1: every time). */
export interface BreakCond { when?: string; every?: number }

/** what an expression reads: the registers, memory as the CPU sees it, and where the VIC is */
/** (`value`, `old`, `addr`: a watchpoint's byte, in a watchpoint's condition) */
export interface CondContext { a: number; x: number; y: number; s: number; p: number; pc: number; peek: (a: Addr) => number; raster: number; cycle: number; value?: number; old?: number; addr?: number }
export type CondFn = (c: CondContext) => number;

const FLAG_BITS: Readonly<Record<string, number>> = { n: 0x80, v: 0x40, b: 0x10, d: 0x08, i: 0x04, z: 0x02, c: 0x01 };
const OPS2 = ['==', '!=', '<=', '>=', '&&', '||', '<<', '>>'];

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string };

function tokens(text: string): Tok[] | string {
  const out: Tok[] = [];
  for (let i = 0; i < text.length;) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    let m: RegExpExecArray | null;
    const rest = text.slice(i);
    if ((m = /^\$([0-9a-f]+)/i.exec(rest))) { out.push({ t: 'num', v: parseInt(m[1], 16) }); i += m[0].length; continue; }
    if ((m = /^%([01]+)/.exec(rest))) { out.push({ t: 'num', v: parseInt(m[1], 2) }); i += m[0].length; continue; }
    if ((m = /^[0-9]+/.exec(rest))) { out.push({ t: 'num', v: parseInt(m[0], 10) }); i += m[0].length; continue; }
    if ((m = /^[A-Za-z_][\w.]*/.exec(rest))) { out.push({ t: 'id', v: m[0] }); i += m[0].length; continue; }
    const two = OPS2.find(o => rest.startsWith(o));
    if (two) { out.push({ t: 'op', v: two }); i += 2; continue; }
    if ('=<>!+-*&|^~()[],'.includes(ch)) { out.push({ t: 'op', v: ch }); i++; continue; }
    return `"${ch}" is not part of a condition`;
  }
  return out;
}

class Fail extends Error { }

/**
 * A condition read into a function, or why it cannot be: `names` are the program's and the hardware's names (each an
 * address or a number). An empty text is no condition (it always holds). `watch`: it is a watchpoint's, which has
 * `value`, `old` and `addr` too (a program's own name spelled like one of them is then the watchpoint's).
 */
export function compileCond(text: string, names: ReadonlyMap<string, number> = new Map(), watch = false): { fn: CondFn } | { error: string } {
  if (!text.trim()) return { fn: () => 1 };
  const toks = tokens(text);
  if (typeof toks === 'string') return { error: toks };
  let i = 0;
  const peekTok = () => toks[i];
  const isOp = (v: string) => { const t = toks[i]; return !!t && t.t === 'op' && t.v === v; };
  const take = (v: string) => { if (isOp(v)) { i++; return true; } return false; };
  const need = (v: string) => { if (!take(v)) throw new Fail(`"${v}" is missing${toks[i] ? ` before "${String(toks[i].v)}"` : ' at the end'}`); };

  const binary = (next: () => CondFn, ops: Record<string, (l: number, r: number) => number>): CondFn => {
    let left = next();
    for (;;) {
      const t = peekTok();
      const f = t && t.t === 'op' ? ops[t.v] : undefined;
      if (!f) return left;
      i++;
      const l = left, r = next();
      left = c => f(l(c), r(c));
    }
  };
  const primary = (): CondFn => {
    const t = toks[i++];
    if (!t) throw new Fail('The condition ends where a value is expected');
    if (t.t === 'num') { const v = t.v; return () => v; }
    if (t.t === 'op') {
      if (t.v === '(') { const e = or(); need(')'); return e; }
      if (t.v === '[') { const e = or(); need(']'); return c => c.peek(e(c) & 0xffff) & 0xff; }
      throw new Fail(`"${t.v}" is where a value is expected`);
    }
    const id = t.v, low = id.toLowerCase();
    if (isOp('(')) {
      i++;
      const e = or(); need(')');
      if (low === 'mem' || low === 'byte' || low === 'peek') return c => c.peek(e(c) & 0xffff) & 0xff;
      if (low === 'word') return c => { const a = e(c) & 0xffff; return (c.peek(a) & 0xff) | ((c.peek((a + 1) & 0xffff) & 0xff) << 8); };
      throw new Fail(`${id}( ) is not known: mem(address) is a byte, word(address) two`);
    }
    switch (low) {
      case 'a': return c => c.a;
      case 'x': return c => c.x;
      case 'y': return c => c.y;
      case 's': case 'sp': return c => c.s;
      case 'p': return c => c.p;
      case 'pc': return c => c.pc;
      case 'raster': return c => c.raster;
      case 'cycle': return c => c.cycle;
    }
    if (watch) switch (low) {
      case 'value': return c => c.value ?? 0;
      case 'old': return c => c.old ?? 0;
      case 'addr': return c => c.addr ?? 0;
    }
    const bit = FLAG_BITS[low];
    if (bit) return c => (c.p & bit ? 1 : 0);
    const v = names.get(id);
    if (v == null) throw new Fail(!watch && (low === 'value' || low === 'old' || low === 'addr') ? `"${id}" is a watchpoint's: a breakpoint has the registers, the flags and mem(address)` : `"${id}" is not a register, a flag or a name of the program`);
    return () => v;
  };
  const unary = (): CondFn => {
    if (take('!')) { const e = unary(); return c => (e(c) ? 0 : 1); }
    if (take('-')) { const e = unary(); return c => -e(c); }
    if (take('~')) { const e = unary(); return c => ~e(c); }
    return primary();
  };
  const mul = () => binary(unary, { '*': (l, r) => l * r });
  const add = () => binary(mul, { '+': (l, r) => l + r, '-': (l, r) => l - r });
  const shift = () => binary(add, { '<<': (l, r) => l << r, '>>': (l, r) => l >> r });
  const rel = () => binary(shift, { '<': (l, r) => +(l < r), '<=': (l, r) => +(l <= r), '>': (l, r) => +(l > r), '>=': (l, r) => +(l >= r) });
  const eq = () => binary(rel, { '==': (l, r) => +(l === r), '=': (l, r) => +(l === r), '!=': (l, r) => +(l !== r) });
  const band = () => binary(eq, { '&': (l, r) => l & r });
  const bxor = () => binary(band, { '^': (l, r) => l ^ r });
  const bor = () => binary(bxor, { '|': (l, r) => l | r });
  const and = () => binary(bor, { '&&': (l, r) => +(l !== 0 && r !== 0) });
  function or(): CondFn { return binary(and, { '||': (l, r) => +(l !== 0 || r !== 0) }); }
  try {
    const fn = or();
    if (i < toks.length) return { error: `"${String(toks[i].v)}" is not expected there` };
    return { fn };
  } catch (e) {
    if (e instanceof Fail) return { error: e.message };
    throw e;
  }
}

/** A condition as it is said beside its breakpoint: `when a == $20`, `every 10th time`, or both. */
export function condText(c: BreakCond): string {
  const n = c.every && c.every > 1 ? c.every : 0;
  const nth = n ? `every ${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'} time` : '';
  const when = c.when?.trim() ? `when ${c.when.trim()}` : '';
  return [when, nth].filter(Boolean).join(', ');
}

/** a condition with nothing in it is none: its expression trimmed, `every` only when it is 2 or more; null: none */
export function tidyCond(c: BreakCond | null | undefined): BreakCond | null {
  const when = c?.when?.trim(), every = c?.every && Number.isFinite(c.every) && c.every >= 2 ? Math.floor(c.every) : 0;
  return when || every ? { ...(when ? { when } : {}), ...(every ? { every } : {}) } : null;
}

/** A project's conditions ready for a run: each breakpoint's expression as a function (null: it could not be read, and
 *  the breakpoint then stops as one without it) and its `every`. */
export interface ReadyCond { fn: CondFn | null; every: number; error?: string }
export function readyConds(conds: Readonly<Record<number, BreakCond>> | undefined, names: ReadonlyMap<string, number>): Map<Addr, ReadyCond> {
  const out = new Map<Addr, ReadyCond>();
  for (const [k, c] of Object.entries(conds ?? {})) {
    const t = tidyCond(c);
    if (!t) continue;
    const r = t.when ? compileCond(t.when, names) : null;
    out.set(Number(k), { fn: r && 'fn' in r ? r.fn : null, every: t.every ?? 1, ...(r && 'error' in r ? { error: r.error } : {}) });
  }
  return out;
}

/**
 * The run is at the breakpoint `c` is on: whether it stops there. Its expression must hold (one that could not be read
 * holds), and of the times it does, `hits` counts this one and every `every`-th stops. A breakpoint with no condition
 * (`c` undefined) is counted and stops. `at`: the breakpoint's address the times are counted by (the listing's, where
 * it is not the PC: a bank of a cartridge).
 */
export function condStops(c: ReadyCond | undefined, ctx: CondContext, hits: Map<Addr, number>, at: Addr = ctx.pc): boolean {
  if (c?.fn && !c.fn(ctx)) return false;
  const n = (hits.get(at) ?? 0) + 1;
  hits.set(at, n);
  return !c || c.every <= 1 || n % c.every === 0;
}
