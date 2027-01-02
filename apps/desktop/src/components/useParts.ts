/* The files an Assembler project puts together beside its main program (spec 10.7: what Spindle loads, what is in a
 * cartridge): those of the folder, read again when they change, and the sources among them, each assembled by itself as
 * they are typed. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ASM_SOURCE, checkAsm, programSids, type Addr, type AsmC64, type AsmC64Options, type AsmCheck, type AsmKeptAt, type AsmProjectInfo, type ProfiledProgram, type ScriptLang, type Vfs } from '@mimir/core';
import type { AsmChangeRequest, AsmEntry } from '../../shared/ipc';
import { errorText } from '../lib/util';

const kr = window.kr;
/** the largest file read for one */
const READ_MOST = 16 * 1024 * 1024;

export interface PartsIn {
  dir: string; files: readonly AsmEntry[];
  /** the texts as they stood a moment after the last key (what `check` is of) */
  quiet: Record<string, string>; bins: Record<string, Uint8Array>; imported: Record<string, string | Uint8Array>;
  loaded: boolean; main: string | null; lang: ScriptLang; args: readonly string[]; check: AsmCheck | null;
  /** names that none of a source's own places is called by (checkAsm) */
  others?: { has: (name: string) => boolean };
}
/** what the Assembler tab gives the work with them (useSpindleWork, useCartWork): the project as it is, and what can be
 *  done to it */
export interface PartsWorkIn<Then, Built> extends PartsIn {
  name: string;
  onInfo: (label: string, change: Partial<AsmProjectInfo>) => void;
  /** the texts as they are typed */
  texts: Record<string, string>;
  debugging: boolean; stopDebug: () => void;
  textNow: (path: string) => string | undefined; putText: (path: string, text: string) => void;
  change: (req: AsmChangeRequest, done?: string) => Promise<boolean>;
  relist: () => Promise<void>;
  /** the line that imports the file at the top of a source (missing: the main one) */
  importInto: (file: string, into?: string) => void;
  doBuild: () => Promise<{ prgPath: string; vsPath: string | null; prg: Uint8Array; main: string } | null>;
  /** another source built by itself: its program, or null (said why) */
  buildPart: (path: string) => Promise<Uint8Array | null>;
  /** what was built started */
  start: (then: Then, made: Built | null) => Promise<void>;
  toast: (text: string, kind?: 'ok' | 'warn' | 'err' | 'info') => void;
  /** the build that went well so far did not come to a disk or a cartridge: said, and kept with the build */
  failed: (text: string) => void;
}
/** What the debugger is given of a program put together of several sources: the whole C64 with the disk or the cartridge
 *  in, and whose code is in its memory. They can have the same addresses, for one is there at a time. */
export interface PartsDebug {
  /** the sources as one, and each by itself (the program first) */
  check: AsmCheck; all: AsmCheck[];
  /** the disk in its drive (missing: the one Debug puts there) */
  disk?: Uint8Array;
  /** the C64 as it is turned on with it, or stands at READY */
  machine: (c: AsmCheck, o: Pick<AsmC64Options, 'roms' | 'sids' | 'disk'>) => AsmC64;
  /** the CPU is where the program starts, and the program is there */
  atStart: (m: AsmC64) => boolean;
  /** the code of a source (or of all of them as one) is at an address now; `snap`: the C64 goes on from a snapshot */
  isHere: (c: AsmCheck, m: AsmC64, pc: Addr, snap: boolean) => boolean;
  /** the source whose code the CPU is in (null: nobody's) */
  front: (m: AsmC64) => AsmCheck | null;
  /** code that is there to get from one source to another, and is in none: a step goes on through it */
  between?: (pc: Addr) => boolean;
  /** an address of what the run keeps (where its time went, the calls on the stack, what wrote to the VIC) when it is of
   *  a bank of the cartridge, which may be out by now: the source that has it; null: it is the CPU's own */
  keptAt?: (a: Addr) => AsmKeptAt | null;
  /** the sources by those addresses, for the profile (`c`: as the debugger has them as one now) */
  program?: (c: AsmCheck) => ProfiledProgram;
}
/** the work with such a program, as Build, Run and Debug use it */
export interface PartsWork {
  /** the disk or the cartridge built and written; null: it was not (said why). `start`: it is to be started, so a Debug that is on is stopped */
  build: (start?: boolean) => Promise<PartsBuilt | null>;
  forDebug: () => Promise<PartsDebug | null>;
  /** the sources beside the program as they are assembled now, for the lines it does not have */
  parts: () => AsmCheck[];
}
/** a disk or a cartridge as it was built, in the project's folder */
export interface PartsBuilt { full: string; path: string; bytes: Uint8Array; name: string; vsPath: string | null }

