/* 5.3c a file that starts itself through the system's vectors. A program file that loads over BASIC's and the KERNAL's
 * vectors in RAM ($0300-$0333) with LOAD"name",8,1 (or from tape) gives some of them addresses of its own, and the C64
 * goes through them without being asked: the KERNAL through the STOP vector for each byte it loads, BASIC through its
 * main loop's ($0302) when the LOAD is done and it goes to READY. So the file starts where its changed vectors lead,
 * not at its first byte, which is a vector's (Ocean's Miami Vice: one file from $0302, BASIC's main loop vector
 * $0330). The vectors are word blocks, and what the changed ones point at in the file is traced from.
 * A file that loads over the stack page starts itself in the same way, through the return address of the KERNAL's
 * LOAD (findStackStart). */
import type { Ctx } from './context';
import type { CartBlock, CartStart } from './cartridge';
import type { Addr, EntryKind } from '../types';
import { T } from '../model';
import { hwVector } from '../c64/hwinfo';
import { $4, word } from '../util/hex';

/** where the system's vectors in RAM are, and after them */
const VEC_START = 0x0300, VEC_END = 0x0334;
/** the lowest address such a file loads at: the page under the vectors (the BASIC input buffer and the system's
 *  variables; a tape's boot file starts in it). A file from lower down is a copy of memory, not a file a LOAD starts */
const LOWEST = 0x0200;
/** the runs of vectors: BASIC's, and the KERNAL's (the SYS registers and USR's jump are between them) */
const RUNS: readonly { start: Addr; end: Addr; label: string; whose: string }[] = [
  { start: 0x0300, end: 0x030c, label: 'basic_vectors', whose: 'BASIC\'s vectors' },
  { start: 0x0314, end: 0x0334, label: 'kernal_vectors', whose: 'the KERNAL\'s vectors' },
];
/** The vectors a C64 goes through by itself as it loads a file and goes back to READY, the first to be gone through
 *  first: STOP's (for each byte loaded), then what BASIC calls when the LOAD is done (CLALL as it clears its
 *  variables, CHROUT for READY., its main loop's), its error vector; the others after them by address. */
const FIRST: readonly Addr[] = [0x0328, 0x032c, 0x0326, 0x0302, 0x0300];
/** the interrupts' vectors, whose routines are not where the program starts */
const INTERRUPTS: ReadonlyMap<Addr, EntryKind> = new Map<Addr, EntryKind>([[0x0314, 'irq'], [0x0316, 'brk'], [0x0318, 'nmi']]);

/**
 * The start of a first file that loads over the system's vectors: the vectors it changes that point into the loaded
 * bytes, the one the C64 goes through first as the program's start (`entry`), the others as routines, and the vectors
 * as word blocks. Null when the first file is no such file, or changes none of them into its own bytes.
 */
export function findVectorStart(ctx: Ctx): CartStart | null {
  const { files, mem, owner, project, loaded, L } = ctx;
  const f = files[0];
  if (!f || ctx.cart !== 'none' || project.bank != null || f.chip != null || f.vsf) return null;
  const end = f.load + f.bytes.length;
  if (f.load < LOWEST || f.load >= VEC_END || end <= VEC_START) return null;
  const ours = (a: Addr) => owner[a] === 0 && owner[a + 1] === 0;
  const changed: { at: Addr; to: Addr; name: string; title: string }[] = [];
  for (let at = VEC_START; at < VEC_END; at += 2) {
    const v = hwVector(at);
    if (!v || v.base !== at || !ours(at)) continue;
    const to = word(mem, at);
    if (to !== v.deflt && loaded(to)) changed.push({ at, to, name: v.name, title: v.title });
  }
  if (!changed.length) return null;
  const rank = (at: Addr) => (INTERRUPTS.has(at) ? 0x20000 + at : FIRST.includes(at) ? FIRST.indexOf(at) : 0x10000 + at);
  changed.sort((a, b) => rank(a.at) - rank(b.at));
  const entries: CartStart['entries'] = [];
  for (const c of changed) {
    const kind: EntryKind = INTERRUPTS.get(c.at) ?? (entries.some(e => e.kind === 'entry') ? 'sub' : 'entry');
    if (!entries.some(e => e.a === c.to)) entries.push({ a: c.to, kind, name: null, what: `${c.name} (${$4(c.at)}, ${c.title})` });
  }
  // the vectors the file has, up to where its own code starts among them (a file can have code from $0330, over
  // LOAD's and SAVE's vectors, which nothing goes through once it runs)
  const blocks: CartBlock[] = [];
  for (const r of RUNS) {
    const a = Math.max(r.start, f.load + ((f.load ^ r.start) & 1));
    let e = Math.min(r.end, end);
    for (const x of entries) if (x.a > a && x.a < e) e = x.a;
    e -= (e - a) & 1;
    if (e - a < 2) continue;
    blocks.push({ start: a, end: e, type: T.WORDS, props: {}, reason: `${r.whose} in RAM, which the file loads over: the C64 goes through them, so the ones it changes start its code`, label: r.label });
  }
  const start = entries.find(e => e.kind === 'entry');
  L('ok', `${f.name} loads over the system's vectors and starts itself through them: ${changed.map(c => `${c.name} at ${$4(c.at)} leads to ${$4(c.to)}`).join(', ')}` +
    (start ? `. The program starts at ${$4(start.a)}` : ''), changed[0].at, 'entry');
  return { blocks, entries };
}

