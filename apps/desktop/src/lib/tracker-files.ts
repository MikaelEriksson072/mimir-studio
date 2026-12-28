/* SidTracker's files (spec 10.10): the song opened, saved and made anew, a .sid taken in, and what comes out of the
 * tracker (workers/tracker-files.worker.ts makes it, off the window's thread). In the desktop app through its dialogs; in
 * a browser a file is picked by the browser and saved as a download. Another song takes the place of one that is not
 * saved only after asking: the question, like the dialogs, is state here, drawn by the bar (TrkBar.tsx).
 */
import { create } from 'zustand';
import { libraryStem, newSong, readSong, songText, trkDemoSong, TRK_EXT, type TrkSong } from '@mimir/core';
import { useLibrary } from '../store/library';
import { asideSaved, keepNow, loadKept, openTrkSong, outsideSong, savedTrkSong, trk, useTrkNow } from '../store/tracker';
import type { TrkFilesAsk, TrkFilesDone, TrkFilesTold } from '../workers/tracker-files.worker';
import { askClosing } from './closing';
import { LIB_KIND, sameInLibrary } from './library';
import { cleanStem, recentOf, recentWith, songFile, songName, songSeconds, stemOf, trkFileKind, type TrkRecent } from './tracker-bar';
import { bringSong, inProject, openProjectSong, removeSong, renameSong, saveProjectSong, songIsNow, trkProjectDir, useTrkProject } from './tracker-project';
import { trkUi } from './tracker-ui';
import { isQuiet } from './tracker-typing';
import { errorText, store } from './util';

const kr = typeof window === 'undefined' ? undefined : window.kr;
/** whether this is the desktop app: its dialogs, library and C64 Ultimate are there */
export const trkDesktop = (): boolean => !!kr;

export type TrkExportKind = 'sid' | 'prg' | 'asm' | 'wav';
interface TrkFilesState {
  /** the dialog that is open over the tracker */
  dialog: 'info' | 'export' | 'import' | 'name' | 'remove' | null;
  /** in a SidTracker project the dialog 'name' asks what a new song's file is called, or what the open one's is to be */
  naming: 'new' | 'rename';
  /** the kind the export dialog shows */
  kind: TrkExportKind;
  /** the .sid the import dialog has */
  sid: { name: string; bytes: Uint8Array; song?: number } | null;
  /** the song is not saved, and `what` is to take its place: the question, until it is answered */
  ask: { what: string; answer: (a: 'save' | 'drop' | 'cancel') => void } | null;
  recent: TrkRecent[];
}
const RECENT = 'kr.tracker.recent';
export const useTrkFiles = create<TrkFilesState>(() => ({ dialog: null, naming: 'new', kind: 'sid', sid: null, ask: null, recent: recentOf(store.get<unknown>(RECENT, [])) }));
const put = (p: Partial<TrkFilesState>) => useTrkFiles.setState(p);
export const closeTrkDialog = (): void => put({ dialog: null, sid: null });
export const showTrkInfo = (): void => put({ dialog: 'info' });
/** the export dialog, on one of its kinds (the last one when none is said) */
export const exportTrk = (kind?: TrkExportKind): void => put({ dialog: 'export', ...(kind ? { kind } : {}) });

const seen = (name: string, path: string | null): void => {
  if (!path) return;
  const recent = recentWith(useTrkFiles.getState().recent, { name, path });
  store.set(RECENT, recent); put({ recent });
};
const forget = (path: string): void => { const recent = useTrkFiles.getState().recent.filter(r => r.path !== path); store.set(RECENT, recent); put({ recent }); };
/** what went wrong, said; `null` is handed on, for the callers that end there */
const failed = (what: string, e: unknown): null => { trkUi.toast(`${what}: ${errorText(e)}`, 'err'); return null; };

