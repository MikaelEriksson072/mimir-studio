/* Loaders (analyze/loaders.ts): each known loader by its own code, taken from its source (Spindle 3.1 stage1.s, Spindle
 * 2.3's spin.exe, Krill's loader v194 hal-c64-c128.inc and install.s, Bitfire resident.asm, Sparkle sl.asm, Covert Bitops
 * loader v3 loader.s); the Action Replay's fastload, Warp*25 and tape loaders, Novaload, the Super Snapshot's turbo and
 * disk copier and the split freeze loader, by what their code does (written here from the cartridges' ROMs and the files
 * they save, a few instructions each); TurboDisk, SSI's fast loader and Kwik-Load by the code of the files games load
 * (Silent Service's FAST.PRG, Champions of Krynn's FASTL.O and PIC64, Alien's ALI3); US Gold's disk protection, which has the
 * DOS run sector 5/5 by its boot's plain start and by the stage cracks keep (Italy 1990's BOOT, 1943); the Software Turbo by
 * its receive and its drive code's send (the MENU of Firebird's two-game disks, Heartland's A); Interplay's sector loader
 * (Bard's Tale III's 2.0, Borrowed Time's 1.0), Chessmaster 2000's boot and copy protection and the Kwik sector routines
 * (KWIKBASROT.O, Chessmaster's pages from track 19) and SubLogic's disk routines (Flight Simulator II's boot file and
 * its pages from track 1) by the bytes of their own code, and so the loaders and protections of single titles (the
 * escape-byte file loader, The Speed Rumbler's, GMA's, Magnetic Scrolls', Livesay's, Infocom's first interpreter,
 * K. Pickell's, Vampire's Empire's and Data Duplication's protections, Westwood's loader in Hillsfar); other disk loaders by drive
 * code, drive commands and a receive loop; tape and KERNAL loading; and the marks in the source. The programs below are
 * those loops (illegal opcodes as .byte), with a BASIC start that reaches them where the loader is called. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze, createProject, demoProject, makeCrt, makeShowcase, openC64File, openCartridge, parsePrg, readTape, render, verify, type LoaderFinding, type ProjectInput } from '../src';
import { fromSource, snapshotOf } from './helpers/programs';

const BASIC = '.pc = $0801\n.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00\n.pc = $080d\n';
const project = (src: string): ProjectInput => ({ name: 'loader', files: [fromSource('loader.prg', BASIC + src)] });
const loaders = (src: string): LoaderFinding[] => analyze(project(src)).loaders;
const ids = (src: string) => loaders(src).map(l => `${l.id}${l.sure === 'likely' ? '?' : ''}`);

const SPINDLE3 = ` jsr $0200
 rts
.pc = $0200
 lda #$18
 .byte $80,$01
 cmp #$38
 beq done
 sta $dd00
check: bit $dd00
 bmi xfer
 bvc check
done: rts
xfer: eor #$28
 sta $dd00
 ldx #8
recvloop: ora $00
 lsr
 lsr
 eor $dd00
 .byte $8f,$00,$dd
 lsr
 lsr
 iny
 sty store+1
 ora $dd00
 stx $dd00
 lsr
 lsr
 sta last+1
 lda #$c0
 and $dd00
 sta $dd00
last: ora #0
store: sta $0300
 lda $dd00
 stx $dd00
 bcc recvloop
 rts
`;

const KRILL = ` jsr getloop
 rts
.pc = $0300
getloop: lsr
 lsr
 ldx #$37
 ora $dcc9,x
 stx $dd02
 ror
 ror
 ldx #$3f
 .byte $8f
 .word merge+1
 and $dd00
 stx $dd02
merge: ora #$00
 sta $1000,y
 .byte $a7,$fb
 adc $dd00
 stx $dd02
 iny
 beq out
 lsr
 lsr
 ldx #$3f
 ora $dd00
 stx $dd02
 jmp getloop
out: rts
.pc = $2000
 .byte $4d,$2d,$45,$0b,$02,$4b,$52,$49,$4c,$4c,$2e
`;

const BITFIRE = ` jsr gloop
 rts
.pc = $0300
gloop: lsr
 lsr
 ldx $02
 ora $dd00
 stx $dd02
 ror
 ror
 ldx #$3f
 .byte $8f
 .word nibble+1
 and $dd00
 stx $dd02
nibble: ora #$00
 sta $b00b,y
 adc $dd00
 stx $dd02
 lsr
 lsr
 dey
 cpy #$01
 ldx #$3f
 ora $dd00
 stx $dd02
 bcs gloop
 rts
`;

const SPARKLE = ` jsr rcv
 rts
.pc = $0160
rcv: lda $dd00
 sty $dd00
 lsr
 lsr
 dex
 nop
 ldy #$c0
 ora $dd00
 sty $dd00
 lsr
 lsr
 cpx #$af
 beq chg
 ldy #$08
 ora $dd00
 sty $dd00
 lsr
 lsr
 sta lastbits+1
 lda #$c0
 and $dd00
 sta $dd00
lastbits: ora #$00
 sta $0300,x
 bvc rcv
chg: rts
`;

const COVERT = ` jsr fill
 rts
.pc = $0400
fill: bit $dd00
 bpl fill
wait: lda $d011
 clc
 sbc $d012
 and #$07
 beq wait
 lda #$10
 ora $dd00
 sta $dd00
 and #$03
 sta eor+1
 sta $dd00
 lda $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 cli
eor: eor #$00
 sta $0500,x
 rts
.pc = $2000
 .byte $20,$04,$04,$57,$2d,$4d,$04,$5b,$45,$2d,$4d
`;

/** a fast loader of no known kind: an installer, its drive code, the M-W/M-E commands and a 1-bit receive loop */
const OTHER = ` jsr install
 jsr receive
 rts
install: lda #8
 jsr $ffb1
 lda #$6f
 jsr $ff93
 ldx #0
send: lda mw,x
 jsr $ffa8
 inx
 cpx #6
 bne send
 jsr $ffae
 rts
receive: ldx #8
bit: lda $dd00
 asl
 ror $02
 lda $dd00
 lda $dd00
 lda $dd00
 dex
 bne bit
 rts
mw: .byte $4d,$2d,$57,$00,$05,$20
me: .byte $4d,$2d,$45,$00,$05
.pc = $3000
 sei
 lda $1800
 and #$04
 bne *-5
 lda #$08
 sta $1800
 lda $1c00
 ora #$04
 sta $1c00
 clv
 .byte $50,$fe
 lda $1c01
 sta $0300
 clv
 .byte $50,$fe
 lda $1c01
 sta $0301
 lda #$00
 sta $1800
 rts
`;

describe('loaders', () => {
  it('know Spindle 3 by its resident page and receive loop (eor $dd00 / sax $dd00)', () => {
    const [l] = loaders(SPINDLE3);
    expect(l).toMatchObject({ id: 'spindle', name: 'Spindle (lft)', sure: 'match' });
    expect(l.parts[0]).toMatchObject({ start: 0x0200, end: 0x0300, role: 'resident', what: 'resident page (jsr here to load the next part)' });
  });

  it('know Spindle 2 by its two resident pages at $0c00 and its table-driven loop', () => {
    const [l] = loaders(' jsr $0c90\n rts\n.pc = $0c90\n ldy $f6\n ldx $dd00\n sty $dd00\n eor $0c00,x\n ldy #8\n ldx $dd00\n sty $dd00\n eor $0c00,x\n rts\n');
    expect(l).toMatchObject({ id: 'spindle', parts: [{ start: 0x0c00, end: 0x0e00, role: 'resident' }] });
    expect(l.parts[0].what).toMatch(/^Spindle 2 receive loop/);
  });

  it("know Krill's loader by its receive loop, and its installer by its name next to M-E", () => {
    const [l] = loaders(KRILL);
    expect(l).toMatchObject({ id: 'krill', name: "Krill's loader (Krill/Plush)", sure: 'match' });
    expect(l.parts.map(p => p.role)).toEqual(['resident', 'command', 'text']);
    // the installer on its own: "M-E" $020b "KRILL."
    const inst = loaders(' rts\n.pc = $2000\n .byte $4d,$2d,$45,$0b,$02,$4b,$52,$49,$4c,$4c,$2e\n');
    expect(inst.map(x => [x.id, x.parts.map(p => p.role)])).toEqual([['krill', ['command', 'text']]]);
    // the name alone is any text
    expect(loaders(' rts\n.pc = $2000\n .byte $4b,$52,$49,$4c,$4c,$2e\n')).toEqual([]);
  });

  it('know Sparkle in the stack of a snapshot, which opens from $0200 without it', () => {
    // a later Sparkle: inx for dex, ora #$01 for ora #$00
    const later = SPARKLE.replace(' dex\n', ' inx\n').replace('lastbits: ora #$00', 'lastbits: ora #$01');
    expect(ids(later)).toEqual(['sparkle']);
    const vsf = snapshotOf(`.pc = $c000\n jsr $0160\n jmp $c000\n${later.replace(' jsr rcv\n rts\n', '')}`, 0xc000);
    const open = (zeroPage: boolean) => { const o = openC64File('s.vsf', vsf, { zeroPage }); return analyze({ name: 's', files: [o], entries: o.entries }).loaders; };
    const [out] = open(false);
    expect(out).toMatchObject({ id: 'sparkle', sure: 'match' });
    expect(out.parts).toEqual([{ start: 0x0160, end: 0x0193, role: 'resident', what: 'receive loop (lda $dd00 / sty $dd00), in the stack, which this snapshot is opened without', outside: true }]);
    // opened with the zero page and the stack, the loop is in the listing like any part
    const [inside] = open(true);
    expect(inside.parts.map(p => [p.start, p.role, !!p.outside])).toEqual([[0x0160, 'resident', false]]);
  });

  it('know Sparkle by its loop and by its block unpacker at $0200, which a part saved from $0200 keeps alone', () => {
    // Memento Mori's: inx, ldy #$00
    expect(ids(SPARKLE.replace(' dex\n', ' inx\n').replace(' ldy #$c0\n', ' ldy #$00\n'))).toEqual(['sparkle']);
    // the unpacker reads an item byte from the block at $0300: 0 ends the block, from $f8 a command, else a match
    const unpacker = loaders(` jsr $0200
 rts
.pc = $0200
item: lda $0300,x
 beq next
 cmp #$f8
 bcs cmd
 lsr
 .byte $4b,$fe
 tay
 eor #$ff
 adc $02
next: rts
cmd: rts
`);
    expect(unpacker.map(l => [l.id, l.sure, l.parts.map(p => p.what)])).toEqual([['sparkle', 'match', ['block unpacker (an item byte from the block at $0300: 0 ends the block, $f8 0 the bundle, $fc gives a new address)']]]);
    // All Hallows Eve's: from $80 a near copy, its length in bits 2-6
    const later = loaders(` jsr $0232
 rts
.pc = $0232
 lda $0300,x
 bpl done
 sty $0255
 .byte $4b,$7c
 lsr
 cmp #$02
done: rts
`);
    expect(later.map(l => [l.id, l.parts.map(p => p.what)])).toEqual([['sparkle', ['block unpacker (an item byte from the block at $0300: 0 ends the block, from $80 a near copy, $84 0 the bundle, $80 a new address)']]]);
  });

  it('know Bitfire, Sparkle and the Covert Bitops loader by their loops', () => {
    expect(ids(BITFIRE)).toEqual(['bitfire']);
    expect(ids(SPARKLE)).toEqual(['sparkle']);
    const covert = loaders(COVERT);
    expect(covert.map(l => l.id)).toEqual(['covert']);
    expect(covert[0].parts.map(p => [p.role, p.what])).toEqual([
      ['resident', 'receive loop (waits for no badline, then lda $dd00 / lsr / lsr / eor $dd00 …)'],
      ['command', 'drive commands M-W (32 bytes at a time) and M-E, stored backwards: its installer sends them from the end'],
    ]);
    // the installer's commands alone, as Hessian and Steel Ranger keep them (their receive loop is another)
    expect(ids(' rts\n.pc = $2000\n .byte $20,$05,$00,$57,$2d,$4d,$06,$61,$45,$2d,$4d\n')).toEqual(['covert']);
    // version 2 (2.05 to 2.29, and 3.02 on): lda $dd00 / ora #$10; version 2's installer keeps M-W and M-E backwards
    const v2 = loaders(' jsr fill\n rts\n.pc = $0400\nfill: lda $d011\n clc\n sbc $d012\n and #$07\n beq fill\n lda $dd00\n ora #$10\n sta $dd00\n rts\n'
      + 'cmds: .byte $20,$00,$00,$57,$2d,$4d,$05,$00,$45,$2d,$4d\n');
    expect(v2.map(l => l.id)).toEqual(['covert']);
    expect(v2[0].parts.map(p => [p.role, p.what])).toEqual([
      ['resident', 'receive loop (waits for no badline, pulls CLK with lda $dd00 / ora #$10, then lda $dd00 / lsr / lsr / eor $dd00 …)'],
      ['command', "drive commands M-W (32 bytes at a time) and M-E $0500, stored backwards: version 2's installer sends them from the end"],
    ]);
    // a backwards M-W alone is other loaders' too: Jingle Disk's FLOAD3.EXE (Thoughtware) keeps 1F 06 00 "W-M" and sends
    // it from its end, and is a fast loader of no known kind
    const jingle = loaders(OTHER.replace('mw: .byte $4d,$2d,$57,$00,$05,$20\n', 'mw: .byte $1f,$06,$00,$57,$2d,$4d\n'));
    expect(jingle.map(l => l.id)).toEqual(['fastloader']);
    expect(jingle[0].parts.map(p => p.what)).toContain('drive command M-W $0600, stored backwards (sent from its end)');
    // nor is the pair with another length or address: old builds of Krill's loader keep 23 03 00 "W-M" 03 00 "E-M"
    expect(ids(OTHER.replace('mw: .byte $4d,$2d,$57,$00,$05,$20\n', 'mw: .byte $23,$03,$00,$57,$2d,$4d,$03,$00,$45,$2d,$4d\n'))).not.toContain('covert');
    expect(ids(OTHER.replace('mw: .byte $4d,$2d,$57,$00,$05,$20\n', 'mw: .byte $20,$03,$00,$57,$2d,$4d,$03,$00,$45,$2d,$4d\n'))).not.toContain('covert');
    // the classic loop alone is many loaders'
    const classic =loaders(' jsr r\n rts\nr: lda $dd00\n lsr\n lsr\n eor $dd00\n lsr\n lsr\n eor $dd00\n lsr\n lsr\n eor $dd00\n rts\n');
    expect(classic.map(l => `${l.id}${l.sure}`)).toEqual(['fastloaderlikely']);
    expect(classic[0].parts[0].what).toMatch(/^receive loop: the classic 2-bit loop .* as in the Covert Bitops loader and many older loaders$/);
  });

  it("know DLoC's loader (Six, Halloween 2026) by its receive loop, its table of jumps and its drive code", () => {
    // written here from the demo's resident part at $fc00 and its drive code (its source is not public)
    const dloc = loaders(` jsr $fc00
 rts
.pc = $fc00
 jmp load
 jmp open
 jmp read
 jmp unpack
 jmp $fbe8
 jmp $fbeb
load: sei
 sta name_len
 stx name_lo
 sty name_hi
 tay
 beq open
open: rts
read: lda $9f
 sta $dd00
 jsr wait
 nop
 nop
 nop
 lda $dd00
 ldx $9e
 stx $dd00
 and #$c0
 sta $93
 rts
unpack: rts
wait: rts
name_len: .byte 0
name_lo: .byte 0
name_hi: .byte 0
.pc = $3b00
drive: .byte $bd,$c1,$07,$2c,$00,$18,$10,$fb,$8d,$00,$18,$bd,$d1,$07,$2c,$00,$18,$30,$fb,$8d,$00,$18,$60
`);
    expect(dloc.map(l => l.id)).toEqual(['dloc']);
    expect(dloc[0].parts.map(p => [p.role, p.what])).toEqual([
      ['drivecode', 'code for the 1541: it sends a byte as two nibbles from a table, each as two bit pairs while ATN turns'],
      ['resident', "its table of jumps (load and start, open, read, unpack, and two calls of the program), then the load: A the name's length, X/Y the name"],
    ]);
  });

  it("know version 146 of Krill's loader by its installer's version text (GoatLight's boot)", () => {
    // "Krill's Loader, version 146" in PETSCII upper and lower case
    const text = [0xcb, 0x52, 0x49, 0x4c, 0x4c, 0x27, 0x53, 0x20, 0xcc, 0x4f, 0x41, 0x44, 0x45, 0x52, 0x2c, 0x20, 0x56, 0x45, 0x52, 0x53, 0x49, 0x4f, 0x4e, 0x20, 0x31, 0x34, 0x36];
    const found = loaders(` rts\nversion: .byte ${text.map(b => `$${b.toString(16)}`).join(',')}\n`);
    expect(found.map(l => [l.id, l.parts.map(p => p.role)])).toEqual([['krill', ['install']]]);
  });

  it('find any other fast loader by its drive code, drive commands, installer and receive loop', () => {
    const [l] = loaders(OTHER);
    expect(l).toMatchObject({ id: 'fastloader', name: 'A fast loader (not one of the known ones)', sure: 'likely' });
    const by = (role: string) => l.parts.filter(p => p.role === role);
    expect(by('drivecode')).toEqual([expect.objectContaining({ start: 0x3000 })]);
    expect(by('command').map(p => p.what)).toEqual(['drive command M-W $0500, 32 bytes into the drive', 'drive command M-E $0500: starts the code there in the drive']);
    expect(by('install')[0].what).toBe('talks to the drive through the KERNAL (LISTEN, SECOND, CIOUT, UNLSN): sends the drive code and its commands');
    expect(by('resident')[0].what).toBe('receive loop: reads the serial bus at $dd00 4 times (1-bit)');
  });

  it('know a tape turbo loader and the KERNAL LOAD', () => {
    expect(ids(' jsr t\n rts\nt: lda #$90\n sta $dc0d\nw: lda $dc0d\n and #$10\n beq w\n lda $dc04\n ldx #$19\n stx $dc0e\n rts\n')).toEqual(['tape?']);
    expect(loaders(' lda #1\n ldx #8\n ldy #1\n jsr $ffba\n lda #0\n jsr $ffd5\n rts\n')).toEqual([expect.objectContaining({ id: 'kernal', name: 'KERNAL LOAD', parts: [expect.objectContaining({ role: 'kernal' })] })]);
  });

  it('find nothing in programs without a loader (a VIC bank switch reads $dd00 once)', () => {
    expect(analyze(demoProject()).loaders).toEqual([]);
    const s = makeShowcase();
    expect(analyze({ name: 's', files: [parsePrg(s.name, s.prg)] }).loaders).toEqual([]);
    expect(loaders(' lda $dd00\n and #$fc\n ora #$02\n sta $dd00\n rts\n')).toEqual([]);
  });

  it('mark the parts in the source, above the line where each starts and ends, and still build byte-exact', () => {
    const p = project(OTHER);
    const A = analyze(p), R = render(A, p);
    expect(verify(A, R).ok).toBe(true);
    const text = R.files['loader.asm'] as string;
    expect(text).toContain('// loader found by Mimir Studio (the ==== lines mark their parts):\n//   A fast loader (not one of the known ones) (by its traits): reads the serial bus at $dd00 4 times (1-bit)\n');
    expect(text).toMatch(/\/\/ ==== A fast loader \(not one of the known ones\): drive command M-W \$0500, 32 bytes into the drive ====\n(\w+:\n)? +\.byte \$4d, \$2d, \$57/);
    expect(text).toContain('// ==== A fast loader (not one of the known ones): code for the 1541:');
    expect(text).toContain('// ==== end of A fast loader (not one of the known ones): its installer ====');
    // the marks are listing lines of their own
    expect(R.lines.filter(l => l.k === 'cmt' && l.mark).length).toBeGreaterThanOrEqual(6);
  });
});

