/* A curve over the time a note lasts, with handles (SidTracker, spec 10.10): the pulse width's, the cutoff's and the
 * pitch's. A handle is dragged; one more is made on the line or with a double-click; Delete or the right button takes one
 * away; the flag says where the curve goes on from after its end. Where a voice that plays it is, is drawn on it. */
import React, { useRef, useState } from 'react';
import { curveAt, trkMovePoint, trkRemovePoint, trkSetLoop, type TrkCurve, type TrkShape } from '@mimir/core';
import { addHandle, BEND_LOOK, bendLook, clamp, CURVE_SHAPES, curveMax, curveMin, curvePlace, curveSpan, handValue, keyStep, keyValue, riseOf, shapedCurve, shapeText, timeText, timeTicks, valueAt, type BendLook, type CurveKind } from '../../lib/tracker-draw';
import type { TrkNow } from '../../lib/tracker-audio';
import { cx } from '../../lib/util';
import { editDone as editEnd } from '../../store/tracker';
import { dragFrom, Handle, keepFocus, LoopFlag, Plot, useLive, type Move } from './TrkHandles';

export interface CurveLive { age: number; value: number; colour: string }
interface Props {
  curve: TrkCurve; kind: CurveKind; fps: number; label: string;
  set: (what: string, f: (c: TrkCurve) => TrkCurve, merge?: string) => void;
  /** a value in plain words, and as the chip has it (left out: the words say it) */
  text: (v: number) => string; code?: (v: number) => string;
  /** lines across, at these values (where they would stand on each other, the first of them) */
  lines: readonly { v: number; text: string; strong?: boolean }[];
  /** where the voice that plays it is (null: none does) */
  live: (n: TrkNow) => CurveLive | null;
  dim?: boolean;
  /** what is drawn to the right of the curve on the same heights, and how wide it is */
  side?: { w: number; draw: (g: Geo, picked: number) => React.ReactNode };
  children?: React.ReactNode;
}
/** what the first handle's tip says, and the others'; a pitch goes by semitones, but for one that stands between them */
const TIPS = ['Where each note begins. Drag up and down (Shift: finely). Keys: ↑ ↓', 'Drag to move it (Shift: finely). Delete or the right button takes it away. Keys: ← → ↑ ↓'];
const PITCH_TIPS = ['Where each note begins. Drag up and down by whole semitones (Shift: finely). Keys: ↑ ↓ a semitone (Shift: an octave)', 'Drag to move it, up and down by whole semitones (Shift: finely). Delete or the right button takes it away. Keys: ← →, and ↑ ↓ a semitone (Shift: an octave)'];
const LOOSE_TIPS = ['Where each note begins. Drag up and down (Shift: finely). Keys: ↑ ↓ 3 cents (Shift: 25)', 'Drag to move it (Shift: finely). Delete or the right button takes it away. Keys: ← →, and ↑ ↓ 3 cents (Shift: 25)'];
/** the picture's measures: the curve's box, and the y of a value */
export interface Geo { x0: number; x1: number; w: number; top: number; floor: number; y: (v: number) => number }

