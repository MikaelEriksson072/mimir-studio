/* SidTracker's samples and list of instruments (src/lib/tracker-samples.ts, src/lib/tracker-instruments.ts, spec
 * 10.10): sound files read, brought down to what a song keeps, and what the sample editor does to them; the pictures
 * and what of the list sounds. */
import { describe, expect, it } from 'vitest';
import { emptyRow, newInstrument, newPattern, newSong, trkPreset, trkPresetSamples, WAVE, wavFile, type TrkInstrument, type TrkSample } from '@mimir/core';
import { instrumentPath, instrumentWords, pictureEnvelope, samplePath, soundingInstruments } from '../src/lib/tracker-instruments';
import {
  bytesText, cropped, CUT_OFF, extOf, fadedOut, fitLevel, gainFor, levelsOf, mixed, movedPlace, PCM_RATE_MAX, quietPlace, rawGuess, rateLimit, readAiff, readRaw, readWav, resampled, reversed, sampleHeight, sampleName, samplePeak, samplePeaks,
  sampleSize, samplesMemory, SAMPLE_SECONDS_MAX, SONG_MEMORY, soundSample,
} from '../src/lib/tracker-samples';

const sine = (hz: number, rate: number, seconds: number, level = 0.5) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => level * Math.sin(2 * Math.PI * hz * i / rate));
/** how much of a tone there is in a sound */
function tone(x: Float32Array, hz: number, rate: number): number {
  let a = 0, b = 0;
  for (let i = 0; i < x.length; i++) { a += x[i] * Math.sin(2 * Math.PI * hz * i / rate); b += x[i] * Math.cos(2 * Math.PI * hz * i / rate); }
  return 2 * Math.hypot(a, b) / x.length;
}
/** a WAV of whole or floating numbers, `values` a frame each with its channels */
function wav(kind: number, bits: number, rate: number, frames: number[][], opts: { extensible?: boolean; extra?: boolean } = {}): Uint8Array {
  const ch = frames[0].length, w = bits / 8, head = opts.extensible ? 40 : 16, extra = opts.extra ? 8 + 3 + 1 : 0, size = frames.length * ch * w;
  const b = new Uint8Array(12 + 8 + head + extra + 8 + size), d = new DataView(b.buffer), str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  str(0, 'RIFF'); d.setUint32(4, b.length - 8, true); str(8, 'WAVEfmt '); d.setUint32(16, head, true);
  d.setUint16(20, opts.extensible ? 0xfffe : kind, true); d.setUint16(22, ch, true); d.setUint32(24, rate, true); d.setUint32(28, rate * ch * w, true); d.setUint16(32, ch * w, true); d.setUint16(34, bits, true);
  if (opts.extensible) { d.setUint16(36, 22, true); d.setUint16(44, kind, true); }
  let o = 20 + head;
  // (a chunk of an odd length, with the byte that evens it out)
  if (extra) { str(o, 'LIST'); d.setUint32(o + 4, 3, true); o += extra; }
  str(o, 'data'); d.setUint32(o + 4, size, true); o += 8;
  for (const f of frames) for (const v of f) {
    if (kind === 3) { if (bits === 64) d.setFloat64(o, v, true); else d.setFloat32(o, v, true); }
    else if (bits === 8) b[o] = Math.round(v * 128) + 128;
    else if (bits === 16) d.setInt16(o, Math.round(v * 0x8000), true);
    else if (bits === 24) { const n = Math.round(v * 0x800000); b[o] = n & 255; b[o + 1] = (n >> 8) & 255; b[o + 2] = (n >> 16) & 255; }
    else d.setInt32(o, Math.round(v * 0x80000000), true);
    o += w;
  }
  return b;
}
const VALUES = [0, 0.25, -0.5, 0.75, -1];

