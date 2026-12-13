/* The picture and the sound of a C64 Ultimate (spec 13.2j): the streams' packets read into frames and blocks of
 * sound, and the receiver against the tests' device, which sends both. */
import { afterEach, describe, expect, it } from 'vitest';
import {
  ULTIMATE_AUDIO_RATE, ULTIMATE_VIDEO_WIDTH, UltimateFrames, UltimateSound, ultimateAudioOf, ultimateAudioPacket, ultimateAudioRate,
  ultimateFrameRgba, ultimatePalette, ultimateVideoPacket, type UltimateFrame,
} from '../src';
import { Ultimate, UltimateError, UltimateStreams } from '../src/node';
import { fakeUltimate, type FakeUltimate } from './helpers/fake-ultimate';

const W = ULTIMATE_VIDEO_WIDTH;
const row = (c: number) => new Uint8Array(W).fill(c);
/** the packets of a frame of `lines` lines: every line in the colour `of(line)` */
function frameOf(seq: number, frame: number, lines: number, of: (line: number) => number): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let l = 0; l < lines; l += 4) out.push(ultimateVideoPacket(seq++, frame, l, l + 4 >= lines, [0, 1, 2, 3].map((i) => row(of(l + i)))));
  return out;
}

describe('the video stream\'s packets', () => {
  it('make a frame of 272 lines when the last packet comes: the low nibble is the left pixel', () => {
    const fr = new UltimateFrames();
    const packets = frameOf(0, 7, 272, (l) => l & 15);
    // one line with two colours side by side, to see the order of a byte's two pixels
    const two = row(0); for (let x = 0; x < W; x++) two[x] = x & 1 ? 5 : 14;
    packets[10] = ultimateVideoPacket(10, 7, 40, false, [two, two, two, two]);
    expect(packets[0].length).toBe(780);
    let got: UltimateFrame | null = null;
    packets.forEach((p, i) => { const f = fr.packet(p); if (i < packets.length - 1) expect(f).toBeNull(); else got = f; });
    const f = got!;
    expect(f).toMatchObject({ number: 7, width: 384, height: 272, lost: 0 });
    expect(f.pixels.length).toBe(384 * 272);
    expect(f.pixels[0]).toBe(0);
    expect(f.pixels[271 * W + 383]).toBe(271 & 15);
    expect([...f.pixels.subarray(40 * W, 40 * W + 4)]).toEqual([14, 5, 14, 5]);
    expect(fr.packets).toBe(68);
  });

  it('give an NTSC machine\'s frame as 240 lines, and the sound\'s rate that goes with it', () => {
    const fr = new UltimateFrames();
    let f: UltimateFrame | null = null;
    for (const p of frameOf(0, 0, 240, () => 6)) f = fr.packet(p) ?? f;
    expect(f).toMatchObject({ height: 240 });
    expect(f!.pixels.length).toBe(384 * 240);
    expect(ultimateAudioRate(240)).toBe(ULTIMATE_AUDIO_RATE.ntsc);
    expect(ultimateAudioRate(272)).toBe(47983);
    expect(ultimateAudioRate(null)).toBe(47983);
  });

  it('keep the lines of a packet that never came as they were, and count it', () => {
    const fr = new UltimateFrames();
    for (const p of frameOf(0, 0, 272, () => 1)) fr.packet(p);
    const second = frameOf(68, 1, 272, () => 2);
    let f: UltimateFrame | null = null;
    second.forEach((p, i) => { if (i !== 5) f = fr.packet(p) ?? f; });
    expect(f).toMatchObject({ number: 1, lost: 1 });
    expect(f!.pixels[19 * W]).toBe(2);
    expect(f!.pixels[20 * W]).toBe(1);   // lines 20-23 were the lost packet's
    expect(f!.pixels[24 * W]).toBe(2);
    expect(fr.missed).toBe(1);
  });

  it('give a frame whose last packet was lost when the next frame begins', () => {
    const fr = new UltimateFrames();
    const first = frameOf(0, 0, 272, () => 3), second = frameOf(68, 1, 272, () => 4);
    for (const p of first.slice(0, -1)) expect(fr.packet(p)).toBeNull();
    const f = fr.packet(second[0]);
    expect(f).toMatchObject({ number: 0, height: 268, lost: 1 });
    expect(f!.pixels[100 * W]).toBe(3);
    let g: UltimateFrame | null = null;
    for (const p of second.slice(1)) g = fr.packet(p) ?? g;
    expect(g).toMatchObject({ number: 1, height: 272, lost: 0 });
  });

  it('take a packet that comes late as no loss, and leave alone what is no packet of the stream', () => {
    const fr = new UltimateFrames();
    const p = frameOf(0, 0, 272, () => 9);
    [p[0], p[2], p[1], ...p.slice(3)].forEach((x) => fr.packet(x));
    expect(fr.missed).toBe(1);   // the gap seen when 2 came before 1; 1 itself is no new gap
    expect(fr.packet(new Uint8Array(10))).toBeNull();
    expect(fr.packet(new Uint8Array(780))).toBeNull();          // pixels per line 0
    const rle = p[0].slice(); rle[10] = 1;
    expect(fr.packet(rle)).toBeNull();                          // an encoding not known
    const far = ultimateVideoPacket(0, 0, 272, false, [row(0), row(0), row(0), row(0)]);
    expect(fr.packet(far)).toBeNull();                          // lines past the picture
    expect(fr.packets).toBe(68);
  });

  it('are drawn in a palette: red, green, blue, alpha a pixel', () => {
    const pal = ultimatePalette(['#000000', '#ffffff', '#68372b', ...new Array<string>(13).fill('#123456')]);
    const rgba = ultimateFrameRgba({ pixels: Uint8Array.from([0, 1, 2, 15]) }, pal);
    expect([...rgba]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 0x68, 0x37, 0x2b, 255, 0x12, 0x34, 0x56, 255]);
    // the same array is filled again where it fits
    expect(ultimateFrameRgba({ pixels: Uint8Array.from([1, 1, 1, 1]) }, pal, rgba)).toBe(rgba);
    expect(rgba[0]).toBe(255);
  });
});