export type Part = { ok: true; check: AsmCheck } | { ok: false; problem: string; /** what it came to all the same */ check: AsmCheck | null };
type Raw = { mtime: number; bytes: Uint8Array | null; problem: string | null };
/** a file's bytes (`prg`: with a load address first), where it starts and the memory it has of that; why there are none;
 *  null: it is being read */
export type PartBytes = { bytes: Uint8Array; prg?: boolean; entry?: number | null; spans?: readonly (readonly [number, number])[]; /** the SIDs besides the C64's own that its music is for */ sids?: readonly number[] } | { problem: string } | null;

export const folderOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
export const stemOf = (p: string): string => p.replace(/^.*\//, '').replace(/^>/, '').replace(/\.[^.]*$/, '') || 'program';
export const later = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms));
/** why a source gives no program */
export const firstOf = (c: AsmCheck): string => { const p = c.problems[0]; return `it does not assemble${p ? ` (${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg})` : ''}`; };

/** `paths`: what it takes of the folder ('' is the main program and `>name` a file the sources write: they are the
 *  check's) */
export function useParts(o: PartsIn, paths: readonly string[]) {
  const now = useRef(o); now.current = o;
  const { quiet, bins, imported, lang, args, loaded } = o;
  const entryOf = useMemo(() => new Map(o.files.map(f => [f.path, f])), [o.files]);

  // the files of the folder, read again when they have changed
  const [raw, setRaw] = useState<Record<string, Raw>>({});
  const rawRef = useRef(raw); rawRef.current = raw;
  const asked = useRef(new Map<string, number>());
  useEffect(() => {
    for (const p of paths) {
      const e = entryOf.get(p);
      if (ASM_SOURCE.test(p) || !e || rawRef.current[p]?.mtime === e.mtime || asked.current.get(p) === e.mtime) continue;
      asked.current.set(p, e.mtime);
      const got = (r: Omit<Raw, 'mtime'>) => { if (asked.current.get(p) === e.mtime) { asked.current.delete(p); setRaw(x => ({ ...x, [p]: { ...r, mtime: e.mtime } })); } };
      if (e.size > READ_MOST) { got({ bytes: null, problem: 'it is too large' }); continue; }
      kr!.assemblerRead({ dir: now.current.dir, path: p, as: 'bytes' }).then(r => got({ bytes: r.bytes ?? new Uint8Array(0), problem: null }), (x: unknown) => got({ bytes: null, problem: `it could not be read (${errorText(x)})` }));
    }
  }, [paths, entryOf]);

  // the sources assembled by themselves, one at a time, a moment after the main one's check
  const key = useMemo(() => paths.filter(p => ASM_SOURCE.test(p)).join('\n'), [paths]);
  const [parts, setParts] = useState<Record<string, Part>>({});
  const partsRef = useRef(parts); partsRef.current = parts;
  /** of which texts `parts` are: what is built or debugged waits until they are of those there are */
  const partsOf = useRef<unknown>(null), keyRef = useRef(key); keyRef.current = key;
  useEffect(() => {
    if (!loaded || !key) return;
    let gone = false;
    void (async () => {
      const vfs: Vfs = { ...quiet, ...bins, ...imported }, out: Record<string, Part> = {};
      for (const p of key.split('\n')) {
        await later(10);
        if (gone) return;
        if (!(p in quiet)) continue;
        try {
          const c = checkAsm(vfs, p, lang, { args, others: now.current.others });
          out[p] = c.ok && c.asm.prg ? { ok: true, check: c } : { ok: false, problem: firstOf(c), check: c };
        } catch (e) { out[p] = { ok: false, problem: errorText(e), check: null }; }
      }
      if (!gone) { partsOf.current = quiet; setParts(out); }
    })();
    return () => { gone = true; };
  }, [key, quiet, bins, imported, lang, args, loaded]);

  const spans = (c: AsmCheck) => c.ranges.map(r => [r.start, r.end] as const), sids = (c: AsmCheck) => programSids(c.asm);
  const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
  /** a file's bytes; `built`: the programs as the project's assembler made them */
  const reader = (built?: Record<string, Uint8Array>) => (path: string): PartBytes => {
    const c = now.current.check, part = partsRef.current[path], mine = path === '' ? c : part?.ok ? part.check : null;
    if (built?.[path]) {
      const exact = !!mine?.asm.prg && same(mine.asm.prg, built[path]);
      return { bytes: built[path], prg: true, entry: exact ? mine!.entry : null, ...(mine ? { sids: sids(mine) } : {}), ...(exact ? { spans: spans(mine!) } : {}) };
    }
    if (path === '') {
      if (!now.current.main) return { problem: 'there is no main source' };
      if (!c) return null;
      return c.ok && c.asm.prg ? { bytes: c.asm.prg, prg: true, entry: c.entry, spans: spans(c), sids: sids(c) } : { problem: firstOf(c) };
    }
    if (path.startsWith('>')) {
      if (!c) return null;
      if (!c.ok) return { problem: `the program that writes it: ${firstOf(c)}` };
      const f = c.asm.files?.find(x => x.name === path.slice(1));
      return !f ? { problem: 'the sources write no such file' } : f.type === 'd64' || !f.bytes ? { problem: 'it has no bytes that can be taken' } : { bytes: f.bytes, prg: f.type === 'prg' };
    }
    if (!entryOf.has(path) && !(path in quiet)) return { problem: 'it is not in the project\'s folder' };
    if (ASM_SOURCE.test(path) && !/\.asm$/i.test(path)) return { problem: 'the assembler builds a .asm file here: rename it' };
    if (ASM_SOURCE.test(path)) return !part ? null : part.ok ? { bytes: part.check.asm.prg!, prg: true, entry: part.check.entry, spans: spans(part.check), sids: sids(part.check) } : { problem: part.problem };
    const r = rawRef.current[path];
    return !r ? null : r.bytes ? { bytes: r.bytes } : { problem: r.problem ?? 'it could not be read' };
  };
  return {
    entryOf, raw, parts, reader,
    /** the sources as they are assembled now */
    now: partsRef,
    /** (for one that waits) they are of the texts there are */
    fresh: (): boolean => !keyRef.current || partsOf.current === now.current.quiet,
    good: (): AsmCheck[] => Object.values(partsRef.current).flatMap(p => (p.ok ? [p.check] : [])),
  };
}

