/* =====================================================================
 * The Assembler (spec 10.7): a folder of Kick Assembler or 64tass sources written in Mimir as a script is (10.3),
 * checked as it is typed with Mimir's own assembler, built with KickAss.jar or 64tass and started in VICE, and
 * debugged a step at a time in Mimir's 6510. What the folder's files are to it (sources, data a source loads), which
 * file is the main one (the one built), the check of the whole program and a debugger's run of it.
 * ===================================================================== */
import type { Addr, AssembleResult, LoadedFile, Override, ScriptLang, Vfs } from './types';
import type { AsmBlockMark } from './asm-blocks';
import { asmOfLang, assembleIn, langIs, langOf } from './code-lang';
import { guessAssembler } from './render/dialect';
import { parseBasic } from './c64/basic';
import { importPath } from './verify/kick-subset-assembler';
import { CPU_OPTIONS } from './verify/tass-cpu';
import type { DebugSource } from './c64/debugger-dbg';
import { maskRanges, ScriptMachine, SCRIPT_LIMIT, type ScriptCheck, type ScriptRange, type ScriptRun, type StackEntry } from './script';
import { SCREEN_C64, SCREEN_ROUTINES, type ScreenSize } from './script-screen';
import { h4 } from './util/hex';

/** a source of either assembler, by its file's name */
export const ASM_SOURCE = /\.(asm|s|inc|a|i|src|tas|a65|lib|65s|asm65)$/i;
/** a file the Assembler opens as text: the sources and the text beside them (a note, a batch file, shell script or
 *  makefile that builds the program; asm-files.ts says which each is) */
export const ASM_TEXT = /(\.(asm|s|inc|a|i|src|tas|a65|lib|65s|asm65|txt|text|md|log|csv|sym|vs|dbg|cfg|ini|conf|toml|yml|yaml|json|xml|bat|cmd|sh|ps1|make|mk|mak|js|py|lua|gitignore|gitattributes)|(^|[\\/])((gnu)?makefile(\.(win|w32|w64|nt|unix|linux|mac|osx|c64|am|in|local|common|config|defs|rules))?|readme|license|changelog))$/i;

/** the folder part of a path (`lib/macros.asm` → `lib/`), '' at the top */
const folderOf = (path: string): string => { const i = path.lastIndexOf('/'); return i < 0 ? '' : path.slice(0, i + 1); };
/** a path made plain: `/` between its parts, without `.` and with `..` taken back */
const plain = (path: string): string => path.replace(/\\/g, '/').split('/').reduce<string[]>((out, p) => {
  if (p === '..' && out.length && out[out.length - 1] !== '..') out.pop(); else if (p && p !== '.') out.push(p);
  return out;
}, []).join('/');

/** the sources a source imports (#import, #importonce's file, .import source, 64tass .include), as the assembler finds
 *  them among `paths` (from the importing file's folder first) */
export function importsOf(path: string, text: string, paths: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*(?:[A-Za-z_]\w*\s*:\s*)?(?:#import(?:once)?|\.import\s+source|\.include)\s+"([^"]+)"/gm)) {
    const near = plain(folderOf(path) + m[1]), as = plain(m[1]);
    if (paths.has(near)) out.push(near); else if (paths.has(as)) out.push(as);
  }
  return out;
}

/** The files the sources name in quotes that the folder has and are not text (LoadSid, .import binary, LoadBinary,
 *  LoadPicture, 64tass's .binary): the data a check has to read. Each path from the naming file's folder first. */
export function dataFiles(sources: readonly { path: string; text: string }[], paths: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const s of sources) for (const m of s.text.matchAll(/"([^"\r\n]+\.[A-Za-z0-9]{1,8})"/g)) {
    const near = plain(folderOf(s.path) + m[1]), as = plain(m[1]);
    const p = paths.has(near) ? near : paths.has(as) ? as : null;
    if (p && !ASM_TEXT.test(p)) out.add(p);
  }
  return [...out];
}

