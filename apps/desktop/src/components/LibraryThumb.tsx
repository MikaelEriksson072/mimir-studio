/* An item of the library drawn: its sprites or characters, `per` a row, or the picture they are, its picture (a bitmap), its colours or its curve
 * (a table), scaled up with square pixels. */
import { useEffect, useMemo, useRef } from 'react';
import type { LibraryColors } from '@mimir/core';
import type { PicView } from '../lib/gfxpic';
import { itemImage, type LibraryShown } from '../lib/library';

/** `count`: only the first so many; `scale`: pixels for each of its pixels (0: as wide as its box), at most `max` wide
 *  and `maxHigh` high (it is shrunk, never stretched); `view`: what is drawn of a picture of characters or sprites */
export function LibraryThumb({ item, view, per, mc, colors, count, scale = 2, max, maxHigh, className, label, title, onPick, onSpot, onOpen }: {
  item: LibraryShown; view?: PicView; per: number; mc: boolean; colors: LibraryColors; count?: number; scale?: number; max?: number; maxHigh?: number; className?: string; label?: string; title?: string;
  /** a click on a sprite or character: its number */
  onPick?: (i: number) => void;
  /** a click on a picture of characters or sprites: the pixel of it */
  onSpot?: (x: number, y: number) => void;
  /** a click anywhere on it */
  onOpen?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const img = useMemo(() => itemImage(item, per, mc, colors, count, view), [item, per, mc, colors, count, view]);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d'); if (!ctx) return;
    ctx.putImageData(new ImageData(img.rgba, img.width, img.height), 0, 0);
  }, [img]);
  // (scale 0: as wide as there is room for)
  const w = Math.min(img.width * scale, maxHigh != null ? maxHigh * img.width / img.height : Infinity), width = scale === 0 ? '100%' : max != null ? Math.min(w, max) : w;
  const cell = item.kind === 'sprites' ? { w: 24, h: 21 } : { w: 8, h: 8 };
  const cols = Math.max(1, Math.round(img.width / cell.w));
  return <canvas ref={ref} width={img.width} height={img.height} className={className ?? 'lib-thumb'} role="img" aria-label={label ?? `${item.pic ? 'Picture' : item.kind === 'sprites' ? 'Sprites' : item.kind === 'bitmaps' ? 'Picture' : item.kind === 'snapshots' ? 'Screen' : item.kind === 'colours' ? 'Colours' : item.kind === 'tables' ? 'Curve' : 'Characters'} drawn`}
    title={title} style={{ width, aspectRatio: `${img.width} / ${img.height}` }}
    onClick={onSpot ? (e => { const r = e.currentTarget.getBoundingClientRect(); onSpot(Math.floor((e.clientX - r.left) / r.width * img.width), Math.floor((e.clientY - r.top) / r.height * img.height)); }) : onPick && !item.pic && (item.kind === 'sprites' || item.kind === 'chars') ? (e => {
      const r = e.currentTarget.getBoundingClientRect();
      const x = Math.floor((e.clientX - r.left) / r.width * img.width / cell.w), y = Math.floor((e.clientY - r.top) / r.height * img.height / cell.h);
      const i = y * cols + x;
      if (x >= 0 && x < cols && i >= 0 && i * (item.kind === 'sprites' ? 64 : 8) < item.data.length) onPick(i);
    }) : onOpen} />;
}
