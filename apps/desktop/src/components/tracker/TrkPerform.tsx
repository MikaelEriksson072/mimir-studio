/* What is turned and held by hand live (SidTracker, spec 10.10): the filter on a surface to draw on, with the shape of
 * what it lets through; the last rows held in a loop; the pitch; the volume, and the button that silences it all. */
import React, { useCallback, useEffect, useRef } from 'react';
import { CUTOFF_MAX, trkVoices, type SidModel } from '@mimir/core';
import { setPref, trk, useTracker } from '../../store/tracker';
import type { TrkNow } from '../../lib/tracker-audio';
import { cutoffHz, filterDb, hzText } from '../../lib/tracker-draw';
import { HOLD_KEYS } from '../../lib/tracker-keys';
import { cutoffAt, holdRows, panic, resonanceAt, setStays, setSweep, sweepTo, transposeTo, useLive, voicesFiltered } from '../../lib/tracker-perform';
import { PAD, padUp, performGone, pressed } from '../../lib/tracker-turns';
import { trkColour } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx } from '../../lib/util';
import { useTrkCanvas, type Picture } from './TrkScopes';

export function TrkPerform() {
  // (Edit is shown with the filter or a loop still held: neither is let go there. A filter that is to stay does)
  useEffect(() => performGone, []);
  return (
    <div className="trk-pf" role="group" aria-label="By hand">
      <Filter /><Hold /><Transpose /><Out />
    </div>
  );
}

const MODES = [{ bit: 1, name: 'Low', what: 'Lets the low tones through: what is over the cutoff is taken away' }, { bit: 2, name: 'Band', what: 'Lets the tones about the cutoff through' }, { bit: 4, name: 'High', what: 'Lets the high tones through: what is under the cutoff is taken away' }];

/** the shape of the filter at a cutoff (0-1 of the register), lying under the surface */
function shape(p: Picture, x: number, res: number, mode: number, model: SidModel, alpha: number): void {
  const at = cutoffHz(x * CUTOFF_MAX, model), y = (db: number) => p.h * (0.42 - Math.max(-30, Math.min(14, db)) / 52), n = Math.max(20, Math.round(p.w / 2));
  p.g.beginPath(); p.g.moveTo(0, p.h);
  for (let i = 0; i <= n; i++) p.g.lineTo(i / n * p.w, y(filterDb(cutoffHz(i / n * CUTOFF_MAX, model), at, res, mode, model)));
  p.g.lineTo(p.w, p.h); p.g.closePath();
  p.g.fillStyle = p.colour; p.g.globalAlpha = alpha; p.g.fill();
}

function Filter() {
  const { mode, voices, stays, sweeping, x, y } = useLive(), n = useTracker(s => trkVoices(s.song)), model = useTracker(s => s.song.models[0]);
  const all = voicesFiltered(), box = useRef<HTMLDivElement>(null);
  const canvas = useTrkCanvas(useCallback((p, now: TrkNow) => {
    const l = useLive.getState(), r = now.regs[0], sid = trk().song.models[0];
    p.g.strokeStyle = p.colour; p.g.lineWidth = 1; p.g.globalAlpha = 0.12;
    for (let i = 1; i < 4; i++) { p.g.beginPath(); p.g.moveTo(Math.round(p.w * i / 4) + 0.5, 0); p.g.lineTo(Math.round(p.w * i / 4) + 0.5, p.h); p.g.moveTo(0, Math.round(p.h * i / 4) + 0.5); p.g.lineTo(p.w, Math.round(p.h * i / 4) + 0.5); p.g.stroke(); }
    // the song's own filter goes on in the picture until the hand takes it
    const own = !!r && now.mode !== 'stop' && !!(r[0x17] & 7) && !!(r[0x18] & 0x70);
    if (!l.sweeping && own) {
      const cx = ((r[0x16] << 3) | (r[0x15] & 7)) / CUTOFF_MAX, res = r[0x17] >> 4;
      shape(p, cx, res, (r[0x18] >> 4) & 7, sid, 0.16);
      p.g.globalAlpha = 0.9; p.g.lineWidth = 1.5; p.g.beginPath(); p.g.arc(8 + cx * (p.w - 16), 8 + (1 - res / 15) * (p.h - 16), 5, 0, 7); p.g.stroke();
      return;
    }
    shape(p, l.x, resonanceAt(l.y), l.mode, sid, l.sweeping ? 0.3 : 0.08);
    const px = 8 + l.x * (p.w - 16), py = 8 + (1 - l.y) * (p.h - 16);
    p.g.globalAlpha = l.sweeping ? 0.55 : 0.2; p.g.beginPath(); p.g.moveTo(px, 0); p.g.lineTo(px, p.h); p.g.moveTo(0, py); p.g.lineTo(p.w, py); p.g.stroke();
    p.g.globalAlpha = l.sweeping ? 1 : 0.4; p.g.fillStyle = p.colour; p.g.beginPath(); p.g.arc(px, py, l.sweeping ? 9 : 6, 0, 7); p.g.fill();
  }, []), useLive);
  const at = (e: React.PointerEvent) => { const r = box.current!.getBoundingClientRect(); sweepTo((e.clientX - r.left - 8) / (r.width - 16), 1 - (e.clientY - r.top - 8) / (r.height - 16)); };
  const keys = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (!d || e.shiftKey || e.ctrlKey || e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    if (!stays) setStays(true);
    sweepTo(x + d[0] * 0.02, y + d[1] / 15);
  };
  const cut = cutoffAt(x), res = resonanceAt(y);
  return (
    <div className="trk-pf-filter">
      <div className="trk-pf-row">
        <h3>Filter</h3>
        <div className="trk-lv-seg" role="group" aria-label="What the filter lets through">{MODES.map(m => <button key={m.bit} className={cx(!!(mode & m.bit) && 'on')} aria-pressed={!!(mode & m.bit)} title={`${m.what} (Shift: several together)`} onClick={e => setSweep({ mode: e.shiftKey ? mode ^ m.bit || m.bit : m.bit })}>{m.name}</button>)}</div>
        <span className="trk-lv-grow" />
        <button className={cx('trk-lv-b wide', stays && 'on')} aria-pressed={stays} title={stays ? 'The filter stays where you leave it. Press: the song has its own again when you let go' : 'Let the filter stay where you leave it (Esc gives the song its own again)'} onClick={() => setStays(!stays)}>Stay</button>
      </div>
      <div ref={box} className={cx('trk-xy', sweeping && 'on')} tabIndex={0} role="slider" aria-label="Filter: cutoff across, resonance up" aria-valuenow={cut} aria-valuemin={0} aria-valuemax={CUTOFF_MAX} aria-valuetext={`Cutoff ${hzText(cutoffHz(cut, model))}, resonance ${res}`}
        title="Hold and draw: the cutoff across, the resonance up. It is the song's own again when you let go"
        onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); pressed(PAD); at(e); }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) at(e); }}
        onPointerUp={padUp} onPointerCancel={padUp} onKeyDown={keys}>
        <canvas ref={canvas} aria-hidden="true" />
        <span className="trk-xy-say" aria-hidden="true">{sweeping ? <><b>{hzText(cutoffHz(cut, model))}</b> <i>${cut.toString(16).toUpperCase().padStart(3, '0')}</i><b>resonance {res}</b></> : 'Draw here'}</span>
      </div>
      <div className={cx('trk-pf-row small', n > 3 && 'six')}>
        <span>Voices</span>
        {Array.from({ length: n }, (_, v) => <button key={v} className={cx('trk-pf-v', !!(all & (1 << v)) && 'on')} style={{ '--c': trkColour(v, n + 1) } as React.CSSProperties} aria-pressed={!!(all & (1 << v))} title={`Voice ${v + 1} goes through the filter you draw, or past it`} aria-label={`Voice ${v + 1} through the filter`} onClick={() => setSweep({ voices: all ^ (1 << v) || 1 << v })}>{v + 1}</button>)}
      </div>
    </div>
  );
}

