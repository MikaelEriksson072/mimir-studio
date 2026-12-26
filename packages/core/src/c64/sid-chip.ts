/* The SID as it sounds (spec 13.2m): the chip of Mimir's C64 that makes the samples a sound output plays. It is given
 * each write to its registers with the cycle it is made in (Sindri's onSidWrite) and runs up to that cycle first, so a
 * tune's notes, a sample played through the volume register and a pulse width changed in the middle of a frame all
 * come when the program makes them.
 *
 * What it does, as the chip does it:
 *  - three voices: a 24-bit accumulator that adds the frequency each cycle; triangle, sawtooth, pulse and noise (the
 *    23-bit shift register clocked as accumulator bit 19 rises); the test bit, hard sync and ring modulation
 *  - the envelope: the 15-bit rate counter with its sixteen periods, the attack counted up in steps of one, the decay
 *    and the release slower the lower the level is (the exponential counter's periods at $5d, $36, $1a, $0e, $06),
 *    held at zero, and the counter that has to go all the way round when a faster rate is written past it (the "ADSR
 *    bug" tunes are written around)
 *  - the filter: a two-integrator loop with low-pass, band-pass and high-pass outputs, the voices routed through it or
 *    past it, voice 3 turned off, the volume
 *  - the board after it: a low-pass at 16 kHz and a high-pass at 16 Hz
 *
 * Two models. The 6581 has its waveform's zero low and a DC level on each voice: the volume register moves that
 * level, which is how samples are played on it. Its filter's cutoff follows a bent curve. The 8580 has neither, a
 * straight cutoff and a sharper resonance; a little of the DC is kept, as its samples are faint, not silent.
 *
 * Its yardstick is VICE 3.10 (x64sc, reSID as it comes, 6581 and 8580): the same test tune recorded there and made
 * here, 2026-12-17. The voices, their envelopes, ring modulation and sync come out at the same levels (within 0.2 dB)
 * and times. The filter's numbers are read from VICE's recordings, a sawtooth through the band-pass at each cutoff
 * held still: the 8580's cutoff is 9 Hz a step of the register (18.5 kHz at the top, not the data sheet's 12.5), its
 * resonance 1/Q = 2^((4 - res) / 8) with the lift a loop that is a cycle late gives it at high cutoffs; the 6581's
 * cutoff is CUTOFF_6581 and its resonance Q 0.63 to 2.2.
 *
 * What it does not: waveforms combined are the AND of them, on the 6581 brought down to the level they have there
 * (triangle + sawtooth an eighth, pulse + triangle five eighths, sawtooth with the pulse silent); a real chip has its
 * own shape for each. Noise combined with another waveform does not empty the shift register, the 6581's filter does
 * not distort, and no two chips of one model sound alike: this is none of them in particular.
 *
 * Time: the oscillators and envelopes are advanced cycle-exactly in parts of up to STEP cycles, the sound is put
 * together every STEP cycles (246 kHz), and the output's samples are read from that with a windowed-sinc filter at the
 * place in time each falls. A second of sound takes some 16 ms to make.
 */

export type SidModel = 6581 | 8580;
export const SID_MODELS: readonly SidModel[] = [6581, 8580];
/** a model kept in the settings, as one of SID_MODELS (the 8580, VICE's, when it is none of them) */
export const sidModel = (v: unknown): SidModel => (v === 6581 ? 6581 : 8580);

/** cycles between two samples of the sound as it is put together */
const STEP = 4;
/** the samples of the sound each output sample is read from, and the places between two of them it can fall at */
const TAPS = 64, PHASES = 64;
/** the envelope's rate counter is compared with these, by the attack, decay or release picked */
const RATE = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
const ATTACK = 0, DECAY = 1, RELEASE = 2;
/** the most samples kept until they are taken (the oldest are let go) */
const KEEP_S = 2;

