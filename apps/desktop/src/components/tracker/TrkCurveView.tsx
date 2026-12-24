/* A curve over the time a note lasts, with handles (SidTracker, spec 10.10): the pulse width's and the cutoff's. A
 * handle is dragged; one more is made on the line or with a double-click; Delete or the right button takes one away; the
 * flag says where the curve goes on from after its end. Where a voice that plays it is, is drawn on it. */
import React, { useRef, useState } from 'react';
import { curveAt, trkMovePoint, trkRemovePoint, trkSetLoop, type TrkCurve, type TrkShape } from '@mimir/core';
import { addHandle, clamp, CURVE_SHAPES, curveMax, curvePlace, curveSpan, riseOf, shapedCurve, timeText, timeTicks, valueAt, type CurveKind } from '../../lib/tracker-draw';
import type { TrkNow } from '../../lib/tracker-audio';
import { cx } from '../../lib/util';
import { editDone as editEnd } from '../../store/tracker';
import { dragFrom, Handle, keepFocus, LoopFlag, Plot, useLive } from './TrkHandles';

export interface CurveLive { age: number; value: number; colour: string }
interface Props {
  curve: TrkCurve; kind: CurveKind; fps: number; label: string;
  set: (what: string, f: (c: TrkCurve) => TrkCurve, merge?: string) => void;
  /** a value in plain words, and as the chip has it */
  text: (v: number) => string; code: (v: number) => string;
  /** lines across, at these values */
  lines: readonly { v: number; text: string; strong?: boolean }[];
  /** where the voice that plays it is (null: none does) */
  live: (n: TrkNow) => CurveLive | null;
  dim?: boolean;
  /** what is drawn to the right of the curve on the same heights, and how wide it is */
  side?: { w: number; draw: (g: Geo, picked: number) => React.ReactNode };
  children?: React.ReactNode;
}
/** the picture's measures: the curve's box, and the y of a value */
export interface Geo { x0: number; x1: number; w: number; top: number; floor: number; y: (v: number) => number }

