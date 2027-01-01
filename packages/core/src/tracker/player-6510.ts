/* A SidTracker song as a program for the C64 (spec 10.10): the 6510 player and the song's tables, as a .sid, a PRG that
 * is started with RUN, the bytes alone for a program of one's own, or the source text they are all assembled from.
 *
 * The song is made into tables (export-tables.ts), these and the player are written as Kick Assembler source
 * (export-source.ts), and Mimir's own assembler makes the bytes. Then the player is run on a bare CPU through the
 * whole song, to measure what a call of it takes and to hold its registers against the engine's (engine.ts) frame by
 * frame: they are to be the same after each of them.
 *
 * init is at the load address and play three bytes on; the signature after them says that the song can be read back
 * (decode-sid.ts).
 */
import { Cpu } from '@mimir/sindri';
import type { AssembleResult } from '../types';
import { psidFile } from '../c64/psid';
import { h4 } from '../util/hex';
import { assemble } from '../verify/kick-subset-assembler';
import { TrkEngine } from './engine';
import { trkCompile, type TrkTables } from './export-tables';
import { trkSource, type TrkShell } from './export-source';
import type { TrkSong } from './song';

export type TrkExportKind = 'sid' | 'prg' | 'asm' | 'bin';
export interface TrkExportOptions {
  /** where the player and the song are loaded ($1000) */
  at?: number;
  /** the first of the two bytes of the zero page the player uses ($fb) */
  zp?: number;
  /** what `data` is: a .sid file, a PRG for RUN, the source as text, or the bytes at `load` alone (as it is left out) */
  kind?: TrkExportKind;
}
/** what a call of play takes over a song, in cycles and in raster lines of 63 (PAL) or 65 (NTSC) */
export interface TrkPlayTime { worst: number; mean: number; worstCycles: number; meanCycles: number; frames: number }
export interface TrkExport {
  /** the file of the kind asked for */
  data: Uint8Array;
  /** the player's addresses: where it is loaded, its start, and what is called each frame. An RSID's own start, that
   *  sets up its interrupts, is `start`; `end` is the last byte */
  load: number; init: number; play: number; end: number; start: number;
  /** the bytes from `load` to `end` */
  size: number;
  /** the bytes of them that are the player: the rest is the song */
  codeSize: number;
  rasterLines: TrkPlayTime;
  source: string;
  warnings: string[];
  /** the .sid is an RSID: the song has samples */
  rsid: boolean;
  songs: 1;
}

const FILE = 'sidtracker.asm';
/** the end of the memory a song can be in: BASIC's ROM is switched out for it, the I/O area is not */
const TOP = 0xd000, BASIC = 0xa000;
/** the frames of a song that are measured at most */
const MEASURED = 30_000;

/** a branch in the source, and its opposite */
const BRANCH = /^(.{8})(b[a-z]{2}) (\S+)/, NOT: Record<string, string> = { beq: 'bne', bne: 'beq', bcc: 'bcs', bcs: 'bcc', bmi: 'bpl', bpl: 'bmi' };

/** what can be done about a song that is too big */
const less = (tables: TrkTables): string => (tables.samples.length ? '. Shorter samples, or a lower rate for them, take less' : '');
interface Built { source: string; asm: AssembleResult; end: number; tables: TrkTables; at: (name: string) => number }

