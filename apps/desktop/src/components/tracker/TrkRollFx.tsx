/* What is drawn of the effects in the piano roll (SidTracker, spec 10.10): over the notes the way the pitch takes, with its
 * knobs; under them the lane, where each effect has its sign; and the box that opens from a sign, where what it does is
 * drawn and set, each in its own way. What the mouse does is lib/tracker-roll-fx.ts, the signs and the ways are
 * lib/tracker-fx.ts. */
import React, { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { CMD, NOTE_MAX, TRK_ATTACK_MS, TRK_DECAY_MS, trkBpm, trkChannels, trkClock, trkFrame, trkShared, WAVE, type TrkHeard, type TrkInstrument, type TrkRollIn } from '@mimir/core';
import { editDone, useTracker } from '../../store/tracker';
import { clamp, cutoffHz, envPath, envPlaces, envY, filterDb, gripStep, hzText, pickWave, registerOf, timeText, waveKind, wavePath, WAVES } from '../../lib/tracker-draw';
import { fxLines, fxSign, swingWay } from '../../lib/tracker-fx';
import { trackerKey } from '../../lib/tracker-keys';
import { howIn, own, rollBlocks, rollHere, useRoll, type RollHere } from '../../lib/tracker-roll';
import { covers, fxArg, fxAt, fxBeside, fxErase, fxItems, fxNudge, fxPage, fxShown, fxSlide, glideFrom, glideNow, glideSet, gripsNow, laneItems, newFx, sayFx, semisNow, signIn, slideSet, type FxItem } from '../../lib/tracker-roll-fx';
import { sayLength } from '../../lib/tracker-roll-view';
import { cmdOf, hex, sayMs, type PopAt } from '../../lib/tracker-typing';
import { trkChannelName, trkColour } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { TrkPop } from './TrkArrange';
import { Chip, Handle, Plot, WaveGlyph, type HandleProps } from './TrkHandles';

/** px: how high the lane is (tracker-fx.css) */
export const FX_LANE = 26;
const css = (v: Record<string, string | number>) => v as React.CSSProperties;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const useHere = (): RollHere => { const song = useTracker(s => s.song), scene = useTracker(s => s.scene), cursor = useTracker(s => s.cursor); return rollHere({ song, scene, cursor }); };

/** an effect's sign, drawn from its value */
export const Sign = memo(function Sign({ cmd, arg, size = 16 }: { cmd: number; arg: number; size?: number }) {
  return <svg className="trk-fxs" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true"><SignPaths cmd={cmd} arg={arg} /></svg>;
});
function SignPaths({ cmd, arg }: { cmd: number; arg: number }) {
  const s = fxSign(cmd, arg);
  return <>{s.faint && <path className="faint" d={s.faint} />}{s.fill && <path className="fill" d={s.fill} />}{s.line && <path d={s.line} />}</>;
}

// ---- over the notes -------------------------------------------------------------------------------------------------
/** The pitch of the voice's notes where it is not the note's own: on its way there, standing still beside it, and waved by a
 *  vibrato. */
export function Ways({ list, px, h, rows, lines, how }: { list: TrkHeard[]; px: number; h: number; rows: number; lines: number; how: TrkRollIn }) {
  const clock = useTracker(s => s.song.clock), here = useHere(), picked = fxAt(useRoll(s => s.fx), here);
  const all = useMemo(() => {
    const path = (way: readonly (readonly [number, number])[]) => way.map(([x, n], i) => `${i ? 'L' : 'M'}${(x * px).toFixed(1)} ${((NOTE_MAX - n + 0.5) * h).toFixed(1)}`).join('');
    return list.flatMap((n, i) => (n.bends.length || n.swings.length ? [{ i, n, lines: fxLines(n, clock).map(l => ({ ...l, d: path(l.way) })), swings: n.swings.filter(s => s.at < n.to - 1e-6).map(s => ({ row: s.row, d: swingWay(n, s, clock, how.each?.[s.row] ?? how.frames ?? 6, px, h).d })) }] : []));
  }, [list, px, h, clock, how]);
  if (!all.length) return null;
  return (
    <svg className="trk-fw" width={rows * px} height={lines * h} aria-hidden="true">
      {all.map(({ i, n, lines: ls, swings }) => (
        <g key={i} className={n.round > 0 ? 'again' : undefined}>
          {ls.map((l, j) => <path key={`u${j}`} className="u" d={l.d} />)}{swings.map((s, j) => <path key={`v${j}`} className="u" d={s.d} />)}
          {ls.map((l, j) => <path key={j} className={cx(l.still && 'still', l.after && 'after', picked && covers(n.bends[l.bend], picked) && 'on')} d={l.d} />)}
          {swings.map((s, j) => <path key={`w${j}`} className={cx('wave', picked?.row === s.row && 'on')} d={s.d} />)}
        </g>
      ))}
    </svg>
  );
}
/** The knobs that are taken hold of: the slides' ends always, and all of the note's that is pointed at, marked or has the
 *  picked effect. What is not there yet is drawn as an outline. */
export function Knobs({ px, h, rows, lines }: { px: number; h: number; rows: number; lines: number }) {
  const at = useRoll(s => s.at), fx = useRoll(s => s.fx), grip = useRoll(s => s.grip), able = useRoll(s => s.tool === 'draw' || s.tool === 'select'), over = useRoll(s => (s.over && (s.over.on === 'note' || s.over.on === 'end') ? s.over.i : s.grip?.i ?? s.by)), here = useHere();
  const all = here.samples ? [] : gripsNow(here, able ? { at, fx } : { at: [], fx: -1 }, able ? over : -1, px, h), none = here.rows;
  if (!all.length) return null;
  return (
    <svg className="trk-fw knobs" width={rows * px} height={lines * h} aria-hidden="true">
      {all.map(g => {
        const n = own(here)[g.i], hot = grip?.kind === g.kind && grip.i === g.i && grip.k === g.k, bare = g.kind === 'new' || (g.kind === 'glide' && g.k < 0 && none[n.row]?.cmd !== CMD.glide);
        return (
          <g key={`${g.kind} ${g.i} ${g.k}`} className={cx('trk-fk', g.kind, hot && 'hot', bare && 'bare', n.round > 0 && 'again')} data-grip={g.kind} transform={`translate(${g.x.toFixed(1)} ${g.y.toFixed(1)})`}>
            {g.kind === 'new' && <path className="way" d="M-9.5 5.5L-3 1.5" />}{g.kind === 'glide' && bare && <path className="way" d="M4 0H10.5" />}
            <circle r={hot ? 5 : g.kind === 'start' ? 3 : 4} />
          </g>
        );
      })}
    </svg>
  );
}
/** what is said beside what is drawn, kept inside of what is seen */
export function FxTip({ px, h }: { px: number; h: number }) {
  const tip = useRoll(s => s.tip), box = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const e = box.current, view = e?.closest('.trk-rv-scroll')?.getBoundingClientRect();
    if (!e || !view) return;
    e.style.transform = '';
    const r = e.getBoundingClientRect(), x = r.right > view.right - 6 ? -(r.width + 24) : 0, y = r.top < view.top + 22 ? r.height + 2 * h : 0;
    if (x || y) e.style.transform = `translate(${x}px, ${y}px)`;
  });
  return tip && <b ref={box} className="trk-fx-tip" style={{ left: tip.x * px + 12, top: (NOTE_MAX - tip.note) * h - 22 }}>{tip.text}</b>;
}

