/* The live view's grid (SidTracker, spec 10.10): a row for each scene, a pad for each channel's clip in it, over them
 * the channels with what they sound like (a press shows that instrument, to be shaped as it plays) and whether they are
 * heard, under them their stops. What a pad says is React's; how far a clip has come, the beat, the time until something
 * starts and the name of what sounds are written directly. */
import React, { memo, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { trkChannels, type TrkCell, type TrkPattern } from '@mimir/core';
import { setMuted, solo, trk, useTracker, useTrkNow } from '../../store/tracker';
import { pickSound } from '../../lib/tracker-bring';
import { beatsToStart, clockAt, padState, patternSounds, soundingRow, startRows, type PadState } from '../../lib/tracker-clips';
import { addScene, foldFoot, footOff, makeClip, pressPad, pressScene, restartPad, sceneFrom, soundsNow, stopAll, stopChannel, toggleMute, useLive, useTrkPads } from '../../lib/tracker-perform';
import { openTrkDemo } from '../../lib/tracker-files';
import { movesItems, sayMoves } from '../../lib/tracker-moves';
import { goView, writerView } from '../../lib/tracker-roll';
import { goScene, notePicture, patternName, PIC_H, sayMoved, sayRows } from '../../lib/tracker-typing';
import { trkChannelName, trkColour, trkUi } from '../../lib/tracker-ui';
import type { MenuItem } from '../../lib/types';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { SampleScope, SoundScope, VoiceScope } from './TrkScopes';
import { TrkTaken, useTaken } from './TrkTaken';

/** the parts of a pad that are written on as the song goes */
interface Parts { run: HTMLElement | null; say: HTMLElement | null }
type Reg = (key: string, el: HTMLElement | null) => void;
const css = (v: Record<string, string>) => v as React.CSSProperties;
/** pressed with the button down, not when it is let go: what is started is in time with the hand */
const press = (f: (e: React.PointerEvent) => void) => ({
  onPointerDown: (e: React.PointerEvent) => { if (e.button === 0) { e.preventDefault(); f(e); } },
});
const byKey = (f: () => void) => (e: React.MouseEvent) => { if (!e.detail) f(); };

const SAYS: Record<PadState, string> = { empty: 'empty', still: 'stopped', playing: 'playing', waiting: 'waiting to start', stopping: 'about to stop', again: 'playing, about to start again' };

const padSays = (ch: number, channels: number, scene: number, name: string, state: PadState) => `${trkChannelName(ch, channels)}, scene ${scene + 1}: ${name ? `${name}, ` : ''}${SAYS[state]}`;
const sceneSays = (scene: number, name: string, on: boolean, wait: boolean) => `Scene ${scene + 1}${name ? `, ${name}` : ''}${on ? ', playing' : ''}${wait ? ', waiting to start' : ''}`;

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
/** an instrument (on the samples' channel a sample) picked and shown at the foot, to be shaped while it plays */
function shape(sample: boolean, n: number): void { pickSound(sample ? 'sample' : 'instrument', n); if (footOff(trk())) foldFoot(false); }
/** as many sounds as a pad's menu has beside its other lines; more are in a menu of their own */
const SOUNDS_SHOWN = 6;
/** a clip's instruments, to pick from */
function soundItems(scene: number, ch: number): MenuItem[] {
  const { song } = trk(), cell = song.scenes[scene]?.cells[ch], sample = ch === trkChannels(song) - 1, list = sample ? song.samples : song.instruments;
  const items = patternSounds(cell ? song.patterns[cell.pattern] : undefined).filter(n => list[n - 1]).map((n): MenuItem => ({ label: `${hex2(n)} ${list[n - 1].name || (sample ? 'Sample' : 'Instrument')}`, icon: 'sliders', run: () => shape(sample, n) }));
  if (!items.length) return [];
  return [...(items.length > SOUNDS_SHOWN ? [{ label: 'Shape a sound of it', icon: 'sliders' as const, children: items }] : [{ header: items.length > 1 ? 'Shape a sound of it' : 'Shape its sound' }, ...items]), { sep: true }];
}
function editClip(scene: number, ch: number): void { goScene(scene, Math.max(0, ch)); goView(writerView()); }
function padMenu(e: React.MouseEvent, scene: number, ch: number, empty: boolean): void {
  e.preventDefault();
  trkUi.menu(e.clientX, e.clientY, empty ? [
    { label: 'Make a clip here, start it and write what I play', run: () => makeClip(ch, scene, true) },
    { label: 'Make an empty clip here', run: () => makeClip(ch, scene) },
  ] : [
    { label: 'Start from its beginning', run: () => restartPad(ch, scene) },
    { label: 'Stop the channel', run: () => stopChannel(ch) },
    { sep: true },
    ...soundItems(scene, ch),
    ...movesItems(scene, ch),
    { label: 'Edit this clip', run: () => editClip(scene, ch) },
  ]);
}

const Pad = memo(function Pad({ ch, channels, scene, cell, pattern, reg }: { ch: number; channels: number; scene: number; cell: TrkCell | null; pattern: TrkPattern | undefined; reg: Reg }) {
  const state = useTrkPads(p => padState(p, ch, scene, !cell)), here = useLive(s => s.at.scene === scene && s.at.ch === ch), muted = useTracker(s => !!(s.muted & (1 << ch)));
  const name = cell ? patternName(pattern, cell.pattern) : '', pic = pattern && notePicture(pattern.rows, ch === channels - 1), key = `${ch}:${scene}`;
  const own = useCallback((el: HTMLElement | null) => reg(key, el), [reg, key]);
  const does = state === 'empty' ? 'press to stop the channel' : state === 'playing' ? 'press to stop it' : state === 'still' ? 'press to start it' : 'press to leave it as it was';
  return (
    <button ref={own} tabIndex={-1} className={cx('trk-pad', state, here && 'here', muted && 'muted')} style={css({ '--c': trkColour(ch, channels) })} data-pad={key}
      title={cell ? `${name}${cell.transpose ? `, ${sayMoved(cell.transpose)}` : ''}${pattern?.moves ? `, with movements of the wheels and knobs (${sayMoves(pattern)})` : ''}: ${does} (Enter)` : 'Nothing here: press to stop the channel, right-click to make a clip, or Insert to make one and play into it'} aria-label={padSays(ch, channels, scene, name, state)} aria-current={here || undefined}
      {...press(e => (e.shiftKey ? pressScene(scene) : pressPad(ch, scene)))} onClick={byKey(() => pressPad(ch, scene))} onContextMenu={e => padMenu(e, scene, ch, !cell)}>
      {cell && <>
        <i className="trk-pad-run" aria-hidden="true" />
        <span className="trk-pad-name">
          {state === 'playing' && <Icon name="play" size={10} />}{state === 'stopping' && <i className="trk-pad-sq" />}{(state === 'waiting' || state === 'again') && <i className="trk-pad-wait" />}
          <b>{name}</b>{pattern?.moves && <Icon name="moves" size={12} className="trk-pad-moves" />}{!!cell.transpose && <em title="Semitones it is moved">{cell.transpose > 0 ? '+' : '−'}{Math.abs(cell.transpose)}</em>}
          <span className="trk-pad-say" />
        </span>
        {pic && <svg viewBox={`0 0 ${pic.rows} ${PIC_H}`} preserveAspectRatio="none" aria-hidden="true"><path d={pic.d} /></svg>}
      </>}
    </button>
  );
});

const SceneButton = memo(function SceneButton({ scene, name, rows, bar, reg }: { scene: number; name: string; rows: number; bar: number; reg: Reg }) {
  const on = useTrkPads(p => p.scene === scene), wait = useTrkPads(p => p.next === scene), here = useLive(s => s.at.scene === scene && s.at.ch < 0);
  const bars = rows / bar, own = useCallback((el: HTMLElement | null) => reg(`s:${scene}`, el), [reg, scene]);
  return (
    <button ref={own} tabIndex={-1} className={cx('trk-sc', on && 'playing', wait && 'waiting', here && 'here')} data-pad={`s:${scene}`} title={`Start the whole scene ${name || scene + 1} (Shift+Enter)`} aria-label={`${sceneSays(scene, name, on, wait)}: start it`} aria-current={here || undefined}
      {...press(() => pressScene(scene))} onClick={byKey(() => pressScene(scene))} onContextMenu={e => { e.preventDefault(); trkUi.menu(e.clientX, e.clientY, [{ label: 'Start this scene', run: () => pressScene(scene) }, { label: 'Edit this scene', run: () => editClip(scene, trk().cursor.ch) }, { sep: true }, { label: 'Add a scene after the last', run: addScene }]); }}>
      <i className="trk-pad-run" aria-hidden="true" />
      <Icon name="play" size={15} />
      <span><b>{name || `Scene ${scene + 1}`}</b><small>{Number.isInteger(bars) ? `${bars} ${bars === 1 ? 'bar' : 'bars'}` : sayRows(rows)}</small></span>
      <span className="trk-pad-say" />
    </button>
  );
});

/** The head of a channel: its name and what it sounds like, and the instrument it sounds with, or did last. A press picks
 *  that and shows it. The instrument is written here as the notes come, without React. */
function Sounds({ ch, channels }: { ch: number; channels: number }) {
  const el = useRef<HTMLButtonElement>(null), no = useRef<HTMLElement>(null), text = useRef<HTMLSpanElement>(null), name = trkChannelName(ch, channels), sample = ch === channels - 1;
  useLayoutEffect(() => {
    let was = '';
    const draw = () => {
      const b = el.current, now = useTrkNow.getState(), st = trk(), n = soundsNow()[ch] ?? 0, x = (sample ? st.song.samples : st.song.instruments)[n - 1];
      const lit = sample ? now.sampleOf >= 0 : (now.levels[ch] ?? 0) > 0, picked = !!x && (sample ? st.shows === 'sample' && st.sample === n : st.shows === 'instrument' && st.ins === n);
      const key = x ? `${n} ${lit} ${picked} ${x.name}` : '';
      if (!b || key === was) return;
      was = key;
      const called = x ? x.name || (sample ? 'Sample' : 'Instrument') : '';
      no.current!.textContent = x ? hex2(n) : ''; text.current!.textContent = x ? called : 'silent';
      b.disabled = !x; b.classList.toggle('lit', !!x && lit); b.classList.toggle('picked', picked);
      b.setAttribute('aria-label', x ? `${name}: shape ${called}` : `${name}: nothing has sounded yet`);
      b.title = x ? `${name} ${lit ? 'sounds' : 'sounded last'} with ${called}. Press: shape it while it plays` : `${name}: the ${sample ? 'sample' : 'instrument'} that sounds is shown here`;
    };
    was = '?'; draw();
    const a = useTrkNow.subscribe(draw), b = useTracker.subscribe(draw);
    return () => { a(); b(); };
  }, [ch, name, sample]);
  return (
    <button ref={el} className="trk-ch-snd" onClick={() => { const n = soundsNow()[ch]; if (n) shape(sample, n); }}>
      <b><span className="trk-ch-long">{name}</span><span className="trk-ch-short">{sample ? 'S' : ch + 1}</span></b>
      {sample ? <SampleScope className="trk-ch-scope" /> : <VoiceScope voice={ch} className="trk-ch-scope" />}
      <span className="trk-ch-ins"><i ref={no} /><span ref={text} /></span>
    </button>
  );
}
function Channel({ ch, channels }: { ch: number; channels: number }) {
  const muted = useTracker(s => !!(s.muted & (1 << ch))), alone = useTracker(s => s.muted === (((1 << channels) - 1) & ~(1 << ch))), name = trkChannelName(ch, channels);
  return (
    <div className={cx('trk-ch', muted && 'muted')} style={css({ '--c': trkColour(ch, channels) })} role="group" aria-label={name}>
      <Sounds ch={ch} channels={channels} />
      <button className={cx('trk-ch-b', muted && 'on')} aria-pressed={muted} title={`${muted ? 'Hear' : 'Silence'} ${name.toLowerCase()} (Shift+${ch + 1})`} aria-label={`Mute ${name}`} {...press(() => toggleMute(ch))} onClick={byKey(() => toggleMute(ch))}><Icon name={muted ? 'speaker-off' : 'speaker'} size={15} /><span className="trk-ch-long">{muted ? 'Muted' : 'Mute'}</span></button>
      <button className={cx('trk-ch-b solo', alone && 'on')} aria-pressed={alone} title={`${alone ? 'Hear all channels again' : `Hear only ${name.toLowerCase()}`} (Ctrl+${ch + 1})`} aria-label={`Only ${name}`} {...press(() => solo(ch))} onClick={byKey(() => solo(ch))}>Only</button>
    </div>
  );
}
function Stop({ ch, channels }: { ch: number; channels: number }) {
  const on = useTrkPads(p => p.row[ch] >= 0 || p.wait[ch] >= 0), going = useTrkPads(p => p.wait[ch] === -2), name = trkChannelName(ch, channels);
  return <button tabIndex={-1} className={cx('trk-stop', on && 'on', going && 'going')} style={css({ '--c': trkColour(ch, channels) })} aria-label={`Stop ${name}`} title={`Stop ${name.toLowerCase()} where a clip would start (Delete)`} {...press(() => stopChannel(ch))} onClick={byKey(() => stopChannel(ch))}><i />Stop</button>;
}

/** What the frame of the keys is on, said to a screen reader as it is moved and as that starts and stops (the focus stays on the tracker). */
function Here() {
  const { scene, ch } = useLive(s => s.at), channels = useTracker(s => trkChannels(s.song)), name = useTracker(s => s.song.scenes[scene]?.name ?? ''), cell = useTracker(s => s.song.scenes[scene]?.cells[ch] ?? null), pattern = useTracker(s => (cell ? s.song.patterns[cell.pattern] : undefined));
  const state = useTrkPads(p => padState(p, ch, scene, !cell)), on = useTrkPads(p => p.scene === scene), wait = useTrkPads(p => p.next === scene);
  return <span className="sr-only" aria-live="polite">{ch < 0 ? sceneSays(scene, name, on, wait) : padSays(ch, channels, scene, cell ? patternName(pattern, cell.pattern) : '', state)}</span>;
}

export function TrkClips() {
  const scenes = useTracker(s => s.song.scenes), patterns = useTracker(s => s.song.patterns), bar = useTracker(s => s.song.bar), channels = useTracker(s => trkChannels(s.song)), muted = useTracker(s => s.muted);
  const take = useTaken(), models = useTracker(s => s.song.models), two = channels > 5, plays = useTrkPads(p => p.scene), any = useTrkPads(p => p.row.some(r => r >= 0) || p.wait.some(w => w >= 0));
  const box = useRef<HTMLDivElement>(null), parts = useRef(new Map<string, Parts>());
  const reg = useCallback<Reg>((key, el) => { if (el) parts.current.set(key, { run: el.querySelector('.trk-pad-run'), say: el.querySelector('.trk-pad-say') }); else parts.current.delete(key); }, []);

  // the pads as the song goes
  useEffect(() => {
    const drawn = new Map<HTMLElement, string>();
    const put = (el: HTMLElement | null | undefined, v: string, how: 'run' | 'say') => { if (!el || drawn.get(el) === v) return; drawn.set(el, v); if (how === 'run') el.style.transform = v ? `scaleX(${v})` : ''; else el.textContent = v; };
    const draw = (now = useTrkNow.getState()) => {
      const { song, quantize } = trk(), p = useTrkPads.getState(), row = soundingRow(now), done = Math.max(0, Math.min(1, 1 - (now.count + 1) / Math.max(1, now.rowFrames)));
      const used = new Set<HTMLElement>(), left = beatsToStart(now.clock, startRows(quantize, song), song.beat), soon = left ? String(left) : '';
      const run = (key: string, part: number) => { const el = parts.current.get(key)?.run; if (el) { put(el, part.toFixed(3), 'run'); used.add(el); } };
      const say = (key: string) => { const el = parts.current.get(key)?.say; if (el) { put(el, soon, 'say'); used.add(el); } };
      if (now.mode !== 'stop') {
        for (let ch = 0; ch < p.row.length; ch++) {
          const at = now.places[ch], n = at ? song.patterns[at.pattern]?.rows.length : 0;
          if (p.row[ch] >= 0 && at && n) run(`${ch}:${p.row[ch]}`, Math.min(1, (at.row + done) / n));
          if (p.wait[ch] >= 0) say(`${ch}:${p.wait[ch]}`); else if (p.wait[ch] === -2) say(`${ch}:${p.row[ch]}`);
        }
        // (the scene's own way: counted from where it began)
        const rows = song.scenes[p.scene]?.rows;
        if (rows) run(`s:${p.scene}`, now.mode === 'song' ? ((now.row + rows - (now.count <= 1 ? 2 : 1)) % rows + done) / rows : (Math.max(0, row - sceneFrom()) % rows + done) / rows);
        if (p.next >= 0) say(`s:${p.next}`);
      }
      for (const el of [...drawn.keys()]) if (!used.has(el)) { put(el, '', el.classList.contains('trk-pad-run') ? 'run' : 'say'); drawn.delete(el); }
      // (what waits is bright on the first half of each beat)
      const lit = now.mode !== 'stop' && clockAt(now, song).of < 0.5;
      if (box.current && box.current.classList.contains('lit') !== lit) box.current.classList.toggle('lit', lit);
    };
    draw();
    return useTrkNow.subscribe(draw);
  }, []);

  // the frame of the keys, and a scene that is gone on to, brought into view
  // (a scene's button is always there sideways, which the browser takes for in view: its first pad is asked for)
  const show = (scene: number, ch: number) => box.current?.querySelector(`[data-pad="${Math.max(0, ch)}:${scene}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  useEffect(() => useLive.subscribe((s, w) => { if (s.at !== w.at) requestAnimationFrame(() => show(s.at.scene, s.at.ch)); }), []);
  useEffect(() => { if (plays >= 0) show(plays, -1); }, [plays]);

  return (
    <div className="trk-clips-box">
      <div className={cx('trk-clips', two && 'many')} ref={box} style={css({ '--n': String(channels), '--rows': String(scenes.length) })}>
        <div className="trk-clips-all" title="The whole sound"><SoundScope className="trk-ch-scope" />{muted > 0 && <button className="trk-lv-b" title="Hear all channels again" onClick={() => setMuted(0)}>Hear all</button>}</div>
        {two && <>{models.map((m, i) => <div key={i} className="trk-ch-sid" title={`The voices of SID ${i + 1}, a ${m}`}>SID {i + 1}<small>{m}</small></div>)}<div className="trk-ch-sid" /></>}
        {Array.from({ length: channels }, (_, ch) => <Channel key={ch} ch={ch} channels={channels} />)}
        {scenes.map((s, i) => (
          <React.Fragment key={i}>
            <SceneButton scene={i} name={s.name} rows={s.rows} bar={bar} reg={reg} />
            {Array.from({ length: channels }, (_, ch) => { const cell = s.cells[ch] ?? null; return <Pad key={ch} ch={ch} channels={channels} scene={i} cell={cell} pattern={cell ? patterns[cell.pattern] : undefined} reg={reg} />; })}
          </React.Fragment>
        ))}
        <button tabIndex={-1} className={cx('trk-stop all', any && 'on')} title="Stop all channels where a clip would start; press again to stop at once (Shift+Delete)" {...press(stopAll)} onClick={byKey(stopAll)}><i />Stop all</button>
        {Array.from({ length: channels }, (_, ch) => <Stop key={ch} ch={ch} channels={channels} />)}
        {scenes.length === 1 && <div className="trk-clips-first">
          <p>Each scene of the song is a row of pads, and each pad a clip that goes round until another is started. This song has one scene.</p>
          <button className="btn primary" title="One more row of pads. Right-click an empty pad to make a clip in it" onClick={addScene}>Add a scene</button>
          <button className="btn" title="Open a song with ten scenes, to try the live view with" onClick={() => void openTrkDemo()}>Open the demo song</button>
        </div>}
      </div>
      <Here />
      {take ? <TrkTaken /> : <p className="trk-lv-foot trk-lv-keys" aria-label="Keys">
        <span title="With nothing playing it starts the scene the frame is on. While something plays all stops at the next bar, and at once when it is pressed again"><kbd>Space</kbd> play, stop (twice: at once)</span><span><kbd>← ↑ ↓ →</kbd> move</span><span><kbd>Enter</kbd> start or stop</span><span><kbd>Shift+Enter</kbd> scene</span><span><kbd>Del</kbd> stop channel</span>
        <span><kbd>Shift+1–{channels}</kbd> mute</span><span><kbd>F7</kbd> instrument</span><span><kbd>Esc</kbd> let the filter and pitch go</span><span><kbd>F3</kbd> edit</span>
      </p>}
    </div>
  );
}