// ---- bytes in and out -----------------------------------------------------------------------------------------------
export interface TrkPicked { name: string; bytes: Uint8Array; path: string | null }
/** A file picked by the user and read; null: none was. `extensions` in lower case, without dots. */
export async function pickTrkFile(title: string, what: string, extensions: string[]): Promise<TrkPicked | null> {
  if (kr) {
    const r = await kr.pickFiles({ title, from: 'tracker', filters: [{ name: what, extensions }] });
    if (r?.skipped.length) throw new Error(`${r.skipped[0]} is larger than a file Mimir reads here`);
    const f = r?.files[0];
    return f ? { name: f.name, bytes: f.bytes, path: f.path ?? null } : null;
  }
  return new Promise(done => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = extensions.map(x => `.${x}`).join(',');
    i.onchange = () => { const f = i.files?.[0]; if (f) void f.arrayBuffer().then(b => done({ name: f.name, bytes: new Uint8Array(b), path: null }), () => done(null)); else done(null); };
    i.oncancel = () => done(null);
    i.click();
  });
}
/** A file saved where the user says (in a browser: downloaded). `to`: written there again without asking, when it is a
 *  song that is there. Null: the dialog was cancelled. */
export async function saveTrkFile(name: string, bytes: Uint8Array, title: string, to: string | null = null): Promise<{ name: string; path: string | null } | null> {
  if (kr) {
    const r = await kr.saveFile({ name, bytes, title, from: 'tracker', ...(to ? { to } : {}) });
    return r ? { name: r.path.slice(Math.max(r.path.lastIndexOf('/'), r.path.lastIndexOf('\\')) + 1), path: r.path } : null;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes.slice()])); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return { name, path: null };
}

// ---- the song's file ------------------------------------------------------------------------------------------------
/** Whether another song may take this one's place: at once when it is saved, else as the question is answered. */
async function mayLeave(what: string): Promise<boolean> {
  await loadKept(newSong);
  // (in a project it is in its file a moment after each change: nothing is asked, but when it could not be written)
  if (trk().dirty && trkProjectDir()) await saveProjectSong();
  if (!trk().dirty) return true;
  useTrkFiles.getState().ask?.answer('cancel');
  const a = await new Promise<'save' | 'drop' | 'cancel'>(done => {
    // (its own question goes as it is answered: the one after it may be there before this goes on)
    const ask = { what, answer: (x: 'save' | 'drop' | 'cancel') => { if (useTrkFiles.getState().ask === ask) put({ ask: null }); done(x); } };
    put({ ask });
  });
  return a === 'drop' || (a === 'save' && await saveTrk());
}
/** a song in place of the one that is there, after asking; true: it is there now */
async function instead(what: string, song: () => TrkSong, name: string | null, dirty: boolean, path: string | null): Promise<boolean> {
  if (!await mayLeave(what)) return false;
  // (in a project: one of its songs, or one that is made its own, in a file of its own)
  const mine = inProject(path);
  if (mine) await openProjectSong(mine);
  else if (trkProjectDir()) { const s = song(); await bringSong(s, name ? stemOf(name) : s.title); } else openTrkSong(song(), name, dirty, path);
  // (the time that was played was the other song's)
  useTrkNow.setState({ seconds: 0 });
  closeTrkDialog(); if (!mine) seen(name ?? '', path);
  return true;
}
/** `name`: what its file is called, in a project */
export const newTrk = (name: string | null = null): Promise<boolean> => instead('a new song', newSong, name && `${name}${TRK_EXT}`, false, null).catch(e => !!failed('The song was not made', e));
/** New song as the user asks for it: in a project what it is called is asked first */
export const askNewTrk = async (): Promise<void> => { await loadKept(newSong); if (trkProjectDir()) put({ dialog: 'name', naming: 'new' }); else await newTrk(); };
/** a song of the project that is open */
export const openTrkOfProject = (file: string): Promise<boolean> => (file === useTrkProject.getState().file ? Promise.resolve(true) : instead(file, newSong, file, false, `${trkProjectDir()}\\${file.replace(/\//g, '\\')}`).catch(e => !!failed(`${file} was not opened`, e)));
export async function renameTrk(stem: string): Promise<boolean> {
  try { const was = trk().name, now = await renameSong(stem); trkUi.toast(`${was} is ${now} now`, 'ok'); return true; } catch (e) { return !!failed('The file was not renamed', e); }
}
export async function removeTrk(): Promise<void> {
  try { trkUi.toast(`${await removeSong()} is in the Recycle Bin`, 'ok'); } catch (e) { failed('The song was not deleted', e); }
  closeTrkDialog();
}
/** The demo song, with the keys on its second voice and the instrument that plays most there in the first scene shown: what
 *  is heard first is what the handles change. */
