/* Animations of sprites (spec 10.12, paint/sprite-anim.ts) for the tests of the macro that plays them (asm-sprite-anim.ts). */
import { newPaint, NONE, readSpriteAnim, spriteAnimOf, withCel, writeSpriteAnim, type PaintClip, type PaintDoc } from '../../src/paint';
import { asmTemplateText } from '../../src/asm-templates';
import type { ScriptLang, Vfs } from '../../src/types';
import { chance, dots, frames, over } from './paint-show';

/** the file of a picture's animation */
export function animFile(d: PaintDoc, layer?: string): Uint8Array {
  const a = spriteAnimOf(d, layer);
  if ('problem' in a) throw new Error(a.problem);
  return writeSpriteAnim(a);
}
export const infoOf = (b: Uint8Array) => { const i = readSpriteAnim(b); if (!i) throw new Error('it is no animation'); return i; };
/** an empty screen of characters, in the colours the program of the tests has */
export const empty = (more: Partial<PaintDoc> = {}): PaintDoc => ({ ...newPaint({ mode: 'text', name: 'hero', bg: 6, border: 14 }), ...more });
export const withClips = (d: PaintDoc, clips: readonly PaintClip[]): PaintDoc => ({ ...d, clips });

/** The animations the macro is tried with: every one of its tables there and not there. */
export function anims(): Record<string, PaintDoc> {
  const r = chance(21), again = (ids: readonly string[]) => (x: PaintDoc, f: number): PaintDoc => ids.reduce((n, id) => withCel(n, f, id, { px: dots(n, id, r) }), x);
  const walker = over(empty(), r, { x: 100, y: 60, cols: 2, rows: 2, mc: true });
  return {
    'one sprite with one picture': over(empty(), r, { x: 40, y: 30 }),
    'two by two, multicolour, with other pictures and colours in each frame': frames(walker, 4, 3, again(['l2'])),
    'one that moves, out over the left edge and down': frames(over(empty(), r, { x: 10, y: 20, cols: 2, wide: true }), 6, 2, (x, f) => withCel(x, f, 'l2', { px: x.frames[0].cels.l2.px, x: 10 - f * 9, y: 20 + f * 7 })),
    'over the ninth bit': frames(over(empty(), r, { x: 218, y: 90, cols: 3 }), 5, 2, (x, f) => withCel(x, f, 'l2', { px: x.frames[0].cels.l2.px, x: 218 + f * 5, y: 90 })),
    'two layers, the one in front hires, twice as high': frames(over(over(empty(), r, { x: 60, y: 40, cols: 2, mc: true, tall: true }), r, { x: 64, y: 44, tall: true }), 3, 4, again(['l2', 'l3'])),
    'a sprite that is not there in some frames': frames(over(empty(), r, { x: 60, y: 40, cols: 3 }), 4, 2, (x, f) => { const px = dots(x, 'l2', r), w = 72; for (let y = 0; y < 21; y++) px.fill(NONE, y * w + (f % 3) * 24, y * w + (f % 3) * 24 + 24); return withCel(x, f, 'l2', { px }); }),
    'eight sprites': frames(over(empty(), r, { x: 20, y: 120, cols: 4, rows: 2, mc: true }), 3, 2, again(['l2'])),
  };
}

/** a program with the macro: the KERNAL's screen, empty, and `each` called where the beam has left the picture, in a raster interrupt */
export function program(lang: ScriptLang, bytes: Uint8Array, o: { at?: number; sprite?: number; start?: readonly string[]; each?: readonly string[] } = {}): Vfs {
  const label = (n: string) => (lang === 'kickass' ? `${n}:` : n);
  return {
    'main.asm': ['* = $0810', label('main'), '        sei', '        lda #$93', '        jsr $ffd2', '        lda #6', '        sta $d021', '        lda #14', '        sta $d020', ...(o.start ?? ['jsr anim.start']).map(l => `        ${l}`),
      '        lda #$7f', '        sta $dc0d', '        lda $dc0d', '        lda #<irq', '        sta $0314', '        lda #>irq', '        sta $0315', '        lda #$fb', '        sta $d012', '        lda $d011', '        and #$7f', '        sta $d011', '        lda #1', '        sta $d01a', '        asl $d019', '        cli',
      label('wait'), '        jmp wait', label('irq'), '        asl $d019', ...(o.each ?? ['jsr anim.play']).map(l => `        ${l}`), '        jmp $ea81',
      lang === 'kickass' ? '#import "sprite_anim.asm"' : '        .include "sprite_anim.asm"', ''].join('\n'),
    'sprite_anim.asm': asmTemplateText('spriteanim', lang, { at: o.at ?? 0x3000, sprite: o.sprite ?? 0 }, { file: 'gfx/hero.msan', bytes }),
    'gfx/hero.msan': bytes,
  };
}
