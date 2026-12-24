/* What SidTracker's bar and its files work out (spec 10.10): the tempo as frames a row and as swing, where the song is in
 * bars and beats, how long it is, what its file is called, and the memory an exported song takes. Pure: the window's
 * part is lib/tracker-files.ts and components/tracker. */
import { SPEED_MAX, SPEED_MIN, TRK_EXT, TrkEngine, trkBpm, trkClock, trkFrame, type TrkSong } from '@mimir/core';

// ---- the tempo ------------------------------------------------------------------------------------------------------
/** frames of two rows together: the least and the most the tempo's slider has (250 to 50 beats a minute at four rows a beat) */
export const TEMPO_FAST = 6, TEMPO_SLOW = 30;

/** The frames of an even and an odd row whose sum is `total`, the even one made `swing` frames longer and the odd one as
 *  much shorter. A C64 plays a row in whole frames, so an odd sum makes the even rows a frame longer by itself. */
export function speedOf(total: number, swing: number): [number, number] {
  const t = Math.max(SPEED_MIN * 2, Math.min(SPEED_MAX * 2, Math.round(total)));
  const even = Math.min(SPEED_MAX, t - SPEED_MIN, Math.ceil(t / 2) + Math.max(0, Math.round(swing)));
  return [even, t - even];
}
/** a speed taken apart again: the two rows' frames together, and the swing that was asked for (never below 0) */
export const tempoOf = (speed: readonly [number, number]): { total: number; swing: number } => {
  const total = speed[0] + speed[1];
  return { total, swing: Math.max(0, speed[0] - Math.ceil(total / 2)) };
};
/** the most swing a tempo has room for: the short row keeps the three frames a note needs */
export const swingMax = (total: number): number => Math.max(0, Math.floor(total / 2) - SPEED_MIN);
/** the long row's part of the two, in percent: 50 is straight, 67 a triplet's swing */
export const swingPercent = (speed: readonly [number, number]): number => Math.round(100 * speed[0] / (speed[0] + speed[1]));
/** beats a minute as they are shown: whole, or with a decimal under 100 */
export const bpmText = (bpm: number): string => (bpm < 99.5 ? bpm.toFixed(1).replace(/\.0$/, '') : String(Math.round(bpm)));
/** the beats a minute of a speed that is not the song's own (a command, or the hand live) */
export const bpmAt = (song: TrkSong, speed: readonly [number, number]): number => trkBpm(speed[0] === song.speed[0] && speed[1] === song.speed[1] ? song : { ...song, speed: [speed[0], speed[1]] });

