/* The brushes at the right (spec 10.12): a plain tip, Mimir's own that move and those the user made of what was selected. Each is
 * shown in its own colours, the one that is drawn with in those it has now, and moves while the pointer is on it or it is chosen. */
import React, { useEffect, useRef, useState } from 'react';
import { BRUSH_STEPS, builtBrushes, convColors, NONE, type PaintBrush } from '@mimir/core';
import { paint, setPaint, usePaint } from '../../store/paint';
import { addBrush, changeBrush, removeBrush } from '../../lib/paint-brushes';
import { openOn } from '../../lib/paint-commands';
import { brushInks, useBrushes } from '../../lib/paint-draw';
import { openPnt, pntUi } from '../../lib/paint-ui';
import { cx } from '../../lib/util';
import { Check, Ico, Num, Panel, Sel } from './PntParts';

/** the one of its pictures that it is known by: the one with the most in it (a blast begins as a dot) */
function fullest(b: PaintBrush): number {
  let at = 0, most = -1;
  b.frames.forEach((f, i) => { let n = 0; for (const v of f) if (v !== NONE) n++; if (n > most) { most = n; at = i; } });
  return at;
}
/** A brush's picture, a small one as many times as large as there is room for. `now`: as it is drawn with now, and not in its own
 *  colours; `moves`: one picture after the other. */
export function BrushPic({ b, moves, now }: { b: PaintBrush; moves?: boolean; now?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), a = usePaint(s => s.a), c2 = usePaint(s => s.b), p = usePaint(s => s.doc.palette), ink = usePaint(s => s.brushInk) && !!now, rows = usePaint(s => s.rows);
  useEffect(() => {
    const c = ref.current!, g = (c.width = b.w, c.height = b.h, c.getContext('2d')!), rgb = convColors(p), t = brushInks(paint(), b, false, ink);
    let k = fullest(b), id = 0;
    const draw = (): void => {
      const f = b.frames[k % b.frames.length], img = g.createImageData(b.w, b.h);
      for (let i = 0; i < f.length; i++) { const v = f[i] === NONE ? NONE : t[f[i]]; if (v === NONE) continue; const q = rgb[v & 15]; img.data[i * 4] = q[0]; img.data[i * 4 + 1] = q[1]; img.data[i * 4 + 2] = q[2]; img.data[i * 4 + 3] = 255; }
      g.putImageData(img, 0, 0);
    };
    draw();
    if (moves && b.frames.length > 1) id = window.setInterval(() => { k++; draw(); }, 100);
    return () => window.clearInterval(id);
  }, [b, moves, a, c2, p, ink, rows]);
  return <canvas ref={ref} className="pnt-bpic" style={{ '--bw': `${b.w * Math.max(1, Math.floor(34 / Math.max(b.w, b.h)))}px` } as React.CSSProperties} aria-hidden="true" />;
}
/** `on`: it is the one that is chosen; pressed while it is drawn with, a plain tip comes back */
function One({ b, on, own }: { b: PaintBrush; on: boolean; own: boolean }) {
  const [over, setOver] = useState(false), used = usePaint(s => s.tool === 'brush') && on, step = BRUSH_STEPS.find(s => s.value === b.step)!;
  const menu = (e: React.MouseEvent): void => { e.preventDefault(); pntUi.menu(e.clientX, e.clientY, [{ label: 'Copy it, to change', icon: 'copy', run: () => void addBrush({ ...b, id: `u:${Date.now().toString(36)}`, name: `${b.name} 2` }) }, ...(own ? [{ label: 'Delete the brush', icon: 'trash', run: () => void removeBrush(b.id) } as const] : [])]); };
  return (
    <button type="button" role="radio" aria-checked={on} aria-label={b.name} className={cx('pnt-brush', on && 'on')} onMouseEnter={() => setOver(true)} onMouseLeave={() => setOver(false)} onContextMenu={menu} title={`${b.name}, ${b.w} × ${b.h}${b.frames.length > 1 ? `, ${b.frames.length} pictures: ${step.what}` : ''}`}
      onClick={() => setPaint({ brush: used ? null : b.id, tool: 'brush', brushInk: false })}><BrushPic b={b} moves={over || on} now={on} />{b.frames.length > 1 && <i aria-hidden="true" />}</button>
  );
}
export function PntBrushes() {
  const now = usePaint(s => s.brush), tool = usePaint(s => s.tool), own = useBrushes(s => s.own), sel = usePaint(s => s.sel), many = usePaint(s => s.doc.frames.length > 1), onto = usePaint(s => s.onto), b = own.find(x => x.id === now), any = b ?? builtBrushes().find(x => x.id === now);
  return (
    <Panel id="brushes" title="Brushes" tools={<Ico icon="plus" size={15} label="A brush of what is selected" title={sel ? 'A brush of what is selected, in one frame or in all of the clip' : 'A brush of what is drawn in the layer. Select something first for a part of it'} onClick={() => openPnt('brush')} />}>
      <div className="pnt-brushes" role="radiogroup" aria-label="Brushes">
        <button type="button" role="radio" aria-checked={!any} aria-label="A plain tip" title="A plain tip" className={cx('pnt-brush', !any && tool === 'brush' && 'on')} onClick={() => setPaint({ brush: null, tool: 'brush' })}><i className="pnt-tip-round" /></button>
        {builtBrushes().map(x => <One key={x.id} b={x} on={x.id === now} own={false} />)}
        {own.map(x => <One key={x.id} b={x} on={x.id === now} own />)}
      </div>
      {any && any.step === 'frame' && any.frames.length > 1 && (many ? onto === 'this' && <p className="pnt-note">It moves when it is drawn in all the frames: <button type="button" className="pnt-link" onClick={() => setPaint({ onto: 'clip' })}>draw in every frame</button></p> : <p className="pnt-note">It moves in an animation: <button type="button" className="pnt-link" onClick={() => openOn('effect', 'frames')}>make more frames</button></p>)}
      {b && (
        <div className="pnt-bset" key={b.id}>
          <label className="pnt-num"><span>Name</span><input className="pnt-wide" type="text" defaultValue={b.name} maxLength={60} aria-label="The brush's name" onBlur={e => { const v = e.target.value.trim(); if (v && v !== b.name) void changeBrush(b.id, { name: v }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></label>
          {b.frames.length > 1 && <Sel label="Its pictures" value={b.step} of={BRUSH_STEPS} onChange={step => void changeBrush(b.id, { step })} />}
          <Num label="Apart" value={b.spacing} min={0} max={128} onChange={v => void changeBrush(b.id, { spacing: Math.round(v) })} title="How many pixels there are between two of them along a stroke. 0: as the pointer goes" />
          <Num label="Scattered" value={b.scatter} min={0} max={100} onChange={v => void changeBrush(b.id, { scatter: Math.round(v) })} title="How far from the pointer each can land" />
          {b.frames.length > 1 && b.step === 'frame' && <Check label="Each at a step of its own" on={b.apart} onChange={apart => void changeBrush(b.id, { apart })} title="So that they do not all move alike" />}
          <button type="button" className="btn tiny" onClick={() => void removeBrush(b.id)}>Delete the brush</button>
        </div>
      )}
    </Panel>
  );
}