describe('the audio stream\'s packets', () => {
  it('are a sequence number and stereo samples, 16 bits signed, left first', () => {
    const p = ultimateAudioPacket(0x1234, Int16Array.from([1, -1, 32767, -32768]));
    expect([...p]).toEqual([0x34, 0x12, 1, 0, 0xff, 0xff, 0xff, 0x7f, 0x00, 0x80]);
    expect(ultimateAudioOf(p)).toEqual({ seq: 0x1234, samples: Int16Array.from([1, -1, 32767, -32768]) });
    expect(ultimateAudioOf(new Uint8Array(3))).toBeNull();
    expect(ultimateAudioOf(new Uint8Array(771))).toBeNull();
    expect(ultimateAudioPacket(0, new Int16Array(384)).length).toBe(770);
  });

  it('are gathered into blocks of 20 ms, a packet that never came counted', () => {
    const snd = new UltimateSound(20);
    const packet = (seq: number) => ultimateAudioPacket(seq, new Int16Array(384).fill(seq));
    const blocks: Int16Array[] = [];
    for (const seq of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10]) { const b = snd.packet(packet(seq)); if (b) blocks.push(b); }
    // 20 ms of 47983 Hz are 960 stereo samples: five packets of 192
    expect(blocks.map((b) => b.length)).toEqual([1920, 1920]);
    expect(blocks[0][0]).toBe(0);
    expect(blocks[0][1919]).toBe(4);
    expect(blocks[1][384]).toBe(7);
    expect(snd.missed).toBe(1);
    expect(snd.packets).toBe(10);
  });
});