/** The stack page, and where the return address of BASIC's LOAD is in it when the LOAD was typed at READY (the stack
 *  pointer is $f9 after it): the KERNAL's LOAD ends with an RTS that takes its two bytes. */
const STACK = 0x0100, STACK_END = 0x0200, LOAD_RETURN = 0x01f8;

/**
 * The start of a first file that loads over the stack page (5.3c): its bytes there are one address over and over,
 * and when the KERNAL's LOAD is done its RTS takes that address for the one it was called from, so the file starts at
 * the byte after it (Domark's Licence to Kill and Tengen's Dragon Spirit: BOOT from $0100, 257 bytes of $02, the code
 * at $0203). The address must be there three times around the LOAD's own (a stack that was in use, in a copy of
 * memory, has other addresses beside it), and lead into the file past the addresses. Null when the first file is no
 * such file.
 */
export function findStackStart(ctx: Ctx): CartStart | null {
  const { files, mem, owner, project, L } = ctx;
  const f = files[0];
  if (!f || ctx.cart !== 'none' || project.bank != null || f.chip != null || f.vsf) return null;
  if (f.load < STACK || f.load > LOAD_RETURN - 2) return null;
  const ours = (a: Addr) => owner[a] === 0;
  for (let a = LOAD_RETURN - 2; a < LOAD_RETURN + 4; a++) if (!ours(a)) return null;
  const ret = word(mem, LOAD_RETURN), to = (ret + 1) & 0xffff;
  if (word(mem, LOAD_RETURN - 2) !== ret || word(mem, LOAD_RETURN + 2) !== ret) return null;
  // the addresses: down and up from the LOAD's own while they are the same (a byte at a time when the address is one
  // byte twice, as it most often is: the file's fill can be an odd number of bytes)
  const same = (mem[LOAD_RETURN] === mem[LOAD_RETURN + 1]), step = same ? 1 : 2;
  const is = (a: Addr) => (same ? ours(a) && mem[a] === (ret & 0xff) : ours(a) && ours(a + 1) && word(mem, a) === ret);
  let start = LOAD_RETURN, end = LOAD_RETURN + 2;
  while (start - step >= STACK && is(start - step)) start -= step;
  while (end + step <= (same ? 0x10000 : STACK_END) && is(end)) end += step;
  if (!ours(to) || (to >= start && to < end)) return null;
  const reason = `the stack page, which the file loads over: the KERNAL's LOAD returns through it, to the address after ${$4(ret)}`;
  L('ok', `${f.name} loads over the stack page and starts itself through it: the KERNAL's LOAD returns through ${$4(LOAD_RETURN)}, where the file has ${$4(ret)}. The program starts at ${$4(to)}`, LOAD_RETURN, 'entry');
  return {
    blocks: [{ start, end, type: same ? T.FILL : T.WORDS, props: {}, reason, label: 'stack_return' }],
    entries: [{ a: to, kind: 'entry', name: null, what: `the stack's return address (${$4(LOAD_RETURN)})` }],
  };
}
