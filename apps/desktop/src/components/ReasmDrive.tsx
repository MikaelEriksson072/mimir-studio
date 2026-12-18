/* The drive's code beside the code while the whole C64 is debugged (spec 13.2c: the C64's and the drive's code
 * followed side by side; spec 10.7: in an Assembler project too). The 1541 runs behind the C64 and is caught up with
 * it at each stop, so its CPU stands where a real drive's would be at the C64's cycle: a step of the C64's moves it on
 * by the same time. The column shows the drive's registers, the part of its memory its PC is in (its own code in RAM, a
 * part of the DOS), the head, the motor and the LED, the serial bus's three lines with who pulls each low, and its
 * memory around the PC read as code (core's driveLiveLines: made to agree with the instructions that ran), the line
 * that runs next marked and the lines that ran since it was drawn last lit. While the program runs it is read again
 * each frame, the lines staying where they are while the PC is among them.
 *
 * Breakpoints in the drive's code: the dot before a line sets one, and the row under the bus lists them all, with a
 * field for an address that is not shown (a loader's code at $0500 before it is sent). The whole C64 stops when the
 * drive's CPU gets to one, before its instruction runs (AsmC64.setDriveStops), and a double-click on a line runs on
 * until the drive gets to it. Step in the column's head (Ctrl+Alt+F8) is a step of the drive's alone: one instruction
 * of its CPU, the C64 following in time (AsmC64.driveStep).
 *
 * In an Assembler project (`sourceOf`, `onWrite`): a line of the drive's code that is the program's own, code a
 * `.pseudopc` (`.logical`) block put in the program to run in the drive, shows its line of the sources, a click on
 * which goes to it in the editor; and while the run stands still a line can be written over, an instruction or bytes
 * typed in its place going into the drive's RAM there (the pencil at the line's end). When nothing is debugged the
 * column is the program's own drive code as it is built (DriveBuiltCode), whose lines are written over in the sources. */
import { Fragment, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AsmC64, busLineText, driveLiveLines, driveNow, h2, h4, type AsmDriveBlock, type AsmDriveRow, type BusLine, type DriveLiveLine, type DriveNow } from '@mimir/core';
import { cx, store } from '../lib/util';
import { Icon } from '../lib/icons';
import { keepInView, useRanSince } from '../lib/livecode';
import { Splitter } from './Splitter';
import { useDebugLiveTick, WhereTag, type ReasmDebugger } from './ReasmDebug';

/** the column's width, as it was dragged (kept) */
const WIDTH_KEY = 'kr.reasmDriveW';
const WIDTH = 400, WIDTH_MIN = 220;
/** how high a line of the drive's code is (debugger.css: .reasm-live-code's line height) */
const DRIVE_ROW_PX = 20;
/** the lines drawn above and below those the box shows while the program runs */
const DRIVE_ROWS_MORE = 4;

const FLAGS = 'NV-BDIZC';

/** an address as it is typed: hex, with or without $ or 0x; null: not one of the drive's 64 KB */
const typedAddr = (s: string): number | null => {
  const t = s.trim().replace(/^(\$|0x)/i, '');
  return /^[0-9a-f]{1,4}$/i.test(t) ? parseInt(t, 16) : null;
};

/** the registers a stop before had, to mark what changed since */
type Regs = Pick<DriveNow, 'pc' | 'a' | 'x' | 'y' | 's' | 'p'>;

/** a line of the serial bus in the column's head: its name, high or low, and who pulls it low */
function Bus({ name, l }: { name: string; l: BusLine }) {
  return <span className={cx('drv-bus', l.low && 'low')} title={`${name} is ${busLineText(l)}${l.low ? '' : ': neither the C64 nor the drive pulls it low'}`}><b>{name}</b> {l.low ? (l.c64 && l.drive ? 'C64+drive' : l.c64 ? 'C64' : 'drive') : '–'}</span>;
}

