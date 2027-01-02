/* Paint's drawing field (spec 10.12): the picture on one canvas and what lies over it on another, drawn once a refresh when
 * something of them has changed. The pointer is paint-pointer.ts's; under the field is the line that says where it is, with the
 * switches for what is seen. */
import React, { useEffect, useRef } from 'react';
import { colourName, convColors, fieldsOf, layerOf, NONE, spriteX, spriteY } from '@mimir/core';
import { hasPaintBorder, paint, setPaint, usePaint, usePaintLive, usePaintPlay } from '../../store/paint';
import { interlaceClock } from '../../lib/interlace';
import { COMMANDS, runPaint } from '../../lib/paint-commands';
import { colourAt, drawUnder, useBrushes } from '../../lib/paint-draw';
import { usePlacing } from '../../lib/paint-float';
import { keyLabel } from '../../lib/paint-keys';
import { pointerBusy, pointerDown, pointerGone, pointerMove, pointerTwice, pointerUp, pointerWheel, cancelPointer, usePntHeld } from '../../lib/paint-pointer';
import { drawOver, drawPicture, sizeSight, underPointer, usePaintSight, zoomSight, ZOOMS } from '../../lib/paint-view';
import { Ico, Sel, Swatch } from './PntParts';

export function PntStage() {
  const box = useRef<HTMLDivElement>(null), pic = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = box.current!, P = pic.current!, O = over.current!, p = P.getContext('2d')!, o = O.getContext('2d')!, clock = interlaceClock();
    let raf = 0, doP = true, doO = true, turn: 0 | 1 = 0, step = -1;
    const ask = (): void => { if (!raf) raf = requestAnimationFrame(draw); };
    function draw(t: number): void {
      raf = 0;
      const st = paint(), { guide } = usePaintLive.getState(), flick = st.eye === 'flicker' && fieldsOf(st.doc) === 2, ants = !!(st.sel || guide?.sel), now = Math.floor(t / 90);
      if (!usePaintSight.getState().w) return;
      if (flick) { const { frame } = clock(t); if (frame !== turn) { turn = frame; doP = true; } }
      if (ants && now !== step) { step = now; doO = true; }
      if (doP) { doP = false; drawPicture(p, turn); }
      if (doO) { doO = false; drawOver(o, t); }
      if (flick || ants) ask();
    }
    const both = (): void => { doP = doO = true; ask(); }, top = (): void => { doO = true; ask(); };
    underPointer.draw = (ctx) => { const { at } = usePaintLive.getState(); if (!usePntHeld.getState().space && !usePntHeld.getState().alt && !usePlacing.getState().on) drawUnder(ctx, at, convColors(paint().doc.palette), pointerBusy()); };
    let low: number | null = null;
    const size = new ResizeObserver(([e]) => {
      // (the strip over it, with how the tool is set, has one line or two: the lower edge is where it was then)
      const foot = el.getBoundingClientRect().bottom, above = low != null && Math.abs(foot - low) < 0.5;
      low = foot;
      const d = e.devicePixelContentBoxSize?.[0], dpr = window.devicePixelRatio || 1, w = d?.inlineSize ?? Math.round(e.contentRect.width * dpr), h = d?.blockSize ?? Math.round(e.contentRect.height * dpr);
      if (!w || !h) return;
      for (const c of [P, O]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      sizeSight(w, h, dpr, above);
      // (a canvas that got another size is empty: it is drawn before it is seen)
      doP = doO = true; cancelAnimationFrame(raf); draw(performance.now());
    });
    try { size.observe(el, { box: 'device-pixel-content-box' }); } catch { size.observe(el); }
    const subs = [usePaint.subscribe(both), usePaintSight.subscribe(both), usePaintPlay.subscribe(both), useBrushes.subscribe(top), usePntHeld.subscribe(top), usePlacing.subscribe(top), usePaintLive.subscribe((s, was) => { if (s.over !== was.over) doP = true; top(); })];
    const wheel = (e: WheelEvent): void => pointerWheel(e, O);
    el.addEventListener('wheel', wheel, { passive: false });
    ask();
    return () => { cancelAnimationFrame(raf); size.disconnect(); subs.forEach(f => f()); el.removeEventListener('wheel', wheel); cancelPointer(); underPointer.draw = null; };
  }, []);
  const on = (f: (e: PointerEvent, el: HTMLElement) => void) => (e: React.PointerEvent<HTMLCanvasElement>) => f(e.nativeEvent, e.currentTarget);
  return (
    <div className="pnt-stage" ref={box}>
      <canvas ref={pic} aria-hidden="true" />
      <canvas ref={over} className="pnt-over" role="img" aria-label="The drawing field" onPointerDown={on(pointerDown)} onPointerMove={on(pointerMove)} onPointerUp={on(pointerUp)} onPointerCancel={() => { cancelPointer(); pointerGone(); }} onPointerLeave={pointerGone} onDoubleClick={pointerTwice} onContextMenu={e => e.preventDefault()} />
    </div>
  );
}

