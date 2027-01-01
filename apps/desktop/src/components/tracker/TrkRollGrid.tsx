/* What is drawn of the piano roll (SidTracker, spec 10.10): the scene from left to right, the keys from the top down, the
 * notes of the voice that is picked in its colour and the other voices' shaded behind them; over it the bars and a strip
 * with the whole scene, under it the effects, the movements of the wheels and knobs, and the channels that have no pitch
 * here. On the samples' channel each sample has a line.
 *
 * What the mouse does is lib/tracker-roll.ts: it is told rows and lines. Where the song is, the strip's frame and the note
 * that sounds are drawn past React. */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CMD, NOTE_MAX, trkBlocks, trkChannels, trkNoteAt, trkSpanIn, trkVoices, type TrkHeard, type TrkMoveKind, type TrkSong } from '@mimir/core';
import { trk, playSong, useTracker, useTrkNow } from '../../store/tracker';
import { openPresets, pickSounds, tryOver } from '../../lib/tracker-bring';
import { clearOf, inRegister } from '../../lib/tracker-fx';
import { MOVE_LANE, moveLanes, movesAsked, movesDown, movesItems, movesOver } from '../../lib/tracker-moves';
import { isBlack } from '../../lib/tracker-notes';
import { barsHeld, barsTo, noRange, sayRange, type BarsHeld } from '../../lib/tracker-range';
import { goLine, hear, heardIn, howIn, onLine, rollCopy, rollCut, rollDouble, rollDown, rollErase, rollFree, rollGrid, rollHere, rollMarkAll, rollMenu, rollMove, rollOver, rollPage, rollPaste, rollSize, rollUp, useRoll, type RollMods, type RollPoint, type RollState } from '../../lib/tracker-roll';
import { fxDouble, fxDown, fxOver, fxShown, laneAt, laneDouble, laneDown, laneMenu, laneOver, newFx, showFx, type FxPlace } from '../../lib/tracker-roll-fx';
import { fitLines, hideBit, inSight, LINE_SAMPLE, lineBefore, lineOf, NOTE_LEAST, noteAt, NOTHING, pageFor, sayLength, sayNote, seenRows, wheelAway, zooms, type RollFit } from '../../lib/tracker-roll-view';
import { cellMenu } from '../../lib/tracker-scenes';
import { alongSong, following, isCopied, letFree, pickVoice, sayRows, useAway, useTrkEdit } from '../../lib/tracker-typing';
import { putsAway, trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { useFirst } from './TrkFirst';
import { FX_LANE, FxTip, Knobs, Lane, Ways } from './TrkRollFx';
import { MoveLane, MoveName } from './TrkRollMoves';

/** px: the keys at the left, or the samples' names, the bars over the notes, and the line of a channel under them (tracker-roll.css) */
const KEYS = 46, NAMES = 92, RULER = 20, LANE = 16;
/** px: what the notes keep over many lanes of movements, and the lowest those get for it */
const NOTES = 110, LOWEST = 14;
const css = (v: Record<string, string | number>) => v as React.CSSProperties;
const mods = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }): RollMods => ({ shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, alt: e.altKey });

/** the notes as they were, where the new ones are the same: they are not drawn again then */
function useSame(all: TrkHeard[][]): TrkHeard[][] {
  const had = useRef(all), way = (n: TrkHeard) => (n.bends.length || n.swings.length ? JSON.stringify([n.f, n.bends, n.swings]) : ''), alike = (a: TrkHeard, b: TrkHeard) => a.at === b.at && a.to === b.to && a.note === b.note && a.ins === b.ins && a.row === b.row && a.round === b.round && a.from === b.from && a.on === b.on && a.tied === b.tied && way(a) === way(b);
  const now = all.map((l, i) => { const w = had.current[i]; return w && w.length === l.length && l.every((n, k) => alike(n, w[k])) ? w : l; });
  if (now.length !== had.current.length || now.some((l, i) => l !== had.current[i])) had.current = now;
  return had.current;
}
/** the voices whose notes are drawn behind: not one that plays the very pattern in hand, as it is */
function behind(song: TrkSong, scene: number, ch: number, hide: number): number[] {
  const { cells } = song.scenes[scene], own = cells[ch], voices = trkVoices(song);
  return ch === voices ? [] : Array.from({ length: voices }, (_, k) => k).filter(k => k !== ch && !(hide & (1 << k)) && !(own && cells[k]?.pattern === own.pattern && cells[k]?.transpose === own.transpose));
}