/** whether a source imports a file, itself or through others */
export function importsFile(texts: Record<string, string>, from: string, file: string, seen = new Set<string>()): boolean {
  if (seen.has(from) || !(from in texts)) return false;
  seen.add(from);
  for (const m of texts[from].matchAll(/^\s*(?:#import(?:once)?|\.import\s+source|\.include)\s+"([^"]+)"/gm)) {
    const parts: string[] = [];
    for (const s of `${folderOf(from)}${m[1].replace(/\\/g, '/')}`.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
    const near = parts.join('/'), plain = m[1].replace(/\\/g, '/').replace(/^\.\//, '');
    if (near === file || plain === file || importsFile(texts, near in texts ? near : plain, file, seen)) return true;
  }
  return false;
}

/** files from elsewhere copied into the folder, beside those of their names: their paths there */
export async function takeFiles(o: { dir: string; files: readonly AsmEntry[]; relist: () => Promise<void>; toast: (text: string, kind?: 'err') => void }, list: readonly { name: string; bytes: Uint8Array }[]): Promise<string[]> {
  const taken = new Set(o.files.map(f => f.path.toLowerCase())), out: string[] = [];
  for (const f of list) {
    const m = /^(.*?)(\.[^.]*)?$/.exec(f.name.replace(/[<>:"|?*\\/]/g, '_'))!;
    let path = `${m[1]}${m[2] ?? ''}`;
    for (let i = 2; taken.has(path.toLowerCase()); i++) path = `${m[1]}-${i}${m[2] ?? ''}`;
    taken.add(path.toLowerCase());
    try { await kr!.assemblerWrite({ dir: o.dir, path, bytes: f.bytes }); out.push(path); } catch (e) { o.toast(`${f.name} was not copied into the project: ${errorText(e)}`, 'err'); }
  }
  if (out.length) await o.relist();
  return out;
}
