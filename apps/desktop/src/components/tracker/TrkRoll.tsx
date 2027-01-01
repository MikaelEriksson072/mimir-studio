/* SidTracker's piano roll (spec 10.10): the song drawn. A tab for each voice, whose notes are blocks on the lines of the
 * keys, the other voices' shaded behind them; a row of tools, the grid, and Quantize, which puts notes on the beat; and at
 * the foot what is marked, what can be done with it, and what the mouse does with what it points at. The blocks are
 * TrkRollGrid.tsx, and what is done to them lib/tracker-roll.ts. */
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { trkChannels, trkCountUses, trkShared, trkUniquePattern, trkVoices, type TrkSong } from '@mimir/core';
import { edit, setMuted, solo, trk, useTracker, useTrkNow } from '../../store/tracker';
import { foldFoot, footOff } from '../../lib/tracker-perform';
import {
  heardIn, howIn, rollAhead, rollBlocks, rollCopy, rollDuplicate, rollErase, rollFill, rollGrid, rollHere, rollHint, rollInstrument, rollJoin, rollMarkAll, rollNudge, rollPaste, rollQuant, rollQuantize, rollQuantized, rollSize, rowsOf, sayNotes, setTool, stepLen, useRoll, type RollTool,
} from '../../lib/tracker-roll';
import { sayBy, sayPitch } from '../../lib/tracker-fx';
import { movesHint } from '../../lib/tracker-moves';
import { fxArg, fxAt, fxErase, fxHint, fxNudge, fxShown, fxSlide, showFx, type FxItem } from '../../lib/tracker-roll-fx';
import { hideBit, rollGrids, sayLength, sayNote } from '../../lib/tracker-roll-view';
import { cellMenu } from '../../lib/tracker-scenes';
import { cmdOf, hex, isCopied, isQuiet, letFree, patternName, patternNo, pickVoice, sayMoved, sayRows, useTrkEdit, type PopAt } from '../../lib/tracker-typing';
import { trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import { Icon, type IconName } from '../../lib/icons';
import { cx } from '../../lib/util';
import { NamePattern, TrkPop } from './TrkArrange';
import { playDemo, TrkFirst, useFirst } from './TrkFirst';
import { FollowButton, FollowChip } from './TrkFollow';
import { RowCommand } from './TrkPattern';
import { FxBox, Sign } from './TrkRollFx';
import { RollGrid, useAlong, zoomers } from './TrkRollGrid';

const rectOf = (el: Element): PopAt => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
const css = (v: Record<string, string | number>) => v as React.CSSProperties;

export function TrkRoll() {
  const n = useTracker(s => trkChannels(s.song)), ch = useTracker(s => s.cursor.ch), along = useAlong();
  return (
    <section className="trk-pat trk-roll" aria-label="Piano roll" style={css({ '--c': trkColour(ch, n) })}>
      <Tabs n={n} />
      <Tools />
      <RollGrid />
      <TrkFirst />
      {along && <FollowChip />}
      <Foot />
      <FxBox />
    </section>
  );
}

// ---- the voices -----------------------------------------------------------------------------------------------------
/** A tab for each voice and one for the samples: the one that is picked is drawn in, the others are seen behind it. All stay
 *  where they are as another one is picked: what is clicked next is what was meant. */
function Tabs({ n }: { n: number }) {
  return <div className={cx('trk-rt', n > 4 && 'many')} role="group" aria-label="Voices">{Array.from({ length: n }, (_, ch) => <Tab key={ch} ch={ch} n={n} />)}<span className="trk-rt-grow" /><Where /></div>;
}
function Tab({ ch, n }: { ch: number; n: number }) {
  const on = useTracker(s => s.cursor.ch === ch), bit = 1 << ch, hide = hideBit(ch, n - 1), all = (1 << n) - 1, muted = useTracker(s => !!(s.muted & bit)), alone = useTracker(s => (s.muted & all) === (all & ~bit)), hidden = useTracker(s => !!((s.sizes.rollHide ?? 0) & hide));
  const samples = ch === n - 1, lanes = useTracker(s => s.cursor.ch === n - 1), name = trkChannelName(ch, n), mute = () => setMuted(trk().muted ^ bit), only = () => solo(ch);
  const menu = (e: React.MouseEvent) => { e.preventDefault(); trkUi.menu(e.clientX, e.clientY, [{ label: 'Mute', checked: muted, run: mute }, { label: 'Solo', checked: alone, run: only }, { sep: true }, ...cellMenu(trk().scene, ch, rectOf(e.currentTarget))]); };
  return (
    <div className={cx('trk-rt-tab', on && 'on', muted && 'muted')} style={css({ '--c': trkColour(ch, n) })} onContextMenu={menu}>
      {on ? <span className="trk-rt-eye" title={`You draw in ${name}`}><Icon name="pencil" size={14} /></span>
        : <button className={cx('trk-ph-b trk-rt-eye', hidden && 'shut')} aria-pressed={!hidden} onClick={() => rollSize('rollHide', (trk().sizes.rollHide ?? 0) ^ hide)} title={samples || lanes ? (hidden ? `Show where ${samples ? 'the samples start' : `the notes of ${name} sound`}, at the foot` : `Where ${samples ? 'the samples start' : `the notes of ${name} sound`} is shown at the foot: click to hide it`) : hidden ? `Show the notes of ${name} behind those of the voice you draw in` : `The notes of ${name} are shown shaded behind: click to hide them`} aria-label={`Show the notes of ${name}`}><Icon name={hidden ? 'eye-off' : 'eye'} size={14} /></button>}
      <button className="trk-rt-name" aria-pressed={on} aria-label={name} title={on ? `You draw in ${name}` : `Draw in ${name} (Tab: the next voice)`} onClick={() => pickVoice(ch)}><span className="w">{name}</span><span className="n">{samples ? 'S' : ch + 1}</span></button>
      <button className={cx('trk-ph-b', muted && 'mute')} aria-pressed={muted} onClick={mute} title={muted ? `${name} is silent: hear it again` : `Mute: ${name} is not heard`} aria-label={`Mute ${name}`}>M</button>
      <button className={cx('trk-ph-b trk-rt-solo', alone && 'solo')} aria-pressed={alone} onClick={only} title={alone ? 'Hear all channels again' : `Solo: ${name} alone`} aria-label={`Solo ${name}`}>S</button>
    </div>
  );
}
/** the pattern that is drawn in: which it is with its menu, where else it plays, and what of it this scene does not play */
function Where() {
  const song = useTracker(s => s.song), scene = useTracker(s => s.scene), ch = useTracker(s => s.cursor.ch), naming = useTrkEdit(s => s.naming === ch), cell = song.scenes[scene].cells[ch], p = cell && song.patterns[cell.pattern], name = trkChannelName(ch, trkChannels(song));
  const uses = useMemo(() => (cell ? trkCountUses(song).patterns[cell.pattern] : 0), [song, cell]), long = song.scenes[scene].rows, past = useMemo(() => (p && p.rows.length > long ? rollBlocks(rollHere()).filter(b => b.row >= long).length : 0), [song, scene, ch, p, long]);
  const menu = (e: React.MouseEvent) => { const at = rectOf(e.currentTarget); trkUi.menu(at.left, at.bottom + 4, cellMenu(scene, ch, at)); };
  const own = (e: React.MouseEvent) => { const r = rectOf(e.currentTarget); trkUi.menu(r.left, r.bottom + 4, [{ header: `What is drawn is heard in ${uses === 2 ? 'both' : `all ${uses}`} places` }, { label: 'Make its own copy here', icon: 'split', run: () => edit('Make a pattern its own', (s: TrkSong) => trkUniquePattern(s, scene, ch)) }]); };
  return (
    <>
      {p && <span className="trk-rt-word">Pattern</span>}
      <span className="trk-rt-p" role="group" aria-label="Pattern">
        {naming && p ? <NamePattern pattern={cell!.pattern} className="trk-rt-pat" />
          : <button className={cx('btn small trk-rt-pat', !p && 'none')} aria-haspopup="dialog" title={p && cell ? `The pattern that is drawn in: ${patternName(p, cell.pattern)}, ${sayRows(p.rows.length)}${uses > 1 ? `, used in ${uses} places` : ''}${past ? `, ${sayNotes(past)} of it after the scene's end` : ''}${cell.transpose ? `; its notes sound ${sayMoved(cell.transpose)} in this scene` : ''}. Click: another one` : 'No pattern here yet: the first note makes one. Click: choose one'}
            onClick={e => useTrkEdit.setState({ picker: { scene, ch, at: rectOf(e.currentTarget) } })}>{p && cell ? <><b>{patternNo(cell.pattern)}</b><span>{patternName(p, cell.pattern)}</span></> : <span>No pattern yet</span>}<Icon name="down" size={11} /></button>}
        <button className="btn small trk-rt-menu" aria-haspopup="menu" onClick={menu} title="What can be done with the pattern: a new one, a copy, its name and length, transpose, clear" aria-label={`Menu of ${name}`}><Icon name="more" size={13} /></button>
      </span>
      {uses > 1 && <button className="btn small ghost trk-rt-uses" aria-haspopup="menu" aria-label={`Used in ${uses} places`} title={`The pattern is used in ${uses} places of the song, and what is drawn is heard in ${uses === 2 ? 'both' : 'all'} of them. Click: a copy of its own for this one`} onClick={own}><span className="w"><span className="u">used </span>in {uses} places</span><span className="n">×{uses}</span></button>}
      {past > 0 && <span className="trk-rt-past" title={`The pattern has ${sayRows(p!.rows.length)} and the scene ${sayRows(long)}: ${past === 1 ? 'a note' : `${past} notes`} further on in it ${past === 1 ? 'is' : 'are'} not played here`}>{past === 1 ? '1 note' : `${past} notes`} after the scene's end</span>}
    </>
  );
}

// ---- the tools ------------------------------------------------------------------------------------------------------
const TOOLS: readonly { tool: RollTool; icon: IconName; text: string; title: string }[] = [
  { tool: 'draw', icon: 'pencil', text: 'Draw', title: 'Click: a note. Drag sideways: as long as you draw it. Drag a note to move it, or its right end to make it longer (Escape: back to this tool)' },
  { tool: 'paint', icon: 'brush', text: 'Paint', title: 'Drag: a note on every line of the grid, all of the same pitch' },
  { tool: 'select', icon: 'select', text: 'Select', title: 'Drag a frame round notes to mark them: they are moved, made longer, copied and deleted together (with any tool: Ctrl+drag)' },
  { tool: 'split', icon: 'scissors', text: 'Split', title: 'Click a note to cut it in two' },
  { tool: 'erase', icon: 'eraser', text: 'Erase', title: 'Click a note, or drag over several, to take them away (with any tool: the right button)' },
];
function Tools() {
  const tool = useRoll(s => s.tool), off = useTracker(footOff), whole = useRoll(s => s.whole), near = useRoll(s => s.near), asked = useTracker(s => !!s.sizes.rollBars), fx = useTracker(fxShown);
  return (
    <div className="trk-ro" role="toolbar" aria-label="Tools of the piano roll">
      <div className="trk-ro-tools" role="group" aria-label="Tool">{TOOLS.map(t => <button key={t.tool} className={cx('btn small', tool === t.tool && 'on')} aria-pressed={tool === t.tool} title={t.title} aria-label={t.text} onClick={() => setTool(t.tool)}><Icon name={t.icon} size={14} /><span>{t.text}</span></button>)}</div>
      <i className="trk-bar-sep" />
      <Grid />
      <Quantize />
      <button className={cx('btn small trk-ro-fx', fx && 'on')} aria-pressed={fx} aria-label="Effects" title={fx ? 'Effects are shown: slides, glides and vibrato over the notes, all of them in the lane under the notes, and what the wheels and knobs did. Click: hide them' : 'Show the effects: slides, glides and vibrato over the notes, all of them in a lane under the notes, and what the wheels and knobs did'} onClick={() => showFx(!fx)}><Icon name="effects" size={14} /><span>Effects</span></button>
      <span className="trk-ro-grow" />
      <FollowButton className="btn small" />
      <div className="trk-ro-zoom">
        <button className="icon-btn" title={whole ? 'Zoom out: all of the scene is seen already' : 'Zoom out: more of the scene is seen (Ctrl+wheel)'} aria-label="Zoom out" disabled={whole} onClick={() => zoomers.by(-1)}><Icon name="zoomout" size={16} /></button>
        <button className="icon-btn" title={near ? 'Zoom in: the notes are as large as they can be' : 'Zoom in: the notes are larger (Ctrl+wheel)'} aria-label="Zoom in" disabled={near} onClick={() => zoomers.by(1)}><Icon name="zoomin" size={16} /></button>
      </div>
      <button className={cx('btn small trk-ro-side trk-ro-whole', whole && asked && 'on')} aria-pressed={whole} aria-label="Whole scene" disabled={whole && !asked} title={!whole ? 'See all of the scene at once' : asked ? 'All of the scene is seen: click for as much of it as is easy to draw in' : 'All of the scene is seen'} onClick={() => rollSize('rollBars', whole ? 0 : 1000)}><Icon name="wide" size={14} /><span>Whole scene</span></button>
      <button className={cx('btn small trk-ro-side', !off && 'on')} aria-pressed={!off} aria-label="Show the instrument" title={off ? 'Show the instrument that is picked, to shape its sound (F7)' : 'Fold the instrument away (F7)'} onClick={() => foldFoot(!off)}><Icon name="sliders" size={14} /><span>Instrument</span></button>
    </div>
  );
}
/** the lines the notes are drawn on: side by side where there is room, else in a list */
function Grid() {
  const song = useTracker(s => s.song), sizes = useTracker(s => s.sizes), now = rollGrid({ song, sizes }), of = rollGrids(song.beat, song.bar), name = of.find(g => g.rows === now)?.name ?? '';
  const pick = (rows: number) => rollSize('rollGrid', rows);
  return (
    <>
      <span className="trk-ro-word">Grid</span>
      <div className={cx('trk-seg trk-ro-grid', of.length > 4 && 'many')} role="group" aria-label="Grid">{of.map(g => <button key={g.rows} className={cx(g.rows === now && 'on')} aria-pressed={g.rows === now} title={`Notes are drawn, moved and cut on ${g.rows === 1 ? 'every row' : `every ${g.rows} rows`}. Held down while you draw, Alt goes by single rows`} onClick={() => pick(g.rows)}>{g.name}</button>)}</div>
      <button className="btn small trk-ro-gridb" aria-haspopup="menu" title="The grid: the lines notes are drawn, moved and cut on. Held down while you draw, Alt goes by single rows" onClick={e => { const r = rectOf(e.currentTarget); trkUi.menu(r.left, r.bottom + 4, of.map(g => ({ label: g.name, checked: g.rows === now, run: () => pick(g.rows) }))); }}><span>Grid</span>{name}<Icon name="down" size={11} /></button>
    </>
  );
}
/** Notes put on the beat: at once on the grid that was used last, or on one that is chosen from what each would do. */
function Quantize() {
  const song = useTracker(s => s.song), sizes = useTracker(s => s.sizes), now = rollQuant({ song, sizes }), name = rollGrids(song.beat, song.bar).find(g => g.rows === now)?.name ?? '', [at, setAt] = useState<PopAt | null>(null), arrow = useRef<HTMLButtonElement>(null);
  return (
    <>
      <span className="trk-ro-q">
        <button className="btn small" title={`Quantize: notes that stand beside the beat are put on the nearest line of ${name.toLowerCase()} (Ctrl+Q). The marked ones when they are several, else all of the voice's in this scene`} aria-label={`Quantize to ${name}`} onPointerEnter={() => rollAhead(now)} onPointerLeave={() => rollAhead(null)} onClick={() => rollQuantize()}><Icon name="magnet" size={14} /><span>Quantize</span><small>{name}</small></button>
        <button ref={arrow} className="btn small" aria-label="Quantize to…" aria-haspopup="dialog" aria-expanded={!!at} title="Choose which lines the notes are put on" onClick={e => { rollAhead(null); if (!at) letFree(); setAt(at ? null : rectOf(e.currentTarget.parentElement!)); }}><Icon name="down" size={11} /></button>
      </span>
      {at && <QuantizeBox at={at} from={arrow} onClose={() => { rollAhead(null); setAt(null); }} />}
    </>
  );
}
function QuantizeBox({ at, from, onClose }: { at: PopAt; from: React.RefObject<HTMLElement | null>; onClose: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  const song = useTracker(s => s.song), scene = useTracker(s => s.scene), cursor = useTracker(s => s.cursor), marked = useRoll(s => s.at), last = rollQuant({ song, sizes: trk().sizes }), of = rollGrids(song.beat, song.bar);
  const h = rollHere({ song, scene, cursor }), all = h.pattern < 0 ? 0 : rollBlocks(h).filter(b => b.row < h.long).length, some = marked.length > 1, [hot, setHot] = useState(last);
  const what = of.map(g => { const q = all ? rollQuantized(g.rows, h, marked) : null; return { ...g, moved: q?.moved ?? 0, left: q?.left ?? 0 }; });
  const show = (rows: number) => { if (hot !== rows) setHot(rows); rollAhead(rows); }, go = (rows: number) => { rollQuantize(rows); onClose(); };
  const key = (e: React.KeyboardEvent) => {
    const i = of.findIndex(g => g.rows === hot), by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    // (the one that is chosen has the keys: Enter is for what is said to be chosen)
    if (by) { const to = (i + by + of.length) % of.length; show(of[to].rows); (list.current?.children[to] as HTMLElement | undefined)?.focus(); } else if (e.key === 'Enter' || e.key === ' ') go(hot); else return;
    e.preventDefault();
  };
  return (
    <TrkPop at={at} from={from} label="Quantize" className="trk-rq" onClose={onClose} onKey={key}>
      <h5>Put notes on the beat</h5>
      <p>{!all ? `${trkChannelName(h.ch, trkChannels(song))} has no notes in this scene yet` : some ? `The ${marked.length} marked notes` : all === 1 ? `The one note of ${trkChannelName(h.ch, trkChannels(song))}` : `All ${all} notes of ${trkChannelName(h.ch, trkChannels(song))}. Mark some first to move only those`}</p>
      <div ref={list} role="listbox" aria-label="The lines the notes are put on">
        {what.map(g => <button key={g.rows} role="option" aria-selected={g.rows === last} className={cx(g.rows === hot && 'hot', !g.moved && 'none')} disabled={!all} onFocus={() => show(g.rows)} onPointerEnter={() => show(g.rows)} onPointerLeave={() => rollAhead(null)} onClick={() => go(g.rows)}>
          <b>{g.name}</b><span>{g.moved ? `${sayNotes(g.moved)} ${g.moved === 1 ? 'moves' : 'move'}` : g.left ? 'nothing can move' : 'all stand right'}{g.left > 0 && <small>, {g.left === 1 ? '1 stays' : `${g.left} stay`}</small>}</span></button>)}
      </div>
      <p className="low">A note goes to the nearest line, and one that went on to the next note still does. One stays where another note has the line already. Ctrl+Q does the same again.</p>
    </TrkPop>
  );
}

// ---- the foot -------------------------------------------------------------------------------------------------------
type Press = (e: React.MouseEvent) => void;
/** two buttons for less and more; `short`: its name where there is little room */
function Pair({ label, short, down, up, onDown, onUp, text }: { label: string; short?: string; down: string; up: string; onDown: Press; onUp: Press; text?: string }) {
  return <span className="trk-rl-pair"><span className="w">{label}</span>{short && <span className="n" aria-hidden="true">{short}</span>}<button className="icon-btn" title={down} aria-label={down} onClick={onDown}><Icon name="minus" size={12} /></button>{text !== undefined && <b>{text}</b>}<button className="icon-btn" title={up} aria-label={up} onClick={onUp}><Icon name="plus" size={12} /></button></span>;
}
/** What is marked and what can be done with it, or how long the next note is; at the end what the mouse does with what is
 *  under it. Once something is done that wants saying, that is said here. */
function Foot() {
  const song = useTracker(s => s.song), scene = useTracker(s => s.scene), cursor = useTracker(s => s.cursor), at = useRoll(s => s.at), fx = useRoll(s => s.fx), said = useRoll(s => s.said), h = rollHere({ song, scene, cursor }), n = trkChannels(song), first = useFirst(), effect = at.length ? null : fxAt(fx, h);
  const plays = useTrkNow(s => s.mode === 'song'), demo = useTracker(s => !s.dirty), quiet = plays && isQuiet(song) && !first;
  return (
    <>
      <div className="trk-rl trk-rf" style={css({ '--c': trkColour(h.ch, n) })}>
        {quiet ? <><span className="trk-rl-note" role="status">No notes yet, so nothing is heard. Draw some as it plays</span>{demo && <button className="btn small" title="Opens the demo song and starts it" onClick={playDemo}>Play the demo song</button>}</>
          : said?.acts.length ? <><FootText className="trk-rf-said" text={said.text} said />{said.acts.map(a => <button key={a.label} className="btn small" title={a.title} onClick={a.run}>{a.label}</button>)}</>
            : <>{at.length ? <Marked h={h} at={at} /> : effect ? <Picked h={h} e={effect} /> : <Next h={h} name={trkChannelName(h.ch, n)} />}{said ? <FootText className="trk-rf-hint said" text={said.text} said /> : <Hint />}</>}
      </div>
      {said && !quiet && <div className="trk-rsay" aria-hidden="true">{said.text}</div>}
    </>
  );
}
/** A text in the foot has room for two lines. One that needs more is not cut off: what was said is shown over the notes
 *  then, and what the mouse does is not said. */
function FootText({ text, className, said }: { text: string; className: string; said?: boolean }) {
  const own = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const e = own.current!, foot = e.closest('.trk-rf')!, fit = () => foot.classList.toggle('tight', e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1), room = new ResizeObserver(fit);
    fit(); room.observe(e);
    return () => { room.disconnect(); foot.classList.remove('tight'); };
  }, [text]);
  return <span ref={own} className={className} role={said ? 'status' : undefined} title={text}>{text}</span>;
}
const BARS_HINT = 'Click: play and write from here. Right button: to here. Double-click: play it';
function Hint() {
  const tool = useRoll(s => s.tool), over = useRoll(s => s.over), len = useRoll(s => s.len), hit = useRoll(s => s.hit), at = useRoll(s => s.at), grip = useRoll(s => s.grip), lane = useRoll(s => s.lane), moves = useRoll(s => s.moves), bars = useRoll(s => s.bars), text = bars ? BARS_HINT : movesHint(moves, tool) || fxHint({ grip, lane, tool }, rollHere()) || rollHint({ tool, over, len, hit, at }, rollHere());
  return <FootText className="trk-rf-hint" text={text} />;
}
/** nothing is marked: the next note's sound and how long it is, and what was copied */
function Next({ h, name }: { h: ReturnType<typeof rollHere>; name: string }) {
  const len = useRoll(s => s.len), hit = useRoll(s => s.hit), clip = useTrkEdit(s => isCopied(s, h.samples)), notes = useTrkEdit(s => !!s.notes), sound = useTracker(s => (h.samples ? s.song.samples[s.sample - 1] : s.song.instruments[s.ins - 1])?.name ?? ''), { beat, bar } = h.song, some = h.pattern >= 0 && heardIn(h.song, h.scene)[h.ch].some(n => n.row >= 0);
  const text = h.samples ? (hit ? sayLength(hit, beat, bar) : 'all of it') : sayLength(len || beat, beat, bar);
  return (
    <>
      <span className="trk-rl-at">{name}</span>
      {sound && <span className="trk-rf-snd" title={`The sound of the next note, ${sound}: click another one in the list to change it`}>{sound}</span>}
      <Pair label="Next note" text={text} down="The next note shorter (Shift+←)" up="The next note longer (Shift+→)" onDown={() => stepLen(-1)} onUp={() => stepLen(1)} />
      {clip && <button className="btn small" title={`What was copied${notes ? ', its first note' : ''} at the line (Ctrl+V)`} onClick={() => rollPaste()}>Paste</button>}
      {some && <button className="btn small" title="Mark all the notes of the voice (Ctrl+A)" onClick={rollMarkAll}>Mark all</button>}
    </>
  );
}
/** An effect is picked: a slide's end and how long it is, or the command of its row. */
function Picked({ h, e }: { h: ReturnType<typeof rollHere>; e: FxItem }) {
  const { beat, bar } = h.song, slide = e.cmd <= 2 ? fxSlide(h, e) : null, grid = rollGrid(), step = sayLength(grid, beat, bar);
  return (
    <>
      <span className={cx('trk-rl-at trk-rf-fx', trkShared(e.cmd) && 'all')} aria-live="polite"><Sign cmd={e.cmd} arg={e.arg} />{slide && <>{cmdOf(e.cmd)?.name}<small>{sayPitch(slide.from)} to {sayPitch(slide.to)}</small></>}</span>
      {slide ? <>
        <Pair label="Pitch" short="↕" text={sayBy(slide.by)} down="It ends a semitone lower (↓), an octave with Shift" up="It ends a semitone higher (↑), an octave with Shift" onDown={k => fxNudge({ up: -1, big: k.shiftKey })} onUp={k => fxNudge({ up: 1, big: k.shiftKey })} />
        <Pair label="Length" short="↔" text={sayLength(e.last - e.row + 1, beat, bar)} down={`Shorter by ${step} (Shift+←)`} up={`Longer by ${step} (Shift+→)`} onDown={() => fxNudge({ longer: -grid })} onUp={() => fxNudge({ longer: grid })} />
      </> : <RowCommand r={h.rows[e.row] ?? null} place={{ pattern: h.pattern, row: e.row }} set={v => fxArg(e.row, v)} />}
      <span className="trk-rl-do"><button className="btn small" title="Take the effect away (Delete, or the right button)" aria-label="Delete" onClick={() => fxErase(e)}><Icon name="trash" size={13} /><span className="w">Delete</span></button></span>
    </>
  );
}
function Marked({ h, at }: { h: ReturnType<typeof rollHere>; at: readonly number[] }) {
  const picked = useTracker(s => (h.samples ? s.sample : s.ins)), of = h.samples ? h.song.samples : h.song.instruments, blocks = rollBlocks(h).filter(b => at.includes(b.row)), one = blocks.length === 1 ? blocks[0] : null, sounds = [...new Set(blocks.map(b => b.ins))], { beat, bar } = h.song, kind = h.samples ? 'sample' : 'instrument';
  if (!blocks.length) return null;
  const grid = rollGrid(), step = sayLength(grid, beat, bar), other = of[picked - 1] && (sounds.length > 1 || sounds[0] !== picked), n = blocks.length, them = n === 1 ? 'it' : 'them';
  const rows = one ? rowsOf(one, howIn(h.song, h.scene, h.ch)) : 0, fx = fxShown();
  return (
    <>
      <span className="trk-rl-at" aria-live="polite">{one ? (h.samples && one.note === 49 ? 'Sample' : sayNote(one.note + h.moved)) : `${n} notes`}{one && <small title={one.open ? 'It sounds on into what is played next. Pull its end back to end it here' : undefined}>{sayLength(rows, beat, bar)}{one.open && ' and on'}</small>}</span>
      <span className="trk-rf-snd" title={sounds.map(i => `${hex(i)} ${of[i - 1]?.name ?? 'is not there'}`).join('\n')}>{sounds.length === 1 ? of[sounds[0] - 1]?.name || `No ${kind} ${sounds[0]}` : `${sounds.length} ${kind}s`}</span>
      {other && <button className="btn small trk-rf-give" title={`Give ${them} the ${kind} that is picked: ${hex(picked)} ${of[picked - 1].name}`} onClick={() => rollInstrument(picked)}><span className="w">Give {them} {of[picked - 1].name || `${kind} ${picked}`}</span><span className="n">→ {hex(picked)}</span></button>}
      <span className="trk-rl-do">
        <button className="btn small" title={`Take ${them} away (Delete${n === 1 ? ', or the right button' : ''})`} aria-label="Delete" onClick={() => rollErase()}><Icon name="trash" size={13} /><span className="w">Delete</span></button>
        <button className="btn small" title={`${n === 1 ? 'The note' : 'The notes'} once more right after, in the same place of the beat (Ctrl+D)`} aria-label="Duplicate" onClick={() => rollDuplicate()}><Icon name="copy" size={13} /><span className="w">Duplicate</span></button>
      </span>
      <Pair label={h.samples ? 'Note' : 'Pitch'} short="↕" down={h.samples ? 'Play it a semitone lower' : 'A semitone down (↓), an octave with Shift'} up={h.samples ? 'Play it a semitone higher' : 'A semitone up (↑), an octave with Shift'} onDown={e => rollNudge(h.samples ? { pitch: -1 } : { up: e.shiftKey ? -12 : -1 })} onUp={e => rollNudge(h.samples ? { pitch: 1 } : { up: e.shiftKey ? 12 : 1 })} />
      <Pair label="Length" short="↔" down={`Shorter by ${step} (Shift+←)`} up={`Longer by ${step} (Shift+→)`} onDown={() => rollNudge({ longer: -grid })} onUp={() => rollNudge({ longer: grid })} />
      {one ? <RowCommand r={h.rows[one.row] ?? null} place={{ pattern: h.pattern, row: one.row }} set={fx ? v => fxArg(one.row, v) : undefined} />
        : <span className="trk-rl-do"><button className="btn small" title="One note from where the first begins to where the last ends" onClick={rollJoin}>Join</button><button className="btn small" title="Each note as long as to the next one, the voice's last one to the end" onClick={rollFill}>Fill gaps</button><button className="btn small trk-rf-copy" title="Copy (Ctrl+C); Ctrl+V puts the first of them at the line" onClick={() => void rollCopy()}>Copy</button></span>}
    </>
  );
}
