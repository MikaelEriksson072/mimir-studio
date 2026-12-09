/* Mimir's own debugger in the source tab (spec 13.2c): what the tab is told of it, and where an instruction is in a
 * source file's lines. Apart from the tab's component, which is loaded with Monaco only when the tab is first shown. */
import type { Addr, Line } from '@mimir/core';

/** a key of the debugger pressed in the code: Step, Over, Out, Loop, Continue, the steps back and Run back, run to the caret's line, and a
 *  breakpoint on the caret's line set or taken away */
export type SourceDebugKey = 'step' | 'back' | 'backOver' | 'backOut' | 'runBack' | 'over' | 'out' | 'loop' | 'cont' | 'to' | 'bp';

/** Whether the debugger is on, the instruction that runs next (`pc`; `pcBp`: it stopped there on a breakpoint) and,
 *  with the run outside the program, the instruction it runs for (`callAt`); the breakpoints, each with its condition
 *  in words; and its keys pressed in the code. */
export interface SourceDebug {
  on: boolean; pc: Addr | null; pcBp: boolean; callAt: Addr | null;
  breakpoints: ReadonlySet<Addr>; condOf: (a: Addr) => string | null;
  /** the breakpoints switched off in the list of breakpoints (spec 13.2e): their marks are hollow */
  breakOff: ReadonlySet<Addr>;
  onKey: (k: SourceDebugKey) => void;
}

/** the line of a file the instruction at `a` is on (its own line, else the line whose bytes hold the address), from
 *  0; -1: the file has none */
export function sourceLineOf(lines: readonly Line[] | undefined, a: Addr): number {
  if (!lines) return -1;
  const own = lines.findIndex(l => l.k === 'ins' && l.a === a);
  return own >= 0 ? own : lines.findIndex(l => 'n' in l && l.n > 0 && a >= l.a && a < l.a + l.n);
}
