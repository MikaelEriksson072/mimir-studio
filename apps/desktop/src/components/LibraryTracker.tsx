/* SidTracker in the Library tab (spec 10.6): its songs and, in folders by the kind of sound they are, its instruments.
 * An instrument is heard as it is pressed, for as long as it is held down (a click: until its attack is over and some
 * more), beside whatever plays, on a SID of its own; the button with its folder's name moves it to another folder. */
import { useEffect, useMemo, useRef } from 'react';
import { libraryFolderOf, noteName, trkChannels, type LibraryItem, type TrkInstrument } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx, errorText } from '../lib/util';
import { instrumentFolders, instrumentInfo, many, songInfo } from '../lib/library';
import { songSeconds, timeText } from '../lib/tracker-bar';
import { instrumentPath, instrumentWords } from '../lib/tracker-instruments';
import { moveInstrument, useLibrary } from '../store/library';

type Toast = (msg: string, kind?: 'info' | 'ok' | 'warn' | 'err') => void;
/** what hears an instrument comes when it is first needed: SidTracker's sound is not part of the window's start */
const sound = () => import('../lib/tracker-library');
/** SidTracker's sound looked up before the first press, so that it is heard at once */
export const useSoundReady = (on: boolean): void => { useEffect(() => { if (on) void sound(); }, [on]); };

/** an instrument heard from the press until it is let go, wherever the pointer is then */
export function hearPress(item: LibraryItem, note?: number): void {
  const ends = ['pointerup', 'pointercancel', 'blur'];
  // (only the window's own blur: that of what had the focus before the press comes here too)
  const up = (e: Event) => { if (e.type === 'blur' && e.target !== window) return; ends.forEach(n => window.removeEventListener(n, up, true)); void sound().then(s => s.letGo(item)); };
  ends.forEach(n => window.addEventListener(n, up, true));
  void sound().then(s => s.hear(item, note));
}
/** heard as a click has it, from a key */
export const hearKey = (item: LibraryItem, note?: number): void => { void sound().then(async s => { await s.hear(item, note); await s.letGo(item); }); };

const Picture = ({ i, w, h, className }: { i: TrkInstrument; w: number; h: number; className?: string }) => {
  const d = useMemo(() => instrumentPath(i, w, h), [i, w, h]);
  return <svg className={cx('lib-ins-pic', className)} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true"><path d={d} /></svg>;
};
/** what a card shows of a song or an instrument */
export function TrackerCardPicture({ item }: { item: LibraryItem }) {
  const i = instrumentInfo(item), s = songInfo(item);
  if (i) return <Picture i={i} w={148} h={48} />;
  return <div className="lib-card-sid"><Icon name="piano" size={26} />{s && <span className="small">{s.author || s.released}</span>}</div>;
}

/** The Songs and Instruments of the SidTracker tab, and the instruments' folders, one of them listed when it is pressed. */
export function LibraryTrackerBar({ items }: { items: readonly LibraryItem[] }) {
  const { kind, folder, set } = useLibrary(), folders = useMemo(() => instrumentFolders(items), [items]);
  const songs = items.filter(i => i.kind === 'songs').length, instruments = items.filter(i => i.kind === 'instruments').length;
  return (
    <div className="lib-trk-bar">
      <div className="seg" role="tablist" aria-label="SidTracker's songs and instruments">
        <button role="tab" aria-selected={kind === 'songs'} className={cx(kind === 'songs' && 'on')} onClick={() => set({ kind: 'songs' })}>Songs <span className="lib-n">{songs}</span></button>
        <button role="tab" aria-selected={kind === 'instruments'} className={cx(kind === 'instruments' && 'on')} onClick={() => set({ kind: 'instruments' })}>Instruments <span className="lib-n">{instruments}</span></button>
      </div>
      {kind === 'instruments' && <div className="lib-folders" role="group" aria-label="The instruments' folders">
        <button className={cx('lib-folder', !folder && 'on')} aria-pressed={!folder} onClick={() => set({ folder: null })}>All</button>
        {folders.map(f => <button key={f.folder} className={cx('lib-folder', folder === f.folder && 'on', !f.list.length && 'none')} aria-pressed={folder === f.folder}
          title={f.folder === 'Unsorted' ? 'Those whose kind Mimir could not tell from their name, their sound and the notes they are played at' : `The folder ${f.folder}`} onClick={() => set({ folder: folder === f.folder ? null : f.folder })}>{f.folder} <span className="lib-n">{f.list.length}</span></button>)}
      </div>}
    </div>
  );
}

/** the button on a card that says its folder, and moves it to another */
export const FolderButton = ({ item, onOpen }: { item: LibraryItem; onOpen: (x: number, y: number) => void }) => (
  <button className="lib-card-folder" aria-haspopup="menu" aria-label={`${item.name} is in ${libraryFolderOf(item.file)}: move it to another folder`} title="Its folder: click to move it to another"
    onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}
    onClick={e => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onOpen(r.left, r.bottom + 2); }}>{libraryFolderOf(item.file)}<Icon name="down" size={10} /></button>
);

