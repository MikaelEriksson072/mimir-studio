/* What the instrument designer's pictures are made of (SidTracker, spec 10.10): a picture as large as its room, the
 * handles in it (large to take hold of, moved by the arrow keys too, with their value beside them while they are
 * moved), small groups of choices, and what plays drawn over it without React. */
import React, { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TrkInstrument } from '@mimir/core';
import type { TrkNow } from '../../lib/tracker-audio';
import { FINE, gripStep, wavePath } from '../../lib/tracker-draw';
import { cx } from '../../lib/util';
import { edit, editDone, editHeld, useTrkNow } from '../../store/tracker';

/** The picked instrument changed; `merge`: what belongs to one drag is undone as one. */
export type EditIns = (what: string, f: (i: TrkInstrument) => TrkInstrument, merge?: string) => void;
export const editIns = (n: number): EditIns => (what, f, merge) => edit(what, s => {
  const was = s.instruments[n - 1], i = was && f(was);
  return !was || i === was ? s : { ...s, instruments: s.instruments.map((x, k) => (k === n - 1 ? i : x)) };
}, merge && `ins${n}:${merge}`);

/** What plays, given to `draw` at once and with each frame: it puts it in the picture itself, so that React has nothing to do. */
export function useLive(draw: (n: TrkNow) => void): void {
  const f = useRef(draw);
  f.current = draw;
  useLayoutEffect(() => { f.current(useTrkNow.getState()); });
  useEffect(() => useTrkNow.subscribe(n => f.current(n)), []);
}
/** the loudest voice that plays an instrument, -1: none does */
export function voiceOf(n: TrkNow, ins: number): number {
  let v = -1;
  n.levels.forEach((l, i) => { if (l > 0 && n.voices[i]?.ins === ins && (v < 0 || l > n.levels[v])) v = i; });
  return v;
}
/** a voice's registers ($d400-$d406 of it) */
export const voiceReg = (n: TrkNow, v: number, r: number): number => n.regs[(v / 3) | 0]?.[(v % 3) * 7 + r] ?? 0;

/** how far the pointer has gone since something was taken hold of */
export type Move = (dx: number, dy: number, e: PointerEvent) => void;
/** Something taken hold of and drawn along until the button is let go. With Shift it goes a fifth of the way. */
export function dragFrom(e: React.PointerEvent<Element>, move: Move, end?: () => void): void {
  const at = e.currentTarget;
  let x = e.clientX, y = e.clientY, dx = 0, dy = 0;
  try { at.setPointerCapture(e.pointerId); } catch { /* a pointer that is gone already */ }
  editHeld();
  const on = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    const k = ev.shiftKey ? FINE : 1;
    dx += (ev.clientX - x) * k; dy += (ev.clientY - y) * k; x = ev.clientX; y = ev.clientY;
    move(dx, dy, ev);
  };
  const off = (ev: PointerEvent) => {
    if (ev.pointerId !== e.pointerId) return;
    window.removeEventListener('pointermove', on, true); window.removeEventListener('pointerup', off, true); window.removeEventListener('pointercancel', off, true);
    editDone(); end?.();
  };
  window.addEventListener('pointermove', on, true); window.addEventListener('pointerup', off, true); window.addEventListener('pointercancel', off, true);
}
/** (the tab takes the keys back when the button is let go: not from what was taken hold of, which the arrow keys move) */
export const keepFocus = (e: React.PointerEvent): void => e.stopPropagation();

const Tips = React.createContext<{ el: HTMLElement | null; w: number; h: number }>({ el: null, w: 0, h: 0 });
/** a value beside its handle, kept inside the picture: in plain words, and as the chip has it */
export function Tip({ x, y, text, code }: { x: number; y: number; text: string; code?: string }) {
  const p = useContext(Tips);
  if (!p.el || !p.w) return null;
  // (over the handle, or under it where there is no room; in a narrow picture it takes two lines)
  const at = Math.max(0, Math.min(1, x / p.w)), over = y > (p.w < 210 ? 56 : 40);
  return createPortal(<div className="trk-dtip" style={{ left: x, top: over ? y - 13 : y + 15, transform: `translate(${-at * 100}%, ${over ? '-100%' : '0'})`, maxWidth: p.w }}><b>{text}</b>{code && <code>{code}</code>}</div>, p.el);
}

