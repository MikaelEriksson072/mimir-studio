/* The script debugger's panel (spec 10.3): where the run is (the script's line, or the program's code it called), the
 * 6510's registers and flags (those the last step changed are marked), the instructions from the program counter on,
 * the watch list as the run has it now (what the last step changed marked), and the stack from its top down to the
 * stack pointer, with the return addresses said. */
import { disassembleBytes, h2, h4, namesWith, type Addr, type ScriptCheck, type ScriptMachine, type StackEntry } from '@mimir/core';
import { createContext, useContext, useState } from 'react';
import { cx } from '../lib/util';

/** the registers as they were before the last step, to mark what it changed */
export interface DebugRegs { pc: number; a: number; x: number; y: number; s: number; p: number }

/** what the panel shows of a machine: a script's (ScriptMachine), or the Assembler's in the whole C64 (AsmC64) */
export type DebugMachine = Pick<ScriptMachine, 'inScript' | 'lineAt' | 'callLine' | 'peek' | 'stack' | 'instructions' | 'cycles'> & { cpu: Pick<ScriptMachine['cpu'], 'pc' | 'a' | 'x' | 'y' | 's' | 'p'>; check: Pick<ScriptCheck, 'labels'> };

export const regsOf = (m: DebugMachine): DebugRegs => ({ pc: m.cpu.pc, a: m.cpu.a, x: m.cpu.x, y: m.cpu.y, s: m.cpu.s, p: m.cpu.p });

const $2 = (v: number) => '$' + h2(v), $4 = (v: number) => '$' + h4(v);
const FLAGS: [string, number, string][] = [['N', 0x80, 'negative'], ['V', 0x40, 'overflow'], ['-', 0x20, 'always set'], ['B', 0x10, 'break'], ['D', 0x08, 'decimal mode'], ['I', 0x04, 'interrupts off'], ['Z', 0x02, 'zero'], ['C', 0x01, 'carry']];

/** an address by its name (the program's, the hardware's, the script's own labels are lines), else $xxxx */
const named = (a: Addr, names: ReadonlyMap<Addr, string>) => names.get(a) ?? $4(a);

/** Where the run is, in words: the script's line, or the program's code with the line of the script that called it.
 *  `lineOf` (the Assembler's): an address's file and line, for a run whose code is the sources'; `via`, at no line of
 *  them: the line of the sources it is running for, in words (the JSR's, or the line an interrupt came before). */
export function whereText(m: DebugMachine, names: ReadonlyMap<Addr, string>, lineOf?: (a: Addr) => string | null, via?: string | null): string {
  const pc = m.cpu.pc, line = m.lineAt();
  if (lineOf) { const l = lineOf(pc); return l ? `${l} (${$4(pc)})` : `At ${named(pc, names)}${names.has(pc) ? ` (${$4(pc)})` : ''}, ${via ?? 'where no line of the sources is'}`; }
  if (m.inScript) return line ? `Line ${line} ($${h4(pc)})` : `The script's memory at ${$4(pc)}`;
  const call = m.callLine();
  return `In the program at ${named(pc, names)}${names.has(pc) ? ` (${$4(pc)})` : ''}${call ? `, called from line ${call}` : ''}`;
}