export function RollGrid() {
  const song = useTracker(s => s.song), scene = useTracker(s => s.scene), ch = useTracker(s => s.cursor.ch), hide = useTracker(s => s.sizes.rollHide ?? 0), bars = useTracker(s => s.sizes.rollBars ?? 0);
  const shown = useRoll(s => s.shown), opened = useRoll(s => s.opened), drawn = useRoll(s => s.tool === 'draw' || s.tool === 'paint'), first = useFirst(), fx = useTracker(fxShown);
  const { bar, beat } = song, { rows, cells } = song.scenes[scene], voices = trkVoices(song), samples = ch === voices, cell = cells[ch], pattern = cell ? song.patterns[cell.pattern].rows : null;
  const all = useSame(heardIn(song, scene)), others = useMemo(() => behind(song, scene, ch, hide), [song, scene, ch, hide]);
  /** the channels that are seen as strokes at the foot: the samples under a voice, the voices under the samples */
  const under = useMemo(() => all.map((_, k) => k).filter(k => (k === voices) !== samples && !(hide & hideBit(k, voices)) && all[k].length > 0), [all, voices, samples, hide]);
  const scroller = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null), frame = useRef<HTMLElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  /** the lanes of what the wheels and knobs did, shown with the effects */
  const drag = useRoll(s => (s.held ? s.moves?.kind ?? null : null)), turned = fx && cell ? moveLanes({ ...rollHere(), song, pattern: cell.pattern }, drag) : [];
  /** px: the lanes at the foot, that of the effects and those of the movements over those of the channels without a pitch here.
   *  Those of the movements are lower where there is little room: the notes keep some of it */
  const lanes = under.length * LANE + (fx ? FX_LANE : 0), low = turned.length ? Math.max(LOWEST, Math.min(MOVE_LANE, Math.floor((box.h - RULER - NOTES - lanes) / turned.length))) : MOVE_LANE, foot = lanes + turned.length * low;
  const keys = samples ? NAMES : KEYS, wide = Math.max(60, box.w - keys), seen = seenRows(rows, bar, wide, bars), px = wide / seen, high = Math.max(40, box.h - RULER - foot), lines = samples ? Math.max(1, song.samples.length) : NOTE_MAX;
  /** the keys that are seen were gone to by hand; and what was chosen last, for which voice and song and in what room */
  const byHand = useRef(false), had = useRef<{ of: string; fit: RollFit } | null>(null);
  // (what is seen of the keys is chosen as something else is shown, or in another room for it, and never while it is drawn on:
  // the lanes at the foot come and go without that)
  const fit = useMemo(() => {
    const st = trk(), a = heardIn(st.song, st.scene), notes = (k: number) => a[k].map(n => n.note), rest = behind(st.song, st.scene, ch, st.sizes.rollHide ?? 0).flatMap(notes);
    const of = `${ch} ${opened} ${box.h}`, was = had.current?.of === of ? had.current.fit : null;
    // (the song has gone on to another scene: the keys that were gone to by hand are still seen, if there is something there)
    if (was && byHand.current && following() && (samples || inSight([...notes(ch), ...rest], scroller.current!.scrollTop / was.h, high / was.h))) return was;
    byHand.current = false;
    // (where a voice's slides come to is seen too, unless that is far away)
    const slides = samples || !fxShown(st) ? [] : a[ch].flatMap(n => n.bends.map(b => Math.round(trkNoteAt(inRegister(b.way[b.way.length - 1][1]), st.song.clock))).filter(x => Math.abs(x - n.note) <= 12));
    // (a voice with no notes has room for some, whatever little the others have)
    had.current = { of, fit: samples ? { h: LINE_SAMPLE, top: 0 } : fitLines([...notes(ch), ...slides], a[ch].length ? rest : [...rest, ...NOTHING], high) };
    return had.current.fit;
  }, [scene, ch, shown, box.h, samples]);
  const { h } = fit;
  /** the notes out of sight, over it and under it, by voice */
  const [away, setAway] = useState<{ ch: number; up: number; down: number }[]>([]);
  const view = useRef({ px, h, seen, rows, high, lines, keys });
  view.current = { px, h, seen, rows, high, lines, keys };
  /** the row at the left edge */
  const left = useRef(0);

  // (in more or less room the browser scrolls by itself, before the rows are as wide as they will be there: that is no place
  // to be kept)
  const rowSeen = () => { const s = scroller.current!; if (s.clientWidth === box.w) left.current = s.scrollLeft / px; };
  const look = () => {
    const s = scroller.current, f = frame.current;
    if (!s || !f) return;
    f.style.left = `${s.scrollLeft / px / rows * 100}%`; f.style.width = `${Math.min(1, seen / rows) * 100}%`;
    const top = s.scrollTop / h, end = top + high / h;
    const now = samples ? [] : [ch, ...others].map(k => ({ ch: k, up: all[k].filter(n => lineOf(n.note) >= 0 && lineOf(n.note) + 0.6 < top).length, down: all[k].filter(n => lineOf(n.note) + 0.4 > end).length })).filter(x => x.up || x.down).sort((a, b) => a.ch - b.ch);
    setAway(was => (JSON.stringify(was) === JSON.stringify(now) ? was : now));
  };
  useLayoutEffect(() => {
    const s = scroller.current!, size = () => setBox(b => (b.w === s.clientWidth && b.h === s.clientHeight ? b : { w: s.clientWidth, h: s.clientHeight }));
    size();
    const o = new ResizeObserver(size); o.observe(s);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => { scroller.current!.scrollTop = Math.round(fit.top * fit.h); }, [fit]);
  // (closer or further away, the place that was pointed at stays where it is; in more or less room what is first in it does)
  const keep = useRef<{ row: number; x: number } | null>(null);
  useLayoutEffect(() => { const k = keep.current ?? { row: left.current, x: 0 }; keep.current = null; scroller.current!.scrollLeft = k.row * px - k.x; left.current = scroller.current!.scrollLeft / px; }, [px]);
  // (another scene is seen from where the line is in it; the song that is gone along with says itself where it is)
  const ready = box.w > 0;
  useLayoutEffect(() => { if (!ready) return; left.current = following() ? 0 : pageFor(trk().cursor.row, 0, seen, rows, bar); scroller.current!.scrollLeft = left.current * px; }, [scene, opened, ready]);
  useLayoutEffect(look);
  // (the way back to the song stands over the lanes at the foot, which is outside of this: tracker-roll.css)
  useLayoutEffect(() => { scroller.current!.closest<HTMLElement>('.trk-roll')!.style.setProperty('--under', `${foot}px`); }, [foot]);
  useLayoutEffect(() => useRoll.setState({ whole: seen >= rows, near: seen <= Math.min(bar, rows) }), [seen, rows, bar]);

  /** a step closer (1) or further away (-1), about a place of the window or the middle */
  const zoom = (by: number, at?: number) => {
    const s = scroller.current!, v = view.current, list = zooms(v.rows, trk().song.bar), i = list.indexOf(v.seen) - by, x = at === undefined ? (s.clientWidth - v.keys) / 2 : at - s.getBoundingClientRect().left - v.keys;
    if (i < 0 || i >= list.length) return;
    letFree();
    keep.current = { row: (s.scrollLeft + x) / v.px, x };
    rollSize('rollBars', i === list.length - 1 ? 1000 : list[i] / trk().song.bar);
  };
  useZoomWheel(scroller, zoom);
  zoomers.by = zoom;
  usePage(scroller, view, byHand);
  useSong(scroller, grid, view);
  const { press, lane, moves, again } = usePress(scroller, grid, view);
  useHand(grid);

  // (up and down the view goes on along with the song: that is where it is among the keys. Sideways it is let go of)
  const slipped = useRef(wheelAway()), wheel = (e: React.WheelEvent) => {
    if (e.ctrlKey) return;
    if (e.deltaY && !e.shiftKey) byHand.current = true;
    if (slipped.current(e.nativeEvent) && seen < rows) letFree();
  };

  const n = trkChannels(song), rest = pattern ? pattern.length : rows;
  return (
    <>
      <Strip all={all} ch={ch} rows={rows} others={others} frame={frame} scroller={scroller} view={view} />
      <div className={cx('trk-rv', samples && 'samples')} style={css({ '--c': trkColour(ch, n) })}>
        {/* (Tab stops here as long as there is something to scroll: the keys are the tab's then, or they would be lost with a scene that has room) */}
        <div className="trk-rv-scroll" ref={scroller} onFocus={e => { if (e.target === e.currentTarget) e.currentTarget.closest<HTMLElement>('.trk')?.focus({ preventScroll: true }); }} onScroll={() => { rowSeen(); look(); again(); }} onWheel={wheel} onPointerDown={e => { if (e.target === scroller.current) byHand.current = true; }}>
          <div className="trk-rv-in" style={css({ '--h': `${h}px`, '--px': `${px}px`, width: keys + rows * px, gridTemplateRows: `${RULER}px ${Math.max(lines * h, samples ? high : 0)}px` })}>
            <Corner />
            <Ruler rows={rows} bar={bar} beat={beat} px={px} again={rest < rows ? rest : 0} />
            <Keys h={h} samples={samples ? song.samples : null} />
            <div className="trk-rv-grid" ref={grid} role="listbox" aria-multiselectable="true" aria-label={`Notes of ${trkChannelName(ch, n)}, scene ${scene + 1}`} style={{ backgroundSize: `100% ${(samples ? song.samples.length : 12) * h}px` }} {...press}>
              <Uprights rows={rows} bar={bar} beat={beat} px={px} /><Range px={px} />
              {others.map(k => <Shades key={k} list={all[k]} colour={trkColour(k, n)} px={px} h={h} />)}
              <Own list={all[ch]} px={px} h={h} fx={fx} />
              {fx && !samples && <><Ways list={all[ch]} px={px} h={h} rows={rows} lines={lines} how={howIn(song, scene, ch)} /><Knobs px={px} h={h} rows={rows} lines={lines} /></>}
              <Ahead px={px} h={h} /><Outline list={all[ch]} px={px} h={h} /><FrameBox px={px} h={h} />
              <Line px={px} /><i className="trk-rv-now" />{fx && <FxTip px={px} h={h} />}
            </div>
            {foot > 0 && <div className="trk-rv-under" style={css({ height: `${foot}px`, '--mv': `${low}px` })}>
              <div className="trk-rv-unames">{fx && <span className="trk-fx-name" title={`The effects of ${trkChannelName(ch, n)}, each on its row`}>Effects</span>}{turned.map(k => <MoveName key={k} kind={k} />)}{under.map(k => <button key={k} style={css({ '--c': trkColour(k, n) })} title={`${trkChannelName(k, n)}: click to go to it`} onClick={() => pickVoice(k)}>{k === voices ? 'S' : k + 1}</button>)}</div>
              <div className="trk-rv-ulanes">{fx && <Lane px={px} rows={rows} beat={beat} scroller={scroller} press={lane} />}{turned.map(k => <MoveLane key={k} kind={k} px={px} high={low} rows={rows} beat={beat} press={moves(k)} />)}{under.map(k => <Strokes key={k} list={all[k]} colour={trkColour(k, n)} px={px} />)}</div>
            </div>}
          </div>
        </div>
        <Chips away={away} n={n} foot={foot} go={(k, up) => {
          const s = scroller.current!, at = all[k].map(x => lineOf(x.note)).filter(l => l >= 0 && (up ? l + 0.6 < s.scrollTop / h : l + 0.4 > (s.scrollTop + high) / h));
          // (at once while the song is gone along with: as it turns the page, a slow way there would end halfway)
          byHand.current = true; s.scrollTo({ top: up ? (Math.min(...at) - 1) * h : (Math.max(...at) + 2) * h - high, behavior: following() ? 'auto' : 'smooth' });
        }} />
        {samples && !song.samples.length ? <NoSamples /> : !all[ch].length && !first && drawn && <p className="trk-rv-hint" style={samples ? { top: RULER + Math.min(lines * h + 30, high - 30) } : undefined}>{samples ? 'Click on the line of a sample: it starts there' : 'Click to put a note. Drag sideways to make it longer'}</p>}
      </div>
    </>
  );
}
/** the grid's two buttons for closer and further away are in the row of tools */
export const zoomers: { by: (by: number) => void } = { by: () => undefined };

