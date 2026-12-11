/* =====================================================================
 * User scripts in JavaScript (spec 10.3, UserScript.code 'js'): the same job as a script in assembler (work on the
 * program's bytes, with what it changes written into the program as its patches), written in a language that has loops,
 * arrays and strings, and that borrows the program's own 6510 routines when it needs them.
 *
 * The script is the body of a function, run once. It has one memory, `mem`: 64 KB with the program's files at their
 * load addresses, as LOAD leaves them, and the script's scratchpads at their addresses (a scratchpad is a stretch of
 * `mem`, so the program's code sees it). What the script gets, and nothing else:
 *
 *   mem                      Uint8Array(65536): read and write it; what changes in the program's bytes is the result
 *   addr("name")             the address of a name: a label or variable of the program, a hardware name, a scratchpad
 *                            (pad1, pad1_end, pad1_load); a number is given back as it is
 *   pad("pad1")              a scratchpad's bytes: a Uint8Array that is a view of mem
 *   word(a), setWord(a, v)   a 16-bit value, low byte first
 *   cpu.call(where, regs)    run the program's 6510 code at an address or a name until it returns (RTS, or a BRK), with
 *                            { a, x, y, c } as its registers and carry; gives { a, x, y, p, c, z, n, brk } as it left
 *                            them. It throws when the code jams or does not return (cpu.limit instructions, 50 million)
 *   print(...)               a line of output (Last run)
 *   hex(v, digits)           "$1a2b"
 *   mark(start, end, "type"), name(a, "name"), note(a, "text"), junk(start, end)
 *                            what script-actions.ts's directives do, done when the run ends
 *   files                    the program's files in memory: [{ start, end }], end the address after the last byte
 *   loader, loaders          the loader of the mounted disk or tape, as its loader tab shows it (script-loader.ts): or null;
 *                            loader.files, loader.groups, loader.script, loader.find(name), loader.load(name)
 *   build                    building and running (script-build.ts): build.last, build.verify(), build.run({ debugger }),
 *                            build.start(prg) for a file of the script's own in the emulator
 *   exporter                 the export (script-export.ts): exporter.files, exporter.read(name), exporter.add(name, content),
 *                            exporter.edit(name, text => …), exporter.remove(name), exporter.write() to have it written
 *   brokkr                   Brokkr, Mimir's cruncher (script-brokkr.ts): brokkr.pack(prg) for a file that unpacks itself,
 *                            brokkr.crunch(bytes) and brokkr.decrunch(stream), brokkr.mem(bytes, start), brokkr.decruncher()
 *   sindri                   Sindri, Mimir's C64 and unpacker (script-sindri.ts): sindri.unpack(prg), sindri.c64() for a
 *                            whole C64 to run code in, sindri.disassemble(at), sindri.basic(at), sindri.prg(start, end)
 *   sid                      SID music (script-sid.ts): sid.tunes (the program's music), a tune's sid() file and run(),
 *                            sid.parse(file), sid.make(bytes, { load, init, play }), sid.run({ init, play }), sid.play(tune)
 *   library                  the library of SIDs, sprites, charsets and bitmaps (script-library.ts): library.items,
 *                            library.find(name), an item's bytes and put(at), library.add(kind, bytes, { name })
 *   blocks                   the program's blocks (script-blocks.ts): blocks.all, blocks.at(a), blocks.mark(start, end,
 *                            type, opts), blocks.struct(name, fields) for records of fields, blocks.define(name, what)
 *                            for a custom type, a block's bytes, records, format(), setLabel(), setComment(), split()
 *   snapshot                 the VICE snapshot the project was opened from (script-snapshot.ts), or null: snapshot.cpu,
 *                            port, ram, cia1, cia2, sid, vic and drive as they were saved, read and set, and
 *                            snapshot.write() to have the project keep it as changed
 *   scripts                  the scripts (script-scripts.ts): scripts.all, the library's and the templates;
 *                            scripts.call(name, settings) runs another JavaScript script's code here and gives what it
 *                            returns; scripts.add, scripts.edit and scripts.run are done when the run has ended
 *   disks                    disk images made and changed (script-disks.ts): disks.create("d64" or "d81", { name, id }),
 *                            disks.open(bytes), disks.mounted; a disk's files, add(name, bytes), remove, rename,
 *                            sector(t, s), validate(), save(fileName) and mount()
 *   tapes                    tape images made and changed (script-tapes.ts): tapes.create("tap" or "t64", { name }),
 *                            tapes.open(bytes), tapes.mounted; a tape's files, add(name, bytes, { load }), remove,
 *                            rename, toT64(), toTap(), save(fileName) and insert(); a TAP's pulses, pause(), cut()
 *   cartridges               cartridge images made and changed (script-cartridges.ts): cartridges.create(structure,
 *                            { name, size, data }) with the standard structures (cartridges.layouts) as templates,
 *                            cartridges.fromProgram(bytes), cartridges.open(bytes), cartridges.project; a cartridge's
 *                            chips, add(bank, load, bytes), read, write, peek and poke by bank, setStart(), save() and run()
 *   assembler                the Assembler (script-assembler.ts): an Assembler project's sources read and changed (files,
 *                            read, write, insert, replaceLines, remove, rename, setMain), the program they make checked
 *                            (check(): problems, names, lines and addresses, cycles, export, release), a source of the
 *                            script's own assembled (assemble(text)), patch(), names and refs, blockText, build() and run()
 *   debug                    a debugger (script-debug.ts): debug.start(address or a check) gives a session that steps code in
 *                            the script's memory (step, over, out, loop, run, runTo, breakAt, watch, stopOnAccess, trace,
 *                            profile, coverage); debug.c64() one in a whole C64 of the script's own (script-debug-c64.ts:
 *                            raster, picture, keys, disk and tape, steps back); debug.live the app's debugger as it stands, and what
 *                            it is asked to do (script-debug-live.ts); debug.breakpoints, setBreakpoints, addAccessStop,
 *                            addWatch and open() are the app's own debugger's, the re-assembler's or the Assembler's
 *   save(name, bytes, load)  a file the run made, listed under Last run (To the project…, Save…); load: where it
 *                            loads, left out for a file without a load address
 *   disk                     the mounted disk, or null: { name, id, tracks, files: [{ name, type, blocks, track,
 *                            sector }], sector(track, sector) → its 256 bytes, read(file or name) → the file's bytes }
 *   screen                   the script's C64 screen (script-screen.ts): screen.print(...), write, chrout, at, clear,
 *                            color, border, background, poke, show, charset; 40×25, larger in extended mode. What the
 *                            program's own code prints through CHROUT and the other printing routines of the KERNAL
 *                            and BASIC (where the program has no bytes) goes there too. It is in mem, as on the C64:
 *                            the top left 40×25 at $0400 (mem[0x0400 + 40 * row + col]), their colours at $d800, the
 *                            border at $d020 and the background at $d021 (where no file and no scratchpad is), so that
 *                            what the script or the program's code writes there is on it
 *   pictures                 pictures of the C64's screen, as the camera of the C64 screen takes them (script-pictures.ts):
 *                            pictures.save(pic, "title.png") (or .kla, .ocp, .art, .dd, .bin, .prg, .asm), file(pic,
 *                            format) for the bytes, bitmap(pic) the picture made a C64 bitmap, compare(a, b) what
 *                            differs, crop, read(bytes) a paint program's file and draw(bitmap); a picture is what a
 *                            session's, a snapshot's, debug.live's or a sindri.c64() machine's picture() gives
 *   block                    what a script block of an Assembler project's source gives the script and takes from it
 *                            (script-block.ts): block.inputs and block.input(name) are the values of the inputs the
 *                            script declares (// @in count: word = 256), block.output(name, value) gives an output it
 *                            declares (// @out sine: byte[count]), checked against its type; block.run says whether a
 *                            block runs it
 *   gui                      windows of the script's own in Mimir (script-gui.ts): gui.window("title") with buttons,
 *                            fields, lists, tables, a canvas and the rest in it, each told what is done to it by a
 *                            function; the run goes on until its windows are closed. gui.alert, confirm, prompt,
 *                            choose, form, openFile and saveFile ask and wait for the answer; gui.app is Mimir's own
 *                            window (the tab shown, the address the cursor is at, goto, select)
 *
 * It runs in the scripts' worker, which has no network and no file system to give; the names that would reach out of
 * it (fetch, importScripts, self, …) are not there for the script. An error it throws ends the run and is said with
 * its line. Nothing is checked before it runs but its scratchpads: a syntax error is said by the run.
 *
 * A script in Python (UserScript.code 'py', script-py.ts) is given the same things: what is made here for a run
 * (runCode) is handed to a ScriptEngine, which runs the code: JavaScript's here (the function its code is the body
 * of), Python's there.
 * ===================================================================== */
