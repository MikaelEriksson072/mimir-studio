/* SidTracker's bar (spec 10.10): the menus (TrkMenus.tsx), the song's name, the transport and where the song is, the tempo, the three views,
 * what is typed with (octave and step), undo, the SIDs and the sound's volume. One row at any width: what a narrow
 * window has no room for is in the box of the last button. The dialogs of the song's file are drawn from here too. */
import React, { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { isSidAddress, trkBpm, trkSetSids, type TrkSong } from '@mimir/core';
import { do_, edit, editDone, loopSong, playSong, redo, setPref, stopSong, trk, undo, useTracker, useTrkNow, type TrkView } from '../../store/tracker';
import { trkDry, trkScope } from '../../lib/tracker-audio';
import { barBeat, bpmAt, bpmText, cleanStem, SECOND_SIDS, songName, speedOf, swingMax, swingPercent, TEMPO_FAST, TEMPO_SLOW, tempoOf, timeText } from '../../lib/tracker-bar';
import { useTrkPresets } from '../../lib/tracker-bring';
import { atWork } from '../../lib/tracker-clips';
import { closeTrkDialog, newTrk, removeTrk, renameTrk, showTrkInfo, useTrkFiles } from '../../lib/tracker-files';
import { freeSongFile, useTrkProject } from '../../lib/tracker-project';
import { Icon, type IconName } from '../../lib/icons';
import { movedBy, TURNS } from '../../lib/tracker-learn';
import { sweepOff, transposeTo, useLive } from '../../lib/tracker-perform';
import { rangeNow, sayRange } from '../../lib/tracker-range';
import { goView } from '../../lib/tracker-roll';
import { showTrkMcp, useTrkMcp } from '../../lib/tracker-mcp';
import { knobsBack, useTurns } from '../../lib/tracker-turns';
import { followSong, useAway } from '../../lib/tracker-typing';
import { backToKeys, onePress, putAway, trkUi } from '../../lib/tracker-ui';
import type { MenuItem } from '../../lib/types';
import { cx } from '../../lib/util';
import { TrkDialog } from './TrkDialog';
import { TrkDouble } from './TrkDouble';
import { TrkExport } from './TrkExport';
import { TrkImport } from './TrkImport';
import { TrkMenus } from './TrkMenus';
import { TrkSongInfo } from './TrkSongInfo';

const h4 = (a: number) => a.toString(16).toUpperCase().padStart(4, '0');

/** `menu`: the window's menu that is open, by what opened it */
export function TrkBar({ mcp, menu }: { mcp: boolean; menu: string | null }) {
  // (live, what plays is started, timed and heard with the live view's own large buttons, and the piano has the octave:
  // here are those it does not have)
  const live = useTracker(s => s.view === 'live');
  return (
    <>
      <div className="trk-barbox">
        <div className="trk-bar" role="toolbar" aria-label="The song">
          <TrkMenus open={menu} />
          <Title />
          <i className="trk-bar-sep" />
          {!live && <Transport />}
          <Place />
          {!live && <Tempo />}
          <ByHand />
          <span className="trk-bar-grow" />
          <ViewSwitch />
          <span className="trk-bar-grow" />
          {!live && <div className="trk-bar-hand"><Hand /></div>}
          <UndoButtons />
          <Sids />
          <Volume live={live} />
          {!live && <More />}
          {mcp && <McpButton />}
        </div>
      </div>
      <Dialogs />
    </>
  );
}

// ---- a button with a box under it -----------------------------------------------------------------------------------
/** the keys that go about in a box or turn a slider in it: they are not the tracker's there (Space on a slider is: it plays and stops) */
const ownKeys = (e: React.KeyboardEvent) => { if (((e.key === ' ' || e.key === 'Enter') && !(e.target as HTMLElement).matches('input[type=range]')) || e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') e.stopPropagation(); };
/** A button that opens a box under itself; a click elsewhere or Escape closes it. */
function Pop({ label, title, className, button, right, children }: { label: string; title: string; className?: string; button: ReactNode; right?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null), at = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    // (the ready-made sounds would be over it)
    useTrkPresets.setState({ at: null });
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) { putAway(e); setOpen(false); } };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); at.current?.focus(); } };
    window.addEventListener('pointerdown', away, true); window.addEventListener('keydown', esc, true);
    return () => { window.removeEventListener('pointerdown', away, true); window.removeEventListener('keydown', esc, true); };
  }, [open]);
  return (
    <div className={cx('trk-pop', className)} ref={box}>
      <button ref={at} className={cx('trk-chip', open && 'on')} title={title} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className={cx('trk-pop-box', right && 'right')} role="dialog" aria-label={label} onKeyDown={ownKeys}>{children}</div>}
    </div>
  );
}
/** one of a few choices, side by side */
function Seg<T extends string | number>({ label, value, of, onPick }: { label: string; value: T; of: { v: T; text: string; title: string }[]; onPick: (v: T) => void }) {
  return <div className="trk-seg" role="group" aria-label={label}>{of.map(o => <button key={o.v} className={cx(o.v === value && 'on')} aria-pressed={o.v === value} title={o.title} onClick={() => onPick(o.v)}>{o.text}</button>)}</div>;
}
/** a small number with its two buttons; the wheel turns it too, and the arrow keys once Tab has come to it */
function Stepper({ label, title, value, min, max, onSet }: { label: string; title: string; value: number; min: number; max: number; onSet: (v: number) => void }) {
  const set = (v: number) => { const n = Math.max(min, Math.min(max, v)); if (n !== value) onSet(n); };
  const key = (e: React.KeyboardEvent) => {
    const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
    if (by) { e.preventDefault(); e.stopPropagation(); set(value + by); }
  };
  return (
    <span className="trk-step" title={title} tabIndex={0} onKeyDown={key} role="spinbutton" aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} onWheel={e => set(value + (e.deltaY < 0 ? 1 : -1))}>
      <span className="trk-step-l" aria-hidden="true">{label}</span>
      <button tabIndex={-1} aria-label={`${label}: one less`} disabled={value <= min} onClick={() => set(value - 1)}><Icon name="minus" size={10} /></button>
      <b>{value}</b>
      <button tabIndex={-1} aria-label={`${label}: one more`} disabled={value >= max} onClick={() => set(value + 1)}><Icon name="plus" size={10} /></button>
    </span>
  );
}
function Slide({ label, title, value, min, max, step = 1, text, off, onSet, onDone }: { off?: boolean; label: string; title: string; value: number; min: number; max: number; step?: number; text: ReactNode; onSet: (v: number) => void; onDone?: () => void }) {
  const id = useId();
  return (
    <div className="trk-slide" title={title}>
      <label htmlFor={id}>{label}</label>
      <input id={id} type="range" disabled={off} min={min} max={max} step={step} value={value} style={{ '--at': `${100 * (value - min) / Math.max(1, max - min)}%` } as React.CSSProperties} onChange={e => onSet(Number(e.target.value))} onPointerUp={onDone} onKeyUp={onDone} />
      <span>{text}</span>
    </div>
  );
}

