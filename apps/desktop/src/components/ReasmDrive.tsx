/* The drive's code beside the listing while the whole C64 is debugged (spec 13.2c: the C64's and the drive's code
 * followed side by side). The 1541 runs behind the C64 and is caught up with it at each stop, so its CPU stands where
 * a real drive's would be at the C64's cycle: a step of the C64's moves it on by the same time. The column shows the
 * drive's registers, the part of its memory its PC is in (its own code in RAM, a part of the DOS), the head, the motor
 * and the LED, the serial bus's three lines with who pulls each low, and its memory around the PC read as code (core's
 * driveLiveLines: made to agree with the instructions that ran), the line that runs next marked and the lines that
 * ran since it was drawn last lit. While the program runs it is read again each frame, the lines staying where they
 * are while the PC is among them.
 *
 * Breakpoints in the drive's code (the project's, Project.driveBreaks): the dot before a line sets one, and the row
 * under the bus lists them all, with a field for an address that is not shown (a loader's code at $0500 before it is
 * sent). The whole C64 stops when the drive's CPU gets to one, before its instruction runs (AsmC64.setDriveStops), and
 * a double-click on a line runs on until the drive gets to it. Step in the column's head (Ctrl+Alt+F8) is a step of
 * the drive's alone: one instruction of its CPU, the C64 following in time (AsmC64.driveStep). */
import { useEffect, useRef, useState } from 'react';
import { AsmC64, busLineText, driveLiveLines, driveNow, h2, h4, type BusLine, type DriveNow } from '@mimir/core';
import { cx, store } from '../lib/util';
import { Icon } from '../lib/icons';
import { keepInView, useRanSince } from '../lib/livecode';
import { Splitter } from './Splitter';
import { useDebugTick, WhereTag, type ReasmDebugger } from './ReasmDebug';

/** the column's width, as it was dragged (kept) */
const WIDTH_KEY = 'kr.reasmDriveW';
const WIDTH = 400, WIDTH_MIN = 220;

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

/**
 * The column, between the listing and the debugger's panel, while the whole C64 is debugged and following is on
 * (`g.follow`). `rowWidth`: the width the listing, this and the panel share.
 */