/** where the pointer is: the pixel, the cell, the raster line, and the colour there */
function Where() {
  const at = usePaintLive(s => s.at), st = usePaint(), d = st.doc;
  if (!at) return <span className="pnt-where">{st.sel ? `${st.sel.w} × ${st.sel.h} selected` : `${d.w} × ${d.h}`}</span>;
  const x = Math.floor(at.x), y = Math.floor(at.y), inside = x >= 0 && y >= 0 && x < d.w && y < d.h, c = colourAt(st, at.x, at.y, true), sprites = layerOf(d, st.layer)?.sprites;
  return (
    <span className="pnt-where">
      <b>{x}, {y}</b>{inside && !d.mat && <span>cell {x >> 3}, {y >> 3}</span>}{hasPaintBorder(d) && <span title="The raster line it is on, and the X and Y of a sprite with its corner there">line {y + 51}{sprites ? ` · sprite ${spriteX(x, sprites.wide)}, ${spriteY(y)}` : ''}</span>}
      {c && <span className="pnt-there"><Swatch c={c.a} palette={d.palette} />{c.b !== c.a && <Swatch c={c.b} palette={d.palette} />}{c.a === NONE ? 'nothing' : c.b === c.a || c.b === NONE ? colourName(c.a) : `${colourName(c.a)} and ${colourName(c.b)}`}</span>}
    </span>
  );
}
const keyOf = (id: string): string => { const c = COMMANDS.find(x => x.id === id); return c?.key ? ` (${keyLabel(c.key)})` : ''; };
/** the line under the field */
export function PntSight() {
  const st = usePaint(), z = usePaintSight(s => s.z), dpr = usePaintSight(s => s.dpr), fit = usePaintSight(s => s.fit), two = fieldsOf(st.doc) === 2, border = hasPaintBorder(st.doc), shown = Math.round((z / dpr) * 100);
  return (
    <div className="pnt-sight" role="toolbar" aria-label="What is seen">
      <Where />
      <span className="grow" />
      {two && <Sel label="The two pictures" hide value={st.eye} onChange={eye => setPaint({ eye })} of={[{ value: 'mix', label: 'Both, mixed', what: 'The two pictures that are shown in turn, as the eye runs them together' }, { value: 'flicker', label: 'In turn', what: 'As the C64 shows them: fifty pictures a second, or as near that as the display can' }, { value: 'first', label: 'The first' }, { value: 'second', label: 'The second' }]} />}
      <Ico icon="grid" label="Lines between the cells" title={`Lines between the cells${keyOf('cells')}`} on={st.cells} onClick={() => runPaint('cells')} />
      {border && <Ico icon="screen" label="The border shaded" title={`The border shaded: dark where it is closed, lighter where sprites are seen in it${keyOf('border')}`} on={st.border === 'shade'} onClick={() => runPaint('border')} />}
      <Ico icon="warn" label="Mark where there are too many colours" title={`A red corner where there are more colours than the C64 has room for${keyOf('marks')}`} on={st.marks} onClick={() => runPaint('marks')} />
      <Ico icon="gauge" className="pnt-look" label="How many colours each cell has" title={`How many colours each cell has: green there is room, amber it is full, red too many${keyOf('heat')}`} on={st.heat} onClick={() => runPaint('heat')} />
      <Ico icon="pencil" className="pnt-look" label="As it was drawn" title={`As it was drawn, without the C64's limits${keyOf('asdrawn')}`} on={st.view === 'drawn'} onClick={() => runPaint('asdrawn')} />
      <Ico icon="pnt-tv" className="pnt-look" label="As on a TV" title={`As on a TV: the colours run together${keyOf('tv')}`} on={st.tv} onClick={() => runPaint('tv')} />
      <i className="pnt-sep" />
      <Ico icon="zoomout" label="Further away" title={`Further away${keyOf('out')}`} off={z <= ZOOMS[0]} onClick={() => zoomSight('out')} />
      <button type="button" className="pnt-zoom" title={`How large it is shown, in the display's pixels for each of the C64's. Press for as large as there is room for${keyOf('fit')}`} onClick={() => runPaint('fit')}>{z}×<small>{fit ? 'fitted' : `${shown} %`}</small></button>
      <Ico icon="zoomin" label="Closer" title={`Closer${keyOf('in')}`} off={z >= ZOOMS[ZOOMS.length - 1]} onClick={() => zoomSight('in')} />
    </div>
  );
}