// ---- the lane -------------------------------------------------------------------------------------------------------
/** The px a value beside a sign takes, with some between it and the next sign: it must not look like that one's. */
const wide = (text: string): number => text.length * 5.9 + 8;
/** The lane under the notes: a sign on the row of each effect, a slide as long as it goes on; beside it the value, and a
 *  line to where it holds. What is for more than the voice is not in the voice's colour. */
export function Lane({ px, rows, beat, scroller, press }: { px: number; rows: number; beat: number; scroller: React.RefObject<HTMLDivElement | null>; press: React.HTMLAttributes<HTMLDivElement> }) {
  const h = useHere(), fx = useRoll(s => s.fx), items = laneItems(h, fx), lane = useRoll(s => s.lane), held = useRoll(s => s.held), tool = useRoll(s => s.tool), size = h.rows.length || h.long, box = useRef<HTMLDivElement>(null);
  useEffect(() => fxPage((row, near) => {
    const e = box.current?.getBoundingClientRect(), v = scroller.current?.getBoundingClientRect(), here = rollHere(), n = here.rows.length || here.long;
    if (!e || !v) return null;
    // (in the round of the pattern that is nearest, of those in the view)
    const all = range(Math.ceil(here.long / n)).map(k => row + k * n).filter(x => x < here.long), seen = all.filter(x => e.left + x * px > v.left && e.left + x * px < v.right - 12), x = (seen.length ? seen : all).reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a), seen[0] ?? all[0] ?? 0), left = clamp(e.left + x * px, v.left, v.right - 20);
    return { left, right: left + Math.max(16, px), top: e.top, bottom: e.bottom };
  }), [px, scroller]);
  const free = lane && lane.item < 0 && !held && tool !== 'erase' && !items.some(e => e.row <= lane.row && e.last >= lane.row) ? lane : null;
  return (
    <div ref={box} className={cx('trk-fx-lane', !items.length && 'none')} role="group" aria-label={`Effects of ${trkChannelName(h.ch, trkChannels(h.song))}`} data-hand={tool === 'erase' ? 'erase' : lane && lane.item >= 0 ? (held ? 'held' : 'move') : undefined} style={css({ '--beat': `${beat * px}px` })} {...press}>
      <svg width={rows * px} height={FX_LANE} role="presentation">
        {range(Math.ceil(rows / size)).flatMap(k => items.map((e, i) => {
          const at = e.row + k * size, next = Math.min(rows, (items[i + 1]?.row ?? size) + k * size) * px;
          return at < rows ? <Item key={`${k} ${e.row}`} e={e} x={at * px} px={px} next={next} hold={Math.min(rows, e.to + k * size) * px} again={k > 0} on={fx >= e.row && fx <= e.last} hot={lane?.item === e.row && !held} text={fxBeside(h, e)} says={sayFx(h, e)} round={k} /> : null;
        }))}
        {free && <g className="trk-fx-new"><rect x={free.x * px + 0.5} y={3.5} width={Math.max(13, px - 1)} height={FX_LANE - 7} rx={3} /><path d={`M${free.x * px + 0.5 + Math.max(13, px - 1) / 2} ${FX_LANE / 2 - 4}v8m-4 -4h8`} /></g>}
      </svg>
      {!items.length && !lane && <span>Click for an effect: {h.samples ? 'volume, a cut, speed' : 'a slide, vibrato, the filter…'}</span>}
    </div>
  );
}
interface ItemProps { e: FxItem; x: number; px: number; next: number; hold: number; again: boolean; on: boolean; hot: boolean; text: string; says: string; round: number }
const Item = memo(function Item({ e, x, px, next, hold, again, on, hot, text, says, round }: ItemProps) {
  const slide = e.cmd === CMD.up || e.cmd === CMD.down, w = slide ? Math.max(3, (e.last - e.row + 1) * px - 1) : signIn(next - x), end = x + (w || 3), mid = FX_LANE / 2, fits = !!text && next - end > wide(text), line = end + (fits ? wide(text) : 4), up = e.cmd === CMD.up;
  return (
    <g className={cx('trk-fxi', trkShared(e.cmd) && 'all', again && 'again', on && 'on', hot && 'hot')} data-fx={e.row} data-round={round} role="img" aria-label={`${cmdOf(e.cmd)?.name}, row ${e.row}: ${says}`}>
      <rect className="back" x={x - 1} y={2.5} width={Math.max(5, w + 2)} height={FX_LANE - 5} rx={3.5} />
      {slide && w >= 11 ? <><rect className="run" x={x + 0.5} y={4.5} width={w - 1} height={FX_LANE - 9} rx={2.5} /><path d={`M${x + 3.5} ${up ? 18 : 8}L${end - 4} ${up ? 8 : 18}m-5 0h5v${up ? 5 : -5}`} /></>
        : w && !slide ? <g transform={`translate(${x} ${mid - w / 2}) scale(${w / 16})`}><SignPaths cmd={e.cmd} arg={e.arg} /></g> : <path className="bar" d={`M${x + 1.5} 6V${FX_LANE - 6}`} />}
      {fits && <text x={end + 4} y={mid + 3.5}>{text}</text>}
      {!slide && hold > x + px + 1 && Math.min(hold, next) - line > 6 && <path className="hold" d={`M${line} ${mid}H${Math.min(hold, next) - 3}`} />}
    </g>
  );
});

