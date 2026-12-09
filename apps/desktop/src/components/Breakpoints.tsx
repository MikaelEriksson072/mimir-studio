/* The list of breakpoints (spec 13.2e): every place Mimir's debugger stops at, in a tab of the bottom panel
 * (Ctrl+Alt+B). The breakpoints on instructions, the stops on memory access and the breakpoints in the 1541's code,
 * each with a name of the user's, a switch that turns it off without removing it, its place in words, its condition
 * and, while the program is debugged, how many times the run was there. A click on the address shows the place, the
 * name is written in the row, and the rows take the keyboard: Enter goes there, Space switches, F2 names, Del removes. */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react';
import { BREAK_NAME_MAX, breakMatches, breakSpan, condText, h4, type BreakKind, type BreakRow } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import type { MenuItem } from '../lib/types';

/** the kinds a stop typed into the list can be */
export type BreakAddKind = 'code' | 'write' | 'access' | 'drive';

export interface BreakpointsPanelProps {
  rows: BreakRow[];
  /** a row's address as the listing writes it (a cartridge's bank with it), its place in words (`loop+3`) and the
   *  instruction or the bytes there (null: the listing does not have the address) */
  addrText: (r: BreakRow) => string;
  whereOf: (r: BreakRow) => string;
  codeOf: (r: BreakRow) => string | null;
  /** the listing's cursor is on the row's place */
  atCursor: (r: BreakRow) => boolean;
  /** Mimir's debugger, while it is on: whether it runs, the row the run stands at, the times the run was at a
   *  breakpoint, whether a condition holds as the machine stands, and whether it has a drive (the whole C64) */
  dbg: { busy: boolean; at: (r: BreakRow) => boolean; hits: (r: BreakRow) => number; condNow: (r: BreakRow) => { holds: boolean; error?: string } | null } | null;
  /** the list was asked for (Ctrl+Alt+B): its rows take the keyboard */
  focusReq: number;
  onGo: (r: BreakRow) => void;
  onName: (r: BreakRow, name: string) => void;
  onSwitch: (rows: BreakRow[], on: boolean) => void;
  onRemove: (rows: BreakRow[]) => void;
  onCond: (r: BreakRow) => void;
  /** a stop on access: on writes only, or on reads too */
  onAccessKind: (r: BreakRow) => void;
  /** on to the row's instruction (it starts the debugger when it is not on); null: not now (the run goes on) */
  onRunTo: ((r: BreakRow) => void) | null;
  /** a stop typed into the list; the answer is why it cannot be set, or null */
  onAdd: (kind: BreakAddKind, text: string) => string | null;
  onCopy: (text: string, what: string) => void;
  onMenu: (x: number, y: number, items: MenuItem[]) => void;
}

const KIND_TAG: Record<BreakKind, string> = { code: 'break', access: 'access', drive: '1541' };
const kindTitle = (r: BreakRow) => (r.kind === 'code' ? 'A breakpoint: the run stops before this instruction' : r.kind === 'drive' ? 'A breakpoint in the 1541\'s code: the whole C64 stops when the drive\'s CPU gets there' : `A stop on memory access: the run stops before an instruction ${r.on === 'access' ? 'reads or writes' : 'writes'} it`);
const ADD_HINT: Record<BreakAddKind, string> = { code: '$0810 or a label', write: '$d020 or $d020-$d02e', access: '$d020 or $d020-$d02e', drive: '$0500' };

/** a row in words, for the buttons' names: `the breakpoint at $0810` */
export const breakWhat = (r: BreakRow, addr = `$${h4(r.addr)}`): string => (r.kind === 'drive' ? `the drive's breakpoint at $${h4(r.addr)}` : r.kind === 'access' ? `the stop on ${breakSpan(r, h4)}` : `the breakpoint at ${addr}`);