/* The Action Replay (Datel). Its fastload receives a byte on a line with no badline; it keeps the code it copies to the
 * stack page and to the drive in its ROM, which is data there. */
const AR_GETBYTE = `getbyte: ldx $a9
wait: bit $dd00
 bvc wait
 sec
line: lda $d012
 sbc $aa
 bcc go
 and #$07
 beq line
go: lda $a8
 sta $dd00
 lda $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 stx $dd00
 eor $a8
 rts
`;
const AR_FASTLOAD = ` jsr getbyte
 rts
${AR_GETBYTE}.pc = $2000
stack: .byte $a9,$23,$8d,$00,$de,$b9,$00,$02,$91,$0f,$c8,$d0,$f8
.pc = $2100
drive: .byte $78,$20,$8f,$01,$a9,$7a,$8d,$02,$18,$20,$e9,$f5,$20,$62,$01,$4c,$00,$03
`;
/** the loader file it saves with a Warp*25 backup: three bytes a round onto the stack, decoded with eor #$f9 */
const AR_WARP = ` jsr recv
 jsr getbyte
 rts
recv: ldy #$50
loop: lda $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 pha
 lda $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 lsr
 lsr
 eor $dd00
 pha
 dey
 bpl loop
 ldy #$f0
 inc $01
store: pla
 eor #$f9
 dey
 sta ($ae),y
 bne store
 dec $01
 rts
${AR_GETBYTE}.pc = $2000
 .text "B-E 2 0 18 6"
`;
const B_E = ' rts\n.pc = $2000\n .byte $42,$2d,$45,$20,$32,$20,$30,$20,$31,$38,$20,$36\n';
/** a turbo or superturbo backup's loader, in the tape header at $0351 */
const AR_TAPE = `.pc = $0351
 lda #$0b
 sta $d011
 lda #$05
 sta $01
 sta $c0
d: dey
 bne d
 dex
 bne d
sync: jsr bit
 bcs sync
 jsr byte
 cmp #$52
 bne sync
 jsr byte
 cmp #$42
 bne sync
 rts
byte: lda #$80
 sta $b6
b: jsr bit
 ror $b6
 bcc b
 lda $b6
 rts
bit: lda #$10
w: bit $dc0d
 beq w
 lda $dd0d
 stx $dd0f
 lsr
 lsr
 inc $d020
 rts
`;
/** a bit as Turbo Tape 250's format has it (CIA2's timer B); the Action Replay 7.2 flashes the volume and the border with it */
const TT250 = (flash: boolean) => ` jsr bit
 rts
bit: lda #$10
w: bit $dc0d
 beq w
 lda $dd0d
 stx $dd07
 pha
 lda #$19
 sta $dd0f
 pla
${flash ? ' sta $d418\n sta $d020\n' : ''} lsr
 lsr
 rts
`;
const NOVALOAD = ` lda #$f4
 sta $dc04
 lda #$81
 sta $dc05
 jsr read
 rts
read: lda #$7f
r: pha
 inc $d020
 ldx #$11
 lda #$10
w: bit $dc0d
 beq w
 lda $dc05
 stx $dc0e
 eor #$80
 asl
 pla
 ror
 bcs r
 sta $aa
 rts
`;

