/* SidTracker's samples (spec 10.10): a sound file made into a sample a song can have (song.ts), and what the sample
 * editor does to one. A WAV and an AIFF are read here, what else a browser can decode comes as its samples already (TrkSampleEditor),
 * and bytes with no head are read as the user says, or as they look (rawGuess).
 *
 * The C64 plays a sample as the volume, sixteen levels some thousand times a second, so what is kept is plenty: one
 * channel, eight bits, 16 kHz at most, and six seconds (which is the whole of a C64's memory at 8 kHz). Pure: no DOM. */
import { SAMPLE_PERIOD_MIN, sampleNibbles, trkClock, type TrkSample } from '@mimir/core';

/** the most samples a second that are kept, the longest sample in seconds, and the rates the C64 is given */
export const PCM_RATE_MAX = 16_000, SAMPLE_SECONDS_MAX = 6;
export const RATE_LOW = 1000, RATE_HIGH = 9000;
/** percent */
export const GAIN_MAX = 800;
/** the memory a song has for itself, $0800-$cfff: what the samples' share is counted of */
export const SONG_MEMORY = 0xd000 - 0x0800;

/** a sound as it came: one channel, -1 to 1 */
export interface Sound { rate: number; data: Float32Array }

// ---- files ----------------------------------------------------------------------------------------------------------
export const SOUND_EXT: readonly string[] = ['wav', 'mp3', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'm4a', 'aac', 'webm'];
export const RAW_EXT: readonly string[] = ['raw', 'bin', 'pcm', 'smp', 'sam'];
export const extOf = (name: string): string => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';
/** a sample's name from its file's */
export const sampleName = (file: string): string => (file.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '').replace(/[_\s]+/g, ' ').trim() || 'Sample').slice(0, 40);

/** channels into one: their mean */
export function mixed(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 1) return channels[0];
  const n = channels.reduce((m, c) => Math.min(m, c.length), Infinity), out = new Float32Array(Number.isFinite(n) ? n : 0);
  for (const c of channels) for (let i = 0; i < out.length; i++) out[i] += c[i] / channels.length;
  return out;
}

/** A WAV file's sound: whole numbers of 8, 16, 24 or 32 bits, or floating point of 32 or 64, any number of channels.
 *  Throws with what is wrong when it is none of these. */
export function readWav(b: Uint8Array): Sound {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4));
  if (b.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('it is not a WAV file');
  let fmt: { kind: number; channels: number; rate: number; bits: number; block: number } | null = null, at = -1, size = 0;
  for (let o = 12; o + 8 <= b.length;) {
    const id = tag(o), n = d.getUint32(o + 4, true), body = o + 8;
    if (id === 'fmt ' && body + 16 <= b.length) {
      let kind = d.getUint16(body, true);
      const bits = d.getUint16(body + 14, true), channels = d.getUint16(body + 2, true);
      // (extensible: the format is the first two bytes of its long name)
      if (kind === 0xfffe && n >= 26 && body + 26 <= b.length) kind = d.getUint16(body + 24, true);
      fmt = { kind, channels, rate: d.getUint32(body + 4, true), bits, block: d.getUint16(body + 12, true) || channels * ((bits + 7) >> 3) };
    } else if (id === 'data') { at = body; size = Math.min(n, b.length - body); if (fmt) break; }
    o = body + n + (n & 1);
  }
  if (!fmt) throw new Error('the WAV does not say what format it has');
  if (at < 0) throw new Error('the WAV has no sound in it');
  const { kind, channels, rate, bits, block } = fmt, w = (bits + 7) >> 3;
  if (!channels || !rate || block < w * channels) throw new Error('the WAV\'s format makes no sense');
  let read: (o: number) => number;
  if (kind === 1 && w === 1) read = o => (b[o] - 128) / 128;
  else if (kind === 1 && w === 2) read = o => d.getInt16(o, true) / 0x8000;
  else if (kind === 1 && w === 3) read = o => (b[o] | (b[o + 1] << 8) | (d.getInt8(o + 2) << 16)) / 0x800000;
  else if (kind === 1 && w === 4) read = o => d.getInt32(o, true) / 0x80000000;
  else if (kind === 3 && w === 4) read = o => d.getFloat32(o, true);
  else if (kind === 3 && w === 8) read = o => d.getFloat64(o, true);
  else throw new Error(kind === 1 || kind === 3 ? `${bits} bits a sample is not a WAV Mimir reads` : 'the WAV is compressed: save it as PCM (uncompressed)');
  const n = Math.floor(size / block), data = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let c = 0; c < channels; c++) v += read(at + i * block + c * w);
    data[i] = Number.isFinite(v) ? v / channels : 0;
  }
  return { rate, data };
}

