/* =====================================================================
 * A block of music in an Assembler source moved in memory (spec 10.7, Flytta musiken): the player and its data at another
 * address, the source changed with them. What of a tune is an address is c64/sid-relocate.ts's work; here is where the
 * tune is in the sources, what has to change in them, and what lies where in the C64's memory, so that a free place can
 * be chosen.
 *
 * A tune in a file (LoadSid, .import binary, .binary) gets a file of its own, moved: the one it had stays as it was, and
 * undo in the editor goes back to it. A tune written as bytes gets the new bytes in its lines. In both, the block's
 * `* =`, its mark's init and play and its labels of them follow, what comes after the block in the source stays where
 * it was, and the code elsewhere that calls the old address by its number can be changed too.
 * ===================================================================== */
import type { Addr, AnalysisResult, BlockKind, ScriptLang, Vfs } from './types';
import { asmBlockMarks } from './asm-blocks';
import type { AsmBlockLines } from './asm-block-edit';
import { asmLineAt, asmLineSpans, checkAsm, type AsmCheck } from './asm-project';
import { asmWriteBytes, codeEnd, items, type AsmByteChange } from './asm-write';
import { langIs } from './code-lang';
import { OPC } from './cpu/opcodes';
import { isPsidAddress, parsePsid, psidFile } from './c64/psid';
import type { SidMoveMap, SidSpan } from './c64/sid-relocate';
import { importPath } from './verify/kick-subset-assembler';
import { h4 } from './util/hex';

/* ---- what lies where ---- */

/** A part of the C64's memory with something in it. `kind`: a block's type, code (what is marked as nothing), or `used`:
 *  memory the program has no bytes in but reads or writes as it runs */
export interface AsmMemoryPart { start: Addr; end: Addr; kind: BlockKind | 'used'; name: string; file?: string; line?: number }
/** the memory that is the C64's own whatever the program is: not for music (`low`, `io`), or under a ROM (`rom`) */
export const C64_OWN_MEMORY: readonly { start: Addr; end: Addr; kind: 'low' | 'rom' | 'io'; what: string }[] = [
  { start: 0x0000, end: 0x0800, kind: 'low', what: 'the zero page, the stack, the KERNAL\'s workspace and the screen' },
  { start: 0xa000, end: 0xc000, kind: 'rom', what: 'BASIC\'s ROM, over memory a program can use when it switches the ROM out' },
  { start: 0xd000, end: 0xe000, kind: 'io', what: 'the VIC, the SID, colour RAM and the CIAs' },
  { start: 0xe000, end: 0x10000, kind: 'rom', what: 'the KERNAL\'s ROM, over memory a program can use when it switches the ROM out' },
];

/** What is in memory now: the program's bytes as the check has them, by the blocks the sources mark, and (with the
 *  program's analysis `A`) the memory its code uses without having bytes there. `except`: lines of a source left out
 *  (the music's own). */
