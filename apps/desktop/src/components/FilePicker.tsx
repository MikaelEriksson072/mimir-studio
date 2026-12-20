/* Mimir's own file picker (spec 13.5v): where Mimir opens or mounts a file (a program, a cartridge, a snapshot, a disk,
 * a tape, a project, a source) or asks for a folder, the main process asks the window for it (picker:ask) in place of
 * Windows' dialog, as the setting Settings → General → File picker says. It is one side of the Files window: a folder
 * of this computer listed (files:call `list`), the dialog's filter set, so that only the files the request takes are
 * shown (with the others a choice away), opening in the folder last used for that kind of file, which the main process
 * keeps for each kind (recent.ts: a tape's folder is not a disk's).
 *
 * The keys are a file commander's: Enter into a folder, or on a file picks it; Backspace up; Insert or Space marks
 * where several may be picked; a letter goes to the next name starting with it; Ctrl+L to the path; F7 a new folder;
 * Ctrl+Shift+C copies the folder's path (as the copy button at the end of the crumbs does; a crumb right-clicked copies
 * its own). Esc cancels. Windows' dialog… asks for Windows' own dialog this once.
 *
 * Where a disk is mounted (Mount disk, Smart attach in the re-assembler) Auto Run (Ctrl+Enter) is there too: with a .d64
 * or a .g64 picked, the disk is mounted as Open mounts it, and its first program is loaded and run as F5 runs it.
 *
 * To save (in place of Windows' Save dialog) the name field has the name suggested: a name typed there is written in
 * the folder the picker is in (the filter's extension added when it has none), a whole path where it says, a folder
 * typed is gone into; a file picked in the list is written over once that is said yes to. */
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from 'react';
import type { FmEntry, FmListing, FmPlace, FmRequest, FmResult, FmStart } from '../../shared/ipc';
import { filterExtensions, filterLabel, filterTakes, runnableDisk, type PickerAskEvent, type PickerFilter } from '../../shared/picker';
import { favAt, favsOf, favToggle, favWhere, placePath, samePlace, FAVS_MAX, type FmFav } from '../lib/fmfavs';
import { Icon } from '../lib/icons';
import { cx, errorText } from '../lib/util';
import { fmDate, fmKind, fmSize } from './FileManager';

/** the Files window's own store: the picker shares its favourites with it */
const FILES_KEY = 'kr.files';
/** the picker's order of the names, kept */
const KEY = 'kr.picker';
const ROWS_MAX = 3000;
const ALL: PickerFilter = { name: 'All files', extensions: ['*'] };

type SortBy = 'name' | 'size' | 'kind' | 'date';

async function ask(req: FmRequest): Promise<FmResult> {
  const kr = window.kr;
  if (!kr) return { ok: false, error: 'The file picker works in the desktop app only' };
  try { return await kr.files(req); } catch (e) { return { ok: false, error: errorText(e) }; }
}

function keptSort(): { by: SortBy; desc: boolean } {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { by?: string; desc?: boolean } | null;
    const by = (['name', 'size', 'kind', 'date'] as const).find(b => b === k?.by) ?? 'name';
    return { by, desc: k?.desc === true };
  } catch { return { by: 'name', desc: false }; }
}
function keptFavs(): FmFav[] {
  try { return favsOf(JSON.parse(localStorage.getItem(FILES_KEY) ?? 'null')).filter(f => f.place.dev === 'pc' && !f.place.inside); } catch { return []; }
}
/** the favourites written back into the Files window's store, its other favourites (the device's, an image's) kept */
function keepFavs(pc: FmFav[]): void {
  try {
    const k = (JSON.parse(localStorage.getItem(FILES_KEY) ?? 'null') ?? {}) as Record<string, unknown>;
    const others = favsOf(k).filter(f => f.place.dev !== 'pc' || f.place.inside);
    localStorage.setItem(FILES_KEY, JSON.stringify({ ...k, favs: [...pc, ...others] }));
  } catch { /* not kept */ }
}

