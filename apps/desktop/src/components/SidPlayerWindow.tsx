/* The window of Mimir's own SID player (spec 8.6, lib/sid-player.ts): a small window over the app that a music block
 * or a .sid of the library plays in when Settings → Toolchain says Mimir. It shows the tune, its time and its song,
 * the sound as a curve, each of the SID's three voices as the tune leaves its registers (note, waveform, pulse width,
 * envelope) with a button that takes it out of the sound, the filter, and the raster time play takes. A tune for two
 * or three SIDs has the voices of each, and is heard in stereo. Closing it
 * stops the tune; minimised it is a strip with the tune's name, its time and Pause, and the tune plays on. A tune of
 * a playlist of the library (or of the library's SIDs) has two arrows more: the tune before and the next one. */
import React, { useEffect, useLayoutEffect, useReducer, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { h2, h4, SID_MODELS, tuneLines } from '@mimir/core';
import { cx } from '../lib/util';
import { Icon } from '../lib/icons';
import { playerPlace, SID_REGS, sidModelPick, tuneModels } from '../lib/player-tune';
import { filterShown, playerTime, sidClose, sidMoved, sidMute, sidPause, sidScope, sidSetModel, sidSmall, sidSong, sidStep, sidVolume, useSidPlayer, voiceShown, AUTO_NEXT, autoNextName, sidAuto, sidQuietRuns } from '../lib/sid-player';

const WIDTH = 500, SMALL = 330;

/** the sound as a curve: the last of it, from where it rises through its middle (so that a held note stands still) */
function Scope({ live }: { live: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d');
    if (!g) return;
    const css = getComputedStyle(cv), line = css.getPropertyValue('--accent-hi').trim() || '#8ab4ff', mid = css.getPropertyValue('--line-2').trim() || '#444';
    let raf = 0, was: Float32Array | null | undefined;
    const draw = () => {
      raf = live ? requestAnimationFrame(draw) : 0;
      const s = sidScope.samples;
      if (s === was) return;
      was = s;
      const w = cv.width, h = cv.height, n = w;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = mid; g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, h / 2 + 0.5); g.lineTo(w, h / 2 + 0.5); g.stroke();
      if (!s) return;
      let mean = 0; for (let i = 0; i < s.length; i++) mean += s[i]; mean /= s.length;
      let from = 0;
      for (let i = 1; i < s.length - n; i++) if (s[i - 1] < mean && s[i] >= mean) { from = i; break; }
      g.strokeStyle = line; g.lineWidth = 1.5;
      g.beginPath();
      for (let x = 0; x < n; x++) { const y = h / 2 - Math.max(-1, Math.min(1, s[from + x] * 1.6)) * (h / 2 - 2); if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [live]);
  return <canvas ref={ref} className="sidp-scope" width={WIDTH - 22} height={56} aria-hidden="true" />;
}

export function SidPlayerWindow() {
  const s = useSidPlayer();
  const el = useRef<HTMLDivElement>(null);
  // the app window made smaller (or larger) places the player again: the whole of it is kept inside (playerPlace)
  const [, resized] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { window.addEventListener('resize', resized); return () => window.removeEventListener('resize', resized); }, []);
  // how large the player is as it is drawn (the strip, or the whole window with what it has now), before it is painted
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const e = el.current;
    if (e && (e.offsetWidth !== size.w || e.offsetHeight !== size.h)) setSize({ w: e.offsetWidth, h: e.offsetHeight });
  });
  const { tune, song, status, now, loaded, list } = s;
  if (!s.open || !tune) return null;
  const t = tune.tune, playing = status === 'playing', songs = tune.songs;
  const many = songs == null || songs > 1;
  const regs = now?.regs ?? null;
  // the SIDs it plays on: each one's address and its registers now
  const ntsc = !!tune.file && tune.file.clock === 'ntsc';
  const chips = [0xd400, ...(t.sids ?? [])].map((at, i) => { const r = regs && regs.length >= (i + 1) * SID_REGS ? regs.subarray(i * SID_REGS, (i + 1) * SID_REGS) : null; return { at, regs: r, filter: r ? filterShown(r) : null }; });
  const several = chips.length > 1;
  const models = tuneModels(tune, 'file'), said = tune.file?.models.some(m => m === 6581 || m === 8580) ? models.length > 1 && models.some(m => m !== models[0]) ? models.join(' and ') : String(models[0]) : null;
  const stopped = now?.end ?? null;
  /** the head dragged moves the window */
  const drag = (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const box = el.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const move = (m: PointerEvent) => { const p = playerPlace(Math.round(box.left + m.clientX - x0), Math.round(box.top + m.clientY - y0), Math.ceil(box.width), Math.ceil(box.height), window.innerWidth, window.innerHeight); sidMoved(p.x, p.y); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  // (where it comes by itself: at the window's right edge, above the status bar)
  const width = s.small ? SMALL : WIDTH;
  // (the strip and the whole window have a place each: the strip is where the whole window is until it has been moved)
  const px = s.small ? s.sx ?? s.x : s.x, py = s.small ? s.sy ?? s.y : s.y;
  // (shown with the whole of it inside the app window; the place kept is the one it was put at)
  const { x, y } = playerPlace(px, py, size.w || width, size.h, window.innerWidth, window.innerHeight);
  const toggle = () => { if (status === 'failed') sidSong(song); else sidPause(playing || status === 'starting'); };
  const key = (e: React.KeyboardEvent) => {
    const on = e.target as HTMLElement;
    if (e.key === 'Escape') { e.stopPropagation(); sidClose(); return; }
    if (on.closest('input, select')) return;
    if (list && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); e.stopPropagation(); sidStep(e.key === 'PageDown' ? 1 : -1); }
    else if (e.key === ' ' && !on.closest('button')) { e.preventDefault(); e.stopPropagation(); toggle(); }
    else if (many && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); sidSong(song + 1); }
    else if (many && e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); sidSong(song - 1); }
  };
  const what = `${t.play ? `init $${h4(t.init)}, play $${h4(t.play)}` : `init $${h4(t.init)}, nothing called each frame`}${several ? `, ${chips.length} SIDs: ${chips.map(c => `$${h4(c.at)}`).join(', ')}` : ''}${ntsc ? ', NTSC' : ''}${loaded ? `, $01 = $${h2(loaded.port)}` : ''}`;
  const say = status === 'starting' ? 'Starting…' : status === 'failed' ? 'Not played' : stopped ? 'Stopped' : status === 'paused' ? (s.byRun ? 'Paused for the C64\'s run' : 'Paused') : 'Playing';
  const time = now?.time ?? null;
  const going = playing || status === 'starting';
  /** the head double-clicked minimises the window, and shows it whole again */
  const flip = (e: React.MouseEvent) => { if (!(e.target as HTMLElement).closest('button')) sidSmall(!s.small); };
  // the tunes it is one of: the one before and the next (a playlist of the library, or the library's SIDs)
  const first = !list || list.at <= 0, last = !list || list.at >= list.tunes.length - 1;
  const before = list && <button className="icon-btn sg-x sidp-tune-step" aria-label="The tune before" title={first ? `This is the first tune of ${list.name}` : `The tune before in ${list.name}: ${list.tunes[list.at - 1].name} (PageUp)`} disabled={first} onClick={() => sidStep(-1)}><Icon name="prev" size={13} /></button>;
  const next = list && <button className="icon-btn sg-x sidp-tune-step" aria-label="The next tune" title={last ? `This is the last tune of ${list.name}` : `The next tune in ${list.name}: ${list.tunes[list.at + 1].name} (PageDown)`} disabled={last} onClick={() => sidStep(1)}><Icon name="next" size={13} /></button>;
  // the sound of Mimir's C64 (the debuggers' runs) muted while a tune plays here, or the tune pausing for a run
  const runs = <button className={cx('icon-btn sg-x sidp-runs', s.quietRuns && 'on')} aria-label="Mute the C64's runs" aria-pressed={s.quietRuns} onClick={() => sidQuietRuns(!s.quietRuns)}
    title={s.quietRuns
      ? 'The sound of Mimir\'s C64 (a run in the Assembler\'s or the re-assembler\'s debugger) is muted while a tune plays here. Click to hear the runs again: the tune then pauses for a run and goes on when the run stops'
      : 'A run of Mimir\'s C64 with Sound on pauses the tune, and the tune goes on when the run stops. Click to mute the runs instead and hear the tune through them'}>
    <Icon name={s.quietRuns ? 'speaker-off' : 'speaker'} size={13} /><span>C64</span></button>;
  const close = <button className="icon-btn sg-x" aria-label="Close the SID player" title="Close the player: the tune stops (Esc)" onClick={sidClose}><Icon name="x" size={13} /></button>;
  // minimised: the head alone, with the tune's name, its time and Pause. The tune plays on, and the keys are the same
  if (s.small) return (
    <div ref={el} className="sg-win front sidp-win sidp-small" role="dialog" aria-label="SID player" tabIndex={-1} style={{ left: x, top: y, width }} onKeyDown={key}>
      <div className="sg-head" onPointerDown={drag} onDoubleClick={flip}>
        <Icon name="music" size={13} /><span className="sg-title" title={`${tune.name} · ${tune.from}`}>{tune.name}</span>
        <span className={cx('sidp-say', (status === 'failed' || stopped) && 'bad')} role="status">{say === 'Playing' ? (songs == null ? (song ? `Song $${h2(song)}` : '') : songs > 1 ? `Song ${song + 1} of ${songs}` : '') : say}</span>
        <span className="sidp-time mono" role="timer" aria-label="The tune's time">{playerTime(now?.seconds ?? 0)}</span>
        {before}
        <button className="icon-btn sg-x" aria-label={going ? 'Pause the tune' : 'Play the tune'} title={going ? 'Pause the tune (Space)' : status === 'failed' ? 'Try to play it again' : 'Let the tune go on (Space)'} onClick={toggle}><Icon name={going ? 'pause' : 'play'} size={13} /></button>
        {next}
        {runs}
        <button className="icon-btn sg-x" aria-label="Show the whole SID player" title="Show the whole player: the voices, the curve and the rest (or double-click the strip)" onClick={() => sidSmall(false)}><Icon name="expand" size={13} /></button>
        {close}
      </div>
    </div>
  );
  return (
    <div ref={el} className="sg-win front sidp-win" role="dialog" aria-label="SID player" tabIndex={-1} style={{ left: x, top: y, width }} onKeyDown={key}>
      <div className="sg-head" onPointerDown={drag} onDoubleClick={flip}>
        <Icon name="music" size={13} /><span className="sg-title">SID player · {tune.name}</span>
        {runs}
        <button className="icon-btn sg-x" aria-label="Minimise the SID player" title="Minimise the player to a strip with the tune's name, its time and Pause: the tune plays on (or double-click here)" onClick={() => sidSmall(true)}><Icon name="minus" size={13} /></button>
        {close}
      </div>
      <div className="sidp-top">
        <div className="sidp-what">
          <div className="sidp-name" title={tune.name}>{tune.name}</div>
          <div className="sidp-from" title={`${tune.from} · ${what}`}>{tune.from} · {what}</div>
          {(tune.author || tune.released) && <div className="sidp-from">{[tune.author, tune.released].filter(Boolean).join(' · ')}</div>}
        </div>
        <div className="sidp-clock">
          <div className="sidp-time mono" role="timer" aria-label="The tune's time">{playerTime(now?.seconds ?? 0)}</div>
          <div className={cx('sidp-say', (status === 'failed' || stopped) && 'bad')} role="status">{say}</div>
        </div>
      </div>
      {list && <div className="sidp-list" role="group" aria-label="The tunes it is one of">
        {before}
        <span className="sidp-list-name" title={`${list.name}: ${list.tunes.length === 1 ? 'a tune' : `${list.tunes.length} tunes`}. The arrows play the one before and the next (PageUp, PageDown)`}><Icon name="library" size={12} />{list.name}</span>
        <span className="sidp-list-at mono">{list.at + 1} of {list.tunes.length}</span>
        <select className="sidp-auto" aria-label="When the next tune plays by itself" value={s.auto} onChange={e => sidAuto(+e.target.value)}
          title="When the player goes on to the next tune by itself. A SID tune has no end of its own: the next one plays when this one has been silent for five seconds or has stopped, and after the time picked here. By hand: only the arrows">
          {AUTO_NEXT.map(v => <option key={v} value={v}>{autoNextName(v)}</option>)}
        </select>
        {next}
      </div>}
      <div className="sidp-bar">
        <button className="btn small primary sidp-play" onClick={toggle} title={playing ? 'Pause the tune (Space)' : status === 'failed' ? 'Try to play it again' : 'Let the tune go on (Space)'}>
          <Icon name={playing || status === 'starting' ? 'pause' : 'play'} size={12} />{playing || status === 'starting' ? 'Pause' : 'Play'}</button>
        <button className="btn small" onClick={() => sidSong(song)} title="Start the song again: its init is called anew"><Icon name="reset" size={12} />From the start</button>
        <span className="sidp-gap" />
        {many && <button className="icon-btn sidp-step" aria-label="The song before" title="The song before (←)" disabled={song <= 0} onClick={() => sidSong(song - 1)}><Icon name="left" size={13} /></button>}
        <span className="sidp-song mono" title={songs == null ? 'The song init was given in A, X and Y. How many the tune has is not known: any of $00-$ff can be asked for' : `The song init was given (${song} in A, X and Y), of the ${songs} the tune has`}>
          {songs == null ? `Song $${h2(song)}` : `Song ${song + 1} of ${songs}`}</span>
        {many && <button className="icon-btn sidp-step sidp-next" aria-label="The next song" title="The next song (→)" disabled={songs != null ? song >= songs - 1 : song >= 255} onClick={() => sidSong(song + 1)}><Icon name="left" size={13} /></button>}
      </div>
      {s.problem && <p className="sidp-problem" role="alert">It cannot be played here: {s.problem}</p>}
      {stopped && <p className="sidp-problem" role="alert">The tune stopped: {stopped}. The SID sounds on as it was left.</p>}
      {tune.how && <p className="sidp-how">{tune.how}</p>}
      <Scope live={playing} />
      {/* (three SIDs' voices in a low app window: they scroll) */}
      <div className="sidp-voices" role="group" aria-label={several ? 'The SIDs\' voices' : 'The SID\'s voices'} style={several ? { overflowY: 'auto', minHeight: 90 } : undefined}>
        {chips.flatMap((chip, c) => [0, 1, 2].map(k => {
          const i = c * 3 + k, regs = chip.regs, at = chip.at + k * 7;
          const v = regs ? voiceShown(regs, k, ntsc) : null, off = (s.muted & (1 << i)) !== 0, env = now ? Math.round((now.env[i] ?? 0) / 255 * 100) : 0;
          return (
            <div key={i} className={cx('sidp-voice', off && 'off')} aria-label={`Voice ${i + 1}`} title={several ? `Voice ${k + 1} of SID ${c + 1}, at $${h4(chip.at)}` : undefined} style={c && !k ? { marginTop: 6 } : undefined}>
              <span className={cx('sidp-gate', v?.gate && 'on')} title={v?.gate ? 'The gate is on: the note is held' : 'The gate is off: the note is released'} />
              <span className="sidp-vn">{i + 1}</span>
              <span className="sidp-note mono" title={v ? `${v.hz.toFixed(1)} Hz (${ntsc ? 'NTSC' : 'PAL'}): $${h4(regs![k * 7] | (regs![k * 7 + 1] << 8))} in $${h4(at)}/$${h4(at + 1)}` : undefined}>{v?.note ?? '---'}</span>
              <span className="sidp-wave" title={v ? `The control register $${h4(at + 4)} = $${h2(regs![k * 7 + 4])}` : undefined}>{v ? `${v.wave}${v.pulse != null ? ` ${Math.round(v.pulse * 100)}%` : ''}${v.sync ? ' · sync' : ''}${v.ring ? ' · ring' : ''}${v.test ? ' · test' : ''}` : ''}</span>
              <span className="sidp-adsr mono" title="Attack and decay, sustain and release, as the registers have them">{v ? `${h2(v.ad)} ${h2(v.sr)}` : ''}</span>
              <span className="sidp-env" role="meter" aria-label={`Voice ${i + 1}'s envelope`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={env} title="The envelope's level now"><span style={{ width: `${env}%` }} /></span>
              <button className={cx('btn small sidp-mute', off && 'on')} aria-pressed={off} aria-label={`Voice ${i + 1} ${off ? 'is muted: let it be heard' : 'heard: mute it'}`}
                title={off ? `Voice ${i + 1} is not heard: click to hear it again` : `Take voice ${i + 1} out of the sound (the tune plays it as ever)`} onClick={() => sidMute(s.muted ^ (1 << i))}>{off ? 'Muted' : 'Mute'}</button>
            </div>
          );
        }))}
      </div>
      <div className="sidp-facts">
        {chips.map(({ at, filter }, c) => <span key={c} title={`The filter and the volume, as $${h4(at + 0x15)}-$${h4(at + 0x18)} have them`}>{several ? `SID ${c + 1}: ` : ''}{filter
          ? `Filter: ${filter.modes.length && filter.voices.length ? `${filter.modes.join(' + ')} on voice ${filter.voices.join(', ')}, cutoff $${filter.cutoff.toString(16).padStart(3, '0')}, resonance $${filter.resonance.toString(16)}` : 'off'} · volume $${filter.volume.toString(16)}${filter.voice3Off ? ' · voice 3 off' : ''}`
          : 'Filter: —'}</span>)}
        <span title={`The time the tune's play routine takes of a frame: from the driver's call of it to its return, with the cycles the VIC holds the CPU up. A frame has ${ntsc ? '263 raster lines of 65' : '312 raster lines of 63'} cycles`}>{time && time.calls
          ? `Play: ${tuneLines(time.last, ntsc)} raster lines (${time.last} cycles), most ${tuneLines(time.max, ntsc)} (${time.max})`
          : loaded && !loaded.frames ? 'Play: nothing is called each frame, the tune\'s own interrupt plays' : 'Play: —'}</span>
        {now && now.volumeHz > 400 && <span title="Writes to the volume register ($d418) a second: samples played through it">Samples: {now.volumeHz.toLocaleString('en-US').replace(/,/g, ' ')} a second through the volume register</span>}
      </div>
      <div className="sidp-foot">
        <label className="sidp-set" title={s.model === 'file'
          ? said ? `The ${said}: what this tune's .sid says it was made for. 6581 or 8580 is that one for every tune` : `${tune.file ? 'This tune\'s .sid does not say which SID it was made for' : 'This tune is no .sid that says which SID it was made for'}: it plays on the ${models[0]}`
          : "Which SID makes the sound: the 6581 of the breadbin C64, or the 8580 of the C64C (the one VICE has as it comes)"}>SID
          <select value={s.model} onChange={e => sidSetModel(sidModelPick(e.target.value === 'file' ? 'file' : Number(e.target.value)))} aria-label="The SID model">{SID_MODELS.map(m => <option key={m} value={m}>{m}</option>)}<option value="file">As the file says</option></select></label>
        <label className="sidp-set sidp-vol" title="How loud the player is">Volume
          <input type="range" min={0} max={100} value={s.volume} onChange={e => sidVolume(Number(e.target.value))} aria-label="The player's volume" /></label>
        <span className="sidp-level" role="meter" aria-label="Sound level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={playing && now ? Math.round(Math.min(1, now.peak) * 100) : 0} title="How loud the sound is now"><span style={{ width: `${playing && now ? Math.round(Math.min(1, now.peak) * 100) : 0}%` }} /></span>
        {loaded && <span className="sidp-roms muted" title={loaded.standIn
          ? 'The tune\'s C64 runs with Mimir\'s stand-in ROMs: the pieces of the KERNAL the player\'s driver goes through. A tune that calls the KERNAL or BASIC itself needs the real ones: with VICE set in Settings → Toolchain its ROMs are used'
          : `The tune's C64 runs with the ROMs of ${loaded.roms}`}>{loaded.standIn ? 'Stand-in ROMs' : 'VICE\'s ROMs'}</span>}
      </div>
    </div>
  );
}