export function asmMemoryParts(check: AsmCheck | null, sources: readonly { path: string; text: string }[], A: Pick<AnalysisResult, 'xrefs' | 'mem' | 'insLen'> | null = null, except: { file: string; from: number; to: number } | null = null): AsmMemoryPart[] {
  if (!check) return [];
  const { written } = check.asm, marks = asmBlockMarks(sources).marks, of = new Map<string, number[]>();
  marks.forEach((m, i) => { const l = of.get(m.file) ?? []; for (let n = m.line; n <= m.end; n++) l[n] = i + 1; of.set(m.file, l); });
  // (the labels where a part starts; the shortest is its name: tune, of tune and tune_data)
  const labels = new Map<number, string>();
  for (const [n, a] of check.names) { const had = labels.get(a); if (!had || n.length < had.length) labels.set(a, n); }
  const out: AsmMemoryPart[] = [], gone = (f: string, l: number) => !!except && f === except.file && l >= except.from && l <= except.to;
  let last: AsmMemoryPart | null = null, lastMark = -1;
  const own = new Uint8Array(0x10000);
  for (let a = 0; a < 0x10000; a++) {
    if (!written[a]) { last = null; continue; }
    const at = asmLineAt(check, a);
    if (at && gone(at.file, at.line)) { own[a] = 1; last = null; continue; }
    const mark = at ? of.get(at.file)?.[at.line] ?? 0 : 0;
    if (last && mark === lastMark) { last.end = a + 1; continue; }
    const kind = mark ? marks[mark - 1].kind : 'code';
    out.push(last = { start: a, end: a + 1, kind, name: labels.get(a) ?? '', ...(at ? { file: at.file, line: at.line } : {}) });
    lastMark = mark;
  }
  if (!A) return out;
  const used = new Uint8Array(0x10000);
  for (const [t, refs] of A.xrefs) {
    if (t < 0x0200 || t > 0xffff || (t >= 0xd000 && t < 0xe000)) continue;
    for (const r of refs) {
      if (r.kind !== 'read' && r.kind !== 'write' && r.kind !== 'rmw') continue;
      // (reads under a ROM are the ROM's)
      if (r.kind === 'read' && t >= 0xa000 && (t < 0xc000 || t >= 0xe000)) continue;
      const from = r.from & 0xffff;
      if (own[from]) continue;
      const mode = OPC[A.mem[from]].mode, n = mode === 'abx' || mode === 'aby' ? 0x100 : 1;
      for (let a = t; a < Math.min(0x10000, t + n); a++) if (!written[a] && !(a >= 0xd000 && a < 0xe000)) used[a] = 1;
    }
  }
  last = null;
  for (let a = 0; a < 0x10000; a++) {
    if (!used[a]) { last = null; continue; }
    if (last) last.end = a + 1; else out.push(last = { start: a, end: a + 1, kind: 'used', name: labels.get(a) ?? '' });
  }
  return out.sort((x, y) => x.start - y.start);
}

/** a place with nothing in it; `rom`: some of it is under BASIC's or the KERNAL's ROM */
export interface AsmFreePlace extends SidSpan { rom: boolean }
/** The places from $0800 up with nothing in them, those of `need` bytes or more, in the order of the memory. */
export function asmFreePlaces(parts: readonly SidSpan[], need = 1): AsmFreePlace[] {
  const taken = new Uint8Array(0x10000);
  taken.fill(1, 0, 0x0800); taken.fill(1, 0xd000, 0xe000);
  // (the CPU's vectors: with the KERNAL switched out they are a program's)
  taken.fill(1, 0xfffa);
  for (const p of parts) taken.fill(1, p.start, p.end);
  const out: AsmFreePlace[] = [];
  for (let a = 0x0800; a < 0x10000; a++) {
    if (taken[a]) continue;
    const start = a;
    while (a < 0x10000 && !taken[a]) a++;
    if (a - start >= need) out.push({ start, end: a, rom: (start < 0xc000 && a > 0xa000) || a > 0xe000 });
  }
  return out;
}

/** Where a tune can begin in a free place: the first whole page's step from where it is now (`null`: it does not fit
 *  there in whole pages), out from under a ROM when it can be. */
export function asmMusicFit(free: AsmFreePlace, map: Pick<SidMoveMap, 'image' | 'area'>): Addr | null {
  const low = map.image.start & 0xff, before = map.image.start - map.area.start, size = map.area.end - map.area.start;
  let rom: Addr | null = null;
  for (let to = ((free.start + before - low + 0xff) & ~0xff) + low; to - before + size <= free.end; to += 0x100) {
    const s = to - before, e = s + size;
    if (!((s < 0xc000 && e > 0xa000) || e > 0xe000)) return to;
    rom ??= to;
  }
  return rom;
}

/* ---- the tune in the sources ---- */

/** A block's tune: a .sid of it, and the file its bytes are read from (null: they are written in the source) */
export interface AsmMusicSource {
  sid: Uint8Array;
  /** where its bytes are in memory */
  span: SidSpan;
  file: { path: string; line: number; sid: boolean; offset: number } | null;
  /** how many songs it has is known (a .sid says it; bytes do not) */
  songsKnown: boolean;
}

