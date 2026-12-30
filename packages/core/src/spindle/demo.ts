/* An example to begin with (spec 10.7, Spindle): a program of two parts that load each other, with an interrupt that goes
 * on meanwhile, written with the macros of include.ts. */
import type { ScriptLang } from '../types';
import { langIs } from '../code-lang';
import { spindleCall, spindleImport } from './include';
import { newSpindle, type SpindleProject } from './project';

export const SPINDLE_DEMO = { main: 'spindle-demo.asm', part: 'spindle-part.asm' } as const;

/** the example's sources, and its loads; `include`: the file with the macros */
export function spindleDemo(name: string, include: string, lang: ScriptLang): { files: { path: string; text: string }[]; spindle: SpindleProject } {
  const tass = langIs(lang) === '64tass', c = tass ? ';' : '//';
  const call = (n: string, ...a: string[]) => `        ${spindleCall(n, a, lang)}`;
  const at = (l: string) => (tass ? l : `${l}:`);
  const op = (l: string, say = '') => `        ${say ? `${l.padEnd(28)}${c} ${say}` : l}`;
  const text = (l: string, s: string) => [at(l), op(`.text "${s}"`), op('.byte 0')];
  const show = (l: string, to: string, from: string, loop: string, done: string) => [
    op('ldx #0', l), at(loop), op(`lda ${from},x`), op(`beq ${done}`), op(`sta ${to},x`), op('inx'), op(`bne ${loop}`), at(done)];
  const main = [
    `${c} Spindle, an example: this program is the first load. It shows a line of text and starts an`,
    `${c} interrupt, and loads the second part (${SPINDLE_DEMO.part}) while the interrupt goes on.`,
    `${c} What is loaded, and in what order, is in the tab Spindle. The macros are in ${include}.`,
    spindleImport(include, lang), ...(tass ? ['        .enc "screen"'] : []), '',
    '* = $0810', at('start'), op('lda #0'), op('sta $d020'), op('sta $d021'),
    call('SpindleBank', '0').padEnd(36) + `${c} the VIC shows $0000-$3fff`,
    op('ldx #0', 'the screen cleared, light blue'), at('clear'), op('lda #$20'), op('sta $0400,x'), op('sta $0500,x'), op('sta $0600,x'), op('sta $06e8,x'),
    op('lda #14'), op('sta $d800,x'), op('sta $d900,x'), op('sta $da00,x'), op('sta $dae8,x'), op('inx'), op('bne clear'),
    ...show('the text', '$0400 + 10 * 40 + 4', 'message', 'write', 'written'),
    call('SpindleSetIrq', '250', 'irq').padEnd(36) + `${c} fifty times a second from here on`,
    call('SpindleWaitSpace'),
    call('SpindleLoad').padEnd(36) + `${c} the second load comes, the interrupt goes on`,
    op('jmp AT_PART_2', 'and is started where it was put'), '',
    `${c} the bar that shows that the interrupt goes on: its place is kept at $10, not in the program`,
    at('irq'), call('SpindleIrqBegin'), op('inc $10'), op('lda $10'), op('lsr'), op('lsr'), op('and #$1f'), op('tax'), op('lda $0400 + 20 * 40 + 4,x'), op('eor #$80'), op('sta $0400 + 20 * 40 + 4,x'), call('SpindleIrqEnd'), '',
    ...text('message', 'part one: space loads part two'), '',
  ];
  const part = [
    `${c} The second load: assembled by itself, to $3000. It uses the same macros.`,
    spindleImport(include, lang), ...(tass ? ['        .enc "screen"'] : []), '',
    '* = $3000', at('start'), ...show('its text over the first part\'s', '$0400 + 10 * 40 + 4', 'message', 'write', 'written'),
    call('SpindleWaitSpace'),
    op('sei', 'the first load has the interrupt\'s routine in it: off meanwhile'),
    call('SpindleLoadPart', 'LOAD_PROGRAM').padEnd(36) + `${c} back to the first load, by its name`,
    op('jmp $0810', 'which starts there'), '',
    ...text('message', 'part two: space goes back      '), '',
  ];
  const spindle = newSpindle(name, include);
  spindle.sides[0].loads.push({ name: 'Part 2', files: [{ path: SPINDLE_DEMO.part }] });
  return { files: [{ path: SPINDLE_DEMO.main, text: main.join('\n') }, { path: SPINDLE_DEMO.part, text: part.join('\n') }], spindle };
}