// ---- where the song is ----------------------------------------------------------------------------------------------
/** bar and beat of a row, counted from 1, as a musician reads them */
export const barBeat = (row: number, s: Pick<TrkSong, 'bar' | 'beat'>): string => `${Math.floor(row / s.bar) + 1}.${Math.floor((row % s.bar) / s.beat) + 1}`;
/** minutes and seconds */
export const timeText = (seconds: number): string => { const s = Math.max(0, Math.floor(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

/** The seconds from the song's start until it ends or goes round, as the engine plays it (its speed commands counted);
 *  at most `most`. */
export function songSeconds(song: TrkSong, most = 1200): number {
  const e = new TrkEngine(song.loop < 0 ? song : { ...song, loop: -1 }), hz = trkClock(song) / trkFrame(song), end = Math.ceil(most * hz);
  e.play();
  let n = 0;
  while (n < end && !e.ended) { e.tick(); n++; }
  return n / hz;
}

// ---- names ----------------------------------------------------------------------------------------------------------
const NOT_IN_NAMES = new Set('\\/:*?"<>|');
/** a file's name with nothing in it that Windows does not take, and no longer than reads well */
export const cleanStem = (name: string): string =>
  Array.from(name, c => (NOT_IN_NAMES.has(c) || c < ' ' ? ' ' : c)).join('').split(' ').filter(Boolean).join(' ').slice(0, 60).replace(/[. ]+$/, '');
/** a file's name without its folder and its extension */
export const stemOf = (file: string): string => {
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1), dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};
/** what the song is called: its title, else its file's name, else that it has none */
export const songName = (song: Pick<TrkSong, 'title'>, file: string | null): string => song.title.trim() || (file ? stemOf(file) : '') || 'Untitled song';
/** the name its file is saved under: the one it has, else one from its title */
export const songFile = (song: Pick<TrkSong, 'title'>, file: string | null, ext: string = TRK_EXT): string =>
  `${(file ? cleanStem(stemOf(file)) : '') || cleanStem(song.title) || 'song'}${ext}`;
/** what a file dropped or opened is, by its first bytes and not by its name: a .sid, text that may be a song, or neither */
export function trkFileKind(bytes: Uint8Array): 'sid' | 'song' | null {
  const head = String.fromCharCode(...bytes.subarray(0, 4));
  if (head === 'PSID' || head === 'RSID') return 'sid';
  // (a byte order mark and white space may come before the first brace)
  for (const c of bytes.subarray(0, 64)) { if (c === 0x7b) return 'song'; if (c > 0x20 && c !== 0xef && c !== 0xbb && c !== 0xbf) return null; }
  return null;
}

// ---- the songs opened last ------------------------------------------------------------------------------------------
export interface TrkRecent { name: string; path: string }
export const RECENT_MAX = 8;
/** the list with this song first, once */
export const recentWith = (list: readonly TrkRecent[], r: TrkRecent): TrkRecent[] => [r, ...list.filter(x => x.path.toLowerCase() !== r.path.toLowerCase())].slice(0, RECENT_MAX);
/** the list as it was kept, what is no song's place left out */
export const recentOf = (v: unknown): TrkRecent[] => (Array.isArray(v) ? v : []).filter((x): x is TrkRecent => !!x && typeof x.name === 'string' && typeof x.path === 'string').slice(0, RECENT_MAX);

// ---- where the exported song lies -----------------------------------------------------------------------------------
/** a part of the C64's memory in the export's picture of it (`to`: the first address after it) */
export interface MemoryPart { from: number; to: number; what: string; kind: 'song' | 'rom' | 'io' | 'low' }
/** what is in the way of a program there, whatever song it is */
export const MEMORY_FIXED: readonly MemoryPart[] = [
  { from: 0x0000, to: 0x0800, what: 'the zero page, the stack and the screen', kind: 'low' },
  { from: 0xa000, to: 0xc000, what: 'BASIC\'s ROM, over memory a program can use when it switches the ROM out', kind: 'rom' },
  { from: 0xd000, to: 0xe000, what: 'the SID, the VIC and the C64\'s other chips', kind: 'io' },
  { from: 0xe000, to: 0x10000, what: 'the KERNAL\'s ROM, over memory a program can use when it switches the ROM out', kind: 'rom' },
];
/** What is wrong with an address for a song and its player, in words; null: it can begin there (whether it ends in time
 *  is known when it is made). */
export function addressProblem(at: number): string | null {
  if (!Number.isInteger(at) || at < 0x0800) return 'Memory below $0800 is the C64\'s own: pick $0800 or higher';
  if (at >= 0xd000) return 'The song goes below $D000, where the SID and the C64\'s other chips begin';
  return null;
}
/** a hex address as it is typed: $1000, 1000 or 0x1000; null: it is none */
export function addressOf(text: string): number | null {
  const m = /^\s*(?:\$|0x)?([0-9a-f]{1,4})\s*$/i.exec(text);
  return m ? parseInt(m[1], 16) : null;
}
/** where a second SID can be, for the choice of it, with where each is met */
export const SECOND_SIDS: readonly { at: number; what: string }[] = [
  { at: 0xd420, what: 'usual' }, { at: 0xd500, what: 'stereo C64s' },
  { at: 0xde00, what: 'cartridge' }, { at: 0xdf00, what: 'cartridge' },
  { at: 0xd440, what: '' }, { at: 0xd600, what: '' }, { at: 0xd700, what: '' }, { at: 0xde20, what: '' }, { at: 0xdf20, what: '' },
];