/** the column's width as it was dragged (kept under `key`), and a drag that sets it: the code keeps 420 px of the row */
function columnWidth(key: string, side: RefObject<HTMLElement | null>, rowWidth: () => number) {
  const setWidth = (w: number) => { const px = Math.round(Math.max(WIDTH_MIN, Math.min(rowWidth() - 420, w))); store.set(key, px); if (side.current) side.current.style.flexBasis = `${px}px`; };
  return { width: Math.max(WIDTH_MIN, store.get<number>(key, WIDTH) || WIDTH), setWidth };
}

/** The row of the drive's breakpoints: a chip for each (× takes it away; `at`: the one the run stands at), and a field
 *  for an address that is not shown. `own`: an Assembler project's, where the dot on a line of the program's own drive
 *  code is its line's breakpoint. */
function DriveBreaks(p: { breaks: ReadonlySet<number>; live: ReadonlySet<number>; onBreak: (a: number) => void; breakSaid?: (a: number) => string | null; at: number | null; own: boolean; toast: DriveCodeProps['toast'] }) {
  const [typed, setTyped] = useState('');
  const list = [...p.breaks].sort((a, b) => a - b);
  const addTyped = () => {
    const a = typedAddr(typed);
    if (a == null) { p.toast(`"${typed.trim()}" is not an address of the drive's memory: four hex digits, as 0500 or $eb22`, 'warn'); return; }
    setTyped('');
    if (!p.breaks.has(a)) p.onBreak(a);
  };
  return (
    <div className="reasm-drive-bps small" role="group" aria-label="Breakpoints in the drive's code">
      <span className="drv-bps-name" title={`Breakpoints in the drive's code, kept with the project: the whole C64 stops when the 1541's CPU gets to one, before the instruction there runs. Click the dot before a line of the code, or type an address that is not shown (a loader's code before it is sent to the drive)${p.own ? '. On a line of the program\'s own drive code the dot is the breakpoint on its line of the sources' : ''}`}>Breakpoints</span>
      {list.map(a => { const said = p.breakSaid?.(a) ?? null; return (
        <span key={a} className={cx('drv-bp', p.at === a && 'at', !p.live.has(a) && 'off')} title={`${said ? `On ${said}` : ''}${p.live.has(a) ? '' : `${said ? ': s' : 'S'}witched off in the list of breakpoints: the drive runs past it`}` || undefined}>
          <span className="mono">${h4(a)}</span>
          <button className="drv-bp-x" aria-label={`Remove the drive's breakpoint at $${h4(a)}`} title={`Remove the breakpoint at $${h4(a)}${said ? ` (${said})` : ''}`} onClick={() => p.onBreak(a)}>×</button>
        </span>
      ); })}
      <input className="drv-bp-add mono" value={typed} spellCheck={false} maxLength={6} placeholder="$0500" aria-label="Address of a new breakpoint in the drive's code" title="An address of the drive's memory, in hex: Enter sets a breakpoint there"
        onChange={e => setTyped(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') addTyped(); else if (e.key === 'Escape') setTyped(''); }} />
    </div>
  );
}

/** a line of the program's sources an instruction of the drive's is (an Assembler project's drive code) */
export interface DriveSourceLine { file: string; line: number; text: string }

export interface DriveCodeProps {
  /** the whole C64 that is debugged (null: none, or a run in memory only) */
  c64: AsmC64 | null;
  /** the run goes on (the column is read again each frame, nothing can be done to it) */
  busy: boolean;
  /** the breakpoints in the drive's code (addresses of its own memory), and those of them that are on */
  breaks: ReadonlySet<number>;
  live: ReadonlySet<number>;
  /** a breakpoint set or taken away at an address of the drive's memory */
  onBreak: (a: number) => void;
  /** what is said of a breakpoint beside its address (the Assembler's: the line it is on); null: nothing */
  breakSaid?: (a: number) => string | null;
  /** a step of the drive's alone, and a run on until the drive gets to an instruction */
  onStep: () => void;
  onRunTo: (a: number) => void;
  onClose: () => void;
  /** where the column was opened from, for its close button's tip */
  reopen: string;
  toast: (text: string, kind?: 'ok' | 'warn' | 'err' | 'info') => void;
  /** the width the code, this and the panel share */
  rowWidth: () => number;
  /** the key its width is kept under */
  widthKey?: string;
  /** what the column says when the run has no 1541 */
  none: ReactNode;
  /** (an Assembler project) the line of the sources an instruction at `a` with these bytes is, and going to it */
  sourceOf?: (a: number, bytes: readonly number[]) => DriveSourceLine | null;
  onSource?: (file: string, line: number) => void;
  /** (an Assembler project) an instruction or bytes typed over the line at `a`, written into the drive's RAM there:
   *  null when done, else why not (said under the field) */
  onWrite?: (a: number, text: string) => string | null;
}

/** The 1541's code in a column of its own, between the code and the debugger's panel, while the whole C64 is debugged. */
export function DriveCode(p: DriveCodeProps) {
  const { c64, busy } = p;
  // (caught up with the C64 at each stop: the debugger's stopped; as the program runs, at its last raster line)
  const drive = c64 ? c64.m.drive : null;
  const now = drive ? driveNow(drive) : null;
  const row = useRef<HTMLTableRowElement | null>(null), box = useRef<HTMLDivElement | null>(null), side = useRef<HTMLElement | null>(null);
  const ranSince = useRanSince(drive, drive ? drive.cycles : 0, drive?.ran?.times ?? null);
  // the registers as they were at the stop before this one (kept at the stops only: a run going on marks nothing)
  const regs = useRef<{ of: object | null; cycles: number; was: Regs | null; cur: Regs | null }>({ of: null, cycles: 0, was: null, cur: null });
  if (drive && now && !busy && (regs.current.of !== drive || regs.current.cycles !== drive.cycles)) {
    const r = regs.current;
    regs.current = { of: drive, cycles: drive.cycles, was: r.of === drive ? r.cur : null, cur: { pc: now.pc, a: now.a, x: now.x, y: now.y, s: now.s, p: now.p } };
  }
  const pc = now?.pc ?? -1;
  /** how high the lines' box is (as it was drawn last): what there is room for of them */
  const boxH = useRef(900);
  /** how far the lines' box is scrolled (as its scroll events say), and where the lines drawn while the program runs
   *  are for (`want`): the box is put there once they are drawn */
  const scrolled = useRef(0), want = useRef<number | null>(null);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    // (its height as it is laid out, without asking for it while the lines are being changed)
    const ro = new ResizeObserver(es => { for (const e of es) if (e.contentRect.height > 0) boxH.current = e.contentRect.height; });
    ro.observe(b);
    return () => ro.disconnect();
  }, [!!c64]);
  useEffect(() => {
    const b = box.current;
    if (!b) return;
    // running: where the lines were drawn for (worked out from the lines' height, no rectangle is read: reading one
    // lays the page out in the middle of the frame); stopped: the PC's line as it is found in the page
    if (busy && want.current != null) { if (want.current !== scrolled.current) { b.scrollTop = want.current; scrolled.current = want.current; } }
    else keepInView(row.current, b);
  }, [pc, busy, !!c64]);
  // the line being written over (its address), what is typed in its place and why it was not written
  const [editing, setEditing] = useState<{ a: number; text: string; why: string | null } | null>(null);
  useEffect(() => { if (busy) setEditing(null); }, [busy]);
  const widthKey = p.widthKey ?? WIDTH_KEY;
  const { breaks, live: driveLive, onBreak } = p;
  // (the breakpoint in its code the run met: it stands at it, before its instruction; not where a run on to a line
  // ended, which has none)
  const hit = busy || !c64 ? null : c64.driveHit, atBreak = !!hit && !hit.late && hit.pc === pc && driveLive.has(pc);
  const { width, setWidth } = columnWidth(widthKey, side, p.rowWidth);
  const lines = drive ? driveLiveLines(drive) : [];
  // While the program runs, only the lines round the PC's are drawn: those there is room for above and below it, and
  // some more; the rest are room left empty (a row as high as they are), so the lines stand where they stood. The
  // lines are four pages of the drive's memory, some hundreds of them, read again as it runs with the PC's kept in
  // view: all of them made and laid out each time took the running C64's time (a frame of 65 ms where 20 are a
  // C64's, the CPU speed at half). Stopped, all the lines are there, to scroll through.
  let first = 0, last = lines.length;
  want.current = null;
  if (busy) {
    const k = lines.findIndex(l => l.a <= pc && pc < l.a + Math.max(1, l.bytes.length));
    if (k >= 0) {
      // the box stays where it is scrolled while the PC's line is in its middle part, else the line is put in its
      // middle (as keepInView does it with the page's rectangles): the lines drawn are those the box then shows, and
      // some above and below them
      const h = boxH.current, top = k * DRIVE_ROW_PX, edge = h * 0.15, most = Math.max(0, lines.length * DRIVE_ROW_PX - h);
      let at = Math.min(most, Math.max(0, scrolled.current));
      if (top < at + edge || top + DRIVE_ROW_PX > at + h - edge) at = Math.min(most, Math.max(0, Math.round(top + DRIVE_ROW_PX / 2 - h / 2)));
      want.current = at;
      first = Math.max(0, Math.floor(at / DRIVE_ROW_PX) - DRIVE_ROWS_MORE);
      last = Math.min(lines.length, Math.ceil((at + h) / DRIVE_ROW_PX) + DRIVE_ROWS_MORE);
    }
  }
  const cols = 5 + (p.sourceOf ? 1 : 0) + (p.onWrite ? 1 : 0);
  const was = busy ? null : regs.current.was;
  const chg = (k: keyof Regs) => !!was && !!now && was[k] !== now[k];
  const reg = (k: 'a' | 'x' | 'y' | 's', label: string) => <><th className={cx(chg(k) && 'chg')}>{label}</th><td className={cx('mono', chg(k) && 'chg')} title={now ? `${label} = $${h2(now[k])} = ${now[k]} = %${now[k].toString(2).padStart(8, '0')}` : undefined}>{now ? h2(now[k]) : '--'}</td></>;
  const own = now?.part === 'own';
  const what = !now ? '' : now.jammed ? 'its CPU is jammed: an instruction that stops it ran' : `${now.where}${now.routine ? `: ${now.routine}` : ''}`;
  const src = (l: DriveLiveLine) => (l.data || !p.sourceOf ? null : p.sourceOf(l.a, l.bytes));
  const pcRow = lines.find(l => l.a === pc), pcSrc = pcRow ? src(pcRow) : null;
  const write = () => {
    if (!editing || !p.onWrite) return;
    const why = p.onWrite(editing.a, editing.text);
    if (why) setEditing({ ...editing, why }); else setEditing(null);
  };
  const canEdit = !!p.onWrite && !busy;
  return (
    <>
      <Splitter dir="v" className="reasm-drive-split" label="Width of the drive's code" title="Drag: the width of the drive's code (double-click: as it was)" onDrag={dx => setWidth((side.current?.offsetWidth ?? width) - dx)} onReset={() => setWidth(WIDTH)} />
      <section className="reasm-drive" ref={side} style={{ flexBasis: width }} aria-label="Drive code, live">
        <div className="reasm-drive-head">
          <WhereTag kind={own ? 'live' : 'rom'}>1541</WhereTag>
          <span className="small reasm-drive-what" role="status" aria-label="Where the drive's CPU is" title={now ? `Drive 8's CPU is at $${h4(now.pc)}, in ${what}${pcSrc ? ` (${pcSrc.file} line ${pcSrc.line})` : ''}. It is caught up with the C64 at each stop: where a real 1541's CPU is at the C64's cycle` : undefined}>
            {now ? <>Drive 8{busy ? ', live' : ''}: <b className="mono">${h4(now.pc)}</b> <span className="dim">{pcSrc ? `${pcSrc.file} line ${pcSrc.line}` : what}</span>{atBreak && <span className="drv-at-break"> · at its breakpoint</span>}</> : 'Drive 8'}
          </span>
          <span className="grow" />
          {drive && <button className="btn small ghost reasm-drive-step" disabled={busy} aria-label="Step the drive" onClick={p.onStep}
            title="Step the drive alone (Ctrl+Alt+F8): one instruction of the 1541's CPU, or an interrupt it takes. The C64 follows in time: it runs none of its own instructions, or the few until the drive's is due"><Icon name="stepin" size={13} /><span className="lbl">Step</span></button>}
          <button className="btn small ghost reasm-drive-x" aria-label="Close the drive's code" title={`Close the drive's code (${p.reopen} shows it again)`} onClick={p.onClose}>×</button>
        </div>
        {now ? <>
          <table className="dbg-regs dense reasm-drive-regs" aria-label="The drive's registers">
            <tbody>
              <tr><th className={cx(chg('pc') && 'chg')}>PC</th><td className={cx('mono', chg('pc') && 'chg')}>{h4(now.pc)}</td>{reg('a', 'A')}{reg('x', 'X')}{reg('y', 'Y')}{reg('s', 'S')}
                <td className="dbg-flags" aria-label="The drive's flags">{[...FLAGS].map((f, i) => { const bit = 0x80 >> i; return <span key={f} className={cx('dbg-flag', (now.p & bit) !== 0 && 'on', !!was && ((was.p ^ now.p) & bit) !== 0 && 'chg')} title={`${f} is ${now.p & bit ? 'set' : 'clear'}`}>{f}</span>; })}</td></tr>
            </tbody>
          </table>
          <div className="reasm-drive-state small" role="group" aria-label="The drive and the serial bus">
            <span title={now.disk ? `The head is on track ${now.track}${Number.isInteger(now.track) ? '' : ' (between two tracks)'}` : 'No disk is in the drive'}>{now.disk ? `Track ${now.track}` : 'No disk'}</span>
            <span className={cx('drv-lamp', now.motor && 'on')} title={`The spindle motor is ${now.motor ? 'on: the disk turns under the head' : 'off'}`}>motor</span>
            <span className={cx('drv-lamp led', now.led && 'on')} title={`The LED is ${now.led ? 'lit' : 'off'}`}>LED</span>
            <span className="drv-buses" title="The serial bus: a line is low when either side pulls it low. A fast loader sends its bits on CLK and DATA">
              <Bus name="ATN" l={now.atn} /><Bus name="CLK" l={now.clk} /><Bus name="DATA" l={now.data} />
            </span>
          </div>
          <DriveBreaks breaks={breaks} live={driveLive} onBreak={onBreak} breakSaid={p.breakSaid} at={atBreak ? pc : null} own={!!p.sourceOf} toast={p.toast} />
          <div className="reasm-live-code reasm-drive-code" ref={box} onScroll={e => { scrolled.current = e.currentTarget.scrollTop; }}>
            <table aria-label="The drive's memory as code"><tbody>
              {first > 0 && <tr className="live-gap" aria-hidden="true" style={{ height: first * DRIVE_ROW_PX }}><td colSpan={cols} /></tr>}
              {lines.slice(first, last).map(l => {
                const bp = !l.data && breaks.has(l.a), s = src(l), ed = editing?.a === l.a ? editing : null;
                return (
                  <tr key={l.a} ref={l.a === now.pc ? row : undefined} className={cx('live-row', l.a === now.pc && 'at-pc', l.a === now.pc && bp && driveLive.has(l.a) && 'at-pc-bp', l.data && 'data', l.ran && 'ran', !l.data && ranSince(l.a) && 'lit', s && 'drv-own', ed && 'drv-editing')}
                    onDoubleClick={() => { if (!l.data && l.a !== now.pc && !busy && !ed) p.onRunTo(l.a); }}
                    title={l.data || ed ? undefined : `${l.a === now.pc ? `The drive's CPU runs this instruction next${l.times ? ` (it ran ${l.times.toLocaleString('en-US')} time${l.times === 1 ? '' : 's'})` : ''}` : `${l.times ? `Ran ${l.times.toLocaleString('en-US')} time${l.times === 1 ? '' : 's'}` : 'Has not run'}${busy ? '' : '. Double-click: run on until the drive gets to this instruction'}`}${s ? `\nThe program's own code, ${s.file} line ${s.line}: ${l.text}` : ''}`}>
                    <td className="live-bp">{!l.data && <button className={cx('live-bp-btn', bp && 'on', bp && !driveLive.has(l.a) && 'off')} aria-pressed={bp} aria-label={`Drive breakpoint at $${h4(l.a)}`} title={bp ? 'Remove the breakpoint' : `Set a breakpoint here: the whole C64 stops when the drive's CPU gets to this instruction${s ? ` (the breakpoint on ${s.file} line ${s.line})` : ''}`} onClick={() => onBreak(l.a)} onDoubleClick={e => e.stopPropagation()} />}</td>
                    <td className="live-adr">{h4(l.a)}</td>
                    <td className="live-bytes">{l.bytes.map(b => h2(b)).join(' ')}</td>
                    {ed ? <td className="live-text drv-edit-cell" colSpan={p.sourceOf ? 3 : 2}>
                      <input className={cx('drv-edit mono', ed.why && 'bad')} autoFocus value={ed.text} spellCheck={false} aria-label={`Write over $${h4(l.a)} in the drive's RAM`} aria-invalid={!!ed.why}
                        title="An instruction (lda #$01, or jmp with a name of the program's) or bytes (a9 01): Enter writes it into the drive's RAM here, Esc leaves the line as it is"
                        onChange={e => setEditing({ ...ed, text: e.target.value, why: null })} onBlur={() => setEditing(null)}
                        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); write(); } else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); } }} />
                      {ed.why && <div className="drv-edit-why small" role="alert">{ed.why}</div>}
                    </td> : <>
                      <td className={cx('live-text', l.ill && 'ill', s && 'drv-src')}>{s ? s.text : l.text}</td>
                      {p.sourceOf && <td className="drv-src-at">{s && <button className="drv-src-link" title={`Show ${s.file} line ${s.line} in the editor: the program's own drive code, edited there (when the run is stopped)`} onClick={() => p.onSource?.(s.file, s.line)} onDoubleClick={e => e.stopPropagation()}>{s.file.split('/').pop()}:{s.line}</button>}</td>}
                      <td className="drv-note">{s ? '' : l.note ?? ''}</td>
                    </>}
                    {p.onWrite && <td className="drv-act">{canEdit && !l.data && !ed && <button className="drv-edit-btn" aria-label={`Write over $${h4(l.a)}`} title="Write over this line: an instruction or bytes typed in its place go into the drive's RAM here, while the run stands still" onClick={() => setEditing({ a: l.a, text: l.text.toLowerCase(), why: null })} onDoubleClick={e => e.stopPropagation()}><Icon name="pencil" size={11} /></button>}</td>}
                  </tr>
                );
              })}
              {last < lines.length && <tr className="live-gap" aria-hidden="true" style={{ height: (lines.length - last) * DRIVE_ROW_PX }}><td colSpan={cols} /></tr>}
            </tbody></table>
          </div>
        </> : <p className="reasm-drive-none small muted" role="note">{p.none}</p>}
      </section>
    </>
  );
}

