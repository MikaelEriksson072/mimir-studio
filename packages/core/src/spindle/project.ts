/* Spindle in an Assembler project (spec 10.7): what each call of the loader brings into memory, kept in the project file
 * (Project.asm.spindle), and what it comes to: which bytes go where, what is wrong with it, and what the disk is made of.
 *
 * A side of a disk has loads in order. The first comes with the boot program, which then starts the program; each call
 * of the loader after that brings the next one. A load is one or more files, each to its own place in memory: the
 * project's program, another source assembled to a program of its own, a file its sources write (.file), or a file of
 * the folder. */
import type { Addr, ScriptLang } from '../types';
import { langIs } from '../code-lang';
import { parsePsid } from '../c64/psid';
import { $4, h2 } from '../util/hex';
import { spindleArt } from './art';
import { SPINDLE_DIR_LINES, SPINDLE_KNOCK, spindleText, type SpindleBlock, type SpindleDiskOptions } from './disk';

/** a file of a load. `path`: '' the project's program; `>name` a file its sources write; else a path in the folder (a
 *  source: assembled by itself) */
export interface SpindleFile {
  path: string;
  /** where its bytes go; missing: where the file says */
  at?: Addr;
  /** how many of its bytes to leave out first (missing: what is before its data: a load address, a .sid's header) */
  skip?: number;
  /** how many bytes to take; missing: all */
  take?: number;
  /** where it goes is in the two bytes that come after those left out (as spin reads a line with no address) */
  inside?: boolean;
}
export interface SpindleLoad {
  name: string; files: SpindleFile[];
  /** the number a seek goes to it by; missing: Mimir gives it one */
  label?: number;
}
export interface SpindleSide {
  title: string; id: string; loads: SpindleLoad[];
  /** the directory's lines, as typed; missing: the project's name */
  art?: string;
  /** a file with the directory's lines, in place of `art` */
  artFile?: string;
  /** which of the lines starts the program (from 0) */
  start?: number;
  /** where the program starts; missing: what the first file says */
  entry?: Addr;
  /** files put on the side for DOS, beside Spindle's */
  dos?: string[];
  /** the side's knock code, by which the side before knows it (the first side has Spindle's own) */
  knock?: number;
}
export interface SpindleProject {
  /** the file with the macros, which Mimir writes */
  file: string;
  /** the page of the loader, its buffer's, and the first of its five bytes in the zero page */
  resident: number; buffer: number; zp: number;
  tracks: 35 | 40; squeeze: boolean;
  /** reads in a hundred that fail, to test with */
  errors: number;
  sides: SpindleSide[];
}

export const SPINDLE_LOADS_MAX = 512, SPINDLE_FILES_MAX = 128, SPINDLE_SIDES_MAX = 16;
export const SPINDLE_DEFAULTS = { resident: 2, buffer: 3, zp: 0xf4 } as const;
/** the program, and a file the sources write */
export const SPINDLE_PROGRAM = '';
export const spindleOutput = (path: string): string | null => (path.startsWith('>') ? path.slice(1) : null);

/** a new project's: one side, whose first load is the program */
export function newSpindle(name: string, file: string): SpindleProject {
  return { file, ...SPINDLE_DEFAULTS, tracks: 35, squeeze: false, errors: 0, sides: [newSpindleSide(name, 1, [{ name: 'Program', files: [{ path: SPINDLE_PROGRAM }] }])] };
}
export function newSpindleSide(name: string, n: number, loads: SpindleLoad[], knock?: number): SpindleSide {
  return { title: spindleTitle(name), id: `S${n % 10}`, loads, ...(knock != null ? { knock } : {}) };
}
/** a name as a disk's: capitals, without what a C64 has no letters for */
export const spindleTitle = (s: string): string => s.toUpperCase().replace(/[^\x20-\x5f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 16).trim() || 'DEMO';

/** a page the loader or its buffer can be at: not the zero page, the stack, the I/O area; the loader not where the boot
 *  program is ($0801-$09ff) */
export function spindlePageProblem(page: number, buffer = false): string | null {
  if (!Number.isInteger(page) || page < 2 || page > 0xff) return 'a page from $02 to $ff';
  if (page >= 0xd0 && page <= 0xdf) return 'not $d0 to $df, where the I/O is';
  if (!buffer && (page === 8 || page === 9)) return 'not $08 or $09, where the boot program is';
  return null;
}

/* ---- what is read from a project file ---- */

const int = (v: unknown, lo: number, hi: number): v is number => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.slice(0, n) : '');
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const list = (v: unknown, n: number): unknown[] => (Array.isArray(v) ? v.slice(0, n) : []);

