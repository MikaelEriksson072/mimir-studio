/* Spindle in the Assembler tab (spec 10.7): the loads of the project worked out as its sources are typed (their bytes,
 * what is wrong with them, the disks they make: lib/spindle.ts has them for the tab Spindle), the file with the macros
 * kept as they are, and the disks built with the project's assembler. */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ASM_SOURCE, checkAsm, newSpindle, spindleCheck, spindleDemo, spindleInclude, spindleOutput, spindlePaths, spindlePlan, spindleSourceNotes, SPINDLE_FILE_MARK, SPINDLE_PROGRAM,
  type AsmCheck, type AsmProjectInfo, type ScriptLang, type SpindleBytes, type SpindleIncludeSide, type SpindlePlan, type SpindleProject, type Vfs,
} from '@mimir/core';
import type { AsmChangeRequest, AsmEntry } from '../../shared/ipc';
import { makeSpindle, spindleGone, stopTimes, useSpindle, type SpindleChoice, type SpindleShown, type SpindleOutput, type SpindleSideWork, type SpindleThen } from '../lib/spindle';
import { errorText } from '../lib/util';
import { useAsmLink } from '../store/asmlink';

const kr = window.kr;
type Toast = (text: string, kind?: 'ok' | 'warn' | 'err' | 'info') => void;
/** the largest file read for a load */
const READ_MOST = 16 * 1024 * 1024;

export interface SpindleWorkIn {
  dir: string; name: string;
  spindle: SpindleProject | null;
  onInfo: (label: string, change: Partial<AsmProjectInfo>) => void;
  files: readonly AsmEntry[];
  /** the texts as they are typed, and as they stood a moment after the last key (what `check` is of) */
  texts: Record<string, string>; quiet: Record<string, string>; bins: Record<string, Uint8Array>; imported: Record<string, string | Uint8Array>;
  loaded: boolean; main: string | null; lang: ScriptLang; args: readonly string[]; check: AsmCheck | null;
  debugging: boolean; stopDebug: () => void;
  textNow: (path: string) => string | undefined; putText: (path: string, text: string) => void;
  change: (req: AsmChangeRequest, done?: string) => Promise<boolean>;
  relist: () => Promise<void>;
  /** the line that imports the file at the top of a source (missing: the main one) */
  importInto: (file: string, into?: string) => void;
  doBuild: () => Promise<{ prgPath: string; vsPath: string | null; prg: Uint8Array; main: string } | null>;
  /** another source built by itself: its program, or null (said why) */
  buildPart: (path: string) => Promise<Uint8Array | null>;
  /** the disk of the first side started, as it was built */
  start: (then: SpindleThen, disk: SpindleBuilt) => Promise<void>;
  putIn: (image: Uint8Array, name: string) => void;
  toast: Toast;
  /** the build that went well so far did not come to a disk: said, and kept with the build */
  failed: (text: string) => void;
}
/** what the debugger is given: the first side's disk, where it starts the program, and the program and its parts (`check`:
 *  as one; `all`: each) */
export interface SpindleDebug { disk: Uint8Array; entry: number; check: AsmCheck; all: AsmCheck[] }
export interface SpindleBuilt { full: string; path: string; bytes: Uint8Array; name: string; vsPath: string | null }

type Part = { ok: true; check: AsmCheck } | { ok: false; problem: string; /** where it goes, though it does not assemble */ at: number | null };
type Raw = { mtime: number; bytes: Uint8Array | null; problem: string | null };

