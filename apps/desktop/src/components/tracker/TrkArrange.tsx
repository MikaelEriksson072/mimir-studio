/* The song's arrangement (SidTracker, spec 10.10): its scenes, one under the other, each with a pattern for every
 * channel, drawn small so that it is known at a glance. The scene that is chosen is the one the pattern editor shows;
 * the one that sounds is marked and how far it has come. At the left the way back from the end of the song, with an
 * arrow to drag to the scene it goes round to. A double click plays from a scene, the chevron of a cell (Enter) opens
 * the patterns to choose from; scenes are moved by their number or with Alt and the arrows. */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  PATTERNS_MAX, PATTERN_ROWS_MAX, SCENES_MAX, SCENE_ROWS_MAX, trkAddScene, trkAssignPattern, trkChannels, trkCountUses, trkDeleteScene, trkDoublePattern, trkDuplicateScene, trkMoveScene, trkNewPatternIn, trkResizePattern,
  trkClearRange, trkTransposeCell, trkUniquePattern, type TrkCell, type TrkPattern, type TrkScene, type TrkSong,
} from '@mimir/core';
import { edit, playSong, setPref, trk, useTracker, useTrkNow } from '../../store/tracker';
import { Icon } from '../../lib/icons';
import type { MenuItem } from '../../lib/types';
import { cx } from '../../lib/util';
import { onePress, putAway, trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import { PIC_H, clickScene, cloneInCell, goScene, letFree, notePicture, patternName, patternNo, sayMoved, sayRows, songPlaces, transposePattern, useTrkEdit, type PopAt } from '../../lib/tracker-typing';
import { movesItems } from '../../lib/tracker-moves';
import { rollLonger } from '../../lib/tracker-roll';
import { lengthText, useSongLength } from '../../lib/tracker-length';
import { trkTight, useTrkMcp } from '../../lib/tracker-mcp';
import { arrangeOff, foldArrange, isNarrow } from '../../lib/tracker-perform';
import { Splitter } from '../Splitter';

const WIDTH_MIN = 230, WIDTH_MAX = 420;
/** its width until another one is drawn: seven channels take more, where the window has it */
const widthOf = (): number => (trk().song.sids === 2 && window.innerWidth >= 1400 ? 336 : 276);
/** a scene's height with the space under it (tracker-pattern.css has the same) */
const SCENE_H = 60;
const LENGTHS = [16, 32, 48, 64, 96, 128];

const rectOf = (el: Element): PopAt => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
/** a field that is done with: the keys are again those of what it is in */
export const leave = (el: HTMLElement): void => (el.closest<HTMLElement>('[tabindex]') ?? el).focus({ preventScroll: true });
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);
const full = () => trkUi.toast(`There is no room for another pattern: a song has ${PATTERNS_MAX} at the most.`, 'err');
/** an edit that needs room for one pattern more */
const editMore = (what: string, f: (s: TrkSong) => TrkSong) => { if (trk().song.patterns.length >= PATTERNS_MAX) full(); else edit(what, f); };

// ---- the picture of a pattern ---------------------------------------------------------------------------------------
/** A pattern's notes drawn small. `rows`: how long the scene is (the pattern goes round in it, drawn paler). */
export const NotePicture = memo(function NotePicture({ pattern, rows, samples }: { pattern: TrkPattern; rows?: number; samples?: boolean }) {
  const p = notePicture(pattern.rows, samples), n = rows ?? p.rows, times = Math.min(16, Math.ceil(n / p.rows));
  return (
    <svg className="trk-pic" viewBox={`0 0 ${n} ${PIC_H}`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: times }, (_, i) => <path key={i} d={p.d} transform={i ? `translate(${i * p.rows})` : undefined} opacity={i ? 0.4 : undefined} />)}
    </svg>
  );
});

/** The field a pattern gets another name in, where the button is that says which one is played (Enter or a press elsewhere
 *  gives it the name, Escape does not). It is that pattern's also when another one has come there meanwhile. */
export function NamePattern({ pattern, className }: { pattern: number; className: string }) {
  const [k] = useState(pattern), gone = useRef(false);
  const named = (t: string) => {
    useTrkEdit.setState({ naming: null });
    if (!gone.current) edit('Rename a pattern', s => { const x = s.patterns[k], name = t.trim().slice(0, 40); return !x || x.name === name ? s : { ...s, patterns: s.patterns.map((y, i) => (i === k ? { ...x, name } : y)) }; });
  };
  return <input className={className} defaultValue={trk().song.patterns[k]?.name} autoFocus maxLength={40} aria-label="The pattern's name" onFocus={e => e.currentTarget.select()} onBlur={e => named(e.currentTarget.value)}
    onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') gone.current = true; else if (e.key !== 'Enter') return; leave(e.currentTarget); }} />;
}

