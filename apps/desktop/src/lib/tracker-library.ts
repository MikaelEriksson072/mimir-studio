/* SidTracker and the library (spec 10.6, 10.10): the song put in it as it is (.mtrk), instruments of the song put in it,
 * as many as are marked, each in the folder of its kind of sound, and what the library has heard and put in a song. The
 * song as a .sid among the library's SIDs is tracker-files.ts (addTrkToLibrary). */
import { instrumentText, libraryPlace, LIBRARY_SONG_MAX_BYTES, LIBRARY_UNSORTED, libraryFolderOf, newSong, safeFileName, songText, trkInstrumentKind, trkNotesOf, type LibraryItem, type TrkInstrument, type TrkSong } from '@mimir/core';
import type { LibraryAddRequest, LibraryListing } from '../../shared/ipc';
import { useLibrary } from '../store/library';
import { edit, loadKept, savedTrkSong, trk, trkFileIs } from '../store/tracker';
import { insBody, instrumentInfo, many, sameInLibrary, songInfo, songPath } from './library';
import { tuneOfLibrary, type PlayerTune } from './player-tune';
import { songName } from './tracker-bar';
import { homeNote, tryOver, trySound } from './tracker-bring';
import { saveTrk, trkWork } from './tracker-files';
import { trkProjectDir } from './tracker-project';
import { isQuiet } from './tracker-typing';
import { trkUi } from './tracker-ui';
import { errorText } from './util';

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
/** the library's folder as it is now: what was taken out of it by hand can be added again */
async function folder(): Promise<LibraryListing> {
  await useLibrary.getState().load();
  const { listing, error } = useLibrary.getState();
  if (!listing) throw new Error(error ?? 'its folder could not be read');
  return listing;
}
const samePath = (a: string | null, b: string): boolean => !!a && a.replace(/\//g, '\\').toLowerCase() === b.replace(/\//g, '\\').toLowerCase();

let busy = false;
/** one thing at a time: a second press while the first is written would add it twice */
async function alone(what: string, f: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  try { await loadKept(newSong); await f(); } catch (e) { trkUi.toast(`${what}: ${errorText(e)}`, 'err'); } finally { busy = false; }
}

// ---- the song -------------------------------------------------------------------------------------------------------
/** The song as it is now in the library, among SidTracker's songs. One that is in no file yet has that file from then on:
 *  Save writes it there; one with a file of its own is copied; one that is the library's already is saved. */
export const addSongToLibrary = (): Promise<void> => alone('The song was not added to the library', async () => {
  const { song, name: file, path } = trk(), name = songName(song, file);
  if (isQuiet(song)) { trkUi.toast('The song has no notes yet: there is nothing to add to the library', 'info'); return; }
  const listing = await folder(), mine = listing.items.find(i => i.kind === 'songs' && samePath(path, songPath(listing.dir, i.file)));
  if (mine) {
    if (!trk().dirty) trkUi.toast(`This song is in the library already, as ${mine.name}`, 'info');
    else if (await saveTrk()) await useLibrary.getState().load();
    return;
  }
  const bytes = text(songText(song));
  if (bytes.length > LIBRARY_SONG_MAX_BYTES) throw new Error(`with its samples it is ${Math.ceil(bytes.length / 1048576)} MB, and the library keeps songs of ${LIBRARY_SONG_MAX_BYTES / 1048576} MB at the most`);
  const same = sameInLibrary(listing.items, 'songs', bytes), at = same ?? (await useLibrary.getState().add({ kind: 'songs', stem: safeFileName(name), bytes, entry: { name, from: { text: 'SidTracker' } } })).item;
  // (a project's song has its file there, or gets one with the next change)
  if (!path && !trk().path && !trkProjectDir()) savedTrkSong(at.file, songPath(listing.dir, at.file), song);
  trkUi.toast(same ? `This song is in the library already, as ${same.name}`
    : `Added to the library: ${libraryPlace('songs', at.file)}. ${path || trkProjectDir() ? `It is a copy: Save goes on writing ${file ?? path ?? 'the project\'s own'}` : 'Save (Ctrl+S) writes it there from now on'}`, same ? 'info' : 'ok');
});

/** A song of the library was renamed there: the one that is open in SidTracker is that file still, with its title. */
export async function songRenamed(dir: string, was: string, item: LibraryItem): Promise<void> {
  await loadKept(newSong);
  const title = songInfo(item)?.title;
  if (title === undefined || !samePath(trk().path, songPath(dir, was))) return;
  const { dirty } = trk();
  trkFileIs(item.file, songPath(dir, item.file));
  edit('Rename the song', s => (s.title === title ? s : { ...s, title }));
  if (!dirty) savedTrkSong(item.file, songPath(dir, item.file));
}

/** A song of the library as Mimir's own SID player takes it: made into a .sid as the export makes one. */
export async function tuneOfSong(item: LibraryItem): Promise<PlayerTune> {
  const song = songInfo(item);
  if (!song) throw new Error('it is not a SidTracker song');
  if (isQuiet(song)) throw new Error('it has no notes yet');
  const made = await trkWork({ op: 'make', song, at: 0x1000, kind: 'sid' });
  return tuneOfLibrary({ ...item, kind: 'sid', data: made.sid });
}

// ---- instruments ----------------------------------------------------------------------------------------------------
/** Instruments of a song as files for the library (their numbers from 1), each with the folder its name, its sound and
 *  the notes it is played at say; those whose sound the library has already are left out, by name (`same`). */
export function instrumentFiles(song: TrkSong, numbers: readonly number[], from: string, items: readonly LibraryItem[]): { add: LibraryAddRequest[]; same: string[] } {
  const add: LibraryAddRequest[] = [], same: string[] = [], notes = trkNotesOf(song), has = new Set<string>();
  for (const n of numbers) {
    const i = song.instruments[n - 1];
    if (!i) continue;
    const name = i.name.trim() || `Instrument ${n.toString(16).toUpperCase().padStart(2, '0')}`, bytes = text(instrumentText({ ...i, name })), body = insBody(bytes);
    if (has.has(body) || sameInLibrary(items, 'instruments', bytes)) { same.push(name); continue; }
    has.add(body);
    add.push({ kind: 'instruments', stem: safeFileName(name), folder: trkInstrumentKind(i, notes[n - 1]) ?? LIBRARY_UNSORTED, bytes, entry: { name, from: { text: from } } });
  }
  return { add, same };
}
/** which folders so many went to: "3 to Bass, 1 to Drums and 2 to Unsorted" */
export function foldersText(files: readonly string[]): string {
  const by = new Map<string, number>();
  for (const f of files) by.set(libraryFolderOf(f), (by.get(libraryFolderOf(f)) ?? 0) + 1);
  const l = [...by].map(([f, n]) => `${n} to ${f}`);
  return l.length > 1 ? `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}` : l[0] ?? '';
}
/** Instruments of the song put in the library in one go, by their numbers, and said where they went. */
export const addInstrumentsToLibrary = (numbers: readonly number[]): Promise<void> => alone(numbers.length === 1 ? 'The instrument was not added to the library' : 'The instruments were not added to the library', async () => {
  const { song, name } = trk(), listing = await folder(), { add, same } = instrumentFiles(song, numbers, songName(song, name), listing.items);
  const r = add.length ? await useLibrary.getState().importAll(add) : { added: [], failed: [] }, files = r.added.map(a => a.file);
  const there = !same.length ? '' : same.length === 1 ? `${same[0]} is there already` : `${same.length} are there already`;
  const loose = files.some(f => libraryFolderOf(f) === LIBRARY_UNSORTED) ? 'Unsorted has those whose kind could not be told: the Library tab moves an instrument to another folder' : '';
  trkUi.toast([
    files.length === 1 ? `Added to the library: ${libraryPlace('instruments', files[0])}` : files.length ? `Added ${many(files.length, 'instrument')} to the library: ${foldersText(files)}` : '',
    there, r.failed.length ? `Not added: ${r.failed.map(f => `${f.name} (${f.problem})`).join(', ')}` : '', loose,
  ].filter(Boolean).join('. '), r.failed.length ? 'warn' : files.length ? 'ok' : 'info');
});

// ---- heard in the library -------------------------------------------------------------------------------------------
/** the note an instrument of the library is heard at: a bass two octaves down, as the ready-made sounds */
export const homeOf = (item: Pick<LibraryItem, 'file'>): number => homeNote(libraryFolderOf(item.file) === 'Bass' ? 'Bass' : 'Lead');
/** how long the attack of a SID's envelope takes, ms */
const ATTACK = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
/** how long a press that is only a click is heard, ms: until the attack is over and some more (a pad swells slowly) */
export const leastOf = (i: Pick<TrkInstrument, 'ad'>): number => Math.min(3000, 400 + ATTACK[i.ad >> 4]);
let down = 0;
/** An instrument of the library heard at once, beside what plays, until letGo. (The song that was open is there first:
 *  the sound is SidTracker's.) */
export async function hear(item: LibraryItem, note = homeOf(item)): Promise<void> {
  const i = instrumentInfo(item);
  await loadKept(newSong);
  if (!i) return;
  down = performance.now();
  trySound({ instrument: i }, note);
}
export async function letGo(item: LibraryItem): Promise<void> {
  const i = instrumentInfo(item);
  await loadKept(newSong);
  if (i) tryOver(Math.max(0, leastOf(i) - (performance.now() - down)));
}
