/* The re-assembler's debugger (spec 13.2c): the program the project has, run in Mimir an instruction at a time, as the
 * Assembler's Debug runs a program written there (spec 10.7). It runs in the whole C64 (Sindri with VICE's ROMs: the
 * VIC, the CIAs, interrupts, the keyboard, the disk in drive 8) or in Mimir's 6510 with the program's memory only.
 * The listing shows the instruction it is at, the project's breakpoints (F8 on a line, kept for Shift+F5's debugger
 * too) stop it and its watches are listed with their values; beside the listing are the registers, the flags, the
 * stack and the next instructions, and the C64's screen. Memory and Graphics show the machine's memory as it is.
 *
 * useReasmDebug holds the run and what moves it (Step, Over, Out, Loop, Continue, Pause, Stop); ReasmDebugBar is its
 * row of buttons, ReasmDebugSide the panel beside the listing. */
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { AsmC64, asmC64Text, asmEndText, asmLoopAt, asmLoopLeft, asmMachineMemory, c64Held, c64Key, endedWell, FRAME_CYCLES, h2, h4, LINE_CYCLES, PAL_CLOCK, reasmC64, reasmCallSite, reasmDebugProgram, reasmMachine,
  type Addr, type AnalysisResult, type C64Key, type ReasmDebugProgram, type ReasmDebugProject, type Roms, type ScriptMachine, type VicScreen } from '@mimir/core';
import type { ToastKind } from '../lib/types';
import { Icon } from '../lib/icons';
import { cx, errorText, store } from '../lib/util';
import { runScreenSize, useScripts } from '../store/scripts';
import { Splitter } from './Splitter';
import { DebugPanel, regsOf, type DebugRegs } from './ScriptDebug';
import { ScriptScreenPanel } from './ScriptScreen';

const kr = window.kr;

/** what the re-assembler's Debug runs the program in: the whole C64 (Sindri, VICE's ROMs), or Mimir's 6510 with the
 *  program's memory only */
export type ReasmMachineKind = 'c64' | 'memory';
const KIND_KEY = 'kr.reasmMachine';
const readKind = (): ReasmMachineKind => (store.get<string | null>(KIND_KEY, null) === 'memory' ? 'memory' : 'c64');

/** What changes as the program runs on: the whole C64's picture (`n` tells one from the next) and a count of the parts
 *  run. Kept apart from the window's own state, so that a run draws only the panel and the screen beside the listing
 *  each frame, not the window. */
const useRun = create<{ pic: { p: VicScreen; n: number } | null; tick: number }>(() => ({ pic: null, tick: 0 }));
const ticked = () => useRun.setState(s => ({ tick: s.tick + 1 }));

/** instructions run before the window draws again (Continue, Over, Out and Loop go on in parts) */
const DEBUG_SLICE = 400_000;

interface Debugging {
  m: ScriptMachine | AsmC64;
  p: ReasmDebugProgram;
  /** the registers, and the watched bytes, before the last step: what it changed is marked */
  prev: DebugRegs | null;
  watched: Map<Addr, number> | null;
}

/** the machine's memory for Memory and Graphics, as it is now */
export interface ReasmLive { mem: Uint8Array; pc: Addr; whole: boolean; running: boolean; n: number }

export interface ReasmDebugHost {
  A: Pick<AnalysisResult, 'insLen' | 'basics' | 'entry' | 'files'>;
  project: ReasmDebugProject;
  /** the program's names by address (the listing's labels), and any address in words (`loop`, `loop+3`, `$c000`) */
  labels: ReadonlyMap<Addr, string>;
  nameOf: (a: Addr) => string;
  breakpoints: ReadonlySet<Addr>;
  watches: readonly Addr[];
  /** the disk mounted (it goes into drive 8 of the whole C64); null: none */
  disk: Uint8Array | null;
  toast: (msg: string, kind?: ToastKind) => void;
  /** the debugger stopped at this address of the program (or is running for it): the listing shows it */
  onPlace: (a: Addr) => void;
}

