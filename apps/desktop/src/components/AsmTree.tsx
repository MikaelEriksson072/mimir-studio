/* The Assembler's files (spec 10.7): the folder's files and folders as a tree, in place of the script editor's library
 * and templates. A click opens a file in the editor (a folder opens and closes); the main file (the one built) is
 * marked, as are a file with changes not yet written and one with problems (a double-click opens it in a tab that stays,
 * a click in the preview tab; AsmTabs is the row of tabs over the code). A right-click (or the ⋯ of a row) gives
 * New file, New folder, Rename, Delete, Set as main file and Show in folder; a new name is typed in the tree itself, with
 * the kinds of file under it (a source, a text file, a batch file, a makefile, a shell script: the name gets its
 * extension, or with none typed yet the kind's usual name). Ctrl+click and Shift+click choose several rows, to delete
 * them together (lib/treepick.ts). */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { ASM_NEW_KINDS, ASM_SOURCE, asmFileKind, asmNewFileName, asmNewFilePath, type AsmNewKind } from '@mimir/core';
import type { AsmEntry } from '../../shared/ipc';
import { Icon } from '../lib/icons';
import type { IconName } from '../lib/icon-paths';
import { cx, fmtBytes } from '../lib/util';
import { pickOf, pickRange, pickToggle } from '../lib/treepick';

/** a name being typed in the tree: a new file or folder in `parent`, or `path` renamed */
export type TreeEdit = { kind: 'file' | 'folder'; parent: string } | { kind: 'rename'; path: string };

/** the icon of a file, by its name */
export function fileIcon(path: string): IconName {
  if (ASM_SOURCE.test(path)) return 'code';
  if (/\.(d64|d71|d81|g64)$/i.test(path)) return 'disk';
  if (/\.(tap|t64)$/i.test(path)) return 'tape';
  if (/\.crt$/i.test(path)) return 'chip';
  if (/\.sid$/i.test(path)) return 'music';
  if (/\.(png|gif|jpe?g|bmp|koa|kla|art|ocp|dd|ddl|fli)$/i.test(path)) return 'image';
  if (/\.(prg|bin|raw|vsf)$/i.test(path)) return 'chip';
  // (a batch file, a script or a makefile: what builds the program)
  const k = asmFileKind(path);
  if (k === 'bat' || k === 'shell' || k === 'powershell' || k === 'make') return 'prompt';
  return 'doc';
}

export const baseName = (path: string) => path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1);
/** a file the sources import from outside the folder, by the name they give it (`C:\lib\irq.asm`, `../lib/irq.asm`) */
export const isOutsidePath = (path: string) => /^([A-Za-z]:)?[\\/]|^\.\.[\\/]/.test(path);
export const parentOf = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

interface AsmTreeProps {
  entries: readonly AsmEntry[];
  /** the folders that are open */
  expanded: ReadonlySet<string>;
  /** the file in the editor, the main file, files with changes not written yet, and the problems of each file */
  shown: string | null;
  main: string | null;
  dirty: ReadonlySet<string>;
  problems: ReadonlyMap<string, number>;
  edit: TreeEdit | null;
  /** the rows chosen together (Ctrl+click, Shift+click; a folder has what is in it), and Delete on them */
  picked: ReadonlySet<string>;
  onPick: (paths: ReadonlySet<string>) => void;
  onDeletePicked: () => void;
  /** a file opened in the editor: in the preview tab, or (`keep`: a double-click, Enter) in a tab that stays; `side`:
   *  in the split editor (Alt+click, Ctrl+Enter) */
  onOpen: (path: string, keep?: boolean, side?: boolean) => void;
  onToggle: (path: string) => void;
  /** the menu of a row (null: of the folder itself, a click below the rows) */
  onMenu: (x: number, y: number, entry: AsmEntry | null) => void;
  /** the name typed: committed (null: given up) */
  onEdit: (name: string | null) => void;
}

