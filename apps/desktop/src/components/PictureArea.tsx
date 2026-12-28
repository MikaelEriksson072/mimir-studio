/* The picture itself in Convert picture (spec 13.5w), with the part of it that is converted: drawn with the mouse, moved,
 * pulled at its corners and edges, moved with the arrow keys, or typed as numbers. The wheel makes the picture larger where
 * the pointer is, and the middle button moves it. Over the part are the edges of the sprites or the cells it becomes, and
 * what is outside is dark. While a colour is picked (see-through), a click gives the colour under it instead. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MutableRefObject, type PointerEvent, type ReactNode } from 'react';
import type { ConvArea } from '@mimir/core';
import type { ConvKey } from '../lib/picconv';
import { drawnArea, GRIPS, movedArea, partOf, pulledArea, shownScale, typedIn, zoomStep, type Grip, type Pt, type Size } from '../lib/picarea';
import { cx } from '../lib/util';

export interface PictureAreaProps {
  picture: ImageBitmap;
  /** the part marked (null: all of it) */
  area: ConvArea | null;
  onArea: (a: ConvArea | null) => void;
  /** the shape a mark keeps, its width to its height; null: any */
  shape: number | null;
  /** where the sprites or the cells meet, and what of the part is drawn: in the picture's pixels */
  lines: { x: number[]; y: number[]; used: ConvArea };
  /** a colour is being picked: the next click gives it (null: the picture is see-through there itself) */
  picking: boolean;
  onPick: (c: ConvKey | null) => void;
  /** asked before Esc closes the view: true, and it was used here (a drag put back) */
  esc: MutableRefObject<(() => boolean) | null>;
  /** more about what is taken, under the numbers */
  children?: ReactNode;
}

type Drag = { how: 'draw' | 'move' | 'pan' | Grip; was: ConvArea | null; from: Pt; off: Pt; x: number; y: number; moved: boolean; left: number; top: number };

/** one of a mark's numbers, typed: Enter (or leaving it) takes it, ↑ and ↓ one more and less, with Shift eight */
function Num({ label, short, title, value, onAsk }: { label: string; short: string; title: string; value: number; onAsk: (v: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [value]);
  const typed = () => { if (draft == null) return; const t = draft.trim(); setDraft(null); if (t !== '' && Number(t) !== value) onAsk(Number(t)); };
  return (
    <label className="pca-num" title={title}><span aria-hidden>{short}</span>
      <input className="mono" aria-label={label} inputMode="numeric" value={draft ?? String(value)} {...(draft != null ? { 'data-draft': '' } : {})} onChange={e => setDraft(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))} onBlur={typed}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); typed(); } else if (e.key === 'Escape' && draft != null) { e.stopPropagation(); setDraft(null); }
          else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); onAsk(Math.max(0, value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 8 : 1))); }
        }} /></label>
  );
}

