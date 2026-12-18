/* The timeline of loads under the whole C64's screen (spec 10.7): what its disk drive and its datasette did since the
 * run started (core's MediaLog, AsmC64.media), on a time axis in the C64's seconds. Lanes, as there is something for
 * them: the KERNAL's LOAD, SAVE, VERIFY and OPEN calls (each from its call to its return, named); drive 8 (its motor
 * and LED, the track its head is on, the sectors whose data block its CPU read, coloured by the file they are of, the
 * bytes read and written, its talk on the serial bus); the datasette (its motor, the pulses the C64 heard, the
 * stretches of tape by the file of the tape they are in, where the tape stands); the memory the run wrote with the
 * bytes they brought (core's LoadFlow: a fast loader's too), by the file; what the drive's CPU ran (its own code in
 * RAM, the DOS ROM's disk controller, serial bus, the rest of the DOS, its idle loop), a click on its own code showing
 * that code (DriveCodeModal); and a film strip of the screen, a picture a second (MediaShots), the pointer showing the
 * screen as it was then bigger over the timeline. Each lane but the KERNAL's shows or not on its own (`lanes`, from the
 * screen's Views menu), and so does the disk map under it (DiskMap): a click on a sector there shows its read here.
 * Disks and tapes put in or taken out are lines across. The whole run shows; the wheel zooms at the pointer (the right edge goes on with the run while it
 * is there), a drag moves it, a double click shows the whole run again. The pointer says what happened at its time;
 * a click on a LOAD or on memory a load wrote shows that address; a right-click offers stops on the loads there
 * (onMenu). With the run's past kept (`t.back`, AsmC64.keepPast) a click anywhere else sets the whole C64 back to that
 * time (onGo; a drag over the whole run moves it along with the pointer): the line of where it stands goes there, what
 * was recorded after it stays, dimmed, and a click in it goes forward again. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DRIVE_CPU_PARTS, DRIVE_CPU_WORDS, h4, MEDIA_SLICE, mediaSeconds, type DriveCodeSnap, type DriveCpuPart, type MediaCall, type MediaShot, type MediaMem, type MediaSector, type MediaTapeSpan, type MediaTimeline, type SectorOwner } from '@mimir/core';
import { DiskMap } from './DiskMap';
import { DriveCodeModal, pagesText } from './DriveCodeModal';
import { C64, hexRgb } from '../lib/palette';
import { cx } from '../lib/util';
import type { TimelineLanes } from '../store/scripts';

/** the C64's cycles in a second (PAL) */
const SECOND = 985_248;
/** the label column at the left, and the lanes' heights (CSS pixels) */
const LEFT = 42, CALLS_H = 13, DISK_H = 34, CPU_H = 12, TAPE_H = 22, MEM_H = 13, SHOTS_H = 26, AXIS_H = 13;
/** the lanes shown when none are asked for: all of them, the disk map not */
export const ALL_LANES: TimelineLanes = { disk: true, tape: true, mem: true, shots: true, map: false };
/** the narrowest time across: four frames */
const MIN_SPAN = 4 * MEDIA_SLICE;

/** the colours the lanes are drawn in */
const COL = {
  motor: 'rgba(110, 150, 255, 0.20)', led: '#ff5a5a', head: '#e9d48a', read: '#62d394', write: '#ff6b6b', bus: '#4fd2e0',
  tapeMotor: 'rgba(255, 170, 80, 0.18)', edges: '#ffb050', pos: '#ffe2b0', load: '#e6b450', save: '#e57aa0', open: '#7fb2ff',
  cpu: { own: '#ffa64d', disk: '#62d394', bus: '#4fd2e0', dos: '#a08cff', idle: 'rgba(255, 255, 255, 0.10)' } as Record<DriveCpuPart, string>,
  change: 'rgba(255, 255, 255, 0.75)', axis: 'rgba(255, 255, 255, 0.45)', text: 'rgba(255, 255, 255, 0.82)', faint: 'rgba(255, 255, 255, 0.07)',
};

/** a file's colour, the same each time for the same name (the directory's and the BAM's grey) */
const fileColour = (s: MediaSector): string => ownerColour(s.owner);
/** the colour of the file a sector is in (core's sectorOwners), the same each time for the same name */
export function ownerColour(o: SectorOwner | null): string {
  if (!o) return 'rgba(220, 220, 230, 0.55)';
  if (o.kind === 'bam' || o.kind === 'directory') return '#8d93a8';
  let h = 0;
  for (const ch of o.kind + o.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 62% 62%)`;
}
function tapeColour(s: MediaTapeSpan): string {
  if (!s.file) return s.unknown ? 'rgba(200, 200, 210, 0.45)' : 'rgba(255, 255, 255, 0.12)';
  return tapeFileColour(s.file);
}
function tapeFileColour(file: string): string {
  let h = 7;
  for (const ch of file) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360} 62% 62%)`;
}
/** memory a load wrote: the colour of the file it came from, on the disk or the tape */
function memColour(s: MediaMem): string {
  if (!s.file) return 'rgba(220, 220, 230, 0.55)';
  return s.source === 'tape' ? tapeFileColour(s.file) : fileColour({ owner: { kind: 'file', name: s.file, block: 1, blocks: 1 } } as MediaSector);
}

/** memory a load wrote in words: $2000–$2BB7 (3000 bytes) from "BIG" off the drive */
export const memText = (s: MediaMem): string =>
  `$${h4(s.from)}–$${h4((s.upto - 1) & 0xffff)} (${s.upto - s.from} bytes${s.writes > s.upto - s.from ? `, ${s.writes} writes` : ''})${s.file ? ` from "${s.file}"` : ''} ${s.source === 'tape' ? 'off the tape' : 'off the drive'}`;