/** An AIFF file's sound (the Mac's and the Amiga's): whole numbers of 8 to 32 bits, or floating point, high byte first
 *  or, as an AIFC says (sowt), low. No browser reads one. Throws with what is wrong when it is none of these. */
export function readAiff(b: Uint8Array): Sound {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (o: number) => String.fromCharCode(...b.subarray(o, o + 4));
  if (b.length < 12 || tag(0) !== 'FORM' || !/^AIF[FC]$/.test(tag(8))) throw new Error('it is not an AIFF file');
  let channels = 0, bits = 0, rate = 0, pack = 'NONE', at = -1, size = 0;
  for (let o = 12; o + 8 <= b.length;) {
    const id = tag(o), n = d.getUint32(o + 4), body = o + 8;
    if (id === 'COMM' && body + 18 <= b.length) {
      channels = d.getUint16(body); bits = d.getUint16(body + 6);
      // (the rate is a floating point number of 80 bits: the power of two, and what it is taken of)
      rate = d.getUint32(body + 10) * Math.pow(2, (d.getUint16(body + 8) & 0x7fff) - 16_383 - 31);
      if (tag(8) === 'AIFC' && body + 22 <= b.length) pack = tag(body + 18);
    } else if (id === 'SSND' && body + 8 <= b.length) { at = body + 8 + d.getUint32(body); size = Math.min(body + n, b.length) - at; }
    o = body + n + (n & 1);
  }
  if (!channels) throw new Error('the AIFF does not say what format it has');
  if (at < 0) throw new Error('the AIFF has no sound in it');
  const real = /^fl(32|64)$/i.test(pack), low = pack === 'sowt', w = (bits + 7) >> 3;
  if (!real && !low && !/^(NONE|twos|in24|in32)$/.test(pack)) throw new Error('the AIFF is compressed: save it uncompressed');
  let read: (o: number) => number;
  if (real && (w === 4 || w === 8)) read = o => (w === 4 ? d.getFloat32(o) : d.getFloat64(o));
  else if (!real && w === 1) read = o => d.getInt8(o) / 128;
  else if (!real && w === 2) read = o => d.getInt16(o, low) / 0x8000;
  else if (!real && w === 3) read = o => (low ? b[o] | (b[o + 1] << 8) | (d.getInt8(o + 2) << 16) : (d.getInt8(o) << 16) | (b[o + 1] << 8) | b[o + 2]) / 0x800000;
  else if (!real && w === 4) read = o => d.getInt32(o, low) / 0x80000000;
  else throw new Error(`${bits} bits a sample is not an AIFF Mimir reads`);
  return { rate, data: Float32Array.from({ length: Math.max(0, Math.floor(size / (w * channels))) }, (_, i) => {
    let v = 0;
    for (let c = 0; c < channels; c++) v += read(at + (i * channels + c) * w);
    return Number.isFinite(v) ? v / channels : 0;
  }) };
}

/** how bytes with no head are read: a byte each, or two samples of four bits in each */
export type RawKind = 'signed' | 'unsigned' | 'low' | 'high';
export const RAW_KINDS: readonly { kind: RawKind; name: string; what: string }[] = [
  { kind: 'unsigned', name: '8 bits, unsigned', what: 'A byte a sample, silence at 128 ($80): most .raw files of the PC and the Amiga\'s converters' },
  { kind: 'signed', name: '8 bits, signed', what: 'A byte a sample, silence at 0: as the Amiga has them' },
  { kind: 'low', name: '4 bits, low first', what: 'Two samples a byte, the low four bits played first: as most C64 players have them' },
  { kind: 'high', name: '4 bits, high first', what: 'Two samples a byte, the high four bits played first' },
];
export function readRaw(b: Uint8Array, kind: RawKind): Float32Array {
  if (kind === 'signed' || kind === 'unsigned') return Float32Array.from(b, v => (kind === 'signed' ? (v << 24 >> 24) / 128 : (v - 128) / 128));
  const out = new Float32Array(b.length * 2);
  b.forEach((v, i) => { const lo = ((v & 15) - 7.5) / 7.5, hi = ((v >> 4) - 7.5) / 7.5; out[i * 2] = kind === 'low' ? lo : hi; out[i * 2 + 1] = kind === 'low' ? hi : lo; });
  return out;
}
/** Which way the bytes are read as a sound: that in which a sample is nearest the one before it, for its loudness. */
export function rawGuess(b: Uint8Array): RawKind {
  let best: RawKind = 'unsigned', least = Infinity;
  for (const { kind } of RAW_KINDS) {
    const x = readRaw(b.subarray(0, 16_384), kind);
    const mean = x.reduce((s, v) => s + v, 0) / (x.length || 1);
    let steps = 0, size = 1e-6;
    for (let i = 1; i < x.length; i++) { steps += (x[i] - x[i - 1]) ** 2; size += (x[i] - mean) ** 2; }
    const rough = steps / size;
    if (rough < least * 0.98) { least = rough; best = kind; }
  }
  return best;
}

