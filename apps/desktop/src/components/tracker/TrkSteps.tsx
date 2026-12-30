/* An instrument's steps (SidTracker, spec 10.10): a block for each on the time the note lasts, as wide as it is long and
 * as high as its pitch, with its waveform under it. A block is dragged up and down for the pitch and by its right edge
 * for the length; the row of waveforms is painted; the flag says which step it goes on from after the last. A step with a
 * filter of its own has its letter over it. */
import React, { useEffect, useRef, useState } from 'react';
import { NOTE_MAX, noteName, STEPS_MAX, trkRemoveStep, trkSetStepFilter, trkSetStepFrames, trkSetStepLoop, trkSetStepPitch, trkSetStepWave, type TrkInstrument } from '@mimir/core';
import { CHORDS, chordOf, chordSteps, clamp, copyStep, hex, nextWave, pickWave, pitchText, setStepFixed, STEP_FILTERS, stepFilter, stepHeight, stepPlaces, stepRange, timeText, waveKind, waveName, WAVES } from '../../lib/tracker-draw';
import { trkColour, trkUi } from '../../lib/tracker-ui';
import { cx } from '../../lib/util';
import { Icon } from '../../lib/icons';
import { Chip, dragFrom, Handle, keepFocus, LoopFlag, Plot, useLive, voiceOf, WaveGlyph, type EditIns } from './TrkHandles';

const LEAST = 13, LEFT = 40, TAIL = 40;
/** what the filter lets through while a step lasts, to choose in a menu */
const filterItems = (i: TrkInstrument, k: number, change: EditIns) => STEP_FILTERS.map(f => ({ label: f.name, checked: (i.steps[k].filter ?? 0) === f.v, run: () => change('Filter of a step', x => trkSetStepFilter(x, k, f.v)) }));

