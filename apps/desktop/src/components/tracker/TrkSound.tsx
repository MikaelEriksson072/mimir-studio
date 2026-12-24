/* The small picture of an instrument as it sounds (SidTracker, spec 10.10): a note held for half a second and let go,
 * played by core's TrkPlayer to nobody, a little at a time when the window has nothing else to do. */
import React, { useEffect, useState } from 'react';
import { newInstrument, TrkPlayer, trkClock, type SidModel, type TrkInstrument, type TrkSong } from '@mimir/core';

const RATE = 8000, SECONDS = 1, PART = 0.1, BARS = 80;
export function TrkSound({ i, song, model, note }: { i: TrkInstrument; song: TrkSong; model: SidModel; note: number }) {
  const [bars, setBars] = useState<number[]>([]), { clock } = song;
  useEffect(() => {
    let idle = 0, stop = false;
    const wait = window.setTimeout(() => {
      // (the voice before it has a note with no waveform: what rings or is synchronised needs one)
      const quiet = { ...newInstrument(''), sr: 0, steps: [{ frames: 1, wave: 1, pitch: 0, abs: false }] };
      const p = new TrkPlayer({ ...song, sids: 1, models: [model, model], instruments: [i, quiet], samples: [], volume: 15 }, RATE), peaks: number[] = [], per = RATE * SECONDS / BARS;
      p.run(trkClock({ clock }) / 20);
      p.engine.noteOn(0, note, 2); p.engine.noteOn(1, note, 1);
      let part = 0, rest: number[] = [];
      const go = () => {
        if (stop) return;
        if (part === SECONDS / PART / 2) p.engine.noteOff(1);
        rest = rest.concat([...p.run(trkClock({ clock }) * PART).left]);
        while (rest.length >= per) { let top = 0; for (const v of rest.splice(0, per)) top = Math.max(top, Math.abs(v)); peaks.push(top); }
        if (++part * PART < SECONDS - 1e-6) idle = requestIdleCallback(go, { timeout: 500 }); else setBars(peaks);
      };
      go();
    }, 250);
    return () => { stop = true; clearTimeout(wait); cancelIdleCallback(idle); };
  }, [i, note, clock, model]); // eslint-disable-line react-hooks/exhaustive-deps
  const top = Math.max(0.12, ...bars);
  return (
    <svg className="trk-sound" width={BARS * 2} height={20} role="img" aria-label="As it sounds: a note held for half a second and let go"><title>As it sounds: a note held for half a second and let go</title>
      {bars.map((b, k) => { const h = Math.max(0.6, b / top * 9.5); return <rect key={k} className={k < BARS / 2 ? '' : 'tail'} x={k * 2} y={10 - h} width={1.3} height={h * 2} />; })}
    </svg>
  );
}