// ---- the box --------------------------------------------------------------------------------------------------------
/** The box of the picked effect, where it is open. */
export function FxBox() {
  const at = useRoll(s => s.box), fx = useRoll(s => s.fx), h = useHere(), e = fxAt(fx, h);
  return at && e && fxShown() ? <Box key={`${e.cmd <= CMD.down ? 'slide' : e.cmd}`} at={at} h={h} e={e} /> : null;
}
function Box({ at, h, e }: { at: PopAt; h: RollHere; e: FxItem }) {
  // (← and → are for the knob in the picture: it has the keys as the box opens, and after a press on something else in it)
  const box = useRef<HTMLDivElement>(null), knob = () => { const k = box.current?.querySelector<SVGElement>('.trk-h'); k?.focus({ preventScroll: true }); return !!k; };
  useEffect(() => { const f = requestAnimationFrame(knob); return () => cancelAnimationFrame(f); }, []);
  const close = () => useRoll.setState({ box: null }), { name } = cmdOf(e.cmd)!, n = trkChannels(h.song);
  const key = (k: React.KeyboardEvent) => {
    const up = k.key === 'ArrowUp' ? 1 : k.key === 'ArrowDown' ? -1 : 0, button = (k.target as HTMLElement).closest('button');
    // (what is set here is heard as the song plays, and put back as anywhere)
    if (((k.ctrlKey || k.metaKey) && /^[zy]$/i.test(k.key)) || (k.key === ' ' && !button)) { trackerKey(k); return; }
    if (k.ctrlKey || k.metaKey || k.altKey) return;
    if (up) fxNudge({ up, big: k.shiftKey }); else if (k.key === 'Delete' || k.key === 'Backspace') fxErase(e); else if (k.key === 'Enter' && !button) close(); else return;
    k.preventDefault();
  };
  return (
    <TrkPop at={at} label={name} className="trk-fxb" onClose={close} onKey={key}>
      <div className="trk-ppop-head" style={css({ '--c': trkShared(e.cmd) ? 'var(--fg-2)' : trkColour(h.ch, n) })}>
        <Sign cmd={e.cmd} arg={e.arg} />
        <button className="btn small ghost" aria-haspopup="dialog" title="Another effect in its place" onClick={k => newFx(e.row, rectOf(k.currentTarget))}>{name}<Icon name="down" size={11} /></button>
        <span /><code title="As the pattern has it, in Edit">{hex(e.cmd, 1)}{hex(e.arg)}</code>
        <button className="icon-btn" title="Take it away (Delete)" aria-label="Take it away" onClick={() => fxErase(e)}><Icon name="trash" size={13} /></button>
      </div>
      <div ref={box} className="trk-fxb-in" onPointerUp={k => { if (knob()) k.stopPropagation(); }} style={css({ '--ink': trkShared(e.cmd) ? 'var(--accent-hi)' : trkColour(h.ch, n) })}><Setting h={h} e={e} /></div>
    </TrkPop>
  );
}
const rectOf = (el: Element): PopAt => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }; };
type SetProps = { h: RollHere; e: FxItem; set: (arg: number) => void };
/** what an effect is set with: each has a picture of what it does */
function Setting({ h, e }: { h: RollHere; e: FxItem }) {
  // (what is held is worked out from how it was as it was taken hold of, and set in what there is now)
  const p = { h, e, set: (arg: number) => { const v = clamp(Math.round(arg), 0, 255); if (v !== fxAt(e.row)?.arg) fxArg(e.row, v); } };
  switch (e.cmd) {
    case CMD.up: case CMD.down: return <SlideBox {...p} />;
    case CMD.glide: return <GlideBox {...p} />;
    case CMD.vibrato: return <VibratoBox {...p} />;
    case CMD.ad: case CMD.sr: return <EnvelopeBox {...p} />;
    case CMD.wave: return <WaveBox {...p} />;
    case CMD.pulse: return <PulseBox {...p} />;
    case CMD.cutoff: case CMD.filter: return <FilterBox {...p} />;
    case CMD.late: case CMD.cut: return <FramesBox {...p} />;
    case CMD.volume: return <VolumeBox {...p} />;
    default: return <SpeedBox {...p} />;
  }
}
/** a handle of the box: Delete and the right button take the effect away, as in the lane */
const Knob = (p: Omit<HandleProps, 'remove'>) => <Handle {...p} remove={() => { const e = fxAt(useRoll.getState().fx); if (e) fxErase(e); }} />;
const Says = ({ children }: { children: React.ReactNode }) => <p className="trk-fxb-says">{children}</p>;
/** a row of choices with a word before them */
function Of<T extends number>({ word, of, now, name, title, set }: { word: string; of: readonly T[]; now: number; name: (v: T) => string; title: (v: T) => string; set: (v: T) => void }) {
  return <div className="trk-fxb-of" role="group" aria-label={word}><span>{word}</span>{of.map(v => <Chip key={v} on={v === now} title={title(v)} onClick={() => set(v)}>{name(v)}</Chip>)}</div>;
}
const semis = (n: number): string => `${n} semitone${n === 1 ? '' : 's'}`;
const SEMIS = [1, 2, 3, 4, 5, 7, 12] as const;
/** a slide: which way, how far, and over how long */
function SlideBox({ h, e, set }: SetProps) {
  const s = fxSlide(h, e), { beat, bar } = h.song, up = e.cmd === CMD.up;
  // (nothing sounds there: only its speed is to be set)
  if (!s) return <><Says>No note sounds here, so it is not heard</Says><label className="trk-fxb-range">Speed<input type="range" min={1} max={255} value={e.arg} onChange={x => set(Number(x.target.value))} onBlur={editDone} /></label></>;
  const by = Math.abs(s.by), longs = [...new Set([1, beat / 2, beat, 2 * beat, bar])].filter(n => Number.isInteger(n)).slice(0, 4);
  return (
    <>
      <Says><b>{sayFx(h, e)}</b>{semis(Number(by.toFixed(1)))} {up ? 'up' : 'down'} in {sayMs(s.frames * 1000 * trkFrame(h.song) / trkClock(h.song))}</Says>
      <div className="trk-fxb-of" role="group" aria-label="Which way"><span>Way</span><Chip on={up} title="The pitch rises" onClick={() => { if (!up) slideSet({ by }); }}>Up</Chip><Chip on={!up} title="The pitch falls" onClick={() => { if (up) slideSet({ by: -by }); }}>Down</Chip></div>
      <Of word="How far" of={SEMIS} now={semisNow(h, e, SEMIS)} name={String} title={v => `${semis(v)} ${up ? 'up' : 'down'}`} set={v => slideSet({ by: up ? v : -v })} />
      <Of word="How long" of={longs} now={e.last - e.row + 1} name={n => sayLength(n, beat, bar)} title={n => `Over ${sayLength(n, beat, bar)}`} set={rows => slideSet({ rows })} />
      <p className="low">Or drag its end over the notes. Alt: between them</p>
    </>
  );
}
/** a glide: how long it takes to come to its note */
function GlideBox({ h, e, set }: SetProps) {
  const s = fxSlide(h, e), hand = glideFrom(h, e.row) !== null, { beat, bar } = h.song, longs = [...new Set([0, 1, beat / 2, beat])].filter(n => Number.isInteger(n));
  return (
    <>
      <Says>{s ? <><b>{sayFx(h, e)}</b></> : hand ? <><b>At once</b>The note goes on in another pitch, with no attack of its own</> : 'There is no other note right before this one that it could come from'}</Says>
      {hand ? <Of word="Takes" of={longs} now={glideNow(h, e, longs)} name={n => (n ? sayLength(n, beat, bar) : 'at once')} title={n => (n ? `The pitch is there after ${sayLength(n, beat, bar)}` : 'The new pitch from the first frame')} set={glideSet} />
        : <label className="trk-fxb-range">Speed<input type="range" min={0} max={255} value={e.arg} onChange={x => set(Number(x.target.value))} onBlur={editDone} /></label>}
      {hand && <p className="low">Or drag the knob where it has come to the note</p>}
    </>
  );
}
/** a vibrato as a wave: its first top is drawn deeper and slower */
function VibratoBox({ h, e, set }: SetProps) {
  const speed = e.arg >> 4, depth = e.arg & 15, on = speed > 0 && depth > 0, fps = trkClock(h.song) / trkFrame(h.song), put = (s: number, d: number) => set((clamp(Math.round(s), 1, 15) << 4) | clamp(Math.round(d), 0, 15));
  return (
    <>
      <Plot label="Vibrato" className="trk-fxb-plot">
        {(w, hh) => {
          const mid = hh / 2, x0 = 14, half = 9 + (speed || 3) * 5.4, high = on ? 3 + depth * (mid - 14) / 15 : 0, d = [`M${x0} ${mid}`];
          for (let x = x0 + half / 2, up = 1; x < w + half; x += half, up = -up) d.push(`Q${x - half / 4} ${mid - up * high} ${x} ${mid - up * high}`, `Q${x + half / 4} ${mid - up * high} ${x + half / 2} ${mid}`);
          return (
            <>
              <line className="trk-grid" x1={0} x2={w} y1={mid} y2={mid} /><path className="trk-line" d={d.join('')} />
              <Knob x={x0 + half / 2} y={mid - high} name="Vibrato speed and depth" text={on ? `${(fps / 2 / speed).toFixed(1)} Hz, depth ${depth}` : 'No vibrato'} code={hex(e.arg)} value={depth} title="Up and down: how deep it is. Sideways: how slow. Keys: ← → ↑ ↓"
                grab={() => (dx, dy) => put((speed || 3) + dx / 9, depth - dy / 5)} nudge={(dx, dy) => put((speed || 3) + dx, depth + dy)} />
            </>
          );
        }}
      </Plot>
      <Says>{on ? <><b>{(fps / 2 / speed).toFixed(1)} times a second</b>depth {depth} of 15</> : 'No vibrato from here on'}</Says>
    </>
  );
}
/** the instrument that sounds where an effect is, and the values it has there by it and by the effects before it */
function soundAt(h: RollHere, e: FxItem): { ins: TrkInstrument | undefined; before: (cmd: number) => number | null } {
  const b = rollBlocks(h).filter(x => x.row <= e.row).pop(), all = fxItems(h);
  return { ins: b && h.song.instruments[b.ins - 1], before: cmd => all.filter(x => x.cmd === cmd && x.row < e.row && (trkShared(cmd) || x.of === e.of)).pop()?.arg ?? null };
}
/** The envelope, all of it: what this effect sets has knobs, the rest is as the instrument has it. */
function EnvelopeBox({ h, e, set }: SetProps) {
  const { ins, before } = soundAt(h, e), rise = e.cmd === CMD.ad, ad = rise ? e.arg : before(CMD.ad) ?? ins?.ad ?? 9, sr = rise ? before(CMD.sr) ?? ins?.sr ?? 0xa8 : e.arg, hi = e.arg >> 4, lo = e.arg & 15;
  const two = (a: number, b: number) => set((clamp(Math.round(a), 0, 15) << 4) | clamp(Math.round(b), 0, 15));
  return (
    <>
      <Plot label="The envelope" className={cx('trk-fxb-plot', rise ? 'rise' : 'hold')}>
        {(w, hh) => {
          const p = envPlaces(ad, sr, w, hh), line = envPath(p, sr), y = envY(p, (sr >> 4) / 15), tall = p.floor - p.top;
          return (
            <>
              <line className="trk-axis" x1={0} x2={w} y1={p.floor} y2={p.floor} /><path className="trk-area" d={`${line}L${p.x0} ${p.floor}Z`} /><path className="trk-line" d={line} />
              {rise ? <>
                <Knob x={p.peak} y={p.top} way="x" name="Attack" text={`Attack ${timeText(TRK_ATTACK_MS[hi])}`} code={hex(hi, 1)} value={hi} title="How long the sound takes to rise. Drag sideways, or ← →" grab={() => dx => two(hi + dx / gripStep(p.stepA), lo)} nudge={(dx, dy) => two(hi + dx + dy, lo)} />
                <Knob x={p.corner} y={y} way="x" name="Decay" text={`Decay ${timeText(TRK_DECAY_MS[lo])}`} code={hex(lo, 1)} value={lo} title="How long it takes to fall to where it is held. Drag sideways, or ← →" grab={() => dx => two(hi, lo + dx / gripStep(p.stepD))} nudge={(dx, dy) => two(hi, lo + dx + dy)} />
              </> : <>
                <Knob x={(p.corner + p.hold) / 2} y={y} way="y" name="Sustain" text={`Held at ${Math.round(hi / 0.15)} %`} code={hex(hi, 1)} value={hi} title="How loud the sound is held. Drag up or down, or ↑ ↓" grab={() => (_, dy) => two(hi - dy / gripStep(tall / 15), lo)} nudge={(dx, dy) => two(hi + dx + dy, lo)} />
                <Knob x={p.end} y={p.floor} way="x" name="Release" text={`Release ${timeText(TRK_DECAY_MS[lo])}`} code={hex(lo, 1)} value={lo} title="How long it dies away. Drag sideways, or ← →" grab={() => dx => two(hi, lo + dx / gripStep(p.stepR))} nudge={(dx, dy) => two(hi, lo + dx + dy)} />
              </>}
            </>
          );
        }}
      </Plot>
      <Says>{rise ? <><b>{timeText(TRK_ATTACK_MS[hi])} up, {timeText(TRK_DECAY_MS[lo])} down</b>{hi ? '' : 'at once at its top'}</> : <><b>{Math.round(hi / 0.15)} % loud, {timeText(TRK_DECAY_MS[lo])} to die away</b></>}</Says>
    </>
  );
}
/** the waveforms, and what they are together */
function WaveBox({ h, e, set }: SetProps) {
  const { ins, before } = soundAt(h, e), width = (before(CMD.pulse) ?? -1) >= 0 ? before(CMD.pulse)! << 4 : ins?.pulse.points[0]?.v ?? 0x800;
  return (
    <>
      <Plot label="Waveform" className={`trk-fxb-plot low wk-${waveKind(e.arg)}`} low={18}>
        {(w, hh) => { const b = { x: 10, y: 9, w: w - 20, h: hh - 18 }, line = wavePath(e.arg, width, b), mid = hh / 2; return <><line className="trk-grid" x1={0} x2={w} y1={mid} y2={mid} /><path className="trk-area" d={`${line}L${b.x + b.w} ${mid}L${b.x} ${mid}Z`} /><path className="trk-line" d={line} />{!(e.arg & 0xf0) && <text className="trk-t" x={w / 2} y={mid - 8} textAnchor="middle">no waveform: silent</text>}</>; }}
      </Plot>
      <div className="trk-waves" role="group" aria-label="Waveforms">
        {WAVES.map(o => <button key={o.bit} className={cx('trk-wave', `wk-${waveKind(o.bit)}`)} aria-pressed={!!(e.arg & o.bit)} aria-label={o.name} title={`${o.name}: ${o.what}. Ctrl or Shift and click: together with the others`} onClick={k => set(pickWave(e.arg, o.bit, k.ctrlKey || k.shiftKey || k.metaKey))}><WaveGlyph wave={o.bit} w={30} h={18} /><span>{o.bit === WAVE.saw ? 'Saw' : o.name}</span></button>)}
      </div>
      <div className="trk-fxb-of">
        <Chip on={!!(e.arg & WAVE.ring)} title="Ring modulation: a triangle that turns over with the note of the voice before it, for bells and metal" onClick={() => set(e.arg ^ WAVE.ring)}>Ring</Chip>
        <Chip on={!!(e.arg & WAVE.sync)} title="Sync: the wave starts over with each cycle of the voice before it, for tearing leads" onClick={() => set(e.arg ^ WAVE.sync)}>Sync</Chip>
        <Chip on={!(e.arg & WAVE.gate)} title="The note is let go here: it begins to die away" onClick={() => set(e.arg ^ WAVE.gate)}>Let go</Chip>
      </div>
    </>
  );
}
/** the pulse, whose edge is drawn sideways */
function PulseBox({ h, e, set }: SetProps) {
  const b = rollBlocks(h).filter(x => x.row <= e.row).pop(), pulse = !!h.song.instruments[(b?.ins ?? 0) - 1]?.steps.some(s => s.wave & WAVE.pulse) || fxItems(h).some(x => x.cmd === CMD.wave && x.arg & WAVE.pulse && x.row <= e.row);
  return (
    <>
      <Plot label="Pulse width" className="trk-fxb-plot wk-pulse">
        {(w, hh) => {
          const box = { x: 12, y: 16, w: w - 24, h: hh - 36 }, cycle = box.w / 2, x = box.x + cycle * e.arg / 256, mid = box.y + box.h / 2, line = wavePath(WAVE.pulse, e.arg << 4, box);
          return (
            <>
              {[64, 128, 192].map(v => <g key={v}><line className={cx('trk-grid', v !== 128 && 'dash')} x1={box.x + cycle * v / 256} x2={box.x + cycle * v / 256} y1={10} y2={hh - 16} /><text className="trk-t" x={box.x + cycle * v / 256} y={hh - 5} textAnchor="middle">{v / 2.56} %</text></g>)}
              <path className="trk-area" d={`${line}L${box.x + box.w} ${mid}L${box.x} ${mid}Z`} /><path className="trk-line" d={line} />
              <Knob x={x} y={mid} way="x" name="Pulse width" text={`${Math.round(e.arg / 2.56)} % wide`} code={hex(e.arg)} value={e.arg} title="Drag sideways (Shift: finely), or ← →: in the middle a square, near a side thin and nasal" grab={() => dx => set(e.arg + dx / cycle * 256)} nudge={(dx, dy, big) => set(e.arg + (dx + dy) * (big ? 8 : 1))} />
            </>
          );
        }}
      </Plot>
      <Says><b>{Math.round(e.arg / 2.56)} % wide</b>{!e.arg ? 'no pulse at all: silent' : !pulse ? 'the sound here has no pulse, so it is not heard' : e.arg > 118 && e.arg < 138 ? 'a square: hollow' : e.arg < 40 || e.arg > 216 ? 'thin and nasal' : ''}</Says>
    </>
  );
}
const MODES = [{ bit: 1, name: 'Low', title: 'The bass is let through' }, { bit: 2, name: 'Band', title: 'What is round the cutoff is let through' }, { bit: 4, name: 'High', title: 'The treble is let through' }] as const;
const HZ = [100, 1000, 10_000] as const;
/** What the filter lets through, from the bass to the treble: its cutoff is drawn sideways, its resonance up. */
function FilterBox({ h, e, set }: SetProps) {
  const { ins, before } = soundAt(h, e), cut = e.cmd === CMD.cutoff, model = h.song.models[h.ch > 2 ? 1 : 0], own = ins?.filter.use === 'own' ? ins.filter : null, has = before(CMD.filter);
  const res = cut ? (has !== null ? has >> 4 : own?.resonance ?? 8) : e.arg >> 4, mode = cut ? (has !== null ? has & 7 : own?.mode ?? 1) : e.arg & 7, reg = cut ? e.arg << 3 : (before(CMD.cutoff) ?? -1) >= 0 ? before(CMD.cutoff)! << 3 : own?.cutoff.points[0]?.v ?? 0x200, hz = cutoffHz(reg, model);
  const put = (r: number, m = mode) => set((clamp(Math.round(r), 0, 15) << 4) | (e.arg & 8) | m);
  return (
    <>
      <Plot label="What the filter lets through" className="trk-fxb-plot">
        {(w, hh) => {
          const lo = Math.log(40), span = Math.log(16_000) - lo, x = (f: number) => 4 + (w - 8) * (Math.log(Math.max(40, f)) - lo) / span, fOf = (px: number) => Math.exp(lo + span * (px - 4) / (w - 8)), floor = hh - 14, y = (db: number) => clamp(18 + (floor - 18) * (9 - db) / 36, 4, floor), at = (r: number) => y(mode ? filterDb(hz, hz, r, mode, model) : 0);
          const d = range(61).map(i => { const px = 4 + (w - 8) * i / 60; return `${i ? 'L' : 'M'}${px.toFixed(1)} ${(mode ? y(filterDb(fOf(px), hz, res, mode, model)) : y(0)).toFixed(1)}`; }).join('');
          return (
            <>
              {HZ.map(f => <g key={f}><line className="trk-grid dash" x1={x(f)} x2={x(f)} y1={4} y2={floor} /><text className="trk-t" x={x(f)} y={hh - 4} textAnchor="middle">{hzText(f)}</text></g>)}
              <line className="trk-axis" x1={0} x2={w} y1={floor} y2={floor} /><path className="trk-area" d={`${d}L${w - 4} ${floor}L4 ${floor}Z`} /><path className="trk-line" d={d} /><line className="trk-guide" x1={x(hz)} x2={x(hz)} y1={at(res)} y2={floor} />
              {cut ? <Knob x={clamp(x(hz), 6, w - 6)} y={at(res)} way="x" name="Cutoff" text={hzText(hz)} code={hex(e.arg)} value={e.arg} title="Where the filter cuts: to the left dark, to the right bright. Drag sideways (Shift: finely), or ← →" grab={() => { const from = x(hz); return dx => set(registerOf(fOf(from + dx), model) >> 3); }} nudge={(dx, dy, big) => set(e.arg + (dx + dy) * (big ? 8 : 1))} />
                : <Knob x={clamp(x(hz), 6, w - 6)} y={at(res)} way="y" name="Resonance" text={`Resonance ${res} of 15`} code={hex(res, 1)} value={res} title="How much the sound rings at the cutoff. Drag up or down, or ↑ ↓" grab={() => (_, dy) => put(res - dy / 7)} nudge={(dx, dy) => put(res + dx + dy)} />}
            </>
          );
        }}
      </Plot>
      {cut ? <Says><b>{hzText(hz)}</b>{!mode ? 'the voices go past the filter here' : 'held until a note with a filter of its own'}</Says>
        : <><div className="trk-fxb-of" role="group" aria-label="What the filter lets through"><span>Passes</span>{MODES.map(m => <Chip key={m.bit} on={!!(mode & m.bit)} title={`${m.title}. Several may be on together; with none the voice goes past the filter`} onClick={() => put(res, mode ^ m.bit)}>{m.name}</Chip>)}</div><Says><b>Resonance {res}</b>{mode ? '' : 'the voice goes past the filter'}</Says></>}
    </>
  );
}
/** The frames a row lasts, side by side: where in them the note starts, or how many of them it lasts. */
function FramesBox({ h, e, set }: SetProps) {
  const how = howIn(h.song, h.scene, h.ch), late = e.cmd === CMD.late, row = Math.round(how.each?.[e.row] ?? how.frames ?? 6), most = late ? Math.max(1, row - 2) : 255, now = Math.min(e.arg, most), ms = now * 1000 * trkFrame(h.song) / trkClock(h.song);
  // (A cut is seen over as many rows as it needs: as it was when the box was opened, and over more when a key takes it past
  // them. In the hand it goes no further than what is seen)
  const need = Math.ceil((now + 3) / row) * row, shown = useRef(late ? row : Math.max(row * 2, need));
  if (now > shown.current) shown.current = need;
  const all = shown.current;
  return (
    <>
      <Plot label={late ? 'When the note starts' : 'How long the note lasts'} className="trk-fxb-plot low" low={18}>
        {(w, hh) => {
          const x0 = 12, u = (w - 24) / all, y = 12, tall = hh - 28, x = x0 + now * u, step = u >= 3 ? 1 : row * Math.ceil(3 / (row * u));
          return (
            <>
              {range(Math.floor(all / step) + 1).map(i => i * step).map(i => <line key={i} className={cx('trk-grid', i % row === 0 && 'strong')} x1={x0 + i * u} x2={x0 + i * u} y1={i % row === 0 ? 5 : y + 6} y2={hh - 14} />)}
              <rect className="trk-fxb-note" x={late ? x : x0} y={y} width={Math.max(2, late ? w - 12 - x : now * u)} height={tall} rx={3} />
              <text className="trk-t" x={x0} y={hh - 3}>the row</text>{all > row && row * u > 72 && <text className="trk-t" x={x0 + row * u} y={hh - 3} textAnchor="middle">the next</text>}
              <Knob x={x} y={y + tall / 2} way="x" name={late ? 'Late by' : 'Lasts'} text={`${now} frame${now === 1 ? '' : 's'}`} code={hex(e.arg)} value={now} title={`Drag sideways, or ← →: ${late ? 'how many frames after the row begins the note starts' : 'how many frames go by before the note is let go'}`} grab={() => dx => set(clamp(Math.round(now + dx / u), 0, Math.min(most, all)))} nudge={(dx, dy, big) => set(clamp(now + (dx + dy) * (big && !late ? 8 : 1), 0, most))} />
            </>
          );
        }}
      </Plot>
      <Says>{late ? (now ? <><b>{sayMs(ms)} late</b>{now} frame{now === 1 ? '' : 's'} into the row</> : <b>On the row</b>) : now ? <><b>Let go after {sayMs(ms)}</b>{now} frame{now === 1 ? '' : 's'}</> : <b>Let go at once</b>}</Says>
    </>
  );
}
/** the volume as a wedge that is filled so far */
function VolumeBox({ e, set }: SetProps) {
  const v = Math.min(15, e.arg);
  return (
    <>
      <Plot label="Volume" className="trk-fxb-plot low" low={18}>
        {(w, hh) => {
          const x0 = 14, x1 = w - 14, y0 = hh - 12, y1 = 14, at = (k: number) => ({ x: x0 + (x1 - x0) * k / 15, y: y0 - (y0 - y1) * k / 15 }), p = at(v);
          return (
            <>
              <path className="trk-fxb-wedge" d={`M${x0} ${y0}H${x1}V${y1}Z`} /><path className="trk-fxb-note" d={`M${x0} ${y0}H${p.x}V${p.y}Z`} />
              <Knob x={p.x} y={p.y} way="x" name="Volume" text={`${v} of 15`} code={hex(v, 1)} value={v} title="Drag sideways, or ← →: how loud the whole SID is" grab={() => (dx, dy) => set(clamp(Math.round(v + (Math.abs(dx) >= Math.abs(dy) ? dx : -dy) / ((x1 - x0) / 15)), 0, 15))} nudge={(dx, dy) => set(clamp(v + dx + dy, 0, 15))} />
            </>
          );
        }}
      </Plot>
      <Says><b>{v ? `${v} of 15` : 'Silent'}</b>all voices of the SID, until it is set again</Says>
    </>
  );
}
/** The rows as they go by: the first one's end is drawn, and the others follow. As many frames are seen as there is room to
 *  draw in, by the speed there was when the box was opened, or that a key has taken it past. */
