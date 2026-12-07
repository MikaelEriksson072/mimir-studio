/* What the debugger's live code (the machine's memory read as code where a CPU is: the C64's in the listing's place,
 * the 1541's beside it, spec 13.2c) needs as a run goes on and it is drawn again and again: the PC's row kept in view
 * without the lines moving for every step, and the rows that ran since it was drawn last. */
import { useRef } from 'react';
import type { RunTrace } from '@mimir/core';

/**
 * The row `row` of the scrolled `box` kept in view as a PC moves: left where it is while it is in the middle part of
 * the box, else put in its middle. A loop that runs does not move the lines so, and a step near the edge has lines
 * after it (and before it) to read. `centre`: put in the middle wherever it is. `at`: how far down the box it is put
 * (0.5: the middle; less: more of what comes after it is in view, as the code that runs next is).
 */
export function keepInView(row: HTMLElement | null, box: HTMLElement | null, centre = false, at = 0.5): void {
  if (!row || !box) return;
  const r = row.getBoundingClientRect(), b = box.getBoundingClientRect(), edge = b.height * 0.15;
  if (!b.height) return;
  if (centre || r.top < b.top + edge || r.bottom > b.bottom - edge) box.scrollTop += r.top + r.height / 2 - (b.top + b.height * at);
}

/**
 * The addresses whose instruction ran since the moment before this one, from a count of each address's runs (`times`:
 * the 1541's, Sindri's Drive.ran). `moment`: a number that is another when the machine has run on (its cycles): the
 * counts as they were at the moment before are what the counts now are compared with, also when the same moment is
 * drawn again. `of`: whose counts they are (another machine starts anew, with nothing lit).
 */
export function useRanSince(of: object | null, moment: number, times: Uint32Array | null): (a: number) => boolean {
  const ref = useRef<{ of: object | null; moment: number; was: Uint32Array; cur: Uint32Array } | null>(null);
  if (!times) { ref.current = null; return () => false; }
  let s = ref.current;
  if (!s || s.of !== of || s.cur.length !== times.length) s = ref.current = { of, moment, was: times.slice(), cur: times.slice() };
  else if (s.moment !== moment) { const t = s.was; s.was = s.cur; s.cur = t; t.set(times); s.moment = moment; }
  const { was, cur } = s;
  return a => cur[a] !== was[a];
}

const NONE: ReadonlySet<number> = new Set();

/**
 * The addresses of the instructions a run made since it was drawn last, from its trace (the last of them: the trace
 * keeps 1024, a frame of a run in the C64's time is some thousands): one after a step, the loop the run is in as it
 * goes on. The addresses are the trace's (the listing's: a cartridge's bank by its bank address). A run gone back
 * has nothing lit.
 */
export function useTracedSince(trace: RunTrace | null): ReadonlySet<number> {
  const ref = useRef<{ trace: RunTrace; count: number; lit: ReadonlySet<number> } | null>(null);
  if (!trace) { ref.current = null; return NONE; }
  let s = ref.current;
  if (!s || s.trace !== trace) s = ref.current = { trace, count: trace.count, lit: NONE };
  else if (s.count !== trace.count) {
    const n = trace.count - s.count;
    s.lit = n > 0 ? new Set(trace.last(Math.min(n, trace.size)).map(e => e.pc)) : NONE;
    s.count = trace.count;
  }
  return s.lit;
}
