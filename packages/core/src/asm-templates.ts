/* =====================================================================
 * Ready-made code for the Assembler (spec 10.8, the Templates tab of Macros and code): a raster IRQ, a stable raster
 * IRQ, a sprite multiplexer, a scroller, music played from a raster IRQ, a macro that plays a .sid from the program's
 * own code (SidTune: also a song of SidTracker's and one for two SIDs), one that plays an animation of sprites drawn in
 * Paint (SpriteAnim, asm-sprite-anim.ts), and a viewer for the C64 pictures of each
 * graphics mode (asm-picture-templates.ts). Each is a file of its own that the project gets (the main file imports it), with its settings as constants at the top and an init routine to call once; the code it runs
 * a frame is in a routine of its own (irq_frame, stable_code, mux_frame) for the program's own code. They go through
 * the KERNAL's IRQ vector at $0314, so the KERNAL (the keyboard, the jiffy clock) and BASIC go on working; each sets the
 * raster IRQ for itself, so a program uses one of them at a time (music_play can be called from another's frame code).
 * They are written in Kick Assembler's syntax and given to a 64tass project in its own (asmTemplateText), with the
 * hardware registers and KERNAL routines as the project writes them (Settings → Assembler project): as their addresses,
 * or by name, the names from include/c64-hardware.asm or defined in the file (asmTemplateFile).
 * ===================================================================== */
import type { ScriptLang, Settings } from './types';
import { parsePsid, type PsidInfo } from './c64/psid';
import { OPC } from './cpu/opcodes';
import { hwSymbol } from './c64/symbols';
import { hardwareNames } from './render/include';
import type { ConvMode } from './c64/picture-convert';
import { PICTURE_TEMPLATES, pictureFilesOf, pictureTemplate } from './asm-picture-templates';
import { spriteAnimTemplate } from './asm-sprite-anim';

/** the pictures' viewers are called by their graphics mode */
export type AsmTemplateId = 'raster' | 'stable' | 'mux' | 'scroller' | 'music' | 'sidtune' | 'spriteanim' | ConvMode;

/** a setting of a template: a number (a raster line, a count), a text, or the file it takes: the SID (music), the
 *  picture (a viewer) or the sprites' animation (.msan) */
export interface AsmTemplateSetting {
  key: string; label: string; help: string;
  kind: 'number' | 'text' | 'sid' | 'picture' | 'anim';
  value: number | string;
  min?: number; max?: number;
  /** a number written in hex ($80): a raster line */
  hex?: boolean;
}

export interface AsmTemplate {
  id: AsmTemplateId;
  title: string;
  /** what it does, in a few sentences */
  about: string;
  /** the graphics mode of the pictures it shows */
  picture?: ConvMode;
  /** the file it adds (music: and the SID beside it; a viewer: and the picture), its init routine to call once, its frame routine */
  file: string; init: string; frame: string | null;
  /** a routine of it that the program's own code calls once a frame */
  each?: string;
  settings: AsmTemplateSetting[];
}

/** the viewer of a graphics mode's pictures */
const viewer = (mode: ConvMode): AsmTemplate => ({
  id: mode, picture: mode, title: PICTURE_TEMPLATES[mode].title, file: PICTURE_TEMPLATES[mode].file, init: `${mode}_show`, frame: null,
  about: `${PICTURE_TEMPLATES[mode].about} For a file of ${pictureFilesOf(mode)}, as Convert picture in Files writes them. ${mode}_on shows it while your code goes on, ${mode}_off gives the text screen back.`,
  settings: [
    { key: 'picture', label: 'Picture', help: `The picture's file: ${pictureFilesOf(mode)}`, kind: 'picture', value: '' },
    { key: 'border', label: 'Border', help: 'The border\'s colour, 0-15 (0 is black)', kind: 'number', value: 0, min: 0, max: 15 },
  ],
});