// ---- the song's name ------------------------------------------------------------------------------------------------
function Title() {
  const title = useTracker(s => s.song.title), author = useTracker(s => s.song.author), name = useTracker(s => s.name), path = useTracker(s => s.path), dirty = useTracker(s => s.dirty), unkept = useTracker(s => s.unkept), project = useTrkProject(s => (s.dir ? s.name : null));
  // (in a project it is written a moment after each change: the dot is for what could not be)
  const unsaved = dirty && (!project || !!unkept);
  const text = songName({ title }, name);
  return (
    <button className="trk-title" onClick={showTrkInfo} aria-label={`Song info: ${text}${unsaved ? ', not saved' : ''}`}
      title={`${text}${author ? ` by ${author}` : ''}\n${path ?? name ?? 'In no file yet'}${project ? `\n${unkept ? `It could not be saved: ${unkept}` : `A song of the project ${project}: it is saved as you work`}` : dirty ? `\nChanged since it was saved. ${unkept ? `Mimir cannot keep it for the next start: ${unkept}` : 'Mimir keeps it as it is all the same, for the next start too'}` : ''}\nClick: the song's name, author and SIDs`}>
      <span className={cx(!title && !name && 'none')}>{text}</span>
      <i className={cx('trk-unsaved', unsaved && 'on')} aria-hidden="true" />
    </button>
  );
}

