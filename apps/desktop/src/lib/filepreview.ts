/* The picture a file of the file manager is, for the small one shown while the cursor is on it (spec 13.5u): which rows
 * are pictures, as far as the listing says, and a file's bytes made pixels. A picture of this computer's (what Convert
 * picture takes), a C64 picture in one of the paint programs' formats (Koala Painter, FLI, interlaced …) and Mimir's own
 * of characters and sprites (.mchr, .mspr). */
import { CONV_FORMAT_LIST, CONV_FORMATS, CONV_MODES, convRgba, GFX_PIC_EXT, isGfxPic, isPcPicture, isPictureFile, readGfxPic, readPictureFile, type Rgba } from '@mimir/core';
import type { FmEntry, FmPlace } from '../../shared/ipc';
import { picImage, picWhat } from './gfxpic';
import { readPcPictureAt } from './picconv';

/** the most bytes read for it: over the network a large photo would take the device's time for a glance at it */
export const PREVIEW_MAX = 16 * 1024 * 1024, PREVIEW_MAX_FTP = 1024 * 1024;
/** the most pixels a side a picture of this computer's is kept with here (it is shown small) */
const SIDE = 640;

const GFX = new RegExp(`\\.(${Object.values(GFX_PIC_EXT).join('|')})$`, 'i');
/** what says that a row is a picture: its name; or (a program saved under any name) a paint program's length, and in a disk
 *  image where it loads too, which its bytes then have to bear out; null: it is none */
export type PreviewBy = 'name' | 'size';
export function previewBy(e: FmEntry): PreviewBy | null {
  if (e.kind === 'dir' || e.sub || e.holds || e.readable === false || !e.size) return null;
  if (isPictureFile(e.name) || GFX.test(e.name) || (e.kind === 'file' && isPcPicture(e.name))) return 'name';
  if (e.kind === 'c64' && e.type !== 'PRG') return null;
  return CONV_FORMAT_LIST.some(f => CONV_FORMATS[f].size === e.size && (e.load == null || CONV_FORMATS[f].load === e.load)) ? 'size' : null;
}
/** why a picture is not read to be shown: it is too large (null: it is read) */
export function previewTooLarge(e: Pick<FmEntry, 'size'>, dev: FmPlace['dev']): string | null {
  const most = dev === 'ult' ? PREVIEW_MAX_FTP : PREVIEW_MAX;
  return (e.size ?? 0) > most ? `more than ${most / 1048576} MB${dev === 'ult' ? ', too much to fetch over the network for this' : ''}` : null;
}

/** a picture to show: its pixels, what it is in a few words, and whether they are a C64's */
export interface FilePreview { img: Rgba; what: string; c64: boolean }

/** A C64 picture's file, or one of Mimir's own, as a C64 shows it (two frames in turn: blended); null: it is neither. */
export function c64Preview(name: string, bytes: Uint8Array): FilePreview | { problem: string } | null {
  if (isGfxPic(bytes) || GFX.test(name)) {
    const p = readGfxPic(bytes);
    if ('problem' in p) return p;
    const { width, height, rgba } = picImage(p, 'all');
    return { img: { width, height, data: rgba }, what: picWhat(p), c64: true };
  }
  const r = readPictureFile(name, bytes);
  if ('problem' in r) return isPictureFile(name) ? r : null;
  const f = CONV_FORMATS[r.format];
  return { img: convRgba(r.picture), what: `${f.label}, ${CONV_MODES[f.mode].label}`, c64: true };
}

/** The picture in a file, or why it cannot be shown; null: it is no picture (only its length was that of one). */
export async function filePreview(name: string, bytes: Uint8Array, by: PreviewBy): Promise<FilePreview | { problem: string } | null> {
  if (by === 'size' || !isPcPicture(name)) {
    const p = c64Preview(name, bytes);
    return p && 'problem' in p && by === 'size' ? null : p;
  }
  const r = await readPcPictureAt(bytes, name, SIDE);
  return 'problem' in r ? r : { img: r.img, what: `${r.width} × ${r.height} pixels`, c64: false };
}

/** How large a picture of w × h pixels is shown in a room of so many CSS pixels (`dpr` of the display's to each): one that
 *  fits is as large as whole pixels of the display's allow, three times its size at most, and `sharp`; a larger one is made
 *  smaller, smoothly. */
export function previewSize(w: number, h: number, room: { w: number; h: number }, dpr: number): { w: number; h: number; sharp: boolean } {
  const fit = Math.min(room.w * dpr / w, room.h * dpr / h);
  const k = fit >= 1 ? Math.max(1, Math.min(Math.floor(fit), Math.floor(3 * dpr))) : fit;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)), sharp: fit >= 1 };
}