const FILE_LINE = /(?:\bLoadSid\s*\(\s*|\.import\s+binary\s+|\.binary\s+)"([^"]+)"/i;
/** a line that says where what follows it goes: what is before the address, the address, what is after it */
export const ASM_ORG = /^(\s*(?:\*\s*=(?!=)|\.pc\s*=)\s*)([^"/;]*?)(\s*(?:"[^"]*".*|\/\/.*|\/\*.*|;.*)?)$/i;

/** Where the bytes of a marked block are, or why it cannot be moved from there. `none`: what is said when it has none. */
export function asmBlockSpan(vfs: Vfs, check: AsmCheck, b: AsmBlockLines, none = 'there is nothing in it yet'): SidSpan | { problem: string } {
  const { mark } = b, spans = asmLineSpans(check).get(mark.file);
  if (typeof vfs[mark.file] !== 'string') return { problem: `${mark.file} is not a source Mimir has` };
  if (b.split != null) return { problem: `The block's bytes are in more than one place (the * = on line ${b.split})` };
  let start = 0x10000, end = 0;
  for (let l = mark.line + 1; l < mark.end; l++) { const s = spans?.get(l); if (s) { start = Math.min(start, s.start); end = Math.max(end, s.end); } }
  if (end <= start) return { problem: `The block writes no bytes: ${none}` };
  for (let a = start; a < end; a++) {
    const at = asmLineAt(check, a);
    if (!at || at.file !== mark.file || at.line <= mark.line || at.line >= mark.end) return { problem: `Something else in the program is in the middle of it, at $${h4(a)}` };
  }
  return { start, end };
}

/** The tune of a marked block of music, or why it cannot be told. `songs`: how many it has, when only its bytes are
 *  there. */
export function asmMusicSource(vfs: Vfs, check: AsmCheck, b: AsmBlockLines, lang: ScriptLang, songs = 1): AsmMusicSource | { problem: string } {
  const { mark } = b, at = asmBlockSpan(vfs, check, b, 'there is no music in it yet'), text = vfs[mark.file] as string;
  if ('problem' in at) return at;
  const { start, end } = at;
  const data = check.asm.mem.slice(start, end), lines = text.split(/\r?\n/);
  let file: AsmMusicSource['file'] = null;
  for (let l = b.from; l < mark.end; l++) {
    const m = FILE_LINE.exec(lines[l - 1].slice(0, codeEnd(lines[l - 1], langIs(lang) === '64tass')));
    if (!m) continue;
    const path = importPath(vfs, mark.file, m[1]), bytes = vfs[path];
    if (!(bytes instanceof Uint8Array)) return { problem: `${m[1]} (line ${l}) is not a file Mimir has read` };
    if (file) return { problem: 'It is read from more than one file' };
    let sid: ReturnType<typeof parsePsid> | null = null;
    try { sid = parsePsid(bytes); } catch { /* the bytes alone */ }
    if (sid) {
      if (sid.location !== start || sid.data.length < end - start) return { problem: `${m[1]} is made for $${h4(sid.location)}, and the block has it at $${h4(start)}` };
      return { sid: bytes, span: { start, end }, file: { path, line: l, sid: true, offset: 0 }, songsKnown: true };
    }
    // (its bytes alone: where in the file they start is what the program has)
    const offset = [0, 2].find(o => bytes.length - o >= data.length && data.every((v, i) => bytes[o + i] === v)) ?? -1;
    if (offset < 0) return { problem: `The block does not have the bytes of ${m[1]} as they are in it` };
    file = { path, line: l, sid: false, offset };
  }
  const init = mark.props.init ?? start, play = mark.props.play ?? 0;
  if (init < start || init >= end) return { problem: `Its init ($${h4(init)}) is not in the block ($${h4(start)}-$${h4(end - 1)})` };
  // (a player for more SIDs says so nowhere in its bytes: those it names are taken for its)
  const more: Addr[] = [];
  for (let i = 0; i + 2 < data.length && more.length < 2; i++) {
    const op = data[i], a = (data[i + 1] | (data[i + 2] << 8)) & 0xffe0;
    if ((op === 0x8d || op === 0x9d || op === 0x99) && a !== 0xd400 && isPsidAddress(a) && !more.includes(a)) more.push(a);
  }
  const sid = psidFile({ data, load: start, init, play, title: '', author: '', released: '', songs: Math.max(1, Math.min(256, songs)), sids: [{ address: 0xd400 }, ...more.sort((x, y) => x - y).map(address => ({ address }))] });
  return { sid, span: { start, end }, file, songsKnown: false };
}

/* ---- the move ---- */

/** a line elsewhere that has the tune's old address in it as a number */
export interface AsmMusicCall { file: string; line: number; was: string; now: string }

export interface AsmMusicMove {
  /** the sources changed, whole */
  texts: Record<string, string>;
  /** the file the moved tune is in (null: its bytes are in the source, or that file is there already) */
  file: { path: string; bytes: Uint8Array } | null;
  /** the path the block reads now (null: no file) */
  path: string | null;
  /** the `* =` put after the block, so that what follows it is where it was (null: none was needed) */
  kept: Addr | null;
  calls: AsmMusicCall[];
  /** why it was not done (null: the program assembles with it, and has the moved bytes) */
  problem: string | null;
}

export interface AsmMusicMoveJob {
  vfs: Vfs; main: string; lang: ScriptLang; args?: readonly string[];
  /** the program as it is, and the block in it */
  check: AsmCheck; b: AsmBlockLines; source: AsmMusicSource;
  /** what is moved, the tune moved (moveSid), and where to */
  map: Pick<SidMoveMap, 'image' | 'area'>; moved: Uint8Array; to: Addr;
  /** the lines elsewhere that have its old address change too */
  calls: boolean;
}

const HEX4 = /\$([0-9a-f]{4})\b/gi;
const USES = /(?:^|[\s:])(?:jsr|jmp|ld[axy]|st[axy]|cmp|cp[xy]|adc|sbc|and|ora|eor|inc|dec|bit|asl|lsr|rol|ror)(?:\.\w+)?\s/i;
const NAMES_IT = /^\s*(?:\.(?:const|var|label)\s+)?[A-Za-z_]\w*\s*:?=(?!=)\s*\$[0-9a-f]{4}\s*$/i;

/** The lines outside a block that name an address in `start`-`end` by its number, with it `by` bytes on: an instruction's
 *  operand, or a name given one of the values `named` (a tune's start, its init or its play) */
export function asmAddressCalls(o: { vfs: Vfs; lang: ScriptLang; check: Pick<AsmCheck, 'files'>; b: AsmBlockLines }, { start, end }: SidSpan, by: number, named: ReadonlySet<Addr>): AsmMusicCall[] {
  const tass = langIs(o.lang) === '64tass', out: AsmMusicCall[] = [];
  for (const file of o.check.files) {
    const text = o.vfs[file];
    if (typeof text !== 'string') continue;
    text.split(/\r?\n/).forEach((t, i) => {
      if (file === o.b.mark.file && i + 1 >= o.b.from && i + 1 <= o.b.to) return;
      const n = codeEnd(t, tass), code = t.slice(0, n), name = NAMES_IT.test(code);
      if (!name && !USES.test(code)) return;
      const now = code.replace(HEX4, (was, x: string) => { const v = parseInt(x, 16); return name ? (named.has(v) && v ? casedAddr(x, v + by) : was) : v >= start && v < end ? casedAddr(x, v + by) : was; });
      if (now !== code) out.push({ file, line: i + 1, was: code.trim(), now: now.trim() });
    });
  }
  return out;
}
/** a line with the addresses in `start`-`end` that it has as numbers `by` bytes on */
export const asmShifted = ({ start, end }: SidSpan, by: number) => (t: string): string => t.replace(HEX4, (was, x: string) => { const v = parseInt(x, 16); return v >= start && v < end ? casedAddr(x, v + by) : was; });
/** Whether what is after line `to` of a source is placed by what is before it, and would be somewhere else without it */
export function asmPlacedAfter(lines: readonly string[], to: number, tass: boolean): boolean {
  const next = lines.slice(to).find(t => t.slice(0, codeEnd(t, tass)).trim() && !/^\s*(?:\.(?:var|const|label)\b|[A-Za-z_]\w*\s*:?=(?!=))/.test(t));
  return next != null && !ASM_ORG.test(next) && !/^\s*(?:[}]|\.segment\b|\.section\b|\.send\b|\.bend\b)/.test(next);
}
/** an address written as `was` was: its letters large or small */
export const casedAddr = (was: string, v: number) => `$${/[A-F]/.test(was) ? h4(v & 0xffff).toUpperCase() : h4(v & 0xffff).toLowerCase()}`;