function StackRow({ e, top, names, lineAt, lineOf }: { e: StackEntry; top: boolean; names: ReadonlyMap<Addr, string>; lineAt: (a: Addr) => number | null; lineOf?: (a: Addr) => string | null }) {
  let note = '';
  if (e.ret) {
    if (e.ret.by === 'start') note = 'the end of the run (the return of its SYS)';
    // (with a cartridge in the C64: of the bank the call was made in)
    else if (lineOf) { const l = lineOf(e.ret.from != null ? e.ret.from - (e.ret.from & 0xffff) + e.ret.to : e.ret.to); note = `${e.ret.by === 'interrupt' ? 'the interrupt\'s return to' : 'return to'} ${l ? `${l} (${$4(e.ret.to)})` : named(e.ret.to, names)}`; }
    else {
      const line = e.ret.by === 'script' ? lineAt(e.ret.to) : null;
      note = `return to ${line ? `line ${line} (${$4(e.ret.to)})` : named(e.ret.to, names)}, from ${e.ret.by === 'script' ? 'the script' : e.ret.by === 'interrupt' ? 'an interrupt' : 'the program'}`;
    }
  }
  return (
    <tr className={cx(top && 'top', (e.ret || e.low || e.flags) && 'ret')}>
      <td className="mono">{$4(e.addr)}</td>
      <td className="mono">{h2(e.value)}</td>
      <td className="dbg-note">{e.ret ? <>↩ {note}</> : e.low ? '' : e.flags ? 'the flags (P) the interrupt pushed' : 'pushed'}{top && <span className="dbg-sp">← S</span>}</td>
    </tr>
  );
}

/** a number as typed: $hex, %binary or decimal (null: none of them) */
const plainNumber = (t: string): number | null => { const u = t.trim(); return /^\$[0-9a-f]+$/i.test(u) ? parseInt(u.slice(1), 16) : /^%[01]+$/.test(u) ? parseInt(u.slice(1), 2) : /^[0-9]+$/.test(u) ? parseInt(u, 10) : null; };

/** A value of the panel that can be changed (a debugger stopped): a click makes it a field, Enter takes what is typed
 *  (`parse` reads it, `max` is the most it may be), Esc or leaving the field leaves it as it was. */
export function DebugValue({ text, label, max, parse = plainNumber, onSet }: { text: string; label: string; max: number; parse?: (t: string) => number | null; onSet: (v: number) => void }) {
  const [v, setV] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  if (v == null) return <button className="dbg-edit" aria-label={label} title={`${label}: click to change it`} onClick={() => { setBad(false); setV(text); }}>{text}</button>;
  return <input className={cx('dbg-edit-in mono', bad && 'bad')} aria-label={label} aria-invalid={bad} autoFocus value={v} spellCheck={false} size={Math.max(4, v.length + 1)}
    onFocus={e => e.target.select()} onChange={e => { setBad(false); setV(e.target.value); }} onBlur={() => setV(null)}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.key === 'Escape') { setV(null); return; }
      if (e.key !== 'Enter') return;
      const n = parse(v);
      if (n == null || n < 0 || n > max) { setBad(true); return; }
      onSet(n); setV(null);
    }} />;
}

/** The panel's sections that fold (the re-assembler's debugger): the ones closed now, and one switched. With no
 *  provider a section is a plain heading over what it has, always there. */
export interface DebugFolds { closed: ReadonlySet<string>; toggle: (id: string) => void }
export const DebugFoldsCtx = createContext<DebugFolds | null>(null);

/** A section of the panel under its heading (`count`: beside the title, small); where the panel's sections fold, the
 *  heading is a button that closes and opens it. */
export function DebugSection({ id, title, count, children }: { id: string; title: string; count?: React.ReactNode; children: React.ReactNode }) {
  const f = useContext(DebugFoldsCtx);
  const more = count != null ? <> <span className="muted small">{count}</span></> : null;
  if (!f) return <><h4>{title}{more}</h4>{children}</>;
  const open = !f.closed.has(id);
  return (
    <>
      <h4 className="dbg-fold"><button type="button" aria-expanded={open} onClick={() => f.toggle(id)} title={open ? `Fold ${title} away` : `Show ${title}`}><span className="dbg-fold-mark" aria-hidden="true">{open ? '▾' : '▸'}</span>{title}{more}</button></h4>
      {open && children}
    </>
  );
}

/** `lineOf`: an address's file and line (the Assembler's run, whose code is the sources'); `atBp` then names the
 *  breakpoint's file and line, `via` the line of the sources a run at no line of them is running for (whereText);
 *  `where`: where the run is, in words, in place of whereText's (the re-assembler's run, whose code is the listing's);
 *  `note`: why it stopped when not on a breakpoint (an access of memory that stops it), `more`: what comes after the
 *  watches (the stops on access); `onReg`: the registers and the flags can be changed (a click on a value, on a
 *  flag), `parse` reads what is typed for one (names too, for the PC); `dense`: the registers on two lines (their
 *  values in decimal and binary are in the tooltips) and where the run is on one line, cut short (a click shows all
 *  of it), for a panel that shares a small window with the listing */