describe('a WAV read', () => {
  it('reads whole numbers of 8, 16, 24 and 32 bits and floating point of 32 and 64', () => {
    for (const [kind, bits] of [[1, 8], [1, 16], [1, 24], [1, 32], [3, 32], [3, 64]]) {
      const s = readWav(wav(kind, bits, 11_025, VALUES.map(v => [v])));
      expect(s.rate).toBe(11_025);
      expect([...s.data].map(v => Math.round(v * 100) / 100), `${kind}/${bits}`).toEqual(VALUES);
    }
  });
  it('makes one channel of two, and passes over what it does not know', () => {
    expect([...readWav(wav(1, 16, 44_100, [[0.5, 0], [-0.5, -0.25]], { extra: true })).data]).toEqual([0.25, -0.375]);
  });
  it('reads an extensible one as the format it names', () => {
    expect([...readWav(wav(3, 32, 48_000, [[0.5], [-0.25]], { extensible: true })).data]).toEqual([0.5, -0.25]);
    expect([...readWav(wav(1, 24, 48_000, [[0.5], [-0.25]], { extensible: true })).data]).toEqual([0.5, -0.25]);
  });
  it('reads what SidTracker writes itself, and one that is cut short', () => {
    const left = sine(440, 8000, 0.01), file = wavFile({ left, right: left }, 8000, false);
    const s = readWav(file);
    expect(s.data.length).toBe(left.length);
    expect(s.data[5]).toBeCloseTo(left[5], 3);
    expect(readWav(file.subarray(0, 44 + 20)).data.length).toBe(10);
  });
  it('says what is wrong', () => {
    expect(() => readWav(new Uint8Array(50))).toThrow('not a WAV');
    expect(() => readWav(wav(2, 8, 8000, [[0]]))).toThrow('compressed');
    expect(() => readWav(wav(1, 16, 8000, [[0]]).subarray(0, 36))).toThrow('no sound');
  });
});

describe('an AIFF read', () => {
  /** one of whole numbers, `pack`: an AIFC's name for how they lie */
  function aiff(bits: number, frames: number[][], pack = ''): Uint8Array {
    const w = bits / 8, ch = frames[0].length, comm = pack ? 24 : 18, size = 8 + frames.length * ch * w, b = new Uint8Array(12 + 8 + comm + 8 + size), d = new DataView(b.buffer);
    const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
    str(0, 'FORM'); d.setUint32(4, b.length - 8); str(8, pack ? 'AIFC' : 'AIFF'); str(12, 'COMM'); d.setUint32(16, comm);
    d.setUint16(20, ch); d.setUint32(22, frames.length); d.setUint16(26, bits);
    // (22050 as a number of 80 bits: 2 to the 14th, and 22050 / 2^14 with its one written out)
    d.setUint16(28, 16_383 + 14); d.setUint32(30, 22_050 * 2 ** 17);
    if (pack) str(38, pack);
    let o = 20 + comm; str(o, 'SSND'); d.setUint32(o + 4, size); o += 16;
    for (const f of frames) for (const v of f) {
      if (pack.startsWith('fl')) d.setFloat32(o, v); else if (bits === 8) d.setInt8(o, v * 128); else if (bits === 16) d.setInt16(o, v * 0x8000, pack === 'sowt');
      else if (bits === 24) { const n = v * 0x800000; b[o] = (n >> 16) & 255; b[o + 1] = (n >> 8) & 255; b[o + 2] = n & 255; } else d.setInt32(o, v * 0x80000000);
      o += w;
    }
    return b;
  }
  it('reads whole numbers and floating point, either byte first, and makes one channel of two', () => {
    for (const [bits, pack] of [[8, ''], [16, ''], [24, ''], [32, ''], [16, 'sowt'], [32, 'fl32']] as const) {
      const s = readAiff(aiff(bits, VALUES.map(v => [v]), pack));
      expect(s.rate).toBe(22_050);
      expect([...s.data], `${bits} ${pack}`).toEqual(VALUES);
    }
    expect([...readAiff(aiff(16, [[0.5, 0], [-0.5, -0.25]])).data]).toEqual([0.25, -0.375]);
  });
  it('says what is wrong', () => {
    expect(() => readAiff(new Uint8Array(50))).toThrow('not an AIFF');
    expect(() => readAiff(aiff(16, [[0]], 'ima4'))).toThrow('compressed');
    expect(() => readAiff(aiff(16, [[0]]).subarray(0, 38))).toThrow('no sound');
  });
});

