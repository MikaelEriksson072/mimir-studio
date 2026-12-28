/* SidTracker in a project of its own (spec 10.11). A SidTracker project is a folder: each song is a file in it (.mtrk, with
 * the song's instruments and samples), and the project file has how SidTracker is set there, which song is open and what
 * is no part of a song but of the work with it. While such a project is open the song is written to its file a moment
 * after each change, and the settings are the project's; what SidTracker has outside of projects waits as it is, and is
 * there again when the project is left. Which project that is the project store says: this follows it. */
import { create } from 'zustand';
import { newSong, readSong, songText, trackerInfo, TRK_EXT, type TrackerProjectInfo, type TrackerSongPlace, type TrkSong } from '@mimir/core';
import type { ProjectHome } from '../../shared/ipc';
import { useProject } from '../store/project';
import { keepNow, openTrkSong, prefsNow, savedTrkSong, trk, trkKeptIn, trkPlaced, trkSaveNow, trkTurnTo, useTracker } from '../store/tracker';
import { joinPath } from './asmopen';
import { cleanStem, stemOf } from './tracker-bar';
import { trkUi } from './tracker-ui';
import { errorText } from './util';

const kr = typeof window === 'undefined' ? undefined : window.kr;
/** the largest song that is written in a project (what the main process takes in one go) */
const SONG_MAX = 16 * 1024 * 1024;

/** `dir`: the project's folder (null: no SidTracker project is open), `songs`: the songs in it, `file`: the one that is open
 *  (null: it is in no file until it is changed). All as paths in the folder, with / */
export interface TrkProject { dir: string | null; name: string; songs: readonly string[]; file: string | null }
const NONE: TrkProject = { dir: null, name: '', songs: [], file: null };
export const useTrkProject = create<TrkProject>(() => NONE);
/** the folder of the SidTracker project that is open */
export const trkProjectDir = (): string | null => useTrkProject.getState().dir;