describe("the Action Replay's loaders", () => {
  it('know its fastload by its own code, with the code it copies to the stack page and the drive', () => {
    const [l] = loaders(AR_FASTLOAD);
    expect(l).toMatchObject({ id: 'ar-fastload', name: 'Action Replay fastload (Datel)', sure: 'match' });
    expect(l.parts.map(p => [p.role, p.start])).toEqual([['resident', 0x0811], ['resident', 0x2000], ['drivecode', 0x2100]]);
    expect(l.parts[0].what).toBe('receives a byte: waits for the drive and for a line with no badline, then reads the serial bus four times');
    // code kept to run elsewhere is its whole span, as far as the file goes
    expect(l.parts[2]).toMatchObject({ end: 0x2112, what: 'code for the 1541 at $0150: it receives the rest of the drive code fast, then starts it at $0300' });
  });

  it('know the Warp*25 loader file, and B-E only with its code', () => {
    const found = loaders(AR_WARP);
    // the receive loop and the decoding are one routine here: one part
    expect(found.map(l => [l.id, l.parts.map(p => p.role)])).toEqual([['ar-fastload', ['resident']], ['ar-warp', ['resident', 'command']]]);
    expect(found[1].parts.map(p => p.what.split(':')[0])).toEqual(['receive loop', 'drive command B-E 2 0 18 x']);
    // MK4 banks the ROMs out the other way round
    expect(ids(AR_WARP.replace(' inc $01\n', ' dec $01\n').replace(' dec $01\n rts', ' inc $01\n rts'))).toEqual(['ar-fastload', 'ar-warp']);
    // other loaders start their drive code with the same B-E
    expect(loaders(B_E)).toEqual([]);
  });

  it('give what every disk loader has to its fastload when it finds more of its loaders', () => {
    const found = loaders(`${AR_WARP} .byte $4d,$2d,$57,$00,$05,$20\n`);
    expect(found.map(l => l.id)).toEqual(['ar-fastload', 'ar-warp']);
    expect(found[0].parts.map(p => p.what)).toContain('drive command M-W $0500, 32 bytes into the drive');
  });

  it("know a tape backup's loader in the tape header, and not as an unknown tape turbo", () => {
    const [l, ...rest] = analyze({ name: 't', files: [fromSource('t.prg', AR_TAPE)] }).loaders;
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ id: 'ar-tape', name: 'Action Replay tape backups (Datel)' });
    expect(l.parts[0]).toMatchObject({ start: 0x0351, role: 'tape' });
    expect(l.parts.map(p => p.what.split(':')[0])).toContain('reads a bit');
  });

  it('know the 7.2 turbo tape by its flashes; Turbo Tape 250 elsewhere is a tape turbo timed with CIA2', () => {
    expect(ids(TT250(true))).toEqual(['ar-turbotape']);
    expect(ids(TT250(false))).toEqual(['tape?']);
  });

  it("know Novaload, which the 7.2's Nova transfer reads with Novaload's own code", () => {
    const [l] = loaders(NOVALOAD);
    expect(l).toMatchObject({ id: 'novaload', name: 'Novaload (Novagen)' });
    // the routine that sets the timer runs straight into the one that reads: one part
    expect(l.parts.map(p => [p.role, p.start])).toEqual([['tape', 0x080d]]);
    // its timer on its own is not enough
    expect(ids(' lda #$f4\n sta $dc04\n lda #$81\n sta $dc05\n rts\n')).toEqual([]);
  });

  it("know the big tape publishers' loaders by the code Sindri ran from their tapes", () => {
    // an IRQ on the FLAG line that reads bit 1 of CIA1's timer A high byte into the byte, as Freeload does; then what
    // the loader waits for
    const irq = (bit: string, then: string) => ` sei\n lda #<irq\n sta $0314\n lda #>irq\n sta $0315\n lda #$90\n sta $dc0d\n cli\n jmp *\nirq: pha\n tya\n pha\n${bit}\n lda $a9\n${then}\nend: lda $dc0d\n pla\n tay\n pla\n rti\n`;
    const freeBit = ' lda $dc05\n ldy #$19\n sty $dc0e\n eor #$02\n lsr\n lsr\n rol $a9';
    expect(ids(irq(freeBit, ' cmp #$40\n beq end\n cmp #$5a\n beq end'))).toEqual(['freeload']);
    expect(ids(irq(freeBit, ' cmp #$20\n beq end\n cmp #$ff\n beq end'))).toEqual(['usgold']);
    // the bit reading alone, which both have: a tape loader, not named
    expect(ids(irq(freeBit, ' nop'))).toEqual(['tape?']);
    // Melbourne House's (Double Dragon's boot at $03d6): the same bit read into a byte in memory, and a state machine
    // that writes its own branch: the pilot $80 found bit by bit, more of them, then $40
    const mhBit = ' lda $dc05\n ldy #$19\n sty $dc0e\n eor #$02\n lsr\n lsr\n rol $0343';
    const mhStates = ' lda $0343\nbr: bcc s0\n jmp end\ns0: cmp #$80\n bne end\n lda #$26\n sta br+1\n jmp next\n cmp #$80\n beq next\n cmp #$40\n beq s2\n lda #$1a\n sta br+1\n jmp next\ns2: lda #$3e\n sta br+1\nnext: lda #$fe\n sta $0343';
    const mh = loaders(irq(mhBit, mhStates));
    expect(mh.map(l => [l.id, l.name])).toEqual([['melbourne', "Melbourne House's tape loader"]]);
    // its bit reading alone: a tape loader, not named
    expect(ids(irq(mhBit, ' nop'))).toEqual(['tape?']);
    // Interceptor Micros': the same bit read the lowest bit first, the border flashing, the pilot $a0
    expect(ids(irq(' lda $dc05\n ldy #$11\n sty $dc0e\n ldy #$0b\n sty $d020\n eor #$02\n lsr\n lsr\n ror $ae', ' cmp #$a0\n bne end\n lda #$27\n sta $0119\n lda #$07\n sta $a9'))).toEqual(['interceptor']);
    // Firebird's: the FLAG line, then CIA2's timer A
    expect(ids(irq(' lda $dc0d\n pha\n and #$01\n ora $b4\n sta $b4\n pla\n clc\n and #$10\n beq nob\n lda #$19\n sta $dd0e\n lda $dd0d\n lsr\n rol $bd\nnob: nop', ' nop'))).toEqual(['firebird']);
    // the IRQ Novaload: waits for $aa, then stores each byte with a beep and a sum
    expect(ids(irq(' lda $dc05\n nop', ' cmp #$aa\n beq s\n lda #$02\n bne t\ns: lda #$37\nt: sta $0365\n lda #$7f\n sta $a9\n lda $dc0d\n pla\n tay\n pla\n rti\nstore: ldy $a7\n sta ($a5),y\n sta $d401\n clc\n adc $aa\n sta $aa\n iny\n sty $a7\n bne store'))).toEqual(['novaload']);
    // the IRQ of its LOAD (Paperboy's at $0334): the bit read, the sum, then the step it is at (bcs into it), the pilot
    // ($80 after 0 bits and a 1) and the sync byte $aa
    const loadIrq = ' lda $dc05\n ldy #$11\n sty $dc0e\n eor #$02\n lsr\n lsr\n ror $a9\n bcs end\n lda $aa\n sta $a8\n adc $a9\n sta $aa\n ldy $b4\n lda $a9\n sec\n bcs pilot\npilot: cmp #$80\n bne end\n lda #$08\n bne set\n sbc #$aa\n beq set\nset: sta $0358';
    const withIrq = (code: string) => ` sei\n lda #<irq\n sta $0314\n lda #>irq\n sta $0315\n lda #$90\n sta $dc0d\n cli\n jmp *\nirq: pha\n tya\n pha\n${code}\nend: lda $dc0d\n pla\n tay\n pla\n rti\n`;
    expect(ids(withIrq(loadIrq))).toEqual(['novaload']);
    // waiting for another sync byte: a tape loader, not named
    expect(ids(withIrq(loadIrq.replace('sbc #$aa', 'sbc #$ab')))).toEqual(['tape?']);
    // Microload (Bigtop Barney's tape header): CIA2's timer A restarted at each pulse, whether it ran out, the pilot $a0
    // and the sync bytes through branches it writes, and the store that counts the negative length up
    const microRead = ' dec $db15\n pha\n lda #$91\n sta $dd0e\n lda $dd0d\n lsr\n lda $dc0d\n ror $bd\n lda $bd\n dey\n beq step\n pla\n rti\nstep: cmp #$a0\n bne bit\n lda #$0d\n sta $0367\n bne next\n cmp #$a0\n beq next\n cmp #$0a\n beq next\nbit: iny\n pla\n rti\nnext: ldy #$08\n pla\n rti\n';
    const microStore = 'store: sta ($fc),y\n eor $ab\n sta $ab\n inc $fc\n bne cnt\n inc $fd\n dec $fb\ncnt: inc $fe\n bne next\n inc $ff\n jmp next';
    expect(ids(withIrq(microRead + microStore))).toEqual(['microload']);
    // Rainbow Arts' and Magic Bytes' boots read the bits and the pilot with the same code: a tape loader, not named
    expect(ids(withIrq(microRead))).toEqual(['tape?']);
    // Cyberload: TapeTool's bit reading without its pha, with a php after
    const cyber = ids(' lda #$f3\n sta $dc04\n lda #$01\n sta $dc05\n jsr bit\n rts\nbit: lda #$10\nw: bit $dc0d\n beq w\n lda $dc04\n cmp $dc04\n beq one\n clc\none: lda #$19\n sta $dc0e\n php\n dec $f0\n plp\n rts\n');
    expect(cyber).toEqual(['cyberload']);
    // Mastertronic's (Codemasters', M.A.D.'s …): 9 bits a byte, each pulse restarting CIA2's timer A
    expect(ids(' lda #$b6\n sta $dd04\n lda #$01\n sta $dd05\n jsr byte\n rts\nbit: lda #$10\nw: bit $dc0d\n beq w\n lda #$11\n sta $dd0e\n lda $dd0d\n lsr\n bit $dc0d\n rol $fc\n rts\nbyte: ldx #$09\nb: jsr bit\n inc $d020\n dex\n bne b\n lda $fc\n rts\n')).toEqual(['mastertronic']);
  });

  it("know Ocean's loader by its IRQ's bit reading: CIA2's timer A started again from $03e0, bit 1 of its high byte", () => {
    // Rambo's (Ocean): the IRQ on the FLAG line, the bit into the byte with ROR; it stores with the RAM all through
    // unless the block's flag byte says into the I/O
    const store = 'store: lda $4133\n lsr\n bcs io\n lda #$00\n sta $01\nio: ldy #$00\n lda $412f\n sta ($fd),y\n lda #$05\n sta $01\n rts\n';
    const [l] = loaders(' sei\n lda #<irq\n sta $fffe\n lda #>irq\n sta $ffff\n cli\nw: jmp w\nirq: pha\n txa\n pha\n tya\n pha\n lda $dd07\n ldy #$11\n sty $dd0f\n eor #$02\n lsr\n lsr\n ror $412f\n bcc out\n jsr store\nout: lda $dc0d\n pla\n tay\n pla\n tax\n pla\n rti\n' + store);
    expect(l).toMatchObject({ id: 'ocean', name: "Ocean's tape loader" });
    // Arkanoid's (Imagine), in the zero page: the registers kept there, the bit into $02
    expect(ids(' sei\n lda #<irq\n sta $fffe\n lda #>irq\n sta $ffff\n cli\nw: jmp w\nirq: sta $07\n stx $08\n sty $09\n ldx $dd07\n ldy #$11\n sty $dd0f\n pla\n sta $0f\n pla\n sta $0d\n pla\n sta $0e\n txa\n eor #$02\n lsr\n lsr\n ror $02\n jmp ($0029)\n')).toEqual(['ocean']);
    // its store alone: not named
    expect(ids(' jsr store\n rts\n' + store)).not.toContain('ocean');
  });

  it("know Burner by its boot, which decrypts the loader in the tape header, and by the loader's wait for the pilot", () => {
    // the boot's loop (Star Wars'): the key is the bytes at $0308 and $0317
    const [l] = loaders(' lda #$50\n sta $fb\n lda #$03\n sta $fc\n ldy #$af\nd: lda ($fb),y\n eor $0308\n eor $0317\n sta ($fb),y\n dey\n bne d\n jmp $0351\n');
    expect(l).toMatchObject({ id: 'burner', name: 'Burner (Mastertronic)' });
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(['the boot']);
    // the loader once decrypted: the pilot bit by bit, whole pilot bytes, the sync byte
    const bit = 'bit: lda #$10\nw: bit $dc0d\n beq w\n lda $dd0d\n lsr\n lda #$19\n sta $dd0e\n rts\n';
    const byte = 'byte: ldx #$08\nb: jsr bit\n ror $bd\n inc $d020\n dex\n bne b\n lda $bd\n rts\n';
    expect(ids(' jsr sync\n rts\nsync: jsr bit\n ror $bd\n lda $bd\n cmp #$e3\n bne sync\np: jsr byte\n cmp #$e3\n beq p\n cmp #$ed\n bne sync\n rts\n' + byte + bit)).toEqual(['burner']);
    // its bit reading alone: a tape loader, not named
    expect(ids(' jsr byte\n rts\n' + byte + bit)).toEqual(['tape?']);
  });

  it('know Mega-Save by its wait for the pilot $63 and the sync bytes $64 … $ff', () => {
    // a pulse on the FLAG line restarts CIA2's timer B, whose underflow is the bit (Tazz's boot: $01fa cycles)
    const bit = 'bit: lda $dc0d\n and #$10\n beq bit\n lda $dd0d\n stx $dd07\n lsr\n lsr\n lda #$19\n sta $dd0f\n rts\n';
    const byte = 'byte: lda #$07\n sta $f8\nb: jsr bit\n rol $f7\n inc $d020\n dec $f8\n bpl b\n lda $f7\n rts\n';
    const wait = ' sei\n lda #$fa\n sta $dd06\n ldx #$01\ns: jsr bit\n rol $f7\n lda $f7\n cmp #$63\n bne s\n ldy #$64\np: jsr byte\n cmp #$63\n beq p\nq: cpy $f7\n bne s\n jsr byte\n iny\n bne q\n rts\n';
    const [l] = loaders(wait + byte + bit);
    expect(l).toMatchObject({ id: 'megasave', name: 'Mega-Save' });
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(expect.arrayContaining(['waits for the pilot byte $63, then the sync bytes $64 … $ff']));
    // its bit reading alone: a tape loader, not named
    expect(ids(' ldx #$01\n jsr bit\n rts\n' + bit)).toEqual(['tape?']);
  });

  it("know TapeTool's loaders (Martin Piper): the TinyHeader boot loader in the tape header, and the IRQ loader", () => {
    // the boot loader of fixtures/tap/mimir-demo.tap, which reads a bit as TapeTool's TapeLoaderCIACommon.a does
    const tape = readTape(new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/tap/mimir-demo.tap'))));
    const header = tape.files[0].header!;
    const [l, ...rest] = analyze({ name: 't', files: [{ name: 'boot-header.prg', load: 0x033c, bytes: header }] }).loaders;
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ id: 'tapetool', name: "TapeTool's turbo loaders (Martin Piper)" });
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(['waits for the sync byte $aa and the TinyHeader $69', 'reads a bit']);
    // TapeLoaderCIAIRQ.a reads a bit in its IRQ: lda $dc0d / ldx #$19 / stx $dc0e / lsr / rol .byte
    expect(ids(' sei\n lda #<irq\n sta $0314\n lda #>irq\n sta $0315\n cli\n jmp *\nirq:\n pha\n txa\n pha\n lda $dc0d\n ldx #$19\n stx $dc0e\n lsr\n rol $02\n pla\n tax\n pla\n rti\n')).toEqual(['tapetool']);
  });

  it('know them in the banks of an Action Replay cartridge', () => {
    const rom = (src: string) => { const b = new Uint8Array(0x2000).fill(0xff), f = fromSource('b.prg', `.pc = $8000\n${src}`); b.set(f.bytes.subarray(0, 0x2000)); return b; };
    const empty = new Uint8Array(0x2000).fill(0xff);
    const crt = makeCrt({ name: 'AR', hw: 1, exrom: 0, game: 1, chips: [
      { bank: 0, load: 0x8000, bytes: empty }, { bank: 1, load: 0x8000, bytes: empty },
      { bank: 2, load: 0x8000, bytes: rom(AR_FASTLOAD.replace('.pc = $2000', '.pc = $9000').replace('.pc = $2100', '.pc = $9100')) },
      { bank: 3, load: 0x8000, bytes: rom(`.byte 0\n${AR_TAPE.replace('.pc = $0351\n', '')}`) },
    ] });
    const o = openCartridge('ar.crt', crt);
    const A = analyze(createProject({ files: o.files, cart: o.cart }));
    // bank 2's and bank 3's addresses
    expect(A.loaders.map(l => [l.id, l.parts[0].start.toString(16)])).toEqual([['ar-fastload', '28004'], ['ar-tape', '38001']]);
    expect(A.loaders[0].parts.map(p => p.start.toString(16))).toEqual(['28004', '29000', '29100']);
  });
});

/* The Super Snapshot V5 (LMS). Its turbo LOADs four bytes a handshake and stores them with code it copies to $0200;
 * SAVE sends each byte as two halves; the ROM keeps the drive code. It reads Warp*25 files with the Action Replay's
 * code. The disk copier takes a sector at a time into $0500; a backup broken into 2 files starts with a loader. */
