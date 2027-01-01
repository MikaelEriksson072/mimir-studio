/* What a new cartridge project begins with (spec 10.7, Cartridge): sources for the cartridge that was chosen, which build
 * and start as they are. The program writes its name and a line, and has a second part do the same: a routine in the
 * next bank, code in the cartridge's other half, or a file it loads to RAM, so that what the cartridge is for is there to
 * go on from. */
import type { ScriptLang } from '../types';
import { langIs, LANG_TITLE } from '../code-lang';
import { cartCall, cartImport } from './include';
import { cartProfile, type CartProfileKey } from './profiles';
import { cartStems, newCart, type CartProject } from './project';
import { cartSettle } from './work';

/** where the program runs: in the cartridge, where it lies, or in RAM, where the cartridge copies it to */
export type CartHome = 'rom' | 'ram';
export const CART_HOMES: readonly { key: CartHome; title: string; text: string }[] = [
  { key: 'rom', title: 'In the cartridge', text: 'The program runs where it lies, at $8000, and all of the RAM is its own to use.' },
  { key: 'ram', title: 'In RAM', text: 'An ordinary program, which the cartridge copies to RAM and starts. It can load the rest from the cartridge.' },
];
export const CART_FILES = { main: 'main.asm', part: 'part2.asm', include: 'cart.asm' } as const;

export interface CartFoundation { main: string; files: { path: string; text: string }[]; cart: CartProject }

