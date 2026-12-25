/* An instrument's pitch over the time of a note (SidTracker, spec 10.10): its fine tuning, a handle at the beginning
 * that lifts the pitch above the note's or puts it under, and its vibrato, the pitch's wave after its delay, with a
 * handle for when it begins and one on its first top for how fast and how deep it is. */
import React from 'react';
import { TUNE_MAX, type TrkInstrument } from '@mimir/core';
import { clamp, hex, timeText, vibratoHz, vibratoSemis } from '../../lib/tracker-draw';
import { Chip, Handle, Plot, type EditIns } from './TrkHandles';

/** the longest that can be drawn: beyond it a vibrato is a siren (a file may have more, and keeps it until it is moved) */
const SLOWEST = 20, LATEST = 255;
/** the speed one that was off begins with, in frames each way: five times a second */
const USUAL = 5;

export function TrkVibrato({ i, change, fps }: { i: TrkInstrument; change: EditIns; fps: number }) {
  const v = i.vibrato, on = v.speed > 0 && v.depth > 0;
  const put = (what: string, f: Partial<TrkInstrument['vibrato']>, key?: string) => change(what, x => { const n = { ...x.vibrato, ...f }; return n.speed === x.vibrato.speed && n.depth === x.vibrato.depth && n.delay === x.vibrato.delay ? x : { ...x, vibrato: n }; }, key);
  const retune = (n: number, key?: string) => change('Fine tuning', x => { const t = clamp(n, -TUNE_MAX, TUNE_MAX); return t === x.tune ? x : { ...x, tune: t }; }, key);
  const cents = Math.round(i.tune * 100 / 32), tuned = cents ? `${cents > 0 ? '+' : '−'}${Math.abs(cents)}` : '0';
  const semis = vibratoSemis(v), deep = `±${semis >= 1 ? Number(semis.toFixed(1)) : Number(semis.toFixed(2))} semitone${semis > 1 ? 's' : ''}`;
  return (
    <>
      <Plot label="Pitch">
        {(w, h) => {
          const x0 = 34, room = w - 46, zero = (h - 26) / 2 + 2, lift = Math.min(16, Math.max(4, zero / 3)), mid = zero - i.tune / TUNE_MAX * lift, tall = Math.max(8, zero - 14 - lift), wait = room * 0.4, base = h - 18, least = 14, most = Math.max(60, room);
          // (the delay's room is shared so that the short ones have most of it; a wave is as wide as it is slow)
          const dx = (d: number) => x0 + wait * Math.sqrt(d / LATEST), dOf = (x: number) => clamp(Math.round(((x - x0) / wait) ** 2 * Math.sign(x - x0) * LATEST), 0, LATEST);
          const half = (s: number) => least + (most - least) * clamp(s, 0, SLOWEST) / SLOWEST, sOf = (px: number) => clamp(Math.round((px - least) / (most - least) * SLOWEST), 1, SLOWEST);
          const start = dx(v.delay), hw = half(v.speed || USUAL), top = on ? tall * v.depth / 15 : 0, px = start + hw / 2;
          let d = `M0 ${mid}H${start}`;
          if (on) for (let x = start, up = true, first = true; x < w; up = !up) { x += first ? hw / 2 : hw; first = false; d += `L${x.toFixed(1)} ${(up ? mid - top : mid + top).toFixed(1)}`; }
          else d += `H${w}`;
          return (
            <>
              <line className="trk-grid" x1={0} x2={w} y1={zero} y2={zero} />{on && <line className="trk-grid dash" x1={start} x2={start} y1={8} y2={base} />}
              <path className="trk-line" d={d} />
              {on ? <><line className="trk-loopline" x1={x0} x2={start} y1={base} y2={base} /><text className="trk-t" x={start + 13} y={base + 3}>delay</text>
                <Handle x={start} y={base} way="x" className="alt" name="Vibrato delay" text={`After ${timeText(v.delay / fps * 1000)}`} code={hex(v.delay, 2)} value={v.delay} title="Delay: how long the note is held still before the vibrato begins. Drag sideways, or ← →"
                  grab={() => m => put('Vibrato delay', { delay: dOf(start + m) }, 'vdelay')} nudge={(kx, ky, big) => put('Vibrato delay', { delay: clamp(v.delay + (kx + ky) * (big ? 10 : 1), 0, LATEST) }, 'vdelay')} /></>
                : <text className="trk-t" x={w / 2} y={mid + 24} textAnchor="middle">pull up for vibrato</text>}
              <Handle x={12} y={mid} way="y" className="alt" name="Fine tuning" text={cents ? `${tuned} cents` : 'In tune with the note'} code={String(i.tune)} value={i.tune}
                title="Fine tuning: up a little sharp, down a little flat; two voices with the same note and different tuning sound wider. Keys: ↑ ↓, Delete: in tune"
                grab={() => (_, my) => retune(Math.round((zero - mid - my) / lift * TUNE_MAX), 'tune')} nudge={(kx, ky, big) => retune(i.tune + (kx + ky) * (big ? 4 : 1), 'tune')} remove={() => retune(0)} />
              <Handle x={px} y={mid - top} name="Vibrato speed and depth" text={on ? `${deep}, ${vibratoHz(v, fps).toFixed(1)} Hz` : 'No vibrato'} code={`${hex(v.speed, 2)} ${hex(v.depth, 1)}`} value={v.depth}
                title={on ? 'Up and down: how deep the vibrato is. Sideways: how slow it is. Keys: ← → ↑ ↓' : 'Drag up: the pitch of a held note waves. Keys: ↑'}
                grab={() => { const from = hw; return (mx, my) => put('Vibrato', { depth: clamp(Math.round((top - my) / tall * 15), 0, 15), speed: Math.abs(mx) < 1 ? v.speed || USUAL : sOf(from + mx * 2) }, 'vib'); }}
                nudge={(kx, ky) => put('Vibrato', { depth: clamp((on ? v.depth : 0) + ky, 0, 15), speed: clamp((v.speed || USUAL) + kx, 1, 63) }, 'vib')} />
            </>
          );
        }}
      </Plot>
      <dl className="trk-reads three"><div><dt>Speed</dt><dd>{on ? `${vibratoHz(v, fps).toFixed(1)} Hz` : '–'}</dd></div><div><dt>Depth</dt><dd title={deep}>{on ? `±${semis >= 1 ? semis.toFixed(1) : semis.toFixed(2)}` : '–'}</dd></div><div><dt>Tuning</dt><dd title="Hundredths of a semitone above or under the note">{tuned}</dd></div></dl>
    </>
  );
}
/** the vibrato on and off: beside the panel's title */
export const VibratoOn = ({ i, change }: { i: TrkInstrument; change: EditIns }) => {
  const on = i.vibrato.speed > 0 && i.vibrato.depth > 0;
  return <Chip on={on} title={on ? 'No vibrato' : 'The pitch of a held note waves'} onClick={() => change(on ? 'Vibrato off' : 'Vibrato on', x => ({ ...x, vibrato: on ? { ...x.vibrato, speed: 0 } : { ...x.vibrato, speed: x.vibrato.speed || USUAL, depth: x.vibrato.depth || 4 } }))}>Vibrato</Chip>;
};
