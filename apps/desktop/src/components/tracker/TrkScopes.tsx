/* The sound as it goes (SidTracker, spec 10.10): a small oscilloscope for each voice, drawn from what the player has in
 * the SID's registers and the voice's envelope, and one for the whole sound. They are drawn once for each time the
 * worker tells how the song stands, straight on their canvases: nothing of React runs for it. */
import React, { useEffect, useRef } from 'react';
import { trkClock } from '@mimir/core';
import { trk, useTrkNow } from '../../store/tracker';
import { trkScope, type TrkNow } from '../../lib/tracker-audio';
import { wavesShown } from '../../lib/tracker-clips';
import { waveAt } from '../../lib/tracker-draw';

export interface Picture { g: CanvasRenderingContext2D; w: number; h: number; colour: string }
type Draw = (p: Picture, now: TrkNow) => void;
/** Colours are read from the canvas's own CSS colour, now and then: the theme may have been changed. */
const COLOUR_MS = 700;

/** A canvas that is drawn on each time the song's state is new (and when `also`, another store, is), in its own CSS
 *  colour and the screen's pixels. */
export function useTrkCanvas(draw: Draw, also?: { subscribe: (f: () => void) => () => void }) {
  const ref = useRef<HTMLCanvasElement>(null), last = useRef(draw);
  last.current = draw;
  useEffect(() => {
    const c = ref.current, g = c?.getContext('2d');
    if (!c || !g) return;
    let w = 0, h = 0, colour = '', read = -1e9;
    const paint = (now: TrkNow) => {
      if (!w || !h) return;
      const t = performance.now();
      if (t - read > (also ? 60 : COLOUR_MS)) { colour = getComputedStyle(c).color; read = t; }
      const k = devicePixelRatio || 1;
      if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
      g.setTransform(k, 0, 0, k, 0, 0); g.clearRect(0, 0, w, h);
      last.current({ g, w, h, colour }, now);
    };
    const size = new ResizeObserver(([e]) => { w = e.contentRect.width; h = e.contentRect.height; paint(useTrkNow.getState()); });
    size.observe(c);
    const off = useTrkNow.subscribe(paint), off2 = also?.subscribe(() => paint(useTrkNow.getState()));
    // (a theme that changes while all is still)
    const theme = new MutationObserver(() => { read = -1e9; paint(useTrkNow.getState()); });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { size.disconnect(); off(); off2?.(); theme.disconnect(); };
  }, [also]);
  return ref;
}

const stroke = (p: Picture, wide: number, alpha: number) => { p.g.strokeStyle = p.colour; p.g.globalAlpha = alpha; p.g.lineWidth = wide; p.g.lineJoin = 'round'; };
const middle = (p: Picture) => { stroke(p, 1, 0.3); p.g.beginPath(); p.g.moveTo(0, Math.round(p.h / 2) + 0.5); p.g.lineTo(p.w, Math.round(p.h / 2) + 0.5); p.g.stroke(); };

/** a voice as it sounds: its waveform, more waves the higher the note, as high as its envelope is */
export function VoiceScope({ voice, className }: { voice: number; className?: string }) {
  const ref = useTrkCanvas((p, now) => {
    const r = now.regs[(voice / 3) | 0], o = (voice % 3) * 7, level = now.levels[voice] ?? 0;
    if (!r || level < 2 || !(r[o + 4] & 0xf0)) { middle(p); return; }
    const hz = (r[o] | (r[o + 1] << 8)) * trkClock(trk().song) / 16_777_216, n = wavesShown(hz), width = r[o + 2] | ((r[o + 3] & 15) << 8), control = r[o + 4];
    const amp = Math.pow(level / 255, 0.6) * (p.h / 2 - 2.5), mid = p.h / 2, dots = Math.max(24, Math.round(p.w));
    // (the noise is another one each time)
    const from = control & 0x80 ? (now.clock * 7 + now.count) * 0.37 : 0;
    p.g.beginPath();
    for (let i = 0; i <= dots; i++) { const y = mid + (1 - 2 * waveAt(control, from + i / dots * n, width)) * amp; if (i) p.g.lineTo(i / dots * p.w, y); else p.g.moveTo(0, y); }
    stroke(p, 5, 0.14 + 0.1 * level / 255); p.g.stroke(); stroke(p, 1.6, 0.55 + 0.45 * level / 255); p.g.stroke();
  });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

const wave = new Float32Array(2048);
/** the whole sound, held still at a place where it goes up through the middle */
export function SoundScope({ className }: { className?: string }) {
  const ref = useTrkCanvas(p => {
    if (!trkScope(wave)) { middle(p); return; }
    const N = 900, end = wave.length - N;
    let from = 0, top = 0.02;
    for (let i = 1; i < end; i++) if (wave[i - 1] < 0 && wave[i] >= 0) { from = i; break; }
    for (let i = 0; i < N; i++) top = Math.max(top, Math.abs(wave[from + i]));
    // (a quiet sound is drawn a little larger than it is, so that it is seen)
    const amp = (p.h / 2 - 2) * Math.min(1, Math.pow(top, 0.5) * 1.25) / top, dots = Math.max(32, Math.round(p.w));
    p.g.beginPath();
    for (let i = 0; i <= dots; i++) { const y = p.h / 2 - wave[from + Math.min(N - 1, Math.floor(i / dots * N))] * amp; if (i) p.g.lineTo(i / dots * p.w, y); else p.g.moveTo(0, y); }
    stroke(p, 1.5, 0.9); p.g.stroke();
  });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** the sample that plays: how far it is, as a bar that runs across */
export function SampleScope({ className }: { className?: string }) {
  const ref = useTrkCanvas((p, now) => {
    middle(p);
    if (now.sample < 0) return;
    const x = now.sample * p.w;
    p.g.fillStyle = p.colour; p.g.globalAlpha = 0.28; p.g.fillRect(0, 3, x, p.h - 6);
    p.g.globalAlpha = 1; p.g.fillRect(Math.max(0, x - 2), 2, 2.5, p.h - 4);
  });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