// ---- made into a sample ---------------------------------------------------------------------------------------------
/** A sound at another rate. What the new rate has no room for is taken out first (a windowed sinc, 16 lobes each way),
 *  so that nothing of it folds back as tones that were never there. */
export function resampled(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to || !x.length) return x;
  const step = from / to, cut = Math.min(1, to / from) * (to < from ? 0.94 : 1), half = 16 / cut, FINE = 256;
  const table = new Float32Array(Math.ceil(half * FINE) + 2);
  for (let i = 0; i < table.length; i++) {
    const t = i / FINE, u = t / half, a = Math.PI * t * cut;
    // (a Blackman window over the sinc)
    table[i] = u >= 1 ? 0 : (t ? Math.sin(a) / a : 1) * cut * (0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u));
  }
  const n = Math.max(1, Math.round(x.length / step)), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = i * step, a = Math.max(0, Math.ceil(c - half)), b = Math.min(x.length - 1, Math.floor(c + half));
    let v = 0;
    for (let j = a; j <= b; j++) { const p = Math.abs(j - c) * FINE, k = p | 0; v += x[j] * (table[k] + (table[k + 1] - table[k]) * (p - k)); }
    out[i] = v;
  }
  return out;
}

/** A sound as a sample of a song: brought down to what is kept, its loudest place to full level. `cut`: the seconds it
 *  had when only the first six were taken (null: all of it is there). Throws when it is empty or silent. */
export function soundSample(name: string, s: Sound, playAt = 0): { sample: TrkSample; cut: number | null } {
  if (!s.data.length || !(s.rate >= 100)) throw new Error('there is no sound in it');
  const seconds = s.data.length / s.rate, long = seconds > SAMPLE_SECONDS_MAX + 0.005;
  const part = long ? s.data.subarray(0, Math.floor(SAMPLE_SECONDS_MAX * s.rate)) : s.data;
  const pcmRate = Math.max(1000, Math.round(Math.min(PCM_RATE_MAX, s.rate)));
  const x = resampled(part, s.rate, pcmRate);
  // (a level it rests at that is not the middle takes room from the sound)
  const mean = x.reduce((m, v) => m + v, 0) / x.length;
  let top = 0;
  for (const v of x) top = Math.max(top, Math.abs(v - mean));
  if (top < 1e-4) throw new Error('it is silent');
  const pcm = Int8Array.from(x, v => Math.round((v - mean) / top * 124));
  // (a cut end is let down, not broken off)
  if (long) { const f = Math.min(pcm.length, Math.round(pcmRate * 0.02)); for (let i = 0; i < f; i++) pcm[pcm.length - 1 - i] = Math.round(pcm[pcm.length - 1 - i] * i / f); }
  const rate = Math.max(RATE_LOW, Math.min(RATE_HIGH, Math.round(playAt || Math.min(8000, pcmRate))));
  return { sample: { name: name.slice(0, 40), pcm, pcmRate, rate, from: 0, to: pcm.length, loop: -1, gain: 100, dither: false }, cut: long ? seconds : null };
}

// ---- what the editor shows ------------------------------------------------------------------------------------------
/** a sample of `pcm` as the editor draws it: 1 is where the sixteen levels end */
export const sampleHeight = (v: number, gain: number): number => v * gain / 12_000;
/** the height over which a sample is cut off: what is nearer the highest of the sixteen levels than that is still it */
export const CUT_OFF = 12_800 / 12_000;
/** the gain that brings a peak to a height */
export const gainFor = (height: number, peak: number): number => Math.max(5, Math.min(GAIN_MAX, Math.round(height * 12_000 / Math.max(1, peak))));
/** the loudest place of the part that is played, 0-128 */
export function samplePeak(s: TrkSample): number {
  let m = 0;
  for (let i = s.from; i < s.to; i++) { const v = s.pcm[i]; if (v > m) m = v; else if (-v > m) m = -v; }
  return m;
}
/** the lowest and the highest of `pcm` in each of `columns` equal parts of [a, b) */
export function samplePeaks(pcm: Int8Array, a: number, b: number, columns: number): { lo: Int8Array; hi: Int8Array } {
  const lo = new Int8Array(columns), hi = new Int8Array(columns), step = (b - a) / columns;
  for (let c = 0; c < columns; c++) {
    const from = Math.max(0, Math.floor(a + c * step)), to = Math.min(pcm.length, Math.max(from + 1, Math.floor(a + (c + 1) * step)));
    let l = 127, h = -128;
    for (let i = from; i < to; i++) { const v = pcm[i]; if (v < l) l = v; if (v > h) h = v; }
    if (h >= l) { lo[c] = l; hi[c] = h; }
  }
  return { lo, hi };
}