import { Cpu, type Bus, type Roms } from '@mimir/sindri';
import { SINDRI_BUDGET, sindriApi, sindriMachine } from './script-sindri';
import { debugC64Machine } from './script-debug-c64';
import { isT64 } from '@mimir/sindri';
import { brokkrApi } from './script-brokkr';
import { loaderApi, type ScriptLoaderData } from './script-loader';
import { exportApi, type ScriptExportData, type ScriptExportRequest } from './script-export';
import { buildApi, type ScriptBuildData, type ScriptBuildRequest } from './script-build';
import { blocksApi, type ScriptBlocksData } from './script-blocks';
import { snapshotApi, type ScriptSnapshotData, type ScriptSnapshotRequest } from './script-snapshot';
import { scriptsApi, type ScriptScriptsData, type ScriptScriptsRequest } from './script-scripts';
import { disksApi, type ScriptDiskRequest, type ScriptDisksData } from './script-disks';
import { tapesApi, type ScriptTapeRequest, type ScriptTapesData } from './script-tapes';
import { cartridgesApi, type ScriptCartridgeRequest, type ScriptCartridgesData } from './script-cartridges';
import { ASSEMBLER_PROJECT_CHECK, assemblerApi, scriptCheckOf, type ScriptAssemblerData, type ScriptAssemblerRequest } from './script-assembler';
import { debugApi, type ScriptDebugData, type ScriptDebugRequest } from './script-debug';
import { libraryApi, type ScriptLibraryData, type ScriptLibraryRequest } from './script-library';
import { sidApi, type ScriptSidData, type ScriptSidRequest } from './script-sid';
import { guiApi, type ScriptGuiHost } from './script-gui';
import { picturesApi } from './script-pictures';
import { blockApi, scriptBlockSpec, type ScriptBlockData, type ScriptBlockResult } from './script-block';
import { SCREEN_C64, screenApi, screenMemory, screenRanges, screenRoutine, screenTraps, TextScreen, type ScreenSize } from './script-screen';
import type { Addr, ScriptCode, UserScript } from './types';
import { diskSectors, parseD64, readD64File, sectorOffset, type D64File } from './c64/d64';
import { MARK_NAMES, type ScriptAction } from './script-actions';
import { maskRanges, padStart, runChanges, SCRIPT_P, scriptNames, type ScriptCheck, type ScriptEnv, type ScriptProblem, type ScriptRun } from './script';
import { h2, h4 } from './util/hex';