// ---- what stands still ----------------------------------------------------------------------------------------------
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
/** the rows of the scene that go round (null: all of them) */
const useRange = () => { const own = useTracker(s => s.ranges[s.scene]), rows = useTracker(s => s.song.scenes[s.scene].rows); return useMemo(() => trkSpanIn(own, rows), [own, rows]); };
/** The bars' numbers and the beats. The left button puts the line there, and the start of the rows that go round; the right
 *  one their end. Both go along with the pointer. */
const Ruler = memo(function Ruler({ rows, bar, beat, px, again }: { rows: number; bar: number; beat: number; px: number; again: number }) {
  /** what is held, and where it was pressed until it is drawn along from there */
  const held = useRef<BarsHeld & { id: number; x: number | null } | null>(null), part = useRange();
  const at = (e: React.PointerEvent, number: boolean) => barsTo(held.current!, Math.max(0, e.clientX - e.currentTarget.getBoundingClientRect().left), px, number, e.altKey);
  const point = (bars: boolean) => { if (useRoll.getState().bars !== bars) useRoll.setState({ bars }); };
  useEffect(() => () => point(false), []);
  return (
    <div className="trk-rv-ruler" title="Click: play and write from here. Right button: to here. Double-click: play it round and round"
      onPointerEnter={() => point(true)} onPointerLeave={() => point(false)} onContextMenu={e => e.preventDefault()}
      onPointerDown={e => {
        // (what is open is put away, and nothing else is done by that)
        if ((e.button !== 0 && e.button !== 2) || held.current || putsAway(e)) return;
        e.currentTarget.setPointerCapture(e.pointerId); held.current = { ...barsHeld(e.button === 2), id: e.pointerId, x: e.clientX }; at(e, true);
      }}
      onPointerMove={e => { const h = held.current; if (h?.id !== e.pointerId || (h.x !== null && Math.abs(e.clientX - h.x) < 4)) return; h.x = null; at(e, false); }}
      onPointerUp={e => { if (e.button === 2 && !e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY))) noMenu(); }}
      onLostPointerCapture={() => { held.current = null; }} onDoubleClick={() => playSong('range')}>
      {part && <u style={{ left: part.from * px, width: (part.to - part.from) * px }} />}
      {range(Math.ceil(rows / beat)).map(i => i * beat).filter(r => r % bar).map(r => <i key={r} style={{ left: r * px }} />)}
      {range(Math.ceil(rows / bar)).map(i => <span key={i} style={{ left: i * bar * px }}>{i + 1}</span>)}
      <Mark px={px} />
      {again > 0 && <b style={{ left: again * px }} title={`The pattern has ${sayRows(again)} and goes round until the scene is over: what is drawn in one round is heard in all`}><Icon name="loop" size={10} /></b>}
    </div>
  );
});
/** beside the bars: the way back to all of the scene */
function Corner() {
  const part = useRange(), song = useTracker(s => s.song), rows = useTracker(s => s.song.scenes[s.scene].rows), text = part && sayRange(part, rows, song);
  return <div className="trk-rv-corner">{text && <button aria-label="Play all of the scene again" title={`Space plays ${text} round and round. Click: all of the scene again`} onClick={noRange}><Icon name="loop" size={11} /><Icon name="x" size={10} /></button>}</div>;
}
/** the rows that do not go round are darker, and where those that do begin and end is a line */
function Range({ px }: { px: number }) {
  const part = useRange();
  return part && <>{part.from > 0 && <i className="trk-rv-dim" style={{ left: 0, width: part.from * px }} />}<i className="trk-rv-dim end" style={{ left: part.to * px, right: 0 }} /></>;
}
/** where the line is, as a mark on the bars */
function Mark({ px }: { px: number }) {
  const row = useTracker(s => s.cursor.row), on = useTracker(s => s.record);
  return <em style={{ left: row * px, opacity: on ? undefined : 0.5 }} />;
}
const Uprights = memo(function Uprights({ rows, bar, beat, px }: { rows: number; bar: number; beat: number; px: number }) {
  return <>{range(rows).filter(r => r && (r % beat === 0 || r % bar === 0 || px > 9)).map(r => <i key={r} className={cx('trk-rv-l', r % bar === 0 ? 'of-bar' : r % beat === 0 && 'of-beat')} style={{ left: r * px }} />)}</>;
});
/** The keys, or the samples: pressed they are heard for as long as they are held, and one after the other as the pointer
 *  is drawn over them. */