/** The block at its new place in the sources, checked: the program is assembled with it, and has the moved tune's bytes
 *  where they belong. Nothing is written here. */
export function asmMusicMove(o: AsmMusicMoveJob): AsmMusicMove {
  const { b, vfs, lang } = o, tass = langIs(lang) === '64tass', file = b.mark.file, by = o.to - o.map.image.start, { start, end } = o.source.span;
  const text = vfs[file] as string, nl = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/), info0 = parsePsid(o.source.sid), calls = asmAddressCalls(o, o.source.span, by, new Set([start, info0.init, info0.play]));
  const out: AsmMusicMove = { texts: {}, file: null, path: null, kept: null, calls, problem: null }, no = (problem: string): AsmMusicMove => ({ ...out, texts: {}, file: null, problem });
  if (!by) return no('It is there already');
  const info = parsePsid(o.moved), at = info.location;
  const shift = asmShifted(o.source.span, by);

  // the file of the moved tune, beside the one it had
  let bytes: Uint8Array | null = null;
  if (o.source.file) {
    const f = o.source.file, slash = f.path.lastIndexOf('/') + 1, dot = f.path.lastIndexOf('.'), ext = dot > slash ? f.path.slice(dot) : '';
    const stem = f.path.slice(slash, dot > slash ? dot : undefined).replace(new RegExp(`_${h4(start)}$`, 'i'), '');
    if (f.sid) bytes = o.moved;
    else { bytes = (vfs[f.path] as Uint8Array).slice(); bytes.set(info.data, f.offset); if (f.offset === 2 && (bytes[0] | (bytes[1] << 8)) === start) { bytes[0] = at & 0xff; bytes[1] = at >> 8; } }
    const same = (p: string) => { const v = vfs[p]; return v instanceof Uint8Array && v.length === bytes!.length && v.every((x, i) => x === bytes![i]); };
    let path = `${f.path.slice(0, slash)}${stem}_${h4(o.to).toLowerCase()}${ext}`;
    for (let i = 2; vfs[path] !== undefined && !same(path); i++) path = `${f.path.slice(0, slash)}${stem}_${h4(o.to).toLowerCase()}_${i}${ext}`;
    out.path = path;
    if (vfs[path] === undefined) out.file = { path, bytes };
    // (named as it was: from the source's folder, or the project's)
    const name = f.path.slice(slash), l = f.line - 1, q = lines[l].match(FILE_LINE)!;
    lines[l] = lines[l].replace(`"${q[1]}"`, () => `"${q[1].slice(0, q[1].length - name.length)}${path.slice(slash)}"`);
  }

  // the block's own lines: where it is, its mark, the names of its init and play, and what its comments say
  let placed = false;
  for (let l = b.from; l <= b.to; l++) {
    const t = lines[l - 1], org = l === b.org ? ASM_ORG.exec(t) : null;
    if (org) {
      placed = true;
      // (LoadSid's own place: tune.location)
      if (!(o.source.file?.sid && /\.location\b/.test(org[2]))) lines[l - 1] = `${org[1]}$${h4(at).toLowerCase()}${shift(org[3])}`;
      else lines[l - 1] = `${org[1]}${org[2]}${shift(org[3])}`;
      continue;
    }
    const n = codeEnd(t, tass), data = /(?:^|[\s:])\.(?:byte|by|word|wo|text|fill|dword)\b/i.test(t.slice(0, n));
    lines[l - 1] = data ? t.slice(0, n) + shift(t.slice(n)) : shift(t);
  }
  const kept = asmPlacedAfter(lines, b.to, tass) ? end : null;
  if (kept != null) { out.kept = kept; lines.splice(b.to, 0, `        * = $${h4(kept).toLowerCase()} ${tass ? ';' : '//'} what comes after the music stays where it was`); }
  // (it was where the code before it ended: it has a place of its own now)
  if (!placed) lines.splice(b.mark.line - 1, 0, `        * = $${h4(at).toLowerCase()}`);
  out.texts[file] = lines.join(nl);

  if (o.calls) {
    const put = (kept != null ? 1 : 0), top = placed ? 0 : 1;
    for (const c of calls) {
      const ls = (out.texts[c.file] ?? vfs[c.file] as string).split(/\r?\n/), sep = (vfs[c.file] as string).includes('\r\n') ? '\r\n' : '\n';
      const l = c.line - 1 + (c.file === file && c.line > b.to ? put + top : 0), code = codeEnd(ls[l], tass);
      ls[l] = ls[l].slice(0, code).replace(c.was, () => c.now) + ls[l].slice(code);
      out.texts[c.file] = ls.join(sep);
    }
  }

  // the program with it: the bytes that are not the moved tune's yet are changed in the lines that write them
  const files: Vfs = out.file ? { [out.file.path]: out.file.bytes } : {};
  for (let round = 0; ; round++) {
    const now: Vfs = { ...vfs, ...files, ...out.texts };
    let c: AsmCheck;
    try { c = checkAsm(now, o.main, lang, { args: o.args }); } catch (e) { return no(e instanceof Error ? e.message : String(e)); }
    if (c.problems.length) { const p = c.problems[0]; return no(`The program does not assemble with it at $${h4(at)}: ${p.msg} (${p.file} line ${p.line})`); }
    const wrong: AsmByteChange[] = [];
    for (let i = 0; i < end - start; i++) {
      if (!c.asm.written[at + i]) return no(`The block has no byte at $${h4(at + i)} at its new place`);
      if (c.asm.mem[at + i] !== info.data[i]) wrong.push({ addr: at + i, value: info.data[i] });
    }
    if (!wrong.length) return out;
    if (round > 1 || o.source.file) { const w = asmLineAt(c, wrong[0].addr); return no(`Its byte at $${h4(wrong[0].addr - by)}${w ? ` (${w.file} line ${w.line})` : ''} could not be changed`); }
    // (words: the addresses in them as numbers)
    const rest: AsmByteChange[] = [], done = new Set<number>();
    for (const w of wrong) {
      const l = asmLineAt(c, w.addr);
      if (!l || l.file !== file) { rest.push(w); continue; }
      const ls = out.texts[file].split(nl), t = ls[l.line - 1], n = codeEnd(t, tass), m = /(?:^|[\s:])\.(?:word|wo)\b/i.exec(t.slice(0, n));
      if (!m) { rest.push(w); continue; }
      if (done.has(l.line)) continue;
      done.add(l.line);
      const args = items(t, m.index + m[0].length, n), span = asmLineSpans(c).get(file)?.get(l.line);
      if (!span || span.end - span.start !== args.length * 2) return no(`Line ${l.line} of ${file} writes its words in a way that cannot be changed`);
      let put = t;
      for (let k = args.length - 1; k >= 0; k--) {
        const a = args[k], x = /^\$([0-9a-f]{4})$/i.exec(a.text), from = span.start - at + k * 2;
        if (x && from >= 0) put = put.slice(0, a.start) + casedAddr(x[1], info.data[from] | (info.data[from + 1] << 8)) + put.slice(a.end);
      }
      ls[l.line - 1] = put;
      out.texts[file] = ls.join(nl);
    }
    if (rest.length) {
      const w = asmWriteBytes(c, { ...now, [file]: out.texts[file] }, lang, rest);
      if (w.problems.length) return no(w.problems[0]);
      if (Object.keys(w.bins).length) return no('Some of its bytes are in a file that the block does not name');
      Object.assign(out.texts, w.texts);
    }
  }
}
