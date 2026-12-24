/* Mimir's own SID player (c64/tune-player.ts): a tune played in a C64 of Mimir's own with the driver VICE is given,
 * heard through Mimir's SID. With Sindri's stand-in ROMs (no ROM files), and with VICE's when they are found. */
import { describe, expect, it } from 'vitest';
import { assemble, h4, TunePlayer, tuneLines } from '../src';
import { findC64Roms } from '../src/node';

const RATE = 48_000, CLOCK = 985_248, FRAME = 312 * 63;
const COUNT = 0x0340;

/** A tune at `load`: init starts a sawtooth on voice 1 at 440 Hz (song 0) or 880 Hz (another song), play counts its
 *  calls at $0340 and, with `busy`, wastes that many loops of five cycles; `into`: play calls that address first. */
function tune(load: number, o: { busy?: number; into?: number } = {}): Uint8Array {
  const src = `.pc = $${h4(load)}
 jmp init
 jmp play
init: tax
 lda #$0f
 sta $d418
 lda #$00
 sta $d405
 sta $${h4(COUNT)}
 lda #$f0
 sta $d406
 lda lo,x
 sta $d400
 lda hi,x
 sta $d401
 lda #$21
 sta $d404
 rts
play: inc $${h4(COUNT)}
${o.into != null ? ` jsr $${h4(o.into)}` : ''}
${o.busy ? ` ldx #${o.busy}\nwaste: dex\n bne waste` : ''}
 rts
lo: .byte $45,$8a
hi: .byte $1d,$3a
`;
  const r = assemble({ 't.asm': src }, 't.asm');
  if (r.errors.length) throw new Error(r.errors.map(e => e.msg).join('; '));
  return r.mem.slice(load, r.max + 1);
}

/** the times a second the samples go from under their middle to over it */
function pitch(x: Float32Array): number {
  let mean = 0; for (const v of x) mean += v; mean /= x.length;
  let n = 0;
  for (let i = 1; i < x.length; i++) if (x[i - 1] < mean && x[i] >= mean) n++;
  return n * RATE / x.length;
}
/** `seconds` of the tune, a frame at a time as a sound output asks for it */
function play(p: TunePlayer, seconds: number): Float32Array {
  const parts: Float32Array[] = [];
  for (let left = Math.round(seconds * CLOCK); left > 0; left -= FRAME) parts.push(p.run(Math.min(FRAME, left)));
  const all = new Float32Array(parts.reduce((n, s) => n + s.length, 0));
  let at = 0;
  for (const s of parts) { all.set(s, at); at += s.length; }
  return all;
}
const loud = (x: Float32Array) => Math.sqrt(x.reduce((n, v) => n + v * v, 0) / x.length);

describe('Mimir\'s own SID player', () => {
  const data = tune(0x1000);
  const opts = { data, load: 0x1000, init: 0x1000, play: 0x1003, title: 'tune' };

  it('plays a tune with no ROM files: its notes at their pitch, the time from its init, play once a frame', () => {
    const p = new TunePlayer(opts, { rate: RATE, model: 8580 });
    expect(p.standIn).toBe(true);
    expect(p.roms).toBe('stand-ins');
    expect(p.end).toBeNull();
    // (the driver's own start is not part of the tune's time)
    expect(p.seconds).toBe(0);
    const s = play(p, 1);
    expect(p.end).toBeNull();
    expect(Math.abs(s.length - RATE)).toBeLessThan(RATE / 50);
    expect(p.seconds).toBeGreaterThan(0.99);
    expect(p.seconds).toBeLessThan(1.01);
    expect(p.frames).toBe(50);
    // a sawtooth at 440 Hz, heard
    const tail = s.subarray(RATE / 4);
    expect(loud(tail)).toBeGreaterThan(0.02);
    expect(Math.abs(pitch(tail) - 440)).toBeLessThan(6);
    // the registers as the tune wrote them, and the voice's envelope at its sustain
    expect(p.regs[0x18]).toBe(0x0f);
    expect(p.regs[0x04]).toBe(0x21);
    expect(p.regs[0] | (p.regs[1] << 8)).toBe(0x1d45);
    expect(p.level(0)).toBe(0xff);
    expect(p.level(1)).toBe(0);
    // play was called each frame
    expect(p.peek(COUNT)).toBeGreaterThanOrEqual(49);
    expect(p.peek(COUNT)).toBeLessThanOrEqual(51);
    expect(p.playTime!.calls).toBe(p.peek(COUNT));
    expect(p.model).toBe(8580);
  });

  it('gives init the song, and a voice that is muted is not heard', () => {
    const p = new TunePlayer({ ...opts, song: 1 }, { rate: RATE });
    expect(p.song).toBe(1);
    const s = play(p, 0.6).subarray(RATE / 5);
    expect(Math.abs(pitch(s) - 880)).toBeLessThan(10);
    expect(p.regs[0] | (p.regs[1] << 8)).toBe(0x3a8a);
    const was = loud(s);
    p.muted = 1;
    expect(p.muted).toBe(1);
    // (what the board's high-pass still lets through of the change dies away first)
    play(p, 0.5);
    expect(loud(play(p, 0.3))).toBeLessThan(was / 20);
    p.muted = 0;
    play(p, 0.3);
    expect(loud(play(p, 0.3))).toBeGreaterThan(was / 2);
    // the other model, as it plays
    p.model = 6581;
    expect(p.model).toBe(6581);
    expect(loud(play(p, 0.3))).toBeGreaterThan(0.01);
  });

  it('measures the time play takes: the cycles from the driver\'s call to its return', () => {
    const quick = new TunePlayer(opts, { rate: RATE }), slow = new TunePlayer({ ...opts, data: tune(0x1000, { busy: 200 }) }, { rate: RATE });
    play(quick, 0.5); play(slow, 0.5);
    const q = quick.playTime!, w = slow.playTime!;
    // jsr, inc, rts: 6 + 6 + 6 cycles (and those a bad line takes)
    expect(q.last).toBeGreaterThanOrEqual(18);
    expect(q.max).toBeLessThan(18 + 45);
    // 200 loops of dex / bne more: 1000 cycles, 16 raster lines, with the bad lines they run over
    expect(w.last - q.last).toBeGreaterThan(990);
    expect(w.max).toBeLessThan(1300);
    expect(tuneLines(w.last)).toBeGreaterThan(15.8);
    expect(tuneLines(63)).toBe(1);
  });

  it('says where a tune stops: a call into the KERNAL the stand-ins do not have, and the sound goes on', () => {
    const p = new TunePlayer({ ...opts, data: tune(0x1000, { into: 0xe000 }) }, { rate: RATE });
    const s = play(p, 0.2);
    expect(p.end).toMatch(/ran into the KERNAL at \$e000.*stand-in ROMs/);
    // (time and sound go on: the note init started is held)
    expect(Math.abs(s.length - RATE / 5)).toBeLessThan(RATE / 100);
    expect(p.seconds).toBeGreaterThan(0.19);
    expect(loud(play(p, 0.2))).toBeGreaterThan(0.02);
    expect(p.seconds).toBeGreaterThan(0.39);
  });

  it('plays a tune with nothing to call each frame, and one under the KERNAL', () => {
    // (init starts the note; no play)
    const p = new TunePlayer({ ...opts, play: 0, digi: { nmi: false, hz: 0 } }, { rate: RATE });
    const s = play(p, 0.5);
    expect(p.end).toBeNull();
    expect(p.playTime).toBeNull();
    expect(Math.abs(pitch(s.subarray(RATE / 5)) - 440)).toBeLessThan(8);
    const high = new TunePlayer({ data: tune(0xe100), load: 0xe100, init: 0xe100, play: 0xe103 }, { rate: RATE });
    expect(high.port).toBe(0x35);
    const t = play(high, 0.5);
    expect(high.end).toBeNull();
    expect(Math.abs(pitch(t.subarray(RATE / 5)) - 440)).toBeLessThan(8);
    expect(high.playTime!.calls).toBeGreaterThan(20);
  });

  const roms = findC64Roms();
  it.skipIf(!roms)('plays the same with VICE\'s ROMs, and a tune that calls the KERNAL plays there', () => {
    const p = new TunePlayer(opts, { rate: RATE, roms });
    expect(p.standIn).toBe(false);
    expect(p.roms).toBe(roms!.source);
    const s = play(p, 0.6);
    expect(p.end).toBeNull();
    expect(Math.abs(pitch(s.subarray(RATE / 5)) - 440)).toBeLessThan(6);
    // $ffe4 (GETIN) is there
    const k = new TunePlayer({ ...opts, data: tune(0x1000, { into: 0xffe4 }) }, { rate: RATE, roms });
    play(k, 0.4);
    expect(k.end).toBeNull();
    expect(k.playTime!.calls).toBeGreaterThan(15);
  });
});

/** A tune for more SIDs: init (song 0) starts a sawtooth on voice 1 of each at its own pitch, play counts its calls.
 *  `more`: what init does as well */
function tuneOf(sids: { at: number; freq: number }[], more = ''): Uint8Array {
  const src = `.pc = $1000
 jmp init
 jmp play
init: lda #0
 sta $${h4(COUNT)}
${sids.map(s => ` lda #$0f\n sta $${h4(s.at + 0x18)}\n lda #0\n sta $${h4(s.at + 5)}\n lda #$f0\n sta $${h4(s.at + 6)}\n lda #${s.freq & 255}\n sta $${h4(s.at)}\n lda #${s.freq >> 8}\n sta $${h4(s.at + 1)}\n lda #$21\n sta $${h4(s.at + 4)}`).join('\n')}
${more}
 rts
play: inc $${h4(COUNT)}
 rts
irq: inc $${h4(COUNT)}
 jmp $ea31
`;
  const r = assemble({ 't.asm': src }, 't.asm');
  if (r.errors.length) throw new Error(r.errors.map(e => e.msg).join('; '));
  return r.mem.slice(0x1000, r.max + 1);
}
const FREQ = (hz: number) => Math.round(hz * 16_777_216 / CLOCK);

describe('a tune for two and three SIDs', () => {
  const at = { load: 0x1000, init: 0x1000, play: 0x1003 };
  const sides = (p: TunePlayer, seconds: number) => { p.runStereo(CLOCK * 0.2); return p.runStereo(CLOCK * seconds); };
  /** how much of a pitch is in a sound */
  const part = (x: Float32Array, hz: number) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { const t = 2 * Math.PI * hz * i / RATE; a += x[i] * Math.cos(t); b += x[i] * Math.sin(t); } return Math.hypot(a, b) / x.length; };

  for (const second of [0xd420, 0xd500, 0xde00, 0xdfe0]) it(`has a chip for the one at $${h4(second)}: its own registers, voices and side`, () => {
    const data = tuneOf([{ at: 0xd400, freq: FREQ(440) }, { at: second, freq: FREQ(620) }]);
    const p = new TunePlayer({ data, ...at, sids: [second] }, { rate: RATE, models: [6581, 8580] });
    expect(p.sids).toBe(2);
    expect(p.models).toEqual([6581, 8580]);
    const s = sides(p, 1);
    expect(p.end).toBeNull();
    expect(s.left.length).toBe(s.right.length);
    expect(p.regs[0] | (p.regs[1] << 8)).toBe(FREQ(440));
    expect(p.regsOf(1)[0] | (p.regsOf(1)[1] << 8)).toBe(FREQ(620));
    expect([0, 1, 2, 3, 4, 5].map(v => p.level(v))).toEqual([255, 0, 0, 255, 0, 0]);
    // the first to the left, the second to the right, some of each on both sides
    expect(part(s.left, 440)).toBeGreaterThan(part(s.left, 620) * 3);
    expect(part(s.right, 620)).toBeGreaterThan(part(s.right, 440) * 3);
    expect(part(s.right, 440)).toBeGreaterThan(0.002);
    // the second's voice muted is out of both sides
    p.muted = 0b001000;
    expect(p.muted).toBe(0b001000);
    const m = sides(p, 1);
    expect(part(m.right, 620)).toBeLessThan(part(s.right, 620) / 50);
    expect(part(m.left, 440)).toBeGreaterThan(0.02);
    // one sound of both: the mean
    p.muted = 0;
    const both = p.run(CLOCK / 2);
    expect(part(both, 440)).toBeGreaterThan(0.01);
    expect(part(both, 620)).toBeGreaterThan(0.01);
    p.model = 8580;
    expect(p.models).toEqual([8580, 8580]);
  });

  it('is one SID with no more given: what is written at $d420 is the first one\'s, and both sides are the same', () => {
    const p = new TunePlayer({ data: tuneOf([{ at: 0xd420, freq: FREQ(440) }]), ...at }, { rate: RATE });
    const s = p.runStereo(CLOCK / 2);
    expect(p.sids).toBe(1);
    expect(s.left).toBe(s.right);
    expect(p.regs[4]).toBe(0x21);
    p.muted = 0xff;
    expect(p.muted).toBe(7);
  });

  it('has the third in the middle, none of the sides over full', () => {
    const data = tuneOf([{ at: 0xd400, freq: FREQ(440) }, { at: 0xd420, freq: FREQ(620) }, { at: 0xd440, freq: FREQ(870) }]);
    const p = new TunePlayer({ data, ...at, sids: [0xd420, 0xd440] }, { rate: RATE });
    const s = sides(p, 1);
    expect(p.sids).toBe(3);
    expect(p.level(6)).toBe(255);
    const l = part(s.left, 870), r = part(s.right, 870);
    expect(l).toBeGreaterThan(0.005);
    expect(Math.abs(l - r)).toBeLessThan(l / 50);
    expect(part(s.left, 440)).toBeGreaterThan(part(s.left, 620) * 3);
    expect(Math.max(...s.left)).toBeLessThan(1);
  });

  it('starts another song with every SID silenced', () => {
    const p = new TunePlayer({ data: tuneOf([{ at: 0xd400, freq: 1 }]), ...at, sids: [0xd420, 0xde00] }, { rate: RATE });
    p.run(20_000);
    expect(p.regsOf(1).every(v => v === 0)).toBe(true);
    // (the driver clears them: seen where it is, a `sta $d420,x` and a `sta $de00,x` in its loop)
    const t = [...p.player.prg].map(v => v.toString(16).padStart(2, '0')).join(' ');
    expect(t).toContain('9d 00 d4 9d 20 d4 9d 00 de');
  });
});

describe('a tune called by CIA 1\'s timer, and an NTSC tune', () => {
  const at = { load: 0x1000, init: 0x1000, play: 0x1003 };
  const note = [{ at: 0xd400, freq: FREQ(440) }];
  const calls = (p: TunePlayer, seconds: number) => { play(p, seconds); expect(p.end).toBeNull(); return p.playTime!.calls; };

  it('calls play at the KERNAL\'s 60 a second, or as often as the tune sets the timer to', () => {
    const kernal = new TunePlayer({ data: tuneOf(note), ...at, timer: { latch: 0x4025, own: true } }, { rate: RATE });
    expect(Math.abs(calls(kernal, 1) - 60)).toBeLessThanOrEqual(1);
    // four calls a frame: init writes the latch
    const four = tuneOf(note, ` lda #${(19656 / 4 - 1) & 255}\n sta $dc04\n lda #${(19656 / 4 - 1) >> 8}\n sta $dc05`);
    expect(Math.abs(calls(new TunePlayer({ data: four, ...at, timer: { latch: 0x4025, own: true } }, { rate: RATE }), 1) - 200)).toBeLessThanOrEqual(2);
    // (an init that switches the CIAs' interrupts off is called all the same)
    const off = tuneOf(note, ' lda #$7f\n sta $dc0d\n lda $dc0d\n lda #0\n sta $dc0e');
    expect(Math.abs(calls(new TunePlayer({ data: off, ...at, timer: { latch: 0x4025, own: true } }, { rate: RATE }), 1) - 60)).toBeLessThanOrEqual(1);
    // the tune's rate is not its own: the latch given stands
    expect(Math.abs(calls(new TunePlayer({ data: four, ...at, timer: { latch: 19655 } }, { rate: RATE }), 1) - 50)).toBeLessThanOrEqual(1);
  });

  it('has an NTSC C64\'s pitch, time and calls', () => {
    const data = tuneOf(note), p = new TunePlayer({ data, ...at, ntsc: true, timer: { latch: 263 * 65 - 1 } }, { rate: RATE });
    expect(p.clock).toBe(1_022_727);
    const parts: Float32Array[] = [];
    for (let i = 0; i < 10; i++) parts.push(p.run(p.clock / 10));
    const x = new Float32Array(parts.reduce((n, s) => n + s.length, 0));
    let o = 0; for (const s of parts) { x.set(s, o); o += s.length; }
    expect(Math.abs(x.length - RATE)).toBeLessThan(20);
    expect(p.seconds).toBeCloseTo(1, 3);
    expect(p.frames).toBe(59);
    expect(Math.abs(p.playTime!.calls - 60)).toBeLessThanOrEqual(1);
    expect(Math.abs(pitch(x.subarray(RATE / 4)) - 440 * 1_022_727 / CLOCK)).toBeLessThan(3);
    expect(p.peek(0x02a6)).toBe(0);
    expect(tuneLines(65, true)).toBe(1);
  });

  it('gives an RSID the KERNAL\'s timer interrupt: a tune that only points $0314 at its player plays', () => {
    const irq = tuneOf(note).length, probe = tuneOf(note, ' lda #<irq\n sta $0314\n lda #>irq\n sta $0315');
    expect(probe.length).toBeGreaterThan(irq);
    const o = { data: probe, ...at, play: 0, digi: { nmi: false, hz: 0 } };
    const p = new TunePlayer({ ...o, timer: { latch: 0x4025 } }, { rate: RATE });
    play(p, 1);
    expect(p.end).toBeNull();
    expect(Math.abs(p.peek(COUNT) - 60)).toBeLessThanOrEqual(1);
    // (without it nothing calls it, as it was)
    const q = new TunePlayer(o, { rate: RATE });
    play(q, 0.3);
    expect(q.peek(COUNT)).toBe(0);
  });
});