export async function openTrkDemo(): Promise<boolean> {
  if (!await instead('the demo song', trkDemoSong, null, false, null)) return false;
  const { song } = trk(), cell = song.scenes[0].cells[1], used = (cell ? song.patterns[cell.pattern].rows : []).map(r => r.ins).filter(i => i > 0), times = (i: number) => used.filter(x => x === i).length;
  const ins = used.reduce((a, b) => (times(b) > times(a) ? b : a), used[0] ?? 0);
  trk().set({ cursor: { ch: 1, row: 0, col: 0 }, ...(ins ? { ins } : {}) });
  return true;
}
/** a song made elsewhere in the tracker (taken from a .sid): it is in no file yet */
export const openTrkMade = (song: TrkSong, what: string): Promise<boolean> => instead(what, () => song, trkProjectDir() ? what : null, true, null).catch(e => !!failed(`${what} was not opened`, e));

export async function openTrk(): Promise<boolean> {
  try {
    const f = await pickTrkFile('Open a SidTracker song', 'SidTracker songs and SID music', [TRK_EXT.slice(1), 'sid']);
    return f ? await openTrkBytes(f.name, f.bytes, f.path) : false;
  } catch (e) { return !!failed('The song was not opened', e); }
}
/** A file's bytes opened as what they are: a song, or a .sid (`path`: where it is, to save the song there again; `tune`:
 *  which of a .sid's songs, from 0). */
export async function openTrkBytes(name: string, bytes: Uint8Array, path: string | null = null, tune?: number): Promise<boolean> {
  const kind = trkFileKind(bytes);
  if (kind === 'sid') return importSid(bytes, name, tune);
  let song: TrkSong;
  try {
    if (!kind) throw new Error('it is neither a SidTracker song nor a .sid');
    song = readSong(new TextDecoder().decode(bytes));
  } catch (e) { return !!failed(`${name} was not opened`, e); }
  const copied = !!trkProjectDir() && !inProject(path);
  if (!await instead(name, () => song, name, false, path).catch(e => !!failed(`${name} was not opened`, e))) return false;
  trkUi.toast(`Opened ${songName(song, name)}${song.author ? ` by ${song.author}` : ''}${copied ? `: a copy of it is in the project, as ${trk().name}` : ''}`, 'ok');
  return true;
}
/** a song of the list of those opened last */
export async function openTrkRecent(r: TrkRecent): Promise<boolean> {
  if (!kr) return false;
  const cut = Math.max(r.path.lastIndexOf('/'), r.path.lastIndexOf('\\')), dir = r.path.slice(0, cut);
  // (a drive's root keeps its backslash: C:\)
  const got = await kr.files({ op: 'read', at: { dev: 'pc', path: dir.endsWith(':') ? `${dir}\\` : dir }, id: r.path.slice(cut + 1) }).catch((e: unknown) => ({ ok: false as const, error: errorText(e) }));
  if (!got.ok || !got.bytes) { forget(r.path); trkUi.toast(`${r.name} is not in ${dir} any more: it is taken off the list`, 'warn'); return false; }
  return openTrkBytes(r.name, got.bytes, r.path);
}