describe('bytes with no head', () => {
  const x = sine(300, 8000, 0.25, 0.9);
  const signed = Uint8Array.from(x, v => Math.round(v * 127) & 255), unsigned = Uint8Array.from(x, v => Math.round(v * 127) + 128);
  const nib = Array.from(x, v => Math.round(v * 7.5 + 7.5)), pack = (low: boolean) => Uint8Array.from({ length: nib.length >> 1 }, (_, i) => (low ? nib[i * 2] | (nib[i * 2 + 1] << 4) : nib[i * 2 + 1] | (nib[i * 2] << 4)));
  it('are read four ways, and which one it is is seen', () => {
    for (const [kind, b] of [['signed', signed], ['unsigned', unsigned], ['low', pack(true)], ['high', pack(false)]] as const) {
      expect(rawGuess(b), kind).toBe(kind);
      const got = readRaw(b, kind);
      expect(got.length).toBe(x.length);
      expect(Math.abs(got[20] - x[20])).toBeLessThan(0.08);
    }
  });
});

describe('a sound made into a sample', () => {
  it('keeps a tone, and folds nothing back that the new rate has no room for', () => {
    const low = resampled(sine(1000, 44_100, 0.3), 44_100, 16_000), high = resampled(sine(11_000, 44_100, 0.3), 44_100, 16_000);
    expect(low.length).toBe(4800);
    expect(tone(low, 1000, 16_000)).toBeCloseTo(0.5, 2);
    // (11 kHz would come back as 5 kHz)
    expect(tone(high, 5000, 16_000)).toBeLessThan(0.002);
  });
  it('is one channel of eight bits at 16 kHz at most, its loudest place at full level', () => {
    const { sample, cut } = soundSample('Tone', { rate: 44_100, data: sine(500, 44_100, 0.5, 0.05) });
    expect(cut).toBeNull();
    expect(sample.pcmRate).toBe(PCM_RATE_MAX);
    expect(sample.pcm.length).toBe(8000);
    expect(samplePeak(sample)).toBeGreaterThanOrEqual(123);
    expect(sample).toMatchObject({ name: 'Tone', rate: 8000, from: 0, to: 8000, loop: -1, gain: 100 });
    // (a rate under 16 kHz is kept)
    expect(soundSample('Low', { rate: 6000, data: sine(500, 6000, 0.1) }).sample).toMatchObject({ pcmRate: 6000, rate: 6000 });
  });
  it('is cut after six seconds, and says how long it was', () => {
    const { sample, cut } = soundSample('Long', { rate: 8000, data: sine(200, 8000, 9) });
    expect(cut).toBeCloseTo(9, 3);
    expect(sample.pcm.length).toBe(SAMPLE_SECONDS_MAX * 8000);
    expect(Math.abs(sample.pcm[sample.pcm.length - 1])).toBeLessThan(3);
  });
  it('is none when there is nothing in it, and a level it rests at is taken out', () => {
    expect(() => soundSample('x', { rate: 8000, data: new Float32Array(0) })).toThrow('no sound');
    expect(() => soundSample('x', { rate: 8000, data: new Float32Array(100).fill(0.3) })).toThrow('silent');
    const { sample } = soundSample('x', { rate: 8000, data: sine(100, 8000, 0.1, 0.1).map(v => v + 0.6) });
    expect(Math.abs(sample.pcm.reduce((a, b) => a + b, 0) / sample.pcm.length)).toBeLessThan(2);
  });
  it('is named after its file', () => {
    expect(sampleName('C:\\sounds\\big_kick 01.WAV')).toBe('big kick 01');
    expect(sampleName('.wav')).toBe('Sample');
    expect(extOf('a.b.FLAC')).toBe('flac');
    expect([...mixed([Float32Array.of(1, 0), Float32Array.of(0, 0.5, 9)])]).toEqual([0.5, 0.25]);
  });
});

