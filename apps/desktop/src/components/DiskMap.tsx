/* The disk map under the timeline of loads (spec 10.7, Map at the timeline's lower left): drive 8's disk as a grid, its
 * tracks across and their sectors down. File: each sector in the colour of the file it is in (the BAM and the
 * directory grey), bright where the drive read it and faint where it did not; Order: the sectors read coloured by when
 * they were first read, from the first (violet) to the last (yellow). A sector read more than once has a dot in its
 * corner. The pointer says what a sector is and when it was read; a click shows its read on the timeline (another
 * click, its next one), and the sector read where the timeline's pointer is is outlined. With more disks than one, a
 * button for each. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { sectorsOnTrack, type MediaDisk, type MediaSector, type MediaTimeline, type SectorOwner } from '@mimir/core';
import { cx } from '../lib/util';
import { ownerColour, secondsText } from './LoadTimeline';

/** the label column (as the timeline's), a row of sectors, a sector's height, the track numbers under the grid */
const LEFT = 42, ROW = 6, CELL_H = 5, AXIS_H = 12, SECTORS = 21;
const EMPTY = 'rgba(255, 255, 255, 0.07)';
/** the colours of Order, from the first read to the last: violet, blue, teal, green, yellow */
const RAMP: [number, number, number][] = [[128, 72, 196], [59, 120, 200], [33, 165, 150], [120, 205, 90], [253, 231, 37]];
function ramp(f: number): string {
  const x = Math.max(0, Math.min(1, f)) * (RAMP.length - 1), k = Math.min(RAMP.length - 2, Math.floor(x)), u = x - k;
  const c = RAMP[k].map((v, i) => Math.round(v + (RAMP[k + 1][i] - v) * u));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

/** whose a sector is, in words: "FAST", block 2 of 4; the directory */
function ownerText(o: SectorOwner | null): string {
  if (!o) return 'in no file';
  if (o.kind === 'bam') return 'the BAM';
  if (o.kind === 'directory') return `the directory, block ${o.block} of ${o.blocks}`;
  if (o.kind === 'chain') return `a chain from ${o.name} no file lists, block ${o.block} of ${o.blocks}`;
  return `"${o.name}", block ${o.block} of ${o.blocks}`;
}
const nth = (n: number): string => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : n % 10 === 1 ? 'st' : n % 10 === 2 ? 'nd' : n % 10 === 3 ? 'rd' : 'th'}`;
const diskName = (d: MediaDisk, i: number): string => d.name ?? `disk ${i + 1}`;

export function DiskMap({ t, w, dpr, at, focus, onPick }: {
  t: MediaTimeline; w: number; dpr: number;
  /** the sector read where the timeline's pointer is (outlined) */
  at: MediaSector | null;
  /** the read shown on the timeline */
  focus: MediaSector | null;
  onPick: (s: MediaSector) => void;
}) {
  const [pick, setPick] = useState<number | null>(null);
  const [order, setOrder] = useState(false);
  const [hover, setHover] = useState<{ track: number; sector: number; x: number } | null>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const di = pick != null && pick < t.disks.length ? pick : t.diskNow >= 0 ? t.diskNow : t.disks.length - 1;
  const disk: MediaDisk | null = t.disks[di] ?? null;
  const many = t.disks.length > 1;
  const ofDisk = (s: MediaSector) => !many || !disk || s.disk === disk.name;
  // this disk's sectors read, each with its reads, and their places in the order they were first read
  const n = t.sectors.length;
  const reads = useMemo(() => {
    const by = new Map<number, MediaSector[]>(), first: number[] = [];
    let top = 0;
    for (const s of t.sectors) {
      if (many && disk && s.disk !== disk.name) continue;
      const k = s.track * 256 + s.sector;
      let a = by.get(k);
      if (!a) { a = []; by.set(k, a); first.push(k); }
      a.push(s);
      top = Math.max(top, s.track);
    }
    return { by, rank: new Map(first.map((k, i) => [k, i])), count: first.length, top };
    // (the log's arrays grow in place: their length tells)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t.sectors, n, many, disk?.name]);
  const tracks = Math.min(42, Math.max(disk?.tracks ?? 35, reads.top));
  let all = 0;
  for (let tr = 1; tr <= tracks; tr++) all += sectorsOnTrack(tr);
  const cw = Math.max(4, Math.floor((w - LEFT - 6) / tracks)), height = SECTORS * ROW + AXIS_H;
  const cellAt = (x: number, y: number) => {
    const tr = Math.floor((x - LEFT) / cw) + 1, s = Math.floor(y / ROW);
    return x >= LEFT && tr >= 1 && tr <= tracks && s >= 0 && s < sectorsOnTrack(tr) && y < SECTORS * ROW ? { track: tr, sector: s } : null;
  };

  useEffect(() => {
    const c = cv.current;
    if (!c || !w) return;
    c.width = Math.round(w * dpr); c.height = Math.round(height * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, height);
    g.font = '9px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillText('Sector', 3, CELL_H / 2);
    for (const s of [0, 5, 10, 15, 20]) { const label = String(s); g.fillText(label, LEFT - 4 - g.measureText(label).width, s * ROW + CELL_H / 2); }
    // (the directory's track)
    g.fillStyle = 'rgba(255, 255, 255, 0.05)'; g.fillRect(LEFT + 17 * cw - 1, 0, cw + 1, SECTORS * ROW);
    for (let tr = 1; tr <= tracks; tr++) {
      for (let s = 0; s < sectorsOnTrack(tr); s++) {
        const k = tr * 256 + s, r = reads.by.get(k), x = LEFT + (tr - 1) * cw, y = s * ROW;
        let colour = EMPTY;
        if (order) { if (r) colour = ramp(reads.count > 1 ? reads.rank.get(k)! / (reads.count - 1) : 1); }
        else {
          const o = disk?.owners.get(k) ?? r?.[0].owner ?? null;
          if (r || o) colour = ownerColour(o);
          if (!r && o) g.globalAlpha = 0.28;
        }
        g.fillStyle = colour; g.fillRect(x, y, cw - 1, CELL_H);
        g.globalAlpha = 1;
        if (r && r.length > 1) { g.fillStyle = '#ffffff'; g.fillRect(x + cw - 3, y, 2, 2); }
      }
    }
    // outlined: the read shown on the timeline, the sector at the timeline's pointer, the one at the map's
    const outline = (tr: number, s: number, colour: string) => { g.strokeStyle = colour; g.lineWidth = 1; g.strokeRect(LEFT + (tr - 1) * cw - 0.5, s * ROW - 0.5, cw, CELL_H + 1); };
    if (focus && ofDisk(focus)) outline(focus.track, focus.sector, '#ffd666');
    if (at && ofDisk(at)) outline(at.track, at.sector, '#ffffff');
    if (hover) outline(hover.track, hover.sector, '#ffffff');
    g.textBaseline = 'top';
    g.fillStyle = 'rgba(255, 255, 255, 0.55)';
    g.fillText('Track', 3, SECTORS * ROW + 2);
    for (const tr of [1, 5, 10, 15, 18, 20, 25, 30, 35, 40]) {
      if (tr > tracks) continue;
      const label = String(tr);
      g.fillText(label, LEFT + (tr - 1) * cw + (cw - 1) / 2 - g.measureText(label).width / 2, SECTORS * ROW + 2);
    }
  }); // (drawn after each render: the log grows as the run goes on)

  // the words of the sector the pointer is at, kept inside the map
  const tagRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = tagRef.current;
    if (!el || !hover) return;
    const tw = el.offsetWidth, left = hover.x > w / 2 ? hover.x - 8 - tw : hover.x + 8;
    el.style.left = `${Math.max(2, Math.min(w - tw - 2, left))}px`;
  });
  const hk = hover ? hover.track * 256 + hover.sector : -1, hr = hover ? reads.by.get(hk) ?? null : null;
  const tag = hover ? [
    `Track ${hover.track}, sector ${hover.sector}`,
    ownerText(disk?.owners.get(hk) ?? hr?.[0].owner ?? null),
    hr ? `read ${nth(reads.rank.get(hk)! + 1)} of ${reads.count}, at ${secondsText(hr[0].at)}${hr.length > 1 ? `, and ${hr.length - 1} more time${hr.length === 2 ? '' : 's'} (the last at ${secondsText(hr[hr.length - 1].at)})` : ''}` : 'not read',
  ] : null;
  const name = disk ? diskName(disk, di) : 'no disk';
  return (
    <div className="c64s-dmap" role="group" aria-label={`Disk map of ${name}: ${reads.count} of ${all} sectors read`}>
      <div className="dmap-head">
        {many ? t.disks.map((d, i) => (
          <button key={i} className={cx('dmap-btn', i === di && 'on')} aria-pressed={i === di} onClick={() => setPick(i)}>{diskName(d, i)}</button>
        )) : <span className="dmap-name">{name}</span>}
        <span className="dmap-sum">{reads.count} of {all} sectors read</span>
        <span className="grow" />
        <button className={cx('dmap-btn', !order && 'on')} aria-pressed={!order} onClick={() => setOrder(false)} title="Each sector in the colour of the file it is in, bright where the drive read it">File</button>
        <button className={cx('dmap-btn', order && 'on')} aria-pressed={order} onClick={() => setOrder(true)} title="The sectors read coloured by when they were first read: from the first (violet) to the last (yellow)">Order</button>
      </div>
      <canvas ref={cv} aria-hidden="true" className={cx(hr && 'on-read')} style={{ width: w || '100%', height }}
        onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, c = cellAt(x, e.clientY - r.top); setHover(c ? { ...c, x } : null); }}
        onPointerLeave={() => setHover(null)}
        onClick={() => {
          if (!hr) return;
          // (the first read, or the one after the read shown)
          const i = focus ? hr.indexOf(focus) : -1;
          onPick(hr[(i + 1) % hr.length]);
        }} />
      {tag && <div ref={tagRef} className="c64s-loads-tag" role="group" aria-label={tag.join(' · ')}>
        {tag.map((p, i) => <div key={i}>{p}</div>)}
      </div>}
    </div>
  );
}
