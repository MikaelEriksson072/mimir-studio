/* The sample that is picked (SidTracker, spec 10.10): its wave with handles in it - where it starts, ends and goes
 * round from, and how loud it is - and over the wave the steps the C64 plays of it, which is what is heard: sixteen
 * levels, so many a second. Beside it the rate with what it costs in memory, and what the song's SID makes of samples.
 * And the question asked for a file with no head: how its bytes are read (TrkRawSound). */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TrkSample, TrkSong } from '@mimir/core';
import { edit, editDone, editHeld, useTracker, useTrkNow } from '../../store/tracker';
import { addSound, boostSamples, pickSounds, playOwn, trySound, tryOver, useRawSounds, type BroughtFile } from '../../lib/tracker-bring';
import { samplePath } from '../../lib/tracker-instruments';
import {
  bytesText, cropped, CUT_OFF, fadedOut, fitLevel, GAIN_MAX, gainFor, levelsOf, movedPlace, placeInPcm, quietPlace, RATE_LOW, rateLimit, RAW_KINDS, rawGuess, readRaw, reversed, sampleHeight, sampleName, samplePeak, samplePeaks,
  sampleSize, samplesMemory, SONG_MEMORY, soundSample, type RawKind,
} from '../../lib/tracker-samples';
import { backToKeys } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx, errorText } from '../../lib/util';
import { Modal } from '../Modal';

const hex2 = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
/** how much over the sixteen levels is shown: what is louder than they go is seen there, and is cut off */
const OVER = 1.18;
const r1 = (v: number) => Math.round(v * 10) / 10;

const change = (what: string, n: number, f: (s: TrkSample) => TrkSample, merge?: string) => edit(what, song => {
  const s = song.samples[n - 1], x = s && f(s);
  return !s || x === s ? song : { ...song, samples: song.samples.map((y, i) => (i === n - 1 ? x : y)) };
}, merge && `smp:${n}:${merge}`);

export function TrkSampleEditor() {
  const n = useTracker(s => s.sample), s = useTracker(st => st.song.samples[st.sample - 1]);
  if (!s) return <div className="trk-smp none"><p>There is no sample in this song yet.</p><button className="btn primary" onClick={() => void pickSounds()}><Icon name="folder" size={14} />Bring in a sound…</button><p className="trk-smp-sub">Or drop a sound file here: WAV, MP3, OGG, FLAC, AIFF or raw bytes.</p></div>;
  return (
    <section className="trk-smp" aria-label={`Sample ${hex2(n)}, ${s.name}`}>
      <div className="trk-smp-main"><Head n={n} s={s} /><Wave key={n} n={n} s={s} /></div>
      <Side n={n} s={s} />
    </section>
  );
}

function Head({ n, s }: { n: number; s: TrkSample }) {
  const stop = useRef<(() => void) | null>(null), end = () => { stop.current?.(); stop.current = null; };
  useEffect(() => () => { end(); editDone(); }, []);
  const fits = useMemo(() => fitLevel(s) === s, [s]), cut = s.from > 0 || s.to < s.pcm.length;
  return (
    <header className="trk-smp-head">
      <span className="trk-smp-no" title={`Sample ${n}: ${hex2(n)} in the pattern, as patterns count in sixteens`}>{hex2(n)}</span>
      <input className="trk-smp-name" value={s.name} maxLength={40} spellCheck={false} aria-label="The sample's name" title="The sample's name" onChange={e => { const name = e.target.value; change('Rename the sample', n, x => ({ ...x, name }), 'name'); }} onFocus={editHeld} onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} onBlur={() => { editDone(); backToKeys(); }} />
      <button className="btn small primary" title="Hear it as it was recorded, which is at the note C-4. Other notes play it faster or slower: the note keys and the piano do, with the cursor in the Samples column"
        onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); end(); stop.current = playOwn('sample', n); }} onPointerUp={end} onPointerCancel={end}
        onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); playOwn('sample', n)(); } }}><Icon name="play" size={11} />Hear it<kbd>C-4</kbd></button>
      <span className="trk-smp-gap" />
      <button className="btn small" disabled={fits} title={fits ? 'Fit the level: its loudest place is at the top of the sixteen levels already' : 'Fit the level: its loudest place reaches the top of the sixteen levels, and no further'} onClick={() => change('Fit the sample\'s level', n, fitLevel)}>Fit the level</button>
      <button className="btn small" title="Reverse: the part between Start and End is turned backwards" onClick={() => change('Reverse the sample', n, reversed)}>Reverse</button>
      <button className="btn small" title="Fade out: the last third dies away" onClick={() => change('Fade the sample out', n, x => fadedOut(x))}>Fade out</button>
      <button className="btn small" disabled={!cut} title={cut ? 'Crop: what is before Start and after End is thrown away' : 'Crop throws away what is outside Start and End: now they are at its ends'} onClick={() => change('Crop the sample', n, cropped)}>Crop</button>
      <span className="grow" />
      <button className="btn small ghost" title="Bring in another sound file, as a new sample. It can be dropped here too" onClick={() => void pickSounds()}><Icon name="folder" size={13} />Bring in…</button>
    </header>
  );
}