async function save(as: boolean): Promise<boolean> {
  await loadKept(newSong);
  const { song, name, path } = trk(), project = trkProjectDir();
  try {
    if (project && !as) {
      if (!await saveProjectSong()) throw new Error(trk().unkept ?? 'it was changed meanwhile');
      trkUi.toast(`Saved ${trk().path ?? trk().name}`, 'ok');
      return true;
    }
    const r = await saveTrkFile(songFile(song, name), new TextEncoder().encode(songText(song)), 'Save the song', as ? null : path);
    if (!r) return false;
    // (a project's song is the one in its folder: elsewhere it is a copy of it)
    if (project) {
      const file = inProject(r.path);
      if (file) await songIsNow(file, song);
      trkUi.toast(`Saved ${file ? '' : 'a copy as '}${r.path ?? r.name}${file ? '' : '. The project goes on with its own'}`, 'ok');
      return true;
    }
    // (edited while the dialog was open: the file has the song as it was then)
    savedTrkSong(r.name, r.path, song);
    seen(r.name, r.path);
    trkUi.toast(`Saved ${r.path ?? r.name}`, 'ok');
    return true;
  } catch (e) { return !!failed('The song was not saved', e); }
}
/** the song in the file it has (none yet: where the user says); true: it is saved */
export const saveTrk = (): Promise<boolean> => save(false);
export const saveTrkAs = (): Promise<boolean> => save(true);
/** a kept song that this Mimir cannot read, saved as it was written */
export async function saveAside(): Promise<void> {
  const a = trk().aside[0];
  if (!a) return;
  try { const r = await saveTrkFile(a.name ?? `song${TRK_EXT}`, new TextEncoder().encode(a.text), 'Save the song that was put aside'); if (r) { await asideSaved(); trkUi.toast(`Saved ${r.path ?? r.name}`, 'ok'); } }
  catch (e) { failed('The song was not saved', e); }
}
// (the window closes: a song that is in no file and that Mimir could not keep would be gone)
askClosing(async () => {
  const slow = await Promise.race([keepNow().then(() => false), new Promise<boolean>(r => { setTimeout(() => r(true), 1500); })]), { dirty, unkept, song, name } = trk();
  if (dirty && (slow || unkept)) return { what: songName(song, name), why: unkept ?? 'its storage does not answer', save: saveTrk };
  // (a project is open: the song that waits outside of it)
  const o = outsideSong();
  return o?.dirty && o.unkept ? { what: songName(o.song, o.name), why: o.unkept, save: async () => {
    const r = await saveTrkFile(songFile(o.song, o.name), new TextEncoder().encode(songText(o.song)), 'Save the song', o.path).catch((e: unknown) => failed('The song was not saved', e));
    if (r) o.dirty = false;
    return !!r;
  } } : null;
});

// ---- the library ----------------------------------------------------------------------------------------------------
/** a .sid that was made of a song, put among the library's SIDs */
export async function sidToLibrary(sid: Uint8Array, name: string, more = ''): Promise<void> {
  const from = { text: 'SidTracker' };
  const r = await useLibrary.getState().add({ kind: 'sid', stem: libraryStem(name, from), bytes: sid, entry: { name, from } });
  trkUi.toast(`Added to the library: ${LIB_KIND.sid.folder}\\${r.item.file}${more && `. ${more}`}`, more ? 'warn' : 'ok');
}
let adding = false;
/** The song as it is now put in the library as a .sid, made as the export makes it, at $1000. */
export async function addTrkToLibrary(): Promise<void> {
  if (adding) return;
  adding = true;
  try {
    await loadKept(newSong);
    const { song, name: file } = trk(), name = songName(song, file);
    if (isQuiet(song)) { trkUi.toast('The song has no notes yet: there is nothing to add to the library', 'info'); return; }
    const made = await trkWork({ op: 'make', song, at: 0x1000, kind: 'sid' });
    // (the folder as it is now: a song taken out of it by hand can be added again)
    await useLibrary.getState().load();
    const { listing, error } = useLibrary.getState();
    if (!listing) throw new Error(error ?? 'its folder could not be read');
    const same = sameInLibrary(listing.items, 'sid', made.sid);
    if (same) trkUi.toast(`This song is in the library already, as ${same.name}`, 'info'); else await sidToLibrary(made.sid, name, made.warnings.join('. '));
  } catch (e) { failed('The song was not added to the library', e); } finally { adding = false; }
}