/** the 6581's cutoff in Hz by the 11 bits of $d415/$d416: a bent curve, as VICE's 6581 has it (real chips differ much) */
const CUTOFF_6581: readonly [number, number][] = [[0, 305], [64, 360], [128, 450], [256, 760], [384, 1470], [512, 2270], [640, 3480], [768, 4820], [896, 6380], [1024, 7420], [1152, 8960], [1280, 10360], [1536, 13100], [1792, 15000], [2047, 17300]];
/** the 8580's cutoff: Hz a step of the register */
const CUTOFF_8580 = 9.03;
/** the cutoff's frequency in Hz */
export function cutoffHz(fc: number, model: SidModel): number {
  if (model !== 6581) return CUTOFF_8580 * fc;
  const c = CUTOFF_6581;
  let i = 1;
  while (i < c.length - 1 && c[i][0] < fc) i++;
  const [x0, y0] = c[i - 1], [x1, y1] = c[i];
  return y0 + (y1 - y0) * (fc - x0) / (x1 - x0);
}

/** the exponential counter's period at an envelope level (0: no change there) */
const expPeriodAt = (level: number): number => (level === 0xff ? 1 : level === 0x5d ? 2 : level === 0x36 ? 4 : level === 0x1a ? 8 : level === 0x0e ? 16 : level === 0x06 ? 30 : level === 0 ? 1 : 0);

export interface SidOptions {
  /** the output's samples a second */
  rate: number;
  model?: SidModel;
  /** the C64's cycles a second (PAL's) */
  clock?: number;
  /** the cycle it starts at */
  at?: number;
  /** how loud a voice is in the output (GAIN) */
  gain?: number;
}

export class SidChip {
  readonly rate: number;
  readonly clock: number;
  model: SidModel;
  /** the registers as written ($00-$18) */
  readonly regs = new Uint8Array(0x19);
  /** the cycle it has run to */
  at: number;
  /** the voices that are not heard, a bit each (bit 0: voice 1): a player's own, the chip runs them as ever */
  muted = 0;
  /** the voices that are cut off, a bit each: see cut() */
  private cutting = 0;

  // the voices: accumulator, noise register, and the waveform's 12 bits while none is on
  private readonly acc = new Int32Array(3).fill(0x555555);
  private readonly noise = new Int32Array(3).fill(0x7ffffe);
  private readonly held = new Int32Array(3);
  private readonly freq = new Int32Array(3);
  private readonly pw = new Int32Array(3);
  private readonly ctrl = new Int32Array(3);
  /** the top bit of a voice's accumulator rose in the part just run (for the voice synced to it) */
  private readonly rose = new Uint8Array(3);
  // the envelopes
  private readonly env = new Int32Array(3);
  private readonly state = new Uint8Array(3).fill(RELEASE);
  private readonly rc = new Int32Array(3);
  private readonly period = new Int32Array(3).fill(RATE[0]);
  private readonly exp = new Int32Array(3);
  private readonly expPeriod = new Int32Array(3).fill(1);
  private readonly holdZero = new Uint8Array(3).fill(1);
  // the filter and what follows it
  private vhp = 0; private vbp = 0; private vlp = 0;
  private w0 = 0; private qInv = 1;
  private ext = 0; private readonly extLp: number;
  /** cycles left to the next sample of the sound as it is put together */
  private left = STEP;
  // from that sound to the output's samples
  private readonly hist = new Float32Array(TAPS * 2);
  private hp = 0;
  private frac = 0;
  private readonly kernel: Float32Array;
  private readonly inner: number;
  private hpX = 0; private hpY = 0; private hpA: number; private started = false;
  private out: Float32Array;
  private n = 0;
  private readonly gain: number;
  // the model's levels
  private zero = 0x800; private voiceDc = 0; private mixDc = 0;

