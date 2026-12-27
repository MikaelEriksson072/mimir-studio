/* The song's instruments and samples to pick from (SidTracker, spec 10.10), beside the patterns and the clips: each
 * with its number as the pattern has it, its name and a small picture of what it sounds like. Its number is lit in the
 * colour of the voice it is heard on. A click picks it, held down it is heard, dragged it takes another place, and the
 * right button has the rest. Ctrl+click and Shift+click mark several instruments, as in a list of files, to be put in
 * the library in one go (lib/tracker-library.ts). The + of a list opens the ready-made sounds (TrkPresets.tsx); sound files and instruments
 * can be dropped on it, and an audio file anywhere in the tab. It stands at the right, and with a press of its arrow at
 * the left, between the scenes and the patterns (tracker.css puts it there). */
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  INSTRUMENTS_MAX, NOTE_MAX, trkChannels, trkCopy, trkCountUses, trkDeleteInstrument, trkDeleteSample, trkDuplicateInstrument, trkDuplicateSample, trkFitRange, trkMoveInstrument, trkMoveSample, trkSetInstrument, SAMPLES_MAX,
  type TrkInstrument, type TrkRange, type TrkSample,
} from '@mimir/core';
import { edit, setPref, trk, useTracker, useTrkNow } from '../../store/tracker';
import { bringFiles, openPresets, pickInstrument, pickSound as pick, pickSounds, playOwn, readAll, saveInstrument, takesFile, useRawSounds, useTrkPresets, type PresetsFor } from '../../lib/tracker-bring';
import { instrumentPath, instrumentWords, marksIn, markToggled, numbersTo, samplePath, soundingInstruments } from '../../lib/tracker-instruments';
import { trkDesktop } from '../../lib/tracker-files';
import { addInstrumentsToLibrary } from '../../lib/tracker-library';
import { foldIns, insLeft, insOff, useInsOff } from '../../lib/tracker-perform';
import { rollHere, rollInstrument, useRoll } from '../../lib/tracker-roll';
import { bytesText, sampleSize } from '../../lib/tracker-samples';
import { backToKeys, inField, onePress, trkColour, trkUi } from '../../lib/tracker-ui';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { Splitter } from '../Splitter';
import { TrkPresets } from './TrkPresets';
import { TrkRawSound } from './TrkSampleEditor';

type Kind = 'instrument' | 'sample';
const WIDE = 236, WIDE_MIN = 168, WIDE_MAX = 420;
const PIC_W = 52, PIC_H = 20;
/** how long a row is held down before it is heard, ms, and how far the pointer goes before it is dragged, px */
const HOLD = 200, DRAG = 5;
const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

const InsPic = memo(({ i }: { i: TrkInstrument }) => <svg className="trk-ins-pic" width={PIC_W} height={PIC_H} viewBox={`0 0 ${PIC_W} ${PIC_H}`} aria-hidden="true"><path d={instrumentPath(i, PIC_W, PIC_H)} /></svg>);
const SamplePic = memo(({ s }: { s: TrkSample }) => <svg className="trk-ins-pic full" width={PIC_W} height={PIC_H} viewBox={`0 0 ${PIC_W} ${PIC_H}`} aria-hidden="true"><path d={samplePath(s, PIC_W, PIC_H)} /></svg>);

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;
/** The marked rows an instrument (a sample) can be played in, null: there are none. (The samples' channel has numbers of
 *  its own: an instrument is not written there, nor a sample in the voices'. A mark can be drawn to either side.) */