export interface ReasmDebugger {
  /** debugging; `busy`: running on (Continue, Over a long routine) */
  on: boolean;
  busy: boolean;
  whole: boolean;
  /** stopped: the address of the instruction that runs next; `site`: with it outside the program's bytes, the JSR of
   *  the program whose routine is running (or the instruction an interrupt came before); `atBp`: on a breakpoint */
  pc: Addr | null;
  site: { at: Addr; by: 'jsr' | 'interrupt' } | null;
  atBp: boolean;
  kind: ReasmMachineKind;
  setKind: (k: ReasmMachineKind) => void;
  live: ReasmLive | null;
  /** start debugging (`from`: at this address instead of the program's start; `go`: and run on to a breakpoint) */
  start: (from?: Addr | null, go?: boolean) => Promise<void>;
  step: () => void; over: () => void; out: () => void; loop: () => void; cont: () => void; pause: () => void;
  /** stop debugging where it is (`quiet`: nothing is said, the program in the window is another now) */
  stop: (quiet?: boolean) => void;
  /** (the bar and the side panel read these) */
  d: Debugging | null;
  host: ReasmDebugHost;
  c64Keys: (e: React.KeyboardEvent, down: boolean) => void;
  c64Release: () => void;
}

/** where the code at `a` is when it is not the program's: the ROM a C64 has there, or memory the program did not load */
const outside = (a: Addr): string => (a >= 0xe000 ? 'the KERNAL' : a >= 0xa000 && a < 0xc000 ? 'BASIC' : 'memory the program did not load');

