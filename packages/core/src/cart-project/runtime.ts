/* Mimir's own code in a cartridge project (spec 10.7, Cartridge).
 *
 * The routines: what a program calls to get at the rest of its cartridge. Code that changes the bank cannot lie in the
 * bank it takes away, so they are in RAM. The cartridge has them in bank 0, and after them the list of the resources
 * (a table for each thing that is to be known of one: its bank, where in it, where it goes, how long it is).
 *  - bank: another bank in. The register cannot be read back, so `now` keeps its number.
 *  - call: a routine in another bank, and back to the bank it was called from. All it keeps is on the stack, so an
 *    interrupt may call it too, and a routine it has called.
 *  - load: a resource to where it goes in RAM, over as many banks as it is in, unpacked if it was packed.
 *
 * The start-ups: the one that copies a program to RAM and starts it, and the one an EasyFlash needs. */
import { assemble } from '@mimir/brokkr';
import type { Addr } from '../types';
import { h2, h4 } from '../util/hex';
import type { CartProfile } from './profiles';

/** the zero page bytes the routines use while they load */
export const CART_ZP_BYTES = 7;
/** what the list has of each resource, a byte for each */
export const CART_LIST_BYTES = 8;
/** the KERNAL's RTI, where the NMI goes when RESTORE is to do nothing */
export const KERNAL_RTI = 0xfec1;

export interface CartRoutinesOptions {
  /** where they run, and the first of their bytes in the zero page */
  at: Addr; zp: number;
  profile: Pick<CartProfile, 'key' | 'bankSize'>;
  /** the cartridge has more than one bank */
  banked: boolean;
  /** resources that lie in the cartridge as they are, and packed ones */
  raw: boolean; packed: boolean;
  /** the list's address in bank 0 (any, to ask how long the routines are), and how many resources it has */
  list: Addr; count: number;
  /** how the program is started that the cartridge copies to RAM (the first one of the list) */
  start?: CartStartOptions | null;
}
export interface CartStartOptions {
  /** where it is, and its first instruction; `run`: it has a BASIC line, and BASIC's RUN starts it */
  at: Addr; end: Addr; entry: Addr; run: boolean;
  /** the cartridge goes away first; BASIC is there when it starts; the screen's memory was used meanwhile */
  off: boolean; basic: boolean; clear: boolean;
}

/** where each of them is (missing: the cartridge has no use for it) */
export interface CartRoutines {
  bytes: Uint8Array;
  /** the byte with the number of the bank that is in */
  now: Addr; bank?: Addr; call?: Addr; load?: Addr; loadTo?: Addr; start?: Addr;
}

const lines = (l: readonly string[]): string => l.map(x => (x.endsWith(':') ? `${x}\n` : `        ${x}\n`)).join('');

/** the register written with the bank's number in A: keeps A (but an Ocean's), X and Y */
function setBank(key: CartProfile['key']): string {
  if (key === 'ocean') return '        ora #$80\n        sta $de00\n';
  // (the number is the address's low byte)
  if (key === 'c64gs') return '        sta bankAt + 1\nbankAt: sta $de00\n';
  return '        sta $de00\n';
}
/** what takes the cartridge away, as two instructions */
export const cartOffCode = (key: CartProfile['key']): string[] => (key === 'easyflash' ? ['lda #$04', 'sta $de02'] : ['lda #$80', 'sta $de00']);

