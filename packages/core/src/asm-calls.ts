/* =====================================================================
 * The KERNAL's calls in the Assembler (spec 10.7, the KERNAL tab): every routine of the KERNAL ROM a program calls —
 * the jump table at $ff81-$fff3 first, then those programs call where they are in the ROM (CLRSCR, $ea31 …) — and the
 * lines that call one, put where the caret is: `jsr CHROUT` (its name, defined in the project's kernal.asm) or
 * `jsr $ffd2`, and, asked for, the loads of what it is called with before it (lda #$00 for A, ldx #< / ldy #> for X/Y,
 * clc for the carry, each with what it is for) and what it gives back after it. What each routine does, takes and
 * gives is hwinfo's (the hover's).
 * ===================================================================== */
import type { ScriptLang } from './types';
import { hwRoutine, routineCall, type HwRoutine } from './c64/hwinfo';
import { langIs } from './code-lang';
import { h4 } from './util/hex';

/** the KERNAL's jump table: $ff81-$fff3, three bytes an entry */
const TABLE = Array.from({ length: (0xfff3 - 0xff81) / 3 + 1 }, (_, i) => 0xff81 + i * 3);
/** the routines programs call where they are in the ROM (not through the jump table) */
const IN_ROM = [0xe544, 0xe566, 0xea31, 0xea81, 0xfce2, 0xfebc];

/** The KERNAL's routines a program calls: the jump table first, then those in the ROM, each with what the hover says of
 *  it (an interrupt's entry, which the CPU goes to, is none). */
export function kernalCalls(): HwRoutine[] {
  return [...TABLE, ...IN_ROM].map(a => hwRoutine(a)).filter((r): r is HwRoutine => !!r && r.rom === 'KERNAL' && routineCall(r) != null);
}

/** whether a routine is one of the jump table's (the same address in every KERNAL) */
export const inJumpTable = (r: Pick<HwRoutine, 'addr'>): boolean => r.addr >= 0xff81 && r.addr <= 0xfff3;

/** a routine's text up to a ; (what comes after is more of it), at most `n` characters */
const clause = (s: string, n = 64): string => { const t = s.split(/;\s/)[0].replace(/\.$/, ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/**
 * The lines that call `r`, to put in a source: `jsr CHROUT` (`name`: by its name, else `jsr $ffd2`; `jmp` for a routine
 * that does not return) with what it does after it, and (`regs`) before it the loads of what it is called with, each
 * with what it is for, the routines to call first, and after it what it gives back. `indent` starts each line.
 */
export function asmCallLines(r: HwRoutine, lang: ScriptLang, o: { name: boolean; regs: boolean; indent?: string }): string[] {
  const cm = langIs(lang) === '64tass' ? ';' : '//', ind = o.indent ?? '        ';
  const op = (routineCall(r) ?? 'jsr').split(' ')[0], target = o.name ? r.name : `$${h4(r.addr)}`;
  const out: string[] = [];
  const line = (code: string, note?: string) => out.push(note ? `${`${ind}${code}`.padEnd(Math.max(ind.length + 20, ind.length + code.length + 2))}${cm} ${note}` : `${ind}${code}`);
  if (o.regs) {
    if (r.first) out.push(`${ind}${cm} first: ${r.first}`);
    for (const i of r.inputs) {
      const n = `${i.reg}: ${clause(i.desc)}`;
      switch (i.reg) {
        case 'A': line('lda #$00', n); break;
        case 'X': line('ldx #$00', n); break;
        case 'Y': line('ldy #$00', n); break;
        case 'C': line('clc', `${n} (sec sets it)`); break;
        case 'X/Y': line('ldx #<$0000', n); line('ldy #>$0000'); break;
        case 'A/Y': line('lda #<$0000', n); line('ldy #>$0000'); break;
        case 'X/A': line('ldx #<$0000', n); line('lda #>$0000'); break;
        case 'Y/A': line('ldy #<$0000', n); line('lda #>$0000'); break;
        default: out.push(`${ind}${cm} ${n}`);
      }
    }
  }
  line(`${op} ${target}`, o.name ? r.title : `${r.name}: ${r.title}`);
  if (o.regs && r.outputs.length) out.push(`${ind}${cm} back: ${r.outputs.map(x => `${x.reg} ${clause(x.desc, 48)}`).join('; ')}`);
  return out;
}

/** the first line of a file of the KERNAL's names (kernal.asm): what it is, and (Kick Assembler) that it is read once */
export function asmKernalHeader(lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass';
  return tass ? '; The KERNAL\'s routines a program calls, by their names (written by Mimir Studio as they are used)\n'
    : '// The KERNAL\'s routines a program calls, by their names (written by Mimir Studio as they are used)\n#importonce\n';
}
/** the line that names a routine: `.label CHROUT = $ffd2   // Write a character` (64tass `CHROUT = $ffd2   ; …`) */
export function asmKernalLabel(r: HwRoutine, lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass', def = tass ? `${r.name.padEnd(11)} = $${h4(r.addr)}` : `.label ${r.name.padEnd(11)} = $${h4(r.addr)}`;
  return `${def.padEnd(30)}${tass ? ';' : '//'} ${r.title}`;
}
