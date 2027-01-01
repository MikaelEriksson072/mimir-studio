/* A .sid listened to (spec 10.10): the tune's init and play run, and the registers of its SIDs kept after each frame.
 * What import-sid.ts makes a song of.
 *
 * Two ways to run it. A tune with a play routine is called on a bare 6510, as often as its file or its timer says, which
 * takes a second or two for minutes of music. A tune with none (play 0, an RSID) starts an interrupt of its own: it
 * runs in Sindri's C64, and the frames are cut where its interrupt is quiet.
 *
 * A frame is a step of the tracker: a fiftieth of a second, or a sixtieth for a tune called that often. A tune called
 * several times a frame is heard at the end of each frame, and how often its gates went on between two of them is kept
 * beside the registers. On the bare 6510 the memory is compared as it goes: when all of it is as it was after an
 * earlier frame, the tune goes round from there, and the rest is known. The whole C64 takes some four seconds for a minute
 * of music: there it is asked every half minute whether that is enough (import-end.ts).
 */
import { C64, Cpu, POWER_ON, standInRoms, type Bus } from '@mimir/sindri';
import { parsePsid, type PsidInfo } from '../c64/psid';
import type { SidModel } from '../c64/sid-chip';
import { SidEnvelopes } from '../c64/sid-envelope';
import { h4 } from '../util/hex';

export interface TrkRecordOptions {
  /** the song of the file, 1 for the first (left out: the one the file starts with) */
  song?: number;
  /** how long to listen at most: 600 seconds unless it is said, and never more. It is over before that where the memory says
   *  that the tune goes round */
  seconds?: number;
  /** asked every half minute of a tune that plays in the whole C64: whether what was heard of it so far is enough */
  enough?: (heard: TrkRecording) => boolean;
  /** a row of registers for each call of play in place of each frame (a tune with a play routine alone) */
  calls?: boolean;
}
export interface TrkRecording {
  /** the rows of `regs` */
  frames: number;
  /** rows a second */
  rate: number;
  /** calls of play a frame (0: the tune has an interrupt of its own) */
  callsPerFrame: number;
  /** the C64 whose frames these are: 1/50 s or 1/60 */
  clock: 'pal' | 'ntsc';
  /** the cycles a second of the C64 it was heard on: what its frequencies are for (a tune called sixty times a second on
   *  a PAL C64 has the frames of the one and the pitch of the other) */
  hz: number;
  /** the SIDs' addresses and models, one or two */
  sids: { address: number; model: SidModel }[];
  /** for each SID the 25 registers after each row, one row after another */
  regs: Uint8Array[];
  /** for each SID and row three bytes: how often each voice's gate went on since the row before */
  gates: Uint8Array[];
  /** for each SID and row three bytes: how far each voice's envelope was taken up by attacks since the row before, 0-255 */
  rises: Uint8Array[];
  /** for each SID and row three bytes: how loud each voice's envelope is, 0-255, by the cycles its registers are written in:
   *  the mean of four places in the row */
  levels: Uint8Array[];
  /** the most writes to the volume register in a second: more than a few hundred are samples */
  volumeWrites: number;
  /** the tune's memory was the same after row `to` as after `from`: it goes round */
  loop: { from: number; to: number } | null;
  /** why it stopped before its time (null: it did not) */
  stop: string | null;
  /** the song that was played (1: the first), and what the file says of itself */
  song: number; songs: number;
  title: string; author: string; released: string;
}

/** What the header of a .sid says of the C64 it is for: its version, clock, SIDs, and whether it is something other
 *  than a program. */