const stemOf = (p: string): string => p.replace(/^.*\//, '').replace(/\.[^.]*$/, '') || 'program';
const folderOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
const later = (ms: number) => new Promise<void>(ok => setTimeout(ok, ms));
const firstOf = (c: AsmCheck): string => { const p = c.problems[0]; return `it does not assemble${p ? ` (${p.file}${p.line ? ` line ${p.line}` : ''}: ${p.msg})` : ''}`; };

export function useSpindleWork(o: SpindleWorkIn) {
  const now = useRef(o); now.current = o;
  const { spindle, quiet, bins, imported, lang, args, check, loaded } = o;
  const entryOf = useMemo(() => new Map(o.files.map(f => [f.path, f])), [o.files]);
  const paths = useMemo(() => (spindle ? spindlePaths(spindle) : []), [spindle]);

  // the files of the folder the loads take, read again when they have changed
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
  const partPaths = useMemo(() => paths.filter(p => ASM_SOURCE.test(p)), [paths]);
  const partKey = partPaths.join('\n');
  const [parts, setParts] = useState<Record<string, Part>>({});
  const partsRef = useRef(parts); partsRef.current = parts;
  /** of which texts `parts` are: what is built or debugged waits until they are of those there are */
  const partsOf = useRef<unknown>(null);
  useEffect(() => {
    if (!loaded || !partKey) return;
    let gone = false;
    void (async () => {
      const vfs: Vfs = { ...quiet, ...bins, ...imported }, out: Record<string, Part> = {};
      for (const p of partKey.split('\n')) {
        await later(10);
        if (gone) return;
        if (!(p in quiet)) continue;
        try {
          const c = checkAsm(vfs, p, lang, { args });
          out[p] = c.ok && c.asm.prg ? { ok: true, check: c } : { ok: false, problem: firstOf(c), at: c.asm.prg && c.asm.prg.length > 2 ? c.asm.prg[0] | (c.asm.prg[1] << 8) : null };
        } catch (e) { out[p] = { ok: false, problem: errorText(e), at: null }; }
      }
      if (!gone) { partsOf.current = quiet; setParts(out); }
    })();
    return () => { gone = true; };
  }, [partKey, quiet, bins, imported, lang, args, loaded]);

  /** a file's bytes; `built`: the programs as the project's assembler made them */
  const reader = (built?: Record<string, Uint8Array>) => (path: string): SpindleBytes => {
    const c = now.current.check, part = partsRef.current[path];
    if (built?.[path]) return { bytes: built[path], prg: true, entry: path === SPINDLE_PROGRAM ? c?.entry ?? null : part?.ok ? part.check.entry : null };
    if (path === SPINDLE_PROGRAM) {
      if (!now.current.main) return { problem: 'there is no main source' };
      if (!c) return null;
      return c.ok && c.asm.prg ? { bytes: c.asm.prg, prg: true, entry: c.entry } : { problem: firstOf(c) };
    }
    const name = spindleOutput(path);
    if (name != null) {
      if (!c) return null;
      if (!c.ok) return { problem: `the program that writes it: ${firstOf(c)}` };
      const f = c.asm.files?.find(x => x.name === name);
      return !f ? { problem: 'the sources write no such file' } : f.type === 'd64' || !f.bytes ? { problem: 'it has no bytes a load can take' } : { bytes: f.bytes, prg: f.type === 'prg' };
    }
    if (!entryOf.has(path) && !(path in quiet)) return { problem: 'it is not in the project\'s folder' };
    if (ASM_SOURCE.test(path) && !/\.asm$/i.test(path)) return { problem: 'the assembler builds a .asm file here: rename it' };
    if (ASM_SOURCE.test(path)) { const p = partsRef.current[path]; return !p ? null : p.ok ? { bytes: p.check.asm.prg!, prg: true, entry: p.check.entry } : { problem: p.problem }; }
    const r = rawRef.current[path];
    return !r ? null : r.bytes ? { bytes: r.bytes } : { problem: r.problem ?? 'it could not be read' };
  };
  const readerRef = useRef(reader); readerRef.current = reader;
  const plans = useMemo<SpindlePlan[]>(() => (spindle && loaded ? spindle.sides.map((_, i) => spindlePlan(spindle, i, reader())) : []), [spindle, loaded, check, parts, raw, entryOf, o.main]); // eslint-disable-line react-hooks/exhaustive-deps
  const plansRef = useRef(plans); plansRef.current = plans;
  const dosOf = (side: number) => (now.current.spindle?.sides[side]?.dos ?? []).flatMap(path => { const g = readerRef.current()(path); return g && 'bytes' in g ? [{ path, bytes: g.bytes }] : []; });

  // the disks of them, made in the worker
  const round = useRef(0);
  useEffect(() => {
    const n = ++round.current, old = useSpindle.getState().sides;
    const sides: SpindleSideWork[] = plans.map((plan, i) => ({ plan, made: null, old: plan.disk ? old[i]?.made ?? old[i]?.old ?? null : null }));
    const todo = plans.flatMap((p, i) => (p.disk && !p.waits ? [i] : []));
    useSpindle.setState({ sides, making: !!todo.length });
    void (async () => {
      await later(60);
      for (const i of todo) {
        if (n !== round.current) return;
        let made: SpindleShown | null = null;
        try { made = { ...await makeSpindle(plans[i].disk!, dosOf(i)), of: plans[i].disk!.of }; } catch (e) { if (n === round.current) now.current.toast(`Spindle's disk was not made: ${errorText(e)}`, 'err'); }
        if (n !== round.current) return;
        useSpindle.setState(s => ({
          sides: s.sides.map((x, k) => {
            if (k !== i) return x;
            // (the same disk as before is the same picture: its loads' times are still right)
            const was = x.old?.image, same = !!was && !!made?.image && was.length === made.image.length && was.every((b, n) => b === made!.image![n]);
            return { ...x, made: same ? { ...made!, image: was } : made, old: null };
          }),
        }));
        const t = useSpindle.getState().times;
        if (t?.going && !useSpindle.getState().sides.some(x => (x.made ?? x.old)?.image === t.of)) stopTimes();
      }
      if (n === round.current) useSpindle.setState({ making: false });
    })();
  }, [plans]); // eslint-disable-line react-hooks/exhaustive-deps

  // the file with the macros and the loads' names (an address that is not known now is as it was: the sources that use it
  // assemble while the one it is of is being typed in)
  const lastAt = useRef(new Map<string, number>());
  const include = useMemo(() => {
    if (!spindle || !plans.length) return null;
    const sides: SpindleIncludeSide[] = plans.map((p, k) => p.loads.map((l, i) => {
      const f = l.files[0], key = f ? `${k}:${f.file.path}:${f.file.skip ?? ''}` : '';
      // (a part that does not assemble says where it goes all the same: two that jump to each other wait for these names)
      const part = f ? partsRef.current[f.file.path] : undefined, at = f?.at ?? (part && !part.ok ? part.at : null);
      if (at != null) lastAt.current.set(key, at);
      return { name: l.name || `Load ${i + 1}`, label: l.label, at: !f || f.file.path === SPINDLE_PROGRAM ? null : at ?? lastAt.current.get(key) ?? null };
    }));
    return { text: spindleInclude(spindle, sides, lang), waits: plans.some(p => p.waits) };
  }, [plans, spindle, lang]);
  const includeRef = useRef(include); includeRef.current = include;
  /** the file is as the loads say (a file kept with CR and LF is the same) */
  const sameFile = (): boolean => { const p = now.current, i = includeRef.current; return !p.spindle || !i || i.waits || p.textNow(p.spindle.file)?.replace(/\r\n/g, '\n') === i.text; };
  const writing = useRef(false);
  useEffect(() => {
    const p = now.current;
    if (!include || include.waits || !spindle || o.debugging || writing.current || sameFile()) return;
    if (entryOf.has(spindle.file) || spindle.file in quiet) { p.putText(spindle.file, include.text); return; }
    writing.current = true;
    void p.change({ dir: p.dir, op: 'file', path: spindle.file, text: include.text }).finally(() => { writing.current = false; });
  }, [include, o.debugging, entryOf, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- what the tab Spindle shows beside them ---- */
  const source = useMemo(() => (spindle ? spindleSourceNotes(Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p) && p !== spindle.file).map(([path, text]) => ({ path, text })), lang) : []), [quiet, lang, !!spindle, spindle?.file]); // eslint-disable-line react-hooks/exhaustive-deps
  const imports = !!spindle && !!o.main && importsFile(quiet, o.main, spindle.file);
  useEffect(() => {
    const files: SpindleChoice[] = o.files.filter(f => !f.dir).map(f => ({ path: f.path, size: f.size, source: ASM_SOURCE.test(f.path) }));
    useSpindle.setState({ files, main: o.main, imported: imports, source, debugging: o.debugging });
  }, [o.files, o.main, imports, source, o.debugging]);
  const outputs = check?.ok ? check.asm.files : undefined;
  useEffect(() => {
    useSpindle.setState({ outputs: (outputs ?? []).filter(f => f.bytes && f.type !== 'd64').map((f): SpindleOutput => ({ name: f.name, type: f.type, size: f.bytes!.length, at: f.type === 'prg' ? f.bytes![0] | (f.bytes![1] << 8) : null })) });
  }, [outputs]);

  /* ---- the disks built ---- */
  const partKeyRef = useRef(partKey); partKeyRef.current = partKey;
  /** the loads worked out when everything they take has been read and assembled as it is now, and the file with their
   *  addresses written: what the assembler reads next is all of the same loads (twice in a row: what one of them changes
   *  the others are worked out from again) */
  const settled = async (): Promise<boolean> => {
    for (let i = 0, good = 0; i < 300; i++) {
      const n = now.current;
      const all = n.loaded && n.texts === n.quiet && !!plansRef.current.length && !plansRef.current.some(p => p.waits) && (!partKeyRef.current || partsOf.current === n.quiet) && (n.debugging || sameFile());
      good = all ? good + 1 : 0;
      if (good === 2) return true;
      await later(40);
    }
    return false;
  };
  const wrong = (plan: SpindlePlan, side: number): string | null => {
    const e = plan.notes.find(x => x.level === 'err');
    return e ? `${now.current.spindle!.sides.length > 1 ? `side ${side + 1}, ` : ''}${e.load != null ? `load ${e.load + 1} (${plan.loads[e.load]?.name}): ` : ''}${e.text}` : plan.disk ? null : 'it has no loads';
  };
  /** what stops a disk from being made, said: with the build when there was one */
  const no = (text: string, built: boolean): null => { if (built) now.current.failed(text); now.current.toast(text, 'err'); return null; };
  /** a side's disk; what is wrong is said, and null given */
  const imageOf = async (side: number, built?: Record<string, Uint8Array>): Promise<{ image: Uint8Array; entry: number } | null> => {
    const n = now.current, plan = spindlePlan(n.spindle!, side, readerRef.current(built)), bad = wrong(plan, side);
    if (bad) return no(`The Spindle disk is not made: ${bad}`, !!built);
    const made = await makeSpindle(plan.disk!, dosOf(side));
    if (made.dosProblem) n.toast(`Not on the disk, of the files for DOS: ${made.dosProblem}`, 'warn');
    if (!made.image) return no(`The Spindle disk is not made: its loads are ${made.over} block${made.over === 1 ? '' : 's'} too many${n.spindle!.sides.length > 1 ? ` on side ${side + 1}` : ''}. ${n.spindle!.tracks === 35 ? '40 tracks (Settings in the tab Spindle) give 85 more; or ' : ''}move loads to another side`, !!built);
    return { image: made.image, entry: plan.entry! };
  };
  const busy = (t: string | null) => useSpindle.setState({ busy: t });
  /** every side built with the project's assembler and written in out\; null: it was not (said why) */
  const buildDisks = async (start = false): Promise<SpindleBuilt | null> => {
    if (!now.current.spindle || useSpindle.getState().busy) return null;
    // (while it is debugged the sources stand still, and so does the file with the loads' addresses)
    if (now.current.debugging && (start || !sameFile())) {
      if (!start) { now.current.toast('Stop debugging first: the loads have changed, and the file with their addresses is written when the Debug is over', 'warn'); return null; }
      now.current.stopDebug();
      for (let i = 0; i < 50 && now.current.debugging; i++) await later(20);
    }
    busy('Building the program…');
    try {
      if (!await settled()) { now.current.toast('The Spindle disk is not made: a file of its loads is still being read', 'err'); return null; }
      const b = await now.current.doBuild();
      if (!b) return null;
      const built: Record<string, Uint8Array> = {};
      if (/\.prg$/i.test(b.prgPath)) built[SPINDLE_PROGRAM] = b.prg;
      else return no('The Spindle disk is not made: the main source builds a disk or a cartridge of its own, and the first load takes a program', true);
      for (const p of spindlePaths(now.current.spindle).filter(x => ASM_SOURCE.test(x))) {
        busy(`Building ${p}…`);
        const prg = await now.current.buildPart(p);
        if (!prg) return null;
        built[p] = prg;
      }
      busy('Making the disk…');
      if (!await settled()) return no('The Spindle disk is not made: a file of its loads is still being read', true);
      const n = now.current, sides = n.spindle!.sides.length, made: { side: number; path: string }[] = [];
      let first: SpindleBuilt | null = null;
      for (let i = 0; i < sides; i++) {
        const bytes = (await imageOf(i, built))?.image;
        if (!bytes) return null;
        const path = `${folderOf(b.main)}out/${stemOf(b.main)}-spindle${sides > 1 ? `-side${i + 1}` : ''}.d64`;
        try { await kr!.assemblerWrite({ dir: n.dir, path, bytes }); } catch (e) { return no(`${path} was not written: ${errorText(e)}`, true); }
        made.push({ side: i, path });
        first ??= { full: `${n.dir.replace(/[\\/]+$/, '')}\\${path.replace(/\//g, '\\')}`, path, bytes, name: path.replace(/^.*\//, ''), vsPath: b.vsPath };
      }
      await n.relist();
      useSpindle.setState({ built: made });
      return first;
    } catch (e) { return no(`The Spindle disk is not made: ${errorText(e)}`, true); } finally { busy(null); }
  };

  const acts = {
    build: async (then: SpindleThen) => {
      const disk = then === 'debug' ? null : await buildDisks(then !== 'none');
      if (!disk && then !== 'debug') return;
      if (then === 'none') { const all = useSpindle.getState().built; now.current.toast(`Made ${all.map(x => x.path).join(' and ')}`, 'ok'); return; }
      await now.current.start(then, disk!);
    },
    begin: async (how: 'mine' | 'demo') => {
      const n = now.current;
      if (n.debugging) { n.toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
      const has = (p: string) => n.files.some(f => f.path.toLowerCase() === p.toLowerCase());
      // (a file of the name that is somebody else's is left alone)
      const at = how === 'mine' && n.main ? folderOf(n.main) : '';
      let file = `${at}spindle.asm`;
      for (let i = 2; has(file) && !(n.textNow(file) ?? '').includes(SPINDLE_FILE_MARK); i++) file = `${at}spindle${i}.asm`;
      if (how === 'demo') {
        const d = spindleDemo(n.name, file, n.lang), taken = d.files.find(f => has(f.path));
        if (taken) { n.toast(`The example is not made: the folder has a ${taken.path} already`, 'warn'); return; }
        const inc = spindleInclude(d.spindle, [[{ name: 'Program', label: 0, at: null }, { name: 'Part 2', label: 1, at: 0x3000 }]], n.lang);
        if (n.textNow(file) == null) { if (!await n.change({ dir: n.dir, op: 'file', path: file, text: inc })) return; } else n.putText(file, inc);
        for (const f of d.files) if (!await n.change({ dir: n.dir, op: 'file', path: f.path, text: f.text })) return;
        useAsmLink.getState().request('line', { at: d.files[0].path, line: 1 });
        now.current.onInfo('An example with Spindle', { main: d.files[0].path, spindle: d.spindle });
        n.toast(`${d.files.map(f => f.path).join(' and ')} are the example, and ${d.files[0].path} the main file now: Run makes the disk and starts it`, 'ok');
        return;
      }
      if (!n.main) { n.toast('There is no main source yet: + in the file list makes one, or start with the example', 'warn'); return; }
      const p = newSpindle(n.name, file), inc = spindleInclude(p, [[{ name: 'Program', label: 0, at: null }]], n.lang);
      if (n.textNow(file) == null) { if (!await n.change({ dir: n.dir, op: 'file', path: file, text: inc })) return; } else n.putText(file, inc);
      // (the main file said: a part with a start of its own could be taken for it)
      now.current.onInfo('Use Spindle', { main: n.main, spindle: p });
      now.current.importInto(file);
    },
    takeIn: async (list: readonly { name: string; bytes: Uint8Array }[]) => {
      const n = now.current, taken = new Set(n.files.map(f => f.path.toLowerCase())), out: string[] = [];
      for (const f of list) {
        const m = /^(.*?)(\.[^.]*)?$/.exec(f.name.replace(/[<>:"|?*\\/]/g, '_'))!;
        let path = `${m[1]}${m[2] ?? ''}`;
        for (let i = 2; taken.has(path.toLowerCase()); i++) path = `${m[1]}-${i}${m[2] ?? ''}`;
        taken.add(path.toLowerCase());
        try { await kr!.assemblerWrite({ dir: n.dir, path, bytes: f.bytes }); out.push(path); } catch (e) { n.toast(`${f.name} was not copied into the project: ${errorText(e)}`, 'err'); }
      }
      if (out.length) await n.relist();
      return out;
    },
    text: (path: string) => now.current.textNow(path) ?? null,
    importMacros: () => { const n = now.current; if (n.debugging) n.toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); else if (n.spindle) n.importInto(n.spindle.file); },
    putIn: (side: number) => { const x = useSpindle.getState().sides[side]?.made?.image; if (x) now.current.putIn(x, `side ${side + 1}`); },
    save: async (side: number) => {
      if (!await buildDisks()) return;
      const n = now.current, at = useSpindle.getState().built.find(x => x.side === side);
      if (!at) return;
      try {
        const r = await kr!.assemblerRead({ dir: n.dir, path: at.path, as: 'bytes' });
        const s = await kr!.saveFile({ name: at.path.replace(/^.*\//, ''), bytes: r.bytes!, title: 'Save the Spindle disk' });
        if (s) n.toast(`Saved ${s.path}`, 'ok');
      } catch (e) { n.toast(`The disk was not saved: ${errorText(e)}`, 'err'); }
    },
  };
  const actsRef = useRef(acts); actsRef.current = acts;
  useEffect(() => {
    const a = () => actsRef.current;
    useSpindle.setState({ acts: { build: t => a().build(t), begin: h => a().begin(h), takeIn: f => a().takeIn(f), text: p => a().text(p), importMacros: () => a().importMacros(), putIn: s => a().putIn(s), save: s => a().save(s) } });
    return spindleGone;
  }, []);

  return {
    buildDisks,
    /** for the debugger: the first side's disk as Mimir assembles it, and the program and its parts as one */
    forDebug: async (): Promise<SpindleDebug | null> => {
      if (!await settled()) { now.current.toast('A file of Spindle\'s loads is still being read', 'warn'); return null; }
      const c = now.current.check;
      if (!c?.ok) { now.current.toast(`The program does not assemble in Mimir${c ? `: ${firstOf(c)}` : ''}`, 'warn'); return null; }
      const made = await imageOf(0);
      if (!made) return null;
      // (a part that is loaded elsewhere than it was assembled to is not where its lines say)
      const own = now.current.spindle!.sides.flatMap(s => s.loads.flatMap(l => l.files)).filter(f => ASM_SOURCE.test(f.path)).flatMap(f => { const p = partsRef.current[f.path]; return p?.ok && (f.at == null || f.at === (p.check.asm.prg![0] | (p.check.asm.prg![1] << 8))) ? [p.check] : []; });
      const parts = [...new Set(own)];
      return { disk: made.image, entry: made.entry, check: spindleCheck(c, parts), all: [c, ...parts] };
    },
    /** the parts as they are assembled now, for the lines the main program does not have */
    parts: (): AsmCheck[] => Object.values(partsRef.current).flatMap(p => (p.ok ? [p.check] : [])),
  };
}

/** whether a source imports a file, itself or through others */
function importsFile(texts: Record<string, string>, from: string, file: string, seen = new Set<string>()): boolean {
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