/** The settings as they are kept; undefined: there are none. */
export function tidySpindle(v: unknown): SpindleProject | undefined {
  const p = obj(v);
  if (!p || !str(p.file, 1024) || !Array.isArray(p.sides)) return undefined;
  const sides = list(p.sides, SPINDLE_SIDES_MAX).map(obj).filter(s => !!s).map((s, i): SpindleSide => ({
    title: str(s.title, 16), id: str(s.id, 2),
    loads: list(s.loads, SPINDLE_LOADS_MAX).map(obj).filter(l => !!l).map((l): SpindleLoad => ({
      name: str(l.name, 60),
      files: list(l.files, SPINDLE_FILES_MAX).map(obj).filter(f => !!f && typeof f.path === 'string').map((f): SpindleFile => ({
        path: str(f!.path, 1024), ...(int(f!.at, 0, 0xffff) ? { at: f!.at } : {}), ...(int(f!.skip, 0, 0xffffff) ? { skip: f!.skip } : {}), ...(int(f!.take, 1, 0x10000) ? { take: f!.take } : {}), ...(f!.inside === true ? { inside: true } : {}),
      })),
      ...(int(l.label, 0, 63) ? { label: l.label } : {}),
    })),
    ...(typeof s.art === 'string' ? { art: s.art.slice(0, 4000) } : {}), ...(str(s.artFile, 1024) ? { artFile: str(s.artFile, 1024) } : {}),
    ...(int(s.start, 1, SPINDLE_DIR_LINES - 1) ? { start: s.start } : {}), ...(int(s.entry, 0, 0xffff) ? { entry: s.entry } : {}),
    ...(list(s.dos, 144).some(d => str(d, 1024)) ? { dos: list(s.dos, 144).map(d => str(d, 1024)).filter(Boolean) } : {}),
    ...(i && int(s.knock, 1, 0xffffff) ? { knock: s.knock } : {}),
  }));
  if (!sides.length) return undefined;
  return {
    file: str(p.file, 1024),
    resident: int(p.resident, 2, 0xff) ? p.resident : SPINDLE_DEFAULTS.resident, buffer: int(p.buffer, 2, 0xff) ? p.buffer : SPINDLE_DEFAULTS.buffer,
    zp: int(p.zp, 2, 0xfb) ? p.zp : SPINDLE_DEFAULTS.zp, tracks: p.tracks === 40 ? 40 : 35, squeeze: p.squeeze === true, errors: int(p.errors, 0, 99) ? p.errors : 0, sides,
  };
}

/** The settings after files of the project were renamed or moved (a folder's too); the same object: none was one of its */
export function spindleRenamed(p: SpindleProject, from: string, to: string): SpindleProject {
  let any = false;
  const now = (path: string): string => { if (path !== from && !path.startsWith(`${from}/`)) return path; any = true; return to + path.slice(from.length); };
  const out: SpindleProject = {
    ...p, file: now(p.file),
    sides: p.sides.map(s => ({
      ...s, ...(s.artFile ? { artFile: now(s.artFile) } : {}), ...(s.dos ? { dos: s.dos.map(now) } : {}),
      loads: s.loads.map(l => ({ ...l, files: l.files.map(f => ({ ...f, path: f.path ? now(f.path) : f.path })) })),
    })),
  };
  return any ? out : p;
}

/** the files of the folder it takes, once each (the program and the sources' files left out) */
export function spindlePaths(p: SpindleProject): string[] {
  return [...new Set(p.sides.flatMap(s => [...s.loads.flatMap(l => l.files.map(f => f.path)), ...(s.artFile ? [s.artFile] : []), ...(s.dos ?? [])]))].filter(x => x && spindleOutput(x) == null);
}

/* ---- a file's bytes ---- */

/** what a file is read as: its bytes (`prg`: with a load address first; a program assembled from a source always is),
 *  where it starts when it says so (`entry`), why it cannot be read, or null while it is */
export type SpindleBytes = { bytes: Uint8Array; prg?: boolean; entry?: Addr | null } | { problem: string } | null;
export type SpindleRead = (path: string) => SpindleBytes;

