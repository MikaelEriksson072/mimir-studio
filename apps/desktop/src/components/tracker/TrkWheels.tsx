/* The two wheels of a MIDI keyboard, beside the keys of SidTracker's piano (spec 10.10): dragged up and down with the mouse
 * they do what those of a device do, and what it is set to (lib/tracker-turns.ts), and they go along with the device's
 * own as these are turned. The pitch wheel goes back to its middle as it is let go; the other stays where it is put. */
import React, { useEffect, useRef } from 'react';
import { useTracker } from '../../store/tracker';
import { hasMiddle, isTurned, pairOn, springsBack, TURNS, turnedTo, turnText, type TrkPair, type TrkWheel } from '../../lib/tracker-learn';
import { learning } from '../../lib/tracker-midi';
import { pressed, turnControl, useTurns } from '../../lib/tracker-turns';
import { cx } from '../../lib/util';

export function TrkWheels() {
  return <div className="trk-whl" role="group" aria-label="Wheels"><Wheel on="w|pitch" name="Pitch wheel" short="Pitch" /><Wheel on="w|mod" name="Modulation wheel" short="Mod" /></div>;
}

/** what a wheel does, and what it gives at a place */
const doing = (p: TrkPair): string => TURNS.find(t => t.does === p.does)?.what ?? 'does nothing now';
const gives = (p: TrkPair, x: number): string => (isTurned(p.does) ? turnText(p.on, p.does, turnedTo(p, x)) : 'nothing');

function Wheel({ on, name, short }: { on: TrkWheel; name: string; short: string }) {
  const p = useTracker(s => pairOn(s.pairs, on))!, x = useTurns(s => s.at[on] ?? 0), least = hasMiddle(on) ? -1 : 0, back = springsBack(on);
  /** where the pointer took hold of it, and where it was then */
  const held = useRef<{ y: number; x: number } | null>(null), box = useRef<HTMLDivElement>(null);
  const to = (v: number) => turnControl(on, Math.max(least, Math.min(1, v))), letGo = () => { if (!held.current) return; held.current = null; pressed(null); if (back) to(0); };
  // (folded away with it held)
  useEffect(() => () => letGo(), []);
  return (
    <div ref={box} className={cx('trk-whl-w', x !== 0 && 'on', !isTurned(p.does) && 'idle')} style={{ '--at': (x - least) / (1 - least) } as React.CSSProperties} role="slider" tabIndex={0} aria-orientation="vertical" aria-label={name}
      aria-valuemin={least * 100} aria-valuemax={100} aria-valuenow={Math.round(x * 100)} aria-valuetext={gives(p, x)}
      title={`${name}: ${doing(p)}. Drag it up and down${back ? '; it goes back as you let go' : ''}. Right-click: what it does, and how far`}
      onContextMenu={e => { e.preventDefault(); letGo(); learning(true, 'turn'); }}
      onPointerDown={e => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); held.current = { y: e.clientY, x }; pressed(on); }}
      onPointerMove={e => { const h = held.current; if (h) to(h.x + (h.y - e.clientY) / box.current!.clientHeight * (1 - least)); }} onPointerUp={letGo} onPointerCancel={letGo}
      onKeyDown={e => {
        const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (e.ctrlKey || e.altKey || e.shiftKey || (!d && e.key !== 'Home' && e.key !== 'End')) return;
        e.preventDefault(); e.stopPropagation();
        to(d ? x + d / (back ? 4 : 16) : e.key === 'Home' ? least : 1);
      }}
      onKeyUp={e => { if (back && /^(Arrow|Home|End)/.test(e.key)) to(0); }} onBlur={() => { if (back && !held.current && x) to(0); }}>
      <i aria-hidden="true" /><span aria-hidden="true">{short}</span>
    </div>
  );
}
