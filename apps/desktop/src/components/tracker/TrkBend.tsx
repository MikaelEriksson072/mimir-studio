/* An instrument's pitch curve (SidTracker, spec 10.10): how far the pitch goes from the note's as the note goes on, drawn
 * with handles as the pulse width is. The note itself is the line in the middle, and what is near it has the most room, the
 * more so the smaller the curve is. */
import React from 'react';
import type { TrkInstrument } from '@mimir/core';
import { bendText, pitchText } from '../../lib/tracker-draw';
import { trkColour } from '../../lib/tracker-ui';
import { TrkCurveView, Shapes } from './TrkCurveView';
import { voiceOf, type EditIns } from './TrkHandles';

/** (in the order they are wanted where there is no room for all: a semitone has it in a small curve) */
const LINES = [0, 12, -12, 1, -1, 24, -24].map(n => ({ v: n * 32, text: n ? pitchText({ pitch: n, abs: false }) : 'note', strong: !n }));
export function TrkBend({ i, ins, change, channels, fps }: { i: TrkInstrument; ins: number; change: EditIns; channels: number; fps: number }) {
  const curve = (what: string, g: (c: typeof i.bend) => typeof i.bend, key?: string) => change(what, x => { const c = g(x.bend); return c === x.bend ? x : { ...x, bend: c }; }, key);
  return (
    <>
      <TrkCurveView kind="bend" curve={i.bend} fps={fps} label="Pitch curve" set={curve} text={bendText} lines={LINES}
        live={n => { const v = voiceOf(n, ins); return v < 0 ? null : { age: n.voices[v].bend, value: n.voices[v].bent, colour: trkColour(v, channels) }; }} />
      <div className="trk-row extra">
        <span className="trk-rowname">Shape</span>
        <Shapes curve={i.bend} kind="bend" what="pitch" set={curve} />
      </div>
    </>
  );
}
