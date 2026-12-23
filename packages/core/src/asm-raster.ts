/* =====================================================================
 * Raster time (spec 10.7): how long each interrupt of a program running in the whole C64 (AsmC64) takes, on the
 * raster. Each interrupt the CPU takes is a span: the raster line and cycle its first instruction starts in, what asked
 * for it (the raster compare, a sprite collision, CIA 1's timers, CIA 2's NMI), the routine of the program it runs, how
 * many cycles the program's own code in it took and how many until its RTI (the KERNAL's $ea31 after it counted too).
 * rasterSummary sums the spans of the last frames up by routine: the lines it starts on, the raster lines and cycles it
 * takes (fewest and most), how much its start moves within its line (jitter), and what is wrong (a routine longer than
 * a frame, a raster IRQ held up past its line, interrupts that leave the main program little time).
 * ===================================================================== */
import type { Addr } from './types';

/** the PAL C64's raster lines, cycles a line and a frame (as asm-c64.ts has them) */
const LINES = 312, CYCLES = 63, FRAME = LINES * CYCLES;
/** how many frames back the summary looks (a second of the C64's time), and the spans kept */
export const RASTER_FRAMES = 50;
const KEEP_FRAMES = 100;
/** cycles from a raster IRQ's request to its start past which it was held up */
const LATE = 2 * CYCLES;

export type RasterKind = 'irq' | 'nmi';
/** what asked for the interrupt: the VIC's raster compare, a sprite collision or its light pen; CIA 1's IRQ; CIA 2's
 *  NMI; or the line with none of them seen */
export type RasterSource = 'raster' | 'sprite' | 'lightpen' | 'cia1' | 'cia2' | 'other';

export interface RasterSpan {
  kind: RasterKind; source: RasterSource;
  /** where the CPU went (the vector's target), and the first instruction of the program's own the interrupt ran (null:
   *  none, the ROM's own handler alone) */
  vector: Addr; handler: Addr | null;
  /** the C64's cycle its first instruction starts in, and where that is: the frame, the raster line, the line's cycle */
  at: number; frame: number; line: number; cycle: number;
  /** the raster compare line (a raster IRQ) */
  compare: number | null;
  /** cycles from the request (the IRQ line going low, the NMI's edge) to the first instruction: the 7 of taking it and
   *  the instruction it waited for, more when the I flag held it up */
  wait: number;
  /** cycles from the start to the end of the program's last instruction in it (null: it ran none) */
  own: number | null;
  /** cycles from the start to the end of its RTI (null: not yet, or it never returned) */
  end: number | null;
  /** it left the stack another way than RTI (a handler that never returns) */
  lost: boolean;
}

/** The interrupts of a run as they come: AsmC64 tells it each one taken, each instruction run in one, each RTI. */
export class RasterLog {
  /** the spans of the last frames, oldest first */
  readonly spans: RasterSpan[] = [];
  /** the interrupts running, innermost last, by the stack pointer under their return address */
  private readonly open: { s: number; span: RasterSpan }[] = [];
  /** the C64's cycle of line 0, cycle 0 of some frame: every cycle's place on the raster follows from it */
  private readonly origin: number;

  /** `at`: the C64's cycle now, on raster line `line` and its cycle `cycle` */
  constructor(at: number, line: number, cycle: number) { this.origin = at - (line * CYCLES + cycle); }

  /** the frame, raster line and cycle of the C64's cycle `at` */
  place(at: number): { frame: number; line: number; cycle: number } {
    const d = at - this.origin, frame = Math.floor(d / FRAME), x = d - frame * FRAME;
    return { frame, line: Math.floor(x / CYCLES), cycle: x % CYCLES };
  }

  /** the frame the C64 is in at its cycle `at` */
  frameAt(at: number): number { return this.place(at).frame; }

  /** An interrupt taken: its first instruction starts at the C64's cycle `at`, at `vector`; `s` the stack pointer
   *  before it pushed its return. */
  taken(kind: RasterKind, source: RasterSource, vector: Addr, s: number, at: number, requested: number, compare: number | null): void {
    const p = this.place(at);
    const span: RasterSpan = { kind, source, vector, handler: null, at, ...p, compare, wait: Math.max(0, at - requested), own: null, end: null, lost: false };
    this.spans.push(span);
    this.open.push({ s: s & 0xff, span });
    // (the frames before the last ones dropped)
    const oldest = p.frame - KEEP_FRAMES;
    let n = 0;
    while (n < this.spans.length && this.spans[n].frame < oldest && !this.open.some(o => o.span === this.spans[n])) n++;
    if (n) this.spans.splice(0, n);
  }

