/* The envelopes of a SID by themselves: how loud its three voices are, without their sound. They go as SidChip's do
 * (sid-chip.ts, which says how the chip does it), but from one step of the level to the next in place of a few cycles at
 * a time: minutes of a tune take a fraction of a second. For who wants to know whether a note has its attack: after a
 * slow release that is told by where the rate counter happens to be when the gate goes on. */
const RATE = [9, 32, 63, 95, 149, 220, 267, 313, 392, 977, 1954, 3126, 3907, 11720, 19532, 31251];
const ATTACK = 0, DECAY = 1, RELEASE = 2;
const expPeriodAt = (level: number): number => (level === 0xff ? 1 : level === 0x5d ? 2 : level === 0x36 ? 4 : level === 0x1a ? 8 : level === 0x0e ? 16 : level === 0x06 ? 30 : level === 0 ? 1 : 0);

export class SidEnvelopes {
  /** the levels now, 0-255, and how many steps each of them has gone up since `fresh` (255 at most) */
  readonly level = new Uint8Array(3);
  readonly risen = new Uint8Array(3);
  private readonly regs = new Uint8Array(0x19);
  private readonly state = new Uint8Array(3).fill(RELEASE);
  private readonly rc = new Int32Array(3);
  private readonly period = new Int32Array(3).fill(RATE[0]);
  private readonly exp = new Int32Array(3);
  private readonly expPeriod = new Int32Array(3).fill(1);
  private readonly holdZero = new Uint8Array(3).fill(1);
  constructor(private at = 0) {}

  /** the steps up counted from now on */
  fresh(): void { this.risen.fill(0); }

  write(reg: number, v: number, at: number): void {
    if (reg > 0x14) return;
    const i = (reg / 7) | 0, b = i * 7, was = this.regs[reg];
    if (reg - b < 4) return;
    this.run(at);
    this.regs[reg] = v;
    if (reg - b === 4) {
      if (v & 1 && !(was & 1)) { this.state[i] = ATTACK; this.period[i] = RATE[this.regs[b + 5] >> 4]; this.holdZero[i] = 0; }
      else if (!(v & 1) && was & 1) { this.state[i] = RELEASE; this.period[i] = RATE[this.regs[b + 6] & 15]; }
    } else if (reg - b === 5) { if (this.state[i] !== RELEASE) this.period[i] = RATE[this.state[i] === ATTACK ? v >> 4 : v & 15]; }
    else if (this.state[i] === RELEASE) this.period[i] = RATE[v & 15];
  }

  /** the envelopes up to cycle `to`, the nearest one (the counters are whole: a part of a cycle would be lost each time) */
  run(to: number): void {
    to = Math.round(to);
    const d = to - this.at;
    if (d <= 0) return;
    this.at = to;
    for (let i = 0; i < 3; i++) {
      let left = d, c = this.rc[i];
      for (;;) {
        let need = this.period[i] - c;
        // (past the period: all the way round first)
        if (need <= 0) need += 0x7fff;
        if (left < need) { c += left; if (c & 0x8000) c = (c + 1) & 0x7fff; break; }
        left -= need; c = 0;
        const st = this.state[i];
        // (one that is at its end, silent or held, only counts on until a register is written: so many periods at once)
        if (this.holdZero[i] ? st !== ATTACK : st === DECAY && this.level[i] === (this.regs[i * 7 + 6] >> 4) * 0x11) {
          const p = this.period[i];
          this.exp[i] = (this.exp[i] + 1 + Math.floor(left / p)) % this.expPeriod[i];
          c = left % p;
          break;
        }
        if (st !== ATTACK && ++this.exp[i] !== this.expPeriod[i]) continue;
        this.exp[i] = 0;
        if (this.holdZero[i]) continue;
        let e = this.level[i];
        if (st === ATTACK) {
          e = (e + 1) & 0xff;
          if (this.risen[i] < 255) this.risen[i]++;
          if (e === 0xff) { this.state[i] = DECAY; this.period[i] = RATE[this.regs[i * 7 + 5] & 15]; }
        } else if (st === RELEASE || e !== (this.regs[i * 7 + 6] >> 4) * 0x11) {
          // (a gate that goes on and off again at level 0, before the attack's first step, lets the release go round to the
          // top: as loud as an attack)
          if (!e) this.risen[i] = 255;
          e = (e - 1) & 0xff;
        }
        this.level[i] = e;
        const p = expPeriodAt(e);
        if (p) { this.expPeriod[i] = p; if (!e) this.holdZero[i] = 1; }
      }
      this.rc[i] = c;
    }
  }
}
