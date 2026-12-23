/* =====================================================================
 * The Assembler's templates that show a C64 picture's file (spec 10.8): one for each graphics mode Convert picture (Files,
 * spec 13.5w) writes, each taking every file of its mode: a hires picture (Art Studio, Doodle!), a multicolour one
 * (Koala Painter, Advanced Art Studio), FLI (FLI Designer, FLI Graph 2.2), AFLI (AFLI-editor), interlaced FLI
 * (Gunpaint, Funpaint 2) and multicolour interlace (Drazlace).
 *
 * The file is not unpacked by code: each part of it is imported from where it is in the file to where the VIC needs it
 * (the screens and the bitmap in one bank), so only colour RAM is copied, and the second frame of an interlaced FLI
 * picture, which goes in the RAM under the I/O and the KERNAL, where no file can be loaded.
 *
 *   hires, mc   $5800 the colours, $5c00 the screen, $6000 the bitmap (bank 1)
 *   mci         $4800 the colours, $4c00 the screen, $6000 bitmap 1 (bank 1); $8c00 the screen again, $a000 bitmap 2 (bank 2)
 *   fli, afli   $3c00 the colours, $4000 eight screens, $6000 the bitmap (bank 1)
 *   ifli        as fli, and $8000 the second eight screens, $a000 bitmap 2, copied to $c000 and $e000 (bank 3)
 *
 * The FLI modes make every raster line of the picture a bad line, so that the VIC reads a line's colours anew: $d011's
 * Y scroll is written in cycle 14 of each line. A bad line leaves the CPU 23 cycles, and stops it on the same one, so a
 * line's code is 23 cycles long and stays where it is once it has started right (a stable raster IRQ). The last bad line
 * is raster line $f7, the picture's 197th: the three after it have its colours.
 * ===================================================================== */
import { CONV_FORMATS, type ConvFormat, type ConvMode, type ConvPicture } from './c64/picture-convert';

/** the raster IRQ on (asm-templates.ts), as every template's init has it */
type IrqOn = (handler: string, line: string, high: string) => string[];

/** a part of a picture's file: where it starts in the file (its load address counted) and its length */
type Part = readonly [offset: number, length: number];
interface Parts {
  bitmap: Part; screens: Part; color?: Part; bitmap2?: Part; screens2?: Part;
  /** the background: one byte, or a colour for each of the raster lines that have their own (parts one after another) */
  bg?: Part; bgs?: readonly Part[];
  /** how many pixels to the right the second frame is */
  shift?: Part;
}
const BMP = 8000, CELLS = 1000, EIGHT = 7 * 0x400 + CELLS;
/** the picture's lines a FLI mode has colours of their own for: the VIC's last bad line is $f7, the 197th */
const LINES = 197;
const PARTS: Record<ConvFormat, Parts> = {
  art: { bitmap: [2, BMP], screens: [8002, CELLS] },
  doodle: { screens: [2, CELLS], bitmap: [0x402, BMP] },
  koala: { bitmap: [2, BMP], screens: [8002, CELLS], color: [9002, CELLS], bg: [10002, 1] },
  ocp: { bitmap: [2, BMP], screens: [8002, CELLS], bg: [9003, 1], color: [9018, CELLS] },
  drl: { color: [2, CELLS], screens: [0x402, CELLS], bitmap: [0x802, BMP], bg: [0x2742, 1], shift: [0x2744, 1], bitmap2: [0x2802, BMP] },
  fli: { color: [2, CELLS], screens: [0x402, EIGHT], bitmap: [0x2402, BMP] },
  bml: { bgs: [[2, LINES]], color: [0x102, CELLS], screens: [0x502, EIGHT], bitmap: [0x2502, BMP] },
  afl: { screens: [2, EIGHT], bitmap: [0x2002, BMP] },
  // (a colour for each of 197 raster lines, 177 of them after the first bitmap)
  gun: {
    screens: [2, EIGHT], bitmap: [0x2002, BMP], bgs: [[0x3f51, 177], [0x47ea, 20]],
    color: [0x4002, CELLS], screens2: [0x4402, EIGHT], bitmap2: [0x6402, BMP],
  },
  fp2: { screens: [0x12, EIGHT], bitmap: [0x2012, BMP], color: [0x4012, CELLS], screens2: [0x43fa, EIGHT], bitmap2: [0x63fa, BMP] },
};