export function AsmTree({ entries, expanded, shown, main, dirty, problems, edit, picked, onPick, onDeletePicked, onOpen, onToggle, onMenu, onEdit }: AsmTreeProps) {
  // what each folder holds, in the listing's order (the folders first, by name)
  const kids = useMemo(() => {
    const m = new Map<string, AsmEntry[]>();
    for (const e of entries) { const p = parentOf(e.path); const l = m.get(p); if (l) l.push(e); else m.set(p, [e]); }
    return m;
  }, [entries]);
  // the rows shown: the open folders' contents, depth first
  const rows: { e: AsmEntry; depth: number }[] = [];
  const add = (parent: string, depth: number) => { for (const e of kids.get(parent) ?? []) { rows.push({ e, depth }); if (e.dir && expanded.has(e.path)) add(e.path, depth + 1); } };
  add('', 0);
  const [focus, setFocus] = useState<string | null>(null);
  const host = useRef<HTMLDivElement>(null);
  // files dragged in from outside over a row: the folder they go into when dropped there (the window copies them)
  const [dropOn, setDropOn] = useState<string | null>(null);
  useEffect(() => { const off = () => setDropOn(null); window.addEventListener('drop', off); window.addEventListener('dragend', off); return () => { window.removeEventListener('drop', off); window.removeEventListener('dragend', off); }; }, []);
  const dragOver = (ev: DragEvent) => {
    if (![...ev.dataTransfer.types].includes('Files')) return;
    const p = (ev.target as Element).closest('[role="treeitem"][data-path]')?.getAttribute('data-path') ?? null;
    const e = p == null ? null : entries.find(x => x.path === p);
    setDropOn(p == null ? null : e?.dir ? p : parentOf(p));
  };
  // the row shown in the editor is the one the keys move from
  // (and the one a Shift+click's range begins at)
  const anchor = useRef<string | null>(null);
  useEffect(() => { if (shown) { setFocus(shown); anchor.current = shown; } }, [shown]);

  const unpick = () => { if (picked.size) onPick(new Set()); };
  /** a row put to those chosen or taken from them; the first one joins the file shown when that is the row last clicked,
   *  as in Windows (it is lit in the list as the chosen one) */
  const toggle = (path: string) => {
    const from = !picked.size && shown && shown !== path && focus === shown && rows.some(r => r.e.path === shown) ? new Set([shown]) : picked;
    anchor.current = path;
    onPick(pickToggle(from, path, entries));
  };
  const range = (path: string) => { anchor.current ??= focus ?? path; onPick(pickRange(rows.map(r => r.e.path), anchor.current, path)); };
  const click = (ev: MouseEvent, e: AsmEntry) => {
    setFocus(e.path);
    if (ev.shiftKey) range(e.path);
    else if (ev.ctrlKey || ev.metaKey) toggle(e.path);
    else { unpick(); anchor.current = e.path; if (e.dir) onToggle(e.path); else onOpen(e.path, false, ev.altKey); }
  };

  const menuAt = (ev: MouseEvent, e: AsmEntry | null) => { ev.preventDefault(); ev.stopPropagation(); onMenu(ev.clientX, ev.clientY, e); };
  const keys = (ev: KeyboardEvent) => {
    if (edit || (ev.target as HTMLElement).tagName === 'INPUT') return;
    const i = rows.findIndex(r => r.e.path === focus), cur = rows[i]?.e;
    const ctrl = ev.ctrlKey || ev.metaKey;
    if (picked.size && ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); unpick(); return; }
    if (picked.size && ev.key === 'Delete') { ev.preventDefault(); onDeletePicked(); return; }
    if (ctrl && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'a') { ev.preventDefault(); ev.stopPropagation(); onPick(new Set(entries.filter(e => !parentOf(e.path)).map(e => e.path))); return; }
    if (ctrl && ev.key === ' ' && cur) { ev.preventDefault(); ev.stopPropagation(); toggle(cur.path); return; }
    // (the arrows and Enter leave what was chosen; Shift chooses on the way, Ctrl only moves)
    const go = (j: number) => { const r = rows[Math.max(0, Math.min(rows.length - 1, j))]; if (r) { if (ev.shiftKey) range(r.e.path); else if (!ctrl) { unpick(); anchor.current = r.e.path; } setFocus(r.e.path); host.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(r.e.path)}"]`)?.focus(); } };
    if (ev.key === 'ArrowDown') { ev.preventDefault(); go(i + 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); go(i - 1); }
    else if (ev.key === 'ArrowRight' && cur?.dir && !expanded.has(cur.path)) { ev.preventDefault(); unpick(); onToggle(cur.path); }
    else if (ev.key === 'ArrowLeft' && cur) { ev.preventDefault(); if (cur.dir && expanded.has(cur.path)) { unpick(); onToggle(cur.path); } else { const p = parentOf(cur.path); if (p) go(rows.findIndex(r => r.e.path === p)); } }
    else if (ev.key === 'Enter' && cur) { ev.preventDefault(); unpick(); if (cur.dir) onToggle(cur.path); else onOpen(cur.path, true, ev.ctrlKey || ev.metaKey); }
    else if ((ev.key === 'F2' || ev.key === 'Delete' || ev.key === 'ContextMenu') && cur) {
      ev.preventDefault();
      const r = host.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(cur.path)}"]`)?.getBoundingClientRect();
      onMenu(r ? r.left + 24 : 0, r ? r.bottom : 0, cur);
    }
  };

  const input = (depth: number, value: string, icon: IconName | null, label: string, kinds?: NameKinds) => (
    <NameInput value={value} label={label} onDone={onEdit} depth={depth} icon={icon} kinds={kinds} />
  );
  const newAt = edit && edit.kind !== 'rename' ? edit : null;
  // (the paths the folder has: a kind's usual name is offered only when it is not taken)
  const taken = useMemo(() => new Set(entries.map(e => e.path)), [entries]);
  const newRow = (parent: string, depth: number) => newAt && newAt.parent === parent
    ? newAt.kind === 'folder' ? input(depth, '', 'folder', 'Name of the new folder') : input(depth, '', null, 'Name of the new file', { parent, taken }) : null;

  return (
    <div className={cx('asm-tree', picked.size > 0 && 'picking', dropOn === '' && 'drop-top')} role="tree" aria-label="Files" aria-multiselectable ref={host} onKeyDown={keys} onContextMenu={e => menuAt(e, null)}
      onDragOver={dragOver} onDragLeave={ev => { if (!host.current?.contains(ev.relatedTarget as Node)) setDropOn(null); }}>
      {newRow('', 0)}
      {rows.map(({ e, depth }) => {
        const name = baseName(e.path), n = problems.get(e.path) ?? 0;
        if (edit?.kind === 'rename' && edit.path === e.path) return <div key={e.path}>{input(depth, name, e.dir ? 'folder' : null, `New name of ${name}`)}</div>;
        const open = e.dir && expanded.has(e.path), chosen = pickOf(picked, e.path) != null;
        return (
          <div key={e.path}>
            <div role="treeitem" aria-label={name} aria-level={depth + 1} aria-expanded={e.dir ? open : undefined} aria-selected={picked.size ? chosen : !e.dir && e.path === shown}
              data-path={e.path} tabIndex={(focus ?? rows[0]?.e.path) === e.path ? 0 : -1}
              className={cx('asm-row', e.dir && 'dir', !e.dir && e.path === shown && 'on', e.path === main && 'main', chosen && 'picked', e.dir && dropOn === e.path && 'drop-into')} style={{ paddingLeft: 6 + depth * 14 }}
              title={e.dir ? e.path : `${e.path} · ${fmtBytes(e.size)}${e.path === main ? ' · the main file: Run and Build build it' : ''}${dirty.has(e.path) ? ' · changes not written yet' : ''}${n ? ` · ${n} problem${n === 1 ? '' : 's'}` : ''}`}
              onClick={ev => click(ev, e)} onDoubleClick={ev => { if (!e.dir && !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) onOpen(e.path, true); }} onContextMenu={ev => { setFocus(e.path); menuAt(ev, e); }}>
              {e.dir ? <Icon name="chevron" size={11} className={cx('asm-caret', open && 'open')} /> : <span className="asm-caret" />}
              <Icon name={e.dir ? 'folder' : fileIcon(e.path)} size={13} className="asm-ico" />
              <span className="asm-name">{name}</span>
              {e.path === main && <span className="asm-main" title="The main file: Run and Build build it">main</span>}
              {n > 0 && <span className="count bad" aria-label={`${n} problem${n === 1 ? '' : 's'}`}>{n}</span>}
              {dirty.has(e.path) && <span className="asm-dirty" aria-label="not written yet" />}
              <button className="icon-btn asm-row-more" tabIndex={-1} aria-label={`More for ${name}`} title="New file, rename, delete, set as main file…" onClick={ev => menuAt(ev, e)}><Icon name="more" size={13} /></button>
            </div>
            {open && newRow(e.path, depth + 1)}
          </div>
        );
      })}
      {!rows.length && !newAt && <p className="asm-tree-empty muted small">The folder is empty: + makes a file.</p>}
    </div>
  );
}