/** A picture drawn to the size it has, from `low` px high. */
export function Plot({ label, className, min, low = 41, children, ...svg }: { label: string; className?: string; min?: number; low?: number; children: (w: number, h: number) => React.ReactNode } & Omit<React.SVGProps<SVGSVGElement>, 'children' | 'ref'>) {
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState({ w: 0, h: 0 }), [el, setEl] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const e = box.current!, look = () => setSize(s => (s.w === e.clientWidth && s.h === e.clientHeight ? s : { w: e.clientWidth, h: e.clientHeight }));
    look();
    const o = new ResizeObserver(look);
    o.observe(e);
    return () => o.disconnect();
  }, []);
  return (
    <div className={cx('trk-plot', className)} ref={box} style={min ? { minWidth: min } : undefined}>
      <Tips.Provider value={{ el, ...size }}>
        <svg {...svg} width={size.w} height={size.h} role="group" aria-label={label}>{size.w > 40 && size.h >= low && children(size.w, size.h)}</svg>
      </Tips.Provider>
      <div className="trk-tips" ref={setEl} aria-hidden="true" />
    </div>
  );
}

export interface HandleProps {
  x: number; y: number;
  /** what it is, its value in plain words, and as the chip has it */
  name: string; text: string; code?: string; value?: number;
  title: string;
  /** taken hold of: what moving it does */
  grab: () => Move;
  end?: () => void;
  /** an arrow key: a step right or up is 1; `big` with Shift */
  nudge: (dx: number, dy: number, big: boolean) => void;
  remove?: () => void;
  /** the right button brings up this in place of taking it away */
  menu?: (x: number, y: number) => void;
  className?: string;
  id?: string;
  /** which way it goes */
  way?: 'x' | 'y' | 'xy';
  /** false: the Tab key goes past it (another key comes to it) */
  tab?: boolean;
  /** another look than the round knob */
  children?: React.ReactNode;
  onPick?: () => void;
}
/** A handle. The arrow keys move it, Delete or the right button takes it away where that can be. */
export function Handle({ x, y, name, text, code, value, title, grab, end, nudge, remove, menu, className, id, way = 'xy', tab, children, onPick }: HandleProps) {
  const [over, setOver] = useState(false), [held, setHeld] = useState(false), [keyed, setKeyed] = useState(false);
  return (
    <g className={cx('trk-h', `way-${way}`, held && 'held', className)} data-h={id} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`} tabIndex={tab === false ? -1 : 0}
      role="slider" aria-label={name} aria-valuetext={code ? `${text}, ${code}` : text} aria-valuenow={value ?? 0}
      onPointerEnter={() => setOver(true)} onPointerLeave={() => setOver(false)}
      onPointerDown={e => { if (e.button) return; e.stopPropagation(); setHeld(true); onPick?.(); dragFrom(e, grab(), () => { setHeld(false); end?.(); }); }}
      onPointerUp={keepFocus}
      onFocus={e => { setKeyed(e.currentTarget.matches(':focus-visible')); }} onBlur={() => setKeyed(false)}
      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (menu) menu(e.clientX, e.clientY); else remove?.(); }}
      onDoubleClick={e => e.stopPropagation()}
      onKeyDown={e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        // (Delete is the handle's also where it cannot be taken away: the pattern's row is not to go instead)
        if (d) { setKeyed(true); nudge(d[0], d[1], e.shiftKey); } else if (e.key === 'Delete' || e.key === 'Backspace') remove?.();
        else { if (e.key === 'Escape') e.currentTarget.closest<HTMLElement>('.trk')?.focus({ preventScroll: true }); return; }
        e.preventDefault(); e.stopPropagation();
      }}>
      {!held && <title>{title}</title>}
      {children ?? <><circle className="hit" r={13} /><circle className="ring" r={9.5} /><circle className="knob" r={5} /></>}
      {(over || held || keyed) && <Tip x={x} y={y} text={text} code={code} />}
    </g>
  );
}

/** A value of sixteen under a picture, turned by itself: drawn up and down, or with the arrow keys. */
export function Read({ name, text, value, set }: { name: string; text: string; value: number; set: (v: number) => void }) {
  const [held, setHeld] = useState(false);
  return (
    <div className={cx('trk-read', held && 'held')} role="slider" tabIndex={0} aria-label={`${name} ${name === 'Sustain' ? 'level' : 'time'}`} aria-valuetext={text} aria-valuenow={value} aria-valuemin={0} aria-valuemax={15} title={`${name}: drag up or down (Shift: finer), or the arrow keys`}
      onPointerDown={e => { if (e.button) return; e.stopPropagation(); setHeld(true); const v = value; dragFrom(e, (_, dy) => set(v - dy / gripStep(0)), () => setHeld(false)); }} onPointerUp={keepFocus}
      onKeyDown={e => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key];
        if (by) set(value + by); else if (e.key === 'Home') set(0); else if (e.key === 'End') set(15); else if (e.key !== 'Delete' && e.key !== 'Backspace') return;
        e.preventDefault(); e.stopPropagation();
      }}>
      <span>{name}</span><b>{text}</b>
    </div>
  );
}

/** the flag a loop goes back to: drawn along to another place, or to the end where nothing goes round */
export function LoopFlag({ x, y, on, places, at, set, end, name, text, word }: { x: number; y: number; on: boolean; places: number[]; at: number; set: (n: number) => void; end?: () => void; name: string; text: string; /** what it does here in a word, where there is room for it */ word?: string }) {
  const near = (v: number) => places.reduce((b, p, i) => (Math.abs(p - v) < Math.abs(places[b] - v) ? i : b), 0), pick = (n: number) => set(n === places.length - 1 ? -1 : n);
  return (
    <Handle x={x} y={y} way="x" className={cx('trk-loop', on && 'on')} name={name} text={text} value={at} end={end} id="loop"
      title={`${text}. Drag: where it goes on from after the end; all the way to the right: nothing goes round. Keys: ← →`}
      grab={() => dx => pick(near(x + dx))} nudge={dx => pick(Math.max(0, Math.min(places.length - 1, (at < 0 ? places.length - 1 : at) + dx)))} remove={on ? () => set(-1) : undefined}>
      <rect className="hit" x={-12} y={-9} width={24} height={20} rx={4} />
      <path className="flag" d="M-7 -6.5h14v9l-7 6 -7 -6z" />
      {word && <text className="trk-t" x={on ? 14 : -12} y={3.5} textAnchor={on ? 'start' : 'end'}>{word}</text>}
      <path className="mark" d={on ? 'M3.4 -2.2a3.6 3.6 0 1 0 .2 2.8M3.8 -4.4v2.6h-2.6' : 'M-3 -2.6v5M3 -2.6v5'} />
    </Handle>
  );
}

/** a few choices of which one holds */
export function Choice<T extends string>({ label, value, options, set, disabled }: { label: string; value: T; options: readonly { v: T; name: string; title: string }[]; set: (v: T) => void; disabled?: boolean }) {
  return (
    <span className="trk-dseg" role="group" aria-label={label}>
      {options.map(o => <button key={o.v} aria-pressed={o.v === value} title={o.title} disabled={disabled} onClick={() => set(o.v)}>{o.name}</button>)}
    </span>
  );
}
export function Chip({ on, title, onClick, children, disabled, className, ...rest }: { on?: boolean; title: string; onClick: (e: React.MouseEvent) => void; children: React.ReactNode; disabled?: boolean; className?: string; 'aria-label'?: string }) {
  return <button className={cx('trk-dchip', className)} aria-pressed={on} title={title} onClick={onClick} disabled={disabled} {...rest}>{children}</button>;
}

const NOISE_GLYPH = 'M1 8L3 4L5 12L7 6L9 14L11 3L13 11L15 5L17 13L19 7L21 10L23 4L25 9';
/** a waveform as a small sign */
export const WaveGlyph = React.memo(function WaveGlyph({ wave, w = 26, h = 16 }: { wave: number; w?: number; h?: number }) {
  const on = wave & 0xf0;
  const d = on === 0x80 ? NOISE_GLYPH : !on || wave & 8 ? 'M2 8H24' : wavePath(on, on === 0x40 ? 0x800 : 0x700, { x: 1.5, y: 2.5, w: 23, h: 11 }, on === 0x40 ? 1.5 : 2);
  return <svg className="trk-glyph" width={w} height={h} viewBox="0 0 26 16" aria-hidden="true"><path d={d} /></svg>;
});