/** a source that starts a program: a BASIC line made for it, or a program counter set */
const STARTS = /^\s*(?:BasicUpstart2?\s*\(|\*\s*=|\.pc\s*=|\.org\b)/m;

/**
 * The main file of a folder of sources, the one built and started: of the sources no other one imports, one that
 * starts a program (BasicUpstart, `* =`, `.pc =`) first, then one called main, then the one nearest the folder's top,
 * then by name. null: the folder has no source.
 */
export function mainFile(files: readonly { path: string; text: string }[]): string | null {
  const sources = files.filter(f => ASM_SOURCE.test(f.path));
  if (!sources.length) return null;
  const paths = new Set(sources.map(f => f.path)), imported = new Set(sources.flatMap(f => importsOf(f.path, f.text, paths)));
  const depth = (p: string) => p.split('/').length;
  const score = (f: { path: string; text: string }) => (imported.has(f.path) ? 0 : 8) + (STARTS.test(f.text) ? 4 : 0) + (/^main\.\w+$/i.test(f.path.split('/').pop()!) ? 2 : 0);
  return [...sources].sort((a, b) => score(b) - score(a) || depth(a.path) - depth(b.path) || a.path.localeCompare(b.path))[0].path;
}

/**
 * The first source of a new folder (`main.asm`): an empty program to start from, only the BASIC line RUN starts it with
 * and a `start` that returns to BASIC at once. Mimir's check, KickAss.jar and 64tass all assemble it (Ready, starts at
 * `start`), and a run in Mimir's 6510 ends with its RTS.
 */
export function asmTemplate(lang: ScriptLang, name: string): string {
  const title = name.replace(/[^\x20-\x7e]/g, '?');
  if (langIs(lang) === '64tass') return `; ${title}: a C64 program, built with 64tass

        * = $0801
        ; the BASIC line 2026 SYS 2061, which RUN starts the program with
        .byte $0b, $08, $ea, $07, $9e
        .text "2061"
        .byte 0, 0, 0

start   rts
`;
  return `// ${title}: a C64 program, built with Kick Assembler

BasicUpstart2(start)

start:
        rts
`;
}

/** the folders the files of each kind go in when they are dropped on an Assembler project (those Insert block uses) */
const DROP_FOLDERS: [RegExp, string][] = [
  [/\.sid$/i, 'music/'],
  [/\.(spr|spd|msan)$/i, 'sprites/'],
  [/\.(chr|64c|fnt|font)$/i, 'charsets/'],
  [/\.(kla|koa|art|aas|ocp|hpi|dd|ddl|jj|gg|mpic|fli|bml|afl|gun|ifl|fun|fp2|drl|rp|png|gif|bmp)$/i, 'bitmaps/'],
  [/\.(txt|md|bat|cmd|sh|ps1|make|mk|mak)$|^(gnu)?makefile(\.(win|w32|w64|nt|unix|linux|mac|osx|c64|am|in|local|common|config|defs|rules))?$/i, ''],
];

/**
 * Where a file dropped on an Assembler project is copied to: into the folder it was dropped on in the file list (`at`:
 * a folder, or a file whose folder it is), else by its kind: a source beside the main file, a SID in `music/`, sprites
 * in `sprites/`, a charset in `charsets/`, a picture in `bitmaps/`, a text at the top, anything else in `data/`. A name
 * the folder has already (`taken`, any case) gets `-2`, `-3` … before its extension: nothing is written over.
 */
export function asmDropPath(name: string, o: { at?: string | null; dirs: ReadonlySet<string>; taken: ReadonlySet<string>; main?: string | null }): string {
  const base = name.replace(/^.*[\\/]/, '');
  const folder = o.at ? (o.dirs.has(o.at) ? `${o.at.replace(/\/+$/, '')}/` : folderOf(o.at))
    : ASM_SOURCE.test(base) ? folderOf(o.main ?? '') : DROP_FOLDERS.find(([re]) => re.test(base))?.[1] ?? 'data/';
  const dot = base.lastIndexOf('.'), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
  const taken = new Set([...o.taken].map(p => p.toLowerCase()));
  let path = folder + base;
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${folder}${stem}-${n}${ext}`;
  return path;
}

/** the assembler a folder's sources are written for: its main file's (guessAssembler; `tie`: when nothing in it tells) */
export const sourceLang = (text: string, tie: ScriptLang = 'kickass'): ScriptLang => langOf(guessAssembler(text, asmOfLang(tie)));

/** a problem the check found, in the file and on the line it is on (0: none known) */
export interface AsmProblem { file: string; line: number; msg: string }

/** A program checked with Mimir's own assembler as it is typed: what is wrong by file and line, its bytes and where a run
 *  starts, its names, and what a debugger's run of it takes. */
export interface AsmCheck {
  /** it assembles and has code to run */
  ok: boolean;
  problems: AsmProblem[];
  /** what is likely a mistake but assembles (a segment with bytes that no file has) */
  warnings: AsmProblem[];
  /** the file the program is when the sources use segments (Kick Assembler: `game.prg` of a .file; null: <main>.prg) */
  programFile: string | null;
  /** where a run starts: the SYS of its BASIC line (BasicUpstart), else its start (or main) label, else its first byte */
  entry: Addr | null;
  entryFrom: 'basic' | 'label' | 'first' | null;
  /** the memory its bytes are in, and how many there are */
  ranges: ScriptRange[];
  bytes: number;
  /** its labels and constants that are numbers, by name (the editor suggests them, the hover says them) */
  names: Map<string, number>;
  /** Kick Assembler's `.var`s of the top level that are numbers, with the value each has as the assembly ends, when
   *  no label or constant has the name (`.var ptr = $fb`): no part of `names` (they are no symbols of the program: not
   *  exported, not linted), but a place of the debugger's is read with them too (asmDebugNames) */
  vars?: Map<string, number>;
  /** whose line each byte's is: `fileOf[a]` - 1 is an index into `files` (0: no line) */
  files: string[];
  fileOf: Uint16Array;
  /** what `.print` printed */
  prints: string[];
  /** (64tass) the processors other than the 6502 the code is written for (.cpu "65816"): Mimir's 6510 does not run it */
  cpus: string[];
  /** the files the assembler looked for and `vfs` has not (an #import, .include or binary outside the project's folder,
   *  or one a library folder has: the Assembler reads them and checks again), as the sources name them */
  missing: string[];
  asm: AssembleResult;
  /** what a run in Mimir's 6510 takes (ScriptMachine, asmMachine) */
  check: ScriptCheck;
}

/** the labels a run starts at when the program has no BASIC line (the first one that is there) */
const START_LABELS = ['start', 'main', 'begin', 'entry', 'init'];

/**
 * The defines an assembler's command line gives (the toolchain's arguments and the project's, spec 10.7): Kick
 * Assembler's `-define NAME`; 64tass's `-D NAME=value` or `-DNAME=value` (`-D NAME`: 0, as 64tass gives it). The other
 * arguments are the build's: the check leaves them.
 */
export function asmArgDefines(lang: ScriptLang, args: readonly string[]): { name: string; value?: string }[] {
  const out: { name: string; value?: string }[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (lang === '64tass') {
      const d = a === '-D' ? args[++i] : a.startsWith('-D') ? a.slice(2) : null;
      const m = d?.match(/^\s*([A-Za-z_]\w*)\s*(?:=([^]*))?$/);
      if (m) out.push({ name: m[1], ...(m[2] != null ? { value: m[2].trim() } : {}) });
    } else if (a === '-define' && i + 1 < args.length) {
      const n = args[++i];
      if (/^[A-Za-z_]\w*$/.test(n)) out.push({ name: n });
    }
  }
  return out;
}

/** The library folders an assembler's command line gives, in order: Kick Assembler's `-libdir dir`, 64tass's `-I dir`
 *  (or `-Idir`): where an #import or .include not in the source's folder is looked for */
export function asmArgLibdirs(lang: ScriptLang, args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (lang === '64tass') { const d = a === '-I' ? args[++i] : a.startsWith('-I') ? a.slice(2) : null; if (d) out.push(d); }
    else if (a === '-libdir' && i + 1 < args.length) out.push(args[++i]);
  }
  return out;
}

/** The processor 64tass's command line sets (the last of --m65816, -x, --m65c02 …; null: none, the 6502) */
export function asmArgCpu(args: readonly string[]): string | null {
  let cpu: string | null = null;
  for (const a of args) if (a in CPU_OPTIONS) cpu = CPU_OPTIONS[a];
  return cpu;
}

/** Assemble the program (`main` and what it imports, all in `vfs`) with Mimir's own assembler and check it; `args`:
 *  the assembler's arguments the build gives (their defines are the check's too, and 64tass's processor); `others`: names
 *  of what is not in this program though its addresses are (another bank of a cartridge): none of its places is called so */
export function checkAsm(vfs: Vfs, main: string, lang: ScriptLang, o: { args?: readonly string[]; others?: { has: (name: string) => boolean } } = {}): AsmCheck {
  const defines = o.args?.length ? asmArgDefines(lang, o.args) : [];
  const cpu = lang === '64tass' && o.args?.length ? asmArgCpu(o.args) : null;
  // (Kick Assembler starts the program counter at $2000 until a * = moves it)
  // (the files looked for and not there: what the sources import from outside the folder)
  const missing = new Set<string>();
  const looked = new Proxy(vfs, { get: (t, k) => { const v = (t as Record<string | symbol, unknown>)[k]; if (v === undefined && typeof k === 'string') missing.add(k); return v; } });
  const asm = assembleIn(langIs(lang), looked, main, { allFiles: true, ...(lang === '64tass' ? {} : { pc: 0x2000 }), ...(defines.length ? { defines } : {}), ...(cpu ? { cpu } : {}), ...(lang === '64tass' && o.args?.includes('--long-branch') ? { longBranch: true } : {}) });
  const problems: AsmProblem[] = asm.errors.map(e => ({ file: e.file, line: e.line, msg: e.msg }));
  const warnings: AsmProblem[] = (asm.warnings ?? []).map(e => ({ file: e.file, line: e.line, msg: e.msg }));
  const base = main.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') + '.prg';
  const programFile = asm.programFile && asm.programFile.toLowerCase() !== base.toLowerCase() ? asm.programFile : null;
  const { mem, written } = asm;
  const ranges = maskRanges(written), bytes = ranges.reduce((n, r) => n + r.end - r.start, 0);
  const names = new Map<string, number>();
  for (const [k, v] of asm.symbols) if (typeof v === 'number' && Number.isFinite(v) && /^[A-Za-z_][\w.]*$/.test(k)) names.set(k, v);
  const vars = new Map<string, number>();
  for (const [k, v] of asm.vars ?? []) if (typeof v === 'number' && Number.isFinite(v) && /^[A-Za-z_]\w*$/.test(k) && !names.has(k)) vars.set(k, v);
  // where a run starts: the SYS of a BASIC line at $0801 that goes into the program, else a start label, else the first byte
  let entry: Addr | null = null, entryFrom: AsmCheck['entryFrom'] = null;
  if (written[0x0801]) {
    const owner = new Int16Array(0x10000).fill(-1);
    for (let a = 0; a < 0x10000; a++) if (written[a]) owner[a] = 0;
    const sys = parseBasic(mem, owner, 0x0801)?.sys;
    if (sys != null && written[sys]) { entry = sys; entryFrom = 'basic'; }
  }
  if (entry == null) for (const n of START_LABELS) { const v = names.get(n); if (v != null && v >= 0 && v < 0x10000 && written[v]) { entry = v; entryFrom = 'label'; break; } }
  if (entry == null && asm.first >= 0) { entry = asm.first; entryFrom = 'first'; }
  if (!asm.errors.length && entry == null) problems.push({ file: main, line: 0, msg: 'The program has no bytes: write the instructions it runs (with a BasicUpstart2 or a * = to put them in memory).' });
  const labels = new Map<Addr, string>();
  for (const [n, v] of names) if (v >= 0 && v < 0x10000 && written[v] && !labels.has(v) && !o.others?.has(n)) labels.set(v, n);
  const fileOf = asm.fileOf ?? new Uint16Array(0x10000), files = asm.fileNames ?? [];
  const ok = !problems.length;
  const check: ScriptCheck = {
    ok, problems: problems.map(p => ({ level: 'error' as const, msg: p.msg, ...(p.line ? { line: p.line } : {}) })), entry, code: ranges, bytes, place: 'own', prints: asm.prints,
    mem, written, lines: asm.lines, starts: asm.starts, ops: asm.ops, labels, uses: [], access: [], actions: [],
  };
  return { ok, problems, warnings, programFile, entry, entryFrom, ranges, bytes, names, ...(vars.size ? { vars } : {}), files, fileOf, prints: asm.prints, cpus: asm.cpus ?? [], missing: [...missing], asm, check };
}

/** what of a check says which line an address is of */
export type AsmPlaces = Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>;
/** an address as a run keeps it (a cartridge's banks each in an address space of its own, AsmC64.here): the source that
 *  has it there (null: none), and the CPU's address */
export interface AsmKeptAt { c: AsmCheck | null; a: Addr }

/** where in the sources the byte at `a` comes from (null: no line there) */
export function asmLineAt(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, a: Addr): { file: string; line: number } | null {
  const f = c.fileOf[a & 0xffff], line = c.asm.lines[a & 0xffff];
  return f && line ? { file: c.files[f - 1], line } : null;
}

/**
 * Where a run whose program counter is at no line of the sources (the KERNAL's CHROUT, BASIC, code copied elsewhere)
 * is in them, for the debugger: the innermost JSR of the sources whose routine is running, or the line an interrupt
 * came before (the whole C64). From the stack: its return addresses, a JSR's checked to be one. Null: none of them.
 * `keptAt`: with a cartridge, the source that has an address of one of its banks as the run keeps it (the JSR may be in
 * another bank than the one that is in now).
 */
export function asmCallSite(c: AsmPlaces, m: { stack(): StackEntry[]; peek(a: Addr): number }, keptAt: ((a: Addr) => AsmKeptAt | null) | null = null): { file: string; line: number; at: Addr; by: 'jsr' | 'interrupt' } | null {
  const stack = m.stack();
  for (let i = stack.length - 1; i >= 0; i--) {
    const r = stack[i].ret;
    if (!r || r.by === 'start') continue;
    const by = r.by === 'interrupt' ? 'interrupt' : 'jsr', at = by === 'jsr' ? (r.to - 3) & 0xffff : r.to;
    const kept = r.from != null ? keptAt?.(r.from) : null;
    if (!kept && by === 'jsr' && m.peek(at) !== 0x20) continue;
    const l = kept ? kept.c && asmLineAt(kept.c, kept.a) : asmLineAt(c, at);
    if (l) return { ...l, at, by };
  }
  return null;
}

/** A macro's own code (the Assembler's debugger, spec 10.7): the macro (a pseudo command, 64tass's .macro or .function)
 *  that wrote the byte at `a`, the line of its body that wrote it, and the line that calls it (the outermost call,
 *  asmLineAt's). Null: no macro wrote it. */
export interface AsmMacroPlace { name: string; file: string; line: number; call: { file: string; line: number } }
export function asmMacroAt(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, a: Addr): AsmMacroPlace | null {
  const m = c.asm, i = a & 0xffff, f = m.macroFileOf?.[i], line = m.macroLines?.[i], k = m.macroOf?.[i];
  if (!f || !line || !k) return null;
  const call = asmLineAt(c, i);
  return call ? { name: m.macroNames![k - 1], file: c.files[f - 1], line, call } : null;
}

/** the addresses of the instructions a line of a macro's body writes, in every call of it (a breakpoint there stops in
 *  each) */
export function asmMacroAddrs(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, file: string, line: number): Addr[] {
  const f = c.files.indexOf(file) + 1, m = c.asm, out: Addr[] = [];
  if (!f || !m.macroLines || !m.macroFileOf) return out;
  for (let a = 0; a < 0x10000; a++) if (m.macroFileOf[a] === f && m.macroLines[a] === line && c.asm.starts[a]) out.push(a);
  return out;
}

/** the address of a statement's first byte on `line` of `file` (a breakpoint's address), or null */
export function asmAddrOf(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, file: string, line: number): Addr | null {
  const f = c.files.indexOf(file) + 1;
  if (!f) return null;
  for (let a = 0; a < 0x10000; a++) if (c.fileOf[a] === f && c.asm.lines[a] === line && c.asm.starts[a]) return a;
  return null;
}

/** where the byte the program has at `at` runs, when a `.pseudopc` block (64tass: `.logical`) put it there to run
 *  at another address (code sent to a 1541's RAM, code copied to its place); null: it runs where it is */
export function asmRunOf(c: Pick<AsmCheck, 'asm'>, at: Addr): Addr | null {
  for (const m of c.asm.moved ?? []) { const k = at - m.at; if (k >= 0 && k < m.len) return (m.run + k) & 0xffff; }
  return null;
}

/**
 * Where the instruction that runs at `run` with these `bytes` is in the sources, when it is code the program put in a
 * `.pseudopc` block (64tass: `.logical`) to run at another address than its bytes have in the program: a fast
 * loader's drive code sent to a 1541 with M-W, the drive's PC being `run`. The bytes must be the program's for the
 * instruction, so code the drive got from elsewhere, or that was written over since, is at no line; and two blocks
 * that run at the same address (a loader's stages sent one after the other) are told apart by them. `at`: where the
 * bytes are in the program. Null: none.
 */
export function asmRunLineAt(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, run: Addr, bytes: readonly number[]): { file: string; line: number; at: Addr } | null {
  for (const m of c.asm.moved ?? []) {
    const k = run - m.run;
    if (k < 0 || k >= m.len) continue;
    const at = m.at + k;
    if (!c.asm.starts[at] || bytes.some((b, i) => c.asm.mem[(at + i) & 0xffff] !== b)) continue;
    const l = asmLineAt(c, at);
    if (l) return { ...l, at };
  }
  return null;
}

/** the 1541's RAM ends here: a `.pseudopc` block that runs below it is the program's drive code */
export const DRIVE_RAM_END = 0x0800;

/** a statement of the program's own drive code: where it runs in the drive, where its bytes are in the program, its
 *  bytes, its line of the sources, and whether it is an instruction (else data) */
export interface AsmDriveRow { run: Addr; at: Addr; bytes: number[]; file: string; line: number; code: boolean }
/** a run of the program's own drive code: `len` bytes from `at` in the program that run at `run` on in the drive */
export interface AsmDriveBlock { run: Addr; at: Addr; len: number; rows: AsmDriveRow[] }

/**
 * The program's own drive code as it is built (spec 10.7, Stationens kod utan körning): the runs of bytes a
 * `.pseudopc` block (64tass: `.logical`) puts in the program to run below `end` ($0800, the 1541's RAM), a fast
 * loader's drive code that it sends with M-W, in the order the program has them; in each a row per statement (an
 * instruction, a data directive's bytes; a macro's call has its macro's statements, each on the call's line), with the
 * address it runs at. Two blocks that run at the same address (a loader's stages) are two runs.
 */
export function asmDriveCode(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, end: Addr = DRIVE_RAM_END): AsmDriveBlock[] {
  const out: AsmDriveBlock[] = [], { lines, starts, ops, mem } = c.asm;
  for (const m of c.asm.moved ?? []) {
    if (m.run >= end) continue;
    const rows: AsmDriveRow[] = [];
    let row: AsmDriveRow | null = null;
    for (let k = 0; k < m.len; k++) {
      const at = (m.at + k) & 0xffff, f = c.fileOf[at], line = lines[at];
      if (!f || !line) { row = null; continue; }
      const file = c.files[f - 1];
      if (row && !starts[at] && row.file === file && row.line === line) { row.bytes.push(mem[at]); continue; }
      rows.push(row = { run: (m.run + k) & 0xffff, at, bytes: [mem[at]], file, line, code: !!ops[at] });
    }
    out.push({ run: m.run, at: m.at, len: m.len, rows });
  }
  return out;
}

/** the bytes a line writes: from its first to after its last (a macro's call has its macro's) */
export interface AsmLineSpan { start: Addr; end: Addr }
const SPANS = new WeakMap<object, Map<string, Map<number, AsmLineSpan>>>();
/** The bytes each line of each source writes, by file and line (worked out once for a check). */
export function asmLineSpans(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>): Map<string, Map<number, AsmLineSpan>> {
  const had = SPANS.get(c.asm);
  if (had) return had;
  const out = new Map<string, Map<number, AsmLineSpan>>(), { written, lines } = c.asm;
  for (let a = 0; a < 0x10000; a++) {
    const f = c.fileOf[a], l = lines[a];
    if (!written[a] || !f || !l) continue;
    const file = c.files[f - 1];
    let m = out.get(file);
    if (!m) out.set(file, m = new Map());
    const s = m.get(l);
    if (!s) m.set(l, { start: a, end: a + 1 }); else { if (a < s.start) s.start = a; if (a + 1 > s.end) s.end = a + 1; }
  }
  SPANS.set(c.asm, out);
  return out;
}

/**
 * Where the caret's line in the Assembler puts the window's cursor (spec 10.7: the Inspector, Graphics and Memory show
 * the block there, as the listing's cursor does in the re-assembler): the first byte the line writes; a line that
 * writes none (a label, a comment, a block's mark, an empty line) the next line of the file that does, within 64
 * lines, else the one before. `to` past `line`: the lines selected, whose bytes are the selection. `span`: the bytes of
 * the caret's own line (null: it writes none). Null: no line near it writes bytes.
 */
export function asmPlaceAt(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, file: string, line: number, to = line): { cursor: Addr; sel: AsmLineSpan | null; span: AsmLineSpan | null } | null {
  const m = asmLineSpans(c).get(file);
  if (!m) return null;
  const span = m.get(line) ?? null;
  let cursor = span?.start ?? null;
  for (let k = 1; cursor == null && k <= 64; k++) cursor = m.get(line + k)?.start ?? null;
  for (let k = 1; cursor == null && k <= 64; k++) cursor = m.get(line - k)?.start ?? null;
  if (cursor == null) return null;
  if (to <= line) return { cursor, sel: null, span };
  let start = Infinity, end = -1;
  for (const [l, s] of m) if (l >= line && l <= to) { if (s.start < start) start = s.start; if (s.end > end) end = s.end; }
  return end > start ? { cursor: start, sel: { start, end }, span } : { cursor, sel: null, span };
}

/**
 * A run of a checked program in Mimir's 6510, an instruction at a time or on to its end (the Assembler's Debug): the
 * program's bytes in memory, started at its entry as SYS starts it (an RTS at the top ends the run), the KERNAL's and
 * BASIC's printing routines done on the C64 screen. It is a script's machine (ScriptMachine) with the program as the
 * code, its memory one memory: every code sees the program's bytes, also code it copied elsewhere and jumped to.
 * `fromReady` (Debug's): the screen starts as the C64's when the program is started from READY, the start-up's lines,
 * READY. and the RUN or SYS typed (asmStartLine), the cursor under it; else cleared (a routine's test).
 */
export function asmMachine(c: AsmCheck, lang: ScriptLang, screen: Partial<ScreenSize> = SCREEN_C64, limit = SCRIPT_LIMIT, fromReady = false): ScriptMachine {
  const m = new ScriptMachine({ files: [], names: new Map() }, { source: '', pads: [], lang: langIs(lang) }, c.check, limit, screen);
  // (2: memory every code sees as it is, not only the script's own code)
  for (let a = 0; a < 0x10000; a++) if (m.mine[a]) m.mine[a] = 2;
  // (Debug's run: its screen as the C64's when the program is started from READY, as the whole C64 starts it)
  if (fromReady) m.screen.ready(asmStartLine(c));
  return m;
}

/** What is typed at READY to start the program (the whole C64 types it, a run in Mimir's 6510 for Debug shows it on
 *  its screen): RUN for its BASIC line, else SYS and its start. */
export const asmStartLine = (c: Pick<AsmCheck, 'entryFrom' | 'entry'>): string => (c.entryFrom === 'basic' ? 'RUN' : `SYS${c.entry}`);

/** How a run of the program in Mimir's 6510 ended, in a sentence; `where` names an address's line. */
export function asmEndText(r: Pick<ScriptRun, 'end' | 'at' | 'instructions' | 'cycles'>, where: (a: Addr) => string | null, own: (a: Addr) => boolean): string {
  const n = `${r.instructions.toLocaleString('en-US')} instruction${r.instructions === 1 ? '' : 's'}, ${r.cycles.toLocaleString('en-US')} cycles`;
  const at = `$${h4(r.at)}${where(r.at) ? ` (${where(r.at)})` : ''}`;
  switch (r.end) {
    case 'rts': return `Returned with an RTS, as to BASIC after SYS, after ${n}.`;
    case 'brk':
      // a call into the ROMs, which the run does not have (only their printing routines are done)
      if (!own(r.at) && r.at >= 0xa000 && !SCREEN_ROUTINES.has(r.at)) return `Stopped at $${h4(r.at)} after ${n}: the program called the ${r.at >= 0xe000 ? 'KERNAL' : 'BASIC'} ROM there, which a run in Mimir's 6510 does not have (it does only the printing routines, CHROUT and the like). Run starts it in VICE.`;
      return `Stopped at the BRK at ${at} after ${n}.`;
    case 'jam': return `The CPU jammed at ${at} (a JAM opcode) after ${n}: did the code run into data?`;
    case 'stop': return `Stopped at ${at} after ${n}.`;
    case 'error': return 'Stopped with an error.';
    case 'limit': return `Stopped after ${n} at ${at}, the most a run in Mimir may take: a program that loops for ever (a jmp *, a raster wait) runs on in VICE.`;
  }
}

