/* The C64's 64 KB as a map (spec 10.7, Flytta musiken, Flytta grafiken): 4 KB a row, with what the program has in it now in
 * the colours of its kinds of blocks, what the code uses as it runs, the ROMs and the I/O; where a block is now, and where
 * it would be. A place is clicked or dragged to, or stepped to with the arrow keys. Graphics have the VIC's banks beside
 * the rows, and the places it can show them from drawn in their colour. */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { C64_OWN_MEMORY, h4, VIC_CHAR_ROM, type Addr, type AsmMemoryPart, type SidSpan } from '@mimir/core';
import { kindColor, kindStyle } from '../lib/kindcolor';
import { KIND_SAID, partText, spanText } from '../lib/music-move';
import { cx } from '../lib/util';

/** the width of the banks at the right */
const BANKS = 92;
const LEFT = 44, TOP = 13, W = 768, ROW = 19, H = 16;
const OWN_NAME: Record<number, string> = { 0x0000: 'zero page, stack, screen', 0xa000: 'BASIC ROM', 0xd000: 'VIC, SID, colours, CIA', 0xe000: 'KERNAL ROM' };
/** a stretch of memory as the pieces of the map's rows it takes */
function pieces(s: SidSpan): { x: number; y: number; w: number; first: boolean; last: boolean }[] {
  const out = [];
  for (let a = s.start; a < s.end;) {
    const end = Math.min(s.end, (a | 0xfff) + 1);
    out.push({ x: LEFT + (a & 0xfff) * W / 0x1000, y: TOP + (a >> 12) * ROW, w: Math.max(1.5, (end - a) * W / 0x1000), first: a === s.start, last: end === s.end });
    a = end;
  }
  return out;
}

/** `vic`: the VIC's four banks beside the rows (`bank` the one the place is in, `shown` those the program selects now),
 *  where it sees the character ROM, and the places it can show the block from (`can`). */
export interface MemoryMapVic { bank: number | null; shown: readonly number[]; can: readonly SidSpan[] }