export function trkSidHeader(u8: Uint8Array): { version: number; clock: 'pal' | 'ntsc' | 'both' | 'unknown'; sids: { address: number; model: SidModel }[]; third: boolean; speed: number; mus: boolean; basic: boolean } {
  const be = (o: number) => (u8[o] << 8) | u8[o + 1], version = be(4), rsid = u8[0] === 0x52, flags = version >= 2 ? be(0x76) : 0;
  const model = (bits: number, or: SidModel): SidModel => (bits === 1 ? 6581 : bits === 2 || bits === 3 ? 8580 : or);
  const first = model((flags >> 4) & 3, 8580), sids: { address: number; model: SidModel }[] = [{ address: 0xd400, model: first }];
  const good = (b: number) => (b & 1) === 0 && ((b >= 0x42 && b <= 0x7e) || (b >= 0xe0 && b <= 0xfe));
  if (version >= 3 && good(u8[0x7a])) sids.push({ address: 0xd000 | (u8[0x7a] << 4), model: model((flags >> 6) & 3, first) });
  return {
    version, sids, third: version >= 4 && good(u8[0x7b]), clock: (['unknown', 'pal', 'ntsc', 'both'] as const)[(flags >> 2) & 3],
    speed: ((u8[0x12] << 24) | (u8[0x13] << 16) | (u8[0x14] << 8) | u8[0x15]) >>> 0, mus: !rsid && (flags & 1) === 1, basic: rsid && (flags & 2) === 2,
  };
}

const PAL = { clock: 985_248, frame: 312 * 63 }, NTSC = { clock: 1_022_727, frame: 263 * 65 };
/** where the calls on the bare 6510 return to: an address that is never code */
const TRAP = 0xfff0;
/** the cycles init and a call of play may take */
const INIT_CYCLES = 8_000_000, PLAY_CYCLES = 80_000;
/** the KERNAL's ends of an interrupt: a play routine that was an interrupt's may leave through them */
const EXITS = new Set([0xea31, 0xea7e, 0xea81, 0xfebc]);

/** The registers of a tune's SIDs, frame by frame. Throws, in a sentence, when there is nothing to hear. */
export function trkRecordSid(sid: Uint8Array, o: TrkRecordOptions = {}): TrkRecording {
  if (sid.length < 0x7c) throw new Error('This is not a .sid file: it is too short');
  let info: PsidInfo;
  try { info = parsePsid(sid); } catch { throw new Error('This is not a .sid file'); }
  const head = trkSidHeader(sid);
  if (head.mus) throw new Error('This .sid holds data for Compute!\'s Sidplayer and no player of its own: it cannot be played by itself');
  if (head.basic) throw new Error('This .sid is a BASIC program: it needs a C64 with its ROMs to be played');
  if (!info.data.length || info.location < 2) throw new Error('This .sid holds no program');
  const seconds = Math.max(1, Math.min(600, Number.isFinite(o.seconds) ? o.seconds! : 600));
  const songs = Math.max(1, info.songs), song = Math.max(1, Math.min(songs, Math.round(o.song ?? (info.startSong || 1)) || 1));
  const told = (r: Heard): TrkRecording => ({
    frames: r.frames, rate: r.rate, callsPerFrame: r.callsPerFrame, clock: r.clock, hz: r.hz, sids: head.sids, regs: r.regs, gates: r.gates, rises: r.rises, levels: r.levels, volumeWrites: r.volumeWrites,
    loop: r.loop, stop: r.stop, song, songs, title: info.name.trim(), author: info.author.trim(), released: info.released.trim(),
  });
  let r: Heard | null = null, why = '';
  if (info.play) {
    r = bare(info, head, song - 1, seconds, o.calls === true);
    if (!r.wrote) { why = r.stop ?? ''; r = null; }
  }
  if (!r) {
    const own = inC64(info, head, song - 1, seconds, o.enough ? h => o.enough!(told(h)) : null);
    if (own.wrote) r = own; else why = why || own.stop || '';
  }
  if (!r) throw new Error(`There is nothing to take from this .sid: ${why || 'song ' + song + ' writes nothing to the SID'}`);
  return told(r);
}

interface Heard { frames: number; rate: number; callsPerFrame: number; clock: 'pal' | 'ntsc'; hz: number; regs: Uint8Array[]; gates: Uint8Array[]; rises: Uint8Array[]; levels: Uint8Array[]; volumeWrites: number; loop: { from: number; to: number } | null; stop: string | null; wrote: boolean }
type Head = ReturnType<typeof trkSidHeader>;