  constructor(o: SidOptions) {
    this.rate = o.rate; this.clock = o.clock ?? 985_248; this.model = o.model ?? 8580; this.at = o.at ?? 0; this.gain = o.gain ?? GAIN;
    this.inner = this.clock / STEP;
    this.out = new Float32Array(Math.ceil(this.rate * KEEP_S));
    this.hpA = 1 / (1 + 2 * Math.PI * 16 / this.rate);
    this.extLp = 1 - Math.exp(-2 * Math.PI * 16000 / this.inner);
    // the filter the output's samples are read with (a sinc under a Hamming window): half way down at 0.48 of the
    // rate, so at 48 kHz all up to 16 kHz passes and what would fold back under 18 kHz is 50 dB down; at each of PHASES
    // places between two samples, each place's taps adding up to 1
    const fc = this.rate * 0.48 / this.inner;
    const k = this.kernel = new Float32Array(TAPS * PHASES);
    for (let ph = 0; ph < PHASES; ph++) {
      let sum = 0;
      for (let j = 0; j < TAPS; j++) {
        const x = j - TAPS / 2 + ph / PHASES, t = Math.PI * 2 * fc * x;
        const w = 0.54 + 0.46 * Math.cos(2 * Math.PI * x / TAPS);
        const v = (Math.abs(t) < 1e-9 ? 1 : Math.sin(t) / t) * w;
        k[ph * TAPS + j] = v; sum += v;
      }
      for (let j = 0; j < TAPS; j++) k[ph * TAPS + j] /= sum;
    }
    this.setModel(this.model);
  }

  setModel(model: SidModel): void {
    this.model = model;
    // (in parts of a voice at full level: its waveform's 12 bits times the envelope's 8)
    // (the DC levels: what a sample played through the volume register is as loud as in VICE)
    if (model === 6581) { this.zero = 0x380; this.voiceDc = 0.72; this.mixDc = 0; }
    else { this.zero = 0x800; this.voiceDc = 0.136; this.mixDc = 0; }
    this.filterIs();
  }

  private filterIs(): void {
    const r = this.regs, fc = (r[0x15] & 7) | (r[0x16] << 3), res = r[0x17] >> 4;
    const hz = cutoffHz(fc, this.model);
    // (the 8580's loop is a cycle late: less damped the higher the cutoff)
    this.qInv = this.model === 6581 ? 1.59 - 1.135 * Math.pow(res / 15, 1.13) : Math.pow(2, (4 - res) / 8) - 2 * Math.PI * hz / this.clock;
    // (a cutoff the loop is stable at, at the rate it runs)
    this.w0 = Math.min(0.55, 2 * Math.PI * hz / this.inner);
  }

  /** A register written in cycle `at`: the sound up to there is made first. */
  write(reg: number, value: number, at: number): void {
    this.run(at);
    this.set(reg, value);
  }

  /** A register given a value, with no time gone. */
  set(reg: number, value: number): void {
    const r = reg & 0x1f, v = value & 0xff;
    if (r > 0x18) return;
    const regs = this.regs;
    regs[r] = v;
    if (r >= 0x15) { if (r < 0x18) this.filterIs(); return; }
    const i = (r / 7) | 0, b = i * 7;
    switch (r - b) {
      case 0: case 1: this.freq[i] = regs[b] | (regs[b + 1] << 8); break;
      case 2: case 3: this.pw[i] = (regs[b + 2] | (regs[b + 3] << 8)) & 0xfff; break;
      case 4: {
        const was = this.ctrl[i];
        this.ctrl[i] = v;
        if (v & 1) this.cutting &= ~(1 << i);
        if (v & 8 && !(was & 8)) this.acc[i] = 0;
        // (the test bit let go: the noise register shifts once, bit 17 inverted in)
        else if (!(v & 8) && was & 8) this.noise[i] = ((this.noise[i] << 1) | (~this.noise[i] >> 17 & 1)) & 0x7fffff;
        if (v & 1 && !(was & 1)) { this.state[i] = ATTACK; this.period[i] = RATE[regs[b + 5] >> 4]; this.holdZero[i] = 0; }
        else if (!(v & 1) && was & 1) { this.state[i] = RELEASE; this.period[i] = this.release(i); }
        break;
      }
      case 5:
        if (this.state[i] === ATTACK) this.period[i] = RATE[v >> 4];
        else if (this.state[i] === DECAY) this.period[i] = RATE[v & 15];
        break;
      case 6:
        if (this.state[i] === RELEASE) this.period[i] = this.release(i);
        break;
    }
  }

  /** how long the envelope takes from one step of a release to the next, in cycles */
  private release(i: number): number { return RATE[this.cutting & (1 << i) ? 0 : this.regs[i * 7 + 6] & 15]; }

