/* SidTracker's bar and files (spec 10.10): the tempo and its swing, the place in the song, the names its files get, what a
 * dropped file is, the songs opened last, and the addresses an exported song can have. */
import { describe, expect, it } from 'vitest';
import { newSong, readSong, songText, SPEED_MIN, trkBpm, trkDemoSong, trkExport, trkFromSid, tidySong } from '@mimir/core';
import { addressOf, addressProblem, barBeat, bpmAt, bpmText, cleanStem, MEMORY_FIXED, RECENT_MAX, recentOf, recentWith, SECOND_SIDS, songFile, songName, songSeconds, speedOf, stemOf, swingMax, swingPercent, TEMPO_FAST, TEMPO_SLOW, tempoOf, timeText, trkFileKind } from '../src/lib/tracker-bar';

describe('the tempo', () => {
  it('is whole frames of two rows, the odd frame in the even row', () => {
    expect([speedOf(12, 0), speedOf(11, 0), speedOf(13, 0)]).toEqual([[6, 6], [6, 5], [7, 6]]);
    expect([speedOf(12, 2), speedOf(12, 99), speedOf(0, 0)]).toEqual([[8, 4], [12 - SPEED_MIN, SPEED_MIN], [SPEED_MIN, SPEED_MIN]]);
  });
  it('is taken apart into what the sliders were at, for every tempo and swing there is', () => {
    for (let total = TEMPO_FAST; total <= TEMPO_SLOW; total++) for (let swing = 0; swing <= swingMax(total); swing++) {
      const s = speedOf(total, swing);
      expect(s[0] + s[1]).toBe(total);
      expect(Math.min(...s)).toBeGreaterThanOrEqual(SPEED_MIN);
      if (s[1] > SPEED_MIN) expect(tempoOf(s)).toEqual({ total, swing });
    }
  });
  it('reads as beats a minute and as swing in percent', () => {
    const song = { ...newSong(), clock: 'pal' as const, speed: [6, 6] as [number, number] };
    expect([bpmText(trkBpm(song)), bpmText(bpmAt(song, [5, 5])), bpmText(62.65)]).toEqual(['125', '150', '62.6']);
    expect(bpmAt(song, [8, 4])).toBeCloseTo(trkBpm(song), 6);
    expect([swingPercent([6, 6]), swingPercent([8, 4])]).toEqual([50, 67]);
  });
});

describe('the place in the song', () => {
  it('is counted in bars and beats from 1', () => {
    expect([0, 3, 4, 15, 16, 33].map(r => barBeat(r, { bar: 16, beat: 4 }))).toEqual(['1.1', '1.1', '1.2', '1.4', '2.1', '3.1']);
    expect([0, 59.9, 60, 754, -1].map(timeText)).toEqual(['0:00', '0:59', '1:00', '12:34', '0:00']);
  });
  it('knows how long a song is until it goes round, and stops counting at the most that is asked for', () => {
    const demo = trkDemoSong(), all = songSeconds(demo);
    expect(all).toBeGreaterThan(60);
    expect(songSeconds({ ...demo, loop: -1 })).toBeCloseTo(all, 3);
    expect(songSeconds(demo, 10)).toBeLessThanOrEqual(10.1);
  });
});

describe('the names', () => {
  it('make files Windows takes, from the file the song has or its title', () => {
    expect(cleanStem('A/B: "what?"  now...')).toBe('A B what now');
    expect(cleanStem('x'.repeat(90))).toHaveLength(60);
    expect(songFile({ title: 'Last  Night' }, null)).toBe('Last Night.mtrk');
    expect(songFile({ title: 'Last Night' }, 'C:\\music\\take 2.mtrk', '.sid')).toBe('take 2.sid');
    expect(songFile({ title: ' ' }, null)).toBe('song.mtrk');
  });
  it('call a song by its title, then its file', () => {
    expect([songName({ title: 'Ratatosk' }, 'a.mtrk'), songName({ title: '' }, 'my.tune.mtrk'), songName({ title: ' ' }, null)]).toEqual(['Ratatosk', 'my.tune', 'Untitled song']);
    expect([stemOf('C:/a.b/song'), stemOf('.mtrk')]).toEqual(['song', '.mtrk']);
  });
});

