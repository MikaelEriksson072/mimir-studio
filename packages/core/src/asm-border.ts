/* =====================================================================
 * The program that shows a C64 picture with sprites in its borders (Convert picture, spec 13.5w), a hires or a
 * multicolour one: a source for Kick Assembler or 64tass with its data in it, and the .prg Mimir's own assembler makes
 * of it. border-plan.ts says when each register is written; here that is made code. A mat of sprites over the whole screen
 * and its borders is shown by the same code, with no picture under it.
 *
 *   $0801 the program; $4000 the screen, and at $4400 the same one again (their last bytes are the sprites' pointers);
 *   $4800 the sprites; $5c00 the colours, copied to colour RAM; $6000 the bitmap (all in the VIC's bank 1); $7fff the
 *   byte the VIC draws where the border is open: 0 (a mat: the two screens for the pointers alone, and the sprites)
 *
 * With the side border open the code goes along with the beam from the first line to the last, as a write has to come on
 * the same cycle of every line: a line whose code is the one above's is written once, in a loop the assembler unrolls.
 * ===================================================================== */
import { irqOn } from './asm-templates';
import { bytes, h2, h4, L, latenessOut, next, plural, program, showUntilKey, source, timerStart, wait, type ShowOptions } from './asm-show';
import type { ScriptLang } from './types';
import { BORDER_AT, borderPlan, wholePlan, zoneVic, type BorderPart, type BorderPlan, type BorderPoke, type BorderStep, type BorderValue } from './c64/border-plan';
import { borderBack, type BorderPicture } from './c64/picture-border';
import type { ConvPicture } from './c64/picture-convert';
import type { SpriteMat } from './c64/picture-sprites';

/** What is shown: a picture and the sprites in its borders, or sprites alone. `x`: what the labels start with */
interface Shown { x: 'pic' | 'mat'; plan: BorderPlan; sprites: readonly Uint8Array[]; mc: Uint8Array; back: number; border: number; picture: ConvPicture | null }

/** the number a value of the plan is, for this picture */
function numberOf(p: Shown, v: BorderValue): number {
  if (v.kind === 'number') return v.v;
  if (v.kind === 'own') return p.sprites[v.zone][v.sprite * 64 + 63] & 15;
  if (v.kind === 'pointer') return (((BORDER_AT.sprites & 0x3fff) >> 6) + p.sprites.slice(0, v.zone).reduce((n, s) => n + s.length / 64, 0) + v.sprite) & 255;
  return p.mc[2 * v.band + (v.kind === 'mc1' ? 0 : 1)] & 15;
}

function about(p: BorderPicture, o: ShowOptions): string[] {
  const { side, ends } = p.shape, n = p.sprites.reduce((a, s) => a + s.length / 64, 0), where = [side ? 'the side borders' : '', ends ? 'the upper and the lower border' : ''].filter(Boolean).join(' and ');
  return [
    `${o.name ? `${o.name}: ` : ''}a ${p.picture.mode === 'hires' ? 'hires' : 'multicolour'} picture with sprites in ${where}, made by Mimir Studio's`,
    `Convert picture: ${plural(n, 'sprite')}, the C64's eight used again further down. A raster interrupt through the KERNAL's vector ($0314)`,
    `opens the border${side ? 's' : ''} and gives the sprites their next pictures, places and colours. The timing is a PAL C64's (63 cycles a line).`,
    ...(side ? [`${ends ? 'It takes nearly all of a frame' : 'It takes two thirds of a frame'}: the side border is opened on every line, on one cycle of it.`] : []),
    'Call pic_show; or pic_on to show it while your code goes on, and pic_off for the text screen again.',
    'Your program has to end below $4000, where the picture\'s screen is.',
  ];
}

function wholeAbout(m: SpriteMat, o: ShowOptions): string[] {
  return [
    `${o.name ? `${o.name}: ` : ''}${plural(m.sprites.length / 64, 'sprite')} made by Mimir Studio's Convert picture, over the whole screen and its borders:`,
    `${plural(m.cols, 'column')}, ${plural(m.rows, 'row')}, ${m.hires ? 'hires' : 'multicolour'}, ${m.tall ? 'X- and Y-expanded' : 'X-expanded'}. The C64's eight are used again for each row. A raster`,
    'interrupt through the KERNAL\'s vector ($0314) opens the borders and gives the sprites their next pictures, places and',
    'colours. The timing is a PAL C64\'s (63 cycles a line).',
    'It takes nearly all of a frame: the side border is opened on every line, on one cycle of it.',
    'Call mat_show; or mat_on to show it while your code goes on, and mat_off for the text screen again.',
    'Your program has to end below $4000, where the sprites\' pointers are.',
  ];
}