/** `written`: the song as its file has it, `mtime`: when that was written (0: it is not known to be there) */
interface Open { home: ProjectHome; file: string | null; written: TrkSong | null; mtime: number; places: Record<string, TrackerSongPlace> }
let open: Open | null = null;
const base = (file: string): string => file.slice(file.lastIndexOf('/') + 1);
const full = (o: Open, file: string): string => joinPath(o.home.dir, file.replace(/\//g, '\\'));
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const text = (s: string): string => s.replace(/\r\n/g, '\n');

// ---- the folder -----------------------------------------------------------------------------------------------------
interface Found { path: string; mtime: number }
const songsIn = async (dir: string): Promise<Found[]> => (await kr!.assemblerList({ dir })).entries.filter(e => !e.dir && e.path.toLowerCase().endsWith(TRK_EXT)).map(({ path, mtime }) => ({ path, mtime }));
const listed = (o: Open, songs: readonly Found[]): void => {
  const now = songs.map(s => s.path), { songs: was, file } = useTrkProject.getState();
  if (o === open && (file !== o.file || now.length !== was.length || now.some((x, i) => x !== was[i]))) useTrkProject.setState({ songs: now, file: o.file });
};
/** a song's name that no file in the folder has: `stem`, or that and a number */
export function freeSongFile(stem: string, taken: readonly string[]): string {
  const s = cleanStem(stem) || 'song';
  for (let n = 1; ; n++) { const file = `${s}${n > 1 ? ` ${n}` : ''}${TRK_EXT}`; if (!taken.some(t => same(t, file))) return file; }
}
const readFile = async (o: Open, file: string): Promise<{ text: string; mtime: number }> => { const r = await kr!.assemblerRead({ dir: o.home.dir, path: file, as: 'bytes' }); return { text: new TextDecoder().decode(r.bytes), mtime: r.mtime }; };
async function writeFile(o: Open, file: string, what: string): Promise<number> {
  const bytes = new TextEncoder().encode(what);
  if (bytes.length > SONG_MAX) throw new Error(`with its samples the song is ${Math.ceil(bytes.length / 1048576)} MB, and a project keeps songs of ${SONG_MAX / 1048576} MB at the most`);
  return (await kr!.assemblerWrite({ dir: o.home.dir, path: file, bytes })).mtime;
}

// ---- the song that is open ------------------------------------------------------------------------------------------
/** one thing at a time with the files: what one has written the next one knows of */
let turn: Promise<unknown> = Promise.resolve();
const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const p = turn.then(f, f); turn = p.catch(() => undefined); return p; };

/** The song written to its file, when it is not there as it is now. A file that something else has written meanwhile is not
 *  lost: it is kept beside it under another name. */
const writeSong = (): Promise<void> => inTurn(writeOpen);
async function writeOpen(): Promise<void> {
  const o = open, { song } = trk();
  if (!o || song === o.written) return;
  const there = await songsIn(o.home.dir), file = o.file ?? freeSongFile(song.title || o.home.name, there.map(s => s.path)), now = o.file ? there.find(s => same(s.path, file)) : undefined;
  if (now && o.mtime && Math.abs(now.mtime - o.mtime) > 1) {
    const other = (await readFile(o, file)).text;
    if (text(other) !== (o.written ? songText(o.written) : '') && text(other) !== songText(song)) {
      const aside = freeSongFile(`${stemOf(file)} (other)`, there.map(s => s.path));
      await writeFile(o, aside, other); there.push({ path: aside, mtime: 0 });
      trkUi.toast(`${base(file)} was changed outside of Mimir while you worked on it: that one is ${aside} now, and yours is ${base(file)}`, 'warn');
    }
  }
  o.mtime = await writeFile(o, file, songText(song));
  o.file = file; o.written = song;
  savedTrkSong(base(file), full(o, file), song);
  listed(o, now || there.some(s => same(s.path, file)) ? there : [...there, { path: file, mtime: o.mtime }].sort((a, b) => a.path.localeCompare(b.path, undefined, { sensitivity: 'base', numeric: true })));
  noteSoon();
}
/** (one that could not be written was asked about before: tracker-files.ts) */
const lastOf = (): Promise<void> => writeOpen().catch(() => undefined);
/** The song put in its file now, also one that was not changed since it was made; false: it could not be. */
export async function saveProjectSong(): Promise<boolean> {
  if (open && !open.file) open.written = null;
  await trkSaveNow();
  return !trk().dirty && !trk().unkept;
}

/** a song put in the tracker as the one of the project in `file` */
function show(o: Open, song: TrkSong, file: string | null, mtime: number): void {
  o.file = file; o.written = song; o.mtime = mtime;
  openTrkSong(song, file && base(file), false, file && full(o, file));
  const p = file ? o.places[file] : undefined, rows = (i: number): number => song.scenes[i]?.rows ?? 0;
  if (p) {
    trkPlaced({ ranges: Object.fromEntries(Object.entries(p.ranges ?? {}).filter(([i, r]) => r.from < r.to && r.to <= rows(Number(i)))), muted: p.muted ?? 0, armed: p.armed ?? 0, transpose: p.transpose ?? 0 });
  }
  if (o === open) useTrkProject.setState({ file });
}

/** A song of the project opened, in place of the one that is there (which is in its file: tracker-files.ts sees to that) */
export const openProjectSong = (file: string): Promise<void> => inTurn(async () => {
  const o = open;
  if (!o) throw new Error('the project is not open any more');
  const r = await readFile(o, file), song = readSong(r.text);
  await lastOf(); note();
  show(o, song, file, r.mtime); note();
});
/** A song from elsewhere (new, a .sid's, a file outside of the project) made one of the project's, in a file of its own. The
 *  name of that file is given back. */
export const bringSong = (song: TrkSong, stem: string): Promise<string> => inTurn(async () => {
  const o = open;
  if (!o) throw new Error('the project is not open any more');
  const there = await songsIn(o.home.dir), file = freeSongFile(stem || song.title || 'song', there.map(s => s.path)), mtime = await writeFile(o, file, songText(song));
  await lastOf(); note();
  show(o, song, file, mtime); note();
  listed(o, await songsIn(o.home.dir));
  return file;
});
/** the song's path in the project (null: it is not in its folder) */
export function inProject(path: string | null): string | null {
  const dir = trkProjectDir()?.replace(/\//g, '\\').replace(/\\+$/, ''), p = path?.replace(/\//g, '\\');
  return dir && p && same(p.slice(0, dir.length + 1), `${dir}\\`) ? p.slice(dir.length + 1).replace(/\\/g, '/') : null;
}
/** The song was saved by the user under a name of their own in the project's folder: that file is the one that is open. */
export const songIsNow = (file: string, song: TrkSong): Promise<void> => inTurn(async () => {
  const o = open;
  if (!o) return;
  const there = await songsIn(o.home.dir);
  note(); if (o.file && o.places[o.file]) o.places[file] = o.places[o.file];
  o.file = file; o.written = song; o.mtime = there.find(s => same(s.path, file))?.mtime ?? 0;
  savedTrkSong(base(file), full(o, file), song);
  listed(o, there); note();
});
/** The file of the song that is open given another name (`stem`, without its ending). */
export async function renameSong(stem: string): Promise<string> {
  await saveProjectSong();
  return inTurn(async () => {
    const o = open, was = o?.file;
    if (!o || !was) throw new Error('the song is in no file yet');
    const name = cleanStem(stem);
    if (!name) throw new Error('a file needs a name');
    const to = `${was.slice(0, was.length - base(was).length)}${name}${TRK_EXT}`;
    if (to === was) return to;
    await kr!.assemblerChange({ dir: o.home.dir, op: 'rename', path: was, to });
    o.file = to;
    if (o.places[was]) { o.places[to] = o.places[was]; delete o.places[was]; }
    savedTrkSong(base(to), full(o, to), o.written ?? trk().song);
    listed(o, await songsIn(o.home.dir)); note();
    return to;
  });
}
/** The song that is open moved to the Recycle Bin; another one of the project is there then, or a new one. */
export async function removeSong(): Promise<string> {
  await keepNow();
  return inTurn(async () => {
    const o = open, was = o?.file;
    if (!o || !was) throw new Error('the song is in no file yet');
    await kr!.assemblerChange({ dir: o.home.dir, op: 'remove', path: was });
    const there = await songsIn(o.home.dir);
    o.file = null; delete o.places[was];
    await showFirst(o, there, null);
    listed(o, there); note();
    return base(was);
  });
}
/** `want`, or the first song there is that can be read; with none a new one, which has a file once it is changed */
async function firstOf(o: Open, there: readonly Found[], want: string | null): Promise<{ song: TrkSong; file: string | null; mtime: number }> {
  const files = there.map(s => s.path), first = files.find(f => want && same(f, want));
  for (const f of [...(first ? [first] : []), ...files.filter(x => x !== first)].slice(0, 20)) {
    try { const r = await readFile(o, f); return { song: readSong(r.text), file: f, mtime: r.mtime }; }
    catch (e) { trkUi.toast(`${base(f)} was not opened: ${errorText(e)}. It is left as it is`, 'err'); }
  }
  return { song: newSong(), file: null, mtime: 0 };
}
const showFirst = async (o: Open, there: readonly Found[], want: string | null): Promise<void> => { const f = await firstOf(o, there, want); show(o, f.song, f.file, f.mtime); };

/** Looked at again as the window comes to the front: the songs there are, and whether the one that is open was changed by
 *  something else (git, another program). It is read again then. */
export async function lookAgain(): Promise<void> {
  if (!open) return;
  await keepNow();
  await inTurn(async () => {
    const o = open;
    if (!o) return;
    const there = await songsIn(o.home.dir), at = o.file ? there.find(s => same(s.path, o.file!)) : undefined;
    listed(o, there);
    if (!o.file || trk().song !== o.written) return;
    if (!at) {
      // (said once: with the next change it is written again)
      if (o.mtime) { o.mtime = 0; trkUi.toast(`${base(o.file)} is not in the project's folder any more. It is still here in SidTracker: Save, or the next change, writes it again`, 'warn'); }
      return;
    }
    if (o.mtime && Math.abs(at.mtime - o.mtime) <= 1) return;
    const r = await readFile(o, at.path), was = o.written;
    if (text(r.text) === songText(was)) { o.mtime = r.mtime; return; }
    let song: TrkSong;
    try { song = readSong(r.text); } catch (e) {
      if (o.mtime !== r.mtime) trkUi.toast(`${base(at.path)} was changed outside of Mimir and cannot be read: ${errorText(e)}. SidTracker has the song as it was`, 'err');
      o.mtime = r.mtime; return;
    }
    if (trk().song !== was) return;
    const { scene, view } = trk();
    show(o, song, at.path, r.mtime);
    trk().set({ view, scene: Math.min(scene, song.scenes.length - 1) });
    trkUi.toast(`${base(at.path)} was changed outside of Mimir: it is read again`, 'info');
  });
}

// ---- the project file -----------------------------------------------------------------------------------------------
let noting: ReturnType<typeof setTimeout> | 0 = 0;
/** the settings and the song that is open put in the project, a moment after they were changed (the project is saved then) */
function noteSoon(): void { clearTimeout(noting); noting = setTimeout(note, 400); }
function note(): void {
  clearTimeout(noting); noting = 0;
  const o = open, s = useProject.getState();
  if (!o || !s.present.tracker || s.home?.dir !== o.home.dir) return;
  const { ranges, muted, armed, transpose, record, overdub } = trk();
  if (o.file) o.places[o.file] = { ranges: { ...ranges }, muted, armed, transpose };
  const info = trackerInfo({ song: o.file, settings: { ...prefsNow(), record, overdub }, songs: o.places });
  if (JSON.stringify(info) !== JSON.stringify(s.present.tracker)) s.amend(d => { d.tracker = info; });
}
/** What is not in the project yet put in it, at once, before the project is saved; the song's file is waited for. */
export function flushTrkProject(): Promise<void> { if (!open) return Promise.resolve(); note(); return keepNow().then(note); }
useTracker.subscribe((s, was) => { if (open && (s.ranges !== was.ranges || s.muted !== was.muted || s.armed !== was.armed || s.transpose !== was.transpose || s.record !== was.record || s.overdub !== was.overdub)) noteSoon(); });

// ---- the project that is open ---------------------------------------------------------------------------------------
async function go(home: ProjectHome | null, info: TrackerProjectInfo): Promise<void> {
  await trkTurnTo(async () => {
    if (!home) return () => { clearTimeout(noting); open = null; trkKeptIn(null); useTrkProject.setState(NONE); };
    const o: Open = { home, file: null, written: null, mtime: 0, places: structuredClone(info.songs ?? {}) }, there = await songsIn(home.dir), first = await firstOf(o, there, info.song ?? null);
    for (const f of Object.keys(o.places)) if (!there.some(s => s.path === f)) delete o.places[f];
    return () => {
      clearTimeout(noting); open = o;
      useTrkProject.setState({ dir: home.dir, name: home.name, songs: there.map(s => s.path), file: first.file });
      trkKeptIn({ song: writeSong, prefs: noteSoon }, info.settings);
      trk().set({ record: info.settings?.record !== false, overdub: info.settings?.overdub === true });
      show(o, first.song, first.file, first.mtime);
    };
  });
}
let at: ProjectHome | null = null;
/** the project store has another project, or none: SidTracker goes there */
function follow(): void {
  const { home, present } = useProject.getState(), to = kr && home && present.tracker && !present.asm ? home : null;
  if ((to?.dir ?? null) === (at?.dir ?? null)) return;
  at = to;
  go(to, structuredClone(present.tracker ?? {})).catch((e: unknown) => trkUi.toast(`The project's songs could not be opened: ${errorText(e)}`, 'err'));
}
useProject.subscribe(follow);
follow();
if (typeof window !== 'undefined') window.addEventListener('focus', () => { void lookAgain().catch(() => undefined); });