// ---- a popup --------------------------------------------------------------------------------------------------------
/** A box that opens from something on screen and closes with Escape or a press beside it (`from`: but not one on what it was
 *  opened with, which closes it by itself). Its keys stay in it. */
export function TrkPop({ at, from, label, className, onClose, onKey, children }: { at: PopAt; from?: React.RefObject<HTMLElement | null>; label: string; className?: string; onClose: () => void; onKey?: (e: React.KeyboardEvent) => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const b = box.current!, was = document.activeElement as HTMLElement | null, h = b.offsetHeight, w = b.offsetWidth;
    const below = at.bottom + 4 + h <= window.innerHeight - 8;
    setPlace({ left: Math.max(8, Math.min(window.innerWidth - w - 8, at.left)), top: below ? Math.max(8, at.bottom + 4) : Math.max(8, Math.min(at.top - 4 - h, window.innerHeight - h - 8)) });
    if (!b.contains(document.activeElement)) b.focus({ preventScroll: true });
    const out = (e: PointerEvent) => { if (b.contains(e.target as Node) || from?.current?.contains(e.target as Node)) return; putAway(e); close.current(); }, off = () => close.current();
    window.addEventListener('pointerdown', out, true); window.addEventListener('blur', off);
    return () => { window.removeEventListener('pointerdown', out, true); window.removeEventListener('blur', off); if (b.contains(document.activeElement) || document.activeElement === document.body) was?.focus({ preventScroll: true }); };
  }, []);
  return createPortal(
    <div ref={box} className={cx('trk-ppop', className)} role="dialog" aria-label={label} tabIndex={-1} style={place ?? { left: at.left, top: at.bottom + 4, opacity: 0 }}
      onPointerUp={e => { e.stopPropagation(); box.current?.focus({ preventScroll: true }); }} onContextMenu={e => e.preventDefault()}
      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); onClose(); } else onKey?.(e); }}>
      {children}
    </div>, document.body);
}

/** The patterns to choose from for a channel of a scene, each drawn; a number typed finds one. */
export function PatternPicker() {
  const p = useTrkEdit(s => s.picker);
  return p ? <Picker key={`${p.scene} ${p.ch}`} {...p} /> : null;
}
function Picker({ scene, ch, at }: { scene: number; ch: number; at: PopAt }) {
  const song = useTracker(s => s.song), cell = song.scenes[scene]?.cells[ch] ?? null, n = trkChannels(song), samples = ch === n - 1;
  const uses = useMemo(() => trkCountUses(song).patterns, [song]);
  const [hot, setHot] = useState(cell?.pattern ?? -1), [typed, setTyped] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const close = () => useTrkEdit.setState({ picker: null });
  const choose = (i: number | null) => { edit(i === null ? 'Take out a pattern' : 'Choose a pattern', s => trkAssignPattern(s, scene, ch, i)); goScene(scene, ch); close(); };
  const fresh = () => { editMore('New pattern', s => trkNewPatternIn(s, scene, ch)); goScene(scene, ch); close(); };
  useEffect(() => { list.current?.querySelector('.hot')?.scrollIntoView({ block: 'nearest' }); }, [hot]);
  // the patterns this channel has in other scenes first in mind: they are marked, the order stays the song's
  const here = useMemo(() => new Set(song.scenes.map(s => s.cells[ch]?.pattern)), [song.scenes, ch]);
  const key = (e: React.KeyboardEvent) => {
    const go = (i: number) => { e.preventDefault(); setTyped(''); setHot(Math.max(0, Math.min(song.patterns.length - 1, i))); };
    if (e.key === 'ArrowDown') go(hot + 2); else if (e.key === 'ArrowUp') go(hot - 2); else if (e.key === 'ArrowRight') go(hot + 1); else if (e.key === 'ArrowLeft') go(hot - 1);
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement && !e.target.classList.contains('trk-pick'))) { e.preventDefault(); if (hot >= 0) choose(hot); } else if (e.key === 'Delete') { e.preventDefault(); choose(null); } else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); fresh(); } else if (/^\d$/.test(e.key)) {
      e.preventDefault();
      let t = typed + e.key;
      if (Number(t) > song.patterns.length) t = e.key;
      setTyped(t); if (Number(t) >= 1 && Number(t) <= song.patterns.length) setHot(Number(t) - 1);
    }
  };
  const by = (d: number) => edit('Transpose a pattern in a scene', s => trkTransposeCell(s, scene, ch, d), `trk-cell-by ${scene} ${ch}`);
  return (
    <TrkPop at={at} label="Choose a pattern" className="trk-picker" onClose={close} onKey={key}>
      <div className="trk-ppop-head">
        <b>{trkChannelName(ch, n)}</b><span>in {song.scenes[scene]?.name || `scene ${scene + 1}`}</span>
        <button className="btn small" onClick={fresh} title="A new empty pattern here, as long as the scene (N)"><Icon name="plus" size={12} />New</button>
        <button className="btn small" disabled={!cell} onClick={() => choose(null)} title="No pattern for this channel in this scene (Delete)">None</button>
      </div>
      <div className="trk-pick-list" ref={list} role="listbox" aria-label="Patterns" style={{ '--c': trkColour(ch, n) } as React.CSSProperties}>
        {song.patterns.map((p, i) => (
          <button key={i} role="option" aria-selected={cell?.pattern === i} className={cx('trk-pick', cell?.pattern === i && 'on', i === hot && 'hot', !here.has(i) && 'other')} onClick={() => choose(i)} onPointerMove={() => { if (hot !== i) setHot(i); }}
            title={`${patternName(p, i)}: ${sayRows(p.rows.length)}, used ${uses[i] === 1 ? 'once' : `${uses[i]} times`}`}>
            <span className="trk-pick-top"><b>{patternNo(i)}</b><i>{patternName(p, i)}</i><small>{p.rows.length}</small></span>
            <NotePicture pattern={p} samples={samples} />
          </button>
        ))}
      </div>
      <div className="trk-ppop-foot">
        <span>Transpose</span>
        <button className="btn tiny" disabled={!cell} onClick={() => by(-12)} title="An octave down, in this scene only">−12</button>
        <button className="btn tiny" disabled={!cell} onClick={() => by(-1)} title="A semitone down, in this scene only" aria-label="A semitone down">−</button>
        <output>{cell?.transpose ? signed(cell.transpose) : 0}</output>
        <button className="btn tiny" disabled={!cell} onClick={() => by(1)} title="A semitone up, in this scene only" aria-label="A semitone up">+</button>
        <button className="btn tiny" disabled={!cell} onClick={() => by(12)} title="An octave up, in this scene only">+12</button>
        <em>{typed ? `${typed}, then Enter` : 'Type a number to find one'}</em>
      </div>
    </TrkPop>
  );
}