const PRG = /\.(prg|64c|kla|koa|ocp|art|dd|jj)$/i;
export const spindleHasAddress = (path: string): boolean => path === SPINDLE_PROGRAM || PRG.test(path);

export interface SpindlePiece { at: Addr | null; data: Uint8Array | null; problem: string | null; /** the file is still being read */ waits: boolean; /** how many of the file's bytes come before the data */ skip: number }

/** the bytes a file of a load gives, and where they go */
export function spindlePiece(f: SpindleFile, got: SpindleBytes): SpindlePiece {
  const no = (problem: string | null, waits = false): SpindlePiece => ({ at: f.at ?? null, data: null, problem, waits, skip: 0 });
  if (!got) return no(null, true);
  if ('problem' in got) return no(got.problem);
  const { bytes } = got;
  let at = f.at ?? null, from = f.skip ?? 0, data = bytes;
  if (/\.sid$/i.test(f.path) && f.skip == null) {
    // a tune: its bytes without the header
    try { const s = parsePsid(bytes); data = s.data; at ??= s.location; from = 0; } catch (e) { return no((e as Error).message); }
  } else if (at == null || f.inside || (f.skip == null && (got.prg || spindleHasAddress(f.path)))) {
    // its load address: read, or passed over when it goes elsewhere. It is the file's first two bytes, also when some are
    // left out of it, unless the line is one of spin's (`inside`)
    if (at == null && !f.inside && !got.prg && !spindleHasAddress(f.path)) return no('say where it goes in memory: the file has no load address');
    const a = f.inside ? from : 0;
    if (bytes.length < a + 2) return no('it is too short to have a load address');
    at ??= bytes[a] | (bytes[a + 1] << 8);
    from = f.inside || f.skip == null ? a + 2 : from;
  }
  if (from >= data.length) return { ...no(`it has only ${data.length} bytes`), at };
  data = data.subarray(from, f.take != null ? from + f.take : undefined);
  if (at + data.length > 0x10000) return { ...no(`its ${data.length} bytes go past the end of memory from ${$4(at)}`), at };
  return { at, data, problem: null, waits: false, skip: data.byteOffset - bytes.byteOffset };
}

/** The files a picture is loaded as, when it is one with its parts one after the other: the bitmap, and its screen and
 *  colours after it (a loader does not write colour RAM: the program copies the colours). null: not such a picture. */
export function spindlePicture(path: string, size: number): SpindleFile[] | null {
  if (/\.(kla|koa)$/i.test(path) && size === 10003) return [{ path, at: 0x6000, skip: 2, take: 8000 }, { path, at: 0x4000, skip: 8002 }];
  if (/\.(art|ocp)$/i.test(path) && size === 9009) return [{ path, at: 0x6000, skip: 2, take: 8000 }, { path, at: 0x4000, skip: 8002, take: 1000 }];
  return null;
}

/* ---- what it comes to ---- */

export interface SpindleNote {
  level: 'err' | 'warn' | 'info'; text: string;
  /** the load (from 0) and the file of it the note is on */
  load?: number; file?: number;
}
export interface SpindlePlanFile { file: SpindleFile; at: Addr | null; end: Addr | null; size: number; problem: string | null; waits: boolean; skip: number }
export interface SpindlePlanLoad { name: string; /** its number for a seek; null: there are no more */ label: number | null; files: SpindlePlanFile[] }
export interface SpindlePlan {
  loads: SpindlePlanLoad[];
  entry: Addr | null; entryFrom: 'set' | 'program' | 'basic' | 'first' | null;
  notes: SpindleNote[];
  /** nothing is wrong that a disk cannot be made with */
  ok: boolean;
  /** files are still being read */
  waits: boolean;
  /** what the disk is made of; `of[i]`: the plan's load that the disk's load i is (those with no bytes are left out) */
  disk: { options: SpindleDiskOptions; loads: SpindleBlock[][]; labels: number[][]; of: number[] } | null;
}