const Keys = memo(function Keys({ h, samples }: { h: number; samples: readonly { name: string }[] | null }) {
  const held = useRef(-1);
  const at = (e: React.PointerEvent) => {
    const line = Math.floor((e.clientY - e.currentTarget.getBoundingClientRect().top) / h);
    if (line === held.current || line < 0 || line >= (samples ? samples.length : NOTE_MAX)) return;
    held.current = line;
    if (samples) hear(49, line + 1, 0, true); else hear(noteAt(line), trk().ins, 0, false);
  };
  const off = () => { if (held.current >= 0) tryOver(samples ? 1500 : 0); held.current = -1; };
  // (the view is left with a key held)
  useEffect(() => () => { if (held.current >= 0) tryOver(0); }, []);
  return (
    <div className="trk-rv-keys" title={samples ? 'Click: hear the sample' : 'Press: hear the note, with the instrument that is picked'} onPointerDown={e => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); at(e); } }} onPointerMove={e => { if (held.current >= 0) at(e); }} onPointerUp={off} onPointerCancel={off} onLostPointerCapture={off}>
      {samples ? samples.map((s, i) => <span key={i} style={{ top: i * h, height: h }} title={s.name}>{s.name || `Sample ${i + 1}`}</span>)
        : range(NOTE_MAX).map(i => { const note = noteAt(i), b = isBlack(note), k = (note - 1) % 12; return b || k === 0 || k === 5 ? <i key={i} className={b ? 'black' : undefined} style={{ top: i * h, height: h }}>{k === 0 ? sayNote(note) : ''}</i> : null; })}
      <KeyAt h={h} samples={!!samples} />
    </div>
  );
});
/** the key that the pointer is level with, and its name */
function KeyAt({ h, samples }: { h: number; samples: boolean }) {
  const line = useRoll(s => {
    if (!s.over || samples) return -1;
    if (s.over.on === 'free' || s.over.on === 'other') return s.over.line;
    const here = rollHere(), n = heardIn(here.song, here.scene)[here.ch]?.[s.over.i];
    return n ? lineOf(n.note) : -1;
  });
  return line < 0 ? null : <b className="trk-rv-key" style={{ top: line * h, height: h }}>{sayNote(noteAt(line))}</b>;
}

// ---- the notes ------------------------------------------------------------------------------------------------------
/** another voice's notes */
const Shades = memo(function Shades({ list, colour, px, h }: { list: TrkHeard[]; colour: string; px: number; h: number }) {
  return <div className="trk-rv-shades" aria-hidden="true" style={css({ '--c': colour })}>{list.map((n, i) => (lineOf(n.note) < 0 || lineOf(n.note) >= NOTE_MAX ? null : <i key={i} style={{ left: n.at * px + 1, top: lineOf(n.note) * h + 1, width: Math.max(NOTE_LEAST, (n.to - n.at) * px - 1), height: h - 2 }} />))}</div>;
});
/** a channel's notes as strokes, without their pitch */
const Strokes = memo(function Strokes({ list, colour, px }: { list: TrkHeard[]; colour: string; px: number }) {
  return <div className="trk-rv-lane" aria-hidden="true" style={css({ '--c': colour })}>{list.map((n, i) => <i key={i} style={{ left: n.at * px + 1, width: Math.max(3, (n.to - n.at) * px - 1) }} />)}</div>;
});
interface NoteProps { l: number; t: number; w: number; h: number; look: string; row: number; name: string; sound: string; says: string; cmds: string; px: number; pad: number }
const Note = memo(function Note({ l, t, w, h, look, row, name, sound, says, cmds, px, pad }: NoteProps) {
  return (
    <div className={cx('trk-rn', look)} data-row={row} role="option" aria-selected={/\bon\b/.test(look)} aria-label={says} style={{ left: l, top: t, width: w, height: h }}>
      {name && <b style={pad ? { marginLeft: pad } : undefined}>{name}</b>}{sound && <span>{sound}</span>}
      {cmds && cmds.split(' ').map(c => <i key={c} style={{ left: `min(${Number(c) * px}px, 100% - 6px)` }} />)}
    </div>
  );
});
/** the notes of the voice that is picked; `fx`: with marks where their commands are, but for those that are drawn over them */
function Own({ list, px, h, fx }: { list: TrkHeard[]; px: number; h: number; fx: boolean }) {
  const at = useRoll(s => s.at), song = useTracker(s => s.song), scene = useTracker(s => s.scene), ch = useTracker(s => s.cursor.ch);
  const samples = ch === trkVoices(song), line = onLine(samples), marked = new Set(at), how = howIn(song, scene, ch), cell = song.scenes[scene].cells[ch];
  const cmds = useMemo(() => new Map((cell && fx ? trkBlocks(song.patterns[cell.pattern].rows, how) : []).map(b => [b.row, b.cmds.filter(c => c.cmd > CMD.vibrato).map(c => c.at).join(' ')])), [song, how, cell, fx]);
  return (
    <div className="trk-rv-own">
      {list.map(n => {
        const y = line(n), before = n.row < 0, w = Math.max(NOTE_LEAST, (n.to - n.at) * px - 1), sound = (samples ? song.samples : song.instruments)[n.ins - 1]?.name ?? '', on = marked.has(n.row), clear = fx && !samples ? clearOf(n, song.clock, px) : 0, pad = w > clear + 26 ? clear : 0, name = samples ? (n.note === 49 ? '' : sayNote(n.note)) : sayNote(n.note);
        // (its place among the others is kept: useSong counts them)
        if (y < 0 || y >= (samples ? song.samples.length : NOTE_MAX)) return <div key={`${n.round} ${before ? 'before' : n.row}`} hidden />;
        return <Note key={`${n.round} ${before ? 'before' : n.row}`} l={n.at * px + (n.tied ? 0 : 1)} t={y * h + 1} w={w + (n.tied ? 1 : 0)} h={h - 2} row={n.row} px={px} pad={pad} cmds={before ? '' : cmds.get(n.row) ?? ''}
          look={cx(on && 'on', n.round > 0 && 'again', before && 'before', n.tied && 'tied', n.on && 'open', h <= 15 && 'low')}
          name={w > 24 ? (before ? `${name} from scene ${n.from + 1}` : name) : ''} sound={!samples && !before && w > 90 && !(fx && (n.bends.length || n.swings.length)) ? sound : ''}
          says={before ? `${name} from scene ${n.from + 1}` : `${name || 'C4'}, ${sound || 'no sound'}, row ${Math.floor(n.at)}, ${sayLength(Math.max(1, Math.round(n.to - n.at)), song.beat, song.bar)}${n.on ? ' and on' : ''}`} />;
      })}
    </div>
  );
}
/** Where a click would put a note, in every round of the pattern, and what of the voice's notes goes for it; with the
 *  scissors where the note is cut. */
