/* =====================================================================
 * The programs that show what Convert picture (Files, spec 13.5w) made of a picture's part: sprites as a mat, or a
 * charset with its screen. Each is a source for Kick Assembler or 64tass, with its data in it, and the .prg Mimir's own
 * assembler makes of it, so the two always say the same.
 *
 * A mat of one row is eight sprites at most, set once: no interrupt. With more rows the same eight are used again for
 * each (sprite-mat.ts has the time there is for it): a raster interrupt some lines before a row's last takes out how late
 * it came with CIA 2's timer B, and writes the next row's colours and pictures on their cycles, their values put in the
 * code beforehand. The pictures change with one write, $d018: each row has its pointers in a screen of its own. The
 * screen is off as raster line $30 comes, so the frame has no bad lines, and the VIC shows the background's colour.
 *
 *   $0801 the program; one row: $2000 the sprites (bank 0); more: $4000 the sprites, $57f8, $5bf8 … the rows' pointers
 *   (bank 1), $7fff the byte the VIC draws where there is no screen: 0
 *
 * Characters are copied to the screen at $0400 and to colour RAM, in the middle of the screen, what is around them the
 * empty char: $0801 the program, $2000 the charset, then the screen's codes and colours.
 * ===================================================================== */
import { checkAsm } from './asm-project';
import { irqOn, toTass } from './asm-templates';
import type { ScriptLang } from './types';
import { matOwn, matSize, matSprite, type SpriteMat } from './c64/picture-sprites';
import { CHAR_COLS, CHAR_ROWS, type CharPicture } from './c64/picture-chars';
import { matLeft, matPlan, MAT_SLIDE, MAT_TIMER, matTiming, matTop, type MatReg, type MatWrite } from './c64/sprite-mat';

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

/* ---- sprites ---- */

/** where a mat's sprites are in memory: in bank 0 with one row, in bank 1 with more */
const spritesAt = (m: SpriteMat): number => (m.rows > 1 ? 0x4000 : 0x2000);
/** what a layer is, from the front */
const layerName = (m: SpriteMat, l: number): string => (m.hires + m.multi > 1 ? `layer ${l + 1}${l === 0 ? ' (the front)' : ''}, ` : '') + (l < m.hires ? 'hires' : 'multicolour');

/** the lines that say what the mat is */
function matAbout(m: SpriteMat, o: ShowOptions): string[] {
  const layers = m.hires + m.multi, { width, height } = matSize(m), n = m.cols * m.rows * layers, line = m.cols * layers;
  const kinds = [m.hires ? `${m.hires} hires` : '', m.multi ? `${m.multi} multicolour` : ''].filter(Boolean).join(' in front of ');
  return [
    `${o.name ? `${o.name}: ` : ''}${plural(n, 'sprite')} made by Mimir Studio's Convert picture.`,
    `${plural(m.cols, 'column')}, ${plural(m.rows, 'row')}, ${plural(layers, 'layer')} (${kinds}): ${width} x ${height} pixels${m.wide || m.tall ? `, ${[m.wide ? 'X' : '', m.tall ? 'Y' : ''].filter(Boolean).join('- and ')}-expanded` : ''}.`,
    ...(m.rows > 1 ? [
      `A raster line has ${line === 8 ? 'the eight sprites a C64 has' : `${plural(line, 'sprite')} of the eight`}: they are used again for each row, with new pictures and`,
      'colours, by a raster interrupt through the KERNAL\'s vector ($0314). The timing is a PAL C64\'s (63 cycles a line).',
    ] : []),
    'Call mat_show; or mat_on to show it while your code goes on, and mat_off for the text screen again.',
    m.rows > 1 ? 'Your program has to end below $4000; $57f8-$57ff, and the same eight bytes of each 1K after it, are the pointers.' : 'Your program has to end below $2000, where the sprites are.',
  ];
}