function lines(p: Shown): string[] {
  const { x: X, plan, picture } = p, { zones } = plan, wide = picture?.mode === 'mc', d016 = wide ? 0xd8 : 0xc8, { back } = p, NAME = X.toUpperCase(), out: string[] = [], add = (...l: string[]) => { out.push(...l); };
  const store = (k: BorderPoke) => L(`sta ${h4(k.reg)}`, k.note);
  /** pokes one after another, a value that is in A already not loaded again */
  const pokes = (list: readonly BorderPoke[]): string[] => { let a = -1; return list.flatMap((k) => { const v = numberOf(p, k.value), had = v === a; a = v; return had ? [store(k)] : [L(`lda #${h2(v)}`), store(k)]; }); };
  const all = zones.flatMap(z => Array.from({ length: z.hires + z.multi }, (_, l) => z.xs.map((x, c) => ({ vic: zoneVic(z, l, c), x: (x - 8 + 504) % 504, mc: l >= z.hires, wide: z.wide, tall: z.tall }))).flat()).sort((a, b) => a.vic - b.vic);
  const mask = (of: (s: (typeof all)[number]) => boolean) => h2(all.reduce((m, s) => m | (of(s) ? 1 << s.vic : 0), 0));
  /** what the shared colours' registers have: in a mat a write under the sprites is only seen when it changes nothing if it is
   *  not there (a C64C shows a grey dot for each), so it goes to a byte of its own */
  const shared = new Map(plan.start.map(k => [k.reg, numberOf(p, k.value)]));
  const pokeOf = (k: BorderPoke, st: 'sta' | 'stx'): string => {
    if (X !== 'mat' || (k.value.kind !== 'mc1' && k.value.kind !== 'mc2')) return L(`${st} ${h4(k.reg)}`, k.note);
    const v = numberOf(p, k.value), was = shared.get(k.reg);
    shared.set(k.reg, v);
    return was === v ? L(`${st} mat_same`, `${h4(k.reg)} has it already`) : L(`${st} ${h4(k.reg)}`, k.note);
  };
  const handler = (i: number) => `${X}_part${i + 1}`, tall = all.filter(s => s.tall).length;

  add(
    `.const ${NAME}_BACK = ${h2(back)}`.padEnd(30) + ` // the colour behind the sprites${picture ? ', and the picture\'s background' : ''}`,
    `.const ${NAME}_BORDER = ${h2(p.border)}`.padEnd(30) + ' // the border\'s colour, where it is not open',
    '',
    ...showUntilKey(X),
    `// the ${picture ? 'picture' : 'mat'} on, and the interrupts that show it`, `${X}_on:`, L('sei'),
    L('lda $d020', 'the colours as they were, for the text screen'), L(`sta ${X}_old`), L('lda $d021'), L(`sta ${X}_old + 1`),
    L('lda #$00', 'no sprites while the timer is started'), L('sta $d015'), L('sta $7fff', 'drawn where the border is open: nothing'),
    L(`jsr ${X}_timer`), L('lda #$0b', picture ? 'the screen off while it is filled' : 'the screen off'), L('sta $d011'),
    ...(!picture ? [] : [L('ldx #$00', `the screen again at $4400${wide ? ', and colour RAM' : ''}`), 'pic_copy:',
    ...[0, 250, 500, 750].flatMap(k => [L(`lda pic_screen${k ? ` + ${k}` : ''},x`), L(`sta ${h4(BORDER_AT.screens[1] + k)},x`), ...(wide ? [L(`lda pic_colours${k ? ` + ${k}` : ''},x`), L(`sta ${h4(0xd800 + k)},x`)] : [])]),
    L('inx'), L('cpx #250'), L('bne pic_copy')]),
    L(`lda #${NAME}_BORDER`), L('sta $d020'), L(`lda #${NAME}_BACK`), L('sta $d021'),
    ...all.flatMap((s, i) => (i && s.x === all[i - 1].x ? [L(`sta ${h4(0xd000 + 2 * s.vic)}`)] : [L(`lda #${h2(s.x)}`, i ? '' : 'the sprites\' places across'), L(`sta ${h4(0xd000 + 2 * s.vic)}`)])),
    L(`lda #${mask(s => s.x > 255)}`, 'the X positions past 255'), L('sta $d010'), L(`lda #${mask(s => s.mc)}`, 'the multicolour ones'), L('sta $d01c'),
    L(`lda #${mask(s => s.wide)}`, 'those twice as wide'), L('sta $d01d'),
    ...(tall ? [L(`lda #${mask(s => s.tall)}`, 'and those twice as high'), L('sta $d017')] : []), L('lda #$00', tall ? 'all in front of the picture' : 'none twice as high, all in front of the picture'), ...(tall ? [] : [L('sta $d017')]), L('sta $d01b'),
    '// what every frame starts with: the first rows', ...pokes(plan.start),
    L('lda $dd00', 'the VIC\'s bank 1: $4000-$7fff'), L('and #$fc'), L('ora #$02'), L('sta $dd00'),
    L(`lda #${h2(d016)}`, picture ? `${wide ? 'multicolour' : 'hires'}, 40 columns` : '40 columns'), L('sta $d016'), ...(picture ? [L('lda #$3b', 'the bitmap mode, 25 rows, Y scroll 3'), L('sta $d011')] : []),
    L(`lda #${mask(() => true)}`, 'the sprites on'), L('sta $d015'),
    ...irqOn(handler(0), h2(plan.parts[0].line), '$00'), L('rts'), '',

    '// the text screen again, cleared, in the colours it had', `${X}_off:`, L('sei'), L('lda #$00'), L('sta $d015', 'the sprites off'), L('sta $d01a', 'the raster IRQ off'), L('asl $d019'),
    L('lda #$08', 'the timer stopped'), L('sta $dd0f'), L('lda #<$ea31'), L('sta $0314', 'the KERNAL\'s own interrupt again'), L('lda #>$ea31'), L('sta $0315'), L('lda #$81'), L('sta $dc0d', 'from CIA 1\'s timer'),
    L('lda $dd00', 'the VIC\'s bank 0'), L('ora #$03'), L('sta $dd00'), L('lda #$15', 'the screen at $0400'), L('sta $d018'), L('lda #$c8'), L('sta $d016'), L('lda #$1b'), L('sta $d011'),
    L(`lda ${X}_old`), L('sta $d020'), L(`lda ${X}_old + 1`), L('sta $d021'), L('cli'), L('lda #$93', 'cleared'), L('jmp $ffd2'), '',
  );
  plan.parts.forEach((part, i) => {
    const sides = part.steps.some(s => s.op === 'off' || s.op === 'dec'), last = i === plan.parts.length - 1, to = (i + 1) % plan.parts.length;
    // (the KERNAL's scan takes up to some 40 lines when a key is down)
    const tight = 312 + plan.parts[to].line - part.end / 63 < 60;
    add(
      `// from raster line ${part.line}: ${sides ? 'the borders opened, line by line, and the sprites\' next rows' : i ? 'the lower border opened, the rows in it, and the first rows of the next frame' : 'the second row above the picture'}. First how late the`, '// interrupt came is taken out, so that all after it is on the same cycle each time: each LDA takes a cycle more when', '// X reaches the next page.',
      `${handler(i)}:`, ...latenessOut(part.lead, part.base),
      ...(sides ? [L(`ldx #${h2(d016 & 0xf7)}`, '38 columns: past where they end, the side border stays open'), L(`ldy #${h2(d016)}`, '40 columns')] : wait(4)),
      ...stepLines(part), ...next(handler(to), h2(plan.parts[to].line), `then from line ${plan.parts[to].line}`),
      // (the keyboard once a frame, where there is the most time for it)
      ...(tight && last ? [
        '// The keyboard. With a key down the KERNAL\'s scan takes longer than there is, so the next interrupt can come in it:', '// that one leaves the keyboard alone, and the scan goes on after it.',
        L('jsr $ffea', 'the KERNAL\'s clock'), L(`lda ${X}_scan`), L(`bne ${X}_over`), L(`inc ${X}_scan`), L('cli'), L('jsr $ff9f', 'the keyboard scan'), L(`dec ${X}_scan`), `${X}_over:`, L('jmp $ea81', 'the KERNAL\'s end of an interrupt'), `${X}_scan:`, L('.byte 0', '1: a scan goes on'), '',
      ] : [plan.parts.length > 1 && last ? L('jmp $ea81', 'the KERNAL\'s end of an interrupt') : L('jmp $ea31', 'the KERNAL\'s keyboard scan and clock, once a frame'), '']),
    );
  });
  add(...timerStart(X), `${X}_old:`, L('.byte 0, 0'), ...(X === 'mat' ? ['mat_same:', L('.byte 0')] : []));

  const cells = (d: Uint8Array) => bytes(d, 40, r => `row ${r + 1}`);
  if (picture) add('', `* = ${h4(BORDER_AT.screens[0])} "the screen"`, 'pic_screen:', '// @block screen', ...cells(picture.screens[0]), '// @end');
  add('', `* = ${h4(BORDER_AT.sprites)} "the sprites"`, `${X}_sprites:`);
  zones.forEach((z, zi) => {
    for (const [from, to] of [[0, z.hires], [z.hires, z.hires + z.multi]] as const) if (to > from) {
      const each = z.rows * z.cols, a = from * each;
      add(`// @block sprite ${from < z.hires ? 'hires' : 'multicolor'}`, ...bytes(p.sprites[zi].subarray(a * 64, to * each * 64), 64, k => z.what === 'mat' ? `row ${Math.floor(k / z.cols) + 1}, from line ${z.lines[Math.floor(k / z.cols)]}, column ${(k % z.cols) + 1}` : `${z.what === 'side' ? 'the sides' : z.lines[Math.floor(k / z.cols) % z.rows] < 51 ? 'above' : 'below'}${z.hires && z.multi ? `, ${from < z.hires ? 'in front' : 'behind'}` : ''}: from line ${z.lines[Math.floor(k / z.cols) % z.rows]}, column ${(k % z.cols) + 1}`), '// @end');
    }
  });
  if (picture && wide) add('', `* = ${h4(BORDER_AT.color)} "the colours"`, 'pic_colours:', ...cells(picture.color));
  if (picture) add('', `* = ${h4(BORDER_AT.bitmap)} "the bitmap"`, 'pic_bitmap:', `// @block bitmap ${wide ? 'multicolor' : 'hires'}`, ...bytes(picture.bitmap, 320, r => `row ${r + 1}`), '// @end');
  return out;

  /** the steps as code: a raster line's from the write that opens its side; those alike under each other in a loop */
  function stepLines(part: BorderPart): string[] {
    const groups: { line: number; code: string[] }[] = [{ line: -1, code: [] }];
    for (const s of part.steps) {
      if (s.op === 'off' || s.op === 'dec') groups.push({ line: Math.floor(s.at / 63), code: [] });
      groups[groups.length - 1].code.push(...wait(s.wait), ...one(s));
    }
    const code: string[] = [];
    for (let i = 0; i < groups.length;) {
      const g = groups[i], same = g.code.join('\n');
      let n = 1;
      while (g.line >= 0 && groups[i + n]?.code.join('\n') === same) n++;
      if (g.line >= 0) code.push(`        // line ${g.line}${n > 1 ? ` to ${g.line + n - 1}` : ''}`);
      code.push(...(n > 1 ? [`        .for (var line = ${g.line}; line < ${g.line + n}; line++) {`, ...g.code, '        }'] : g.code));
      i += n;
    }
    return code;
  }
  function one(s: BorderStep): string[] {
    if (s.op === 'off') return [L('stx $d016')];
    if (s.op === 'dec') return [L('dec $d016')];
    if (s.op === 'on') return [L('sty $d016')];
    if (s.op === 'ldx' || s.op === 'lda') return [L(`${s.op} #${h2(numberOf(p, s.value!))}`, s.op === 'ldx' ? 'the next row\'s shared colours, written first on its line' : '')];
    if (s.op === 'x38') return [L(`ldx #${h2(d016 & 0xf7)}`, '38 columns again')];
    if (s.op === 'stx') return [pokeOf(s.poke!, 'stx')];
    if (s.op === 'load') return [L(`lda #${h2(d016)}`, '40 columns, for the line above a bad line')];
    // (STA with X takes five cycles always: the one more there has to be before the bad line stops the CPU)
    if (s.op === 'slow') return [L(`sta $d016 - ${h2(d016 & 0xf7)},x`)];
    const k = s.poke!;
    return s.held ? [pokeOf(k, 'sta')] : [L(`lda #${h2(numberOf(p, k.value))}`), pokeOf(k, 'sta')];
  }
}

/** The source of a program that shows the picture and its borders, in Kick Assembler's language or 64tass's. */
export const borderSource = (p: BorderPicture, lang: ScriptLang, o: ShowOptions = {}): string => source(lines({ x: 'pic', plan: borderPlan(p.shape), sprites: p.sprites, mc: p.mc, back: borderBack(p), border: p.border, picture: p.picture }), about(p, o), lang, 'pic_show');
/** The program itself (.prg), started with RUN. */
export const borderProgram = (p: BorderPicture, o: ShowOptions = {}): Uint8Array => program(borderSource(p, 'kickass', o));
/** The source of a program that shows a mat over the whole screen and its borders. */
export const wholeSource = (m: SpriteMat, lang: ScriptLang, o: ShowOptions = {}): string => source(lines({ x: 'mat', plan: wholePlan(m.hires > 0, m.tall), sprites: [m.sprites], mc: m.mc, back: m.bg, border: o.border ?? m.bg, picture: null }), wholeAbout(m, o), lang, 'mat_show');
