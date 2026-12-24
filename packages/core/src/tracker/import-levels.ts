/* Which notes of a .sid have an attack as Mimir's SID player plays it (spec 10.10). After a slow release a gate of one frame
 * gives an attack only when the SID's rate counter happens to stand right as it goes on, and that is a matter of a few
 * cycles: of how long the interrupt waited for the instruction before it, too. On the bare 6510 of import-record.ts
 * those cycles are not there, so other notes than the ones that are heard would have it. Here the tune runs in the
 * player's own C64 (c64/tune-player.ts), without its sound. */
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
