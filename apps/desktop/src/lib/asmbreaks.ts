/* The list of breakpoints of an Assembler project (spec 13.2e): its rows, made of what the Assembler keeps. A
 * breakpoint is on a line of a source (the Assembler's store, with what is said of it: its name, off, its condition),
 * a watchpoint is memory by its place in the sources' words (core asm-breaks.ts), a watched square is a part of the
 * C64's picture. The rows are the list's own (BreakRow, as the re-assembler's): each has a key, and `src` says what a
 * row is a row of, for what is done to it. */
import { asmWatchText, tidyCond, type Addr, type AsmScreenStop, type AsmWatchRow, type BreakRow } from '@mimir/core';

/** what the user said of a breakpoint on a line (the list of breakpoints, spec 13.2e): its name, that it is switched
 *  off, and its condition (an expression that must hold, every n-th time). Missing: none of them */
export interface AsmBreakInfo { name?: string; off?: boolean; when?: string; every?: number }

/** a breakpoint on a line: its file and line, what is said of it, and the address of the line's first byte in the
 *  program as it is checked now (null: the line has no code now) */
export interface AsmLineBreak { file: string; line: number; info: AsmBreakInfo | undefined; addr: Addr | null }

/** what a row is a row of: a line's breakpoint, the watchpoint at `i` in the project's list, a square */
export type AsmRowSrc = { t: 'line'; file: string; line: number } | { t: 'watch'; i: number } | { t: 'screen'; x: number; y: number };

/** the key of a line's breakpoint in the list */
export const asmBreakKey = (file: string, line: number): string => `l${file}:${line}`;
/** a line's breakpoint as the list writes its place: `main.asm:12` */
export const asmBreakPlace = (b: Pick<AsmLineBreak, 'file' | 'line'>): string => `${b.file}:${b.line}`;

/**
 * The rows of the list: the breakpoints by file and line, then the watchpoints in the project's order, then the
 * squares. A breakpoint whose line has no code now has the address -1; a watchpoint that is nowhere now (its name is
 * not the program's) has -1 too, and one byte.
 */
export function asmBreakRows(o: { breaks: readonly AsmLineBreak[]; watch: readonly AsmWatchRow[]; screens: readonly AsmScreenStop[] }): { rows: BreakRow[]; src: Map<string, AsmRowSrc> } {
  const rows: BreakRow[] = [], src = new Map<string, AsmRowSrc>();
  for (const b of [...o.breaks].sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line)) {
    const key = asmBreakKey(b.file, b.line), a = b.addr ?? -1;
    rows.push({ key, kind: 'code', addr: a, end: a + 1, name: b.info?.name ?? '', off: !!b.info?.off, cond: tidyCond({ when: b.info?.when, every: b.info?.every }) });
    src.set(key, { t: 'line', file: b.file, line: b.line });
  }
  for (const w of o.watch) {
    const a = w.start ?? -1;
    rows.push({ key: w.key, kind: 'access', addr: a, end: w.start == null ? a + 1 : w.end, on: w.w.on, name: w.w.name ?? '', off: w.w.on !== 'none' && !!w.w.off, cond: w.w.on === 'none' ? null : tidyCond({ when: w.w.when, every: w.w.every }) });
    src.set(w.key, { t: 'watch', i: w.i });
  }
  for (const s of o.screens) {
    const key = `s${s.x}-${s.y}`;
    rows.push({ key, kind: 'screen', addr: 0, end: 0, x: s.x, y: s.y, shot: s.on, name: s.name ?? '', off: s.on !== 'none' && !!s.off, cond: null });
    src.set(key, { t: 'screen', x: s.x, y: s.y });
  }
  return { rows, src };
}

/** a watchpoint's place as its row writes it: the place as it is kept (`score`, `table,16`) */
export const asmWatchSpan = (rows: readonly AsmWatchRow[], key: string): string | null => { const w = rows.find(r => r.key === key); return w ? asmWatchText(w.w) : null; };

/**
 * A breakpoint as it is typed into the list: a file and a line (`main.asm:12`, `src/irq.asm 40`; the file as the
 * project has it, or its name alone when only one file has that name), or a label of the program (its line is found
 * by its address: `lineOf`). The answer is the file and line, or why there is none.
 */
export function parseAsmBreakPlace(text: string, files: readonly string[], labelLine: (name: string) => { file: string; line: number } | null | undefined): { file: string; line: number } | { error: string } {
  const t = text.trim();
  if (!t) return { error: 'Enter a file and a line like main.asm:12, or a label of the program' };
  const m = /^(.+?)\s*[:\s]\s*(\d{1,7})$/.exec(t);
  if (m) {
    const name = m[1].trim().replace(/\\/g, '/'), line = Number(m[2]);
    const exact = files.find(f => f === name) ?? files.find(f => f.toLowerCase() === name.toLowerCase());
    const byName = exact ? [exact] : files.filter(f => f.toLowerCase().endsWith(`/${name.toLowerCase()}`));
    if (!byName.length) return { error: `The project has no source named ${name}` };
    if (byName.length > 1) return { error: `${byName.length} files are named ${name} (${byName.slice(0, 3).join(', ')}): write its folder too` };
    if (line < 1) return { error: 'Lines are counted from 1' };
    return { file: byName[0], line };
  }
  if (!/^[A-Za-z_][\w.]*$/.test(t)) return { error: `"${t}" is not a file and a line (main.asm:12) or a label of the program` };
  const at = labelLine(t);
  if (at === undefined) return { error: `The program has no label named ${t}` };
  if (at === null) return { error: `${t} is at no line of the project's sources: a breakpoint goes on a line` };
  return at;
}