/** What can be done with a scene's channel: the menu of a cell, and of a channel's head in the pattern editor. */
export function cellMenu(scene: number, ch: number, at: PopAt): MenuItem[] {
  const { song } = trk(), sc = song.scenes[scene], cell = sc.cells[ch], n = trkChannels(song), samples = ch === n - 1;
  const pick: MenuItem = { label: 'Choose a pattern…', icon: 'grid', run: () => useTrkEdit.setState({ picker: { scene, ch, at } }) };
  const fresh: MenuItem = { label: 'New empty pattern', icon: 'plus', run: () => { editMore('New pattern', s => trkNewPatternIn(s, scene, ch)); goScene(scene, ch); } };
  if (!cell) return [{ header: `${trkChannelName(ch, n)}: no pattern` }, pick, fresh];
  const k = cell.pattern, p = song.patterns[k], used = trkCountUses(song).patterns[k], len = p.rows.length;
  const by = (d: number, label: string): MenuItem => ({ label, run: () => edit('Transpose a pattern in a scene', s => trkTransposeCell(s, scene, ch, d)) });
  const notes = (d: number, label: string): MenuItem => ({ label, run: () => edit('Transpose a pattern', s => transposePattern(s, k, d)) });
  // (in the piano roll it is said when the scene does not play all of it)
  const size = (what: string, f: (s: TrkSong) => TrkSong) => { edit(what, f); if (scene === trk().scene && ch === trk().cursor.ch) rollLonger(); };
  const long = (r: number, label = sayRows(r)): MenuItem => ({ label, checked: len === r, run: () => size('Length of a pattern', s => trkResizePattern(s, k, r)) });
  return [
    { header: `${patternNo(k)} ${patternName(p, k)}` },
    pick, fresh,
    // (used in one place only it is its own already: then a copy is for trying something else)
    used > 1 ? { label: `Make its own copy here (used ${used} times)`, icon: 'split', run: () => editMore('Make a pattern its own', s => trkUniquePattern(s, scene, ch)) }
      : { label: 'Go on with a copy of it', icon: 'copy', run: () => editMore('Copy a pattern', s => cloneInCell(s, scene, ch)) },
    // (the view stays here, though it went along with the song: else it would be the next scene's pattern that gets the name)
    { label: 'Rename the pattern…', icon: 'pencil', run: () => { goScene(scene, ch); letFree(); useTrkEdit.setState({ naming: ch }); } },
    { sep: true },
    { label: `Length: ${sayRows(len)}`, icon: 'rows', children: [
      ...LENGTHS.map(r => long(r)), ...(sc.rows <= PATTERN_ROWS_MAX && !LENGTHS.includes(sc.rows) ? [long(sc.rows, `${sayRows(sc.rows)}, as the scene`)] : []),
      ...(LENGTHS.includes(len) ? [] : [long(len)]), { sep: true },
      ...(len * 2 <= PATTERN_ROWS_MAX ? [{ label: `Double: the same twice, ${len * 2} rows`, run: () => size('Double a pattern', s => trkDoublePattern(s, k)) } as MenuItem] : []),
    ] },
    ...(samples ? [] : [
      { label: `Transpose in this scene: ${cell.transpose ? signed(cell.transpose) : 'none'}`, icon: 'up', children: [by(12, 'An octave up'), by(7, 'A fifth up (+7)'), by(5, 'A fourth up (+5)'), by(1, 'A semitone up'), by(-1, 'A semitone down'), by(-5, 'A fourth down (−5)'), by(-7, 'A fifth down (−7)'), by(-12, 'An octave down'), ...(cell.transpose ? [{ sep: true } as MenuItem, by(-cell.transpose, 'As it is written')] : [])] } as MenuItem,
      { label: 'Transpose it wherever it is used', icon: 'music', children: [notes(12, 'An octave up'), notes(1, 'A semitone up'), notes(-1, 'A semitone down'), notes(-12, 'An octave down')] } as MenuItem,
    ]),
    { sep: true },
    ...movesItems(scene, ch),
    { label: 'Clear the pattern', icon: 'x', run: () => edit('Clear a pattern', s => trkClearRange(s, k, 0, len - 1)) },
    { label: 'No pattern here', icon: 'minus', run: () => edit('Take out a pattern', s => trkAssignPattern(s, scene, ch, null)) },
  ];
}

