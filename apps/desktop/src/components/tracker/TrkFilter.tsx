/* An instrument's filter (SidTracker, spec 10.10): whether it goes through it, the cutoff over the time a note lasts,
 * and beside it, on the same heights, what the filter lets through, whose peak is the handle of the resonance. */
import React, { useRef } from 'react';
import { type SidModel, type TrkFilterUse, type TrkInstrument } from '@mimir/core';
import { clamp, CUT_HZ, cutoffHz, filterGain, hex, hzText, registerOf, resonanceGain, valueAt } from '../../lib/tracker-draw';
import { trkColour } from '../../lib/tracker-ui';
import { TrkCurveView, Shapes, type Geo } from './TrkCurveView';
import { Chip, Choice, Handle, useLive, voiceOf, type EditIns } from './TrkHandles';

const USES: readonly { v: TrkFilterUse; name: string; title: string }[] = [
  { v: 'off', name: 'Off', title: 'Off: this instrument goes past the filter' },
  { v: 'own', name: 'Own', title: 'Own: this instrument goes through the filter, and the filter follows the curve drawn here' },
  { v: 'join', name: 'Join', title: 'Join: this instrument goes through the filter as another instrument has set it (a SID has one filter for its three voices)' },
];
const MODES: readonly { bit: number; name: string; title: string }[] = [
  { bit: 1, name: 'Low', title: 'Low-pass: lets through what is below the cutoff. The usual one, for basses' },
  { bit: 2, name: 'Band', title: 'Band-pass: lets through what is around the cutoff' },
  { bit: 4, name: 'High', title: 'High-pass: lets through what is above the cutoff, thin and sharp' },
];
/** the most that is let through, at the right edge */
const GAIN = 2.75;

export function TrkFilterView({ i, ins, change, channels, fps, model }: { i: TrkInstrument; ins: number; change: EditIns; channels: number; fps: number; model: SidModel }) {
  const f = i.filter, own = f.use === 'own', resp = useRef<SVGPathElement>(null), geo = useRef<Geo | null>(null);
  const filter = (what: string, g: Partial<TrkInstrument['filter']>, key?: string) => change(what, x => ({ ...x, filter: { ...x.filter, ...g } }), key);
  const curve = (what: string, g: (c: typeof f.cutoff) => typeof f.cutoff, key?: string) => change(what, x => { const c = g(x.filter.cutoff); return c === x.filter.cutoff ? x : { ...x, filter: { ...x.filter, cutoff: c } }; }, key);
  const gainX = (g: Geo, gain: number) => g.x0 + 3 + (g.w - 13) * clamp(gain / GAIN, 0, 1);
  /** what goes through at each height, drawn standing up */
  const through = (g: Geo, cut: number, res: number, mode: number) => { const n = Math.round((g.floor - g.top) / 2), hz = cutoffHz(cut, model); let d = ''; for (let k = 0; k <= n; k++) d += `${k ? 'L' : 'M'}${gainX(g, filterGain(cutoffHz(valueAt('cutoff', k / n), model), hz, res, mode, model)).toFixed(1)} ${(g.floor - (g.floor - g.top) * k / n).toFixed(1)}`; return d; };
  useLive(n => {
    const p = resp.current, g = geo.current, v = voiceOf(n, ins), sid = (v / 3) | 0, on = v >= 0 && f.use !== 'off' && g;
    if (!p) return;
    p.style.display = on ? '' : 'none';
    if (!on || !g) return;
    const r = n.regs[sid];
    p.style.color = trkColour(v, channels);
    p.setAttribute('d', through(g, (r[0x16] << 3) | (r[0x15] & 7), r[0x17] >> 4, (r[0x18] >> 4) & 7));
  });
  const res = (v: number) => { const r = clamp(Math.round(v), 0, 15); if (r !== f.resonance) filter('Resonance', { resonance: r }, 'res'); };
  return (
    <>
      <TrkCurveView kind="cutoff" curve={f.cutoff} fps={fps} label="Cutoff" dim={!own} set={curve}
        text={v => hzText(cutoffHz(v, model))} code={v => hex(v, 3)} lines={CUT_HZ.filter(hz => hz < cutoffHz(2047, model) && hz > cutoffHz(0, model)).map(hz => ({ v: registerOf(hz, model), text: hzText(hz) })).reverse()}
        live={n => { const v = voiceOf(n, ins), k = (v / 3) | 0, r = n.regs[k]; return v < 0 || n.filters[k]?.ins !== ins ? null : { age: n.filters[k].at, value: (r[0x16] << 3) | (r[0x15] & 7), colour: trkColour(v, channels) }; }}
        side={{ w: 78, draw: (g, picked) => {
          geo.current = g;
          const cut = f.cutoff.points[picked]?.v ?? 0, at = (r: number) => gainX(g, resonanceGain(r, model)), y = g.y(cut), d = through(g, cut, f.resonance, f.mode);
          return (
            <g className="trk-resp">
              <rect x={g.x0} y={0} width={g.w} height={g.floor + 18} className="trk-sideback" /><line className="trk-grid dash" x1={gainX(g, 1)} x2={gainX(g, 1)} y1={g.top - 6} y2={g.floor} />
              <path className="trk-area" d={`${d}L${g.x0} ${g.top}L${g.x0} ${g.floor}Z`} /><path className="trk-line thin" d={d} />
              <path ref={resp} className="trk-line live" style={{ display: 'none' }} />
              <line className="trk-guide" x1={g.x0} x2={at(f.resonance)} y1={y} y2={y} />
              <Handle x={at(f.resonance)} y={y} way="x" name="Resonance" text={`Resonance ${f.resonance} of 15`} code={hex(f.resonance, 1)} value={f.resonance} className="alt"
                title="Resonance: how much the sound is lifted at the cutoff itself. Drag sideways, or ← →" grab={() => { const from = at(f.resonance); return dx => { let best = 0; for (let r = 1; r < 16; r++) if (Math.abs(at(r) - from - dx) < Math.abs(at(best) - from - dx)) best = r; res(best); }; }} nudge={(dx, dy) => res(f.resonance + dx + dy)} />
              <text className="trk-t" x={g.x0 + g.w / 2} y={g.floor + 13} textAnchor="middle">lets through</text>
            </g>
          );
        } }} />
      {!own && <p className="trk-over"><span>{f.use === 'off' ? 'Not through the filter' : 'Through the filter, as another instrument sets it'}</span><button className="btn tiny" title="The filter follows this instrument's own curve" onClick={() => filter('Filter on', { use: 'own' })}>Use this curve</button></p>}
      <div className="trk-row extra">
        <span className="trk-dseg multi" role="group" aria-label="What the filter lets through">
          {MODES.map(m => <button key={m.bit} aria-pressed={!!(f.mode & m.bit)} title={`${m.title}. Several may be on together`} disabled={!own} onClick={() => filter(`${m.name}-pass`, { mode: f.mode ^ m.bit })}>{m.name}</button>)}
        </span>
        <Shapes curve={f.cutoff} kind="cutoff" what="cutoff" set={curve} disabled={!own} />
      </div>
    </>
  );
}
/** whether it goes through the filter: beside the panel's title */
export const FilterUse = ({ i, change }: { i: TrkInstrument; change: EditIns }) =>
  <Choice label="The filter" value={i.filter.use} options={USES} set={v => change(`Filter: ${v}`, x => (x.filter.use === v ? x : { ...x, filter: { ...x.filter, use: v } }))} />;