const SS_TURBO = ` jsr recv
 jsr send
 rts
recv: bit $dd00
 bvs recv
 ldy #$03
 nop
 bit $80
r: lda $dd00
 lsr
 lsr
 nop
 nop
 ora $dd00
 lsr
 lsr
 nop
 nop
 ora $dd00
 lsr
 lsr
 nop
 nop
 ora $dd00
 sta $00aa,y
 dey
 bpl r
 rts
.pc = $0900
send: bit $dd00
 bpl send
line: sec
 lda $d012
 sbc $26
 bcc go
 and #$07
 cmp #$02
 bcc line
go: lda #$07
 sta $dd00
 rts
.pc = $2000
store: .byte $a9,$34,$85,$01,$a5,$aa,$91,$93,$c8,$98,$48,$a9,$37,$85,$01
.pc = $2100
drive: .byte $78,$20,$8d,$01,$20,$e9,$f5,$20,$5d,$01,$4c,$00,$03
`;
const SS_COPIER = ` ldy #$00
 jsr recv
 rts
recv: lda $dd00
 bmi recv
 ora #$17
 sta $dd00
w: lda $dd00
 bpl w
 and #$07
 sta $dd00
 nop
 lda $dd00
 lsr
 lsr
 nop
 eor $dd00
 lsr
 lsr
 pha
 pla
 eor $dd00
 lsr
 lsr
 nop
 eor $dd00
 eor #$f9
 sta $0500,y
 iny
 bne recv
 rts
`;
/** the first file of a backup broken into 2 files, from $080d (where its BASIC line starts it) */
const SPLIT = ` sei
 inc $01
 ldx #$10
 ldy #$00
l: lda $0847,y
 sta $d000,y
 iny
 bne l
 inc l+2
 inc l+5
 dex
 bne l
 dec $01
 jsr one
 iny
 sty $b9
 lda #$08
 pha
 lda #$0c
 pha
 txa
 jmp $ffd5
one: lda $bb
 bne o
 dec $bc
o: dec $bb
 inc $b7
 lda #$31
 sta ($bb),y
 rts
`;

describe("the Super Snapshot's loaders", () => {
  it('know its turbo by its own code, with the code it copies to $0200 and the drive', () => {
    const [l, ...rest] = loaders(SS_TURBO);
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ id: 'ss-turbo', name: 'Super Snapshot turbo (LMS)', sure: 'match' });
    expect(l.parts.map(p => [p.role, p.start])).toEqual([['resident', 0x0814], ['resident', 0x0900], ['resident', 0x2000], ['drivecode', 0x2100]]);
    expect(l.parts[1].what).toBe('sends a byte (SAVE, the file copier): waits for the drive and for a line with no badline, then sends it as two halves from a table');
    expect(l.parts[3]).toMatchObject({ end: 0x210d, what: 'code for the 1541 at $0150: it receives the rest of the drive code fast, then starts it at $0300' });
  });

  it("take the Action Replay's Warp*25 code as the turbo's, which reads that format with it", () => {
    // the Action Replay's receive loop and decoding, with labels of their own
    const warp = AR_WARP.slice(AR_WARP.indexOf('recv:'), AR_WARP.indexOf(AR_GETBYTE)).replace(/\b(recv|loop|store)\b/g, 'w$1');
    const found = loaders(SS_TURBO.replace(' jsr send\n', ' jsr send\n jsr wrecv\n').replace(' rts\n.pc = $0900\n', ` rts\n${warp}.pc = $0900\n`));
    expect(found.map(l => l.id)).toEqual(['ss-turbo']);
    expect(found[0].parts.filter(p => /Action Replay/.test(p.what)).map(p => p.what)).toEqual(['receive loop: three bytes a round, pushed onto the stack (lda $dd00 / lsr / lsr / eor $dd00 … pha) (the Action Replay Warp*25\'s code)']);
    // the Action Replay's own loader file stays the Action Replay's
    expect(ids(AR_WARP)).toEqual(['ar-fastload', 'ar-warp']);
  });

  it('know the disk copier by the loop that takes a sector into $0500', () => {
    const [l] = loaders(SS_COPIER);
    expect(l).toMatchObject({ id: 'ss-copier', name: 'Super Snapshot copiers (LMS)', sure: 'match' });
    expect(l.parts.map(p => [p.role, p.start])).toEqual([['resident', 0x0813]]);
  });

  it("know the loader a backup broken into 2 files starts with, the Action Replay's too, and not as a fast loader", () => {
    const [l, ...rest] = loaders(SPLIT);
    expect(rest).toEqual([]);
    expect(l).toMatchObject({ id: 'freezer-split', name: 'Split freeze loader (Action Replay, Super Snapshot)' });
    expect(l.parts.map(p => p.start)).toEqual([0x080d]);
    // the Action Replay's copy as many pages as its backup has at the top of memory
    expect(ids(SPLIT.replace('ldx #$10', 'ldx #$2c'))).toEqual(['freezer-split']);
    // a drive command with it is not its
    expect(ids(`${SPLIT}.pc = $2000\n .byte $4d,$2d,$57,$00,$05,$20\n`)).toEqual(['freezer-split', 'fastloader?']);
  });

  it('find no loader in drive commands that only read the drive or set its device number', () => {
    expect(loaders(' rts\n.pc = $2000\n .byte $4d,$2d,$52,$fa,$02,$02\n')).toEqual([]);
    expect(loaders(' rts\n.pc = $2000\n .byte $4d,$2d,$57,$77,$00,$02,$48,$28\n')).toEqual([]);
    // code put into the drive and started is a loader
    expect(ids(' rts\n.pc = $2000\n .byte $4d,$2d,$57,$00,$05,$20\n')).toEqual(['fastloader?']);
    expect(ids(' rts\n.pc = $2000\n .byte $4d,$2d,$45,$00,$05\n')).toEqual(['fastloader?']);
  });

  it('know them in the banks of a Super Snapshot V5 cartridge', () => {
    const rom = (src: string) => { const b = new Uint8Array(0x4000).fill(0xff), f = fromSource('b.prg', `.pc = $8000\n${src}`); b.set(f.bytes.subarray(0, 0x4000)); return b; };
    const crt = makeCrt({ name: 'SS5', hw: 20, exrom: 0, game: 0, chips: [
      { bank: 0, load: 0x8000, bytes: rom(SS_TURBO.replace('.pc = $0900', '.pc = $85e6').replace('.pc = $2000', '.pc = $a1c1').replace('.pc = $2100', '.pc = $a200')) },
      { bank: 1, load: 0x8000, bytes: rom(' rts\n.pc = $b057\n .byte $4d,$2d,$52,$fa,$02,$02\n') },
      // the loader it writes as the first file, kept as data (made for $080d)
      { bank: 2, load: 0x8000, bytes: rom(` rts\n.pc = $8df2\n .byte ${[...fromSource('s.prg', `.pc = $080d\n${SPLIT}`).bytes].join(',')}`) },
      { bank: 3, load: 0x8000, bytes: rom(SS_COPIER) },
    ] });
    const o = openCartridge('ss5.crt', crt);
    const A = analyze(createProject({ files: o.files, cart: o.cart }));
    // bank 0's, bank 2's and bank 3's addresses; bank 1 only reads the drive
    expect(A.loaders.map(l => [l.id, l.parts[0].start.toString(16)])).toEqual([['ss-turbo', '8007'], ['freezer-split', '28df2'], ['ss-copier', '38006']]);
  });
});

/** TurboDisk (COMPUTE!, 1985), as Silent Service's FAST.PRG has it: its LOAD, the start of the drive code with UC, the
 *  receive of a block and the first bytes of the drive code */
const TURBODISK = ` jsr load
 rts
load: sta $93
 lda $93
 bne kernal
 ldy #0
 lda ($bb),y
 cmp #$24
 beq kernal
 jsr start
 jsr block
 rts
kernal: lda $93
 jmp $f4a5
start: lda #$55
 jsr $ffa8
 lda #$43
 jsr $ffa8
 jsr $ffae
 sei
 rts
block: ldy #0
byte: lda #$17
 sta $dd00
wait: lda $dd00
 bpl wait
 lda #$07
 sta $dd00
 ldx #4
bits: lda $dd00
 asl
 php
 asl
 rol $95
 plp
 rol $95
 dex
 bne bits
 lda $95
 eor #$ff
 sta $0200,y
 iny
 bne byte
 rts
.pc = $2000
 .byte $20,$42,$d0,$78,$a9,$15,$8d,$07,$1c,$a9,$12,$a0,$01,$8d,$00,$03,$8c,$01,$03,$60
`;
/** what TurboDisk has that other loaders have too: the store of a block */
const TURBODISK_COPY = `copy: ldy #0
next: lda $0200,x
 sta ($ae),y
 iny
 inx
 bne next
 clc
 tya
 adc $ae
 sta $ae
 rts
`;
/** Mindscape's fast loader, as Gauntlet II's FILE7B has it: TurboDisk's LOAD with the name into the drive code, the
 *  drive code sent 16 bytes at a time, the start with UC, the receive of a bit on each edge of CLK, and the start of
 *  the drive code, which checks the disk on track 1 */
const MINDSCAPE = ` jsr load
 rts
load: sta $93
 lda $93
 bne kernal
 ldy #0
 sta $90
 lda ($bb),y
 cmp #$24
 beq kernal
 ldx #$10
 lda #$a0
pad: sta $2864,x
 dex
 bpl pad
 jsr send
 jsr start
 jsr block
 rts
kernal: lda $93
 jmp $f4a5
send: ldy #0
cmd: lda mw,y
 jsr $ffa8
 iny
 cpy #6
 bne cmd
 ldy #0
code: lda ($f0),y
 jsr $ffa8
 iny
 cpy #$10
 bcc code
 jsr $ffae
 rts
start: lda #$55
 jsr $ffa8
 lda #$43
 jsr $ffa8
 jsr $ffae
 sei
 rts
block: ldx #0
byte: lda #4
 sta $93
bits: lda $95
 lda $95
 ldy $0416
 lda $dd00
 sty $dd00
 asl
 ror $95
 lda $95
 lda $95
 ldy $0417
 lda $dd00
 sty $dd00
 asl
 ror $95
 dec $93
 bne bits
 lda $95
 eor #$ff
 sta $0200,x
 inx
 bne byte
 rts
mw: .byte $4d,$2d,$57,$a0,$04,$10
.pc = $2000
 .byte $a9,$01,$a0,$00,$8c,$fb,$04,$20,$0a,$06,$4c,$b0,$04,$20,$90,$06,$20,$cc,$06,$a0,$f0,$50,$fe,$b8,$ad,$01,$1c,$99,$11,$02
 .byte $c8,$d0,$f4,$ad,$02,$03,$c9,$d5,$d0,$e5,$ad,$07,$03,$c9,$aa,$d0,$de,$ad,$08,$03,$c9,$d4,$d0,$d7,$60
`;
/** SSI's fast loader, as Champions of Krynn's FASTL.O and PIC64 have it: the LOAD vector set, TurboDisk's start of LOAD,
 *  its own receive, its commands, and the start of the drive code after the 16 bytes of the name */
const SSI = ` jsr install
 jsr load
 rts
install: lda #$40
 sta $0330
 lda #$08
 sta $0331
 lda #$3f
 sta $dd02
 rts
load: sta $93
 lda $93
 bne kernal
 ldy #0
 lda ($bb),y
 cmp #$24
 beq kernal
 jsr recv
 rts
kernal: lda $93
 jmp $f4a5
recv: sec
line: lda $d012
 sbc #$32
 bcc go
 and #$07
 beq line
go: sty $dd00
 lda #$10
 ora $02
 tay
 lda $dd00
 lsr
 lsr
 nop
 ora $dd00
 lsr
 lsr
 nop
 ora $dd00
 lsr
 lsr
 nop
 eor $dd00
 eor $02
 sty $dd00
 rts
cmds: .byte $4d,$2d,$57,$00,$04,$10,$04,$10,$45,$2d,$4d
.pc = $2000
 .byte $a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0,$a0
 .byte $78,$a9,$7a,$8d,$02,$18,$ad,$00,$1c,$09,$0c,$8d,$00,$1c,$20,$da,$06,$a9,$ee,$8d,$0c,$1c,$a2,$14,$8e,$aa,$04
 .byte $20,$5f,$05,$50,$fe,$b8,$ad,$01,$1c,$c9,$52,$d0,$f3,$85,$24
dir: .byte $b1,$3b,$c9,$82,$d0,$10,$a0,$03,$b9,$fd,$03,$d1,$3b,$d0,$08
 .byte $60
`;
/** Kwik-Load (Datamost, 1984), as Alien's ALI3 has it: its LOAD's check of the device, the drive code sent 30 bytes at a
 *  time, the receive of a block and the drive's read job */
const KWIKLOAD = ` jsr load
 rts
load: sta $93
 lda $b7
 beq kernal
 ldy #0
 sty $90
 lda $ba
 cmp #$08
 bcc kernal
 cmp #$0c
 bcc fast
kernal: lda $93
 jmp $f49e
fast: lda #$57
 jsr mw
 txa
 jsr $ffa8
 lda #$04
 jsr $ffa8
 lda #$1e
 tay
 jsr $ffa8
 jsr block
 rts
mw: pha
 lda #$4d
 jsr $ffa8
 lda #$2d
 jsr $ffa8
 pla
 jmp $ffa8
block: ldy #0
byte: bit $dd00
 bpl byte
 ldx #4
bits: lda $dd00
 asl
 rol $ff
 asl
 rol $ff
 nop
 nop
 nop
 nop
 dex
 bne bits
 lda $ff
 sta $0200,y
 iny
 bne byte
 rts
.pc = $2000
 .byte $a9,$03,$85,$31,$a5,$22,$c5,$08,$d0,$12,$20,$0a,$f5,$50,$fe,$b8,$ad,$01,$1c,$91,$30,$c8,$d0,$f5,$a0,$ba,$60
`;

