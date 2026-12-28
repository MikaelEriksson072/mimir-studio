/* The status bar: the machine, the files, the cursor and its block, the memory configuration, the analysis and the
 * round-trip. Its items do what they show: the files open the Explorer's Files, the cursor Go to, the analysis time the
 * Analysis log, the messages their tab, the round-trip Verify and the assembler the toolchain settings. In an Assembler
 * project (spec 10.7, Statusraden) the caret's file and line stand in place of the files, and the program the check
 * assembles in place of the analysis: neither the files nor the analysis's log are the Assembler's. */
import type { ReactNode } from 'react';
import { ALL_PORTS, describePorts, h4, kindInfo, portName, portsOf, type Addr, type AnalysisResult, type Block } from '@mimir/core';
import { Icon, LVL_ICON } from '../lib/icons';
import { cx, fmtBytes } from '../lib/util';
import type { Sel, ToastKind } from '../lib/types';
import { useAssembler } from '../lib/assembler';
import { useAsmLink } from '../store/asmlink';

/** what the status bar's items do when clicked */
export interface StatusActions {
  onFiles: () => void; onGoto: () => void; onLog: () => void; onMessages: () => void; onVerify: () => void; onSettings: () => void; onSong?: () => void;
}

interface StatusBarProps {
  A: AnalysisResult; fileCount: number; cursor: Addr | null; curLabel: string | null; blk: Block | null; sel: Sel | null;
  renderMs: number; busy: boolean;
  /** the deep analysis is still running (the normal one is shown meanwhile) */
  deepBusy?: boolean;
  verify: { ok: boolean; kick: boolean | null } | null;
  /** an Assembler project (spec 10.7): what its sources are written for; it has no round-trip to verify. Null: another */
  asm?: 'kickass' | '64tass' | null;
  /** a SidTracker project (spec 10.11): the file of the song that is open, in place of all that is of a program. Null: another */
  song?: string | null;
  /** cycle counting on: the cycles of the counted range on its path */
  cycles?: number | null;
  /** the cartridge bank the cursor is in (13.9b); null without banks */
  bank?: number | null;
  /** the address the listing shows the cursor's byte at: another one in a view offset (spec 10.4) */
  shown?: Addr | null;
  /** the toasts of this run (the Messages tab), and the errors among them */
  messages: { count: number; errors: number };
  /** a notice shown here in place of a box in the window's corner (the re-assembler's debugger is on: the box would
   *  be over its panel); `id` tells one from the next. Null: none now */
  notice?: { id: string; msg: string; kind: ToastKind } | null;
  actions: StatusActions;
}

/** an item that does something: a button that looks like the others */
const Item = ({ onClick, title, className, children }: { onClick: () => void; title: string; className?: string; children: ReactNode }) =>
  <button type="button" className={cx('sb-item sb-btn', className)} title={title} onClick={onClick}>{children}</button>;