export function useReasmDebug(host: ReasmDebugHost): ReasmDebugger {
  const h = useRef(host); h.current = host;
  const setC64 = useScripts(s => s.setC64);
  const [kind, setKindState] = useState<ReasmMachineKind>(readKind);
  const setKind = (k: ReasmMachineKind) => { store.set(KIND_KEY, k); setKindState(k); };
  const [dbg, setDbg] = useState<Debugging | null>(null);
  const dbgRef = useRef(dbg); dbgRef.current = dbg;
  const [, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false), pauseReq = useRef(false), starting = useRef(false);
  // (leaving the window's project: the run stops)
  useEffect(() => () => { pauseReq.current = true; dbgRef.current = null; }, []);
  /** VICE's ROMs for the whole C64 (asked for once; null: there are none) */
  const roms = useRef<Roms | null | undefined>(undefined);
  const showPic = (m: AsmC64, now: boolean) => useRun.setState(s => ({ pic: { p: m.picture(now), n: (s.pic?.n ?? 0) + 1 } }));
  const [live, setLive] = useState<ReasmLive | null>(null);
  const liveAt = useRef(0);
  const publishLive = (d: Debugging, running: boolean) => {
    const now = performance.now();
    if (running && now - liveAt.current < 300) return;
    liveAt.current = now;
    const whole = d.m instanceof AsmC64, mem = d.m instanceof AsmC64 ? d.m.m.ram.slice() : asmMachineMemory(d.m);
    setLive(l => ({ mem, pc: d.m.cpu.pc, whole, running, n: (l?.n ?? 0) + 1 }));
  };
  const watchedNow = (d: Debugging) => new Map(h.current.watches.map(a => [a, d.m.peek(a)] as [Addr, number]));
  const before = (d: Debugging) => { d.prev = regsOf(d.m); d.watched = watchedNow(d); };
  /** how a run that ended (or was stopped in the whole C64) stands, in a sentence */
  const endText = (d: Debugging): { text: string; ok: boolean } => {
    const where = (a: Addr) => (d.p.check.written[a] ? h.current.nameOf(a) : null);
    if (d.m instanceof AsmC64) return { text: asmC64Text(d.m, where), ok: !d.m.end };
    const r = d.m.result();
    return { text: asmEndText(r, where, a => !!d.p.check.written[a]), ok: endedWell(r.end) };
  };
  const finish = (d: Debugging) => {
    setDbg(null); dbgRef.current = null; setLive(null);
    const { text, ok } = endText(d);
    h.current.toast(text, ok ? 'ok' : 'warn');
  };
  /** the debugger stopped: the listing at its instruction (outside the program, at the one it is running for) */
  const stopped = (d: Debugging) => {
    if (dbgRef.current !== d) return;
    if (d.m.end) { finish(d); return; }
    publishLive(d, false);
    setTick(t => t + 1);
    if (d.m instanceof AsmC64) showPic(d.m, true);
    const pc = d.m.cpu.pc, at = d.p.check.written[pc] ? pc : reasmCallSite(d.p, d.m)?.at;
    if (at != null) h.current.onPlace(at);
  };
  const start = async (from: Addr | null = null, andGo = false) => {
    if (dbgRef.current || starting.current) return;
    const { A, project, labels, toast, disk } = h.current;
    const p = reasmDebugProgram(A, project, { from, labels });
    if ('problem' in p) { toast(p.problem, 'warn'); return; }
    let m: ScriptMachine | AsmC64;
    if (kind === 'c64') {
      starting.current = true;
      try {
        if (roms.current === undefined) roms.current = (await kr?.c64Roms().catch(() => null)) ?? null;
        if (!roms.current) { toast('Debugging in the whole C64 needs the ROMs of VICE: set VICE in Settings → Toolchain, or debug in memory only (the arrow beside Debug)', 'err'); return; }
        // (the disk in drive 8 when the ROMs have the 1541's: a program that loads more finds it there)
        m = reasmC64(p, { roms: roms.current, disk: disk && roms.current.drive ? disk : null });
        setC64({ open: true });
      } catch (e) { toast(errorText(e), 'err'); return; } finally { starting.current = false; }
    } else {
      try { m = reasmMachine(p, runScreenSize()); } catch (e) { toast(errorText(e), 'err'); return; }
    }
    const d: Debugging = { m, p, prev: null, watched: null };
    setDbg(d); dbgRef.current = d;
    stopped(d);
    if (andGo) go(null);
  };
  /** on until `stop` holds, a breakpoint's instruction is next, or the run ends; in parts, so the window keeps drawing
   *  (the whole C64 with `live`: in the C64's own time, a frame of it an animation frame, its picture drawn each time).
   *  The breakpoints are read as each part starts: one set while it runs stops it. */
  const go = (stop: ((m: Pick<ScriptMachine, 'cpu'>) => boolean) | null, keepPrev = false, inTime = false) => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const at = () => {
      const bps = h.current.breakpoints;
      if (!stop && !bps.size) return null;
      return (m: Pick<ScriptMachine, 'cpu'>) => (stop ? stop(m) : false) || bps.has(m.cpu.pc);
    };
    if (!keepPrev) before(d);
    pauseReq.current = false; busyRef.current = true; setBusy(true);
    const done = () => { busyRef.current = false; setBusy(false); stopped(d); };
    const c64m = d.m instanceof AsmC64 ? d.m : null;
    if (c64m && inTime) {
      let last = performance.now();
      const frame = (t: number) => {
        if (dbgRef.current !== d) return;
        if (pauseReq.current) { done(); return; }
        // the C64's time since the last frame (at most three of its frames: a window that was busy does not race on)
        const cycles = Math.min(3 * FRAME_CYCLES, Math.max(LINE_CYCLES, Math.round((t - last) * PAL_CLOCK / 1000)));
        last = t;
        const r = c64m.runFor(cycles, at());
        showPic(c64m, false); ticked(); publishLive(d, true);
        if (r === 'more') { requestAnimationFrame(frame); return; }
        done();
      };
      requestAnimationFrame(frame);
      return;
    }
    const part = () => {
      if (dbgRef.current !== d) return;
      const r = pauseReq.current ? 'stopped' : d.m.runUntil(at(), DEBUG_SLICE);
      if (r === 'more') { if (c64m) showPic(c64m, false); ticked(); publishLive(d, true); setTimeout(part, 0); return; }
      done();
    };
    setTimeout(part, 0);
  };
  const step = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    before(d); d.m.step(); stopped(d);
  };
  const over = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const m = d.m;
    if (m.peek(m.cpu.pc) !== 0x20) { step(); return; }
    const s0 = m.cpu.s, back = (m.cpu.pc + 3) & 0xffff;
    before(d); m.step();
    if (m.end || (m.cpu.s === s0 && m.cpu.pc === back)) { stopped(d); return; }
    go(x => x.cpu.s === s0 && x.cpu.pc === back, true);
  };
  const out = () => { const d = dbgRef.current; if (!d || busyRef.current) return; const s0 = d.m.cpu.s; go(x => x.cpu.lastOp === 0x60 && x.cpu.s > s0); };
  /** Loop: on until the PC has left the loop it is in (the innermost, asmLoopAt), the routines it calls and
   *  interrupts run as they are; a breakpoint stops it, and a loop with no way out runs on until Pause */
  const loop = () => {
    const d = dbgRef.current; if (!d || busyRef.current) return;
    const m = d.m, pc = m.cpu.pc, l = asmLoopAt(a => m.peek(a), pc);
    if (!l) { h.current.toast(`$${h4(pc)} is in no loop: no branch or JMP after it goes back to it or before it, before the code ends`, 'info'); return; }
    go(asmLoopLeft(l, m.cpu.s));
  };
  const cont = () => { const d = dbgRef.current; if (d) go(null, false, d.m instanceof AsmC64); };
  const pause = () => { pauseReq.current = true; };
  const heldKeys = useRef(new Map<string, C64Key>());
  const stop = (quiet = false) => {
    pauseReq.current = true;
    const d = dbgRef.current;
    if (!d) return;
    setDbg(null); dbgRef.current = null; busyRef.current = false; setBusy(false); heldKeys.current.clear(); setLive(null);
    if (!quiet) h.current.toast(d.m instanceof AsmC64 ? `Debugging stopped. ${endText(d).text}` : 'Debugging stopped', 'info');
  };
  // the keys typed on the C64's screen go into its keyboard matrix (the PC's held, each where it is on the C64)
  const c64Keys = (e: React.KeyboardEvent, down: boolean) => {
    const m = dbgRef.current?.m;
    if (!(m instanceof AsmC64) || e.ctrlKey && e.code !== 'ControlLeft' && e.code !== 'ControlRight' && !/^Key|^Digit/.test(e.code)) return;
    const k = c64Key(e.code, e.key);
    if (!k) return;
    e.preventDefault(); e.stopPropagation();
    if (down) heldKeys.current.set(e.code, k); else heldKeys.current.delete(e.code);
    m.setKeys(c64Held([...heldKeys.current].map(([code, key]) => ({ code, key }))));
  };
  const c64Release = () => { heldKeys.current.clear(); const m = dbgRef.current?.m; if (m instanceof AsmC64) m.setKeys([]); };

  const idle = dbg && !busy ? dbg : null;
  const pc = idle ? idle.m.cpu.pc : null;
  const site = idle && !idle.p.check.written[idle.m.cpu.pc] ? reasmCallSite(idle.p, idle.m) : null;
  return {
    on: !!dbg, busy, whole: dbg?.m instanceof AsmC64, pc, site, atBp: pc != null && host.breakpoints.has(pc), kind, setKind, live,
    start, step, over, out, loop, cont, pause, stop, d: dbg, host, c64Keys, c64Release,
  };
}

