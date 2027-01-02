/* The small parts Paint's panels are built of (spec 10.12): a button with a sign, one of several, a number with a slider, a
 * switch, a colour, and a part at the right that folds. */
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import { convColors, colourName, NONE, type ConvPalette } from '@mimir/core';
import { Icon, type IconName } from '../../lib/icons';
import { cx } from '../../lib/util';
import { setPaint, usePaint } from '../../store/paint';

export function Ico({ icon, label, title, on, off, onClick, onMenu, size = 16, className }: { icon: IconName; label: string; title?: string; on?: boolean; off?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; onMenu?: (e: React.MouseEvent) => void; size?: number; className?: string }) {
  return <button type="button" className={cx('pnt-ico', on && 'on', className)} aria-label={label} aria-pressed={on} title={title ?? label} disabled={off} onClick={onClick} onContextMenu={onMenu && (e => { e.preventDefault(); onMenu(e); })}><Icon name={icon} size={size} /></button>;
}
/** the keys are the picture's again when something beside it is set; in a dialog they are the dialog's */
const letGo = (e: HTMLElement): void => { if (!e.closest('[role=dialog]')) e.blur(); };
export interface Choice<T extends string | number> { value: T; label: string; what?: string; icon?: IconName }
/** one of a few, side by side */
export function Seg<T extends string | number>({ label, value, of, onChange, off }: { label: string; value: T; of: readonly Choice<T>[]; onChange: (v: T) => void; off?: boolean }) {
  return (
    <span className="pnt-seg" role="radiogroup" aria-label={label}>
      {of.map(o => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={off} className={cx(o.value === value && 'on')} title={o.what ?? o.label} aria-label={o.icon ? o.label : undefined} onClick={() => onChange(o.value)}>{o.icon ? <Icon name={o.icon} size={14} /> : o.label}</button>)}
    </span>
  );
}
/** one of many, in a list that opens */
export function Sel<T extends string>({ label, value, of, onChange, title, width, hide }: { label: string; value: T; of: readonly Choice<T>[]; onChange: (v: T) => void; title?: string; width?: number; hide?: boolean }) {
  return (
    <label className="pnt-sel" title={title ?? of.find(o => o.value === value)?.what}>{!hide && <span>{label}</span>}
      <select value={value} aria-label={hide ? label : undefined} style={width ? { width } : undefined} onChange={e => { onChange(e.target.value as T); letGo(e.target); }}>{of.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
    </label>
  );
}
/** A number: dragged, or typed. Typed, it is taken as Enter is pressed or the field is left. `as`: it is read and typed as another
 *  (and `value`, `min` and `max` are what it stands for). */
export function Num({ label, value, min, max, step = 1, unit, onChange, slider = true, show, as, title, hide }: { as?: { show: (v: number) => number; read: (v: number) => number }; label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; slider?: boolean; show?: (v: number) => number; title?: string; hide?: boolean }) {
  const k = show ? show(1) : 1, shown = as ? as.show(value) : Math.round(value * k * 100) / 100, [text, setText] = useState<string | null>(null), typed = useRef<string | null>(null);
  const type = (t: string | null): void => { typed.current = t; setText(t); };
  const take = (): void => { const t = typed.current, v = Number(t?.replace(',', '.')); type(null); if (t?.trim() && Number.isFinite(v)) onChange(Math.max(min, Math.min(max, as ? as.read(v) : v / k))); };
  return (
    <label className="pnt-num" title={title}>{!hide && <span>{label}</span>}
      {slider && <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} onPointerUp={e => letGo(e.currentTarget)} />}
      <input className="pnt-n" type="text" inputMode="decimal" aria-label={slider ? `${label}, typed` : label} value={text ?? String(shown)} style={{ width: `${Math.max(3, String(Math.round(max * k)).length + 1)}ch` }}
        onFocus={e => e.target.select()} onChange={e => type(e.target.value)} onBlur={take}
        onKeyDown={(e) => { if (e.key === 'Enter') { take(); e.currentTarget.blur(); } else if (e.key === 'Escape') { type(null); e.currentTarget.blur(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); type(null); onChange(Math.max(min, Math.min(max, value + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1) * (step < 1 ? step * 2 : step)))); } }} />
      {unit && <i>{unit}</i>}
    </label>
  );
}
export function Check({ label, on, onChange, title, off }: { label: string; on: boolean; onChange: (v: boolean) => void; title?: string; off?: boolean }) {
  return <label className="pnt-check" title={title}><input type="checkbox" checked={on} disabled={off} onChange={(e) => { onChange(e.target.checked); letGo(e.target); }} />{label}</label>;
}
/** a colour's name, with its number as the C64 has it; nothing is see-through */
export const colourTitle = (c: number): string => (c === NONE ? 'Nothing: what is under it is seen' : `${colourName(c)} (${c})`);
export const rgbCss = (p: ConvPalette, c: number): string => (c === NONE ? '' : `rgb(${convColors(p)[c].join(' ')})`);
/** a field in a colour (chequered: nothing) */
export function Swatch({ c, palette, className, title, onClick, onMenu, children, label }: { c: number; palette: ConvPalette; className?: string; title?: string; onClick?: (e: React.MouseEvent) => void; onMenu?: (e: React.MouseEvent) => void; children?: ReactNode; label?: string }) {
  const p = { className: cx('pnt-sw', c === NONE && 'none', className), style: c === NONE ? undefined : { background: rgbCss(palette, c) }, title: title ?? colourTitle(c), 'aria-label': label ?? title ?? colourTitle(c), onContextMenu: onMenu && ((e: React.MouseEvent) => { e.preventDefault(); onMenu(e); }) };
  return onClick ? <button type="button" {...p} onClick={onClick}>{children}</button> : <span {...p}>{children}</span>;
}
/** black or white, whichever is read on a colour */
export const inkOn = (p: ConvPalette, c: number): string => { if (c === NONE) return '#222'; const [r, g, b] = convColors(p)[c]; return 0.299 * r + 0.587 * g + 0.114 * b > 128 ? '#000' : '#fff'; };
/** a part of the column at the right, with its name, that folds */
export function Panel({ id, title, children, tools, className }: { id: string; title: string; children: ReactNode; tools?: ReactNode; className?: string }) {
  const closed = usePaint(s => !!s.folded[id]);
  return (
    <section className={cx('pnt-panel', `pnt-p-${id}`, closed && 'closed', className)} aria-label={title}>
      <header><button type="button" className="pnt-fold" aria-expanded={!closed} onClick={() => setPaint({ folded: { ...usePaint.getState().folded, [id]: !closed } })}><Icon name="chevron" size={12} />{title}</button>{!closed && tools}</header>
      {!closed && <div className="pnt-in">{children}</div>}
    </section>
  );
}
/** a canvas's picture shown in another canvas: a thumbnail that is made elsewhere */
export function Pic({ of, className, label }: { of: HTMLCanvasElement | null; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { const c = ref.current; if (!c || !of) return; if (c.width !== of.width) c.width = of.width; if (c.height !== of.height) c.height = of.height; const g = c.getContext('2d')!; g.clearRect(0, 0, c.width, c.height); g.drawImage(of, 0, 0); }, [of]);
  return <canvas ref={ref} width={of?.width ?? 1} height={of?.height ?? 1} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
/** a name that is typed in its place: double-clicked, or asked for (`naming`) */
export function NameField({ value, onDone, max = 60, label }: { value: string; onDone: (v: string | null) => void; max?: number; label: string }) {
  const ref = useRef<HTMLInputElement>(null), done = useRef(false), end = (v: string | null): void => { if (!done.current) { done.current = true; onDone(v); } };
  useEffect(() => { ref.current?.focus(); ref.current?.select(); }, []);
  return <input ref={ref} className="pnt-name" defaultValue={value} maxLength={max} aria-label={label} onBlur={e => end(e.target.value.trim() || null)} onPointerDown={e => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') end(e.currentTarget.value.trim() || null); else if (e.key === 'Escape') end(null); }} />;
}