export function TrkCurveView({ curve, kind, fps, label, set, text, code, lines, live, dim, side, children }: Props) {
  const max = curveMax(kind), p = curve.points, last = p.length - 1;
  /** the time the picture holds while a handle is held: it stays, so that the handle follows the pointer */
  const [held, setHeld] = useState<number | null>(null), [picked, setPicked] = useState(0);
  const at = useRef<SVGGElement>(null), geo = useRef({ x: (t: number) => t, y: (v: number) => v, x1: 0, top: 0, floor: 0 });
  const span = Math.max(held ?? curveSpan(curve), p[last].t * 1.04);
  useLive(n => {
    const g = at.current, l = live(n), q = geo.current;
    if (!g) return;
    g.style.display = l ? '' : 'none';
    if (!l) return;
    const x = Math.min(q.x1, q.x(l.age < 0 ? 0 : curvePlace(curve, l.age)));
    g.style.color = l.colour;
    g.children[0].setAttribute('x1', String(x)); g.children[0].setAttribute('x2', String(x));
    g.children[1].setAttribute('cx', String(x)); g.children[1].setAttribute('cy', String(q.y(l.value)));
  });
  const focus = (svg: SVGSVGElement | null, n: number) => requestAnimationFrame(() => svg?.querySelector<SVGGElement>(`[data-h="p${n}"]`)?.focus({ preventScroll: true }));
  return (
    <Plot label={label} className={cx(dim && 'dim')}>
      {(w, h) => {
        const x0 = 12, x1 = w - (side?.w ?? 0) - 12, top = 26, floor = Math.max(top + 12, h - 18), y = (v: number) => floor - (floor - top) * riseOf(kind, v), scale = (x1 - x0) / span, X = (t: number) => x0 + t * scale;
        geo.current = { x: X, y, x1, top, floor };
        const rise = (v: number) => clamp((floor - y(v)) / (floor - top), 0, 1);
        const n = Math.max(2, Math.round((x1 - x0) / 2)), line = (from: number, to: number) => { let d = ''; for (let k = 0; k <= n; k++) { const t = from + (to - from) * k / n; d += `${k ? 'L' : 'M'}${X(t).toFixed(1)} ${y(curveAt(curve, t)).toFixed(1)}`; } return d; };
        // (through the handles themselves, not beside them)
        const drawn = `${p.slice(0, -1).map((a, k) => { const b = p[k + 1], m = kind === 'pulse' ? 1 : Math.max(1, Math.min(24, Math.round((X(b.t) - X(a.t)) / 3))); let d = `${k ? '' : `M${X(a.t).toFixed(1)} ${y(a.v).toFixed(1)}`}`; for (let j = 1; j <= m; j++) d += `L${X(a.t + (b.t - a.t) * j / m).toFixed(1)} ${y(a.v + (b.v - a.v) * j / m).toFixed(1)}`; return d; }).join('')}` || `M${X(0)} ${y(p[0].v)}`;
        const move = (k: number, t: number, v: number, key: string) => set(label, c => trkMovePoint(c, k, t, v, max), key);
        const drag = (k: number, from: TrkCurve) => { const a = from.points[k]; setHeld(span); setPicked(k); return (dx: number, dy: number) => move(k, a.t + dx / scale, valueAt(kind, rise(a.v) - dy / (floor - top)), `${kind}${k}`); };
        const add = (e: React.PointerEvent<SVGElement> | React.MouseEvent<SVGElement>, onLine: boolean) => {
          const r = e.currentTarget.ownerSVGElement?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect(), t = (e.clientX - r.left - x0) / scale, v = valueAt(kind, (floor - (e.clientY - r.top)) / (floor - top));
          const made = addHandle(curve, t, max, onLine ? undefined : v);
          if (made.at < 0) return null;
          set('A handle more', () => made.curve, `${kind}${made.at}`);
          setPicked(made.at);
          return made;
        };
        const remove = (k: number) => { set('A handle less', c => trkRemovePoint(c, k)); setPicked(Math.max(0, k - 1)); };
        // (those that would stand on each other are left out)
        const shown = lines.reduce<typeof lines[number][]>((out, l) => (out.length && Math.abs(y(l.v) - y(out[out.length - 1].v)) < 15 ? out : [...out, l]), []);
        const loopX = X(p[curve.loop < 0 ? last : curve.loop].t), endX = X(p[last].t);
        return (
          <>
            <rect className="trk-back" x={0} y={0} width={w} height={h}
              onDoubleClick={e => { const svg = e.currentTarget.ownerSVGElement, made = e.clientX - (svg?.getBoundingClientRect().left ?? 0) < x1 + 6 ? add(e, false) : null; editEnd(); if (made) focus(svg, made.at); }}>
              <title>Double-click: a handle here</title>
            </rect>
            {shown.map(l => <g key={l.text}><line className={cx('trk-grid', l.strong && 'strong')} x1={0} x2={x1 + 12} y1={y(l.v)} y2={y(l.v)} /></g>)}
            {timeTicks(span, fps, Math.max(2, Math.floor((x1 - x0) / 58))).map(t => <g key={t.t}><line className="trk-grid up" x1={X(t.t)} x2={X(t.t)} y1={top - 6} y2={floor} /><text className="trk-t" x={X(t.t)} y={h - 5} textAnchor="middle">{t.text}</text></g>)}
            {curve.loop >= 0 && <rect className="trk-loopband" x={loopX} y={top - 14} width={Math.max(0, endX - loopX)} height={floor - top + 14} />}
            <path className="trk-area" d={`${drawn}L${endX.toFixed(1)} ${floor}L${x0} ${floor}Z`} />
            <path className={cx('trk-line after', curve.loop < 0 && 'flat')} d={curve.loop < 0 ? `M${endX.toFixed(1)} ${y(p[last].v).toFixed(1)}H${x1 + 12}` : line(p[last].t, span)} />
            <path className="trk-line" d={drawn} />
            <path className="trk-line-hit" d={`${drawn}H${x1 + 12}`}
              onPointerDown={e => { if (e.button) return; e.stopPropagation(); const svg = e.currentTarget.ownerSVGElement, made = add(e, true); if (made) dragFrom(e, drag(made.at, made.curve), () => { setHeld(null); focus(svg, made.at); }); }} onPointerUp={keepFocus} onDoubleClick={e => e.stopPropagation()}>
              <title>Press on the line and drag: a handle more</title>
            </path>
            {shown.map(l => <text key={l.text} className="trk-t" x={x1 + 9} y={y(l.v) + (Math.abs(y(p[last].v) - y(l.v) + 6) < 9 ? 10 : -3)} textAnchor="end">{l.text}</text>)}
            <g ref={at} className="trk-at" style={{ display: 'none' }}><line y1={top - 6} y2={floor} /><circle r={4} /></g>
            {last > 0 && (
              <>
                <path className={cx('trk-loopline', curve.loop >= 0 && 'on')} d={`M${loopX} 11H${endX}`} />
                <LoopFlag x={loopX} y={11} on={curve.loop >= 0} at={curve.loop} places={p.map(q => X(q.t))} name="Where the curve goes on from" word={endX - loopX > 60 ? 'round' : curve.loop < 0 && loopX > 70 ? 'stays' : undefined} text={curve.loop >= 0 ? `Goes round from ${timeText(p[curve.loop].t / fps * 1000)}` : 'Stays at its end'}
                  set={k => set('Where the curve goes round', c => trkSetLoop(c, k), `${kind}loop`)} />
              </>
            )}
            {p.map((q, k) => (
              <Handle key={k} id={`p${k}`} x={X(q.t)} y={y(q.v)} way={k ? 'xy' : 'y'} name={`${label}, handle ${k + 1} of ${p.length}`} value={q.v} className={cx(k === picked && 'picked')}
                text={`${text(q.v)}${k ? ` at ${timeText(q.t / fps * 1000)}` : ''}`} code={code(q.v)} onPick={() => setPicked(k)}
                title={k ? 'Drag to move it (Shift: finely). Delete or the right button takes it away. Keys: ← → ↑ ↓' : 'Where each note begins. Drag up and down (Shift: finely). Keys: ↑ ↓'}
                grab={() => drag(k, curve)} end={() => setHeld(null)}
                nudge={(dx, dy, big) => { setPicked(k); move(k, q.t + dx * (big ? 10 : 1), q.v + dy * (big ? max >> 4 : max >> 8), `${kind}${k}`); }} remove={k ? () => remove(k) : undefined} />
            ))}
            {side?.draw({ x0: x1 + 12, x1: w, w: side.w, top, floor, y }, Math.min(picked, last))}
            {children}
          </>
        );
      }}
    </Plot>
  );
}

const GLYPHS: Record<TrkShape, string> = { flat: 'M2 7H20', rise: 'M2 12L14 3H20', fall: 'M2 3L14 11H20', triangle: 'M2 12L7 3L12 12L17 3L20 8', saw: 'M2 12L10 3V12L18 3V12', pluck: 'M2 2C4 9 8 11 20 12', random: 'M2 8L6 3L10 11L14 5L20 9' };
/** ready shapes for a curve */
export function Shapes({ curve, kind, set, what, disabled }: { curve: TrkCurve; kind: CurveKind; set: Props['set']; what: string; disabled?: boolean }) {
  return (
    <span className="trk-shapes" role="group" aria-label={`Ready shapes for the ${what}`}>
      {CURVE_SHAPES.map(s => (
        <button key={s.shape} title={`${s.name}: ${s.what}`} aria-label={`${s.name}: ${s.what}`} disabled={disabled} onClick={() => set(`Shape: ${s.name.toLowerCase()}`, () => shapedCurve(s.shape, curve, kind))}>
          <svg width={16} height={11} viewBox="0 0 22 14" aria-hidden="true"><path d={GLYPHS[s.shape]} /></svg>
        </button>
      ))}
    </span>
  );
}
