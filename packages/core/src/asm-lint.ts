/* =====================================================================
 * Likely mistakes in the Assembler's program (spec 10.7): what assembles and is still most likely wrong, from the last
 * check that assembled (the bytes, the lines that made them) and the sources' text.
 *  - A value read as an address (# left out): a read with a decimal number for its address (lda 5 reads $05), or with a
 *    name the program also uses as a value (lda #COLOR elsewhere, lda COLOR here) that is no address of the program.
 *  - Code that runs on into data: an instruction with data after it and no jmp, rts or rti before the data (a branch
 *    the flags before it always take counts as a jmp; .byte $2c and $24, the BIT that skips, are code, and so is data
 *    that reads as documented instructions without a BRK up to the next code: a delay slide written as .byte).
 *  - Code that never runs: instructions after a jmp, rts or rti that nothing jumps, branches or calls to, that no name of
 *    the program and no word in its bytes points at. Code in a .pseudopc block (64tass: .logical) is reached by the
 *    addresses it runs at.
 *  - jmp ($xxff), which takes the high byte from $xx00.
 *  - sed with no cld anywhere in the program.
 *  - A name that is defined and never used (info); not one of sprites, a charset, a bitmap or a screen (a block marked
 *    so), which the VIC finds by the sprite pointers and $d018, not by the name.
 *  - In a cartridge: a write to a place of the program's own, by its name (inc counter, sta mod+1). The program is in
 *    ROM there, so nothing of it is changed. (A write to a number, sta $8400, is one to the RAM under it, and meant.)
 * A line whose comment says @ok is left alone.
 * ===================================================================== */
import type { Addr, BlockKind, ScriptLang } from './types';
import type { AsmCheck } from './asm-project';
import { OPC } from './cpu/opcodes';
import { asmNames } from './asm-names';
import { asmBlockMarks, asmMarkAt } from './asm-blocks';

export type AsmLintKind = 'immediate' | 'into-data' | 'never-runs' | 'jmp-ind' | 'sed' | 'unused' | 'rom-write';
export interface AsmLint {
  file: string; line: number;
  level: 'warning' | 'info';
  kind: AsmLintKind;
  msg: string;
  /** the column (from 1) where a `#` goes (kind immediate) */
  col?: number;
}

export interface AsmLintOptions {
  /** the program runs where it lies in a cartridge: what it writes to its own bytes is lost */
  rom?: boolean;
  /** what the sources beside it are called there: PART2_show is show in part2.asm, and a use of it */
  stems?: readonly string[];
  /** only mistakes of these kinds */
  only?: readonly AsmLintKind[];
}

/** the reads a value in place of an address goes wrong in */
const READS = new Set(['LDA', 'LDX', 'LDY', 'CMP', 'CPX', 'CPY', 'ADC', 'SBC', 'AND', 'ORA', 'EOR', 'BIT']);
const FLOW_END = new Set(['jmp', 'jmpi', 'ret', 'brk', 'jam']);
/** the blocks the VIC reads by an address the program writes in its registers (a label of one is not "never used") */
const VIC_KINDS = new Set<BlockKind>(['sprite', 'charset', 'bitmap', 'screen']);

/** the comment of a line (`//` or `;`, not in a string), and the code before it */
function split(line: string, lang: ScriptLang): { code: string; comment: string } {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') q = !q;
    else if (!q && (lang === '64tass' ? ch === ';' : ch === '/' && line[i + 1] === '/')) return { code: line.slice(0, i), comment: line.slice(i) };
  }
  return { code: line, comment: '' };
}