/** The debugger's row of buttons, above the listing while the program is debugged. */
export function ReasmDebugBar({ g }: { g: ReasmDebugger }) {
  const { c64, setC64 } = useScripts();
  const d = g.d;
  if (!d) return null;
  const whole = d.m instanceof AsmC64;
  const how = d.m instanceof AsmC64
    ? (d.p.start === 'snapshot' ? 'the whole C64, gone on with from the snapshot' : `the whole C64: ${d.m.typed} typed at READY`)
    : 'Mimir\'s 6510, memory only: no ROMs or I/O';
  return (
    <div className="reasm-dbg-bar" role="group" aria-label="Debugging">
      <div className="scr-dbg-tools">
        {g.busy
          ? <button className="btn small" onClick={g.pause} title="Stop where it is now, and go on debugging from there">Pause</button>
          : <button className="btn small primary" onClick={g.cont} title={whole ? 'Go on in the C64\'s own time, the screen beside the listing live, to the next breakpoint or until Pause (Ctrl+Enter). Click the screen and type to use the C64\'s keyboard: Esc is RUN/STOP, Alt is C=, Tab is CTRL' : 'Go on to the end of the run, or to the next breakpoint (Ctrl+Enter)'}><Icon name="play" size={13} />Continue<kbd>Ctrl+Enter</kbd></button>}
        <button className="btn small" disabled={g.busy} onClick={g.step} title="Run the next instruction, into a JSR (F8)">Step<kbd>F8</kbd></button>
        <button className="btn small" disabled={g.busy} onClick={g.over} title="Run the next instruction; a JSR runs until it returns (F6)">Over<kbd>F6</kbd></button>
        <button className="btn small" disabled={g.busy} onClick={g.out} title="Run until the routine it is in returns (Shift+F6)">Out<kbd>Shift+F6</kbd></button>
        <button className="btn small" disabled={g.busy} onClick={g.loop} title="Run the loop it is in to its end: on until it leaves the loop (from the branch or JMP after it that goes back to it or before it, the innermost); the routines the loop calls and interrupts run as they are, a breakpoint stops it, Pause too (Ctrl+F6)">Loop<kbd>Ctrl+F6</kbd></button>
        <button className="btn small" onClick={() => g.stop()} title="Stop debugging where it is (Ctrl+Shift+F5)"><Icon name="x" size={13} />Stop</button>
      </div>
      <span className="reasm-dbg-note muted small" role="note"><Icon name="info" size={13} />Debugging in {how}. A breakpoint is set on the cursor's instruction with <kbd>Ctrl+F8</kbd> or a right-click; the project can be edited as usual, the run keeps the bytes it started with.</span>
      <span className="grow" />
      <button className={cx('btn small ghost', c64.open && 'on')} aria-pressed={c64.open} onClick={() => setC64({ open: !c64.open })}
        title={c64.open ? 'Close the C64 screen beside the listing' : 'Open the C64 screen beside the listing: what the program shows while it is debugged'}><Icon name="screen" size={13} />C64 screen</button>
    </div>
  );
}

