/* =====================================================================
 * What the programs have in common that show what Convert picture made (asm-converted.ts, asm-border.ts; spec 13.5w):
 * lines of code and of data, a source with the BASIC line that starts it, and raster interrupts that are on the same cycle
 * each time.
 * ===================================================================== */
import { checkAsm } from './asm-project';
import { toTass } from './asm-templates';
import type { ScriptLang } from './types';
import type { RasterPart, RasterStep } from './c64/raster-time';
import { LINE, MAT_SLIDE, MAT_TIMER } from './c64/sprite-mat';

export const h2 = (n: number) => `$${(n & 0xff).toString(16).padStart(2, '0')}`;
export const h4 = (n: number) => `$${(n & 0xffff).toString(16).padStart(4, '0')}`;
/** a line of code, with a comment in the comments' column */
export const L = (code: string, note = ''): string => (note ? `${`        ${code}`.padEnd(30)} // ${note}` : `        ${code}`);
/** so many cycles waited (none or two and more), as NOPs */
export const wait = (cycles: number, note = ''): string[] => {
  if (!cycles) return [];
  const odd = cycles & 1, nops = (cycles - 3 * odd) / 2;
  return [...(nops > 1 ? [L(`.fill ${nops}, $ea`, note || `${nops} NOPs`)] : nops ? [L('nop', note)] : []), ...(odd ? [L('bit $00', nops ? '' : note)] : [])];
};
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** bytes as `.byte` lines of 16, a comment after the first of each `per` */
export function bytes(data: Uint8Array, per: number, note: (n: number) => string): string[] {
  const out: string[] = [];
  for (let n = 0; n * per < data.length; n++) {
    out.push(`        // ${note(n)}`);
    for (let i = n * per; i < Math.min(data.length, (n + 1) * per); i += 16) out.push(`        .byte ${[...data.subarray(i, Math.min(i + 16, (n + 1) * per))].map(h2).join(', ')}`);
  }
  return out;
}

export interface ShowOptions {
  /** the border's colour; missing: the background's */
  border?: number;
  /** what the picture is called, for the comment at the top */
  name?: string;
}

/** a program's lines in Kick Assembler's syntax made a source of the language, with the BASIC line that starts it */
export function source(lines: readonly string[], about: readonly string[], lang: ScriptLang, show: string): string {
  const head = lang === '64tass'
    ? ['        * = $0801', '        ; the BASIC line 10 SYS 2062, which RUN starts the program with (as BasicUpstart2 in Kick Assembler)', '        .byte $0b, $08, $0a, $00, $9e', '        .text "2062"', '        .byte 0, 0, 0, 0', '', 'start', `        jsr ${show}`, '        rts', '']
    : ['BasicUpstart2(start)', '', 'start:', `        jsr ${show}`, '        rts', ''];
  const tass = (l: readonly string[]) => (lang === '64tass' ? l.flatMap(toTass) : l);
  return `${[...tass(about.map(l => `// ${l}`)), '', ...head, ...tass(lines)].join('\n')}\n`;
}
/** the .prg of a source, by Mimir's own assembler */
export function program(text: string): Uint8Array {
  const c = checkAsm({ 'main.asm': text }, 'main.asm', 'kickass');
  if (!c.ok || !c.asm.prg) throw new Error(`The program could not be assembled: ${c.problems.map(p => `line ${p.line}: ${p.msg}`).join('; ')}`);
  return c.asm.prg;
}

/** `x_show`, on until a key is pressed, and `x_key`, the key waited for */
export const showUntilKey = (x: string): string[] => [
  `${x}_show:`, L(`jsr ${x}_on`), L(`jsr ${x}_key`), L(`jmp ${x}_off`), '',
  '// a key waited for (one pressed before is forgotten)',
  `${x}_key:`, L('cli', '(the KERNAL\'s interrupt reads the keyboard)'), L('lda #$00'), L('sta $c6'),
  `${x}_key_wait:`, L('jsr $ffe4'), L(`beq ${x}_key_wait`), L('rts'), '',
];
/** the vector and the raster line of the next interrupt, acknowledged */
export const next = (handler: string, line: string, note = ''): string[] => [
  L(`lda #<${handler}`, note), L('sta $0314'), L(`lda #>${handler}`), L('sta $0315'), L(`lda #${line}`), L('sta $d012'), L('asl $d019'),
];

