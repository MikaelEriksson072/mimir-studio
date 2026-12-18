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