export const ASM_TEMPLATES: readonly AsmTemplate[] = [
  {
    id: 'raster', title: 'Raster IRQ', file: 'raster_irq.asm', init: 'irq_init', frame: 'irq_frame',
    about: 'An interrupt on a raster line of your choice once a frame, through the KERNAL\'s IRQ vector ($0314), with CIA 1\'s timer IRQ off. Your code goes in irq_frame; the KERNAL\'s keyboard scan and jiffy clock run after it, once a frame.',
    settings: [{ key: 'line', label: 'Raster line', help: 'The line the interrupt comes on, 0-311 ($32 is the screen\'s first row, $fa its last line)', kind: 'number', value: 0x80, min: 0, max: 311, hex: true }],
  },
  {
    id: 'stable', title: 'Stable raster IRQ', file: 'stable_irq.asm', init: 'stable_init', frame: 'stable_code',
    about: 'A raster interrupt whose code starts on the same cycle of its line every frame (the double IRQ: the second comes during NOPs, the last cycle of jitter is taken out by comparing $d012 on the line change). For raster bars and splits that must not flicker. The line and the two around it must not be badlines (with the screen\'s YSCROLL 3: not a line whose low three bits are 3), and no sprite may be on them.',
    settings: [{ key: 'line', label: 'Raster line', help: 'The second interrupt\'s line (2-255): the stable code runs on the next one. Not a badline, nor the two lines before or the one after', kind: 'number', value: 0x80, min: 2, max: 255, hex: true }],
  },
  {
    id: 'mux', title: 'Sprite multiplexer', file: 'sprite_mux.asm', init: 'mux_init', frame: 'mux_frame',
    about: 'More sprites than the VIC has: each frame the virtual sprites are sorted by their Y and put in the eight hardware sprites from the top down, a raster IRQ reusing a sprite when the one before it in that slot has been drawn. Each has its X (0-511), Y, colour and pointer in tables (mux_x, mux_xhi, mux_y, mux_color, mux_ptr); mux_frame moves them once a frame (here: to the right). At most eight on a raster line.',
    settings: [{ key: 'sprites', label: 'Sprites', help: 'The virtual sprites (9-32)', kind: 'number', value: 16, min: 9, max: 32 }],
  },
  {
    id: 'scroller', title: 'Scroller', file: 'scroller.asm', init: 'scroll_init', frame: null,
    about: 'A text scrolling smoothly from the right on one row of the screen: a raster IRQ above the row moves it a pixel a frame with $d016 (38 columns there), one below it sets the rest of the screen back; every eighth pixel the row moves a character and the next one of the text comes in. The text ends with 0 and starts again.',
    settings: [
      { key: 'row', label: 'Row', help: 'The screen\'s row the text scrolls on (0-24)', kind: 'number', value: 24, min: 0, max: 24 },
      { key: 'text', label: 'Text', help: 'What scrolls (letters, digits and signs; it starts again at its end)', kind: 'text', value: 'hello from mimir studio! this text scrolls on, one pixel a frame...   ' },
    ],
  },
  {
    id: 'music', title: 'Music in an IRQ', file: 'music.asm', init: 'music_init', frame: null,
    about: 'A SID\'s music played once a frame from a raster IRQ: the .sid is put beside the file and imported at its load address, music_init starts the song chosen and the interrupt. music_play plays a frame of it, to call from another template\'s frame code in place of this one\'s interrupt.',
    settings: [
      { key: 'sid', label: 'SID', help: 'The music: a .sid of the library or of the project', kind: 'sid', value: '' },
      { key: 'song', label: 'Song', help: 'The song to play (1 is the first)', kind: 'number', value: 1, min: 1, max: 256 },
    ],
  },
  {
    id: 'sidtune', title: 'SID tune macro', file: 'sid_tune.asm', init: 'tune.start', frame: null, each: 'tune.play',
    about: 'A macro, SidTune, that plays a .sid from your own code: a song made in SidTracker, also one with samples, or another tune, also one for two SIDs. tune.start starts it, tune.play plays a frame of it, from an interrupt or a loop. A tune for two SIDs is played on both where the C64 has them; in a C64 with one, where both halves would go to the same SID and spoil each other, the first SID\'s three voices are played alone. Another tune is one more line with the macro.',
    settings: [{ key: 'sid', label: 'SID', help: 'The tune: a .sid of the library or of the project', kind: 'sid', value: '' }],
  },
  {
    id: 'spriteanim', title: 'Sprite animation macro', file: 'sprite_anim.asm', init: 'anim.start', frame: null, each: 'anim.play',
    about: 'A macro, SpriteAnim, that plays an animation of sprites drawn in Paint from your own code: what Export… → Sprite animation there saves (.msan). anim.start puts the sprites on, anim.play shows them where anim.xpos and anim.ypos say and goes on to the next frame when it is time, and anim.clip plays one of the clips you have made in Paint: a walk, a jump. It has up to eight sprites, on top of each other or side by side, with their colours, and takes no interrupt: call anim.play once a frame from your own.',
    settings: [
      { key: 'anim', label: 'Animation', help: 'The sprites: a .msan that Paint has exported, or one of the project', kind: 'anim', value: '' },
      { key: 'at', label: 'Graphics at', help: 'Where the sprites\' graphics go: a multiple of 64 ($40) in the 16 KB the VIC sees, not at $1000-$1fff', kind: 'number', value: 0x3000, min: 0, max: 0xffc0, hex: true },
      { key: 'sprite', label: 'First sprite', help: 'The first of the C64\'s sprites it has (0-7). One with a lower number is in front', kind: 'number', value: 0, min: 0, max: 7 },
      { key: 'screen', label: 'Screen', help: 'Where the screen is, whose last bytes have the sprites\' pointers', kind: 'number', value: 0x0400, min: 0, max: 0xfc00, hex: true },
    ],
  },
  ...(['hires', 'mc', 'fli', 'afli', 'ifli', 'mci'] as const).map(viewer),
];

const h2 = (n: number) => `$${(n & 0xff).toString(16).padStart(2, '0')}`;
const h4 = (n: number) => `$${(n & 0xffff).toString(16).padStart(4, '0')}`;
/** a raster line as code sets it: its low byte in $d012, its bit 8 in bit 7 of $d011 */
const lineLow = (n: number) => h2(n & 0xff);
const lineHigh = (n: number) => ((n >> 8) & 1 ? '$80' : '$00');

/** the KERNAL vector, the compare line, the raster IRQ on: the lines every template's init has */
export const irqOn = (handler: string, line: string, high: string) => [
  '        sei',
  '        lda #$7f',
  '        sta $dc0d              // CIA 1\'s timer IRQ off',
  '        lda $dc0d              // (and the one waiting, if any)',
  `        lda #<${handler}`,
  '        sta $0314              // the KERNAL\'s IRQ vector',
  `        lda #>${handler}`,
  '        sta $0315',
  `        lda #${line}`,
  '        sta $d012              // the raster line, its low byte',
  '        lda $d011',
  '        and #$7f',
  `        ora #${high}             // and its bit 8`,
  '        sta $d011',
  '        lda #$01',
  '        sta $d01a              // the raster IRQ on',
  '        asl $d019              // (one flagged already acknowledged)',
  '        cli',
];

/** what a template's setting is (a number, a text), from the settings given or its own */
function setting(t: AsmTemplate, values: Readonly<Record<string, number | string>>, key: string): number | string {
  const s = t.settings.find(x => x.key === key)!, v = values[key] ?? s.value;
  if (s.kind === 'number') { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(s.max ?? n, Math.max(s.min ?? n, n)) : (s.value as number); }
  return String(v);
}

function rasterIrq(line: number): string[] {
  return [
    '// Raster IRQ (Mimir\'s template): an interrupt on raster line IRQ_LINE once a frame, through the KERNAL\'s IRQ vector',
    '// ($0314). Call irq_init once (it returns with the interrupt on); your code goes in irq_frame.',
    '',
    `.const IRQ_LINE = ${h4(line)}        // the raster line (0-311)`,
    '',
    'irq_init:',
    ...irqOn('irq_handler', '<IRQ_LINE', '((IRQ_LINE >> 1) & $80)'),
    '        rts',
    '',
    '// the interrupt: acknowledged, your code, then the KERNAL\'s (its keyboard scan and clock, and the rti)',
    'irq_handler:',
    '        asl $d019              // acknowledge the raster IRQ',
    '        jsr irq_frame',
    '        jmp $ea31',
    '',
    '// your code: it runs once a frame, on line IRQ_LINE (A, X and Y are saved by the KERNAL)',
    'irq_frame:',
    '        inc $d020              // (an example: the border\'s colour changes on this line)',
    '        ldx #$08',
    'irq_frame_wait:',
    '        dex',
    '        bne irq_frame_wait',
    '        dec $d020',
    '        rts',
  ];
}

