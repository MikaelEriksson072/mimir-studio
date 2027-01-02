/* The Library tab (spec 10.6): everything in the library as cards, a kind or all of them, and the item picked shown
 * whole beside them: a charset or sprites large, in multicolour or not and in colours of their own (kept for the item),
 * sprites played one after the other as an animation; a picture of characters or sprites as it is (LibraryGfxPic.tsx); a bitmap as its picture, a click on it in its real size on a C64; a colour table played and a table
 * as its curve, put in an Assembler project's source or copied as source; a SID's texts and addresses, played in
 * Mimir's own SID player, VICE or DeepSID; a snapshot of the debugger's as the picture its screen had, with where its CPU stood, Debug from it
 * and Open as a project; SidTracker's songs and instruments (LibraryTracker.tsx); where each was taken from, its file, rename and the Recycle Bin. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { h2, h4, isLibraryTable, MUSIC_PLAYERS, musicPlayerName, type MusicPlayer, CONV_FORMATS, CONV_MODES, isLibraryTracker, LIBRARY_KINDS, libraryPlace, libraryStem, pictureFormatOf, pictureFormatName, safeFileName, type LibraryColors, type LibraryItem, type LibraryKind } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, errorText } from '../lib/util';
import { C64, C64_NAMES } from '../lib/palette';
import { instrumentFolders, itemCount, itemFrom, itemWhat, LIB_COLORS, LIB_KIND, libraryMatches, libraryOrder, sidInfo, snapInfo, snapMediaText } from '../lib/library';
import { addToPlaylist, itemOf, sameRef, useLibrary, type LibraryRef } from '../store/library';
import { LibraryThumb } from './LibraryThumb';
import { LibraryPicture } from './LibraryPicture';
import { LibraryGfxPic } from './LibraryGfxPic';
import { LibraryTable, type TableLook } from './LibraryTable';
import { LibraryPlaylists } from './LibraryPlaylists';
import { LibraryImportModal } from './LibraryImport';
import { FolderButton, hearKey, hearPress, LibraryTrackerBar, LibraryTrackerDetail, LibraryTrackerHint, TrackerCardPicture, useSoundReady } from './LibraryTracker';
import { importFiles, importPick, importRun, importText, type ImportFile, type ImportProblem } from '../lib/library-import';

export interface LibraryTabProps {
  desktop: boolean;
  /** where SIDs play by default (Settings → Toolchain) */
  player: MusicPlayer;
  onPlay: (item: LibraryItem, o?: { player?: MusicPlayer; song?: number }) => void;
  /** a snapshot opened as a project of its own (its memory as a file, as a snapshot of VICE's opens) */
  onOpenSnapshot: (item: LibraryItem) => void;
  /** an item put in the source of the Assembler project open (null: the project is none), and a table's lines copied, to
   *  paste in a source */
  onInsert: ((item: LibraryItem) => void) | null;
  onCopySource: (item: LibraryItem) => void;
  onReveal: (ref?: LibraryRef) => void;
  onMenu: (item: LibraryItem, x: number, y: number) => void;
  /** the folders an instrument can be moved to, as a menu there */
  onFolderMenu: (item: LibraryItem, x: number, y: number) => void;
  /** a song opened in SidTracker, an instrument put in its song, a .sid taken in (`song`: which of its songs, from 0) */
  onTracker: (item: LibraryItem, song?: number) => void;
  toast: (msg: string, kind?: 'info' | 'ok' | 'warn' | 'err') => void;
}


