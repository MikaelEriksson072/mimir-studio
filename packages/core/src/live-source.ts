/* The debugger's live code as text (spec 13.2c, Spara markerad levande kod): the lines selected in the live code, written
 * as source an assembler builds back to the same bytes at the same place (liveSource), or as the debugger shows them,
 * with their addresses and bytes (liveListing). The lines are liveLines' (reasm-debug.ts): the machine's memory read as
 * code, so what is written is what the machine had when it was asked for. */
import type { Addr, ScriptLang } from './types';
import type { LiveLine } from './reasm-debug';
import { OPC } from './cpu/opcodes';
import { asmOfLang, lineComment } from './code-lang';
import { asmMnemonic, forcedMnemonic, labelFor, writesOpcode } from './render/dialect';
import { validLabel } from './render/kick';
import { usedName } from './c64/symbols';
import { h2, h4 } from './util/hex';

export interface LiveSourceOptions {
  /** the assembler the source is written for (Kick Assembler when none is said) */
  lang?: ScriptLang;
  /** the names shown in the live code, by address: the program's labels and the C64's own */
  names?: ReadonlyMap<Addr, string>;
  /** the line that says where the code is (`* = $6b22`); without it the code is a piece to put somewhere, and a branch
   *  or a jump out of it still names the address it went to */
  origin?: boolean;
  /** a comment line at the top: what the lines are and where they are from */
  head?: string;
}

const IND = '        ';

/** the bytes the lines have, from the first line's address to the end of the last */
export const liveBytes = (lines: readonly LiveLine[]): number => lines.reduce((n, l) => n + l.n, 0);

/** `$6b22-$6b52`: the addresses the lines have, the last byte included */
export function liveRangeText(lines: readonly LiveLine[]): string {
  if (!lines.length) return '';
  const a = lines[0].a, l = lines[lines.length - 1], e = l.a + l.n - 1;
  return e > a ? `$${h4(a)}-$${h4(e)}` : `$${h4(a)}`;
}

/**
 * The lines as source for `lang`: an instruction a line, the bytes that are none as `.byte`. A place in the lines that
 * an instruction of theirs goes to or uses has a label (the name it has, else `l6b4d`), and so has a line with a name;
 * a name for an address outside them is defined above the code (`.label VIC_BORDER_COLOR = $d020`), so that the source
 * builds as it is. What an assembler would not give back as the same bytes is written as bytes with the instruction as
 * a comment: an undocumented opcode it has no mnemonic for, a branch around the end of memory. An absolute operand in
 * the zero page is kept absolute (`lda.abs`, `lda @w`). With `origin` the code is at its address and builds to the
 * bytes the machine had; a gap in the lines (they are not one after the other) starts at its address too.
 */