export interface DriveBuiltProps {
  /** the program's own drive code as it was built (rows on the lines of the sources they are from) */
  blocks: readonly AsmDriveBlock[];
  /** why it is as the program was built last and cannot be written over now (it does not assemble); null: as it is */
  stale: string | null;
  /** a line of the sources as the editor has it now */
  textOf: (file: string, line: number) => string;
  /** the breakpoints in the drive's code, those of them that are on, one set or taken away by its address and what is
   *  said of one (the line it is on), as the live column has them */
  breaks: ReadonlySet<number>;
  live: ReadonlySet<number>;
  onBreak: (a: number) => void;
  breakSaid?: (a: number) => string | null;
  /** the dot before a row: on (its line's breakpoint, or one at its address), switched off; a click on it */
  rowBreak: (r: AsmDriveRow) => { on: boolean; off: boolean };
  onRowBreak: (r: AsmDriveRow) => void;
  onSource: (file: string, line: number) => void;
  /** the statement of a row's line, what the field starts with; null: the line is not written over here (a source
   *  outside the folder, a block comment in the line) */
  statementOf: (r: AsmDriveRow) => string | null;
  /** a statement typed over a row's: its line written so when the program assembles with it, null; else why not */
  onEdit: (r: AsmDriveRow, text: string) => string | null;
  onClose: () => void;
  reopen: string;
  toast: DriveCodeProps['toast'];
  rowWidth: () => number;
  widthKey?: string;
}

