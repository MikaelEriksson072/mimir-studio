/* =====================================================================
 * The stops of Mimir's debugger in an Assembler project that are not on a line of the sources (spec 13.2e-13.2g for an
 * Assembler project): its watchpoints and the squares of the C64's screen it watches.
 *
 * A re-assembler's project keeps a watchpoint by its addresses, which are the program's own and do not move. In an
 * Assembler project the program is assembled anew at every key, and what a label stands for moves with the code: a
 * watchpoint is kept by its place as the sources say it (`score`, `score+2`, `$d020`) and its length, and is read with
 * the program's names each time the program is checked. One whose name the program no longer has stays in the list,
 * said as not found, and stops nothing until the name is back.
 *
 * What a run takes of them is the same as the re-assembler's: AccessStops for watchpoints.ts, ScreenStops for the
 * whole C64 (AsmC64.setScreenStops).
 * ===================================================================== */
import { accessKey, tidyBreakName } from './break-list';
import { tidyCond } from './break-cond';
import { screenKey, tidyScreenStops } from './screen-watch';
import type { AccessStop, Addr, AsmLineBreakpoint, AsmScreenStop, AsmWatchpoint, ScreenStop } from './types';

const DEBUG_NAMES = new WeakMap<object, ReadonlyMap<string, number>>();
/**
 * The names a place of the debugger's is read with (a watchpoint's `score`, a condition's `peek(ptr)`): the checked
 * program's labels and constants, and its `.var`s that are numbers (Kick Assembler: `.var test = $fb` names a byte of
 * the zero page as a constant does; each with the value it has as the assembly ends). A label or constant of the same
 * name counts, not the `.var`. The same map each time for the same check.
 */
export function asmDebugNames(c: { names: ReadonlyMap<string, number>; vars?: ReadonlyMap<string, number> } | null | undefined): ReadonlyMap<string, number> {
  if (!c) return NO_DEBUG_NAMES;
  if (!c.vars?.size) return c.names;
  let all = DEBUG_NAMES.get(c);
  if (!all) { all = new Map([...c.vars, ...c.names]); DEBUG_NAMES.set(c, all); }
  return all;
}
const NO_DEBUG_NAMES: ReadonlyMap<string, number> = new Map();

/** the most watchpoints an Assembler project keeps, the longest one, and the longest place as text */
export const ASM_WATCH_MAX = 64;
/** the most breakpoints on lines a project keeps, and the longest path of one's file */
export const ASM_BREAK_MAX = 256;
export const ASM_BREAK_FILE_MAX = 260;
export const ASM_WATCH_LEN_MAX = 0x10000;
export const ASM_WATCH_AT_MAX = 80;

const ONS: readonly AccessStop['on'][] = ['write', 'read', 'access', 'change', 'none'];
const NAME = /^[A-Za-z_][\w.]*$/;

/** a number as the sources write one: $hex, 0xhex, %binary or decimal (null: not one) */
function numberOf(t: string): number | null {
  const m = /^(?:\$|0x)([0-9a-f]{1,5})$/i.exec(t);
  if (m) return parseInt(m[1], 16);
  const b = /^%([01]{1,17})$/.exec(t);
  if (b) return parseInt(b[1], 2);
  return /^\d{1,6}$/.test(t) ? parseInt(t, 10) : null;
}

/**
 * A place in memory as it is typed: a name of the program's or a number, with numbers or names added to it or taken
 * from it (`score`, `score+2`, `table-1`, `$d020`, `53280`). The answer is its address, or why it has none.
 */
export function asmPlace(text: string, names: ReadonlyMap<string, number>): { addr: Addr } | { error: string } {
  const t = text.replace(/\s+/g, '');
  if (!t) return { error: 'No place is given: a label of the program, or an address like $d020' };
  const parts = t.split(/([+-])/);
  let sum = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const term = parts[i], sign = i === 0 ? 1 : parts[i - 1] === '-' ? -1 : 1;
    if (!term) return { error: `"${text.trim()}" is not a place: a label of the program or an address, with + or - a number` };
    const n = numberOf(term);
    if (n != null) { sum += sign * n; continue; }
    if (!NAME.test(term)) return { error: `"${term}" is not a label or a number: a place is a label of the program or an address like $d020, with + or - a number` };
    const v = names.get(term);
    if (v == null) return { error: `The program has no label, constant or .var named ${term}` };
    sum += sign * v;
  }
  if (!Number.isInteger(sum)) return { error: `"${text.trim()}" is ${sum}: not a whole number, so not an address of the C64's memory` };
  if (sum < 0 || sum > 0xffff) return { error: `"${text.trim()}" is ${sum < 0 ? 'below $0000' : 'past $ffff'}: not an address of the C64's memory` };
  return { addr: sum };
}