function stableIrq(line: number): string[] {
  const nops = Array.from({ length: 40 }, () => '        nop');
  return [
    '// Stable raster IRQ (Mimir\'s template): code that starts on the same cycle of a raster line every frame. The first',
    '// interrupt, two lines before STABLE_LINE, sets the second for STABLE_LINE and waits for it with NOPs, so that it comes',
    '// with a cycle of jitter at most; the second waits to its line\'s end and takes that cycle out by reading $d012 twice as',
    '// the line changes: stable_code starts on the same cycle of line STABLE_LINE + 1 every frame. Call stable_init once;',
    '// your code goes in stable_code. STABLE_LINE - 2 to STABLE_LINE + 1 must not be badlines (with YSCROLL 3: no line',
    '// whose low three bits are 3, from $30 to $f7), and no sprite may be on them.',
    '',
    `.const STABLE_LINE = ${h4(line)}     // the second interrupt's line (2-255): the stable code's is the next`,
    '',
    'stable_init:',
    ...irqOn('stable_irq1', '<(STABLE_LINE - 2)', '$00'),
    '        rts',
    '',
    '// the first interrupt: the second on STABLE_LINE, waited for with NOPs (2 cycles each: it comes in one of them)',
    'stable_irq1:',
    '        lda #<stable_irq2',
    '        sta $0314',
    '        lda #>stable_irq2',
    '        sta $0315',
    '        lda #<STABLE_LINE',
    '        sta $d012',
    '        asl $d019',
    '        tsx                    // the stack as it is now (the KERNAL\'s TSX in the second interrupt takes X)',
    '        stx stable_irq2 + 1    // kept in stable_irq2\'s ldx: there the second interrupt\'s bytes are dropped',
    '        cli',
    ...nops,
    '',
    '// the second interrupt: a cycle of jitter at most; wait to the line\'s end and take it out (the waits measured in',
    '// Mimir\'s C64: the second read of $d012 is on the line\'s last cycle when the interrupt came early, on the next',
    '// line\'s first when late)',
    'stable_irq2:',
    '        ldx #$00               // (the stack pointer stable_irq1 kept, written here)',
    '        txs                    // the second interrupt\'s bytes dropped: its rti is the first one\'s',
    '        bit $00                // 13 cycles to the line\'s end',
    '        bit $00',
    '        bit $00',
    '        nop',
    '        nop',
    '        lda $d012',
    '        cmp $d012              // the line changed between the two reads: no cycle more',
    '        beq stable_go          // the same: one cycle more',
    'stable_go:',
    '        jsr stable_code        // the same cycle every frame',
    '        lda #<stable_irq1      // the first interrupt again for the next frame',
    '        sta $0314',
    '        lda #>stable_irq1',
    '        sta $0315',
    '        lda #<(STABLE_LINE - 2)',
    '        sta $d012',
    '        asl $d019',
    '        jmp $ea31              // the KERNAL\'s keyboard scan and clock, and back from the first interrupt',
    '',
    '// your code: it starts on the same cycle of line STABLE_LINE + 1 every frame',
    'stable_code:',
    '        lda #$01               // (an example: a white raster bar of a line, from the same place every frame)',
    '        sta $d020',
    '        sta $d021',
    '        ldx #$0b',
    'stable_code_wait:',
    '        dex',
    '        bne stable_code_wait',
    '        lda #$0e',
    '        sta $d020',
    '        lda #$06',
    '        sta $d021',
    '        rts',
  ];
}