// ---- playing --------------------------------------------------------------------------------------------------------
/** the bars that can be counted in, by how many they are */
const COUNTS = ['Off', '1 bar', '2 bars'];
function Transport() {
  const on = useTrkNow(atWork), song = useTrkNow(s => s.mode === 'song'), loop = useTrkNow(s => s.mode === 'song' && s.loop);
  // (in the piano roll what is worked on is the scene: that goes round and round)
  const writes = useTracker(s => s.record), roll = useTracker(s => s.view === 'roll');
  /** what goes round there: the scene, or the rows of it that were picked on the bars */
  const range = useTracker(s => { const r = s.view === 'roll' ? rangeNow(s) : null; return r && sayRange(r, s.song.scenes[s.scene].rows, s.song); }), what = range ?? 'this scene';
  const from = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.parentElement!.getBoundingClientRect();
    trkUi.menu(r.left, r.bottom + 4, [
      { label: 'Play from the start', key: 'F1', icon: 'play', run: () => playSong('start') },
      { label: 'Play from this scene', key: 'F2', run: () => playSong('scene') },
      { label: roll ? 'Play from the line' : 'Play from the cursor', key: 'Shift+Space', run: () => playSong('cursor') },
      ...(range ? [{ label: `Play ${range} round and round`, key: 'Space', icon: 'loop', run: () => playSong('range') } as MenuItem] : []),
      { label: 'Play this scene round and round', key: roll && !range ? 'Space' : 'Ctrl+Space', icon: range ? undefined : 'loop', run: () => playSong('loop') },
    ]);
  };
  return (
    <div className="trk-transport">
      <span className={cx('trk-play', on && 'on')}>
        <button className="trk-play-b" title={on ? 'Stop (Space)' : roll ? `Play ${what} round and round (Space)` : 'Play the song from its start (Space)'} onClick={() => (on ? stopSong() : playSong(roll ? 'range' : undefined))}><Icon name={on ? 'stop' : 'play'} size={13} /><span>{on ? 'Stop' : 'Play'}</span></button>
        <button className="trk-play-m" aria-label="Play from…" aria-haspopup="menu" title={`Play from the start, this scene or the ${roll ? 'line' : 'cursor'}`} onClick={from}><Icon name="down" size={10} /></button>
      </span>
      <button className={cx('trk-tool', loop && 'on')} aria-pressed={loop} aria-label="Loop the scene"
        title={song ? (loop ? 'The scene goes round: click to let the song go on after it' : `Keep ${range ? `${range} of ` : ''}the scene that plays going round`) : `Play ${what} round and round (${range ? 'Space' : 'Ctrl+Space'})`}
        onClick={() => (song ? loopSong(!loop, roll) : playSong(roll ? 'range' : 'loop'))}><Icon name="loop" size={15} /></button>
      <button className={cx('trk-tool trk-rec', writes && 'on')} aria-pressed={writes} aria-label="Write notes"
        title={writes ? 'What you play is written in the pattern, and what you turn as the song plays: click to only try sounds out (F4)' : 'What you play is only heard: click to write it in the pattern (F4)'}
        onClick={() => trk().set({ record: !writes })}><i /></button>
      <span className="trk-metro-box" onContextMenu={e => { e.preventDefault(); countMenu(e.currentTarget); }}>
        <MetronomeButton />
        <CountArrow />
      </span>
    </div>
  );
}
/** what is counted in before the song plays, in a small menu under the metronome's button */
function countMenu(under: Element): void {
  const r = under.getBoundingClientRect(), { countIn } = trk();
  trkUi.menu(r.left, r.bottom + 4, [{ header: 'Count in' }, ...COUNTS.map((label, n) => ({ label, checked: n === countIn, run: () => setPref('countIn', n) }))]);
}
function CountArrow() {
  const n = useTracker(s => s.countIn);
  return <button className={cx('trk-metro-m', n > 0 && 'on')} aria-label={`Count in: ${COUNTS[n].toLowerCase()}`} aria-haspopup="menu"
    title={`Count in: ${n ? `${COUNTS[n]} of clicks before the song plays, while Write notes is on` : 'off. Clicks before the song plays, so that you have time to get ready to write notes'}`}
    onClick={e => countMenu(e.currentTarget.parentElement!)}><Icon name="down" size={9} /></button>;
}
function MetronomeButton() {
  const on = useTracker(s => s.metronome);
  return <button className={cx('trk-tool trk-metro', on && 'on')} aria-pressed={on} aria-label="Metronome"
    title={on ? 'The metronome clicks on the beats as the song plays: click to turn it off (F9). Its volume is in Sound' : 'A click on each beat as the song plays, a higher one as a bar begins. It is only heard here, and is not in the song (F9)'}
    onClick={() => setPref('metronome', !on)}><Icon name="metronome" size={15} /></button>;
}
/** the scene that plays, bar and beat, and the time; stopped, where the cursor is */
function Place() {
  // (live, the bar and beat are large in the live view, just below)
  // (all clips stopped, only the clock goes on: that is shown as stopped)
  const live = useTracker(s => s.view === 'live'), mode = useTrkNow(s => (atWork(s) ? s.mode : 'stop')), scene = useTrkNow(s => (s.mode === 'live' ? s.liveScene : s.scene)), pad = useLive(s => s.at.scene), cursor = useTracker(s => s.scene), row = useTracker(s => s.cursor.row), at = live ? pad : cursor;
  const bar = useTracker(s => s.song.bar), beat = useTracker(s => s.song.beat), shown = mode === 'stop' ? at : scene;
  const name = useTracker(s => (shown < 0 ? 'Clips' : s.song.scenes[shown]?.name || `Scene ${shown + 1}`));
  const place = useTrkNow(s => barBeat(s.mode === 'live' ? s.clock : s.row, { bar, beat })), going = useTrkNow(s => timeText(s.seconds)), counting = useTrkNow(s => s.counting), stood = useRef(going), still = useTrkNow(s => s.mode === 'live' && !atWork(s));
  if (!still) stood.current = going;
  const line = useRef<HTMLElement>(null);
  // (the beats that are left before the song plays: 4, 3, 2, 1)
  const counts = counting > 0 && !live;
  // (the line under it moves with every row: drawn past React)
  useEffect(() => {
    const draw = () => {
      const n = useTrkNow.getState(), s = trk().song, rows = n.mode === 'live' ? s.bar : s.scenes[n.scene]?.rows ?? 1;
      const p = !atWork(n) ? 0 : ((n.mode === 'live' ? n.clock % s.bar : n.row) + 1 - n.count / Math.max(1, n.rowFrames)) / rows;
      if (line.current) line.current.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
    };
    draw();
    return useTrkNow.subscribe(draw);
  }, []);
  return (
    <div className={cx('trk-place', (counts || mode !== 'stop') && 'on')} title={counts ? 'Counting in: the beats left before the song plays' : live ? 'The scene, and the time played' : mode === 'stop' ? 'Where the cursor is: the scene, bar and beat' : 'Where the song is: the scene, bar and beat, and the time played'}>
      <span className="trk-place-n">{counts ? 'Count in' : name}</span>{!live && <b>{counts ? counting : mode === 'stop' ? barBeat(row, { bar, beat }) : place}</b>}<span className="trk-place-t">{counts ? '' : stood.current}</span>
      <i ref={line} />
    </div>
  );
}