/** the watched addresses with their values now; what the last step changed is marked */
function WatchRows({ g, d }: { g: ReasmDebugger; d: Debugging }) {
  const { watches, nameOf } = g.host;
  return (
    <table className="dbg-stack reasm-dbg-watch" aria-label="Watch">
      <tbody>{watches.map(a => {
        const v = d.m.peek(a), was = d.watched?.get(a);
        return <tr key={a} className={cx(was != null && was !== v && 'chg')}><td className="mono">${h4(a)}</td><td className="mono">{h2(v)}</td><td className="dbg-note">{nameOf(a)}{was != null && was !== v ? <span className="dim"> was {h2(was)}</span> : null}</td></tr>;
      })}</tbody>
    </table>
  );
}

/** Beside the listing while the program is debugged: where the run is, the registers, the flags, the watches, the stack
 *  and the next instructions; and the C64's screen (the whole C64's picture as its VIC draws it, the keys typed on it
 *  going to its keyboard); in a row too narrow for the three, the screen is over the panel. `rowWidth`: the width the
 *  listing and these share. */
export function ReasmDebugSide({ g, names, rowWidth }: { g: ReasmDebugger; names: ReadonlyMap<Addr, string>; rowWidth: () => number }) {
  const { c64, setC64 } = useScripts();
  // (drawn again as the run goes on: its picture, and the count of its parts)
  const pic = useRun(s => s.pic);
  useRun(s => s.tick);
  const d = g.d;
  if (!d) return null;
  const { nameOf, labels, toast, watches } = g.host;
  const m = d.m, pc = m.cpu.pc, own = !!d.p.check.written[pc];
  const named = (a: Addr) => { const n = nameOf(a); return n.startsWith('$') ? n : `${n} ($${h4(a)})`; };
  const where = own ? named(pc)
    : g.site ? `At ${names.get(pc) ? `${names.get(pc)} ($${h4(pc)})` : `$${h4(pc)}`} in ${outside(pc)}, ${g.site.by === 'jsr' ? `inside the JSR at ${named(g.site.at)}` : `in an interrupt that came before ${named(g.site.at)}`}`
    : `At ${names.get(pc) ? `${names.get(pc)} ($${h4(pc)})` : `$${h4(pc)}`}, in ${outside(pc)}`;
  return (
    <div className="reasm-dbg-side">
      <DebugPanel m={m} prev={d.prev} names={names} busy={g.busy} atBp={g.atBp ? `the instruction at $${h4(pc)}` : null} where={where}
        lineOf={a => (d.p.check.written[a] ? labels.get(a) ?? null : null)} watch={watches.length ? <WatchRows g={g} d={d} /> : null} />
      {c64.open && <>
        <Splitter dir="v" onDrag={dx => setC64({ width: Math.max(240, Math.min(rowWidth() - 500, useScripts.getState().c64.width - dx)) })} />
        <div className="scr-screen-col" style={{ width: c64.width }}>
          <ScriptScreenPanel screen={m instanceof AsmC64 ? m.text() : m.screen.state()} live extended={c64.extended} zoom={c64.zoom} mag={c64.mag} size={c64.size}
            picture={m instanceof AsmC64 ? pic?.p ?? null : null} frame={pic?.n ?? 0}
            keys={m instanceof AsmC64 ? { onKey: g.c64Keys, onBlur: g.c64Release, hint: g.busy ? 'Click the screen and type: the keys go to the C64\'s keyboard (Esc is RUN/STOP, Alt is C=, Tab is CTRL).' : `Stopped on raster line ${m.m.vic.line}, cycle ${m.m.vic.lineCycle}: the picture down to that line is this frame's, below it the VIC's registers as they are now. Continue (Ctrl+Enter) runs the C64; click the screen and type for its keyboard.` } : null}
            onExtended={v => setC64({ extended: v })} onZoom={z => setC64({ zoom: z })} onMag={x => setC64({ mag: x })} onSize={sz => setC64({ size: sz })}
            onCopy={t => void navigator.clipboard.writeText(t).then(() => toast('Copied the screen\'s text', 'ok'))} onClose={() => setC64({ open: false })} />
        </div>
      </>}
    </div>
  );
}