function spriteMux(count: number): string[] {
  // (the example's sprites from the top of the screen down, spread over 190 lines, and across)
  const top = 0x10, yStep = Math.max(4, Math.floor(190 / count)), xStep = Math.max(8, Math.floor(256 / count));
  return [
    '// Sprite multiplexer (Mimir\'s template): MUX_SPRITES virtual sprites in the VIC\'s eight. Each frame they are sorted by',
    '// their Y; the first eight go in the hardware sprites at the top of the frame, and a raster IRQ puts each next one in',
    '// the slot of the one eight before it once that one has been drawn (21 lines). Call mux_init once; set the sprites in',
    '// mux_x (and mux_xhi, 0 or 1, for X 256-511), mux_y, mux_color and mux_ptr; mux_frame moves them once a frame. The',
    '// sprites\' shape (mux_shape) must be where the VIC sees it: in its bank ($0000-$3fff), not at $1000-$1fff.',
    '',
    `.const MUX_SPRITES = ${count}         // the virtual sprites`,
    `.const MUX_TOP = ${h2(top)}            // the raster line the frame starts on: above the sprites`,
    '',
    'mux_init:',
    '        ldx #0                 // (an example: in a row from the top left down, each a colour of its own)',
    '        lda #$32',
    '        sta mux_tmp',
    '        lda #$18',
    '        sta mux_k',
    'mux_init_set:',
    '        txa',
    '        sta mux_order,x',
    '        lda mux_k',
    '        sta mux_x,x',
    '        clc',
    `        adc #${xStep}`,
    '        sta mux_k',
    '        lda #0',
    '        sta mux_xhi,x',
    '        lda mux_tmp',
    '        sta mux_y,x',
    '        clc',
    `        adc #${yStep}`,
    '        sta mux_tmp',
    '        txa',
    '        and #$07',
    '        ora #$08',
    '        sta mux_color,x',
    '        lda #(mux_shape / 64)',
    '        sta mux_ptr,x',
    '        inx',
    '        cpx #MUX_SPRITES',
    '        bne mux_init_set',
    ...irqOn('mux_irq_top', 'MUX_TOP', '$00'),
    '        rts',
    '',
    '// the frame\'s first interrupt: the sprites moved and sorted, the first eight put in, the next interrupt set',
    'mux_irq_top:',
    '        asl $d019',
    '        jsr mux_frame',
    '        jsr mux_sort',
    '        ldx #0',
    'mux_top_put:',
    '        cpx #8',
    '        beq mux_top_done',
    '        cpx #MUX_SPRITES',
    '        beq mux_top_done',
    '        jsr mux_place',
    '        inx',
    '        jmp mux_top_put',
    'mux_top_done:',
    '        stx mux_next',
    '        lda mux_on,x',
    '        sta $d015              // the sprites on',
    '        jsr mux_schedule',
    '        jmp $ea31              // the KERNAL\'s keyboard scan and clock, once a frame',
    '',
    '// an interrupt down the frame: the next sprite in its slot, and the next interrupt set',
    'mux_irq_split:',
    '        asl $d019',
    '        ldx mux_next',
    '        jsr mux_place',
    '        inc mux_next',
    '        jsr mux_schedule',
    '        jmp $ea81              // the KERNAL\'s end of an interrupt: the registers back, rti',
    '',
    '// the next interrupt: on the line the next sprite\'s slot is free on (each one already free put in now), or the',
    '// frame\'s first when all are in',
    'mux_schedule:',
    '        ldx mux_next',
    '        cpx #MUX_SPRITES',
    '        bcs mux_to_top',
    '        ldy mux_order - 8,x    // the sprite eight before: its slot is this one\'s',
    '        lda mux_y,y',
    '        clc',
    '        adc #21',
    '        bcs mux_to_top         // (below line 255: none more this frame)',
    '        sta mux_tmp',
    '        lda $d012',
    '        clc',
    '        adc #2',
    '        bcs mux_now            // (the frame\'s last lines: in now)',
    '        cmp mux_tmp',
    '        bcc mux_later          // still to come: an interrupt then',
    'mux_now:',
    '        jsr mux_place          // free already: in now',
    '        inc mux_next',
    '        jmp mux_schedule',
    'mux_later:',
    '        lda mux_tmp',
    '        sta $d012',
    '        lda #<mux_irq_split',
    '        sta $0314',
    '        lda #>mux_irq_split',
    '        sta $0315',
    '        rts',
    'mux_to_top:',
    '        lda #MUX_TOP',
    '        sta $d012',
    '        lda #<mux_irq_top',
    '        sta $0314',
    '        lda #>mux_irq_top',
    '        sta $0315',
    '        rts',
    '',
    '// the sprite in place X of the order put in hardware sprite X & 7 (X kept)',
    'mux_place:',
    '        stx mux_k',
    '        ldy mux_order,x        // Y: the virtual sprite',
    '        txa',
    '        and #$07',
    '        tax                    // X: its slot',
    '        lda mux_ptr,y',
    '        sta $07f8,x            // its pointer (the screen at $0400)',
    '        lda mux_color,y',
    '        sta $d027,x',
    '        lda $d010',
    '        and mux_notbit,x       // bit 8 of its X: off …',
    '        sta $d010',
    '        lda mux_xhi,y',
    '        beq mux_place_x',
    '        lda $d010',
    '        ora mux_bit,x          // … or on',
    '        sta $d010',
    'mux_place_x:',
    '        txa',
    '        asl',
    '        tax',
    '        lda mux_x,y',
    '        sta $d000,x',
    '        lda mux_y,y',
    '        sta $d001,x',
    '        ldx mux_k',
    '        rts',
    '',
    '// the order sorted by Y (an insertion sort: the order of the frame before is nearly sorted already)',
    'mux_sort:',
    '        ldx #1',
    'mux_sort_next:',
    '        cpx #MUX_SPRITES',
    '        bcs mux_sort_done',
    '        lda mux_order,x',
    '        sta mux_tmp',
    '        tay',
    '        lda mux_y,y',
    '        sta mux_ty',
    '        stx mux_k',
    '        txa',
    '        tay',
    'mux_sort_shift:',
    '        lda mux_order - 1,y',
    '        tax',
    '        lda mux_y,x',
    '        cmp mux_ty',
    '        bcc mux_sort_put',
    '        beq mux_sort_put',
    '        txa',
    '        sta mux_order,y',
    '        dey',
    '        bne mux_sort_shift',
    'mux_sort_put:',
    '        lda mux_tmp',
    '        sta mux_order,y',
    '        ldx mux_k',
    '        inx',
    '        jmp mux_sort_next',
    'mux_sort_done:',
    '        rts',
    '',
    '// your code: the sprites moved once a frame (an example: each a pixel to the right, X 0-511)',
    'mux_frame:',
    '        ldx #MUX_SPRITES - 1',
    'mux_frame_move:',
    '        inc mux_x,x',
    '        bne mux_frame_next',
    '        lda mux_xhi,x',
    '        eor #$01',
    '        sta mux_xhi,x',
    'mux_frame_next:',
    '        dex',
    '        bpl mux_frame_move',
    '        rts',
    '',
    '// the virtual sprites, and the multiplexer\'s own',
    'mux_x:      .fill MUX_SPRITES, 0',
    'mux_xhi:    .fill MUX_SPRITES, 0',
    'mux_y:      .fill MUX_SPRITES, 0',
    'mux_color:  .fill MUX_SPRITES, 0',
    'mux_ptr:    .fill MUX_SPRITES, 0',
    'mux_order:  .fill MUX_SPRITES, 0',
    'mux_next:   .byte 0',
    'mux_k:      .byte 0',
    'mux_tmp:    .byte 0',
    'mux_ty:     .byte 0',
    'mux_on:     .byte $00, $01, $03, $07, $0f, $1f, $3f, $7f, $ff',
    'mux_bit:    .byte $01, $02, $04, $08, $10, $20, $40, $80',
    'mux_notbit: .byte $fe, $fd, $fb, $f7, $ef, $df, $bf, $7f',
    '',
    '// the sprites\' shape: a ball (64 bytes, where the VIC sees it)',
    '        .align $40',
    'mux_shape:',
    '        .byte $00, $7e, $00, $03, $ff, $c0, $07, $ff, $e0, $1f, $ff, $f8, $1f, $ff, $f8, $3f, $ff, $fc, $7f, $ff, $fe',
    '        .byte $7f, $ff, $fe, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $ff, $7f, $ff, $fe',
    '        .byte $7f, $ff, $fe, $3f, $ff, $fc, $1f, $ff, $f8, $1f, $ff, $f8, $07, $ff, $e0, $03, $ff, $c0, $00, $7e, $00',
    '        .byte $00',
  ];
}

