/* The SID's envelopes by themselves (c64/sid-envelope.ts): the same levels as the chip that makes the sound has, for any
 * writes, and as the SID player's when it runs without its sound. */
import { describe, expect, it } from 'vitest';
import { assemble } from '../src';
import { SidChip } from '../src/c64/sid-chip';
import { SidEnvelopes } from '../src/c64/sid-envelope';
import { TunePlayer } from '../src/c64/tune-player';

/** numbers that look like chance and are the same each time */
function dice(seed: number): (n: number) => number {
  let x = seed;
  return n => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >>> 8) % n; };
}

describe('the envelopes of a SID without its sound', () => {
  it('have the levels of the chip that makes it, whatever is written and when', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const d = dice(seed), chip = new SidChip({ rate: 4000, at: 1000 }), env = new SidEnvelopes(1000), wrong: string[] = [];
      let at = 1000;
      for (let i = 0; i < 1500; i++) {
        at += d(3) ? d(60) : d(30_000);
        // (gates most of all, and envelopes of every rate)
        const reg = d(3) * 7 + (d(2) ? 4 : 5 + d(2)), v = reg % 7 === 4 ? 0x40 | d(2) : d(256);
        chip.write(reg, v, at); env.write(reg, v, at);
        for (let k = 0; k < 3; k++) if (chip.level(k) !== env.level[k]) wrong.push(`${seed}/${i} voice ${k}: ${chip.level(k)}, ${env.level[k]}`);
      }
      expect(wrong).toEqual([]);
    }
  });

  it('count how far attacks take them up, until they are asked to begin anew', () => {
    const e = new SidEnvelopes();
    e.write(5, 0x00, 0); e.write(6, 0x00, 0); e.write(4, 0x41, 10);
    e.run(20_000);
    expect(e.level[0]).toBe(0);
    expect(e.risen[0]).toBe(255);
    e.fresh(); e.run(40_000);
    expect(e.risen[0]).toBe(0);
  });

  it('are the same when they are looked at between two cycles, as a recording\'s rows end', () => {
    const chip = new SidChip({ rate: 4000 }), env = new SidEnvelopes(), wrong: number[] = [];
    for (const [reg, v] of [[5, 0x19], [6, 0x5b]]) { chip.write(reg, v, 0); env.write(reg, v, 0); }
    for (let f = 0; f < 600; f++) {
      const at = 1000 + f * 19656;
      for (const [k, v] of [[0, 0x40], [20, f % 6 ? 0x40 : 0x41]]) { chip.write(4, v, at + k); env.write(4, v, at + k); }
      env.run(at + 15_000.125); chip.run(at + 15_000);
      if (env.level[0] !== chip.level(0)) wrong.push(f);
    }
    expect(wrong).toEqual([]);
  });

  it('count the release that goes round from 0 to the top, which is as loud as an attack', () => {
    const e = new SidEnvelopes(), chip = new SidChip({ rate: 4000 });
    // (the gate is on for less than a step of a slow attack; the rate counter goes all the way round before the release)
    for (const [reg, v, at] of [[5, 0xf0, 0], [6, 0x00, 0], [4, 0x41, 100], [4, 0x40, 110]]) { e.write(reg, v, at); chip.write(reg, v, at); }
    e.run(33_000); chip.run(33_000);
    expect(e.level[0]).toBeGreaterThan(200);
    expect(e.level[0]).toBe(chip.level(0));
    expect(e.risen[0]).toBe(255);
  });

  it('are those of the SID player when it tells its writes in place of the sound', () => {
    const r = assemble({ 't.asm': `.pc = $1000
 jmp init
 jmp play
init: lda #0
 sta $02
 lda #$0f
 sta $d418
 lda #$19
 sta $d405
 lda #$5b
 sta $d406
 rts
play: lda #$40
 sta $d404
 inc $02
 lda $02
 and #7
 bne out
 lda #$41
 sta $d404
out: rts` }, 't.asm');
    expect(r.errors).toEqual([]);
    const o = { data: r.mem.slice(0x1000, r.max + 1), load: 0x1000, init: 0x1000, play: 0x1003 };
    const loud = new TunePlayer(o, { rate: 4000 });
    let env: SidEnvelopes | null = null;
    const still = new TunePlayer(o, { rate: 4000, writes: (reg, v, at) => env?.write(reg, v, at) });
    env = new SidEnvelopes(still.cycle);
    for (let f = 0; f < 200; f++) {
      loud.run(19656);
      expect(still.run(19656).length).toBe(0);
      env.run(still.cycle);
      expect(env.level[0]).toBe(loud.level(0));
    }
    expect(still.playTime!.calls).toBe(loud.playTime!.calls);
  });
});