/** the extensions each format's files are known by, the one Mimir writes first */
export const PICTURE_FILE_EXT: Record<ConvFormat, readonly string[]> = {
  art: ['art'], doodle: ['dd', 'ddl'], koala: ['kla', 'koa'], ocp: ['ocp', 'mpic'], drl: ['drl'],
  fli: ['fli'], bml: ['bml'], afl: ['afl'], gun: ['gun', 'ifl'], fp2: ['fp2', 'fun'],
};
const FORMATS = Object.keys(PARTS) as ConvFormat[];
/** the file name says a picture of these formats */
export const isPictureFile = (file: string): boolean => pictureFileExt(file) != null;
const pictureFileExt = (file: string): ConvFormat | null => {
  const ext = /\.([^.\\/]+)$/.exec(file)?.[1].toLowerCase();
  return (ext && FORMATS.find(f => PICTURE_FILE_EXT[f].includes(ext))) || null;
};

/** The format of a picture's file, by its extension, else (a program saved under any name) by its length and where it
 *  loads; or why it is none the templates show: too short for its parts, or packed. */
export function pictureFileFormat(file: string, bytes: Uint8Array): { format: ConvFormat } | { problem: string } {
  const load = bytes[0] | (bytes[1] << 8);
  const format = pictureFileExt(file) ?? FORMATS.find(f => CONV_FORMATS[f].size === bytes.length && CONV_FORMATS[f].load === load);
  if (!format) return { problem: `${file} is no picture file Mimir knows (${FORMATS.map(f => `.${CONV_FORMATS[f].ext}`).join(', ')})` };
  const info = CONV_FORMATS[format], p = PARTS[format];
  const text = (at: number, s: string) => [...s].every((c, i) => bytes[at + i] === c.charCodeAt(0));
  // (Funpaint 2 says after its name whether what follows is packed; a packed Drazlace starts with its name)
  if ((format === 'fp2' && text(2, 'FUNPAINT (MT) ') && bytes[16] !== 0) || (format === 'drl' && text(2, 'DRAZLACE'))) return { problem: `${file} is a packed ${info.label} picture: only one saved unpacked can be shown` };
  const need = Math.max(...[p.bitmap, p.screens, p.color, p.bitmap2, p.screens2, p.bg, p.shift, ...(p.bgs ?? [])].map(x => (x ? x[0] + x[1] : 0)));
  if (bytes.length < need) return { problem: `${file} is ${bytes.length} bytes, too short for a picture of ${info.label} (${info.size}): packed, or not one` };
  return { format };
}

/** the graphics mode of the picture a file is said to hold by its name, else by what it holds (null: neither says) */
export function pictureFileMode(file: string, bytes?: Uint8Array | null): ConvMode | null {
  const f = pictureFileExt(file) ?? (bytes ? (got => ('format' in got ? got.format : null))(pictureFileFormat(file, bytes)) : null);
  return f ? CONV_FORMATS[f].mode : null;
}

/** The picture in a file (convFrames and convRgba show it as a C64 does), or why it is none. */
export function readPictureFile(file: string, bytes: Uint8Array): { format: ConvFormat; picture: ConvPicture } | { problem: string } {
  const got = pictureFileFormat(file, bytes);
  if ('problem' in got) return got;
  const p = PARTS[got.format], part = ([o, n]: Part) => bytes.slice(o, o + n), mode = CONV_FORMATS[got.format].mode;
  const screens = (x: Part) => (x[1] === EIGHT ? Array.from({ length: 8 }, (_, k) => bytes.slice(x[0] + k * 0x400, x[0] + k * 0x400 + CELLS)) : [part(x)]);
  const color = p.color ? part(p.color).map(v => v & 15) : new Uint8Array(CELLS), bgs = p.bgs ? Uint8Array.from(p.bgs.flatMap(b => [...part(b)]), v => v & 15) : undefined;
  const picture: ConvPicture = {
    mode, bitmap: part(p.bitmap), screens: screens(p.screens), color, bg: p.bg ? bytes[p.bg[0]] & 15 : bgs?.[0] ?? 0, ...(bgs ? { bgs } : {}),
    ...(p.bitmap2 ? { bitmap2: part(p.bitmap2), screens2: screens(p.screens2 ?? p.screens) } : {}),
  };
  return { format: got.format, picture };
}

const h2 = (n: number) => `$${(n & 0xff).toString(16).padStart(2, '0')}`;
const h4 = (n: number) => `$${(n & 0xffff).toString(16).padStart(4, '0')}`;

