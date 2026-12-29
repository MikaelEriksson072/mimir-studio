/* The C64's screen with its borders in Convert picture (spec 13.5w), for a picture with sprites in them: the picture is
 * dragged over the screen, moved with the arrow keys and made larger or smaller with Ctrl and the wheel. While it is moved
 * the picture itself is drawn over the screen, with the border drawn over it: closed, as its colour; opened, a shade of
 * it. What a C64 makes of it is shown as soon as it is converted. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MutableRefObject, type PointerEvent, type RefObject } from 'react';
import { BORDERED, borderMoved, borderOpen, borderPlace, borderZones, CONV_FORMATS, CONV_MODES, CONV_PALETTES, type BorderMove, type BorderShape } from '@mimir/core';
import { borderOpts, MOVE_SIZES, type ConvJob } from '../lib/picconv';

const { width: W, height: H, left: LEFT, top: TOP } = BORDERED;
type Job = ConvJob & { kind: 'picture' };
/** a size as it is kept: whole hundredths, between the least and the most */
const sized = (v: number) => Math.min(MOVE_SIZES[1], Math.max(MOVE_SIZES[0], Math.round(v * 100) / 100));
/** a pixel of the picture made is two wide in multicolour: it is moved by whole ones */
export const moveStep = (j: Job): number => (CONV_MODES[CONV_FORMATS[j.opts.format].mode].wide ? 2 : 1);
/** a move as it can be: whole pixels, and some of the picture still seen */
export function movedTo(j: Job, img: { width: number; height: number }, m: BorderMove): BorderMove {
  const by = moveStep(j), size = sized(m.size);
  return { size, ...borderMoved(img, { ...borderOpts(j), size }, { x: by * Math.round(m.x / by), y: Math.round(m.y) }) };
}

/** the picture itself over the screen, lying as `m` says, and the border over it */
function drawOver(ctx: CanvasRenderingContext2D, bmp: ImageBitmap, j: Job, m: BorderMove): void {
  const o = { ...borderOpts(j), ...m }, p = borderPlace(bmp, o), shut = CONV_PALETTES[o.palette].rgb[o.border];
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, p.sx, p.sy, p.sw, p.sh, p.dx, p.dy, p.dw, p.dh);
  // (the four sides and the corners: each is open or closed all over)
  const xs = [0, LEFT, LEFT + 320, W], ys = [0, TOP, TOP + 200, H];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    if (r === 1 && c === 1) continue;
    const open = borderOpen(o, Math.floor((xs[c] + xs[c + 1]) / 2), Math.floor((ys[r] + ys[r + 1]) / 2));
    ctx.fillStyle = open ? 'rgba(150, 140, 255, 0.28)' : `rgba(${shut.join(',')},0.8)`;
    ctx.fillRect(xs[c], ys[r], xs[c + 1] - xs[c], ys[r + 1] - ys[r]);
  }
}

export interface BorderMoving {
  /** the picture is drawn as it is moved, not as a C64 shows it */
  moving: boolean;
  /** how it lies now, moved or not */
  now: BorderMove;
  /** what the canvas gets */
  on: { onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => void; onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => void; onPointerUp: () => void; onPointerCancel: () => void; onKeyDown: (e: KeyboardEvent<HTMLCanvasElement>) => void };
}
/** The picture moved over the screen. `job` null: it has no sprites in its borders, and nothing is moved. `fresh`: what is
 *  shown is made of the job as it is. `esc`: true when Esc put a picture that is dragged back. */