function scroller(row: number, text: string): string[] {
  // (with YSCROLL 3, as the KERNAL sets it, row r is on raster lines $33 + 8r to $3a + 8r)
  const top = 0x32 + row * 8, safe = text.replace(/[^\x20-\x7e]/g, ' ').replace(/"/g, '\'').replace(/\\/g, '/') || ' ';
  return [
    '// Scroller (Mimir\'s template): SCROLL_ROW\'s text scrolling from the right, a pixel a frame. A raster IRQ just above the',
    '// row sets $d016\'s X scroll for it (38 columns, the edges hidden), one below it sets the rest of the screen back; every',
    '// eighth pixel the row moves a character to the left and the next one of scroll_text comes in at its right. Call',
    '// scroll_init once. The text ends with 0 and starts again.',
    '',
    `.const SCROLL_ROW = ${row}           // the screen's row (0-24)`,
    '.const SCROLL_SCREEN = $0400 + SCROLL_ROW * 40',
    `.const SCROLL_TOP = ${h4(top)}        // the line above the row: $32 + row * 8 (YSCROLL 3)`,
    '',
    'scroll_init:',
    '        lda #<scroll_text',
    '        sta scroll_ptr',
    '        lda #>scroll_text',
    '        sta scroll_ptr + 1',
    ...irqOn('scroll_irq_top', '<SCROLL_TOP', '((SCROLL_TOP >> 1) & $80)'),
    '        rts',
    '',
    '// above the row: its X scroll, 38 columns (from the line\'s right part on: the row starts on the next line)',
    'scroll_irq_top:',
    '        asl $d019',
    '        lda scroll_x',
    '        sta $d016',
    `        lda #<(SCROLL_TOP + 9)`,
    '        sta $d012',
    '        lda #<scroll_irq_below',
    '        sta $0314',
    '        lda #>scroll_irq_below',
    '        sta $0315',
    '        jmp $ea81',
    '',
    '// below the row: the rest of the screen as it was, the next pixel of the scroll, the next character every eighth',
    'scroll_irq_below:',
    '        asl $d019',
    '        lda #$c8               // 40 columns, no X scroll',
    '        sta $d016',
    '        lda #<SCROLL_TOP',
    '        sta $d012',
    '        lda #<scroll_irq_top',
    '        sta $0314',
    '        lda #>scroll_irq_top',
    '        sta $0315',
    '        dec scroll_x',
    '        lda scroll_x',
    '        and #$07',
    '        ora #$c0               // (38 columns)',
    '        sta scroll_x',
    '        cmp #$c7',
    '        bne scroll_done',
    '        ldx #0                 // the row a character to the left',
    'scroll_move:',
    '        lda SCROLL_SCREEN + 1,x',
    '        sta SCROLL_SCREEN,x',
    '        inx',
    '        cpx #39',
    '        bne scroll_move',
    'scroll_get:',
    '        lda scroll_ptr         // the next character, the text again after its 0',
    '        sta scroll_read + 1',
    '        lda scroll_ptr + 1',
    '        sta scroll_read + 2',
    'scroll_read:',
    '        lda scroll_text',
    '        bne scroll_put',
    '        lda #<scroll_text',
    '        sta scroll_ptr',
    '        lda #>scroll_text',
    '        sta scroll_ptr + 1',
    '        jmp scroll_get',
    'scroll_put:',
    '        sta SCROLL_SCREEN + 39',
    '        inc scroll_ptr',
    '        bne scroll_done',
    '        inc scroll_ptr + 1',
    'scroll_done:',
    '        jmp $ea31              // the KERNAL\'s keyboard scan and clock, once a frame',
    '',
    'scroll_x:   .byte $c7',
    'scroll_ptr: .word 0',
    '// what scrolls (screen codes), ending with 0',
    `scroll_text: .text "${safe}"`,
    '        .byte 0',
  ];
}

/** the file a template takes in: the SID the music plays, the picture a viewer shows (its path from the template's file) */
export interface AsmTemplateInput { file: string; bytes: Uint8Array }

function music(sid: AsmTemplateInput, song: number): { lines: string[]; info: PsidInfo } {
  const info = parsePsid(sid.bytes);
  const songNo = Math.min(info.songs || 1, Math.max(1, song)) - 1;
  // where its music is in the file: after the header, and after the load address when the header has none
  const v = sid.bytes[5], header = (sid.bytes[6] << 8) | sid.bytes[7], loadInHeader = (sid.bytes[8] << 8) | sid.bytes[9];
  const skip = header + (loadInHeader === 0 ? 2 : 0);
  const playLine = info.play
    ? ['        jsr MUSIC_PLAY']
    : ['        // (this SID has no play routine: its init sets its own interrupt)'];
  return {
    info,
    lines: [
      `// Music in an IRQ (Mimir's template): ${info.name || sid.file}${info.author ? ` by ${info.author}` : ''}${info.released ? ` (${info.released})` : ''}, from ${sid.file},`,
      `// played once a frame from a raster IRQ. Call music_init once; music_play plays a frame of it (to call from another`,
      `// interrupt in place of this one's). ${info.rsid ? 'An RSID: it expects a C64 as it is after RESET, its init may set its own interrupt.' : `The file is a PSID v${v}; its music is at ${h4(info.location)}-${h4(info.location + info.size - 1)}.`}`,
      '',
      `.const MUSIC_INIT = ${h4(info.init)}`,
      `.const MUSIC_PLAY = ${h4(info.play)}`,
      `.const MUSIC_SONG = ${songNo}           // the song: 0 is the first, the SID has ${info.songs || 1}`,
      '',
      'music_init:',
      '        lda #MUSIC_SONG',
      '        jsr MUSIC_INIT',
      ...irqOn('music_irq', '$00', '$00'),
      '        rts',
      '',
      '// the interrupt: a frame of the music, then the KERNAL\'s keyboard scan and clock',
      'music_irq:',
      '        asl $d019',
      '        jsr music_play',
      '        jmp $ea31',
      '',
      '// a frame of the music',
      'music_play:',
      ...playLine,
      '        rts',
      '',
      `// the music, where the SID loads it`,
      `* = ${h4(info.location)} "Music"`,
      `        .import binary "${sid.file}", ${h2(skip)}`,
    ],
  };
}

/** SidTune, the macro that plays a .sid from the program's own code, and the line that calls it for `path`. Its code is
 *  the same in both languages; what reads the .sid is each one's own (Kick Assembler's LoadSid says nothing of a second
 *  SID, so the header's byte is read; 64tass reads all of the header). */
function sidTune(path: string, tass: boolean): string[] {
  const call = (name: string, p: string) => (tass ? `${name.padEnd(7)} .SidTune "${p}"` : `${`${name}:`.padEnd(7)} SidTune("${p}")`);
  const when = (c: string) => (tass ? `        .if ${c}` : `        .if (${c}) {`), end = tass ? '        .endif' : '        }';
  const rem = tass ? ';' : '//';
  return [
    `// A .sid played from your own code, a frame at a time (Mimir's template): a song made in SidTracker, or another tune,`,
    '// also one for two SIDs. Call tune.start once, and tune.play each frame, from an interrupt or a loop:',
    '//   start  starts the song the .sid begins with',
    '//   init   starts the one in A (0 is the first)',
    '//   play   plays a frame of it',
    '//   two    is 1 when it is played on two SIDs, 0 on one',
    '// They use A, X and Y, and what the tune\'s player uses of the zero page (SidTracker\'s: $fb and $fc). A song of',
    '// SidTracker\'s with samples plays them by interrupts through $0318: the KERNAL has to be in ($01 = $37, or $36 where the',
    '// song goes on over $9fff). Another tune is another line of these:',
    '',
    call('tune', path),
    '',
    '// All of it goes where the .sid loads its music, this code after the music, or before it where BASIC\'s ROM would lie',
    '// over the code there; nothing is put where the macro is called.',
    '//',
    '// A tune for two SIDs needs the second one where the .sid says that it is: $de00 for a new song of SidTracker\'s, $d420',
    '// for most others. In a C64 without it, $d420 is its only SID again and both halves would go to it, each over the',
    '// other, and $de00 is a cartridge\'s, if there is one. So init looks for it, and where it is not there, the first SID\'s',
    '// three voices are played alone: the player writes to the RAM under the SIDs, with the I/O out and interrupts held off',
    '// (all but RESTORE\'s), and the first SID\'s registers are taken from there. That is not done for a song of SidTracker\'s',
    '// with samples, whose interrupts need the I/O, nor for one that goes on over $9fff: those are played as they are. A 1',
    '// put in tune.two after the start has both halves played, whatever was found.',
    ...(tass ? [
      'SidTune .macro file',
      'here    = *',
      '; the file: its header says where the music is in it, and the music\'s address (0: its first two bytes do)',
      'whole   = binary(\\file)',
      'header  = whole[6] * 256 + whole[7]',
      'given   = whole[8] * 256 + whole[9]',
      'music   = given != 0 ? header : header + 2',
      'LOAD    = given != 0 ? given : whole[header] + whole[header + 1] * 256',
      'OVER    = LOAD + len(whole) - music',
      'SONG    = whole[16] * 256 + whole[17]',
      'INITS   = whole[10] * 256 + whole[11]',
      'PLAYS   = whole[12] * 256 + whole[13]',
      '; a song of SidTracker\'s begins with two jumps, its init and its play, and its player\'s name (MSTRK). They are used:',
      '; the .sid of one with samples has another init, which starts interrupts of its own, and no play',
      '        .if len(whole) > music + 9',
      'TRACKER = whole[music + 6] == $4d && whole[music + 7] == $53 && whole[music + 8] == $54 && whole[music + 9] == $52',
      '        .else',
      'TRACKER = false',
      '        .endif',
      '; the second SID\'s address is in the header from its version 3 on: $42 is $d420',
      'SID     = $d400',
      'SID2    = whole[5] < 3 || whole[$7a] == 0 ? 0 : $d000 + whole[$7a] * 16',
    ] : [
      '.macro SidTune(file) {',
      '        .var here = *',
      '        .var sid = LoadSid(file)',
      '        .var whole = LoadBinary(file)',
      '        .const LOAD = sid.location',
      '        .const OVER = LOAD + sid.size',
      '        .const SONG = sid.startSong',
      '        .const INITS = sid.init',
      '        .const PLAYS = sid.play',
      '        // a song of SidTracker\'s begins with two jumps, its init and its play, and its player\'s name (MSTRK). They are',
      '        // used: the .sid of one with samples has another init, which starts interrupts of its own, and no play',
      '        .var name = 0',
      '        .for (var i = 6; i < 10 && i < sid.size; i++) .eval name = name * 256 + sid.getData(i)',
      '        .const TRACKER = name == $4d535452',
      '        // the second SID\'s address is in the header from its version 3 on: $42 is $d420',
      '        .const SID = $d400',
      '        .const SID2 = whole.uget(5) < 3 || whole.uget($7a) == 0 ? 0 : $d000 + whole.uget($7a) * 16',
    ]),
    ...[
      '.const TUNE_INIT = TRACKER || INITS == 0 ? LOAD : INITS',
      '.const TUNE_PLAY = TRACKER ? LOAD + 3 : PLAYS',
      '.const LOOKS = SID2 != 0 && PLAYS != 0 && !(TRACKER && OVER > $a000)',
      '// where this code goes: it takes less than ROOM',
      '.const ROOM = LOOKS ? $b0 : $10',
      '.const CODE = LOAD < $a000 && OVER + ROOM > $a000 ? LOAD - ROOM : OVER',
    ].map(l => (tass ? l : `        ${l}`)),
    '',
    ...(tass ? ['* = LOAD', '        .binary \\file, music', '* = CODE'] : ['        * = LOAD "SID tune"', '        .fill sid.size, sid.getData(i)', '        * = CODE "SidTune"']),
    '',
    'start:  lda #(SONG == 0 ? 0 : SONG - 1)',
    'init:',
    when('!LOOKS'),
    '        jmp TUNE_INIT',
    end,
    when('LOOKS'),
    '        pha',
    '        php',
    '        sei',
    '        lda #0',
    '        sta two',
    '        ldx #$18               // both quiet while the second is looked for',
    'quiet:  sta SID,x',
    '        sta SID2,x',
    '        dex',
    '        bpl quiet',
    '        ldx #4                 // voice 3 held by its test bit is read as $ff with a pulse, and as something else with a',
    'look:   lda #$48               // sawtooth. Each SID is given one of them, then the other\'s: where there is one SID, it',
    '        sta SID + $12          // has what was written last at both addresses',
    '        lda #$28',
    '        sta SID2 + $12',
    '        ldy SID + $1b',
    '        iny',
    '        bne looked',
    '        ldy SID2 + $1b',
    '        iny',
    '        beq looked',
    '        lda #$48',
    '        sta SID2 + $12',
    '        lda #$28',
    '        sta SID + $12',
    '        ldy SID2 + $1b',
    '        iny',
    '        bne looked',
    '        ldy SID + $1b',
    '        iny',
    '        beq looked',
    '        dex',
    '        bne look',
    '        inc two',
    'looked: lda #0',
    '        sta SID + $12',
    '        sta SID2 + $12',
    '        ldy two',
    '        bne ready',
    '        ldy $01                // one SID: the RAM under it is made ready, silent and at full volume',
    '        tya',
    '        and #%11111011',
    '        sta $01',
    '        lda #0',
    '        ldx #$17',
    'clear:  sta SID,x',
    '        dex',
    '        bpl clear',
    '        lda #$0f',
    '        sta SID + $18',
    '        sty $01',
    'ready:  plp',
    '        pla',
    '        jmp TUNE_INIT',
    end,
    '',
    'play:',
    when('TUNE_PLAY == 0'),
    '        rts                    // (its init has started the interrupt that plays it)',
    end,
    when('TUNE_PLAY != 0 && !LOOKS'),
    '        jmp TUNE_PLAY',
    end,
    when('LOOKS'),
    '        lda two',
    '        beq alone',
    '        jmp TUNE_PLAY',
    'alone:  php',
    '        sei',
    '        lda $01',
    '        sta io + 1',
    '        and #%11111011         // the I/O out: the player writes to the RAM under it',
    '        sta $01',
    '        jsr TUNE_PLAY',
    'io:     ldy #$37',
    '        tya',
    '        and #%11111000',
    '        sta ram + 1',
    '        ldx #0',
    'ram:    lda #$30               // a register from the RAM',
    '        sta $01',
    '        lda SID,x',
    '        sty $01                // to the SID',
    '        sta SID,x',
    '        inx',
    '        cpx #$19',
    '        bne ram',
    '        plp',
    '        rts',
    end,
    '',
    `two:    .byte SID2 == 0 ? 0 : 1`,
    when('LOAD < $d000 && * > $d000'),
    tass ? '        .error "SidTune: ", \\file, " leaves no room under $d000 for the code after it"' : '        .error "SidTune: " + file + " leaves no room under $d000 for the code after it"',
    end,
    ...(tass ? ['* = here', '        .endm'] : ['        * = here', '}']),
  ].map(l => (tass && l.startsWith('//') ? `${rem}${l.slice(2)}` : l));
}

/** How a template's file names the hardware registers and KERNAL routines its code uses: as the project writes them
 *  (`hw`: names from include/c64-hardware.asm, names defined in the sources, or their addresses), and the names the
 *  program defines already (`have`), which the file must not define again (Kick Assembler and 64tass refuse a name
 *  defined twice). */
export interface AsmTemplateNaming { hw: Settings['hwInclude']; have?: (name: string) => boolean }

/** A template's file as it is added to a project */
export interface AsmTemplateFile {
  text: string;
  /** the hardware and KERNAL names its code uses (none with addresses) */
  names: string[];
  /** those it defines at its top: the program does not have them, and they do not come from include/c64-hardware.asm */
  defined: string[];
  /** the program is to import include/c64-hardware.asm for its names (the program has none of the include's names) */
  include: boolean;
  /** a name of include/c64-hardware.asm the program defines itself: importing the include would define it again, so the
   *  names it lacks are defined in the file instead */
  clash: string | null;
}

/** an instruction with an absolute address (Kick Assembler's syntax): its indent, mnemonic, address, what is added to it
 *  (the register of another sprite: `$d000 + 2 * FIRST`) and its index, comment */
const ABS_OPERAND = /^(\s+)([a-z]{3})\s+\$([0-9a-f]{4})((?: \+ [^,/]*[^,/\s])?(?:,[xy])?)\s*(\/\/.*)?$/;

/** the template's instructions with the hardware registers and KERNAL routines by name, and the names used. Only
 *  addresses past the zero page: a name defined after the code that uses it is assembled as an absolute address, which
 *  would make `bit $00` a cycle longer (the stable IRQ counts its cycles). */
function namedLines(lines: readonly string[]): { lines: string[]; used: Map<string, { addr: number; desc: string }> } {
  const used = new Map<string, { addr: number; desc: string }>();
  const out = lines.map(l => {
    const m = ABS_OPERAND.exec(l);
    if (!m) return l;
    const a = parseInt(m[3], 16), op = m[2];
    const hs = a >= 0x100 ? hwSymbol(a) : null;
    if (!hs || hs.mirror || ((op === 'jsr' || op === 'jmp') && !hs.sym.call)) return l;
    used.set(hs.sym.name, { addr: hs.sym.addr, desc: hs.sym.desc });
    const code = `${m[1]}${op} ${hs.text}${m[4]}`;
    if (!m[5]) return code;
    const col = l.indexOf('//');
    return `${code.length < col ? code.padEnd(col) : `${code} `}${m[5]}`;
  });
  return { lines: out, used };
}

/** A template's file in the language `lang`, with the settings given (missing: the template's own). For the music, the
 *  SID (its file's name and bytes; its header is read), for a viewer the picture; a problem with it is thrown. `naming`: the hardware registers and
 *  KERNAL routines by name (missing: their addresses, $d020 and $ea31). By name, the names come from
 *  include/c64-hardware.asm (`include`: for the program to import) when the project writes them so and the program has
 *  none of the include's names itself; else those the program lacks are defined at the file's top. */
export function asmTemplateFile(id: AsmTemplateId, lang: ScriptLang, values: Readonly<Record<string, number | string>> = {}, input?: AsmTemplateInput | null, naming?: AsmTemplateNaming): AsmTemplateFile {
  const t = ASM_TEMPLATES.find(x => x.id === id)!;
  let lines: string[];
  switch (id) {
    case 'raster': lines = rasterIrq(setting(t, values, 'line') as number); break;
    case 'stable': lines = stableIrq(setting(t, values, 'line') as number); break;
    case 'mux': lines = spriteMux(setting(t, values, 'sprites') as number); break;
    case 'scroller': lines = scroller(setting(t, values, 'row') as number, setting(t, values, 'text') as string); break;
    case 'music': {
      if (!input) throw new Error('Choose the SID whose music it plays');
      lines = music(input, setting(t, values, 'song') as number).lines;
      break;
    }
    case 'sidtune':
      if (!input) throw new Error('Choose the SID it plays');
      parsePsid(input.bytes);
      lines = sidTune(input.file, lang === '64tass');
      break;
    case 'spriteanim':
      if (!input) throw new Error('Choose the animation it plays');
      lines = spriteAnimTemplate(input.file, input.bytes, setting(t, values, 'at') as number, setting(t, values, 'sprite') as number, setting(t, values, 'screen') as number, lang === '64tass');
      break;
    default:
      if (!input) throw new Error('Choose the picture it shows');
      lines = pictureTemplate(id, input.file, input.bytes, setting(t, values, 'border') as number, irqOn);
  }
  let names: string[] = [], defined: string[] = [], include = false, clash: string | null = null;
  if (naming && naming.hw !== 'none') {
    const n = namedLines(lines), have = naming.have ?? (() => false);
    lines = n.lines; names = [...n.used.keys()];
    const missing = names.filter(x => !have(x));
    if (missing.length) {
      if (naming.hw === 'import') clash = [...hardwareNames()].find(have) ?? null;
      if (naming.hw === 'import' && !clash) include = true;
      else defined = [...missing].sort((x, y) => n.used.get(x)!.addr - n.used.get(y)!.addr);
    }
    if (defined.length) {
      // after the comment at the top: the names, as include/c64-hardware.asm writes them
      const at = lines.indexOf('') + 1;
      lines.splice(at, 0, `// the hardware registers and KERNAL routines it uses${clash ? ` (not from include/c64-hardware.asm: the program defines ${clash} itself)` : ''}`,
        ...defined.map(x => { const u = n.used.get(x)!; return `${`.label ${x.padEnd(18)} = ${h4(u.addr)}`.padEnd(36)}// ${u.desc}`; }), '');
    }
  }
  const text = `${(lang === '64tass' ? lines.map(toTass).flat() : lines).join('\n')}\n`;
  return { text, names, defined, include, clash };
}

/** A template's file in the language `lang` (asmTemplateFile's text). */
export function asmTemplateText(id: AsmTemplateId, lang: ScriptLang, values: Readonly<Record<string, number | string>> = {}, input?: AsmTemplateInput | null, naming?: AsmTemplateNaming): string {
  return asmTemplateFile(id, lang, values, input, naming).text;
}

/** what a template is in 64tass: its comments with ;, its constants with =, its text in screen codes, the binary, the loop */
export function toTass(line: string): string[] {
  const cut = line.indexOf('//');
  // (no // in the templates' strings)
  const code = cut < 0 ? line : line.slice(0, cut), cmt = cut < 0 ? '' : `;${line.slice(cut + 2)}`;
  const withCmt = (c: string) => (cmt ? (c.trim() ? `${c}${cmt}` : `${c}${cmt}`) : c);
  let m: RegExpExecArray | null;
  if ((m = /^\.(const|label)\s+(\w+)\s*=\s*(.*?)(\s*)$/.exec(code))) return [withCmt(`${m[2]} = ${m[3]}${m[4]}`)];
  if ((m = /^(\w+:\s*)\.text\s+(".*")\s*$/.exec(code))) return [`${m[1].trimEnd()}`, '        .enc "screen"', `        .text ${m[2]}`, '        .enc "none"'];
  if ((m = /^(\s*)\.import binary\s+(".*")\s*,\s*(.*)$/.exec(code))) return [withCmt(`${m[1]}.binary ${m[2]}, ${m[3].trim()}`)];
  if ((m = /^\*\s*=\s*(\S+)(\s+".*")?\s*$/.exec(code))) return [withCmt(`* = ${m[1]}`)];
  if ((m = /^(\s*)\.for \(var (\w+) = ([^;]+); ([^;]+); \2\+\+\) \{\s*$/.exec(code))) return [withCmt(`${m[1]}.for ${m[2]} := ${m[3]}, ${m[4]}, ${m[2]} += 1`)];
  if ((m = /^(\s*)\}\s*$/.exec(code))) return [withCmt(`${m[1]}.endfor`)];
  return [withCmt(code)];
}

const MNEMONICS = new Set(OPC.map(o => o.mn.toLowerCase()));
/** the mnemonic of the instruction on a line of a source (after its label, if any), and where it starts; null: none */
function instructionOn(line: string): { at: number } | null {
  const m = /^(\s*)(?:([A-Za-z_@!][\w.]*:?)(\s+))?([A-Za-z]{3})(?![\w:.])/.exec(line);
  if (m && !(m[2] && MNEMONICS.has(m[2].toLowerCase())) && MNEMONICS.has(m[4].toLowerCase())) return { at: m[0].length - 3 };
  const own = /^\s*([A-Za-z]{3})(?![\w:.])/.exec(line);
  return own && MNEMONICS.has(own[1].toLowerCase()) ? { at: own[0].length - 3 } : null;
}

/** Where a template's call goes when the caret is above all code (a program just opened: in its first comment, or on
 *  BasicUpstart2), where it would never run: first in the program. `entry`: the line (from 1) of the instruction it
 *  starts with, whose new lines come back; a label before the instruction keeps its place in front of the call. Null:
 *  there is code at the caret or above it, and the call goes there. */
export function asmStartCall(lines: readonly string[], caret: number, entry: number, init: string): string[] | null {
  if (caret >= entry || lines.slice(0, caret).some(l => instructionOn(l))) return null;
  const line = lines[entry - 1] ?? '', at = instructionOn(line)?.at;
  if (at == null) return null;
  const before = line.slice(0, at);
  return [`${before}jsr ${init}`, `${before.replace(/\S/g, ' ')}${line.slice(at)}`];
}

/** the SID's header read for the template's settings (its songs, the one it starts with), null when it is no SID */
export function asmTemplateSid(bytes: Uint8Array): PsidInfo | null {
  try { return parsePsid(bytes); } catch { return null; }
}