/** what a JavaScript script may be given besides the program: the mounted disk's image (a D64 or a G64) */
/** a run's scratchpads are told at most this often as it prints (JsExtras.padsLive) */
export const PADS_LIVE_MS = 100;

export interface JsExtras { disk?: Uint8Array | null;
  /** the C64's ROMs, for sindri.unpack (the stand-ins run without them) and sindri.c64 (which needs them) */
  roms?: Roms | null;
  /** the loaders of the mounted disk and tape, with their files (the app reads them: script-loader.ts) */
  loaders?: readonly ScriptLoaderData[] | null;
  /** the export as it is now, for `exporter` (null: it is not given to this run) */
  export?: ScriptExportData | null;
  /** the build as it is now, for `build` (null: it is not given to this run) */
  build?: ScriptBuildData | null;
  /** the program's music and where it plays, for `sid` (null: the run has no tunes, and plays none) */
  sid?: ScriptSidData | null;
  /** the library as it is now, for `library` (null: it is not given to this run) */
  library?: ScriptLibraryData | null;
  /** the program's blocks as they are now, for `blocks` (null: the run has none to read; it can still mark) */
  blocks?: ScriptBlocksData | null;
  /** the snapshot the project was opened from, for `snapshot` (null: there is none, or the run is not given it) */
  snapshot?: ScriptSnapshotData | null;
  /** the project's scripts and the library's, for `scripts` (null: the run is not given them) */
  scripts?: ScriptScriptsData | null;
  /** the mounted disk for `disks.mounted`, when it is not `disk` (a D81 mounted for scripts); missing: `disk` */
  disks?: ScriptDisksData | null;
  /** the tape in the datasette, for `tapes.mounted` (null: none) */
  tapes?: ScriptTapesData | null;
  /** the project's cartridge, for `cartridges.project` (null: none) */
  cartridges?: ScriptCartridgesData | null;
  /** the Assembler project, for `assembler` (null: the project is not one, or the run is not given it) */
  assembler?: ScriptAssemblerData | null;
  /** the app's debugger, the re-assembler's or the Assembler's (its breakpoints, how it stands, the program for
   *  debug.c64), for `debug` (null: the run is not given it) */
  debug?: ScriptDebugData | null;
  /** the size of the script's C64 screen (40×25 when not said) */
  screen?: Partial<ScreenSize> | null;
  /** the one that shows the run's windows, for `gui` (null: the run has none, and gui.available is false) */
  gui?: ScriptGuiHost | null;
  /** the script block of an Assembler project's source that runs the script (script-block.ts), for `block`: its
   *  inputs' values (null: no block runs it, and `block` has the values the script's declarations give) */
  block?: ScriptBlockData | null;
  /** told what the scratchpads hold while the run goes on, each one that has changed since it was last told (first:
   *  since the run started it): before the run waits for its windows, and now and then as it prints. Left out: nobody
   *  is told before the run has ended */
  padsLive?: ((pads: ScriptPadsNow) => void) | null }
