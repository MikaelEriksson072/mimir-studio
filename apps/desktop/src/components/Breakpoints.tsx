/* The list of breakpoints (spec 13.2e): every place Mimir's debugger stops at, in a tab of the bottom panel
 * (Ctrl+Alt+B). The breakpoints on instructions, the watchpoints (spec 13.2f) and the breakpoints in the 1541's code,
 * each with a name of the user's, a switch that turns it off without removing it, its place in words, its condition
 * and, while the program is debugged, how many times the run was there. A click on the address shows the place, the
 * name is written in the row, and the rows take the keyboard: Enter goes there, Space switches, F2 names, Del removes.
 *
 * A watchpoint is memory that is watched, a byte or a range: its row has the bytes as they are now (the ones the last
 * step changed marked, a single byte changed with a click while the run stands), what of it stops the run (a write, a
 * read, either, a change of its value, or nothing: watched only) with a condition on the value, and while the program
 * is debugged the times it was read and written and the instruction that wrote it last.
 *
 * A square of the C64's screen that is watched (spec 13.2g) is a row too: where it is, what of it stops the run (a
 * write to a byte its picture is drawn from, the frame in which its picture changed, or nothing), and while the whole
 * C64 is debugged the bytes it is drawn from, the instruction that wrote one of them last, and the times its picture
 * changed. */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { BREAK_NAME_MAX, SCREEN_ONS, WATCH_ONS, breakMatches, breakSpan, condText, h2, h4, screenOnSentence, screenOnText, screenSourceText, screenSquareText, watchByteText, watchOnText, type Addr, type BreakKind, type BreakRow, type ScreenOn, type ScreenSeen, type ScreenSource, type WatchOn, type WatchSeen } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import type { MenuItem } from '../lib/types';
import { useDebugSlowTick } from './ReasmDebug';
import { DebugValue } from './ScriptDebug';

/** the kinds a stop typed into the list can be (`watch`: a watchpoint that never stops) */
export type BreakAddKind = 'code' | 'write' | 'read' | 'access' | 'change' | 'watch' | 'drive';

export interface BreakpointsPanelProps {
  rows: BreakRow[];
  /** a row's address as the listing writes it (a cartridge's bank with it), its place in words (`loop+3`) and the
   *  instruction or the bytes there (null: the listing does not have the address) */
  addrText: (r: BreakRow) => string;
  whereOf: (r: BreakRow) => string;
  codeOf: (r: BreakRow) => string | null;
  /** the listing's cursor is on the row's place */
  atCursor: (r: BreakRow) => boolean;
  /** a watchpoint's first bytes as they are now: the machine's while the program is debugged, else the program's as it
   *  is loaded (null: memory the program does not have, known only in a run) */
  bytesOf: (r: BreakRow) => number[] | null;
  /** why a watchpoint's condition cannot be read (null: it can) */
  condError: (r: BreakRow) => string | null;
  /** an address in words, for the instruction that wrote a watchpoint last */
  nameOf: (a: Addr) => string;
  /** Mimir's debugger, while it is on: whether it runs, the row the run stands at, the times the run was at a
   *  breakpoint, whether a condition holds as the machine stands, what a byte was before the last step, and what the
   *  run saw of a watchpoint */
  dbg: { busy: boolean; at: (r: BreakRow) => boolean; hits: (r: BreakRow) => number; condNow: (r: BreakRow) => { holds: boolean; error?: string } | null; was: (a: Addr) => number | undefined; seen: (r: BreakRow) => WatchSeen | undefined;
    /** a watched square of the screen: what the run saw of it and the bytes it is drawn from (null: nothing is known, no whole C64 is debugged) */
    shot: (r: BreakRow) => { seen: ScreenSeen | undefined; src: ScreenSource[] } | null } | null;
  /** the list was asked for (Ctrl+Alt+B): its rows take the keyboard */
  focusReq: number;
  onGo: (r: BreakRow) => void;
  onName: (r: BreakRow, name: string) => void;
  onSwitch: (rows: BreakRow[], on: boolean) => void;
  onRemove: (rows: BreakRow[]) => void;
  onCond: (r: BreakRow) => void;
  /** a watchpoint: what of it stops the run */
  onWatchOn: (r: BreakRow, on: WatchOn) => void;
  /** a watched square of the screen: what of it stops the run */
  onScreenOn: (r: BreakRow, on: ScreenOn) => void;
  /** a watchpoint of one byte: on the debugger's own watch list (beside the registers) too, or off it */
  onListed: ((r: BreakRow) => void) | null;
  /** a number as typed for a watched byte ($hex, %binary, decimal; null: not one), and the byte set to it in the
   *  machine (null: not now, the run goes on or nothing is debugged) */
  valueOf: (text: string) => number | null;
  onPoke: ((r: BreakRow, value: number) => void) | null;
  /** the instruction that wrote a watchpoint last, shown */
  onWriter: (a: Addr) => void;
  /** on to the row's instruction (it starts the debugger when it is not on); null: not now (the run goes on) */
  onRunTo: ((r: BreakRow) => void) | null;
  /** a stop typed into the list; the answer is why it cannot be set, or null */
  onAdd: (kind: BreakAddKind, text: string) => string | null;
  onCopy: (text: string, what: string) => void;
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
  /** a watchpoint's place as its row writes it, where it is not its addresses (an Assembler project's: `score`,
   *  `table,16`; missing: `$d020-$d021`) */
  spanOf?: (r: BreakRow) => string;
  /** the list is an Assembler project's (spec 13.2e): its breakpoints are on lines of the sources, there is no drive's
   *  code to stop in, and its words say so */
  asm?: boolean;
}