const REG: Record<'mc1' | 'mc2' | 'pointers', string> = { mc1: '$d025', mc2: '$d026', pointers: '$d018' };
const regAt = (r: MatReg): string => (r.kind === 'own' ? h4(0xd027 + r.n) : REG[r.kind]);
const regNote = (r: MatReg): string => (r.kind === 'own' ? `sprite ${r.n}'s colour` : r.kind === 'pointers' ? 'the pointers: the row\'s screen' : r.kind === 'mc1' ? 'the first shared colour' : 'the second');

function matLines(m: SpriteMat, o: ShowOptions): string[] {
  const layers = m.hires + m.multi, n = m.cols * layers, w = m.wide ? 48 : 24, step = m.tall ? 42 : 21, x0 = matLeft(m), top = matTop(m), at = spritesAt(m), many = m.rows > 1;
  const ink = (row: number, k: number) => matOwn(m, matSprite(m, Math.floor(k / m.cols), row, k % m.cols));
  const mask = (1 << n) - 1, high = Array.from({ length: n }, (_, k) => (x0 + (k % m.cols) * w > 255 ? 1 << k : 0)).reduce((a, b) => a | b, 0), multi = Array.from({ length: n }, (_, k) => (k >= m.hires * m.cols ? 1 << k : 0)).reduce((a, b) => a | b, 0);
  /** the shared colours change from row to row: the interrupt writes them */
  const byRow = many && m.multi > 0 && Array.from({ length: m.rows }, (_, r) => r).some(r => m.mc[2 * r] !== m.mc[0] || m.mc[2 * r + 1] !== m.mc[1]);
  const out: string[] = [], add = (...l: string[]) => { out.push(...l); };

  add(
    ...(many ? [`.const MAT_ROWS = ${m.rows}`.padEnd(30) + ' // the rows of the mat'] : []),
    `.const MAT_LINE = ${h2(top)}`.padEnd(30) + ` // the raster line its first row starts on${many ? ` ($2e to ${h2(256 - m.rows * step)})` : ''}`,
    `.const MAT_BACK = ${h2(m.bg)}`.padEnd(30) + ' // the colour behind the sprites',
    `.const MAT_BORDER = ${h2(o.border ?? m.bg)}`.padEnd(30) + ' // the border\'s colour',
    '',
    ...showUntilKey('mat'),
  );
  /** the places across: the layers of a column on one X */
  const places = [
    ...Array.from({ length: m.cols }, (_, c) => [L(`lda #${x0 + c * w > 255 ? `<${x0 + c * w}` : x0 + c * w}`, c ? '' : 'the columns, from the left'), ...Array.from({ length: layers }, (_, l) => L(`sta ${h4(0xd000 + 2 * (l * m.cols + c))}`))]).flat(),
    L(`lda #${h2(high)}`, 'the X positions past 255'), L('sta $d010'),
    L(`lda #${h2(multi)}`, 'the multicolour ones'), L('sta $d01c'),
    L(`lda #${h2(m.wide ? mask : 0)}`, m.wide ? 'twice as wide' : 'not expanded'), L('sta $d01d'),
    ...(m.wide === m.tall ? [L('sta $d017', m.tall ? 'and twice as high' : '')] : [L(`lda #${h2(m.tall ? mask : 0)}`, m.tall ? 'twice as high' : ''), L('sta $d017')]),
    L('lda #$00', 'in front of the screen'), L('sta $d01b'),
  ];
  const fixed = m.multi && !byRow ? [L(`lda #${h2(m.mc[0])}`, 'the two colours the multicolour ones share'), L('sta $d025'), L(`lda #${h2(m.mc[1])}`), L('sta $d026')] : [];
  const back = [L('lda #MAT_BORDER'), L('sta $d020'), L('lda #MAT_BACK'), L('sta $d021')];
  const kept = [L('lda $d020', 'the colours as they were, for the text screen'), L('sta mat_old'), L('lda $d021'), L('sta mat_old + 1')];

  if (!many) {
    add(
      '// the sprites on, over a cleared text screen', 'mat_on:', ...kept, L('lda #$93', 'cleared'), L('jsr $ffd2'), ...back, ...places, ...fixed,
      L('lda #MAT_LINE - 1', 'a sprite is drawn from the line after its Y'), ...Array.from({ length: n }, (_, k) => L(`sta ${h4(0xd001 + 2 * k)}`)),
      ...Array.from({ length: n }, (_, k) => [L(`lda #${h2(ink(0, k))}`, `sprite ${k}'s colour and picture`), L(`sta ${h4(0xd027 + k)}`), L(`lda #mat_sprites / 64 + ${matSprite(m, Math.floor(k / m.cols), 0, k % m.cols)}`), L(`sta ${h4(0x07f8 + k)}`)]).flat(),
      L(`lda #${h2(mask)}`, 'on'), L('sta $d015'), L('rts'), '',
      '// the sprites off, and the text screen cleared, in the colours it had', 'mat_off:', L('lda #$00'), L('sta $d015'),
      L('lda mat_old'), L('sta $d020'), L('lda mat_old + 1'), L('sta $d021'), L('lda #$93'), L('jmp $ffd2'), '',
      'mat_old:', L('.byte 0, 0'),
    );
  } else matMany();
  // the sprites, those of a kind as one block
  add('', `* = ${h4(at)} "the sprites"`, 'mat_sprites:');
  for (const [from, to] of [[0, m.hires], [m.hires, layers]] as const) if (to > from) {
    const a = from * m.rows * m.cols, data = m.sprites.subarray(a * 64, to * m.rows * m.cols * 64);
    add(`// @block sprite ${from < m.hires ? 'hires' : 'multicolor'}`, ...bytes(data, 64, k => { const s = a + k, col = s % m.cols, r = Math.floor(s / m.cols) % m.rows, l = Math.floor(s / m.cols / m.rows); return `${layerName(m, l)}: row ${r + 1}, column ${col + 1}`; }), '// @end');
  }
  return out;

  function matMany(): void {
    const t = matTiming(m, byRow);
    if (!t) throw new Error('A C64 has no time to show a mat of this shape with colours of its own in each row');
    const { plan } = t, bufs = plan.writes.map((_, i) => `mat_value${i}`), ready = plan.writes.map((x, i) => ({ x, i })).filter(e => e.x.ready);
    /** where a write's values for each row are: a table, or worked out (the pointers' screen) */
    const table = (r: MatReg): string => (r.kind === 'own' ? `mat_colour${r.n}` : r.kind === 'mc1' ? 'mat_shared1' : 'mat_shared2');
    const regs = [...Array.from({ length: n }, (_, k): MatReg => ({ kind: 'own', n: k })), ...(byRow ? [{ kind: 'mc1' } as MatReg, { kind: 'mc2' } as MatReg] : [])];
    const ys = Array.from({ length: n }, (_, k) => L(`sta ${h4(0xd001 + 2 * k)}`));
    const write = (x: MatWrite, i: number): string[] => [...wait(x.wait), ...(x.ready ? [] : [`${bufs[i]}:`, L('lda #$00', regNote(x.reg))]), L(`st${x.ready ?? 'a'} ${regAt(x.reg)}`, x.ready ? regNote(x.reg) : '')];
    add(
      '// the mat on, and the interrupts that show it', 'mat_on:', L('sei'), ...kept,
      L('lda #$00', 'no sprites while the timer is started'), L('sta $d015'), L('sta $7fff', 'drawn where there is no screen: nothing'),
      L('jsr mat_timer'), L('lda #$0b', 'the screen off'), L('sta $d011'), ...back, ...places, ...fixed,
      L(`ldx #${n - 1}`, 'each row\'s pointers, in a screen of its own'), 'mat_pointers:', L('lda mat_first,x'), L('sta $57f8,x'), L('clc'),
      ...Array.from({ length: m.rows - 1 }, (_, r) => [L(`adc #${m.cols}`, r ? '' : 'the next row\'s sprites'), L(`sta ${h4(0x57f8 + (r + 1) * 0x400)},x`)]).flat(),
      L('dex'), L('bpl mat_pointers'),
      L('lda $dd00', 'the VIC\'s bank 1: $4000-$7fff'), L('and #$fc'), L('ora #$02'), L('sta $dd00'),
      ...irqOn('mat_end', '$fc', '$00'), L('rts'), '',

      '// the text screen again, cleared, in the colours it had', 'mat_off:', L('sei'), L('lda #$00'), L('sta $d015', 'the sprites off'), L('sta $d01a', 'the raster IRQ off'), L('asl $d019'),
      L('lda #$08', 'the timer stopped'), L('sta $dd0f'), L('lda #<$ea31'), L('sta $0314', 'the KERNAL\'s own interrupt again'), L('lda #>$ea31'), L('sta $0315'), L('lda #$81'), L('sta $dc0d', 'from CIA 1\'s timer'),
      L('lda $dd00', 'the VIC\'s bank 0'), L('ora #$03'), L('sta $dd00'), L('lda #$15', 'the screen at $0400'), L('sta $d018'), L('lda #$1b'), L('sta $d011'),
      L('lda mat_old'), L('sta $d020'), L('lda mat_old + 1'), L('sta $d021'), L('cli'), L('lda #$93', 'cleared'), L('jmp $ffd2'), '',

      '// below the mat, once a frame: the first row\'s colours, pictures and place, and the values of the second', 'mat_end:',
      L('lda #$0b', 'the screen off as line $30 comes: a frame'), L('sta $d011', 'with no bad lines'), L('lda #$50', 'the first row\'s pointers: the screen at $5400'), L('sta $d018'),
      ...regs.map((r, i) => [L(`lda ${table(r)}`, i ? '' : 'its colours'), L(`sta ${regAt(r)}`)]).flat(),
      L('lda #MAT_LINE - 1', 'a sprite is drawn from the line after its Y'), ...ys, L(`lda #${h2(mask)}`), L('sta $d015'),
      L(`lda #MAT_LINE - 1 + ${step}`), L('sta mat_y'), L('ldx #$01'), L('jsr mat_next'), ...next('mat_top', '$31', 'then above the mat'),
      L('jmp $ea31', 'the KERNAL\'s keyboard scan and clock, once a frame'), '',

      '// past line $30: the screen on, or the border would cover the mat; it stays empty', 'mat_top:', L('lda #$1b'), L('sta $d011'),
      ...next('mat_change', `MAT_LINE - 1 + ${step} - ${t.before}`, 'then before the first row ends'), L('jmp $ea81'), '',

      `// ${t.before} lines before a row ends: the next row. First how late the interrupt came is taken out, so that all after it`, '// is on the same cycle each time: each LDA takes a cycle more when X reaches the next page.', 'mat_change:',
      ...latenessOut(t.lead, t.base),
      L('lda mat_y', 'the sprites again, from the line after this one'), ...ys, ...wait(t.rest),
      '// the row\'s last line and the next row\'s first: each colour after its sprites\' last pixels and before the first', '// pixels of the next, in the order the beam comes to them (the values are put here beforehand)',
      ...ready.map(({ x, i }) => [`${bufs[i]}:`, L(`ld${x.ready} #$00`, regNote(x.reg))]).flat(), ...plan.writes.map(write).flat(),
      L('ldx mat_row', 'the row after it, if any'), L('inx'), L('cpx #MAT_ROWS'), L('beq mat_last'), L('jsr mat_next'),
      L('lda mat_y'), L('clc'), L(`adc #${step}`), L('sta mat_y'), L('sec'), L(`sbc #${t.before}`), L('sta $d012'), L('asl $d019'), L('jmp $ea81', 'the KERNAL\'s end of an interrupt'),
      'mat_last:', ...next('mat_end', '$fc', 'the last row: then below the mat'), L('jmp $ea81'), '',

      '// row X\'s values put in the code that writes them', 'mat_next:', L('stx mat_row'),
      ...plan.writes.map((x, i) => (x.reg.kind === 'pointers' ? [L('txa', 'the row\'s screen: $5400, $5800 ...'), L('asl'), L('asl'), L('asl'), L('asl'), L('adc #$50'), L(`sta ${bufs[i]} + 1`)] : [L(`lda ${table(x.reg)},x`), L(`sta ${bufs[i]} + 1`)])).flat(), L('rts'), '',

      ...timerStart('mat'),

      '// each sprite\'s colour, a byte for each row',
      ...Array.from({ length: n }, (_, k) => `${`mat_colour${k}:`.padEnd(13)}.byte ${Array.from({ length: m.rows }, (_, r) => h2(ink(r, k))).join(', ')}`),
      ...(byRow ? ['// the two colours the multicolour ones share, a byte for each row', ...[0, 1].map(k => `${`mat_shared${k + 1}:`.padEnd(13)}.byte ${Array.from({ length: m.rows }, (_, r) => h2(m.mc[2 * r + k])).join(', ')}`)] : []),
      '// each sprite\'s pointer in the first row', `mat_first:   .byte ${Array.from({ length: n }, (_, k) => h2(((at & 0x3fff) >> 6) + matSprite(m, Math.floor(k / m.cols), 0, k % m.cols))).join(', ')}`,
      'mat_y:       .byte 0', 'mat_row:     .byte 0', 'mat_old:     .byte 0, 0',
    );
  }
}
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
/** how late an interrupt came taken out: the timer read, and what it says is missing waited */
export const latenessOut = (lead: number, base: number): string[] => [
  ...wait(lead), L('lda $dd06', `${MAT_TIMER} less the cycle of the line, to 55`), L('sec'), L(`sbc #${base}`), L('tax'),
  ...Array.from({ length: MAT_SLIDE }, (_, k) => L(`lda $${(0x2ff - k).toString(16).padStart(4, '0')},x`)),
];

