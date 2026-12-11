/* The debugger's live code as text (spec 13.2c, Spara markerad levande kod): the lines selected, as source that builds
 * back to the machine's bytes and as the debugger shows them. */
import { describe, expect, it } from 'vitest';
import { assemble, assembleTass, liveBytes, liveLines, liveListing, liveRangeText, liveSource, LIVE_CODE, LIVE_DATA, type LiveListed } from '../src';

const AT = 0x6b22;
/** the routine as the machine has it at $6b22 */
const BYTES = [
  0xa2, 0x18,       // 6b22 ldx #$18
  0xbd, 0x00, 0x3b, // 6b24 lda $3b00,x
  0x8d, 0x20, 0xd0, // 6b27 sta $d020
  0xa5, 0xfb,       // 6b2a lda $fb
  0xad, 0xfb, 0x00, // 6b2c lda $00fb (absolute, in the zero page)
  0xf0, 0x46,       // 6b2f beq $6b77 (out of the lines)
  0xca,             // 6b31 dex
  0xd0, 0xf0,       // 6b32 bne $6b24
  0x4c, 0x22, 0x6b, // 6b34 jmp $6b22
  0x02,             // 6b37 jam
  0x80, 0x18,       // 6b38 nop #$18 (undocumented)
  0x01, 0x02, 0x03, // 6b3a data
  0x6c, 0x34, 0x6b, // 6b3d jmp ($6b34)
  0x91, 0xfd,       // 6b40 sta ($fd),y
  0x60,             // 6b42 rts
];
const END = AT + BYTES.length;
const peek = (a: number) => (a >= AT && a < END ? BYTES[a - AT] : 0);
const NAMES = new Map<number, string>([[0xd020, 'VIC_BORDER_COLOR'], [0xfb, 'ptr'], [AT, 'start_fx'], [0x6b77, 'done'], [0x3b00, 'lda']]);
const listed = (a: number): LiveListed => (a >= 0x6b3a && a < 0x6b3d ? LIVE_DATA : a === 0x6b3d ? LIVE_CODE : 0);
const lines = () => liveLines(peek, null, AT, AT, END, NAMES, listed);
const built = (r: { mem: Uint8Array; errors: { msg: string }[] }) => { expect(r.errors.map(e => e.msg)).toEqual([]); return [...r.mem.subarray(AT, END)]; };

describe('the live code as source', () => {
  it('builds back to the machine\'s bytes in Kick Assembler', () => {
    const src = liveSource(lines(), { origin: true, names: NAMES, head: 'Live code' });
    expect(built(assemble({ 'a.asm': src.join('\n') }, 'a.asm'))).toEqual(BYTES);
    expect(src[0]).toBe('// Live code');
    // the names of addresses outside the lines are defined above the code, the zero page's first
    expect(src.slice(1, 5)).toEqual(['.label ptr = $fb', '.label done = $6b77', '.label VIC_BORDER_COLOR = $d020', '']);
    expect(src[5]).toBe('        * = $6b22');
    // a line with a name has it as its label, a place the lines go to a made one
    expect(src).toContain('start_fx:');
    expect(src).toContain('l6b24:  lda $3b00,x');
    expect(src).toContain('        sta VIC_BORDER_COLOR');
    expect(src).toContain('        lda ptr');
    expect(src).toContain('        lda.abs ptr');
    expect(src).toContain('        beq done');
    expect(src).toContain('        bne l6b24');
    expect(src).toContain('l6b34:  jmp start_fx');
    expect(src).toContain('        .byte $01, $02, $03');
    expect(src).toContain('        jmp (l6b34)');
    // (a mnemonic is no name: `lda` stays a number)
    expect(src.join('\n')).not.toMatch(/label lda\b/);
  });

  it('builds back to the machine\'s bytes in 64tass', () => {
    const src = liveSource(lines(), { origin: true, names: NAMES, lang: '64tass', head: 'Live code' });
    expect(built(assembleTass({ 'a.asm': src.join('\n') }, 'a.asm'))).toEqual(BYTES);
    expect(src[0]).toBe('; Live code');
    expect(src).toContain('ptr = $fb');
    expect(src).toContain('        lda @w ptr');
  });

  it('writes what the assembler has no mnemonic for as bytes, with the instruction said', () => {
    const src = liveSource(lines(), { origin: true });
    expect(src.find(l => l.includes('.byte $02'))).toMatch(/^ {8}\.byte \$02 {2}\/\/ /);
    // without names every address is a number, and a place in the lines still a label
    expect(src).toContain('        sta $d020');
    expect(src).toContain('        lda.abs $00fb');
    expect(src).toContain('        beq $6b77');
    expect(src).toContain('l6b22:  ldx #$18');
    expect(built(assemble({ 'a.asm': src.join('\n') }, 'a.asm'))).toEqual(BYTES);
  });

  it('is a piece without its address when no origin is asked for, and a gap starts at its own', () => {
    const all = lines();
    const piece = liveSource(all.slice(0, 3), { names: NAMES });
    expect(piece.some(l => l.includes('* ='))).toBe(false);
    expect(piece[piece.length - 1]).toBe('        sta VIC_BORDER_COLOR');
    const gap = liveSource([all[0], all[all.length - 1]], {});
    expect(gap).toEqual(['        ldx #$18', '        * = $6b42', '        rts']);
    expect(liveSource([], { origin: true, head: 'x' })).toEqual([]);
  });
});

describe('the live code as it is shown', () => {
  it('has the address, all the bytes and the instruction in columns', () => {
    const all = lines(), text = liveListing(all, { names: NAMES, head: 'Live code $6b22-$6b42' });
    expect(text.slice(0, 4)).toEqual(['Live code $6b22-$6b42', '', '                start_fx:', '6b22  a2 18     ldx #$18']);
    expect(text).toContain('6b27  8d 20 d0  sta VIC_BORDER_COLOR');
    expect(text).toContain('6b3a  01 02 03  .byte $01, $02, $03');
    expect(liveListing(all.slice(1, 2))).toEqual(['6b24  bd 00 3b  lda lda,x']);
    expect(liveBytes(all)).toBe(BYTES.length);
    expect(liveRangeText(all)).toBe('$6b22-$6b42');
    expect(liveRangeText(all.slice(-1))).toBe('$6b42');
  });
});
