/* What Mimir's SID player is handed of a .sid whose header says more than PAL and one SID (lib/player-tune.ts). */
import { describe, expect, it } from 'vitest';
import { libraryHash, makePsid, type LibraryItem } from '@mimir/core';
import { quietNow, sidModelPick, tuneModels, tuneOfLibrary, tuneSong } from '../src/lib/player-tune';

/** a .sid with its header changed: version, clock and models (the flags), speed, more SIDs */
function sid(o: { version?: number; flags?: number; speed?: number; sids?: [number, number]; play?: number; rsid?: boolean; songs?: number }): LibraryItem {
  const f = makePsid(new Uint8Array([0x60, 0x60, 0x60]), 0x1000, 0x1000, o.play ?? 0x1001, 'Tune', o.rsid, 0, o.songs ?? 1);
  f[5] = o.version ?? 2;
  f[0x76] = (o.flags ?? 0) >> 8; f[0x77] = (o.flags ?? 0) & 255;
  f.set([24, 16, 8, 0].map(s => ((o.speed ?? 0) >>> s) & 255), 0x12);
  f.set(o.sids ?? [0, 0], 0x7a);
  return { kind: 'sid', file: 'tune.sid', name: 'Tune', added: 1, hash: libraryHash(f), data: f };
}
const PAL = 1 << 2, NTSC = 2 << 2, M6581 = 1, M8580 = 2;

describe('a .sid in Mimir\'s SID player', () => {
  it('is handed over as ever when its header says PAL and a call each frame', () => {
    const t = tuneOfLibrary(sid({ flags: PAL | M6581 << 4 }));
    expect(Object.keys(t.tune).sort()).toEqual(['data', 'init', 'load', 'play', 'song', 'title']);
    expect(t.problem).toBeUndefined();
    // (a tune for both clocks is a PAL one here)
    expect(tuneOfLibrary(sid({ flags: 3 << 2 })).tune).not.toHaveProperty('ntsc');
  });

  it('plays on the SIDs it is for, each the model the file says when that is picked', () => {
    const t = tuneOfLibrary(sid({ version: 4, flags: PAL | M6581 << 4 | M8580 << 6, sids: [0x42, 0xe0] }));
    expect(t.tune.sids).toEqual([0xd420, 0xde00]);
    expect(tuneModels(t, 'file')).toEqual([6581, 8580, 6581]);
    expect(tuneModels(t, 8580)).toEqual([8580, 8580, 8580]);
    // a tune that does not say, both, and one that is no .sid: the 8580
    expect(tuneModels(tuneOfLibrary(sid({})), 'file')).toEqual([8580]);
    expect(tuneModels(tuneOfLibrary(sid({ flags: 3 << 4 })), 'file')).toEqual([8580]);
    expect(tuneModels({ ...t, file: undefined, tune: { ...t.tune, sids: undefined } }, 'file')).toEqual([8580]);
    // the model as it is kept: the 8580 when it is none of them, as ever
    expect([undefined, 6581, 8580, 'file', '6581'].map(sidModelPick)).toEqual([8580, 6581, 8580, 'file', 8580]);
  });

  it('is called by the timer in the songs whose speed bit says so, and as an NTSC C64\'s frames come', () => {
    const t = tuneOfLibrary(sid({ flags: PAL, speed: 2, songs: 3 }));
    expect(t.tune.timer).toBeUndefined();
    expect(tuneSong(t, 1)).toMatchObject({ song: 1, timer: { latch: 0x4025, own: true } });
    expect(tuneSong({ ...t, tune: tuneSong(t, 1) }, 2)).not.toHaveProperty('timer');
    const n = tuneOfLibrary(sid({ flags: NTSC, speed: 2, songs: 2 }));
    expect(n.tune).toMatchObject({ ntsc: true, timer: { latch: 17094 } });
    expect(tuneSong(n, 1).timer).toEqual({ latch: 0x4295, own: true });
  });

  it('gives an RSID the KERNAL\'s timer, but not one of Mimir\'s own whose samples are known', () => {
    const r = sid({ rsid: true, play: 0, flags: PAL });
    expect(tuneOfLibrary(r).tune.timer).toEqual({ latch: 0x4025 });
    expect(tuneOfLibrary({ ...r, digi: { nmi: true, hz: 7800 } }).tune).not.toHaveProperty('timer');
    // (a PSID with no play: as it was)
    expect(tuneOfLibrary(sid({ play: 0 })).tune).not.toHaveProperty('timer');
    // (unless its speed bit asks for the timer: The Dinasours' soundpacker points $0314 at its player)
    expect(tuneOfLibrary(sid({ play: 0, speed: 1 })).tune.timer).toEqual({ latch: 0x4025 });
  });

  it('says when a file has nothing the player can play', () => {
    expect(tuneOfLibrary(sid({ flags: 1 })).problem).toMatch(/\.mus/);
    expect(tuneOfLibrary(sid({ flags: 2, rsid: true, play: 0 })).problem).toMatch(/BASIC/);
  });

  it('is silent when every SID of it is', () => {
    const regs = new Uint8Array(50); regs[0x18] = 0x0f;
    expect(quietNow({ env: [0, 0, 0, 0, 9, 0], regs, volumeHz: 0 })).toBe(true);
    regs[0x19 + 0x18] = 0x0f;
    expect(quietNow({ env: [0, 0, 0, 0, 9, 0], regs, volumeHz: 0 })).toBe(false);
    expect(quietNow({ env: [0, 0, 0, 0, 0, 0], regs, volumeHz: 0 })).toBe(true);
  });
});