/** The source of a program that shows a mat of sprites, in Kick Assembler's language or 64tass's. */
export const matSource = (m: SpriteMat, lang: ScriptLang, o: ShowOptions = {}): string => source(matLines(m, o), matAbout(m, o), lang, 'mat_show');
/** The program itself (.prg), started with RUN. */
export const matProgram = (m: SpriteMat, o: ShowOptions = {}): Uint8Array => program(matSource(m, 'kickass', o));
/** whether a C64 has the time to show a mat with these colours in its rows */
export const matCanShow = (m: SpriteMat): boolean => m.rows < 2 || matPlan(m, m.multi > 0 && [...m.mc].some((v, i) => v !== m.mc[i & 1])) != null;

/* ---- characters ---- */

function charAbout(p: CharPicture, o: ShowOptions): string[] {
  const n = p.chars.length / 8;
  return [
    `${o.name ? `${o.name}: ` : ''}${plural(n, 'character')} made by Mimir Studio's Convert picture.`,
    `${p.cols} x ${p.rows} cells, ${p.mode === 'multi' ? 'multicolour (a cell with a colour under 8 in colour RAM is a hires one)' : p.mode === 'ecm' ? 'extended colour mode (bits 6 and 7 of a screen code are its background)' : 'hires'}.`,
    'Call chars_show; or chars_on to show it while your code goes on, and chars_off for the text screen again.',
    'Your program has to end below $2000, where the charset is.',
  ];
}