describe('the receiver, against a device that sends', () => {
  let fake: FakeUltimate | null = null;
  let streams: UltimateStreams | null = null;
  afterEach(async () => { await streams?.close(); streams = null; await fake?.close(); fake = null; });
  const until = async (what: () => boolean, ms = 5000) => { const end = Date.now() + ms; while (!what()) { if (Date.now() > end) throw new Error('waited too long'); await new Promise((r) => setTimeout(r, 20)); } };

  it('gets the picture and the sound, tells the device where to send them, and stops them when closed', async () => {
    fake = await fakeUltimate();
    fake.mem[0xd020] = 14; fake.mem[0xd021] = 6;
    const frames: UltimateFrame[] = [], sound: { n: number; rate: number }[] = [];
    streams = await UltimateStreams.open(new Ultimate({ host: fake.address }), {
      ports: { video: 0, audio: 0 },
      onFrame: (f) => frames.push(f), onSound: (s, rate) => sound.push({ n: s.length, rate }),
    });
    expect(streams.to.video).toMatch(/^127\.0\.0\.1:\d+$/);
    expect(streams.to.audio).toMatch(/^127\.0\.0\.1:\d+$/);
    expect(fake.routes().slice(-2)).toEqual(['PUT streams/video:start', 'PUT streams/audio:start']);
    expect(fake.streams).toEqual({ video: streams.to.video, audio: streams.to.audio });
    await until(() => frames.length >= 3 && sound.length >= 3);
    const f = frames[frames.length - 1];
    expect(f).toMatchObject({ width: 384, height: 272 });
    expect(f.pixels[0]).toBe(14);                 // the border
    expect(f.pixels[136 * 384 + 192]).toBe(6);    // the middle of the screen
    expect(f.pixels[136 * 384 + 10]).toBe(14);
    expect(sound[0]).toEqual({ n: 1920, rate: 47983 });
    // the picture follows the machine: $D020 written, the border another colour
    fake.mem[0xd020] = 2;
    const n = frames.length;
    await until(() => frames.length > n + 2);
    expect(frames[frames.length - 1].pixels[0]).toBe(2);
    expect(streams.stats()).toMatchObject({ height: 272, videoMissed: 0, audioMissed: 0 });
    expect(streams.stats().frames).toBe(frames.length);

    await streams.close();
    expect(fake.streams).toEqual({ video: null, audio: null });
    expect(fake.routes().slice(-2).sort()).toEqual(['PUT streams/audio:stop', 'PUT streams/video:stop']);
    await streams.close();   // a second time is nothing
  });

  it('listens on the streams\' own ports where they are free, and gives the picture alone when asked', async () => {
    fake = await fakeUltimate({ ntsc: true });
    const frames: UltimateFrame[] = [];
    let heard = 0;
    streams = await UltimateStreams.open(new Ultimate({ host: fake.address }), { audio: false, onFrame: (f) => frames.push(f), onSound: () => { heard++; } });
    // port 11000 free: the address alone is told, the device sends to the stream's own port; taken: address:port
    expect(streams.to.video).toMatch(/^127\.0\.0\.1(:\d+)?$/);
    expect(streams.to.audio).toBeNull();
    expect(fake.streams.audio).toBeNull();
    await until(() => frames.length >= 2);
    expect(frames[0].height).toBe(240);
    expect(heard).toBe(0);
  });

  it('says that the device needs a network cable when it is reached over Wi-Fi alone', async () => {
    // what the user's Commodore 64 Ultimate (firmware 1.1.0) answered over Wi-Fi, 2026-12-13
    fake = await fakeUltimate();
    fake.noCable = true;
    const e = await UltimateStreams.open(new Ultimate({ host: fake.address }), { ports: { video: 0, audio: 0 } }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UltimateError);
    expect((e as UltimateError).message).toBe(`The C64 Ultimate at ${fake.address} has no network cable to send through (it said: No Operational Network Interface). Its picture and sound leave through its Ethernet port only, also when it is reached over Wi-Fi: connect a network cable from the device to the same network as this computer, then try again`);
    expect(fake.streams).toEqual({ video: null, audio: null });
    // the cable put in: the same call goes through
    fake.noCable = false;
    streams = await UltimateStreams.open(new Ultimate({ host: fake.address }), { ports: { video: 0, audio: 0 } });
    expect(fake.streams.video).not.toBeNull();
  });

  it('says so in words when the device has no streams, and leaves nothing listening', async () => {
    fake = await fakeUltimate({ whole: false, product: 'Ultimate-II+' });
    const e = await UltimateStreams.open(new Ultimate({ host: fake.address }), { ports: { video: 0, audio: 0 } }).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UltimateError);
    expect((e as UltimateError).message).toContain('said no: Not available on this product');
    expect(fake.streams).toEqual({ video: null, audio: null });
  });
});