/** the registers as they are written, and the rows kept of them */
class Rows {
  readonly now: Uint8Array[]; readonly on: Uint8Array[];
  readonly regs: Uint8Array[]; readonly gates: Uint8Array[]; readonly rises: Uint8Array[]; readonly levels: Uint8Array[];
  private readonly env: SidEnvelopes[];
  /** the places in which the levels are taken, four in a row: how many are done, and what they are together in this row */
  private places = 0; private readonly sums: Uint16Array[];
  n = 0; wrote = false;
  /** `frame`: the cycles of a row. `from`: the one from which the first row's writes come */
  constructor(sids: number, private readonly rows: number, private readonly frame = 0, private readonly from = 0) {
    const make = (k: number) => Array.from({ length: sids }, () => new Uint8Array(k));
    this.now = make(25); this.on = make(3); this.regs = make(25 * rows); this.gates = make(3 * rows); this.rises = make(3 * rows); this.levels = make(3 * rows);
    this.env = this.now.map(() => new SidEnvelopes());
    this.sums = this.now.map(() => new Uint16Array(3));
  }
  /** the levels up to a cycle */
  private hear(to: number): void {
    for (; this.frame && this.places < this.rows * 4; this.places++) {
      const at = this.from + (this.places + 1) * this.frame / 4, row = this.places >> 2;
      if (at > to) return;
      this.env.forEach((e, s) => {
        const x = this.sums[s];
        e.run(at);
        for (let v = 0; v < 3; v++) { x[v] += e.level[v]; if ((this.places & 3) === 3) { this.levels[s][row * 3 + v] = Math.round(x[v] / 4); x[v] = 0; } }
      });
    }
  }
  /** `at`: the cycle it is made in, from the first row's start */
  write(s: number, r: number, v: number, at: number): void {
    if (r > 0x18) return;
    this.hear(at);
    this.env[s].write(r, v, at);
    const now = this.now[s];
    if (r === 4 || r === 11 || r === 18) { const k = (r - 4) / 7; if (v & 1 && !(now[r] & 1) && this.on[s][k] < 255) this.on[s][k]++; }
    // (the registers put to zero are no music)
    if (v && r !== 0x18) this.wrote = true;
    now[r] = v;
  }
  /** a row is over, at this cycle */
  keep(at: number): void {
    this.hear(at);
    this.now.forEach((x, s) => {
      const e = this.env[s];
      e.run(at);
      this.regs[s].set(x, this.n * 25); this.gates[s].set(this.on[s], this.n * 3); this.rises[s].set(e.risen, this.n * 3);
      this.on[s].fill(0); e.fresh();
    });
    this.n++;
  }
  done(rows = this.n): { regs: Uint8Array[]; gates: Uint8Array[]; rises: Uint8Array[]; levels: Uint8Array[]; frames: number } {
    const three = (a: Uint8Array[]) => a.map(x => x.slice(0, rows * 3));
    this.hear(this.from + rows * this.frame);
    return { frames: rows, regs: this.regs.map(x => x.slice(0, rows * 25)), gates: three(this.gates), rises: three(this.rises), levels: three(this.levels) };
  }
}

/** which SID an address is a register of, -1: none. The first is mirrored through $d400-$d7ff where the second is not. */
function sidAt(a: number, sids: Head['sids']): number {
  if (sids.length > 1 && (a & 0xffe0) === sids[1].address) return 1;
  return a >= 0xd400 && a < 0xd800 ? 0 : -1;
}

/** How many calls of a player make a frame of the tracker, and which C64's: the frame of 1/50 s or 1/60 that is the
 *  nearest, one of the file's own C64 (`ntsc`) first. null: they make neither. */
function framing(perSecond: number, ntsc: boolean): { calls: number; clock: 'pal' | 'ntsc' } | null {
  let best: { calls: number; clock: 'pal' | 'ntsc' } | null = null, least = Infinity;
  for (let calls = 1; calls <= 16; calls++) for (const [clock, c] of [['pal', PAL], ['ntsc', NTSC]] as const) {
    const off = Math.abs(perSecond / calls / (c.clock / c.frame) - 1), cost = off + ((clock === 'ntsc') === ntsc ? 0 : 0.02) + calls * 1e-4;
    if (off < 0.05 && cost < least) { least = cost; best = { calls, clock }; }
  }
  return best;
}