/** a number typed or turned: kept as it is typed, and taken when it makes sense */
function NumField({ value, lo, hi, step, label, title, unit, onSet }: { value: number; lo: number; hi: number; step: number; label: string; title: string; unit: string; onSet: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null), left = useRef(false);
  const take = (v: number) => onSet(Math.max(lo, Math.min(hi, Math.round(v))));
  return <label className="trk-smp-num" title={title}><input value={text ?? String(value)} inputMode="numeric" aria-label={label} onFocus={e => e.currentTarget.select()} onChange={e => setText(e.target.value)}
    onKeyDown={e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setText(null); take(value + (e.key === 'ArrowUp' ? step : -step)); } else if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { left.current = true; e.currentTarget.blur(); } }}
    onBlur={() => { const v = left.current ? NaN : parseFloat(text ?? ''); left.current = false; setText(null); backToKeys(); if (Number.isFinite(v)) take(v); editDone(); }} />{unit}</label>;
}

/** the rate, the level, how it is played, and what it costs */
function Side({ n, s }: { n: number; s: TrkSample }) {
  const samples = useTracker(st => st.song.samples), clock = useTracker(st => st.song.clock), model = useTracker(st => st.song.models[0]), two = useTracker(st => st.song.sids === 2);
  const size = useMemo(() => sampleSize(s), [s]), mem = useMemo(() => samplesMemory(samples), [samples]), most = Math.min(9000, rateLimit(clock)), loud = model === 6581;
  const rate = (v: number) => change('The sample\'s rate', n, x => (v === x.rate ? x : { ...x, rate: v }), 'rate');
  const setModel = () => edit(`A ${loud ? 8580 : 6581} for the song`, (song: TrkSong) => ({ ...song, models: [loud ? 8580 : 6581, song.models[1]] }));
  return (
    <aside className="trk-smp-side" aria-label="The sample's rate and size">
      <div className="trk-smp-field">
        <span className="trk-smp-label">Rate<NumField value={s.rate} lo={RATE_LOW} hi={most} step={100} label="The rate, samples a second" title="Samples a second, as the C64 plays it" unit="a second" onSet={rate} /></span>
        <input type="range" min={RATE_LOW} max={most} step={50} value={Math.min(most, s.rate)} aria-label="Rate" aria-valuetext={`${s.rate} samples a second, ${bytesText(size.bytes)}`} title="Samples a second: more is clearer, and takes more of the C64's memory. The pitch stays the same" onChange={e => rate(Number(e.target.value))} onPointerDown={editHeld} onPointerUp={editDone} onPointerCancel={editDone} onKeyUp={editDone} />
        <span className="trk-smp-read"><b>{bytesText(size.bytes)}</b><span>{size.seconds.toFixed(2)} seconds</span></span>
      </div>
      <div className="trk-smp-checks">
        <label className="trk-check" title="Dither: what falls between two of the sixteen levels is spread as a soft hiss. Quiet and slow sounds are smoother with it, drums are better without"><input type="checkbox" checked={s.dither} onChange={e => { const dither = e.target.checked; change(dither ? 'Dither the sample' : 'No dither', n, x => ({ ...x, dither })); }} />Soften the steps<small>dither</small></label>
        <label className="trk-check" title="Goes round from the Loop handle to the End for as long as the note is held"><input type="checkbox" checked={s.loop >= 0} onChange={e => { const on = e.target.checked; change(on ? 'Loop the sample' : 'No loop', n, x => (on ? movedPlace(x, 'loop', quietPlace(x.pcm, Math.round((x.from + x.to) / 2), 400)) : { ...x, loop: -1 })); }} />Goes round<small>loop</small></label>
      </div>
      <div className="trk-smp-mem" title={`All the song's samples together: ${mem.bytes} bytes of the ${SONG_MEMORY} a song has room for ($0800-$CFFF). The player and the notes take a few thousand of them`}>
        <span className="trk-smp-label">All samples<span>{bytesText(mem.bytes)} of {bytesText(SONG_MEMORY)}</span></span>
        <span className={cx('trk-smp-bar', mem.percent > 90 ? 'over' : mem.percent > 70 && 'much')} role="meter" aria-label="The memory all samples take" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(mem.percent)}><i style={{ width: `${Math.min(100, mem.percent)}%` }} /></span>
      </div>
      <div className={cx('trk-smp-sid', !loud && 'faint')}>
        <p>{loud ? <><b>Loud on this song's SID.</b> It is a 6581, the older one. On an 8580 samples are faint.</> : <><b>Faint on this song's SID.</b> It is an 8580, the newer one. On a 6581 samples are loud.</>}</p>
        <div className="trk-smp-sidacts"><button className="btn small" title={`The song is made for a ${loud ? 8580 : 6581}${two ? ' (its first SID, which plays the samples)' : ''}: the instruments' filters sound different on it too`} onClick={setModel}>Make it {loud ? 'an 8580' : 'a 6581'}</button>
          {!loud && <button className="btn small ghost" title="Louder on the 8580 it is: the ready-made instrument Sample boost is put in the song. It is silent itself, and a note of it held on a free voice makes the samples some three times as loud" onClick={boostSamples}>Boost…</button>}
        </div>
      </div>
    </aside>
  );
}

