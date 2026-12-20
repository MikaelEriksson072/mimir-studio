/* A colour table's picture in the listing (lib/colourlines): its bytes as their colours, a row of cells for each of its
 * .byte lines, in a box under the block's header. The bytes the selection takes in are tinted, the one at the cursor
 * framed, and the one under the pointer says its colour, address and row. A click picks its byte (the listing reads it
 * from the point: `data-i` is the line), Shift+click the selection up to it. */
import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { h4, type Addr, type AnalysisResult, type Block, type ColourRows, type RenderResult } from '@mimir/core';
import { colourAt, colourCellAt, colourFrames, colourPlace, colourSize, colourText } from '../lib/colourlines';
import { ColorFramesPreview } from './AsmColorTable';
import { C64 } from '../lib/palette';

interface ColourStripProps {
  c: ColourRows; i: number; mem: Uint8Array;
  /** the selected bytes (part of it, or none), and the byte at the cursor */
  sel: { start: Addr; end: Addr } | null; cur: Addr | null;
}

export const ColourStrip = memo(function ColourStrip({ c, i, mem, sel, cur }: ColourStripProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { width, height } = colourSize(c);
  const first = c.rows[0], last = c.rows[c.rows.length - 1], end = last ? last.a + last.n : 0;
  useLayoutEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, width, height);
    // (a dark line between cells and rows big enough to have one)
    const gx = c.cell >= 6 ? 1 : 0, gy = c.rowH >= 6 ? 1 : 0;
    c.rows.forEach((r, y) => {
      for (let k = 0; k < r.n; k++) {
        const a = r.a + k;
        g.fillStyle = C64[colourAt(mem, c, a)];
        g.fillRect(k * c.cell, y * c.rowH, c.cell - gx, c.rowH - gy);
        if (sel && a >= sel.start && a < sel.end) { g.fillStyle = 'rgba(255, 255, 255, 0.4)'; g.fillRect(k * c.cell, y * c.rowH, c.cell - gx, c.rowH - gy); }
      }
    });
    // the byte at the cursor: framed black and white, so it shows on every colour
    const p = cur != null ? colourPlace(c, cur) : null;
    if (p) {
      const x = p.k * c.cell, y = p.row * c.rowH, w = Math.max(1, c.cell - gx), h = Math.max(1, c.rowH - gy);
      g.lineWidth = 2; g.strokeStyle = '#000'; g.strokeRect(x + 1, y + 1, Math.max(1, w - 2), Math.max(1, h - 2));
      g.lineWidth = 1; g.strokeStyle = '#fff'; g.strokeRect(x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
    }
  }, [c, mem, sel, cur, width, height]);
  const [hover, setHover] = useState<Addr | null>(null);
  const move = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), at = colourCellAt(c, e.clientX - r.left, e.clientY - r.top);
    setHover(at ? at.a : null);
  };
  return (
    <span className="colour-strip" data-i={i}>
      <canvas ref={ref} width={width} height={height} style={{ width, height }} onMouseMove={move} onMouseLeave={() => setHover(null)}
        title={hover != null ? `${colourText(mem, c, hover)}\nA click picks its byte in the listing` : undefined}
        aria-label={first ? `Colours $${h4(first.a)}–$${h4(end - 1)}: ${c.rows.length} row${c.rows.length === 1 ? '' : 's'}` : 'Colours'} />
    </span>
  );
});

/**
 * The Inspector's player of a colour table in the re-assembler (spec 10, Färgtabeller i listningen), as the Assembler's
 * Inspector plays a block of colours: its bytes as the analysis has them, a frame a .byte line (the listing's rows, so
 * Row length in the Inspector makes frames of so many colours), played as Insert block's preview plays them: raster
 * bars, a colour wash and every frame as a row.
 */
export function ColourTablePlayer({ A, R, blk }: { A: Pick<AnalysisResult, 'mem'>; R: Pick<RenderResult, 'lines'>; blk: Block }) {
  const frames = useMemo(() => {
    const rows: { a: Addr; n: number }[] = [];
    for (const l of R.lines) if (l.k === 'dat' && l.n > 0 && l.a >= blk.start && l.a + l.n <= blk.end) rows.push({ a: l.a, n: l.n });
    return colourFrames(A.mem, rows);
  }, [A.mem, R.lines, blk.start, blk.end]);
  if (!frames.length) return null;
  const n = frames.length, size = Math.max(...frames.map(f => f.length));
  return (
    <div className="insp-asm-colours insp-colour-player">
      <div className="sec-sub">Played</div>
      <ColorFramesPreview frames={frames} label="The colours played" compact />
      <p className="muted small" aria-label="What the colours are">{n > 1 ? `${n} rows of ${size} colour${size === 1 ? '' : 's'}, a row each line` : `${size} colour${size === 1 ? '' : 's'}`}: a frame each row, as the program has them.</p>
    </div>
  );
}