/** a tune with a play routine, called on a bare 6510. `first`: what its timer is known to be set to */
function bare(info: PsidInfo, head: Head, song: number, seconds: number, everyCall: boolean, first = -1): Heard {
  const mem = new Uint8Array(0x10000), io = new Uint8Array(0x1000), sids = head.sids;
  const ntsc = head.clock === 'ntsc', timing = ntsc ? NTSC : PAL;
  mem[0] = 0x2f; mem[0x2a6] = ntsc ? 0 : 1;
  mem[0x314] = 0x31; mem[0x315] = 0xea;
  mem.set(info.data.subarray(0, 0x10000 - info.location), info.location);
  const end = info.location + info.data.length;
  // (the port as a player of .sid files sets it: what the routine lies under is switched off)
  const portFor = (a: number) => (a < 0xa000 ? 0x37 : a < 0xd000 ? 0x36 : a >= 0xe000 ? 0x35 : 0x34);
  // all of memory as a number, kept up with each write: two mixes of 32 bits
  let h1 = 0, h2 = 0, raster = 0, noise = 0x7ffff8, timer = -1, volume = 0;
  const mix = (a: number, v: number, k: number) => { let x = Math.imul((a << 8 | v) + 1, k); x ^= x >>> 15; x = Math.imul(x, 0x2c1b3c6d); return x ^ (x >>> 13); };
  const rows = new Rows(sids.length, 1);
  // the cycle a call was made in, and the one it is at
  let began = 0, now = 0;
  const seen = () => { const p = mem[1] | (~mem[0] & 7); return { io: (p & 4) !== 0 && (p & 3) !== 0, kernal: (p & 2) !== 0, basic: (p & 3) === 3 }; };
  let see = seen();
  const bus: Bus = {
    read(a) {
      if (a >= 0xd000 && a < 0xe000 && see.io) {
        if (a === 0xd012) return (raster = (raster + 1) % timing.frame) & 0xff;
        if (a === 0xd011) return ((raster >> 1) & 0x80) | 0x1b;
        if ((a & 0xfc1f) === 0xd41b) { for (let k = 0; k < 8; k++) noise = ((noise << 1) | (((noise >> 22) ^ (noise >> 17)) & 1)) & 0x7fffff; return (noise >> 15) & 0xff; }
        if (a >= 0xdc04 && a < 0xdc08) return (raster = (raster + 1) % timing.frame) * 37 & 0xff;
        return a >= 0xd800 && a < 0xdc00 ? io[a & 0xfff] : 0;
      }
      return mem[a];
    },
    write(a, v) {
      if (a >= 0xd000 && a < 0xe000 && see.io) {
        const s = sidAt(a, sids);
        if (s >= 0) { if (s === 0 && (a & 0x1f) === 0x18) volume++; rows.write(s, a & 0x1f, v, now); return; }
        io[a & 0xfff] = v;
        if (a === 0xdc04 || a === 0xdc05) timer = io[0xc04] | (io[0xc05] << 8);
        return;
      }
      // (what calls leave on the stack does not count; its lower part is memory like any other)
      if (a < 0x1c0 || a > 0x1ff) { h1 = (h1 - mix(a, mem[a], 0x9e3779b1) + mix(a, v, 0x9e3779b1)) | 0; h2 = (h2 - mix(a, mem[a], 0x85ebca77) + mix(a, v, 0x85ebca77)) | 0; }
      mem[a] = v;
      if (a < 2) see = seen();
    },
    // (a routine of a ROM that is not here does nothing)
    fetch: a => (a >= 0xe000 && see.kernal && !(info.location <= a && a < end) && !mem[a] ? 0x60 : mem[a]),
  };
  const cpu = new Cpu(bus);
  const call = (at: number, a: number, budget: number): string | null => {
    cpu.s = 0xfd; cpu.pc = at; cpu.a = a; cpu.x = a; cpu.y = a; cpu.i = 1; cpu.d = 0;
    mem[0x1fe] = (TRAP - 1) & 0xff; mem[0x1ff] = (TRAP - 1) >> 8;
    mem[1] = portFor(at); see = seen();
    for (let c = 0; cpu.pc !== TRAP;) {
      if (c >= budget) return 'does not come back';
      const pc = cpu.pc;
      now = began + c;
      if (EXITS.has(pc) && see.kernal && !mem[pc]) return null;
      c += cpu.step();
      if (cpu.jammed) return `stops the CPU at $${h4(pc)}`;
      if (cpu.lastOp === 0x00) return `runs into bytes that are no code at $${h4(pc)}`;
      if (cpu.lastOp === 0x40) return null;
    }
    return null;
  };
  const none = (stop: string): Heard => ({ frames: 0, rate: 0, callsPerFrame: 1, clock: 'pal', hz: PAL.clock, regs: [], gates: [], rises: [], levels: [], volumeWrites: 0, loop: null, stop, wrote: false });
  let stop = call(info.init, song, INIT_CYCLES);
  if (stop) return none(`its init ${stop}`);
  // how often play is called: each frame, or as the timer has it that the file says it goes by
  const byTimer = ((head.speed >>> Math.min(31, song)) & 1) === 1;
  let period = timing.frame;
  if (first > 0) timer = first;
  if (byTimer) period = timer > 0 ? timer + 1 : ntsc ? 0x4296 : 0x4026;
  if (period < 400 || period > timing.frame * 4) period = timing.frame;
  const perSecond = timing.clock / period, whole = framing(perSecond, ntsc), clock = whole?.clock ?? (ntsc ? 'ntsc' : 'pal');
  const rate = whole ? perSecond / whole.calls : timing.clock / timing.frame, perFrame = whole?.calls ?? perSecond / rate;
  const each = everyCall ? 1 : perFrame, frames = Math.ceil(seconds * (everyCall ? perSecond : rate));
  const all = new Rows(sids.length, frames, each * period);
  // (what init wrote stands before the first call)
  all.now.forEach((x, s) => x.set(rows.now[s])); all.on.forEach((x, s) => x.set(rows.on[s]));
  all.wrote = rows.wrote;
  for (let s = 0; s < sids.length; s++) for (let r = 0; r < 0x19; r++) all.write(s, r, rows.now[s][r], 0);
  rows.write = (s, r, v, at) => all.write(s, r, v, at);
  const known = new Map<number, number>();
  let loop: { from: number; to: number } | null = null, due = 0, calls = 0, most = 0, since = 0;
  volume = 0;
  for (let f = 0; f < frames; f++) {
    for (due += each; due >= 1 - 1e-9; due--) {
      raster = 0; began = calls++ * period;
      stop = call(info.play, 0, PLAY_CYCLES);
      if (stop) break;
      // (a player that sets its timer when it is first called: from the start again, with that)
      if (byTimer && !f && first < 0 && timer > 0 && timer + 1 !== period) return bare(info, head, song, seconds, everyCall, timer);
    }
    if (stop) { stop = `its play routine ${stop} at ${Math.floor(f / rate / 60)}:${String(Math.floor(f / rate) % 60).padStart(2, '0')}`; break; }
    all.keep(Math.round((f + 1) * each * period));
    if ((f + 1) % Math.round(rate) === 0) { most = Math.max(most, volume - since); since = volume; }
    // (the SID's registers and what the noise gives are part of what it goes on from)
    let r1 = h1, r2 = h2 ^ Math.round(due * 4096);
    for (let s = 0; s < sids.length; s++) for (let r = 0; r < 25; r++) { r1 = (r1 + mix(0x10000 + s * 32 + r, all.now[s][r], 0x9e3779b1)) | 0; r2 = (r2 + mix(0x10000 + s * 32 + r, all.now[s][r], 0x85ebca77)) | 0; }
    const key = (r1 >>> 0) * 0x200000 + ((r2 ^ noise) & 0x1fffff), was = known.get(key);
    if (was !== undefined) { loop = { from: was + 1, to: f + 1 }; break; }
    known.set(key, f);
  }
  // (it went round before a second was over)
  if (loop && !most) most = Math.round(volume * rate / all.n);
  return { ...all.done(), rate: everyCall ? perSecond : rate, callsPerFrame: perFrame, clock, hz: timing.clock, volumeWrites: Math.max(most, volume - since), loop, stop, wrote: all.wrote && all.n > 0 };
}

