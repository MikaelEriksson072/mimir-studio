/* A snapshot of the debugger's whole C64 as a file (spec 10.6, the library's Snapshots): written as a VICE snapshot
 * (.vsf), the format Mimir opens already (vsf.ts, Sindri's vsfMachine), so that a snapshot kept in the library is
 * opened, analysed and debugged from as one saved in VICE is, and a snapshot VICE saved can lie beside it.
 *
 * What is written is the C64 itself, in the modules and at the places Mimir reads them (the layouts of x64sc, VICE
 * 3.x, snapshot format 2):
 *   C64MEM    port data, port direction, EXROM, GAME, the 64 KB of RAM
 *   MAINCPU   the cycle counter (8 bytes), A, X, Y, SP, PC, status
 *   CIA1/2    PRA, PRB, DDRA, DDRB, the timers, TOD, SDR, the interrupt mask, CRA, CRB, the latches, the flags
 *   VIC-II    the registers, where the beam is, the interrupt flags and line, the line buffer, VCBASE, VC, RC, VMLI,
 *             the border flip-flops, the sprites, the colour RAM
 *   SID       the 32 registers as last written
 * and one module of Mimir's own, MIMIR: the snapshot's name and where it was taken (the note), what Sindri's CIAs and
 * VIC count beyond what VICE's modules hold (a timer's start delay, the sprites' DMA as Sindri counts it), and the
 * picture the screen had (the frame as the VIC drew it, which the registers of one moment cannot say).
 *
 * Not written: the 1541 (its CPU, its memory, where its head is), the datasette, a cartridge, the keys held. A
 * snapshot is the C64 between two instructions; one taken while a loader of the program's own runs in the drive goes
 * on with a drive that was just switched on. VICE itself asks for more modules than these when it reads a snapshot
 * (its drives, the keyboard, the ports): the file is written for Mimir to read.
 * ===================================================================== */
import type { MachineState } from '@mimir/sindri';
import type { VicCarry } from './vic-beam';

const MAGIC = 'VICE Snapshot File\x1a';
const VERSION = 'VICE Version\x1a';
const HEADER = 22;
/** the module of Mimir's own */
export const MIMIR_MODULE = 'MIMIR';
/** where the VIC-II module has the colour RAM (snapshot format 2), and the sprites after it (12 bytes each) */
const COLOUR_RAM = 761, SPRITES = COLOUR_RAM + 0x400;

/** what a snapshot says of itself: its name, where the run stood (in words), the C64's time then (seconds since the
 *  program started), when it was taken (ms), the project, the file and the disk or tape it was taken with, and the
 *  program's build it was taken of (`build`: buildHash of the debugged program's bytes; an Assembler project's Debug
 *  goes on from it only while its sources build the same, asm-snapshot.ts) */
export interface SnapshotNote { name?: string; where?: string; seconds?: number; taken?: number; project?: string; file?: string; disk?: string; build?: string }

/** A whole C64 as it stands, for a file (AsmC64.fileParts): Sindri's machine state, the SID's registers, what the
 *  drawing VIC is in now (VicBeam.now), and the picture the screen has (null: none). */
export interface SnapshotParts {
  state: MachineState;
  sid: Uint8Array;
  vic: VicCarry;
  picture: { width: number; height: number; pixels: Uint8Array } | null;
}

/** what the MIMIR module of a snapshot holds */
export interface MimirSnapshot {
  note: SnapshotNote;
  /** the CIAs' fields as Sindri has them (numbers and flags by name; `tod` its four bytes) */
  cia: Record<string, unknown>[];
  /** the sprites' DMA as Sindri counts it */
  sprites: Record<string, unknown> | null;
  /** the picture the screen had: a C64 colour a pixel, row by row */
  picture: { width: number; height: number; pixels: Uint8Array } | null;
}

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const dword = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const put16 = (b: Uint8Array, at: number, v: number) => { b[at] = v & 0xff; b[at + 1] = (v >> 8) & 0xff; };
const put32 = (b: Uint8Array, at: number, v: number) => { b[at] = v & 0xff; b[at + 1] = (v >>> 8) & 0xff; b[at + 2] = (v >>> 16) & 0xff; b[at + 3] = (v >>> 24) & 0xff; };

/** a module: its name (16 bytes), version, size (the header included), then its bytes */
function module(name: string, major: number, minor: number, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEADER + body.length);
  for (let i = 0; i < name.length && i < 16; i++) out[i] = name.charCodeAt(i);
  out[16] = major; out[17] = minor; put32(out, 18, out.length);
  out.set(body, HEADER);
  return out;
}

