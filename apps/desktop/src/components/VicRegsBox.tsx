/* The VIC-II's registers at a place of the C64 screen's picture (spec 10.7, VIC-registren på en plats): a click on the
 * stopped picture opens it beside the click. $D000-$D02E and the bank as a grid in their order, each cell coloured by
 * what the register sets (as the dots of the writes are), the value a read gives there, a colour's colour, a mark on
 * those written in the frame before the place; the register pointed at (or clicked) said bit by bit with its last
 * write, which a click shows in the code. Its head drags it; × or Esc closes it. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { h2, regsSummary, type VicRegsAt, type VicWriteMark } from '@mimir/core';
import { C64 } from '../lib/palette';
import { REG_KINDS, regCells, regDetail, regsWhen } from '../lib/vicregs';
import { WRITE_RGB } from '../lib/vicwrite';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

export function VicRegsBox({ regs, anchor, where, onWrite, onRunTo, onClose }: {
  regs: VicRegsAt;
  /** the click, in the window's pixels, and the left and right edges of the screen's picture: the box goes beside the
   *  picture where the window has room for it, else beside the click */
  anchor: { x: number; y: number; left: number; right: number };
  /** an instruction's place in the code, as a write's dot says it (null: its address only) */
  where: ((at: number) => string | null) | null;
  /** shows a write's instruction in the code */
  onWrite: ((at: number, w: VicWriteMark) => void) | null;
  /** runs on to the place's raster line */
  onRunTo: ((line: number) => void) | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  /** a drag of the head: where the pointer and the box were as it began */
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  // (beside the picture, left of it or right, so that it stays in sight; with no room for that, beside the click on the
  // side with more room; inside the window)
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight, gap = 12;
    const left = anchor.left - gap - w >= 8 ? anchor.left - gap - w : anchor.right + gap + w <= W - 8 ? anchor.right + gap
      : anchor.x > W / 2 ? anchor.x - 18 - w : anchor.x + 18;
    setPos({ left: Math.max(8, Math.min(left, W - w - 8)), top: Math.max(8, Math.min(anchor.y - 60, H - h - 8)) });
  }, [anchor.x, anchor.y, anchor.left, anchor.right]);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); closeRef.current(); } };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);

  const cells = regCells(regs), shown = hover ?? picked;
  const detail = shown != null ? regDetail(regs, shown, where) : null;
  const hx = (v: number) => `$${h2(v).toUpperCase()}`;
  return createPortal(
    <div ref={ref} className="vregs" role="dialog" aria-label={`VIC registers at raster line ${regs.line}, cycle ${regs.cycle}`} style={pos ?? { left: -9999, top: 0 }}>
      <div className="vregs-head"
        onPointerDown={e => {
          if (e.button !== 0 || (e.target as HTMLElement).closest('button') || !pos) return;
          drag.current = { x: e.clientX, y: e.clientY, left: pos.left, top: pos.top };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={e => { const d = drag.current; if (d) setPos({ left: Math.max(0, d.left + e.clientX - d.x), top: Math.max(0, d.top + e.clientY - d.y) }); }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <span className="vregs-title">VIC-II registers</span>
        <span className="vregs-place">line {regs.line} ({hx(regs.line & 0xff)}{regs.line > 0xff ? ', $D011 bit 7 1' : ''}), cycle {regs.cycle}</span>
        <span className="grow" />
        <button className="icon-btn" aria-label="Close the VIC registers" title="Close (Esc)" onClick={onClose}><Icon name="x" size={12} /></button>
      </div>
      <div className={cx('vregs-when', regs.when)}>{regsWhen(regs)}</div>
      <div className="vregs-sum" aria-label="What the registers set there">{regsSummary(regs.written, regs.bank)}</div>
      <div className="vregs-key" role="list" aria-label="Colours of the registers">
        {REG_KINDS.map(k => <span key={k.kind} role="listitem" className="vregs-kind" title={k.title} style={{ ['--k' as string]: WRITE_RGB[k.kind] }}><i aria-hidden="true" />{k.word}</span>)}
        <span role="listitem" className="vregs-kind set-key" title="A register with this mark was written in this frame before the place: its last write is said when it is pointed at"><i aria-hidden="true" />Written in the frame</span>
      </div>
      <div className="vregs-grid" role="group" aria-label="The VIC's registers $D000-$D02E and the bank, as a read gives them there">
        {cells.map(c => (
          <button key={c.reg} className={cx('vregs-cell', c.last && 'set', c.now && 'now', picked === c.reg && 'on')} style={{ ['--k' as string]: WRITE_RGB[c.kind] }}
            aria-label={c.label} aria-pressed={picked === c.reg}
            onMouseEnter={() => setHover(c.reg)} onMouseLeave={() => setHover(h => (h === c.reg ? null : h))}
            onFocus={() => setHover(c.reg)} onBlur={() => setHover(h => (h === c.reg ? null : h))}
            onClick={() => setPicked(p => (p === c.reg ? null : c.reg))}>
            <span className="vregs-a">{c.addr.slice(1)}</span>
            <span className="vregs-v">{c.colour != null && <i className="vregs-sw" style={{ background: C64[c.colour] }} aria-hidden="true" />}{c.text}</span>
            <span className="vregs-n">{c.short}</span>
          </button>
        ))}
      </div>
      <div className="vregs-detail" role="region" aria-label="The register pointed at" aria-live="polite">
        {!detail ? <p className="vregs-hint">Point at a register for its bits and its last write; a click keeps it here.</p> : <>
          <div className="vregs-dhead">{detail.head}</div>
          {detail.lines.map((l, i) => <p key={i}>{l}</p>)}
          {detail.last && onWrite && <button className="vregs-go" onClick={() => onWrite(detail.last!.at, detail.last!)}>Show that write in the code</button>}
          {detail.fields.length > 0 && <table>
            <thead><tr><th>Bit</th><th>Name</th><th>Here</th></tr></thead>
            <tbody>{detail.fields.map(f => <tr key={f.bits} title={f.desc}><td className="mono">{f.bits}</td><td className="mono">{f.name}</td><td className="mono vregs-here">{f.value}</td></tr>)}</tbody>
          </table>}
        </>}
      </div>
      {onRunTo && <div className="vregs-foot">
        <button className="btn" onClick={() => onRunTo(regs.line)} title="Run on to this raster line, fast (a breakpoint stops it first). Shift+click on the picture does it at once">Run to raster line {regs.line}</button>
      </div>}
    </div>,
    document.body,
  );
}