describe('the fast LOADs of American disk games', () => {
  it('know TurboDisk by its start with UC, its receive and its drive code', () => {
    const [l, ...more] = loaders(TURBODISK);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'turbodisk', name: 'TurboDisk (COMPUTE!, 1985)', sure: 'match' });
    expect(l.parts.map(p => [p.start.toString(16), p.role, p.what.split(':')[0]])).toEqual([
      ['811', 'resident', 'its LOAD (the vector at $0330 points here)'],
      ['82b', 'install', 'starts the drive code with the user command UC (a jump to $0500 in the drive), then takes the file with the interrupts off'],
      ['2000', 'drivecode', 'code for the 1541 at $0500'],
    ]);
    // the store of a block is other loaders' too (Jaws, Psycho, Street Rod): alone it names nothing, with a fast
    // loader's code it is not TurboDisk
    expect(ids(' jsr copy\n rts\n' + TURBODISK_COPY)).toEqual([]);
    expect(ids(OTHER.replace(' jsr receive\n', ' jsr receive\n jsr copy\n').replace('mw: .byte', TURBODISK_COPY + 'mw: .byte'))).toEqual(['fastloader?']);
    // nor is the start with UC: Mindscape's loader (Gauntlet II, Combat Course) has it and the store with a receive
    // and drive code of its own
    expect(ids(' jsr start\n jsr copy\n rts\nstart: lda #$55\n jsr $ffa8\n lda #$43\n jsr $ffa8\n jsr $ffae\n sei\n rts\n' + TURBODISK_COPY)).not.toContain('turbodisk');
    // nor is its name: a program that only says TURBODISK (Dinosaurs' menu) has no loader
    expect(ids(' rts\n.pc = $2000\n .text "TURBODISK"\n')).toEqual([]);
  });

  it("know Mindscape's fast loader by its receive on the edges of CLK and its drive code's check of the disk", () => {
    const [l, ...more] = loaders(MINDSCAPE);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'mindscape', name: "Mindscape's fast loader", sure: 'match' });
    expect(l.parts.find(p => p.role === 'drivecode')).toMatchObject({ start: 0x2000 });
    expect(l.parts.find(p => p.role === 'drivecode')!.what).toMatch(/^code for the 1541 at \$04a0: the check of the disk on track 1/);
    expect(l.parts.some(p => p.role === 'resident' && /^receives a block of 256 bytes: changes CLK/.test(p.what))).toBe(true);
    expect(l.parts.some(p => p.role === 'install' && /16 bytes at a time/.test(p.what))).toBe(true);
    // the drive code alone (a part saved apart) is it too, by its check of the disk
    expect(ids(' rts\n' + MINDSCAPE.slice(MINDSCAPE.indexOf('.pc = $2000')))).toEqual(['mindscape']);
    // what it has of TurboDisk's and its 16 bytes at a time alone are neither loader's
    const c64 = MINDSCAPE.slice(0, MINDSCAPE.indexOf('.pc = $2000')).replace(/bits: [^]*?bne bits\n/, 'bits: lda $dd00\n asl\n ror $95\n dec $93\n bne bits\n');
    expect(ids(c64).filter(x => x === 'mindscape' || x === 'turbodisk')).toEqual([]);
  });

  it("know SSI's fast loader by its vector set, its receive, its commands and its drive code, with TurboDisk's LOAD in it", () => {
    const [l, ...more] = loaders(SSI);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'ssi', name: "SSI's fast loader (Strategic Simulations)", sure: 'match' });
    expect(l.parts.find(p => p.role === 'drivecode')).toMatchObject({ start: 0x2010 });
    expect(l.parts.find(p => p.role === 'drivecode')!.what).toMatch(/^code for the 1541 at \$0410, where M-E starts it/);
    expect(l.parts.map(p => [p.role, p.what.split(/[:,(]/)[0]])).toEqual([
      ['install', 'puts its LOAD in the vector at $0330'],
      ['resident', 'its LOAD '],
      ['command', 'the drive commands as the loader keeps them'],
      ['drivecode', 'code for the 1541 at $0410'],
    ]);
    // the older builds (Battles of Napoleon's FASTL2.O, Hillsfar's Z0) have a flag byte after the name and try 5 times
    const old = loaders(SSI.replace('$a2,$14,$8e,$aa,$04', '$a2,$05,$8e,$bb,$04').replace('.pc = $2000\n', '.pc = $2000\n .byte $00\n'));
    expect(old.map(x => x.id)).toEqual(['ssi']);
    expect(old[0].parts.find(p => p.role === 'drivecode')!.what).toMatch(/^code for the 1541 at \$0411, where M-E starts it/);
    // the drive code file alone (PIC64, FASTL2.O): SSI's by its search of the directory, and the part still says where
    // the drive code runs
    const drive = loaders(' rts\n' + SSI.slice(SSI.indexOf('.pc = $2000')));
    expect(drive.map(x => x.id)).toEqual(['ssi']);
    expect(drive[0].parts.map(p => [p.start, p.what.split(',')[0]])).toEqual([[0x2010, 'code for the 1541 at $0410']]);
    // other publishers have builds of the drive code: Arachnophobia's MK is the Gold Box games' with another search of
    // the directory, Street Rod's keeps its count elsewhere ($06e2) under a C64 side of its own. Neither is SSI's
    const others = SSI.slice(SSI.indexOf('.pc = $2000')).replace(/dir: .*\n/, '');
    expect(ids(' rts\n' + others)).not.toContain('ssi');
    expect(ids(' rts\n' + others.replace('$8e,$aa,$04', '$8e,$e2,$06'))).not.toContain('ssi');
    // nor are the commands alone, M-W and a backwards M-E $0410 (a crack of Bubble Mania has them)
    expect(ids(' rts\n.pc = $2000\n .byte $4d,$2d,$57,$00,$04,$10,$04,$10,$45,$2d,$4d\n')).not.toContain('ssi');
  });

  it("know Kwik-Load by its LOAD's check of the device, its M-W of 30 bytes, its receive and its drive code", () => {
    const [l, ...more] = loaders(KWIKLOAD);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'kwikload', name: 'Kwik-Load (Datamost, 1984)', sure: 'match' });
    expect(l.parts.find(p => p.role === 'drivecode')).toMatchObject({ start: 0x2000 });
    expect(l.parts.find(p => p.role === 'drivecode')!.what).toMatch(/^code for the 1541 at \$0400/);
    expect(l.parts.some(p => p.role === 'resident' && /a device other than 8-11 goes to the KERNAL/.test(p.what))).toBe(true);
    // its C64 side without its drive code is not enough: a LOAD that checks the device so, the M-W of 30 bytes and
    // the receive loop are in other programs too (ApSoft-64, Copy II 64, Diskmaker)
    expect(ids(KWIKLOAD.slice(0, KWIKLOAD.indexOf('.pc = $2000')))).not.toContain('kwikload');
    // the routine that sends M, - and a letter is in hundreds of other programs (crackers' loaders, copy programs)
    expect(ids(' lda #$57\n jsr mw\n rts\nmw: pha\n lda #$4d\n jsr $ffa8\n lda #$2d\n jsr $ffa8\n pla\n jmp $ffa8\n')).not.toContain('kwikload');
    // its name alone, stored backwards as it prints it, is a text
    expect(ids(' rts\n.pc = $2000\n .byte $21,$59,$44,$41,$45,$52,$20,$44,$41,$4f,$4c,$2d,$4b,$49,$57,$4b\n')).toEqual([]);
  });
});

// US Gold's disk protection, which has the DOS run sector 5/5 (Italy 1990, Gauntlet, Out Run, Black Tiger).
// The boot's first 56 bytes as they are in the file (they are the key of what follows, and change their own operands):
const USGOLD_BOOT = ` rts
.pc = $2000
 .byte $a9,$0b,$8d,$11,$d0,$a9,$00,$8d,$20,$d0,$85,$fb,$a0,$00,$b9,$00,$e0,$99,$00,$e0,$ee,$40,$03,$ee,$43,$03,$ad,$43,$03,$d0,$ed
 .byte $a0,$37,$ad,$68,$03,$59,$30,$03,$8d,$68,$03,$88,$10,$f4,$ee,$52,$03,$ee,$58,$03,$ad,$58,$03,$d0,$e7
`;
// The stage that talks to the drive, as the cracks of 1943 keep it (it stores at $0900 there, at $0330 in the boot)
const USGOLD_STAGE = ` jsr stage
 rts
stage: lda #2
 ldx #<name
 ldy #>name
 jsr $ffbd
 lda #2
 ldx #8
 tay
 jsr $ffba
 jsr $ffc0
 ldx #$0f
 jsr $ffc9
 ldy #0
be: lda run,y
 jsr $ffd2
 iny
 cpy #$0c
 bne be
 jsr $ffcc
 ldx #$0f
 jsr $ffc9
 ldy #0
bp: lda point,y
 jsr $ffd2
 iny
 cpy #$08
 bne bp
 jsr $ffcc
 ldx #3
 jsr $ffc6
 ldy #0
get: jsr $ffcf
 eor $0316
 eor $0317
 sta $0900,y
 iny
 bne get
 jsr $ffcc
 rts
name: .byte $23,$30
run: .byte $42,$2d,$45,$3a,$32,$20,$30,$20,$35,$20,$35,$ea
point: .byte $42,$2d,$50,$3a,$33,$20,$30,$40
`;
// A sector the drive runs: its first 15 bytes are plain, the rest is encrypted on the disk
const USGOLD_SECTOR = ` rts
.pc = $2000
 .byte $a0,$0f,$b9,$00,$03,$45,$38,$45,$39,$99,$00,$03,$c8,$d0,$f3,$2f,$0f,$ce,$a6,$0f,$8a,$34,$a6,$0c,$8a,$8f,$a6,$0e
`;

describe("US Gold's disk protection", () => {
  it("is known by the boot's plain start", () => {
    const [l, ...more] = loaders(USGOLD_BOOT);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'usgold-protection', name: "US Gold's disk protection (B-E:2 0 5 5)", sure: 'match' });
    expect(l.how).toMatch(/^a copy protection, not a loader/);
    expect(l.parts.map(p => [p.start, p.end, p.role, p.what.split(':')[0]])).toEqual([[0x2000, 0x2038, 'install', "the boot's plain start"]]);
    // half of it (another program's copy of the KERNAL to the RAM under it) is nothing
    expect(ids(USGOLD_BOOT.slice(0, USGOLD_BOOT.lastIndexOf(' .byte')))).toEqual([]);
  });

  it('is known by the stage that takes the next one from the drive, where a crack kept it, and by a sector the drive runs', () => {
    const [l, ...more] = loaders(USGOLD_STAGE).filter(x => x.id !== 'kernal');
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'usgold-protection', sure: 'match' });
    expect(l.parts.some(p => p.role === 'install' && /^takes the next stage from the drive/.test(p.what))).toBe(true);
    expect(l.parts.filter(p => p.role === 'command').map(p => p.what.split(':')[0] + ':' + p.what.split(':')[1])).toEqual([
      'drive command B-E:2 0 and a track and sector', 'drive command B-P:3 0',
    ]);
    // the two commands alone are a program that runs a sector in the drive, not this protection
    expect(ids(' rts\n' + USGOLD_STAGE.slice(USGOLD_STAGE.indexOf('name:')))).not.toContain('usgold-protection');
    // it loads nothing itself: a fast loader in the same file (the crack of Strider keeps both) is a loader of its own
    expect(ids(OTHER + '.pc = $6000\n .byte $20,$cf,$ff,$4d,$16,$03,$4d,$17,$03,$99,$30,$03,$c8,$d0,$f1\n').sort()).toEqual(['fastloader?', 'usgold-protection']);
    // a sector the drive runs: only its first loop is code here, at $0300 in the drive
    const [s, ...rest] = loaders(USGOLD_SECTOR);
    expect(rest).toEqual([]);
    expect(s).toMatchObject({ id: 'usgold-protection', sure: 'match' });
    expect(s.parts).toEqual([expect.objectContaining({ start: 0x2000, end: 0x200f, role: 'drivecode' })]);
    expect(s.parts[0].what).toMatch(/^code for the 1541 at \$0300: a sector the DOS runs after B-E/);
  });
});

/** The Software Turbo's receive of a byte, with the byte in `zp`: Firebird's menus and Fun School 4 have $fa, Heartland,
 *  Spindizzy and Ocean's first version $a4, the build with a handshake on CLK (Boing, Adrian Mole) $ab. */
const turboReceive = (zp: string): string => ` jsr receive
 rts
receive: sta $d020
 lda #$0b
 sta $dd00
wait: lda $dd00
 bpl wait
 lda #$03
 sta $dd00
 jsr delay
${` lda $dd00\n asl\n php\n asl\n rol ${zp}\n plp\n rol ${zp}\n`.repeat(4)} lda ${zp}
 eor #$ff
 rts
delay: nop
 nop
 nop
 rts
`;
/** what a packed menu keeps of its drive code: the send of a byte (sta $85 / bit $1800 / bpl / lda #$10 / sta $1800 /
 *  bit $1800 / bmi, then lda #$00 / asl $85 / rol / asl / asl $85 / rol / asl / sta $1800 four times) */