describe('what is done to a sample', () => {
  const s: TrkSample = { name: 'x', pcm: Int8Array.from({ length: 1000 }, (_, i) => Math.round(60 * Math.sin(i / 5))), pcmRate: 16_000, rate: 8000, from: 100, to: 900, loop: 300, gain: 100, dither: false };
  it('fits the level so that all sixteen levels are used and none is passed', () => {
    const f = fitLevel(s);
    expect(sampleHeight(samplePeak(f), f.gain)).toBeCloseTo(1, 2);
    expect(Math.max(...levelsOf(f).data)).toBe(15);
    expect(Math.min(...levelsOf(f).data)).toBe(0);
    expect(fitLevel(f)).toBe(f);
    // (a sound as it is brought in is at full level already, and nothing of it is cut off)
    const { sample } = soundSample('x', { rate: 8000, data: sine(300, 8000, 0.2) });
    expect(sampleHeight(samplePeak(sample), sample.gain)).toBeLessThanOrEqual(CUT_OFF);
    expect(fitLevel(sample)).toBe(sample);
    expect(fitLevel({ ...f, gain: 800 }).gain).toBe(f.gain);
    expect(gainFor(1, 1)).toBe(800);
  });
  it('turns, fades and crops the part that is played, and leaves the one it was given as it was', () => {
    const was = s.pcm.slice(), r = reversed(s), f = fadedOut(s), c = cropped(s);
    expect(r.pcm[100]).toBe(s.pcm[899]);
    expect(r.pcm[99]).toBe(s.pcm[99]);
    expect(Math.abs(f.pcm[899])).toBe(0);
    expect(f.pcm[400]).toBe(s.pcm[400]);
    expect(c).toMatchObject({ from: 0, to: 800, loop: 200 });
    expect(c.pcm.length).toBe(800);
    expect(cropped(c)).toBe(c);
    expect(s.pcm).toEqual(was);
  });
  it('moves its places, never past each other', () => {
    expect(movedPlace(s, 'from', -50).from).toBe(0);
    expect(movedPlace(s, 'from', 5000)).toMatchObject({ from: 868, loop: 868 });
    expect(movedPlace(s, 'to', 200)).toMatchObject({ to: 200, loop: 168 });
    expect(movedPlace(s, 'to', 9999).to).toBe(1000);
    expect(movedPlace(s, 'loop', 0).loop).toBe(100);
    expect(movedPlace(s, 'loop', 300)).toBe(s);
  });
  it('finds a quiet place for the loop', () => {
    const at = quietPlace(s.pcm, 310, 40);
    expect(s.pcm[at - 1]).toBeLessThan(0);
    expect(s.pcm[at]).toBeGreaterThanOrEqual(0);
    expect(quietPlace(new Int8Array(50).fill(5), 20, 10)).toBe(20);
  });
  it('says what it takes', () => {
    expect(sampleSize(s)).toEqual({ count: 400, bytes: 200, seconds: 0.05 });
    expect(levelsOf(s).data.length).toBe(400);
    expect(samplesMemory([s, s])).toEqual({ bytes: 400, percent: 40_000 / SONG_MEMORY });
    expect(bytesText(640)).toBe('640 bytes');
    expect(bytesText(4300)).toBe('4.2 KB');
    expect(rateLimit('pal')).toBe(8956);
    const { lo, hi } = samplePeaks(Int8Array.of(1, 5, -3, 2), 0, 4, 2);
    expect([[...lo], [...hi]]).toEqual([[1, -3], [5, 2]]);
  });
});

