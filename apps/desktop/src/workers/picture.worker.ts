/* Picture worker: Convert picture (spec 13.5w) off the UI thread. A conversion takes 0.1 to 0.6 s and is made again
 * for every setting that is moved, so the window asks for one at a time, the latest. The picture is kept here, so its
 * pixels are sent once and not with every conversion. */
import * as Comlink from 'comlink';
import type { Rgba } from '@mimir/core';
import { make, madeDiff, madeFiles, type Made, type MadeData, type MadeFile } from '../lib/convmade';
import type { ConvJob, ConvPrefs } from '../lib/picconv';

let src: Rgba | null = null;
/** (moved to the window, not copied: the pictures are made anew each time) */
const sent = <T,>(v: T, parts: (ArrayBufferView | null | undefined)[]): T => Comlink.transfer(v, [...new Set(parts.filter((p): p is ArrayBufferView => !!p).map(p => p.buffer as ArrayBuffer))]);
const files = (list: MadeFile[]) => sent(list, list.map(f => f.bytes));

const api = {
  /** the picture the conversions that follow are made of */
  source(img: Rgba | null): void { src = img; },
  convert(job: ConvJob): Made | null {
    if (!src) return null;
    const m = make(src, job);
    return sent(m, [m.c64.data, m.aim.data, m.file, m.set?.data, ...m.frames, ...m.layers.map(l => l.data)]);
  },
  /** the files of what was made (sprites, characters and a picture over the border: a program is assembled for them) */
  files(m: MadeData, out: ConvPrefs['out'], name: string): MadeFile[] { return files(madeFiles(m, out, name)); },
  /** how far off the picture kept is with these settings (the dithers compared) */
  diff(job: ConvJob): number | null { return src ? madeDiff(src, job) : null; },
  /** another picture converted, the picture kept left as it is (all the marked pictures converted) */
  once(img: Rgba, job: ConvJob): MadeData {
    const { file, mat, chars, border } = make(img, job);
    return { file, mat, chars, border };
  },
};

export type PictureApi = typeof api;
Comlink.expose(api);