// ---- what is done to scenes -----------------------------------------------------------------------------------------
const roomForScene = (): boolean => { const ok = trk().song.scenes.length < SCENES_MAX; if (!ok) trkUi.toast(`A song has ${SCENES_MAX} scenes at the most.`, 'err'); return ok; };
const addScene = (after: number) => { if (roomForScene()) { edit('Add a scene', s => trkAddScene(s, after + 1, s.scenes[after].rows)); goScene(after + 1); } };
const duplicateScene = (i: number) => { if (roomForScene()) { edit('Duplicate a scene', s => trkDuplicateScene(s, i)); goScene(i + 1); } };
/** (its patterns stay in the song: Undo is all that is needed to have it back) */
const deleteScene = (i: number) => { if (trk().song.scenes.length < 2) trkUi.toast('A song has at least one scene.', 'info'); else { edit('Delete a scene', s => trkDeleteScene(s, i)); goScene(Math.min(i, trk().song.scenes.length - 1)); } };
const moveScene = (from: number, to: number) => {
  const n = trk().song.scenes.length;
  if (to < 0 || to >= n || to === from) return;
  edit('Move a scene', s => trkMoveScene(s, from, to)); goScene(to);
};
const playFrom = (i: number) => { goScene(i); playSong('scene'); };
const setLoop = (i: number) => edit(i < 0 ? 'The song ends' : 'Where the song goes round to', s => (s.loop === i ? s : { ...s, loop: i }));
const setScene = (what: string, i: number, f: (x: TrkScene) => TrkScene, merge?: string) => edit(what, s => { const x = s.scenes[i], y = x && f(x); return !x || x === y ? s : { ...s, scenes: s.scenes.map((z, k) => (k === i ? y : z)) }; }, merge);
const setRows = (i: number, rows: number) => { const n = Math.max(1, Math.min(SCENE_ROWS_MAX, Math.round(rows))); if (Number.isFinite(n)) setScene('Length of a scene', i, x => (x.rows === n ? x : { ...x, rows: n })); };

function sceneMenu(i: number): MenuItem[] {
  const { song } = trk(), sc = song.scenes[i], last = song.scenes.length - 1;
  return [
    { header: `Scene ${i + 1}: ${sc.name || 'no name'}` },
    { label: 'Play from here', key: 'Double-click', icon: 'play', run: () => playFrom(i) },
    { label: 'Play it round and round', icon: 'loop', run: () => { goScene(i); playSong('loop'); } },
    { sep: true },
    { label: 'New scene after it', key: 'Insert', icon: 'plus', run: () => addScene(i) },
    { label: 'Duplicate', key: 'Ctrl+D', icon: 'copy', run: () => duplicateScene(i) },
    { label: 'Rename…', key: 'F2', icon: 'pencil', run: () => { if (arrangeOff(trk())) foldArrange(false); useTrkEdit.setState({ namingScene: i }); } },
    { label: `Length: ${sayRows(sc.rows)}`, icon: 'rows', children: [...LENGTHS, 192, 256].map(r => ({ label: `${r} rows`, checked: sc.rows === r, run: () => setRows(i, r) })) },
    { label: 'Move up', key: 'Alt+↑', icon: 'up', run: () => moveScene(i, i - 1) },
    { label: 'Move down', key: 'Alt+↓', icon: 'down', run: () => moveScene(i, i + 1) },
    { sep: true },
    song.loop === i ? { label: i === last ? 'The song ends here' : 'The song ends after the last scene', icon: 'loop', run: () => setLoop(-1) } : { label: 'The song goes round to here', icon: 'loop', run: () => setLoop(i) },
    { sep: true },
    { label: 'Delete the scene', key: 'Ctrl+Del', icon: 'trash', run: () => deleteScene(i) },
  ];
}