describe('a file that comes in', () => {
  const bytes = (s: string) => new TextEncoder().encode(s);
  it('is known by what it holds, not by its name', () => {
    expect([bytes('PSID\0\x02'), bytes('RSID\0\x02'), bytes('\ufeff \n{"format"'), bytes('{')].map(trkFileKind)).toEqual(['sid', 'sid', 'song', 'song']);
    expect([bytes('hello {'), new Uint8Array(0), Uint8Array.of(1, 8, 11, 8)].map(trkFileKind)).toEqual([null, null, null]);
  });
  it('a saved song is known as one, and read back as it was', () => {
    const demo = trkDemoSong(), b = bytes(songText(demo));
    expect(trkFileKind(b)).toBe('song');
    expect(readSong(new TextDecoder().decode(b))).toEqual(tidySong(demo));
    expect(() => readSong('{"format":"something else"}')).toThrow();
  });
  it('a .sid SidTracker exported gives its song back: the same sound from the same addresses', () => {
    const demo = trkDemoSong(), a = trkExport(demo, { at: 0x1000, kind: 'sid' });
    expect(trkFileKind(a.data)).toBe('sid');
    const back = trkFromSid(a.data)!;
    expect([back.title, back.author, back.released]).toEqual([demo.title, demo.author, demo.released]);
    expect(songSeconds(back)).toBeCloseTo(songSeconds(demo), 1);
  });
});

describe('the songs opened last', () => {
  it('have the newest first, each once whatever the case of its path, and no more than fit the menu', () => {
    const a = { name: 'a.mtrk', path: 'C:\\m\\a.mtrk' }, b = { name: 'b.mtrk', path: 'C:\\m\\b.mtrk' };
    expect(recentWith([b, a], { name: 'A.mtrk', path: 'c:\\M\\A.mtrk' })).toEqual([{ name: 'A.mtrk', path: 'c:\\M\\A.mtrk' }, b]);
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `${i}`, path: `${i}` })).reduce<{ name: string; path: string }[]>((l, r) => recentWith(l, r), []);
    expect([many.length, many[0].name]).toEqual([RECENT_MAX, '11']);
    expect(recentOf([a, null, { name: 1 }, 'x', b])).toEqual([a, b]);
    expect(recentOf('broken')).toEqual([]);
  });
});

describe('the exported song\'s address', () => {
  it('is read as people write them', () => {
    expect(['$1000', '1000', ' 0xC000 ', 'e'].map(addressOf)).toEqual([0x1000, 0x1000, 0xc000, 0xe]);
    expect(['', '12345', 'zz', '$'].map(addressOf)).toEqual([null, null, null, null]);
  });
  it('is above the screen and below the SID', () => {
    expect([addressProblem(0x0800), addressProblem(0x1000), addressProblem(0xcfff)]).toEqual([null, null, null]);
    expect([addressProblem(0x07ff), addressProblem(0xd000), addressProblem(0xe000)].every(Boolean)).toBe(true);
    for (let i = 1; i < MEMORY_FIXED.length; i++) expect(MEMORY_FIXED[i].from).toBeGreaterThanOrEqual(MEMORY_FIXED[i - 1].to);
  });
  it('has second SIDs a .sid file can name: $D420-$D7E0 and $DE00-$DFE0, on 32 bytes', () => {
    for (const { at } of SECOND_SIDS) {
      expect(at & 0x1f).toBe(0);
      expect((at >= 0xd420 && at <= 0xd7e0) || (at >= 0xde00 && at <= 0xdfe0)).toBe(true);
    }
    expect(new Set(SECOND_SIDS.map(x => x.at)).size).toBe(SECOND_SIDS.length);
    // the first of them is a new song's
    expect(SECOND_SIDS[0].at).toBe(newSong().address2);
  });
});