  /** Voices let go (a bit each) and silent within 6 ms, however long their release: a player's Stop. It is no abrupt end,
   *  which would be heard as a click, and holds until the voice's gate is opened again. */
  cut(voices: number): void {
    for (let i = 0; i < 3; i++) {
      if (!(voices & (1 << i))) continue;
      this.cutting |= 1 << i; this.ctrl[i] &= 0xfe; this.regs[i * 7 + 4] &= 0xfe;
      // (the rate counter from its start: left past the short period it would go all the way round first)
      this.state[i] = RELEASE; this.rc[i] = 0; this.period[i] = RATE[0];
    }
  }

  /** The registers as `regs` has them (a machine set back in time, a snapshot), from cycle `at`: the notes held go on
   *  from the levels they have here, and what was not taken of the sound is let go. */
  sync(regs: Uint8Array, at: number): void {
    for (let r = 0; r <= 0x18; r++) this.set(r, regs[r] ?? 0);
    this.at = at; this.n = 0;
  }

  /** No sound for the time up to cycle `at` (a C64 that runs at another speed than its own is not heard). */
  skip(at: number): void { this.at = at; this.n = 0; }

  /** The samples made since they were last taken. */
  take(): Float32Array {
    const s = this.out.slice(0, this.n);
    this.n = 0;
    return s;
  }

  /** The envelope's level of a voice, 0-255 (what $d41c would read of voice 3). */
  level(voice: number): number { return this.env[voice]; }

  /** The sound up to cycle `to`. */
  run(to: number): void {
    // (time that went back: a machine set back says so with sync; here it is only not waited for)
    if (to < this.at) { this.at = to; return; }
    while (this.at < to) {
      const d = Math.min(this.left, to - this.at);
      this.clockBy(d);
      this.at += d;
      if ((this.left -= d) === 0) { this.left = STEP; this.sample(); }
    }
  }

  /** the oscillators and envelopes `d` cycles on (at most STEP) */
  private clockBy(d: number): void {
    const { acc, freq, ctrl, noise, rose, rc, period, state, env, exp, expPeriod, holdZero, regs } = this;
    for (let i = 0; i < 3; i++) {
      // the oscillator
      rose[i] = 0;
      if (!(ctrl[i] & 8)) {
        const a = acc[i], add = d * freq[i], b = a + add;
        if (((b + 0x80000) >>> 20) !== ((a + 0x80000) >>> 20)) { const s = noise[i]; noise[i] = ((s << 1) | (((s >> 22) ^ (s >> 17)) & 1)) & 0x7fffff; }
        if (!(a & 0x800000) && b & 0x800000) rose[i] = 1;
        acc[i] = b & 0xffffff;
      }
      // the envelope: the rate counter up to its period, then a step (every exponential period of them but in attack)
      let left = d, c = rc[i];
      for (;;) {
        let need = period[i] - c;
        if (need <= 0) need += 0x7fff;
        if (left < need) { c += left; if (c & 0x8000) c = (c + 1) & 0x7fff; break; }
        left -= need; c = 0;
        const st = state[i];
        if (st === ATTACK || ++exp[i] === expPeriod[i]) {
          exp[i] = 0;
          if (holdZero[i]) continue;
          let e = env[i];
          if (st === ATTACK) {
            e = (e + 1) & 0xff;
            if (e === 0xff) { state[i] = DECAY; period[i] = RATE[regs[i * 7 + 5] & 15]; }
          } else if (st === DECAY) { if (e !== (regs[i * 7 + 6] >> 4) * 0x11) e = (e - 1) & 0xff; }
          else e = (e - 1) & 0xff;
          env[i] = e;
          const p = expPeriodAt(e);
          if (p) { expPeriod[i] = p; if (e === 0) holdZero[i] = 1; }
        }
      }
      rc[i] = c;
    }
    // hard sync: a voice starts again as the top bit of the one before it rises, counted from the cycle it rose in
    for (let i = 0; i < 3; i++) {
      const src = i === 0 ? 2 : i - 1;
      if (ctrl[i] & 2 && rose[src] && !(ctrl[i] & 8)) {
        const f = freq[src], since = f ? Math.min(d, ((acc[src] & 0x7fffff) / f) | 0) : 0;
        acc[i] = (since * freq[i]) & 0xffffff;
      }
    }
  }