export function TrkCurveView({ curve, kind, fps, label, set, text, code, lines, live, dim, side, children }: Props) {
  const max = curveMax(kind), min = curveMin(kind), bends = kind === 'bend', p = curve.points, last = p.length - 1;
  /** the time and the pitches the picture holds while a handle is held: they stay, so that the handle follows the pointer */
  const [held, setHeld] = useState<{ span: number; look: BendLook } | null>(null), [picked, setPicked] = useState(0);
  const pressed = useRef(-1e3), at = useRef<SVGGElement>(null), geo = useRef({ x: (t: number) => t, y: (v: number) => v, x1: 0, top: 0, floor: 0 });
  const span = Math.max(held?.span ?? curveSpan(curve), p[last].t * 1.04), look = !bends ? BEND_LOOK : held?.look ?? bendLook(curve);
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
        const x0 = 12, x1 = w - (side?.w ?? 0) - 12, top = 26, floor = Math.max(top + 12, h - 18), y = (v: number) => floor - (floor - top) * riseOf(kind, v, look.scale), scale = (x1 - x0) / span, X = (t: number) => x0 + t * scale;
        geo.current = { x: X, y, x1, top, floor };
        const tall = floor - top, rise = (v: number) => clamp((floor - y(v)) / tall, 0, 1);
        const n = Math.max(2, Math.round((x1 - x0) / 2)), line = (from: number, to: number) => { let d = ''; for (let k = 0; k <= n; k++) { const t = from + (to - from) * k / n; d += `${k ? 'L' : 'M'}${X(t).toFixed(1)} ${y(curveAt(curve, t)).toFixed(1)}`; } return d; };
        // (through the handles themselves, not beside them)
        const drawn = `${p.slice(0, -1).map((a, k) => { const b = p[k + 1], m = kind === 'pulse' ? 1 : Math.max(1, Math.min(bends ? 400 : 24, Math.round((X(b.t) - X(a.t)) / 3))); let d = `${k ? '' : `M${X(a.t).toFixed(1)} ${y(a.v).toFixed(1)}`}`; for (let j = 1; j <= m; j++) d += `L${X(a.t + (b.t - a.t) * j / m).toFixed(1)} ${y(a.v + (b.v - a.v) * j / m).toFixed(1)}`; return d; }).join('')}` || `M${X(0)} ${y(p[0].v)}`;
        const move = (k: number, t: number, v: number, key: string) => set(label, c => trkMovePoint(c, k, t, v, max, { min }), key);
        const drag = (k: number, from: TrkCurve): Move => {
          // (where a pitch stands between two semitones: it does so until the hand has gone half a semitone up or down without
          // Shift, so neither a click on the handle, nor drawing it sideways, nor Shift let go before the button puts it on one)
          const a = from.points[k]; let fine = look.loose || handValue(kind, a.v) === a.v ? null : { dy: 0, v: a.v };
          setHeld({ span, look }); setPicked(k);
          return (dx, dy, e) => {
            const v = valueAt(kind, rise(a.v) - dy / tall, look.scale);
            if (bends && e.shiftKey) fine = { dy, v }; else if (fine && Math.abs(dy - fine.dy) >= 3 && (look.loose || Math.abs(v - fine.v) >= keyStep(kind, false) / 2)) fine = null;
            // (an octave a pixel away is taken, in a loose curve a semitone three away, but not by a hand that only goes sideways)
            move(k, a.t + dx / scale, fine ? fine.v : handValue(kind, v, false, (look.loose ? Math.min(3, Math.abs(dy) / 2) : Math.min(1, Math.abs(dy))) / tall, look), `${kind}${k}`);
          };
        };
        const add = (e: React.PointerEvent<SVGElement> | React.MouseEvent<SVGElement>, onLine: boolean) => {
          const r = e.currentTarget.ownerSVGElement?.getBoundingClientRect() ?? e.currentTarget.getBoundingClientRect(), t = (e.clientX - r.left - x0) / scale, v = handValue(kind, valueAt(kind, (floor - (e.clientY - r.top)) / tall, look.scale), e.shiftKey, (look.loose ? 3 : 1) / tall, look);
          const made = addHandle(curve, t, max, onLine ? undefined : v, min);
          if (made.at < 0) return null;
          set('A handle more', () => made.curve, `${kind}${made.at}`);
          setPicked(made.at);
          return made;
        };
        const remove = (k: number) => { set('A handle less', c => trkRemovePoint(c, k)); setPicked(Math.max(0, k - 1)); };
        // (those that would stand on each other are left out)
        const shown = lines.reduce<typeof lines[number][]>((out, l) => (out.some(o => Math.abs(y(l.v) - y(o.v)) < (bends ? 12 : 15)) ? out : [...out, l]), []);
        // (a line's name is over it, or under it where the curve ends there. A pitch's lines are close: there a name goes under only
        // where the curve would cross it, or the name over it has come down to it: so they are placed from the top)
        const names = (bends ? [...shown].sort((a, b) => b.v - a.v) : shown).reduce<{ text: string; y: number }[]>((out, l, k) => { const at = y(l.v), under = Math.abs(y(p[last].v) - at + 6) < (bends ? 7 : 9) || (bends && k > 0 && at - 3 - out[k - 1].y < 9); return [...out, { text: l.text, y: at + (under ? 10 : -3) }]; }, []);
        // (with room for two times, a curve of a third of a second would have none, and a bend is often as short as that)
        const times = timeTicks(span, fps, Math.max(bends ? 3 : 2, Math.floor((x1 - x0) / 58)));
        const loopX = X(p[curve.loop < 0 ? last : curve.loop].t), endX = X(p[last].t);
        return (
          <>
            <rect className="trk-back" x={0} y={0} width={w} height={h}
              onDoubleClick={e => { const svg = e.currentTarget.ownerSVGElement, made = e.clientX - (svg?.getBoundingClientRect().left ?? 0) < x1 + 6 ? add(e, false) : null; editEnd(); if (made) focus(svg, made.at); }}>
              <title>Double-click: a handle here</title>
            </rect>
            {shown.map(l => <g key={l.text}><line className={cx('trk-grid', l.strong && 'strong')} x1={0} x2={x1 + 12} y1={y(l.v)} y2={y(l.v)} /></g>)}
            {times.map(t => <g key={t.t}><line className="trk-grid up" x1={X(t.t)} x2={X(t.t)} y1={top - 6} y2={floor} /><text className="trk-t" x={bends ? Math.min(X(t.t), x1 + 10 - t.text.length * 2.9) : X(t.t)} y={h - 5} textAnchor="middle">{t.text}</text></g>)}
            {curve.loop >= 0 && <rect className="trk-loopband" x={loopX} y={top - 14} width={Math.max(0, endX - loopX)} height={floor - top + 14} />}
            <path className="trk-area" d={`${drawn}L${endX.toFixed(1)} ${y(0)}L${x0} ${y(0)}Z`} />
            <path className={cx('trk-line after', curve.loop < 0 && 'flat')} d={curve.loop < 0 ? `M${endX.toFixed(1)} ${y(p[last].v).toFixed(1)}H${x1 + 12}` : line(p[last].t, span)} />
            <path className="trk-line" d={drawn} />
            <path className="trk-line-hit" d={`${drawn}H${x1 + 12}`}
              onPointerDown={e => {
                if (e.button) return;
                e.stopPropagation();
                // (a double-click makes one handle: the second press may be on the line still, beside the handle of the first)
                const twice = bends && e.timeStamp - pressed.current < 400;
                pressed.current = e.timeStamp;
                if (twice) { e.preventDefault(); return; }
                const svg = e.currentTarget.ownerSVGElement, made = add(e, true);
                if (made) dragFrom(e, drag(made.at, made.curve), () => { setHeld(null); focus(svg, made.at); });
              }} onPointerUp={keepFocus} onDoubleClick={e => e.stopPropagation()}>
              <title>Press on the line and drag: a handle more</title>
            </path>
            {names.map(l => <text key={l.text} className="trk-t" x={x1 + 9} y={l.y} textAnchor="end">{l.text}</text>)}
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
                text={`${text(q.v)}${k ? ` at ${timeText(q.t / fps * 1000)}` : ''}`} code={code?.(q.v)} onPick={() => setPicked(k)}
                title={(!bends ? TIPS : look.loose ? LOOSE_TIPS : PITCH_TIPS)[k ? 1 : 0]}
                grab={() => drag(k, curve)} end={() => setHeld(null)}
                nudge={(dx, dy, big) => { setPicked(k); move(k, q.t + dx * (big ? 10 : 1), dy ? keyValue(kind, q.v, dy, big, look.loose) : q.v, `${kind}${k}`); }} remove={k ? () => remove(k) : undefined} />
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
      {CURVE_SHAPES.map(s => {
        const says = `${s.name}: ${shapeText(s, curve, kind)}`;
        return (
          <button key={s.shape} title={says} aria-label={says} disabled={disabled} onClick={() => set(`Shape: ${s.name.toLowerCase()}`, () => shapedCurve(s.shape, curve, kind))}>
            <svg width={16} height={11} viewBox="0 0 22 14" aria-hidden="true"><path d={GLYPHS[s.shape]} /></svg>
          </button>
        );
      })}
    </span>
  );
}