function markedFor(kind: Kind): TrkRange | null {
  const { mark: m, song, scene } = trk(), last = trkChannels(song) - 1, r = m && trkFitRange(song, scene, { fromCh: m.ch0, toCh: m.ch1, fromRow: m.row0, toRow: m.row1 });
  if (!r || (kind === 'sample' ? r.toCh < last : r.fromCh === last)) return null;
  return kind === 'sample' ? { ...r, fromCh: last } : { ...r, toCh: Math.min(last - 1, r.toCh) };
}
/** how many notes are marked in the piano roll that an instrument (a sample) can be given to */
const rollMarked = (kind: Kind): number => (trk().view === 'roll' && rollHere().samples === (kind === 'sample') ? useRoll.getState().at.length : 0);
function useInMarked(kind: Kind, n: number): void {
  const { song, scene } = trk(), range = markedFor(kind);
  if (!range) return;
  const notes = trkCopy(song, scene, range).channels.some(c => c.some(r => r.note > 0 && r.note <= NOTE_MAX));
  edit(`Use ${kind} ${hex2(n)} in the marked rows`, s => trkSetInstrument(s, scene, range, n));
  if (trk().song === song) trkUi.toast(notes ? `The notes in the marked rows have this ${kind} already` : 'There are no notes in the marked rows', 'info');
}
function rename(kind: Kind, n: number, name: string): void {
  // (a name that was emptied is as it was: a sound with none is not found again)
  const change = <T extends { name: string }>(list: T[]) => (!name || !list[n - 1] || list[n - 1].name === name ? list : list.map((x, i) => (i === n - 1 ? { ...x, name } : x)));
  edit(`Rename ${kind} ${hex2(n)}`, s => {
    if (kind === 'instrument') { const instruments = change(s.instruments); return instruments === s.instruments ? s : { ...s, instruments }; }
    const samples = change(s.samples);
    return samples === s.samples ? s : { ...s, samples };
  });
}
function remove(kind: Kind, n: number): void {
  const { song } = trk(), x = kind === 'instrument' ? song.instruments[n - 1] : song.samples[n - 1];
  if (!x) return;
  if (kind === 'instrument' && song.instruments.length === 1) { trkUi.toast('A song has one instrument at the least: this is the last one', 'info'); return; }
  const r = kind === 'instrument' ? trkDeleteInstrument(song, n - 1) : trkDeleteSample(song, n - 1);
  edit(`Delete ${x.name || kind}`, () => r.song);
  trkUi.toast(`Deleted ${x.name || `${kind} ${hex2(n)}`}${r.used ? `. ${plural(r.used, 'note')} had it: ${kind === 'sample' && !r.song.samples.length ? `${r.used === 1 ? 'it is' : 'they are'} silent now` : `${r.used === 1 ? 'it goes' : 'they go'} on with the ${kind} before it`}` : ''}. Undo (Ctrl+Z) brings it back`, 'info');
}
/** the marked instruments deleted, as one step to undo; one is left in a song that would have none */
function removeAll(numbers: readonly number[]): void {
  const { song } = trk(), all = [...numbers].sort((a, b) => b - a).slice(0, song.instruments.length - 1);
  let s = song, used = 0;
  for (const n of all) { const r = trkDeleteInstrument(s, n - 1); s = r.song; used += r.used; }
  if (s === song) return;
  edit(`Delete ${plural(all.length, 'instrument')}`, () => s);
  trkUi.toast(`Deleted ${plural(all.length, 'instrument')}${used ? `. ${plural(used, 'note')} had them: they go on with the instrument before it` : ''}. Undo (Ctrl+Z) brings them back`, 'info');
}
/** the menu over instruments that are marked */
const marksMenu = (marks: readonly number[], onUnmark: () => void): MenuItem[] => [
  { header: `${marks.length} instruments are marked` },
  ...(trkDesktop() ? [{ label: `Add ${marks.length} instruments to library`, icon: 'library' as const, run: () => void addInstrumentsToLibrary(marks) }] : []),
  { label: 'Unmark them', key: 'Esc', run: onUnmark },
  { sep: true },
  { label: `Delete ${marks.length} instruments`, icon: 'trash', run: () => removeAll(marks) },
];
function moveTo(kind: Kind, from: number, to: number): void {
  if (from === to) return;
  edit(kind === 'instrument' ? 'Move an instrument' : 'Move a sample', s => (kind === 'instrument' ? trkMoveInstrument(s, from, to) : trkMoveSample(s, from, to)));
  pick(kind, to + 1);
}
function duplicate(kind: Kind, n: number): void {
  const was = trk().song;
  edit(`Duplicate ${kind} ${hex2(n)}`, s => (kind === 'instrument' ? trkDuplicateInstrument(s, n - 1) : trkDuplicateSample(s, n - 1)));
  const s = trk().song;
  if (s !== was) pick(kind, kind === 'instrument' ? s.instruments.length : s.samples.length);
  else trkUi.toast(`There is no room for another ${kind}: a song has ${kind === 'instrument' ? INSTRUMENTS_MAX : SAMPLES_MAX} at the most.`, 'err');
}