/** the list as text, a line a stop: what Copy puts on the clipboard */
export const breakListText = (rows: BreakRow[], addrText: (r: BreakRow) => string, whereOf: (r: BreakRow) => string): string => rows.map(r => [
  r.off ? 'off' : 'on ', (r.kind === 'access' ? (r.on === 'access' ? 'access' : 'write') : KIND_TAG[r.kind]).padEnd(6),
  (r.kind === 'access' ? breakSpan(r, h4) : addrText(r)).padEnd(11), r.name ? `"${r.name}"` : '', whereOf(r), r.cond ? condText(r.cond) : '',
].filter(Boolean).join('  ')).join('\n');

/** the last request for the keyboard the list answered */
let focused = 0;

export function BreakpointsPanel({ rows, addrText, whereOf, codeOf, atCursor, dbg, focusReq, onGo, onName, onSwitch, onRemove, onCond, onAccessKind, onRunTo, onAdd, onCopy, onMenu }: BreakpointsPanelProps) {
  const [q, setQ] = useState('');
  const [naming, setNaming] = useState<{ key: string; text: string } | null>(null);
  const [kind, setKind] = useState<BreakAddKind>('code');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<string | null>(null);
  const body = useRef<HTMLTableSectionElement | null>(null);
  const shown = q.trim() ? rows.filter(r => breakMatches(r, q, `${whereOf(r)} ${codeOf(r) ?? ''}`)) : rows;
  const off = rows.filter(r => r.off).length;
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
  const menu = (e: ReactMouseEvent, r: BreakRow) => {
    e.preventDefault();
    const what = breakWhat(r, addrText(r));
    onMenu(e.clientX, e.clientY, [
      { header: `${what[0].toUpperCase()}${what.slice(1)}${r.name ? `: ${r.name}` : ''}` },
      { label: r.kind === 'drive' ? 'Show the drive\'s code' : 'Go to it in the code', key: 'Enter', icon: 'target', run: () => onGo(r) },
      ...(r.kind === 'code' && onRunTo ? [{ label: dbg ? 'Run to here' : 'Debug and run to here', run: () => onRunTo(r) }] : []),
      { sep: true },
      { label: r.name ? 'Change the name…' : 'Give it a name…', key: 'F2', icon: 'pencil', run: () => name(r) },
      { label: r.off ? 'Switch it on' : 'Switch it off (it stays in the list)', key: 'Space', run: () => onSwitch([r], r.off) },
      ...(r.kind === 'code' ? [{ label: r.cond ? `Condition… (${condText(r.cond)})` : 'Stop only when… (a condition)', run: () => onCond(r) }] : []),
      ...(r.kind === 'access' ? [{ label: r.on === 'access' ? 'Stop on writes only' : 'Stop on reads too', run: () => onAccessKind(r) }] : []),
      { label: 'Copy the address', icon: 'copy', run: () => onCopy(r.kind === 'access' ? breakSpan(r, h4) : `$${h4(r.addr & 0xffff)}`, 'Copied the address') },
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
    else if (e.key === ' ') { done(); onSwitch([r], r.off); }
    else if (e.key === 'F2') { done(); name(r); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { done(); remove(r); }
  };
  return (
    <div className="xref breaks" role="region" aria-label="Breakpoints">
      <div className="xref-head breaks-head">
        <span title="Every place Mimir's debugger stops at: the breakpoints, the stops on memory access and the breakpoints in the 1541's code"><b>{rows.length}</b> stop{rows.length === 1 ? '' : 's'}{off > 0 && <span className="muted"> · {off} off</span>}{q.trim() && shown.length !== rows.length && <span className="muted"> · {shown.length} shown</span>}</span>
        {rows.length > 0 && <label className="breaks-filter"><Icon name="search" size={13} /><span className="sr-only">Filter the breakpoints</span>
          <input value={q} spellCheck={false} placeholder="Filter by name, address, label…" onChange={e => setQ(e.target.value)} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setQ(''); }} /></label>}
        <form className="breaks-add" aria-label="Add a breakpoint" onSubmit={e => { e.preventDefault(); add(); }}>
          <select aria-label="What the new stop is" value={kind} onChange={e => { setKind(e.target.value as BreakAddKind); setError(null); }} title="A breakpoint on an instruction, a stop before memory is written (or read too), or a breakpoint in the 1541's code">
            <option value="code">Breakpoint</option><option value="write">Stop on write</option><option value="access">Stop on read or write</option><option value="drive">In the 1541's code</option>
          </select>
          <input className="mono" aria-label="Address of the new stop" value={typed} spellCheck={false} maxLength={80} placeholder={ADD_HINT[kind]} aria-invalid={!!error}
            onChange={e => { setTyped(e.target.value); setError(null); }} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { setTyped(''); setError(null); } }} />
          <button type="submit" className="btn small" disabled={!typed.trim()}><Icon name="plus" size={13} />Add</button>
        </form>
        <span className="grow" />
        {rows.length > 0 && <>
          <button className="btn small" disabled={!shown.some(r => r.off)} onClick={() => onSwitch(shown, true)} title="Switch on every stop in the list (those shown, with a filter)">All on</button>
          <button className="btn small" disabled={!shown.some(r => !r.off)} onClick={() => onSwitch(shown, false)} title="Switch off every stop in the list without removing it (those shown, with a filter): the debugger runs past them">All off</button>
          <button className="btn small" disabled={!shown.length} onClick={() => onCopy(breakListText(shown, addrText, whereOf), `Copied ${shown.length} stop${shown.length === 1 ? '' : 's'} as text`)} title="Copy the list as text, a line a stop"><Icon name="copy" size={13} />Copy</button>
          <button className="btn small ghost" disabled={!shown.length} onClick={() => onRemove(shown)} title="Remove every stop in the list (those shown, with a filter); Ctrl+Z brings them back"><Icon name="trash" size={13} />Remove {q.trim() && shown.length !== rows.length ? 'shown' : 'all'}</button>
        </>}
      </div>
      {error && <div className="err-text small breaks-error" role="alert">{error}</div>}
      {rows.length > 0 ? (
        <table className="tbl breaks-tbl" aria-label="All breakpoints">
          <thead><tr><th aria-label="On" /><th>Kind</th><th>Address</th><th>Name</th><th>Where</th><th>Stops</th><th>{dbg ? 'Hits' : ''}</th><th /></tr></thead>
          <tbody ref={body}>
            {shown.map(r => {
              const what = breakWhat(r, addrText(r)), code = codeOf(r), here = !!dbg?.at(r), n = dbg ? dbg.hits(r) : 0;
              const now = r.cond && dbg && !dbg.busy ? dbg.condNow(r) : null;
              return (
                <tr key={r.key} data-key={r.key} tabIndex={0} className={cx('break-row', `k-${r.kind}`, r.off && 'off', here && 'here', atCursor(r) && 'cur')} aria-label={`${what}${r.name ? `, ${r.name}` : ''}${r.off ? ', switched off' : ''}`}
                  onKeyDown={e => rowKey(e, r)} onDoubleClick={() => onGo(r)} onContextMenu={e => menu(e, r)}>
                  <td className="break-on"><input type="checkbox" checked={!r.off} aria-label={`${what} is on`} title={r.off ? 'Switched off: the debugger runs past it. Tick to switch it on' : 'On: the debugger stops here. Untick to switch it off without removing it'} onChange={() => onSwitch([r], r.off)} onDoubleClick={e => e.stopPropagation()} /></td>
                  <td><span className={cx('break-kind', `k-${r.kind}`)} title={kindTitle(r)}>{r.kind === 'access' && r.on !== 'access' ? 'write' : KIND_TAG[r.kind]}</span></td>
                  <td className="mono"><button className="addr-link" title={r.kind === 'drive' ? 'Show the drive\'s code beside the listing' : 'Show it in the code'} onClick={() => onGo(r)} onDoubleClick={e => e.stopPropagation()}>{r.kind === 'access' ? breakSpan(r, h4) : addrText(r)}</button>{here && <span className="break-here" title="The run stands here now">◀ here</span>}</td>
                  <td className="break-name" onDoubleClick={e => e.stopPropagation()}>
                    {naming?.key === r.key
                      ? <input autoFocus value={naming.text} maxLength={BREAK_NAME_MAX} spellCheck={false} aria-label={`Name of ${what}`} placeholder="A name of your own"
                        onFocus={e => e.currentTarget.select()} onChange={e => setNaming({ key: r.key, text: e.target.value })} onBlur={() => { if (naming?.key === r.key) keep(r, naming.text); }}
                        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keep(r, naming.text); } else if (e.key === 'Escape') { e.preventDefault(); refocus.current = r.key; setNaming(null); } }} />
                      : <button className={cx('break-name-btn', !r.name && 'none')} aria-label={r.name ? `Name of ${what}: ${r.name}` : `Give ${what} a name`} title="A name of your own for it: click (or F2) to write it" onClick={() => name(r)}>{r.name || 'name…'}</button>}
                  </td>
                  <td className="break-where"><span>{whereOf(r)}</span>{code != null ? <span className="mono break-code">{code}</span> : r.kind !== 'drive' && <span className="muted break-code">not in the listing</span>}</td>
                  <td className="break-cond" onDoubleClick={e => e.stopPropagation()}>
                    {r.kind === 'code' && <button className={cx('dbg-cond', !r.cond && 'none', now && !now.holds && 'off', now?.error && 'bad')} aria-label={`Condition of ${what}`} onClick={() => onCond(r)}
                      title={now?.error ? `The condition cannot be read (${now.error}): the breakpoint stops every time. A click changes it` : r.cond ? `${now ? (now.holds ? 'It holds now. ' : 'It does not hold now. ') : ''}A click changes the condition` : 'It stops every time. A click gives it a condition: stop only when an expression holds, or every n-th time'}>{r.cond ? condText(r.cond) : 'every time'}</button>}
                    {r.kind === 'access' && <button className="dbg-cond" aria-label={`What stops at ${breakSpan(r, h4)}`} title={r.on === 'access' ? 'Before an instruction reads or writes it. A click: on writes only' : 'Before an instruction writes it. A click: on reads too'} onClick={() => onAccessKind(r)}>{r.on === 'access' ? 'when read or written' : 'when written'}</button>}
                    {r.kind === 'drive' && <span className="muted">when the drive gets there</span>}
                  </td>
                  <td className="mono break-hits">{n > 0 && <span title={`The run was here ${n} time${n === 1 ? '' : 's'}${r.cond ? ' with the condition holding' : ''} in this Debug`}>×{n}</span>}</td>
                  <td className="row-actions" onDoubleClick={e => e.stopPropagation()}>
                    {r.kind === 'code' && onRunTo && <button className="icon-btn" aria-label={`Run to ${addrText(r)}`} title={dbg ? 'Run on to this instruction' : 'Debug and run to this instruction'} onClick={() => onRunTo(r)}><Icon name="tocursor" size={14} /></button>}
                    <button className="icon-btn" aria-label={`Go to ${what}`} title={r.kind === 'drive' ? 'Show the drive\'s code beside the listing' : 'Go to it in the code (Enter)'} onClick={() => onGo(r)}><Icon name="target" size={14} /></button>
                    <button className="icon-btn" aria-label={`Remove ${what}`} title="Remove it (Del); Ctrl+Z brings it back" onClick={() => remove(r)}><Icon name="trash" size={14} /></button>
                  </td>
                </tr>);
            })}
          </tbody>
        </table>
      ) : <div className="empty small">No breakpoints yet. <kbd>F8</kbd> on an instruction in the listing sets one (<kbd>Ctrl+F8</kbd> while Mimir debugs); a right-click there has a breakpoint with a condition, and under Block the stops on memory access. Or type an address or a label above and press Add.</div>}
      {rows.length > 0 && !shown.length && <div className="empty small">No stop matches “{q}”.</div>}
      {rows.length > 0 && <p className="muted small breaks-help">Click the address to go there · click the name to write one · <kbd>↑</kbd> <kbd>↓</kbd> move · <kbd>Enter</kbd> goes there · <kbd>Space</kbd> switches on or off · <kbd>F2</kbd> names · <kbd>Del</kbd> removes · a right-click has the rest</p>}
    </div>
  );
}