function Outline({ list, px, h }: { list: TrkHeard[]; px: number; h: number }) {
  const o = useRoll(s => s.over), tool = useRoll(s => s.tool), many = useRoll(s => s.at.length > 1), here = rollHere(), line = onLine(here.samples);
  if (!o) return null;
  if (o.on !== 'free' && o.on !== 'other') {
    const n = list[o.i];
    return tool === 'split' && o.cut && n ? <i className="trk-rv-cut" style={{ left: o.cut * px, top: line(n) * h, height: h }} /> : null;
  }
  if (tool !== 'paint' && (tool !== 'draw' || many)) return null;
  // (painted, a sample that starts there stays)
  if (tool === 'paint' && here.samples && list.some(n => n.row >= 0 && n.at === o.row)) return null;
  const { row, rows } = o, size = here.rows.length || here.long, goes = list.filter(n => n.row >= 0 && n.at <= row && n.to > row);
  return (
    <>
      {goes.map(n => <i key={`${n.round} ${n.row}`} className="trk-rv-goes" style={{ left: row * px + 1, top: line(n) * h + 1, width: Math.max(NOTE_LEAST, (n.to - row) * px - 1), height: h - 2 }} />)}
      {range(Math.ceil(here.long / size)).map(k => row % size + k * size).filter(r => r < here.long).map(r => <i key={r} className={cx('trk-rv-out', r !== row && 'again')} style={{ left: r * px + 1, top: o.line * h + 1, width: Math.max(NOTE_LEAST, Math.min(rows, here.long - r) * px - 1), height: h - 2 }}>{r === row && !here.samples && rows * px > 24 ? sayNote(noteAt(o.line)) : ''}</i>)}
    </>
  );
}
/** where Quantize would put the notes */
function Ahead({ px, h }: { px: number; h: number }) {
  const list = useRoll(s => s.ahead);
  if (!list) return null;
  const here = rollHere(), size = here.rows.length || here.long;
  return <>{list.flatMap(b => range(Math.ceil(here.long / size)).map(k => b.row + k * size).filter(r => r < here.long).map(r => <i key={`${b.row} ${r}`} className={cx('trk-rv-out ahead', r !== b.row && 'again')} style={{ left: r * px + 1, top: (here.samples ? b.ins - 1 : lineOf(b.note + here.moved)) * h + 1, width: Math.max(NOTE_LEAST, Math.min(b.heard, here.long - r) * px - 1), height: h - 2 }} />))}</>;
}
function FrameBox({ px, h }: { px: number; h: number }) {
  const f = useRoll(s => s.frame);
  return f && <i className="trk-rv-frame" style={{ left: f.x0 * px, top: f.y0 * h, width: (f.x1 - f.x0) * px, height: (f.y1 - f.y0) * h }} />;
}
/** the line, where the notes that are played on the keys are written */
function Line({ px }: { px: number }) {
  const row = useTracker(s => s.cursor.row), on = useTracker(s => s.record);
  return <i className={cx('trk-rv-line', !on && 'idle')} style={{ left: row * px }} />;
}
/** the voices with notes out of sight: a click goes there */
function Chips({ away, n, foot, go }: { away: { ch: number; up: number; down: number }[]; n: number; foot: number; go: (ch: number, up: boolean) => void }) {
  const row = (up: boolean) => away.filter(a => (up ? a.up : a.down)).map(a => { const k = up ? a.up : a.down; return (
    <button key={a.ch} style={css({ '--c': trkColour(a.ch, n) })} title={`${k === 1 ? 'A note' : `${k} notes`} of ${trkChannelName(a.ch, n)} ${up ? 'over' : 'under'} what is seen: click to go there`} onClick={() => go(a.ch, up)}>{up ? '▲' : '▼'} {trkChannelName(a.ch, n)}: {k === 1 ? '1 note' : `${k} notes`}</button>
  ); });
  return <><div className="trk-rv-chips up">{row(true)}</div><div className="trk-rv-chips" style={{ bottom: foot + 5 }}>{row(false)}</div></>;
}
const NoSamples = () => (
  <div className="trk-rv-none">
    <p>The song has no samples yet</p>
    <button className="btn small" title="Ready-made drums that are samples" onClick={() => openPresets('Samples')}><Icon name="music" size={13} />Ready-made drums</button>
    <button className="btn small" title="A .wav or another sound file as a sample" onClick={() => void pickSounds()}><Icon name="import" size={13} />Bring in a sound…</button>
  </div>
);