/** the bytes of a watchpoint a row shows */
const SHOWN = 8;
const KIND_TAG: Record<BreakKind, string> = { code: 'break', access: 'watch', drive: '1541', screen: 'screen' };
/** a square's place, as its row has it */
const squareOf = (r: BreakRow) => screenSquareText({ x: r.x ?? 0, y: r.y ?? 0 });
const shotTitle = (on: ScreenOn | undefined) => `The run stops ${screenOnSentence(on ?? 'write')}`;
const watchTitle = (on: WatchOn | undefined) => (on === 'none' ? 'it is watched only: nothing of it stops the run'
  : on === 'change' ? 'the run stops after an instruction that left another value in it'
  : `the run stops before an instruction ${on === 'access' ? 'reads or writes' : on === 'read' ? 'reads' : 'writes'} it`);
const kindTitle = (r: BreakRow) => (r.kind === 'screen' ? `A square of the C64's screen that is watched, 8 × 8 pixels of the picture: ${shotTitle(r.shot).toLowerCase()}` : r.kind === 'code' ? 'A breakpoint: the run stops before this instruction' : r.kind === 'drive' ? 'A breakpoint in the 1541\'s code: the whole C64 stops when the drive\'s CPU gets there' : `A watchpoint, memory that is watched: ${watchTitle(r.on)}`);
const ADD_HINT: Record<BreakAddKind, string> = { code: '$0810 or a label', write: '$d020 or $d020-$d02e', read: '$d020 or $d020-$d02e', access: '$d020 or $d020-$d02e', change: '$d020 or $d020-$d02e', watch: '$d020 or $d020-$d02e', drive: '$0500' };

/** a row in words, for the buttons' names: `the breakpoint at $0810` */
export const breakWhat = (r: BreakRow, addr = `$${h4(r.addr)}`, span = breakSpan(r, h4)): string => (r.kind === 'screen' ? `the watched square at ${squareOf(r)}` : r.kind === 'drive' ? `the drive's breakpoint at $${h4(r.addr)}` : r.kind === 'access' ? `the watchpoint on ${span}` : `the breakpoint at ${addr}`);

/** the list as text, a line a stop: what Copy puts on the clipboard */
export const breakListText = (rows: BreakRow[], addrText: (r: BreakRow) => string, whereOf: (r: BreakRow) => string, bytesOf: (r: BreakRow) => number[] | null = () => null, span: (r: BreakRow) => string = r => breakSpan(r, h4)): string => rows.map(r => {
  const b = r.kind === 'access' ? bytesOf(r) : null;
  return [
    (r.kind === 'access' && r.on === 'none') || (r.kind === 'screen' && r.shot === 'none') ? '   ' : r.off ? 'off' : 'on ', KIND_TAG[r.kind].padEnd(6),
    (r.kind === 'access' ? span(r) : addrText(r)).padEnd(11), r.name ? `"${r.name}"` : '', whereOf(r), r.kind === 'access' ? watchOnText(r.on ?? 'write') : r.kind === 'screen' ? screenOnText(r.shot ?? 'write') : '', r.cond ? condText(r.cond) : '',
    b ? `= ${b.slice(0, SHOWN).map(h2).join(' ')}${r.end - r.addr > SHOWN ? ' …' : ''}` : '',
  ].filter(Boolean).join('  ');
}).join('\n');

