/* The song SidTracker has open, kept by the app (spec 10.10): in the browser's database, as a song with samples can be
 * larger than localStorage takes. It is written a moment after each change, so that the song is there again when Mimir
 * is started, saved in a file or not. One that cannot be read (a newer Mimir's) is put aside as it was written, and is
 * there until it is in a file. */
import { errorText } from './util';
import { readSong, songText, type TrkSong } from '@mimir/core';

const DB = 'mimir-sidtracker', STORE = 'kept';
/** `path`: the file it was opened from or saved in, on this computer, to save it there again */
export interface TrkKept { song: TrkSong; name: string | null; dirty: boolean; path?: string | null }
/** a song put aside, and why */
export interface TrkAside { name: string | null; text: string; why: string }
/** `problem`: what there is to say of a kept song that could not be read, and is in its own file */
export interface TrkFound { kept: TrkKept | null; aside: TrkAside[]; problem?: string }
interface Row { text: string; name: string | null; dirty: boolean; path?: string | null }

const open = (): Promise<IDBDatabase> => new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error ?? new Error('the database could not be opened'));
});
const done = <T>(r: IDBRequest<T>): Promise<T> => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error ?? new Error('the database could not be used')); });

const kept = async <T>(f: (s: IDBObjectStore) => Promise<T>): Promise<T> => {
  const db = await open();
  try {
    const t = db.transaction(STORE, 'readwrite'), over = new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error('the database could not be written')); });
    // (what is asked for can fail before the end of it is waited for)
    over.catch(() => undefined);
    const r = await f(t.objectStore(STORE));
    await over;
    return r;
  } finally { db.close(); }
};
const asideIn = async (s: IDBObjectStore): Promise<TrkAside[]> => (await done(s.get('aside')) as TrkAside[] | undefined) ?? [];

/** The song kept in place of the one before. `unseen`: that one could not be looked at, and is put aside first when it
 *  was not saved; those put aside are given back then (else null). */
export const keepSong = (k: TrkKept, unseen = false): Promise<TrkAside[] | null> => kept(async s => {
  let aside: TrkAside[] | null = null;
  if (unseen) {
    const was = await done(s.get('song')) as Row | undefined;
    aside = await asideIn(s);
    if (was?.dirty) { aside = [...aside, { name: was.name ?? null, text: was.text, why: 'it could not be reached as Mimir started' }]; await done(s.put(aside, 'aside')); }
  }
  await done(s.put({ text: songText(k.song), name: k.name, dirty: k.dirty, path: k.path ?? null } satisfies Row, 'song'));
  return aside;
});
/** The song kept (null: there is none, or it cannot be read), and those put aside. It throws when they cannot be reached. */
export const keptSong = (): Promise<TrkFound> => kept(async s => {
  const v = await done(s.get('song')) as Row | undefined, aside = await asideIn(s);
  if (!v) return { kept: null, aside };
  try { return { kept: { song: readSong(v.text), name: v.name ?? null, dirty: v.dirty === true, path: typeof v.path === 'string' ? v.path : null }, aside }; }
  catch (e) {
    const why = errorText(e);
    if (!v.dirty) return { kept: null, aside, ...(v.name ? { problem: `${v.name}, the song that was open the last time, could not be read: ${why}` } : {}) };
    aside.push({ name: v.name ?? null, text: v.text, why });
    await done(s.put(aside, 'aside')); await done(s.delete('song'));
    return { kept: null, aside };
  }
});
/** the first of those put aside is in a file: it goes */
export const dropAside = (): Promise<void> => kept(async s => { await done(s.put((await asideIn(s)).slice(1), 'aside')); });
