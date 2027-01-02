/* The C64 pictures the templates that show one can take besides the project's and the library's (spec 10.8): those Convert
 * picture in Files has written, and those picked from a folder, the last first. Kept while the app runs. */
import { create } from 'zustand';
import { ASM_TEMPLATES, pictureFileMode } from '@mimir/core';
import { useCodeLib } from './codelib';

/** `from`: converted in Files, or a file picked; `where`: the folder or disk image it is in, by its name */
export interface RecentPicture { id: number; file: string; bytes: Uint8Array; from: 'converted' | 'picked'; where: string }

const MOST = 24;
let last = 0;
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);

export const usePictures = create<{ list: RecentPicture[]; add: (p: Omit<RecentPicture, 'id'>) => number }>((set, get) => ({
  list: [],
  add: p => {
    const id = ++last, now = { ...p, bytes: p.bytes.slice(), id };
    // (the same file written again is the one, as it is now)
    set({ list: [now, ...get().list.filter(x => !(x.file === p.file && (x.where === p.where || same(x.bytes, p.bytes))))].slice(0, MOST) });
    return id;
  },
}));

/** The animations of sprites Paint has exported, and those picked from a folder, for the macro that plays one (.msan), the last
 *  first. Kept while the app runs. */
export interface RecentAnim { id: number; file: string; bytes: Uint8Array; from: 'exported' | 'picked'; where: string }
export const useAnims = create<{ list: RecentAnim[] }>(() => ({ list: [] }));
/** one more of them, which its template has chosen then; its key there */
export function offerAnim(a: Omit<RecentAnim, 'id'>): string {
  const id = ++last;
  // (the same file exported again is the one, as it is now)
  useAnims.setState(s => ({ list: [{ ...a, bytes: a.bytes.slice(), id }, ...s.list.filter(x => !(x.file === a.file && x.where === a.where))].slice(0, MOST) }));
  const { tplEdits, set } = useCodeLib.getState(), { anim: _, ...rest } = tplEdits.spriteanim ?? {};
  set({ tplEdits: { ...tplEdits, spriteanim: rest } });
  return `r:${id}`;
}

/** the picture the viewer of its mode shows, chosen for its settings (`key` as in AsmInputChoice) */
export function choosePicture(file: string, bytes: Uint8Array, key: string): void {
  const mode = pictureFileMode(file, bytes), t = ASM_TEMPLATES.find(x => x.picture === mode);
  if (!mode || !t) return;
  const { tplEdits, set } = useCodeLib.getState();
  set({ tplEdits: { ...tplEdits, [t.id]: { ...(tplEdits[t.id] ?? {}), picture: key } } });
}

/** a picture just converted in Files (`where`: the folder or the image it was written in): the template of its mode has
 *  it chosen */
export function offerPicture(file: string, bytes: Uint8Array, where: string): void {
  choosePicture(file, bytes, `r:${usePictures.getState().add({ file, bytes, from: 'converted', where })}`);
}