// ---- the list -------------------------------------------------------------------------------------------------------
const Cell = memo(function Cell({ cell, scene, rows, ch, channels, on }: { cell: TrkCell | null; scene: number; rows: number; ch: number; channels: number; on: boolean }) {
  const p = useTracker(s => (cell ? s.song.patterns[cell.pattern] : undefined)), samples = ch === channels - 1;
  const open = (e: React.MouseEvent) => { e.stopPropagation(); goScene(scene, ch); useTrkEdit.setState({ picker: { scene, ch, at: rectOf((e.currentTarget as HTMLElement).closest('.trk-ar-cell')!) } }); };
  const who = trkChannelName(ch, channels);
  return (
    <div className={cx('trk-ar-cell', on && 'on', !cell && 'none')} style={{ '--c': trkColour(ch, channels) } as React.CSSProperties} data-ch={ch}
      title={cell && p ? `${who}: ${patternNo(cell.pattern)} ${patternName(p, cell.pattern)}, ${sayRows(p.rows.length)}${cell.transpose ? `, ${sayMoved(cell.transpose)}` : ''}. Its number typed or Enter: another one; + and −: transpose` : `${who}: no pattern here`}>
      {cell && p ? <><span className="trk-ar-num">{patternNo(cell.pattern)}{cell.transpose !== 0 && <small>{signed(cell.transpose)}</small>}</span><NotePicture pattern={p} rows={rows} samples={samples} /></> : <span className="trk-ar-num">··</span>}
      <button className="trk-ar-pick" tabIndex={-1} onClick={open} onDoubleClick={e => e.stopPropagation()} aria-label={`Choose the pattern of ${who}`} title="Choose the pattern (Enter)"><Icon name={cell ? 'down' : 'plus'} size={11} /></button>
    </div>
  );
});

const Scene = memo(function Scene({ scene, i, sel, ch, channels, naming, only }: { scene: TrkScene; i: number; sel: boolean; ch: number; channels: number; naming: boolean; only: boolean }) {
  const gone = useRef(false);
  const named = (t: string) => { const no = gone.current; gone.current = false; useTrkEdit.setState({ namingScene: null }); if (!no && t.trim()) setScene('Rename a scene', i, x => (x.name === t.trim() ? x : { ...x, name: t.trim().slice(0, 40) })); };
  return (
    <div className={cx('trk-ar-scene', sel && 'on')} role="option" aria-selected={sel} aria-label={`Scene ${i + 1}, ${scene.name || 'no name'}, ${sayRows(scene.rows)}`} data-scene={i} style={{ top: i * SCENE_H }}>
      <i className="trk-ar-prog" />
      <div className="trk-ar-top">
        <button className="trk-ar-no" tabIndex={-1} title={only ? 'Play from this scene' : 'Click: play from this scene. Drag: move it'} aria-label={`Play from scene ${i + 1}`}><span>{i + 1}</span><Icon name="play" size={10} /></button>
        {naming ? <input className="trk-ar-name" defaultValue={scene.name} autoFocus maxLength={40} aria-label="The scene's name" onFocus={e => e.currentTarget.select()} onBlur={e => named(e.currentTarget.value)} onDoubleClick={e => e.stopPropagation()}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') leave(e.currentTarget); else if (e.key === 'Escape') { gone.current = true; leave(e.currentTarget); } }} />
          : <span className="trk-ar-name"><span title="Double-click: another name (F2)" onDoubleClick={e => { e.stopPropagation(); useTrkEdit.setState({ namingScene: i }); }}>{scene.name || `Scene ${i + 1}`}</span></span>}
        <RowsField rows={scene.rows} set={n => setRows(i, n)} label={`Rows of scene ${i + 1}`} />
      </div>
      <div className="trk-ar-cells">{scene.cells.map((c, k) => <Cell key={k} cell={c} scene={i} rows={scene.rows} ch={k} channels={channels} on={sel && k === ch} />)}</div>
    </div>
  );
});
/** a scene's length, typed or taken from the list of usual ones */
function RowsField({ rows, set, label }: { rows: number; set: (n: number) => void; label: string }) {
  const [text, setText] = useState<string | null>(null), fresh = useRef(false), beat = useTracker(s => s.song.beat);
  const done = () => { if (text !== null && Number(text) >= 1) set(Number(text)); setText(null); };
  return (
    <label className="trk-ar-rows" title="Rows this scene lasts (1-256): type, or the arrows a beat at a time" onDoubleClick={e => e.stopPropagation()}>
      <input inputMode="numeric" aria-label={label} value={text ?? rows} onFocus={e => { setText(String(rows)); fresh.current = true; e.currentTarget.select(); }} onClick={e => { if (fresh.current) e.currentTarget.select(); fresh.current = false; }} onChange={e => setText(e.target.value.replace(/\D/g, '').slice(0, 3))} onBlur={done}
        onKeyDown={e => {
          e.stopPropagation();
          const by = e.key === 'ArrowUp' ? beat : e.key === 'ArrowDown' ? -beat : 0;
          if (by) { e.preventDefault(); const n = Math.max(beat, Math.min(SCENE_ROWS_MAX, (Number(text) || rows) + by)); setText(String(n)); set(n); } else if (e.key === 'Enter') leave(e.currentTarget); else if (e.key === 'Escape') { setText(null); const el = e.currentTarget; requestAnimationFrame(() => leave(el)); }
        }} />
    </label>
  );
}