/** the kinds a new file's name may be given: where it goes and the paths the folder has */
interface NameKinds { parent: string; taken: ReadonlySet<string> }
/** a name typed in the tree: Enter commits it, Esc (or leaving it empty) gives it up. A new file's (`kinds`) has the kinds
 *  of file under it: a click gives the name the kind's extension (with nothing typed: the kind's usual name, one the
 *  folder does not have), the name before the extension selected; the icon is the one the name typed has (`icon`
 *  null) */
function NameInput({ value, label, onDone, depth, icon, kinds }: { value: string; label: string; onDone: (name: string | null) => void; depth: number; icon: IconName | null; kinds?: NameKinds }) {
  const [v, setV] = useState(value);
  const done = useRef(false), field = useRef<HTMLInputElement>(null);
  const finish = (name: string | null) => { if (done.current) return; done.current = true; onDone(name); };
  const selectStem = (el: HTMLInputElement, name: string) => { const dot = name.lastIndexOf('.'); el.setSelectionRange(0, dot > 0 ? dot : name.length); };
  // (a kind's name selected up to its extension as soon as the input has it: a key pressed right after goes there)
  const selectNext = useRef<string | null>(null);
  useLayoutEffect(() => { const n = selectNext.current, el = field.current; if (n != null && el) { selectNext.current = null; el.focus(); selectStem(el, n); } });
  const choose = (kind: AsmNewKind) => {
    if (!kinds) return;
    const name = asmNewFileName(kind, v, kinds.parent, kinds.taken);
    selectNext.current = name;
    setV(name);
  };
  // (the file the name typed makes: a name without an extension is a source)
  const made = v.trim() ? asmNewFilePath(v.trim()) : null, typedKind = made ? asmFileKind(made) : null;
  return (
    <div className={cx(kinds && 'asm-new')}>
      <div className="asm-row asm-row-edit" style={{ paddingLeft: 6 + depth * 14 }}>
        <Icon name={icon ?? fileIcon(made ?? 'x.asm')} size={13} />
        <input ref={field} className="asm-name-input" autoFocus aria-label={label} value={v} spellCheck={false}
          onFocus={e => selectStem(e.target, value)}
          onChange={e => setV(e.target.value)} onBlur={() => finish(v.trim() && v.trim() !== value ? v.trim() : null)}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') finish(v.trim() && v.trim() !== value ? v.trim() : null); if (e.key === 'Escape') finish(null); }} />
      </div>
      {kinds && <div className="asm-new-kinds" role="group" aria-label="Kind of the new file" style={{ paddingLeft: 25 + depth * 14 }}>
        {ASM_NEW_KINDS.map(k => (
          <button key={k.kind} type="button" tabIndex={-1} className={cx('asm-new-kind', typedKind === k.kind && 'on')} aria-label={k.label}
            title={`${k.label}: ${k.about}`} onMouseDown={e => e.preventDefault()} onClick={() => choose(k.kind)}>{k.label}</button>
        ))}
      </div>}
    </div>
  );
}