const pathOf = (p: FmPlace, e: FmEntry): string => (p.path === '' ? e.id : `${p.path.replace(/[\\/]+$/, '')}${p.path.includes('/') && !p.path.includes('\\') ? '/' : '\\'}${e.id}`);
const baseOf = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';

export interface FilePickerProps {
  ask: PickerAskEvent;
  /** the paths picked (checked by the main process again); null: cancelled; `windows`: Windows' own dialog in its place;
   *  `run`: Auto Run, the disk images picked mounted and run */
  onAnswer: (paths: string[] | null, windows?: boolean, run?: boolean) => void;
}

export function FilePicker({ ask: q, onAnswer }: FilePickerProps) {
  const filters = useMemo(() => (q.folder ? [] : q.filters.some(f => filterTakes(f, 'x.anything') && filterTakes(f, 'x')) ? q.filters : [...q.filters, ALL]), [q]);
  const [filter, setFilter] = useState(0);
  const [listing, setListing] = useState<FmListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [at, setAt] = useState(0);
  const [sel, setSel] = useState<ReadonlySet<string>>(new Set());
  const [find, setFind] = useState('');
  const [sort, setSort] = useState(keptSort);
  const [starts, setStarts] = useState<FmStart[]>([]);
  const [favs, setFavs] = useState<FmFav[]>(keptFavs);
  const [name, setName] = useState(q.save ? q.name ?? '' : '');
  /** to save: the file there already that would be written over, asked about */
  const [replace, setReplace] = useState<string | null>(null);
  /** the cursor moved by the user: only then does it put a file's name in the name field to save as */
  const touched = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  /** what was done, said in the status line until the next folder (a path copied) */
  const [said, setSaid] = useState<string | null>(null);
  const [newDir, setNewDir] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null), nameRef = useRef<HTMLInputElement>(null), last = useRef<FmPlace | null>(null);
  /** the name the cursor goes to once the rows of a folder listed are made */
  const want = useRef<string | null>(null);

  /** the rows shown: folders first, then the files the filter takes (and the find box's text), in the order asked for */
  const rows = useMemo(() => {
    const f = filters[filter], text = find.trim().toLowerCase();
    let list = (listing?.entries ?? []).filter(e => (e.kind === 'dir' ? true : !q.folder && filterTakes(f, e.name)));
    if (text) list = list.filter(e => e.name.toLowerCase().includes(text));
    const dir = sort.desc ? -1 : 1;
    const cmp = (a: FmEntry, b: FmEntry): number => {
      const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });
      if (sort.by === 'size') return ((a.size ?? -1) - (b.size ?? -1)) * dir || byName;
      if (sort.by === 'date') return ((a.modified ?? 0) - (b.modified ?? 0)) * dir || byName;
      if (sort.by === 'kind') return fmKind(a).localeCompare(fmKind(b)) * dir || byName;
      return byName * dir;
    };
    return [...list].sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || cmp(a, b));
  }, [listing, filters, filter, find, sort, q.folder]);
  const hidden = (listing?.entries.length ?? 0) - (listing?.entries ?? []).filter(e => e.kind === 'dir' || (!q.folder && filterTakes(filters[filter], e.name))).length;
  const up = listing?.parent ? 1 : 0;
  const cur = rows[at - up] ?? null;
  const drives = listing?.place.path === '';

  /** a folder listed; `on`: the name the cursor goes to */
  const load = useCallback(async (place: FmPlace, on?: string | null, given?: FmListing) => {
    setBusy(true);
    const r: FmResult = given ? { ok: true, listing: given } : await ask({ op: 'list', at: place });
    setBusy(false);
    if (!r.ok || !r.listing) {
      // (a folder that cannot be read: the picker stays where it was, when it was somewhere)
      if (last.current && !samePlace(last.current, place)) { setNote(r.ok ? 'Nothing to list there' : r.error); return; }
      setListing(null); setError(r.ok ? 'Nothing to list there' : r.error); return;
    }
    const l = r.listing;
    last.current = l.place;
    setListing(l); setError(null); setNote(null); setSaid(null); setSel(new Set()); setFind(''); setAt(0);
    want.current = on ?? null;
  }, []);
  useEffect(() => {
    if (want.current == null) return;
    const k = rows.findIndex(e => e.name.toLowerCase() === want.current!.toLowerCase());
    want.current = null;
    setAt(k >= 0 ? k + up : 0);
  }, [rows, up]);

  useEffect(() => {
    void ask({ op: 'places' }).then((r) => { if (r.ok && r.places) setStarts(r.places.filter(s => s.place.dev === 'pc')); });
    void (async () => {
      if (q.start) {
        const r = await ask({ op: 'list', at: { dev: 'pc', path: q.start } });
        if (r.ok && r.listing) { await load(r.listing.place, q.name, r.listing); return; }
      }
      await load({ dev: 'pc', path: '' });
    })();
  }, [q, load]);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(sort)); } catch { /* not kept */ } }, [sort]);
  useEffect(() => { listRef.current?.focus(); }, []);
  useEffect(() => { listRef.current?.querySelector('[data-cur="true"]')?.scrollIntoView({ block: 'nearest' }); }, [at, rows]);
  // (the name field says what Open takes: the marked files, else the file under the cursor)
  useEffect(() => {
    if (q.folder || (q.save && !touched.current)) return;
    const marked = rows.filter(e => sel.has(e.id));
    if (marked.length) setName(marked.map(e => (marked.length > 1 ? `"${e.name}"` : e.name)).join(' '));
    else if (cur && cur.kind !== 'dir') setName(cur.name);
  }, [sel, cur, rows, q.folder]);

  const goUp = () => { if (listing?.parent) void load(listing.parent, listing.place.path === '' ? null : baseOf(listing.place.path) || listing.place.path); };
  const into = (e: FmEntry) => { if (listing) void load({ dev: 'pc', path: pathOf(listing.place, e) }); };

  /** the files picked: the marked ones, else `e` (the row under the cursor) */
  const pickFiles = (e: FmEntry | null) => {
    if (!listing) return;
    if (q.save) { if (e && e.kind !== 'dir') { setName(e.name); setReplace(pathOf(listing.place, e)); } return; }
    const marked = rows.filter(r => sel.has(r.id) && r.kind !== 'dir');
    const list = marked.length && (!e || sel.has(e.id)) ? marked : e && e.kind !== 'dir' ? [e] : [];
    if (!list.length) return;
    onAnswer((q.many ? list : list.slice(0, 1)).map(r => pathOf(listing.place, r)));
  };
  /** the files Auto Run takes: the marked ones, else the one under the cursor; none unless they are all disk images */
  const runFiles = (): FmEntry[] => {
    if (!q.run || !listing) return [];
    const marked = rows.filter(r => sel.has(r.id) && r.kind !== 'dir');
    const list = marked.length ? marked : cur && cur.kind !== 'dir' ? [cur] : [];
    return list.length && list.every(e => runnableDisk(e.name)) ? list : [];
  };
  const autoRun = () => {
    const list = runFiles();
    if (listing && list.length) onAnswer((q.many ? list : list.slice(0, 1)).map(r => pathOf(listing.place, r)), false, true);
  };
  /** what is typed in the name field: a path of its own or a name in this folder; a folder is gone into, a file picked */
  const pickTyped = async () => {
    const t = name.trim();
    if (q.folder) { if (listing && !drives) onAnswer([listing.place.path]); return; }
    if (q.save) { await saveTyped(t); return; }
    if (!t) { pickFiles(cur); return; }
    // (several names in quotes, as the field shows marked files: those in this folder)
    const quoted = [...t.matchAll(/"([^"]+)"/g)].map(m => m[1]);
    if (quoted.length > 1 && listing) {
      const found = quoted.map(n => listing.entries.find(e => e.kind !== 'dir' && e.name.toLowerCase() === n.toLowerCase())).filter((e): e is FmEntry => !!e);
      if (found.length) { onAnswer((q.many ? found : found.slice(0, 1)).map(e => pathOf(listing.place, e))); return; }
    }
    const one = quoted[0] ?? t;
    const abs = /^([a-z]:[\\/]|\\\\|\/)/i.test(one);
    if (!abs && !listing?.place.path) { setNote('Go into a drive or a folder first, or type the whole path'); return; }
    const path = abs ? one : `${listing!.place.path.replace(/[\\/]+$/, '')}\\${one}`;
    const r = await ask({ op: 'locate', path });
    if (!r.ok || !r.listing) { setNote(r.ok ? `${one} is not there` : r.error); return; }
    if (!r.name) { await load(r.listing.place, null, r.listing); setName(''); return; }
    onAnswer([path]);
  };
  /** to save: the name or path typed; a folder is gone into, a file there is asked about, else it is written */
  const saveTyped = async (t: string) => {
    if (!t) { setNote('Type a name for the file'); return; }
    const abs = /^([a-z]:[\\/]|\\\\|\/)/i.test(t);
    if (!abs && !listing?.place.path) { setNote('Go into a drive or a folder first, or type the whole path'); return; }
    const typed = abs ? t : `${listing!.place.path.replace(/[\\/]+$/, '')}\\${t}`;
    const there = await ask({ op: 'locate', path: typed });
    if (there.ok && there.listing && !there.name) { await load(there.listing.place, null, there.listing); setName(q.name ?? ''); return; }
    const base = baseOf(typed);
    if (!base || /[<>:"|?*]/.test(base)) { setNote(`${base || 'That'} cannot be a file's name in Windows`); return; }
    // (no extension typed: the filter's, as Windows' dialog adds it)
    const ext = filterExtensions(filters[filter]);
    const path = ext && !/\.[^.\\/]+$/.test(base) ? `${typed}.${ext[0]}` : typed;
    const r = path === typed ? there : await ask({ op: 'locate', path });
    if (r.ok && r.name) { setReplace(path); return; }
    if (r.ok && r.listing && !r.name) { setNote(`${baseOf(path)} is a folder`); return; }
    const dir = path.replace(/[\\/][^\\/]*$/, '') || path;
    const d = await ask({ op: 'locate', path: /^[a-z]:$/i.test(dir) ? `${dir}\\` : dir });
    if (!d.ok || d.name) { setNote(`The folder ${dir} is not there`); return; }
    onAnswer([path]);
  };
  const makeDir = async (dirName: string) => {
    if (!listing || drives) return;
    const r = await ask({ op: 'mkdir', at: listing.place, name: dirName });
    setNewDir(null);
    if (!r.ok) { setNote(r.error); return; }
    await load(listing.place, r.made ?? dirName);
  };
  const toggleFav = () => {
    if (!listing || drives) return;
    const r = favToggle(favs, listing.place, listing.crumbs.map(c => c.name));
    if (r === 'full') { setNote(`${FAVS_MAX} favourites at most: take one out in the Files window first`); return; }
    setFavs(r.favs); keepFavs(r.favs);
  };

  /** the path of the folder the picker is in (or of a crumb) on the clipboard */
  const copyPath = (place = listing?.place) => {
    const path = place ? placePath(place) : '';
    if (!path) { setNote('This PC has no path: go into a drive or a folder first'); return; }
    navigator.clipboard.writeText(path).then(() => { setNote(null); setSaid(`Copied ${path}`); }, err => setNote(`Not copied: ${errorText(err)}`));
  };

  const move = (to: number, mark = false) => {
    touched.current = true;
    const n = rows.length + up, next = Math.max(0, Math.min(n - 1, to));
    if (mark && q.many) {
      const e = rows[at - up];
      if (e && e.kind !== 'dir') setSel((s) => { const m = new Set(s); if (m.has(e.id)) m.delete(e.id); else m.add(e.id); return m; });
    }
    setAt(next);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const done = () => { e.preventDefault(); e.stopPropagation(); };
    const ctrl = e.ctrlKey || e.metaKey;
    switch (e.key) {
      case 'ArrowDown': done(); move(at + 1, e.shiftKey); return;
      case 'ArrowUp': done(); move(at - 1, e.shiftKey); return;
      case 'PageDown': done(); move(at + 15); return;
      case 'PageUp': done(); move(at - 15); return;
      case 'Home': done(); move(0); return;
      case 'End': done(); move(rows.length + up - 1); return;
      case 'Insert': case ' ': done(); move(at + 1, true); return;
      case 'Backspace': done(); goUp(); return;
      case 'F7': done(); if (!drives && listing) setNewDir(''); return;
      case 'Enter': {
        done();
        if (ctrl) { autoRun(); return; }
        if (at < up) { goUp(); return; }
        if (!cur) return;
        if (cur.kind === 'dir') into(cur); else pickFiles(cur);
        return;
      }
      default:
    }
    if (ctrl && e.shiftKey && e.key.toLowerCase() === 'c') { done(); copyPath(); return; }
    if (ctrl && e.key.toLowerCase() === 'a' && q.many) { done(); setSel(new Set(rows.filter(r => r.kind !== 'dir').map(r => r.id))); return; }
    if (ctrl && e.key.toLowerCase() === 'l') { done(); nameRef.current?.focus(); nameRef.current?.select(); return; }
    if (ctrl && e.key.toLowerCase() === 'r') { done(); if (listing) void load(listing.place, cur?.name); return; }
    if (ctrl && e.key.toLowerCase() === 'd') { done(); toggleFav(); return; }
    // (a letter or a digit: the next name that starts with it)
    if (!ctrl && !e.altKey && e.key.length === 1 && /\S/.test(e.key)) {
      done();
      const k = e.key.toLowerCase(), n = rows.length;
      for (let i = 1; i <= n; i++) {
        const j = (at - up + i + n) % n;
        if (rows[j]?.name.toLowerCase().startsWith(k)) { setAt(j + up); return; }
      }
    }
  };
  const onRow = (k: number, e: MouseEvent) => {
    touched.current = true;
    const row = rows[k - up];
    if (q.many && row && row.kind !== 'dir' && (e.ctrlKey || e.metaKey)) { setSel((s) => { const m = new Set(s); if (m.has(row.id)) m.delete(row.id); else m.add(row.id); return m; }); setAt(k); return; }
    if (q.many && e.shiftKey) {
      const [a, b] = [Math.min(at, k), Math.max(at, k)];
      setSel(new Set(rows.slice(Math.max(0, a - up), b - up + 1).filter(r => r.kind !== 'dir').map(r => r.id)));
      setAt(k); return;
    }
    setSel(new Set()); setAt(k);
  };
  const sortBy = (by: SortBy) => setSort(s => (s.by === by ? { by, desc: !s.desc } : { by, desc: false }));
  // (a file or a folder dropped from Windows' Explorer: the picker goes to its folder, the cursor on it)
  const onDrop = (e: DragEvent) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); e.stopPropagation();
    const path = window.kr?.droppedPath(e.dataTransfer.files[0]) ?? '';
    if (!path) return;
    void ask({ op: 'locate', path }).then((r) => { if (r.ok && r.listing) void load(r.listing.place, r.name, r.listing); else if (!r.ok) setNote(r.error); });
  };

  const fav = listing && !drives ? favAt(favs, listing.place) : -1;
  const start = starts.find(s => listing && samePlace(s.place, listing.place)) ?? null;
  const goPick = (v: string) => {
    if (v === 'star') { toggleFav(); return; }
    const k = Number(v.slice(1)), place = v[0] === 's' ? starts[k]?.place : v[0] === 'f' ? favs[k]?.place : undefined;
    if (place) void load(place);
  };
  const marked = rows.filter(e => sel.has(e.id));
  const canRun = runFiles().length > 0;
  const canOpen = q.folder ? !!listing && !drives : q.save ? !!name.trim() : !!name.trim() || marked.length > 0 || (!!cur && cur.kind !== 'dir');
  const head = (by: SortBy, label: string, cls: string) => (
    <button className={cx('fm-col', cls, sort.by === by && 'on')} onClick={() => sortBy(by)} title={`Sort by ${label.toLowerCase()}`}>
      {label}{sort.by === by && <span aria-hidden="true">{sort.desc ? ' ▾' : ' ▴'}</span>}
    </button>
  );

  return (
    <div className="modal-back fp-back" onMouseDown={() => onAnswer(null)} onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); } }} onDrop={onDrop}>
      <div className="modal fp-modal" role="dialog" aria-modal="true" aria-label={q.title} onMouseDown={e => e.stopPropagation()}
        // (the picker's keys are its own: nothing behind it, the window's shortcuts and the other dialogs, sees them)
        onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); if (replace) setReplace(null); else if (newDir != null) setNewDir(null); else onAnswer(null); } e.stopPropagation(); }}>
        <div className="modal-head"><span><Icon name={q.folder ? 'folder' : 'files'} size={15} /> {q.title}</span>
          <button className="icon-btn" onClick={() => onAnswer(null)} aria-label="Close" title="Cancel (Esc)"><Icon name="x" /></button></div>
        <section className="fm-pane on fp-pane" aria-label="Files to pick from">
          <div className="fm-where">
            <select className="fm-places" aria-label="Go to" value={start ? `s${starts.indexOf(start)}` : fav >= 0 ? `f${fav}` : ''} onChange={e => goPick(e.target.value)}>
              <option value="" disabled>Go to…</option>
              {starts.map((s, k) => <option key={`s${k}`} value={`s${k}`}>{s.kind === 'drive' ? `Drive ${s.label}` : s.label}</option>)}
              <optgroup label="Favourites">
                {favs.map((f, k) => <option key={`f${k}`} value={`f${k}`} title={favWhere(f)}>{f.label}</option>)}
                {fav < 0 && <option value="star" disabled={!listing || drives}>★ Add this folder to the favourites</option>}
              </optgroup>
            </select>
            <button className={cx('icon-btn fm-fav', fav >= 0 && 'on')} disabled={!listing || drives} aria-pressed={fav >= 0} onClick={toggleFav}
              title={fav >= 0 ? 'A favourite, in the Go to… list here and in the Files window: click to take it out (Ctrl+D)' : 'Make this folder a favourite: it comes in the Go to… list here and in the Files window (Ctrl+D)'}
              aria-label={fav >= 0 ? 'Take this folder out of the favourites' : 'Add this folder to the favourites'}><Icon name="star" size={14} /></button>
            <button className="icon-btn" disabled={!listing?.parent} onClick={goUp} title="Up one level (Backspace)" aria-label="Up one level"><Icon name="left" size={14} /></button>
            <button className="icon-btn" disabled={!listing} onClick={() => listing && void load(listing.place, cur?.name)} title="Read this folder again (Ctrl+R)" aria-label="Read again"><Icon name="reset" size={14} /></button>
            <button className="icon-btn" disabled={!listing || drives} onClick={() => setNewDir('')} title="A new folder here (F7)" aria-label="New folder"><Icon name="folder" size={14} /></button>
            <input className="fm-filter" value={find} onChange={e => { setFind(e.target.value); setAt(0); }} placeholder="Find in the names" aria-label="Find in the names" spellCheck={false}
              onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); setFind(''); listRef.current?.focus(); } if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.focus(); } }} />
          </div>
          <nav className="fm-crumbs" aria-label="Where the picker is">
            {(listing?.crumbs ?? []).map((c, k, all) => (
              <span key={k}>{k > 0 && <span className="fm-sep" aria-hidden="true">›</span>}
                <button className={cx('fm-crumb', k === all.length - 1 && 'last')} onClick={() => void load(c.place)}
                  onContextMenu={(e) => { e.preventDefault(); copyPath(c.place); }} title={placePath(c.place) ? `${placePath(c.place)} (right-click copies the path)` : c.name}>{c.name}</button></span>
            ))}
            {!listing && <span className="fm-crumb last">This PC</span>}
            <button className="icon-btn fm-copy" disabled={!listing || drives} onClick={() => copyPath()} title="Copy this folder's path to the clipboard (Ctrl+Shift+C)" aria-label="Copy the path"><Icon name="copy" size={13} /></button>
          </nav>
          {newDir != null && (
            <form className="fp-newdir" onSubmit={(e) => { e.preventDefault(); if (newDir.trim()) void makeDir(newDir.trim()); }}>
              <label>New folder in {baseOf(listing?.place.path ?? '') || listing?.place.path}
                <input autoFocus value={newDir} maxLength={200} spellCheck={false} aria-label="The new folder's name" onChange={e => setNewDir(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNewDir(null); listRef.current?.focus(); } }} /></label>
              <button type="submit" className="btn small" disabled={!newDir.trim()}>Make it</button>
              <button type="button" className="btn small ghost" onClick={() => { setNewDir(null); listRef.current?.focus(); }}>Cancel</button>
            </form>
          )}
          <div className="fm-cols" role="presentation">{head('name', 'Name', 'name')}{head('size', 'Size', 'size')}{head('kind', 'Kind', 'kind')}{head('date', 'Date', 'date')}</div>
          <div className="fm-list" role="listbox" aria-multiselectable={q.many} aria-label="Files" tabIndex={0} ref={listRef} onKeyDown={onKey} aria-busy={busy}>
            {error != null && !listing ? (
              <div className="fm-error" role="alert">
                <p>{error}</p>
                <div className="fm-error-btns"><button className="btn small" onClick={() => void load({ dev: 'pc', path: '' })}>This PC's drives</button></div>
              </div>
            ) : (
              <>
                {up === 1 && (
                  <div className={cx('fm-row up', at === 0 && 'cur')} role="option" aria-selected={false} aria-label="Up one level" data-cur={at === 0} onMouseDown={e => onRow(0, e)} onDoubleClick={goUp}>
                    <span className="fm-name"><Icon name="left" size={13} /><span>..</span></span><span className="fm-size" /><span className="fm-kind">Up one level</span><span className="fm-date" />
                  </div>
                )}
                {rows.slice(0, ROWS_MAX).map((e, k) => {
                  const i = k + up, on = sel.has(e.id);
                  return (
                    <div key={e.id} className={cx('fm-row', e.kind, on && 'sel', at === i && 'cur', e.holds && 'holds')} role="option" aria-selected={q.many ? on : at === i} aria-label={e.name} data-cur={at === i}
                      onMouseDown={ev => onRow(i, ev)} onDoubleClick={() => (e.kind === 'dir' ? into(e) : pickFiles(e))}>
                      <span className="fm-name"><Icon name={e.kind === 'dir' ? (drives ? 'drive' : 'folder') : e.holds === 'tap' || e.holds === 't64' ? 'tape' : e.holds ? 'disk' : /\.crt$/i.test(e.name) ? 'cartridge' : 'doc'} size={13} /><span>{e.name}</span></span>
                      <span className="fm-size">{e.size != null && e.kind !== 'dir' ? fmSize(e.size) : ''}</span>
                      <span className="fm-kind">{drives ? 'Drive' : fmKind(e)}</span>
                      <span className="fm-date">{e.modified != null ? fmDate(e.modified) : ''}</span>
                    </div>
                  );
                })}
                {listing && !rows.length && <p className="fm-note">{find ? 'No name has that in it.' : q.folder ? 'No folders in it.' : hidden ? `No ${filters[filter]?.name ?? 'files'} here: ${hidden} other file${hidden === 1 ? '' : 's'} (All files shows them).` : 'Nothing here.'}</p>}
                {rows.length > ROWS_MAX && <p className="fm-note">The first {ROWS_MAX} of {rows.length} are shown: narrow them with Find.</p>}
              </>
            )}
          </div>
          <div className="fm-foot" role="status" aria-label="Picker status">
            {busy ? 'Reading…' : note ? <span className="fp-note" role="alert">{note}</span> : said ? <span className="fp-said">{said}</span> : listing && (
              <>
                <span>{marked.length ? `${marked.length} marked` : `${rows.length} shown`}{hidden > 0 && !q.folder ? `, ${hidden} not of this kind` : ''}</span>
                <span className="grow" />
                <span>{listing.free != null && listing.total != null ? `${fmSize(listing.free)} free of ${fmSize(listing.total)}` : ''}</span>
              </>
            )}
          </div>
        </section>
        {replace && (
          <div className="fp-replace" role="alertdialog" aria-label="Replace the file">
            <span><b>{baseOf(replace)}</b> is there already. Replace it?</span>
            <span className="grow" />
            <button className="btn small danger" autoFocus onClick={() => onAnswer([replace])}>Replace</button>
            <button className="btn small ghost" onClick={() => { setReplace(null); nameRef.current?.focus(); }}>No</button>
          </div>
        )}
        <div className="fp-bottom">
          {q.folder ? (
            <span className="fp-folder" title={listing?.place.path}>{listing && !drives ? listing.place.path : 'Go into a drive and to the folder'}</span>
          ) : (
            <>
              <label className="fp-field">{q.save ? 'Save as' : q.many ? 'Names' : 'Name'}
                <input ref={nameRef} value={name} onChange={e => setName(e.target.value)} spellCheck={false} aria-label="File name or path"
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); void pickTyped(); } else if (e.key === 'ArrowDown') { e.preventDefault(); listRef.current?.focus(); } }} /></label>
              <select className="fm-places fp-filter" aria-label="Kind of file" value={filter} onChange={e => { setFilter(Number(e.target.value)); setAt(0); listRef.current?.focus(); }}>
                {filters.map((f, k) => <option key={k} value={k}>{filterLabel(f)}</option>)}
              </select>
            </>
          )}
          <span className="grow" />
          <button className="btn ghost small" onClick={() => onAnswer(null, true)} title="Pick it in Windows' own dialog this time (Settings → General → File picker makes it the one always used)">Windows' dialog…</button>
          {q.run && (
            <button className="btn fp-run" disabled={!canRun} onClick={autoRun}
              title={canRun ? 'Mount the disk and run its first program, as LOAD"*",8,1 and RUN, the way F5 runs a program (Ctrl+Enter)' : 'Pick a .d64 or a .g64 disk image: Auto Run mounts it and runs its first program (Ctrl+Enter)'}>
              <Icon name="play" size={13} /> Auto Run</button>
          )}
          <button className="btn primary" disabled={!canOpen} onClick={() => void pickTyped()}>{q.folder ? 'Choose this folder' : q.save ? 'Save' : q.many && marked.length > 1 ? `Open ${marked.length}` : 'Open'}</button>
          <button className="btn ghost" onClick={() => onAnswer(null)}>Cancel</button>
        </div>
        <div className="fm-status fp-keys"><span className="fm-keys"><kbd>Enter</kbd> {q.folder ? 'into a folder' : q.save ? 'into a folder, or a file to write over' : 'into a folder, or picks a file'} · <kbd>Backspace</kbd> up{q.many ? <> · <kbd>Space</kbd> marks · <kbd>Ctrl+A</kbd> all</> : null} · a letter: the next name{q.run ? <> · <kbd>Ctrl+Enter</kbd> Auto Run</> : null} · <kbd>Ctrl+L</kbd> {q.folder ? 'the path' : 'a name or path'} · <kbd>F7</kbd> new folder · <kbd>Ctrl+Shift+C</kbd> copies the path · <kbd>Esc</kbd> cancels</span></div>
      </div>
    </div>
  );
}

/** the picker for each question the main process asks this window, one at a time */
export function FilePickerHost() {
  const [asks, setAsks] = useState<PickerAskEvent[]>([]);
  useEffect(() => window.kr?.onPickerAsk?.(q => setAsks(a => [...a, q])), []);
  const q = asks[0];
  if (!q) return null;
  const answer = (paths: string[] | null, windows?: boolean, run?: boolean) => {
    void window.kr?.pickerAnswer({ id: q.id, paths, ...(windows ? { windows: true } : {}), ...(run ? { run: true } : {}) });
    setAsks(a => a.filter(x => x.id !== q.id));
  };
  return <FilePicker key={q.id} ask={q} onAnswer={answer} />;
}
