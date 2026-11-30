/* What each 6510 instruction does (spec 7.2), for the hover on an instruction in a source (the Assembler's, a script's,
 * the re-assembler's source tab): the documented ones' names, what they compute, each flag they change and how, the
 * flags they read; the undocumented ones as undocumented.ts has them. With the opcode known (the byte the line
 * assembled to, or its addressing mode read from the operand) also the opcode, the mode, the bytes and the cycles. */
import { OPC, tassName, type AddrMode, type OpcodeInfo } from './opcodes';
import { undocumentedOpcode } from './undocumented';
import { opcodeCycles, type Cycles } from './cycles';

/** the status register's flags, in its order (bit 7 to 0; bit 5 has none) */
export type Flag = 'N' | 'V' | 'B' | 'D' | 'I' | 'Z' | 'C';
export const FLAGS: readonly Flag[] = ['N', 'V', 'B', 'D', 'I', 'Z', 'C'];
/** what each flag is */
export const FLAG_NAMES: Readonly<Record<Flag, string>> = {
  N: 'negative', V: 'overflow', B: 'break', D: 'decimal', I: 'interrupt disable', Z: 'zero', C: 'carry',
};

/** the addressing modes as a reader names them */
export const MODE_NAMES: Readonly<Record<AddrMode, string>> = {
  imp: 'implied', acc: 'accumulator', imm: 'immediate', zp: 'zero page', zpx: 'zero page,x', zpy: 'zero page,y',
  izx: '(zero page,x)', izy: '(zero page),y', rel: 'relative', abs: 'absolute', abx: 'absolute,x', aby: 'absolute,y', ind: 'indirect',
};

interface Doc {
  /** what it is called (load A, add with carry ...) */
  name: string;
  /** what it does, in a sentence, and as a formula (`M` the value or the memory) */
  does: string; formula: string;
  /** the flags it changes, each with how */
  flags?: Partial<Record<Flag, string>>;
  /** the flags it reads */
  reads?: Flag[];
  note?: string;
  /** a note for one addressing mode */
  modes?: Partial<Record<AddrMode, string>>;
}

const N = 'bit 7 of the result', Z = 'set when the result is 0';
const NZ = { N, Z };
const BRANCH = 'A branch reaches 128 bytes back to 127 on from the instruction after it.';
const branch = (name: string, flag: Flag, set: 0 | 1): Doc => ({
  name, does: `branches when ${flag} is ${set ? 'set' : 'clear'} (${FLAG_NAMES[flag]})`, formula: `if ${flag} = ${set}: PC = the target`, reads: [flag], note: BRANCH,
});
const compare = (r: 'A' | 'X' | 'Y'): Doc => ({
  name: `compare with ${r}`, does: `compares ${r} with the value: subtracts it without keeping the result`, formula: `${r} - M`,
  flags: { N: `bit 7 of ${r} - M`, Z: `set when ${r} = M`, C: `set when ${r} >= M (unsigned)` },
});
const load = (r: 'A' | 'X' | 'Y'): Doc => ({ name: `load ${r}`, does: `loads ${r} with the value`, formula: `${r} = M`, flags: NZ });
const store = (r: 'A' | 'X' | 'Y'): Doc => ({ name: `store ${r}`, does: `stores ${r} in the memory`, formula: `M = ${r}` });
const step = (what: string, r: string, by: '+' | '-'): Doc => ({ name: `${by === '+' ? 'increment' : 'decrement'} ${what}`, does: `${by === '+' ? 'adds 1 to' : 'subtracts 1 from'} ${what === 'memory' ? 'the memory' : r}, wrapping from ${by === '+' ? '$ff to $00' : '$00 to $ff'}`, formula: `${r} = ${r} ${by} 1`, flags: NZ });
const transfer = (from: string, to: string, flags = true): Doc => ({ name: `transfer ${from} to ${to}`, does: `copies ${from === 'S' ? 'the stack pointer' : from} into ${to === 'S' ? 'the stack pointer' : to}`, formula: `${to} = ${from}`, ...(flags ? { flags: NZ } : {}) });
const setClear = (flag: Flag, v: 0 | 1, what: string): Doc => ({ name: `${v ? 'set' : 'clear'} ${FLAG_NAMES[flag]}`, does: `${v ? 'sets' : 'clears'} ${flag}${what ? `: ${what}` : ''}`, formula: `${flag} = ${v}`, flags: { [flag]: v ? 'set to 1' : 'set to 0' } });
const PULLED = 'from the stack';
const ALL_PULLED: Partial<Record<Flag, string>> = { N: PULLED, V: PULLED, D: PULLED, I: PULLED, Z: PULLED, C: PULLED };