function charLines(p: CharPicture, o: ShowOptions): string[] {
  const { cols, rows, mode } = p, around = cols < CHAR_COLS || rows < CHAR_ROWS, out: string[] = [], add = (...l: string[]) => { out.push(...l); };
  const con = (name: string, v: number | string, note: string) => `${`.const ${name} = ${v}`.padEnd(30)} // ${note}`;
  const grid = (data: Uint8Array): string[] => Array.from({ length: rows }, (_, r) => `        .byte ${[...data.subarray(r * cols, (r + 1) * cols)].map(h2).join(', ')}`);
  add(
    con('CHARS_COLS', cols, 'the cells it has across'), con('CHARS_ROWS', rows, 'and down'),
    con('CHARS_LEFT', Math.floor((CHAR_COLS - cols) / 2), 'the cells left of it'), con('CHARS_TOP', Math.floor((CHAR_ROWS - rows) / 2), 'and above it'),
    con('CHARS_BORDER', h2(o.border ?? p.bgs[0]), 'the border\'s colour'), '',
    ...showUntilKey('chars'),
    '// the characters on the screen', 'chars_on:', L('lda $d020', 'the colours as they were, for the text screen'), L('sta chars_old'), L('lda $d021'), L('sta chars_old + 1'),
    L('lda #$0b', 'the screen off while it is filled'), L('sta $d011'), L('lda #CHARS_BORDER'), L('sta $d020'),
    ...Array.from({ length: mode === 'multi' ? 3 : mode === 'ecm' ? 4 : 1 }, (_, k) => [L(`lda #${h2(p.bgs[k])}`, k ? '' : mode === 'hires' ? 'the background' : 'the background and the other colours it shares'), L(`sta ${h4(0xd021 + k)}`)]).flat(),
    ...(around ? [L('ldx #$00', 'the empty character all over'), L('txa'), 'chars_fill:', ...[0, 250, 500, 750].map(k => L(`sta ${h4(0x0400 + k)},x`)), L('inx'), L('cpx #250'), L('bne chars_fill')] : []),
    L('ldx #CHARS_COLS - 1', 'its screen and its colours, every row at a time'), 'chars_copy:',
    '        .for (var row = 0; row < CHARS_ROWS; row++) {',
    L('lda chars_screen + row * CHARS_COLS,x'), L('sta $0400 + (row + CHARS_TOP) * 40 + CHARS_LEFT,x'), L('lda chars_colours + row * CHARS_COLS,x'), L('sta $d800 + (row + CHARS_TOP) * 40 + CHARS_LEFT,x'),
    '        }', L('dex'), L('bmi chars_copied'), L('jmp chars_copy'), 'chars_copied:',
    L('lda #$18', 'the screen at $0400, the charset at $2000'), L('sta $d018'), L(`lda #${mode === 'multi' ? '$d8' : '$c8'}`, mode === 'multi' ? 'multicolour, 40 columns' : '40 columns'), L('sta $d016'),
    L(`lda #${mode === 'ecm' ? '$5b' : '$1b'}`, mode === 'ecm' ? 'the extended colour mode, the screen on' : 'the screen on'), L('sta $d011'), L('rts'), '',
    '// the text screen again, cleared, in the colours it had', 'chars_off:', L('lda #$15', 'the ROM\'s characters'), L('sta $d018'), L('lda #$c8'), L('sta $d016'), L('lda #$1b'), L('sta $d011'),
    L('lda chars_old'), L('sta $d020'), L('lda chars_old + 1'), L('sta $d021'), L('lda #$93', 'cleared'), L('jmp $ffd2'), '',
    'chars_old:', L('.byte 0, 0'), '',
    '* = $2000 "the charset"', 'chars_set:', `// @block charset ${mode === 'multi' ? 'multicolor' : 'hires'}`,
    ...Array.from({ length: p.chars.length / 8 }, (_, k) => `${`        .byte ${[...p.chars.subarray(k * 8, k * 8 + 8)].map(h2).join(', ')}`} // ${h2(k)}`), '// @end', '',
    `// the screen's codes, ${cols} a row`, 'chars_screen:', ...(cols === CHAR_COLS ? ['// @block screen'] : []), ...grid(p.screen), ...(cols === CHAR_COLS ? ['// @end'] : []), '',
    '// colour RAM', 'chars_colours:', ...grid(p.color),
  );
  return out;
}

/** The source of a program that shows characters, in Kick Assembler's language or 64tass's. */
export const charSource = (p: CharPicture, lang: ScriptLang, o: ShowOptions = {}): string => source(charLines(p, o), charAbout(p, o), lang, 'chars_show');
/** The program itself (.prg), started with RUN. */
export const charProgram = (p: CharPicture, o: ShowOptions = {}): Uint8Array => program(charSource(p, 'kickass', o));