const resized = (f: () => void) => { const end = useTrkMcp.subscribe(f); window.addEventListener('resize', f); return () => { end(); window.removeEventListener('resize', f); }; };
export function TrkArrange() {
  useTrkMcp(() => trkTight('arrange', trk()));
  const narrow = useSyncExternalStore(resized, isNarrow), folded = useTracker(s => arrangeOff(s, narrow)), own = useTracker(s => s.sizes.arrange), sids = useTracker(s => s.song.sids), width = useMemo(() => own ?? widthOf(), [own, sids]);
  const size = (d: number) => { const { sizes } = trk(); setPref('sizes', { ...sizes, arrange: Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, (sizes.arrange ?? widthOf()) + d)) }); };
  if (folded) return <Folded />;
  return <><Arrangement width={width} /><Splitter dir="v" className="trk-ar-split" label="The width of the arrangement" title="Drag: the width of the arrangement (double-click: as it was)" onDrag={size} onReset={() => { const { arrange: _, ...rest } = trk().sizes; setPref('sizes', rest); }} /></>;
}

function Arrangement({ width }: { width: number }) {
  const scenes = useTracker(s => s.song.scenes), loop = useTracker(s => s.song.loop), sel = useTracker(s => s.scene), ch = useTracker(s => s.cursor.ch), channels = useTracker(s => trkChannels(s.song)), sids = useTracker(s => s.song.sids);
  const time = lengthText(useSongLength()), naming = useTrkEdit(s => s.namingScene);
  const list = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), typed = useRef({ text: '', at: 0, cell: '' });
  /** a scene, or the arrow of the song's way round, that is dragged: where it would land */
  const [drag, setDrag] = useState<{ what: 'scene' | 'loop'; from: number; to: number; y: number } | null>(null);
  usePlaying(list, inner);
  useEffect(() => {
    const l = list.current;
    if (!l) return;
    const y = sel * SCENE_H;
    if (y < l.scrollTop) l.scrollTop = y - 4; else if (y + SCENE_H > l.scrollTop + l.clientHeight) l.scrollTop = y + SCENE_H - l.clientHeight + 4;
  }, [sel]);

  const down = (e: React.PointerEvent) => {
    const t = e.target as HTMLElement, row = t.closest<HTMLElement>('[data-scene]'), handle = t.closest('.trk-ar-loop-grip');
    if (e.button !== 0 || t.closest('input')) return;
    // (the name of a pattern that is typed is given while that pattern is the one that is shown)
    list.current?.focus({ preventScroll: true });
    const top = () => inner.current!.getBoundingClientRect().top, n = trk().song.scenes.length;
    if (row) clickScene(Number(row.dataset.scene), row.classList.contains('playing'), t.closest<HTMLElement>('[data-ch]')?.dataset.ch ? Number(t.closest<HTMLElement>('[data-ch]')!.dataset.ch) : undefined);
    const no = !!t.closest('.trk-ar-no'), from = row ? Number(row.dataset.scene) : 0;
    if (!handle && !row || t.closest('.trk-ar-pick')) return;
    const y0 = e.clientY;
    let on = false, to = from;
    const mv = (ev: PointerEvent) => {
      const y = ev.clientY - top();
      if (!on && Math.abs(ev.clientY - y0) < 5) return;
      on = true;
      document.body.classList.add('dragging');
      const l = list.current!, r = l.getBoundingClientRect();
      if (ev.clientY < r.top + 14) l.scrollTop -= 10; else if (ev.clientY > r.bottom - 14) l.scrollTop += 10;
      if (handle) { const k = Math.floor(y / SCENE_H); to = k >= n ? -1 : Math.max(0, k); setDrag({ what: 'loop', from: 0, to, y }); } else {
        // (`to`: the place it has once it is taken out from where it was)
        const gap = Math.max(0, Math.min(n, Math.round(y / SCENE_H)));
        to = gap > from ? gap - 1 : gap;
        setDrag({ what: 'scene', from, to: gap, y });
      }
    };
    const up = (ev: Event) => {
      window.removeEventListener('pointermove', mv, true); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true);
      document.body.classList.remove('dragging'); setDrag(null);
      if (ev.type === 'pointercancel') return;
      if (on) { if (handle) setLoop(to); else moveScene(from, to); } else if (no) playFrom(from);
    };
    window.addEventListener('pointermove', mv, true); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up, true);
  };
  const menu = (e: React.MouseEvent) => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-scene]'), cell = (e.target as HTMLElement).closest<HTMLElement>('[data-ch]');
    if (!row) return;
    e.preventDefault();
    const i = Number(row.dataset.scene);
    goScene(i, cell ? Number(cell.dataset.ch) : undefined);
    trkUi.menu(e.clientX, e.clientY, cell ? [...cellMenu(i, Number(cell.dataset.ch), rectOf(cell)), { sep: true }, { label: 'The scene', icon: 'rows', children: sceneMenu(i).slice(1) }] : sceneMenu(i));
  };
  const cellAt = () => list.current?.querySelector(`[data-scene="${trk().scene}"] [data-ch="${trk().cursor.ch}"]`);
  const key = (e: React.KeyboardEvent) => {
    const st = trk(), i = st.scene, n = st.song.scenes.length, ctrl = e.ctrlKey || e.metaKey, last = trkChannels(st.song) - 1;
    const act = (): boolean => {
      if (e.altKey) { if (e.key === 'ArrowUp') moveScene(i, i - 1); else if (e.key === 'ArrowDown') moveScene(i, i + 1); else return false; return true; }
      if (ctrl) { if (e.key.toLowerCase() === 'd') duplicateScene(i); else if (e.key === 'Delete') deleteScene(i); else return false; return true; }
      switch (e.key) {
        case 'ArrowUp': goScene(i - 1); return true;
        case 'ArrowDown': goScene(i + 1); return true;
        case 'ArrowLeft': goScene(i, Math.max(0, st.cursor.ch - 1)); return true;
        case 'ArrowRight': goScene(i, Math.min(last, st.cursor.ch + 1)); return true;
        case 'Home': goScene(0); return true;
        case 'End': goScene(n - 1); return true;
        case 'PageUp': goScene(i - 5); return true;
        case 'PageDown': goScene(i + 5); return true;
        case 'Enter': { if (e.shiftKey) { playFrom(i); return true; } const c = cellAt(); if (c) useTrkEdit.setState({ picker: { scene: i, ch: st.cursor.ch, at: rectOf(c) } }); return true; }
        case 'F2': useTrkEdit.setState({ namingScene: i }); return true;
        case 'Insert': addScene(i); return true;
        case 'Delete': edit('Take out a pattern', s => trkAssignPattern(s, i, st.cursor.ch, null)); return true;
        case '+': case '-': if (st.cursor.ch < last) edit('Transpose a pattern in a scene', s => trkTransposeCell(s, i, st.cursor.ch, e.key === '+' ? 1 : -1), `trk-cell-by ${i} ${st.cursor.ch}`); return true;
      }
      if (!/^\d$/.test(e.key)) return false;
      // (digits that follow close on each other in the same place are one number)
      const t = typed.current, now = performance.now(), cell = `${i} ${st.cursor.ch}`;
      t.text = now - t.at < 900 && t.cell === cell ? t.text + e.key : e.key; t.at = now; t.cell = cell;
      if (Number(t.text) > st.song.patterns.length) t.text = e.key;
      const p = Number(t.text) - 1;
      if (p >= 0 && p < st.song.patterns.length) edit('Choose a pattern', s => trkAssignPattern(s, i, st.cursor.ch, p), `trk-cell-typed ${cell}`);
      return true;
    };
    if (act()) { e.preventDefault(); e.stopPropagation(); }
  };
  const target = drag?.what === 'loop' ? drag.to : loop, end = scenes.length * SCENE_H;
  return (
    <section className={cx('trk-ar', drag?.what === 'scene' && 'moving')} style={{ width }} aria-label="Arrangement">
      <header className="trk-ar-head">
        <b>Scenes</b><span title="How long the song is, once through">{time}</span>
        <button className="icon-btn" onClick={() => addScene(trk().scene)} title="A new scene after this one (Insert)" aria-label="New scene"><Icon name="plus" size={15} /></button>
        <button className="icon-btn" onClick={() => duplicateScene(trk().scene)} title="This scene once more, after it (Ctrl+D)" aria-label="Duplicate the scene"><Icon name="copy" size={15} /></button>
        <button className="icon-btn" disabled={scenes.length < 2} onClick={() => deleteScene(trk().scene)} title="Delete this scene; its patterns stay in the song (Ctrl+Delete)" aria-label="Delete the scene"><Icon name="trash" size={15} /></button>
        <button className="icon-btn" onClick={e => { onePress(e); foldArrange(true); }} title="Fold the arrangement away: only the scenes' numbers stay" aria-label="Fold the arrangement"><Icon name="side-hide" size={15} /></button>
      </header>
      <div className={cx('trk-ar-cols', sids === 2 && 'two')} aria-hidden="true">{Array.from({ length: channels }, (_, k) => <span key={k} className={cx(k === ch && 'on')} style={{ '--c': trkColour(k, channels) } as React.CSSProperties}>{k === channels - 1 ? 'S' : k + 1}</span>)}</div>
      <div className="trk-ar-list" ref={list} tabIndex={0} role="listbox" aria-label="Scenes: the arrows choose, Enter a pattern, Shift+Enter plays" onKeyDown={key} onPointerDown={down} onContextMenu={menu}
        onPointerUp={e => { if (!(e.target as HTMLElement).closest('input')) { e.stopPropagation(); list.current?.focus({ preventScroll: true }); } }}
        onDoubleClick={e => { const r = (e.target as HTMLElement).closest<HTMLElement>('[data-scene]'); if (r && !(e.target as HTMLElement).closest('button')) playFrom(Number(r.dataset.scene)); }}>
        <div className="trk-ar-in" ref={inner} style={{ height: end + 34 }}>
          {target >= 0 && <i className="trk-ar-loop" style={{ top: target * SCENE_H + 14, height: end - target * SCENE_H + 2 }} />}
          <button className={cx('trk-ar-loop-grip', target < 0 && 'end')} tabIndex={-1} style={{ top: (target < 0 ? end + 8 : target * SCENE_H + 6) }} aria-label="Where the song goes round to"
            title="Drag: the scene the song goes round to after the last one (under the last scene: the song ends)"><Icon name={target < 0 ? 'minus' : 'right'} size={12} /></button>
          {scenes.map((s, i) => <Scene key={i} scene={s} i={i} sel={i === sel} ch={i === sel ? ch : -1} channels={channels} naming={naming === i} only={scenes.length < 2} />)}
          {drag?.what === 'scene' && <i className="trk-ar-drop" style={{ top: drag.to * SCENE_H - 4 }} />}
          <button className="trk-ar-end" tabIndex={-1} style={{ top: end + 4 }} title="Click: the song goes round, or ends. The arrow at the left is dragged to the scene it goes round to" onClick={() => setLoop(loop < 0 ? 0 : -1)}>
            {target < 0 ? 'The song ends here' : <>Then round to <b>{target + 1}</b> {scenes[target]?.name}</>}
          </button>
        </div>
      </div>
    </section>
  );
}