const DOC: Record<string, Doc> = {
  ADC: { name: 'add with carry', does: 'adds the value and the carry to A', formula: 'A = A + M + C', flags: { N, V: 'set when the signed result is past -128..127', Z, C: 'set when the sum is past $ff (the carry out)' }, reads: ['C', 'D'], note: 'Clear the carry (CLC) before an addition; with D set (SED) it adds decimal digits (BCD), and N, V and Z then do not follow the result.' },
  AND: { name: 'AND with A', does: 'ANDs the value into A', formula: 'A = A & M', flags: NZ },
  ASL: { name: 'arithmetic shift left', does: 'shifts the bits left: bit 7 goes into the carry, 0 into bit 0', formula: 'M = M << 1', flags: { N, Z, C: 'bit 7 before the shift' } },
  BCC: branch('branch if carry clear', 'C', 0),
  BCS: branch('branch if carry set', 'C', 1),
  BEQ: branch('branch if equal', 'Z', 1),
  BIT: { name: 'test bits', does: 'ANDs A with the memory to test its bits, without keeping the result, and copies bits 7 and 6 of the memory into N and V', formula: 'Z = (A & M) = 0, N = M bit 7, V = M bit 6', flags: { N: 'bit 7 of the memory', V: 'bit 6 of the memory', Z: 'set when A AND the memory is 0' } },
  BMI: branch('branch if minus', 'N', 1),
  BNE: branch('branch if not equal', 'Z', 0),
  BPL: branch('branch if plus', 'N', 0),
  BRK: { name: 'break', does: 'a software interrupt: pushes the address 2 bytes on and the flags, then jumps through the IRQ vector at $fffe', formula: 'push PC + 2, push P, I = 1, PC = ($fffe)', flags: { B: 'set in the flags pushed (P itself has none)', I: 'set to 1' }, note: 'On the C64 the KERNAL\'s handler sees B and goes on through the BRK vector at $0316.' },
  BVC: branch('branch if overflow clear', 'V', 0),
  BVS: branch('branch if overflow set', 'V', 1),
  CLC: setClear('C', 0, 'before an addition (ADC)'),
  CLD: setClear('D', 0, 'ADC and SBC count in binary again'),
  CLI: setClear('I', 0, 'IRQs are taken again'),
  CLV: { name: 'clear overflow', does: 'clears V (no instruction sets it alone: ADC, SBC, BIT, PLP and RTI do)', formula: 'V = 0', flags: { V: 'set to 0' } },
  CMP: compare('A'),
  CPX: compare('X'),
  CPY: compare('Y'),
  DEC: step('memory', 'M', '-'),
  DEX: step('X', 'X', '-'),
  DEY: step('Y', 'Y', '-'),
  EOR: { name: 'exclusive OR with A', does: 'EORs the value into A: flips the bits of A that are set in the value', formula: 'A = A ^ M', flags: NZ },
  INC: step('memory', 'M', '+'),
  INX: step('X', 'X', '+'),
  INY: step('Y', 'Y', '+'),
  JMP: { name: 'jump', does: 'goes on at the address', formula: 'PC = address', modes: { ind: 'jmp ($xxff) takes the high byte of the address from $xx00, not from the next page.' } },
  JSR: { name: 'jump to subroutine', does: 'calls a subroutine: pushes the address of its own last byte, then goes on at the address; RTS comes back', formula: 'push PC + 2, PC = address' },
  LDA: load('A'),
  LDX: load('X'),
  LDY: load('Y'),
  LSR: { name: 'logical shift right', does: 'shifts the bits right: bit 0 goes into the carry, 0 into bit 7', formula: 'M = M >> 1', flags: { N: 'set to 0', Z, C: 'bit 0 before the shift' } },
  NOP: { name: 'no operation', does: 'does nothing', formula: '-' },
  ORA: { name: 'OR with A', does: 'ORs the value into A', formula: 'A = A | M', flags: NZ },
  PHA: { name: 'push A', does: 'pushes A on the stack', formula: 'push A' },
  PHP: { name: 'push the flags', does: 'pushes the flags on the stack, with B and bit 5 set in the copy', formula: 'push P', reads: ['N', 'V', 'D', 'I', 'Z', 'C'] },
  PLA: { name: 'pull A', does: 'pulls A from the stack', formula: 'A = pull', flags: NZ },
  PLP: { name: 'pull the flags', does: 'pulls the flags from the stack (B and bit 5 are not kept)', formula: 'P = pull', flags: ALL_PULLED, note: 'An I it changes counts from the instruction after the next.' },
  ROL: { name: 'rotate left', does: 'rotates the bits left through the carry: the carry goes into bit 0, bit 7 into the carry', formula: 'M = M << 1 | C', flags: { N, Z, C: 'bit 7 before the rotate' }, reads: ['C'] },
  ROR: { name: 'rotate right', does: 'rotates the bits right through the carry: the carry goes into bit 7, bit 0 into the carry', formula: 'M = M >> 1 | C << 7', flags: { N: 'the carry before the rotate', Z, C: 'bit 0 before the rotate' }, reads: ['C'] },
  RTI: { name: 'return from interrupt', does: 'pulls the flags, then the address to go on at', formula: 'P = pull, PC = pull', flags: ALL_PULLED },
  RTS: { name: 'return from subroutine', does: 'pulls the address JSR pushed and goes on at the byte after it', formula: 'PC = pull + 1' },
  SBC: { name: 'subtract with carry', does: 'subtracts the value and the borrow (1 - C) from A', formula: 'A = A - M - (1 - C)', flags: { N, V: 'set when the signed result is past -128..127', Z, C: 'set when there was no borrow (cleared when it went below 0)' }, reads: ['C', 'D'], note: 'Set the carry (SEC) before a subtraction; with D set (SED) it subtracts decimal digits (BCD), and N, V and Z then do not follow the result.' },
  SEC: setClear('C', 1, 'before a subtraction (SBC)'),
  SED: setClear('D', 1, 'ADC and SBC count in decimal digits (BCD)'),
  SEI: setClear('I', 1, 'IRQs wait (an NMI still comes)'),
  STA: store('A'),
  STX: store('X'),
  STY: store('Y'),
  TAX: transfer('A', 'X'),
  TAY: transfer('A', 'Y'),
  TSX: transfer('S', 'X'),
  TXA: transfer('X', 'A'),
  TXS: transfer('X', 'S', false),
  TYA: transfer('Y', 'A'),
};