// ---- the tempo ------------------------------------------------------------------------------------------------------
function Tempo() {
  const song = useTracker(s => s.song), even = useTrkNow(s => (s.mode === 'stop' ? 0 : s.speeds[0])), odd = useTrkNow(s => (s.mode === 'stop' ? 0 : s.speeds[1]));
  const { total, swing } = tempoOf(song.speed), bpm = trkBpm(song), heard = even && (even !== song.speed[0] || odd !== song.speed[1]) ? bpmAt(song, [even, odd]) : 0;
  const set = (t: number, sw: number) => edit('Tempo', s => { const v = speedOf(t, Math.min(sw, swingMax(t))); return v[0] === s.speed[0] && v[1] === s.speed[1] ? s : { ...s, speed: v }; }, 'tempo');
  const now = useRef({ total, swing });
  now.current = { total, swing };
  const frames = song.speed[0] === song.speed[1] ? `${song.speed[0]}` : `${song.speed[0]}+${song.speed[1]}`;
  return (
    <Pop label="Tempo" className="trk-tempo" title={`${bpmText(bpm)} beats a minute: a row lasts ${song.speed[0] === song.speed[1] ? `${song.speed[0]} frames` : `${song.speed[0]} and ${song.speed[1]} frames by turns`}${heard ? `\nNow it goes at ${bpmText(heard)}: a speed command, or the tempo set by hand` : ''}\nClick: tempo, swing, and the rows of a beat and a bar`}
      button={<><b className={cx(heard > 0 && 'heard')}>{bpmText(heard || bpm)}</b><span>BPM</span><small>speed {frames}</small></>}>
      <div className="trk-tempo-big"><b>{bpmText(bpm)}</b><span>beats a minute</span>
        <span className="trk-tempo-nudge">
          <button className="trk-tool" title="A step slower" aria-label="Slower" disabled={total >= 126} onClick={() => { set(total + 1, swing); editDone(); }}><Icon name="minus" size={13} /></button>
          <button className="trk-tool" title="A step faster" aria-label="Faster" disabled={total <= 6} onClick={() => { set(total - 1, swing); editDone(); }}><Icon name="plus" size={13} /></button>
        </span>
      </div>
      <Slide label="Tempo" title="Slower to the left, faster to the right" min={-Math.max(TEMPO_SLOW, total)} max={-TEMPO_FAST} value={-total} text={null} onSet={v => set(-v, now.current.swing)} onDone={editDone} />
      <Slide label="Swing" off={!swingMax(total)} title={swingMax(total) ? 'Every other row made longer and the one after it shorter: 50 % is straight' : 'At this tempo the rows are as short as a note can be: go slower to have swing'} min={0} max={Math.max(1, swingMax(total))} value={Math.min(swing, swingMax(total))} text={`${swingPercent(song.speed)} %`} onSet={v => set(now.current.total, v)} onDone={editDone} />
      <div className="trk-frames" aria-hidden="true">
        {[0, 1].map(r => <span key={r} className={cx(r === 1 && 'odd')} style={{ flex: song.speed[r] }}>{Array.from({ length: Math.min(24, song.speed[r]) }, (_, i) => <i key={i} />)}<small>{song.speed[r]}</small></span>)}
      </div>
      <p className="trk-pop-note">A C64 plays a row in whole frames, {song.clock === 'pal' ? 50 : 60} a second, so the tempo goes in steps. Between two of them every other row is a frame longer.</p>
      <div className="trk-pop-row">
        <Stepper label="Rows a beat" title="The rows of a beat: 4 is the usual (the wheel turns it too)" value={song.beat} min={1} max={16} onSet={v => edit('Rows a beat', s => ({ ...s, beat: v, bar: Math.min(64, Math.max(1, Math.round(s.bar / s.beat)) * v) }), 'beat')} />
        <Stepper label="Beats a bar" title="The beats of a bar: live, a clip starts as a bar begins" value={Math.max(1, Math.round(song.bar / song.beat))} min={1} max={Math.max(1, Math.floor(64 / song.beat))} onSet={v => edit('Beats a bar', s => ({ ...s, bar: v * s.beat }), 'bar')} />
      </div>
    </Pop>
  );
}

