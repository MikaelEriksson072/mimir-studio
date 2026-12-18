/* What Mimir's own SID player is handed (spec 8.6): a tune, and the tunes it is one of (a playlist of the library, or
 * the library's SIDs), which the player's arrows go through. Nothing here needs the window: lib/sid-player.ts plays
 * them. */
import { parsePsid, type LibraryItem, type LibraryPlaylist, type SidPlayerOptions } from '@mimir/core';

/** a tune handed to the player */
export interface PlayerTune {
  name: string;
  /** where it is from, in a few words: `$1000-$1fff of demo.prg`, `the library (Commando.sid)` */
  from: string;
  /** how it plays when that is not init with the song and play each frame, in words; null: it is */
  how: string | null;
  /** the bytes, init and play, as the player's driver takes them */
  tune: SidPlayerOptions;
  /** how many songs it has; null: not known (any of 0-255 can be asked for) */
  songs: number | null;
  /** more to say of it: what its .sid's texts are */
  author?: string; released?: string;
}

/** The tunes the player's arrows go through: a playlist of the library, or the library's SIDs when one of them was
 *  played by itself. `at`: the one that plays. */
export interface PlayerList { name: string; tunes: PlayerTune[]; at: number }

/** the list with the next tune as the one that plays (`by` 1) or the one before (-1); null: there is none (no list, or
 *  its end) */
export function stepOf(list: PlayerList | null, by: number): PlayerList | null {
  if (!list) return null;
  const at = list.at + by;
  return at < 0 || at >= list.tunes.length ? null : { ...list, at };
}

/**
 * When the player goes on to the next tune of its list by itself (the user: "låt spelaren gå vidare till nästa låt av
 * sig själv"). A SID tune has no end in its file, so the end is taken to be: so many seconds played, or no sound for
 * QUIET_SECONDS (a tune that ended went silent). AUTO_OFF: never; AUTO_QUIET: when it is silent only; else the
 * seconds, and when it is silent before them.
 */
export const AUTO_OFF = 0, AUTO_QUIET = -1;
export const AUTO_NEXT: readonly number[] = [AUTO_OFF, AUTO_QUIET, 60, 120, 180, 240, 300, 420, 600];
export const AUTO_NEXT_DEFAULT = 180;
/** so long without a sound, in the tune's time, and the tune is taken to be over */
export const QUIET_SECONDS = 5;
/** so long after a tune stopped or could not be played (in the clock's time) the next one is played */
export const STOPPED_MS = 3000;
export const autoNext = (v: unknown): number => (typeof v === 'number' && AUTO_NEXT.includes(v) ? v : AUTO_NEXT_DEFAULT);
/** a choice of AUTO_NEXT in words */
export const autoNextName = (v: number): string => (v === AUTO_OFF ? 'Next: by hand' : v === AUTO_QUIET ? 'Next: when silent' : `Next: after ${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`);

/** Whether the SID makes no sound: the three voices' envelopes are at 0 (0-255 each) or the volume is, and the volume
 *  register is not written as samples are (`volumeHz`: its writes a second). */
export function quietNow(o: { env: readonly number[]; regs: ArrayLike<number>; volumeHz: number }): boolean {
  if (o.volumeHz > 0) return false;
  return ((o.regs[0x18] ?? 0) & 0x0f) === 0 || o.env.every(v => v <= 0);
}

/** why the next tune is due: `seconds` of the tune played, `quiet` of them last without a sound; null: it is not */
export function nextDue(auto: number, seconds: number, quiet: number): 'time' | 'quiet' | null {
  if (auto === AUTO_OFF) return null;
  if (auto > 0 && seconds >= auto) return 'time';
  return quiet >= QUIET_SECONDS ? 'quiet' : null;
}

/** A .sid of the library as the player takes it, with `song` (not given: the one it starts with). Throws when its
 *  file is no PSID. */
export function tuneOfLibrary(item: LibraryItem, song?: number): PlayerTune {
  const s = parsePsid(item.data);
  const digi = item.digi ?? (s.play === 0 ? { nmi: false, hz: 0 } : undefined);
  const songs = Math.max(1, Math.min(256, s.songs));
  return { name: item.name, from: `the library (${item.file})`, how: null, songs, ...(s.author && s.author !== '<?>' ? { author: s.author } : {}), ...(s.released ? { released: s.released } : {}),
    tune: { data: s.data, load: s.location, init: s.init, play: s.play, song: Math.max(0, Math.min(songs - 1, song ?? s.startSong - 1)), title: item.name, ...(digi ? { digi } : {}), ...(item.busy ? { busy: item.busy } : {}) } };
}

/** the tunes of a playlist that can be played (their files are in the library and are .sid files), as the player takes
 *  them, and which of them the tune at `from` is (the first after it when that one cannot be played) */
export function playlistTunes(list: LibraryPlaylist, items: readonly LibraryItem[], from = 0): { tunes: PlayerTune[]; at: number } {
  const byFile = new Map(items.filter(i => i.kind === 'sid').map(i => [i.file.toLowerCase(), i]));
  const tunes: PlayerTune[] = [];
  let at = -1;
  list.tunes.forEach((t, i) => {
    const item = byFile.get(t.file.toLowerCase());
    if (!item) return;
    try { tunes.push(tuneOfLibrary(item, t.song)); } catch { return; }
    if (at < 0 && i >= from) at = tunes.length - 1;
  });
  return { tunes, at: at < 0 ? Math.max(0, tunes.length - 1) : at };
}


/** the gap the player's window keeps to the app window's edges */
export const PLACE_GAP = 4;
/** Where the player's window (or its strip), `w` × `h`, is shown in an app window `W` × `H` when it was put at `x`, `y`
 *  (null: where it comes by itself, the app window's right edge): the whole of it inside the app window, so that a
 *  window made smaller brings the player in with it. Its place is kept as it was put, so that the app window made
 *  larger again puts it back there. A player larger than the app window has its head inside, at the left and the top. */
export function playerPlace(x: number | null, y: number | null, w: number, h: number, W: number, H: number): { x: number; y: number } {
  const g = PLACE_GAP;
  return { x: Math.max(g, Math.min(W - w - g, x ?? W - w - 24)), y: Math.max(0, Math.min(H - h - g, y ?? 96)) };
}