/** scratchpads as a run has them now, by name */
export type ScriptPadsNow = { name: string; bytes: Uint8Array }[];

/** the instructions one cpu.call may take, and all of a run's together */
export const JS_CALL_LIMIT = 50_000_000;
export const JS_RUN_LIMIT = 400_000_000;

/** names of the worker (and of a window) a script is not to reach: they are undefined in its code */
const HIDDEN = ['self', 'globalThis', 'window', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'postMessage', 'indexedDB', 'caches', 'navigator',
  'Worker', 'SharedWorker', 'BroadcastChannel', 'setTimeout', 'setInterval', 'queueMicrotask', 'require', 'process', 'Function'];

const NOTHING = new Uint8Array(0x10000), NO_LINES = new Int32Array(0x10000);

/** What runs the code of a script written in a language that is given the things above: JavaScript's (below), and
 *  Python's (script-py.ts). */
export interface ScriptEngine {
  code: ScriptCode;
  /** the languages whose scripts scripts.call runs in a run of this one */
  calls: readonly ScriptCode[];
  /** Run a script's code with what it is given, to its end. Gives the error that ended it, when one did. `show`: a
   *  value as print writes it. `after`: called when the code has ended without an error, while what the code handed
   *  over (its functions) still holds: what is done in the windows it left open is handled there, and an error from
   *  it ends the run as one of the code's own. */
  run(given: Readonly<Record<string, unknown>>, source: string, show: (v: unknown) => string, after: () => void): ScriptRun['error'] | undefined;
  /** Another script's code run in this run (scripts.call): gives what it returns. `js` runs a JavaScript script's
   *  code with what this run is given. */
  call(name: string, source: string, code: ScriptCode, js: (name: string, source: string) => unknown): unknown;
}

/** A JavaScript or Python script checked: its scratchpads looked at (`padProblems`: script.ts's check of them). Its code is not
 *  read before it runs, so it has no code addresses, labels or uses. */
export function checkJs(problems: ScriptProblem[]): ScriptCheck {
  return {
    ok: !problems.some(p => p.level === 'error'), problems, entry: null, code: [], bytes: 0, place: 'own', prints: [],
    mem: NOTHING, written: NOTHING, lines: NO_LINES, starts: NOTHING, ops: NOTHING, labels: new Map(), uses: [], access: [], actions: [],
  };
}

/** the line of the script an error came from, from its stack (the function's body starts on its third line) */
function errorLine(e: unknown): number | undefined {
  // (an error from a script this one called, scripts.call: the line of the call, the outermost of the scripts' frames)
  const all = [...String((e as { stack?: unknown })?.stack ?? '').matchAll(/<anonymous>:(\d+):\d+/g)];
  const m = (e as { inScript?: boolean })?.inScript ? all[all.length - 1] : all[0];
  const n = m ? +m[1] - 2 : 0;
  return n >= 1 ? n : undefined;
}

/** JavaScript's engine: the script is the body of a function, with what it is given as its arguments. */
export const JS_ENGINE: ScriptEngine = {
  code: 'js', calls: ['js'],
  run(given, source, _show, after) {
    try {
      // the code in a block of its own: a name it declares (const screen = …) is its own, in place of the one it is given,
      // as it was before the name was given (the block's brace is on the first line: the lines keep their numbers)
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const fn = new Function(...Object.keys(given), ...HIDDEN, `"use strict";{${source}\n}`) as (...a: unknown[]) => unknown;
      fn(...Object.values(given));
      after();
      return undefined;
    } catch (e) {
      const line = errorLine(e);
      return { msg: e instanceof Error ? `${e.name}: ${e.message}` : String(e), ...(line ? { line } : {}) };
    }
  },
  call: (name, source, _code, js) => js(name, source),
};

/**
 * Run a JavaScript script to its end: the function its code is the body of, with the things above as its arguments. A
 * run that throws ends with 'error' and what was thrown; what it changed until then is still its result.
 */
export function runJs(env: ScriptEnv, script: Pick<UserScript, 'source' | 'pads' | 'init'>, extras: JsExtras = {}): ScriptRun {
  return runCode(env, script, extras, JS_ENGINE);
}