/** What was left on by hand and is heard: what a knob of a MIDI device has turned (a wheel is not left: it is moved as one
 *  plays), and outside Live the pitch and a filter that stays, which are seen there. Pressed, the song has its own again. */
function ByHand() {
  const live = useTracker(s => s.view === 'live'), by = useTracker(s => s.transpose), filter = useLive(s => s.sweeping), at = useTurns(s => s.at), pairs = useTracker(s => s.pairs);
  const turned = useMemo(() => Object.keys(movedBy(pairs, at, true)).map(d => TURNS.find(t => t.does === d)!.name.toLowerCase()), [pairs, at]);
  const pitch = !live && by !== 0, held = !live && filter, short = [pitch && `Pitch ${by > 0 ? '+' : '−'}${Math.abs(by)}`, held && 'filter', ...turned].filter((x): x is string => !!x);
  if (!short.length) return null;
  const text = short.length > 1 ? short.join(', ') : held ? 'Filter held' : short[0], what = [pitch && `the notes moved ${Math.abs(by)} ${Math.abs(by) === 1 ? 'semitone' : 'semitones'} ${by > 0 ? 'up' : 'down'}`, held && 'a filter that stays', ...turned.map(t => `the ${t}`)].filter(Boolean);
  return <button className="trk-byhand" title={`Set by hand: ${what.join(', ')}. Click: as the song has it`} onClick={() => { if (!live) { sweepOff(true); transposeTo(0); } knobsBack(); backToKeys(); }}><span>{text[0].toUpperCase() + text.slice(1)}</span><Icon name="x" size={11} /></button>;
}

// ---- the three views ------------------------------------------------------------------------------------------------
function ViewSwitch() {
  const view = useTracker(s => s.view);
  const b = (v: TrkView, text: string, icon: IconName, title: string) => <button className={cx(v, view === v && 'on')} aria-pressed={view === v} title={`${title} (F3: the next view)`} onClick={() => goView(v)}><Icon name={icon} size={13} />{text}</button>;
  return (
    <div className="trk-view" role="group" aria-label="View">
      {b('edit', 'Edit', 'pencil', 'Write the song in rows: its scenes and patterns')}
      {b('roll', 'Piano roll', 'piano', 'Draw the song: the notes of a voice level with the keys of a piano, the other voices\' shaded behind them')}
      {b('live', 'Live', 'grid', 'Play it live: every pattern a clip to start by hand, the sounds changed as they play')}
    </div>
  );
}

