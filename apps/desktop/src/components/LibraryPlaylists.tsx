/* The Library tab's playlists (spec 10.6): lists of the library's SIDs in an order of the user's, kept in the library's
 * folder (playlists.json). The playlists are listed at the left, with a field that makes a new one; the one picked
 * shows its tunes in order beside them: a tune is added from the library's SIDs, moved up and down, taken out, and
 * played. A playlist plays in Mimir's own SID player, whose arrows go to the tune before and the next one. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { addPlaylist, addPlaylistTunes, movePlaylistTune, playlistName, playlistOf, removePlaylist, removePlaylistTune, renamePlaylist, type LibraryItem, type LibraryPlaylist, type PlaylistTune } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, errorText } from '../lib/util';
import { libraryOrder, sidInfo } from '../lib/library';
import { useLibrary } from '../store/library';
import { playPlaylist, useSidPlayer } from '../lib/sid-player';

type Toast = (msg: string, kind?: 'info' | 'ok' | 'warn' | 'err') => void;

export function LibraryPlaylists({ desktop, toast }: { desktop: boolean; toast: Toast }) {
  const { listing, playlist, set, load, editPlaylists } = useLibrary();
  const lists = listing?.playlists ?? [];
  // (the listing may be of when the app started: a program that had playlists.json open then is often done with it)
  useEffect(() => { if (useLibrary.getState().listing?.playlists === null) void load(); }, [load]);
  const sids = useMemo(() => libraryOrder((listing?.items ?? []).filter(i => i.kind === 'sid')), [listing]);
  const byFile = useMemo(() => new Map(sids.map(i => [i.file.toLowerCase(), i])), [sids]);
  const cur = (playlist ? playlistOf(lists, playlist) : undefined) ?? lists[0] ?? null;
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const playing = useSidPlayer(s => s.list);
  const nowFrom = playing && cur && playing.name === cur.name ? playing.tunes[playing.at]?.from : null;
  /** the playlists changed and written, from what they are when the change's turn comes; what cannot be (a name
   *  there is already) is said */
  const save = async (change: (now: LibraryPlaylist[]) => LibraryPlaylist[], then?: () => void): Promise<boolean> => {
    try { await editPlaylists(change); then?.(); return true; } catch (e) { toast(errorText(e), 'err'); return false; }
  };
  const create = () => {
    const n = name;
    void save(now => addPlaylist(now, n), () => { setName(''); set({ playlist: playlistName(n) }); });
  };
  // (Enter and the blur that follows rename it once)
  const renamed = useRef(false);
  const rename = (to: string) => {
    if (renamed.current || !cur) return;
    renamed.current = true;
    setRenaming(null);
    const t = playlistName(to);
    if (!t || t === cur.name) return;
    void save(now => renamePlaylist(now, cur.name, t), () => { set({ playlist: t }); toast(`The playlist is ${t} now`, 'ok'); });
  };
  const add = (item: LibraryItem) => {
    if (!cur) return;
    let added = 0;
    void save(now => { const r = addPlaylistTunes(now, cur.name, [{ file: item.file, hash: item.hash }]); added = r.added; return added ? r.playlists : now; },
      () => { if (!added) toast(`${item.name} is in ${cur.name} already`, 'info'); });
  };
  const play = (from: number) => {
    if (cur && !playPlaylist(cur, sids, from)) toast(`None of ${cur.name}'s tunes can be played: their files are not in the library's SIDs any more`, 'warn');
  };
  const tuneName = (t: PlaylistTune) => byFile.get(t.file.toLowerCase())?.name ?? t.file.replace(/\.[^.]+$/, '');
  return (
    <div className="lib-pl">
      <div className="lib-pl-lists">
        <form className="lib-pl-new" onSubmit={e => { e.preventDefault(); if (name.trim()) create(); }}>
          <input aria-label="The new playlist's name" placeholder="A new playlist's name" value={name} maxLength={80} spellCheck={false} disabled={!desktop} onChange={e => setName(e.target.value)} />
          <button type="submit" className="btn small" disabled={!desktop || !name.trim()} title="Make a playlist of this name: tunes are added to it here, or from a SID's card and its page"><Icon name="plus" size={13} />New playlist</button>
        </form>
        <div className="lib-pl-names" role="listbox" aria-label="Playlists">
          {lists.map(l => (
            <button key={l.name} type="button" role="option" aria-selected={cur?.name === l.name} className={cx('lib-pl-name', cur?.name === l.name && 'on')} title={`${l.name}: ${l.tunes.length === 1 ? 'a tune' : `${l.tunes.length} tunes`}. Double-click plays it`}
              onClick={() => { set({ playlist: l.name }); setAsking(false); setRenaming(null); }} onDoubleClick={() => { if (!playPlaylist(l, sids)) toast(`${l.name} has no tune to play`, 'info'); }}>
              <Icon name="music" size={13} /><span className="lib-pl-name-text">{l.name}</span><span className="lib-n">{l.tunes.length}</span>
            </button>
          ))}
          {!lists.length && (listing && !listing.playlists
            ? <><p className="muted small lib-pl-none">The playlists cannot be read now: another program has playlists.json open.</p><button type="button" className="btn small" onClick={() => void load()}>Try again</button></>
            : <p className="muted small lib-pl-none">No playlists yet. Name one above, then add tunes of the library's SIDs to it.</p>)}
        </div>
      </div>
      {cur && <section className="lib-pl-show" aria-label={`The playlist ${cur.name}`}>
        <div className="lib-show-head">
          <Icon name="music" size={16} />
          {renaming != null
            ? <input className="lib-rename" aria-label="The playlist's name" autoFocus value={renaming} maxLength={80} spellCheck={false} onChange={e => setRenaming(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') rename(renaming); if (e.key === 'Escape') { e.stopPropagation(); renamed.current = true; setRenaming(null); } }} onBlur={() => rename(renaming)} />
            : <h2 className="lib-show-name" title={cur.name}>{cur.name}</h2>}
          <span className="muted small lib-pl-count">{cur.tunes.length === 1 ? '1 tune' : `${cur.tunes.length} tunes`}</span>
          <span className="grow" />
          <button className="btn primary small" disabled={!cur.tunes.length} title="Play the playlist from its first tune in Mimir's own SID player: its arrows play the next tune and the one before (PageDown, PageUp)" onClick={() => play(0)}><Icon name="play" size={13} />Play</button>
          <button className="icon-btn" aria-label="Rename the playlist" title="Rename the playlist" onClick={() => { renamed.current = false; setRenaming(cur.name); }}><Icon name="pencil" size={14} /></button>
          <button className="icon-btn" aria-label="Delete the playlist" title="Delete the playlist: its tunes stay in the library" onClick={() => setAsking(true)}><Icon name="trash" size={14} /></button>
        </div>
        {asking && <div className="notice small lib-trash" role="alertdialog" aria-label="Delete the playlist?">
          <span>Delete the playlist <b>{cur.name}</b>? Its tunes stay in the library.</span>
          <button className="btn small primary" onClick={() => { setAsking(false); void save(now => removePlaylist(now, cur.name), () => { set({ playlist: null }); toast(`The playlist ${cur.name} is deleted`, 'ok'); }); }}>Delete it</button>
          <button className="btn small" onClick={() => setAsking(false)}>Cancel</button>
        </div>}
        <div className="lib-pl-add">
          <label className="lib-song small">Add a tune <select aria-label="Add a tune of the library" value="" disabled={!sids.length} onChange={e => { const item = sids.find(i => i.file === e.target.value); if (item) add(item); }}>
            <option value="">{sids.length ? 'Pick one of the library\'s SIDs…' : 'The library has no SIDs yet'}</option>
            {sids.map(i => { const s = sidInfo(i); return <option key={i.file} value={i.file}>{i.name}{s?.author && s.author !== '<?>' ? ` — ${s.author}` : ''}</option>; })}
          </select></label>
        </div>
        <ol className="lib-pl-tunes" aria-label={`The tunes of ${cur.name}`}>
          {cur.tunes.map((t, i) => {
            const item = byFile.get(t.file.toLowerCase()), s = item ? sidInfo(item) : null, n = tuneName(t);
            const on = nowFrom === `the library (${t.file})`;
            return (
              <li key={`${i}/${t.file}/${t.song ?? ''}`} className={cx('lib-pl-tune', !item && 'gone', on && 'on')} aria-current={on ? 'true' : undefined} onDoubleClick={() => { if (item) play(i); }}>
                <span className="lib-pl-no mono">{i + 1}</span>
                <span className="lib-pl-what">
                  <span className="lib-pl-tune-name" title={item ? `${item.file}\nDouble-click plays the playlist from it` : t.file}>{n}</span>
                  <span className="muted small lib-pl-tune-by">{item
                    ? [s?.author && s.author !== '<?>' ? s.author : '', s?.released ?? '', t.song != null && s && s.songs > 1 ? `song ${t.song + 1} of ${s.songs}` : ''].filter(Boolean).join(' · ') || item.file
                    : 'its file is not in the library\'s SIDs any more'}</span>
                </span>
                <button className="icon-btn" aria-label={`Play ${n}`} title="Play the playlist from this tune" disabled={!item} onClick={() => play(i)}><Icon name="play" size={13} /></button>
                <button className="icon-btn" aria-label={`Move ${n} up`} title="Move it up in the playlist" disabled={i === 0} onClick={() => void save(now => movePlaylistTune(now, cur.name, i, i - 1))}><Icon name="up" size={13} /></button>
                <button className="icon-btn" aria-label={`Move ${n} down`} title="Move it down in the playlist" disabled={i === cur.tunes.length - 1} onClick={() => void save(now => movePlaylistTune(now, cur.name, i, i + 1))}><Icon name="down" size={13} /></button>
                <button className="icon-btn" aria-label={`Take ${n} out of the playlist`} title="Take it out of the playlist: it stays in the library" onClick={() => void save(now => removePlaylistTune(now, cur.name, i))}><Icon name="x" size={13} /></button>
              </li>
            );
          })}
        </ol>
        {!cur.tunes.length && <p className="muted small lib-pl-none">No tunes in it yet. Pick one above, or right-click a SID's card and choose <b>Add to playlist</b>.</p>}
      </section>}
    </div>
  );
}