/** a place's text as it is kept: no blanks in it */
const tidyAt = (at: string): string => at.replace(/\s+/g, '').slice(0, ASM_WATCH_AT_MAX);

/**
 * Memory to watch as it is typed into the list: one place (a byte), a place and a length (`table,16`), or a first and
 * a last place (`$d020-$d02e`, `table-table_end`). A `-` is the range's when what follows it is a place at or past the
 * first one; else it takes a number from the place (`table-1`). The answer is the place as it is kept, its length and
 * where it is now.
 */
export function parseAsmWatch(text: string, names: ReadonlyMap<string, number>): { at: string; len: number; start: Addr } | { error: string } {
  const t = text.trim();
  if (!t) return { error: 'Enter a label of the program or an address like $d020; a range as $d020-$d02e, or a place and a length as table,16' };
  if (t.length > ASM_WATCH_AT_MAX) return { error: `A place is at most ${ASM_WATCH_AT_MAX} characters` };
  const comma = t.indexOf(',');
  if (comma >= 0) {
    const p = asmPlace(t.slice(0, comma), names), n = numberOf(t.slice(comma + 1).trim());
    if ('error' in p) return p;
    if (n == null || n < 1) return { error: `"${t.slice(comma + 1).trim()}" is not a length: a number of bytes, 1 or more, as in table,16` };
    if (p.addr + n > 0x10000) return { error: `${n} bytes from $${p.addr.toString(16).padStart(4, '0')} go past $ffff` };
    return { at: tidyAt(t.slice(0, comma)), len: n, start: p.addr };
  }
  // a range: the first - that has a place on each side, the second at or past the first
  for (let i = t.indexOf('-'); i > 0; i = t.indexOf('-', i + 1)) {
    const a = asmPlace(t.slice(0, i), names), b = asmPlace(t.slice(i + 1), names);
    if (!('error' in a) && !('error' in b) && b.addr >= a.addr) return { at: tidyAt(t.slice(0, i)), len: b.addr - a.addr + 1, start: a.addr };
  }
  const p = asmPlace(t, names);
  return 'error' in p ? p : { at: tidyAt(t), len: 1, start: p.addr };
}

/** the watchpoints as a project keeps them: a place, a length of 1 or more (kept only past 1), what stops the run and
 *  its condition (none for one that never stops), a name, off; each place and length once, ASM_WATCH_MAX at most */
export function tidyAsmWatchpoints(list: readonly AsmWatchpoint[] | null | undefined): AsmWatchpoint[] {
  const out: AsmWatchpoint[] = [], had = new Set<string>();
  for (const w of list ?? []) {
    if (!w || typeof w.at !== 'string' || out.length >= ASM_WATCH_MAX) continue;
    const at = tidyAt(w.at), len = Number.isInteger(w.len) && w.len! > 1 ? Math.min(w.len!, ASM_WATCH_LEN_MAX) : 1;
    if (!at || had.has(`${at},${len}`)) continue;
    had.add(`${at},${len}`);
    const on = ONS.includes(w.on) ? w.on : 'write', c = on === 'none' ? null : tidyCond({ when: typeof w.when === 'string' ? w.when : undefined, every: typeof w.every === 'number' ? w.every : undefined });
    const name = tidyBreakName(typeof w.name === 'string' ? w.name : '');
    out.push({ at, ...(len > 1 ? { len } : {}), on, ...(c?.when ? { when: c.when } : {}), ...(c?.every ? { every: c.every } : {}), ...(name ? { name } : {}), ...(w.off === true && on !== 'none' ? { off: true } : {}) });
  }
  return out;
}

/** the breakpoints on lines as a project keeps them: a file and a line (1 or more), each line once (the first said
 *  counts), a name, off and a condition where it has them; by file and line, ASM_BREAK_MAX at most */