function rowMenu(kind: Kind, n: number, onRename: () => void, onPresets: () => void, onAll: () => void): MenuItem[] {
  const { song } = trk(), uses = trkCountUses(song), used = (kind === 'instrument' ? uses.instruments : uses.samples)[n - 1] ?? 0, notes = rollMarked(kind);
  const x = kind === 'instrument' ? song.instruments[n - 1] : song.samples[n - 1];
  return [
    { header: `${x?.name || `${kind} ${hex2(n)}`}: ${used ? `${plural(used, 'note')} use${used === 1 ? 's' : ''} it` : 'no note uses it'}` },
    ...(notes ? [{ label: `Use this ${kind} in the marked ${notes === 1 ? 'note' : 'notes'}`, icon: 'check' as const, run: () => rollInstrument(n) }, { sep: true as const }] : []),
    ...(markedFor(kind) ? [{ label: `Use this ${kind} in the marked rows`, icon: 'check' as const, run: () => useInMarked(kind, n) }, { sep: true as const }] : []),
    { label: 'Rename…', key: 'F2', icon: 'pencil', run: onRename },
    { label: 'Duplicate', icon: 'copy', run: () => duplicate(kind, n) },
    ...(kind === 'instrument' ? [
      { label: 'Replace with a ready-made sound…', icon: 'grid' as const, run: onPresets },
      { sep: true as const },
      ...(trkDesktop() ? [{ label: 'Add to library', icon: 'library' as const, run: () => void addInstrumentsToLibrary([n]) }] : []),
      ...(song.instruments.length > 1 ? [{ label: 'Mark all instruments', key: 'Ctrl+A', run: onAll }] : []),
      { label: 'Save as a file (.mins)…', icon: 'download' as const, run: () => void saveInstrument(song.instruments[n - 1]) },
      { label: 'Load from a file in its place…', icon: 'upload' as const, run: () => void pickInstrument(n) },
    ] : [{ sep: true as const }, { label: 'Bring in a sound…', icon: 'upload' as const, run: () => void pickSounds() }]),
    { sep: true },
    { label: `Delete${used ? ` (${plural(used, 'note')} use${used === 1 ? 's' : ''} it)` : ''}`, icon: 'trash', run: () => remove(kind, n) },
  ];
}

