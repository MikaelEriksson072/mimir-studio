/* =====================================================================
 * The template "Sprite animation macro" (spec 10.8): SpriteAnim, which plays an animation of sprites drawn in Paint from
 * the program's own code, and SpriteShapes, which puts its graphics in the memory. Both read the file Paint exports
 * (.msan, sprite-anim-file.ts) when the program is assembled, so that one exported again is in the next build.
 *
 * The code is the same in both languages; what reads the file is each one's own. Only what an animation needs is there:
 * tables of colours, of places and of which sprites are on when those are not the same in every frame.
 * ===================================================================== */
import { readSpriteAnim, SPRITE_ANIM_EXT, type SpriteAnimInfo } from './sprite-anim-file';

const plural = (n: number, of: string): string => `${n} ${of}${n === 1 ? '' : 's'}`;
const seconds = (ticks: number): string => `${Math.round(ticks * 2) / 100} s`;
/** a clip, as a comment has it: "1 Walk (8 steps, 0.64 s)" */
const clipLine = (a: SpriteAnimInfo, i: number): string => { const c = a.clips[i], n = c.last - c.first + 1; return `${i}  ${i ? c.name.replace(/[\u0000-\u001f]/g, ' ') : 'all the frames'} (${plural(n, 'step')}, ${seconds(a.ticks[i])}${c.once ? ', once' : ''})`; }; // eslint-disable-line no-control-regex

/** The template's file for the animation `bytes`, which the sources know as `path`: its graphics at `at`, in the sprites from
 *  `first` on, on the screen at `screen`. In Kick Assembler's syntax, but for what 64tass has of its own (`tass`). */