// ---- what the keys do -----------------------------------------------------------------------------------------------
function Hand() {
  const octave = useTracker(s => s.octave), step = useTracker(s => s.step), away = useAway(), follow = useTracker(s => s.follow) && !away, roll = useTracker(s => s.view === 'roll'), what = roll ? 'roll' : 'pattern', stays = roll ? 'where it is' : 'where the cursor is';
  return (
    <>
      <Stepper label="Octave" title="The octave the computer's keys play in (the , and . keys; the wheel turns it too)" value={octave} min={0} max={7} onSet={v => setPref('octave', v)} />
      {!roll && <Stepper label="Step" title="The rows the cursor goes down after a note is written; 0: it stays" value={step} min={0} max={16} onSet={v => setPref('step', v)} />}
      <button className={cx('trk-tool', follow && 'on', away && 'away')} aria-pressed={follow} aria-label="Follow the song" title={follow ? `The ${what} follows the song as it plays: click to stay ${stays} (F8)` : `The ${what} stays ${stays}${away ? ' while the song plays on' : ''}: click to follow the song${away ? ' again' : ' as it plays'} (F8)`} onClick={() => followSong()}><Icon name="tocursor" size={15} /></button>
    </>
  );
}
function UndoButtons() {
  const back = useTracker(s => s.past[s.past.length - 1]?.what), on = useTracker(s => s.future[s.future.length - 1]?.what);
  return (
    <div className="trk-undo">
      <button className="trk-tool" disabled={!back} aria-label={back ? `Undo: ${back}` : 'Undo'} title={back ? `Undo: ${back} (Ctrl+Z)` : 'Nothing to undo'} onClick={undo}><Icon name="undo" size={15} /></button>
      <button className="trk-tool" disabled={!on} aria-label={on ? `Redo: ${on}` : 'Redo'} title={on ? `Redo: ${on} (Ctrl+Y)` : 'Nothing to do again'} onClick={redo}><Icon name="redo" size={15} /></button>
    </div>
  );
}

// ---- the SIDs -------------------------------------------------------------------------------------------------------
/** one SID or two; what the second one played is out of the arrangement when it goes, and Undo has it back */
function setSids(n: 1 | 2): void {
  let dropped = 0;
  edit(n === 2 ? 'Two SIDs' : 'One SID', s => { const r = trkSetSids(s, n); dropped = r.dropped; return r.song; });
  if (dropped) trkUi.toast(`One SID: the ${dropped === 1 ? 'pattern' : `${dropped} patterns`} on the second one's voices ${dropped === 1 ? 'is' : 'are'} out of the arrangement, still in the song. Undo puts ${dropped === 1 ? 'it' : 'them'} back`, 'info');
}
const setModel = (i: 0 | 1, m: 6581 | 8580) => edit('SID model', s => (s.models[i] === m ? s : { ...s, models: (i ? [s.models[0], m] : [m, s.models[1]]) as TrkSong['models'] }));

/** the SIDs of the song, as the bar's box and the song's info show them */
export function SidChoices() {
  const sids = useTracker(s => s.song.sids), models = useTracker(s => s.song.models), clock = useTracker(s => s.song.clock), address2 = useTracker(s => s.song.address2);
  const model = (i: 0 | 1) => <Seg label={`The model of SID ${i + 1}`} value={models[i]} onPick={m => setModel(i, m)} of={[
    { v: 6581, text: '6581', title: 'The first C64s\' SID: a warm, dark filter that growls, and loud samples' },
    { v: 8580, text: '8580', title: 'The later C64s\' SID (the C64C): a clean, even filter, and samples that are fainter' }]} />;
  return (
    <div className="trk-sids">
      <Seg label="How many SIDs" value={sids} onPick={setSids} of={[
        { v: 1, text: 'One SID', title: 'Three voices and the samples: any C64 plays it' },
        { v: 2, text: 'Two SIDs', title: 'Six voices and the samples, the first SID to the left and the second to the right. The C64 needs a second SID, as a C64 Ultimate has' }]} />
      <div className="trk-sid"><span>SID 1</span><small>voices 1-3, $D400</small>{model(0)}</div>
      {sids === 2 && <div className="trk-sid"><span>SID 2</span><small>voices 4-6</small>
        <select aria-label="The second SID's address" title="Where the C64 has its second SID: it differs between machines. VICE has it at $DE00 until it is told otherwise, and most tunes for two SIDs are for $D420" value={address2} onChange={e => edit('The second SID\'s address', s => ({ ...s, address2: Number(e.target.value) }))}>
          {(SECOND_SIDS.some(x => x.at === address2) || !isSidAddress(address2) ? SECOND_SIDS : [...SECOND_SIDS, { at: address2, what: '' }]).map(x => <option key={x.at} value={x.at}>{`$${h4(x.at)}${x.what ? ` (${x.what})` : ''}`}</option>)}
        </select>{model(1)}</div>}
      <div className="trk-sid"><span>C64</span><small>{clock === 'pal' ? '50 frames a second' : '60 frames a second'}</small>
        <Seg label="The C64's clock" value={clock} onPick={c => edit('The C64\'s clock', s => (s.clock === c ? s : { ...s, clock: c }))} of={[
          { v: 'pal', text: 'PAL', title: 'A European C64: 50 frames a second' },
          { v: 'ntsc', text: 'NTSC', title: 'An American C64: 60 frames a second, so the same song goes faster' }]} />
      </div>
      <TrkDouble />
    </div>
  );
}
function Sids() {
  const sids = useTracker(s => s.song.sids), a = useTracker(s => s.song.models[0]), b = useTracker(s => s.song.models[1]);
  const what = sids === 1 ? `${a}` : a === b ? `2 × ${a}` : `${a} + ${b}`;
  return (
    <Pop label="SID" className="trk-sidpop" right title={`${sids === 1 ? 'One SID: three voices and samples' : 'Two SIDs: six voices and samples'}\nClick: the SID's model, one or two of them, PAL or NTSC`}
      button={<><Icon name="chip" size={14} /><b>{what}</b></>}><SidChoices /></Pop>
  );
}