function SpeedBox({ h, e, set }: SetProps) {
  const s = h.song, bpm = (v: number) => Math.round(trkBpm({ ...s, speed: [v, v] })), need = Math.min(63, Math.max(36, 2 * e.arg)), shown = useRef(need);
  if (e.arg > shown.current) shown.current = need;
  return (
    <>
      <Plot label="Speed" className="trk-fxb-plot low" low={18}>
        {(w, hh) => {
          const all = shown.current, x0 = 12, u = (w - 24) / all, y = 10, end = hh - 14;
          return (
            <>
              {range(Math.floor(all / e.arg) + 1).map(i => <line key={i} className={cx('trk-fxb-tick', i % s.beat === 0 && 'beat')} x1={x0 + i * e.arg * u} x2={x0 + i * e.arg * u} y1={i % s.beat ? y + 12 : y} y2={end} />)}
              <line className="trk-axis" x1={0} x2={w} y1={end} y2={end} /><text className="trk-t" x={x0} y={hh - 3}>row by row</text>
              <Knob x={x0 + e.arg * u} y={end - 8} way="x" name="Frames a row" text={`${e.arg} frames a row, ${bpm(e.arg)} bpm`} code={hex(e.arg)} value={e.arg} title="Drag sideways, or ← →: to the left faster, to the right slower" grab={() => dx => set(clamp(Math.round(e.arg + dx / u), 3, all))} nudge={(dx, dy) => set(clamp(e.arg + dx - dy, 3, 63))} />
            </>
          );
        }}
      </Plot>
      <Says><b>{bpm(e.arg)} beats a minute</b>{e.arg} frames a row, for the whole song from here</Says>
    </>
  );
}
