/* The waveform of an instrument's step (SidTracker, spec 10.10): two of its cycles as the chip makes them, a handle on
 * the pulse's edge, and the waveforms to pick from. What a voice that plays it sounds like now is drawn over it. */
import React, { useRef } from 'react';
import { PULSE_MAX, trkSetStepWave, WAVE, type TrkInstrument } from '@mimir/core';
import { clamp, hex, pickWave, shiftCurve, waveKind, waveName, wavePath, WAVES } from '../../lib/tracker-draw';
import { trkColour } from '../../lib/tracker-ui';
import { cx } from '../../lib/util';
import { Chip, Handle, Plot, useLive, voiceOf, voiceReg, WaveGlyph, type EditIns } from './TrkHandles';

const percent = (v: number): string => `${Number((v / 40.96).toFixed(v < 410 ? 1 : 0))} %`;
/** the waveforms' bits beside them, as they are said here */
const MORE: readonly { bit: number; name: string; what: string; off?: boolean }[] = [
  { bit: WAVE.ring, name: 'Ring', what: 'Ring modulation: a triangle that turns over with the note of the voice before it, for bells and metal' },
  { bit: WAVE.sync, name: 'Sync', what: 'Sync: the wave starts over with each cycle of the voice before it, for tearing leads' },
  { bit: WAVE.gate, name: 'Let go', what: 'The note is let go while this step lasts: its release begins', off: true },
  { bit: WAVE.test, name: 'Stop', what: 'The oscillator stands still while this step lasts (the test bit)' },
];

export function TrkWave({ i, ins, step, all, change, channels }: { i: TrkInstrument; ins: number; step: number; all: boolean; change: EditIns; channels: number }) {
  const wave = i.steps[step].wave, first = i.pulse.points[0].v, live = useRef<SVGPathElement>(null), box = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const steps = (what: string, f: (w: number) => number) => change(what, x => x.steps.reduce((n, s, k) => (k === step || (all && !s.abs) ? trkSetStepWave(n, k, f(s.wave)) : n), x));
  const wide = (dv: number, from = i.pulse) => change('Pulse width', x => { const p = shiftCurve(from, dv, PULSE_MAX); return p === x.pulse ? x : { ...x, pulse: p }; }, 'width');
  useLive(n => {
    const p = live.current, v = voiceOf(n, ins);
    if (!p) return;
    const w = v < 0 ? 0 : voiceReg(n, v, 4);
    p.style.display = w & 0xf0 ? '' : 'none';
    p.ownerSVGElement?.classList.toggle('plays', !!(w & 0xf0));
    if (!(w & 0xf0)) return;
    const pw = voiceReg(n, v, 2) | (voiceReg(n, v, 3) & 15) << 8, b = box.current;
    p.style.color = trkColour(v, channels);
    p.setAttribute('d', wavePath(w, pw, b, 2, 0.12 + 0.88 * n.levels[v] / 255));
  });
  return (
    <>
      <Plot label={`Waveform: ${waveName(wave)}`} className={`wk-${waveKind(wave)}`} low={18}>
        {(w, h) => {
          const y = Math.min(14, h / 5), b = box.current = { x: 10, y, w: w - 20, h: h - 2 * y }, cycle = b.w / 2, x = b.x + cycle * first / 4096, mid = b.y + b.h / 2, has = !!(wave & WAVE.pulse) && !(wave & WAVE.test);
          const line = wavePath(wave, first, b);
          return (
            <>
              <line className="trk-grid" x1={0} x2={w} y1={mid} y2={mid} /><line className="trk-grid dash" x1={b.x + cycle} x2={b.x + cycle} y1={4} y2={h - 4} />
              <path className="trk-area" d={`${line}L${b.x + b.w} ${mid}L${b.x} ${mid}Z`} />
              <path className="trk-line wave" d={line} />
              <path ref={live} className="trk-line live" style={{ display: 'none' }} />
              {wave & (WAVE.ring | WAVE.sync) ? <text className="trk-t" x={w - 6} y={h - 4} textAnchor="end">with the voice before it</text> : null}
              {!(wave & 0xf0) && <text className="trk-t" x={w / 2} y={mid - 8} textAnchor="middle">no waveform: silent</text>}
              {has && (
                <>
                  <line className="trk-edge" x1={x} x2={x} y1={b.y} y2={b.y + b.h} />
                  <Handle x={x} y={mid} way="x" name="Pulse width" text={`Pulse width ${percent(first)}`} code={hex(first, 3)} value={first}
                    title={`Pulse width: ${percent(first)}.${i.pulse.points.length > 1 ? ' Moves the whole curve of the pulse width up or down.' : ''} Drag sideways (Shift: finely), or ← →`}
                    grab={() => { const from = i.pulse; return dx => wide(dx / cycle * 4096, from); }} nudge={(dx, dy, big) => wide((dx + dy) * (big ? 256 : 16))} />
                </>
              )}
            </>
          );
        }}
      </Plot>
      <div className="trk-waves" role="group" aria-label="Waveforms">
        {WAVES.map(o => (
          <button key={o.bit} className={cx('trk-wave', `wk-${waveKind(o.bit)}`)} aria-pressed={!!(wave & o.bit)} aria-label={o.name} title={`${o.name}: ${o.what}. Ctrl or Shift and click: together with the others`}
            onClick={e => { const also = e.ctrlKey || e.shiftKey || e.metaKey; steps(`Waveform: ${o.name.toLowerCase()}`, w => pickWave(w, o.bit, also)); }}>
            <WaveGlyph wave={o.bit} w={30} h={18} /><span>{o.bit === WAVE.saw ? 'Saw' : o.name}</span>
          </button>
        ))}
      </div>
      <div className="trk-row extra">
        {MORE.map(o => <Chip key={o.bit} on={!!(wave & o.bit) !== !!o.off} title={o.what} onClick={() => { const on = !(wave & o.bit); steps(o.name, w => clamp(on ? w | o.bit : w & ~o.bit, 0, 255)); }}>{o.name}</Chip>)}
      </div>
    </>
  );
}
