/* =====================================================================
 * The Assembler for a JavaScript script (spec 10.3, 10.7), as `assembler`: the sources of an Assembler project read and
 * changed, the program they make checked with Mimir's own assembler, and a source of the script's own assembled.
 *
 *   assembler.open               true in an Assembler project (the project's things below are null or empty outside one)
 *   assembler.name, lang, main, args, files, sources, caret, selection, selectedText
 *   has(path), read(path), lines(path), bytes(path)
 *   write(path, text or bytes), append(path, text), insert(path, line, text), replaceLines(path, from, to, text),
 *   remove(path), rename(path, to), setMain(path), setLang(lang)     in the script's own copy: written to the
 *                                project when the run has ended well (changes says what)
 *   check()                      the program the sources make, as the script has them now
 *   assemble(text or files, { lang, main, args })    a source of the script's own assembled
 *     a check: ok, problems, warnings, prints, entry, entryFrom, start, end, size, ranges, prg, memory, written(a),
 *       get(from, length), names, name(n), nameAt(address), files, outputs, programFile, cpus, missing,
 *       lineAt(address), addrOf(file, line), lineBytes(file, line), lineCycles(file), cycles(file, from, to, taken),
 *       exports, export(kind, { file, from, to, name }), release(kind, { name, disk, id }), load()
 *   patch(changes)               bytes of the program written back into the lines that write them
 *   names(path), refs(name), renameName(name, to)
 *   marks, blockKinds, blockText(kind, bytes, { name, at, mc, lang, as, enc, end })
 *   template(lang, name), oneSource()
 *   build(), run(), show(file, line)   asked of the Assembler when the run has ended well
 *
 * What a script changes is its own copy: the project's files are as they were until the run has ended well, and in
 * safe mode they stay so.
 * ===================================================================== */
import type { Addr, ScriptLang, TextEncoding, Vfs } from './types';
import { ASM_SOURCE, ASM_TEXT, asmAddrOf, asmLineAt, asmTemplate, checkAsm, mainFile, type AsmCheck } from './asm-project';
import { asmCode, asmLineCycles, asmLinesRange } from './asm-cycles';
import { cyclePath } from './cpu/cycles';
import { ASM_EXPORT_FORMATS, asmExport, asmExportFile, asmExportKinds, asmExportProgram, asmExportRange, asmOneSource, type AsmExportKind, type AsmExportSource } from './asm-export';
import { RELEASE_KINDS, releaseImage, releaseStarts, type ReleaseKind } from './asm-release';
import { asmWriteBytes } from './asm-write';
import { isProjectFile } from './project';
import { asmNames, asmRenameProblem } from './asm-names';
import { ASM_BLOCK_KINDS, ASM_DATA_AS, ASM_TEXT_ENDS, asmBlockMarks, asmBlockText, asmLabel, asmTextProblem, type AsmBlockKind, type AsmDataAs, type AsmTextEnd } from './asm-blocks';
import { TEXT_ENCODINGS } from './c64/text';
import { h4 } from './util/hex';

/** the Assembler project a script is given: its sources and data as the Assembler has them now */
export interface ScriptAssemblerData {
  /** the project's name, its assembler, its main file and the assembler's arguments (the toolchain's and the project's) */
  name: string; lang: ScriptLang; main: string | null; args: string[];
  /** the folder's files by path: a text file's text, a data file's bytes (those the Assembler has read) */
  files: Vfs;
  /** every file of the folder with its size (a data file not read is here only) */
  paths: { path: string; size: number }[];
  /** what the sources import from outside the folder, by the names they give (read-only) */
  outside: Vfs;
  caret: { file: string; line: number } | null;
  selection: { file: string; from: number; to: number } | null;
}

/** what a script asked of the Assembler: files written and removed, the main file and the assembler set, then a build
 *  or a run, and a line shown */
export interface ScriptAssemblerRequest {
  writes: { path: string; text?: string; bytes?: Uint8Array; isNew: boolean }[];
  removes: string[];
  main?: string;
  lang?: ScriptLang;
  then?: 'build' | 'run';
  show?: { file: string; line: number };
}

/** the most files a run writes, and the most bytes of one */
export const ASSEMBLER_WRITES = 200;
export const ASSEMBLER_FILE_MAX = 4 * 1024 * 1024;