/** the samples it is on the C64, the bytes they take (two a byte) and the seconds it sounds at C-4 */
export function sampleSize(s: TrkSample): { count: number; bytes: number; seconds: number } {
  const count = Math.max(0, Math.floor((s.to - s.from) * s.rate / s.pcmRate));
  return { count, bytes: Math.ceil(count / 2), seconds: count / s.rate };
}
/** the bytes all the samples of a song take, and what share that is of the memory a song has (percent) */
export function samplesMemory(list: readonly TrkSample[]): { bytes: number; percent: number } {
  const bytes = list.reduce((n, s) => n + sampleSize(s).bytes, 0);
  return { bytes, percent: bytes * 100 / SONG_MEMORY };
}
/** a number of bytes as it is said: 640 bytes, 4.2 KB */
export const bytesText = (n: number): string => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`);
/** the highest rate a sample's interrupt keeps up with */
export const rateLimit = (clock: 'pal' | 'ntsc'): number => Math.floor(trkClock({ clock }) / SAMPLE_PERIOD_MIN);

/** Where in `pcm` the C64 is when it has played `part` (0-1) of the sample. */
export const placeInPcm = (s: TrkSample, part: number): number => s.from + part * (s.to - s.from);
/** the levels the C64 is given, once for each sample as it is */
const made = new WeakMap<TrkSample, { data: Uint8Array; loop: number }>();
export function levelsOf(s: TrkSample): { data: Uint8Array; loop: number } {
  let d = made.get(s);
  if (!d) made.set(s, d = sampleNibbles(s));
  return d;
}

// ---- what is done to it ---------------------------------------------------------------------------------------------
/** the loudest place of the part that is played at the top of the sixteen levels (the same sample: it is there already) */
export function fitLevel(s: TrkSample): TrkSample {
  const p = samplePeak(s), top = sampleHeight(p, s.gain);
  if (!p || (top > 0.97 && top <= CUT_OFF)) return s;
  const gain = gainFor(1, p);
  return gain === s.gain ? s : { ...s, gain };
}
/** the part that is played, backwards */
export function reversed(s: TrkSample): TrkSample {
  if (s.to - s.from < 2) return s;
  const pcm = s.pcm.slice();
  pcm.subarray(s.from, s.to).reverse();
  return { ...s, pcm };
}
/** the last part of what is played (a third) let down to silence */
export function fadedOut(s: TrkSample, part = 1 / 3): TrkSample {
  const n = Math.floor((s.to - s.from) * part);
  if (n < 1) return s;
  const pcm = s.pcm.slice();
  for (let i = 0; i < n; i++) pcm[s.to - 1 - i] = Math.round(pcm[s.to - 1 - i] * i / n);
  return { ...s, pcm };
}
/** what is before the start and after the end thrown away */
export function cropped(s: TrkSample): TrkSample {
  if (s.from === 0 && s.to === s.pcm.length || s.to <= s.from) return s;
  return { ...s, pcm: s.pcm.slice(s.from, s.to), from: 0, to: s.to - s.from, loop: s.loop < 0 ? -1 : Math.max(0, s.loop - s.from) };
}
/** the least of a sample that is played, in samples of `pcm` */
export const PART_MIN = 32;
/** One of its three places moved: the start, the end, or where it goes round from. The start and the end keep a little
 *  between them, and the place it goes round from stays inside them. */
export function movedPlace(s: TrkSample, which: 'from' | 'to' | 'loop', to: number): TrkSample {
  const at = Math.round(to), n = s.pcm.length, least = Math.min(PART_MIN, n);
  if (which === 'from') {
    const from = Math.max(0, Math.min(s.to - least, at));
    return from === s.from ? s : { ...s, from, loop: s.loop < 0 ? -1 : Math.max(from, s.loop) };
  }
  if (which === 'to') {
    const end = Math.max(s.from + least, Math.min(n, at));
    return end === s.to ? s : { ...s, to: end, loop: s.loop < 0 ? -1 : Math.min(s.loop, end - least) };
  }
  const loop = Math.max(s.from, Math.min(s.to - least, at));
  return loop === s.loop ? s : { ...s, loop };
}
/** the place near `at` where the wave goes upwards through its middle, for a loop that does not click (`at`: there is none near) */
export function quietPlace(pcm: Int8Array, at: number, reach: number): number {
  for (let k = 0; k <= reach; k++) for (const i of [at - k, at + k]) if (i > 0 && i < pcm.length && pcm[i - 1] < 0 && pcm[i] >= 0) return i;
  return at;
}