export function spriteAnimTemplate(path: string, bytes: Uint8Array, at: number, first: number, screen: number, tass: boolean): string[] {
  const a = readSpriteAnim(bytes), h4 = (n: number): string => `$${n.toString(16).padStart(4, '0')}`;
  if (!a) throw new Error(`${path} is no sprite animation: Paint makes one with Export… → Sprite animation (.${SPRITE_ANIM_EXT})`);
  // (what the macros would stop the build with is said before the file is there)
  const end = at + a.graphics * 64 - 1, low = at & 0x3fff;
  if (at & 63) throw new Error(`The graphics have to begin at a multiple of 64 ($40), and ${h4(at)} is none`);
  if (at >> 14 !== end >> 14 || end > 0xffff) throw new Error(`The graphics take ${h4(at)}-${h4(end)}, and the VIC sees only what is in one of its banks of 16 KB`);
  if (at >> 14 !== screen >> 14) throw new Error(`The VIC cannot see graphics at ${h4(at)} with the screen at ${h4(screen)}: both have to be in the same bank of 16 KB`);
  if (!(at & 0x4000) && low < 0x2000 && low + a.graphics * 64 > 0x1000) throw new Error(`The graphics take ${h4(at)}-${h4(end)}, and the VIC sees the characters' ROM at ${h4((at & 0xc000) + 0x1000)}-${h4((at & 0xc000) + 0x1fff)}`);
  if (screen & 0x3ff) throw new Error(`A screen begins at a multiple of 1024 ($400), and ${h4(screen)} is none`);
  if (first + a.sprites > 8) throw new Error(`It has ${plural(a.sprites, 'sprite')}: the first can be ${8 - a.sprites} at most`);

  const when = (c: string) => (tass ? `        .if ${c}` : `        .if (${c}) {`), fi = tass ? '        .endif' : '        }';
  const stop = (c: string, why: string): string[] => [when(c), `        .error "${why}"`, fi];
  /** an instruction whose operand is a table where the frames are not alike in `bit`, and else what they all have */
  const either = (bit: number, table: string, same: string): string[] => [when(`(CHANGES & ${bit}) != 0`), `        ${table}`, fi, when(`(CHANGES & ${bit}) == 0`), `        ${same}`, fi];
  /** the lines for each of the sprites */
  const each = (lines: readonly string[]): string[] => [tass ? '        .bfor nr := 0, nr < SPRITES, nr += 1' : '        .for (var nr = 0; nr < SPRITES; nr++) {', ...lines, tass ? '        .endfor' : '        }'];
  /** n bytes of the file from `from` on, each with `more`; `bit`: only where the frames are not alike in it (the label is there
   *  anyhow: one inside an .if is that .if's own in Kick Assembler) */
  const table = (name: string, n: string, from: string, more = (v: string): string => v, bit = 0): string[] => {
    const data = tass ? [`        .for i := 0, i < ${n}, i += 1`, `        .byte ${more(`whole[${from} + i]`)}`, '        .endfor'] : [`        .fill ${n}, ${more(`whole.uget(${from} + i)`)}`];
    return [`${name}:`, ...(bit ? [when(`(CHANGES & ${bit}) != 0`), ...data, fi] : data)];
  };
  const at8 = (i: string): string => (tass ? `whole[${i}]` : `whole.uget(${i})`), at16 = (i: number): string => `${at8(String(i))} + ${at8(String(i + 1))} * 256`;
  /** the numbers a macro has from the file: where what it needs is in it */
  const numbers = ['.const SPRITES = ' + at8('9'), '.const FRAMES = ' + at16(10), '.const STEPS = ' + at16(12), '.const CLIPS = ' + at16(14), '.const AT_SHAPES = 32 + 2 * STEPS + 3 * CLIPS'];
  /** a register of the sprites, those of other sprites left as they are */
  const register = (reg: string, from: number, what: string): string[] => [`        lda ${reg}`, '        and #$ff - MINE', `        ora #(${at8(String(from))} << FIRST) & $ff`, `        sta ${reg.padEnd(19)}// ${what}`];
  const call = (name: string, at: string, sprite: string, scr: string) => (tass ? `${name.padEnd(7)} .SpriteAnim "${path}", ${at}, ${sprite}, ${scr}` : `${`${name}:`.padEnd(7)} SpriteAnim("${path}", ${at}, ${sprite}, ${scr})`);

  return [
    '// An animation of sprites played from your own code, a frame at a time (Mimir\'s template): one drawn in Paint and saved',
    '// with Export, Sprite animation. Call anim.start once, and anim.play each frame, from an interrupt or a loop, where the',
    '// beam is not at the sprites:',
    '//   start  puts the sprites on, and plays all the frames',
    '//   play   puts them where xpos and ypos say, and goes on to the next frame when it is time',
    '//   clip   plays the clip in A, from its beginning. One that is played already goes on as it is',
    '//   stop   takes the sprites off; play does nothing until the next start',
    '//   xpos   two bytes, and ypos, one: where its upper left corner is, as the VIC counts (24, 50 is the screen\'s)',
    '//   ended  is 1 when a clip that is played once has been',
    '// They use A, X and Y, and nothing of the zero page.',
    '//',
    `// ${path}: ${plural(a.sprites, 'sprite')}, ${plural(a.frames, 'frame')}. Its clips, by the number that clip takes:`,
    ...a.clips.map((_, i) => `//   ${clipLine(a, i)}`),
    '//',
    '// It is read each time the program is built: save it from Paint again, and it is as it is there. Another animation is two',
    '// more lines of these, with numbers and a name of its own (hero: for hero.start, hero.play). One that two things move with',
    '// needs its graphics once, and a line of SpriteAnim for each.',
    '',
    `.const ANIM_AT = ${h4(at)}        // where its graphics go: a multiple of $40 in the VIC\'s bank, not at $1000-$1fff`,
    `.const ANIM_SPRITE = ${first}        // the first of the sprites it has (0-7): a lower one is in front`,
    `.const ANIM_SCREEN = ${h4(screen)}    // the screen: the sprites\' pointers are in its last bytes`,
    '',
    tass ? `        .SpriteShapes "${path}", ANIM_AT` : `        SpriteShapes("${path}", ANIM_AT)`,
    call('anim', 'ANIM_AT', 'ANIM_SPRITE', 'ANIM_SCREEN'),
    '',
    '// The animation\'s graphics, each of them once, where they are to be: nothing is put where this is called.',
    ...(tass ? ['SpriteShapes .macro file, at', 'here    = *', 'whole   = binary(\\file)', '.const WHERE = \\at'] : ['.macro SpriteShapes(file, at) {', '        .var here = *', '        .var whole = LoadBinary(file)', '        .const WHERE = at']),
    ...numbers, '.const COUNT = ' + at16(16), '.const AT_GRAPHICS = AT_SHAPES + 5 * SPRITES * FRAMES + FRAMES',
    ...stop('(WHERE & 63) != 0', 'SpriteShapes: the graphics have to begin at a multiple of 64 ($40)'),
    ...stop('(WHERE >> 14) != ((WHERE + COUNT * 64 - 1) >> 14)', 'SpriteShapes: the graphics go on into another of the VIC\'s banks of 16 KB'),
    ...stop('(WHERE & $4000) == 0 && (WHERE & $3fff) < $2000 && (WHERE & $3fff) + COUNT * 64 > $1000', 'SpriteShapes: the VIC sees the characters\' ROM at $1000-$1fff of this bank'),
    ...(tass ? ['* = WHERE', '        .binary \\file, AT_GRAPHICS, COUNT * 64', '* = here', '        .endm'] : ['        * = WHERE "Sprite graphics"', '        .fill COUNT * 64, whole.uget(AT_GRAPHICS + i)', '        * = here "SpriteAnim"', '}']),
    '',
    '// The code that plays it, where this is called. `at`: where SpriteShapes has put its graphics.',
    ...(tass ? ['SpriteAnim .macro file, at, sprite, screen', 'whole   = binary(\\file)', '.const WHERE = \\at', '.const FIRST = \\sprite', '.const PAGE = \\screen'] : ['.macro SpriteAnim(file, at, sprite, screen) {', '        .var whole = LoadBinary(file)', '        .const WHERE = at', '        .const FIRST = sprite', '        .const PAGE = screen']),
    ...numbers,
    '.const AT_COLOURS = AT_SHAPES + SPRITES * FRAMES',
    '.const AT_PLACES = AT_COLOURS + SPRITES * FRAMES',
    '.const AT_SEEN = AT_PLACES + 3 * SPRITES * FRAMES',
    `// what is not the same in every frame: 1 the colours, 2 the places, 4 which of the sprites are on`,
    `.const CHANGES = ${at8('18')}`,
    '// the bits of its sprites in the VIC\'s registers, and the number the VIC knows its first graphics by',
    '.const MINE = (((1 << SPRITES) - 1) << FIRST) & $ff',
    '.const BLOCK = (WHERE & $3fff) / 64',
    ...stop('FIRST + SPRITES > 8', 'SpriteAnim: it has more sprites than there are from this one on'),
    ...stop('(WHERE >> 14) != (PAGE >> 14)', 'SpriteAnim: the graphics and the screen have to be in the same of the VIC\'s banks of 16 KB'),
    '',
    'start:',
    '        php',
    '        sei',
    ...register('$d01c', 21, 'multicolour or hires'),
    ...register('$d01d', 22, 'twice as wide'),
    ...register('$d017', 23, 'twice as high'),
    ...register('$d01b', 24, 'behind the picture or in front of it'),
    when(`${at8('21')} != 0`),
    `        lda #${at8('19')}`,
    '        sta $d025              // the two colours multicolour sprites share',
    `        lda #${at8('20')}`,
    '        sta $d026',
    fi,
    when('(CHANGES & 1) == 0'),
    ...each([`        lda #${at8('AT_COLOURS + nr * FRAMES')}`, '        sta $d027 + FIRST + nr']),
    fi,
    '        lda #$ff',
    '        sta now                // (no clip is played: the first begins)',
    '        sta live',
    '        lda #0',
    '        jsr clip',
    '        jsr play',
    when('(CHANGES & 4) == 0'),
    '        lda $d015',
    '        ora #MINE',
    '        sta $d015              // on',
    fi,
    '        plp',
    '        rts',
    '',
    'stop:',
    '        php',
    '        sei',
    '        lda #0',
    '        sta live',
    '        lda $d015',
    '        and #$ff - MINE',
    '        sta $d015              // off',
    '        plp',
    '        rts',
    '',
    'clip:',
    '        cmp #CLIPS',
    '        bcs none               // (there is no such clip)',
    '        php',
    '        sei',
    '        cmp now',
    '        bne other',
    '        ldx ended',
    '        beq same               // it is played already',
    'other:',
    '        sta now',
    '        tax',
    '        lda firsts,x',
    '        sta step',
    '        tay',
    '        lda ticks,y',
    '        clc',
    '        adc #1                 // (play counts before it shows)',
    '        sta clock',
    '        lda #0',
    '        sta ended',
    'same:',
    '        plp',
    'none:',
    '        rts',
    '',
    'play:',
    '        lda live',
    '        bne going',
    '        rts',
    'going:',
    '        dec clock',
    '        bne show',
    '        ldx now                // the next step of the clip',
    '        ldy step',
    '        tya',
    '        cmp lasts,x',
    '        beq over',
    '        iny',
    '        bne next               // (always)',
    'over:',
    '        lda onces,x',
    '        beq again',
    '        sta ended              // played once: its last frame stays',
    '        inc clock',
    '        bne show               // (always)',
    'again:',
    '        ldy firsts,x',
    'next:',
    '        sty step',
    '        lda ticks,y',
    '        sta clock',
    'show:',
    '        ldx step',
    '        ldy frame,x            // the frame, which the tables go by',
    '        lda $d010',
    '        and #$ff - MINE',
    '        sta high',
    ...each([
      '        lda xpos',
      '        clc',
      ...either(2, 'adc places + 3 * nr * FRAMES,y', `adc #${at8('AT_PLACES + 3 * nr * FRAMES')}`),
      '        tax',
      '        lda xpos + 1',
      ...either(2, 'adc places + (3 * nr + 1) * FRAMES,y', `adc #${at8('AT_PLACES + (3 * nr + 1) * FRAMES')}`),
      '        bpl right',
      '        cpx #8                 // left of 0 the VIC goes on at 503: there is no 504 to 511',
      '        sbc #0',
      tass ? '        .rept 8' : '        .for (var k = 0; k < 8; k++) {',
      '        dex',
      tass ? '        .endrept' : '        }',
      'right:',
      '        stx $d000 + 2 * (FIRST + nr)',
      '        and #1',
      '        beq near',
      '        lda #1 << (FIRST + nr)',
      'near:',
      '        ora high',
      '        sta high',
      '        lda ypos',
      '        clc',
      ...either(2, 'adc places + (3 * nr + 2) * FRAMES,y', `adc #${at8('AT_PLACES + (3 * nr + 2) * FRAMES')}`),
      '        sta $d001 + 2 * (FIRST + nr)',
      '        lda shape + nr * FRAMES,y',
      '        sta PAGE + $3f8 + FIRST + nr',
      when('(CHANGES & 1) != 0'),
      '        lda colour + nr * FRAMES,y',
      '        sta $d027 + FIRST + nr',
      fi,
    ]),
    '        lda high',
    '        sta $d010              // the ninth bit of their X',
    when('(CHANGES & 4) != 0'),
    '        lda $d015',
    '        and #$ff - MINE',
    '        ora seen,y',
    '        sta $d015              // those that are on in this frame',
    fi,
    '        rts',
    '',
    `xpos:   .byte ${at8('25')}, ${at8('26')}`,
    `ypos:   .byte ${at8('27')}`,
    'ended:  .byte 0',
    'live:   .byte 0',
    'now:    .byte 0                // the clip, the step it is at, and how long that is shown still',
    'step:   .byte 0',
    'clock:  .byte 0',
    'high:   .byte 0',
    '// the steps: whose frame, and how long',
    ...table('frame', 'STEPS', '32'), ...table('ticks', 'STEPS', '32 + STEPS'),
    '// the clips: their first step, their last, and 1 for those that are played once',
    ...table('firsts', 'CLIPS', '32 + 2 * STEPS'), ...table('lasts', 'CLIPS', '32 + 2 * STEPS + CLIPS'), ...table('onces', 'CLIPS', '32 + 2 * STEPS + 2 * CLIPS'),
    '// the sprites, frame by frame',
    ...table('shape', 'SPRITES * FRAMES', 'AT_SHAPES', v => `(BLOCK + ${v}) & $ff`),
    ...table('colour', 'SPRITES * FRAMES', 'AT_COLOURS', undefined, 1),
    ...table('places', '3 * SPRITES * FRAMES', 'AT_PLACES', undefined, 2),
    ...table('seen', 'FRAMES', 'AT_SEEN', v => `(${v} << FIRST) & $ff`, 4),
    tass ? '        .endm' : '}',
  ].map(l => (tass ? l : l.startsWith('.const ') && !l.startsWith('.const ANIM_') ? `        ${l}` : l));
}