export function PictureArea({ picture, area, onArea, shape, lines, picking, onPick, esc, children }: PictureAreaProps) {
  const W = picture.width, H = picture.height, img = useMemo<Size>(() => ({ width: W, height: H }), [W, H]);
  const view = useRef<HTMLDivElement | null>(null), stage = useRef<HTMLDivElement | null>(null), canvas = useRef<HTMLCanvasElement | null>(null);
  const [room, setRoom] = useState<Size>({ width: 0, height: 0 });
  /** (null: as large as all of it is seen, which follows the window) */
  const [zoom, setZoom] = useState<number | null>(null);
  const [dragging, setDragging] = useState<Drag['how'] | null>(null);
  const dpr = window.devicePixelRatio || 1;

  // (its whole size, scrollbars and all: they come and go with the zoom)
  useLayoutEffect(() => {
    const v = view.current;
    if (!v) return;
    const see = () => { const b = v.getBoundingClientRect(), width = Math.floor(b.width) - 22, height = Math.floor(b.height) - 22; setRoom(r => (r.width === width && r.height === height ? r : { width, height })); };
    see();
    const o = new ResizeObserver(see);
    o.observe(v);
    return () => o.disconnect();
  }, []);
  // (one that is put away has no size, and cannot be drawn)
  useLayoutEffect(() => { const c = canvas.current?.getContext('2d'); if (c && W && H) { c.clearRect(0, 0, W, H); c.drawImage(picture, 0, 0); } }, [picture, W, H]);

  const fitted = shownScale(img, { width: Math.max(1, room.width), height: Math.max(1, room.height) }, dpr, 16), scale = zoom != null && zoom > fitted ? zoom : fitted;

  /* ---- larger and smaller, the place under the pointer (else the middle) left where it is ---- */
  const kept = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const zoomBy = (dir: 1 | -1, at?: { clientX: number; clientY: number }) => {
    const v = view.current, s = stage.current, next = zoomStep(scale, dir, fitted, dpr, img);
    if (!v || !s || (next ?? fitted) === scale) return;
    const vr = v.getBoundingClientRect(), r = s.getBoundingClientRect(), cx = at?.clientX ?? vr.left + vr.width / 2, cy = at?.clientY ?? vr.top + vr.height / 2;
    kept.current = { x: (cx - r.left) / r.width, y: (cy - r.top) / r.height, cx, cy };
    setZoom(next);
  };
  useLayoutEffect(() => {
    const k = kept.current, v = view.current, s = stage.current;
    kept.current = null;
    if (!k || !v || !s) return;
    const r = s.getBoundingClientRect();
    v.scrollLeft += r.left + k.x * r.width - k.cx; v.scrollTop += r.top + k.y * r.height - k.cy;
  }, [scale]);
  const wheel = useRef(zoomBy), turned = useRef(0);
  wheel.current = zoomBy;
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const on = (e: WheelEvent) => {
      // (with Shift it scrolls sideways, as everywhere)
      if (e.shiftKey || !e.deltaY) return;
      e.preventDefault();
      // (a mouse's wheel turns 100 or 120 a notch, a touchpad a few at a time)
      const d = e.deltaMode ? e.deltaY * 33 : e.deltaY;
      turned.current = Math.sign(d) === Math.sign(turned.current) ? turned.current + d : d;
      if (Math.abs(turned.current) < 60) return;
      turned.current = 0;
      wheel.current(d < 0 ? 1 : -1, e);
    };
    v.addEventListener('wheel', on, { passive: false });
    return () => v.removeEventListener('wheel', on);
  }, []);

  /* ---- the mark drawn, moved and pulled ---- */
  const drag = useRef<Drag | null>(null), last = useRef({ clientX: 0, clientY: 0 }), going = useRef(0);
  const place = (e: { clientX: number; clientY: number }): Pt => { const r = stage.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / Math.max(1, r.width)) * W, y: ((e.clientY - r.top) / Math.max(1, r.height)) * H }; };
  const follow = () => {
    const d = drag.current, v = view.current, e = last.current;
    if (!d || !v) return;
    if (d.how === 'pan') { v.scrollLeft = d.left - (e.clientX - d.x); v.scrollTop = d.top - (e.clientY - d.y); return; }
    // (a hand that shakes as it clicks draws nothing)
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
    d.moved = true;
    const p = place(e), cur = d.was ?? { x: 0, y: 0, w: W, h: H };
    const next = d.how === 'draw' ? drawnArea(d.from, p, img, shape) : d.how === 'move' ? movedArea(cur, p.x - d.from.x, p.y - d.from.y, img) : pulledArea(cur, d.how, { x: p.x + d.off.x, y: p.y + d.off.y }, img, shape);
    if (next) onArea(partOf(next, img));
  };
  const act = useRef(follow);
  act.current = follow;
  /** the pointer outside the view with a drag on: the picture scrolls under it */
  const scrollOn = useCallback(() => {
    going.current = 0;
    const v = view.current, d = drag.current;
    if (!v || !d || d.how === 'pan') return;
    const r = v.getBoundingClientRect(), { clientX: x, clientY: y } = last.current, by = (a: number, lo: number, hi: number) => (a < lo ? a - lo : a > hi ? a - hi : 0) * 0.15;
    const dx = by(x, r.left, r.right), dy = by(y, r.top, r.bottom), was = [v.scrollLeft, v.scrollTop];
    if (!dx && !dy) return;
    v.scrollLeft += dx; v.scrollTop += dy;
    if (v.scrollLeft !== was[0] || v.scrollTop !== was[1]) act.current();
    going.current = requestAnimationFrame(scrollOn);
  }, []);
  const stop = useCallback(() => { drag.current = null; setDragging(null); if (going.current) cancelAnimationFrame(going.current); going.current = 0; }, []);
  useEffect(() => () => { if (going.current) cancelAnimationFrame(going.current); }, []);
  useEffect(() => {
    esc.current = () => { const d = drag.current; if (!d) return false; stop(); if (d.how !== 'pan') onArea(d.was); return true; };
    return () => { esc.current = null; };
  }, [esc, onArea, stop]);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    const v = view.current, el = e.target as HTMLElement;
    if (!v || drag.current || (e.button !== 0 && e.button !== 1)) return;
    // (on a scrollbar: it is the browser's)
    const vr = v.getBoundingClientRect();
    if (el === v && (e.clientX - vr.left > v.clientLeft + v.clientWidth || e.clientY - vr.top > v.clientTop + v.clientHeight)) return;
    const from = place(e);
    if (e.button === 0 && picking) {
      e.preventDefault();
      if (from.x < 0 || from.y < 0 || from.x >= W || from.y >= H) return;
      const c = canvas.current?.getContext('2d')?.getImageData(Math.floor(from.x), Math.floor(from.y), 1, 1).data;
      if (c) onPick(c[3] < 128 ? null : [c[0], c[1], c[2]]);
      return;
    }
    if (e.button === 1) e.preventDefault();
    const grip = el.dataset.grip as Grip | undefined, how: Drag['how'] = e.button === 1 ? 'pan' : grip ?? (el.dataset.mark != null ? 'move' : 'draw'), a = area ?? { x: 0, y: 0, w: W, h: H };
    // (a corner is pulled from where it is, not from where in its square it was taken)
    const off = grip ? { x: (grip.includes('w') ? a.x : grip.includes('e') ? a.x + a.w : from.x) - from.x, y: (grip[0] === 'n' ? a.y : grip[0] === 's' ? a.y + a.h : from.y) - from.y } : { x: 0, y: 0 };
    drag.current = { how, was: area, from, off, x: e.clientX, y: e.clientY, moved: how === 'pan', left: v.scrollLeft, top: v.scrollTop };
    last.current = { clientX: e.clientX, clientY: e.clientY };
    setDragging(how);
    e.currentTarget.setPointerCapture(e.pointerId);
    stage.current?.focus({ preventScroll: true });
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    last.current = { clientX: e.clientX, clientY: e.clientY };
    follow();
    if (!going.current) scrollOn();
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key], n = e.shiftKey ? 8 : 1;
    if (by && area) onArea(partOf(e.ctrlKey ? typedIn(area, by[0] ? 'w' : 'h', Math.max(1, (by[0] ? area.w : area.h) + (by[0] || by[1]) * n), img, shape) : movedArea(area, by[0] * n, by[1] * n, img), img));
    else if (e.ctrlKey && e.key.toLowerCase() === 'a') onArea(null);
    else if (!e.ctrlKey && (e.key === '+' || e.key === '-')) zoomBy(e.key === '+' ? 1 : -1);
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  const cur = area ?? { x: 0, y: 0, w: W, h: H }, u = lines.used, ask = (k: 'x' | 'y' | 'w' | 'h') => (v: number) => onArea(partOf(typedIn(cur, k, v, img, shape), img));
  const pos = (x: number, y: number) => ({ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` });
  // (lines too near each other would hide the picture)
  const wide = (v: number[], from: number) => v.length > 0 && ((v[1] ?? v[0]) - (v[1] != null ? v[0] : from)) * scale >= 7;
  const grid = `${wide(lines.x, u.x) ? lines.x.map(x => `M${x} ${u.y}V${u.y + u.h}`).join('') : ''}${wide(lines.y, u.y) ? lines.y.map(y => `M${u.x} ${y}H${u.x + u.w}`).join('') : ''}`;
  const box = (a: ConvArea) => `M${a.x} ${a.y}H${a.x + a.w}V${a.y + a.h}H${a.x}Z`, cut = u.x > cur.x + 1e-6 || u.y > cur.y + 1e-6 || u.w < cur.w - 1e-6 || u.h < cur.h - 1e-6;
  const small = cur.w * scale < 34 || cur.h * scale < 34;
  return (
    <div className="pca" role="group" aria-label="The part converted">
      <div className="pca-head">
        <span className="pca-cap">{picking ? 'Click the see-through colour' : area ? 'The part marked is converted' : 'Drag over the part to convert'}</span>
        <span className="pca-zoom" role="group" aria-label="Size of the picture itself">
          <button type="button" className="btn tiny" aria-label="Smaller" title="Smaller (the wheel, or −)" disabled={scale <= fitted} onClick={() => zoomBy(-1)}>−</button>
          <output title="Pixels of the screen to a pixel of the picture">{Math.round(scale * dpr * 100)} %</output>
          <button type="button" className="btn tiny" aria-label="Larger" title="Larger (the wheel, or +)" onClick={() => zoomBy(1)}>+</button>
          <button type="button" className="btn tiny" title="All of the picture seen" disabled={scale === fitted} onClick={() => setZoom(null)}>See all</button>
        </span>
      </div>
      <div ref={view} className={cx('pca-view', picking && 'picking', dragging && `drag-${dragging}`)} onPointerDown={down} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
        onDoubleClick={() => { if (!picking) onArea(null); }}>
        <div ref={stage} className={cx('pca-stage', small && 'small')} tabIndex={0} style={{ width: W * scale, height: H * scale }} onKeyDown={keys} aria-label="Mark a part of the picture: the arrow keys move it, with Ctrl they change its size"
          title={picking || dragging ? undefined : area ? 'Drag it to move it, its corners and edges to change its size; drag beside it to mark another part. A double-click takes all of the picture. The wheel makes the picture larger' : 'Drag over the part to convert. The wheel makes the picture larger, the middle button moves it'}>
          <canvas ref={canvas} width={W} height={H} className={cx(scale * dpr >= 1 && 'sharp')} role="img" aria-label="The picture itself" />
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
            {area && <path className="pca-out" fillRule="evenodd" d={`M0 0H${W}V${H}H0Z${box(cur)}`} />}
            {cut && <path className="pca-cut" fillRule="evenodd" d={`${box(cur)}${box(u)}`} />}
            {grid && <><path className="pca-grid under" d={grid} /><path className="pca-grid" d={grid} /></>}
            {area && <><path className="pca-edge under" d={box(cur)} /><path className="pca-edge" d={box(cur)} /></>}
          </svg>
          {area && <div className="pca-mark" data-mark="" style={{ ...pos(cur.x, cur.y), width: `${(cur.w / W) * 100}%`, height: `${(cur.h / H) * 100}%` }} />}
          {!picking && GRIPS.filter(g => g.length === 2 || !small).map(g => (
            <i key={g} className={`pca-grip ${g}`} data-grip={g} style={pos(g.includes('w') ? cur.x : g.includes('e') ? cur.x + cur.w : cur.x + cur.w / 2, g[0] === 'n' ? cur.y : g[0] === 's' ? cur.y + cur.h : cur.y + cur.h / 2)} />
          ))}
          {dragging && dragging !== 'pan' && area && <span className={cx('pca-size', cur.y * scale < 22 && 'in')} style={pos(cur.x, cur.y)}>{cur.w} × {cur.h}</span>}
        </div>
      </div>
      <div className="pca-row" role="group" aria-label="The part in numbers">
        <Num label="Left edge of the part" short="X" title="Where the part begins, in pixels from the picture's left edge" value={cur.x} onAsk={ask('x')} />
        <Num label="Top edge of the part" short="Y" title="Where the part begins, in pixels from the picture's top" value={cur.y} onAsk={ask('y')} />
        <Num label="Width of the part" short="W" title="How many pixels wide the part is" value={cur.w} onAsk={ask('w')} />
        <Num label="Height of the part" short="H" title="How many pixels high the part is" value={cur.h} onAsk={ask('h')} />
        <button type="button" className="btn tiny" disabled={!area} onClick={() => onArea(null)} title="All of the picture converted again (a double-click on it, or Ctrl+A)">Whole picture</button>
      </div>
      {children}
    </div>
  );
}