export function LibraryTab({ desktop, player, onPlay, onOpenSnapshot, onInsert, onCopySource, onReveal, onMenu, onFolderMenu, onTracker, toast }: LibraryTabProps) {
  const { listing, loading, selected, kind, folder, q, set, load } = useLibrary();
  // read when the tab is shown (the folder may have changed outside Mimir)
  useEffect(() => { void load(); }, [load]);
  const items = useMemo(() => libraryOrder(listing?.items ?? []), [listing]);
  const shown = items.filter(i => (kind === 'all' || i.kind === kind) && libraryMatches(i, q));
  // (the playlists have the tab to themselves: no item beside them)
  const lists = kind === 'playlists';
  const item = lists ? null : itemOf(listing?.items, selected);
  const tracker = isLibraryTracker(kind);
  // (the instruments alone are in their folders, one of them when it is picked)
  const groups: { k: LibraryKind; folder?: string; list: LibraryItem[] }[] = (kind === 'instruments' ? instrumentFolders(shown).filter(f => !folder || f.folder === folder).map(f => ({ k: kind, ...f }))
    : (kind === 'all' ? LIBRARY_KINDS : kind === 'playlists' ? [] : [kind]).map(k => ({ k, list: shown.filter(i => i.kind === k) }))).filter(g => g.list.length);
  useSoundReady(desktop && shown.some(i => i.kind === 'instruments'));
  const trackerItems = items.filter(i => isLibraryTracker(i.kind));
  // Import: files of every kind the library keeps; asked about first when some do not say what they are
  const [asking, setAsking] = useState<{ files: ImportFile[]; problems: ImportProblem[] } | null>(null);
  const [importing, setImporting] = useState(false);
  const runImport = async (files: ImportFile[], problems: ImportProblem[]) => {
    setAsking(null);
    setImporting(true);
    try {
      const st = useLibrary.getState();
      if (!st.listing) await st.load();
      const r = await importRun(files, useLibrary.getState().listing?.items ?? [], st.importAll), all = { ...r, problems: [...problems, ...r.problems] };
      toast(importText(all), all.problems.length ? 'warn' : r.added.length ? 'ok' : 'info');
      // what came in is seen: the kind listed stays when it has some of it, one file alone is shown beside the cards
      if (r.added.length) {
        const now = useLibrary.getState().kind, kinds = new Set(r.added.map(a => a.kind));
        set({ q: '', folder: null, ...(now === 'all' || (now !== 'playlists' && kinds.has(now)) ? {} : { kind: kinds.size === 1 ? r.added[0].kind : 'all' }), ...(r.added.length === 1 ? { selected: r.added[0] } : {}) });
      }
    } catch (e) { toast(`Could not import: ${errorText(e)}`, 'err'); } finally { setImporting(false); }
  };
  const startImport = async () => {
    const want = kind === 'all' || kind === 'playlists' ? null : kind;
    setImporting(true);
    try {
      const picked = await window.kr!.pickFiles(importPick(want));
      if (!picked) return;
      const { files, problems } = importFiles(picked.files, want);
      problems.push(...picked.skipped.map(name => ({ name, problem: 'too large' })));
      if (files.some(f => f.kinds.length > 1)) setAsking({ files, problems });
      else await runImport(files, problems);
    } catch (e) { toast(`Could not import: ${errorText(e)}`, 'err'); } finally { setImporting(false); }
  };
  return (
    <div className={cx('lib-tab', !item && 'none')}>
      {asking && <LibraryImportModal files={asking.files} onImport={files => void runImport(files, asking.problems)} onClose={() => setAsking(null)} />}
      <div className="lib-gallery">
        <div className="lib-bar">
          <div className="seg" role="tablist" aria-label="Kinds">
            {(['all', ...LIBRARY_KINDS.filter(k => !isLibraryTracker(k))] as const).map(k => (
              <button key={k} role="tab" aria-selected={kind === k} className={cx(kind === k && 'on')} onClick={() => set({ kind: k })}>{k === 'all' ? 'All' : LIB_KIND[k].folder} <span className="lib-n">{k === 'all' ? items.length : items.filter(i => i.kind === k).length}</span></button>
            ))}
            <button role="tab" aria-selected={tracker} className={cx(tracker && 'on')} title="SidTracker's songs, and its instruments in a folder for each kind of sound"
              onClick={() => { if (!tracker) set({ kind: trackerItems.some(i => i.kind === 'songs') || !trackerItems.length ? 'songs' : 'instruments' }); }}>SidTracker <span className="lib-n">{trackerItems.length}</span></button>
            <button role="tab" aria-selected={lists} className={cx(lists && 'on')} title="Lists of the library's SIDs in an order of your own, played one after the other in Mimir's SID player" onClick={() => set({ kind: 'playlists' })}>Playlists <span className="lib-n">{listing?.playlists?.length ?? (listing ? '?' : 0)}</span></button>
          </div>
          {!lists && <div className="side-search lib-search"><Icon name="search" size={14} /><label htmlFor="lib-tab-q" className="sr-only">Filter the library</label><input id="lib-tab-q" value={q} onChange={e => set({ q: e.target.value })} placeholder="Filter by name, source or author" /></div>}
          <span className="grow" />
          <div className="lib-bar-btns">
            <button className="btn small" disabled={!desktop || importing} title="Put files of this computer in the library, several at once: SIDs, sprites, charsets, pictures made of them (.mchr, .mspr), C64 pictures, colour tables, tables, VICE snapshots, and SidTracker's songs (.mtrk) and instruments (.mins). The files are copied" onClick={() => void startImport()}><Icon name="import" size={14} /><span className="tool-label">Import…</span></button>
            <button className="icon-btn" title="Read the library's folder again" aria-label="Read the library again" disabled={!desktop || loading} onClick={() => void load()}><Icon name="refresh" size={14} /></button>
            <button className="btn ghost small" disabled={!desktop} title={listing ? `Open the library's folder: ${listing.dir}` : undefined} onClick={() => onReveal()}><Icon name="folder" size={14} /><span className="tool-label">Folder</span></button>
          </div>
        </div>
        {tracker && <LibraryTrackerBar items={items} />}
        {lists ? <LibraryPlaylists desktop={desktop} toast={toast} /> : <div className="lib-cards-wrap">
          {groups.map(g => (
            <section key={g.folder ?? g.k} className="lib-group" aria-label={g.folder ?? LIB_KIND[g.k].folder}>
              {g.folder && <h3 className="lib-group-head"><Icon name="folder" size={14} />{g.folder} <span className="muted">{g.list.length}</span></h3>}
              {kind === 'all' && <h3 className="lib-group-head"><Icon name={LIB_KIND[g.k].icon} size={14} />{LIB_KIND[g.k].folder} <span className="muted">{g.list.length}</span></h3>}
              <div className="lib-cards">
                {g.list.map(i => <LibraryCard key={`${i.kind}/${i.file}`} item={i} on={sameRef(selected, i)} player={musicPlayerName(player)}
                  onPick={() => set({ selected: { kind: i.kind, file: i.file } })} onPlay={() => (isLibraryTracker(i.kind) ? onTracker(i) : isLibraryTable(i.kind) ? onInsert?.(i) : onPlay(i))} inserts={!!onInsert} onMenu={(x, y) => onMenu(i, x, y)} onFolder={(x, y) => onFolderMenu(i, x, y)} />)}
              </div>
            </section>
          ))}
          {!desktop ? <p className="muted lib-hint">The library is a folder on your computer: it needs the desktop app.</p>
            : listing && !items.length ? <div className="lib-hint">
              <Icon name="library" size={30} />
              <h2>The library is empty</h2>
              <p>SID music, sprites, charsets, bitmaps, colour tables and tables (a sine, a curve) you find go in it, for every project: right-click such a block in the listing and choose <b>Add to library</b> (or the button in the inspector, or in the Graphics tab). Each becomes a file named after where it was found, in a folder of its kind; a bitmap a picture in the format Settings → General → Library picks. A snapshot taken while a program is debugged in the whole C64 is saved here from the debugger's Snapshots box, to debug from that moment again another day. SidTracker's songs and instruments are added there: its File menu, and its list of instruments. <b>Import…</b> takes files you have already.</p>
            </div>
              : tracker && listing && !items.some(i => i.kind === kind) ? <LibraryTrackerHint kind={kind} />
              : items.length > 0 && !groups.length ? <p className="muted lib-hint">{q.trim() ? 'Nothing matches the filter.' : folder && kind === 'instruments' ? `The folder ${folder} is empty.` : 'Nothing of this kind yet.'}</p>
                : !item && items.length > 0 ? <p className="muted lib-hint small">Click one to see it large beside them: a charset or sprites in colours of their own, sprites as an animation, a bitmap as its picture, a colour table played, a table as its curve, a SID with its texts and play buttons, a snapshot with the screen it had and Debug from it. Press an instrument to hear it.</p> : null}
        </div>}
      </div>
      {item && <div className="lib-detail">
        <LibraryDetail key={`${item.kind}/${item.file}`} item={item} player={player} onPlay={onPlay} onOpenSnapshot={onOpenSnapshot} onInsert={onInsert} onCopySource={onCopySource} onTracker={song => onTracker(item, song)} onReveal={() => onReveal({ kind: item.kind, file: item.file })} onClose={() => set({ selected: null })} toast={toast} />
      </div>}
    </div>
  );
}

