/* A picture of the library in its real size (spec 10.6, Verklig storlek): its 320 × 200 pixels as a C64 shows them (one
 * of characters or sprites as many as it has), over the window, a pixel of the C64's a whole number of the display's. It opens at 1×; 2×, 3× and as large as the window
 * has room for are beside it. An interlaced picture (IFLI, multicolour interlace) is two frames in turn, which a C64
 * mixes by flickering between them: so does this (lib/interlace.ts), and with Flicker off they are shown blended. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { LibraryItem } from '@mimir/core';
import { Icon } from '../lib/icons';
import { interlaceClock, PAL_FRAMES } from '../lib/interlace';
import { itemImage, itemWhat, LIB_COLORS, pictureFrames } from '../lib/library';
import { cx } from '../lib/util';
import { useRoom } from './ScriptScreen';

/** its size: C64 pixels made so many times as large (0: as large as there is room for) */
type Size = 0 | 1 | 2 | 3;
const SIZES: readonly { size: Size; label: string; title: string }[] = [
  { size: 1, label: '1×', title: 'Its real size' },
  { size: 2, label: '2×', title: 'Twice its real size' },
  { size: 3, label: '3×', title: 'Three times its real size' },
  { size: 0, label: 'Fill', title: 'As large as the window has room for' },
];

/** whether two frames flicker, kept in localStorage; from the start they do, but not where the computer is set to show
 *  less motion */
const KEY = 'kr.library.flicker';
const keptFlicker = (): boolean => {
  try { const v = localStorage.getItem(KEY); if (v) return v === 'on'; } catch { /* as from the start */ }
  return !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
};

export function LibraryPicture({ item, onClose }: { item: LibraryItem; onClose: () => void }) {
  const [size, setSize] = useState<Size>(1);
  const [flicker, setFlicker] = useState(keptFlicker);
  const [rate, setRate] = useState(0);
  const [body, setBody] = useState<HTMLDivElement | null>(null);
  const room = useRoom(body);
  const cv = useRef<HTMLCanvasElement>(null), back = useRef<HTMLButtonElement>(null);
  const frames = useMemo(() => pictureFrames(item), [item]);
  const whole = useMemo(() => itemImage(item, 1, !!item.mc, LIB_COLORS), [item]), W = whole.width, H = whole.height;
  const two = frames.length === 2, turns = two && flicker;

  useEffect(() => {
    const ctx = cv.current?.getContext('2d');
    if (!ctx) return;
    if (!turns) { ctx.putImageData(new ImageData(whole.rgba, W, H), 0, 0); return; }
    const images = frames.map(f => new ImageData(f, W, H)), clock = interlaceClock();
    let raf = 0, shown = -1;
    const tick = (t: number) => {
      const c = clock(t);
      if (c.frame !== shown) { shown = c.frame; ctx.putImageData(images[shown], 0, 0); }
      setRate(Math.round(c.rate));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [whole, frames, turns, W, H]);

  // Esc closes it, and only that
  useEffect(() => {
    back.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const setTurns = (on: boolean) => {
    setFlicker(on);
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not kept */ }
  };
  // (whole pixels of the display to each of the C64's: the dither of a picture shows uneven ones as stripes)
  const fits = Math.floor(Math.min(room.w / W, room.h / H) * room.dpr);
  const scale = Math.max(1, size ? Math.round(size * room.dpr) : fits) / room.dpr;
  return createPortal(
    <div className="c64s-large lib-real" role="dialog" aria-modal="true" aria-label={`${item.name} as a C64 shows it`}>
      <div className="c64s-large-head">
        <button ref={back} className="btn small c64s-large-back" aria-label="Close the picture" title="Back to the library (Esc, or a click on the picture)" onClick={onClose}><Icon name="left" size={13} />Back</button>
        <Icon name="image" size={14} /><span className="c64s-title lib-real-name" title={`${item.name}: ${itemWhat(item)}`}>{item.name}</span>
        <span className="lib-real-sizes" role="group" aria-label="Size of the picture">
          {SIZES.map(s => <button key={s.size} className={cx('btn small', size === s.size && 'on')} aria-pressed={size === s.size} title={s.size === 1 ? `${s.title}: ${W} × ${H} pixels` : s.title} onClick={() => setSize(s.size)}>{s.label}</button>)}
        </span>
        {two && <label className="check lib-real-flicker" title={`An interlaced picture is two frames shown in turn, ${Math.round(PAL_FRAMES)} a second on a C64, and it flickers there too. Here each is held for as many of the display's refreshes as come nearest that. Off: the two blended, as the eye mixes them`}>
          <input type="checkbox" checked={flicker} onChange={e => setTurns(e.target.checked)} /><span>Flicker{turns && rate ? <span className="lib-real-rate">, {rate} frames a second</span> : null}</span></label>}
      </div>
      <div className="c64s-large-body lib-real-body" ref={setBody} onClick={onClose}>
        <canvas ref={cv} width={W} height={H} role="img" aria-label={`${item.name}: ${turns ? 'its two frames in turn' : two ? 'its two frames blended' : itemWhat(item)}`} style={{ width: W * scale, height: H * scale }} />
      </div>
    </div>,
    document.body,
  );
}