function build(tables: TrkTables, at: number, zp: number, shell: TrkShell): Built {
  const make = (pad: number, port: number | null): Built => {
    let source = trkSource(tables, { at, zp, shell, pad, port }), asm = assemble({ [FILE]: source }, FILE);
    // (which branches are too far depends on what the song uses: those go by a jump)
    for (let k = 0; asm.errors.length && k < 20 && asm.errors.every(e => /^branch out of range/.test(e.msg)); k++) {
      const lines = source.split('\n'), far = new Set(asm.errors.map(e => e.line));
      for (const n of far) lines[n - 1] = lines[n - 1].replace(BRANCH, (_, before: string, op: string, to: string) => `${before}${NOT[op]} * + 5\n        jmp ${to}`);
      source = lines.join('\n'); asm = assemble({ [FILE]: source }, FILE);
    }
    if (/^program counter past/.test(asm.errors[0]?.msg ?? '')) throw new Error(`The song is too big: it goes from $${h4(at)} past the end of the memory, and there is room to $${h4(TOP - 1)}${less(tables)}`);
    if (asm.errors.length) throw new Error(`The player does not assemble: ${asm.errors[0].msg} (line ${asm.errors[0].line})`);
    return { source, asm, end: Number(asm.symbols.get('playerEnd')) - 1, tables, at: name => Number(asm.symbols.get(name)) };
  };
  let b = make(0, null), pad = 0;
  // (the samples' interrupt changes the low byte of its address alone)
  if (tables.samples.length && (b.at('nmiA') ^ b.at('nmiEnd')) & 0xff00) b = make(pad = 0x100 - (b.at('nmiA') & 0xff), null);
  if (b.end >= BASIC && shell === 'none') b = make(pad, 0x36);
  if (b.end >= TOP) throw new Error(`The song is too big: it needs $${h4(at)}-$${b.end.toString(16)}, and there is room to $${h4(TOP - 1)}${less(tables)}`);
  return b;
}

/** a bare 6510 with the player in its memory: what it writes to $d000-$dfff is there to be read, and goes nowhere else */
export function trkBareCpu(memory: Uint8Array): { io: Uint8Array; mem: Uint8Array; call: (address: number) => number } {
  const mem = memory.slice(), io = new Uint8Array(0x1000), TRAP = 0xfff0;
  const read = (a: number) => (a >= 0xd000 && a < 0xe000 ? io[a - 0xd000] : mem[a]);
  const cpu = new Cpu({ read, fetch: a => mem[a], write: (a, v) => { if (a >= 0xd000 && a < 0xe000) io[a - 0xd000] = v; else mem[a] = v; } });
  return {
    io, mem,
    call: address => {
      cpu.s = 0xfd; mem[0x1fe] = (TRAP - 1) & 0xff; mem[0x1ff] = (TRAP - 1) >> 8;
      cpu.pc = address; cpu.a = cpu.x = cpu.y = 0; cpu.i = 1; cpu.d = 0;
      let n = 0;
      while (cpu.pc !== TRAP) { n += cpu.step(); if (cpu.jammed || n > 100_000) throw new Error(`the player does not come back from $${h4(address)} (the CPU is at $${h4(cpu.pc)})`); }
      return n;
    },
  };
}

/** The player run through the song: its time, and the first frame whose registers are not the engine's (-1: none). */
function measure(song: TrkSong, b: Built, at: number): { time: TrkPlayTime; wrong: number } {
  const c = trkBareCpu(b.asm.mem), e = new TrkEngine(song), count = b.at('count'), digi = b.tables.samples.length > 0;
  const second = song.sids === 2 ? song.address2 - 0xd000 : -1;
  e.play(); c.call(at);
  let rows = 0, frames = 0, sum = 0, worst = 0, wrong = -1;
  // (all rows once and those of the first round again, with what the last ones left)
  const until = b.tables.rows + 8;
  while (rows <= until && frames < MEASURED) {
    if (c.mem[count] === 2) rows++;
    const n = c.call(at + 3);
    frames++; sum += n; if (n > worst) worst = n;
    e.tick();
    if (wrong < 0) {
      for (let r = 0; r < 25; r++) {
        // (with a sample on, the volume is the sample's)
        if (c.io[0x400 + r] !== e.regs[0][r] && !(r === 0x18 && digi)) wrong = frames;
        if (second >= 0 && c.io[second + r] !== e.regs[1][r]) wrong = frames;
      }
    }
  }
  const line = song.clock === 'ntsc' ? 65 : 63, mean = Math.round(sum / frames), lines = (v: number) => Math.round(v / line * 10) / 10;
  return { time: { worst: lines(worst), mean: lines(mean), worstCycles: worst, meanCycles: mean, frames }, wrong };
}

/**
 * The song (one that is put right: tidySong) as a program. Throws an Error whose text says what does not fit.
 */
