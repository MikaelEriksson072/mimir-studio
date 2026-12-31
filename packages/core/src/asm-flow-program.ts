/* =====================================================================
 * What a check of an Assembler project says of where its jumps go (spec 10.7: the scope trace), for the jumps a source's
 * text does not say itself (asm-flow.ts): an address, `*-3`, a label of another file, one in an #if's lines.
 * ===================================================================== */
import type { Addr } from './types';
import type { AsmFlowProgram } from './asm-flow';
import { asmLineAt, asmLineSpans, asmMacroAddrs, asmMacroAt, type AsmCheck } from './asm-project';
import { branchTarget } from './cpu/cycles';
import { OPC } from './cpu/opcodes';

/** The program of a check, asked with the lines of `file`. `now`: that file's lines as they are, when it was typed in
 *  since: the lines before and after what is new are found again, those in between have no answer. */
export function asmFlowProgram(c: Pick<AsmCheck, 'files' | 'fileOf' | 'asm'>, file: string, text?: { was: readonly string[]; now: readonly string[] }): AsmFlowProgram {
  const { mem, starts, written, moved, lines, macroLines } = c.asm, spans = asmLineSpans(c).get(file), f = c.files.indexOf(file) + 1;
  let head = 0, tail = 0;
  const was = text?.was ?? [], now = text?.now ?? [], n = Math.min(was.length, now.length);
  if (text) {
    while (head < n && was[head] === now[head]) head++;
    while (tail < n - head && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail++;
  }
  const grown = now.length - was.length;
  const map = (line: number, count: number, by: number) => (!text || line <= head ? line : line > count - tail ? line + by : 0);
  /** a branch or a JMP is there */
  const jump = (a: Addr) => { const o = OPC[mem[a]]; return !!starts[a] && !!written[a] && (o.mode === 'rel' || o.op === 0x4c); };
  /** an address code runs at as the one its bytes are at: in the block \`from\` is in first */
  const placed = (a: Addr, from: Addr): Addr => {
    if (!moved?.length) return a;
    const runs = moved.filter(b => a >= b.run && a < b.run + b.len), b = runs.find(x => from >= x.at && from < x.at + x.len) ?? (written[a] ? undefined : runs[0]);
    return b ? b.at + a - b.run : a;
  };
  return {
    addrOf: line => {
      const l = map(line, now.length, -grown);
      if (!l) return null;
      // (its own code: not what a macro it calls writes, nor another line's between the rounds of a loop)
      const s = spans?.get(l);
      if (s) for (let a = s.start; a < s.end; a++) if (lines[a] === l && c.fileOf[a] === f && !macroLines?.[a] && jump(a)) return a;
      return asmMacroAddrs(c, file, l).find(jump) ?? null;
    },
    target: a => (jump(a) ? (mem[a] === 0x4c ? placed(mem[a + 1] | (mem[(a + 2) & 0xffff] << 8), a) : branchTarget(mem, a)) : null),
    lineAt: (a, from) => {
      if (!written[a]) return null;
      // (into a macro's code from outside it: the line that calls it)
      const at = (from != null && !macroLines?.[from] ? null : asmMacroAt(c, a)) ?? asmLineAt(c, a);
      if (!at) return null;
      if (at.file !== file) return { file: at.file, line: at.line };
      const l = map(at.line, was.length, grown);
      return l ? { file, line: l } : null;
    },
  };
}
