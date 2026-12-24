/* The sound of a set, kept as it was heard (SidTracker, spec 10.10). The tracker's worker gives it what it makes, a few
 * hundred samples at a time; here it becomes 16 bits in blocks of some seconds, which are handed over as they are full:
 * the last of a two hour set costs no more than the first. A block whose two sides are the same is kept as one. In the
 * window the blocks are Blobs, which the browser keeps outside the page (and on disk when memory is short), and at last
 * a WAV file, made and written a part at a time. Pure but for the Blobs. */
import { wavHead } from '@mimir/core';

export interface SoundBlock { data: Int16Array<ArrayBuffer>; /** samples, of each side */ n: number; stereo: boolean }
/** the seconds of a block, and the samples a sound that begins or ends in the middle of the music is faded over (5 ms) */
const BLOCK = 4, FADE = 0.005;
/** The most that is kept, in bytes of the WAV file it becomes: just under the 2 GB many programs can open. Two SIDs in
 *  stereo at 48 kHz are 2 h 53 min, one SID twice as long. */
export const SOUND_MOST = 2_000_000_000;

export class SoundRecorder {
  /** the samples it has, and whether its two sides ever were not the same */
  samples = 0; stereo = false;
  /** there is no room for more: what comes is not kept */
  full = false;
  private block: Int16Array<ArrayBuffer>; private n = 0; private two = false; private faded = 0;
  constructor(private readonly rate: number, private readonly give: (b: SoundBlock) => void, private readonly most = SOUND_MOST) { this.block = new Int16Array(rate * BLOCK * 2); }

  add(left: Float32Array, right: Float32Array): void {
    const fade = Math.round(this.rate * FADE);
    for (let i = 0; i < left.length; i++) {
      if (this.n * 2 === this.block.length) this.flush();
      if (this.full) return;
      const up = this.faded < fade ? ++this.faded / fade : 1, o = this.n++ * 2;
      const l = Math.round(Math.max(-1, Math.min(1, left[i] * up)) * 32767), r = left === right ? l : Math.round(Math.max(-1, Math.min(1, right[i] * up)) * 32767);
      this.block[o] = l; this.block[o + 1] = r;
      if (l !== r) this.two = true;
    }
  }
  private flush(): void {
    if (!this.n) return;
    const { n, two } = this, was = this.block;
    this.samples += n; this.stereo ||= two;
    this.block = new Int16Array(this.rate * BLOCK * 2); this.n = 0; this.two = false;
    if (two) this.give({ data: n * 2 === was.length ? was : was.slice(0, n * 2), n, stereo: true });
    else { const data = new Int16Array(n); for (let i = 0; i < n; i++) data[i] = was[i * 2]; this.give({ data, n, stereo: false }); }
    if ((this.samples + this.rate * BLOCK) * (this.stereo ? 4 : 2) > this.most) this.full = true;
  }
  /** the end: what is left handed over, let down over so many seconds (0: over some samples) */
  end(down = 0): void {
    const k = Math.min(this.n, Math.max(1, Math.round(this.rate * Math.max(FADE, down))));
    for (let i = 0; i < k; i++) { const o = (this.n - 1 - i) * 2; this.block[o] = Math.round(this.block[o] * i / k); this.block[o + 1] = Math.round(this.block[o + 1] * i / k); }
    this.flush(); this.full = true;
  }
}

/** a set's sound in the window; `full`: it was longer than what is kept, and is the first part of it */
export interface SetSound { rate: number; samples: number; stereo: boolean; full: boolean; blocks: { blob: Blob; n: number; stereo: boolean }[] }
export const newSound = (rate: number): SetSound => ({ rate, samples: 0, stereo: false, full: false, blocks: [] });
export function soundPut(s: SetSound, b: SoundBlock): void { s.blocks.push({ blob: new Blob([b.data]), n: b.n, stereo: b.stereo }); s.samples += b.n; s.stereo ||= b.stereo; }
/** So many samples taken off its end: the set was over, and the silence went on until it was ended. */
export function soundCut(s: SetSound, samples: number): void {
  for (let n = Math.round(samples), b = s.blocks.at(-1); n > 0 && b; b = s.blocks.at(-1)) {
    const off = Math.min(n, b.n);
    s.blocks.pop(); s.samples -= off; n -= off;
    if (off < b.n) s.blocks.push({ ...b, n: b.n - off, blob: b.blob.slice(0, (b.n - off) * (b.stereo ? 4 : 2)) });
  }
}
export const soundSeconds = (s: Pick<SetSound, 'samples' | 'rate'>): number => s.samples / s.rate;
/** the bytes of its WAV file */
export const soundSize = (s: SetSound): number => 44 + s.samples * (s.stereo ? 4 : 2);
/** Its WAV file, some megabytes at a time: in one channel when the two sides were the same all through. */
export async function* soundFile(s: SetSound, part = 8 * 1024 * 1024): AsyncGenerator<Uint8Array<ArrayBuffer>> {
  let have: Uint8Array<ArrayBuffer>[] = [new Uint8Array(wavHead(s.rate, s.stereo ? 2 : 1, s.samples))], size = 44;
  const all = () => { const out = new Uint8Array(size); let at = 0; for (const x of have) { out.set(x, at); at += x.length; } have = []; size = 0; return out; };
  for (const b of s.blocks) {
    let d = new Int16Array(await b.blob.arrayBuffer());
    if (s.stereo && !b.stereo) { const two = new Int16Array(b.n * 2); for (let i = 0; i < b.n; i++) two[i * 2] = two[i * 2 + 1] = d[i]; d = two; }
    have.push(new Uint8Array(d.buffer)); size += d.byteLength;
    if (size >= part) yield all();
  }
  if (size) yield all();
}