  /** a voice's waveform now, 12 bits */
  private wave(i: number): number {
    const c = this.ctrl[i], w = c >> 4;
    if (!w) return this.held[i];
    const a = this.acc[i];
    let out = 0xfff;
    if (w & 1) {
      const src = i === 0 ? 2 : i - 1;
      const top = (c & 4 ? a ^ this.acc[src] : a) & 0x800000;
      out &= ((top ? ~a : a) >> 11) & 0xfff;
    }
    if (w & 2) out &= a >> 12;
    if (w & 4 && !(c & 8) && (a >> 12) < this.pw[i]) out = 0;
    // (the 6581's combined waveforms, at the level they have there)
    if (this.model === 6581 && w !== 1 && w !== 2 && w !== 4 && w < 8) out = w === 3 ? out >> 3 : w === 5 ? (out * 5) >> 3 : 0;
    if (w & 8) {
      const n = this.noise[i];
      out &= ((n >> 9) & 0x800) | ((n >> 8) & 0x400) | ((n >> 5) & 0x200) | ((n >> 3) & 0x100) | ((n >> 2) & 0x080) | ((n << 1) & 0x040) | ((n << 3) & 0x020) | ((n << 4) & 0x010);
    }
    return this.held[i] = out;
  }

  /** the sound put together now: the voices through or past the filter, the volume, the board's low-pass; and the
   *  output's sample where one falls before it */
  private sample(): void {
    const regs = this.regs, route = regs[0x17], mode = regs[0x18];
    const zero = this.zero, dc = this.voiceDc, env = this.env;
    const muted = this.muted;
    let vi = 0, vnf = 0;
    for (let i = 0; i < 3; i++) {
      if (muted & (1 << i)) { this.wave(i); continue; }
      const v = (this.wave(i) - zero) * env[i] * (1 / (2048 * 255)) + dc;
      if (route & (1 << i)) vi += v;
      else if (i !== 2 || !(mode & 0x80)) vnf += v;
    }
    // the filter's loop, a step
    const w0 = this.w0;
    this.vlp -= w0 * this.vbp;
    this.vhp = this.vbp * this.qInv - this.vlp - vi;
    this.vbp -= w0 * this.vhp;
    let vf = 0;
    if (mode & 0x10) vf += this.vlp;
    if (mode & 0x20) vf += this.vbp;
    if (mode & 0x40) vf += this.vhp;
    const mixed = (vnf + vf + this.mixDc) * (mode & 15) * (1 / 15);
    // (the board's low-pass, 16 kHz)
    const hist = this.hist;
    // (the level it starts at is where it has always been: no thump as the sound comes on)
    if (!this.started) { this.started = true; this.ext = mixed; hist.fill(mixed); this.hpX = mixed; }
    this.ext += this.extLp * (mixed - this.ext);
    let p = this.hp;
    hist[p] = hist[p + TAPS] = this.ext;
    this.hp = p = p + 1 === TAPS ? 0 : p + 1;
    // an output sample falls between the sample before and this one: read at its place
    if ((this.frac += this.rate) >= this.inner) {
      this.frac -= this.inner;
      const k = this.kernel, row = Math.min(PHASES - 1, (this.frac / this.rate * PHASES) | 0) * TAPS;
      let x = 0;
      for (let j = 0; j < TAPS; j++) x += hist[p + j] * k[row + j];
      // the board's high-pass, 16 Hz: what stands still is not heard
      const y = this.hpA * (this.hpY + x - this.hpX);
      this.hpX = x; this.hpY = y;
      if (this.n === this.out.length) { this.out.copyWithin(0, this.n >> 1); this.n -= this.n >> 1; }
      const s = y * this.gain;
      this.out[this.n++] = s > 1 ? 1 : s < -1 ? -1 : s;
    }
  }
}

/** three voices at full level and the filter's resonance on top fit in the output's -1 to 1 */
const GAIN = 0.3;