interface Props { i: TrkInstrument; ins: number; step: number; setStep: (n: number) => void; change: EditIns; channels: number; base: number; fps: number }
export function TrkSteps({ i, ins, step, setStep, change, channels, base, fps }: Props) {
  /** what the picture holds while a block is held: it stays as it is, so that the block follows the pointer */
  const [held, setHeld] = useState<{ lo: number; hi: number } | null>(null), blocks = useRef<SVGGElement>(null), scroll = useRef<HTMLDivElement>(null), now = useRef(-1);
  const [scale, setScale] = useState<number | null>(null);
  const steps = i.steps, n = steps.length, whole = steps.every(s => s.abs), min = n * LEAST + LEFT + TAIL;
  useLive(t => {
    const v = voiceOf(t, ins), at = v < 0 ? -1 : t.voices[v].step, g = blocks.current;
    if (!g) return;
    if (at !== now.current) g.children[now.current]?.classList.remove('now');
    now.current = at;
    const el = g.children[at] as SVGElement | undefined;
    if (el) { el.classList.add('now'); el.style.setProperty('--now', trkColour(v, channels)); }
  });
  const focus = (k: number) => scroll.current?.querySelector<SVGGElement>(`[data-h="s${k}"]`)?.focus();
  useEffect(() => { const e = scroll.current; if (e && e.scrollWidth > e.clientWidth) scroll.current?.querySelector(`[data-h="s${step}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [step]);
  const pitch = (k: number, p: number) => change('Pitch of a step', x => trkSetStepPitch(x, k, x.steps[k].abs ? clamp(p, 0, 95) : clamp(p, -48, 48)), `pitch${k}`);
  const frames = (k: number, f: number) => change('Length of a step', x => trkSetStepFrames(x, k, clamp(f, 1, 254)), `len${k}`);
  const wave = (k: number, w: number, key?: string) => change('Waveform of a step', x => trkSetStepWave(x, k, w), key);
  const remove = (k: number) => { change('Remove a step', x => trkRemoveStep(x, k)); setStep(Math.max(0, Math.min(k, n - 2))); };
  const menu = (k: number) => (x: number, y: number) => {
    setStep(k);
    const s = steps[k];
    trkUi.menu(x, y, [
      ...WAVES.map(w => ({ label: w.name, checked: (s.wave & 0xf0) === w.bit, run: () => wave(k, pickWave(s.wave, w.bit, false)) })), { sep: true as const },
      { label: s.abs ? 'Go with the note played' : 'A note of its own', run: () => change('Fixed note', q => setStepFixed(q, k, !s.abs, base)) },
      ...(i.filter.use === 'off' ? [] : [{ label: 'Filter', children: filterItems(i, k, change) }]),
      { label: 'Copy after it', icon: 'copy' as const, run: () => { change('Copy a step', q => copyStep(q, k)); setStep(k + 1); } },
      ...(n > 1 ? [{ label: 'Remove', key: 'Del', icon: 'trash' as const, run: () => remove(k) }] : []),
    ]);
  };
  return (
    <>
      <div className="trk-scroll" ref={scroll}>
        <Plot label="The steps" min={min}>
          {(w, h) => {
            const at = stepPlaces(steps, Math.max(n * LEAST, w - LEFT - TAIL), LEAST), k0 = scale ?? at.scale, fit = stepRange(steps, base), range = held ? { lo: Math.min(held.lo, fit.lo), hi: Math.max(held.hi, fit.hi) } : fit;
            if (scale) { at.x = [0]; for (const s of steps) at.x.push(at.x[at.x.length - 1] + Math.max(LEAST, s.frames * scale)); at.width = at.x[n]; }
            // (a low picture does without the frames written)
            const low = h < 112, cells = h - (low ? 26 : 40), top = low ? 20 : 24, floor = Math.max(top + 24, cells - 6), semi = (floor - top) / (range.hi - range.lo), y = (p: number) => floor - (p - range.lo) * semi, x = (k: number) => LEFT + at.x[k], end = x(n), bar = clamp(semi * 1.6, 9, 15);
            const every = range.hi - range.lo > 50 ? 24 : 12, lines: number[] = [];
            for (let p = Math.ceil(range.lo / every) * every; p <= range.hi; p += every) lines.push(p);
            const loop = i.stepLoop, after: React.ReactNode[] = [], bars = (k: number, bx: number, bw: number, key: string, cls: string) => <rect key={key} className={cx('trk-ghost', cls, `wk-${waveKind(steps[k].wave)}`)} x={bx} y={y(stepHeight(steps[k], base)) - bar / 2} width={Math.max(0, Math.min(bw, w - bx))} height={bar} />;
            if (loop < 0) after.push(bars(n - 1, end - 1, w - end + 1, 'held', 'held'));
            else for (let bx = end, k = loop, g = 0; bx < w && g < 60; g++) { after.push(bars(k, bx + 1, at.x[k + 1] - at.x[k] - 2, `g${g}`, 'again')); bx += at.x[k + 1] - at.x[k]; k = k + 1 < n ? k + 1 : loop; }
            const stepAt = (px: number) => { for (let k = n - 1; k >= 0; k--) if (px >= x(k)) return k; return 0; };
            const flagX = loop < 0 ? end : x(loop) + 6;
            return (
              <>
                <rect className="trk-back" x={0} y={0} width={w} height={h} />
                {lines.map(p => <g key={p}><line className={cx('trk-grid', p === 0 && !whole && 'strong')} x1={0} x2={w} y1={y(p)} y2={y(p)} /><text className="trk-t" x={4} y={y(p) - 3}>{whole ? noteName(clamp(base + p + 1, 1, NOTE_MAX)) : p === 0 ? 'note' : p > 0 ? `+${p}` : `−${-p}`}</text></g>)}
                <rect className="trk-cellrow" x={0} y={cells} width={w} height={h - cells} />
                {loop >= 0 && <rect className="trk-loopband" x={x(loop)} y={top - 10} width={end - x(loop)} height={cells - top + 10} />}
                {after}
                <g ref={blocks}>
                  {steps.map((s, k) => {
                    const bx = x(k), bw = x(k + 1) - bx, by = y(stepHeight(s, base)), kind = `wk-${waveKind(s.wave)}`, own = stepFilter(i, s), long = `${s.frames} frame${s.frames > 1 ? 's' : ''}${own.v ? `, ${own.name.toLowerCase()}` : ''}`;
                    return (
                      <g key={k} className={cx('trk-dstep', kind, k === step && 'on')}>
                        <rect className="column" x={bx} y={top - 10} width={bw} height={cells - top + 10} />
                        {own.v > 0 && <text className="trk-t filter" x={bx + bw / 2} y={top + 3} textAnchor="middle">{own.sign.length * 6 < bw ? own.sign : '•'}</text>}
                        <Handle id={`s${k}`} x={bx + bw / 2} y={by} way="y" tab={k === step} className="block" name={`Step ${k + 1} of ${n}: ${waveName(s.wave)}, ${long}. Pitch`} value={s.pitch}
                          text={s.abs ? `${pitchText(s)}, always` : s.pitch ? `${pitchText(s)} semitones` : 'The note itself'} code={`${waveName(s.wave)}, ${long}`} onPick={() => setStep(k)} menu={menu(k)}
                          title={`Step ${k + 1}: ${waveName(s.wave)}, ${long}. Drag up and down: its pitch. Keys: ↑ ↓ (Shift: an octave), ← → the step beside it, Shift+← → its length, Delete`}
                          grab={() => { setHeld(range); const from = s.pitch; return (_dx, dy) => pitch(k, Math.round(from - dy / semi)); }} end={() => setHeld(null)}
                          nudge={(dx, dy, big) => { if (dy) pitch(k, s.pitch + dy * (big ? 12 : 1)); else if (big) frames(k, s.frames + dx); else { const to = clamp(k + dx, 0, n - 1); setStep(to); focus(to); } }} remove={n > 1 ? () => { remove(k); requestAnimationFrame(() => focus(Math.min(k, n - 2))); } : undefined}>
                          <rect className="hit" x={-bw / 2} y={top - 10 - by} width={bw} height={cells - top + 10} />
                          <rect className="trk-sbar" x={-bw / 2 + 1} y={-bar / 2} width={bw - 2} height={bar} rx={Math.min(3, bar / 3)} />
                          {bw >= 27 && floor - top > 44 && <text className="pitch" y={by < top + 22 ? bar / 2 + 12 : -bar / 2 - 5} textAnchor="middle">{pitchText(s)}</text>}
                        </Handle>
                        <g className="cell" onPointerUp={keepFocus} onContextMenu={e => { e.preventDefault(); e.stopPropagation(); menu(k)(e.clientX, e.clientY); }}
                          onPointerDown={e => {
                            if (e.button) return;
                            e.stopPropagation(); setStep(k);
                            const paint = nextWave(s.wave) & 0xf0, left = e.currentTarget.ownerSVGElement!.getBoundingClientRect().left, x0 = e.clientX - left, done = new Set([k]);
                            wave(k, nextWave(s.wave), 'paint');
                            // (a quick stroke passes over steps between two places it is seen at: those too)
                            let was = k;
                            dragFrom(e, dx => { const to = stepAt(x0 + dx), by = Math.sign(to - was); for (; was !== to;) { was += by; if (!done.has(was)) { done.add(was); wave(was, pickWave(steps[was].wave, paint, false), 'paint'); } } if (by) setStep(to); }, () => focus(was));
                          }}>
                          <title>{`${waveName(s.wave)}. Click: the next waveform; draw along to paint more steps; the right button: pick one`}</title>
                          <rect className="cellbox" x={bx + 0.5} y={cells + 1.5} width={bw - 1} height={22} rx={3} />
                          <svg x={bx + 1} y={cells + 4} width={bw - 2} height={17} viewBox={bw >= 26 ? '0 0 26 16' : `${13 - bw / 2} 0 ${bw} 16`}><WaveGlyph wave={s.wave} /></svg>
                        </g>
                        {!low && bw > String(s.frames).length * 6 && <text className="trk-t" x={bx + bw / 2} y={h - 4} textAnchor="middle">{s.frames}</text>}
                      </g>
                    );
                  })}
                </g>
                {/* (over the steps, so that an edge can be taken hold of on both sides, as far as the steps beside it leave room) */}
                <g>
                  {steps.map((s, k) => {
                    const bw = x(k + 1) - x(k), bx = x(k), by = y(stepHeight(s, base)), long = `${s.frames} frame${s.frames > 1 ? 's' : ''}`, back = clamp(bw * 0.4, 5, 10), ahead = k === n - 1 ? 12 : clamp((x(k + 2) - x(k + 1)) * 0.25, 3, 10);
                    return (
                      <g key={k} className={cx('trk-dstep', `wk-${waveKind(s.wave)}`, k === step && 'on')}>
                        <Handle id={`e${k}`} x={bx + bw} y={by} way="x" tab={k === step} className="edge" name={`Step ${k + 1}: length`} text={`${long}, ${timeText(s.frames / fps * 1000)}`} code={hex(s.frames, 2)} value={s.frames} onPick={() => setStep(k)}
                          title="Drag sideways: how long this step lasts. Keys: ← → (Shift: ten frames)" menu={menu(k)}
                          grab={() => { setScale(k0); const from = s.frames; return dx => frames(k, Math.round(from + dx / k0)); }} end={() => setScale(null)} nudge={(dx, dy, big) => frames(k, s.frames + (dx + dy) * (big ? 10 : 1))}>
                          <rect className="hit" x={-back} y={-16} width={back + ahead} height={32} rx={3} /><path className="grip" d="M-3 -4v8" />
                        </Handle>
                      </g>
                    );
                  })}
                </g>
                <text className="trk-t" x={4} y={h - 4}>{w > 200 && !low ? 'frames' : ''}</text>
                <path className={cx('trk-loopline', loop >= 0 && 'on')} d={`M${loop < 0 ? LEFT : x(loop)} 11H${end}`} />
                <LoopFlag x={flagX} y={11} on={loop >= 0} at={loop} places={[...steps.map((_, k) => x(k) + 6), end]} name="The step it goes on from after the last" word={loop >= 0 ? (end - flagX > 56 ? 'round' : undefined) : flagX - LEFT > 56 ? 'held' : undefined} text={loop >= 0 ? `Goes round from step ${loop + 1}` : 'The last step is held'}
                  set={k => change('Where the steps go round', q => trkSetStepLoop(q, k), 'steploop')} />
              </>
            );
          }}
        </Plot>
      </div>
      <div className="trk-row extra" role="group" aria-label="Chords">
        <span className="trk-rowname">Chord</span>
        {CHORDS.map(c => <Chip key={c.name} on={chordOf(i) === c.name} aria-label={c.what} title={`${c.what}: its notes in turn, one step each, round and round. Again: one note`} onClick={() => { const off = chordOf(i) === c.name; change(off ? 'No chord' : c.what, x => chordSteps(x, off ? [0] : c.notes)); setStep(0); }}>{c.name}</Chip>)}
      </div>
    </>
  );
}
/** beside the panel's title: a step more, one less, and whether it goes with the note */
/** the keys go to a step of the panel a button is in, when it has been drawn */
const toStep = (e: React.MouseEvent, k: number) => { const p = e.currentTarget.closest('.trk-panel'); requestAnimationFrame(() => p?.querySelector<SVGGElement>(`[data-h="s${k}"]`)?.focus({ preventScroll: true })); };
export function StepTools({ i, step, setStep, change, base }: { i: TrkInstrument; step: number; setStep: (n: number) => void; change: EditIns; base: number }) {
  const s = i.steps[step], n = i.steps.length, own = stepFilter(i, s);
  return (
    <>
      {i.filter.use !== 'off' && <Chip on={own.v > 0} aria-label={`Filter of this step: ${own.name}`} title="What the filter lets through while this step lasts, as a frame of band-pass in a drum over a bass with low-pass. Else it is as the filter is set" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); trkUi.menu(r.left, r.bottom + 2, filterItems(i, step, change)); }}>{own.v ? `Filter ${own.sign}` : 'Filter'}</Chip>}
      <Chip on={s.abs} title="Fixed: this step has a note of its own whatever is played, as a drum's have. Else its pitch goes with the note" onClick={() => change('Fixed note', x => setStepFixed(x, step, !s.abs, base))}>Fixed</Chip>
      <button className="icon-btn trk-mini" title="A copy of this step after it" aria-label="Copy this step after it" disabled={n >= STEPS_MAX} onClick={e => { change('Copy a step', x => copyStep(x, step)); setStep(step + 1); toStep(e, step + 1); }}><Icon name="plus" size={14} /></button>
      <button className="icon-btn trk-mini" title="Remove this step (Delete)" aria-label="Remove this step" disabled={n < 2} onClick={e => { change('Remove a step', x => trkRemoveStep(x, step)); const to = Math.max(0, Math.min(step, n - 2)); setStep(to); toStep(e, to); }}><Icon name="trash" size={13} /></button>
    </>
  );
}