/** the routines' source (Brokkr's assembler: Kick Assembler's way of writing) */
export function cartRoutinesSource(o: CartRoutinesOptions): string {
  const end = (0x8000 + o.profile.bankSize) >> 8, load = o.raw || o.packed;
  const list = (n: number) => `LIST + ${n * o.count},x`;
  const out: string[] = [`.const ZP = $${h2(o.zp)}
.const LIST = $${h4(o.list)}
.label SRC = ZP
.label DST = ZP + 2
.label FROM = ZP + 4
.label LEN = ZP + 6
* = $${h4(o.at)}
now:    .byte 0                         // the bank that is in
`];
  if (o.banked) out.push(`bank:   sta now                         // A: the bank
${setBank(o.profile.key)}        rts

call:   php                             // A: the bank, X and Y: the routine's address, low and high
        sei
        sta callBank + 1
        pla
        sta callFlags + 1
        lda now                         // on the stack: the bank to come back to,
        pha
        lda #>(back - 1)                // where the routine's rts goes,
        pha
        lda #<(back - 1)
        pha
        tya                             // and the routine, with the flags as they came, for rti
        pha
        txa
        pha
callFlags:
        lda #0
        pha
callBank:
        lda #0
        jsr bank
        rti
back:   php                             // what the routine gives in A, X, Y and the flags is kept
        pha
        txa
        pha
        tsx
        lda $0104,x
        jsr bank
        lda $0103,x                     // the flags and A a step up, over the bank
        sta $0104,x
        lda $0102,x
        sta $0103,x
        pla
        tax
        pla
        pla
        plp
        rts
`);
  if (load) {
    out.push(`loadTo: sta DST                         // X: the resource, A and Y: where to, low and high
        sty DST + 1
        lda #1
        .byte $2c                       // (the next instruction is passed over)
load:   lda #0                          // X: the resource, to where the list says
        sta LEN
        php
        lda $01
        pha
        and #2                          // with the KERNAL out the interrupts are at $fffe in RAM: they wait
        bne loadIn
        sei
loadIn: lda #$37                        // the cartridge and the KERNAL in
        sta $01
${o.banked ? `        lda now
        pha
        lda #0                          // the list is in bank 0
        jsr bank
` : ''}        lda LEN
        bne loadAt
        lda ${list(3)}
        sta DST
        lda ${list(4)}
        sta DST + 1
loadAt: lda ${list(1)}
        sta SRC
        lda ${list(2)}
        sta SRC + 1
`);
    if (o.raw && o.packed) out.push(`        lda ${list(7)}
        beq raw
        jmp unpack
`);
    // as it is: (5) the bytes of the first round of the counter, (6) its rounds
    if (o.raw) out.push(`raw:    lda ${list(6)}
        sta LEN
${o.banked ? `        ldy ${list(0)}
` : ''}        lda ${list(5)}
        tax
${o.banked ? `        tya
        jsr bank
` : ''}        ldy SRC                         // Y from the byte's place in its page, and DST as much lower
        sec
        lda DST
        sbc SRC
        sta DST
        bcs rawGo
        dec DST + 1
rawGo:  lda #0
        sta SRC
rawByte:
        lda (SRC),y
        sta (DST),y
        iny
        bne rawNext
        inc DST + 1
        jsr page
rawNext:
        dex
        bne rawByte
        dec LEN
        bne rawByte
${o.packed ? '        jmp loaded\n' : ''}`);
    // packed: (5), (6) its length unpacked less one
    if (o.packed) out.push(`unpack: ldy #$37
        lda DST                         // where does it end?
        clc
        adc ${list(5)}
        lda DST + 1
        adc ${list(6)}
        bpl open                        // below $8000, or in $c000-$cfff: in RAM whatever $01 says
        cmp #$d0
        bcs under
        lda DST + 1
        cmp #$c0
        bcs open
under:  sei                             // under the ROMs, which are out as what is unpacked is read again
        ldy #$35
open:   sty matchPort + 1
${o.banked ? `        lda ${list(0)}
        jsr bank
` : ''}        ldy #0
        sty lastLow + 1
        sty lastHigh + 1
token:  jsr byte                        // Brokkr's fast format (packages/brokkr/src/fast.ts), read forward
        cmp #$80
        bcs mid
        cmp #$20
        bcc literal
        cmp #$40
        bcc tiny
        cmp #$60
        bcc long
        and #$1f                        // 011LLLLL: L bytes at the last offset again, 0 at the end
        beq unpacked
        ldx #3
        jsr length
        bcc match
unpacked:
        jmp loaded
tiny:   tax                             // 001LOOOO: L + 2 bytes at offset O + 1
        and #$0f
        sta lastLow + 1
        sty lastHigh + 1
        txa
        ldx #0
        jsr nibble
        bcc match
mid:    tax                             // 1LLLOOOO O: L + 2 bytes at offset O + 1
        and #$0f
        sta lastHigh + 1
        txa
        ldx #1
        jsr nibble
        jsr byte
        sta lastLow + 1
        jmp match
long:   ldx #2                          // 010LLLLL O O: L + 3 bytes at offset O + 1
        jsr length
        jsr byte
        sta lastHigh + 1
        jsr byte
        sta lastLow + 1
match:  clc                             // FROM = DST less the offset
        lda DST
lastLow:
        sbc #0
        sta FROM
        lda DST + 1
lastHigh:
        sbc #0
        sta FROM + 1
matchPort:
        lda #$37
        sta $01
        ldx LEN
matchByte:
        lda (FROM),y
        sta (DST),y
        iny
        dex
        bne matchByte
        lda #$37
        sta $01
copied: clc
        lda DST
        adc LEN
        sta DST
        bcc copiedGo
        inc DST + 1
copiedGo:
        ldy #0
        jmp token
literal:
        adc #1                          // 000LLLLL: the L + 1 bytes that follow
        sta LEN
        tax
        adc SRC
        sta FROM
        lda SRC + 1
        adc #0
        sta FROM + 1
        cmp #$${h2(end)}
        bcs literalSlow                 // up to the end of what is seen of the cartridge: a byte at a time
literalByte:
        lda (SRC),y
        sta (DST),y
        iny
        dex
        bne literalByte
        lda FROM
        sta SRC
        lda FROM + 1
        sta SRC + 1
        bne copied
literalSlow:
        jsr byte
        sta (DST),y
        inc DST
        bne literalNext
        inc DST + 1
literalNext:
        dex
        bne literalSlow
        jmp token
nibble: lsr                             // a length, of the kind in X, into LEN; the carry is clear after it
        lsr
        lsr
        lsr
length: and lengthFull,x
        cmp lengthFull,x
        beq lengthMore
        adc lengthBase,x
        sta LEN
        rts
lengthMore:
        clc
        adc lengthBase,x
        sta LEN
        jsr byte
        clc
        adc LEN
        sta LEN
        rts
lengthFull:
        .byte 1, 7, 31, 31
lengthBase:
        .byte 2, 2, 3, 0
byte:   lda (SRC),y                     // the next byte of the cartridge; Y is 0, X is kept
        inc SRC
        bne byteGot
        pha
        jsr page
        pla
byteGot:
        rts
`);
    out.push(`loaded:
${o.banked ? `        pla
        jsr bank
` : ''}        pla
        sta $01
        plp
        rts
page:   inc SRC + 1                     // the next page, in the next bank after the last one of this
${o.banked ? `        lda SRC + 1
        cmp #$${h2(end)}
        bne pageIn
        lda #$80
        sta SRC + 1
        lda now
        adc #0                          // (the carry is set)
        jsr bank
pageIn: ` : '        '}rts
`);
  }
  if (o.start) out.push(startSource(o.profile.key, o.start));
  return out.join('');
}