export function MemoryMap({ what, kind, grid, parts, now, spot, bad, onPick, onStep, value, keys: keysSaid, vic = null }: {
  /** the block in a word or two (music, the sprites), and its kind, whose colour it has */
  what: string; kind: string;
  /** how many bytes from place to place */
  grid: number;
  parts: readonly AsmMemoryPart[];
  /** where the block is now (null: it is not in the program yet), and where it would be */
  now: SidSpan | null; spot: SidSpan | null; bad: boolean;
  /** an address of the map, a multiple of `grid` (null: nothing can be chosen yet) */
  onPick: ((at: Addr) => void) | null;
  /** the arrow keys: steps to the right (or back), rows down (or up) */
  onStep: (right: number, down: number) => void;
  value: Addr | null;
  /** what the arrow keys do */
  keys: string;
  vic?: MemoryMapVic | null;
}) {
  const the = /^the /.test(what) ? what : `the ${what}`, short = what.replace(/^the /, ''), WIDE = LEFT + W + (vic ? BANKS : 1);
  const id = useId(), svg = useRef<SVGSVGElement>(null), grab = useRef<number | null>(null), [at, setAt] = useState<Addr | null>(null);
  const addrOf = (e: PointerEvent): Addr | null => {
    const r = svg.current!.getBoundingClientRect(), x = (e.clientX - r.left) * WIDE / r.width - LEFT, y = (e.clientY - r.top) * (TOP + 16 * ROW) / r.height - TOP;
    if (grab.current == null && (x < 0 || x >= W || y < 0)) return null;
    return (Math.max(0, Math.min(15, Math.floor(y / ROW))) << 12) + Math.max(0, Math.min(0xfff, Math.floor(x * 0x1000 / W)));
  };
  const cell = (a: Addr) => Math.floor(a / grid);
  const down = (e: PointerEvent<SVGSVGElement>) => {
    const a = addrOf(e);
    if (a == null || e.button || !onPick) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // (taken where it is, it is dragged from there; anywhere else it begins where the pointer is)
    grab.current = spot && a >= spot.start && a < spot.end ? cell(a) - cell(spot.start) : 0;
    onPick(Math.max(0, cell(a) - grab.current) * grid);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => { const a = addrOf(e); setAt(a); if (a != null && grab.current != null) onPick?.(Math.max(0, cell(a) - grab.current) * grid); };
  const keys = (e: KeyboardEvent) => {
    const n = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (n && onPick) { e.preventDefault(); onStep(...n); }
  };
  const said = ((): ReactNode => {
    if (at == null) return onPick ? `Click or drag in the map to choose where ${the} begin${/s$/.test(short) ? '' : 's'}. ${keysSaid}` : 'Each row is 4 KB of the C64\'s memory, each square a page of 256 bytes.';
    const p = parts.find(x => at >= x.start && at < x.end), own = C64_OWN_MEMORY.find(x => at >= x.start && at < x.end), here = now && at >= now.start && at < now.end;
    const is = here ? `${the} as ${/s$/.test(short) ? 'they are' : 'it is'} now: ${spanText(now)}` : p ? partText(p) : own ? null : 'free';
    const rom = vic && VIC_CHAR_ROM.some(x => at >= x.start && at < x.end) ? 'the VIC sees the character ROM here, not the memory' : null;
    return <><b className="mono">${h4(at)}</b> {[is, own ? `${own.what}` : null, rom, vic ? `VIC bank ${at >> 14}` : null].filter(Boolean).join('; ')}</>;
  })();
  const kinds = [...new Set(parts.map(p => p.kind))];
  return (
    <div className="amp-map" style={kindStyle(kind)}>
      <svg ref={svg} viewBox={`0 0 ${WIDE} ${TOP + 16 * ROW}`} role="slider" tabIndex={onPick ? 0 : -1} aria-label="Memory map" aria-orientation="horizontal" aria-disabled={!onPick}
        aria-valuemin={0} aria-valuemax={0xffff} aria-valuenow={value ?? 0} aria-valuetext={spot ? `${spanText(spot)}${bad ? ', taken' : ''}` : 'no place'}
        className={cx(onPick && 'can')} onPointerDown={down} onPointerMove={move} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }} onPointerLeave={() => setAt(null)} onKeyDown={keys}>
        <defs>
          <pattern id={`${id}own`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="amp-own" /><line x1="0" y1="0" x2="0" y2="6" className="amp-own-line" /></pattern>
          <pattern id={`${id}rom`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" className="amp-rom-line" /></pattern>
          <pattern id={`${id}used`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="5" className="amp-used-line" /></pattern>
          <pattern id={`${id}chr`} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="7" className="amp-chr-line" /></pattern>
        </defs>
        {Array.from({ length: 16 }, (_, i) => <text key={i} className="amp-ax" x={LEFT + (i + 0.5) * W / 16} y={9} textAnchor="middle">{i.toString(16).toUpperCase()}00</text>)}
        {Array.from({ length: 16 }, (_, i) => <g key={i}>
          <text className="amp-ax" x={LEFT - 6} y={TOP + i * ROW + 11.5} textAnchor="end">${i.toString(16)}000</text>
          <rect className="amp-row" x={LEFT} y={TOP + i * ROW} width={W} height={H} />
        </g>)}
        {C64_OWN_MEMORY.map(o => pieces(o).map((p, i) => <rect key={`${o.start}:${i}`} x={p.x} y={p.y} width={p.w} height={H} fill={`url(#${id}${o.kind === 'rom' ? 'rom' : 'own'})`} />))}
        {vic && VIC_CHAR_ROM.map(o => { const p = pieces(o)[0]; return <g key={o.start}><rect x={p.x} y={p.y} width={p.w} height={H} fill={`url(#${id}chr)`} /><text className="amp-own-name" x={p.x + 6} y={p.y + 11.5}>the VIC sees the character ROM</text></g>; })}
        {vic && vic.can.flatMap(r => pieces(r).map(p => <rect key={`${r.start}:${p.y}`} className="amp-can" x={p.x} y={p.y} width={p.w} height={H} />))}
        {Array.from({ length: 15 }, (_, i) => <line key={i} className="amp-grid" x1={LEFT + (i + 1) * W / 16} x2={LEFT + (i + 1) * W / 16} y1={TOP} y2={TOP + 16 * ROW} />)}
        {C64_OWN_MEMORY.map(o => { const p = pieces(o)[0]; return <text key={o.start} className="amp-own-name" x={p.x + 6} y={p.y + 11.5}>{OWN_NAME[o.start]}</text>; })}
        {parts.map(q => pieces(q).map((p, i) => <g key={`${q.start}:${i}`}>
          <rect className={cx('amp-part', q.kind === 'used' && 'used')} x={p.x} y={p.y} width={p.w} height={H} style={q.kind === 'used' ? undefined : { fill: kindColor(q.kind) }} fill={q.kind === 'used' ? `url(#${id}used)` : undefined} />
          {p.first && p.w > 34 && q.name && <text className="amp-name" x={p.x + 5} y={p.y + 11.5}>{q.name.length * 5.6 > p.w - 8 ? `${q.name.slice(0, Math.max(1, Math.floor((p.w - 8) / 5.6) - 1))}…` : q.name}</text>}
        </g>))}
        {now && pieces(now).map((p, i) => <g key={i}><rect className="amp-now" x={p.x + 0.5} y={p.y + 0.5} width={Math.max(1, p.w - 1)} height={H - 1} />{p.first && p.w > 26 && <text className="amp-now-name" x={p.x + 5} y={p.y + 11.5}>now</text>}</g>)}
        {spot && pieces(spot).map((p, i) => <g key={i}><rect className={cx('amp-spot', bad && 'bad')} x={p.x + 1} y={p.y - 0.5} width={Math.max(1, p.w - 2)} height={H + 1} rx={2} />{p.first && p.w > 34 && <text className="amp-spot-name" x={p.x + 6} y={p.y + 11.5}>{short}</text>}</g>)}
        {vic && [0, 1, 2, 3].map(b => { const y = TOP + b * 4 * ROW, x = LEFT + W + 5; return <g key={b} className={cx('amp-bank', vic.bank === b && 'on')}>
          <path d={`M${x} ${y + 1}h4V${y + 4 * ROW - 4}h-4`} />
          <text x={x + 10} y={y + 24}>bank {b}</text><text className="amp-bank-bits" x={x + 10} y={y + 37}>$dd00 %{(3 - b).toString(2).padStart(2, '0')}</text>
          {vic.shown.includes(b) && <text className="amp-bank-now" x={x + 10} y={y + 50}>shown now</text>}
        </g>; })}
      </svg>
      <p className="muted small amp-said" aria-label="What is there">{said}</p>
      <div className="amp-legend" aria-label="Legend">
        {now && <span><i className="now" />{the} now</span>}
        {spot && <span><i className={cx('spot', bad && 'bad')} />where {/s$/.test(short) ? 'they' : 'it'} would be</span>}
        {kinds.map(k => <span key={k}><i className={cx(k === 'used' && 'used')} style={k === 'used' ? undefined : { background: kindColor(k) }} />{KIND_SAID[k].replace(/^an? /, '')}</span>)}
        {vic && vic.can.length > 0 && <span><i className="can" />free, and the VIC can show {/s$/.test(short) ? 'them' : 'it'}</span>}
        {vic && <span><i className="chr" />the VIC sees the character ROM</span>}
        <span><i className="rom" />under a ROM</span><span><i className="own" />the C64's own</span><span><i className="free" />free</span>
      </div>
    </div>
  );
}