/** the flags an undocumented opcode reads (those that add or rotate with the carry) */
const ILL_READS: Record<string, Flag[]> = { RLA: ['C'], RRA: ['C', 'D'], ISC: ['C', 'D'], ARR: ['C', 'D'], SBC: ['C', 'D'] };
/** how an undocumented opcode changes its flags, where it is not N from bit 7 of the result and Z when it is 0 */
const SIGNED = 'set when the signed result is past -128..127';
const ILL_FLAGS: Record<string, Partial<Record<Flag, string>>> = {
  SLO: { C: 'bit 7 of the memory before the shift' },
  RLA: { C: 'bit 7 of the memory before the rotate' },
  SRE: { C: 'bit 0 of the memory before the shift' },
  RRA: { V: `${SIGNED} (the addition)`, C: 'set when the sum is past $ff (the addition\'s carry out)' },
  DCP: { N: 'bit 7 of A - M', Z: 'set when A = M (the memory after the decrement)', C: 'set when A >= M (unsigned)' },
  ISC: { V: `${SIGNED} (the subtraction)`, C: 'set when there was no borrow' },
  ANC: { C: 'bit 7 of the result, as N' },
  ALR: { N: 'set to 0', C: 'bit 0 of A AND the value, before the shift' },
  ARR: { N: 'the carry before the rotate', V: 'bit 6 XOR bit 5 of the result', C: 'bit 6 of the result' },
  AXS: { N: 'bit 7 of the result', C: 'set when A AND X >= the value (unsigned), as CMP' },
  SBC: { V: SIGNED, C: 'set when there was no borrow' },
};
const illFlagHow = (mn: string, f: Flag): string =>
  ILL_FLAGS[mn]?.[f] ?? (f === 'N' ? N : f === 'Z' ? Z : '');