/**
 * The picture's pixels (a colour 0-15 each) packed: the first byte says how. 1: runs, a byte each, the colour in its
 * low four bits and the run's length less one in the high four; 0: two pixels a byte, the first in the high four bits.
 * The shorter of the two is written (a screen of text and plain colours is runs; a dithered picture is not).
 */
export function packPixels(px: Uint8Array): Uint8Array {
  const runs: number[] = [1];
  for (let i = 0; i < px.length;) {
    const c = px[i] & 15;
    let n = 1;
    while (n < 16 && i + n < px.length && (px[i + n] & 15) === c) n++;
    runs.push(((n - 1) << 4) | c);
    i += n;
    if (runs.length > 1 + ((px.length + 1) >> 1)) break;
  }
  const half = 1 + ((px.length + 1) >> 1);
  if (runs.length <= half) return Uint8Array.from(runs);
  const out = new Uint8Array(half);
  for (let i = 0; i < px.length; i++) out[1 + (i >> 1)] |= (px[i] & 15) << (i & 1 ? 0 : 4);
  return out;
}

/** packPixels read back: `n` pixels (null: the bytes do not hold that many) */
export function unpackPixels(b: Uint8Array, n: number): Uint8Array | null {
  const out = new Uint8Array(n);
  if (!b.length) return null;
  if (b[0] === 0) {
    if (b.length < 1 + ((n + 1) >> 1)) return null;
    for (let i = 0; i < n; i++) out[i] = (b[1 + (i >> 1)] >> (i & 1 ? 0 : 4)) & 15;
    return out;
  }
  if (b[0] !== 1) return null;
  let at = 0;
  for (let i = 1; i < b.length && at < n; i++) { const len = (b[i] >> 4) + 1, c = b[i] & 15; out.fill(c, at, Math.min(n, at + len)); at += len; }
  return at >= n ? out : null;
}

const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** a note as it is kept: only what a note has, its texts no longer than a file name is */
export function snapshotNote(v: unknown): SnapshotNote {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>, n: SnapshotNote = {};
  for (const k of ['name', 'where', 'project', 'file', 'disk', 'build'] as const) { const t = str(o[k]); if (t != null) n[k] = t; }
  for (const k of ['seconds', 'taken'] as const) { const t = num(o[k]); if (t != null) n[k] = t; }
  return n;
}

/** an object's numbers and flags by name (what a CIA of Sindri's counts with), its `tod` as four numbers */
function plain(o: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (v instanceof Uint8Array && v.length <= 8) out[k] = [...v];
    else if (Array.isArray(v) && v.length <= 8 && v.every(x => typeof x === 'number')) out[k] = v.slice();
  }
  return out;
}

/** the MIMIR module's bytes: the length of its JSON and the JSON, the length of the packed picture and the picture */
function mimirBody(p: SnapshotParts, note: SnapshotNote): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify({
    version: 1, app: 'Mimir Studio', note: snapshotNote(note),
    cia: p.state.cia.map(plain), sprites: p.state.vic.sprites ? plain(p.state.vic.sprites) : null,
    picture: p.picture ? { width: p.picture.width, height: p.picture.height } : null,
  }));
  const pic = p.picture ? packPixels(p.picture.pixels) : new Uint8Array(0);
  const out = new Uint8Array(8 + json.length + pic.length);
  put32(out, 0, json.length); out.set(json, 4);
  put32(out, 4 + json.length, pic.length); out.set(pic, 8 + json.length);
  return out;
}

