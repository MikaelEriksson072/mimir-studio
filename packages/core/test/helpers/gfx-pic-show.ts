/* Programs that show a picture of characters or sprites from the blocks Insert block writes of it (spec 10.7): only its labels
 * and constants are used, so what is missing or wrong among them is seen on the screen. The same lines in both assemblers. */
import { asmBlockText } from '../../src/asm-blocks';
import { charPixels, convertChars, type CharMode, type CharPicture } from '../../src/c64/picture-chars';
import { convertSprites, matPixels, type SpriteMat } from '../../src/c64/picture-sprites';
import { gfxPicBytes, gfxPicMc, type GfxPic } from '../../src/gfx-pic';
import type { ScriptLang } from '../../src/types';
import { colourfulPicture } from './picture';

const W = 320, H = 200, LEFT = 24, LINE = 100;
export const charPic = (mode: CharMode, cols = 40, rows = 25): CharPicture => convertChars(colourfulPicture(), { mode, cols, rows, fit: 'stretch' }).pic;
export const rowMat = (hires: number, multi: number, cols: number): SpriteMat => convertSprites(colourfulPicture(), { cols, rows: 1, hires, multi, fit: 'stretch' }).mat;

/** its blocks at $2000, as lines or read from a file of the project */
const block = (p: GfxPic, lang: ScriptLang, file: string | null) => {
  const parts = {};
  return asmBlockText({ kind: p.kind === 'chars' ? 'charset' : 'sprite', lang, name: 'pic', bytes: gfxPicBytes(p, parts), pic: { of: p, parts }, mc: gfxPicMc(p), at: 0x2000, file: file ? { path: file, offset: 0 } : null }).text;
};
const start = (bg: string) => ['* = $0801', '.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00', '* = $080d', 'sei', `lda #${bg}`, 'sta $d020', 'sta $d021'];
/** rows of `cols` bytes copied to rows of 40 */
const copy = (from: string, to: string, cols: string, rows: string, n: number) => [
  `lda #<${from}`, 'sta $fb', `lda #>${from}`, 'sta $fc', `lda #<${to}`, 'sta $fd', `lda #>${to}`, 'sta $fe', `ldx #${rows}`,
  `row${n}:`, 'ldy #0', `cell${n}:`, 'lda ($fb),y', 'sta ($fd),y', 'iny', `cpy #${cols}`, `bne cell${n}`,
  'clc', 'lda $fb', `adc #${cols}`, 'sta $fb', 'bcc *+4', 'inc $fc', 'clc', 'lda $fd', 'adc #40', 'sta $fd', 'bcc *+4', 'inc $fe', 'dex', `bne row${n}`,
];
const code = (lines: string[]) => lines.map(l => (/^\*|:$/.test(l) ? l : `        ${l}`)).join('\n');

export function showProgram(p: GfxPic, lang: ScriptLang, file: string | null = null): string {
  if (p.kind === 'chars') {
    const { mode, cols, rows } = p.pic, all = cols === 40 && rows === 25, c = all ? '40' : 'pic_cols', r = all ? '25' : 'pic_rows';
    return `${code([...start('pic_screen_background'), 'ldx #0', 'clear:', ...[0x0400, 0x04fa, 0x05f4, 0x06ee].flatMap(a => ['lda #0', `sta $${a.toString(16).padStart(4, '0')},x`]), 'inx', 'cpx #250', 'bne clear',
      ...copy('pic_screen', '$0400', c, r, 1), ...copy('pic_screen_colors', '$d800', c, r, 2),
      ...(mode === 'multi' ? ['lda #pic_screen_bg1', 'sta $d022', 'lda #pic_screen_bg2', 'sta $d023', 'lda #$d8', 'sta $d016'] : []),
      ...(mode === 'ecm' ? ['lda #pic_screen_bg1', 'sta $d022', 'lda #pic_screen_bg2', 'sta $d023', 'lda #pic_screen_bg3', 'sta $d024', 'lda #$5b', 'sta $d011'] : []),
      'lda #$18', 'sta $d018', 'end:', 'jmp end'])}\n\n${block(p, lang, file)}`;
  }
  const m = p.mat, n = m.sprites.length / 64, hires = m.hires * m.cols;
  return `${code([...start('pic_bg'), 'ldx #0', 'txa', 'clear:', ...[0x0400, 0x0500, 0x0600, 0x06e8].map(a => `sta $${a.toString(16).padStart(4, '0')},x`), 'inx', 'bne clear', 'lda #$20', 'ldx #0', 'blank:', ...[0x0400, 0x04fa, 0x05f4, 0x06ee].map(a => `sta $${a.toString(16).padStart(4, '0')},x`), 'inx', 'cpx #250', 'bne blank',
    ...Array.from({ length: n }, (_, k) => [`lda #${LEFT + (k % m.cols) * 24}`, `sta $d0${(k * 2).toString(16).padStart(2, '0')}`, `lda #${LINE}`, `sta $d0${(k * 2 + 1).toString(16).padStart(2, '0')}`, `lda #${k < hires || !hires ? 'pic' : 'pic_multi'} / 64 + ${k < hires || !hires ? k : k - hires}`, `sta $07${(0xf8 + k).toString(16)}`, `lda pic_colors + ${k}`, `sta $d0${(0x27 + k).toString(16)}`]).flat(),
    ...(m.multi ? ['lda #pic_mc1', 'sta $d025', 'lda #pic_mc2', 'sta $d026'] : []),
    `lda #${((1 << n) - 1) & ~((1 << hires) - 1)}`, 'sta $d01c', 'lda #0', 'sta $d010', 'sta $d017', 'sta $d01b', 'sta $d01d', `lda #${(1 << n) - 1}`, 'sta $d015', 'end:', 'jmp end'])}\n\n${block(p, lang, file)}`;
}
/** the 320 × 200 pixels it shows inside the border, as the picture itself says they are */
export function shownScreen(p: GfxPic): Uint8Array {
  if (p.kind === 'chars') {
    const { cols, rows } = p.pic, px = charPixels(p.pic), one = charPixels({ ...p.pic, cols: 1, rows: 1, screen: new Uint8Array(1), color: new Uint8Array([0]) }), out = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) out[y * W + x] = x < cols * 8 && y < rows * 8 ? px[y * cols * 8 + x] : one[(y & 7) * 8 + (x & 7)];
    return out;
  }
  const m = p.mat, px = matPixels(m), out = new Uint8Array(W * H).fill(m.bg);
  // (a sprite is drawn from the line after its Y)
  for (let y = 0; y < 21; y++) for (let x = 0; x < m.cols * 24; x++) if (px[y * m.cols * 24 + x] >= 0) out[(LINE + 1 - 51 + y) * W + x] = px[y * m.cols * 24 + x];
  return out;
}
/** what is shown in the tests: each mode of characters, a small one too, and each mix of layers */
export const SHOWN: { name: string; pic: GfxPic }[] = [
  { name: 'hires characters', pic: { kind: 'chars', pic: charPic('hires') } }, { name: 'multicolour characters, 20 × 9', pic: { kind: 'chars', pic: charPic('multi', 20, 9) } }, { name: 'extended colour', pic: { kind: 'chars', pic: charPic('ecm') } },
  { name: 'sprites, a hires layer over a multicolour one', pic: { kind: 'sprites', mat: rowMat(1, 1, 4) } }, { name: 'sprites, multicolour', pic: { kind: 'sprites', mat: rowMat(0, 1, 8) } }, { name: 'sprites, hires', pic: { kind: 'sprites', mat: rowMat(2, 0, 4) } },
];
