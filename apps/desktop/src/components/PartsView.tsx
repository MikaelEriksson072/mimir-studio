/* What the tabs Spindle and Cartridge have in common (spec 10.7), each of which shows a list of the project's files that is
 * made one disk or one cartridge: fields whose text counts when they are left, what is said of something in the list, its
 * places changed with buttons, and the dialog that takes files into it. */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { ASM_SOURCE } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, errorText, fmtBytes } from '../lib/util';
import { Modal } from './Modal';

const kr = window.kr;
export type Toast = (text: string, kind?: 'ok' | 'warn' | 'err' | 'info') => void;

/** an address as it is typed ($2000, 2000, 0x2000); null: it is none */
export const addrOf = (t: string): number | null => { const m = /^\s*(?:\$|0x)?([0-9a-f]{1,4})\s*$/i.exec(t); return m ? parseInt(m[1], 16) : null; };
/** a number: decimal, or hexadecimal with a $ */
export const numOf = (t: string): number | null => { const m = /^\s*(?:(\d+)|(?:\$|0x)([0-9a-f]+))\s*$/i.exec(t); return m ? (m[1] ? Number(m[1]) : parseInt(m[2], 16)) : null; };
export const base = (p: string): string => p.replace(/^.*\//, '');
/** what is not set left out */
export function tidy<T extends object>(o: T): T { return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T; }

/** the project's program in such a list, and a file its sources write (spindleOutput, cartOutputFile) */
const PROGRAM = '', wroteBy = (path: string): string | null => (path.startsWith('>') ? path.slice(1) : null);
/** the kind of a file in words */
export const kindOf = (path: string): string => (path === PROGRAM ? 'the main source, assembled' : wroteBy(path) != null ? 'a file the sources write' : ASM_SOURCE.test(path) ? 'a source, assembled by itself' : '');

/** what a field says when it does not take what was typed */
export const Told = createContext<Toast>(() => undefined);
/** A field whose text counts when it is left or Enter is pressed (Esc: as it was). `take` says whether it is one: true,
 *  what it has to be, or false when that was said already. */
export function Field({ value, take, label, className, placeholder, title, width }: { value: string; take: (t: string) => boolean | string; label: string; className?: string; placeholder?: string; title?: string; width?: string }) {
  const [text, setText] = useState(value), [bad, setBad] = useState<string | null>(null), tell = useContext(Told);
  const esc = useRef(false);
  useEffect(() => { setText(value); setBad(null); }, [value]);
  const done = () => {
    if (esc.current) { esc.current = false; setText(value); setBad(null); return; }
    if (text === value || bad != null) return;
    const r = take(text);
    setBad(r === true ? null : r || 'It cannot be this');
    if (typeof r === 'string') tell(`${label}: ${r}. It is as it was (Esc shows it)`, 'warn');
  };
  return <input className={cx(className, bad != null && 'bad')} style={width ? { width } : undefined} value={text} aria-label={label} title={bad ?? title} placeholder={placeholder} spellCheck={false} aria-invalid={bad != null || undefined}
    onChange={e => { setText(e.target.value); setBad(null); }} onBlur={done}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done(); } else if (e.key === 'Escape') { e.stopPropagation(); esc.current = true; e.currentTarget.blur(); } }} />;
}
/** a key that builds or saves takes what is typed in a field too (a click on a button leaves the field first) */
export function useFieldKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if ((/^F\d+$/.test(e.key) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) && at instanceof HTMLElement && at.closest('.spdl') && /^(INPUT|TEXTAREA)$/.test(at.tagName)) flushSync(() => at.blur());
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
}

const ICON = { err: 'err', warn: 'warn', info: 'hint' } as const;
export const Say = ({ level, children }: { level: 'err' | 'warn' | 'info'; children: ReactNode }) => <div className={cx('spdl-say', level)}><Icon name={ICON[level]} size={13} /><span>{children}</span></div>;

/** A list whose rows are moved with buttons (`data-move` up and down in each): one that is moved keeps the focus, and a
 *  second press where the pointer stands still is for it too, not for the row that came in its place. */
