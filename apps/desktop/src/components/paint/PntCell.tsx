/* The cell that is looked at (spec 10.12): what the C64 has in it, how many more colours it has room for, and what was drawn there
 * that it has none for, with two ways to put that right in the cell alone. */
import React, { useEffect, useRef } from 'react';
import { colourName, convColors, layerOf, mixed, putRight } from '@mimir/core';
import { doPaint, setPaint, shownFrame, usePaint } from '../../store/paint';
import { runPaint } from '../../lib/paint-commands';
import { seenNow, sightOn } from '../../lib/paint-view';
import { nextWrong, useCellSeen } from '../../lib/paint-wrong';
import { Panel, Swatch } from './PntParts';

/** the cell large, as it is seen */
function Large() {
  const ref = useRef<HTMLCanvasElement>(null), r = useCellSeen(s => s.r), palette = usePaint(s => s.doc.palette);
  useEffect(() => {
    const c = ref.current;
    if (!c || !r) return;
    const { v } = seenNow(), { field: f } = v, rgb = convColors(palette), k = Math.max(1, Math.floor(88 / Math.max(r.w, r.h))), g = (c.width = r.w * k, c.height = r.h * k, c.getContext('2d')!), b = v.b;
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
      const fx = r.x + x - f.x, fy = r.y + y - f.y;
      if (fx < 0 || fy < 0 || fx >= f.w || fy >= f.h) continue;
      const i = fy * f.w + fx, p = v.a[i], q = b ? b[i] : p, rgbOf = p > 15 || q > 15 ? null : p === q ? rgb[p] : mixed(palette, p, q);
      if (rgbOf) { g.fillStyle = `rgb(${rgbOf.join()})`; g.fillRect(x * k, y * k, k, k); }
    }
  });
  return <canvas ref={ref} className="pnt-large" aria-hidden="true" />;
}
export function PntCell() {
  const r = useCellSeen(s => s.r), p = usePaint(s => s.doc.palette), sprites = usePaint(s => !!layerOf(s.doc, s.layer)?.sprites), go = (by: 1 | -1): void => { const b = nextWrong(by); if (b) sightOn({ x: b.x - 20, y: b.y - 14, w: b.w + 40, h: b.h + 28 }); };
  const right = (how: 'near' | 'bayer4'): void => { if (r) doPaint(how === 'near' ? 'Nearest colours in the cell' : 'Dots in the cell', s => putRight(s.doc, shownFrame(), how, null, r)); };
  return (
    <Panel id="cell" title="Cell" tools={r ? <small className="pnt-what">{r.what}</small> : null}>
      {!r ? <p className="pnt-note">{sprites ? 'Point at one of this layer\'s sprites to see which colours it has, and whether there is room for another' : 'Point at the picture to see which colours the C64 has there, and how many more there is room for'}</p> : (
        <>
          <div className="pnt-cell">
            <Large />
            <ul>
              {r.slots.map((s, i) => <li key={i} title={`${s.where}${s.shared ? ': the whole screen\'s' : ''}`}><Swatch c={s.colour} palette={p} onClick={() => setPaint({ a: s.colour })} onMenu={() => setPaint({ b: s.colour })} /><span>{colourName(s.colour)}<small>{s.where}</small></span><b>{s.pixels || ''}</b></li>)}
            </ul>
          </div>
          <p className={r.lost.length || r.note ? 'pnt-full bad' : 'pnt-full'}>{r.lost.length ? 'More colours than there is room for' : r.note ? r.note : r.free ? `Room for ${r.free} more ${r.free === 1 ? 'colour' : 'colours'}` : 'Full: another colour takes the place of one of these'}</p>
          {r.info && <p className="pnt-note">{r.info.replace(/^./, c => c.toUpperCase())}</p>}
          {r.lost.length > 0 && (
            <>
              {r.note && <p className="pnt-note">{r.note}</p>}
              <ul className="pnt-lost">{r.lost.map(l => <li key={l.colour}><Swatch c={l.colour} palette={p} onClick={() => setPaint({ a: l.colour })} /><span>{colourName(l.colour)}, {l.pixels} {l.pixels === 1 ? 'pixel' : 'pixels'}: shown in</span><Swatch c={l.as} palette={p} /></li>)}</ul>
              <div className="pnt-acts"><button type="button" className="btn tiny" onClick={() => right('near')} title="What has no room is drawn in the nearest of the cell's colours">Nearest</button><button type="button" className="btn tiny" onClick={() => right('bayer4')} title="What has no room is drawn as dots of two of the cell's colours">Dots</button><span className="grow" /><button type="button" className="btn tiny" onClick={() => go(1)}>Next</button><button type="button" className="btn tiny" onClick={() => runPaint('fix')}>All…</button></div>
            </>
          )}
        </>
      )}
    </Panel>
  );
}