/** The scene that sounds and how far it has come, drawn without React. */
function usePlaying(list: React.RefObject<HTMLElement | null>, within: React.RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let was = '';
    const place = songPlaces(), draw = () => {
      const n = useTrkNow.getState(), { song } = trk(), last = place(n, song);
      const scene = n.mode === 'live' ? n.liveScene : last?.scene ?? -1, at = last ? (last.row + 1) / song.scenes[last.scene].rows : 0, key = `${scene} ${last?.row}`;
      if (key === was) return;
      was = key;
      for (const el of within.current?.querySelectorAll<HTMLElement>('[data-scene]') ?? []) {
        const on = Number(el.dataset.scene) === scene;
        el.classList.toggle('playing', on);
        const bar = el.querySelector<HTMLElement>('.trk-ar-prog');
        if (bar) bar.style.setProperty('--at', String(on ? at : 0));
      }
    };
    draw();
    // (scenes that were moved or drawn anew have their marks put back)
    const a = useTrkNow.subscribe(draw), b = useTracker.subscribe((s, p) => { if (s.song.scenes !== p.song.scenes || s.scene !== p.scene) { was = ''; requestAnimationFrame(draw); } });
    return () => { a(); b(); };
  }, [list, within]);
}

/** The arrangement folded: the scenes' numbers alone. */
function Folded() {
  const scenes = useTracker(s => s.song.scenes), sel = useTracker(s => s.scene), box = useRef<HTMLDivElement>(null);
  usePlaying(box, box);
  useEffect(() => { box.current?.querySelector(`[data-scene="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  return (
    <section className="trk-ar folded" aria-label="Arrangement, folded">
      <button className="icon-btn" onClick={() => foldArrange(false)} title="Show the arrangement" aria-label="Show the arrangement"><Icon name="side-show" size={15} /></button>
      <div className="trk-ar-nums" ref={box}>
        {scenes.map((s, i) => <button key={i} data-scene={i} className={cx(i === sel && 'on')} aria-pressed={i === sel} onClick={e => clickScene(i, e.currentTarget.classList.contains('playing'))} onDoubleClick={() => playFrom(i)} onContextMenu={e => { e.preventDefault(); goScene(i); trkUi.menu(e.clientX, e.clientY, sceneMenu(i)); }} title={`${s.name || `Scene ${i + 1}`}, ${sayRows(s.rows)} (double-click plays from it)`}>{i + 1}<i className="trk-ar-prog" /></button>)}
      </div>
    </section>
  );
}