// ---- the volume -----------------------------------------------------------------------------------------------------
/** how loud it is now: a strip that falls back slowly, drawn past React */
function Meter() {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const buf = new Float32Array(new ArrayBuffer(2048 * 4));
    let on = 0, level = 0;
    const draw = () => {
      on = requestAnimationFrame(draw);
      let peak = 0;
      if (trkScope(buf)) for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
      const next = Math.max(peak, level * 0.9);
      if (next < 0.002 && level === 0) return;
      level = next < 0.002 ? 0 : next;
      if (bar.current) { bar.current.style.transform = `scaleX(${Math.min(1, Math.sqrt(level))})`; bar.current.classList.toggle('hot', level > 0.98); }
    };
    draw();
    return () => cancelAnimationFrame(on);
  }, []);
  return <span className="trk-meter" aria-hidden="true"><i ref={bar} /></span>;
}
function VolumeSlide() {
  const volume = useTracker(s => s.volume);
  return <input type="range" className="trk-volume" min={0} max={100} value={volume} aria-label="Volume" title={`The volume here in Mimir: ${volume} % (it is not in the song)`} style={{ '--at': `${volume}%` } as React.CSSProperties} onChange={e => setPref('volume', Number(e.target.value))} />;
}
/** (live the volume is turned beside the pads: here are the level and the rest of it) */
function Volume({ live }: { live: boolean }) {
  const volume = useTracker(s => s.volume);
  return (
    <div className="trk-vol">
      <Pop label="Sound" right title={live ? 'The sound: the metronome and the delay' : 'The sound: its volume, the metronome and the delay'} button={<Icon name={volume ? 'speaker' : 'speaker-off'} size={15} />}><Sound live={live} /></Pop>
      <span className="trk-vol-line" title={live ? 'How loud it is now' : undefined}>{!live && <VolumeSlide />}<Meter /></span>
    </div>
  );
}
function Sound({ live }: { live: boolean }) {
  const volume = useTracker(s => s.volume), latency = useTracker(s => s.latency), spread = useTracker(s => s.spread), sids = useTracker(s => s.song.sids), click = useTracker(s => s.click), countIn = useTracker(s => s.countIn);
  const [dry, setDry] = useState(trkDry.count);
  useEffect(() => { const t = setInterval(() => setDry(trkDry.count), 500); return () => clearInterval(t); }, []);
  return (
    <>
      {!live && <Slide label="Volume" title="How loud it is here in Mimir: it is not in the song" min={0} max={100} value={volume} text={`${volume} %`} onSet={v => setPref('volume', v)} />}
      {sids === 2 && <Slide label="Width" title="How far apart the two SIDs are: 0 % both in the middle" min={0} max={100} value={spread} text={`${spread} %`} onSet={v => setPref('spread', v)} />}
      <div className="trk-click"><MetronomeButton /><Slide label="Click" title="How loud the metronome is, beside the song" min={0} max={100} value={click} text={`${click} %`} onSet={v => setPref('click', v)} /></div>
      {!live && <div className="trk-count" title="Clicks before the song plays while Write notes is on, so that you have time to get ready. They are heard with the metronome off too"><span>Count in</span><Seg label="Count in" value={countIn} of={COUNTS.map((text, v) => ({ v, text, title: v ? `${text} of clicks before the song plays` : 'The song plays at once' }))} onPick={v => setPref('countIn', v)} /></div>}
      <Slide label="Delay" title="How long before a key is heard: short feels better to play, longer is safer on a slow computer" min={10} max={200} step={5} value={latency} text={`${latency} ms`} onSet={v => setPref('latency', v)} />
      <p className={cx('trk-pop-note', dry > 0 && 'warn')}>{dry > 0 ? `The sound has run dry ${dry === 1 ? 'once' : `${dry} times`} since Mimir started: a longer delay helps.` : 'A short delay is best to play by hand. If the sound crackles, make it longer.'}</p>
    </>
  );
}