export function liveSource(lines: readonly LiveLine[], o: LiveSourceOptions = {}): string[] {
  if (!lines.length) return [];
  const lang = o.lang, asm = asmOfLang(lang), cm = lineComment(lang), names = o.names;
  const starts = new Set(lines.map(l => l.a));
  // a name is used once, for one address, and only when the assembler takes it as a label
  const taken = new Map<string, Addr>();
  const nameAt = (a: Addr): string | null => {
    const n = names?.get(a);
    if (!n || !labelFor(asm, n, validLabel)) return null;
    const at = taken.get(n);
    if (at != null && at !== a) return null;
    taken.set(n, a);
    return n;
  };
  const labels = new Map<Addr, string>(), outside = new Map<Addr, string>();
  /** the label of a line of these */
  const label = (a: Addr): string => {
    let n = labels.get(a);
    if (!n) {
      n = nameAt(a) ?? `l${h4(a)}`;
      // (a made name another address has as its own: told apart)
      for (let k = 2; taken.has(n) && taken.get(n) !== a; k++) n = `l${h4(a)}_${k}`;
      taken.set(n, a); labels.set(a, n);
    }
    return n;
  };
  /** an address an instruction uses: a line's label, a name defined above the code, else the number. `wide`: a
   *  16-bit operand (a zero page one is not a line's label: the assembler would not know its size in time) */
  const operand = (t: Addr, wide: boolean, goes = false): string => {
    if (wide && starts.has(t)) return label(t);
    if (!starts.has(t)) { const n = nameAt(t); if (n) { outside.set(t, n); return n; } }
    // (a byte after the first of what has several, as the debugger shows it: `IRQ_VECTOR+1`, by the first one's name)
    const more = starts.has(t) || goes ? null : /\+([1-9])$/.exec(usedName(names, t) ?? '');
    if (more) {
      const at = t - +more[1], n = starts.has(at) || names?.get(at) !== usedName(names, t)!.slice(0, more.index) ? null : nameAt(at);
      if (n) { outside.set(at, n); return `${n}+${more[1]}`; }
    }
    return `$${wide ? h4(t) : h2(t)}`;
  };
  const byteText = (bytes: readonly number[]) => `.byte ${bytes.map(b => `$${h2(b)}`).join(', ')}`;
  // the lines with a name are labels too (read first, so an instruction before them uses the name)
  for (const l of lines) if (names?.has(l.a) && nameAt(l.a)) label(l.a);
  const body: { a: Addr; n: number; text: string }[] = [];
  for (const l of lines) {
    const op = OPC[l.bytes[0] ?? 0];
    if (l.data || l.bytes.length < op.len) { body.push({ a: l.a, n: l.n, text: byteText(l.bytes) }); continue; }
    const lo = l.bytes[1] ?? 0, w = lo | ((l.bytes[2] ?? 0) << 8);
    const raw = l.a + 2 + ((lo ^ 0x80) - 0x80);
    // (64tass has the undocumented opcodes only with .cpu "6502i", which a piece of code cannot ask for: as bytes there)
    if (!writesOpcode(op, asm) || (op.ill && asm === '64tass') || (op.mode === 'rel' && (raw < 0 || raw > 0xffff))) {
      body.push({ a: l.a, n: l.n, text: `${byteText(l.bytes)}  ${cm} ${l.text}` });
      continue;
    }
    let mn = asmMnemonic(op.mn, asm), arg = '';
    const goes = op.flow === 'jsr' || op.flow === 'jmp', abs = (t: Addr): string => {
      // (an absolute operand in the zero page: kept absolute, as the bytes have it)
      if (t < 0x100 && op.mode !== 'ind') { const f = forcedMnemonic(op.mn, '.abs', asm); mn = f.mn; return f.pre + (starts.has(t) ? `$${h4(t)}` : operand(t, true, goes)); }
      return operand(t, true, goes);
    };
    switch (op.mode) {
      case 'imm': arg = `#$${h2(lo)}`; break;
      case 'zp': arg = operand(lo, false); break; case 'zpx': arg = `${operand(lo, false)},x`; break; case 'zpy': arg = `${operand(lo, false)},y`; break;
      case 'izx': arg = `(${operand(lo, false)},x)`; break; case 'izy': arg = `(${operand(lo, false)}),y`; break;
      case 'abs': arg = abs(w); break; case 'abx': arg = `${abs(w)},x`; break; case 'aby': arg = `${abs(w)},y`; break;
      case 'ind': arg = `(${operand(w, true)})`; break;
      case 'rel': arg = operand(raw, true, true); break;
      default: break;
    }
    body.push({ a: l.a, n: l.n, text: arg ? `${mn} ${arg}` : mn });
  }
  const out: string[] = [];
  if (o.head) out.push(`${cm} ${o.head}`);
  // (the names of addresses outside the lines, by address: defined before the code uses them, so the zero page ones
  // are known as such)
  const defs = [...outside].sort((x, y) => x[0] - y[0]);
  for (const [a, n] of defs) out.push(`${asm === '64tass' ? '' : '.label '}${n} = $${a < 0x100 ? h2(a) : h4(a)}`);
  if (defs.length) out.push('');
  let next = -1;
  for (const b of body) {
    if (b.a !== next && (o.origin || next >= 0)) out.push(`${IND}* = $${h4(b.a)}`);
    next = b.a + b.n;
    const lb = labels.get(b.a);
    if (lb && lb.length + 1 < IND.length) out.push(`${`${lb}:`.padEnd(IND.length)}${b.text}`);
    else { if (lb) out.push(`${lb}:`); out.push(IND + b.text); }
  }
  return out;
}

/**
 * The lines as the debugger shows them: the address, the bytes (all of them) and the instruction, in columns; a line
 * with a name has the name on a line of its own before it. `head`: a line at the top (what the lines are).
 */
export function liveListing(lines: readonly LiveLine[], o: { names?: ReadonlyMap<Addr, string>; head?: string } = {}): string[] {
  const hex = (l: LiveLine) => l.bytes.map(b => h2(b)).join(' ');
  const wide = Math.max(8, ...lines.map(l => hex(l).length));
  const out: string[] = o.head ? [o.head, ''] : [];
  for (const l of lines) {
    const n = o.names?.get(l.a);
    if (n) out.push(`${' '.repeat(4 + 2 + wide + 2)}${n}:`);
    out.push(`${h4(l.a)}  ${hex(l).padEnd(wide)}  ${l.text}`);
  }
  return out;
}