/** a mode's template: its title and what it does as the Templates tab says them, its file */
export const PICTURE_TEMPLATES: Record<ConvMode, { title: string; about: string; file: string }> = {
  hires: { title: 'Hires picture', file: 'show_hires.asm', about: 'Shows a hires picture until a key is pressed: 320 × 200 pixels, two colours in each cell.' },
  mc: { title: 'Multicolour picture', file: 'show_multicolour.asm', about: 'Shows a multicolour picture until a key is pressed: 160 × 200 pixels, the background and three colours in each cell.' },
  fli: { title: 'FLI picture', file: 'show_fli.asm', about: 'Shows a FLI picture until a key is pressed: two new colours on every raster line, by making each a bad line from a stable raster IRQ. The VIC-II cannot draw the first 24 pixels of a line. It takes nearly all the time the picture is drawn in, and no sprite may be on.' },
  afli: { title: 'AFLI picture (hires FLI)', file: 'show_afli.asm', about: 'Shows an AFLI picture until a key is pressed: 320 × 200 pixels with two new colours on every raster line of a cell, by making each a bad line from a stable raster IRQ. The VIC-II cannot draw the first 24 pixels of a line: they are light grey.' },
  ifli: { title: 'IFLI picture (interlaced FLI)', file: 'show_ifli.asm', about: 'Shows an interlaced FLI picture until a key is pressed: two FLI pictures in turn, one a frame, the second a pixel to the right, so that the eye mixes them (it flickers). The second is copied to the RAM under the I/O and the KERNAL. The VIC-II cannot draw the first 24 pixels of a line.' },
  mci: { title: 'Multicolour interlace picture', file: 'show_interlace.asm', about: 'Shows a multicolour interlace picture until a key is pressed: two multicolour bitmaps in turn, one a frame, the second a pixel to the right, so that the eye mixes them (it flickers).' },
};
/** the formats' files a mode's template takes: "Koala Painter (.kla, .koa) or Advanced Art Studio (.ocp, .mpic)" */
export const pictureFilesOf = (mode: ConvMode): string => FORMATS.filter(f => CONV_FORMATS[f].mode === mode).map(f => `${CONV_FORMATS[f].label} (${PICTURE_FILE_EXT[f].map(e => `.${e}`).join(', ')})`).join(' or ');
const ABOUT: Record<ConvMode, string[]> = {
  hires: ['320 x 200 pixels, two colours in each 8 x 8 cell: the screen\'s two nibbles.'],
  mc: ['160 x 200 pixels; in each cell the background, the screen\'s two nibbles and colour RAM\'s colour.'],
  mci: ['Two multicolour bitmaps shown in turn, one a frame, the second a pixel to the right: the eye mixes them.', 'They share the screen\'s and colour RAM\'s colours. A raster IRQ below the picture changes the VIC\'s bank.'],
  fli: ['160 x 200 pixels; two colours new on every raster line (the screen\'s: eight screens, one for each line of a', 'cell). Every line is made a bad line, and the VIC has no time for the first three cells\' colours.'],
  afli: ['320 x 200 pixels, two colours for each raster line of a cell (eight screens). Every line is made a bad line, and', 'the VIC has no time for the first three cells\' colours: they are light grey.'],
  ifli: ['Two FLI pictures shown in turn, one a frame, the second a pixel to the right: the eye mixes them. Every line is', 'made a bad line, and the VIC has no time for the first three cells\' colours. The second picture is copied to', 'the RAM under the I/O and the KERNAL ($c000-$ffff), where the VIC sees it.'],
};