/** the start of a program that is in the cartridge to be copied to RAM */
function startSource(key: CartProfile['key'], s: CartStartOptions): string {
  const out = ['ldx #0', 'jsr load', ...(s.off ? cartOffCode(key) : [])];
  // BASIC's pointers to the end of the program, as after a LOAD
  if (s.basic) {
    const end = s.at <= 0x0802 && s.end > 0x0801 ? s.end : 0x0803;
    for (const [v, a] of [[end & 0xff, 0x2d], [end >> 8, 0x2e]]) out.push(`lda #$${h2(v)}`, ...[0, 2, 4].map(k => `sta $${h2(a + k)}`));
  }
  // where it goes, one after the other: RUN is BASIC's CLR and its loop; a program that ends with rts comes back to READY.
  const way: string[] = s.run ? ['$a659', '$a7ae'] : [`$${h4(s.entry)}`, s.basic ? '$a474' : s.clear ? '$0100' : 'ends'];
  if (s.clear) {
    way.unshift('$ff81'); // (the KERNAL clears the screen, and these instructions with it)
    if (!s.run && !s.basic) out.push('lda #$4c', 'sta $0100', 'lda #$00', 'sta $0101', 'lda #$01', 'sta $0102');
  }
  for (const a of way.slice(1).reverse()) out.push(`lda #>(${a} - 1)`, 'pha', `lda #<(${a} - 1)`, 'pha');
  out.push('cli', `jmp ${way[0]}`);
  if (way.includes('ends')) out.push('ends:', 'jmp ends');
  return `start:\n${lines(out)}`;
}

export function cartRoutines(o: CartRoutinesOptions): CartRoutines {
  const a = assemble(cartRoutinesSource(o)), l = a.labels;
  return {
    bytes: a.bytes, now: l.now, ...(o.banked ? { bank: l.bank, call: l.call } : {}), ...(o.raw || o.packed ? { load: l.load, loadTo: l.loadTo } : {}), ...(o.start ? { start: l.start } : {}),
  };
}

/** What the KERNAL's reset does after its look for a cartridge, but for the test of all of the RAM, which takes more than
 *  a second: the I/O, the KERNAL's own memory, its vectors and the screen. Instructions, one a line. */
export const CART_SET_UP: readonly string[] = [
  'sei', 'ldx #$ff', 'txs', 'cld',
  'lda #$08', 'sta $d016',
  'jsr $ff84',
  // (with Y, as the KERNAL: there is no sta $02,y of two bytes, which would go round to $00 and $01)
  'lda #0', 'tay',
  'clear:', 'sta $0002,y', 'sta $0200,y', 'sta $0300,y', 'iny', 'bne clear',
  'lda #$3c', 'sta $b2', 'lda #$03', 'sta $b3', 'lda #$08', 'sta $0282', 'lda #$80', 'sta $0284', 'lda #$04', 'sta $0288',
  'jsr $ff8a', 'jsr $ff81',
];

