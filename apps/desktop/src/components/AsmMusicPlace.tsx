/* The place in memory a tune is moved to (spec 10.7, Flytta musiken): the C64's 64 KB as a map, 4 KB a row, with what the
 * program has in it now in the colours of its kinds of blocks, what the code uses as it runs, the ROMs and the I/O; where
 * the music is now, and where it would be. A place is clicked or dragged to, typed, stepped to with the arrow keys, or
 * picked among the free ones. In the dialog that moves a block of music (AsmMoveMusic) and in Insert block. */
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { C64_OWN_MEMORY, h4, type Addr, type AsmMemoryPart, type SidSpan } from '@mimir/core';
import { Icon } from '../lib/icons';
import { kindColor } from '../lib/kindcolor';
import { KIND_SAID, movedText, partText, placeAt, spanText, type MusicPlace } from '../lib/music-move';
import { cx, fmtBytes } from '../lib/util';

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

export function MemoryMap({ parts, now, spot, bad, onPage, onStep, value }: {
  parts: readonly AsmMemoryPart[];
  /** where the tune is now (null: it is not in the program yet), and where it would be */
  now: SidSpan | null; spot: SidSpan | null; bad: boolean;
  /** null: nothing can be chosen (yet) */
  onPage: ((page: number) => void) | null;
  /** the arrow keys: pages on (or back) */
  onStep: (pages: number) => void;
  value: Addr | null;
}) {
  const id = useId(), svg = useRef<SVGSVGElement>(null), grab = useRef<number | null>(null), [at, setAt] = useState<Addr | null>(null);
  const addrOf = (e: PointerEvent): Addr | null => {
    const r = svg.current!.getBoundingClientRect(), x = (e.clientX - r.left) * (LEFT + W + 1) / r.width - LEFT, y = (e.clientY - r.top) * (TOP + 16 * ROW) / r.height - TOP;
    if (grab.current == null && (x < 0 || x >= W || y < 0)) return null;
    return (Math.max(0, Math.min(15, Math.floor(y / ROW))) << 12) + Math.max(0, Math.min(0xfff, Math.floor(x * 0x1000 / W)));
  };
  const down = (e: PointerEvent<SVGSVGElement>) => {
    const a = addrOf(e);
    if (a == null || e.button || !onPage) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // (taken where it is, it is dragged from there; anywhere else it begins where the pointer is)
    grab.current = spot && a >= spot.start && a < spot.end ? (a >> 8) - (spot.start >> 8) : 0;
    onPage((a >> 8) - grab.current);
  };
  const move = (e: PointerEvent<SVGSVGElement>) => { const a = addrOf(e); setAt(a); if (a != null && grab.current != null) onPage?.((a >> 8) - grab.current); };
  const keys = (e: KeyboardEvent) => {
    const n = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 }[e.key];
    if (n && onPage) { e.preventDefault(); onStep(n); }
  };
  const said = ((): ReactNode => {
    if (at == null) return onPage ? 'Click or drag in the map to choose where the music begins. The arrow keys move it a page, or a row.' : 'Each row is 4 KB of the C64\'s memory, each square a page of 256 bytes.';
    const p = parts.find(x => at >= x.start && at < x.end), own = C64_OWN_MEMORY.find(x => at >= x.start && at < x.end), here = now && at >= now.start && at < now.end;
    const what = here ? `the music as it is now: ${spanText(now)}` : p ? partText(p) : own ? null : 'free';
    return <><b className="mono">${h4(at)}</b> {[what, own ? `${own.what}` : null].filter(Boolean).join('; ')}</>;
  })();
  const kinds = [...new Set(parts.map(p => p.kind))];
  return (
    <div className="amp-map">
      <svg ref={svg} viewBox={`0 0 ${LEFT + W + 1} ${TOP + 16 * ROW}`} role="slider" tabIndex={onPage ? 0 : -1} aria-label="Memory map" aria-orientation="horizontal" aria-disabled={!onPage}
        aria-valuemin={0} aria-valuemax={0xffff} aria-valuenow={value ?? 0} aria-valuetext={spot ? `${spanText(spot)}${bad ? ', taken' : ''}` : 'no place'}
        className={cx(onPage && 'can')} onPointerDown={down} onPointerMove={move} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }} onPointerLeave={() => setAt(null)} onKeyDown={keys}>
        <defs>
          <pattern id={`${id}own`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" className="amp-own" /><line x1="0" y1="0" x2="0" y2="6" className="amp-own-line" /></pattern>
          <pattern id={`${id}rom`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" className="amp-rom-line" /></pattern>
          <pattern id={`${id}used`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="5" className="amp-used-line" /></pattern>
        </defs>
        {Array.from({ length: 16 }, (_, i) => <text key={i} className="amp-ax" x={LEFT + (i + 0.5) * W / 16} y={9} textAnchor="middle">{i.toString(16).toUpperCase()}00</text>)}
        {Array.from({ length: 16 }, (_, i) => <g key={i}>
          <text className="amp-ax" x={LEFT - 6} y={TOP + i * ROW + 11.5} textAnchor="end">${i.toString(16)}000</text>
          <rect className="amp-row" x={LEFT} y={TOP + i * ROW} width={W} height={H} />
        </g>)}
        {C64_OWN_MEMORY.map(o => pieces(o).map((p, i) => <rect key={`${o.start}:${i}`} x={p.x} y={p.y} width={p.w} height={H} fill={`url(#${id}${o.kind === 'rom' ? 'rom' : 'own'})`} />))}
        {Array.from({ length: 15 }, (_, i) => <line key={i} className="amp-grid" x1={LEFT + (i + 1) * W / 16} x2={LEFT + (i + 1) * W / 16} y1={TOP} y2={TOP + 16 * ROW} />)}
        {C64_OWN_MEMORY.map(o => { const p = pieces(o)[0]; return <text key={o.start} className="amp-own-name" x={p.x + 6} y={p.y + 11.5}>{OWN_NAME[o.start]}</text>; })}
        {parts.map(q => pieces(q).map((p, i) => <g key={`${q.start}:${i}`}>
          <rect className={cx('amp-part', q.kind === 'used' && 'used')} x={p.x} y={p.y} width={p.w} height={H} style={q.kind === 'used' ? undefined : { fill: kindColor(q.kind) }} fill={q.kind === 'used' ? `url(#${id}used)` : undefined} />
          {p.first && p.w > 34 && q.name && <text className="amp-name" x={p.x + 5} y={p.y + 11.5}>{q.name.length * 5.6 > p.w - 8 ? `${q.name.slice(0, Math.max(1, Math.floor((p.w - 8) / 5.6) - 1))}…` : q.name}</text>}
        </g>))}
        {now && pieces(now).map((p, i) => <g key={i}><rect className="amp-now" x={p.x + 0.5} y={p.y + 0.5} width={Math.max(1, p.w - 1)} height={H - 1} />{p.first && p.w > 26 && <text className="amp-now-name" x={p.x + 5} y={p.y + 11.5}>now</text>}</g>)}
        {spot && pieces(spot).map((p, i) => <g key={i}><rect className={cx('amp-spot', bad && 'bad')} x={p.x + 1} y={p.y - 0.5} width={Math.max(1, p.w - 2)} height={H + 1} rx={2} />{p.first && p.w > 34 && <text className="amp-spot-name" x={p.x + 6} y={p.y + 11.5}>music</text>}</g>)}
      </svg>
      <p className="muted small amp-said" aria-label="What is there">{said}</p>
      <div className="amp-legend" aria-label="Legend">
        {now && <span><i className="now" />the music now</span>}
        {spot && <span><i className={cx('spot', bad && 'bad')} />where it would be</span>}
        {kinds.map(k => <span key={k}><i className={cx(k === 'used' && 'used')} style={k === 'used' ? undefined : { background: kindColor(k) }} />{KIND_SAID[k].replace(/^an? /, '')}</span>)}
        <span><i className="rom" />under a ROM</span><span><i className="own" />the C64's own</span><span><i className="free" />free</span>
      </div>
    </div>
  );
}

/** The map with all that chooses a place in it: the address, the free places, and how the tune plays there. `now`: where
 *  it is in the program (null: it is not in it yet). */
export function AsmMusicPlace({ place: p, parts, now }: { place: MusicPlace; parts: readonly AsmMemoryPart[]; now: SidSpan | null }) {
  const m = p.map && !p.map.problem ? p.map : null, moving = p.to !== p.from, spot = p.spot, shown = spot && (moving || !now) ? spot.area : null, bad = !!spot?.problem;
  const go = (page: number) => { if (m) p.put(placeAt(m, page)); };
  const fits = p.rooms.filter(r => r.to != null), typo = p.to == null ? 'An address: $0800 to $ffff' : null;
  const outside = m?.outside ?? [], pct = p.part == null ? '' : ` ${Math.round(p.part * 100)} %`;
  return (
    <div className="amp">
      <MemoryMap parts={parts} now={now} spot={shown} bad={bad} value={p.to} onPage={m ? go : null} onStep={n => { if (p.to != null) go((p.to >> 8) + n); }} />
      <div className="amp-choose">
        <label className="field"><span>Begins at</span><input className={cx('mono', (typo || (bad && moving)) && 'bad')} aria-label="Begins at" value={p.text} disabled={!m} spellCheck={false} onChange={e => p.type(e.target.value)} /></label>
        <div className="amp-rooms" role="group" aria-label="Free places it fits in">
          <span className="amp-rooms-head">{!m ? 'Free places' : fits.length ? 'Free places it fits in' : 'It fits in no free place as the program is now'}</span>
          {fits.slice(0, 12).map(r => <button key={r.start} type="button" className={cx('amp-room', shown && !bad && shown.start >= r.start && shown.end <= r.end && 'on')} onClick={() => p.put(r.to!)}
            title={`Free: ${spanText(r)}, ${fmtBytes(r.end - r.start)}${r.rom ? ' (some of it under a ROM)' : ''}. The music begins at $${h4(r.to!)} there`}><span className="mono">{spanText(r)}</span><small>{fmtBytes(r.end - r.start)}</small></button>)}
        </div>
      </div>
      {m && <p className="muted small amp-facts" aria-label="What it takes">The player and its data are {fmtBytes(m.image.end - m.image.start)}{m.area.end - m.area.start > m.image.end - m.image.start ? `, and it works in ${fmtBytes(m.area.end - m.area.start - (m.image.end - m.image.start))} right beside them, which goes with them` : ''}.
        {m.zeroPage.length > 0 && <> It uses {m.zeroPage.length > 8 ? `${m.zeroPage.length} bytes of the zero page` : <span className="mono">{m.zeroPage.map(a => `$${h4(a).slice(2)}`).join(', ')}</span>} still.</>}
        {outside.length > 0 && <> Its workings at <span className="mono">{outside.slice(0, 3).map(spanText).join(', ')}</span>{outside.length > 3 ? ` and ${outside.length - 3} more places` : ''} stay where they are.</>} It is moved in whole pages.</p>}
      <div className="amp-status" role="status" aria-label="How it plays there">
        {p.problem ? <p className="amp-say err"><Icon name="err" size={14} />It cannot be moved: {p.problem[0].toLowerCase()}{p.problem.slice(1)}.</p>
          : !m ? <p className="amp-say"><span className="spinner" aria-hidden />The music is played through, to find the addresses in it…{pct}</p>
          : typo ? <p className="amp-say warn"><Icon name="warn" size={14} />{typo}.</p>
          : !moving && now ? <p className="amp-say muted">It is at ${h4(p.from)} now. Choose where it is to be.</p>
          : spot?.problem ? <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>
          : !moving ? null
          : p.moved ? <p className={cx('amp-say', p.moved.check.same ? 'ok' : 'warn')}><Icon name={p.moved.check.same ? 'check' : 'warn'} size={14} />{movedText(p.moved, m.songs.length)}</p>
          : <p className="amp-say"><span className="spinner" aria-hidden />It is played at ${h4(p.to!)} and compared…{pct}</p>}
        {spot && !spot.problem && moving && spot.notes.map(n => <p key={n} className="amp-say warn"><Icon name="warn" size={14} />{n}</p>)}
      </div>
    </div>
  );
}