const TURBO_SEND = ` rts
.pc = $2000
 .byte $85,$85,$2c,$00,$18,$10,$fb,$a9,$10,$8d,$00,$18,$2c,$00,$18,$30,$fb
${' .byte $a9,$00,$06,$85,$2a,$0a,$06,$85,$2a,$0a,$8d,$00,$18\n'.repeat(4)} .byte $ea,$ea,$ea,$a9,$0f,$8d,$00,$18,$60
`;
/** what loaders made from it have too: the M-W of 32 bytes at a time with the letters as immediates, the M-E, the OPEN
 *  that has the DOS find the file, and where M-E starts the drive code */
const TURBO_WEAK = [
  '$a9,$4d,$20,$dd,$ed,$a9,$2d,$20,$dd,$ed,$a9,$57,$20,$dd,$ed,$a5,$05,$20,$dd,$ed,$a5,$06,$20,$dd,$ed,$a9,$20,$20,$dd,$ed',
  '$a9,$4d,$20,$dd,$ed,$a9,$2d,$20,$dd,$ed,$a9,$45,$20,$dd,$ed,$a9,$d5,$20,$dd,$ed,$a9,$06,$20,$dd,$ed,$20,$fe,$ed',
  '$a6,$b9,$86,$02,$a9,$60,$85,$b9,$20,$c0,$ff,$a5,$ba,$20,$09,$ed,$a5,$b9,$20,$c7,$ed,$20,$13,$ee,$a5,$ba,$20,$c3,$ff',
  '$20,$00,$c1,$a5,$18,$a6,$19,$85,$0c,$86,$0d,$8d,$00,$03,$8e,$01,$03,$a9,$e0,$85,$03,$a5,$03,$30,$fc,$c9,$02,$90,$f4,$c9,$7f,$f0,$03,$4c,$0a,$e6,$4c,$9e,$c1',
];

describe('the Software Turbo', () => {
  it('is known by its receive of a byte, whatever zero page byte a build keeps it in', () => {
    for (const zp of ['$fa', '$a4', '$ab']) {
      const [l, ...more] = loaders(turboReceive(zp));
      expect(more).toEqual([]);
      expect(l).toMatchObject({ id: 'softwareturbo', name: 'Software Turbo (British disks of 1986-92)', sure: 'match' });
      expect(l.how).toMatch(/^a fast LOAD of one file/);
      expect(l.parts.map(p => [p.role, p.what.split(':')[0]])).toEqual([['resident', 'receives a byte']]);
    }
    // two reads of $dd00 with a shift between them are any loader's
    expect(ids(turboReceive('$fa').replace(/ php\n| plp\n/g, ''))).not.toContain('softwareturbo');
  });

  it('is known by the send of a byte in its drive code, which a packed menu keeps where it has not the whole of it', () => {
    const [l, ...more] = loaders(TURBO_SEND);
    expect(more).toEqual([]);
    expect(l).toMatchObject({ id: 'softwareturbo', sure: 'match' });
    expect(l.parts[0]).toMatchObject({ start: 0x2000, role: 'drivecode' });
    expect(l.parts[0].what).toMatch(/^code for the 1541: it sends a byte when the C64 pulls ATN/);
  });

  it('is not known by what loaders made from it have too: its M-W, its M-E, its OPEN, the start of its drive code', () => {
    for (const bytes of TURBO_WEAK) expect(ids(` rts\n.pc = $2000\n .byte ${bytes}\n`)).not.toContain('softwareturbo');
    // with its receive they are its parts
    const l = loaders(turboReceive('$fa') + TURBO_WEAK.map((b, i) => `.pc = $${(0x2000 + i * 0x100).toString(16)}\n .byte ${b}\n`).join('')).find(x => x.id === 'softwareturbo')!;
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(['receives a byte', 'sends the drive code', 'starts the drive code', 'finds the file', 'code for the 1541, where M-E starts it']);
  });
});

/** bytes at an address, after a program that only returns: what a loader keeps as data or copies elsewhere */
const dataAt = (addr: number, hex: string): string => `.pc = $${addr.toString(16)}\n .byte ${hex.trim().split(/\s+/).map(b => `$${b}`).join(',')}\n`;
const withData = (...hex: string[]): string => ' rts\n' + hex.map((h, i) => dataAt(0x2000 + i * 0x200, h)).join('');

/** Interplay's sector loader: its send of a request's byte (2.0: asl, 1.0: lsr; the bits of $dd00 by the VIC bank), its
 *  receive, and what other loaders have too */
const IP_SEND = (shift: string, zp: string, bank: number): string => {
  const v = (n: number) => (n | bank).toString(16).padStart(2, '0');
  return `2C 00 DD 50 F9 85 ${zp} A0 04 EA EA EA A9 ${v(0x14)} ${shift} ${zp} 90 02 A9 ${v(0x34)} 8D 00 DD EA EA EA EA A9 ${v(0x04)} ${shift} ${zp} 90 02 A9 ${v(0x24)} 8D 00 DD`;
};
const IP_READS = 'AD 00 DD 4A 4A EA 4D 00 DD 4A 4A EA 4D 00 DD 4A 4A EA 4D 00 DD 8C 00 DD';
const IP_RECEIVE = `AC 12 D0 B1 3B F0 F7 2D 00 DD 8D 00 DD 09 20 A8 EA EA EA EA ${IP_READS} 45 39 A8 B9 00 C0`;
const IP_BE = '42 2D 45 20 32 20 30 20 31 38 20 31 33';
const IP_STUB = '78 D8 A9 08 8D 00 18 A9 60 8D 00 03 20 00 03 BA BD 00 01 85 15 A0 00 84 14 B1 14 99 00 07 C8 D0 F8 4C 24 07';
const TWO_BIT_SEND = 'A9 01 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18';

