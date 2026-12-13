/* The picture and the sound a C64 Ultimate sends over the network (spec 13.2j), the pure part: its data streams'
 * UDP packets read into frames of the C64's screen and blocks of sound. The streams are the Ultimate 64's and the
 * Commodore 64 Ultimate's (the device is the whole C64, so it has the picture and the sound to send); a 1541
 * Ultimate in a real C64 has none. Their layout is the device's documentation's (Data Streams):
 *
 * - video, UDP port 11000: a packet is a header of 12 bytes and 4 lines of 384 pixels, 4 bits a pixel (a VIC-II
 *   colour, the low nibble the left pixel of a byte's two): 780 bytes. The header: sequence number, frame number,
 *   line number (bit 15 set in the last packet of a frame), pixels per line (384), lines per packet (4), bits per
 *   pixel (4), encoding (0); 16 bits little endian each but the two counts, a byte each. A PAL frame is 272 lines
 *   (68 packets), an NTSC frame 240.
 * - audio, UDP port 11001: a sequence number (16 bits) and 192 stereo samples, 16 bits signed little endian, left
 *   first: 770 bytes. 47983 samples a second on a PAL machine, 47940 on an NTSC one.
 *
 * UDP loses packets and brings them out of order: a frame is given with the lines that came, the others as they
 * were in the frame before, and how many packets were missed is counted. The sockets are ../node/ultimate.ts's. */

export const ULTIMATE_VIDEO_PORT = 11000;
export const ULTIMATE_AUDIO_PORT = 11001;
/** pixels in a line of the stream's picture */
export const ULTIMATE_VIDEO_WIDTH = 384;
/** the most lines a frame has (PAL's 272; NTSC's is 240) */
export const ULTIMATE_VIDEO_LINES = 272;
/** samples a second of the audio stream */
export const ULTIMATE_AUDIO_RATE = { pal: 47983, ntsc: 47940 } as const;
/** stereo samples in an audio packet */
export const ULTIMATE_AUDIO_SAMPLES = 192;

/** a frame of the C64's screen as the device sent it */
export interface UltimateFrame {
  /** the device's count of frames (16 bits, it wraps) */
  number: number;
  width: number;
  /** 272 on a PAL machine, 240 on an NTSC one */
  height: number;
  /** a VIC-II colour (0-15) a pixel, a line after the other: width × height bytes */
  pixels: Uint8Array;
  /** packets of the stream that never came, since the frame before */
  lost: number;
}

const u16 = (b: Uint8Array, i: number) => b[i] | (b[i + 1] << 8);

/** The video stream's packets made into frames: `packet` gives the frame a packet ends, else null. A frame ends
 *  with its last packet (bit 15 of the line number), or, where that one was lost, with the first packet of the next
 *  frame. What is not a packet of the stream (another size, another layout) is left alone. */
export class UltimateFrames {
  private pixels = new Uint8Array(ULTIMATE_VIDEO_WIDTH * ULTIMATE_VIDEO_LINES);
  private frame = -1;
  private height = 0;
  private seq = -1;
  private lost = 0;
  private got = false;
  /** packets taken, and packets that never came, since the start */
  packets = 0;
  missed = 0;

  packet(p: Uint8Array): UltimateFrame | null {
    if (p.length < 12 + ULTIMATE_VIDEO_WIDTH / 2) return null;
    const width = u16(p, 6), per = p[8], bits = p[9], enc = u16(p, 10);
    if (width !== ULTIMATE_VIDEO_WIDTH || bits !== 4 || enc !== 0 || per < 1 || p.length < 12 + per * (width / 2)) return null;
    const seq = u16(p, 0), frame = u16(p, 2), lineWord = u16(p, 4), line = lineWord & 0x7fff, last = (lineWord & 0x8000) !== 0;
    if (line + per > ULTIMATE_VIDEO_LINES) return null;
    this.packets++;
    if (this.seq >= 0) {
      const gap = (seq - this.seq - 1) & 0xffff;
      // a packet that comes late (out of order) is no gap: half the number space behind is "before"
      if (gap < 0x8000) { this.lost += gap; this.missed += gap; }
    }
    if (this.seq < 0 || ((seq - this.seq) & 0xffff) < 0x8000) this.seq = seq;

    let out: UltimateFrame | null = null;
    // the frame before never got its last packet: it is given now, as far as its lines came
    if (this.got && frame !== this.frame) out = this.give();
    this.frame = frame;
    this.got = true;
    for (let l = 0; l < per; l++) {
      const from = 12 + l * (width / 2), to = (line + l) * width;
      for (let x = 0; x < width / 2; x++) {
        const b = p[from + x];
        this.pixels[to + x * 2] = b & 15;
        this.pixels[to + x * 2 + 1] = b >> 4;
      }
    }
    if (line + per > this.height) this.height = line + per;
    if (last) {
      // the last packet says how many lines a frame has: 272 (PAL) or 240 (NTSC)
      this.height = line + per;
      out = this.give();
    }
    return out;
  }

