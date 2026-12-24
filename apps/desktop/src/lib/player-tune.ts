/* What Mimir's own SID player is handed (spec 8.6): a tune, and the tunes it is one of (a playlist of the library, or
 * the library's SIDs), which the player's arrows go through. Nothing here needs the window: lib/sid-player.ts plays
 * them. */
import { parsePsid, sidModel, type LibraryItem, type LibraryPlaylist, type PsidInfo, type SidModel, type SidPlayerOptions } from '@mimir/core';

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
  /** what its .sid's header says it was made for: not given, the tune is no .sid */
  file?: TuneFile;
  /** why its file holds nothing the player can play; it is said in the player's window */
  problem?: string;
}

/** What a .sid's header says a tune was made for: the clock, each SID's model, how play is called (`speed`: a bit a song,
 *  as PsidInfo has it) and whether it is an RSID, whose init starts what plays */
export interface TuneFile { clock: PsidInfo['clock']; models: PsidInfo['sids'][number]['model'][]; speed: number; rsid: boolean }

/** the SID model picked in the player: one of the two for every tune, or the one each tune's file says */
export type SidModelPick = SidModel | 'file';
export const sidModelPick = (v: unknown): SidModelPick => (v === 'file' ? 'file' : sidModel(v));
/** The model of each of a tune's SIDs, by the one picked. A file that does not say (or says both) is played on the
 *  8580; its second and third SID are as the first when it says nothing of them. */
export function tuneModels(t: PlayerTune | null, pick: SidModelPick): SidModel[] {
  const n = 1 + (t?.tune.sids?.length ?? 0), said = t?.file?.models ?? [];
  if (pick !== 'file') return Array.from({ length: n }, () => pick);
  const first = sidModel(said[0]);
  return Array.from({ length: n }, (_, i) => (said[i] === 6581 || said[i] === 8580 ? said[i] : first));
}

/** the latch of CIA 1's timer A that calls a tune whose song says so, as the KERNAL has it (60 a second), and the one
 *  that is a frame of an NTSC C64 (263 lines of 65 cycles) */
const KERNAL_LATCH = { pal: 0x4025, ntsc: 0x4295 }, NTSC_FRAME = 263 * 65 - 1;
/** A song of a tune as the player's driver takes it: the song, and by what its file says of it how play is called. */
export function tuneSong(t: PlayerTune, song: number): SidPlayerOptions {
  const f = t.file;
  if (!f) return { ...t.tune, song };
  const { timer: _was, ntsc: _too, ...tune } = t.tune, ntsc = f.clock === 'ntsc', latch = ntsc ? KERNAL_LATCH.ntsc : KERNAL_LATCH.pal;
  const cia = !f.rsid && ((f.speed >>> Math.max(0, Math.min(31, song))) & 1) !== 0;
  // (an RSID's init finds the KERNAL's timer interrupt running, and that of a PSID with no play whose speed bit is set;
  // one from Mimir, whose digi is known, has its own)
  const timer = tune.play ? (cia ? { latch, own: true } : ntsc ? { latch: NTSC_FRAME } : null) : (f.rsid || cia) && !tune.digi?.hz && !tune.digi?.irq ? { latch } : null;
  return { ...tune, song, ...(ntsc ? { ntsc } : {}), ...(timer ? { timer } : {}) };
}
/** the registers of a tune's SIDs as the player tells them: $19 of each, one after the other */
export const SID_REGS = 0x19;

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

/** Whether the SID makes no sound, or with more than one none of them: the three voices' envelopes are at 0 (0-255 each)
 *  or the volume is, and the volume register is not written as samples are (`volumeHz`: its writes a second). */
export function quietNow(o: { env: readonly number[]; regs: ArrayLike<number>; volumeHz: number }): boolean {
  if (o.volumeHz > 0) return false;
  for (let i = 0; i * 3 < o.env.length; i++) if (((o.regs[i * SID_REGS + 0x18] ?? 0) & 0x0f) !== 0 && o.env.slice(i * 3, i * 3 + 3).some(v => v > 0)) return false;
  return true;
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
  const songs = Math.max(1, Math.min(256, s.songs)), first = Math.max(0, Math.min(songs - 1, song ?? s.startSong - 1)), sids = s.sids.slice(1).map(x => x.address);
  const problem = s.mus ? 'its file is a Compute!\'s Sidplayer song (.mus) alone, without the player that reads it' : s.basic ? 'its tune is a BASIC program, which RUN starts: the player calls machine code' : null;
  const t: PlayerTune = { name: item.name, from: `the library (${item.file})`, how: null, songs, ...(s.author && s.author !== '<?>' ? { author: s.author } : {}), ...(s.released ? { released: s.released } : {}),
    ...(problem ? { problem } : {}), file: { clock: s.clock, models: s.sids.map(x => x.model), speed: s.speed, rsid: s.rsid },
    tune: { data: s.data, load: s.location, init: s.init, play: s.play, song: first, title: item.name, ...(digi ? { digi } : {}), ...(item.busy ? { busy: item.busy } : {}), ...(sids.length ? { sids } : {}) } };
  return { ...t, tune: tuneSong(t, first) };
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