// ---- the whole scene ------------------------------------------------------------------------------------------------
type View = React.RefObject<{ px: number; h: number; seen: number; rows: number; high: number; lines: number; keys: number }>;
/** px: how much of the frame's ends is taken hold of */
const END = 6;
/** All of the scene, small. The frame is what is seen: drawn along it goes there, and drawn at an end it is seen closer. */
const Strip = memo(function Strip({ all, ch, rows, others, frame, scroller, view }: { all: TrkHeard[][]; ch: number; rows: number; others: number[]; frame: React.RefObject<HTMLElement>; scroller: React.RefObject<HTMLDivElement | null>; view: View }) {
  const part = useRange(), n = all.length, voices = n - 1, seen = ch === voices ? [ch] : [...others, ch], notes = seen.flatMap(k => all[k].map(x => (ch === voices ? 97 - x.ins : x.note))), lo = Math.min(...notes, 96), hi = Math.max(...notes, 1);
  const y = (v: number) => (hi > lo ? 2 + (hi - v) / (hi - lo) * 10 : 7);
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget, s = scroller.current!, r = el.getBoundingClientRect(), f = frame.current!.getBoundingClientRect(), v = view.current!, row = (x: number) => (x - r.left) / r.width * v.rows, whole = v.seen >= v.rows;
    const end = Math.abs(e.clientX - f.right) <= END ? 1 : Math.abs(e.clientX - f.left) <= END ? -1 : 0, x0 = s.scrollLeft / v.px, inside = e.clientX >= f.left && e.clientX <= f.right, off = inside ? row(e.clientX) - x0 : v.seen / 2, right = x0 + v.seen;
    letFree(); el.setPointerCapture(e.pointerId);
    const to = (x: number) => {
      if (end) {
        // (what is seen is a bar, two, four …: the one that is nearest)
        const want = Math.max(1, end > 0 ? row(x) - x0 : right - row(x)), { bar } = trk().song, near = zooms(v.rows, bar).reduce((a, b) => (Math.abs(Math.log(b / want)) < Math.abs(Math.log(a / want)) ? b : a));
        if (near !== view.current!.seen) rollSize('rollBars', near >= v.rows ? 1000 : near / bar);
        requestAnimationFrame(() => { s.scrollLeft = (end > 0 ? x0 : right - near) * view.current!.px; });
      } else if (!whole) s.scrollLeft = (row(x) - off) * v.px;
    };
    if (!inside && !end) to(e.clientX);
    const ends = ['pointerup', 'pointercancel', 'lostpointercapture'] as const, mv = (ev: PointerEvent) => { if (ev.pointerId === e.pointerId) to(ev.clientX); }, up = (ev: PointerEvent) => { if (ev.pointerId !== e.pointerId) return; el.removeEventListener('pointermove', mv); for (const n of ends) el.removeEventListener(n, up); };
    el.addEventListener('pointermove', mv); for (const n of ends) el.addEventListener(n, up);
  };
  return (
    <div className="trk-rs" title="The whole scene. Drag the frame: what is seen; its ends: closer or further away" onPointerDown={down}>
      <svg viewBox={`0 0 ${rows} 16`} preserveAspectRatio="none" aria-hidden="true">
        {seen.map(k => <path key={k} className={k === ch ? 'own' : undefined} style={{ fill: trkColour(k, n) }} d={all[k].map(x => `M${x.at.toFixed(2)} ${y(ch === voices ? 97 - x.ins : x.note).toFixed(1)}h${Math.max(0.2, x.to - x.at - 0.1).toFixed(2)}v2h${(-Math.max(0.2, x.to - x.at - 0.1)).toFixed(2)}z`).join('')} />)}
      </svg>
      {part && <u style={{ left: `${part.from / rows * 100}%`, width: `${(part.to - part.from) / rows * 100}%` }} />}
      <i ref={frame} />
    </div>
  );
});

// ---- the mouse, the wheel and the song ------------------------------------------------------------------------------
/** What the pointer looks like, by the tool and what is under it; what is held keeps it. */
function useHand(grid: React.RefObject<HTMLDivElement | null>): void {
  useEffect(() => {
    const now = (s: RollState) => {
      const g = grid.current, o = s.over, { tool } = s;
      if (!g) return;
      if (s.held) { if (g.dataset.hand === 'move' || g.dataset.hand === 'grip') g.dataset.hand = 'held'; return; }
      if (s.grip) { g.dataset.hand = tool === 'erase' ? 'erase' : s.grip.kind === 'start' || s.grip.kind === 'glide' ? 'wide' : 'grip'; return; }
      const note = o?.on === 'note' || o?.on === 'end', before = note && heardOf(o.i) < 0;
      g.dataset.hand = !o ? '' : before ? 'go' : tool === 'paint' || tool === 'erase' || tool === 'split' ? tool : o.on === 'end' ? 'end' : note ? 'move' : tool === 'select' ? (o.on === 'other' ? 'go' : 'frame') : s.at.length > 1 ? '' : 'draw';
    };
    return useRoll.subscribe(now);
  }, [grid]);
}
/** the row the pattern has a note of the voice in hand on, by its place among those heard (under 0: it began before) */
const heardOf = (i: number): number => { const h = rollHere(); return heardIn(h.song, h.scene)[h.ch]?.[i]?.row ?? 0; };
/** The right button, pressed in the grid, is let go outside it: the menu of what is under the pointer is not asked for. */
const noMenu = () => { const no = (e: Event) => { e.preventDefault(); e.stopPropagation(); }; window.addEventListener('contextmenu', no, true); window.setTimeout(() => window.removeEventListener('contextmenu', no, true)); };
/** how near an edge something is held for the view to go on, px, when it has gone as far that way since it was taken hold
 *  of; and how fast the view goes, px in a ms */