/** how `n` bytes are copied from `from` to `to`, page by page with X; the last round ends at the last byte */
export function cartCopy(from: string, to: string, n: number): string[] {
  const at = (s: string, k: number) => (k ? `${s} + ${k}` : s);
  const pages = n <= 256 ? [0] : [...Array.from({ length: Math.ceil(n / 256) - 1 }, (_, i) => i * 256), n - 256];
  return ['ldx #0', 'copy:', ...pages.flatMap(k => [`lda ${at(from, k)},x`, `sta ${at(to, k)},x`]), 'inx', ...(n < 256 ? [`cpx #${n}`] : []), 'bne copy'];
}

/** where the KERNAL's NMI goes on when a cartridge has nothing to do for RESTORE: as without one, or back at once */
export const NMI_GOES_ON = 0xfe5e, NMI_DONE = 0xfebc;

/** The start-up of a program that runs in RAM, at $8000 in bank 0: the header, the C64 set up as for a program that is
 *  started with RUN, the routines put in RAM, and on to their `start`. `top`: the end of BASIC's memory. */
export function cartBoot(o: { from: Addr; to: Addr; bytes: number; start: Addr; basic: boolean; top: Addr; clear: boolean }): Uint8Array {
  return assemble(`* = $8000
        .word boot, $${h4(o.basic ? NMI_GOES_ON : NMI_DONE)}
        .byte $c3, $c2, $cd, $38, $30
boot:
${lines(CART_SET_UP)}        ldx #$${h2(o.top & 0xff)}                        // the end of BASIC's memory, its vectors, and its pointers
        ldy #$${h2(o.top >> 8)}
        clc
        jsr $ff99
        jsr $e453
        jsr $e3bf
        lda #0                          // no BASIC program
        sta $0801
        sta $0802
        sei
${o.clear ? '        lda #$0b                        // the screen off: its memory is used meanwhile\n        sta $d011\n' : ''}${lines(cartCopy(`$${h4(o.from)}`, `$${h4(o.to)}`, o.bytes))}        jmp $${h4(o.start)}
`).bytes;
}

/** how long the EasyFlash's start is (it ends at the last byte of bank 0) */
export const EASYFLASH_START_BYTES = 0x80;
/**
 * The start of an EasyFlash, the last bytes of bank 0's ROMH. At power-on and reset the cartridge is in Ultimax mode: the
 * C64 has its first 4 KB of RAM and no KERNAL, and starts through the vector at $fffc here. So a routine is put on the
 * stack page, which looks for the keys that turn an EasyFlash off (RUN/STOP, Q and the C= key), shows the cartridge as
 * 16 KB at $8000 and goes to the KERNAL's reset, which finds CBM80 there as with any other cartridge.
 */
export function easyFlashStart(): Uint8Array {
  const at = 0x10000 - EASYFLASH_START_BYTES;
  const a = assemble(`* = $${h4(at)}
reset:  sei
        ldx #$ff
        txs
        cld
        lda #$08                        // the VIC refreshes the RAM from here on
        sta $d016
wait:   sta $0100,x                     // (the RAM has to be written a while before it keeps what it is given)
        dex
        bne wait
        ldx #ramEnd - ram - 1
copy:   lda ram,x
        sta $0100,x
        dex
        bpl copy
        jmp $0100
ram:    lda #$7f                        // the keyboard's row with the three keys
        sta $dc00
        ldx #$ff
        stx $dc02
        inx
        stx $dc03
        lda $dc01
        stx $dc02
        stx $dc00
        and #$e0
        cmp #$e0
        beq ramOn
        lda #$04                        // one is held: the C64 without the cartridge
        .byte $2c
ramOn:  lda #$87                        // 16 KB at $8000, the light on
        sta $de02
        jmp ($fffc)                     // the KERNAL's reset
ramEnd:
`);
  const out = new Uint8Array(EASYFLASH_START_BYTES).fill(0xff);
  if (a.bytes.length > out.length - 6) throw new Error('The EasyFlash\'s start is too long');
  out.set(a.bytes);
  // the NMI and the IRQ go to an RTI of its own
  const rti = at + a.bytes.length;
  out[a.bytes.length] = 0x40;
  out.set([rti & 0xff, rti >> 8, at & 0xff, at >> 8, rti & 0xff, rti >> 8], out.length - 6);
  return out;
}