/** what is renamed; `byKeys`: from the list by its keys, which has them back after it */
interface Naming { n: number; byKeys: boolean }
type OnName = (n: number | null, byKeys?: boolean) => void;
interface RowProps { kind: Kind; n: number; x: TrkInstrument | TrkSample; on: boolean; shown: boolean; marked: boolean; naming: boolean; byKeys: boolean; mark: 'over' | 'under' | null; dragged: boolean; onName: OnName; onDown: (n: number, e: React.PointerEvent) => void; onMenu: (n: number, x: number, y: number) => void }
const Row = memo(({ kind, n, x, on, shown, marked, naming, byKeys, mark, dragged, onName, onDown, onMenu }: RowProps) => {
  const stop = useRef<(() => void) | null>(null);
  const what = useMemo(() => {
    if (kind === 'instrument') return instrumentWords(x as TrkInstrument);
    const z = sampleSize(x as TrkSample);
    return `${z.seconds.toFixed(2)} seconds, ${bytesText(z.bytes)}`;
  }, [kind, x]);
  const end = () => { stop.current?.(); stop.current = null; };
  useEffect(() => end, []);
  const name = x.name || (kind === 'instrument' ? 'Instrument' : 'Sample');
  return (
    <li className={cx('trk-ins-row', on && 'on', shown && 'shown', marked && 'marked', mark, dragged && 'dragged')} role="option" aria-selected={on || marked} aria-label={`${hex2(n)} ${name}`} id={`trk-${kind}-${n}`} data-n={n}
      title={`${name}: ${what}. Click: picked, and the keys play${kind === 'sample' ? ' it (the cursor goes to the Samples column)' : ' and write it'}. Hold down: heard. Drag: another place in the list. Double-click or F2: rename. ${kind === 'instrument' ? 'Ctrl+click or Shift+click: mark several, for the library. ' : ''}Right-click: more`}
      onPointerDown={e => onDown(n, e)} onDoubleClick={e => { if (!e.ctrlKey && !e.shiftKey && !e.metaKey) onName(n); }} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (!marked) pick(kind, n); onMenu(n, e.clientX, e.clientY); }}>
      <span className="trk-ins-no">{hex2(n)}</span>
      {naming
        ? <input className="trk-ins-name-in" defaultValue={x.name} maxLength={40} aria-label={`The ${kind}'s name`} autoFocus spellCheck={false} onFocus={e => e.currentTarget.select()} onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.currentTarget.value = x.name; e.currentTarget.blur(); } }}
          onBlur={e => { rename(kind, n, e.currentTarget.value.trim()); onName(null); backToKeys(byKeys ? e.currentTarget.closest('ul') : null); }} />
        : <span className="trk-ins-name">{name}</span>}
      {kind === 'instrument' ? <InsPic i={x as TrkInstrument} /> : <SamplePic s={x as TrkSample} />}
      <button className="trk-ins-try" aria-label={`Hear ${name}`} title={kind === 'instrument' ? `Hear ${name}: C at the octave that is set, for as long as it is held down` : `Hear ${name} as it was recorded (C-4)`} tabIndex={-1}
        onPointerDown={e => { e.stopPropagation(); if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); end(); stop.current = playOwn(kind, n); }} onPointerUp={end} onPointerCancel={end} onDoubleClick={e => e.stopPropagation()}><Icon name="play" size={11} /></button>
    </li>
  );
});