/** What a checked program is to an Assembler project's views (spec 10.7): its bytes as the file the build makes of them
 *  (from its lowest byte to its highest, the gaps as zeros, as KickAss.jar and 64tass write a PRG), what each byte is
 *  (code, the BASIC line, a block marked in the sources: asm-blocks.ts), the sources' labels and where a run starts. The analysis takes these as a project's
 *  own: Graphics, Memory, the inspector and the Explorer show the program the sources make, with their names. */
export interface AsmProgram {
  files: LoadedFile[];
  overrides: Override[];
  labels: Record<Addr, string>;
  entryPoint: Addr | null;
}

/** The program `c` (assembled from the main file `main`) as an Assembler project's views take it (AsmProgram): every
 *  byte the sources write is code, the BASIC line at $0801 BASIC, those of a block marked in the sources (`marks`,
 *  asmBlockMarks) what the block is. */
export function asmProgram(c: Pick<AsmCheck, 'asm' | 'entry' | 'check' | 'files' | 'fileOf'>, main: string, marks: readonly AsmBlockMark[] = []): AsmProgram {
  const stem = main.replace(/^.*[\/]/, '').replace(/\.[^.]*$/, '') || 'program';
  const { mem, written } = c.asm;
  let lo = -1, hi = -1;
  for (let a = 0; a < 0x10000; a++) if (written[a]) { if (lo < 0) lo = a; hi = a; }
  const files: LoadedFile[] = lo < 0 ? [] : [{ id: `asm-${h4(lo)}`, name: `${stem}.prg`, load: lo, bytes: mem.slice(lo, hi + 1) }];
  // the BASIC line RUN starts it with (BasicUpstart2, or one written byte by byte)
  let basic: { start: Addr; end: Addr } | null = null;
  if (written[0x0801]) {
    const owner = new Int16Array(0x10000).fill(-1);
    for (let a = 0; a < 0x10000; a++) if (written[a]) owner[a] = 0;
    const b = parseBasic(mem, owner, 0x0801);
    if (b && b.sys != null && b.end > b.start) basic = { start: b.start, end: Math.min(b.end, b.sys) };
  }
  // each byte as what its line is: in a block, the block's kind; else code. Bytes next to each other alike, one range
  const byFile = new Map<string, AsmBlockMark[]>();
  for (const m of marks) byFile.set(m.file, [...(byFile.get(m.file) ?? []), m]);
  const CODE = { kind: 'code' as const, props: {} }, BASIC = { kind: 'basic' as const, props: {} };
  const markOf = (a: Addr) => {
    const f = c.fileOf[a], line = c.asm.lines[a];
    return (f && line ? byFile.get(c.files[f - 1])?.find(m => line > m.line && line < m.end) : null) ?? null;
  };
  const overrides: Override[] = [];
  let lastMark: unknown = null;
  for (let a = 0; a < 0x10000; a++) {
    if (!written[a]) { lastMark = null; continue; }
    // (a block marked over the BASIC line is what its mark says)
    const m = markOf(a) ?? (basic && a >= basic.start && a < basic.end ? BASIC : CODE), last = overrides[overrides.length - 1];
    if (last && last.end === a && lastMark === m) { last.end = a + 1; continue; }
    overrides.push({ start: a, end: a + 1, type: m.kind, ...(Object.keys(m.props).length ? { props: { ...m.props } } : {}) });
    lastMark = m;
  }
  const labels: Record<Addr, string> = {};
  for (const [a, n] of c.check.labels) if (a >= lo && a <= hi) labels[a] = n;
  return { files, overrides, labels, entryPoint: c.entry };
}

