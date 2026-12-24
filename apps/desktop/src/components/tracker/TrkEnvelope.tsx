/* The envelope of an instrument, drawn with handles (SidTracker, spec 10.10): the attack's top, the corner where the
 * decay meets the sustain, and the release's end; and how a note begins. A dot goes along it as a voice plays. */
import React, { useRef } from 'react';
import { TRK_ATTACK_MS, TRK_DECAY_MS, type TrkInstrument, type TrkRestart } from '@mimir/core';
import { clamp, envAt, envPath, envPlaces, envY, gripStep, hex, timeText } from '../../lib/tracker-draw';
import { trkColour } from '../../lib/tracker-ui';
import { Chip, Choice, Handle, Plot, Read, useLive, voiceOf, voiceReg, type EditIns } from './TrkHandles';

const STARTS: readonly { v: TrkRestart; name: string; title: string }[] = [
  { v: 'hard', name: 'Hard', title: 'Hard: the envelope is emptied just before each note, so every attack is the same. For drums, basses and most leads' },
  { v: 'soft', name: 'Soft', title: 'Soft: the note before is let go for a moment and dies away into the new one. For pads and strings' },
  { v: 'legato', name: 'Legato', title: 'Legato: only the pitch changes while a note is held, the envelope goes on' },
];
export const envText = (i: TrkInstrument): string => `${timeText(TRK_ATTACK_MS[i.ad >> 4])} · ${timeText(TRK_DECAY_MS[i.ad & 15])} · ${Math.round((i.sr >> 4) / 0.15)} % · ${timeText(TRK_DECAY_MS[i.sr & 15])}`;

export function TrkEnvelope({ i, ins, change, channels }: { i: TrkInstrument; ins: number; change: EditIns; channels: number }) {
  const a = i.ad >> 4, d = i.ad & 15, s = i.sr >> 4, r = i.sr & 15;
  const dot = useRef<SVGGElement>(null), was = useRef(0), rising = useRef(false), size = useRef({ w: 0, h: 0 });
  const ad = (what: string, na: number, nd: number, key: string) => { const v = (clamp(Math.round(na), 0, 15) << 4) | clamp(Math.round(nd), 0, 15); change(what, x => (x.ad === v ? x : { ...x, ad: v }), key); };
  const both = (nd: number, ns: number) => { const x = (a << 4) | clamp(Math.round(nd), 0, 15), y = (clamp(Math.round(ns), 0, 15) << 4) | r; change('Decay and sustain', q => (q.ad === x && q.sr === y ? q : { ...q, ad: x, sr: y }), 'ds'); };
  const rel = (nr: number) => { const v = (s << 4) | clamp(Math.round(nr), 0, 15); change('Release', x => (x.sr === v ? x : { ...x, sr: v }), 'r'); };
  const sus = (ns: number) => { const v = (clamp(Math.round(ns), 0, 15) << 4) | r; change('Sustain', x => (x.sr === v ? x : { ...x, sr: v }), 's'); };
  useLive(n => {
    const g = dot.current, v = voiceOf(n, ins);
    if (!g) return;
    if (v < 0) { g.style.display = 'none'; was.current = 0; return; }
    const level = n.levels[v] / 255, gate = !!(voiceReg(n, v, 4) & 1), p = envPlaces(i.ad, i.sr, size.current.w, size.current.h), l = was.current;
    // (a slow attack stands still from one look to the next: it is on its way up until it is at the top, or falls)
    if (level > l) rising.current = true;
    if (level < l || level >= 1 || !gate) rising.current = false;
    was.current = level;
    const at = envAt(p, i.sr, level, gate, rising.current);
    g.style.display = ''; g.style.color = trkColour(v, channels);
    g.setAttribute('transform', `translate(${at.x.toFixed(1)} ${at.y.toFixed(1)})`);
  });
  return (
    <>
      <Plot label="The envelope">
        {(w, h) => {
          size.current = { w, h };
          const p = envPlaces(i.ad, i.sr, w, h), line = envPath(p, i.sr), y = envY(p, s / 15), v = p.floor - p.top;
          return (
            <>
              <line className="trk-axis" x1={0} x2={w} y1={p.floor} y2={p.floor} />
              <line className="trk-grid" x1={0} x2={w} y1={(p.top + p.floor) / 2} y2={(p.top + p.floor) / 2} />
              <path className="trk-area" d={`${line}L${p.x0} ${p.floor}Z`} />
              <line className="trk-guide" x1={p.peak} x2={p.peak} y1={p.top} y2={p.floor} /><line className="trk-guide" x1={p.corner} x2={p.corner} y1={y} y2={p.floor} /><line className="trk-guide" x1={p.hold} x2={p.hold} y1={y} y2={p.floor} />
              <path className="trk-line" d={line} />
              <Handle x={p.peak} y={p.top} way="x" name="Attack" text={`Attack ${timeText(TRK_ATTACK_MS[a])}`} code={hex(a, 1)} value={a} title="Attack: how long the note takes to its full level. Drag sideways, or ← →"
                grab={() => dx => ad('Attack', a + dx / gripStep(p.stepA), d, 'a')} nudge={(dx, dy) => ad('Attack', a + dx + dy, d, 'a')} />
              <Handle x={p.corner} y={y} name="Decay and sustain" text={`Decay ${timeText(TRK_DECAY_MS[d])}, sustain ${Math.round(s / 0.15)} %`} code={`${hex(d, 1)} ${hex(s, 1)}`} value={s} title="Sideways: the decay, how fast the note falls from its top. Up and down: the sustain, the level it is held at. Keys: ← → ↑ ↓"
                grab={() => (dx, dy) => both(d + dx / gripStep(p.stepD), s - dy / gripStep(v / 15))} nudge={(dx, dy) => both(d + dx, s + dy)} />
              <Handle x={p.end} y={p.floor} way="x" name="Release" text={`Release ${timeText(TRK_DECAY_MS[r])}`} code={hex(r, 1)} value={r} title="Release: how long the note dies away when it is let go. Drag sideways, or ← →"
                grab={() => dx => rel(r + dx / gripStep(p.stepR))} nudge={(dx, dy) => rel(r + dx + dy)} />
              <g ref={dot} className="trk-dot" style={{ display: 'none' }}><circle r={6.5} /><circle r={3} /></g>
            </>
          );
        }}
      </Plot>
      <div className="trk-reads turn">
        <Read name="Attack" text={timeText(TRK_ATTACK_MS[a])} value={a} set={v => ad('Attack', v, d, 'a')} /><Read name="Decay" text={timeText(TRK_DECAY_MS[d])} value={d} set={v => ad('Decay', a, v, 'd')} />
        <Read name="Sustain" text={`${Math.round(s / 0.15)} %`} value={s} set={sus} /><Read name="Release" text={timeText(TRK_DECAY_MS[r])} value={r} set={rel} />
      </div>
      <div className="trk-row extra">
        <Choice label="How a new note begins" value={i.restart} options={STARTS} set={v => change('How a note begins', x => (x.restart === v ? x : { ...x, restart: v }))} />
        <Chip on={i.test} title="Clean start: the waveform starts from its beginning with each note, so that all notes start alike (the test bit in the first frame)" aria-label="Clean start" onClick={() => change('Clean start', x => ({ ...x, test: !x.test }))}>Clean<span className="trk-wideonly"> start</span></Chip>
      </div>
    </>
  );
}