/** The C64 `p` as a snapshot file (.vsf), with its note. */
export function writeSnapshot(p: SnapshotParts, note: SnapshotNote = {}): Uint8Array {
  const s = p.state;
  const head = new Uint8Array(37);
  for (let i = 0; i < MAGIC.length; i++) head[i] = MAGIC.charCodeAt(i);
  head[19] = 2; head[20] = 0;
  'C64SC'.split('').forEach((c, i) => { head[21 + i] = c.charCodeAt(0); });

  const cpu = new Uint8Array(8 + 7 + 13);
  put32(cpu, 0, s.cycles >>> 0); put32(cpu, 4, Math.floor(s.cycles / 0x100000000));
  cpu[8] = s.cpu.a; cpu[9] = s.cpu.x; cpu[10] = s.cpu.y; cpu[11] = s.cpu.s; put16(cpu, 12, s.cpu.pc); cpu[14] = s.cpu.p;

  const mem = new Uint8Array(4 + 0x10000);
  mem[0] = s.port; mem[1] = s.ddr; mem[2] = 1; mem[3] = 1;
  mem.set(s.ram.subarray(0, 0x10000), 4);

  const cia = (c: MachineState['cia'][0]) => {
    const b = new Uint8Array(64);
    b[0] = c.pra; b[1] = c.prb; b[2] = c.ddra; b[3] = c.ddrb;
    put16(b, 4, c.ta); put16(b, 6, c.tb);
    b.set(c.tod.subarray(0, 4), 8);
    b[12] = c.sdr; b[13] = c.mask & 0x1f; b[14] = c.cra; b[15] = c.crb;
    put16(b, 16, c.tal); put16(b, 18, c.tbl); b[20] = c.icr & 0x1f;
    return b;
  };

  const v = new Uint8Array(SPRITES + 8 * 12), z = p.vic, sp = z.sprites;
  v[0] = 0;
  v.set(s.vic.regs.subarray(0, 0x40), 1);
  put32(v, 65, s.vic.lineCycle); put32(v, 73, s.vic.line); v[77] = 0; v[78] = s.vic.flags & 0x0f; put32(v, 79, s.vic.compare);
  v.set(z.vmlCode.subarray(0, 40), 84);
  for (let i = 0; i < 40; i++) v[124 + i] = z.vmlColor[i] & 0x0f;
  v[693] = z.den ? 1 : 0; put32(v, 697, z.display ? 0 : 1);
  put32(v, 701, z.vcbase ?? 0); put32(v, 705, z.vc ?? 0); put32(v, 709, z.rc & 7); put32(v, 713, z.vmli ?? 0);
  put32(v, 748, sp?.display ?? 0); v[752] = sp?.dma ?? 0;
  v[757] = z.vborder ? 1 : 0; v[759] = z.mainBorder ? 1 : 0;
  for (let i = 0; i < 0x400; i++) v[COLOUR_RAM + i] = s.color[i] & 0x0f;
  if (sp) for (let i = 0; i < 8; i++) {
    const o = SPRITES + 12 * i;
    put32(v, o, sp.data[i] & 0xffffff); v[o + 4] = sp.mc[i] & 63; v[o + 5] = sp.mcBase[i] & 63; v[o + 6] = sp.ptr[i]; v[o + 7] = (sp.exp >> i) & 1;
    put32(v, o + 8, s.vic.regs[2 * i] | ((s.vic.regs[0x10] >> i) & 1) << 8);
  }

  const sid = new Uint8Array(4 + 0x20);
  sid[0] = 1; sid[3] = 1;
  sid.set(p.sid.subarray(0, 0x20), 4);

  const parts = [head, module('MAINCPU', 1, 1, cpu), module('C64MEM', 0, 1, mem), module('CIA1', 2, 2, cia(s.cia[0])), module('CIA2', 2, 2, cia(s.cia[1])),
    module('SID', 1, 4, sid), module('VIC-II', 1, 3, v), module(MIMIR_MODULE, 1, 0, mimirBody(p, note))];
  const out = new Uint8Array(parts.reduce((n, x) => n + x.length, 0));
  let at = 0;
  for (const x of parts) { out.set(x, at); at += x.length; }
  return out;
}

/** where the module `name` of a snapshot's bytes is: its data's start and size (null: none, or not a snapshot) */
function moduleAt(b: Uint8Array, name: string): { at: number; size: number } | null {
  if (b.length < 37 || text(b, 0, MAGIC.length) !== MAGIC) return null;
  let p = 37;
  if (text(b, p, VERSION.length) === VERSION) p += VERSION.length + 8;
  while (p + HEADER <= b.length) {
    const size = dword(b, p + 18);
    if (size < HEADER || p + size > b.length) return null;
    if (text(b, p, 16).replace(/\0.*$/s, '') === name) return { at: p + HEADER, size: size - HEADER };
    p += size;
  }
  return null;
}