/* ---- raster interrupts ---- */

/** the line read just as it ends (X the next): early, Y is 1 and `n` cycles more are waited */
const half = (n: number): string[] => [L('txa'), L('sec'), L('sbc $d012', '1: the line has not ended'), L('tay'), ...Array.from({ length: n }, () => L('lda $02ff,y'))];
/** the cycles from there to the timer's start, for it to read MAT_TIMER less the cycle of the line */
const TIMER_WAIT = 42;
/** CIA 2's timer B started on the same cycle of a raster line, 63 cycles round (`x`: what the labels start with) */
export const timerStart = (x: string): string[] => [
  '// CIA 2\'s timer B round every 63 cycles, started on the same cycle of a raster line: in the lower border, where no', '// bad line takes cycles. The wait for a line ends up to seven cycles late: the line read again just as it ends says', '// which half of them, then which quarter, and then which: the earlier is waited to the later.', `${x}_timer:`,
  L('lda #62'), L('sta $dd06'), L('lda #0'), L('sta $dd07'), `${x}_timer_up:`, L('bit $d011'), L(`bmi ${x}_timer_up`), `${x}_timer_low:`, L('bit $d011', 'line $100'), L(`bpl ${x}_timer_low`),
  L('ldx #$1e'), `${x}_timer_line:`, L('cpx $d012', 'line $11e'), L(`bne ${x}_timer_line`),
  L('inx'), ...wait(47), ...half(4), L('inx'), ...wait(33), ...half(2), L('inx'), ...wait(42), ...half(1), ...wait(TIMER_WAIT), L('lda #$11'), L('sta $dd0f'), L('rts'), '',
];
/** An interrupt's steps as code (raster-time.ts), each as `one` writes it: a raster line's from the write that opens its
 *  side; those alike under each other in a loop. */
export function rasterCode<V>(part: RasterPart<V>, one: (s: RasterStep<V>) => string[]): string[] {
  const groups: { line: number; code: string[] }[] = [{ line: -1, code: [] }], code: string[] = [];
  for (const s of part.steps) {
    if (s.op === 'off' || s.op === 'dec' || s.op === 'side') groups.push({ line: Math.floor(s.at / LINE), code: [] });
    groups[groups.length - 1].code.push(...wait(s.wait), ...one(s));
  }
  for (let i = 0; i < groups.length;) {
    const g = groups[i], same = g.code.join('\n');
    let n = 1;
    while (g.line >= 0 && groups[i + n]?.code.join('\n') === same) n++;
    const no = g.line % 312;
    if (g.line >= 0) code.push(`        // line ${no}${n > 1 ? ` to ${no + n - 1}` : ''}`);
    code.push(...(n > 1 ? [`        .for (var line = ${no}; line < ${no + n}; line++) {`, ...g.code, '        }'] : g.code));
    i += n;
  }
  return code;
}
/** a step that has to do with the side border alone (X has 38 columns' value of $d016, Y the one of 40); null: another */
export function sideCode<V>(s: RasterStep<V>, d016: number): string[] | null {
  if (s.op === 'off') return [L('stx $d016')];
  if (s.op === 'dec') return [L('dec $d016')];
  if (s.op === 'on') return [L('sty $d016')];
  if (s.op === 'x38') return [L(`ldx #${h2(d016 & 0xf7)}`, '38 columns again')];
  if (s.op === 'load') return [L(`lda #${h2(d016)}`, '40 columns, for the line above a bad line')];
  // (STA with X takes five cycles always: the one more there has to be before the bad line stops the CPU)
  return s.op === 'slow' ? [L(`sta $d016 - ${h2(d016 & 0xf7)},x`)] : null;
}
/** how late an interrupt came taken out: the timer read, and what it says is missing waited */
export const latenessOut = (lead: number, base: number, slide = MAT_SLIDE): string[] => [
  ...wait(lead), L('lda $dd06', `${MAT_TIMER} less the cycle of the line, to 55`), L('sec'), L(`sbc #${base}`), L('tax'),
  ...Array.from({ length: slide }, (_, k) => L(`lda $${(0x2ff - k).toString(16).padStart(4, '0')},x`)),
];
