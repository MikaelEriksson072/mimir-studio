/* How loud the voices of a .sid that is written down are, by the SID's own envelopes (spec 10.10), and which of its notes
 * have an attack as Mimir's SID player plays it. After a slow release a gate of one frame gives an attack only when the SID's
 * rate counter happens to stand right as it goes on, and that is a matter of a few cycles: of how long the interrupt waited for
 * the instruction before it, too. On the bare 6510 of import-record.ts those cycles are not there, so other notes than the ones
 * that are heard would have it. Here the tune runs in the player's own C64 (c64/tune-player.ts), without its sound. */
import type { Roms } from '@mimir/sindri';
import { parsePsid } from '../c64/psid';
import { SidEnvelopes } from '../c64/sid-envelope';
import { TunePlayer } from '../c64/tune-player';
import type { TrkRecording } from './import-record';

/** The attacks of a recording (TrkRecording.rises) as they are in the player's C64. null: the tune is not one that is
 *  called once a frame by the raster, or it does not play the same there. `roms`: those the player has, for the C64
 *  starts the tune at another cycle with the real ones than with the stand-ins. */
export function trkPlayedRises(sid: Uint8Array, rec: TrkRecording, roms: Roms | null = null): Uint8Array[] | null {
  const info = parsePsid(sid), song = rec.song - 1;
  if (!info.play || info.rsid || rec.clock !== 'pal' || rec.callsPerFrame !== 1 || (info.speed >>> Math.min(31, song)) & 1) return null;
  const n = rec.frames, count = rec.sids.length, rises = rec.sids.map(() => new Uint8Array(n * 3)), gate = new Uint8Array(count * 3), on = new Uint8Array(count * 3);
  let envs: SidEnvelopes[] = [], row = -1, all = 0, wrong = 0, p: TunePlayer | null = null;
  // (a row is a call of play, up to the next one's first write; what init writes is before the first)
  const next = (at: number) => {
    envs.forEach((e, s) => {
      e.run(at);
      if (row >= 0) { rises[s].set(e.risen, row * 3); for (let v = 0; v < 3; v++) { const x = Math.min(1, rec.gates[s][row * 3 + v]); all += x; if (x !== on[s * 3 + v]) wrong++; } }
      e.fresh();
    });
    on.fill(0); row++;
  };
  try {
    p = new TunePlayer({ data: info.data, load: info.location, init: info.init, play: info.play, song, ...(count > 1 ? { sids: [rec.sids[1].address] } : {}) }, {
      rate: 8000, roms, writes(reg, v, at, s) {
        if (s >= count) return;
        const calls = p?.playTime?.calls ?? 0;
        if (p?.inPlay) while (row < calls && row < n) next(at);
        if (row >= n) return;
        if (reg < 0x15 && reg % 7 === 4) { const k = s * 3 + (reg / 7 | 0); if (v & 1 && !gate[k]) on[k] = 1; gate[k] = v & 1; }
        envs[s]?.write(reg, v, at);
      },
    });
    const from = p.cycle;
    envs = rec.sids.map(() => new SidEnvelopes(from));
    const calls = () => p!.playTime?.calls ?? 0;
    for (let i = 0; calls() <= n && !p.end && i < n / 50 + 20; i++) p.run(19656 * 50);
    // (a tune that is over writes nothing more)
    if (calls() >= n) while (row < n) next(p.cycle);
  } catch { return null; }
  return row >= n && wrong <= all * 0.02 ? rises : null;
}

/** how loud a voice is with its envelope at this level, 0-1: without a waveform, or with the test bit, it is not heard */
export const trkHeard = (level: number, ctrl: number): number => (level > 0.0196 && ctrl & 0xf0 && !(ctrl & 8) ? level : 0);
/** a song's voice: its registers after each frame */
export interface TrkEnvelopeRegs { ctrl: Uint8Array; ad: Uint8Array; sr: Uint8Array }
/** How loud the voices of a song are in each frame, 0-1, three of them to a SID: the mean of four places in it, as the
 *  recording has it of the tune (TrkRecording.levels). `frame`: its cycles. */
export function trkLoudness(voices: readonly TrkEnvelopeRegs[], frame: number): Float32Array[] {
  const out = voices.map(x => new Float32Array(x.ctrl.length));
  for (let s = 0; s < voices.length; s += 3) {
    const e = new SidEnvelopes(), of = voices.slice(s, s + 3), sum = [0, 0, 0];
    for (let t = 0; t < of[0].ctrl.length; t++) {
      const at = Math.round(t * frame);
      // (as player.ts and the exported player write them, the gate before the envelope: after a hard restart a note has its
      // attack at once then, and 33 ms late where they are written the other way)
      of.forEach((x, v) => { const o = v * 7, a = at + v * 220; e.write(o + 4, x.ctrl[t], a); e.write(o + 5, x.ad[t], a + 9); e.write(o + 6, x.sr[t], a + 18); sum[v] = 0; });
      for (let k = 1; k <= 4; k++) { e.run(at + 500 + (frame - 500) * k / 4); for (let v = 0; v < of.length; v++) sum[v] += e.level[v]; }
      of.forEach((x, v) => { out[s + v][t] = trkHeard(sum[v] / 1020, x.ctrl[t]); });
    }
  }
  return out;
}