/** seconds in words: 12.48 s, 1:05.2 */
export const secondsText = (cycles: number, digits = 2): string => {
  const s = mediaSeconds(cycles);
  if (s < 60) return `${s.toFixed(digits)} s`;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`;
};

/** a KERNAL call in words: LOAD"BIG",8,1 → $2000–$2BB8 */
export const callText = (c: MediaCall, now: number): string => {
  const name = `"${c.name}"`, head = c.kind === 'open' ? `OPEN ${c.file ?? 0},${c.device},${c.secondary},${name}` : `${c.kind.toUpperCase()} ${name},${c.device},${c.secondary}`;
  const where = c.start != null && c.end != null ? ` $${h4(c.start)}–$${h4((c.end - 1) & 0xffff)}` : c.start != null ? ` from $${h4(c.start)}` : '';
  const how = c.to == null ? ` (${c.kind === 'open' ? 'open' : 'going on'}, ${secondsText(now - c.at, 1)} so far)`
    : c.gone ? ` (never returned: the program's own code took over after ${secondsText(c.to - c.at, 1)})`
      : c.error != null ? ` (error ${c.error} after ${secondsText(c.to - c.at, 1)})` : ` (${secondsText(c.to - c.at, 1)})`;
  return `${head}${where}${how}`;
};

/** a sector read in words: "BIG" block 3 of 12 (track 17, sector 4) */
export const sectorText = (s: MediaSector): string => {
  const o = s.owner, ts = `track ${s.track}, sector ${s.sector}`;
  if (!o) return `track ${s.track} sector ${s.sector}, of no file the directory lists`;
  if (o.kind === 'bam') return `the BAM (${ts})`;
  if (o.kind === 'directory') return `the directory, block ${o.block} of ${o.blocks} (${ts})`;
  if (o.kind === 'chain') return `a chain no file lists from ${o.name}, block ${o.block} of ${o.blocks} (${ts})`;
  return `"${o.name}" block ${o.block} of ${o.blocks} (${ts})`;
};

/** two sectors of the same file (or both of the directory, or of no file) */
const sameOwner = (a: MediaSector, b: MediaSector): boolean => (a.owner?.kind ?? '') === (b.owner?.kind ?? '') && (a.owner?.name ?? '') === (b.owner?.name ?? '') && a.disk === b.disk;

/** the first record that ends at or after `t` (records in the order of their start, none inside another) */
function firstFrom<T extends { at: number; to: number }>(a: readonly T[], t: number): number {
  let lo = 0, hi = a.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a[mid].to < t) lo = mid + 1; else hi = mid; }
  return lo;
}