/** a tune that starts an interrupt of its own, in Sindri's C64. `enough`: whether what was heard so far is */
function inC64(info: PsidInfo, head: Head, song: number, seconds: number, enough: ((heard: Heard) => boolean) | null): Heard {
  const m = new C64(standInRoms()), sids = head.sids, end = Math.min(0x10000, info.location + info.data.length);
  const none = (stop: string): Heard => ({ frames: 0, rate: 0, callsPerFrame: 0, clock: 'pal', hz: PAL.clock, regs: [], gates: [], rises: [], levels: [], volumeWrites: 0, loop: null, stop, wrote: false });
  // the C64 as it is at READY, as far as a tune looks: its vectors, and the KERNAL's timer interrupt sixty times a second
  m.ram.set(POWER_ON);
  m.ram.fill(0, 0x0002, 0x0100); m.ram.fill(0, 0x0200, 0x0400);
  m.ram[0x02a6] = 1;
  const word = (a: number, v: number) => { m.ram[a] = v & 0xff; m.ram[a + 1] = v >> 8; };
  word(0x0314, 0xea31); word(0x0316, 0xfe66); word(0x0318, 0xfe47); word(0x0328, 0xf6ed);
  m.write(0xdc02, 0xff); m.write(0xdc03, 0x00); m.write(0xd011, 0x1b); m.write(0xd016, 0x08); m.write(0xd018, 0x15);
  m.write(0xdc04, 0x25); m.write(0xdc05, 0x40); m.write(0xdc0d, 0x81); m.write(0xdc0e, 0x11);
  m.ram.set(info.data.subarray(0, end - info.location), info.location);
  // init is called from a place the tune does not fill, and the interrupts are let in once it is back
  const at = [0x0340, 0x0100, 0x07f0, 0xcff0, 0x9ff0].find(a => a + 12 <= info.location || a >= end) ?? 0x0340;
  m.ram.set([0x20, info.init & 0xff, info.init >> 8, 0x58, 0x4c, (at + 4) & 0xff, (at + 4) >> 8], at);
  m.cpu.pc = at; m.cpu.s = 0xf6; m.cpu.i = 1; m.cpu.a = m.cpu.x = m.cpu.y = song;
  // the writes: the cycle each is made in, which SID and register, the value
  let n = 0, cyc = new Float64Array(1 << 16), what = new Uint16Array(1 << 16);
  const wrote = (s: number, r: number, v: number, cycle: number) => {
    if (r > 0x18) return;
    if (n === cyc.length) { const a = new Float64Array(n * 2), b = new Uint16Array(n * 2); a.set(cyc); b.set(what); cyc = a; what = b; }
    cyc[n] = cycle; what[n++] = (s << 13) | (r << 8) | v;
  };
  m.onSidWrite = (r, v, cycle) => wrote(0, r, v, cycle);
  if (sids.length > 1) {
    const base = sids[1].address, write = m.write.bind(m);
    m.write = (a: number, v: number) => {
      const p = m.port | (~m.ddr & 7);
      if ((a & 0xffe0) === base && (p & 4) && (p & 3)) wrote(1, a & 0x1f, v, m.cycles); else write(a, v);
    };
  }
  const start = m.cycles, until = start + seconds * PAL.clock, cpu = m.cpu;
  let stop: string | null = null, ask = start + 60 * PAL.clock;
  while (m.cycles < until) {
    if (enough && m.cycles >= ask) {
      ask += 30 * PAL.clock;
      const so = heardIn64(cyc, what, n, start, m.cycles, head, null);
      if (so.wrote && enough(so)) return so;
    }
    const iWas = cpu.i, pc = cpu.pc;
    m.dmaWait();
    const c = cpu.step();
    m.icount++;
    if (cpu.jammed) { stop = pc >= 0xa000 && m.peek(pc) !== m.ram[pc] ? `it needs the C64's ROM (at $${h4(pc)})` : `it stops the CPU at $${h4(pc)}`; break; }
    m.advance(c);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
    // (nothing for ten seconds: it will not play)
    if (!n && m.cycles - start > 10 * PAL.clock) { stop = 'it writes nothing to the SID in ten seconds'; break; }
  }
  return n ? heardIn64(cyc, what, n, start, m.cycles, head, stop) : none(stop ?? 'it writes nothing to the SID');
}