export function assemblerRequestText(r: ScriptAssemblerRequest): string[] {
  const size = (w: ScriptAssemblerRequest['writes'][number]) => (w.text != null ? `${w.text.split('\n').length} line${w.text.split('\n').length === 1 ? '' : 's'}` : `${w.bytes?.length ?? 0} bytes`);
  return [
    ...r.writes.map(w => `${w.isNew ? 'new file' : 'changed'}: ${w.path} (${size(w)})`),
    ...r.removes.map(p => `removed: ${p}`),
    ...(r.main != null ? [`the main file: ${r.main}`] : []),
    ...(r.lang ? [`the assembler: ${r.lang === '64tass' ? '64tass' : 'Kick Assembler'}`] : []),
    ...(r.then ? [r.then === 'run' ? 'built and started in VICE' : 'built'] : []),
    ...(r.show ? [`shown: ${r.show.file} line ${r.show.line}`] : []),
  ];
}

const LANGS: readonly ScriptLang[] = ['kickass', '64tass'];
/** the check behind what a script holds as one (assembler.check(), assemble()): the debugger takes its lines from it */
const CHECKS = new WeakMap<object, AsmCheck>();
export const scriptCheckOf = (v: unknown): AsmCheck | null => (v && typeof v === 'object' ? CHECKS.get(v) ?? null : null);
/** the project's check as the script has it now (null: no Assembler project, or no main file) */
export const ASSEMBLER_PROJECT_CHECK = Symbol('projectCheck');
const same = (a: string | Uint8Array | undefined, b: string | Uint8Array | undefined): boolean =>
  typeof a === 'string' || typeof b === 'string' ? a === b : !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]);