/** a row's bytes in the column: an instruction's, or the first of data's */
const bytesText = (b: readonly number[]) => `${b.slice(0, 3).map(x => h2(x)).join(' ')}${b.length > 3 ? ' …' : ''}`;

/**
 * The program's own drive code beside the code when nothing is debugged (spec 10.7, Stationens kod utan körning; an
 * Assembler project): the `.pseudopc` blocks that run in the 1541's RAM as the program is built, a row per statement
 * at the address it runs at with its line of the sources. The pencil at a row's end writes its line's statement over
 * (its label and comment kept), in the source, once the program assembles with it; the dot is the line's breakpoint.
 * Debug in the whole C64 puts the live column in its place.
 */
export function DriveBuiltCode(p: DriveBuiltProps) {
  const side = useRef<HTMLElement | null>(null);
  // the row being written over (where its bytes are in the program), what is typed and why it was not written
  const [editing, setEditing] = useState<{ at: number; text: string; why: string | null } | null>(null);
  useEffect(() => { if (p.stale) setEditing(null); }, [p.stale]);
  const { width, setWidth } = columnWidth(p.widthKey ?? WIDTH_KEY, side, p.rowWidth);
  const bytes = p.blocks.reduce((n, b) => n + b.len, 0), one = p.blocks.length === 1 ? p.blocks[0] : null;
  const range = (b: AsmDriveBlock) => `$${h4(b.run)}-$${h4((b.run + b.len - 1) & 0xffff)}`;
  const write = (r: AsmDriveRow) => {
    if (!editing) return;
    const why = p.onEdit(r, editing.text);
    if (why) setEditing({ ...editing, why }); else setEditing(null);
  };
  return (
    <>
      <Splitter dir="v" className="reasm-drive-split" label="Width of the drive's code" title="Drag: the width of the drive's code (double-click: as it was)" onDrag={dx => setWidth((side.current?.offsetWidth ?? width) - dx)} onReset={() => setWidth(WIDTH)} />
      <section className={cx('reasm-drive drv-built', p.stale && 'stale')} ref={side} style={{ flexBasis: width }} aria-label="Drive code, as built">
        <div className="reasm-drive-head">
          <WhereTag kind="live">1541</WhereTag>
          <span className="small reasm-drive-what" role="status" aria-label="The program's drive code"
            title={`The program's own drive code as it is built: the .pseudopc blocks (64tass: .logical) that run in the 1541's RAM ($0000-$07ff), as a fast loader's that it sends to the drive with M-W, a line for each statement at the address it runs at. The pencil at a line's end writes the line over in its source; Debug in the whole C64 runs it in drive 8, the drive then shown live here`}>
            Drive code: <b className="mono">{one ? range(one) : `${p.blocks.length} blocks`}</b> <span className="dim">{bytes.toLocaleString('en-US')} byte{bytes === 1 ? '' : 's'}, as built</span>
          </span>
          <span className="grow" />
          <button className="btn small ghost reasm-drive-x" aria-label="Close the drive's code" title={`Close the drive's code (${p.reopen} shows it again)`} onClick={p.onClose}>×</button>
        </div>
        {p.stale && <p className="drv-stale small" role="note">{p.stale}</p>}
        <DriveBreaks breaks={p.breaks} live={p.live} onBreak={p.onBreak} breakSaid={p.breakSaid} at={null} own toast={p.toast} />
        <div className="reasm-live-code reasm-drive-code">
          <table aria-label="The program's drive code"><tbody>
            {p.blocks.map(b => (
              <Fragment key={b.at}>
                <tr className="drv-block-head"><td colSpan={6} title={`${b.len.toLocaleString('en-US')} bytes the program has at $${h4(b.at)}-$${h4((b.at + b.len - 1) & 0xffff)}, that run at ${range(b)} in the drive`}>
                  <span className="mono">{range(b)}</span> <span className="dim">· at ${h4(b.at)} in the program</span></td></tr>
                {b.rows.map(r => {
                  const ed = editing?.at === r.at ? editing : null, bp = r.code ? p.rowBreak(r) : null;
                  const stmt = p.stale ? null : p.statementOf(r), where = `${r.file} line ${r.line}`;
                  return (
                    <tr key={r.at} className={cx('live-row drv-own', !r.code && 'data', ed && 'drv-editing')} onDoubleClick={() => { if (!ed) p.onSource(r.file, r.line); }}
                      title={ed ? undefined : `${where}, at $${h4(r.run)} in the drive ($${h4(r.at)} in the program): ${r.bytes.map(x => h2(x)).join(' ')}. Double-click: show the line in the editor`}>
                      <td className="live-bp">{bp && <button className={cx('live-bp-btn', bp.on && 'on', bp.off && 'off')} aria-pressed={bp.on} aria-label={`Drive breakpoint at $${h4(r.run)}`}
                        title={bp.on ? 'Remove the breakpoint' : `Set a breakpoint on ${where}: the whole C64 stops when the drive's CPU gets to it, once Debug runs the program`} onClick={() => p.onRowBreak(r)} onDoubleClick={e => e.stopPropagation()} />}</td>
                      <td className="live-adr">{h4(r.run)}</td>
                      <td className="live-bytes">{bytesText(r.bytes)}</td>
                      {ed ? <td className="live-text drv-edit-cell" colSpan={2}>
                        <input className={cx('drv-edit mono', ed.why && 'bad')} autoFocus value={ed.text} spellCheck={false} aria-label={`Write over ${where} at $${h4(r.run)}`} aria-invalid={!!ed.why}
                          title={`The line's statement: an instruction (lda #$01, or jmp with a name of the program's), a directive (.byte 1, 2) or bytes (a9 01, written as .byte). Enter puts it in ${where} in its place, the line's label and comment kept, when the program assembles with it; Esc leaves the line as it is`}
                          onChange={e => setEditing({ ...ed, text: e.target.value, why: null })} onBlur={() => setEditing(null)}
                          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); write(r); } else if (e.key === 'Escape') { e.preventDefault(); setEditing(null); } }} />
                        {ed.why && <div className="drv-edit-why small" role="alert">{ed.why}</div>}
                      </td> : <>
                        <td className="live-text drv-src">{p.textOf(r.file, r.line)}</td>
                        <td className="drv-src-at"><button className="drv-src-link" title={`Show ${where} in the editor`} onClick={() => p.onSource(r.file, r.line)} onDoubleClick={e => e.stopPropagation()}>{r.file.split('/').pop()}:{r.line}</button></td>
                      </>}
                      <td className="drv-act">{stmt != null && !ed && <button className="drv-edit-btn" aria-label={`Write over $${h4(r.run)} in ${r.file}`} title={`Write over this line: a statement typed in its place goes into ${where}, its label and comment kept`}
                        onClick={() => setEditing({ at: r.at, text: stmt, why: null })} onDoubleClick={e => e.stopPropagation()}><Icon name="pencil" size={11} /></button>}</td>
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody></table>
        </div>
      </section>
    </>
  );
}

/**
 * The re-assembler's: the column, between the listing and the debugger's panel, while the whole C64 is debugged and
 * following is on (`g.follow`). `rowWidth`: the width the listing, this and the panel share.
 */
export function ReasmDriveCode({ g, rowWidth }: { g: ReasmDebugger; rowWidth: () => number }) {
  useDebugLiveTick(g.busy);
  const d = g.d, c64 = d?.m instanceof AsmC64 ? d.m : null;
  if (!c64 || !g.follow) return null;
  const h = g.host;
  return <DriveCode c64={c64} busy={g.busy} breaks={h.driveBreaks} live={h.driveLive} onBreak={h.onDriveBreak} onStep={() => g.driveStep()} onRunTo={a => g.driveRunTo(a)}
    onClose={() => g.setFollow(false)} reopen="C64 + drive in the row of buttons" toast={h.toast} rowWidth={rowWidth}
    none="No 1541 is on the C64's serial bus in this run: it started with no disk in drive 8. Mount a disk image (File → Mount disk images) and it goes into the drive, with the 1541's DOS ROM of VICE (Settings → Toolchain)." />;
}
