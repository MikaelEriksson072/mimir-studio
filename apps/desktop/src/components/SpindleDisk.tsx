/* The pictures of the tab Spindle (spec 10.7): a side of the disk as it lies in the drive, each sector in the colour of the
 * load it is of; the same a track a column; how full it is; and what each load puts in the C64's memory. */
import { memo, useMemo } from 'react';
import { h4, spindlePageProblem, type SpindleImage, type SpindlePlan, type SpindleProject, type SpindleSector } from '@mimir/core';
import { cx } from '../lib/util';

/** a load's colour: the next one's is far from it, and the ones after the last are lighter (--spdl-N, spindle.css) */
export const loadColor = (i: number): string => `var(--spdl-${i % 8}${Math.floor(i / 8) % 2 ? 'b' : ''})`;

export interface Spot { track: number; sector: number; is: SpindleSector }
const USE: Record<SpindleSector['use'], string> = {
  load: '', copy: 'free: a copy of another sector of the track is there until it is needed', loader: 'Spindle\'s own: the loader and its tables', directory: 'the directory', free: 'free', dos: 'a file for DOS',
};
export const spotText = (s: Spot, plan: SpindlePlan, of: readonly number[]): string =>
  `Track ${s.track}, sector ${s.sector}: ${s.is.use === 'load' ? `load ${of[s.is.load] + 1}, ${plan.loads[of[s.is.load]]?.name ?? ''}` : USE[s.is.use]}`;

const C = 200, OUT = 193, IN = 48;
const at = (r: number, a: number): string => `${(C + r * Math.sin(a)).toFixed(2)} ${(C - r * Math.cos(a)).toFixed(2)}`;
const arc = (r0: number, r1: number, a0: number, a1: number): string => `M${at(r1, a0)}A${r1} ${r1} 0 0 1 ${at(r1, a1)}L${at(r0, a1)}A${r0} ${r0} 0 0 0 ${at(r0, a0)}Z`;

interface PictureIn {
  map: SpindleImage['map']; /** the plan's load of each of the disk's */ of: readonly number[];
  /** the load that is picked or pointed at: the others are dimmed */
  lit: number | null;
  onSpot: (s: Spot | null) => void; onPick: (load: number) => void;
  label: string;
}
/** a sector's class and colour */
function look(x: SpindleSector, of: readonly number[], lit: number | null): { className: string; style?: { fill: string } } {
  const load = x.use === 'load' ? of[x.load] : null;
  return { className: cx('spdl-s', x.use, lit != null && load !== lit && 'dim'), ...(load != null ? { style: { fill: loadColor(load) } } : {}) };
}
const spotAt = (map: SpindleImage['map'], e: { target: EventTarget }): Spot | null => {
  const k = (e.target as SVGElement).dataset?.at?.split('/').map(Number);
  return k && map[k[0]]?.[k[1]] ? { track: k[0] + 1, sector: k[1], is: map[k[0]][k[1]] } : null;
};

/** the disk, its first track outermost */
export const DiskRound = memo(function DiskRound({ map, of, lit, onSpot, onPick, label }: PictureIn) {
  const cells = useMemo(() => {
    const w = (OUT - IN) / map.length;
    return map.flatMap((t, k) => t.map((x, s) => {
      const a = (2 * Math.PI) / t.length, r = OUT - k * w;
      return { key: `${k}/${s}`, d: arc(r - w + 0.5, r - 0.3, s * a + 0.004, (s + 1) * a - 0.004), x };
    }));
  }, [map]);
  return (
    <svg className="spdl-round" viewBox="0 0 400 400" role="img" aria-label={label} onMouseMove={e => onSpot(spotAt(map, e))} onMouseLeave={() => onSpot(null)}
      onClick={e => { const s = spotAt(map, e); if (s?.is.use === 'load') onPick(of[s.is.load]); }}>
      <circle className="spdl-plate" cx={C} cy={C} r={OUT + 5} />
      {cells.map(c => <path key={c.key} data-at={c.key} d={c.d} {...look(c.x, of, lit)} />)}
      <circle className="spdl-hub" cx={C} cy={C} r={IN - 6} /><circle className="spdl-hole" cx={C} cy={C} r={24} />
    </svg>
  );
});

/** the same, a track a column: the sectors can be counted */
export const DiskGrid = memo(function DiskGrid({ map, of, lit, onSpot, onPick, label }: PictureIn) {
  const W = 10, H = 11, L = 18, T = 14;
  return (
    <svg className="spdl-grid" viewBox={`0 0 ${L + map.length * W + 2} ${T + 21 * H + 2}`} role="img" aria-label={label} onMouseMove={e => onSpot(spotAt(map, e))} onMouseLeave={() => onSpot(null)}
      onClick={e => { const s = spotAt(map, e); if (s?.is.use === 'load') onPick(of[s.is.load]); }}>
      {map.map((_, t) => ((t + 1) % 5 === 0 || t === 0 || t === 17) && <text key={t} className={cx(t === 17 && 'dir')} x={L + t * W + W / 2} y={9} textAnchor="middle">{t + 1}</text>)}
      {[0, 5, 10, 15, 20].map(s => <text key={s} x={L - 4} y={T + s * H + 8.5} textAnchor="end">{s}</text>)}
      {map.flatMap((t, k) => t.map((x, s) => <rect key={`${k}/${s}`} data-at={`${k}/${s}`} x={L + k * W} y={T + s * H} width={W - 1} height={H - 1} rx={1.5} {...look(x, of, lit)} />))}
    </svg>
  );
});