export function StatusBar({ A, fileCount, cursor, curLabel, blk, sel, renderMs, busy, deepBusy, verify, cycles, bank, shown, messages, notice = null, actions, asm, song }: StatusBarProps) {
  // the project's assembler (spec 11.8; an Assembler project's own, 10.7)
  const own = useAssembler() === '64tass', tass = asm ? asm === '64tass' : own;
  // an Assembler project's: the caret (its file and line, the lines selected) and the program the last check that
  // assembled made (its bytes and where they are)
  const caret = useAsmLink(s => s.caret), lines = useAsmLink(s => s.selection), prog = useAsmLink(s => s.check);
  const span = (r: { start: Addr; end: Addr }) => r.end - r.start > 1 ? `$${h4(r.start)}–$${h4(r.end - 1)}` : `$${h4(r.start)}`;
  if (song != null) return (
    <footer className="statusbar">
      <Item title="The song that is open in the project: show SidTracker" onClick={() => actions.onSong?.()}><Icon name="music" size={12} />{song}</Item>
      <span className="grow" />
      {messages.count > 0 && <Item className={cx('hide-narrow', messages.errors > 0 && 'sb-err')} title={`Show the messages of this run (${messages.count}) in the Messages tab`} onClick={actions.onMessages}>
        <Icon name={messages.errors ? 'err' : 'info'} size={12} />{messages.count}</Item>}
    </footer>
  );
  // the memory configuration the instruction at the cursor runs with
  const port = cursor != null && A.mcfg ? A.mcfg.port[A.codeOwner[cursor] >= 0 ? A.codeOwner[cursor] : cursor] : 0;
  return (
    <footer className="statusbar">
      <span className="sb-item"><Icon name="chip" size={13} />6510 · PAL</span>
      {asm ? caret && <span className="sb-item hide-narrow" title="The caret in the Assembler: its file and line (the lines selected)"><Icon name="code" size={12} />{caret.file} · {lines && lines.to > lines.from ? `lines ${lines.from}–${lines.to}` : `line ${caret.line}`}</span>
        : <Item className="hide-narrow" title="Show the files in the Explorer" onClick={actions.onFiles}>{fileCount} file{fileCount === 1 ? '' : 's'} · {fmtBytes(A.stats.total)}</Item>}
      {cursor != null && <Item className="mono" title="Go to an address, label or range (G)" onClick={actions.onGoto}>{bank != null ? `bank ${bank} · ` : ''}{shown != null && shown !== cursor ? `$${h4(shown)} (loaded at $${h4(cursor)})` : `$${h4(cursor)}`}{curLabel ? ` · ${curLabel}` : ''}{blk ? ` · ${kindInfo(blk.type).label}` : ''}</Item>}
      {port > 0 && <span className="sb-item mono hide-narrow" title={`Memory configuration here: ${describePorts(port, (A.spaces?.find(s => cursor != null && s.space === Math.floor(cursor / 0x10000))?.cart) ?? A.mcfg?.cart)}`}>$01 {port === ALL_PORTS ? '?' : portsOf(port).map(portName).join('/')}</span>}
      {sel && sel.multi && <span className="sb-item mono hide-narrow">sel ${h4(sel.start)}–${h4(sel.end - 1)} ({sel.end - sel.start} B)</span>}
      {cycles != null && <span className="sb-item mono" title="Cycles of the selection (or the code block at the cursor) on the path in the Cycles section">{cycles} cycles</span>}
      <span className="sb-notice-wrap" role="status">{notice && <button key={notice.id} type="button" className={cx('sb-item sb-btn sb-notice', `t-${notice.kind}`)} onClick={actions.onMessages}
        title={`${notice.msg}\n\nSaid here while the program is debugged, where it covers nothing of the debugger. A click shows the messages of this run in the Messages tab`}>
        <Icon name={LVL_ICON[notice.kind] || 'info'} size={12} /><span className="sb-notice-msg">{notice.msg}</span></button>}</span>
      <span className="grow" />
      {messages.count > 0 && <Item className={cx('hide-narrow', messages.errors > 0 && 'sb-err')} title={`Show the messages of this run (${messages.count}${messages.errors ? `, ${messages.errors} error${messages.errors === 1 ? '' : 's'}` : ''}) in the Messages tab`} onClick={actions.onMessages}>
        <Icon name={messages.errors ? 'err' : 'info'} size={12} />{messages.count}</Item>}
      {asm ? prog?.ok && <span className="sb-item mono hide-narrow" title={`The program the last check that assembled made: ${prog.bytes} byte${prog.bytes === 1 ? '' : 's'} at ${prog.ranges.map(r => `$${h4(r.start)}-$${h4(r.end - 1)}`).join(', ')}${prog.entry != null ? `; a run starts at $${h4(prog.entry)}` : ''}`}>
          {fmtBytes(prog.bytes)}{prog.ranges.length ? ` · ${span({ start: Math.min(...prog.ranges.map(r => r.start)), end: Math.max(...prog.ranges.map(r => r.end)) })}` : ''}{prog.entry != null ? ` · starts $${h4(prog.entry)}` : ''}</span>
        : <Item className="hide-narrow" title="Show the Analysis log" onClick={actions.onLog}>{busy ? 'analysing…' : `analysis ${A.stats.ms.toFixed(1)} ms · render ${renderMs.toFixed(1)} ms (worker)${deepBusy ? ' · deep analysis…' : ''}`}</Item>}
      {!asm && <Item className={cx(verify && (verify.ok ? 'ok' : 'bad'))} title="Verify the round-trip: assemble the source and compare it with the files (F7)" onClick={actions.onVerify}>
        {verify ? (verify.ok ? `✓ round-trip verified${verify.kick ? ` with ${tass ? '64tass' : 'KickAss.jar'}` : ''}` : '✗ round-trip failed') : 'round-trip not verified'}
      </Item>}
      <Item className="hide-narrow" title={asm ? 'Settings → Assembler project: the language its sources are written in (Kick Assembler or 64tass), the main file, the arguments' : tass ? 'Settings: the toolchain (64tass, VICE) and the assembler (Assembler output)' : 'Settings: the toolchain (Java, KickAss.jar, VICE) and the assembler (Assembler output)'} onClick={actions.onSettings}>{tass ? '64tass 1.57' : 'Kick Assembler 5.x'}</Item>
    </footer>
  );
}
