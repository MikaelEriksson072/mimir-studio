/* =====================================================================
 * A block put in an Assembler source at an address chosen in the memory map (spec 10.7, Insert at…): Insert block's lines
 * with a `* =` of their own go above a line of the source, and all the rest of the program stays where it is: what comes
 * after them there gets a `* =` with the address it had, when they would move it. The program is assembled with them
 * before anything is written. Where the block can be is asm-gfx-place.ts's work, and sid-relocate.ts's for music.
 * ===================================================================== */
import type { Addr, ScriptLang, Vfs } from './types';
import { asmGfxShown } from './asm-gfx-move';
import { isAsmGfxKind, type AsmGfxKind } from './asm-gfx-place';
import { asmLineSpans, checkAsm, type AsmCheck } from './asm-project';
import { langIs } from './code-lang';
import { h4 } from './util/hex';

export interface AsmInsertAtJob {
  /** the program as it is, with the file the block imports among its files */
  vfs: Vfs; main: string; lang: ScriptLang; args?: readonly string[];
  check: AsmCheck;
  /** the source, and the line the block goes above */
  file: string; at: number;
  /** the block's lines, their `* =` among them */
  text: string;
  /** what it is, where its first byte is to be, and how many bytes it has (null: as many as its lines write) */
  kind: AsmGfxKind | 'music'; to: Addr; size: number | null;
}
export interface AsmInsertAt {
  /** the lines to put in: the block's, and the `* =` of what comes after them */
  text: string;
  /** where what comes after them stays (null: nothing comes after them that they would move) */
  kept: Addr | null;
  /** the program's lines that set the VIC show the block there */
  shown: boolean;
  /** what is wrong with the program as it is: the lines are the block's alone then, and nothing was checked (null: it was) */
  unchecked: string | null;
  /** why it cannot be put in (null: the program assembles with it, and the rest of it is as it was) */
  problem: string | null;
}

/** Whether the program assembles as it is, so that its memory is known (one with no bytes yet does): null, or what is
 *  wrong with it */
export function asmProgramReads(c: AsmCheck): string | null {
  const x = c.problems[0];
  return !x || (!c.ranges.length && c.problems.length === 1 && !x.line) ? null : `${x.msg} (${x.file} line ${x.line})`;
}

const PROBE = 'mimir_here__';
/** The `* =` that keeps what comes after line `at` where it is: the address a label there has (null: the line is in no
 *  one place, as in a macro) */
function tailAt(o: Pick<AsmInsertAtJob, 'vfs' | 'main' | 'lang' | 'args' | 'file' | 'at'>): { tail: string; kept: Addr } | null {
  const tass = langIs(o.lang) === '64tass', lines = (o.vfs[o.file] as string).split(/\r?\n/);
  lines.splice(o.at - 1, 0, tass ? PROBE : `${PROBE}:`);
  try {
    const c = checkAsm({ ...o.vfs, [o.file]: lines.join('\n') }, o.main, o.lang, { args: o.args });
    const at = [...new Set([...c.names].filter(([n]) => n === PROBE || n.endsWith(`.${PROBE}`)).map(([, a]) => a))];
    if (at.length === 1 && at[0] >= 0 && at[0] <= 0xffff) return { kept: at[0], tail: `        * = $${h4(at[0]).toLowerCase()} ${tass ? ';' : '//'} what comes after the block stays where it was\n` };
  } catch { /* it has none */ }
  return null;
}