// ---- the AI client --------------------------------------------------------------------------------------------------
/** the MCP terminal beside the song, open or not; it is at the row's end, over where it opens */
function McpButton() {
  const on = useTrkMcp(s => s.on);
  return <button className={cx('trk-chip trk-mcp-b', on && 'on')} aria-pressed={on} title={on ? 'Close the terminal: the AI client in it goes on, and is there again when it is opened' : 'The AI client of Settings → MCP (Claude Code as the app comes) in a terminal beside the song: ask it for instruments, notes or a whole tune, and see and hear what it makes'}
    onClick={e => { onePress(e); showTrkMcp(); }}><Icon name="prompt" size={14} />MCP</button>;
}

// ---- a narrow window ------------------------------------------------------------------------------------------------
/** what the row has no room for (tracker-files.css says from which width on) */
function More() {
  return <div className="trk-more"><Pop label="More" right title="More: what the narrow window has no room for" button={<Icon name="more" size={16} />}><div className="trk-more-in"><Hand /></div></Pop></div>;
}

// ---- the dialogs ----------------------------------------------------------------------------------------------------
/** In a project: what a new song's file is called, or what the open one's is to be. */
function TrkSongName({ rename }: { rename: boolean }) {
  const { songs, name: project } = useTrkProject.getState(), now = trk().name ?? '';
  const [text, setText] = useState(() => (rename ? now : freeSongFile('song', songs)).replace(/\.mtrk$/i, '')), [busy, setBusy] = useState(false);
  const stem = cleanStem(text), file = `${stem}.mtrk`, there = songs.some(s => s.toLowerCase() === file.toLowerCase()) && !(rename && now.toLowerCase() === file.toLowerCase());
  const wrong = there ? `There is a song called ${stem} in the project already` : null, good = !!stem && !wrong && !busy;
  const go = async (e: React.FormEvent) => { e.preventDefault(); if (!good) return; setBusy(true); if (await (rename ? renameTrk(stem) : newTrk(stem))) closeTrkDialog(); else setBusy(false); };
  return (
    <TrkDialog title={rename ? 'Rename the song\'s file' : 'New song'} onClose={closeTrkDialog}>
      <form onSubmit={e => void go(e)}>
        <div className="modal-body unsaved-work">
          <label className="field"><span>Name</span><input className="input" autoFocus spellCheck={false} value={text} onFocus={e => e.target.select()} onChange={e => setText(e.target.value)} /></label>
          <p>{wrong ?? (stem ? <>The song is <b>{file}</b> in the project {project}{rename ? '' : ', with instruments of its own'}.</> : 'What is the song\'s file called?')}</p>
        </div>
        <div className="modal-foot"><span className="grow" /><button type="button" className="btn" onClick={closeTrkDialog}>Cancel</button><button className="btn primary" disabled={!good}>{rename ? 'Rename' : 'Create'}</button></div>
      </form>
    </TrkDialog>
  );
}
function Dialogs() {
  const dialog = useTrkFiles(s => s.dialog), ask = useTrkFiles(s => s.ask), sid = useTrkFiles(s => s.sid), naming = useTrkFiles(s => s.naming), song = useTracker(s => s.song), name = useTracker(s => s.name);
  return (
    <div className="trk-dialogs" onPointerUp={e => e.stopPropagation()}>
      {dialog === 'info' && <TrkSongInfo />}
      {dialog === 'export' && <TrkExport />}
      {dialog === 'import' && sid && <TrkImport key={sid.name} name={sid.name} bytes={sid.bytes} first={sid.song} />}
      {dialog === 'name' && <TrkSongName key={naming} rename={naming === 'rename'} />}
      {dialog === 'remove' && <TrkDialog title="Delete this song?" onClose={closeTrkDialog}>
        <div className="modal-body unsaved-work"><p><b>{name}</b> goes to the Recycle Bin, with its instruments and samples. The other songs of the project stay as they are.</p></div>
        <div className="modal-foot"><span className="grow" /><button className="btn" onClick={closeTrkDialog}>Cancel</button><button className="btn primary" onClick={() => void removeTrk()}>Delete</button></div>
      </TrkDialog>}
      {ask && <TrkDialog title="Save the song first?" onClose={() => ask.answer('cancel')}>
        <div className="modal-body unsaved-work">
          <p><b>{songName(song, name)}</b> has changes that are not saved in a file. Opening {ask.what} takes its place in SidTracker: the changes would be gone.</p>
        </div>
        <div className="modal-foot"><span className="grow" /><button className="btn" onClick={() => ask.answer('cancel')}>Cancel</button><button className="btn" onClick={() => ask.answer('drop')}>Don&apos;t save</button><button className="btn primary" onClick={() => ask.answer('save')}>Save</button></div>
      </TrkDialog>}
    </div>
  );
}