/** the timeline's size in CSS pixels, and the display's pixels to one */
function useWidth(el: HTMLElement | null): { w: number; dpr: number } {
  const [s, setS] = useState({ w: 0, dpr: window.devicePixelRatio || 1 });
  useEffect(() => {
    if (!el) return;
    const fit = () => setS(o => { const w = el.clientWidth, dpr = window.devicePixelRatio || 1; return o.w === w && o.dpr === dpr ? o : { w, dpr }; });
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return s;
}

/** as the run goes on, the timeline's canvas is drawn again after this long at the earliest (ms) */
const TIMELINE_DRAW_MS = 100;

/** the time shown across: zoomed (`span` cycles wide, its right edge at `end`, or going on with the run: null), or
 *  the whole run (null) */
type Zoom = { span: number; end: number | null } | null;

/** what is at a time of the timeline, for its stops (core's loadStopChoices): the KERNAL's LOAD or VERIFY then, the
 *  sector the drive read then, the stretch of tape heard then */
export interface LoadPlace { call?: MediaCall; sector?: MediaSector; tape?: MediaTapeSpan; /** the time itself, in the C64's cycles since the run started (within what is recorded) */ time?: number }

/** each picture of the screen as a canvas of its size, a pixel a C64 pixel (pictures the same share theirs) */
const shotCanvases = new WeakMap<Uint8Array, HTMLCanvasElement>();
const PALETTE = C64.map(hexRgb);
function shotCanvas(s: MediaShot): HTMLCanvasElement {
  let cv = shotCanvases.get(s.nibbles);
  if (cv) return cv;
  cv = document.createElement('canvas');
  cv.width = s.width; cv.height = s.height;
  const g = cv.getContext('2d');
  if (g) {
    const img = g.createImageData(s.width, s.height), px = img.data;
    for (let i = 0, n = s.width * s.height; i < n; i++) {
      const [r, gr, b] = PALETTE[(s.nibbles[i >> 1] >> ((i & 1) << 2)) & 15], o = i * 4;
      px[o] = r; px[o + 1] = gr; px[o + 2] = b; px[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }
  shotCanvases.set(s.nibbles, cv);
  return cv;
}

/** the picture of the screen at `at`: the last one taken then or before it (before the first, the first) */
export function shotAt(shots: readonly MediaShot[], at: number): MediaShot | null {
  let lo = 0, hi = shots.length - 1, k = 0;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (shots[mid].at <= at) { k = mid; lo = mid + 1; } else hi = mid - 1; }
  return shots[k] ?? null;
}

/** the screen as it was, over the timeline under the pointer: the picture as big as half the C64's */
function ShotPicture({ shot }: { shot: MediaShot }) {
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => { cv.current?.getContext('2d')?.drawImage(shotCanvas(shot), 0, 0); }, [shot]);
  return <canvas ref={cv} className="c64s-shot" width={shot.width} height={shot.height} role="img" aria-label={`The screen at ${secondsText(shot.at, 2)}`} />;
}

export function LoadTimeline({ t, lanes: show = ALL_LANES, onAddr = null, onMenu = null, onGo = null }: {
  t: MediaTimeline;
  /** the lanes shown (the KERNAL's always), and the disk map under the timeline */
  lanes?: TimelineLanes;
  onAddr?: ((a: number) => void) | null;
  /** a right-click: at the screen's `x`, `y`, what is there (nothing found: an empty place) */
  onMenu?: ((x: number, y: number, at: LoadPlace) => void) | null;
  /** the whole C64 set back (or forward again) to a time, in its cycles since the run started (a click where there is
   *  nothing else to click, with the run's past kept: `t.back`) */
  onGo?: ((cycles: number) => void) | null;
}) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const { w, dpr } = useWidth(box);
  const cv = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState<Zoom>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** the drive's own code shown (a click on the Drive CPU lane) */
  const [codeOpen, setCodeOpen] = useState<DriveCodeSnap | null>(null);
  /** the disk map under the timeline, and the read of a sector picked in it, shown here */
  const mapOn = show.map && t.drive;
  const [focus, setFocus] = useState<MediaSector | null>(null);
  useEffect(() => { if (!mapOn) setFocus(null); }, [mapOn]);
  // the drive's and the tape's lanes (what is in a lane not shown is not said under the pointer either)
  const driveOn = t.drive && show.disk, tapeOn = t.tape && show.tape;
  const drag = useRef<{ x: number; end: number; moved: boolean } | null>(null);
  // where the machine stands (set back in time: before the end of what is recorded), and whether it can be set back
  const nowAt = t.at ?? t.now, canGo = !!onGo && t.back != null;
  /** a click that goes to a time waits for the double click's time while the timeline is zoomed (a double click
   *  shows the whole run again, and is no going back); a drag over the whole run goes there once an animation frame */
  const goTimer = useRef<number | null>(null), goFrame = useRef<{ id: number; to: number } | null>(null);
  useEffect(() => () => { if (goTimer.current != null) window.clearTimeout(goTimer.current); if (goFrame.current) cancelAnimationFrame(goFrame.current.id); }, []);
  const goRef = useRef(onGo); goRef.current = onGo;
  const goTo = (cycles: number) => goRef.current?.(Math.max(t.back ?? 0, Math.min(t.now, Math.round(cycles))));
  const goSoon = (cycles: number) => {
    if (goFrame.current) { goFrame.current.to = cycles; return; }
    const f = { id: 0, to: cycles };
    f.id = requestAnimationFrame(() => { goFrame.current = null; goTo(f.to); });
    goFrame.current = f;
  };
  const hasCalls = t.calls.length > 0, hasMems = show.mem && t.mems.length > 0, hasShots = show.shots && t.shots.length > 0;
  /** the pointer's height in the timeline (which lane a click is in) */
  const pointerY = useRef(0);
  const lanes = useMemo(() => {
    const out: { kind: 'calls' | 'disk' | 'cpu' | 'tape' | 'mem' | 'shots'; y: number; h: number }[] = [];
    let y = 0;
    if (hasCalls) { out.push({ kind: 'calls', y, h: CALLS_H }); y += CALLS_H; }
    if (driveOn) { out.push({ kind: 'disk', y, h: DISK_H }); y += DISK_H; out.push({ kind: 'cpu', y, h: CPU_H }); y += CPU_H; }
    if (tapeOn) { out.push({ kind: 'tape', y, h: TAPE_H }); y += TAPE_H; }
    if (hasMems) { out.push({ kind: 'mem', y, h: MEM_H }); y += MEM_H; }
    if (hasShots) { out.push({ kind: 'shots', y, h: SHOTS_H }); y += SHOTS_H; }
    return out;
  }, [hasCalls, driveOn, tapeOn, hasMems, hasShots]);
  const height = lanes.reduce((a, l) => a + l.h, 0) + AXIS_H;
  const plotW = Math.max(1, w - LEFT);

  // the time across: the whole run (at least 5 seconds), or the zoom
  const full = Math.max(t.now, 5 * SECOND);
  const span = zoom ? Math.max(MIN_SPAN, Math.min(full, zoom.span)) : full;
  let end = zoom?.end ?? Math.max(t.now, span), from = end - span;
  if (from < 0) { from = 0; end = span; }
  const xOf = (c: number) => LEFT + ((c - from) / span) * plotW;
  const tOf = (x: number) => from + ((x - LEFT) / plotW) * span;

  const draw = () => {
    const c = cv.current;
    if (!c || !w) return;
    c.width = Math.round(w * dpr); c.height = Math.round(height * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, height);
    g.font = '9.5px system-ui, sans-serif';
    g.textBaseline = 'middle';
    const n = t.n;
    // the slices each column of pixels has
    const colSlices = (x: number): [number, number] => {
      const a = Math.floor(tOf(x) / t.slice), b = Math.max(a + 1, Math.floor(tOf(x + 1) / t.slice));
      return [Math.max(0, a), Math.min(n, b)];
    };
    // (the most there is in one column, to scale the bars: the counts per slice)
    let maxRead = 1, maxBus = 1, maxEdges = 1;
    for (let x = LEFT; x < w; x++) {
      const [a, b] = colSlices(x);
      let r = 0, bu = 0, e = 0;
      for (let i = a; i < b; i++) { r += t.dRead[i] + t.dWrite[i]; bu += t.dBus[i]; e += t.tEdges[i]; }
      const k = Math.max(1, b - a);
      maxRead = Math.max(maxRead, r / k); maxBus = Math.max(maxBus, bu / k); maxEdges = Math.max(maxEdges, e / k);
    }
    let maxHalf = 72;
    for (let i = 0; i < n; i++) if (t.dHi[i] > maxHalf) maxHalf = 84;
    for (const l of lanes) {
      g.fillStyle = COL.faint; g.fillRect(LEFT, l.y + l.h - 1, plotW, 1);
      g.fillStyle = COL.text;
      g.fillText(l.kind === 'calls' ? 'KERNAL' : l.kind === 'disk' ? 'Disk 8' : l.kind === 'cpu' ? 'CPU' : l.kind === 'tape' ? 'Tape' : l.kind === 'mem' ? 'Memory' : 'Screen', 3, l.y + l.h / 2);
    }
    for (const l of lanes) {
      if (l.kind === 'disk') {
        const headTop = l.y + 2, headH = l.h - 15, stripY = l.y + l.h - 12, barY = l.y + l.h - 2;
        for (let x = LEFT; x < w; x++) {
          const [a, b] = colSlices(x);
          if (a >= b) continue;
          let st = 0, lo = 0, hi = 0, r = 0, wr = 0, bu = 0;
          for (let i = a; i < b; i++) {
            st |= t.dState[i];
            if (t.dLo[i] && (!lo || t.dLo[i] < lo)) lo = t.dLo[i];
            if (t.dHi[i] > hi) hi = t.dHi[i];
            r += t.dRead[i]; wr += t.dWrite[i]; bu += t.dBus[i];
          }
          const k = b - a;
          if (st & 1) { g.fillStyle = COL.motor; g.fillRect(x, l.y, 1, l.h - 1); }
          if (st & 2) { g.fillStyle = COL.led; g.fillRect(x, l.y, 1, 2); }
          if (lo) {
            const y0 = headTop + ((lo - 2) / (maxHalf - 2)) * headH, y1 = headTop + ((hi - 2) / (maxHalf - 2)) * headH;
            g.fillStyle = COL.head; g.fillRect(x, y0, 1, Math.max(1, y1 - y0 + 1));
          }
          // the bytes read (green) and written (red), up from the bottom; the bus's talk, a line under them
          const rh = Math.sqrt((r + wr) / k / maxRead) * 5;
          if (rh > 0.2) { g.fillStyle = wr > r ? COL.write : COL.read; g.fillRect(x, barY - rh, 1, rh); }
          if (bu) { g.globalAlpha = Math.min(1, 0.25 + Math.sqrt(bu / k / maxBus)); g.fillStyle = COL.bus; g.fillRect(x, barY, 1, 1.5); g.globalAlpha = 1; }
        }
        // the sectors read, in their file's colour over the bars: a file's read one after the other one bar, each
        // sector's start a dark tick in it where there is room
        const pxPer = plotW / span;
        for (let i = firstFrom(t.sectors, from); i < t.sectors.length && t.sectors[i].at <= end;) {
          const s = t.sectors[i], colour = fileColour(s);
          let j = i + 1;
          while (j < t.sectors.length && fileColour(t.sectors[j]) === colour && sameOwner(t.sectors[j], s) && t.sectors[j].at - t.sectors[j - 1].to < SECOND / 2) j++;
          const x0 = xOf(s.at), x1 = Math.max(x0 + 2, xOf(t.sectors[j - 1].to));
          g.fillStyle = colour; g.fillRect(x0, stripY, x1 - x0, 4);
          if ((t.sectors[j - 1].to - s.at) * pxPer > 3 * (j - i)) {
            g.fillStyle = 'rgba(0, 0, 0, 0.6)';
            for (let k = i + 1; k < j; k++) g.fillRect(Math.round(xOf(t.sectors[k].at)), stripY, 1, 4);
          }
          i = j;
        }
      } else if (l.kind === 'tape') {
        const top = l.y + 2, h = l.h - 9, stripY = l.y + l.h - 6;
        for (let x = LEFT; x < w; x++) {
          const [a, b] = colSlices(x);
          if (a >= b) continue;
          let st = 0, e = 0, pos = -1, len = 0;
          for (let i = a; i < b; i++) { st |= t.tState[i]; e += t.tEdges[i]; if (t.tState[i] & 2) { pos = t.tPos[i]; len = t.tLen[i]; } }
          if (st & 1) { g.fillStyle = COL.tapeMotor; g.fillRect(x, l.y, 1, l.h - 1); }
          const eh = Math.sqrt(e / (b - a) / maxEdges) * h;
          if (eh > 0.2) { g.fillStyle = COL.edges; g.fillRect(x, top + h - eh, 1, eh); }
          // (where the tape stands: from the top at its start down to the bottom at its end)
          if (pos >= 0 && len) { g.fillStyle = COL.pos; g.fillRect(x, top + Math.min(1, pos / len) * (h - 1), 1, 1); }
        }
        for (let i = firstFrom(t.tapeSpans, from); i < t.tapeSpans.length && t.tapeSpans[i].at <= end; i++) {
          const s = t.tapeSpans[i], x0 = xOf(s.at), x1 = xOf(s.to + t.slice);
          g.fillStyle = tapeColour(s); g.fillRect(x0, stripY, Math.max(2, x1 - x0), 4);
        }
      } else if (l.kind === 'cpu') {
        // what the drive's CPU ran: each part's share of the column, from the bottom (its own code first)
        const parts = DRIVE_CPU_PARTS.length, sum = new Array<number>(parts);
        for (let x = LEFT; x < w; x++) {
          const [a, b] = colSlices(x);
          if (a >= b) continue;
          sum.fill(0);
          let all = 0;
          for (let i = a; i < b; i++) for (let k = 0; k < parts; k++) { const v = t.dCpu[i * parts + k]; sum[k] += v; all += v; }
          if (!all) continue;
          let y = l.y + l.h - 1;
          for (let k = 0; k < parts; k++) {
            if (!sum[k]) continue;
            const hgt = ((l.h - 2) * sum[k]) / all;
            g.fillStyle = COL.cpu[DRIVE_CPU_PARTS[k]]; g.fillRect(x, y - hgt, 1, hgt);
            y -= hgt;
          }
        }
      } else if (l.kind === 'shots') {
        // the pictures of the screen at their times, as many as have room: the one at the left edge first (the screen
        // as it was there), then each one where it was taken once there is room after the one before
        const th = l.h - 4, tw = Math.round((th * 384) / 272), first = shotAt(t.shots, from);
        g.save(); g.beginPath(); g.rect(LEFT, l.y, plotW, l.h); g.clip();
        g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
        let free = -Infinity;
        for (let k = first ? t.shots.indexOf(first) : 0; k < t.shots.length && t.shots[k].at <= end; k++) {
          const s = t.shots[k], x = Math.max(LEFT, Math.round(xOf(s.at)));
          if (x < free) continue;
          g.drawImage(shotCanvas(s), x, l.y + 2, tw, th);
          g.fillStyle = COL.faint; g.fillRect(x, l.y + 2, 1, th);
          free = x + tw + 2;
        }
        g.restore();
      } else if (l.kind === 'mem') {
        // the memory written with a load's bytes, from its first write to its last, in the file's colour, named by
        // its addresses where there is room
        for (const s of t.mems) {
          if (s.to < from || s.at > end) continue;
          const x0 = Math.max(LEFT, xOf(s.at)), x1 = Math.min(w, Math.max(xOf(s.to), xOf(s.at) + 2));
          g.fillStyle = memColour(s);
          g.fillRect(x0, l.y + 2, x1 - x0, l.h - 4);
          // (the whole range where it fits, else where it starts)
          const whole = `$${h4(s.from)}–$${h4((s.upto - 1) & 0xffff)}`, short = `$${h4(s.from)}`;
          const label = g.measureText(whole).width + 6 <= x1 - x0 ? whole : g.measureText(short).width + 6 <= x1 - x0 ? short : null;
          if (label) { g.fillStyle = '#16141c'; g.fillText(label, x0 + 3, l.y + l.h / 2 + 0.5); }
        }
      } else {
        for (const c of t.calls) {
          const to = c.to ?? t.now;
          if (to < from || c.at > end) continue;
          const x0 = Math.max(LEFT, xOf(c.at)), x1 = Math.min(w, Math.max(xOf(to), xOf(c.at) + 2));
          g.fillStyle = c.kind === 'save' ? COL.save : c.kind === 'open' ? COL.open : COL.load;
          g.globalAlpha = c.error != null || c.gone ? 0.55 : 0.9;
          g.fillRect(x0, l.y + 2, x1 - x0, l.h - 4);
          g.globalAlpha = 1;
          const label = c.kind === 'open' ? `OPEN "${c.name}"` : `${c.kind.toUpperCase()} "${c.name}"`;
          if (x1 - x0 > 30) {
            g.save(); g.beginPath(); g.rect(x0, l.y, x1 - x0, l.h); g.clip();
            g.fillStyle = '#16141c'; g.fillText(label, x0 + 3, l.y + l.h / 2 + 0.5); g.restore();
          }
        }
      }
    }
    // the disks and tapes put in or taken out: a line across
    const lanesH = height - AXIS_H;
    g.fillStyle = COL.change;
    for (const ch of t.changes) {
      if (ch.at < from || ch.at > end) continue;
      const x = Math.round(xOf(ch.at));
      for (let y = 0; y < lanesH; y += 4) g.fillRect(x, y, 1, 2);
    }
    // the time axis: a tick every so many seconds, as many as have room
    const secs = span / SECOND, steps = [0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
    const step = steps.find(s => (s / secs) * plotW >= 48) ?? 3600;
    g.fillStyle = COL.axis; g.fillRect(LEFT, lanesH, plotW, 1);
    g.textBaseline = 'top';
    for (let s = Math.ceil(mediaSeconds(from) / step) * step; s * SECOND <= end; s += step) {
      const x = xOf(s * SECOND);
      g.fillStyle = COL.axis; g.fillRect(x, lanesH, 1, 3);
      const label = step < 1 ? `${s.toFixed(step < 0.1 ? 2 : 1)}s` : s >= 60 ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : `${Math.round(s)}s`;
      if (x + 22 < w) { g.fillStyle = COL.text; g.fillText(label, x + 2, lanesH + 2); }
    }
    // what cannot be gone back to (the past kept starts later), and set back in time: what is recorded after where
    // the machine stands, dimmed
    if (t.back != null && t.back > from) { g.fillStyle = 'rgba(13, 12, 18, 0.5)'; g.fillRect(LEFT, 0, Math.min(w, xOf(t.back)) - LEFT, lanesH); }
    if (t.at != null && t.at < end) { const x = Math.max(LEFT, xOf(t.at)); g.fillStyle = 'rgba(13, 12, 18, 0.55)'; g.fillRect(x, 0, Math.min(w, xOf(t.now)) - x, lanesH); }
    // now: where the run is
    if (nowAt >= from && nowAt <= end) {
      const x = Math.min(w - 1, Math.round(xOf(nowAt)));
      g.fillStyle = t.at != null ? '#ffd666' : '#ffffff'; g.fillRect(x, 0, 1, lanesH);
      if (t.at != null) { g.beginPath(); g.moveTo(x - 4, 0); g.lineTo(x + 5, 0); g.lineTo(x + 0.5, 5); g.closePath(); g.fill(); }
    }
    // the pointer's time
    if (hover != null) { g.fillStyle = 'rgba(255, 255, 255, 0.55)'; g.fillRect(Math.round(hover), 0, 1, lanesH); }
  };
  // The canvas is drawn after a render that changed what it shows. What a hand changed (the size, the zoom, the lanes,
  // the pointer, the machine set back in time) is drawn at once. The log growing as the run goes on is drawn some ten
  // times a second, not at each of the window's frames: the whole log is gone through for a drawing, which takes longer
  // the longer the run is, and that time is the running C64's (a drawing that took long waits longer for the next, so
  // the timeline takes a twelfth of the time at most). The last state is always drawn: a moment after the run stops.
  const drawRef = useRef(draw); drawRef.current = draw;
  const drawn = useRef<{ t: MediaTimeline | null; key: string; at: number; took: number; later: number | null }>({ t: null, key: '', at: 0, took: 0, later: null });
  const drawKey = `${w} ${dpr} ${height} ${zoom?.span ?? ''} ${zoom?.end ?? ''} ${hover ?? ''} ${lanes.map(l => l.kind).join()} ${t.at ?? ''} ${t.back ?? ''}`;
  useEffect(() => {
    const d = drawn.current;
    const now = () => {
      if (d.later != null) { window.clearTimeout(d.later); d.later = null; }
      const t0 = performance.now();
      drawRef.current();
      d.at = performance.now(); d.took = d.at - t0;
    };
    // (the same log and nothing else changed: the canvas has it)
    if (d.t === t && d.key === drawKey) return;
    const grew = d.key === drawKey && d.t != null && t.n >= d.t.n && t.now >= d.t.now;
    d.t = t; d.key = drawKey;
    const wait = grew ? d.at + Math.max(TIMELINE_DRAW_MS, 12 * d.took) - performance.now() : 0;
    if (wait <= 0) now();
    else if (d.later == null) d.later = window.setTimeout(() => { d.later = null; now(); }, wait);
  });
  useEffect(() => () => { const d = drawn.current; if (d.later != null) window.clearTimeout(d.later); d.later = null; d.t = null; }, []);

  // the wheel zooms at the pointer (not the panel's scroll)
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = e => {
    if (!box || !e.deltaY) return;
    e.preventDefault();
    const r = box.getBoundingClientRect(), x = e.clientX - r.left;
    if (x < LEFT) return;
    const at = tOf(x), next = Math.max(MIN_SPAN, span * (e.deltaY > 0 ? 1.25 : 0.8));
    if (next >= full) { setZoom(null); return; }
    const f = Math.max(0, at - ((x - LEFT) / plotW) * next), e2 = f + next;
    setZoom({ span: next, end: e2 >= t.now - next * 0.01 ? null : e2 });
  };
  useEffect(() => {
    if (!box) return;
    const f = (e: WheelEvent) => wheel.current(e);
    box.addEventListener('wheel', f, { passive: false });
    return () => box.removeEventListener('wheel', f);
  }, [box]);

  // the words of what the pointer is at, kept inside the timeline: beside the pointer, on the side with more room
  const tagRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = tagRef.current;
    if (!el || hover == null) return;
    const tw = el.offsetWidth, left = hover > w / 2 ? hover - 8 - tw : hover + 8;
    el.style.left = `${Math.max(2, Math.min(w - tw - 2, left))}px`;
  });
  const at = hover != null ? tOf(hover) : null;
  const tag = at != null ? hoverParts(t, at, span / plotW, show) : null;
  const shot = at != null && tag && show.shots ? shotAt(t.shots, at) : null;
  const callAt = at != null ? t.calls.find(c => c.kind !== 'open' && c.start != null && c.at <= at && (c.to ?? t.now) >= at) ?? null : null;
  // (the memory lane: memory a load wrote then, the nearest within a few pixels)
  const memLane = lanes.find(l => l.kind === 'mem');
  const memAt = (y: number) => {
    if (at == null || !memLane || y < memLane.y || y >= memLane.y + memLane.h) return null;
    const near = (3 * span) / plotW;
    return t.mems.find(s => s.at <= at + near && s.to >= at - near) ?? null;
  };
  const clickAt = (y: number): number | null => memAt(y)?.from ?? callAt?.start ?? null;
  // (the Drive CPU lane: the drive's own code it ran then, the nearest within a few pixels)
  const cpuLane = lanes.find(l => l.kind === 'cpu');
  const codeAt = (y: number): DriveCodeSnap | null => {
    if (at == null || !cpuLane || y < cpuLane.y || y >= cpuLane.y + cpuLane.h) return null;
    const near = (3 * span) / plotW;
    return t.driveCode.find(s => s.at <= at + near && s.to >= at - near) ?? null;
  };
  const label = summary(t);
  // a click there goes to that time: within what is recorded, no earlier than the past kept, and on nothing else to click
  const goesAt = (y: number): number | null => (canGo && at != null && at <= t.now + (2 * span) / plotW && at >= t.back! - (2 * span) / plotW && clickAt(y) == null && !codeAt(y) ? Math.max(t.back!, Math.min(t.now, at)) : null);
  // the sector read where the pointer is, outlined in the disk map
  const atSector = at != null && tag && mapOn ? placeAt(t, at, span / plotW).sector ?? null : null;
  // a sector picked in the disk map: its read shown, the timeline moved to it when it is out of sight
  const pickRead = (s: MediaSector) => {
    setFocus(s);
    if (zoom && (s.to < from || s.at > end)) {
      const e2 = Math.min(Math.max(t.now, span), Math.max(span, (s.at + s.to) / 2 + span / 2));
      setZoom({ span, end: e2 >= t.now ? null : e2 });
    }
  };
  const fx0 = focus ? Math.max(LEFT, xOf(focus.at)) : 0, fx1 = focus ? Math.min(w, Math.max(xOf(focus.at) + 2, xOf(focus.to))) : 0;
  return (
    <>
    <div className={cx('c64s-loads', ((onAddr && clickAt(pointerY.current) != null) || codeAt(pointerY.current)) && 'on-call', drag.current?.moved && 'dragging')} ref={setBox} role="group" aria-label={label} style={{ height }}
      title={`${canGo ? 'A click sets the whole C64 back to that time (its CPU, memory, screen, drive, tape); what was recorded after it stays, dimmed, and a click there goes forward again, until a key or something else is done to the C64 (Rewind in the right-click menu turns it off). ' : 'Going back in time is off (Rewind in the right-click menu). '}The disk drive's and the datasette's work since the run started: KERNAL, its LOAD, SAVE and OPEN calls; Disk 8, the motor (blue), the LED (red), the track the head is on (yellow), the sectors read in their file's colour, the bytes read (green) and the bus's talk (cyan); Tape, the motor, the pulses heard, the stretches of tape in their file's colour, where the tape stands; Memory, where the bytes the drive or the tape brought were stored, in the file's colour; Screen, the C64's screen each second, the pointer showing it as it was then. The wheel zooms, a drag moves, a double click shows the whole run; a click on a LOAD or on Memory shows that address; a right-click stops the run on a load`}
      onPointerDown={e => {
        if (e.button !== 0) return;
        drag.current = { x: e.clientX, end, moved: false };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        // (where the button went down is where the click is: a move just before it may not be drawn yet)
        const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left;
        pointerY.current = e.clientY - r.top;
        setHover(x >= LEFT ? x : null);
      }}
      onPointerMove={e => {
        const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, d = drag.current;
        if (d && (d.moved || Math.abs(e.clientX - d.x) > 3) && zoom) {
          d.moved = true;
          const e2 = Math.max(span, Math.min(Math.max(t.now, span), d.end - ((e.clientX - d.x) / plotW) * span));
          setZoom({ span, end: e2 >= t.now ? null : e2 });
        } else if (d && (d.moved || Math.abs(e.clientX - d.x) > 3) && canGo && x >= LEFT) {
          // (the whole run shown: the drag takes the C64 along, back and forward in what is recorded)
          d.moved = true;
          goSoon(tOf(x));
        }
        pointerY.current = e.clientY - r.top;
        setHover(x >= LEFT ? x : null);
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d || d.moved) return;
        const code = codeAt(pointerY.current);
        if (code) { setCodeOpen(code); return; }
        const a = clickAt(pointerY.current);
        if (a != null && onAddr) { onAddr(a); return; }
        const to = goesAt(pointerY.current);
        if (to == null) return;
        if (!zoom) { goTo(to); return; }
        if (goTimer.current != null) window.clearTimeout(goTimer.current);
        goTimer.current = window.setTimeout(() => { goTimer.current = null; goTo(to); }, 260);
      }}
      onPointerCancel={() => { drag.current = null; }}
      onPointerLeave={() => setHover(null)}
      onContextMenu={e => {
        if (!onMenu) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left;
        const time = tOf(x);
        onMenu(e.clientX, e.clientY, x >= LEFT ? { ...placeAt(t, time, span / plotW), ...(time >= 0 && time <= t.now ? { time: Math.round(time) } : {}) } : {});
      }}
      onDoubleClick={() => { if (goTimer.current != null) { window.clearTimeout(goTimer.current); goTimer.current = null; } setZoom(null); }}>
      <canvas ref={cv} aria-hidden="true" style={{ width: w || '100%', height }} />
      {focus && fx1 > fx0 && <div className="c64s-focus" role="note" aria-label={`Track ${focus.track}, sector ${focus.sector}, read at ${secondsText(focus.at)}`} style={{ left: fx0, width: fx1 - fx0, height: height - AXIS_H }} />}
      {tag && hover != null && <div ref={tagRef} className="c64s-loads-tag" role="group" aria-label={`At ${tag.join(' · ')}`}>
        {shot && <ShotPicture shot={shot} />}
        {tag.map((p, i) => <div key={i}>{p}</div>)}
        {goesAt(pointerY.current) != null && <div className="c64s-loads-go">Click: the C64 {at! > nowAt ? 'on' : 'back'} to this time</div>}
      </div>}
    </div>
    {mapOn && <DiskMap t={t} w={w} dpr={dpr} at={atSector} focus={focus} onPick={pickRead} />}
    {codeOpen && <DriveCodeModal snap={codeOpen} onClose={() => setCodeOpen(null)} />}
    </>
  );
}