  private give(): UltimateFrame {
    const height = this.height || ULTIMATE_VIDEO_LINES;
    const f: UltimateFrame = { number: this.frame, width: ULTIMATE_VIDEO_WIDTH, height, pixels: this.pixels.slice(0, ULTIMATE_VIDEO_WIDTH * height), lost: this.lost };
    this.lost = 0;
    this.got = false;
    return f;
  }
}

/** a packet of the audio stream: its samples, left and right in turn (-32768..32767), and its sequence number; null
 *  for what is no such packet */
export function ultimateAudioOf(p: Uint8Array): { seq: number; samples: Int16Array } | null {
  if (p.length < 6 || (p.length - 2) % 4) return null;
  const n = (p.length - 2) >> 1, samples = new Int16Array(n);
  for (let i = 0; i < n; i++) { const v = p[2 + i * 2] | (p[3 + i * 2] << 8); samples[i] = v & 0x8000 ? v - 0x10000 : v; }
  return { seq: u16(p, 0), samples };
}

/** The audio stream's packets gathered into blocks of about `ms` milliseconds (the window gets fewer, larger
 *  messages than the 250 packets a second the device sends); a packet that never came is left out, which is heard
 *  as a click, and counted. */
export class UltimateSound {
  private parts: Int16Array[] = [];
  private held = 0;
  private seq = -1;
  missed = 0;
  packets = 0;
  private readonly want: number;

  constructor(ms = 20, rate: number = ULTIMATE_AUDIO_RATE.pal) { this.want = Math.max(1, Math.round((rate * ms) / 1000)) * 2; }

  packet(p: Uint8Array): Int16Array | null {
    const a = ultimateAudioOf(p);
    if (!a) return null;
    this.packets++;
    if (this.seq >= 0) { const gap = (a.seq - this.seq - 1) & 0xffff; if (gap < 0x8000) this.missed += gap; }
    this.seq = a.seq;
    this.parts.push(a.samples);
    this.held += a.samples.length;
    if (this.held < this.want) return null;
    const out = new Int16Array(this.held);
    let at = 0;
    for (const part of this.parts) { out.set(part, at); at += part.length; }
    this.parts = [];
    this.held = 0;
    return out;
  }
}

/** the samples a second of the sound that goes with a picture of `height` lines: an NTSC machine's frame is 240 */
export const ultimateAudioRate = (height: number | null): number => (height === 240 ? ULTIMATE_AUDIO_RATE.ntsc : ULTIMATE_AUDIO_RATE.pal);

/** a frame's pixels as RGBA, for a canvas: `palette` is 16 colours as 0xAABBGGRR words (ultimatePalette) */
export function ultimateFrameRgba(f: Pick<UltimateFrame, 'pixels'>, palette: Uint32Array, into?: Uint8ClampedArray): Uint8ClampedArray {
  const n = f.pixels.length;
  const out = into && into.length === n * 4 ? into : new Uint8ClampedArray(n * 4);
  const words = new Uint32Array(out.buffer, out.byteOffset, n);
  for (let i = 0; i < n; i++) words[i] = palette[f.pixels[i] & 15];
  return out;
}

/** 16 `#rrggbb` colours as the words ultimateFrameRgba writes (little endian: red in the lowest byte) */
export function ultimatePalette(hex: readonly string[]): Uint32Array {
  const out = new Uint32Array(16);
  for (let i = 0; i < 16; i++) {
    const v = parseInt((hex[i] ?? '#000000').replace('#', ''), 16);
    out[i] = (0xff000000 | ((v & 0xff) << 16) | (v & 0xff00) | ((v >> 16) & 0xff)) >>> 0;
  }
  return out;
}

/** a made video packet, for the tests and the tests' device: `lines` are rows of 384 colours (0-15) */
export function ultimateVideoPacket(seq: number, frame: number, line: number, last: boolean, lines: Uint8Array[]): Uint8Array {
  const w = ULTIMATE_VIDEO_WIDTH, p = new Uint8Array(12 + lines.length * (w / 2));
  const put = (i: number, v: number) => { p[i] = v & 0xff; p[i + 1] = (v >> 8) & 0xff; };
  put(0, seq); put(2, frame); put(4, (line & 0x7fff) | (last ? 0x8000 : 0)); put(6, w);
  p[8] = lines.length; p[9] = 4; put(10, 0);
  lines.forEach((row, l) => { for (let x = 0; x < w / 2; x++) p[12 + l * (w / 2) + x] = (row[x * 2] & 15) | ((row[x * 2 + 1] & 15) << 4); });
  return p;
}

/** a made audio packet: `samples` left and right in turn */
export function ultimateAudioPacket(seq: number, samples: Int16Array): Uint8Array {
  const p = new Uint8Array(2 + samples.length * 2);
  p[0] = seq & 0xff; p[1] = (seq >> 8) & 0xff;
  for (let i = 0; i < samples.length; i++) { p[2 + i * 2] = samples[i] & 0xff; p[3 + i * 2] = (samples[i] >> 8) & 0xff; }
  return p;
}