/** the SYS address of a BASIC line at $0801 */
function sysOf(data: Uint8Array): Addr | null {
  const t = String.fromCharCode(...data.subarray(4, 40)).match(/^\x9e *\(? *(\d{1,5})/);
  const a = t ? Number(t[1]) : -1;
  return a >= 0 && a <= 0xffff ? a : null;
}

/** numbers for the loads to seek to: those given, and the lowest left for the others, as long as there are any */
function labelsOf(side: SpindleSide): (number | null)[] {
  const given = new Set(side.loads.map(l => l.label).filter(l => l != null));
  let next = 0;
  return side.loads.map(l => {
    if (l.label != null) return l.label;
    while (given.has(next)) next++;
    return next < 64 ? next++ : null;
  });
}

const range = (at: Addr, end: number): string => `${$4(at)}-${$4(end - 1)}`;

/** What a side's loads come to. */
export function spindlePlan(p: SpindleProject, n: number, read: SpindleRead): SpindlePlan {
  const side = p.sides[n], notes: SpindleNote[] = [];
  const say = (level: SpindleNote['level'], text: string, load?: number, file?: number) => { notes.push({ level, text, ...(load != null ? { load } : {}), ...(file != null ? { file } : {}) }); };
  const labels = labelsOf(side), loads: SpindlePlanLoad[] = [], blocks: SpindleBlock[][] = [], of: number[] = [];
  let waits = false;

  for (const [w, page, buffer] of [['the loader', p.resident, false], ['the buffer', p.buffer, true]] as const) {
    const bad = spindlePageProblem(page, buffer);
    if (bad) say('err', `The page of ${w} is $${h2(page)}: it has to be ${bad}.`);
  }
  if (p.resident === p.buffer) say('err', 'The loader and its buffer are on the same page.');

  const seen = new Map<number, number>();
  // whose bytes are where, as the program calls the loader for one load after the other
  const owner = new Int16Array(0x10000).fill(-1), codeEnd: [Addr, number][] = [];
  side.loads.forEach((l, i) => {
    const files: SpindlePlanFile[] = [], own: SpindleBlock[] = [], here = new Uint8Array(0x10000);
    const label = labels[i];
    if (label != null) { if (seen.has(label)) say('err', `It has the number ${label}, as load ${seen.get(label)! + 1} does.`, i); else seen.set(label, i); }
    if (!l.files.length) say('err', 'It has no files: add one, or take the load away.', i);
    let over = false, late = false;
    l.files.forEach((f, k) => {
      const x = spindlePiece(f, read(f.path)), size = x.data?.length ?? 0, at = x.at, end = at != null && x.data ? at + size : null;
      files.push({ file: f, at, end, size, problem: x.problem, waits: x.waits, skip: x.skip });
      if (x.waits) waits = true;
      if (x.problem) say('err', `${spindleFileName(f.path)}: ${x.problem}.`, i, k);
      if (!x.data || at == null || end == null) return;
      own.push({ at, data: x.data });
      const what = `${spindleFileName(f.path)} (${range(at, end)})`;
      const hits = (page: number) => at < (page + 1) << 8 && end > page << 8;
      const over0 = at < 2 ? '$00 and $01, which say what memory is seen' : at < p.zp + 5 && end > p.zp ? `the loader's bytes in the zero page (${range(p.zp, p.zp + 5)})` : at < 0x200 && end > 0x100 ? 'the stack ($0100-$01ff), which the loader itself uses' : null;
      if (over0) say('err', `${what} goes over ${over0}.`, i, k);
      if (hits(p.resident)) say('err', `${what} goes over the loader (${range(p.resident << 8, (p.resident + 1) << 8)}): move the file, or the loader under Settings.`, i, k);
      if (hits(p.buffer)) say('err', `${what} goes over the loader's buffer (${range(p.buffer << 8, (p.buffer + 1) << 8)}), which is written as it loads: move the file, or the buffer under Settings.`, i, k);
      for (let a = at; a < end; a++) {
        if (here[a]) { if (!over) { over = true; say('err', `${what} goes over another file of the same load, at ${$4(a)}.`, i, k); } }
        here[a] = 1;
      }
      if (i && !late) for (const [a, e] of codeEnd) if (at < e && end > a) { late = true; say('warn', `${what} writes over the program at ${range(Math.max(a, at), Math.min(e, end))}. That is right only if that part of it is not used any more.`, i, k); break; }
      if (i && end > 0xfffa) say('warn', `${what} writes over the interrupt's vectors at $fffa-$ffff: with an interrupt on, its bytes there have to be the same.`, i, k);
      if (at < 0xe000 && end > 0xd000) say('info', `${what} goes under the I/O area. An interrupt that comes as it loads must see to $01: the macros SpindleIrqBegin and SpindleIrqEnd do.`, i, k);
      owner.fill(i, at, end);
      if (!i && k === 0) codeEnd.push([at, end]);
    });
    loads.push({ name: l.name, label, files });
    if (own.length) { of.push(i); blocks.push(own); }
  });
  if (!side.loads.length) say('err', 'The side has no loads: add the first one, with the program in it.');

  // where it starts
  let entry: Addr | null = null, entryFrom: SpindlePlan['entryFrom'] = null;
  const first = loads[0]?.files[0], start = side.loads[0]?.files[0], bytes = blocks.length && of[0] === 0 && first?.at != null ? blocks[0][0] : null;
  if (side.entry != null) { entry = side.entry; entryFrom = 'set'; }
  else if (start && first?.at != null && bytes) {
    const got = read(start.path), sys = first.at === 0x0801 ? sysOf(bytes.data) : null;
    if (sys != null) { entry = sys; entryFrom = 'basic'; }
    else if (got && 'bytes' in got && got.entry != null && (start.at == null || start.at === (got.bytes[0] | (got.bytes[1] << 8)))) { entry = got.entry; entryFrom = 'program'; }
    else { entry = first.at; entryFrom = 'first'; }
  }
  if (entry != null && blocks.length && of[0] === 0 && !blocks[0].some(b => entry! >= b.at && entry! < b.at + b.data.length)) {
    say('err', `The program starts at ${$4(entry)}, where the first load puts nothing.`, 0);
  }

  // another file put before the program is what the disk starts, as if it were a program
  const isProgram = (f: SpindleFile) => f.path === SPINDLE_PROGRAM, later = side.loads.findIndex(l => l.files.some(isProgram));
  if (entryFrom === 'first' && start && !isProgram(start) && later >= 0) {
    say('warn', `The disk starts ${spindleFileName(start.path)}, at ${$4(entry!)}, as it is the first file of the first load. If it is no program, put the program first, or say under Settings where to start.`, 0, 0);
  }

  if (loads.length > 64) say('info', `There are ${loads.length} loads, and a seek has 64 numbers: the last ones are only got to in order.`);
  let dir: Uint8Array[] = [], startLine = side.start ?? 0;
  if (side.artFile) {
    const got = read(side.artFile);
    if (!got) waits = true;
    else if ('problem' in got) say('err', `The directory's file, ${side.artFile}: ${got.problem}.`);
    else { const a = spindleArt(got.bytes); if ('problem' in a) say('err', `The directory's file, ${side.artFile}: ${a.problem}.`); else dir = a.lines; }
  } else dir = (side.art ?? '').split(/\r?\n/).map(l => spindleText(l));
  while (dir.length > 1 && dir[dir.length - 1].every(c => c === 0xa0)) dir.pop();
  if (dir.length > SPINDLE_DIR_LINES) { say('err', `The directory has ${dir.length} lines, and there is room for ${SPINDLE_DIR_LINES}.`); dir = dir.slice(0, SPINDLE_DIR_LINES); }
  if (!dir.length || dir.every(l => l.every(c => c === 0xa0))) dir = [spindleText(spindleTitle(side.title))];
  if (startLine >= dir.length) { if (!waits) say('warn', `Line ${startLine + 1} of the directory is to start the program, and it has ${dir.length}: the first one does.`); startLine = 0; }
  for (const d of side.dos ?? []) { const got = read(d); if (!got) waits = true; else if ('problem' in got) say('err', `${d}, a file for DOS: ${got.problem}.`); }
  if (n && !side.knock) say('err', 'The side has no knock code, so the side before cannot tell it from another disk.');
  if (n < p.sides.length - 1) say('info', `After the last load, one more call of the loader waits until side ${n + 2} is in the drive, and the next one brings its first load: the macro SpindleNextSide does both.`);
  if (p.errors) say('warn', `${p.errors} reads in a hundred are made to fail, to test with. The disk says so as it starts: set it to 0 for the disk you give away.`);

  const options: SpindleDiskOptions = {
    title: spindleTitle(side.title), id: (side.id + '  ').slice(0, 2), dir, dirEntry: startLine, tracks: p.tracks, squeeze: p.squeeze,
    resident: p.resident, buffer: p.buffer, zp: p.zp, entry: entry ?? 0x0800, errors: p.errors,
    knock: n ? side.knock ?? 1 : SPINDLE_KNOCK, next: p.sides[n + 1]?.knock ?? 0,
  };
  const ok = !waits && !notes.some(x => x.level === 'err');
  const diskLabels = of.map(i => (labels[i] != null ? [labels[i]!] : []));
  return { loads, entry, entryFrom, notes, ok, waits, disk: blocks.length ? { options, loads: blocks, labels: diskLabels, of } : null };
}

export const spindleFileName = (path: string): string => (path === SPINDLE_PROGRAM ? 'The program' : spindleOutput(path) ?? path.replace(/^.*\//, ''));

/* ---- memory ---- */

/** a page after a load: -1 nothing the disk brought, else the load (from 0) whose bytes are in it, the last one to write */
export function spindleMemory(plan: Pick<SpindlePlan, 'loads'>): Int16Array[] {
  const now = new Int16Array(256).fill(-1);
  return plan.loads.map((l, i) => {
    for (const f of l.files) if (f.at != null && f.end != null) for (let p = f.at >> 8; p <= (f.end - 1) >> 8; p++) now[p] = i;
    return now.slice();
  });
}

/** a place for a file of `size` bytes, from a page's start, that no load of the side uses, nor the loader, the screen at
 *  $0400 or the I/O area; null: there is none */
export function spindleRoom(p: Pick<SpindleProject, 'resident' | 'buffer'>, plan: Pick<SpindlePlan, 'loads'>, size: number): Addr | null {
  const used = new Uint8Array(256).fill(1, 0, 0x0a).fill(1, 0xd0, 0xe0);
  used[p.resident] = used[p.buffer] = used[0xff] = 1;
  for (const l of plan.loads) for (const f of l.files) if (f.at != null && f.end != null) used.fill(1, f.at >> 8, ((f.end - 1) >> 8) + 1);
  const need = Math.max(1, Math.ceil(size / 256));
  // (from $2000 up first: what is under it is where programs are)
  for (const from of [0x20, 0x0a]) for (let a = from, n = 0; a < 256; a++) { n = used[a] ? 0 : n + 1; if (n === need) return (a - need + 1) << 8; }
  return null;
}

/* ---- what the sources do ---- */

/** Lines of the sources that do not go with Spindle: the VIC's bank set through $dd00, which is the loader's own; the
 *  KERNAL called, which is switched out. Comments are passed over, and a routine of the program's own with a KERNAL name. */
export function spindleSourceNotes(files: readonly { path: string; text: string }[], lang: ScriptLang): { file: string; line: number; text: string }[] {
  const out: { file: string; line: number; text: string }[] = [], tass = langIs(lang) === '64tass';
  // (a ; is a comment in 64tass, and parts two instructions in Kick Assembler; there the comment that begins first counts)
  const bare = files.map(f => ({ path: f.path, lines: f.text.replace(tass ? /;[^\n]*/g : /\/\/[^\n]*|\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).split(/\r?\n/) }));
  const own = new Set(bare.flatMap(f => f.lines.flatMap(l => { const m = tass ? /^([A-Za-z_]\w*)(?=\s|:|$)(?!\s*=)/.exec(l) : /^\s*([A-Za-z_]\w*):/.exec(l); return m ? [m[1]] : []; })));
  for (const f of bare) {
    f.lines.forEach((code, i) => {
      const call = /\b(?:jsr|jmp)\s+(CHROUT|CHRIN|GETIN|SETNAM|SETLFS|LOAD|SAVE|OPEN|CLOSE|SCNKEY|STOP|CLALL|PLOT)\b/i.exec(code)?.[1];
      if (/\b(st[axy]|inc|dec|asl|lsr|rol|ror|sax)\s+(\$dd00|CIA2_PRA)\b/i.test(code)) out.push({ file: f.path, line: i + 1, text: 'writes $dd00, which is the loader\'s serial bus: choose the VIC\'s bank with SpindleBank, through $dd02' });
      else if (/\b(jsr|jmp)\s+\$(ff[8-9a-f][0-9a-f]|ea31|ea7e|ea81)\b/i.test(code) || (call && call === call.toUpperCase() && !own.has(call))) out.push({ file: f.path, line: i + 1, text: 'calls the KERNAL, which is switched out: Spindle starts the program with $01 at $35' });
      else if (/\bst[axy]\s+\$0314\b/i.test(code)) out.push({ file: f.path, line: i + 1, text: 'sets the interrupt at $0314, which only the KERNAL reads: with it switched out, it is at $fffe (SpindleSetIrq)' });
    });
  }
  return out;
}
