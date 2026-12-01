/* =====================================================================
 * The trace of a debugger's run (spec 13.2c): the last instructions that ran, each with its bytes as they were and
 * the registers as it was about to run, so that where the run came from can be read back from where it stands. A ring:
 * the newest takes the oldest's place. The machines (ScriptMachine, AsmC64) add an instruction as it is about to run,
 * and the whole C64 marks the one an interrupt was taken before.
 * ===================================================================== */
import type { Addr } from './types';

/** how many instructions a trace keeps */
export const TRACE_SIZE = 1024;

/** An instruction of the trace: where it was, its three bytes as they were (the opcode and what follows it), the
 *  registers before it ran, and `irq`: an interrupt was taken before it (1 IRQ, 2 NMI: it is the handler's first). `n`:
 *  its number in the run, from 1. */
export interface TraceEntry { n: number; pc: Addr; op: number; b1: number; b2: number; a: number; x: number; y: number; s: number; p: number; irq: 0 | 1 | 2 }

export class RunTrace {
  /** (wider than the CPU's addresses: an instruction in a cartridge's bank is where the listing has it, a bank address) */
  private readonly pcs: Uint32Array;
  private readonly bytes: Uint8Array;
  /** how many instructions were added in all (the trace has the last `size` of them) */
  count = 0;
  private pending: 0 | 1 | 2 = 0;

  constructor(readonly size = TRACE_SIZE) {
    this.pcs = new Uint32Array(size);
    // (per instruction: op, b1, b2, a, x, y, s, p, irq)
    this.bytes = new Uint8Array(size * 9);
  }

  /** the instruction at `pc` is about to run: its bytes, and the registers as they are */
  add(pc: Addr, op: number, b1: number, b2: number, cpu: { a: number; x: number; y: number; s: number; p: number }): void {
    const i = this.count % this.size, k = i * 9, b = this.bytes;
    this.pcs[i] = pc;
    b[k] = op; b[k + 1] = b1; b[k + 2] = b2; b[k + 3] = cpu.a; b[k + 4] = cpu.x; b[k + 5] = cpu.y; b[k + 6] = cpu.s; b[k + 7] = cpu.p; b[k + 8] = this.pending;
    this.pending = 0;
    this.count++;
  }

  /** an interrupt was taken (1 IRQ, 2 NMI): the next instruction added is its handler's first */
  mark(kind: 1 | 2): void { this.pending = kind; }

  /** how many instructions the trace has */
  get length(): number { return Math.min(this.count, this.size); }

  /** the last `n` instructions (at most what it has), the oldest first */
  last(n = this.size): TraceEntry[] {
    const have = Math.min(n, this.length), out: TraceEntry[] = [];
    for (let j = this.count - have; j < this.count; j++) {
      const i = j % this.size, k = i * 9, b = this.bytes;
      out.push({ n: j + 1, pc: this.pcs[i], op: b[k], b1: b[k + 1], b2: b[k + 2], a: b[k + 3], x: b[k + 4], y: b[k + 5], s: b[k + 6], p: b[k + 7], irq: b[k + 8] as 0 | 1 | 2 });
    }
    return out;
  }
}