/** Run a script's code to its end with `engine` (JavaScript's, or Python's), given the things above. */
export function runCode(env: ScriptEnv, script: Pick<UserScript, 'source' | 'pads' | 'init'>, extras: JsExtras, engine: ScriptEngine): ScriptRun {
  const t0 = Date.now();
  const mem = new Uint8Array(0x10000), own = new Uint8Array(0x10000);
  for (const f of env.files) mem.set(f.bytes.subarray(0, Math.max(0, 0x10000 - f.load)), f.load);
  const pads = script.pads.filter(p => p.start >= 0 && p.size >= 1 && p.start + p.size <= 0x10000);
  for (const p of pads) { mem.set(padStart(p), p.start); own.fill(1, p.start, p.start + p.size); }
  for (const z of script.init?.zp ?? []) { mem[z.at & 0xff] = z.value & 0xff; if (z.word) mem[(z.at + 1) & 0xff] = (z.value >> 8) & 0xff; }
  // the C64 screen, in mem at $0400, $d800 and $d020/$d021 (where no file and no scratchpad is), and where the
  // program's code calling CHROUT (and the others) prints on it
  const scr = new TextScreen(extras.screen ?? SCREEN_C64, screenMemory(mem, env.files, pads)), traps = screenTraps(env.files, own);
  const before = mem.slice();
  const names = scriptNames(env, script.pads);
  // the scratchpads told while the run goes on (a window shows them): those that are not as they were last told
  const padsLive = extras.padsLive ?? null, told = padsLive ? pads.map(p => mem.slice(p.start, p.start + p.size)) : [];
  let toldAt = 0;
  const tellPads = (often: boolean) => {
    if (!padsLive || !pads.length) return;
    if (often) { const t = Date.now(); if (t - toldAt < PADS_LIVE_MS) return; toldAt = t; }
    const out: ScriptPadsNow = [];
    pads.forEach((p, i) => {
      const was = told[i];
      for (let k = 0; k < p.size; k++) if (mem[p.start + k] !== was[k]) { told[i] = mem.slice(p.start, p.start + p.size); out.push({ name: p.name, bytes: told[i] }); break; }
    });
    if (out.length) padsLive(out);
  };
  const prints: string[] = [], actions: ScriptAction[] = [];
  const made: NonNullable<ScriptRun['made']> = [];
  let exports: ScriptExportRequest | undefined;
  const builds: ScriptBuildRequest[] = [];
  const sidPlays: ScriptSidRequest[] = [];
  const libraryAdds: ScriptLibraryRequest[] = [];
  let snapshotAsked: ScriptSnapshotRequest | undefined;
  const scriptsAsked: ScriptScriptsRequest[] = [];
  let diskAsked: ScriptDiskRequest | undefined;
  let tapeAsked: ScriptTapeRequest | undefined;
  let cartAsked: ScriptCartridgeRequest | undefined;
  let asmAsked: ScriptAssemblerRequest | undefined;
  let debugAsked: ScriptDebugRequest | undefined;
  let blockGave: ScriptBlockResult | undefined;
  let instructions = 0, cycles = 0;
  let regs = { a: 0, x: 0, y: 0, s: 0xff, p: SCRIPT_P, pc: 0 };

  const addr = (n: unknown): Addr => {
    if (typeof n === 'number') { if (!Number.isInteger(n) || n < 0 || n > 0xffff) throw new RangeError(`${n} is not an address ($0000-$ffff)`); return n; }
    const v = names.get(String(n));
    if (v == null) throw new ReferenceError(`"${String(n)}" is not a name of the program or a scratchpad`);
    return v;
  };
  const pad = (name: unknown): Uint8Array => {
    const p = pads.find(x => x.name === name);
    if (!p) throw new ReferenceError(`"${String(name)}" is not a scratchpad of the script (it has ${pads.length ? pads.map(x => x.name).join(', ') : 'none'})`);
    return mem.subarray(p.start, p.start + p.size);
  };
  const bus: Bus = { read: a => mem[a], write: (a, v) => { mem[a] = v; }, fetch: a => mem[a] };
  const cpu = {
    limit: JS_CALL_LIMIT,
    call(where: unknown, r: { a?: number; x?: number; y?: number; c?: boolean | number; p?: number } = {}) {
      const start = addr(where), c = new Cpu(bus);
      c.a = (r.a ?? 0) & 0xff; c.x = (r.x ?? 0) & 0xff; c.y = (r.y ?? 0) & 0xff;
      c.p = r.p != null ? r.p & 0xff : SCRIPT_P | (r.c ? 1 : 0);
      // called like SYS: the return address $ffff on the stack, so its RTS lands at $0000 with the stack empty
      c.s = 0xfd; mem[0x1ff] = 0xff; mem[0x1fe] = 0xff; c.pc = start;
      const budget = Math.max(1, Math.min(Number(cpu.limit) || JS_CALL_LIMIT, JS_RUN_LIMIT - instructions)), top = instructions + budget;
      let brk = false;
      for (;;) {
        if (instructions >= top) throw new Error(`the code called at $${h4(start)} did not return after ${budget.toLocaleString('en-US')} instructions (it was at $${h4(c.pc)}): does it loop for ever?`);
        // a printing routine of the KERNAL's or BASIC's, where the program has no bytes: done on the screen
        if (traps[c.pc]) {
          screenRoutine(scr, c, a => mem[a]); instructions++;
          if (c.s === 0xff && c.pc === 0) break;
          continue;
        }
        const pc = c.pc;
        cycles += c.step(); instructions++;
        if (c.jammed) throw new Error(`the code called at $${h4(start)} jammed at $${h4(pc)} (a JAM opcode): did it run into data?`);
        if (c.lastOp === 0x00) { brk = true; break; }
        if (c.lastOp === 0x60 && c.s === 0xff && c.pc === 0) break;
      }
      regs = { a: c.a, x: c.x, y: c.y, s: c.s, p: c.p, pc: c.pc };
      return { a: c.a, x: c.x, y: c.y, p: c.p, c: (c.p & 1) !== 0, z: (c.p & 2) !== 0, n: (c.p & 0x80) !== 0, brk };
    },
  };
  const show = (v: unknown): string => (v instanceof Uint8Array ? Array.from(v.subarray(0, 64), b => h2(b)).join(' ') + (v.length > 64 ? ' …' : '') : typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));
  const print = (...a: unknown[]) => { if (prints.length < 2000) prints.push(a.map(show).join(' ')); tellPads(true); };
  const hex = (v: unknown, digits = 4) => `$${(Number(v) >>> 0).toString(16).padStart(Number(digits) || 4, '0')}`;
  const word = (a: unknown) => { const x = addr(a); return mem[x] | (mem[(x + 1) & 0xffff] << 8); };
  const setWord = (a: unknown, v: unknown) => { const x = addr(a), n = Number(v) & 0xffff; mem[x] = n & 0xff; mem[(x + 1) & 0xffff] = n >> 8; };
  const span = (s: unknown, e: unknown): [Addr, Addr] => {
    const start = addr(s), end = typeof e === 'number' && e === 0x10000 ? 0x10000 : addr(e);
    if (end <= start) throw new RangeError(`the end (${hex(end)}) is not after the start (${hex(start)}): the end is the address after the last byte`);
    return [start, end];
  };
  const api = {
    mark(s: unknown, e: unknown, type: unknown) {
      const [start, end] = span(s, e), as = String(type).toLowerCase();
      if (!MARK_NAMES.includes(as)) throw new TypeError(`mark: "${as}" is no type: ${MARK_NAMES.join(', ')}`);
      actions.push({ kind: 'mark', line: 0, start, end, as: as === 'data' ? 'bytes' : as });
    },
    name(a: unknown, n: unknown) {
      if (typeof n !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(n)) throw new TypeError(`name: "${String(n)}" is no label: letters, digits and _, starting with a letter`);
      actions.push({ kind: 'name', line: 0, at: addr(a), name: n });
    },
    note(a: unknown, t: unknown) {
      const text = String(t ?? '').trim();
      if (!text) throw new TypeError('note: the text is empty');
      actions.push({ kind: 'note', line: 0, at: addr(a), text: text.slice(0, 200) });
    },
    junk(s: unknown, e: unknown) { const [start, end] = span(s, e); actions.push({ kind: 'junk', line: 0, start, end }); },
  };
  const disk = (() => {
    if (!extras.disk) return null;
    const image = diskSectors(extras.disk), img = parseD64(extras.disk);
    const fileOf = (f: unknown): D64File => {
      const x = typeof f === 'string' ? img.files.find(y => y.name === f) : img.files.find(y => y === f || (!!f && y.track === (f as D64File).track && y.sector === (f as D64File).sector));
      if (!x) throw new ReferenceError(`disk.read: ${typeof f === 'string' ? `no file "${f}" on the disk` : 'not a file of the disk'}`);
      return x;
    };
    return {
      name: img.name, id: img.id, tracks: img.tracks,
      files: img.files.map(f => ({ name: f.name, type: f.type, blocks: f.blocks, track: f.track, sector: f.sector })),
      sector(t: unknown, s: unknown): Uint8Array {
        const o = sectorOffset(Number(t), Number(s), img.tracks);
        if (!(o >= 0) || o + 256 > image.length) throw new RangeError(`disk.sector: there is no track ${String(t)} sector ${String(s)} on the disk`);
        return image.slice(o, o + 256);
      },
      read: (f: unknown): Uint8Array => readD64File(extras.disk!, fileOf(f)),
    };
  })();

  let error: ScriptRun['error'];
  // (before the run waits for what is done in its windows, the scratchpads are told as they are)
  const guiHost = extras.gui ?? null;
  const windows = guiApi(guiHost && padsLive ? { post: m => guiHost.post(m), wait: ms => { tellPads(false); return guiHost.wait(ms); }, ...(guiHost.now ? { now: () => guiHost.now!() } : {}) } : guiHost, { mem, addr, show });
  try {
    const files = env.files.map(f => ({ start: f.load, end: Math.min(0x10000, f.load + f.bytes.length) })).filter(f => f.end > f.start);
    // (the cycles a run may run in a C64: Sindri's machines and the debugger's sessions together)
    const c64Budget = { left: SINDRI_BUDGET };
    const sindri = sindriApi({ mem, addr, files, roms: extras.roms ?? null, disk: extras.disk ?? null, budget: c64Budget });
    const brokkr = brokkrApi({ mem, addr, files });
    const { loader, loaders } = loaderApi(extras.loaders ?? [], { mem, addr });
    const exporter = exportApi(extras.export ?? null, r => { exports = r; });
    const build = buildApi(extras.build ?? null, addr, r => { builds.push(r); });
    const sid = sidApi(extras.sid ?? null, { mem, addr, files }, r => { sidPlays.push(r); });
    const library = libraryApi(extras.library ?? null, { mem, addr }, r => { libraryAdds.push(r); });
    const blocks = blocksApi(extras.blocks ?? null, { mem, addr }, a => { actions.push(a); });
    const snapshot = snapshotApi(extras.snapshot ?? null, { addr }, r => { snapshotAsked = r; });
    // another script's code run in this run (scripts.call): the same things given, what it returns given back; an
    // error it throws says which script it is from
    let given: Record<string, unknown> = {};
    const runSource = (name: string, source: string): unknown => {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const f = new Function(...Object.keys(given), ...HIDDEN, `"use strict";{${source}\n}`) as (...a: unknown[]) => unknown;
      try { return f(...Object.values(given)); } catch (e) {
        const x = e as Error & { inScript?: boolean };
        if (x instanceof Error && !x.inScript) { const line = errorLine(x); x.message = `in the script "${name}"${line ? ` (line ${line})` : ''}: ${x.message}`; x.inScript = true; }
        throw e;
      }
    };
    const scripts = scriptsApi(extras.scripts ?? null, 'kickass', { code: engine.code, calls: engine.calls, run: (name, source, code) => engine.call(name, source, code, runSource) }, r => { scriptsAsked.push(r); });
    const save = (name: unknown, bytes: unknown, load?: unknown) => {
      if (!(bytes instanceof Uint8Array) && !Array.isArray(bytes)) throw new TypeError('save: bytes are wanted (a Uint8Array, such as mem.subarray(…) or what sindri.unpack gave)');
      const n = String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\-\s]+/, '').slice(0, 100) || 'file';
      if (made.length >= 64) throw new RangeError('save: a run makes 64 files at most');
      made.push({ name: n, load: load == null ? null : addr(load), bytes: Uint8Array.from(bytes as ArrayLike<number>).slice(0, 0x10000) });
    };
    // (a disk image is a file of the run whole: it is larger than the memory a file made of bytes is cut to)
    const saveImage = (name: string, bytes: Uint8Array) => {
      if (made.length >= 64) throw new RangeError('save: a run makes 64 files at most');
      made.push({ name: name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^[.\-\s]+/, '').slice(0, 100) || 'image', load: null, bytes });
    };
    const disks = disksApi(extras.disks ?? (extras.disk ? { name: 'disk.d64', bytes: extras.disk } : null), { addr, save: saveImage }, r => { diskAsked = r; });
    const tapes = tapesApi(extras.tapes ?? null, { addr, save: saveImage }, r => { tapeAsked = r; });
    const assembler = assemblerApi(extras.assembler ?? null, { addr, mem, lang: 'kickass' }, r => { asmAsked = r; });
    const labelsByAddr = new Map<Addr, string>();
    for (const [n, v] of names) if (!labelsByAddr.has(v)) labelsByAddr.set(v, n);
    const debug = debugApi(extras.debug ?? null, {
      mem, addr, labels: () => labelsByAddr, traps, trap: c => { screenRoutine(scr, c, a => mem[a]); },
      count: cyc => { if (instructions >= JS_RUN_LIMIT) throw new Error(`the run has had its ${JS_RUN_LIMIT.toLocaleString('en-US')} instructions: does the code loop for ever?`); instructions++; cycles += cyc; },
      limit: () => Math.max(1, Math.min(Number(cpu.limit) || JS_CALL_LIMIT, JS_RUN_LIMIT - instructions)),
      regs: r => { regs = r; },
      checkOf: scriptCheckOf, project: () => (assembler as unknown as Record<symbol, () => ReturnType<typeof scriptCheckOf>>)[ASSEMBLER_PROJECT_CHECK](),
      names: () => names,
      // a whole C64 of the script's own (debug.c64): the ROMs, the mounted disk and tape, the program as the app has it
      c64: {
        roms: extras.roms ?? null, disk: extras.disk ?? null,
        tape: extras.tapes && !isT64(extras.tapes.bytes) ? { tap: extras.tapes.bytes, at: 0 } : null,
        program: extras.debug?.program ?? null, files: env.files, budget: c64Budget,
      },
    }, r => { debugAsked = r; });
    const cartridges = cartridgesApi(extras.cartridges ?? null, { addr, save: saveImage }, r => { cartAsked = r; });
    const screen = screenApi(scr, { mem, addr, show, machine: v => sindriMachine(v) ?? debugC64Machine(v) });
    const block = blockApi(scriptBlockSpec(script.source, engine.code), extras.block ?? null, r => { blockGave = r; });
    const pictures = picturesApi({ addr, save: saveImage });
    given = { mem, addr, pad, cpu, print, hex, word, setWord, ...api, files, disk, sindri, brokkr, loader, loaders, exporter, build, sid, library, blocks, snapshot, scripts, disks, tapes, cartridges, assembler, debug, save, screen, gui: windows.gui, block, pictures };
    error = engine.run(given, script.source, show, windows.finish);
  } catch (e) {
    const line = errorLine(e);
    error = { msg: e instanceof Error ? `${e.name}: ${e.message}` : String(e), ...(line ? { line } : {}) };
  }
  // the windows it still has open go with the run
  try { windows.end(); } catch { /* the one that shows them is gone */ }
  // what changed, taken as what the run wrote: of the program's memory (not the scratchpads), and of each scratchpad;
  // not the screen's memory (what is there is on the screen)
  scr.sync();
  const changed = new Uint8Array(0x10000), skip = own.slice();
  for (let a = 0x200; a < 0x10000; a++) if (mem[a] !== before[a]) changed[a] = 1;
  for (const r of screenRanges(scr.memory)) { changed.fill(0, r.start, r.end); skip.fill(1, r.start, r.end); }
  const padRuns = script.pads.map(p => {
    const w = changed.subarray(p.start, p.start + p.size), first = w.indexOf(1);
    return { name: p.name, bytes: mem.slice(p.start, p.start + p.size), ...(first >= 0 ? { wrote: [first, w.lastIndexOf(1) + 1] as [number, number] } : {}) };
  });
  const { changes, other } = runChanges(mem, before, env.files, skip);
  for (let a = 0; a < 0x10000; a++) if (own[a]) changed[a] = 0;
  return {
    js: true, ...(engine.code === 'py' ? { py: true } : {}), end: error ? 'error' : 'rts', at: regs.pc, instructions, cycles, regs, pads: padRuns, changes, other, mem, own: mem, wrote: maskRanges(changed, 0x200), ms: Date.now() - t0,
    ...(error ? { error } : {}), ...(prints.length ? { prints } : {}), ...(actions.length ? { actions } : {}), ...(made.length ? { made } : {}), ...(exports && !error ? { exports } : {}), ...(builds.length && !error ? { builds } : {}), ...(sidPlays.length && !error ? { plays: sidPlays } : {}), ...(libraryAdds.length && !error ? { library: libraryAdds } : {}), ...(snapshotAsked && !error ? { snapshot: snapshotAsked } : {}), ...(scriptsAsked.length && !error ? { scripts: scriptsAsked } : {}), ...(diskAsked && !error ? { disk: diskAsked } : {}), ...(tapeAsked && !error ? { tape: tapeAsked } : {}), ...(cartAsked && !error ? { cartridge: cartAsked } : {}), ...(asmAsked && !error ? { assembler: asmAsked } : {}), ...(debugAsked && !error ? { debug: debugAsked } : {}), ...(blockGave && !error ? { block: blockGave } : {}),
    ...(scr.wrote ? { screen: scr.state() } : {}),
  };
}