function Hold() {
  const hold = useLive(s => s.hold);
  // (held with Space or Enter as with the pointer: it is let go with the key, and when Tab leaves it)
  const press = (e: React.KeyboardEvent) => { if (e.key !== ' ' && e.key !== 'Enter') return false; e.preventDefault(); e.stopPropagation(); return true; };
  return (
    <div className="trk-pf-part" role="group" aria-label="Hold the last rows in a loop">
      <h3>Hold the last rows</h3>
      <div className="trk-pf-hold">
        {HOLD_KEYS.map(k => (
          <button key={k.rows} className={cx('trk-lv-b', hold === k.rows && 'live')} title={`Hold: the last ${k.rows === 1 ? 'row goes' : `${k.rows} rows go`} round, and the song is where it would have been when you let go (${k.label})`} aria-label={`Hold the last ${k.rows} ${k.rows === 1 ? 'row' : 'rows'}`}
            onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); holdRows(k.rows); }} onPointerUp={() => holdRows(0)} onPointerCancel={() => holdRows(0)} onContextMenu={e => e.preventDefault()}
            onKeyDown={e => { if (!press(e)) return; if (!e.repeat) holdRows(k.rows); }} onKeyUp={e => { if (press(e)) holdRows(0); }} onBlur={() => holdRows(0)}>
            <b>{k.rows}</b><kbd>{k.label}</kbd>
          </button>
        ))}
      </div>
    </div>
  );
}

function Transpose() {
  const by = useTracker(s => s.transpose), said = by ? `${by > 0 ? '+' : '−'}${Math.abs(by)}` : '0';
  const step = (d: number, text: string, title: string) => <button className="trk-lv-b" title={title} aria-label={title} disabled={by + d > 12 || by + d < -12} onClick={() => transposeTo(by + d)}>{text}</button>;
  return (
    <div className="trk-pf-part line" role="group" aria-label="Pitch">
      <h3>Pitch</h3>
      <div className="trk-pf-pitch">
        {step(-12, '−12', 'An octave down')}{step(-1, '−1', 'A semitone down (Shift+↓)')}
        <button className={cx('trk-lv-b now', by !== 0 && 'live')} title={by ? 'All notes are moved so many semitones. Press: back to the song\'s own pitch' : 'The song\'s own pitch'} aria-label={`Moved ${by} semitones; back to the song's own pitch`} onClick={() => transposeTo(0)}><b>{said}</b></button>
        {step(1, '+1', 'A semitone up (Shift+↑)')}{step(12, '+12', 'An octave up')}
      </div>
    </div>
  );
}

function Out() {
  const volume = useTracker(s => s.volume);
  return (
    <div className="trk-pf-out">
      <label title="How loud the tracker is"><Icon name="speaker" size={15} /><input type="range" min={0} max={100} value={volume} aria-label="Volume" onChange={e => setPref('volume', Number(e.target.value))} /><span>{volume}</span></label>
      <button className="trk-lv-panic" title="Silence at once: the song stopped, all notes let go, and the filter, the loop and the pitch as the song has them" onClick={panic}>Silence</button>
    </div>
  );
}