/** what is at the C64's cycle `at` (`near`: the time a pixel is): the LOAD or VERIFY going on then (else the last
 *  one before it), the sector read nearest to it, the stretch of tape heard then */
export function placeAt(t: MediaTimeline, at: number, near: number): LoadPlace {
  const out: LoadPlace = {};
  const loads = t.calls.filter(c => c.kind === 'load' || c.kind === 'verify');
  const call = loads.find(c => c.at <= at + near && (c.to ?? t.now) >= at - near) ?? loads.filter(c => c.at <= at).pop();
  if (call) out.call = call;
  if (t.drive) {
    const k = firstFrom(t.sectors, at - near), s = t.sectors[k];
    // (a sector within three pixels: a bar a pixel wide is hard to hit)
    if (s && s.at <= at + 3 * near) out.sector = s;
    else if (k > 0 && t.sectors[k - 1].to >= at - 3 * near) out.sector = t.sectors[k - 1];
  }
  if (t.tape) {
    const k = firstFrom(t.tapeSpans, at - near - t.slice), s = t.tapeSpans[k];
    if (s && s.at <= at + near && s.file) out.tape = s;
  }
  return out;
}

/** what the timeline holds, in words (its label) */
function summary(t: MediaTimeline): string {
  const parts = [`Disk and tape timeline: ${secondsText(t.now, 1)}`];
  if (t.at != null) parts.push(`the C64 set back to ${secondsText(t.at)}`);
  if (t.drive) parts.push(`drive 8: ${t.sectors.length} sector${t.sectors.length === 1 ? '' : 's'} read`);
  if (t.tape) { const heard = t.tapeSpans.filter(s => s.file).length; parts.push(`tape: ${heard} stretch${heard === 1 ? '' : 'es'} of its files heard`); }
  const loads = t.calls.filter(c => c.kind !== 'open').length;
  if (loads) parts.push(`${loads} KERNAL call${loads === 1 ? '' : 's'}`);
  if (t.driveCode.length) parts.push(`drive 8 ran its own code (${pagesText(t.driveCode.reduce((a, s) => a | s.pages, 0))})`);
  if (t.mems.length) { const b = t.mems.reduce((a, s) => a + s.upto - s.from, 0); parts.push(`${b} bytes of memory written with what they brought`); }
  return parts.join('; ');
}