/** The rows of a tune that ran in the C64 from `start` to `end`. Its `n` writes: the cycle each was made in, and which SID,
 *  register and value. */
function heardIn64(cyc: Float64Array, what: Uint16Array, n: number, start: number, end: number, head: Head, stop: string | null): Heard {
  const sids = head.sids;
  // the volume register written over and over is samples: they say nothing of when the player runs
  const secs = Math.ceil((end - start) / PAL.clock) + 1, vol = new Int32Array(secs);
  for (let i = 0; i < n; i++) if ((what[i] >> 8) === 0x18) vol[Math.floor((cyc[i] - start) / PAL.clock)]++;
  const volumeWrites = vol.reduce((a, b) => Math.max(a, b), 0), digi = volumeWrites > 1000;
  // the player's calls: writes with a pause before them
  const calls: number[] = [];
  let last = -1e9;
  for (let i = 0; i < n; i++) {
    if (digi && (what[i] >> 8) === 0x18) continue;
    if (cyc[i] - last > 1500) calls.push(cyc[i]);
    last = cyc[i];
  }
  const gaps = calls.slice(1).map((c, i) => c - calls[i]).sort((a, b) => a - b), mid = gaps.length ? gaps[gaps.length >> 1] : PAL.frame;
  // (the mean of those that are about as long as the middle one: what they are off by adds up over minutes. A tune that
  // goes by the picture is off by nothing, and on an NTSC C64 has that one's frames)
  const like = gaps.filter(g => Math.abs(g - mid) < mid * 0.03), mean = like.length ? like.reduce((a, b) => a + b, 0) / like.length : PAL.frame;
  const ntsc = head.clock === 'ntsc', whole = framing(PAL.clock / mean, false), long = mean * (whole?.calls ?? 1), picture = !whole || Math.abs(long - PAL.frame) < 2;
  const frame = picture ? PAL.frame : long, hz = ntsc ? NTSC.clock : PAL.clock, clock = picture ? ntsc ? 'ntsc' : 'pal' : whole.clock;
  // the frames are cut in the longest pause
  const bins = new Int32Array(64);
  for (let i = 0; i < n; i++) if (!(digi && (what[i] >> 8) === 0x18)) bins[Math.floor(((cyc[i] - start) % frame) / frame * 64) & 63]++;
  const few = n / 64 / 50;
  let best = 0, len = 0;
  for (let b = 0; b < 64; b++) { let k = 0; while (k < 64 && bins[(b + k) & 63] <= few) k++; if (k > len) { len = k; best = b; } }
  const cut = start + ((best + len / 2) % 64) * frame / 64, frames = Math.max(1, Math.floor((end - cut) / frame));
  // (the row's first writes come when half of that pause is over)
  const rows = new Rows(sids.length, frames, frame, cut - start + Math.max(0, len / 2 - 1) * frame / 64);
  let i = 0;
  for (let f = 0; f < frames; f++) {
    for (const to = cut + (f + 1) * frame; i < n && cyc[i] < to; i++) rows.write(what[i] >> 13, (what[i] >> 8) & 31, what[i] & 255, cyc[i] - start);
    rows.keep(cut - start + (f + 1) * frame);
  }
  return { ...rows.done(), rate: picture && ntsc ? NTSC.clock / NTSC.frame : hz / frame, callsPerFrame: 0, clock, hz, volumeWrites, loop: null, stop, wrote: rows.wrote };
}