export interface InstructionInfo {
  /** the mnemonic (upper case, Mimir's) */
  mn: string;
  /** the opcode and its addressing mode; null: only the mnemonic is known */
  op: number | null; mode: AddrMode | null;
  /** what it is called (an undocumented opcode: `undocumented opcode`), and other names in use */
  name: string; also: string[];
  undocumented: boolean;
  /** what it does, in a sentence, and as a formula (null: none) */
  does: string; formula: string | null;
  /** the flags it changes, in the register's order, each with how */
  flags: { flag: Flag; how: string }[];
  /** the flags it reads */
  reads: Flag[];
  notes: string[];
  /** why it is unstable on real hardware; null: it is stable */
  unstable: string | null;
  /** with the opcode: its length and cycles; `cyclesKnown`: they are the line's own (a branch's target and an index's
   *  base known), not the opcode's alone */
  bytes: number | null; cycles: Cycles | null; cyclesKnown: boolean;
}

/** what the opcode `o` is (with it known) or the mnemonic is (`o` the opcode it describes, `known` false) */
function infoOf(o: OpcodeInfo, known: boolean, cycles?: Cycles): InstructionInfo {
  const u = undocumentedOpcode(o.op);
  const at = known ? { op: o.op, mode: o.mode, bytes: o.len, cycles: cycles ?? opcodeCycles(o.op), cyclesKnown: !!cycles } : { op: null, mode: null, bytes: null, cycles: null, cyclesKnown: false };
  if (u) {
    return {
      mn: o.mn, ...at, name: 'undocumented opcode', also: u.also, undocumented: true,
      does: u.does, formula: u.formula !== '-' ? u.formula : null,
      flags: FLAGS.filter(f => u.flags.includes(f)).map(flag => ({ flag, how: illFlagHow(o.mn, flag) })),
      reads: o.mn === 'NOP' ? [] : ILL_READS[o.mn] ?? [], notes: u.note ? [u.note] : [], unstable: u.unstable,
    };
  }
  const d = DOC[o.mn];
  return {
    mn: o.mn, ...at, name: d.name, also: [], undocumented: false,
    does: d.does, formula: d.formula !== '-' ? d.formula : null,
    flags: FLAGS.filter(f => d.flags?.[f]).map(flag => ({ flag, how: d.flags![flag]! })),
    reads: d.reads ?? [],
    notes: [...(d.note ? [d.note] : []), ...Object.entries(d.modes ?? {}).filter(([m]) => !known || m === o.mode).map(([, t]) => t!)],
    unstable: null,
  };
}

/** What the opcode `op` is and does. `cycles`: its cycles where they are known (instructionCycles: a branch's target,
 *  an index that cannot cross a page); else as the opcode has them. */
export function opcodeInfo(op: number, cycles?: Cycles): InstructionInfo {
  return infoOf(OPC[op & 0xff], true, cycles);
}

