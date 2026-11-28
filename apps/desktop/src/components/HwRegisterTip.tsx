/* What an I/O register (the 6510 port's, the VIC-II's, the SID's or a CIA's) is and what each of its bits controls
 * (spec 14.3), in a box over the listing when the pointer rests on an operand that names one; on a store's operand also
 * what the store writes there, bit by bit. The Monaco editors say the same in their hover (monaco/providers.ts). */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { bitsText, fieldValue, h2, ioRegister, ioRegisterHead, type HwRegister } from '@mimir/core';

/** the register, a table of its bits and what each controls, and with `value` what each is in it */
export function IoRegisterCard({ r, value }: { r: HwRegister; value?: number | null }) {
  const { head, lines } = ioRegisterHead(r), known = value != null;
  return <div className="hw-card">
    <div className="hw-card-head">{head}</div>
    {lines.map((l, i) => <p key={i}>{l}</p>)}
    {known && <p className="hw-card-value">Written here: <b className="mono">${h2(value)}</b> = <span className="mono">%{value.toString(2).padStart(8, '0')}</span> ({value}){r.summary ? `, ${r.summary(value)}` : ''}</p>}
    {r.bits.length > 0 && <table>
      <thead><tr><th>Bit</th><th>Name</th><th>What it controls</th>{known && <th>Here</th>}</tr></thead>
      <tbody>{r.bits.map(b => <tr key={b.hi}>
        <td className="mono">{bitsText(b)}</td><td className="mono">{b.name || '–'}</td><td>{b.desc}</td>{known && <td className="mono hw-card-here">{fieldValue(b, value).text}</td>}
      </tr>)}</tbody>
    </table>}
    {r.notes.map((n, i) => <p key={i} className="hw-card-note">{n}</p>)}
  </div>;
}

/** the box, under the text it is about (over it where the window ends there), inside the window */
function TipBox({ rect, children }: { rect: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    const below = rect.bottom + 4, above = rect.top - h - 4;
    setPos({ left: Math.max(8, Math.min(rect.left, W - w - 8)), top: below + h <= H - 8 || above < 8 ? Math.max(8, Math.min(below, H - h - 8)) : above });
  }, [rect]);
  return <div ref={ref} className="hw-tip" role="tooltip" style={pos ?? { left: -9999, top: 0 }}>{children}</div>;
}

/** An operand's text that shows the card of the I/O register at `addr` when the pointer rests on it (400 ms); a
 *  click, a key, the wheel or the pointer leaving closes it. `value`: what the line's store writes there. */
export function IoHover({ addr, value, className, onClick, children }: { addr: number; value?: () => number | null; className?: string; onClick?: (e: ReactMouseEvent) => void; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null), timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState<{ rect: DOMRect; value: number | null } | null>(null);
  const close = () => { clearTimeout(timer.current); setOpen(null); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const off = () => close();
    for (const k of ['wheel', 'mousedown', 'keydown'] as const) window.addEventListener(k, off, true);
    window.addEventListener('blur', off);
    return () => { for (const k of ['wheel', 'mousedown', 'keydown'] as const) window.removeEventListener(k, off, true); window.removeEventListener('blur', off); };
  }, [open]);
  const r = ioRegister(addr);
  return <>
    <span ref={ref} className={className} onClick={onClick}
      onMouseEnter={e => {
        clearTimeout(timer.current);
        // (Ctrl held: the listing's peek box is shown instead)
        if (e.ctrlKey || e.buttons) return;
        timer.current = window.setTimeout(() => { const el = ref.current; if (el?.isConnected) setOpen({ rect: el.getBoundingClientRect(), value: value?.() ?? null }); }, 400);
      }}
      onMouseLeave={close}>{children}</span>
    {open && r && createPortal(<TipBox rect={open.rect}><IoRegisterCard r={r} value={open.value} /></TipBox>, document.body)}
  </>;
}