  /** An instruction ran, ending at the C64's cycle `at`; `pc` its address, `own` it is the program's code. */
  ran(pc: Addr, own: boolean, at: number): void {
    const o = this.open[this.open.length - 1];
    if (!o || !own) return;
    if (o.span.handler == null) o.span.handler = pc;
    o.span.own = at - o.span.at;
  }

  /** An RTI ran, ending at the C64's cycle `at`, with the stack pointer `s` after it. */
  returned(s: number, at: number): void {
    const i = this.open.findIndex(o => o.s === (s & 0xff));
    if (i < 0) return;
    const [done, ...inside] = this.open.splice(i);
    done.span.end = at - done.span.at;
    // (those inside it that never returned are lost)
    for (const o of inside) if (o.span.end == null) o.span.lost = true;
  }

  /** Bytes pushed over the stack from `s` down: an interrupt whose return was there never returns. */
  dropped(s: number, n: number): void {
    for (let i = 0; i < n; i++) {
      const k = this.open.findIndex(o => o.s === ((s - i) & 0xff));
      if (k >= 0) { this.open[k].span.lost = true; this.open.splice(k, 1); }
    }
  }

  /** the interrupt running, the innermost: 0 none, 1 an IRQ's routine, 2 an NMI's */
  get inside(): 0 | 1 | 2 { const o = this.open; return o.length ? (o[o.length - 1].span.kind === 'nmi' ? 2 : 1) : 0; }

  /** whether an interrupt is running (an instruction then counts for it) */
  get busy(): boolean { return this.open.length > 0; }
}

/** a routine of the program's interrupts, its spans of the last frames summed up */
export interface RasterRoutine {
  /** the routine (its first own instruction), else the vector's target; its kind and what asks for it */
  addr: Addr; own: boolean; kind: RasterKind; source: RasterSource;
  /** how many times it ran, and a frame */
  count: number; perFrame: number;
  /** the raster lines it started on (each once, in order), and the compare lines it was set for */
  lines: number[]; compares: number[];
  /** the cycle of its line it started in, fewest and most (most - fewest: its jitter) */
  cycle: [number, number];
  /** the most cycles it waited from the request to its first instruction */
  wait: number;
  /** the cycles of the program's code in it, and to its RTI, fewest and most (null: none) */
  ownCycles: [number, number] | null; cycles: [number, number] | null;
  /** the raster lines it spans to its RTI (its start's line to its end's, both counted), fewest and most */
  spanLines: [number, number] | null;
  /** times it never returned with RTI */
  lost: number;
  /** its last span (the frame drawn) */
  last: RasterSpan;
}

export interface RasterSummary {
  /** the frames looked at (up to RASTER_FRAMES), and the last of them */
  frames: number; frame: number;
  routines: RasterRoutine[];
  /** the share of the frames' cycles the interrupts took (to their RTIs), 0-1 */
  busy: number;
  /** what is wrong, each with the routine it is about */
  warnings: { addr: Addr; msg: string }[];
  /** the spans of the last whole frame (or the one running, when none is), for the frame's picture */
  lastFrame: RasterSpan[];
}

const minMax = (xs: number[]): [number, number] | null => (xs.length ? [Math.min(...xs), Math.max(...xs)] : null);
/** the raster lines a span covers from its start to `cycles` on (both lines counted) */
const linesOf = (s: Pick<RasterSpan, 'line' | 'cycle'>, cycles: number): number => Math.floor((s.cycle + cycles) / CYCLES) + 1;
/** the raster line `cycles` after a span's start (past the frame's last: on into the next) */
export const rasterEndLine = (s: Pick<RasterSpan, 'line' | 'cycle'>, cycles: number): number => s.line + Math.floor((s.cycle + cycles) / CYCLES);

/** what asked for an interrupt, in words */
export function rasterSourceText(r: Pick<RasterRoutine, 'kind' | 'source' | 'compares'>): string {
  const lines = r.compares.length ? ` ${r.compares.slice(0, 4).map(l => `${l} ($${l.toString(16).padStart(2, '0')})`).join(', ')}${r.compares.length > 4 ? ' …' : ''}` : '';
  switch (r.source) {
    case 'raster': return `raster IRQ, line${r.compares.length === 1 ? '' : 's'}${lines}`;
    case 'sprite': return 'IRQ of a sprite collision';
    case 'lightpen': return 'IRQ of the light pen';
    case 'cia1': return 'IRQ of CIA 1\'s timer';
    case 'cia2': return 'NMI of CIA 2';
    default: return r.kind === 'nmi' ? 'NMI' : 'IRQ';
  }
}

/** The spans of the last `frames` frames up to `now` (the frame the C64 is in) summed up by routine. `name`: a routine's
 *  name for the warnings (its label), else its address. */