describe("Interplay's sector loader", () => {
  it('is known by its send of a request, in each version and VIC bank', () => {
    for (const [shift, zp, bank] of [['06', '3A', 3], ['06', 'F8', 2], ['46', 'FD', 3]] as const) {
      const l = loaders(withData(IP_SEND(shift, zp, bank))).find(x => x.id === 'interplay')!;
      expect(l).toMatchObject({ name: "Interplay's sector loader (Bard's Tale III, Wasteland, Neuromancer, Battle Chess)", sure: 'match' });
      expect(l.how).toMatch(/^a sector loader for a disk whose directory has only the boot and the loader itself/);
      expect(l.parts[0]).toMatchObject({ start: 0x2000, role: 'resident' });
      expect(l.parts[0].what).toMatch(/^the transfer: sends a request's bytes to the drive/);
    }
  });

  it('is known by its receive of a byte, which waits for a raster line of its table; the four reads alone are other loaders too', () => {
    const l = loaders(withData(IP_RECEIVE)).find(x => x.id === 'interplay')!;
    expect(l.parts[0].what).toMatch(/^receives a byte: waits for a raster line that its table allows/);
    expect(ids(withData(IP_READS))).not.toContain('interplay');
  });

  it('is not known by its B-E command, the stub that B-E starts or the send in its drive code, which other disks have', () => {
    for (const bytes of [IP_BE, IP_STUB, TWO_BIT_SEND]) expect(ids(withData(bytes))).not.toContain('interplay');
    // with its own code they are its parts
    const l = loaders(withData(IP_RECEIVE, IP_BE, IP_STUB, TWO_BIT_SEND)).find(x => x.id === 'interplay')!;
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(['receives a byte', 'drive command B-E 2 0 18 and a sector', 'code for the 1541, where B-E starts it', 'code for the 1541']);
  });
});

describe('Pirate Slayer', () => {
  it('is not known by the send in its drive code alone, which Terrorpods and Security Alert have too', () => {
    expect(ids(withData(TWO_BIT_SEND))).not.toContain('pirateslayer');
  });
});

/** Chessmaster 2000: the boot's fetch of a page, its M-E, the code in the BAM sector and the check of track 29 */
const CM_FETCH = '20 A8 FF CA 10 F7 20 AE FF A0 00 A5 BA 20 B4 FF A9 FF 20 96 FF A0 00 20 A5 FF 99 00 09 C8 D0 F7 20 AB FF';
const CM_ME = '07 A8 45 2D 4D';
const CM_BAM = '78 A9 00 8D 00 18 A2 12 86 06 86 08 CA 86 09 CA 86 07 A9 80 85 01 85 00 58 24 01 30 FC 4C 00 03';
const CM_CHECK = 'A0 00 A2 40 A9 88 B8 50 FE B8 CD 01 1C F0 09 88 D0 F5 CA D0 F2';

describe("Chessmaster 2000's boot and copy protection", () => {
  it('is known by the fetch of a page from the command channel after an M-E, and its M-E is then its part', () => {
    const l = loaders(withData(CM_FETCH, CM_ME)).find(x => x.id === 'chessmaster')!;
    expect(l).toMatchObject({ name: "Chessmaster 2000's boot and copy protection (The Software Toolworks)", sure: 'match' });
    expect(l.how).toMatch(/^a copy protection in front of the game's loader/);
    expect(l.parts.map(p => [p.role, p.what.split(':')[0]])).toEqual([['install', 'takes the loader from the drive, a page a turn'], ['command', 'drive command M-E $07a8, stored backwards']]);
    expect(ids(withData(CM_ME))).not.toContain('chessmaster');
  });

  it('is known by its drive code: the BAM sector\'s, which the Drive code tab has at $07a8, and the check of track 29', () => {
    const l = loaders(withData(CM_BAM, CM_CHECK)).find(x => x.id === 'chessmaster')!;
    expect(l.parts.map(p => p.role)).toEqual(['drivecode', 'drivecode']);
    expect(l.parts[0].what).toMatch(/^code for the 1541 at \$07a8, in the BAM sector/);
    expect(l.parts[1].what).toMatch(/^code for the 1541, the copy protection's check: on track 29/);
  });
});

/** the Kwik sector routines: the receive, the start of the drive code (377 bytes with it), and what other loaders have */
const KS_RECEIVE = 'AD 00 DD 8C 00 DD 0A 26 57 A0 03 88 D0 FD A0 07 AD 00 DD 8C 00 DD 0A 26 57';
const KS_DRIVE = 'A9 05 85 31 A5 11 30 53 A5 02 F0 51 C9 31 F0 61 C9 01 F0 06' + ' EA'.repeat(0x17a - 20);
const KS_WEAK = [
  'A2 08 49 10 06 57 90 02 09 20 8D 00 DD 29 17 A0 02 88 D0 FD CA D0 EB',
  '0A B0 02 A0 03 8C 00 18 CC 00 18 F0 FB A0 04 0A B0 02 A0 07 8C 00 18 CC 00 18 F0 FB',
  'AD 00 18 29 04 F0 F9 AD 00 18 4A 26 10 AD 00 18 29 04 D0 F9 AD 00 18 4A 26 10',
  'B9 AA 8B 20 A8 FF 88 10 F7 A0 20 BD B5 8B 20 A8 FF E8 88 D0 F6 20 AE FF',
];

describe('the Kwik sector routines', () => {
  it('are known by the receive of a byte, a bit each time the C64 turns CLK', () => {
    const l = loaders(withData(KS_RECEIVE)).find(x => x.id === 'kwiksector')!;
    expect(l).toMatchObject({ name: 'Kwik sector routines (KWIKBASROT.O; Chessmaster 2000)', sure: 'match' });
    expect(l.how).toMatch(/^sector routines for a program's own loader, not a LOAD/);
    expect(l.parts[0].what).toMatch(/^receives a byte: turns CLK and reads DATA eight times/);
    // Kwik-Load's LOAD of whole files is another loader
    expect(ids(withData(KS_RECEIVE))).not.toContain('kwikload');
  });

  it('are known by their drive code, one part that the Drive code tab has at $0300', () => {
    const l = loaders(withData(KS_DRIVE)).find(x => x.id === 'kwiksector')!;
    expect(l.parts[0]).toMatchObject({ start: 0x2000, end: 0x2000 + 0x179, role: 'drivecode' });
    expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0300: a job in the buffer/);
  });

  it('are not known by the send, the two halves of the drive\'s handshake or the M-W loop, which other loaders have', () => {
    for (const bytes of KS_WEAK) expect(ids(withData(bytes))).not.toContain('kwiksector');
    const l = loaders(withData(KS_RECEIVE, ...KS_WEAK)).find(x => x.id === 'kwiksector')!;
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(['receives a byte', 'sends a byte to the drive', 'code for the 1541', 'code for the 1541', 'sends the drive code']);
  });
});

/** SubLogic's disk routines: the boot's fetch of a sector with U1, the check of the tracks' status, Flight Simulator
 *  II's copies of the KERNAL's send and receive (zero page $b9, $bb, $bd), and its command strings */
const SL_FETCH = 'A2 0F 20 C9 FF B0 38 A0 00 B9 36 03 20 D2 FF C8 C0 0A 90 F5 20 CC FF A2 02 20 C6 FF B0 21 A0 00 20 CF FF 91 FB C8 D0 F8 20 CC FF E6 FC EE 3F 03';
const SL_CHECK = '20 A1 75 C9 74 D0 02 A9 21 AE 35 78 38 FD 37 78 18 6D 26 73 8D 26 73 E8 E8 8E 35 78 E0 12 90 CA';
const SL_SEND = 'AD 00 DD CD 00 DD D0 F8 0A 90 3F 66 B9 B0 05';
const SL_TAKE = 'AD 00 DD CD 00 DD D0 F8 0A 10 F5 66 BD AD 00 DD CD 00 DD D0 F8 0A 30 F5 C6 BB D0 E4';
const SL_U1 = '55 31 3A 32 20 30 20 31 20 30';
const SL_COMMANDS = '55 32 3A 32 20 30 20 30 31 20 30 30 49 30 23 4E 30 3A';

describe("SubLogic's disk routines", () => {
  it('are known by the boot that takes them from track 1 with U1, and its command is then its part', () => {
    const l = loaders(withData(SL_FETCH, SL_U1)).find(x => x.id === 'sublogic')!;
    expect(l).toMatchObject({ name: "SubLogic's disk routines (Flight Simulator II, Jet, Stealth Mission)", sure: 'match' });
    expect(l.how).toMatch(/^a sector loader with no drive code, and a copy protection/);
    expect(l.parts.map(p => [p.role, p.what.split(':')[0]])).toEqual([['install', "takes the program's disk routines from track 1, a sector a turn"], ['command', 'drive command U1']]);
  });

  it('are known by the check of the tracks\' status and by their own copies of the KERNAL\'s serial routines', () => {
    const l = loaders(withData(SL_CHECK, SL_SEND, SL_TAKE)).find(x => x.id === 'sublogic')!;
    expect(l.parts.map(p => p.what.split(':')[0])).toEqual(["the copy protection's check", 'sends a byte on the serial bus', 'takes a byte from the serial bus']);
    // the KERNAL's own send, with its own zero page byte, is a copy of the KERNAL and nothing of SubLogic's
    expect(ids(withData(SL_SEND.replace('66 B9', '66 95')))).not.toContain('sublogic');
  });

  it('are not known by their command strings alone', () => {
    for (const bytes of [SL_U1, SL_COMMANDS]) expect(ids(withData(bytes))).not.toContain('sublogic');
  });
});

/** The loaders and protections of single titles (The Addams Family and Elvira, The Speed Rumbler, Ghostbusters II, The
 *  Guild of Thieves, Security Alert, Suspended, Test Drive, Vampire's Empire, Football Manager 2 Expansion Kit): for
 *  each, bytes of its own code that make it known (the signs' wildcards filled in) and pieces that other loaders have
 *  too, which alone do not */
const fill = (p: string) => p.replace(/\.\./g, '12').replace(/([0-9A-F]{2})\|[0-9A-F]{2}/g, (_, a: string) => a);
const SINGLES: { id: string; name: RegExp; how: RegExp; own: string[]; shared: string[] }[] = [
  {
    id: 'escapeloader', name: /^A file loader with an escape byte/, how: /^a fast loader of whole files with drive code that stays in the drive/,
    own: ['BE 00 .. E0 .. D0 05 20 .. .. A2 .. 20 .. .. C8 CC .. .. D0 EB AD 00 .. F0 12 A2 .. 20 .. .. A2 C3 20 .. .. A9 08 8D 00 18 4C', 'C9 .. D0 .. 20 .. .. C9 .. F0 0E C9 FF F0 .. C9 F7 F0'],
    // Epyx's own send of a byte, and the read of a sector with a bump on the third try
    shared: ['46 14 A2 02 90 02 A2 00 2C 00 18 D0 FB 8E 00 18 46 14 A2 02 90 02 A2 00 2C 00 18 F0 FB 8E 00 18', 'C0 02 D0 04 A9 C0 85 .. A5 16 85 12 A5 17 85 13 A5 .. 30 FC 10'],
  },
  {
    id: 'speedrumbler', name: /^The Speed Rumbler's disk loader/, how: /^a fast LOAD of a file that the DOS keeps reading/,
    own: ['B1 30 48 29 0F AA BD .. .. AA A9 00 8D 00 18 A9 05 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18 68 4A 4A 4A 4A AA BD .. .. 8D 00 18 0A 29 0F EA 8D 00 18 C8 D0 CA', 'AD 00 DD 29 C7 8D 00 DD A9 40 2C 00 DD D0 FB AD 00 DD 29 80 D0 06 68 68 28 A9 1D 60'],
    shared: ['AD 12 D0 38 E9 31 29 07 F0 F6 C9 03 90 F2', '4D 2D 57 00 06 20 4D 2D 45 00 06 4D 2D 52 FC FF 01'],
  },
  {
    id: 'gma', name: /^GMA's loader \(Graeme Ashton/, how: /^a fast loader with drive code, and a copy protection/,
    own: ['20 42 D0 A9 .. 85 06 A9 .. 85 07 A9 E0 85 00 A5 00 30 FC C9 7F F0 02 90 F2 4C 48 D0', 'AE 00 DD BD 00 01 EA AE 00 DD 1D 08 01 EA AE 00 DD 1D 10 01 EA AE 00 DD 1D 18 01 60'],
    // the two-bit send after ATN is in Game Set Match's, Atomix's and Mystery of the Mummy's loaders too, and the read
    // of a sector's GCR bytes in Where in Europe is Carmen Sandiego's
    shared: ['2C 00 18 10 FB A9 10 8D 00 18 2C 00 18 30 FB 8A 4A 4A 4A 4A 8D 00 18 0A 29 0F', 'A9 06 85 31 20 0A F5 50 FE B8 AD 01 1C 99 00 06 C8 D0 F4 A0 BA 50 FE B8 AD 01 1C 99 00 01 C8 D0 F4 20 E0 F8'],
  },
  {
    id: 'magneticscrolls', name: /^Magnetic Scrolls' disk loader/, how: /^a sector loader with drive code that is not in any file/,
    own: ['38 2C 00 DD 50 FB 8E 00 DD 10 01 18 2C 00 DD 70 FB 8C 00 DD 2A 38 2C 00 DD 50 FB 8E 00 DD 10 01 18', '55 31 3A 35 20 30 20 31 20 30 8D 4D 2D 52 00 03 02 8D 4D 2D 45 02 03 8D'],
    shared: ['20 CF FF C9 4D D0 .. 20 CF FF C9 53 D0'],
  },
  {
    id: 'livesay', name: /^Livesay Technologies' disk system/, how: /^a disk system of its own/,
    own: ['A9 04 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18 68 EA EA 8D 00 18 EA 0A 29 0F 8D 00 18', 'AD 00 DD EA 4A 4A 0D 00 DD EA EA 4A 4A 0D 00 DD EA 4A 4A EA 4D 00 DD 8E 00 DD 45 FE 49 FF'],
    shared: ['4D 2D 57 00 00 20 00', 'A9 57 8D .. .. 20 .. .. A0 00 B9 .. .. 20 A8 FF C8 C0 20 90 F5 20 AE FF'],
  },
  {
    id: 'infocom', name: /^Infocom's interpreter/, how: /^a sector loader through the DOS, with no drive code/,
    own: ['A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 0F 90 F5 20 CC FF A2 0F 20 C9 FF A0 00 B9 .. .. 20 D2 FF C8 C0 08 90 F5 20 CC FF A2 02 20 C6 FF A0 00 20 CF FF 91 FD C8 D0 F8'],
    // the later interpreter (Leather Goddesses of Phobos) has the command's text and none of this one's code
    shared: ['55 2A 3A 32 2C 30 2C 2A 2A 2A 2C 2A 2A 2A 0D', '55 31 3A 32 2C 30 2C 30 30 30 2C 30 30 30 0D 42 2D 50 3A 32 2C 30 0D'],
  },
  {
    id: 'pickell', name: /^K\. Pickell's sector loader/, how: /^a sector loader: the C64 asks for sectors/,
    own: ['A9 FE 85 .. AD 00 DD 09 20 2C 00 DD 50 1D 30 F9 49 30 8D 00 DD 38 26 .. 2C 00 DD 10 FB 29 CF 8D 00 DD B0 E3', 'AB B9 16 F8 23 83 31 9B 3A 96 BF 93 8B 43 68 1D 93 8B 3A 92 43 9D 31 91 3A 96 BF 93 8B 43 68 1D 93 8B 3A 97'],
    shared: ['20 E4 FF 48 20 CC FF 68 C9 67 F0', '4D 2D 52 FE FF 01'],
  },
  {
    id: 'magicbytes', name: /^Vampire's Empire's disk protection/, how: /^a copy protection, and files that are not in the directory/,
    own: ['20 .. .. A2 05 BD .. .. 20 A8 FF CA 10 F7 20 AE FF 20 .. .. A2 06 BD .. .. 20 A8 FF CA 10 F7'],
    shared: ['01 02 6F 57 2D 4D', '4D 2D 57 7E 00 01'],
  },
  {
    id: 'datadup', name: /^Data Duplication's disk protection/, how: /^a copy protection \(it names itself/,
    own: ['AF FF 01 A2 FF 87 02 AF 00 01 A2 FF 87 03 E8 80 2C 80 2C BD .. .. 45 02 80 2C 9D .. .. 80 2C BD .. .. 80 2C 45 03', '50 FE B8 AD 01 1C C9 AC F0 1F C9 56 F0 1B C9 2B F0 17 C9 95 F0 13 C9 CA F0 0F C9 65 F0 0B C9 B2 F0 07 C9 59 F0 03 A9 FF 60 A9 00 60'],
    shared: ['A9 01 8D 05 DD A9 81 8D 0D DD A9 11 8D 0E DD 80 40 A2 FE 9A', '4D 2D 52 B7 05'],
  },
  {
    // Hillsfar's WESTWOOD (BattleTech and Mars Saga have the same code): the receive of a byte in four turns on ATN,
    // the drive's send and the start with U3 / U4
    id: 'westwood', name: /^Westwood's disk loader \(Questron II, BattleTech, Mars Saga, Hillsfar\)/, how: /^Westwood Associates' loader of 1988-89/,
    own: ['A9 .. 8D 00 DD AD 00 DD 10 FB A9 .. 8D 00 DD A9 01 38 E9 01 10 FC AD 00 DD 9D .. .. AD .. .. 8D 00 DD AD 00 DD 30 FB AD .. .. 8D 00 DD CA 10 D0', 'A2 03 2C 00 18 10 FB A9 10 8D 00 18 BD .. .. 29 0F 2C 00 18 30 FB 8D 00 18 2C 00 18 10 FB A9 0F 8D 00 18 2C 00 18 30 FB CA 10 D7', '18 69 33 8D .. .. 20 .. .. A9 55 20 A8 FF A9 33 20 A8 FF'],
    shared: ['AD 00 DD 29 C0 F0 06 C9 80 F0 05 D0 F3', 'A9 11 8D .. .. A2 04 A0 07 20'],
  },
  {
    // The Simpsons' TT: the installer's wait for the bus, its M-W and M-E, the load loop, the raster table from the
    // sprites, the byte for the bus at rest, and the drive's walk through the directory and take of a request;
    // Project Space Station's four M-W commands. Shared: the drive's send (Interplay's, Pirate Slayer's), the two-bit
    // send to the drive (Double Dragon's), the receive's start in both forms and its end (Interplay's), the wait for
    // CLK (Mag Max's, Cobra's, Gauntlet II's) and the raster table's start (Heart of Africa's)
    id: 'stackboot', name: /^A loader started in the drive's stack page \(Project Space Station, Sentinel Worlds I, Blades of Steel, Double Dribble, The Simpsons\)/, how: /^a fast loader whose drive code starts in the 1541's stack page/,
    own: ['A2 00 AD 00 DD 85 90 0A 0A 45 90 49 C0 29 C0 F0 09 88 D0 EE CA D0 EB 4C', 'A9 4D 20 A8 FF A9 2D 20 A8 FF A9 57 20 A8 FF A5 AE 38 ED .. .. 08 18 20 A8 FF 28 A5 AF ED .. .. 18 20 A8 FF A9 19 20 A8 FF', '4D 2D 57 80 01 19 4D 2D 57 99 01 19 4D 2D 57 B2 01 19 4D 2D 57 CB 01 19', '4D 2D 45 A9 01 0D',
      '20 .. .. 2C|8D .. .. 20 .. .. 2C|8D .. .. CA CA 8E .. .. A2 00 20 .. .. 9D .. .. E8 E0 .. D0 F5 8A 18 6D .. .. 8D .. .. 90 03 EE', 'A2 0F BD .. .. 2D 15 D0 F0 .. BC 00 D0 86 .. BD .. .. 2D 17 D0 F0 03 A2 2A', 'AD 00 DD 4A 4A 29 03 4D 00 DD 29 0F 49 FF 85 .. 60',
      'BD 00 03|06 C9 82 D0 .. BD 03 03|06 D9 .. .. D0 .. BD 04 03|06 D9 .. .. D0 .. BD 01 03|06 99 .. .. BD 02 03|06 99', '20 80 01 85 1B 0A A8 B9 .. .. 85 06 B9 .. .. 85 07 20 80 01 D0'],
    shared: ['A9 01 8D 00 18 2C 00 18 D0 FB 8E 00 18 8A 0A 29 0F 8D 00 18', 'AD 00 DD 29 0F 09 10 46 .. 90 02 09 20 8D 00 DD', '85 .. 20 .. .. 20 .. .. 20 .. .. 20 .. .. AD 00 DD 29 0F 09 20 8D 00 DD 60', 'AC 12 D0 B1 .. F0 .. 2D 00 DD 8D 00 DD 09 20 A8', 'AC 12 D0 B9 .. .. F0 .. 2D 00 DD 8D 00 DD 09 20 A8',
      '4D 00 DD 8C 00 DD 45 .. A8 B9 .. .. 60', 'A9 40 2C 00 DD F0 FB A9 7F 4A B0 FD', 'AD 11 D0 29 07 49 07 18 69 .. 85 .. A9 .. 69 00 85'],
  },
  {
    // Jingle Disk's FLOAD3.EXE: the drive's read ahead, its take and send of a byte, the installer's M-W and U3, the
    // request for a sector, the store of its bytes and the buffer's name with B-P. Shared: the two transfer routines
    // (Infocom's later interpreters have them; Advance to Boardwalk's build keeps the VIC bank at 0: and #$ec) and
    // the M-W stored backwards
    id: 'fload', name: /^FLOAD \(Jingle Disk, Advance to Boardwalk\)/, how: /^a sector loader with its drive code in one of the DOS's own buffers/,
    own: ['BD 00 04 9D 00 03 E8 D0 F7 AD 00 03 85 B5 F0 11 85 08 AD 01 03 85 B6 85 09 A9 05 85 BC A9 80 85 01', 'A9 80 85 B9 20 80 05 A8 29 04 F0 F8 78 98 09 02 8D 00 18 20 89 05 AD 00 18 29 FD 8D 00 18', '98 46 B9 90 02 09 02 8D 00 18 AD 00 18 A8 29 04 D0 F8 98 29 FD 8D 00 18 CA D0 DD 58 60',
      'A0 05 B9 .. .. 20 D2 FF 88 10 F7 A0 00 B9 .. .. 20 D2 FF C8 CC .. .. D0 F4 20 CC FF A2 0F 20 C9 FF A9 55 20 D2 FF A9 33 20 D2 FF', 'A9 01 20 .. .. A5 .. 20 .. .. A5 .. 20 .. .. 20 .. .. 85 .. 20 .. .. 85 .. 20 .. .. 85', 'A6 .. D0 0A AA A5 .. 49 FF C5 .. B0 05 8A A0 00 91 .. E6 .. D0 02 E6 .. C6 .. D0', '23 32 42 2D 50 3A 20 32 20 30 00'],
    shared: ['A9 80 85 .. AD 00 DD 09 10 8D 00 DD AD 00 DD A8 29 80 D0 F8 98 29 EF 8D 00 DD AD 00 DD A8 29 80 F0 F8 98 09 10 8D 00 DD A2 07 CA D0 FD AD 00 DD A8 29 EF 8D 00 DD 98 0A 66 .. 90 E6 A5 .. 49 FF 60', 'A9 80 85 .. AD 00 DD 09 10 8D 00 DD AD 00 DD A8 29 80 D0 F8 98 29 EC 8D 00 DD AD 00 DD A8 29 80 F0 F8 98 09 10 8D 00 DD A2 07 CA D0 FD AD 00 DD A8 29 EC 8D 00 DD 98 0A 66 .. 90 E6 A5 .. 49 FF 60',
      '85 .. A2 08 20 .. .. 20 .. .. 29 80 D0 F9 20 .. .. 20 .. .. A8 29 80 F0 F8 98 09 10 46 .. 90 02 09 20 8D 00 DD A0 07 88 D0 FD 20 .. .. CA D0 D4 60', '1F 06 00 57 2D 4D'],
  },
];

describe('the loaders and protections of single titles', () => {
  for (const s of SINGLES) {
    it(`${s.id} is known by its own code, and what other loaders have too is then its part`, () => {
      const l = loaders(withData(...s.own.map(fill), ...s.shared.map(fill))).find(x => x.id === s.id)!;
      expect(l).toMatchObject({ sure: 'match' });
      expect(l.name).toMatch(s.name);
      expect(l.how).toMatch(s.how);
      expect(l.parts.length).toBe(s.own.length + s.shared.length);
      for (const one of s.own) expect(ids(withData(fill(one)))).toContain(s.id);
    });

    it(`${s.id} is not known by the pieces other loaders have alone`, () => {
      for (const one of s.shared) expect(ids(withData(fill(one)))).not.toContain(s.id);
      expect(ids(withData(...s.shared.map(fill)))).not.toContain(s.id);
    });
  }

  it("the escape-byte loader's drive code is one part with its 1541 address, as each title has it", () => {
    const lead = fill('20 .. 06 20 .. 05 A5 0E 8D .. 06 A5 0F 8D .. 06 A0 01 A2 12 86 0E 84 0F 20 .. .. A0 02 B9 00 07 29 83 C9 82');
    // the drive code's bytes after its start: the part is all $1a6 of them
    const l = loaders(withData(lead + ' EA'.repeat(0x1a6 - lead.split(' ').length))).find(x => x.id === 'escapeloader')!;
    expect(l.parts).toHaveLength(1);
    expect(l.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000 });
    expect(l.parts[0].end).toBeGreaterThanOrEqual(0x2000 + 0x1a6 - 1);
    expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0500, where M-E starts it/);
  });

  it("Westwood's two pieces of drive code are a part each, with the address a user command starts them at", () => {
    const at500 = '18 90 09 4C 00 04 4C 04 04 18 90 4A 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0';
    const at400 = fill('78 18 90 14 18 90 66 .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. A9 10 8D 00 18 A9 12 8D 00 03 A9 01 8D 01 03');
    // as the file keeps them: the code for $0500 ($cb bytes) and, right after it, the code for $0400 ($9d bytes)
    const pad = (h: string, n: number) => h + ' EA'.repeat(n - h.split(' ').length);
    const l = loaders(withData(pad(at500, 0xcb) + ' ' + pad(at400, 0x9d))).find(x => x.id === 'westwood')!;
    expect(l).toMatchObject({ sure: 'match' });
    expect(l.parts).toHaveLength(2);
    expect(l.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000, end: 0x2000 + 0xcb });
    expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0500, where the DOS's U3 starts it/);
    expect(l.parts[1]).toMatchObject({ role: 'drivecode', start: 0x2000 + 0xcb });
    expect(l.parts[1].what).toMatch(/^code for the 1541 at \$0400, where the DOS's U4 starts it/);
  });

  it("the other builds of Westwood's drive code are known from their starts, each with its length and address", () => {
    // [the code for $0500, its length, who has it, the code for $0400 after it and its length]
    const builds: [string, number, RegExp, string?, number?][] = [
      ['18 90 09 4C 00 04 4C 04 04 18 90 46 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0', 0xb3, /as BattleTech's WESTWOOD has it/, '78 18 90 14 18 90 64 .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. .. A9 10 8D 00 18 A9 12 8D 00 03 A9 01 8D 01 03', 0xa0],
      ['18 90 0C 4C 00 04 4C 00 04 18 90 4D 18 90 3E 78 A9 00 85 85 20 18 C1 AD 00 03 D0 04 A9 07 D0', 0xbf, /as BattleTech's CREATE and VERIFY have it/, '78 AD FE 04 F0 20 85 06 AD FF 04 85 07 20 18 C1 A2 03 A9 90 85 00 58 A5 00 30 FC', 0x29],
      ['78 A9 00 85 85 AD 00 1C 09 08 8D 00 1C A9 .. 8D 00 03 A9 .. 8D 01 03 AD 01 03 85 07', 0xa7, /as Questron II's MAIN\.OBJ has it/],
      ['78 A9 00 85 85 F0 01 00 20 18 C1 A9 00 F0 09 AD 00 03 D0 0E A9 07 D0', 0xc7, /as Questron II's FRONT has it/],
    ];
    const pad = (h: string, n: number) => fill(h) + ' EA'.repeat(n - h.split(' ').length);
    for (const [at500, n500, who, at400, n400] of builds) {
      const l = loaders(withData(pad(at500, n500) + (at400 ? ' ' + pad(at400, n400!) : '') + ' 00 00')).find(x => x.id === 'westwood')!;
      expect(l).toMatchObject({ sure: 'match' });
      expect(l.parts).toHaveLength(at400 ? 2 : 1);
      expect(l.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000, end: 0x2000 + n500 });
      expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0500, where the DOS's U3 starts it/);
      expect(l.parts[0].what).toMatch(who);
      if (at400) {
        expect(l.parts[1]).toMatchObject({ role: 'drivecode', start: 0x2000 + n500, end: 0x2000 + n500 + n400! });
        expect(l.parts[1].what).toMatch(/^code for the 1541 at \$0400, where the DOS's U4 /);
      }
    }
  });

  it("the stack-page loader's bootstrap and main drive code are a part each, with where each build runs", () => {
    const boot = 'A0 04 A9 04 2C 00 18 30 1D F0 F9 AD 00 18 4A 66 14 A9 04 2C 00 18 30 0E D0 F9 AD 00 18 4A 66 14 88 D0 DF A5 14 60 68 68 60 78 A9 08 8D 00 18 A9 01 2C 00 18 F0 FB 8D 00 18 A2 00 20 80 01 9D 00';
    const main = 'A9 08 8D 00 18 AD 00 1C 09 08 8D 00 1C A9 01 85 1C A9 08 8D 00 18 AD 07 1C A0 01 8C 05 1C 8D 07 1C A0 0A 84 8B 58 A9 B0 85 00 A5 00 30 FC 58 A9 80 85 00 A5 00 30 FC C9 01 F0 18 C6 8B 30 E4 D0 04 A9 C0 85 00 A5 16 85 12 A5 17 85 13 A5 00 30 FC 10 DB 78';
    const two = ' 04 20 80 01 9D 00 05 E8 D0 F1 4C CB 04', four = ' 04 20 80 01 9D 00 05 20 80 01 9D 00 06 20 80 01 9D 00 07 E8 D0 E5';
    // [the bootstrap's end and length, the main code's own bytes and length, the pages and who has the build]
    const builds: [string, number, string, number, RegExp][] = [
      [two, 0x4d, ' A5 23 30 07 C5 17 F0 11 4C C0 04', 0x200, /^code for the 1541 at \$0400, two pages, as The Simpsons has it/],
      [two, 0x4d, ' AE 01 03 86 07 AD 00 03 85 06', 0x200, /^code for the 1541 at \$0400, two pages, as Blades of Steel has it/],
      [four, 0x69, ' A5 23 C5 17 F0 03 4C E7 04', 0x3fe, /^code for the 1541 at \$0400, four pages, as Sentinel Worlds I has it/],
    ];
    const pad = (h: string, n: number) => h + ' EA'.repeat(n - h.split(' ').length);
    for (const [bootEnd, nBoot, own, nMain, what] of builds) {
      // as the files keep them: the bootstrap and, right after it, the main code
      const l = loaders(withData(pad(boot + bootEnd, nBoot) + ' ' + pad(main + own, nMain) + ' 00 00')).find(x => x.id === 'stackboot')!;
      expect(l).toMatchObject({ sure: 'match' });
      expect(l.parts).toHaveLength(2);
      expect(l.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000, end: 0x2000 + nBoot });
      expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0180, in its stack page/);
      expect(l.parts[1]).toMatchObject({ role: 'drivecode', start: 0x2000 + nBoot, end: 0x2000 + nBoot + nMain });
      expect(l.parts[1].what).toMatch(what);
    }
    // Project Space Station: the main code (a page for $0500) and the bootstrap are apart in its file
    const pss = loaders(withData(pad('20 80 01 AA 86 A3 38 B0 06 20 80 01 9D 00 02 CA 10 F7 A9 08 8D 00 18 AD 00 1C 09 08 8D 00 1C', 0xee) + ' 00 00', boot + ' 05 E8 D0 F7 E8 86 1C 4C 00 05 00 00')).find(x => x.id === 'stackboot')!;
    expect(pss.parts).toHaveLength(2);
    expect(pss.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000, end: 0x2000 + 0xee });
    expect(pss.parts[0].what).toMatch(/^code for the 1541 at \$0500, a page, as Project Space Station has it/);
    expect(pss.parts[1]).toMatchObject({ role: 'drivecode', start: 0x2200, end: 0x2200 + 0x4a });
    expect(pss.parts[1].what).toMatch(/^code for the 1541 at \$0180, in its stack page, where four M-W commands/);
  });

  it("FLOAD's drive code is one part with the address the DOS's U3 starts it at", () => {
    const lead = fill('A9 00 85 B5 A9 10 8D 00 18 20 91 05 58 C9 01 F0 01 60 20 91 05 85 B7 20 91 05 85 B8 C5 B6 D0 .. A5 B7 C5 B5 D0');
    // the drive code's bytes after its start: the part is all $10a of them, $0500-$0609 in the drive
    const l = loaders(withData(lead + ' EA'.repeat(0x10a - lead.split(' ').length) + ' 00 00')).find(x => x.id === 'fload')!;
    expect(l).toMatchObject({ sure: 'match' });
    expect(l.parts).toHaveLength(1);
    expect(l.parts[0]).toMatchObject({ role: 'drivecode', start: 0x2000, end: 0x2000 + 0x10a });
    expect(l.parts[0].what).toMatch(/^code for the 1541 at \$0500, where the DOS's U3 starts it/);
  });
});

/** fixtures/prg/loader-demo.prg (the e2e tests open it): an installer that sends drive code with M-W and starts it with
 *  M-E, the drive code, and a Spindle 3 resident page at $0c00 that the program calls */
export const LOADER_DEMO = OTHER.replace(' jsr receive\n', ' jsr $0c00\n') + SPINDLE3.replace(' jsr $0200\n rts\n.pc = $0200\n', '.pc = $0c00\n').replace('store: sta $0300', 'store: sta $0d00');

describe('the loader fixture', () => {
  it('is fixtures/prg/loader-demo.prg, which the e2e tests open', async () => {
    const { readFileSync, writeFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const { makePrg } = await import('../src');
    const f = fromSource('loader-demo.prg', BASIC + LOADER_DEMO), prg = makePrg(f.load, f.bytes);
    const path = join(__dirname, '../../../fixtures/prg/loader-demo.prg');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, prg);
    expect(new Uint8Array(readFileSync(path))).toEqual(prg);
    const A = analyze({ name: 'loader-demo', files: [f] });
    expect(A.loaders.map(l => [l.id, l.parts.map(p => p.role)])).toEqual([['spindle', ['install', 'command', 'command', 'resident', 'drivecode']]]);
  });
});