/** the opcodes the mnemonic `word` is (64tass's names for the undocumented ones too: isb is ISC, asr ALR, sbx AXS ...),
 *  the documented ones first, then those the assembler (`lang`) writes, then the rest */
export function opcodesOf(word: string, lang: 'kickass' | '64tass' = 'kickass'): OpcodeInfo[] {
  const w = word.toUpperCase();
  // (Kick Assembler takes 64tass's isb, asr and sbx too)
  const ops = OPC.filter(o => o.mn === w || tassName(o.mn) === w);
  const rank = (o: OpcodeInfo) => (!o.ill ? 0 : (lang === '64tass' ? o.tass : o.kick) ? 1 : 2);
  return ops.sort((a, b) => rank(a) - rank(b) || a.op - b.op);
}

/** What the mnemonic `word` is and does (null: it is none): as the opcode its mode is (null: not known) when the
 *  assembler has one for it, else by the mnemonic alone (an `lax` is never the unstable `lax #`). */
export function mnemonicInfo(word: string, lang: 'kickass' | '64tass' = 'kickass', mode: AddrMode | null = null): InstructionInfo | null {
  const ops = opcodesOf(word, lang);
  if (!ops.length) return null;
  const exact = mode ? ops.find(o => o.mode === mode) : undefined;
  if (exact) return infoOf(exact, true);
  return infoOf(ops.find(o => !o.ill) ?? ops.find(o => (lang === '64tass' ? o.tass : o.kick)) ?? ops[0], false);
}

/** the cycles in words: `4`, `4, 5 when the index crosses a page`, a branch's `2, 3 when it branches, 4 when into another
 *  page`; `known`: its target is known (`2, 3 when it branches`, `2, 4 when it branches (into another page)`) */
export function cyclesWords(c: Cycles, known = false): string {
  if (c.jam) return 'none: the CPU stops';
  if (c.taken != null) return c.taken === 4 ? '2, 4 when it branches (into another page)' : `2, 3 when it branches${known ? '' : ', 4 when into another page'}`;
  return `${c.base}${c.page ? `, ${c.base + 1} when the index crosses a page` : ''}`;
}

/** the operand of an instruction as written after its mnemonic, what addressing mode it is: `#` immediate, `(…,x)`,
 *  `(…),y`, `(…)` (jmp), `…,x` / `…,y`, none (implied, or the accumulator: also `a`), else an address; zero page or
 *  absolute by its value (a number, `<` or `>` of one, or a name `valueOf` knows), a Kick Assembler `.zp`/`.abs` or a
 *  64tass `@b`/`@w`; null where that is not known */
export function operandMode(word: string, rest: string, lang: 'kickass' | '64tass' = 'kickass', valueOf?: (name: string) => number | undefined): AddrMode | null {
  const ops = opcodesOf(word.replace(/\..*$/, ''), lang);
  if (!ops.length) return null;
  const has = (m: AddrMode) => ops.some(o => o.mode === m);
  if (has('rel')) return 'rel';
  // (the comment after it, a 64tass @b/@w, a Kick .zp/.abs on the mnemonic)
  let s = rest.replace(/\/\/.*$|\/\*.*$|;.*$/, '').trim();
  let size: 'zp' | 'abs' | null = null;
  const ext = /\.(\w+)$/.exec(word)?.[1].toLowerCase();
  if (ext) size = /^(z|zp|zpx|zpy|zx|zy)$/.test(ext) ? 'zp' : /^(a|abs|ax|ay|absx|absy)$/.test(ext) ? 'abs' : null;
  const at = /^@([bw])\s*/i.exec(s);
  if (at) { size = at[1].toLowerCase() === 'b' ? 'zp' : 'abs'; s = s.slice(at[0].length); }
  if (s === '' || /^a$/i.test(s)) return has('acc') ? 'acc' : has('imp') ? 'imp' : null;
  if (s.startsWith('#')) return has('imm') ? 'imm' : null;
  if (/^\(.*\)\s*,\s*y$/i.test(s)) return has('izy') ? 'izy' : null;
  if (/^\(.*,\s*x\s*\)$/i.test(s)) return has('izx') ? 'izx' : null;
  if (/^\(.*\)$/.test(s) && has('ind')) return 'ind';
  const ix = /^(.*?)\s*,\s*([xy])$/i.exec(s);
  const base = (ix ? ix[1] : s).trim(), reg = ix?.[2].toLowerCase() as 'x' | 'y' | undefined;
  const zpMode: AddrMode = reg === 'x' ? 'zpx' : reg === 'y' ? 'zpy' : 'zp', absMode: AddrMode = reg === 'x' ? 'abx' : reg === 'y' ? 'aby' : 'abs';
  if (!has(zpMode)) return has(absMode) ? absMode : null;
  if (!has(absMode)) return zpMode;
  if (!size) {
    const v = valueOfOperand(base, valueOf);
    if (v == null) return null;
    size = v >= 0 && v < 0x100 ? 'zp' : 'abs';
  }
  return size === 'zp' ? zpMode : absMode;
}