export function tidyAsmBreakpoints(list: readonly AsmLineBreakpoint[] | null | undefined): AsmLineBreakpoint[] {
  const out: AsmLineBreakpoint[] = [], had = new Set<string>();
  for (const b of list ?? []) {
    if (!b || typeof b.file !== 'string' || !Number.isInteger(b.line) || b.line < 1 || out.length >= ASM_BREAK_MAX) continue;
    const file = b.file.replace(/\\/g, '/').trim();
    if (!file || file.length > ASM_BREAK_FILE_MAX || had.has(`${file}:${b.line}`)) continue;
    had.add(`${file}:${b.line}`);
    const c = tidyCond({ when: typeof b.when === 'string' ? b.when : undefined, every: typeof b.every === 'number' ? b.every : undefined });
    const name = tidyBreakName(typeof b.name === 'string' ? b.name : '');
    out.push({ file, line: b.line, ...(name ? { name } : {}), ...(b.off === true ? { off: true } : {}), ...(c?.when ? { when: c.when } : {}), ...(c?.every ? { every: c.every } : {}) });
  }
  return out.sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
}

/** the watched squares as a project keeps them: as tidyScreenStops has them, each with its name and off */
export function tidyAsmScreenStops(list: readonly AsmScreenStop[] | null | undefined): AsmScreenStop[] {
  const by = new Map((list ?? []).filter(s => s && typeof s === 'object').map(s => [screenKey(s), s]));
  return tidyScreenStops(list as readonly ScreenStop[] | null | undefined).map(s => {
    const o = by.get(screenKey(s)), name = tidyBreakName(typeof o?.name === 'string' ? o.name : '');
    return { ...s, ...(name ? { name } : {}), ...(o?.off === true && s.on !== 'none' ? { off: true } : {}) };
  });
}

/**
 * A watchpoint read with the program's names: `i` is its place in the project's list, `start` and `end` (exclusive)
 * where it is now, `key` what a run knows it by (an AccessStop's key; one that is nowhere now has a key of its own).
 * `error`: why it is nowhere (its name is not the program's now, it goes past $ffff), or that another watchpoint
 * before it in the list is on the same memory now (it then stops nothing: the first one does).
 */
export interface AsmWatchRow { i: number; w: AsmWatchpoint; key: string; start: Addr | null; end: number; error: string | null }

export function asmWatchRows(list: readonly AsmWatchpoint[] | null | undefined, names: ReadonlyMap<string, number>): AsmWatchRow[] {
  const taken = new Set<string>();
  return (list ?? []).map((w, i): AsmWatchRow => {
    const len = w.len && w.len > 1 ? w.len : 1, lost = `w?${w.at},${len}`;
    const p = asmPlace(w.at, names);
    if ('error' in p) return { i, w, key: lost, start: null, end: 0, error: p.error };
    if (p.addr + len > 0x10000) return { i, w, key: lost, start: null, end: 0, error: `${len} bytes from $${p.addr.toString(16).padStart(4, '0')} go past $ffff` };
    const key = accessKey({ start: p.addr, end: p.addr + len });
    if (taken.has(key)) return { i, w, key: lost, start: p.addr, end: p.addr + len, error: 'Another watchpoint above it in the list is on the same memory now: that one is the run\'s' };
    taken.add(key);
    return { i, w, key, start: p.addr, end: p.addr + len, error: null };
  });
}

/** the watchpoints a run follows: those that are somewhere now; one switched off is watched still, and never stops */
export function asmWatchedStops(rows: readonly AsmWatchRow[]): AccessStop[] {
  return rows.filter(r => r.start != null && !r.error).map((r): AccessStop => (r.w.off || r.w.on === 'none'
    ? { start: r.start!, end: r.end, on: 'none' }
    : { start: r.start!, end: r.end, on: r.w.on, ...(r.w.when ? { when: r.w.when } : {}), ...(r.w.every ? { every: r.w.every } : {}) }));
}

/** a watchpoint's place and length as the list writes them: `score`, `table,16` */
export const asmWatchText = (w: Pick<AsmWatchpoint, 'at' | 'len'>): string => `${w.at}${w.len && w.len > 1 ? `,${w.len}` : ''}`;
