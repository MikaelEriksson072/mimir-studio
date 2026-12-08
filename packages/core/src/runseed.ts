/* =====================================================================
 * 8.11j The analysis seeded from a run: what a run of the program showed about its bytes as loaded, kept in the
 * project (Project.ran) and taken into the analysis. The instruction starts it ran are code, traced ahead of every
 * guess; the bytes it only read (never ran, never wrote) are data, which no code path and no guess takes. Two runs give
 * it: Sindri's (the run Mimir makes of each file, and Unpack's of the program it saved) and the debugger's.
 * ===================================================================== */
import { FILE_ARG, FILE_RAN, FILE_READ } from '@mimir/sindri';
import { OPC } from './cpu/opcodes';
import type { Addr, FileInput, RunSeed, RunSeedSource } from './types';

/** What one run gave: its instruction starts (address * 256 + opcode, sorted) and the stretches it only read. */
export interface RunSeedPart { starts: number[]; read: [Addr, Addr][] }

/** [start, end) stretches of the addresses `yes` says, in order */
function stretches(yes: (a: Addr) => boolean, from = 0, to = 0x10000): [Addr, Addr][] {
  const out: [Addr, Addr][] = [];
  for (let a = from; a < to; a++) {
    if (!yes(a)) continue;
    const s = a;
    while (a < to && yes(a)) a++;
    out.push([s, a]);
  }
  return out;
}

/**
 * Sindri's run of `file` (its `UnpackResult.fileUse`): the starts it ran in the file's bytes as loaded, and the bytes
 * it read as data while they held what was loaded and never ran as loaded (as an opcode or an operand), as `checkRun`
 * counts them: a table it read and later cleared, bytes a loop decodes in place before they run. A byte written before
 * it ran says nothing about the loaded byte: what ran after a write is in neither. (An operand the code reads and
 * changes before its instruction runs, a counter, is left out where the instruction's start ran: addRunSeed.)
 */
export function seedFromFileUse(fileUse: Uint8Array, file: Pick<FileInput, 'load' | 'bytes'>): RunSeedPart {
  const end = Math.min(0x10000, file.load + file.bytes.length), starts: number[] = [];
  for (let a = file.load; a < end; a++) if (fileUse[a] & FILE_RAN) starts.push(a * 256 + file.bytes[a - file.load]);
  const read = stretches(a => (fileUse[a] & (FILE_READ | FILE_RAN | FILE_ARG)) === FILE_READ, file.load, end);
  return { starts, read };
}

/**
 * The debugger's run: what ran (the machine's `cover`, the opcode that ran at each address with $100 set) where the
 * program's bytes are (`written`) and the opcode is the one loaded there (`loaded`): an instruction the program wrote
 * over its own bytes is no start of the bytes as loaded. The debugger does not note reads: no bytes only read.
 */
export function seedFromCover(cover: Uint16Array, loaded: Uint8Array, written: Uint8Array): RunSeedPart {
  const starts: number[] = [], n = Math.min(cover.length, written.length, 0x10000);
  for (let a = 0; a < n; a++) { const c = cover[a]; if (c && written[a] && (c & 0xff) === loaded[a]) starts.push(a * 256 + loaded[a]); }
  return { starts, read: [] };
}

/** the bytes in stretches */
export const stretchBytes = (xs: readonly [Addr, Addr][]): number => xs.reduce((n, [s, e]) => n + e - s, 0);

/**
 * `seed` with what one more run gave (`part`, from `source`): the starts of both (a start at the same address with
 * another opcode: the newer), and the bytes only read by either that no start of them runs (its opcode or operand).
 */
export function addRunSeed(seed: RunSeed | null | undefined, part: RunSeedPart, source: Omit<RunSeedSource, 'starts' | 'read'>): RunSeed {
  const byAddr = new Map<Addr, number>();
  for (const v of seed?.starts ?? []) byAddr.set(v >> 8, v & 0xff);
  for (const v of part.starts) byAddr.set(v >> 8, v & 0xff);
  const starts = [...byAddr].sort((x, y) => x[0] - y[0]).map(([a, op]) => a * 256 + op);
  const ran = new Uint8Array(0x10000), read = new Uint8Array(0x10000);
  for (const [a, op] of byAddr) for (let k = 0; k < OPC[op].len && a + k < 0x10000; k++) ran[a + k] = 1;
  for (const [s, e] of [...(seed?.read ?? []), ...part.read]) read.fill(1, s, e);
  return {
    from: [...(seed?.from ?? []), { ...source, starts: part.starts.length, read: stretchBytes(part.read) }],
    starts, read: stretches(a => read[a] === 1 && !ran[a]),
  };
}