function LibraryCard({ item, on, player, inserts, onPick, onPlay, onMenu, onFolder }: { item: LibraryItem; on: boolean; player: string; inserts: boolean; onPick: () => void; onPlay: () => void; onMenu: (x: number, y: number) => void; onFolder: (x: number, y: number) => void }) {
  const s = sidInfo(item), from = itemFrom(item), instrument = item.kind === 'instruments';
  return (
    <div className={cx('lib-card', on && 'on')} role="button" tabIndex={0} aria-pressed={on} aria-label={item.name} title={`${item.file}${from ? `\nFrom ${from}` : ''}${item.kind === 'sid' ? `\nDouble-click to play it in ${player}` : item.kind === 'snapshots' ? '\nDouble-click to debug from it' : item.kind === 'songs' ? '\nDouble-click to open it in SidTracker' : instrument ? '\nPress it to hear it, for as long as it is held down. Double-click to put it in SidTracker\'s song' : inserts && isLibraryTable(item.kind) ? '\nDouble-click to insert it in the source' : ''}`}
      onPointerDown={instrument ? e => { if (!e.button) hearPress(item); } : undefined}
      onClick={onPick} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (e.repeat) return; onPick(); if (instrument) hearKey(item); } }}
      onDoubleClick={() => { if (item.kind === 'sid' || item.kind === 'snapshots' || isLibraryTracker(item.kind) || isLibraryTable(item.kind)) onPlay(); }} onContextMenu={e => { e.preventDefault(); onMenu(e.clientX, e.clientY); }}>
      <div className="lib-card-pic">
        {item.kind === 'sid' ? <div className="lib-card-sid"><Icon name="music" size={26} />{s && <span className="small">{s.author && s.author !== '<?>' ? s.author : s.released || ''}</span>}</div>
          : isLibraryTracker(item.kind) ? <TrackerCardPicture item={item} />
          : <LibraryThumb item={item} mc={!!item.mc} colors={item.colors ?? LIB_COLORS} per={item.kind === 'chars' ? 16 : 4} count={item.kind === 'chars' ? 64 : 8} scale={isLibraryTable(item.kind) ? 1 : 2} max={196} maxHigh={item.pic ? 140 : undefined} label={item.kind === 'bitmaps' || item.pic ? `${item.name}: the picture` : item.kind === 'snapshots' ? `${item.name}: the screen it had` : isLibraryTable(item.kind) ? `${item.name}: ${itemWhat(item)}` : undefined} />}
      </div>
      <div className="lib-card-name">{item.name}</div>
      <div className="muted small lib-card-from">{from || item.file}</div>
      <div className={cx('muted small', instrument && 'lib-card-from')}>{itemWhat(item)}</div>
      {instrument && <FolderButton item={item} onOpen={onFolder} />}
    </div>
  );
}