describe('the list\'s pictures', () => {
  it('draw what an instrument has, inside their size', () => {
    for (const name of ['Kick', 'Acid bass', 'Major chord', 'String pad', 'Sample boost', 'Riser']) {
      const d = instrumentPath(trkPreset(name), 60, 20), ys = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => Number(m[2]));
      expect(d.startsWith('M0 '), name).toBe(true);
      expect(d, name).not.toContain('NaN');
      expect(Math.min(...ys), name).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys), name).toBeLessThanOrEqual(20);
    }
    expect(instrumentPath(trkPreset('Kick'), 60, 20)).not.toBe(instrumentPath(trkPreset('Snare'), 60, 20));
    expect(samplePath(trkPresetSamples()[0], 60, 20)).toMatch(/^M0 .*Z$/);
  });
  it('have the way of the pitch curve: the waves of a drum get wider as it falls, and a chord keeps its steps', () => {
    // where the sawtooth leaps back
    const widths = (i: TrkInstrument): number[] => {
      const p = [...instrumentPath(i, 80, 20).matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]), at = p.filter((q, k) => k > 0 && q[1] - p[k - 1][1] > 6).map(q => q[0]);
      return at.slice(1).map((x, k) => x - at[k]);
    };
    const saw: TrkInstrument = { ...newInstrument(), ad: 0x00, sr: 0xf0, steps: [{ frames: 1, wave: WAVE.saw | WAVE.gate, pitch: 0, abs: false }] }, fall = { points: [{ t: 0, v: 24 * 32 }, { t: 12, v: 0 }], loop: -1 };
    expect(widths(saw).every(x => x === 8)).toBe(true);
    const w = widths({ ...saw, bend: fall });
    expect(w[0]).toBeLessThan(6); expect(w[w.length - 1]).toBeGreaterThan(7);
    const chord = trkPreset('Major chord'), waves = (d: string) => d.split('L').length;
    expect(waves(instrumentPath({ ...chord, bend: { points: [{ t: 0, v: 0 }, { t: 24, v: 32 }], loop: -1 } }, 80, 20))).toBeGreaterThan(waves(instrumentPath(chord, 80, 20)) * 0.7);
  });
  it('have the envelope: an attack that rises, a sound that is not held gone by the end', () => {
    expect(pictureEnvelope(0xf0, 0xf0, 0)).toBe(0);
    expect(pictureEnvelope(0x00, 0xf0, 0)).toBe(1);
    expect(pictureEnvelope(0x04, 0x00, 0.9)).toBeLessThan(0.01);
  });
  it('say it in words', () => {
    expect(instrumentWords(newInstrument())).toBe('pulse');
    expect(instrumentWords(trkPreset('Kick'))).toBe('noise, then pulse, then triangle');
    expect(instrumentWords(trkPreset('Acid bass'))).toBe('sawtooth, through the filter');
  });
});

describe('which instruments sound', () => {
  const song = newSong(), p = newPattern(8);
  p.rows[2] = { ...emptyRow(), note: 40, ins: 3 }; p.rows[5] = { ...emptyRow(), note: 40, ins: 2 };
  song.patterns = [p];
  const now = { levels: [80, 0, 200], places: [{ pattern: 0, row: 4 }, { pattern: 0, row: 6 }, { pattern: 0, row: 1 }, null], hand: [0, 0, 0, 0], sampleOf: -1 };
  it('are the last ones their voices were given, round the pattern\'s end too', () => {
    expect([...soundingInstruments(song, now)]).toEqual([[3, 0], [2, 2]]);
  });
  it('and those played by hand', () => {
    expect([...soundingInstruments(song, { ...now, hand: [7, 0, 0, 0] })]).toEqual([[7, 0], [2, 2]]);
  });
});