/** a list with its rows lit as they sound; `onNew`: its + */
function List({ kind, list, naming, onName, onNew, onReplace, empty }: { kind: Kind; list: readonly (TrkInstrument | TrkSample)[]; naming: Naming | null; onName: OnName; onNew: (at: DOMRect) => void; onReplace: (n: number) => void; empty: React.ReactNode }) {
  const at = useTracker(s => (kind === 'instrument' ? s.ins : s.sample)), shown = useTracker(s => s.shows === kind);
  const ul = useRef<HTMLUListElement>(null), drag = useRef<{ stop: () => void } | null>(null);
  const [move, setMove] = useState<{ from: number; to: number } | null>(null);
  // the instruments that are marked, by their numbers, and the row Shift counts from and to
  const [marked, setMarks] = useState<{ of: typeof list; marks: readonly number[] }>({ of: list, marks: [] }), span = useRef({ from: at, to: at });
  // (they go with their instruments as the list changes: worked out as it is drawn, so that no row is marked wrongly)
  const marks = useMemo(() => marksIn(marked.of, list, marked.marks), [marked, list]);
  useEffect(() => { setMarks(m => (m.of === list ? m : { of: list, marks: marksIn(m.of, list, m.marks) })); }, [list]);
  const now = useRef({ list, marks }); now.current = { list, marks };
  // (a click in the tab gives its keys to the notes, SidTracker.tsx. One that marks gives them to the list: Delete and
  // Escape are for what is marked, and would clear a row of the pattern otherwise)
  const marking = useRef(false);
  const keysHere = (e: React.PointerEvent) => { if (!marking.current && !(e.currentTarget as HTMLElement).matches('.trk-ins-marked')) return; marking.current = false; e.stopPropagation(); ul.current?.focus({ preventScroll: true }); };
  const mark = useCallback((m: readonly number[]) => setMarks({ of: now.current.list, marks: m }), []), unmark = useCallback(() => mark([]), [mark]);
  const all = useCallback(() => mark(numbersTo(1, now.current.list.length)), [mark]);
  useEffect(() => { if (shown) ul.current?.querySelector(`[data-n="${at}"]`)?.scrollIntoView({ block: 'nearest' }); }, [at, shown, list.length]);
  useEffect(() => () => drag.current?.stop(), []);

  /** a row pressed: picked at once, heard when it is held, moved when it is dragged */
  const onDown = useCallback((n: number, e: React.PointerEvent) => {
    if (e.button) return;
    if (kind === 'instrument' && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      // (the one that is picked stays picked: what the keys play, and what is shown at the foot, are as they were)
      const { marks } = now.current;
      marking.current = true;
      if (e.shiftKey) { const from = marks.length ? span.current.from : trk().ins, to = numbersTo(from, n); mark(to.length > 1 ? to : []); span.current = { from, to: n }; }
      else { mark(markToggled(marks, trk().ins, n)); span.current = { from: n, to: n }; }
      return;
    }
    marking.current = false;
    pick(kind, n);
    if (now.current.marks.length) unmark();
    const x0 = e.clientX, y0 = e.clientY;
    let off: (() => void) | null = null, to = -1;
    const hold = window.setTimeout(() => { off = playOwn(kind, n); }, HOLD);
    const mv = (ev: PointerEvent) => {
      if (off || (to < 0 && Math.hypot(ev.clientX - x0, ev.clientY - y0) < DRAG)) return;
      window.clearTimeout(hold);
      // (a list longer than it is high goes on under a row held at its edge)
      const b = ul.current?.getBoundingClientRect();
      if (b) ul.current!.scrollTop += ev.clientY < b.top + 12 ? -12 : ev.clientY > b.bottom - 12 ? 12 : 0;
      const rows = [...ul.current?.querySelectorAll<HTMLElement>('[data-n]') ?? []];
      const i = rows.findIndex(r => { const b = r.getBoundingClientRect(); return ev.clientY < b.top + b.height / 2; }), slot = i < 0 ? rows.length : i;
      // (a slot is between two rows: the row taken out first closes the gap over the ones after it)
      to = slot > n - 1 ? slot - 1 : slot;
      setMove({ from: n - 1, to });
    };
    const stop = () => { window.clearTimeout(hold); off?.(); off = null; window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', esc, true); drag.current = null; setMove(null); };
    const up = () => { const t = to; stop(); if (t >= 0) moveTo(kind, n - 1, t); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && to >= 0) { ev.stopPropagation(); stop(); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', esc, true);
    drag.current = { stop };
  }, [kind, mark, unmark]);
  const onMenu = useCallback((n: number, x: number, y: number) => {
    const { marks } = now.current;
    if (marks.includes(n)) { trkUi.menu(x, y, marksMenu(marks, unmark)); return; }
    if (marks.length) unmark();
    trkUi.menu(x, y, rowMenu(kind, n, () => onName(n), () => onReplace(n), all));
  }, [kind, onName, onReplace, all, unmark]);

  // the numbers lit, straight into the page: this is told sixty times a second
  useEffect(() => {
    const was = new Map<number, string>();
    const show = (now = useTrkNow.getState()) => {
      const { song } = trk(), channels = trkChannels(song), lit = new Map<number, string>();
      if (kind === 'sample') { if (now.sampleOf >= 0) lit.set(now.sampleOf + 1, trkColour(channels - 1, channels)); }
      else soundingInstruments(song, now).forEach((v, n) => lit.set(n, trkColour(v, channels)));
      const row = (n: number) => ul.current?.querySelector<HTMLElement>(`[data-n="${n}"]`);
      was.forEach((_, n) => { if (!lit.has(n)) { row(n)?.classList.remove('lit'); was.delete(n); } });
      lit.forEach((c, n) => { if (was.get(n) === c) return; const r = row(n); if (!r) return; r.classList.add('lit'); r.style.setProperty('--c', c); was.set(n, c); });
    };
    show();
    const off = useTrkNow.subscribe(show), rows = ul.current;
    return () => { off(); rows?.querySelectorAll('.lit').forEach(x => x.classList.remove('lit')); };
  }, [kind, list]);

  const keys = (e: React.KeyboardEvent) => {
    if (inField(e)) return;
    const inside = (n: number) => Math.max(1, Math.min(list.length, n)), go = (n: number) => { pick(kind, inside(n)); if (marks.length) unmark(); };
    // (Shift with an arrow key marks on from the one that is picked, as in a list of files)
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : e.key === 'End' ? list.length : e.key === 'Home' ? -list.length : 0;
    if (kind === 'instrument' && e.shiftKey && by) {
      const from = marks.length ? span.current.from : at, to = inside((marks.length ? span.current.to : at) + by), m = numbersTo(from, to);
      span.current = { from, to }; mark(m.length > 1 ? m : []);
      ul.current?.querySelector(`[data-n="${to}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (kind === 'instrument' && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { if (list.length > 1) all(); }
    else if (e.key === 'Escape' && marks.length) unmark();
    else if (e.key === 'Delete' && marks.length) { removeAll(marks); backToKeys(); }
    else if (e.key === 'ArrowDown') go(at + 1); else if (e.key === 'ArrowUp') go(at - 1); else if (e.key === 'Home') go(1); else if (e.key === 'End') go(list.length);
    else if (e.key === 'F2') onName(at, true); else if (e.key === 'Delete') { remove(kind, at); backToKeys(); }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { const b = ul.current?.querySelector(`[data-n="${at}"]`)?.getBoundingClientRect(); if (b) onMenu(at, b.left + 40, b.bottom); }
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const title = kind === 'instrument' ? 'Instruments' : 'Samples', full = list.length >= (kind === 'instrument' ? INSTRUMENTS_MAX : SAMPLES_MAX);
  return (
    <section className={cx('trk-ins-sec', kind)} aria-label={title}>
      <header className="trk-ins-head">
        <h3>{title}</h3><span className="trk-ins-count">{list.length || ''}</span><span className="grow" />
        {kind === 'sample' && <button className="icon-btn trk-ins-btn" aria-label="Bring in a sound file" title="Bring in a sound file: WAV, MP3, OGG, FLAC, AIFF or raw bytes. It can be dropped here too" disabled={full} onClick={() => void pickSounds()}><Icon name="folder" size={15} /></button>}
        <button className="icon-btn trk-ins-btn" aria-label={kind === 'instrument' ? 'Add an instrument' : 'Add a ready-made sample'} disabled={full} title={full ? `A song has ${list.length} ${title.toLowerCase()} at the most` : kind === 'instrument' ? 'Add an instrument: the ready-made sounds, or an empty one' : 'Add a ready-made sample: a kick, a snare, a hat and a hit'} onClick={e => onNew(e.currentTarget.getBoundingClientRect())}><Icon name="plus" size={15} /></button>
      </header>
      {list.length
        ? <ul ref={ul} className="trk-ins-list" role="listbox" tabIndex={0} aria-multiselectable={kind === 'instrument' || undefined} aria-label={title} aria-activedescendant={`trk-${kind}-${at}`} onKeyDown={keys} onPointerUp={keysHere}>
          {list.map((x, i) => <Row key={i} kind={kind} n={i + 1} x={x} on={i + 1 === at} shown={shown} marked={marks.includes(i + 1)} naming={naming?.n === i + 1} byKeys={!!naming?.byKeys} dragged={move?.from === i} mark={move && move.to !== move.from && move.to === i ? (move.to > move.from ? 'under' : 'over') : null} onName={onName} onDown={onDown} onMenu={onMenu} />)}
        </ul>
        : empty}
      {marks.length > 0 && <div className="trk-ins-marked" role="group" aria-label="The marked instruments" onPointerUp={keysHere}>
        <span role="status">{marks.length}<span className="w"> marked</span></span><span className="grow" />
        {trkDesktop() && <button className="btn small primary" title={`Put the ${marks.length} marked instruments in the library, each in the folder of its kind of sound`} onClick={() => void addInstrumentsToLibrary(marks)}><Icon name="library" size={13} />Add to library</button>}
        <button className="icon-btn trk-ins-btn" aria-label="Unmark the instruments" title="Unmark them (Escape)" onClick={() => { unmark(); backToKeys(); }}><Icon name="x" size={13} /></button>
      </div>}
    </section>
  );
}

const hasFiles = (e: DragEvent) => [...e.dataTransfer?.types ?? []].includes('Files');
/**
 * Files dropped on the list or on the sample editor, and an audio file anywhere in the tab. The app takes what is
 * dropped on the window (and covers it as it is dragged in), so this is heard before it, and what is not for the
 * tracker's list is let on to it.
 */
function useDrops(root: React.RefObject<HTMLElement>): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let was = false;
    const show = (on: boolean) => { if (on !== was) { was = on; setOver(on); } };
    const inside = (e: DragEvent) => [root.current, document.querySelector('.trk-smp')].some(x => { const b = x?.getBoundingClientRect(); return !!b && e.clientX >= b.left && e.clientX < b.right && e.clientY >= b.top && e.clientY < b.bottom; });
    const audio = (e: DragEvent) => [...e.dataTransfer?.items ?? []].some(i => i.kind === 'file' && i.type.startsWith('audio/'));
    const drag = (e: DragEvent) => {
      if (!hasFiles(e) || document.querySelector('.modal-back')) return;
      if (!inside(e) && !audio(e)) { show(false); return; }
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      // (the app's cover, up since the file was dragged in over something else, goes)
      if (!was) window.dispatchEvent(new DragEvent('dragleave'));
      show(true);
    };
    const leave = (e: DragEvent) => { if (e.isTrusted && !e.relatedTarget) show(false); };
    const drop = (e: DragEvent) => {
      const files = [...e.dataTransfer?.files ?? []].filter(f => takesFile(f.name)), mine = hasFiles(e) && files.length > 0 && (inside(e) || audio(e)) && !document.querySelector('.modal-back');
      show(false);
      if (!mine) return;
      e.preventDefault(); e.stopImmediatePropagation(); window.dispatchEvent(new DragEvent('dragleave'));
      void readAll(files).then(bringFiles);
    };
    window.addEventListener('dragover', drag, true); window.addEventListener('dragleave', leave, true); window.addEventListener('drop', drop, true);
    return () => { window.removeEventListener('dragover', drag, true); window.removeEventListener('dragleave', leave, true); window.removeEventListener('drop', drop, true); };
  }, [root]);
  return over;
}

export function TrkInstruments() {
  const instruments = useTracker(s => s.song.instruments), samples = useTracker(s => s.song.samples);
  const width = useTracker(s => s.sizes.ins ?? WIDE), folded = useInsOff(), left = useTracker(insLeft), raw = useRawSounds(s => s.waits[0]);
  const root = useRef<HTMLElement>(null), over = useDrops(root);
  const [naming, setNaming] = useState<Naming & { kind: Kind } | null>(null), presets = useTrkPresets(s => s.at), closePresets = useCallback(() => useTrkPresets.setState({ at: null }), []);
  useEffect(() => closePresets, [closePresets]);
  const size = (p: Record<string, number>) => setPref('sizes', { ...trk().sizes, ...p });
  // (the button that was pressed is gone then: the keys are given back)
  const fold = (e: React.MouseEvent, off: boolean) => { onePress(e); foldIns(off); backToKeys(); };
  const move = (e: React.MouseEvent) => { onePress(e); size({ insLeft: left ? 0 : 1 }); };
  const nameIns = useCallback<OnName>((n, byKeys = false) => setNaming(n ? { kind: 'instrument', n, byKeys } : null), []), nameSample = useCallback<OnName>((n, byKeys = false) => setNaming(n ? { kind: 'sample', n, byKeys } : null), []);
  const open = (group: PresetsFor['group'], at: DOMRect | undefined, replace = 0) => { const p = useTrkPresets.getState().at; if (p && !replace && p.group === group && !p.replace) closePresets(); else openPresets(group, at?.top, replace); };
  const onReplace = useCallback((n: number) => open('All', root.current?.getBoundingClientRect(), n), []);
  const none = useCallback(() => undefined, []);

  // (F2 renames what was clicked last, when that was in the list: the keys are the patterns' otherwise, and after what
  // moves and folds it)
  useEffect(() => {
    let last = false;
    const down = (e: PointerEvent) => { const t = e.target as Element; last = !!root.current?.contains(t) && !t.closest('.trk-ins-acts, .trk-ins.folded'); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F2' || !last || insOff(trk()) || inField(e) || e.ctrlKey || e.altKey || e.shiftKey || !(e.target as Element | null)?.closest?.('.trk')) return;
      e.preventDefault(); e.stopPropagation();
      const st = trk();
      setNaming(st.shows === 'sample' ? { kind: 'sample', n: st.sample, byKeys: false } : { kind: 'instrument', n: st.ins, byKeys: false });
    };
    window.addEventListener('pointerdown', down, true); window.addEventListener('keydown', key, true);
    return () => { window.removeEventListener('pointerdown', down, true); window.removeEventListener('keydown', key, true); };
  }, []);

  const list = folded
    ? <aside ref={root} className="trk-ins folded" aria-label="Instruments and samples, folded">
      <button className="icon-btn trk-ins-btn" aria-label="Show the instruments and samples" title="Show the instruments and samples" aria-expanded={false} onClick={e => fold(e, false)}><Icon name={left ? 'side-show' : 'insp-hide'} size={15} className={left ? undefined : 'trk-flip'} /></button>
      <span className="trk-ins-side">Instruments and samples</span>
    </aside>
    : <>
      <Splitter dir="v" className="trk-ins-split" label="The width of the instruments" title="Drag: the width of the instruments (double-click: as it was)" onDrag={d => size({ ins: Math.max(WIDE_MIN, Math.min(WIDE_MAX, (trk().sizes.ins ?? WIDE) + (left ? d : -d))) })} onReset={() => size({ ins: WIDE })} />
      <aside ref={root} className={cx('trk-ins', over && 'over')} style={{ width }} aria-label="Instruments and samples">
        <div className="trk-ins-acts">
          <button className="icon-btn trk-ins-btn" aria-label={`Move the instruments and samples to the ${left ? 'right' : 'left'} side`} title={`Move the instruments and samples to the ${left ? 'right' : 'left'} side`} onClick={move}><Icon name={left ? 'to-right' : 'to-left'} size={15} /></button>
          <button className="icon-btn trk-ins-btn" aria-label="Fold the instruments and samples away" title="Fold the instruments and samples away" aria-expanded={true} onClick={e => fold(e, true)}><Icon name={left ? 'side-hide' : 'insp-hide'} size={15} /></button>
        </div>
        <div className="trk-ins-all">
          <List kind="instrument" list={instruments} naming={naming?.kind === 'instrument' ? naming : null} onName={nameIns} onNew={at => open('All', at)} onReplace={onReplace} empty={null} />
          <List kind="sample" list={samples} naming={naming?.kind === 'sample' ? naming : null} onName={nameSample} onNew={at => open('Samples', at)} onReplace={none}
            empty={<p className="trk-ins-none">Drop a sound file here, <button className="trk-link" onClick={() => void pickSounds()}>pick one</button>, or take a <button className="trk-link" onClick={e => open('Samples', e.currentTarget.getBoundingClientRect())}>ready-made drum</button>.</p>} />
        </div>
        {over && <div className="trk-ins-drop" aria-hidden="true"><Icon name="download" size={20} />Drop it here<small>a sound becomes a sample, a .mins an instrument</small></div>}
      </aside>
    </>;
  // (what is open beside the list is the same one when that is folded)
  return <>
    {list}
    {presets && <TrkPresets {...presets} onClose={closePresets} />}
    {raw && <TrkRawSound file={raw} key={raw.name} />}
  </>;
}
