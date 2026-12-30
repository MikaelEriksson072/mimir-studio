/* The program and its parts, assembled each by itself, as one for the debugger: the lines, the names and the breakpoints of
 * all of them. Where two are at the same address (one loaded over the other) one of them has it at a time: the one whose
 * bytes are in memory (spindleFront). */
import type { Addr } from '../types';
import type { AsmCheck } from '../asm-project';

/** how many bytes to each side are looked at to tell whether a program's code is what is in memory */
const NEAR = 8;

/** Whether what is in memory around `pc` is this program's code, by how many of its bytes there are as it makes them: 0 to
 *  1 (0: it has none at `pc`). A program that changes its own code has some that are not. */
export function spindleLike(c: Pick<AsmCheck, 'asm'>, peek: (a: Addr) => number, pc: Addr): number {
  const { mem, written } = c.asm;
  if (!written[pc]) return 0;
  let n = 0, same = 0;
  for (let a = Math.max(0, pc - NEAR); a <= Math.min(0xffff, pc + NEAR); a++) if (written[a]) { n++; if (peek(a) === mem[a]) same++; }
  return same / n;
}
/** at least half of the bytes: it is there */
export const spindleIsHere = (c: Pick<AsmCheck, 'asm'>, peek: (a: Addr) => number, pc: Addr): boolean => spindleLike(c, peek, pc) >= 0.5;

/** the program or the part whose code is in memory at `pc`; null: none of them */
export function spindleFront(checks: readonly AsmCheck[], peek: (a: Addr) => number, pc: Addr): AsmCheck | null {
  let best: AsmCheck | null = null, most = 0.499;
  for (const c of checks) { const x = spindleLike(c, peek, pc); if (x > most) { most = x; best = c; } }
  return best;
}

/** `parts`: those that go where they were assembled to; `front`: the one that has the addresses it shares with others
 *  (missing: the first of them) */
export function spindleCheck(main: AsmCheck, parts: readonly AsmCheck[], front: AsmCheck | null = null): AsmCheck {
  const more = parts.filter(p => p.ok && p !== main);
  if (!more.length) return main;
  if (front) more.push(front);
  const A = main.asm, N = 0x10000;
  const files = [...main.files], names = new Map(main.names), labels = new Map(main.check.labels);
  const asm = {
    ...A, mem: A.mem.slice(), written: A.written.slice(), lines: A.lines.slice(), starts: A.starts.slice(), ops: A.ops.slice(),
    macroLines: A.macroLines?.slice() ?? new Int32Array(N), macroFileOf: A.macroFileOf?.slice() ?? new Uint16Array(N), macroOf: A.macroOf?.slice() ?? new Uint16Array(N), macroNames: [...(A.macroNames ?? [])],
    moved: [...(A.moved ?? [])],
  };
  const fileOf = main.fileOf.slice();
  const index = (f: string): number => { let i = files.indexOf(f); if (i < 0) i = files.push(f) - 1; return i + 1; };
  more.forEach((p, at) => {
    const over = !!front && at === more.length - 1;
    const P = p.asm, to = p.files.map(index), macro = (P.macroNames ?? []).map(n => asm.macroNames.push(n)), own = new Uint8Array(N);
    for (let a = 0; a < N; a++) {
      if (!P.written[a] || (asm.written[a] && !over)) continue;
      own[a] = 1; asm.written[a] = 1; asm.mem[a] = P.mem[a]; asm.lines[a] = P.lines[a]; asm.starts[a] = P.starts[a]; asm.ops[a] = P.ops[a];
      fileOf[a] = p.fileOf[a] ? to[p.fileOf[a] - 1] : 0;
      if (over) { labels.delete(a); asm.macroFileOf[a] = asm.macroLines[a] = asm.macroOf[a] = 0; }
      if (P.macroFileOf?.[a]) { asm.macroFileOf[a] = to[P.macroFileOf[a] - 1]; asm.macroLines[a] = P.macroLines![a]; asm.macroOf[a] = macro[P.macroOf![a] - 1] ?? 0; }
    }
    if (P.sids?.length) asm.sids = [...new Set([...asm.sids ?? [], ...P.sids])];
    if (over) asm.moved = asm.moved.filter(m => !own[m.at]);
    asm.moved.push(...(P.moved ?? []).filter(m => own[m.at]));
    for (const [n, v] of p.names) if (!names.has(n)) names.set(n, v);
    for (const [a, n] of p.check.labels) if (own[a]) labels.set(a, n);
  });
  const ranges: { start: Addr; end: Addr }[] = [];
  for (let a = 0; a < N; a++) if (asm.written[a]) { const r = ranges[ranges.length - 1]; if (r && r.end === a) r.end++; else ranges.push({ start: a, end: a + 1 }); }
  const bytes = ranges.reduce((n, r) => n + r.end - r.start, 0);
  asm.min = ranges[0].start; asm.max = ranges[ranges.length - 1].end - 1;
  return {
    ...main, names, files, fileOf, ranges, bytes, asm,
    check: { ...main.check, mem: asm.mem, written: asm.written, lines: asm.lines, starts: asm.starts, ops: asm.ops, code: ranges, bytes, labels },
  };
}
