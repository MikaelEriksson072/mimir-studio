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