/** A seed in a project file: its starts (3 bytes each: the address low, high and the opcode) and stretches (4 bytes
 *  each: the start and the last address, low byte first) as bytes. */
export function packRunSeed(seed: RunSeed): { from: RunSeedSource[]; starts: Uint8Array; read: Uint8Array } {
  const starts = new Uint8Array(seed.starts.length * 3), read = new Uint8Array(seed.read.length * 4);
  seed.starts.forEach((v, i) => { const a = v >> 8; starts[i * 3] = a & 0xff; starts[i * 3 + 1] = a >> 8; starts[i * 3 + 2] = v & 0xff; });
  seed.read.forEach(([s, e], i) => { read[i * 4] = s & 0xff; read[i * 4 + 1] = s >> 8; read[i * 4 + 2] = (e - 1) & 0xff; read[i * 4 + 3] = (e - 1) >> 8; });
  return { from: seed.from, starts, read };
}

/** ... and read back; what is not a seed is left out (a byte too many, a stretch that ends before it starts) */
export function unpackRunSeed(from: unknown, starts: Uint8Array, read: Uint8Array): RunSeed | null {
  const s: number[] = [], r: [Addr, Addr][] = [];
  for (let i = 0; i + 3 <= starts.length; i += 3) s.push((starts[i] | (starts[i + 1] << 8)) * 256 + starts[i + 2]);
  for (let i = 0; i + 4 <= read.length; i += 4) {
    const a = read[i] | (read[i + 1] << 8), e = (read[i + 2] | (read[i + 3] << 8)) + 1;
    if (e > a) r.push([a, e]);
  }
  const src = Array.isArray(from) ? (from as Partial<RunSeedSource>[]).filter(x => x && (x.by === 'sindri' || x.by === 'debugger') && typeof x.at === 'string')
    .map(x => ({ by: x.by!, at: x.at!, what: typeof x.what === 'string' ? x.what : '', starts: Number(x.starts) || 0, read: Number(x.read) || 0 })) : [];
  if (!s.length && !r.length) return null;
  s.sort((x, y) => x - y);
  r.sort((x, y) => x[0] - y[0]);
  return { from: src, starts: s, read: r };
}

/** How a seed's runs are said: `Sindri's run of intro.prg and the debugger's run (the whole C64)` */
export function runSeedText(seed: Pick<RunSeed, 'from'>): string {
  const one = (f: RunSeedSource) => (f.by === 'sindri' ? `Sindri's run${f.what ? ` of ${f.what}` : ''}` : `the debugger's run${f.what ? ` (${f.what})` : ''}`);
  const all = seed.from.map(one), last = all.pop();
  return all.length ? `${all.join(', ')} and ${last}` : last ?? 'a run';
}

/**
 * A run's `fileUse` (`full`) without what a shorter run of the same program saw (`seen`): the starts it ran and the
 * bytes it only read are cleared. Measured against it, an analysis seeded from the shorter run is judged only on what
 * the seed did not give it (8.11j: the seed makes what it ran code by construction).
 */
export function unseenUse(full: Uint8Array, seen: Uint8Array): Uint8Array {
  const out = full.slice();
  for (let a = 0; a < out.length; a++) {
    const s = seen[a];
    if (s & FILE_RAN || (s & (FILE_READ | FILE_RAN | FILE_ARG)) === FILE_READ) out[a] = 0;
  }
  return out;
}

/** `seed` without what it has in `start`..`end` (a file Unpack replaced): null when nothing is left. */
export function dropRunSeed(seed: RunSeed | null | undefined, start: Addr, end: Addr): RunSeed | null {
  if (!seed) return null;
  const starts = seed.starts.filter(v => (v >> 8) < start || (v >> 8) >= end);
  const read = seed.read.flatMap(([s, e]): [Addr, Addr][] => [...(s < start ? [[s, Math.min(e, start)] as [Addr, Addr]] : []), ...(e > end ? [[Math.max(s, end), e] as [Addr, Addr]] : [])]);
  return starts.length || read.length ? { ...seed, starts, read } : null;
}

/** Whether a Sindri run's `fileUse` is of the file itself: not when Sindri ran the tape's or the disk's boot file,
 *  whose loader loads it (its bytes are of the boot file's run). */
export const ownRun = (run: { boot?: { after: number | null } | null }): boolean => !run.boot || run.boot.after == null;