/** the last request for the keyboard the list answered */
let focused = 0;

export function BreakpointsPanel({ rows, addrText, whereOf, codeOf, atCursor, bytesOf, condError, nameOf, dbg, focusReq, onGo, onName, onSwitch, onRemove, onCond, onWatchOn, onScreenOn, onListed, valueOf, onPoke, onWriter, onRunTo, onAdd, onCopy, onMenu, spanOf, asm = false }: BreakpointsPanelProps) {
  const span = (r: BreakRow) => (spanOf ? spanOf(r) : breakSpan(r, h4));
  const whatOf = (r: BreakRow) => breakWhat(r, addrText(r), span(r));
  const [q, setQ] = useState('');
  const [naming, setNaming] = useState<{ key: string; text: string } | null>(null);
  const [kind, setKind] = useState<BreakAddKind>('code');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement | null>(null);
  // (the watched bytes are the machine's: drawn again as a run goes on)
  useDebugSlowTick();
  const shown = q.trim() ? rows.filter(r => breakMatches(r, q, `${whereOf(r)} ${codeOf(r) ?? ''}`)) : rows;
  const only = (r: BreakRow) => (r.kind === 'access' && r.on === 'none') || (r.kind === 'screen' && r.shot === 'none');
  const off = rows.filter(r => r.off).length, watched = rows.filter(only).length, stops = rows.length - watched;
  const rowEls = () => [...(body.current?.querySelectorAll<HTMLTableRowElement>('tr[data-key]') ?? [])];
  const focusRow = (key: string | null) => { const all = rowEls(); (all.find(e => e.dataset.key === key) ?? all[0])?.focus(); };
  // asked for with its key: the row the listing's cursor is on takes the keyboard, else the first
  // (once for each time it is asked for: not again when the tab is opened with a click later)
  useEffect(() => { if (focusReq && focusReq !== focused) { focused = focusReq; focusRow(rows.find(atCursor)?.key ?? null); } }, [focusReq]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the keyboard stays in the list when a name's field closes or a row is removed: the row is focused as the list is
  // drawn again)
  const refocus = useRef<string | null>(null);
  useEffect(() => { if (refocus.current != null) { const k = refocus.current; refocus.current = null; focusRow(k); } });
  const name = (r: BreakRow) => setNaming({ key: r.key, text: r.name });
  const keep = (r: BreakRow, text: string) => { refocus.current = r.key; setNaming(null); onName(r, text); };
  const add = () => {
    if (!typed.trim()) return;
    const e = onAdd(kind, typed);
    setError(e);
    if (!e) setTyped('');
  };
  const remove = (r: BreakRow) => {
    // (the keyboard stays in the list: on the row after it, or the one before)
    const all = rowEls(), i = all.findIndex(e => e.dataset.key === r.key), next = (all[i + 1] ?? all[i - 1])?.dataset.key ?? null;
    refocus.current = next;
    onRemove([r]);
  };
  const valueText = (r: BreakRow) => { const b = bytesOf(r); return b ? b.map(h2).join(' ') : null; };
  const menu = (e: ReactMouseEvent, r: BreakRow) => {
    e.preventDefault();
    const what = whatOf(r), seen = r.kind === 'access' ? dbg?.seen(r) : undefined, value = r.kind === 'access' ? valueText(r) : null, shotLast = r.kind === 'screen' ? dbg?.shot(r)?.seen?.last : undefined;
    onMenu(e.clientX, e.clientY, [
      { header: `${what[0].toUpperCase()}${what.slice(1)}${r.name ? `: ${r.name}` : ''}` },
      { label: r.kind === 'screen' ? 'Show it on the C64 screen' : r.kind === 'drive' ? 'Show the drive\'s code' : asm && r.kind === 'access' ? 'Go to its label in the sources' : 'Go to it in the code', key: 'Enter', icon: 'target', run: () => onGo(r) },
      ...(shotLast ? [{ label: `Show the instruction that wrote it last (${nameOf(shotLast.by)})`, run: () => onWriter(shotLast.by) }] : []),
      ...(r.kind === 'screen' ? [{ label: 'The run stops', children: SCREEN_ONS.map((on): MenuItem => ({ label: screenOnText(on), checked: r.shot === on, run: () => onScreenOn(r, on) })) }] : []),
      ...(r.kind === 'code' && onRunTo ? [{ label: dbg ? 'Run to here' : 'Debug and run to here', run: () => onRunTo(r) }] : []),
      ...(seen?.last ? [{ label: `Show the instruction that wrote it last (${nameOf(seen.last.by)})`, run: () => onWriter(seen.last!.by) }] : []),
      { sep: true },
      { label: r.name ? 'Change the name…' : 'Give it a name…', key: 'F2', icon: 'pencil', run: () => name(r) },
      ...(only(r) ? [] : [{ label: r.off ? 'Switch it on' : 'Switch it off (it stays in the list)', key: 'Space', run: () => onSwitch([r], r.off) }]),
      ...(r.kind === 'code' ? [{ label: r.cond ? `Condition… (${condText(r.cond)})` : 'Stop only when… (a condition)', run: () => onCond(r) }] : []),
      ...(r.kind === 'access' ? [
        { label: 'The run stops', children: WATCH_ONS.map((on): MenuItem => ({ label: watchOnText(on), checked: r.on === on, run: () => onWatchOn(r, on) })) },
        ...(only(r) ? [] : [{ label: r.cond ? `Condition… (${condText(r.cond)})` : 'Stop only when… (a condition on its value)', run: () => onCond(r) }]),
        ...(r.end - r.addr === 1 && onListed ? [{ label: 'Beside the registers too (the debugger\'s watch list)', checked: !!r.listed, run: () => onListed(r) }] : []),
      ] : []),
      ...(r.kind === 'screen' ? [] : [{ label: 'Copy the address', icon: 'copy' as const, run: () => onCopy(r.kind === 'access' ? (asm && r.addr < 0 ? span(r) : breakSpan(r, h4)) : r.addr < 0 ? addrText(r) : `$${h4(r.addr & 0xffff)}`, 'Copied the address') }]),
      ...(value ? [{ label: 'Copy the value', icon: 'copy' as const, run: () => onCopy(value, 'Copied the value') }] : []),
      { sep: true },
      { label: 'Remove', key: 'Del', icon: 'trash', run: () => remove(r) },
    ]);
  };
  const rowKey = (e: KeyboardEvent<HTMLTableRowElement>, r: BreakRow) => {
    if (e.target !== e.currentTarget || e.ctrlKey || e.altKey || e.metaKey) return;
    const all = rowEls(), i = all.indexOf(e.currentTarget);
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { done(); all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus(); }
    else if (e.key === 'Home' || e.key === 'End') { done(); all[e.key === 'Home' ? 0 : all.length - 1]?.focus(); }
    else if (e.key === 'Enter') { done(); onGo(r); }
    else if (e.key === ' ') { done(); if (!only(r)) onSwitch([r], r.off); }
    else if (e.key === 'F2') { done(); name(r); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { done(); remove(r); }
  };
  /** a watchpoint's bytes: the ones the last step changed marked; one byte is written with a click while the run stands */
  const valueCell = (r: BreakRow) => {
    const bytes = bytesOf(r), n = r.end - r.addr, seen = dbg?.seen(r), last = seen?.last;
    if (!bytes) return <span className="muted" title={asm ? 'Its value is known while the program is debugged: it is memory the program does not write itself, or the watchpoint is nowhere now' : 'Memory the program does not have: its value is known while the program is debugged (Ctrl+F5)'}>–</span>;
    const was = (i: number) => dbg?.was(r.addr + i), changed = (i: number) => { const w = was(i); return w != null && w !== bytes[i]; };
    const word = n === 2 && bytes.length >= 2 ? bytes[0] | (bytes[1] << 8) : null;
    return (
      <>
        {n === 1 && dbg && !dbg.busy && onPoke
          ? <span className={cx('break-byte', changed(0) && 'chg')} title={`${watchByteText(bytes[0])}. Click to change it`}><DebugValue text={h2(bytes[0])} label={`The byte at $${h4(r.addr)}`} max={0xff} parse={t => valueOf(/^[0-9a-f]{1,2}$/i.test(t.trim()) ? `$${t.trim()}` : t)} onSet={x => onPoke(r, x)} /></span>
          : bytes.slice(0, SHOWN).map((b, i) => <span key={i} className={cx('break-byte', changed(i) && 'chg')} title={`$${h4(r.addr + i)}: ${watchByteText(b)}${changed(i) ? ` (it was $${h2(was(i)!)} before the last step)` : ''}`}>{h2(b)}</span>)}
        {n > SHOWN && <span className="muted" title={`${n} bytes: the first ${SHOWN} are shown. The Memory tab has them all (Enter goes to them in the code)`}>…</span>}
        {word != null && <span className="muted break-word" title={`The two bytes as a number, low byte first: ${word}`}>= ${h4(word)}</span>}
        {n === 1 && changed(0) && <span className="muted break-was" title="Its value before the last step">was {h2(was(0)!)}</span>}
        {last && <button className="addr-link break-writer" title={`Written last by the instruction at ${nameOf(last.by)}: $${h4(last.addr)} was $${h2(last.old)} and became $${h2(last.value)}. A click shows the instruction`} onClick={() => onWriter(last.by)} onDoubleClick={e => e.stopPropagation()}>← {nameOf(last.by)}</button>}
      </>
    );
  };
  /** a watched square: the bytes its picture is drawn from (the screen's bytes and colours with their values), and the
   *  instruction that wrote one of them last */
  const squareCell = (r: BreakRow) => {
    const s = dbg?.shot(r);
    if (!s) return <span className="muted" title={asm ? 'What its picture is drawn from is known while the whole C64 is debugged (Debug with Runs in: Whole C64)' : 'What its picture is drawn from is known while the whole C64 is debugged (Ctrl+F5, Debug\'s arrow: the whole C64)'}>–</span>;
    const main = s.src.filter(o => o.kind === 'char' || o.kind === 'colour'), rest = s.src.length - main.length, last = s.seen?.last;
    return (
      <>
        {main.slice(0, 4).map(o => <span key={o.at} className="break-byte" title={`$${h4(o.at)}, ${screenSourceText(o.kind)}: ${watchByteText(o.value)}`}>{h4(o.at)}={h2(o.value)}</span>)}
        {rest > 0 && <span className="muted" title={`And ${rest} byte${rest === 1 ? '' : 's'} of the character\'s picture or the bitmap it is drawn from: ${s.src.filter(o => o.kind === 'glyph' || o.kind === 'bitmap').slice(0, 16).map(o => `$${h4(o.at)}`).join(' ')}`}>+{rest}</span>}
        {!s.src.length && <span className="muted" title="The VIC read nothing from memory for it in the last frames: it is in the border, or the screen is off">nothing read</span>}
        {last && <button className="addr-link break-writer" title={`Written last by the instruction at ${nameOf(last.by)}: $${h4(last.at)} (${screenSourceText(last.kind)}) was $${h2(last.old)} and became $${h2(last.value)}. A click shows the instruction`} onClick={() => onWriter(last.by)} onDoubleClick={e => e.stopPropagation()}>← {nameOf(last.by)}</button>}
      </>
    );
  };
  return (
    <div className="xref breaks" role="region" aria-label="Breakpoints">
      <div className="xref-head breaks-head">
        <span title={asm ? 'Every place Mimir\'s debugger stops at in this project, and what it watches: the breakpoints on lines of the sources, the watchpoints on memory and the watched squares of the C64\'s screen' : 'Every place Mimir\'s debugger stops at, and the memory it watches: the breakpoints, the watchpoints and the breakpoints in the 1541\'s code'}><b>{stops}</b> stop{stops === 1 ? '' : 's'}{watched > 0 && <span className="muted"> · {watched} watched only</span>}{off > 0 && <span className="muted"> · {off} off</span>}{q.trim() && shown.length !== rows.length && <span className="muted"> · {shown.length} shown</span>}</span>
        {rows.length > 0 && <label className="breaks-filter"><Icon name="search" size={13} /><span className="sr-only">Filter the breakpoints</span>
          <input value={q} spellCheck={false} placeholder={asm ? 'Filter by name, file, label…' : 'Filter by name, address, label…'} onChange={e => setQ(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setQ(''); }} /></label>}
        <form className="breaks-add" aria-label="Add a breakpoint" onSubmit={e => { e.preventDefault(); add(); }}>
          <select aria-label="What the new stop is" value={kind} onChange={e => { setKind(e.target.value as BreakAddKind); setError(null); }} onKeyDown={e => e.stopPropagation()}
            title={asm ? 'A breakpoint on a line of the sources; or a watchpoint, memory that is watched (a byte or a range, by a label or an address) and that stops the run when it is written, read, either or changed, or never' : 'A breakpoint on an instruction; a watchpoint, memory that is watched (a byte or a range) and that stops the run when it is written, read, either or changed, or never; or a breakpoint in the 1541\'s code'}>
            <option value="code">Breakpoint</option>
            <optgroup label="Watchpoint: memory">
              <option value="write">Stop on write</option><option value="read">Stop on read</option><option value="access">Stop on read or write</option><option value="change">Stop on change</option><option value="watch">Watch only</option>
            </optgroup>
            {!asm && <option value="drive">In the 1541's code</option>}
          </select>
          <input className="mono" aria-label="Address of the new stop" value={typed} spellCheck={false} maxLength={80} placeholder={asm ? (kind === 'code' ? 'main.asm:12 or a label' : 'score, table,16 or $d020-$d02e') : ADD_HINT[kind]} aria-invalid={!!error}
            onChange={e => { setTyped(e.target.value); setError(null); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { setTyped(''); setError(null); } }} />
          <button type="submit" className="btn small" disabled={!typed.trim()}><Icon name="plus" size={13} />Add</button>
        </form>
        <span className="grow" />
        {rows.length > 0 && <>
          <button className="btn small" disabled={!shown.some(r => r.off)} onClick={() => onSwitch(shown, true)} title="Switch on every stop in the list (those shown, with a filter)">All on</button>
          <button className="btn small" disabled={!shown.some(r => !r.off && !only(r))} onClick={() => onSwitch(shown, false)} title="Switch off every stop in the list without removing it (those shown, with a filter): the debugger runs past them">All off</button>
          <button className="btn small" disabled={!shown.length} onClick={() => onCopy(breakListText(shown, addrText, whereOf, bytesOf, span), `Copied ${shown.length} row${shown.length === 1 ? '' : 's'} as text`)} title="Copy the list as text, a line a stop"><Icon name="copy" size={13} />Copy</button>
          <button className="btn small ghost" disabled={!shown.length} onClick={() => onRemove(shown)} title={asm ? 'Remove every stop in the list (those shown, with a filter)' : 'Remove every stop in the list (those shown, with a filter); Ctrl+Z brings them back'}><Icon name="trash" size={13} />Remove {q.trim() && shown.length !== rows.length ? 'shown' : 'all'}</button>
        </>}
      </div>
      {error && <div className="err-text small breaks-error" role="alert">{error}</div>}
      {rows.length > 0 ? (
        <table className="tbl breaks-tbl" aria-label="All breakpoints">
          <thead><tr><th aria-label="On" /><th>Kind</th><th>{asm ? 'Place' : 'Address'}</th><th>Name</th><th>Where</th><th>Stops</th><th>Value</th><th>{dbg ? 'Hits' : ''}</th><th /></tr></thead>
          <tbody ref={body}>
            {shown.map(r => {
              const what = whatOf(r), code = codeOf(r), here = !!dbg?.at(r), n = dbg ? dbg.hits(r) : 0;
              const now = r.kind === 'code' && r.cond && dbg && !dbg.busy ? dbg.condNow(r) : null;
              const shot = r.kind === 'screen' ? dbg?.shot(r)?.seen : undefined;
              const seen = r.kind === 'access' ? dbg?.seen(r) : undefined, bad = r.kind === 'access' && r.cond ? condError(r) : null;
              return (
                <tr key={r.key} data-key={r.key} tabIndex={0} className={cx('break-row', `k-${r.kind}`, r.off && 'off', only(r) && 'only', here && 'here', atCursor(r) && 'cur')} aria-label={`${what}${r.name ? `, ${r.name}` : ''}${r.off ? ', switched off' : ''}`}
                  onKeyDown={e => rowKey(e, r)} onDoubleClick={() => onGo(r)} onContextMenu={e => menu(e, r)}>
                  <td className="break-on">{only(r)
                    ? <input type="checkbox" checked={false} disabled aria-label={`${what} never stops the run`} title="It is watched only: nothing of it stops the run, so there is nothing to switch off" />
                    : <input type="checkbox" checked={!r.off} aria-label={`${what} is on`} title={r.off ? `Switched off: the debugger runs past it${r.kind === 'access' ? ' (it is watched still)' : ''}. Tick to switch it on` : 'On: the debugger stops here. Untick to switch it off without removing it'} onChange={() => onSwitch([r], r.off)} onDoubleClick={e => e.stopPropagation()} />}</td>
                  <td><span className={cx('break-kind', `k-${r.kind}`)} title={kindTitle(r)}>{KIND_TAG[r.kind]}</span></td>
                  <td className="mono"><button className="addr-link" title={r.kind === 'screen' ? 'Show it on the C64 screen' : r.kind === 'drive' ? 'Show the drive\'s code beside the listing' : 'Show it in the code'} onClick={() => onGo(r)} onDoubleClick={e => e.stopPropagation()}>{r.kind === 'access' ? span(r) : addrText(r)}</button>{here && <span className="break-here" title="The run stands here now">◀ here</span>}</td>
                  <td className="break-name" onDoubleClick={e => e.stopPropagation()}>
                    {naming?.key === r.key
                      ? <input autoFocus value={naming.text} maxLength={BREAK_NAME_MAX} spellCheck={false} aria-label={`Name of ${what}`} placeholder="A name of your own"
                        onFocus={e => e.currentTarget.select()} onChange={e => setNaming({ key: r.key, text: e.target.value })} onBlur={() => { if (naming?.key === r.key) keep(r, naming.text); }}
                        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keep(r, naming.text); } else if (e.key === 'Escape') { e.preventDefault(); refocus.current = r.key; setNaming(null); } }} />
                      : <button className={cx('break-name-btn', !r.name && 'none')} aria-label={r.name ? `Name of ${what}: ${r.name}` : `Give ${what} a name`} title="A name of your own for it: click (or F2) to write it" onClick={() => name(r)}>{r.name || 'name…'}</button>}
                  </td>
                  <td className="break-where"><span>{whereOf(r)}</span>{code != null ? <span className="mono break-code">{code}</span> : r.kind !== 'drive' && r.kind !== 'screen' && <span className="muted break-code">{asm ? (r.kind === 'code' ? 'no code on this line now' : '') : 'not in the listing'}</span>}</td>
                  <td className="break-cond" onDoubleClick={e => e.stopPropagation()}>
                    {r.kind === 'code' && <button className={cx('dbg-cond', !r.cond && 'none', now && !now.holds && 'off', now?.error && 'bad')} aria-label={`Condition of ${what}`} onClick={() => onCond(r)}
                      title={now?.error ? `The condition cannot be read (${now.error}): the breakpoint stops every time. A click changes it` : r.cond ? `${now ? (now.holds ? 'It holds now. ' : 'It does not hold now. ') : ''}A click changes the condition` : 'It stops every time. A click gives it a condition: stop only when an expression holds, or every n-th time'}>{r.cond ? condText(r.cond) : 'every time'}</button>}
                    {r.kind === 'access' && <>
                      <select className="break-when" aria-label={`What stops at ${span(r)}`} value={r.on ?? 'write'} title={`${watchTitle(r.on)[0].toUpperCase()}${watchTitle(r.on).slice(1)}`} onChange={e => onWatchOn(r, e.target.value as WatchOn)} onKeyDown={e => e.stopPropagation()}>
                        {WATCH_ONS.map(on => <option key={on} value={on}>{watchOnText(on)}</option>)}
                      </select>
                      {!only(r) && <button className={cx('dbg-cond', !r.cond && 'none', bad && 'bad')} aria-label={`Condition of ${what}`} onClick={() => onCond(r)}
                        title={bad ? `The condition cannot be read (${bad}): it stops as without one. A click changes it` : r.cond ? `It stops ${condText(r.cond)}. A click changes the condition` : 'A click gives it a condition on the value: value == $05, value > old, value & $80, every n-th time'}>{r.cond ? condText(r.cond) : 'if…'}</button>}
                    </>}
                    {r.kind === 'drive' && <span className="muted">when the drive gets there</span>}
                    {r.kind === 'screen' && <select className="break-when" aria-label={`What stops at the square at ${squareOf(r)}`} value={r.shot ?? 'write'} title={shotTitle(r.shot)} onChange={e => onScreenOn(r, e.target.value as ScreenOn)} onKeyDown={e => e.stopPropagation()}>
                      {SCREEN_ONS.map(on => <option key={on} value={on}>{screenOnText(on)}</option>)}
                    </select>}
                  </td>
                  <td className="mono break-value" onDoubleClick={e => e.stopPropagation()}>{r.kind === 'access' && valueCell(r)}{r.kind === 'screen' && squareCell(r)}</td>
                  <td className="mono break-hits">
                    {n > 0 && <span title={`The run was here ${n} time${n === 1 ? '' : 's'}${r.cond ? ' with the condition holding' : ''} in this Debug`}>×{n}</span>}
                    {shot && (shot.changes > 0 || shot.writes > 0) && <span title={`In this Debug: its picture changed in ${shot.changes} frame${shot.changes === 1 ? '' : 's'}, ${shot.writes} write${shot.writes === 1 ? '' : 's'} changed a byte it is drawn from${only(r) ? '' : `, and it stopped the run ${shot.hits} time${shot.hits === 1 ? '' : 's'}`}`}>{shot.changes}× {shot.writes}w</span>}
                    {seen && (seen.writes > 0 || seen.reads > 0) && <span title={`In this Debug: written ${seen.writes} time${seen.writes === 1 ? '' : 's'}, read ${seen.reads} time${seen.reads === 1 ? '' : 's'}${only(r) ? '' : `, and its stop held ${seen.hits} time${seen.hits === 1 ? '' : 's'}`}`}>{seen.writes}w {seen.reads}r</span>}
                  </td>
                  <td className="row-actions" onDoubleClick={e => e.stopPropagation()}>
                    {r.kind === 'code' && onRunTo && <button className="icon-btn" aria-label={`Run to ${addrText(r)}`} title={dbg ? 'Run on to this instruction' : 'Debug and run to this instruction'} onClick={() => onRunTo(r)}><Icon name="tocursor" size={14} /></button>}
                    <button className="icon-btn" aria-label={`Go to ${what}`} title={r.kind === 'screen' ? 'Show it on the C64 screen (Enter)' : r.kind === 'drive' ? 'Show the drive\'s code beside the listing' : 'Go to it in the code (Enter)'} onClick={() => onGo(r)}><Icon name="target" size={14} /></button>
                    <button className="icon-btn" aria-label={`Remove ${what}`} title={asm ? 'Remove it (Del)' : 'Remove it (Del); Ctrl+Z brings it back'} onClick={() => remove(r)}><Icon name="trash" size={14} /></button>
                  </td>
                </tr>);
            })}
          </tbody>
        </table>
      ) : asm ? <div className="empty small">No breakpoints or watchpoints yet. A click in the margin left of a line of the sources sets a breakpoint there. A watchpoint is memory that is watched: pick a kind above, type a label of the program, a place and a length (<span className="mono">table,16</span>) or addresses (<span className="mono">$d020-$d02e</span>), and press Add. A square of the picture is watched from the C64 screen beside the code while the whole C64 is debugged: Watch a square in its Views, and a click on the picture.</div>
        : <div className="empty small">No breakpoints or watchpoints yet. <kbd>F8</kbd> on an instruction in the listing sets a breakpoint (<kbd>Ctrl+F8</kbd> while Mimir debugs); a right-click there has a breakpoint with a condition, and under Block the watchpoints on memory. A square of the picture is watched from the C64 screen beside the listing while the whole C64 is debugged: its Watch switch, and a click on the picture. Or pick a kind above, type an address, a range or a label, and press Add.</div>}
      {rows.length > 0 && !shown.length && <div className="empty small">No stop matches “{q}”.</div>}
      {rows.length > 0 && <p className="muted small breaks-help">Click the address to go there · click the name to write one · <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Enter</kbd> goes there · <kbd>Space</kbd> switches on or off · <kbd>F2</kbd> names · <kbd>Del</kbd> removes · a right-click has the rest</p>}
    </div>
  );
}