const EDGE = 22, GO = 0.54;
function usePress(scroller: React.RefObject<HTMLDivElement | null>, grid: React.RefObject<HTMLDivElement | null>, view: View) {
  /** the pointer that something is held with, and the button (as `buttons` has it) */
  const by = useRef({ id: -1, button: 1 }), tick = useRef(0), last = useRef({ x: 0, y: 0, m: { shift: false, ctrl: false, alt: false } as RollMods }), menu = useRef<RollPoint | null>(null);
  /** the lane of a movement the pointer is in, or was pressed in (null: it is somewhere else) */
  const turn = useRef<HTMLElement | null>(null);
  /** (in the lane of a movement the height is the lane's, and in the others that of a line of the notes) */
  const point = (x: number, y: number): RollPoint => { const r = grid.current!.getBoundingClientRect(), { px, h } = view.current!, t = turn.current?.getBoundingClientRect(); return { x: (x - r.left) / px, y: (y - (t ?? r).top) / (t?.height ?? h), px, h: t?.height ?? h }; };
  const stop = () => { cancelAnimationFrame(tick.current); tick.current = 0; }, held = () => useRoll.getState().held;
  /** (`off`: nobody let it go, and no click is meant by it) */
  const end = (e: React.PointerEvent, off = false) => { if (held() && e.pointerId === by.current.id) { stop(); rollUp(off); } };
  /** (over what is drawn of an effect no note is pointed at) */
  const over = (p: RollPoint | null, m?: RollMods) => rollOver(fxOver(p, m) ? null : p, m);
  /** the view was moved under a pointer that stands still */
  const again = () => { const { x, y, m } = last.current, s = useRoll.getState(); if (s.held) rollMove(point(x, y), m, true); else if (s.over || s.grip) over(point(x, y), m); else if (s.lane) laneOver(point(x, y)); else if (s.moves) movesOver(point(x, y), s.moves.kind); };
  useEffect(() => {
    const off = () => { stop(); rollUp(true); };
    window.addEventListener('blur', off);
    return () => { window.removeEventListener('blur', off); off(); over(null); };
  }, []);
  /** the same on the notes and in the lanes under them: that of the effects (true), and those of the movements */
  const hands = (lane: boolean | TrkMoveKind): React.HTMLAttributes<HTMLDivElement> => { const kind = typeof lane === 'string' ? lane : null, here = (e: React.SyntheticEvent) => { if (!held()) turn.current = kind ? e.currentTarget as HTMLElement : null; }, at = (e: React.PointerEvent) => { here(e); const p = point(e.clientX, e.clientY); if (kind) movesOver(p, kind); else if (lane) laneOver(p); else over(p, mods(e)); }, none = () => { if (kind) movesOver(null, kind); else if (lane) laneOver(null); else over(null); }; return {
    onPointerDown: (e: React.PointerEvent) => {
      if ((e.button !== 0 && e.button !== 2) || held()) return;
      here(e);
      const x0 = e.clientX, y0 = e.clientY, p = point(x0, y0), away = putsAway(e), item = lane === true ? laneAt(rollHere(), p).item : -1;
      // (what is open is put away, and nothing is drawn or taken away by it; but the menu of another free place is shown, and
      // from an effect's box one goes on to another effect)
      if (away && (kind || !(e.button === 2 ? (lane ? item < 0 : rollFree(p)) : item >= 0))) { if (e.button) e.currentTarget.setPointerCapture(e.pointerId); return; }
      // (first of all, not as the browser does it, after this: what is typed in a field is taken as that is left)
      e.currentTarget.closest<HTMLElement>('.trk')?.focus({ preventScroll: true });
      if (e.button === 2) menu.current = p;
      e.currentTarget.setPointerCapture(e.pointerId);
      last.current = { x: x0, y: y0, m: mods(e) }; by.current = { id: e.pointerId, button: e.button ? 2 : 1 };
      if (kind) movesDown(p, kind, e.button); else if (lane) laneDown(p, e.button, away); else if (!fxDown(p, e.button, mods(e))) rollDown(p, e.button, mods(e));
      if (!held()) return;
      let then = performance.now();
      // (held at an edge the view goes on, if it was drawn that way: many a note is taken hold of near one)
      const on = (now: number) => {
        const s = scroller.current, { x, y, m } = last.current, go = GO * Math.max(0, Math.min(50, now - then));
        if (!s || !held()) { tick.current = 0; return; }
        then = now;
        const r = s.getBoundingClientRect(), v = view.current!, dx = x > r.left + s.clientWidth - EDGE && x - x0 > EDGE ? go : x < r.left + v.keys + EDGE && x0 - x > EDGE ? -go : 0, dy = lane ? 0 : y > r.top + RULER + v.high - EDGE / 2 && y - y0 > EDGE ? go : y < r.top + RULER + EDGE / 2 && y0 - y > EDGE ? -go : 0;
        if (dx || dy) { const a = s.scrollLeft, b = s.scrollTop; s.scrollLeft += dx; s.scrollTop += dy; if (s.scrollLeft !== a || s.scrollTop !== b) rollMove(point(x, y), m); }
        tick.current = requestAnimationFrame(on);
      };
      stop(); tick.current = requestAnimationFrame(on);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (held() && e.pointerId !== by.current.id) return;
      // (let go where the page was not told of it)
      if (held() && !(e.buttons & by.current.button)) end(e, true);
      last.current = { x: e.clientX, y: e.clientY, m: mods(e) };
      if (held()) rollMove(point(e.clientX, e.clientY), mods(e)); else at(e);
    },
    onPointerUp: (e: React.PointerEvent) => { if (held() && e.pointerId !== by.current.id) return; if (e.button === 2 && !e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY))) noMenu(); end(e); if (e.pointerType !== 'touch') at(e); },
    onPointerCancel: (e: React.PointerEvent) => { end(e, true); if (!held()) none(); },
    onLostPointerCapture: (e: React.PointerEvent) => end(e, true),
    onPointerLeave: () => { if (!held()) none(); },
    onDoubleClick: (e: React.MouseEvent) => { if (kind) return; const p = point(e.clientX, e.clientY); if (lane) laneDouble(p); else if (!fxDouble(p, { left: e.clientX, right: e.clientX, top: e.clientY - 8, bottom: e.clientY + 8 })) rollDouble(p); },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (kind) { const h = rollHere(); if (movesAsked()) trkUi.menu(e.clientX, e.clientY, movesItems(h.scene, h.ch).flatMap(x => ('children' in x ? x.children : []))); return; }
      const p = menu.current, free = lane ? laneMenu() : null;
      if (free) fxMenu(e.clientX, e.clientY, free); else if (!lane && rollMenu() && p) freeMenu(e.clientX, e.clientY, p);
    },
  }; };
  return { again, press: hands(false), lane: hands(true), moves: hands };
}
/** the menu of a row in the lane with no effect */
function fxMenu(x: number, y: number, { row, x: at }: FxPlace): void {
  trkUi.menu(x, y, [
    { label: 'Add an effect here…', icon: 'plus', run: () => newFx(row) },
    { label: 'Play from here', key: 'Shift+Space', icon: 'play', run: () => { goLine(at); playSong('cursor'); } },
    { sep: true },
    { label: 'Hide the effects', icon: 'eye-off', run: () => showFx(false) },
  ]);
}
/** the menu of a place with no note */
function freeMenu(x: number, y: number, p: RollPoint): void {
  const { scene, cursor: { ch }, song } = trk(), row = Math.min(song.scenes[scene].rows - 1, lineBefore(Math.max(0, p.x), rollGrid())), some = useRoll.getState().at.length > 0;
  trkUi.menu(x, y, [
    ...(some ? [{ label: 'Cut', key: 'Ctrl+X', run: rollCut }, { label: 'Copy', key: 'Ctrl+C', icon: 'copy' as const, run: () => void rollCopy() }, { label: 'Delete', key: 'Delete', icon: 'trash' as const, run: () => rollErase() }] : []),
    ...(isCopied(useTrkEdit.getState(), ch === trkVoices(song)) ? [{ label: 'Paste here', key: 'Ctrl+V', run: () => rollPaste(row) }] : []),
    { label: 'Mark all notes', key: 'Ctrl+A', icon: 'select', run: rollMarkAll },
    { label: 'Play from here', key: 'Shift+Space', icon: 'play', run: () => { goLine(row); playSong('cursor'); } },
    { sep: true },
    { label: 'Pattern', icon: 'grid', children: cellMenu(scene, ch, { left: x, right: x, top: y, bottom: y }) },
  ]);
}
/** Ctrl and the wheel: closer, or further away */
function useZoomWheel(scroller: React.RefObject<HTMLDivElement | null>, zoom: (by: number, at?: number) => void): void {
  const now = useRef(zoom);
  now.current = zoom;
  useEffect(() => {
    const s = scroller.current!, turned = { by: 0 };
    // (React's own wheel events cannot keep the window from being made larger)
    const f = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      turned.by += e.deltaY;
      if (Math.abs(turned.by) >= 50) { now.current(turned.by < 0 ? 1 : -1, e.clientX); turned.by = 0; }
    };
    s.addEventListener('wheel', f, { passive: false });
    return () => s.removeEventListener('wheel', f);
  }, [scroller]);
}
/** what the keys and the buttons ask of the view: notes brought into sight, and where the marked one is */
function usePage(scroller: React.RefObject<HTMLDivElement | null>, view: View, byHand: React.MutableRefObject<boolean>): void {
  useEffect(() => {
    const see = (at: readonly number[]) => {
      const s = scroller.current, h = rollHere(), v = view.current!, all = heardIn(h.song, h.scene)[h.ch].filter(x => at.includes(x.row)), top = (n: TrkHeard) => onLine(h.samples)(n) * v.h;
      if (!s || !all.length) return;
      const w = s.clientWidth - v.keys;
      /** the px that would have to be seen of a note, and are not */
      const hid = (n: TrkHeard) => { const a = n.at * v.px - s.scrollLeft, b = n.to * v.px - s.scrollLeft; return Math.max(0, Math.min(12, b - a) - Math.min(b, w) + Math.max(a, 0)); };
      // (one of them is in the view, in one of the rounds of its pattern: that is where the hand is, and it stays)
      if (all.some(n => hid(n) < 1 && top(n) > s.scrollTop - 1 && top(n) + v.h < s.scrollTop + v.high + 1)) return;
      const n = all.reduce((a, b) => (hid(b) < hid(a) ? b : a)), y = top(n), x = n.at * v.px;
      if (y < s.scrollTop) s.scrollTop = y - v.h; else if (y + v.h > s.scrollTop + v.high) s.scrollTop = y + 2 * v.h - v.high;
      if (hid(n) >= 1) s.scrollLeft = x < s.scrollLeft ? x - 8 : x - w / 2;
    };
    rollPage({
      see,
      line: () => { const s = scroller.current, v = view.current!, st = trk(); if (s) { const at = s.scrollLeft / v.px, to = pageFor(st.cursor.row, at, v.seen, v.rows, st.song.bar); if (Math.abs(to - at) > 0.01) s.scrollLeft = to * v.px; } },
      scroll: lines => { const s = scroller.current; if (s) { byHand.current = true; s.scrollTop += lines * view.current!.h; } },
      place: () => {
        const s = scroller.current, v = view.current!;
        if (!s) return null;
        const b = s.getBoundingClientRect(), x = b.left + v.keys, y = b.top + RULER;
        const seen = () => [...s.querySelectorAll('.trk-rn.on')].map(e => e.getBoundingClientRect()).find(r => r.right > x + 1 && r.left < b.left + s.clientWidth - 1 && r.bottom > y + 1 && r.top < y + v.high - 1);
        let r = seen();
        if (!r) { see(useRoll.getState().at); r = seen(); }
        return r ? { left: Math.max(x, r.left), top: r.top, right: r.right, bottom: r.bottom } : null;
      },
    });
    return () => rollPage({ see: () => undefined, line: () => undefined, scroll: () => undefined, place: () => null });
  }, [scroller, view, byHand]);
}
/** Where the song is, the note that sounds, and the view going along page by page: drawn past React. */
function useSong(scroller: React.RefObject<HTMLDivElement | null>, grid: React.RefObject<HTMLDivElement | null>, view: View): void {
  useEffect(() => {
    let lit: Element | null = null;
    const along = alongSong((n, last, go) => {
      const st = trk(), g = grid.current, s = scroller.current, { ch } = st.cursor;
      if (!g || !s) return;
      const cell = st.song.scenes[st.scene].cells[ch], p = n.places[ch], { px, seen, rows } = view.current!;
      const row = last ? (last.scene === st.scene ? last.row : -1) : n.mode === 'live' && p && cell && p.pattern === cell.pattern ? p.row : -1, at = row < 0 ? -1 : row + Math.max(0, Math.min(1, 1 - (n.count + 1) / Math.max(1, n.rowFrames)));
      const line = g.querySelector<HTMLElement>('.trk-rv-now')!;
      line.style.opacity = at < 0 ? '0' : '1';
      if (at >= 0) line.style.transform = `translateX(${at * px}px)`;
      const k = at < 0 ? -1 : heardIn(st.song, st.scene)[ch].findIndex(x => x.at <= at && x.to > at), own = k < 0 ? null : g.querySelector('.trk-rv-own')?.children[k] ?? null;
      // (one that is marked meanwhile is drawn anew, without it)
      if (own !== lit || (own && !own.classList.contains('now'))) { lit?.classList.remove('now'); own?.classList.add('now'); lit = own; }
      if (go && go.scene === st.scene) { const left = s.scrollLeft / px, to = pageFor(go.row, left, seen, rows, st.song.bar); if (Math.abs(to - left) > 0.01) s.scrollLeft = to * px; }
    }, false);
    const again = useTracker.subscribe((s, p) => { if (s.scene !== p.scene || s.cursor.ch !== p.cursor.ch) requestAnimationFrame(along.again); });
    return () => { along.off(); again(); };
  }, [scroller, grid, view]);
}
/** the view stays while the song plays on, and where that is may be out of it: the way back is shown */
export const useAlong = (): boolean => { const away = useAway(), scene = useTracker(s => s.scene), whole = useRoll(s => s.whole), there = useTrkNow(s => s.mode === 'song' && s.scene !== scene); return away && (there || !whole); };