export function DebugPanel({ m, prev, names: program, busy, running = 'Running…', atBp = null, watch = null, lineOf, via = null, where, note = null, more = null, onReg, parse, dense = false }: { m: DebugMachine; prev: DebugRegs | null; names: ReadonlyMap<Addr, string>; busy: boolean; running?: string; atBp?: number | string | null; watch?: React.ReactNode; lineOf?: (a: Addr) => string | null; via?: string | null; where?: string; note?: string | null; more?: React.ReactNode; onReg?: (reg: keyof DebugRegs, value: number) => void; parse?: (t: string) => number | null; dense?: boolean }) {
  const [whole, setWhole] = useState(false);
  const r = regsOf(m);
  // the script's code names its own addresses by its own labels, the program's code by the program's names
  const names = m.inScript && m.check.labels.size ? namesWith(program, m.check.labels) : program;
  const chg = (k: keyof DebugRegs) => !!prev && prev[k] !== r[k];
  const set = !busy ? onReg : undefined;
  /** a register's value: a field to change it when the registers can be */
  const val = (k: keyof DebugRegs, label: string, text: string) => (set ? <DebugValue text={text} label={`Register ${label}`} max={k === 'pc' ? 0xffff : 0xff} parse={k === 'pc' ? parse : undefined} onSet={v => set(k, v)} /> : text);
  const reg = (k: 'a' | 'x' | 'y', label: string) => (
    <tr className={cx(chg(k) && 'chg')}><th>{label}</th><td className="mono">{val(k, label, $2(r[k]))}</td><td className="mono dim">{r[k]}</td><td className="mono dim">%{r[k].toString(2).padStart(8, '0')}</td></tr>
  );
  const bytes = Array.from({ length: 24 }, (_, i) => m.peek(r.pc + i));
  const next = disassembleBytes(bytes, r.pc, names).slice(0, 4);
  const stack = m.stack();
  const lineAt = (a: Addr) => m.lineAt(a);
  const flags = FLAGS.map(([f, bit, what]) => (set && bit !== 0x20
    ? <button key={f} className={cx('dbg-flag dbg-flag-set', (r.p & bit) !== 0 && 'on', !!prev && ((prev.p ^ r.p) & bit) !== 0 && 'chg')} aria-pressed={(r.p & bit) !== 0} aria-label={`Flag ${f}`} title={`${f}: ${what}, ${r.p & bit ? 'set' : 'clear'} (a click changes it)`} onClick={() => set('p', r.p ^ bit)}>{f}</button>
    : <span key={f} className={cx('dbg-flag', (r.p & bit) !== 0 && 'on', !!prev && ((prev.p ^ r.p) & bit) !== 0 && 'chg')} title={`${f}: ${what}, ${r.p & bit ? 'set' : 'clear'}`}>{f}</span>));
  const stackText = r.s === 0xff ? 'the stack is empty' : `the stack: ${$4(0x101 + r.s)}–$01ff`;
  /** a register of the dense panel: its name and its value, what it is in decimal and binary in the tooltip */
  const cell = (k: 'a' | 'x' | 'y' | 's', label: string) => (
    <><th className={cx(chg(k) && 'chg')}>{label}</th><td className={cx('mono', chg(k) && 'chg')} title={k === 's' ? `S = ${$2(r.s)}: ${stackText}` : `${label} = ${$2(r[k])} = ${r[k]} = %${r[k].toString(2).padStart(8, '0')}`}>{val(k, label, $2(r[k]))}</td></>
  );
  const whereNow = busy ? running : where ?? whereText(m, names, lineOf, via);
  return (
    <aside className={cx('scr-debug', dense && 'dense')} aria-label="Debugger">
      {dense
        ? <div className={cx('dbg-where', !whole && 'one')} role="status" title={whole ? 'A click shows it on one line' : `${whereNow} (a click shows all of it)`} onClick={() => setWhole(w => !w)}>{whereNow}</div>
        : <div className="dbg-where" role="status">{whereNow}</div>}
      {!busy && atBp != null && <div className="dbg-bp" role="note"><span className="dbg-bp-dot" />Stopped at the breakpoint on {typeof atBp === 'string' ? atBp : `line ${atBp}`}</div>}
      <div className="dbg-count muted small">{m.instructions.toLocaleString('en-US')} instruction{m.instructions === 1 ? '' : 's'} · {m.cycles.toLocaleString('en-US')} cycles</div>
      {dense ? (
        <table className="dbg-regs dense" aria-label="Registers">
          <tbody>
            <tr><th className={cx(chg('pc') && 'chg')}>PC</th><td className={cx('mono', chg('pc') && 'chg')} title={names.has(r.pc) ? `PC = ${$4(r.pc)}: ${names.get(r.pc)}` : undefined}>{val('pc', 'PC', $4(r.pc))}</td>{cell('a', 'A')}{cell('x', 'X')}{cell('y', 'Y')}{cell('s', 'S')}</tr>
            <tr><th className={cx(chg('p') && 'chg')}>P</th><td className={cx('mono', chg('p') && 'chg')}>{val('p', 'P', $2(r.p))}</td><td className="dbg-flags" aria-label="Flags">{flags}</td><td className="dbg-pc-name mono dim" title={names.get(r.pc) ? `The PC is at ${names.get(r.pc)}` : undefined}>{names.get(r.pc) ?? ''}</td></tr>
          </tbody>
        </table>
      ) : (
        <table className="dbg-regs" aria-label="Registers">
          <tbody>
            <tr className={cx(chg('pc') && 'chg')}><th>PC</th><td className="mono" colSpan={3}>{val('pc', 'PC', $4(r.pc))}{names.has(r.pc) ? <span className="dim"> {names.get(r.pc)}</span> : null}</td></tr>
            {reg('a', 'A')}{reg('x', 'X')}{reg('y', 'Y')}
            <tr className={cx(chg('s') && 'chg')}><th>S</th><td className="mono">{val('s', 'S', $2(r.s))}</td><td className="mono dim" colSpan={2}>{stackText}</td></tr>
            <tr className={cx(chg('p') && 'chg')}><th>P</th><td className="mono">{val('p', 'P', $2(r.p))}</td><td colSpan={2} className="dbg-flags" aria-label="Flags">{flags}</td></tr>
          </tbody>
        </table>
      )}
      {!busy && atBp == null && note && <div className="dbg-bp" role="note"><span className="dbg-bp-dot" />{note}</div>}
      {watch && <DebugSection id="watch" title="Watch">{watch}</DebugSection>}
      {more}
      <DebugSection id="stack" title="Stack" count={`${0xff - r.s} byte${0xff - r.s === 1 ? '' : 's'}`}>
        <table className="dbg-stack" aria-label="Stack">
          <tbody>{stack.map((e, i) => <StackRow key={e.addr} e={e} top={i === stack.length - 1} names={names} lineAt={lineAt} lineOf={lineOf} />)}</tbody>
        </table>
      </DebugSection>
      <DebugSection id="next" title="Next">
        <ol className="dbg-next mono" aria-label="Next instructions">
          {next.map((l, i) => <li key={l.a} className={cx(i === 0 && 'cur')}><span className="dbg-pc">{i === 0 ? '▶' : ''}</span><span className="dim">{$4(l.a)}</span> {l.text}{lineOf ? (lineOf(l.a) ? <span className="dim"> · {lineOf(l.a)}</span> : null) : m.inScript && m.lineAt(l.a) ? <span className="dim"> · line {m.lineAt(l.a)}</span> : null}</li>)}
        </ol>
      </DebugSection>
    </aside>
  );
}