/** what happened at the C64's cycle `at` (`near`: the time a pixel is, for what is found near it), in lines: the time,
 *  the KERNAL's calls, the drive, the tape, the disks and tapes changed */
function hoverParts(t: MediaTimeline, at: number, near: number, show: TimelineLanes = ALL_LANES): string[] | null {
  if (at < 0 || at > t.now + near) return null;
  const i = Math.min(t.n - 1, Math.floor(at / t.slice));
  const out = [secondsText(at)];
  for (const c of t.calls) if (c.at <= at + near && (c.to ?? t.now) >= at - near) out.push(callText(c, t.now));
  if (t.drive && show.disk && i >= 0) {
    const st = t.dState[i], d: string[] = [];
    if (!(st & 4)) d.push('no drive');
    else {
      if (!(st & 8)) d.push('no disk in it');
      d.push(st & 1 ? 'motor on' : 'motor off');
      if (st & 2) d.push('LED lit');
      const lo = t.dLo[i] / 2, hi = t.dHi[i] / 2;
      if (lo) d.push(lo === hi ? `head on track ${lo}` : `head on tracks ${lo}–${hi}`);
      const k = firstFrom(t.sectors, at - near), s = t.sectors[k];
      if (s && s.at <= at + near) d.push(`reading ${sectorText(s)}${s.disk ? ` of ${s.disk}` : ''}`);
      else if (t.dRead[i]) d.push(`${t.dRead[i]} bytes read off the head`);
      if (t.dWrite[i]) d.push(`${t.dWrite[i]} bytes written`);
      if (t.dBus[i]) d.push(`${t.dBus[i]} changes on the serial bus`);
    }
    out.push(`Disk: ${d.join(', ')}`);
    // what its CPU ran then: each part's share, its own code's pages
    const parts = DRIVE_CPU_PARTS.length, a0 = Math.max(0, Math.floor((at - near) / t.slice)), a1 = Math.min(t.n, Math.max(a0 + 1, Math.floor((at + near) / t.slice) + 1));
    const sum = new Array<number>(parts).fill(0);
    let all = 0, pages = 0;
    for (let k = a0; k < a1; k++) { pages |= t.dPages[k]; for (let p = 0; p < parts; p++) { sum[p] += t.dCpu[k * parts + p]; all += t.dCpu[k * parts + p]; } }
    if (all) {
      const shares = DRIVE_CPU_PARTS.map((p, k) => ({ p, n: sum[k] })).filter(x => x.n > 0).sort((x, y) => y.n - x.n);
      out.push(`Drive CPU: ${shares.map(({ p, n }) => `${DRIVE_CPU_WORDS[p]}${p === 'own' && pages ? ` (${pagesText(pages)})` : ''} ${Math.round((100 * n) / all)}%`).join(', ')}`);
    }
  }
  if (t.tape && show.tape && i >= 0) {
    const st = t.tState[i], d: string[] = [];
    if (!(st & 2)) d.push('no tape in the datasette');
    else {
      d.push(st & 1 ? 'motor on' : 'motor off');
      if (t.tLen[i]) d.push(`at pulse ${t.tPos[i].toLocaleString('en-US')} of ${t.tLen[i].toLocaleString('en-US')} (${Math.round((100 * t.tPos[i]) / t.tLen[i])}%)`);
      const k = firstFrom(t.tapeSpans, at - near - t.slice), s = t.tapeSpans[k];
      if (s && s.at <= at + near) d.push(s.file ? `hearing "${s.file}"${s.tape ? ` of ${s.tape}` : ''}` : s.unknown ? 'hearing data no format Mimir knows reads' : 'hearing the tape between its files');
      if (t.tEdges[i]) d.push(`${t.tEdges[i]} pulses heard`);
    }
    out.push(`Tape: ${d.join(', ')}`);
  }
  for (const ch of t.changes) if (Math.abs(ch.at - at) <= Math.max(near * 3, t.slice)) out.push(`${ch.kind === 'disk' ? 'Disk' : 'Tape'} ${ch.out ? 'taken out' : `${ch.name ?? (ch.kind === 'disk' ? 'another disk' : 'another tape')} put in`}`);
  // the memory written with a load's bytes then (the first three)
  const mems = show.mem ? t.mems.filter(s => s.at <= at + 3 * near && s.to >= at - 3 * near) : [];
  for (const s of mems.slice(0, 3)) out.push(`Memory: ${memText(s)}`);
  if (mems.length > 3) out.push(`Memory: and ${mems.length - 3} more`);
  return out;
}
