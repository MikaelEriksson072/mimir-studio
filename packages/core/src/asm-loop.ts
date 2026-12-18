/* =====================================================================
 * The loop the debugger stands in (spec 10.7): the innermost loop around the PC, closed by a branch or a JMP after it
 * that goes back to it or before it (asmLoopAt: a script's loop()), and the loop the instruction at the PC closes
 * (asmLoopClosedAt: Over at a loop's branch). Both run on until the PC has left the loop (asmLoopLeft).
 *
 * The code is read on from the PC as the CPU would go through it, to the first backward branch or JMP whose target is
 * at the PC or before it: that one closes the loop, from its target to itself. A branch or JMP before it that goes
 * back to after the PC closes an inner loop the PC is not in, and is passed over. A forward branch or JMP takes the
 * reading on past an RTS, RTI or JMP that the code would otherwise end at (an exit from the middle of the loop). The
 * code ends with no loop around the PC (null) at an RTS, RTI, JMP ( ), BRK or JAM that nothing before it branches
 * past, or after `limit` bytes.
 * ===================================================================== */
import { LEN, OPCODES } from '@mimir/sindri';
import type { Addr } from './types';

export interface AsmLoop {
  /** the loop's first address (the closing instruction's target) and its closing instruction */
  from: Addr; at: Addr;
  /** the address after the closing instruction: the loop is from..end-1 */
  end: Addr;
}

/** When Loop stops: the PC out of the loop with the stack where it was when it started (`s0`) or above it. A routine
 *  the loop calls, and an interrupt, run with the stack below it and are not out of the loop; an RTS out of the
 *  routine the loop is in is. */
export const asmLoopLeft = (loop: AsmLoop, s0: number) => (m: { cpu: { pc: number; s: number } }): boolean =>
  (m.cpu.pc < loop.from || m.cpu.pc >= loop.end) && m.cpu.s >= s0;

/** JAM (KIL) opcodes: the CPU stops */
const JAM = new Set([0x02, 0x12, 0x22, 0x32, 0x42, 0x52, 0x62, 0x72, 0x92, 0xb2, 0xd2, 0xf2]);

/** where a branch (relative) or JMP abs at `a` goes, -1 for any other instruction */
const goesTo = (peek: (a: Addr) => number, a: Addr, op: number): number => {
  if (OPCODES[op].mode === 'rel') { const d = peek((a + 1) & 0xffff); return (a + 2 + ((d ^ 0x80) - 0x80)) & 0xffff; }
  return op === 0x4c ? peek((a + 1) & 0xffff) | (peek((a + 2) & 0xffff) << 8) : -1;
};

/** The loop the instruction at `pc` closes, for Over (spec 10.7): a branch, or a JMP abs, back to `pc` or before it
 *  (within `limit` bytes). Over runs it to its end as it runs a JSR's routine. A branch's loop always has its way out
 *  (the branch not taken); a JMP's only when one of the instructions from its target to it goes out of the loop (a
 *  branch or JMP abs past its ends, an RTS, RTI or JMP ( )): a JMP back to the top of a main loop with none, or jmp *,
 *  is no loop to run to its end (null), and Over steps it. */
export function asmLoopClosedAt(peek: (a: Addr) => number, pc: Addr, limit = 0x800): AsmLoop | null {
  const op = peek(pc) & 0xff, target = goesTo(peek, pc, op);
  if (target < 0 || target > pc || pc - target >= limit) return null;
  const loop: AsmLoop = { from: target, at: pc, end: pc + (LEN[op] || 1) };
  if (op !== 0x4c) return loop;
  for (let a = target; a < pc;) {
    const o = peek(a) & 0xff, t = goesTo(peek, a, o);
    if (o === 0x60 || o === 0x40 || o === 0x6c || (t >= 0 && (t < loop.from || t >= loop.end))) return loop;
    a += LEN[o] || 1;
  }
  return null;
}

/** The innermost loop around `pc` in the code `peek` reads (null: none closes within `limit` bytes). */
export function asmLoopAt(peek: (a: Addr) => number, pc: Addr, limit = 0x800): AsmLoop | null {
  /** how far on a forward branch or JMP seen so far goes: code is there to read past an end */
  let reach = pc;
  for (let a = pc; a < pc + limit && a <= 0xffff;) {
    const op = peek(a) & 0xff, len = LEN[op] || 1, target = goesTo(peek, a, op);
    if (target >= 0 && target <= pc && pc - target < limit) return { from: target, at: a, end: a + len };
    if (target > a) reach = Math.max(reach, target);
    // the code ends here (no going on to the next instruction): unless a branch before goes past it
    const ends = op === 0x60 || op === 0x40 || op === 0x4c || op === 0x6c || op === 0x00 || JAM.has(op);
    if (ends && reach <= a) return null;
    a += len;
  }
  return null;
}