/** a plain operand's value: a number ($hex, %binary, decimal), `<`/`>` of anything (a byte), a name `valueOf` knows */
function valueOfOperand(s: string, valueOf?: (name: string) => number | undefined): number | null {
  if (/^[<>]/.test(s)) return 0;
  let m;
  if ((m = /^\$([0-9a-f]+)$/i.exec(s))) return parseInt(m[1], 16);
  if ((m = /^%([01]+)$/.exec(s))) return parseInt(m[1], 2);
  if ((m = /^(\d+)$/.exec(s))) return parseInt(m[1], 10);
  if ((m = /^[A-Za-z_][\w.]*$/.exec(s))) { const v = valueOf?.(s); return v ?? null; }
  return null;
}

/** The instruction described in a few lines (a tooltip): its name, opcode and mode, what it does, the formula, the
 *  flags it changes (each with how), those it reads, the bytes and cycles, notes. */
export function instructionText(i: InstructionInfo): string {
  const which = i.op != null ? ` ($${i.op.toString(16).padStart(2, '0')}, ${MODE_NAMES[i.mode!]})` : '';
  return [
    `${i.mn.toLowerCase()}${which} - ${i.name}${i.also.length ? `, also called ${i.also.join(', ').toLowerCase()}` : ''}`,
    `${i.does[0].toUpperCase()}${i.does.slice(1)}.`,
    ...(i.formula ? [i.formula] : []),
    `Flags: ${i.flags.length ? i.flags.map(f => (f.how ? `${f.flag} ${f.how}` : f.flag)).join('; ') : 'none change'}`,
    ...(i.reads.length ? [`Reads: ${i.reads.join(' ')}`] : []),
    ...(i.bytes != null && i.cycles ? [`${i.bytes} byte${i.bytes === 1 ? '' : 's'}, cycles ${cyclesWords(i.cycles, i.cyclesKnown)}`] : []),
    ...i.notes,
    ...(i.unstable ? [`Unstable: ${i.unstable}.`] : []),
  ].join('\n');
}

/** the 8 flags as a strip, `NV-BDIZC` with those the instruction changes and `·` for the rest (`N·····ZC`) */
export function flagStrip(i: Pick<InstructionInfo, 'flags'>): string {
  const on = new Set(i.flags.map(f => f.flag));
  return (['N', 'V', '-', 'B', 'D', 'I', 'Z', 'C'] as const).map(f => (f !== '-' && on.has(f) ? f : '·')).join('');
}


/** how an addressing mode is written, zero page and absolute alike (`$fb,x` and `$d000,x` both `x`): a mode read
 *  from the source that is written otherwise than the opcode the last check gave the line was edited since */
export function modeShape(m: AddrMode): string {
  return m === 'zp' || m === 'abs' ? 'plain' : m === 'zpx' || m === 'abx' ? 'x' : m === 'zpy' || m === 'aby' ? 'y' : m === 'acc' ? 'imp' : m;
}