export function trkExport(song: TrkSong, opts: TrkExportOptions = {}): TrkExport {
  const kind = opts.kind ?? 'bin', at = opts.at ?? 0x1000, zp = opts.zp ?? 0xfb;
  if (!Number.isInteger(at) || at < 0x0400 || at >= TOP) throw new Error(`The song cannot be loaded at $${at.toString(16)}: it goes between $0400 and $${h4(TOP - 1)}`);
  if (!Number.isInteger(zp) || zp < 2 || zp > 0xfe) throw new Error('The player needs two bytes of the zero page, from $02 to $ff');
  const tables = trkCompile(song), rsid = tables.samples.length > 0;
  if (kind === 'sid' && rsid && at < 0x07e8) throw new Error('A .sid with samples (an RSID) cannot be loaded under $07e8');
  if (kind === 'prg' && at < 0x0a00) throw new Error('The player of a PRG goes from $0a00 on: what starts it is under it');
  const b = build(tables, at, zp, kind === 'prg' ? 'prg' : kind === 'sid' && rsid ? 'rsid' : 'none');
  if (kind === 'sid' && rsid && b.at('start') >= BASIC && b.at('start') < 0xc000) throw new Error(`A .sid with samples (an RSID) cannot start under BASIC's ROM, and loaded at $${h4(at)} it would, at $${h4(b.at('start'))}: load it lower, or from $c000 on`);
  const m = measure(song, b, at), warnings: string[] = [];
  if (m.wrong > 0) warnings.push(`The player's registers differ from the tracker's from frame ${m.wrong} on: this is a fault in Mimir`);
  if (b.end >= BASIC && rsid && (kind === 'bin' || kind === 'asm')) warnings.push(`The song goes on under BASIC's ROM ($a000-$${h4(b.end)}): $01 has to be $36 all the time its samples play`);
  if (rsid && (kind === 'bin' || kind === 'asm')) warnings.push('The samples play by CIA 2\'s timer A and its NMI through $0318: the KERNAL has to be in ($01 = $36 or $37)');
  if (m.time.worstCycles > (song.clock === 'ntsc' ? 263 * 65 : 312 * 63) / 2) warnings.push(`A frame of the player takes up to ${m.time.worst} raster lines`);
  const mem = b.asm.mem, bytes = mem.slice(at, b.end + 1), start = kind === 'sid' && rsid ? b.at('start') : at;
  const data = kind === 'bin' ? bytes
    : kind === 'asm' ? Uint8Array.from(b.source, c => (c.charCodeAt(0) < 0x80 ? c.charCodeAt(0) : 0x3f))
    : kind === 'prg' ? prgFile(mem, b.end)
    : psidFile({
      data: bytes, load: at, init: start, play: rsid ? 0 : at + 3, rsid, title: song.title, author: song.author, released: song.released, clock: song.clock,
      sids: [{ address: 0xd400, model: song.models[0] }, ...(song.sids === 2 ? [{ address: song.address2, model: song.models[1] }] : [])],
    });
  return {
    data, load: at, init: at, play: at + 3, end: b.end, start, size: bytes.length, codeSize: b.at('vars') + b.at('VARS') - at,
    rasterLines: m.time, source: b.source, warnings, rsid, songs: 1,
  };
}

/** all from the BASIC line on, with its load address */
function prgFile(mem: Uint8Array, end: number): Uint8Array {
  const out = new Uint8Array(end + 1 - 0x0801 + 2);
  out[0] = 0x01; out[1] = 0x08; out.set(mem.subarray(0x0801, end + 1), 2);
  return out;
}

/** Whether a C64 has room for the song and its player, from $1000 on. */
export function trkFits(song: TrkSong): boolean {
  try { build(trkCompile(song), 0x1000, 0xfb, 'none'); return true; } catch { return false; }
}

/** The song as a .sid file: a PSID whose play is called each frame, or with samples an RSID that starts itself. */
export const trkSidFile = (song: TrkSong, opts: Omit<TrkExportOptions, 'kind'> = {}): Uint8Array => trkExport(song, { ...opts, kind: 'sid' }).data;
/** The song as a PRG: RUN shows its texts on the screen and plays it. */
export const trkPrgFile = (song: TrkSong): Uint8Array => trkExport(song, { kind: 'prg' }).data;