const percent = (v: number): string => `${Math.round(v / 40.96)} %`;
const PULSE_LINES = [{ v: 1024, text: '25 %' }, { v: 2048, text: '50 %', strong: true }, { v: 3072, text: '75 %' }];
/** The pulse width over the time a note lasts. */
export function TrkPulse({ i, ins, change, channels, fps }: { i: TrkInstrument; ins: number; change: EditIns; channels: number; fps: number }) {
  const curve = (what: string, g: (c: typeof i.pulse) => typeof i.pulse, key?: string) => change(what, x => { const c = g(x.pulse); return c === x.pulse ? x : { ...x, pulse: c }; }, key);
  const used = i.steps.some(s => s.wave & 0x40);
  return (
    <>
      <TrkCurveView kind="pulse" curve={i.pulse} fps={fps} label="Pulse width" dim={!used} set={curve} text={percent} code={v => hex(v, 3)} lines={PULSE_LINES}
        live={n => { const v = voiceOf(n, ins), r = n.regs[(v / 3) | 0], o = (v % 3) * 7; return v < 0 || !used ? null : { age: n.voices[v].pulse, value: r[o + 2] | (r[o + 3] & 15) << 8, colour: trkColour(v, channels) }; }} />
      {!used && <p className="trk-over"><span>No step of this instrument has the pulse waveform</span></p>}
      <div className="trk-row extra">
        <span className="trk-rowname">Shape</span>
        <Shapes curve={i.pulse} kind="pulse" what="pulse width" set={curve} />
      </div>
    </>
  );
}
/** whether it goes on over the notes: beside the panel's title */
export const PulseOver = ({ i, change }: { i: TrkInstrument; change: EditIns }) =>
  <Chip on={i.pulseGoesOn} title="Over notes: the curve goes on from note to note in place of starting anew with each. For slow pads and arpeggios" onClick={() => change('Pulse width over notes', x => ({ ...x, pulseGoesOn: !x.pulseGoesOn }))}>Over notes</Chip>;