/** the text a C64 shows of a name: capitals, without what would end the string */
const shown = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/["\\]/g, '\'').replace(/[^\x20-\x5d]/g, '?').slice(0, 36);

export function cartFoundation(o: { name: string; lang: ScriptLang; profile: CartProfileKey; home: CartHome }): CartFoundation {
  const tass = langIs(o.lang) === '64tass', c = tass ? ';' : '//', profile = cartProfile(o.profile), ram = o.home === 'ram';
  const banked = profile.banking != null, half = o.profile === 'standard16' && !ram, part = ram || banked;
  const cart = newCart(o.name, CART_FILES.include, o.profile, ram ? 'wrapped' : 'payload');
  if (ram) cart.resources.push({ name: 'part2', path: CART_FILES.part, whole: false, packed: true, at: null, bank: null });
  else if (banked) cart.placements.push({ name: 'part2', path: CART_FILES.part, role: 'code', form: 'payload', window: 'auto', bank: 1, offset: null, align: 1 });
  const stem = ram ? cartStems(cart).resources[0] : cartStems(cart).placements[1];

  const at = (l: string) => (tass ? l : `${l}:`);
  const op = (l: string, say = '') => `        ${say ? `${l.padEnd(31)} ${c} ${say}` : l}`;
  const call = (n: string, a: string[], say = '') => op(cartCall(n, a, o.lang), say);
  const notes = (...t: string[]) => t.map(x => `${c} ${x}`.trimEnd());
  /** writes the text at a label with the KERNAL's CHROUT */
  const write = (label: string, from: string) => [op('ldx #0'), at(label), op(`lda ${from},x`), op(`beq ${label}_done`), op('jsr $ffd2', 'CHROUT, the KERNAL\'s'), op('inx'), op(`bne ${label}`), at(`${label}_done`)];
  // (64tass writes the small letters of a text as the C64's capitals, and the capitals as graphics)
  const say = (line: string) => `.text "${tass ? line.toLowerCase() : line}"`;
  const text = (label: string, line: string) => [at(label), op(say(line), ...(tass ? ['small letters: the C64\'s capitals'] : [])), op('.byte 13, 0')];
  const title = o.name.replace(/[^\x20-\x7e]/g, '?'), kind = `${/^[AEIOU]/.test(profile.title) ? 'an' : 'a'} ${profile.title} cartridge`;
  const encoding = tass ? [] : ['.encoding "petscii_upper"'];
  const built = `built with ${LANG_TITLE[langIs(o.lang)]}`;
  const window = profile.bankSize === 0x4000 ? '$8000-$bfff' : '$8000-$9fff';
  const more = [
    'What is in the cartridge, and where, is in the tab Cartridge. The names and the macros are in',
    `${CART_FILES.include}, which Mimir writes.`,
  ];

  const head = ram ? notes(
    `${title}: a program that starts from ${kind}, ${built}.`, '',
    'The cartridge copies it to RAM when the C64 is turned on, and starts it. So it is an ordinary program',
    `from $0801 on. ${CART_FILES.part} is packed in the cartridge until the program loads it.`, '', ...more,
  ) : notes(
    `${title}: ${kind}, ${built}.`, '',
    'The C64 finds the cartridge when it is turned on, and starts it at the label start. The program runs',
    ...(banked ? [`where it lies: in bank 0, which is seen at ${window}. ${CART_FILES.part} is in bank 1, which is seen there`, 'instead while a routine in it is called. Variables go in RAM, for a cartridge cannot be written.']
      : [`where it lies, at ${window}. Variables go in RAM, for a cartridge cannot be written.`]), '', ...more,
  );
  const begin = ram
    ? tass ? [op('* = $0801'), op('.byte $0b, $08, $ea, $07, $9e', 'the BASIC line 2026 SYS 2061'), op('.text "2061"'), op('.byte 0, 0, 0'), '', at('start')] : ['BasicUpstart2(start)', '', at('start')]
    : [tass ? op('* = $8000') : '* = $8000', call('CartHeader', ['start'], 'by this the C64 knows the cartridge'), '', at('start'), call('CartStart', [], 'the C64 set up, as without a cartridge')];
  const main = [
    ...head, '', cartImport(CART_FILES.include, o.lang), ...encoding, '', ...begin,
    op('lda #0', 'black'), op('sta $d020'), op('sta $d021'),
    ...write('write', 'text'),
    ...(ram ? [call('CartLoad', [`${stem}_ID`], `${CART_FILES.part} brought to RAM, and called`), op(`jsr ${stem}_show`)]
      : part ? [call('CartCall', [`${stem}_BANK`, `${stem}_show`], 'a routine in bank 1')]
        : half ? [op('jsr more', 'in the other half of the cartridge')] : []),
    '', `${c} the main loop: the line with the name in a new colour, as the clock counts`,
    at('loop'), op('lda $a2', 'the KERNAL counts it up 60 times a second'), at('same'), op('cmp $a2'), op('beq same'),
    op('lsr'), op('lsr'), op('and #7'), op('tax'), op('lda colours,x'), op('ldx #39'), at('paint'), op('sta $d800 + 2 * 40,x'), op('dex'), op('bpl paint'), op('jmp loop'), '',
    at('colours'), op('.byte 11, 12, 15, 1, 1, 15, 12, 11'),
    at('text'), op('.byte $93, $05, $11, $11', 'the screen cleared, white, two lines down'), op(say(`  ${shown(o.name)}`), ...(tass ? ['small letters: the C64\'s capitals'] : [])), op('.byte 13, 13'),
    op(say(`  ${ram ? 'IN RAM: THE PROGRAM STARTS HERE' : banked ? 'BANK 0: THE CARTRIDGE STARTS HERE' : '$8000: THE CARTRIDGE STARTS HERE'}`)), op('.byte 13, 0'),
    ...(half ? ['', `${c} the other half: as near as the first one, for BASIC is not there`, tass ? op('* = $a000') : '* = $a000', at('more'), ...write('add', 'line'), op('rts'), '', ...text('line', '  $A000: AND THIS LINE IS FROM HERE')] : []),
    '',
  ];
  const second = [
    ...notes(...(ram ? [`Assembled by itself, to where ${CART_FILES.main} has it loaded in RAM. It can use the same names and macros.`]
      : [`Bank 1, assembled by itself. ${CART_FILES.main} calls it with CartCall, and it can use the same names and macros:`, 'this bank is there instead of bank 0 until the routine returns.'])),
    cartImport(CART_FILES.include, o.lang), ...encoding, '',
    tass ? op(`* = ${ram ? '$4000' : '$8000'}`) : `* = ${ram ? '$4000' : '$8000'}`,
    at('show'), ...write('write', 'text'), op('rts'), '', ...text('text', `  ${ram ? 'LOADED' : 'BANK 1'}: AND THIS LINE IS FROM HERE`), '',
  ];
  const files = [{ path: CART_FILES.main as string, text: main.join('\n') }, ...(part ? [{ path: CART_FILES.part as string, text: second.join('\n') }] : [])];
  const include = cartSettle(cart, { vfs: Object.fromEntries(files.map(f => [f.path, f.text])), main: CART_FILES.main, lang: o.lang }).include;
  return { main: CART_FILES.main, files: [...files, { path: CART_FILES.include, text: include }], cart };
}