export function useBorderMove({ cv, job, picture, move, onMove, fresh, onPeek, esc }: {
  cv: RefObject<HTMLCanvasElement | null>; job: Job | null; picture: ImageBitmap | null; move: BorderMove; onMove: (m: BorderMove) => void; fresh: boolean; onPeek: (on: boolean) => void; esc: MutableRefObject<(() => boolean) | null>;
}): BorderMoving {
  const [drag, setDrag] = useState<{ now: BorderMove; held: boolean } | null>(null), from = useRef<{ x: number; y: number; was: BorderMove; moved: boolean } | null>(null);
  const live = !!job && !!picture && drag ? drag : null, now = live?.held ? live.now : move;
  const at = useRef(now);
  at.current = now;
  const put = useCallback((m: BorderMove) => {
    if (m.x === move.x && m.y === move.y && m.size === move.size) { setDrag(null); return; }
    // (the wheel can turn again before this is drawn)
    at.current = m;
    onMove(m); setDrag({ now: m, held: false });
  }, [move, onMove]);
  // (let go, it is drawn as it lies until the C64's picture of it is there)
  useEffect(() => { if (drag && !drag.held && fresh) setDrag(null); }, [drag, fresh]);
  useEffect(() => { setDrag(null); from.current = null; }, [picture, !job]);
  useLayoutEffect(() => {
    const c = cv.current, ctx = c?.getContext('2d');
    if (!c || !ctx || !live || !job || !picture) return;
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    drawOver(ctx, picture, job, now);
  }, [cv, live, now, job, picture]);
  useEffect(() => {
    esc.current = () => { if (!from.current?.moved) return false; from.current = null; setDrag(null); return true; };
    return () => { esc.current = null; };
  }, [esc]);
  // (Ctrl and the wheel: larger and smaller about the pointer. Not React's listener: that one cannot keep the page still)
  useEffect(() => {
    const c = cv.current;
    if (!c || !job || !picture) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      if (from.current) return;
      const was = at.current, size = sized(was.size * Math.exp(-Math.sign(e.deltaY) * Math.min(120, Math.abs(e.deltaY)) * 0.0008)), b = c.getBoundingClientRect(), p = borderPlace(picture, { ...borderOpts(job), ...was }), k = size / was.size;
      const mx = ((e.clientX - b.left) * W) / b.width, my = ((e.clientY - b.top) * H) / b.height;
      put(movedTo(job, picture, { size, x: was.x + (mx - p.dx - p.dw / 2) * (1 - k), y: was.y + (my - p.dy - p.dh / 2) * (1 - k) }));
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => c.removeEventListener('wheel', wheel);
  }, [cv, job, picture, put]);

  const end = (keep: boolean) => {
    const f = from.current;
    from.current = null;
    onPeek(false);
    if (f?.moved && live) { if (keep) put(live.now); else setDrag(null); }
  };
  return {
    moving: !!live, now,
    on: {
      onPointerDown: (e) => {
        if (e.button !== 0) return;
        if (!job || !picture) { onPeek(true); return; }
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { x: e.clientX, y: e.clientY, was: now, moved: false };
        onPeek(true);
      },
      onPointerMove: (e) => {
        const f = from.current;
        if (!f || !job || !picture) return;
        if (!f.moved && Math.hypot(e.clientX - f.x, e.clientY - f.y) < 3) return;
        if (!f.moved) { f.moved = true; onPeek(false); }
        const k = W / e.currentTarget.getBoundingClientRect().width;
        setDrag({ now: movedTo(job, picture, { size: f.was.size, x: f.was.x + (e.clientX - f.x) * k, y: f.was.y + (e.clientY - f.y) * k }), held: true });
      },
      onPointerUp: () => end(true),
      onPointerCancel: () => end(false),
      onKeyDown: (e) => {
        if (!job || !picture || e.ctrlKey || e.altKey || e.metaKey) return;
        const n = e.shiftKey ? 8 : 1, by = moveStep(job) * n;
        const to: BorderMove | null = e.key === 'ArrowLeft' ? { ...now, x: now.x - by } : e.key === 'ArrowRight' ? { ...now, x: now.x + by } : e.key === 'ArrowUp' ? { ...now, y: now.y - n } : e.key === 'ArrowDown' ? { ...now, y: now.y + n }
          : e.key === 'Home' ? { ...now, x: 0, y: 0 } : e.key === '+' || e.key === '=' ? { ...now, size: now.size + 0.02 } : e.key === '-' ? { ...now, size: now.size - 0.02 } : null;
        if (!to) return;
        e.preventDefault();
        put(movedTo(job, picture, to));
      },
    },
  };
}

/** Lines over the screen with its borders: where the screen is, and the sprites (`sprites`: their shape). */
export function BorderLines({ sprites }: { sprites: BorderShape | null }) {
  const box = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}z`;
  const grid = sprites ? borderZones(sprites).flatMap(z => z.lines.flatMap(l => z.xs.map(x => box(x, l - 16, z.wide ? 48 : 24, 21)))).join('') : '', screen = box(LEFT, TOP, 320, 200);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      {grid && <><path className="pca-grid under" d={grid} /><path className="pca-grid" d={grid} /></>}
      <path className="pcv-screen under" d={screen} /><path className="pcv-screen" data-screen d={screen} />
    </svg>
  );
}