export function ReasmDriveCode({ g, rowWidth }: { g: ReasmDebugger; rowWidth: () => number }) {
  useDebugTick();
  const d = g.d, c64 = d?.m instanceof AsmC64 ? d.m : null, on = !!c64 && g.follow;
  // (caught up with the C64 at each stop: ReasmDebug's stopped; as the program runs, at its last raster line)
  const drive = on ? c64!.m.drive : null;
  const now = drive ? driveNow(drive) : null;
  const row = useRef<HTMLTableRowElement | null>(null), box = useRef<HTMLDivElement | null>(null), side = useRef<HTMLElement | null>(null);
  const ranSince = useRanSince(drive, drive ? drive.cycles : 0, drive?.ran?.times ?? null);
  // the registers as they were at the stop before this one (kept at the stops only: a run going on marks nothing)
  const regs = useRef<{ of: object | null; cycles: number; was: Regs | null; cur: Regs | null }>({ of: null, cycles: 0, was: null, cur: null });
  if (drive && now && !g.busy && (regs.current.of !== drive || regs.current.cycles !== drive.cycles)) {
    const r = regs.current;
    regs.current = { of: drive, cycles: drive.cycles, was: r.of === drive ? r.cur : null, cur: { pc: now.pc, a: now.a, x: now.x, y: now.y, s: now.s, p: now.p } };
  }
  const pc = now?.pc ?? -1, busy = g.busy;
  useEffect(() => { keepInView(row.current, box.current); }, [pc, busy, on]);
  const [typed, setTyped] = useState('');
  if (!on) return null;
  const { driveBreaks, driveLive, onDriveBreak } = g.host, breaks = [...driveBreaks].sort((a, b) => a - b);
  // (the breakpoint in its code the run met: it stands at it, before its instruction; not where a run on to a line
  // ended, which has none)
  const hit = busy ? null : c64!.driveHit, atBreak = !!hit && !hit.late && hit.pc === pc && driveLive.has(pc);
  const addTyped = () => {
    const a = typedAddr(typed);
    if (a == null) { g.host.toast(`"${typed.trim()}" is not an address of the drive's memory: four hex digits, as 0500 or $eb22`, 'warn'); return; }
    setTyped('');
    if (!driveBreaks.has(a)) onDriveBreak(a);
  };
  const setWidth = (w: number) => { const px = Math.round(Math.max(WIDTH_MIN, Math.min(rowWidth() - 420, w))); store.set(WIDTH_KEY, px); if (side.current) side.current.style.flexBasis = `${px}px`; };
  const width = Math.max(WIDTH_MIN, store.get<number>(WIDTH_KEY, WIDTH) || WIDTH);
  const lines = drive ? driveLiveLines(drive) : [];
  const was = busy ? null : regs.current.was;
  const chg = (k: keyof Regs) => !!was && !!now && was[k] !== now[k];
  const reg = (k: 'a' | 'x' | 'y' | 's', label: string) => <><th className={cx(chg(k) && 'chg')}>{label}</th><td className={cx('mono', chg(k) && 'chg')} title={now ? `${label} = $${h2(now[k])} = ${now[k]} = %${now[k].toString(2).padStart(8, '0')}` : undefined}>{now ? h2(now[k]) : '--'}</td></>;
  const own = now?.part === 'own';
  const what = !now ? '' : now.jammed ? 'its CPU is jammed: an instruction that stops it ran' : `${now.where}${now.routine ? `: ${now.routine}` : ''}`;
  return (
    <>
      <Splitter dir="v" className="reasm-drive-split" label="Width of the drive's code" title="Drag: the width of the drive's code (double-click: as it was)" onDrag={dx => setWidth((side.current?.offsetWidth ?? width) - dx)} onReset={() => setWidth(WIDTH)} />
      <section className="reasm-drive" ref={side} style={{ flexBasis: width }} aria-label="Drive code, live">
        <div className="reasm-drive-head">
          <WhereTag kind={own ? 'live' : 'rom'}>1541</WhereTag>
          <span className="small reasm-drive-what" role="status" aria-label="Where the drive's CPU is" title={now ? `Drive 8's CPU is at $${h4(now.pc)}, in ${what}. It is caught up with the C64 at each stop: where a real 1541's CPU is at the C64's cycle` : undefined}>
            {now ? <>Drive 8{busy ? ', live' : ''}: <b className="mono">${h4(now.pc)}</b> <span className="dim">{what}</span>{atBreak && <span className="drv-at-break"> · at its breakpoint</span>}</> : 'Drive 8'}
          </span>
          <span className="grow" />
          {drive && <button className="btn small ghost reasm-drive-step" disabled={busy} aria-label="Step the drive" onClick={() => g.driveStep()}
            title="Step the drive alone (Ctrl+Alt+F8): one instruction of the 1541's CPU, or an interrupt it takes. The C64 follows in time: it runs none of its own instructions, or the few until the drive's is due"><Icon name="stepin" size={13} /><span className="lbl">Step</span></button>}
          <button className="btn small ghost reasm-drive-x" aria-label="Close the drive's code" title="Close the drive's code (C64 + drive in the row of buttons shows it again)" onClick={() => g.setFollow(false)}>×</button>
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
          <div className="reasm-drive-bps small" role="group" aria-label="Breakpoints in the drive's code">
            <span className="drv-bps-name" title="Breakpoints in the drive's code, kept with the project: the whole C64 stops when the 1541's CPU gets to one, before the instruction there runs. Click the dot before a line of the code, or type an address that is not shown (a loader's code before it is sent to the drive)">Breakpoints</span>
            {breaks.map(a => (
              <span key={a} className={cx('drv-bp', atBreak && a === pc && 'at', !driveLive.has(a) && 'off')} title={driveLive.has(a) ? undefined : 'Switched off in the list of breakpoints: the drive runs past it'}>
                <span className="mono">${h4(a)}</span>
                <button className="drv-bp-x" aria-label={`Remove the drive's breakpoint at $${h4(a)}`} title={`Remove the breakpoint at $${h4(a)}`} onClick={() => onDriveBreak(a)}>×</button>
              </span>
            ))}
            <input className="drv-bp-add mono" value={typed} spellCheck={false} maxLength={6} placeholder="$0500" aria-label="Address of a new breakpoint in the drive's code" title="An address of the drive's memory, in hex: Enter sets a breakpoint there"
              onChange={e => setTyped(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') addTyped(); else if (e.key === 'Escape') setTyped(''); }} />
          </div>
          <div className="reasm-live-code reasm-drive-code" ref={box}>
            <table aria-label="The drive's memory as code"><tbody>
              {lines.map(l => { const bp = !l.data && driveBreaks.has(l.a); return (
                <tr key={l.a} ref={l.a === now.pc ? row : undefined} className={cx('live-row', l.a === now.pc && 'at-pc', l.a === now.pc && bp && driveLive.has(l.a) && 'at-pc-bp', l.data && 'data', l.ran && 'ran', !l.data && ranSince(l.a) && 'lit')}
                  onDoubleClick={() => { if (!l.data && l.a !== now.pc && !busy) g.driveRunTo(l.a); }}
                  title={l.data ? undefined : l.a === now.pc ? `The drive's CPU runs this instruction next${l.times ? ` (it ran ${l.times.toLocaleString('en-US')} time${l.times === 1 ? '' : 's'})` : ''}` : `${l.times ? `Ran ${l.times.toLocaleString('en-US')} time${l.times === 1 ? '' : 's'}` : 'Has not run'}${busy ? '' : '. Double-click: run on until the drive gets to this instruction'}`}>
                  <td className="live-bp">{!l.data && <button className={cx('live-bp-btn', bp && 'on', bp && !driveLive.has(l.a) && 'off')} aria-pressed={bp} aria-label={`Drive breakpoint at $${h4(l.a)}`} title={bp ? 'Remove the breakpoint' : 'Set a breakpoint here: the whole C64 stops when the drive\'s CPU gets to this instruction'} onClick={() => onDriveBreak(l.a)} onDoubleClick={e => e.stopPropagation()} />}</td>
                  <td className="live-adr">{h4(l.a)}</td>
                  <td className="live-bytes">{l.bytes.map(b => h2(b)).join(' ')}</td>
                  <td className={cx('live-text', l.ill && 'ill')}>{l.text}</td>
                  <td className="drv-note">{l.note ?? ''}</td>
                </tr>
              ); })}
            </tbody></table>
          </div>
        </> : <p className="reasm-drive-none small muted" role="note">No 1541 is on the C64's serial bus in this run: it started with no disk in drive 8. Mount a disk image (File → Mount disk images) and it goes into the drive, with the 1541's DOS ROM of VICE (Settings → Toolchain).</p>}
      </section>
    </>
  );
}