// ---- the wave -------------------------------------------------------------------------------------------------------
interface View { a: number; b: number }
const TOP = 20, BOTTOM = 18, SIDE = 12;

/** The wave as an area, a column a pixel; `x0`: the first column. */
function areaPath(pcm: Int8Array, v: View, w: number, gain: number, y: (h: number) => number): string {
  const { lo, hi } = samplePeaks(pcm, v.a, v.b, w);
  let up = '', down = '';
  for (let i = 0; i < w; i++) { up += `${i ? 'L' : 'M'}${i} ${r1(y(sampleHeight(hi[i], gain)) - 0.4)}`; down = `L${i} ${r1(y(sampleHeight(lo[i], gain)) + 0.4)}${down}`; }
  return `${up}${down}Z`;
}
/** what the C64 plays: steps where there is room for them, else the levels it goes between in each pixel */
function stepPath(s: TrkSample, v: View, w: number, y: (h: number) => number): string {
  const { data } = levelsOf(s), k = (v.b - v.a) / w, per = s.pcmRate / s.rate, level = (n: number) => r1(y((n - 7.5) / 7.5));
  const from = Math.max(0, Math.floor((v.a - s.from) / per)), to = Math.min(data.length, Math.ceil((v.b - s.from) / per)), x = (i: number) => r1((s.from + i * per - v.a) / k);
  if (to <= from) return '';
  let out = '';
  if (per / k >= 1.5) {
    let was = -1;
    for (let i = from; i < to; i++) { const l = data[i]; if (l !== was) out += was < 0 ? `M${x(i)} ${level(l)}` : `H${x(i)}V${level(l)}`; was = l; }
    return `${out}H${x(to)}`;
  }
  let col = -1, lo = 15, hi = 0, last = data[from];
  const flush = () => { if (col >= 0) out += `M${col} ${level(hi)}V${r1(Math.max(level(lo), level(hi) + 1))}`; };
  for (let i = from; i < to; i++) {
    const c = Math.floor(x(i));
    if (c !== col) { flush(); col = c; lo = hi = last; }
    last = data[i]; lo = Math.min(lo, last); hi = Math.max(hi, last);
  }
  flush();
  return out;
}
/** the marks of the time under the wave: every 1, 2 or 5 of something, some 90 px apart */
function ticks(v: View, rate: number, w: number): { at: number; text: string }[] {
  const secs = (v.b - v.a) / rate, want = secs / Math.max(1, w / 90), e = 10 ** Math.floor(Math.log10(want)), step = [1, 2, 5, 10].map(k => k * e).find(k => k >= want) ?? want;
  const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), out: { at: number; text: string }[] = [];
  for (let i = Math.ceil(v.a / rate / step); i * step <= v.b / rate; i++) out.push({ at: (i * step * rate - v.a) / (v.b - v.a) * w, text: step < 0.01 ? `${(i * step * 1000).toFixed(Math.max(0, digits - 3))} ms` : `${(i * step).toFixed(digits)} s` });
  return out;
}