export function useMoves<T extends HTMLElement>(rows: readonly unknown[], move: (from: number, to: number) => void) {
  const list = useRef<T>(null), moved = useRef<{ to: number; by: 'up' | 'down' } | null>(null), pressed = useRef<{ at: number; by: 'up' | 'down'; x: number; y: number; t: number } | null>(null);
  useLayoutEffect(() => {
    const m = moved.current, row = m && list.current?.children[m.to];
    moved.current = null;
    if (!m || !(row instanceof HTMLElement)) return;
    const b = (by: string) => row.querySelector<HTMLButtonElement>(`button[data-move="${by}"]`);
    const mine = b(m.by);
    (mine && !mine.disabled ? mine : b(m.by === 'up' ? 'down' : 'up'))?.focus({ preventScroll: true });
  }, [rows]);
  const step = (i: number, by: 'up' | 'down', e: ReactMouseEvent) => {
    const w = pressed.current, still = e.detail > 0 && !!w && w.by === by && e.timeStamp - w.t < 2000 && Math.abs(e.clientX - w.x) < 4 && Math.abs(e.clientY - w.y) < 4;
    const at = still ? w.at : i, to = at + (by === 'up' ? -1 : 1), can = to >= 0 && to < rows.length;
    pressed.current = e.detail > 0 ? { at: can ? to : at, by, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    if (can) { moved.current = { to, by }; move(at, to); }
  };
  return { list, step };
}

/* ---- files for the list ---- */
/** a file of the folder that it can have, and one the sources write */
export interface PartChoice { path: string; size: number; source: boolean }
export interface PartOutput { name: string; size: number }
/** why a file cannot be one of the list's (null: it can) */
const notOne = (path: string, size: number): string | null => (
  /^(.*\/)?out\//.test(path) ? 'it is in out, where the build writes'
    : ASM_SOURCE.test(path) ? (/\.asm$/i.test(path) ? null : 'a source has to be a .asm file to be built by itself')
      : /(\.(mimir|krproj|bat|sh|md|sym|vs|dbg|log|cmd|ps1|gitignore)|\.mimir\.json)$/i.test(path) ? 'it is nothing the C64 loads'
        : size ? null : 'it is empty');

export function AddFiles({ title, text, dir, from, program, used, usedText, own, note, how, onAdd, onClose, toast }: {
  title: string; text: string; dir: string;
  from: { files: readonly PartChoice[]; outputs: readonly PartOutput[]; main: string | null; takeIn: ((list: { name: string; bytes: Uint8Array }[]) => Promise<string[]>) | null };
  /** the program itself can be added */
  program: boolean;
  /** those that are in it already, and how that is said */
  used: ReadonlySet<string>; usedText: string;
  /** the file with the macros, which the sources import */
  own: string;
  /** what more is said of a file that is no source */
  note?: (path: string, size: number) => string;
  /** several can be one: how each way is called (missing: each is one) */
  how?: { each: string; one: string };
  onAdd: (files: { path: string; size: number }[], each: boolean) => void; onClose: () => void; toast: Toast;
}) {
  const { files, outputs, main, takeIn } = from;
  const [ticks, setTicks] = useState<string[]>([]), [find, setFind] = useState(''), [each, setEach] = useState(true);
  const all = useMemo(() => {
    const row = (path: string, size: number, what: string) => ({ path, size, what });
    return [
      ...(program && main ? [row(PROGRAM, 0, kindOf(PROGRAM))] : []),
      ...outputs.map(o => row(`>${o.name}`, o.size, kindOf('>'))),
      ...files.filter(f => !f.source && !notOne(f.path, f.size)).map(f => row(f.path, f.size, note?.(f.path, f.size) ?? '')),
      ...files.filter(f => f.source && !notOne(f.path, f.size) && f.path !== main && f.path !== own).map(f => row(f.path, f.size, kindOf(f.path))),
    ];
  }, [files, outputs, main, own, program]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = all.filter(f => (f.path || main || '').toLowerCase().includes(find.trim().toLowerCase()));
  const tick = (x: string) => setTicks(t => (t.includes(x) ? t.filter(y => y !== x) : [...t, x]));
  const elsewhere = async () => {
    const r = await kr?.assemblerPickImport({ dir }).catch((e: unknown) => { toast(errorText(e), 'err'); return null; });
    if (!r) return;
    const why = (f: { name: string; inside: string | null; bytes: Uint8Array }) => (f.inside && f.inside === main ? 'it is the program: it is in the list by that name' : f.inside && f.inside === own ? 'it has the macros, which the sources import' : notOne(f.inside ?? f.name, f.bytes.length));
    const left = [...r.files.flatMap(f => { const w = why(f); return w ? [`${f.name}: ${w}`] : []; }), ...r.skipped.map(n => `${n}: it is too large`)];
    if (left.length) toast(`Not added: ${left.join('; ')}`, 'warn');
    const good = r.files.filter(f => !why(f)), mine = good.filter(f => f.inside), out = good.filter(f => !f.inside), copied = out.length ? await takeIn?.(out.map(f => ({ name: f.name, bytes: f.bytes }))) ?? [] : [];
    setTicks(t => [...new Set([...t, ...mine.map(f => f.inside!), ...copied])]);
  };
  const chosen = ticks.map(x => all.find(f => f.path === x)).filter(f => !!f);
  return (
    <Modal title={title} className="spdl-add" wide onClose={onClose}>
      <div className="modal-body">
        <p className="muted small">{text}</p>
        <div className="spdl-add-find"><input autoFocus value={find} placeholder="Find a file" aria-label="Find a file" onChange={e => setFind(e.target.value)} /><button className="btn small" onClick={() => void elsewhere()}><Icon name="folder" />From another folder…</button></div>
        <div className="spdl-add-list">
          {shown.map(f => <label key={f.path} className="spdl-add-row"><input type="checkbox" checked={ticks.includes(f.path)} onChange={() => tick(f.path)} /><span className="mono">{f.path === PROGRAM ? main : wroteBy(f.path) ?? f.path}</span><small>{[f.what, used.has(f.path) ? usedText : ''].filter(Boolean).join(', ')}</small><span className="n">{f.size && !ASM_SOURCE.test(f.path) ? fmtBytes(f.size) : ''}</span></label>)}
          {!shown.length && <p className="spdl-none">{all.length ? 'No file has that in its name.' : 'The project has no files for it yet.'}</p>}
        </div>
        {how && chosen.length > 1 && <div className="spdl-add-how"><label className="check"><input type="radio" name="spdl-each" checked={each} onChange={() => setEach(true)} />{how.each}</label><label className="check"><input type="radio" name="spdl-each" checked={!each} onChange={() => setEach(false)} />{how.one}</label></div>}
      </div>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!chosen.length} onClick={() => onAdd(chosen, each)}>{chosen.length ? `Add ${chosen.length} file${chosen.length === 1 ? '' : 's'}` : 'Add'}</button></div>
    </Modal>
  );
}