const OCTAVES = [13, 25, 37, 49, 61, 73];
/** a song or an instrument of SidTracker's, beside the cards */
export function LibraryTrackerDetail({ item, onTracker, onPlay, toast }: { item: LibraryItem; onTracker: () => void; onPlay: () => void; toast: Toast }) {
  const i = instrumentInfo(item), s = songInfo(item), listing = useLibrary(st => st.listing), here = libraryFolderOf(item.file);
  const folders = useMemo(() => instrumentFolders(listing?.items ?? []).map(f => f.folder), [listing]);
  const seconds = useMemo(() => (s ? songSeconds(s) : 0), [s]);
  const moving = useRef(false);
  const move = (to: string) => {
    if (moving.current) return;
    moving.current = true;
    moveInstrument(item, to).then(said => { if (said) toast(said, 'ok'); }, e => toast(`Could not move it: ${errorText(e)}`, 'err')).finally(() => { moving.current = false; });
  };
  const key = (note?: number) => (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) hearKey(item, note); } };
  if (i) return <>
    <button className="lib-ins-big" aria-label={`Hear ${item.name}`} title="Press it to hear it, for as long as it is held down" onPointerDown={e => { if (!e.button) hearPress(item); }} onKeyDown={key()}>
      <Picture i={i} w={340} h={84} /><Icon name="play" size={16} />
    </button>
    <div className="lib-ins-row"><span className="muted small">Hear it at</span>
      <div className="lib-ins-notes" role="group" aria-label="Hear it at a note">{OCTAVES.map(n => <button key={n} className="btn small mono" title={`Hear it at ${noteName(n)}, for as long as it is held down`} onPointerDown={e => { if (!e.button) hearPress(item, n); }} onKeyDown={key(n)}>{noteName(n)}</button>)}</div>
    </div>
    <div className="lib-ins-row"><span className="muted small">Folder</span>
      <div className="lib-folders" role="radiogroup" aria-label="Its folder">{folders.map(f => <button key={f} role="radio" aria-checked={f === here} className={cx('lib-folder', f === here && 'on')} title={f === here ? 'It is here' : `Move it to ${f}`} onClick={() => move(f)}>{f}</button>)}</div>
    </div>
    <div className="merge-row lib-play-row">
      <button className="btn primary small" title="SidTracker opens with the instrument as the last one of its song" onClick={onTracker}><Icon name="plus" size={13} />Put it in SidTracker's song</button>
    </div>
    <dl className="kv lib-kv">
      <dt>Sound</dt><dd>{instrumentWords(i)}</dd>
      <dt>Envelope</dt><dd>attack {i.ad >> 4}, decay {i.ad & 15}, sustain {i.sr >> 4}, release {i.sr & 15}</dd>
      <dt>Steps</dt><dd>{i.steps.length}{i.stepLoop >= 0 ? ', round and round' : i.steps.length > 1 ? ', then the last one is held' : ''}</dd>
    </dl>
  </>;
  if (!s) return null;
  return <>
    <div className="merge-row lib-play-row">
      <button className="btn primary small" title="SidTracker opens the song from here: Save writes it in the library again" onClick={onTracker}><Icon name="piano" size={13} />Open in SidTracker</button>
      <button className="btn small" title="Play the song in Mimir's own SID player, as a .sid of it sounds" onClick={onPlay}><Icon name="play" size={13} />Play</button>
    </div>
    <dl className="kv lib-kv">
      <dt>Title</dt><dd>{s.title || '—'}</dd>
      <dt>Author</dt><dd>{s.author || '—'}</dd>
      <dt>Released</dt><dd>{s.released || '—'}</dd>
      <dt>Length</dt><dd>{timeText(seconds)}{s.loop >= 0 ? <span className="muted"> then it goes round</span> : ''}</dd>
      <dt>Has</dt><dd>{[many(s.scenes.length, 'scene'), many(s.patterns.length, 'pattern'), many(s.instruments.length, 'instrument'), ...(s.samples.length ? [many(s.samples.length, 'sample')] : [])].join(', ')}</dd>
      <dt>For</dt><dd>{s.sids === 2 ? 'two SIDs' : 'one SID'}, {trkChannels(s) - 1} voices, {s.clock === 'ntsc' ? 'NTSC' : 'PAL'}</dd>
    </dl>
  </>;
}
/** what the empty SidTracker tab says */
export const LibraryTrackerHint = ({ kind }: { kind: 'songs' | 'instruments' }) => (
  <div className="lib-hint">
    <Icon name={kind === 'songs' ? 'piano' : 'sliders'} size={30} />
    <h2>{kind === 'songs' ? 'No songs yet' : 'No instruments yet'}</h2>
    {kind === 'songs' ? <p>In SidTracker, <b>File → Add to library</b> puts the song here, and Save writes it here from then on. <b>Import…</b> takes .mtrk files you have already.</p>
      : <p>In SidTracker's list of instruments, right-click one and choose <b>Add to library</b>. Ctrl+click and Shift+click mark several, to be added at once. Each goes in the folder of its kind of sound; press one here to hear it. <b>Import…</b> takes .mins files you have already.</p>}
  </div>
);