export function assemblerApi(data: ScriptAssemblerData | null, ctx: { addr: (where: unknown) => number; mem: Uint8Array; lang: ScriptLang }, asked: (r: ScriptAssemblerRequest | undefined) => void): Record<string, unknown> {
  /* ---- the script's copy of the project ---- */
  const vfs: Vfs = { ...(data?.files ?? {}) };
  const before: Vfs = { ...(data?.files ?? {}) };
  const sizes = new Map((data?.paths ?? []).map(p => [p.path, p.size]));
  let main = data?.main ?? null, lang: ScriptLang = data?.lang ?? ctx.lang;
  let then: ScriptAssemblerRequest['then'], show: ScriptAssemblerRequest['show'];
  let checked: AsmCheck | null = null;
  const removed = new Set<string>();
  const need = (what: string) => { if (!data) throw new Error(`${what}: this is not an Assembler project (assembler.open is false): assembler.assemble(text) assembles a source of the script's own`); };
  const langOf = (v: unknown, what: string): ScriptLang => {
    const s = String(v ?? '').toLowerCase().replace(/[\s_-]+/g, '');
    if (s === 'kickass' || s === 'kick' || s === 'kickassembler') return 'kickass';
    if (s === '64tass' || s === 'tass') return '64tass';
    throw new TypeError(`${what}: the assembler is "kickass" or "64tass", not "${String(v)}"`);
  };
  const pathOf = (v: unknown, what: string): string => {
    if (typeof v !== 'string' || !v.trim()) throw new TypeError(`${what}: a file's path in the project's folder is wanted, a text ("main.asm", "lib/irq.asm")`);
    const p = v.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (/^([A-Za-z]:|\/)/.test(p) || p.split('/').some(s => s === '..' || s === '.' || !s) || /[<>:"|?*\u0000-\u001f]/.test(p) || p.length > 200) throw new RangeError(`${what}: "${v}" is not a path in the project's folder (no drive, no .., no <>:"|?*)`);
    if (/(^|\/)\.git(\/|$)/i.test(p) || isProjectFile(p)) throw new RangeError(`${what}: "${p}" is not a script's to write (the project's own file, git's folder)`);
    return p;
  };
  /** a path as the project has it (any case of letters) */
  const known = (p: string): string | null => (p in vfs ? p : Object.keys(vfs).find(k => k.toLowerCase() === p.toLowerCase()) ?? null);
  const textOf = (path: unknown, what: string): { path: string; text: string } => {
    need(what);
    if (typeof path === 'string' && typeof data!.outside[path] === 'string' && known(path) == null) return { path, text: data!.outside[path] as string };
    const p = pathOf(path, what), k = known(p), v = k != null ? vfs[k] : undefined;
    if (v === undefined) throw new ReferenceError(`${what}: the project has no file "${p}"${sizes.has(p) && !removed.has(p) ? ' the Assembler has read (a data file no source loads)' : ''}`);
    if (typeof v !== 'string') throw new TypeError(`${what}: "${p}" is a data file: bytes("${p}") gives its bytes`);
    return { path: k ?? String(path), text: v };
  };
  const put = (p: string, v: string | Uint8Array, what: string) => {
    if ((typeof v === 'string' ? v.length : v.length) > ASSEMBLER_FILE_MAX) throw new RangeError(`${what}: "${p}" would be more than ${ASSEMBLER_FILE_MAX / 1024 / 1024} MB`);
    const k = known(p) ?? p;
    if (typeof v === 'string' && !ASM_TEXT.test(k)) throw new TypeError(`${what}: "${k}" is not a text file by its name: a data file takes bytes (a Uint8Array)`);
    if (!(k in vfs) && Object.keys(vfs).filter(x => !(x in before)).length >= ASSEMBLER_WRITES) throw new RangeError(`${what}: a run makes ${ASSEMBLER_WRITES} new files at most`);
    vfs[k] = v; removed.delete(k); checked = null; tell();
    return k;
  };
  const request = (): ScriptAssemblerRequest | undefined => {
    if (!data) return undefined;
    const writes = Object.keys(vfs).filter(p => !same(vfs[p], before[p])).sort().map(p => ({ path: p, ...(typeof vfs[p] === 'string' ? { text: vfs[p] as string } : { bytes: vfs[p] as Uint8Array }), isNew: !(p in before) && !sizes.has(p) }));
    const removes = [...removed].filter(p => p in before || sizes.has(p)).sort();
    const r: ScriptAssemblerRequest = { writes, removes, ...(main !== data.main && main != null ? { main } : {}), ...(lang !== data.lang ? { lang } : {}), ...(then ? { then } : {}), ...(show ? { show } : {}) };
    return writes.length || removes.length || r.main != null || r.lang || then || show ? r : undefined;
  };
  const tell = () => asked(request());
  const linesOf = (t: string) => t.split('\n').map(l => l.replace(/\r$/, ''));
  const eol = (t: string) => (t.includes('\r\n') ? '\r\n' : '\n');
  const lineNo = (v: unknown, max: number, what: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > max) throw new RangeError(`${what}: a line is 1 to ${max} (not ${String(v)})`); return n; };
  const str = (v: unknown, what: string) => { if (typeof v !== 'string') throw new TypeError(`${what}: a text is wanted (not ${v instanceof Uint8Array ? 'bytes' : String(v)})`); return v; };

  /* ---- a check as a script has it ---- */
  const wrap = (c: AsmCheck, o: { lang: ScriptLang; main: string; files: Vfs; project: boolean }): Record<string, unknown> => {
    const prg = c.asm.prg && c.asm.prg.length > 2 ? c.asm.prg : null;
    const start = c.ranges.length ? c.ranges[0].start : null, end = c.ranges.length ? c.ranges[c.ranges.length - 1].end : null;
    /** an address as a script says it: a number, a name of this program, a name the script knows */
    const at = (v: unknown): Addr => { const n = typeof v === 'string' ? c.names.get(v) : undefined; return n != null && n >= 0 && n <= 0xffff ? n : ctx.addr(v); };
    const prob = (p: { file: string; line: number; msg: string }) => Object.freeze({ file: p.file, line: p.line, message: p.msg, text: `${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg}` });
    const fileOf = (f: unknown, what: string) => { const s = String(f ?? o.main), i = c.files.indexOf(s); if (i < 0) { const k = c.files.find(x => x.toLowerCase() === s.toLowerCase()); if (k) return k; throw new ReferenceError(`${what}: no line of "${s}" writes a byte of the program (its files: ${c.files.join(', ') || 'none'})`); } return s; };
    const name = o.project && data ? data.name : o.main.replace(/^.*\//, '').replace(/\.[^.]*$/, '') || 'program';
    const source = (q: Record<string, unknown>, what: string): AsmExportSource => {
      let s: AsmExportSource | null;
      if (q.file != null) s = asmExportFile(c, fileOf(q.file, what), String(q.name ?? String(q.file).replace(/^.*\//, '').replace(/\.[^.]*$/, '')));
      else if (q.from != null || q.to != null) { const a = at(q.from ?? start ?? 0), b = q.to == null ? (end ?? 0x10000) - 1 : at(q.to); s = asmExportRange(c, a, b, String(q.name ?? name)); if (!s) throw new RangeError(`${what}: $${h4(a)} to $${h4(b)} is no range (to is the last byte, and not before from)`); }
      else s = asmExportProgram(c, String(q.name ?? name));
      if (!s) throw new Error(`${what}: ${q.file != null ? `"${String(q.file)}" writes no bytes` : 'the program has no bytes'}`);
      return s;
    };
    const opts = (v: unknown) => (v && typeof v === 'object' && !(v instanceof Uint8Array) && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
    const r = {
      ok: c.ok, lang: o.lang, main: o.main,
      problems: Object.freeze(c.problems.map(prob)), warnings: Object.freeze(c.warnings.map(prob)), prints: Object.freeze([...c.prints]),
      entry: c.entry, entryFrom: c.entryFrom, start, end, size: c.bytes,
      ranges: Object.freeze(c.ranges.map(x => Object.freeze({ start: x.start, end: x.end, size: x.end - x.start }))),
      files: Object.freeze([...c.files]), programFile: c.programFile, cpus: Object.freeze([...c.cpus]), missing: Object.freeze([...c.missing]),
      outputs: Object.freeze((c.asm.files ?? []).map(f => Object.freeze({ name: f.name, type: f.type, segments: Object.freeze([...f.segments]), bytes: f.bytes ? f.bytes.slice() : null }))),
      exports: Object.freeze(ASM_EXPORT_FORMATS.map(f => Object.freeze({ kind: f.kind, label: f.label, ext: f.ext, what: f.what }))),
      written: (a: unknown) => !!c.asm.written[at(a)],
      get(from: unknown, length?: unknown) { const a = at(from), n = length == null ? 1 : Number(length); if (!Number.isInteger(n) || n < 0 || a + n > 0x10000) throw new RangeError(`get: ${String(length)} bytes from $${h4(a)} is not in memory`); return c.asm.mem.slice(a, a + n); },
      name(n: unknown) { const v = c.names.get(String(n)); return v == null ? null : v; },
      nameAt(a: unknown) { return c.check.labels.get(at(a)) ?? null; },
      lineAt(a: unknown) { const l = asmLineAt(c, at(a)); return l ? Object.freeze({ file: l.file, line: l.line }) : null; },
      addrOf(file: unknown, line?: unknown) { return line === undefined ? asmAddrOf(c, o.main, Number(file)) : asmAddrOf(c, String(file), Number(line)); },
      lineBytes(file: unknown, line?: unknown) {
        const f = line === undefined ? o.main : String(file), l = Number(line === undefined ? file : line), fi = c.files.indexOf(f) + 1, out: number[] = [];
        if (fi) for (let a = 0; a < 0x10000; a++) if (c.fileOf[a] === fi && c.asm.lines[a] === l && c.asm.written[a]) out.push(c.asm.mem[a]);
        return Uint8Array.from(out);
      },
      lineCycles(file?: unknown) {
        return [...asmLineCycles(c, fileOf(file, 'lineCycles'))].sort((x, y) => x[0] - y[0]).map(([line, v]) => Object.freeze({ line, addr: v.addr, cycles: v.cycles.base, taken: v.cycles.taken ?? null, page: v.cycles.page }));
      },
      cycles(file: unknown, from: unknown, to?: unknown, taken?: unknown) {
        const f = fileOf(file, 'cycles'), a = Number(from), b = to == null ? a : Number(to);
        if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || b < a) throw new RangeError(`cycles: lines ${String(from)} to ${String(to)} are no lines (from 1; to not before from)`);
        const range = asmLinesRange(c, f, a, b);
        if (!range) return null;
        const p = cyclePath(asmCode(c), range.start, range.end, new Set(Array.isArray(taken) ? taken.map(x => at(x)) : []));
        return Object.freeze({ start: range.start, end: range.end, total: p.total, straight: p.straight, calls: p.calls, pageMax: p.pageMax, steps: p.steps.length, branches: Object.freeze(p.branches.map(b => Object.freeze({ addr: b.pc, line: asmLineAt(c, b.pc)?.line ?? null, taken: b.on, onPath: b.onPath, back: b.back, other: b.other, pass: b.pass ?? null }))) });
      },
      export(kind: unknown, opt?: unknown) {
        const k = String(kind ?? '').toLowerCase() as AsmExportKind, q = opts(opt), s = source(q, 'export');
        if (!ASM_EXPORT_FORMATS.some(f => f.kind === k)) throw new TypeError(`export: "${String(kind)}" is no format: ${ASM_EXPORT_FORMATS.map(f => f.kind).join(', ')}`);
        if (!asmExportKinds(s).includes(k)) throw new TypeError(`export: "${k}" does not fit ${s.what === 'program' ? 'the program' : s.what === 'file' ? 'a file\'s bytes' : 'a range'}: ${asmExportKinds(s).join(', ')} do`);
        const one = k === 'one' ? asmOneSource(o.files, o.main, o.lang).text : undefined;
        const out = asmExport(k, s, { lang: o.lang, texts: o.files, ...(one != null ? { one } : {}) });
        return k === 'bin' || k === 'prg' ? out : new TextDecoder().decode(out);
      },
      release(kind: unknown, opt?: unknown) {
        const k = String(kind ?? '').toLowerCase() as ReleaseKind, q = opts(opt);
        if (!RELEASE_KINDS.includes(k)) throw new TypeError(`release: the kind is "d64", "d81", "tap", "crt" or "prg", not "${String(kind)}"`);
        if (!prg) throw new Error('release: the program has no bytes');
        const n = String(q.name ?? name).toUpperCase().slice(0, 16);
        return releaseImage(k, prg, { name: n, ...(q.disk != null ? { disk: String(q.disk) } : {}), ...(q.id != null ? { id: String(q.id) } : {}) });
      },
      releaseStarts(kind: unknown) { return prg ? releaseStarts(String(kind ?? '').toLowerCase() as ReleaseKind, prg) : 'the program has no bytes'; },
      load() { let n = 0; for (let a = 0; a < 0x10000; a++) if (c.asm.written[a]) { ctx.mem[a] = c.asm.mem[a]; n++; } return n; },
      toString: () => (c.ok ? `${o.main}: ${c.bytes} bytes${start != null ? ` at $${h4(start)}-$${h4((end ?? 1) - 1)}` : ''}${c.entry != null ? `, starts at $${h4(c.entry)}` : ''}` : `${o.main}: ${c.problems.length} problem${c.problems.length === 1 ? '' : 's'}: ${c.problems[0] ? prob(c.problems[0]).text : ''}`),
    };
    CHECKS.set(r, c);
    Object.defineProperties(r, {
      prg: { enumerable: true, get: () => (prg ? prg.slice() : null) },
      memory: { enumerable: true, get: () => c.asm.mem.slice() },
      names: { enumerable: true, get: () => Object.fromEntries([...c.names].sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1))) },
    });
    return r;
  };
  const projectCheck = (what: string): AsmCheck => {
    need(what);
    if (!main) throw new Error(`${what}: the project has no main file: assembler.setMain("main.asm")`);
    if (!(main in vfs)) throw new Error(`${what}: the main file "${main}" is not in the project`);
    return (checked ??= checkAsm({ ...data!.outside, ...vfs }, main, lang, { args: data!.args }));
  };
  const sources = () => Object.keys(vfs).filter(p => ASM_SOURCE.test(p) && typeof vfs[p] === 'string').sort();

  const api = {
    [ASSEMBLER_PROJECT_CHECK]: (): AsmCheck | null => (data && main && main in vfs ? projectCheck('debug.start') : null),
    open: !!data, langs: Object.freeze([...LANGS]), blockKinds: Object.freeze([...ASM_BLOCK_KINDS]),
    name: data?.name ?? null, args: Object.freeze([...(data?.args ?? [])]),
    caret: data?.caret ? Object.freeze({ ...data.caret }) : null, selection: data?.selection ? Object.freeze({ ...data.selection }) : null,
    has: (p: unknown) => typeof p === 'string' && (known(p.replace(/\\/g, '/')) != null || (sizes.has(p) && !removed.has(p))),
    read: (p: unknown) => textOf(p, 'read').text,
    lines: (p: unknown) => linesOf(textOf(p, 'lines').text),
    bytes(p: unknown) {
      need('bytes');
      const out = typeof p === 'string' && known(p) == null ? data!.outside[p] : undefined;
      if (out !== undefined) return typeof out === 'string' ? new TextEncoder().encode(out) : out.slice();
      const q = pathOf(p, 'bytes'), k = known(q), v = k != null ? vfs[k] : undefined;
      if (v === undefined) throw new ReferenceError(`bytes: the project has no file "${q}"${sizes.has(q) && !removed.has(q) ? ' the Assembler has read (a data file no source loads)' : ''}`);
      return typeof v === 'string' ? new TextEncoder().encode(v) : v.slice();
    },
    write(p: unknown, what: unknown) {
      need('write');
      const q = pathOf(p, 'write');
      if (typeof what === 'string') return put(q, what, 'write');
      if (what instanceof Uint8Array || Array.isArray(what)) { if (ASM_TEXT.test(q)) throw new TypeError(`write: "${q}" is a text file by its name: it takes a text, not bytes`); return put(q, Uint8Array.from(what as ArrayLike<number>), 'write'); }
      throw new TypeError('write: a text (a source, a text file) or bytes (a data file) are wanted');
    },
    append(p: unknown, text: unknown) { const t = textOf(p, 'append'), s = str(text, 'append'); return put(t.path, t.text + (t.text && !t.text.endsWith('\n') ? eol(t.text) : '') + s, 'append'); },
    insert(p: unknown, line: unknown, text: unknown) {
      const t = textOf(p, 'insert'), ls = t.text.split('\n'), n = lineNo(line, ls.length + 1, 'insert'), e = eol(t.text);
      const add = str(text, 'insert').split('\n').map(l => l.replace(/\r$/, ''));
      ls.splice(n - 1, 0, ...add.map((l, i) => (e === '\r\n' && (n - 1 + i < ls.length || i < add.length - 1) ? `${l}\r` : l)));
      // (a line put after the last one: the one before it gets its line end)
      if (n === ls.length - add.length + 1 && n > 1 && e === '\r\n' && !ls[n - 2].endsWith('\r')) ls[n - 2] += '\r';
      put(t.path, ls.join('\n'), 'insert');
      return add.length;
    },
    replaceLines(p: unknown, from: unknown, to: unknown, text: unknown) {
      const t = textOf(p, 'replaceLines'), ls = t.text.split('\n'), a = lineNo(from, ls.length, 'replaceLines'), b = lineNo(to, ls.length, 'replaceLines'), e = eol(t.text);
      if (b < a) throw new RangeError(`replaceLines: line ${b} is before line ${a}`);
      const s = str(text, 'replaceLines'), add = s === '' ? [] : s.split('\n').map(l => l.replace(/\r$/, ''));
      const last = b === ls.length;
      ls.splice(a - 1, b - a + 1, ...add.map((l, i) => (e === '\r\n' && !(last && i === add.length - 1) ? `${l}\r` : l)));
      put(t.path, ls.join('\n'), 'replaceLines');
      return add.length;
    },
    remove(p: unknown) {
      need('remove');
      const q = pathOf(p, 'remove'), k = known(q) ?? (sizes.has(q) ? q : null);
      if (k == null || removed.has(k)) throw new ReferenceError(`remove: the project has no file "${q}"`);
      delete vfs[k]; removed.add(k); if (main === k) main = null; checked = null; tell();
    },
    rename(p: unknown, to: unknown) {
      need('rename');
      const q = pathOf(p, 'rename'), k = known(q), t = pathOf(to, 'rename');
      if (k == null) throw new ReferenceError(`rename: the project has no file "${q}" the Assembler has read`);
      if (known(t) != null && known(t) !== k) throw new Error(`rename: the project has a file "${known(t)}" already`);
      if (ASM_TEXT.test(k) !== ASM_TEXT.test(t)) throw new TypeError(`rename: "${k}" and "${t}" are not both text files or both data files by their names`);
      const v = vfs[k];
      delete vfs[k]; removed.add(k); vfs[t] = v; removed.delete(t);
      if (main === k) main = t;
      checked = null; tell();
      return t;
    },
    setMain(p: unknown) {
      need('setMain');
      const q = pathOf(p, 'setMain'), k = known(q);
      if (k == null || typeof vfs[k] !== 'string' || !ASM_SOURCE.test(k)) throw new ReferenceError(`setMain: "${q}" is not a source of the project (it has ${sources().join(', ') || 'none'})`);
      main = k; checked = null; tell();
    },
    setLang(l: unknown) { need('setLang'); lang = langOf(l, 'setLang'); checked = null; tell(); },
    check() { const c = projectCheck('check'); return wrap(c, { lang, main: main!, files: { ...data!.outside, ...vfs }, project: true }); },
    assemble(what: unknown, opt?: unknown) {
      const q = (opt && typeof opt === 'object' ? opt : {}) as Record<string, unknown>, l = q.lang == null ? lang : langOf(q.lang, 'assemble');
      let files: Vfs, m: string;
      if (typeof what === 'string') { m = q.main == null ? 'script.asm' : String(q.main); files = { ...(data ? { ...data.outside, ...vfs } : {}), [m]: what }; }
      else if (what && typeof what === 'object' && !Array.isArray(what) && !(what instanceof Uint8Array)) {
        files = {};
        for (const [k, v] of Object.entries(what as Record<string, unknown>)) { if (typeof v === 'string') files[k] = v; else if (v instanceof Uint8Array || Array.isArray(v)) files[k] = Uint8Array.from(v as ArrayLike<number>); else throw new TypeError(`assemble: "${k}" is neither a text nor bytes`); }
        const found = q.main == null ? mainFile(Object.entries(files).filter(([p, v]) => typeof v === 'string' && ASM_SOURCE.test(p)).map(([path, text]) => ({ path, text: text as string }))) : String(q.main);
        if (!found || typeof files[found] !== 'string') throw new Error(`assemble: ${q.main == null ? 'no source among the files to start from' : `"${String(q.main)}" is not a source among the files`}: assemble({ "main.asm": text }, { main: "main.asm" })`);
        m = found;
      } else throw new TypeError('assemble: a source\'s text is wanted, or files by their paths: { "main.asm": text, "data.bin": bytes }');
      const args = Array.isArray(q.args) ? q.args.map(String) : data?.args ?? [];
      return wrap(checkAsm(files, m, l, { args }), { lang: l, main: m, files, project: false });
    },
    patch(changes: unknown, bytes?: unknown) {
      const c = projectCheck('patch');
      let list: { addr: Addr; value: number }[];
      if (bytes !== undefined) { const a = ctx.addr(changes), b = bytes instanceof Uint8Array || Array.isArray(bytes) ? Array.from(bytes as ArrayLike<number>) : [Number(bytes)]; list = b.map((value, i) => ({ addr: a + i, value })); }
      else if (Array.isArray(changes)) list = changes.map(x => ({ addr: ctx.addr((x as { addr: unknown }).addr), value: Number((x as { value: unknown }).value) }));
      else throw new TypeError('patch: patch(address, bytes) or patch([{ addr, value }, …]) is wanted');
      for (const x of list) if (!Number.isInteger(x.value) || x.value < 0 || x.value > 255 || x.addr > 0xffff) throw new RangeError(`patch: a byte is 0 to 255 at an address of the program (not ${String(x.value)} at $${h4(x.addr & 0xffff)})`);
      const w = asmWriteBytes(c, { ...data!.outside, ...vfs }, lang, list);
      if (w.problems.length) throw new Error(`patch: ${w.problems[0]}${w.problems.length > 1 ? ` (and ${w.problems.length - 1} more)` : ''}`);
      for (const [p, t] of Object.entries(w.texts)) { if (!(p in vfs)) throw new Error(`patch: "${p}" is outside the project's folder: its lines are not a script's to change`); put(p, t, 'patch'); }
      for (const [p, b] of Object.entries(w.bins)) { if (!(p in vfs)) throw new Error(`patch: "${p}" is outside the project's folder`); put(p, b, 'patch'); }
      return Object.freeze(w.lines.map(l => Object.freeze({ file: l.file, line: l.line })));
    },
    names(p?: unknown) {
      need('names');
      const all = sources().map(s => ({ s, at: asmNames(vfs[s] as string, lang) })), defined = new Set(all.flatMap(f => f.at.filter(x => x.def).map(x => x.name)));
      const of = (path: string, text: string) => asmNames(text, lang).filter(n => defined.has(n.name)).map(n => Object.freeze({ file: path, name: n.name, line: n.line, col: n.col, def: n.def, how: n.how ?? null }));
      if (p != null) { const t = textOf(p, 'names'); return of(t.path, t.text); }
      return sources().flatMap(s => of(s, vfs[s] as string));
    },
    refs(name: unknown) { need('refs'); const n = String(name); return sources().flatMap(s => asmNames(vfs[s] as string, lang).filter(x => x.name === n).map(x => Object.freeze({ file: s, name: n, line: x.line, col: x.col, def: x.def }))); },
    renameName(name: unknown, to: unknown) {
      need('renameName');
      const n = String(name), t = String(to), all = sources().map(s => ({ s, at: asmNames(vfs[s] as string, lang) }));
      if (!all.some(f => f.at.some(x => x.name === n && x.def))) throw new ReferenceError(`renameName: no source of the project defines "${n}"`);
      const problem = asmRenameProblem(t, x => all.some(f => f.at.some(y => y.name === x)));
      if (problem) throw new Error(`renameName: ${problem}`);
      let count = 0;
      for (const f of all) {
        const hits = f.at.filter(x => x.name === n);
        if (!hits.length) continue;
        const ls = (vfs[f.s] as string).split('\n');
        // (from the end of each line, so the columns before stay where they are)
        for (const h of [...hits].sort((x, y) => y.line - x.line || y.col - x.col)) { const l = ls[h.line - 1]; ls[h.line - 1] = l.slice(0, h.col - 1) + t + l.slice(h.col - 1 + n.length); count++; }
        put(f.s, ls.join('\n'), 'renameName');
      }
      return count;
    },
    blockText(kind: unknown, bytes: unknown, opt?: unknown) {
      const k = String(kind ?? '').toLowerCase() as AsmBlockKind, q = (opt && typeof opt === 'object' ? opt : {}) as Record<string, unknown>;
      if (!ASM_BLOCK_KINDS.includes(k)) throw new TypeError(`blockText: "${String(kind)}" is no kind of block: ${ASM_BLOCK_KINDS.join(', ')}`);
      if (!(bytes instanceof Uint8Array) && !Array.isArray(bytes)) throw new TypeError('blockText: the block\'s bytes are wanted (a Uint8Array)');
      const b = Uint8Array.from(bytes as ArrayLike<number>);
      if (!b.length) throw new RangeError('blockText: the block has no bytes');
      // data as bytes, words or low/high tables; a text's encoding and how it ends (the bytes are its characters)
      const as = q.as == null ? null : String(q.as) as AsmDataAs, enc = q.enc == null ? null : String(q.enc) as TextEncoding, end = q.end == null ? null : String(q.end) as AsmTextEnd;
      if (as != null && !ASM_DATA_AS.includes(as)) throw new TypeError(`blockText: as "${String(q.as)}" is not one of ${ASM_DATA_AS.join(', ')}`);
      if (enc != null && !(enc in TEXT_ENCODINGS)) throw new TypeError(`blockText: enc "${String(q.enc)}" is not one of ${Object.keys(TEXT_ENCODINGS).join(', ')}`);
      if (end != null && !ASM_TEXT_ENDS.includes(end)) throw new TypeError(`blockText: end "${String(q.end)}" is not one of ${ASM_TEXT_ENDS.join(', ')}`);
      if (k === 'text' && end) { const why = asmTextProblem([b], end, enc ?? 'petscii'); if (why) throw new RangeError(`blockText: ${why}`); }
      return asmBlockText({
        kind: k, lang: q.lang == null ? lang : langOf(q.lang, 'blockText'), name: asmLabel(String(q.name ?? k), k), bytes: b, at: q.at == null ? null : ctx.addr(q.at), ...(q.mc != null ? { mc: !!q.mc } : {}), ...(q.picture ? { picture: true } : {}),
        ...((k === 'data' || k === 'table') && as ? { as } : {}), ...(k === 'text' ? { ...(enc ? { enc } : {}), ...(end ? { end } : {}) } : {}),
      }).text;
    },
    template(l?: unknown, name?: unknown) { return asmTemplate(l == null ? lang : langOf(l, 'template'), String(name ?? data?.name ?? 'program')); },
    oneSource() {
      const c = projectCheck('oneSource'); void c;
      const o = asmOneSource({ ...data!.outside, ...vfs }, main!, lang);
      return Object.freeze({ text: o.text, inlined: Object.freeze([...o.inlined]), problems: Object.freeze([...o.problems]) });
    },
    build() { need('build'); then = then === 'run' ? 'run' : 'build'; tell(); },
    run() { need('run'); then = 'run'; tell(); },
    show(file: unknown, line?: unknown) { need('show'); const t = textOf(file, 'show'); show = { file: t.path, line: line == null ? 1 : lineNo(line, t.text.split('\n').length, 'show') }; tell(); },
    toString: () => (data ? `the Assembler project ${data.name}: ${sources().length} source${sources().length === 1 ? '' : 's'}, main ${main ?? 'none'}, ${lang === '64tass' ? '64tass' : 'Kick Assembler'}` : 'not an Assembler project'),
  };
  Object.defineProperties(api, {
    lang: { enumerable: true, get: () => (data ? lang : null) },
    main: { enumerable: true, get: () => main },
    sources: { enumerable: true, get: () => sources() },
    files: { enumerable: true, get: () => {
      const seen = new Set(Object.keys(vfs));
      const row = (path: string, v: string | Uint8Array | undefined, size: number) => Object.freeze({ path, kind: ASM_SOURCE.test(path) ? 'source' : ASM_TEXT.test(path) ? 'text' : 'data', size, lines: typeof v === 'string' ? v.split('\n').length : null, main: path === main, read: v !== undefined, changed: v !== undefined && !same(v, before[path]) });
      return [...Object.keys(vfs).map(p => row(p, vfs[p], typeof vfs[p] === 'string' ? new TextEncoder().encode(vfs[p] as string).length : (vfs[p] as Uint8Array).length)),
        ...[...sizes].filter(([p]) => !seen.has(p) && !removed.has(p)).map(([p, n]) => row(p, undefined, n))].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    } },
    outside: { enumerable: true, get: () => Object.keys(data?.outside ?? {}).sort() },
    selectedText: { enumerable: true, get: () => { const s = data?.selection, t = s ? vfs[s.file] : undefined; return s && typeof t === 'string' ? linesOf(t).slice(s.from - 1, s.to).join('\n') : null; } },
    marks: { enumerable: true, get: () => asmBlockMarks(sources().map(path => ({ path, text: vfs[path] as string }))).marks.map(m => Object.freeze({ file: m.file, line: m.line, end: m.end, kind: m.kind, ...m.props })) },
    changes: { enumerable: true, get: () => { const r = request(); return r ? assemblerRequestText(r) : []; } },
  });
  return api;
}
