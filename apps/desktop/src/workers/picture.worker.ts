/* Picture worker: Convert picture (spec 13.5w) off the UI thread. A conversion takes 0.1 to 0.4 s and is made again
 * for every setting that is moved, so the window asks for one at a time, the latest. The picture is kept here, so its
 * pixels are sent once and not with every conversion. */
import * as Comlink from 'comlink';
import { convAim, convertPicture, convFile, convFrames, convRgba, type ConvOptions, type Rgba } from '@mimir/core';

/** a picture converted: as the C64 shows it (`c64`, RGBA, two frames blended) and what it aimed at (`aim`), both
 *  320 × 200; the colours of its frames' pixels; the file; how far off it is; its background and the colours it
 *  uses (bit n: colour n) */
export interface PictureMade {
  c64: Uint8ClampedArray; aim: Uint8ClampedArray; frames: Uint8Array[]; file: Uint8Array;
  diff: number; bg: number; used: number;
}

let src: Rgba | null = null;

const api = {
  /** the picture the conversions that follow are made of */
  source(img: Rgba | null): void { src = img; },
  convert(opts: ConvOptions): PictureMade | null {
    if (!src) return null;
    const r = convertPicture(src, opts), frames = convFrames(r.picture);
    let used = 0;
    for (const f of frames) for (let i = 0; i < f.length; i++) used |= 1 << f[i];
    const c64 = convRgba(r.picture, opts.palette).data as Uint8ClampedArray, aim = convAim(src, opts).data as Uint8ClampedArray, file = convFile(r.picture, opts.format);
    return Comlink.transfer({ c64, aim, frames, file, diff: r.diff, bg: r.picture.bg, used }, [c64.buffer, aim.buffer, file.buffer, ...frames.map(f => f.buffer)]);
  },
  /** how far off the picture kept is with these settings (the dithers compared) */
  diff(opts: ConvOptions): number | null { return src ? convertPicture(src, opts).diff : null; },
  /** another picture converted to its file, the picture kept left as it is (all the marked pictures converted) */
  once(img: Rgba, opts: ConvOptions): Uint8Array {
    const file = convFile(convertPicture(img, opts).picture, opts.format);
    return Comlink.transfer(file, [file.buffer]);
  },
};

export type PictureApi = typeof api;
Comlink.expose(api);