/** A picture's viewer in Kick Assembler's syntax: `file` the picture's file as the source imports it, `bytes` it. */
export function pictureTemplate(mode: ConvMode, file: string, bytes: Uint8Array, border: number, irqOn: IrqOn): string[] {
  const got = pictureFileFormat(file, bytes);
  if ('problem' in got) throw new Error(got.problem);
  const info = CONV_FORMATS[got.format], p = PARTS[got.format];
  if (info.mode !== mode) throw new Error(`${file} is shown by another template: ${PICTURE_TEMPLATES[info.mode].title}`);
  const n: string = mode, N = n.toUpperCase();
  const lines8 = mode === 'fli' || mode === 'afli' || mode === 'ifli', two = mode === 'mci' || mode === 'ifli', irq = lines8 || two;
  const wide = mode !== 'hires' && mode !== 'afli', d016 = wide ? 0xd8 : 0xc8;
  // (where the screens and the first bitmap are in the bank, as $d018 has it; the FLI modes write it each line)
  const d018 = lines8 ? 0x08 : mode === 'mci' ? 0x38 : 0x78;
  const colorAt = lines8 ? 0x3c00 : mode === 'mci' ? 0x4800 : 0x5800;
  const out: string[] = [];
  const add = (...l: string[]) => { out.push(...l); };

  add(
    `// ${PICTURE_TEMPLATES[mode].title}, Mimir's template: ${file}, ${info.label}'s format, shown until a key is pressed.`,
    ...ABOUT[mode].map(l => `// ${l}`),
    `// Call ${n}_show; or ${n}_on to show it while your code goes on, and ${n}_off for the text screen again.${irq ? ' The raster IRQ' : ''}`,
    ...(irq ? [`// is through the KERNAL's vector ($0314)${lines8 ? '; the timing is a PAL C64\'s (63 cycles a line), with no sprites' : ''}.`] : []),
    `// The file's parts are imported where the VIC needs them, at the end: your program has to end below ${h4(p.color ? colorAt : lines8 ? 0x4000 : 0x5c00)}.`,
    '',
    `.const ${N}_BORDER = ${border}         // the border's colour`,
    ...(lines8 ? [`.const ${N}_LINE = $31          // the raster line of the stable interrupt: two above the picture's first`] : []),
    '',
    `${n}_show:`,
    `        jsr ${n}_on`,
    `        jsr ${n}_key`,
    `        jmp ${n}_off`,
    '',
    '// a key waited for (one pressed before is forgotten)',
    `${n}_key:`,
    '        cli                    // (the KERNAL\'s interrupt reads the keyboard)',
    '        lda #$00',
    '        sta $c6',
    `${n}_key_wait:`,
    '        jsr $ffe4',
    `        beq ${n}_key_wait`,
    '        rts',
    '',
    `// the picture on${irq ? ', and the interrupt that shows it' : ''}`,
    `${n}_on:`,
    '        lda $d020              // the colours as they were, for the text screen',
    `        sta ${n}_old`,
    '        lda $d021',
    `        sta ${n}_old + 1`,
  );
  if (mode === 'ifli') add(`        jsr ${n}_copy`);
  add(
    '        lda #$00',
    '        sta $d015              // no sprites',
    `        lda #${N}_BORDER`,
    '        sta $d020',
  );
  if (p.bg) add(`        lda ${n}_bg`, '        sta $d021');
  else if (p.bgs) add(`        lda ${n}_bg             // the first line's background`, '        sta $d021');
  else if (wide) add('        lda #$00               // (the file has no background: it is black)', '        sta $d021');
  if (p.color) add(
    '        ldx #$00               // colour RAM',
    `${n}_colours:`,
    ...[0, 250, 500, 750].flatMap(o => [`        lda ${n}_color${o ? ` + ${o}` : ''},x`, `        sta ${h4(0xd800 + o)},x`]),
    '        inx',
    '        cpx #250',
    `        bne ${n}_colours`,
  );
  if (two) add(
    ...(p.shift ? [`        lda ${n}_shift          // how far to the right the second frame is, from the file`, '        and #$07', `        ora #${h2(d016)}`, `        sta ${n}_x + 1`] : []),
    '        lda #$00               // the first frame first',
    `        sta ${n}_frame`,
  );
  add(
    '        lda $dd00              // the VIC\'s bank 1: $4000-$7fff',
    '        and #$fc',
    '        ora #$02',
    '        sta $dd00',
    `        lda #${h2(d018)}               // the screen at ${h4(0x4000 + (d018 >> 4) * 0x400)}, the bitmap at $6000`,
    '        sta $d018',
    `        lda #${h2(d016)}               // ${wide ? 'multicolour' : 'hires'}, 40 columns`,
    '        sta $d016',
    '        lda #$3b               // the bitmap mode, 25 rows, Y scroll 3',
    '        sta $d011',
  );
  if (lines8) add(...irqOn(`${n}_irq1`, `<(${N}_LINE - 2)`, '$00'));
  else if (two) add(...irqOn(`${n}_irq`, '$fb', '$00'));
  add('        rts', '');

  add(
    '// the text screen again, cleared, in the colours it had',
    `${n}_off:`,
    ...(irq ? [
      '        sei',
      '        lda #$00',
      '        sta $d01a              // the raster IRQ off',
      '        asl $d019',
      '        lda #<$ea31',
      '        sta $0314              // the KERNAL\'s own interrupt again',
      '        lda #>$ea31',
      '        sta $0315',
      '        lda #$81',
      '        sta $dc0d              // from CIA 1\'s timer',
    ] : []),
    '        lda $dd00              // the VIC\'s bank 0',
    '        ora #$03',
    '        sta $dd00',
    '        lda #$15               // the screen at $0400',
    '        sta $d018',
    '        lda #$c8',
    '        sta $d016',
    '        lda #$1b',
    '        sta $d011',
    `        lda ${n}_old`,
    '        sta $d020',
    `        lda ${n}_old + 1`,
    '        sta $d021',
    ...(irq ? ['        cli'] : []),
    '        lda #$93               // cleared',
    '        jmp $ffd2',
    '',
  );

  /** the other frame for the next one: its bank, its X scroll */
  const swap = [
    `        lda ${n}_frame          // the other picture in the next frame`,
    '        eor #$01',
    `        sta ${n}_frame`,
    '        tax',
    `        lda ${n}_x,x`,
    '        sta $d016',
    '        lda $dd00',
    '        and #$fc',
    `        ora ${n}_bank,x`,
    '        sta $dd00',
  ];
  if (mode === 'mci') add(
    '// the interrupt, once a frame, on the line below the picture',
    `${n}_irq:`,
    '        asl $d019',
    ...swap,
    '        jmp $ea31              // the KERNAL\'s keyboard scan and clock',
    '',
  );
  if (lines8) {
    const each = p.bgs
      ? ['        bit $00                // (3 cycles)', `        lda ${n}_bg + row       // the line's background`, '        sta $d021']
      : ['        bit $00                // (11 cycles)', '        nop', '        nop', '        nop', '        nop'];
    add(
      `// the interrupts: the first, two lines before ${N}_LINE, waits for the second with NOPs, so that it comes with a cycle`,
      '// of jitter at most; the second takes that cycle out by reading $d012 as the line changes, and shows the picture',
      `${n}_irq1:`,
      `        lda #<${n}_irq2`,
      '        sta $0314',
      `        lda #>${n}_irq2`,
      '        sta $0315',
      `        lda #<${N}_LINE`,
      '        sta $d012',
      '        asl $d019',
      '        tsx                    // the stack as it is now, kept in the ldx of the second interrupt',
      `        stx ${n}_irq2 + 1`,
      '        cli',
      '        .fill 40, $ea          // NOPs: the second interrupt comes in one of them',
      `${n}_irq2:`,
      '        ldx #$00               // (the stack pointer kept, written here)',
      '        txs                    // the second interrupt\'s bytes dropped: its rti is the first one\'s',
      '        bit $00                // to the line\'s end',
      '        bit $00',
      '        bit $00',
      '        nop',
      '        nop',
      '        lda $d012',
      '        cmp $d012              // the line changed between the two reads: no cycle more',
      `        beq ${n}_steady        // the same: one cycle more`,
      `${n}_steady:`,
      `        .fill ${FLI_NOPS}, $ea          // NOPs, and three cycles, to cycle 12 of the picture's first line ($33): an ordinary bad line`,
      '        bit $00',
      '',
      '// 196 lines more: the VIC stops the CPU in cycle 15 of each and lets it go in cycle 55. The code of a line, its',
      '// 23 cycles: the line\'s screen, then its Y scroll in cycle 14, which makes it a bad line; no cycle more or less',
      `        .for (var row = 1; row < ${LINES}; row++) {`,
      ...each,
      '        lda #($08 | ((row & 7) << 4))',
      '        sta $d018              // the line\'s screen of the eight',
      '        lda #($38 | ((row + 3) & 7))',
      '        sta $d011              // its Y scroll: a bad line from here',
      '        }',
      '',
      '        lda #$fb               // the last three lines have the colours of the one above them: there are no bad lines',
      `${n}_last:                      // below raster line $f7`,
      '        cmp $d012',
      `        bne ${n}_last`,
      '        lda #$3b               // below the picture: all as its first line has it',
      '        sta $d011',
      '        lda #$08',
      '        sta $d018',
      ...(p.bgs ? [`        lda ${n}_bg`, '        sta $d021'] : []),
      ...(two ? swap : []),
      `        lda #<${n}_irq1        // the first interrupt again for the next frame`,
      '        sta $0314',
      `        lda #>${n}_irq1`,
      '        sta $0315',
      `        lda #<(${N}_LINE - 2)`,
      '        sta $d012',
      '        asl $d019',
      '        jmp $ea31              // the KERNAL\'s keyboard scan and clock, and back from the first interrupt',
      '',
    );
  }
  if (mode === 'ifli') add(
    '// the second picture to the RAM at $c000-$ffff, the I/O and the ROMs switched off meanwhile',
    `${n}_copy:`,
    '        sei',
    '        lda $01',
    '        pha',
    '        lda #$34',
    '        sta $01',
    `        lda #>${n}_screens2`,
    `        sta ${n}_copy_page + 2`,
    '        lda #$c0',
    `        sta ${n}_copy_page + 5`,
    '        ldx #$40               // 64 pages',
    '        ldy #$00',
    `${n}_copy_page:`,
    `        lda ${n}_screens2,y`,
    '        sta $c000,y',
    '        iny',
    `        bne ${n}_copy_page`,
    `        inc ${n}_copy_page + 2`,
    `        inc ${n}_copy_page + 5`,
    '        dex',
    `        bne ${n}_copy_page`,
    '        pla',
    '        sta $01',
    '        cli',
    '        rts',
    '',
  );

  const from = ([o, len]: Part) => `        .import binary "${file}", ${o < 0x100 ? h2(o) : h4(o)}, ${len}`;
  const imported = (part: Part, note: string) => `${from(part).padEnd(56)}// ${note}`;
  add(`${n}_old:   .byte 0, 0        // the border and the background as they were`);
  if (two) add(
    `${n}_frame: .byte 0           // which picture is shown`,
    `${n}_bank:  .byte $02, ${mode === 'ifli' ? '$00' : '$01'}    // each one's bank in $dd00: $4000, ${mode === 'ifli' ? '$c000' : '$8000'}`,
    `${n}_x:     .byte ${h2(d016)}, ${h2(d016 | 1)}    // each one's X scroll: the second a pixel to the right`,
  );
  if (p.shift) add(`${n}_shift:`, imported(p.shift, 'how far to the right the second one is'));
  if (p.bg) add(`${n}_bg:`, imported(p.bg, 'the background'));
  if (p.bgs) add(`${n}_bg:`, ...p.bgs.map((b, i) => imported(b, i ? 'and the last lines\'' : 'the background of each raster line')));

  const at = (a: number, title: string, kind: string, label: string, part: Part, note: string) =>
    add('', `* = ${h4(a)} "${title}"`, `// @block ${kind}`, `${label}:`, imported(part, note), '// @end');
  const bmpKind = `bitmap ${wide ? 'multicolor' : 'hires'}`;
  add('', '// the picture: its file\'s parts where they are used', `.label ${n}_next = *`);
  if (p.color) at(colorAt, `${n} colours`, 'data', `${n}_color`, p.color, 'copied to colour RAM');
  at(lines8 ? 0x4000 : mode === 'mci' ? 0x4c00 : 0x5c00, `${n} screen`, lines8 ? 'data' : 'screen', `${n}_screen`, p.screens, lines8 ? 'eight screens, $400 apart' : 'the colours of each cell');
  at(0x6000, `${n} bitmap`, bmpKind, `${n}_bitmap`, p.bitmap, 'the bitmap');
  if (mode === 'mci') at(0x8c00, `${n} screen 2`, 'screen', `${n}_screen2`, p.screens, 'the same colours in the second one\'s bank');
  if (mode === 'ifli') at(0x8000, `${n} screens 2`, 'data', `${n}_screens2`, p.screens2!, 'the second one\'s, copied to $c000');
  if (p.bitmap2) at(0xa000, `${n} bitmap 2`, bmpKind, `${n}_bitmap2`, p.bitmap2, mode === 'ifli' ? 'the second one\'s, copied to $e000' : 'the second one\'s');
  add('', '// (what is imported after this file goes on where its code ended)', `* = ${n}_next "After ${n}"`);
  // (the comments after the code in a column, as the other templates have them)
  return out.map((l) => {
    const c = l.indexOf('//'), code = c > 0 ? l.slice(0, c).trimEnd() : '';
    return code.trim() ? `${code.length < 30 ? code.padEnd(31) : `${code} `.padEnd(code.includes('.import') ? 56 : 0)}${l.slice(c)}` : l;
  });
}

/** the wait from the stable interrupt to the picture's first bad line, in NOPs (and three cycles): measured in Mimir's
 *  C64 and VICE (the code of the next line starts in the cycle the bad line stops the CPU in) */
const FLI_NOPS = 34;
