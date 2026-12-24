/* The sign on SidTracker's tab while its song plays (spec 10.10): three bars that go with the music in the place of the
 * tab's icon, just as wide, so that the row of tabs stays as it was. While another tab is shown, pointing at it (or the
 * Tab key's coming to it) opens a small box under it with Stop. */
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../lib/icons';
import { tabLevels, useTabSound } from '../lib/tab-keys';

/** how long the box waits before it goes, ms: the pointer is on its way to it */
const LINGER = 280;

export function TabSound({ icon, name, shown }: { icon: IconName; name: string; shown: boolean }) {
  const stop = useTabSound(s => s.stop), bars = useRef<HTMLSpanElement>(null), [at, setAt] = useState<{ x: number; y: number } | null>(null), late = useRef(0);
  const stay = () => clearTimeout(late.current), go = () => { stay(); late.current = window.setTimeout(() => setAt(null), LINGER); };
  useEffect(() => {
    const el = bars.current, tab = el?.closest('button');
    if (!el || !tab || !stop) return;
    const has = [0, 0, 0];
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const n = tabLevels.now;
      has.forEach((h, i) => {
        // (six voices: two to a bar)
        const l = Math.max(n[i] ?? 0, n[i + 3] ?? 0) / 255, to = l > h ? l : h * 0.86;
        if (Math.abs(to - h) < 0.004) return;
        has[i] = to; (el.children[i] as HTMLElement).style.transform = `scaleY(${(0.2 + 0.8 * Math.min(1, to)).toFixed(3)})`;
      });
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [stop]);
  useEffect(() => {
    const tab = bars.current?.closest('button');
    if (!tab || !stop || shown) { setAt(null); return; }
    const open = () => { stay(); const r = tab.getBoundingClientRect(); setAt({ x: Math.max(8, Math.min(window.innerWidth - 232, r.left)), y: r.bottom + 4 }); };
    const focused = () => { if (tab.matches(':focus-visible')) open(); };
    tab.addEventListener('pointerenter', open); tab.addEventListener('pointerleave', go); tab.addEventListener('focus', focused); tab.addEventListener('blur', go);
    return () => { stay(); tab.removeEventListener('pointerenter', open); tab.removeEventListener('pointerleave', go); tab.removeEventListener('focus', focused); tab.removeEventListener('blur', go); };
  }, [stop, shown]);
  if (!stop) return <Icon name={icon} size={14} />;
  return (
    <>
      <span className="tab-sound" ref={bars} aria-hidden><i /><i /><i /></span>
      {/* (what is pressed in the box is not a press of the tab it belongs to) */}
      {at && createPortal(
        <div className="tab-stop" style={{ left: at.x, top: at.y }} role="group" aria-label={`${name} plays`} onPointerEnter={stay} onPointerLeave={go} onClick={e => e.stopPropagation()}>
          <span>{name} plays</span><button className="btn" title={`Stop ${name}'s music`} onClick={() => { stop(); setAt(null); }}><Icon name="stop" size={14} />Stop</button>
        </div>, document.body)}
    </>
  );
}