/** The likely mistakes of the program `c` (the last check that assembled), in the sources `files` (the project's own). */
export function asmLint(c: Pick<AsmCheck, 'asm' | 'files' | 'fileOf' | 'names' | 'entry'>, files: readonly { path: string; text: string }[], lang: ScriptLang, o: AsmLintOptions = {}): AsmLint[] {
  const out: AsmLint[] = [], opt = o;
  const text = new Map(files.map(f => [f.path, f.text.split(/\r?\n/)]));
  const lineText = (file: string, line: number) => text.get(file)?.[line - 1] ?? null;
  const ok = (file: string, line: number) => /@ok\b/.test(split(lineText(file, line) ?? '', lang).comment);
  const add = (l: AsmLint) => { if ((!opt.only || opt.only.includes(l.kind)) && text.has(l.file) && !ok(l.file, l.line) && !out.some(x => x.file === l.file && x.line === l.line && x.kind === l.kind)) out.push(l); };
  const { mem, ops, written, lines } = c.asm;
  const where = (a: Addr) => { const f = c.fileOf[a & 0xffff], l = lines[a & 0xffff]; return f && l ? { file: c.files[f - 1], line: l } : null; };
  const hex = (a: number, n = 4) => `$${a.toString(16).padStart(n, '0')}`;

  // the names used as a value somewhere (#NAME, #<NAME is an address's byte and not counted), and how each is defined
  const immNames = new Set<string>();
  const labelDefs = new Set<string>();
  for (const f of files) for (const raw of f.text.split(/\r?\n/)) {
    const { code } = split(raw, lang);
    for (const m of code.matchAll(/#\s*([A-Za-z_]\w*)\b/g)) immNames.add(m[1]);
    const d = /^\s*\.label\s+([A-Za-z_]\w*)/.exec(code);
    if (d) labelDefs.add(d[1]);
  }
  // what the program's code reaches: the targets of its branches, jumps and calls, its names, the words in its bytes (a
  // table of addresses, an RTS trick's address - 1), its start
  const reached = new Set<number>();
  if (c.entry != null) reached.add(c.entry);
  for (const v of c.names.values()) if (v >= 0 && v < 0x10000) reached.add(v);
  for (let a = 0; a < 0xffff; a++) {
    if (!written[a]) continue;
    if (written[a + 1]) { const w = mem[a] | (mem[a + 1] << 8); reached.add(w); reached.add((w + 1) & 0xffff); }
    if (!ops[a]) continue;
    const o = OPC[mem[a]];
    if (o.flow === 'br') reached.add((a + 2 + ((mem[a + 1] ^ 0x80) - 0x80)) & 0xffff);
    else if (o.flow === 'jmp' || o.flow === 'jsr') reached.add(mem[a + 1] | (mem[(a + 2) & 0xffff] << 8));
  }
  // Code a `.pseudopc` block (64tass: `.logical`) put at one address to run at another (a fast loader's drive code,
  // code copied to its place) is reached by the addresses it runs at: its names have them, and so do the jumps and
  // calls in it. What is reached there is reached where the bytes are. (Two blocks that run at the same address are
  // both reached by it: one warning too few rather than a routine that is called said never to run.)
  for (const m of c.asm.moved ?? []) for (let k = 0; k < m.len; k++) if (reached.has((m.run + k) & 0xffff)) reached.add((m.at + k) & 0xffff);

  /** a branch the instruction before it always takes (clc bcc, sec bcs, clv bvc, a load of 0 or not 0 before beq, bne) */
  const alwaysTaken = (a: Addr): boolean => {
    const o = OPC[mem[a]];
    if (o.flow !== 'br') return false;
    // the instruction before: the start of an instruction that ends at a
    let p = -1;
    for (let k = 1; k <= 3 && a - k >= 0; k++) if (ops[a - k] && OPC[mem[a - k]].len === k) { p = a - k; break; }
    if (p < 0) return false;
    const q = OPC[mem[p]];
    if (q.mn === 'CLC') return o.mn === 'BCC';
    if (q.mn === 'SEC') return o.mn === 'BCS';
    if (q.mn === 'CLV') return o.mn === 'BVC';
    if ((q.mn === 'LDA' || q.mn === 'LDX' || q.mn === 'LDY') && q.mode === 'imm') {
      const v = mem[p + 1];
      return o.mn === 'BEQ' ? v === 0 : o.mn === 'BNE' ? v !== 0 : o.mn === 'BPL' ? v < 0x80 : o.mn === 'BMI' ? v >= 0x80 : false;
    }
    return false;
  };

  /** the bytes of the statement (a .byte line …) that starts at `x` */
  const statementLen = (x: Addr): number => { let k = 1; while (k < 256 && written[(x + k) & 0xffff] && !c.asm.starts[(x + k) & 0xffff]) k++; return k; };
  /** whether the data from `x` on reads as code: documented instructions (no BRK) up to the next instruction or the end
   *  of the bytes (a delay or a jitter slide written as .byte, which the code runs through), and an undocumented one
   *  written as .byte on a line of its own (as the re-assembler writes those Kick Assembler has no name for) */
  const readsAsCode = (x: Addr): boolean => {
    for (let n = 0; n < 64; n++) {
      if (!written[x & 0xffff] || ops[x & 0xffff]) return true;
      const o = OPC[mem[x & 0xffff]];
      if (o.op === 0x00 || o.jam) return false;
      if (o.ill && !(c.asm.starts[x & 0xffff] && statementLen(x) === o.len)) return false;
      for (let k = 1; k < o.len; k++) if (!written[(x + k) & 0xffff]) return false;
      if (FLOW_END.has(o.flow)) return true;
      x += o.len;
    }
    return true;
  };

  let sed: { file: string; line: number } | null = null, cld = false;
  for (let a = 0; a < 0x10000; a++) {
    if (!ops[a]) continue;
    const o = OPC[mem[a]], w = where(a);
    if (o.mn === 'SED' && w && !sed) sed = w;
    if (o.mn === 'CLD') cld = true;
    if (!w) continue;
    const src = lineText(w.file, w.line);
    // a value read as an address
    if (src != null && READS.has(o.mn) && (o.mode === 'zp' || o.mode === 'abs')) {
      const { code } = split(src, lang);
      const m = new RegExp(`\\b${o.mn}\\b(?:\\.\\w+)?\\s+(@[wb]\\s*)?([^\\s,;]+)\\s*$`, 'i').exec(code);
      if (m) {
        const op = m[2], col = code.lastIndexOf(op, m.index + m[0].length) + 1;
        const v = mem[a + 1] | (o.len === 3 ? mem[a + 2] << 8 : 0);
        if (/^\d+$/.test(op)) add({ file: w.file, line: w.line, level: 'warning', kind: 'immediate', col, msg: `${o.mn.toLowerCase()} ${op} reads the byte at ${hex(v, o.len === 3 ? 4 : 2)}: did you mean ${o.mn.toLowerCase()} #${op}? (an address is written in hex; // @ok leaves it)` });
        else if (/^[A-Za-z_]\w*$/.test(op) && immNames.has(op) && !labelDefs.has(op) && !written[v]) add({ file: w.file, line: w.line, level: 'warning', kind: 'immediate', col, msg: `${o.mn.toLowerCase()} ${op} reads the byte at ${hex(v, o.len === 3 ? 4 : 2)}, and ${op} is a value elsewhere (#${op}): did you mean ${o.mn.toLowerCase()} #${op}?` });
      }
    }
    // a write to the cartridge's own ROM (by a name: a number is the RAM under it)
    if (opt.rom && src != null && (o.access === 'write' || o.access === 'rmw') && o.len === 3) {
      const v = mem[a + 1] | (mem[a + 2] << 8), m = new RegExp(`\\b${o.mn}\\b(?:\\.\\w+)?\\s+(.+?)\\s*$`, 'i').exec(split(src, lang).code);
      if (written[v] && m && /[A-Za-z_]\w*/.test(m[1].replace(/\$[0-9a-f]+/gi, '').replace(/,\s*[xy]\b/gi, ''))) {
        add({ file: w.file, line: w.line, level: 'warning', kind: 'rom-write', msg: `${o.mn.toLowerCase()} ${m[1]} writes to ${hex(v)}, which is in the cartridge: nothing is changed there. A variable has to be in RAM (a name for an address there, or the zero page), and so has code that changes itself` });
      }
    }
    // jmp ($xxff)
    if (o.mn === 'JMP' && o.mode === 'ind' && mem[a + 1] === 0xff) {
      const v = mem[a + 1] | (mem[a + 2] << 8);
      add({ file: w.file, line: w.line, level: 'warning', kind: 'jmp-ind', msg: `jmp (${hex(v)}) takes its address's high byte from ${hex(v & 0xff00)}, not from ${hex((v + 1) & 0xffff)}: the 6502 does not carry into the next page here` });
    }
    const next = (a + o.len) & 0xffff;
    const ends = FLOW_END.has(o.flow) || alwaysTaken(a);
    // code that runs on into data
    if (!ends && written[next] && !ops[next] && mem[next] !== 0x2c && mem[next] !== 0x24 && !readsAsCode(next)) {
      const d = where(next);
      add({ file: w.file, line: w.line, level: 'warning', kind: 'into-data', msg: `After ${o.mn.toLowerCase()} the code runs on into data${d ? ` (${d.file === w.file ? `line ${d.line}` : `${d.file} line ${d.line}`})` : ''}: no rts, rti or jmp before it` });
    }
    // code that never runs: after the end of a path, an instruction nothing reaches
    if (ends && ops[next] && !reached.has(next)) {
      const d = where(next);
      if (d) add({ file: d.file, line: d.line, level: 'warning', kind: 'never-runs', msg: `This never runs: nothing jumps, branches or calls here, and the ${o.mn.toLowerCase()} on ${d.file === w.file ? `line ${w.line}` : `${w.file} line ${w.line}`} comes before it` });
    }
  }
  if (sed && !cld) add({ ...sed, level: 'info', kind: 'sed', msg: 'sed and no cld in the program: ADC and SBC count in decimal digits from here on, also in the routines it calls and an IRQ\'s' });

  // labels never used: defined in the project's sources (name:), written nowhere else (a test's comment counts as a
  // use, and so does a script block's input, `@in data = speeds_base`: its script reads that table; constants are left out: a file of them names many a program does not need)
  const defs = new Map<string, { file: string; line: number }>(), uses = new Map<string, number>();
  for (const f of files) {
    for (const n of asmNames(f.text, lang)) {
      if (n.how === 'macro') { uses.set(n.name, (uses.get(n.name) ?? 0) + 1); continue; }
      if (n.def) { if (n.how === 'label' && !defs.has(n.name)) defs.set(n.name, { file: f.path, line: n.line }); }
      else uses.set(n.name, (uses.get(n.name) ?? 0) + 1);
    }
    for (const raw of f.text.split(/\r?\n/)) {
      const { comment } = split(raw, lang);
      if (/@(test|with|expect)\b/.test(comment)) for (const m of comment.matchAll(/[A-Za-z_]\w*/g)) uses.set(m[0], (uses.get(m[0]) ?? 0) + 1);
      const given = /^\s*(?:\/\/|;)\s*@in\s+\w+\s*=(.*)$/.exec(raw);
      if (given) for (const m of given[1].matchAll(/[A-Za-z_]\w*/g)) uses.set(m[0], (uses.get(m[0]) ?? 0) + 1);
    }
  }
  for (const [n, k] of [...uses]) for (const s of opt.stems ?? []) if (n.startsWith(`${s}_`)) { const own = n.slice(s.length + 1); uses.set(own, (uses.get(own) ?? 0) + k); }
  const start = c.entry != null ? [...c.names].filter(([, v]) => v === c.entry).map(([n]) => n) : [];
  // the VIC's graphics are left out: the VIC finds sprites by the sprite pointers, a charset, a bitmap and a screen by
  // $d018 and the bank, numbers the program writes there, not the name (a label in a block marked so, or of its bytes)
  const { marks } = asmBlockMarks(files);
  const vicMark = (file: string, line: number) => VIC_KINDS.has(asmMarkAt(marks, file, line)?.kind ?? 'code');
  const vicData = (n: string, d: { file: string; line: number }) => {
    if (vicMark(d.file, d.line)) return true;
    const v = c.names.get(n), w = v != null && v >= 0 && v < 0x10000 && written[v] ? where(v) : null;
    return !!w && vicMark(w.file, w.line);
  };
  for (const [n, d] of defs) if (!uses.get(n) && !start.includes(n) && c.names.has(n) && !vicData(n, d)) add({ ...d, level: 'info', kind: 'unused', msg: `${n} is never used` });
  return out.sort((x, y) => x.file.localeCompare(y.file) || x.line - y.line);
}