/** what a source with the block in it makes: null when the block is where it is to be, and all the rest is as it was */
function wrong(o: AsmInsertAtJob, c: AsmCheck, own: number, names: boolean): string | null {
  if (c.problems.length) {
    const p = c.problems[0], here = p.file === o.file && p.line >= o.at && p.line < o.at + own;
    return `The program does not assemble with it at $${h4(o.to)}: ${p.msg} (${here ? 'in the block\'s own lines' : `${p.file} line ${p.file === o.file && p.line >= o.at ? p.line - own : p.line}`})`;
  }
  const mine = new Uint8Array(0x10000), spans = asmLineSpans(c).get(o.file);
  // (its first line with bytes: a picture's screen, further down, can have a lower address of its own)
  let start = 0x10000;
  for (let l = o.at; l < o.at + own; l++) { const s = spans?.get(l); if (s) { if (start > 0xffff) start = s.start; mine.fill(1, s.start, s.end); } }
  if (start > 0xffff) return `The block would write no bytes on line ${o.at} of ${o.file}: that line is not part of what ${o.main} makes`;
  if (start !== o.to) return `The block would begin at $${h4(start)}, not at $${h4(o.to)}`;
  for (let a = 0; a < 0x10000; a++) {
    if (!o.check.asm.written[a]) continue;
    if (mine[a]) return `It would lie over what the program has at $${h4(a)}`;
    if (!c.asm.written[a] || c.asm.mem[a] !== o.check.asm.mem[a]) return `The rest of the program would not stay as it is (first at $${h4(a)}): put the caret on another line`;
  }
  // (a label with no bytes after it has moved too)
  if (names) for (const [n, v] of o.check.names) if (c.names.get(n) !== v) return `${n} would not stay where it is`;
  return null;
}

/** A source opened for a block of `own` lines at an address of its own: the lines that go right after it (none, when
 *  what follows stays where it is without). */
export function asmInsertAt(o: AsmInsertAtJob): AsmInsertAt {
  const text = `${o.text.replace(/\n*$/, '')}\n`, out: AsmInsertAt = { text, kept: null, shown: false, unchecked: asmProgramReads(o.check), problem: null };
  const src = o.vfs[o.file];
  if (typeof src !== 'string') return { ...out, text: '', problem: `${o.file} is not a source Mimir has` };
  if (out.unchecked) return out;
  const make = (t: string) => {
    const lines = src.split(/\r?\n/), own = t.split('\n').slice(0, -1);
    lines.splice(o.at - 1, 0, ...own);
    const vfs: Vfs = { ...o.vfs, [o.file]: lines.join('\n') };
    try { return { vfs, own: own.length, c: checkAsm(vfs, o.main, o.lang, { args: o.args }) }; } catch (e) { return e instanceof Error ? e.message : String(e); }
  };
  const seen = (m: { vfs: Vfs; c: AsmCheck }) => isAsmGfxKind(o.kind) && asmGfxShown(m.vfs, m.c, o.lang, o.kind, { start: o.to, end: Math.min(0x10000, o.to + (o.size ?? sizeOf(m.c, o))) });
  // without a `* =` after it first: where the source ends, or goes on with an address of its own, it needs none
  const bare = make(text);
  if (typeof bare === 'string') return { ...out, text: '', problem: bare };
  const no = wrong(o, bare.c, bare.own, true);
  if (!no) return { ...out, shown: seen(bare) };
  const t = tailAt(o);
  if (!t) return { ...out, text: '', problem: no };
  const kept = make(text + t.tail);
  if (typeof kept === 'string') return { ...out, text: '', problem: kept };
  const still = wrong(o, kept.c, kept.own, false);
  return still ? { ...out, text: '', problem: still } : { ...out, text: text + t.tail, kept: t.kept, shown: seen(kept) };
}
const sizeOf = (c: AsmCheck, o: AsmInsertAtJob): number => { let n = 0; while (o.to + n < 0x10000 && c.asm.written[o.to + n]) n++; return n; };

/** The source of `o` with room for a block at `to`, for a script block that is made and checked there: its text with the
 *  block's `* =` and what keeps the rest in place, and the line the block goes above. */
export function asmInsertOpen(o: Pick<AsmInsertAtJob, 'vfs' | 'main' | 'lang' | 'args' | 'file' | 'at'>, org: string, tail: string): { text: string; at: number } {
  const lines = (o.vfs[o.file] as string).split(/\r?\n/), after = tail.split('\n').filter(Boolean);
  lines.splice(o.at - 1, 0, org, ...after);
  return { text: lines.join('\n'), at: o.at + 1 };
}