interface AsmTabsProps {
  /** the files open, in their order; the one that is a preview (shown in italics); the one shown */
  open: readonly string[];
  preview: string | null;
  shown: string | null;
  main: string | null;
  dirty: ReadonlySet<string>;
  problems: ReadonlyMap<string, number>;
  /** the files open from outside the folder (read only): each one's tip, what it is and where it was found */
  outside?: ReadonlyMap<string, string>;
  onShow: (path: string) => void;
  /** a preview kept open (a double-click on its tab) */
  onKeep: (path: string) => void;
  onClose: (paths: string[]) => void;
  /** a tab dragged to before `before` (null: to the end) */
  onMove: (path: string, before: string | null) => void;
  onMenu: (x: number, y: number, path: string) => void;
}

/** The Assembler's open files as tabs over the code (spec 10.7): a click shows a file, a double-click keeps a preview
 *  open, × or a middle click closes one, a drag puts it elsewhere in the row, and a right-click gives the rest. Two files
 *  of the same name say their folders. */
export function AsmTabs({ open, preview, shown, main, dirty, problems, outside, onShow, onKeep, onClose, onMove, onMenu }: AsmTabsProps) {
  const row = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ path: string; before: string | null } | null>(null);
  // the tab shown is in view in the row
  useEffect(() => { row.current?.querySelector('.asm-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [shown, open.length]);
  const names = new Map<string, number>();
  for (const p of open) names.set(baseName(p), (names.get(baseName(p)) ?? 0) + 1);
  if (!open.length) return null;
  return (
    <div className="tabs small asm-tabs" role="tablist" aria-label="Open files" ref={row}
      onWheel={e => { if (row.current && e.deltaY && !e.shiftKey) row.current.scrollLeft += e.deltaY; }}
      onDragOver={e => { if (drag) { e.preventDefault(); if (e.target === row.current) setDrag({ ...drag, before: null }); } }}
      onDrop={e => { if (!drag) return; e.preventDefault(); onMove(drag.path, drag.before); setDrag(null); }}>
      {open.map(p => {
        const name = baseName(p), n = problems.get(p) ?? 0, twin = (names.get(name) ?? 0) > 1, out = outside?.get(p);
        return (
          <div key={p} role="tab" aria-selected={p === shown} aria-label={name} tabIndex={p === shown ? 0 : -1} draggable
            className={cx('tab asm-tab', p === shown && 'on', p === preview && 'preview', out != null && 'outside', drag?.before === p && drag.path !== p && 'drop-before')}
            title={`${out ?? p}${p === main ? ' · the main file' : ''}${p === preview ? ' · a preview: the next file opened from the list takes its place (a double-click keeps it)' : ''}${dirty.has(p) ? ' · changes not written yet' : ''}`}
            onClick={() => onShow(p)} onDoubleClick={() => onKeep(p)}
            onMouseDown={e => { if (e.button === 1) e.preventDefault(); }}
            onAuxClick={e => { if (e.button === 1) { e.preventDefault(); onClose([p]); } }}
            onContextMenu={e => { e.preventDefault(); onMenu(e.clientX, e.clientY, p); }}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onShow(p); } }}
            onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p); setDrag({ path: p, before: null }); }}
            onDragOver={e => { if (!drag) return; e.preventDefault(); e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); const i = open.indexOf(p); const before = e.clientX < r.left + r.width / 2 ? p : open[i + 1] ?? null; if (before !== drag.before) setDrag({ ...drag, before }); }}
            onDragEnd={() => setDrag(null)}>
            <Icon name={out != null ? 'lock' : fileIcon(p)} size={12} className={cx('asm-ico', p === main && 'main')} />
            <span className="asm-tab-name">{name}</span>
            {twin && out == null && parentOf(p) && <span className="asm-tab-dir">{parentOf(p)}</span>}
            {n > 0 && <span className="count bad" aria-label={`${n} problem${n === 1 ? '' : 's'}`}>{n}</span>}
            <button className={cx('asm-tab-x', dirty.has(p) && 'dirty')} tabIndex={-1} aria-label={`Close ${name}`} title="Close (Ctrl+F4, or a middle click on the tab)"
              onClick={e => { e.stopPropagation(); onClose([p]); }}><Icon name="x" size={11} /></button>
          </div>
        );
      })}
    </div>
  );
}