function Wave({ n, s }: { n: number; s: TrkSample }) {
  const host = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 }), [zoom, setZoom] = useState<View | null>(null), [held, setHeld] = useState<string | null>(null);
  const len = s.pcm.length, v: View = zoom && zoom.b <= len ? zoom : { a: 0, b: Math.max(1, len) };
  const view = useRef(v); view.current = v;
  useEffect(() => { setZoom(null); }, [len]);
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const see = () => setSize({ w: Math.max(40, el.clientWidth - SIDE * 2), h: el.clientHeight });
    see();
    const o = new ResizeObserver(see); o.observe(el);
    return () => o.disconnect();
  }, []);
  const { w, h } = size, mid = TOP + (h - TOP - BOTTOM) / 2, half = Math.max(8, (h - TOP - BOTTOM) / 2), y = (a: number) => mid - Math.max(-OVER, Math.min(OVER, a)) * half / OVER;
  const X = (i: number) => (i - v.a) / (v.b - v.a) * w, inView = (i: number) => i >= v.a - 1 && i <= v.b + 1;
  const area = useMemo(() => (w && h ? areaPath(s.pcm, v, w, s.gain, y) : ''), [s.pcm, s.gain, v.a, v.b, w, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const steps = useMemo(() => (w && h ? stepPath(s, v, w, y) : ''), [s, v.a, v.b, w, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const peak = useMemo(() => samplePeak(s), [s.pcm, s.from, s.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = sampleHeight(peak, s.gain), secs = (i: number) => `${(i / s.pcmRate).toFixed(3)} seconds`;

  /** zoomed about a place (`f` under 1: nearer) */
  const zoomBy = (f: number, at?: number) => {
    const q = view.current, wide = q.b - q.a, c = at ?? (q.a + q.b) / 2, to = Math.max(Math.min(64, len), Math.min(len, wide * f)), k = (c - q.a) / wide;
    const a = Math.max(0, Math.min(len - to, c - to * k));
    setZoom(to >= len ? null : { a, b: a + to });
  };
  const pan = (by: number) => { const q = view.current, wide = q.b - q.a, a = Math.max(0, Math.min(len - wide, q.a + by)); if (wide < len) setZoom({ a, b: a + wide }); };
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const q = view.current, wide = q.b - q.a, r = el.getBoundingClientRect(), d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (d) pan(d / el.clientWidth * wide); else zoomBy(Math.pow(1.0018, e.deltaY), q.a + (e.clientX - r.left - SIDE) / Math.max(1, el.clientWidth - SIDE * 2) * wide);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [len]); // eslint-disable-line react-hooks/exhaustive-deps

  // where the C64 is in it, straight into the page
  useEffect(() => {
    let was = -2;
    const show = (now = useTrkNow.getState()) => {
      const el = head.current, at = now.sampleOf === n - 1 ? now.sample : -1;
      if (!el || at === was) return;
      was = at;
      const i = placeInPcm(s, Math.min(1, at)), q = view.current, x = (i - q.a) / (q.b - q.a);
      el.style.opacity = at < 0 || x < 0 || x > 1 ? '0' : '1';
      if (at >= 0) el.style.transform = `translateX(${x * w}px)`;
    };
    show();
    return useTrkNow.subscribe(show);
  }, [n, s, w]);

  /** a handle dragged: `f` is given where the pointer is in the sample and in height */
  const drag = (what: string, e: React.PointerEvent, f: (at: number, height: number, ev: PointerEvent) => void) => {
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    (e.currentTarget as HTMLElement).focus({ preventScroll: true });
    const r = host.current!.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
    const b = (e.currentTarget as HTMLElement).dataset, dx = Number(b.x ?? NaN), dy = Number(b.y ?? NaN);
    // (the handle does not jump to the pointer when it is taken hold of beside its line)
    const ox = Number.isFinite(dx) ? x0 - r.left - SIDE - dx : 0, oy = Number.isFinite(dy) ? y0 - r.top - dy : 0;
    setHeld(what); editHeld();
    const mv = (ev: PointerEvent) => { const q = view.current; f(q.a + (ev.clientX - r.left - SIDE - ox) / w * (q.b - q.a), (mid - (ev.clientY - r.top - oy)) / (half / OVER), ev); };
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up); setHeld(null); editDone(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up, true); window.addEventListener('pointercancel', up);
  };
  const place = (which: 'from' | 'to' | 'loop', at: number) => change(which === 'loop' ? 'Move the sample\'s loop' : which === 'from' ? 'Move the sample\'s start' : 'Move the sample\'s end', n, x => movedPlace(x, which, at), which);
  const gain = (g: number) => change('The sample\'s level', n, x => (g === x.gain ? x : { ...x, gain: Math.max(5, Math.min(GAIN_MAX, g)) }), 'gain');
  const panBy = (e: React.PointerEvent) => {
    if (e.button || !zoom) return;
    let x = e.clientX;
    const mv = (ev: PointerEvent) => { const q = view.current; pan((x - ev.clientX) / w * (q.b - q.a)); x = ev.clientX; }, up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up, true); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up, true);
  };
  const keyed = (which: 'from' | 'to' | 'loop') => (e: React.KeyboardEvent) => {
    const at = which === 'loop' ? s.loop : s[which], one = Math.max(1, Math.round((v.b - v.a) / w)) * (e.shiftKey ? 16 : 1);
    const to = e.key === 'ArrowLeft' ? at - one : e.key === 'ArrowRight' ? at + one : e.key === 'Home' ? 0 : e.key === 'End' ? len : null;
    if (to === null) return;
    e.preventDefault(); e.stopPropagation(); place(which, to);
  };
  const handle = (which: 'from' | 'to' | 'loop', label: string, title: string) => {
    const at = which === 'loop' ? s.loop : s[which];
    return inView(at) && (
      <div className={cx('trk-smp-h', which, held === which && 'held')} role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={len} aria-valuenow={at} aria-valuetext={secs(at)} title={title} style={{ left: SIDE + X(at) }} data-x={X(at)}
        onPointerDown={e => drag(which, e, (i, _h, ev) => place(which, which === 'loop' && !ev.altKey ? quietPlace(s.pcm, Math.round(i), Math.round(4 * (view.current.b - view.current.a) / w)) : i))} onKeyDown={keyed(which)}>
        <span>{label}</span>{held === which && <output>{(at / s.pcmRate).toFixed(3)} s</output>}
      </div>
    );
  };
  const stairs = s.pcmRate / s.rate / ((v.b - v.a) / w) >= 1.5;
  const yGain = y(top || s.gain / 100), clip = top > CUT_OFF;
  return (
    <div className={cx('trk-smp-wave', zoom && 'zoomed')} ref={host} onPointerDown={panBy} onDoubleClick={e => { if (!(e.target as Element).closest('[role=slider], button')) setZoom(null); }}
      title="The sound as it was brought in (grey) and what the C64 plays of it (in steps). The mouse wheel zooms, Shift and the wheel move along, a double-click shows all of it">
      {w > 0 && h > 0 && <>
        <svg width={w} height={h} style={{ left: SIDE }} aria-hidden="true">
          <defs>
            <clipPath id="trk-smp-in"><rect x={0} y={y(CUT_OFF)} width={w} height={Math.max(0, y(-CUT_OFF) - y(CUT_OFF))} /></clipPath>
            <clipPath id="trk-smp-out"><rect x={0} y={0} width={w} height={y(CUT_OFF)} /><rect x={0} y={y(-CUT_OFF)} width={w} height={Math.max(0, h - y(-CUT_OFF))} /></clipPath>
          </defs>
          <rect className="trk-smp-plot" x={0} y={y(1)} width={w} height={Math.max(0, y(-1) - y(1))} />
          {half > 44 && Array.from({ length: 16 }, (_, i) => <line key={i} className="trk-smp-level" x1={0} x2={w} y1={Math.round(y((i - 7.5) / 7.5)) + 0.5} y2={Math.round(y((i - 7.5) / 7.5)) + 0.5} />)}
          {s.loop >= 0 && <rect className="trk-smp-round" x={X(s.loop)} y={y(1)} width={Math.max(0, X(s.to) - X(s.loop))} height={y(-1) - y(1)} />}
          <path className={cx('trk-smp-area', stairs && 'line')} d={area} clipPath="url(#trk-smp-in)" />
          <path className="trk-smp-area clip" d={area} clipPath="url(#trk-smp-out)" />
          <path className={cx('trk-smp-steps', stairs && 'stairs')} d={steps} />
          <rect className="trk-smp-dim" x={0} y={TOP - 4} width={Math.max(0, Math.min(w, X(s.from)))} height={Math.max(0, h - TOP - BOTTOM + 8)} />
          <rect className="trk-smp-dim" x={Math.max(0, Math.min(w, X(s.to)))} y={TOP - 4} width={Math.max(0, w - Math.max(0, X(s.to)))} height={Math.max(0, h - TOP - BOTTOM + 8)} />
          <line className={cx('trk-smp-gainline', clip && 'clip')} x1={0} x2={w} y1={yGain} y2={yGain} /><line className={cx('trk-smp-gainline', 'low', clip && 'clip')} x1={0} x2={w} y1={2 * mid - yGain} y2={2 * mid - yGain} />
          {ticks(v, s.pcmRate, w).map(t => <g key={t.text}><line className="trk-smp-tick" x1={t.at} x2={t.at} y1={h - BOTTOM + 1} y2={h - BOTTOM + 5} /><text className="trk-smp-time" x={t.at + 3} y={h - 5}>{t.text}</text></g>)}
        </svg>
        <div className="trk-smp-play" ref={head} style={{ left: SIDE, top: TOP - 4, bottom: BOTTOM - 4 }} />
        <div className={cx('trk-smp-gain', held === 'gain' && 'held', clip && 'clip')} role="slider" tabIndex={0} aria-label="Level" aria-valuemin={5} aria-valuemax={GAIN_MAX} aria-valuenow={s.gain} aria-valuetext={`${s.gain} percent`} data-y={yGain}
          title={`The level, ${s.gain} percent: drag the line to where its loudest place is to be. Over the top it is cut off, which is rougher and louder`} style={{ top: yGain, left: SIDE, width: w }}
          onPointerDown={e => drag('gain', e, (_i, a) => gain(gainFor(Math.max(0.02, a), peak || 124)))}
          onKeyDown={e => { const d = e.key === 'ArrowUp' ? 5 : e.key === 'ArrowDown' ? -5 : 0; if (d) { e.preventDefault(); e.stopPropagation(); gain(s.gain + d); } }}><span>Level {s.gain}%{clip && ' · cut off'}</span></div>
        {handle('from', 'Start', 'Start: drag it to where the sample begins (arrow keys: a little, with Shift more)')}
        {handle('to', 'End', 'End: drag it to where the sample stops (arrow keys: a little, with Shift more)')}
        {s.loop >= 0 && handle('loop', 'Loop', 'Loop: from End it goes on from here while the note is held. It takes hold where the wave crosses its middle, so that it does not click (with Alt anywhere)')}
        {zoom && <div className="trk-smp-where" style={{ left: SIDE, width: w }} aria-hidden="true"><i style={{ left: `${v.a / len * 100}%`, width: `${Math.max(0.6, (v.b - v.a) / len * 100)}%` }} /></div>}
        <div className="trk-smp-zoom">
          <button className="icon-btn trk-ins-btn" aria-label="Zoom out" title="Zoom out (the mouse wheel)" disabled={!zoom} onClick={() => zoomBy(2)}><Icon name="minus" size={13} /></button>
          {zoom && <button className="trk-smp-all" title="Show all of the sample (double-click the wave)" onClick={() => setZoom(null)}>All</button>}
          <button className="icon-btn trk-ins-btn" aria-label="Zoom in" title="Zoom in, to see the sixteen levels as steps (the mouse wheel)" onClick={() => zoomBy(0.5)}><Icon name="plus" size={13} /></button>
        </div>
      </>}
    </div>
  );
}

// ---- bytes with no head ---------------------------------------------------------------------------------------------
const RATES = [4000, 5000, 6000, 8000, 11_025, 16_000, 22_050, 44_100];
/** the first of the files that say nothing of themselves: how it is read, drawn and heard as it is chosen */
export function TrkRawSound({ file }: { file: BroughtFile }) {
  const guess = useMemo(() => rawGuess(file.bytes), [file]), [kind, setKind] = useState<RawKind>(guess), [rate, setRate] = useState(8000);
  const made = useMemo(() => { try { return { ...soundSample(sampleName(file.name), { rate, data: readRaw(file.bytes, kind) }), why: null }; } catch (e) { return { sample: null, cut: null, why: errorText(e) }; } }, [file, kind, rate]);
  useEffect(() => () => { backToKeys(); }, []);
  const over = () => { tryOver(); useRawSounds.setState(s => ({ waits: s.waits.filter(f => f !== file) })); };
  const seconds = file.bytes.length * (kind === 'low' || kind === 'high' ? 2 : 1) / rate;
  // (it stands in the tab, whose keys and clicks these are not)
  return (
    <div className="trk-raw-over" onPointerUp={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') over(); }}><Modal title={`How is ${file.name} read?`} onClose={over}>
      <div className="modal-body trk-raw">
        <p>The file does not say what it is. Choose the way it looks and sounds right.</p>
        <svg className="trk-raw-pic" viewBox="0 0 480 90" preserveAspectRatio="none" aria-hidden="true">{made.sample && <path d={samplePath(made.sample, 480, 90)} />}</svg>
        <div className="trk-raw-kinds" role="radiogroup" aria-label="How the bytes are read">
          {RAW_KINDS.map(k => <label key={k.kind} className={cx('trk-raw-kind', k.kind === kind && 'on')} title={k.what}><input type="radio" name="trk-raw" checked={k.kind === kind} onChange={() => setKind(k.kind)} />{k.name}{k.kind === guess && <small>likely</small>}</label>)}
        </div>
        <label className="trk-raw-rate">Recorded at<select value={rate} aria-label="Samples a second" onChange={e => setRate(Number(e.target.value))}>{RATES.map(r => <option key={r} value={r}>{r.toLocaleString('en')}</option>)}</select>samples a second: {seconds.toFixed(2)} seconds</label>
        {made.why && <p className="trk-raw-why">{made.why}</p>}
      </div>
      <div className="modal-foot"><button className="btn" disabled={!made.sample} title="Hear it as it is read now" onClick={() => { if (made.sample) trySound({ sample: made.sample }, 49, Math.min(6000, seconds * 1000)); }}><Icon name="play" size={12} />Hear it</button><span className="grow" />
        <button className="btn" onClick={over}>Leave it out</button>
        <button className="btn primary" disabled={!made.sample} autoFocus onClick={() => { try { addSound(sampleName(file.name), { rate, data: readRaw(file.bytes, kind) }); } finally { over(); } }}>Bring it in</button></div>
    </Modal></div>
  );
}