/** how full the side is: its loads' blocks one after the other, the files for DOS, what is free */
export function DiskRoom({ image, of, plan, lit, onHot, onPick, tracks }: { image: SpindleImage; of: readonly number[]; plan: SpindlePlan; lit: number | null; onHot: (load: number | null) => void; onPick: (load: number) => void; tracks: number }) {
  const used = image.loads.reduce((n, l) => n + l.blocks, 0), dos = image.map.flat().filter(s => s.use === 'dos').length;
  // (DOS itself knows 35 tracks)
  const forDos = image.map.slice(0, 35).reduce((n, x, k) => n + (k === 17 ? 0 : x.filter(s => s.use === 'free').length), 0);
  const room = used + dos + image.free - image.over, all = Math.max(room, used + dos), over = image.over;
  return (
    <div className="spdl-room">
      <div className="spdl-room-say">
        <b>{used + dos}</b> of <b>{room}</b> blocks used
        {over ? <span className="spdl-over">{over} too many: the disk cannot be made</span>
          : <span className="spdl-free"><b>{image.free} free</b> for loads, {forDos} of them for files of DOS{tracks === 40 ? ', 40 tracks' : ''}</span>}
      </div>
      <div className={cx('spdl-bar', over > 0 && 'over')} role="img" aria-label={`${used + dos} of ${room} blocks used${over ? `, ${over} too many` : `, ${image.free} free`}`}>
        {image.loads.map((l, i) => l.blocks > 0 && (
          <span key={i} className={cx(lit != null && lit !== of[i] && 'dim')} style={{ flexGrow: l.blocks, background: loadColor(of[i]) }} title={`${of[i] + 1}. ${plan.loads[of[i]]?.name}: ${l.blocks} block${l.blocks === 1 ? '' : 's'}`}
            onMouseEnter={() => onHot(of[i])} onMouseLeave={() => onHot(null)} onClick={() => onPick(of[i])} />
        ))}
        {dos > 0 && <span className="dos" style={{ flexGrow: dos }} title={`Files for DOS: ${dos} blocks`} />}
        {all - used - dos > 0 && <span className="free" style={{ flexGrow: all - used - dos }} title={`${image.free} blocks free`} />}
      </div>
    </div>
  );
}

/** the C64's memory after each load: what it brought in its colour, what is left of the loads before it paler, and the
 *  pages that are the loader's */
export function LoadMemory({ plan, p, lit, onHot, onPick }: { plan: SpindlePlan; p: SpindleProject; lit: number | null; onHot: (load: number | null) => void; onPick: (load: number) => void }) {
  const W = 512, H = 15;
  const rows = useMemo(() => {
    // whose bytes each half page has, load after load
    const now = new Int16Array(W).fill(-1);
    return plan.loads.map((l, i) => {
      for (const f of l.files) if (f.at != null && f.end != null) now.fill(i, f.at >> 7, ((f.end - 1) >> 7) + 1);
      const runs: { a: number; e: number; of: number }[] = [];
      for (let k = 0; k < W; k++) { const r = runs[runs.length - 1]; if (now[k] < 0) continue; if (r && r.e === k && r.of === now[k]) r.e++; else runs.push({ a: k, e: k + 1, of: now[k] }); }
      return runs;
    });
  }, [plan]);
  const page = (n: number) => (spindlePageProblem(n, true) ? null : n);
  return (
    <div className="spdl-mem">
      <svg viewBox={`-20 0 ${W + 22} ${16 + rows.length * H}`} role="img" aria-label="The C64's memory after each load">
        {Array.from({ length: 16 }, (_, k) => <g key={k}><line className={cx('spdl-mem-line', k % 4 === 0 && 'bank')} x1={k * 32} x2={k * 32} y1={13} y2={16 + rows.length * H} /><text x={k * 32 + 2} y={10}>{k.toString(16).toUpperCase()}000</text></g>)}
        <rect className="spdl-mem-io" x={0xd0 * 2} y={14} width={32} height={rows.length * H}><title>$D000–$DFFF: the I/O area. A load goes into the RAM under it.</title></rect>
        {rows.map((runs, i) => (
          <g key={i} className={cx('spdl-mem-row', lit === i && 'on')} onMouseEnter={() => onHot(i)} onMouseLeave={() => onHot(null)} onClick={() => onPick(i)}>
            <rect className="back" x={-20} y={14 + i * H} width={W + 20} height={H} />
            <text className="n" x={-5} y={25 + i * H} textAnchor="end">{i + 1}</text>
            {runs.map(r => <rect key={r.a} className={cx(r.of === i ? 'new' : 'was')} x={r.a} y={15.5 + i * H} width={Math.max(1.5, r.e - r.a)} height={H - 3} fill={loadColor(r.of)}><title>{`${r.of + 1}. ${plan.loads[r.of]?.name}, about $${h4(r.a << 7)}–$${h4((r.e << 7) - 1)}${r.of === i ? '' : ': there since that load'}`}</title></rect>)}
          </g>
        ))}
        {[[page(p.resident), 'the loader'], [page(p.buffer), 'its buffer']].map(([n, what]) => n != null && <rect key={what} className="spdl-mem-own" x={Number(n) * 2} y={14} width={2} height={rows.length * H}><title>{`$${h4(Number(n) << 8)}–$${h4((Number(n) << 8) + 255)}: ${what}`}</title></rect>)}
      </svg>
    </div>
  );
}