// ---- a .sid taken in ------------------------------------------------------------------------------------------------
/** a .sid picked, and taken in */
export async function pickSid(): Promise<boolean> {
  try {
    const f = await pickTrkFile('Import a .sid into SidTracker', 'SID music', ['sid']);
    return f ? await importSid(f.bytes, f.name) : false;
  } catch (e) { return !!failed('The .sid was not opened', e); }
}
/** A .sid in SidTracker: one of its own is opened as the song it was made from; any other is listened to, in the import
 *  dialog, which this opens (with the song picked before, `song` from 0; else the one the tune starts with). */
export async function importSid(bytes: Uint8Array, name: string, song?: number): Promise<boolean> {
  await loadKept(newSong);
  let own: TrkSong | null = null;
  try { own = (await trkWork({ op: 'own', bytes })).song; } catch (e) { return !!failed(`${name} was not opened`, e); }
  if (own) {
    const song = own;
    if (!await openTrkMade(song, name)) return false;
    trkUi.toast(`${name} was made with SidTracker: its notes and instruments are as they were. The names of its scenes, patterns and instruments are not in a .sid`, 'ok');
    return true;
  }
  put({ dialog: 'import', sid: { name, bytes, song } });
  return false;
}

// ---- the worker -----------------------------------------------------------------------------------------------------
/** Something of the files' worker: an answer for `ask`, `told` with how far it is (0-1). A worker for each: `stop`
 *  ends it at once, and what was waited for never comes. */
export function trkWork<A extends TrkFilesAsk>(ask: A, told?: (part: number) => void, stop?: AbortSignal): Promise<TrkFilesDone<A['op']>> {
  return new Promise((done, no) => {
    const w = new Worker(new URL('../workers/tracker-files.worker.ts', import.meta.url), { type: 'module', name: 'mimir-tracker-files' });
    const over = () => w.terminate();
    stop?.addEventListener('abort', over, { once: true });
    w.onmessage = (e: MessageEvent<TrkFilesTold>) => {
      const m = e.data;
      if (m.t === 'part') { told?.(m.part); return; }
      stop?.removeEventListener('abort', over); over();
      if (m.t === 'done') done(m.done as TrkFilesDone<A['op']>); else no(new Error(m.error));
    };
    w.onerror = e => { over(); no(new Error(e.message || 'the worker stopped')); };
    w.postMessage(ask);
  });
}
/** the seconds of a .wav: the song once through, and some more to fade out over where it goes round */
export const soundOf = (song: TrkSong): { seconds: number; fade: number } => { const fade = song.loop >= 0 ? 6 : 0; return { seconds: Math.min(1200, songSeconds(song, 600) + (fade || 1.5)), fade }; };
/** The song exported where the user says, as the export dialog makes it with what stands in it as it opens (at $1000, a
 *  .wav once through). Null: it was not, which has been said when it went wrong. */
export async function exportTrkFile(kind: TrkExportKind): Promise<{ warnings: string[] } | null> {
  try {
    await loadKept(newSong);
    const { song, name } = trk(), made = kind === 'wav' ? null : await trkWork({ op: 'make', song, at: 0x1000, kind });
    const bytes = made?.file ?? await trkWork({ op: 'sound', song, ...soundOf(song), rate: 44_100 });
    const r = await saveTrkFile(exportFile(song, name, `.${kind}`), bytes, `Export the song as .${kind}`);
    if (!r) return null;
    trkUi.toast(`Exported ${r.path ?? r.name}`, 'ok');
    return { warnings: made?.warnings ?? [] };
  } catch (e) { return failed('The song was not exported', e); }
}
/** the name an export is saved under: the title's, else the song file's */
export const exportFile = (song: TrkSong, name: string | null, ext: string): string => `${cleanStem(song.title) || (name ? cleanStem(stemOf(name)) : '') || 'song'}${ext}`;