/** a table's bytes as the detail shows them: `per` a line, 256 lines at most */
const tableHex = (d: Uint8Array, per: number): string => {
  const out: string[] = [];
  for (let i = 0; i < d.length && out.length < 256; i += per) out.push(`${h4(i)}  ${[...d.subarray(i, i + per)].map(h2).join(' ')}`);
  if (out.length * per < d.length) out.push(`… ${d.length - out.length * per} bytes more`);
  return out.join('\n');
};
const PER: Record<'sprites' | 'chars', number[]> = { sprites: [1, 2, 4, 8, 16], chars: [8, 16, 32, 40] };
const FPS = [2, 4, 6, 8, 10, 12, 15, 20, 25, 50];

const REAL_TIP = 'the picture in its real size, 320 × 200 pixels, as a C64 shows it (an interlaced one flickers)';

/** the item picked, whole, beside the cards */
function LibraryDetail({ item, player, onPlay, onOpenSnapshot, onInsert, onCopySource, onTracker, onReveal, onClose, toast }: Pick<LibraryTabProps, 'onInsert' | 'onCopySource'> & { onTracker: (song?: number) => void } & { item: LibraryItem; player: MusicPlayer; onPlay: LibraryTabProps['onPlay']; onOpenSnapshot: LibraryTabProps['onOpenSnapshot']; onReveal: () => void; onClose: () => void; toast: LibraryTabProps['toast'] }) {
  const update = useLibrary(s => s.update), remove = useLibrary(s => s.remove);
  const gfx = item.kind === 'sprites' || item.kind === 'chars';
  const table = isLibraryTable(item.kind) ? item.kind : null;
  const [look, setLookNow] = useState<TableLook>({ kind: table ?? 'tables', row: item.row ?? null, as: item.as ?? 'bytes' });
  const [mc, setMc] = useState(!!item.mc);
  const [colors, setColors] = useState<LibraryColors>(item.colors ?? LIB_COLORS);
  const [per, setPer] = useState(item.kind === 'chars' ? 16 : 8);
  // (a picture as wide as the pane, 0)
  const [zoom, setZoom] = useState(item.kind === 'bitmaps' || item.kind === 'snapshots' ? 0 : item.kind === 'chars' ? 2 : 3);
  const [pick, setPick] = useState<number | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [trash, setTrash] = useState(false);
  // a picture in its real size, over the window
  const [real, setReal] = useState(false);
  const realBtn = useRef<HTMLButtonElement>(null);
  const closeReal = useCallback(() => { setReal(false); realBtn.current?.focus(); }, []);
  const [song, setSong] = useState<number | null>(null);
  const playlists = useLibrary(st => st.listing?.playlists) ?? [];
  /** the tune put in a playlist (null: a new one), with the song picked when that is not the one it starts with */
  const toPlaylist = (name: string | null) => {
    addToPlaylist(item, name, song != null && s && song !== s.startSong - 1 ? song : undefined).then(r => toast(r.text, r.added ? 'ok' : 'info'), e => toast(`Could not add it to the playlist: ${e instanceof Error ? e.message : String(e)}`, 'err'));
  };
  const s = sidInfo(item), n = itemCount(item), unit = item.kind === 'sprites' ? 64 : 8;
  const snap = snapInfo(item);
  // how it is drawn is kept for the item (library.json), a moment after the last change
  // (one waiting when another item is picked is kept at once)
  const keep = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<(() => void | Promise<void>) | null>(null);
  const drawn = (m: boolean, c: LibraryColors) => {
    setMc(m); setColors(c);
    clearTimeout(keep.current);
    pending.current = () => { pending.current = null; update({ kind: item.kind, file: item.file, mc: m, colors: c }).catch(e => toast(`Could not keep the colours: ${e instanceof Error ? e.message : String(e)}`, 'err')); };
    keep.current = setTimeout(() => pending.current?.(), 500);
  };
  const setLook = (l: TableLook) => {
    setLookNow(l);
    clearTimeout(keep.current);
    pending.current = () => { pending.current = null; return update({ kind: item.kind, file: item.file, ...(l.kind === 'colours' ? { row: l.row } : { as: l.as }) }).then(() => undefined, e => toast(`Could not keep what it is: ${e instanceof Error ? e.message : String(e)}`, 'err')); };
    keep.current = setTimeout(() => pending.current?.(), 500);
  };
  /** the item as it is shown now (what was changed a moment ago may not be kept yet) */
  const shownTable = (): LibraryItem => ({ ...item, row: look.row ?? undefined, as: look.as });
  useEffect(() => () => { clearTimeout(keep.current); pending.current?.(); }, []);
  // (Enter and the blur that follows rename it once)
  const renamed = useRef(false);
  const rename = async (name: string) => {
    if (renamed.current) return;
    renamed.current = true;
    const t = name.trim();
    setRenaming(null);
    if (!t || t === item.name) return;
    try {
      const stem = item.own || isLibraryTracker(item.kind) ? safeFileName(t) : libraryStem(t, item.from ?? {});
      const r = await update({ kind: item.kind, file: item.file, name: t, stem });
      toast(`Renamed: ${libraryPlace(item.kind, r.item.file)}`, 'ok');
      // (it can be the song that is open in SidTracker)
      if (item.kind === 'songs') await (await import('../lib/tracker-library')).songRenamed(r.listing.dir, item.file, r.item);
    } catch (e) { toast(`Could not rename it: ${e instanceof Error ? e.message : String(e)}`, 'err'); }
  };
  const file = item.file.slice(item.file.indexOf('/') + 1);
  const del = async () => {
    try { await remove({ kind: item.kind, file: item.file }); toast(`${file} is in the Recycle Bin`, 'ok'); } catch (e) { toast(`Could not move it to the Recycle Bin: ${e instanceof Error ? e.message : String(e)}`, 'err'); }
  };
  const f = item.from;
  const picked = pick != null && pick < n ? pick : null;
  const pickBytes = picked != null ? item.data.subarray(picked * unit, picked * unit + unit) : null;
  return (
    <div className="lib-show" aria-label={`${item.name} in the library`}>
      <div className="lib-show-head">
        <Icon name={LIB_KIND[item.kind].icon} size={16} />
        {renaming != null
          ? <input className="lib-rename" aria-label="Its name" autoFocus value={renaming} spellCheck={false} onChange={e => setRenaming(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') void rename(renaming); if (e.key === 'Escape') { e.stopPropagation(); setRenaming(null); } }} onBlur={() => void rename(renaming)} />
          : <h2 className="lib-show-name" title={item.name}>{item.name}</h2>}
        <span className="grow" />
        <button className="icon-btn" aria-label="Rename" title="Rename it: its file takes the new name too" onClick={() => { renamed.current = false; setRenaming(item.name); }}><Icon name="pencil" size={14} /></button>
        <button className="icon-btn" aria-label="Show its file" title="Show its file in the file manager" onClick={onReveal}><Icon name="folder" size={14} /></button>
        <button className="icon-btn" aria-label="Move to the Recycle Bin" title="Move its file to the Recycle Bin" onClick={() => setTrash(true)}><Icon name="trash" size={14} /></button>
        <button className="icon-btn" aria-label="Close" title="Close it: the cards take the whole tab" onClick={onClose}><Icon name="x" size={14} /></button>
      </div>
      {trash && <div className="notice small lib-trash" role="alertdialog" aria-label="Move it to the Recycle Bin?">
        <span>Move <b>{file}</b> to the Recycle Bin? You can put it back from there.</span>
        <button className="btn small primary" onClick={() => void del()}>Move it</button><button className="btn small" onClick={() => setTrash(false)}>Cancel</button>
      </div>}

      {isLibraryTracker(item.kind) ? <LibraryTrackerDetail item={item} onTracker={() => onTracker()} onPlay={() => onPlay(item)} toast={toast} /> : s ? <>
        <div className="merge-row lib-play-row">
          <button className="btn primary small" onClick={() => onPlay(item, { player, ...(song != null ? { song } : {}) })}><Icon name="play" size={13} />Play in {musicPlayerName(player)}</button>
          {MUSIC_PLAYERS.filter(p => p !== player).map(p => <button key={p} className="btn small" onClick={() => onPlay(item, { player: p, ...(song != null ? { song } : {}) })}>Play in {musicPlayerName(p)}</button>)}
          <button className="btn small" title="SidTracker listens to the tune and writes it down as a song you can change; one made with SidTracker opens with its notes and instruments as they were" onClick={() => onTracker(song ?? undefined)}><Icon name="piano" size={13} />Open in SidTracker</button>
          {s.songs > 1 && <label className="lib-song small">Song <select aria-label="Song" value={song ?? s.startSong - 1} onChange={e => setSong(+e.target.value)}>
            {Array.from({ length: Math.min(s.songs, 256) }, (_, i) => <option key={i} value={i}>{i + 1}{i === s.startSong - 1 ? ' (its first)' : ''}</option>)}</select></label>}
        </div>
        <div className="merge-row lib-play-row">
          <label className="lib-song small" title="Put the tune last in a playlist (the Playlists of this tab): with the song picked here when it is not the one the tune starts with">Add to playlist <select aria-label="Add to a playlist" value="" onChange={e => { if (e.target.value === '+') toPlaylist(null); else if (e.target.value) toPlaylist(e.target.value.slice(1)); }}>
            <option value="">Pick a playlist…</option>
            {playlists.map(l => <option key={l.name} value={`=${l.name}`}>{l.name} ({l.tunes.length})</option>)}
            <option value="+">A new playlist</option>
          </select></label>
        </div>
        <dl className="kv lib-kv">
          <dt>Name</dt><dd>{s.name || '—'}</dd>
          <dt>Author</dt><dd>{s.author || '—'}</dd>
          <dt>Released</dt><dd>{s.released || '—'}</dd>
          <dt>Kind</dt><dd>{s.rsid ? 'RSID: init starts the interrupts that play it' : 'PSID'}{s.songs > 1 ? `, ${s.songs} songs` : ''}</dd>
          <dt>Memory</dt><dd className="mono">${h4(s.location)}–${h4(s.location + s.size - 1)} <span className="muted">({s.size} bytes)</span></dd>
          <dt>Init</dt><dd className="mono">${h4(s.init)}</dd>
          <dt>Play</dt><dd className={s.play ? 'mono' : ''}>{s.play ? `$${h4(s.play)}` : 'none: its interrupts play it'}</dd>
          {item.digi && <><dt>Samples</dt><dd>its {item.digi.nmi ? 'NMI' : 'IRQ'}, {item.digi.hz} a second</dd></>}
        </dl>
      </> : table ? <>
        <div className="merge-row lib-play-row">
          {onInsert && <button className="btn primary small" onClick={() => { void Promise.resolve(pending.current?.()).then(() => onInsert(item)); }} title="Insert block with this table picked: its lines, or a file the source imports, go where the caret is"><Icon name="blocks" size={13} />Insert in the source…</button>}
          <button className="btn small" onClick={() => onCopySource(shownTable())} title="Its lines with their label on the clipboard: paste them (Ctrl+V) in a source in the Assembler"><Icon name="copy" size={13} />Copy as source</button>
        </div>
        <LibraryTable data={item.data} look={look} onLook={setLook} label={item.name} />
        <pre className="lib-table-bytes mono small" aria-label="Its bytes">{tableHex(item.data, look.kind === 'colours' && look.row ? Math.min(16, look.row) : 16)}</pre>
      </> : item.kind === 'bitmaps' ? <>
        <div className="lib-tools">
          <span className="small muted">{item.conv ? CONV_MODES[CONV_FORMATS[item.conv].mode].label : item.mc ? 'Multicolour' : 'Hires'}, in the colours its file has{item.conv && CONV_MODES[CONV_FORMATS[item.conv].mode].frames === 2 ? ', its two frames blended' : ''}</span>
          <span className="grow" />
          <span className="lib-tools-end">
          <button ref={realBtn} className="btn small" title={`${REAL_TIP}. A click on the picture does it too`} onClick={() => setReal(true)}><Icon name="screen" size={13} />Real size</button>
          <label className="gfxv-field small">Zoom <select aria-label="Zoom" value={zoom} onChange={e => setZoom(+e.target.value)}>{[0, 1, 2, 3].map(v => <option key={v} value={v}>{v ? `${v}×` : 'Fit'}</option>)}</select></label>
          </span>
        </div>
        <div className="lib-big">
          <LibraryThumb item={item} per={1} mc={!!item.mc} colors={LIB_COLORS} scale={zoom} className="lib-thumb lib-big-pic lib-big-bitmap opens" label={`${item.name}: ${itemWhat(item)}`} title={`Click: ${REAL_TIP}`} onOpen={() => setReal(true)} />
        </div>
        {real && <LibraryPicture item={item} onClose={closeReal} />}
      </> : item.kind === 'snapshots' ? <>
        <div className="merge-row lib-play-row">
          <button className="btn primary small" onClick={() => onPlay(item)} title="Start Debug in the whole C64 as the snapshot has it: its memory, CPU, VIC, SID and CIAs. It takes the place of the Debug going on and of the program in the window (what is not saved is asked about first); one taken of the program in the window is debugged with its listing, names and breakpoints, and its disk in the drive; in an Assembler project, one of the program its sources build now is debugged in the Assembler with their lines"><Icon name="play" size={13} />Debug from it</button>
          <button className="btn small" onClick={() => onOpenSnapshot(item)} title="Open the snapshot in the place of the program in the window, as a snapshot of VICE's opens: its memory from $0200 as a file, analysed, with the code its CPU was in as an entry point. What is not saved is asked about first"><Icon name="folder" size={13} />Open as a project</button>
          <span className="grow" />
          <label className="gfxv-field small">Zoom <select aria-label="Zoom" value={zoom} onChange={e => setZoom(+e.target.value)}>{[0, 1, 2].map(v => <option key={v} value={v}>{v ? `${v}×` : 'Fit'}</option>)}</select></label>
        </div>
        <div className="lib-big">
          <LibraryThumb item={item} per={1} mc={false} colors={LIB_COLORS} scale={zoom} className="lib-thumb lib-big-pic lib-big-bitmap" label={`${item.name}: the screen it had`} />
        </div>
        {snap && <dl className="kv lib-kv">
          <dt>CPU</dt><dd className="mono">{snap.pc != null ? `PC $${h4(snap.pc)}  A $${h2(snap.a)}  X $${h2(snap.x)}  Y $${h2(snap.y)}  SP $${h2(snap.sp)}  P $${h2(snap.status)}` : '—'}</dd>
          <dt>$01</dt><dd className="mono">${h2(snap.port)}</dd>
          {snap.line != null && <><dt>Raster</dt><dd>line {snap.line}, cycle {snap.cycle}</dd></>}
          {snap.note.where && <><dt>The run stood</dt><dd>{snap.note.where}</dd></>}
          {snap.note.seconds != null && <><dt>C64 time</dt><dd>{snap.note.seconds.toFixed(2)} s <span className="muted">after the program started</span></dd></>}
          {item.media && <><dt>Mounted</dt><dd title={[...item.media.disks ?? [], ...item.media.tapes ?? []].join('\n')}>{snapMediaText(item.media)} <span className="muted">mounted again as it is opened</span></dd></>}
          <dt>Written by</dt><dd>{snap.mimir ? 'Mimir\'s debugger' : `VICE${snap.vice ? ` ${snap.vice}` : ''} (${snap.machine})`}</dd>
          <dt>Holds</dt><dd className="muted">{snap.mimir ? 'the C64: memory, CPU, VIC-II, SID and both CIAs. Not the drive itself or a cartridge: the disk that was mounted is in a drive just switched on, the tape wound to where it stood' : 'what VICE saved; Mimir goes on from its C64 (memory, CPU, VIC-II, SID, CIAs)'}</dd>
        </dl>}
      </> : item.pic ? <LibraryGfxPic item={item} pic={item.pic} onInsert={onInsert} toast={toast} /> : gfx && <>
        <div className="lib-tools">
          <label className="check"><input type="checkbox" checked={mc} onChange={e => drawn(e.target.checked, colors)} /><span>Multicolor</span></label>
          {(['bg', 'fg', ...(mc ? ['mc1', 'mc2'] : [])] as (keyof LibraryColors)[]).map(k => (
            <label key={k} className="gfxv-field gfxv-color" title={k === 'bg' ? 'Background (00)' : k === 'fg' ? (mc ? (item.kind === 'sprites' ? 'Color 11 ($d026)' : 'Color 11 (colour RAM)') : item.kind === 'sprites' ? 'The sprite\'s colour' : 'Foreground') : k === 'mc1' ? (item.kind === 'sprites' ? 'Color 01 ($d025)' : 'Color 01 ($d022)') : (item.kind === 'sprites' ? 'Color 10 (the sprite\'s colour)' : 'Color 10 ($d023)')}>
              {k.toUpperCase()}<i style={{ background: C64[colors[k]] }} /><select aria-label={`Color ${k}`} value={colors[k]} onChange={e => drawn(mc, { ...colors, [k]: +e.target.value })}>{C64_NAMES.map((nm, i) => <option key={i} value={i}>{nm}</option>)}</select>
            </label>
          ))}
          <label className="gfxv-field small">A row <select aria-label={item.kind === 'chars' ? 'Characters a row' : 'Sprites a row'} value={per} onChange={e => setPer(+e.target.value)}>{PER[item.kind as 'sprites' | 'chars'].map(v => <option key={v} value={v}>{v}</option>)}</select></label>
          <label className="gfxv-field small">Zoom <select aria-label="Zoom" value={zoom} onChange={e => setZoom(+e.target.value)}>{[1, 2, 3, 4, 6].map(v => <option key={v} value={v}>{v}×</option>)}</select></label>
        </div>
        {item.kind === 'sprites' && <SpriteAnimation item={item} mc={mc} colors={colors} from={picked ?? 0} />}
        <div className="lib-big" title={`Click a ${item.kind === 'sprites' ? 'sprite' : 'character'} to see its bytes${item.kind === 'sprites' ? ' and play the animation from it' : ''}`}>
          <LibraryThumb item={item} per={per} mc={mc} colors={colors} scale={zoom} className="lib-thumb lib-big-pic" label={`${item.name}: ${itemWhat(item)}`} onPick={setPick} />
        </div>
        {picked != null && pickBytes && <div className="lib-pick small mono" role="status">
          <b>{item.kind === 'sprites' ? 'Sprite' : 'Char'} ${h2(picked)}</b> <span className="muted">+${h4(picked * unit)}{item.load != null ? ` ($${h4(item.load + picked * unit)})` : ''}</span>
          <div className="lib-pick-bytes">{[...pickBytes].map(h2).join(' ')}</div>
        </div>}
      </>}

      <dl className="kv lib-kv">
        <dt>Taken from</dt><dd>{item.own ? <span className="muted">a file put in the folder by hand</span> : f?.text || (f?.text === '' && f.file && !f.project ? <span className="muted">an imported file</span> : '—')}</dd>
        {f?.disk && <><dt>Disk or tape</dt><dd>{f.disk}</dd></>}
        {f?.file && <><dt>File</dt><dd>{f.file}</dd></>}
        {f?.project && <><dt>Project</dt><dd>{f.project}</dd></>}
        {f?.start != null && f.end != null && <><dt>Addresses</dt><dd className="mono">${h4(f.start)}–${h4(f.end - 1)}</dd></>}
        {gfx && !item.pic && <><dt>{item.kind === 'sprites' ? 'Sprites' : 'Characters'}</dt><dd>{n} <span className="muted">({item.data.length} bytes{item.load != null ? `, loads at $${h4(item.load)}` : ''})</span></dd></>}
        {item.conv && <><dt>Picture</dt><dd>{CONV_FORMATS[item.conv].label} (.{CONV_FORMATS[item.conv].ext}), {CONV_MODES[CONV_FORMATS[item.conv].mode].what} <span className="muted">· shown on a C64 by the Assembler's templates</span></dd></>}
        {item.kind === 'bitmaps' && !item.conv && (fmt => <><dt>Picture</dt><dd>{fmt ? pictureFormatName(fmt) : '—'}, {item.mc ? 'multicolour' : 'hires'}{item.mc ? <span className="muted"> · background {C64_NAMES[item.data[10000] & 15]}</span> : null}</dd></>)(pictureFormatOf(item.file))}
        <dt>Added</dt><dd>{item.added ? new Date(item.added).toLocaleString() : '—'}</dd>
        <dt>Its file</dt><dd><button type="button" className="linkish mono lib-file" title="Show it in the file manager" onClick={onReveal}>{libraryPlace(item.kind, item.file)}</button></dd>
      </dl>
    </div>
  );
}

/** The sprites one after the other, as the program would show them: a frame at a time, `fps` a second, from `from` to
 *  the last (or the frames picked); play and pause. */
function SpriteAnimation({ item, mc, colors, from }: { item: LibraryItem; mc: boolean; colors: LibraryColors; from: number }) {
  const n = itemCount(item);
  const [first, setFirst] = useState(0), [last, setLast] = useState(n - 1);
  const [fps, setFps] = useState(8), [on, setOn] = useState(n > 1), [frame, setFrame] = useState(0);
  useEffect(() => { setFirst(from); setLast(l => Math.max(from, l)); setFrame(from); }, [from]);
  const lo = Math.min(first, n - 1), hi = Math.max(lo, Math.min(last, n - 1));
  useEffect(() => {
    if (!on || hi <= lo) return;
    const t = setInterval(() => setFrame(f => (f < lo || f >= hi ? lo : f + 1)), 1000 / fps);
    return () => clearInterval(t);
  }, [on, fps, lo, hi]);
  const f = Math.min(Math.max(frame, lo), hi);
  const one = useMemo(() => ({ kind: 'sprites' as LibraryKind, data: item.data.subarray(f * 64, f * 64 + 64) }), [item, f]);
  if (n < 2) return null;
  return (
    <div className="lib-anim" aria-label="The sprites as an animation">
      <div className="lib-anim-pic"><LibraryThumb item={one} per={1} mc={mc} colors={colors} scale={4} label={`Sprite ${f} of the animation`} /></div>
      <div className="lib-anim-tools small">
        <button className="btn small" aria-pressed={on} onClick={() => setOn(o => !o)}><Icon name={on ? 'pause' : 'play'} size={12} />{on ? 'Pause' : 'Play'}</button>
        <span className="mono">{f}</span>
        <label>From <input className="mono" type="number" min={0} max={n - 1} value={first} aria-label="First sprite" onChange={e => setFirst(Math.max(0, Math.min(n - 1, Math.round(+e.target.value || 0))))} /></label>
        <label>to <input className="mono" type="number" min={0} max={n - 1} value={last} aria-label="Last sprite" onChange={e => setLast(Math.max(0, Math.min(n - 1, Math.round(+e.target.value || 0))))} /></label>
        <label><select aria-label="Frames a second" value={fps} onChange={e => setFps(+e.target.value)}>{FPS.map(v => <option key={v} value={v}>{v} a second</option>)}</select></label>
      </div>
    </div>
  );
}