/** What a snapshot Mimir wrote says in its own module (null: the file has none: a snapshot of VICE's, or no snapshot). */
export function readMimirSnapshot(vsf: Uint8Array): MimirSnapshot | null {
  const m = moduleAt(vsf, MIMIR_MODULE);
  if (!m || m.size < 8) return null;
  const n = dword(vsf, m.at);
  if (n > m.size - 8) return null;
  let o: Record<string, unknown>;
  try { o = JSON.parse(new TextDecoder().decode(vsf.subarray(m.at + 4, m.at + 4 + n))) as Record<string, unknown>; } catch { return null; }
  if (!o || typeof o !== 'object') return null;
  const picLen = dword(vsf, m.at + 4 + n), picAt = m.at + 8 + n;
  const size = o.picture as { width?: unknown; height?: unknown } | null | undefined;
  const w = num(size?.width), h = num(size?.height);
  let picture: MimirSnapshot['picture'] = null;
  if (w && h && Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w * h <= 0x100000 && picLen > 0 && picAt + picLen <= m.at + m.size) {
    const pixels = unpackPixels(vsf.subarray(picAt, picAt + picLen), w * h);
    if (pixels) picture = { width: w, height: h, pixels };
  }
  const rec = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
  return { note: snapshotNote(o.note), cia: Array.isArray(o.cia) ? o.cia.filter(rec).slice(0, 2) : [], sprites: rec(o.sprites) ? o.sprites : null, picture };
}

/** a snapshot's note (a snapshot of VICE's: none of it) */
export const snapshotNoteOf = (vsf: Uint8Array): SnapshotNote => readMimirSnapshot(vsf)?.note ?? {};

/** The snapshot `vsf` with another note (its name changed): the rest as it is. A snapshot of VICE's is left as it is. */
export function withSnapshotNote(vsf: Uint8Array, note: SnapshotNote): Uint8Array {
  const m = moduleAt(vsf, MIMIR_MODULE);
  if (!m || m.size < 8) return vsf;
  const n = dword(vsf, m.at);
  if (n > m.size - 8) return vsf;
  let o: Record<string, unknown>;
  try { o = JSON.parse(new TextDecoder().decode(vsf.subarray(m.at + 4, m.at + 4 + n))) as Record<string, unknown>; } catch { return vsf; }
  const json = new TextEncoder().encode(JSON.stringify({ ...o, note: snapshotNote({ ...snapshotNote(o.note), ...note }) }));
  const rest = vsf.subarray(m.at + 4 + n, m.at + m.size);
  const body = new Uint8Array(4 + json.length + rest.length);
  put32(body, 0, json.length); body.set(json, 4); body.set(rest, 4 + json.length);
  const out = new Uint8Array(vsf.length - m.size + body.length);
  out.set(vsf.subarray(0, m.at), 0);
  put32(out, m.at - 4, HEADER + body.length);
  out.set(body, m.at);
  out.set(vsf.subarray(m.at + m.size), m.at + body.length);
  return out;
}

/**
 * A machine read from a snapshot (Sindri's vsfMachine) with what the snapshot's MIMIR module has more of it: the CIAs'
 * fields VICE's module has no place for, and the sprites' DMA as Sindri counts it. Only fields a CIA of this Mimir has,
 * with values of their kind, are taken: a snapshot of another version's goes on from what VICE's modules say.
 */
export function withMimirState(s: MachineState, vsf: Uint8Array): MachineState {
  const m = readMimirSnapshot(vsf);
  if (!m) return s;
  s.cia.forEach((c, i) => {
    const saved = m.cia[i], mine = c as unknown as Record<string, unknown>;
    if (!saved) return;
    for (const [k, val] of Object.entries(saved)) {
      const now = mine[k];
      if (k === 'tod') { if (Array.isArray(val) && val.length === 4 && val.every(x => Number.isInteger(x) && x >= 0 && x < 256)) c.tod.set(val as number[]); }
      else if ((typeof now === 'number' && typeof val === 'number' && Number.isFinite(val)) || (typeof now === 'boolean' && typeof val === 'boolean')) mine[k] = val;
    }
  });
  const sp = m.sprites;
  if (sp && typeof sp.on === 'number' && typeof sp.before === 'number') {
    const list = (x: unknown) => (Array.isArray(x) && x.length === 8 && x.every(y => Number.isInteger(y)) ? (x as number[]).map(y => y & 63) : undefined);
    const base = list(sp.base), mc = list(sp.mc);
    s.vic.sprites = { on: sp.on & 0xff, before: sp.before & 0xff, ...(typeof sp.flop === 'number' ? { flop: sp.flop & 0xff } : {}), ...(base ? { base } : {}), ...(mc ? { mc } : {}), ...(typeof sp.next === 'number' ? { next: sp.next } : {}) };
  }
  return s;
}