export function rasterSummary(spans: readonly RasterSpan[], now: number, name: (a: Addr) => string | null = () => null, frames = RASTER_FRAMES): RasterSummary {
  const from = now - frames + 1;
  const recent = spans.filter(s => s.frame >= from && s.frame <= now);
  const first = recent.length ? Math.max(from, Math.min(...recent.map(s => s.frame))) : now;
  const seen = recent.length ? now - first + 1 : 0;
  // (how often and how much of the time: of the whole frames, not the one running, whose interrupts may not have come)
  const whole = now - first, inWhole = (s: RasterSpan) => whole > 0 && s.frame < now;
  const groups = new Map<string, RasterSpan[]>();
  for (const s of recent) {
    const k = `${s.kind}:${s.handler ?? s.vector}`;
    const g = groups.get(k);
    if (g) g.push(s); else groups.set(k, [s]);
  }
  const routines: RasterRoutine[] = [...groups.values()].map(g => {
    const done = g.filter(s => s.end != null), last = g[g.length - 1], firstS = g[0];
    const srcs = new Map<RasterSource, number>();
    for (const s of g) srcs.set(s.source, (srcs.get(s.source) ?? 0) + 1);
    const source = [...srcs].sort((a, b) => b[1] - a[1])[0][0];
    return {
      addr: firstS.handler ?? firstS.vector, own: firstS.handler != null, kind: firstS.kind, source,
      count: g.length, perFrame: whole > 0 ? g.filter(inWhole).length / whole : g.length,
      lines: [...new Set(g.map(s => s.line))].sort((a, b) => a - b),
      compares: [...new Set(g.filter(s => s.compare != null).map(s => s.compare!))].sort((a, b) => a - b),
      cycle: minMax(g.map(s => s.cycle))!,
      wait: Math.max(...g.map(s => s.wait)),
      ownCycles: minMax(g.filter(s => s.own != null).map(s => s.own!)),
      cycles: minMax(done.map(s => s.end!)),
      spanLines: minMax(done.map(s => linesOf(s, s.end!))),
      lost: g.filter(s => s.lost).length,
      last,
    };
  }).sort((a, b) => a.lines[0] - b.lines[0] || a.addr - b.addr);
  // the share of the frames' time in interrupts (an NMI inside an IRQ counted once: only the outermost)
  let inside = 0;
  const sorted = (whole > 0 ? recent.filter(inWhole) : recent).sort((a, b) => a.at - b.at);
  let upTo = -Infinity;
  for (const s of sorted) {
    if (s.end == null) continue;
    const a = Math.max(s.at, upTo), b = s.at + s.end;
    if (b > a) { inside += b - a; upTo = b; }
  }
  const busy = seen ? Math.min(1, inside / (Math.max(1, whole) * FRAME)) : 0;
  const warnings: { addr: Addr; msg: string }[] = [];
  const who = (r: RasterRoutine) => `${name(r.addr) ?? `$${r.addr.toString(16).padStart(4, '0')}`}${r.own ? '' : ' (no code of the program: the ROM\'s handler)'}`;
  for (const r of routines) {
    if (r.cycles && r.cycles[1] > FRAME) warnings.push({ addr: r.addr, msg: `${who(r)} took ${r.cycles[1].toLocaleString('en-US')} cycles, more than a frame (${FRAME.toLocaleString('en-US')}): the interrupts after it come late, and a raster IRQ's line is missed` });
    // a raster IRQ held up more than two lines past its request (taking it, the instruction it waits for, a badline's
    // 40 cycles and the sprites' fetches stay under that)
    if (r.source === 'raster' && r.wait > LATE) {
      const s = r.last, late = s.compare != null ? (s.line - s.compare + LINES) % LINES : 0;
      warnings.push({ addr: r.addr, msg: `${who(r)} started up to ${r.wait} cycles after its raster line came${late ? ` (on line ${s.line}, set for line ${s.compare})` : ''}: the I flag held it up (SEI, or another interrupt still running)` });
    }
    if (r.lost) warnings.push({ addr: r.addr, msg: `${who(r)} did not return with RTI ${r.lost === 1 ? 'once' : `${r.lost} times`}: it left the stack another way` });
  }
  if (busy > 0.9) warnings.push({ addr: routines[0]?.addr ?? 0, msg: `The interrupts take ${Math.round(busy * 100)}% of each frame: the main program has ${Math.round((1 - busy) * 100)}% left` });
  // the frame to draw: the last whole one, else the one running
  const shown = recent.some(s => s.frame === now - 1) ? now - 1 : now;
  return { frames: seen, frame: now, routines, busy, warnings, lastFrame: recent.filter(s => s.frame === shown) };
}