/** The memory a run in Mimir's 6510 (asmMachine) has now, as the program sees it: what it wrote over its own bytes. */
export function asmMachineMemory(m: Pick<ScriptMachine, 'mem' | 'own' | 'mine'>): Uint8Array {
  const out = m.mem.slice();
  for (let a = 0; a < 0x10000; a++) if (m.mine[a]) out[a] = m.own[a];
  return out;
}

/** The sources as Retro Debugger and C64 Debugger read them (DebugSource, spec 13.2b): each file of the program with the
 *  bytes each of its lines made, from `texts`; named by their paths in the folder (a folder's / as -: one name each). */
export function asmDebugSources(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, texts: Readonly<Record<string, string>>): DebugSource[] {
  const spans = new Map<number, [Addr, Addr, number][]>();
  for (let a = 0; a < 0x10000; a++) {
    const f = c.fileOf[a], line = c.asm.lines[a];
    if (!f || !line || !c.asm.written[a]) continue;
    let list = spans.get(f);
    if (!list) spans.set(f, list = []);
    const last = list[list.length - 1];
    if (last && last[2] === line && last[1] === a - 1) last[1] = a; else list.push([a, a, line]);
  }
  return [...spans].flatMap(([f, sp]) => { const file = c.files[f - 1], text = texts[file]; return text == null ? [] : [{ name: file.replace(/[\\/]/g, '-'), text, spans: sp }]; });
}
