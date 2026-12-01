/* Integration: a cartridge in Sindri's C64 (packages/sindri/src/cart.ts) is seen as the real VICE sees it. For each
 * kind of cartridge a test cartridge is made whose code copies a small runner into RAM at $0200 and lets it go through
 * a list of steps: write a byte somewhere (the cartridge's registers, $01, RAM under a ROM), read somewhere (a read can
 * choose a bank), or sample an address into a checksum. Each bank's ROM holds its own marker bytes, so the checksum
 * says which bank and which of ROML, ROMH, RAM, BASIC and the character ROM were where. The runner ends by writing the
 * checksum to $d7ff: VICE's debug cartridge makes that its exit code, and Sindri's C64 keeps it in the SID's mirror.
 * The two must give the same.
 * VICE runs headless (-console) with a config file of its own. Runs when VICE and its ROMs are found. */
import { describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { C64, Cart, POWER_ON, type CartImage } from '@mimir/sindri';
import { makeCrt, parseCrt, repairCrt } from '../src/c64/crt';
import { findC64Roms, findVice, prepareVice } from '../src/node';
import { fromSource } from './helpers/programs';

const vice = process.env.VICE || findVice();
const roms = findC64Roms();

/** a step of the runner: write `v` to `a`, read `a` (and drop what it gives), or sample `a` into the checksum */
// ('n': read `a` that many times)
type Step = ['w', number, number] | ['r', number] | ['s', number] | ['n', number, number];
const KIND = { s: 2, r: 1, w: 0, n: 3 } as const;

/** the runner at $0200, its steps after it (four bytes each: the kind, the address, the value) and $ff at their end */
// (`quiet`: it ends without writing the checksum: the run goes on, with the freeze button)
function runner(steps: Step[], quiet = false): { bytes: Uint8Array; hang: number } {
  const code = fromSource('runner.prg', `.pc = $0200
run:    ldy #0
        sty sum
next:   lda steps,y
        cmp #$ff
        beq done
        tax
        lda steps+1,y
        sta ptr+1
        sta ptr2+1
        sta ptr3+1
        sta ptr4+1
        lda steps+2,y
        sta ptr+2
        sta ptr2+2
        sta ptr3+2
        sta ptr4+2
        lda steps+3,y
        iny
        iny
        iny
        iny
        cpx #0
        beq write
        cpx #1
        beq read
        cpx #3
        beq many
ptr:    lda $ffff
        sta tmp
        lda sum
        asl
        adc #0
        eor tmp
        sta sum
        jmp next
write:
ptr2:   sta $ffff
        jmp next
read:
ptr3:   bit $ffff
        jmp next
many:   tax
ptr4:   bit $ffff
        dex
        bne ptr4
        jmp next
done:   lda sum
${quiet ? '' : '        sta $d7ff'}
hang:   jmp hang
sum:    .byte 0
tmp:    .byte 0
steps:
`).bytes;
  const table = steps.flatMap(s => [KIND[s[0]], s[1] & 0xff, s[1] >> 8, s[0] === 'w' || s[0] === 'n' ? s[2] : 0]);
  const bytes = Uint8Array.from([...code, ...table, 0xff]);
  // (the steps are indexed by a byte, and the cartridge copies two pages)
  if (table.length >= 0x100 || bytes.length > 0x200) throw new Error(`the runner and its ${steps.length} steps are ${bytes.length} bytes: more than the cartridge copies, or more steps than 63`);
  // (the jmp to itself: where the run ends)
  let hang = -1;
  for (let i = 0; i + 2 < code.length; i++) if (code[i] === 0x4c && (code[i + 1] | (code[i + 2] << 8)) === 0x0200 + i) hang = 0x0200 + i;
  return { bytes, hang };
}

/** 8 KB of a bank's ROM: a marker a 4 KB that says which bank and which of ROML (base $40) and ROMH (base $80) */
const rom = (base: number, bank: number) => Uint8Array.from({ length: 0x2000 }, (_, o) => (base + bank * 4 + (o >> 12)) & 0xff);

/** the code that copies the runner (512 bytes after it, at `at` + $100) to $0200 and starts it, assembled at `at` */
const boot = (at: number, head: string) => fromSource('boot.prg', `.pc = $${at.toString(16)}
${head}
start:  sei
        ldx #$ff
        txs
        ldx #0
copy:   lda $${(at + 0x100).toString(16)},x
        sta $0200,x
        lda $${(at + 0x200).toString(16)},x
        sta $0300,x
        inx
        bne copy
        jmp $0200
`).bytes;

/** bank 0's ROML with the CBM80 start (the KERNAL's reset jumps to it) and the runner */
// (`bank`: the bank it is, for its markers: some cartridges start with another than the first)
function startLo(run: Uint8Array, bank = 0): Uint8Array {
  const b = rom(0x40, bank);
  b.set(boot(0x8000, '.word start, start\n.byte $c3, $c2, $cd, $38, $30'), 0);
  b.set(run, 0x100);
  return b;
}
/** bank 0's ROMH for a cartridge that starts in Ultimax mode: the reset vector at its end, the start and the runner */
function startHi(run: Uint8Array): Uint8Array {
  const b = rom(0x80, 0);
  b.set(boot(0xe100, ''), 0x100);
  b.set(run, 0x200);
  b.set([0x00, 0xe1, 0x00, 0xe1, 0x00, 0xe1], 0x1ffa);
  return b;
}

/** the processor port as a program sets it up (the KERNAL has not yet when a cartridge starts), then $01 */
const port = (v: number): Step[] => [['w', 0x0000, 0x2f], ['w', 0x0001, v]];

interface Case { name: string; image: (run: Uint8Array) => CartImage; steps: Step[] }

const lo16 = (bank: number, lo: Uint8Array = rom(0x40, bank)) => Uint8Array.from([...lo, ...rom(0x80, bank)]);
const FREEZERS = ['Action Replay', 'Atomic Power', 'Super Snapshot V5', 'The Final Cartridge III', 'Retro Replay'];

const CASES: Case[] = [
  {
    name: 'a plain 8 KB cartridge',
    image: run => ({ hw: 0, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }] }),
    steps: [['s', 0x9000], ['s', 0xa000], ['s', 0xe000], ['w', 0x9000, 0x55], ['s', 0x9000],
      // LORAM off: no ROML, and RAM is what the write went to
      ...port(0x36), ['s', 0x9000], ['s', 0xa000], ...port(0x37), ['s', 0x9000], ['s', 0xa000],
      // the character ROM in the I/O's place
      ...port(0x33), ['s', 0xd000], ['s', 0x9000], ...port(0x37)],
  },
  {
    name: 'a plain 16 KB cartridge',
    image: run => ({ hw: 0, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: lo16(0, startLo(run)) }] }),
    steps: [['s', 0x9000], ['s', 0xb000], ['s', 0xe000], ['w', 0x9000, 0x55], ['w', 0xb000, 0x66],
      // LORAM off: RAM at $8000, ROMH stays; HIRAM off: RAM at $a000 too
      ...port(0x36), ['s', 0x9000], ['s', 0xb000], ...port(0x35), ['s', 0x9000], ['s', 0xb000],
      // all RAM, a byte put at $d000; then CHAREN and HIRAM off with LORAM on: RAM there with a 16 KB cartridge
      ...port(0x34), ['w', 0xd000, 0x77], ...port(0x31), ['s', 0xd000], ['s', 0xb000],
      ...port(0x33), ['s', 0xd000], ['s', 0xb000], ['s', 0x9000], ...port(0x32), ['s', 0xd000], ['s', 0xb000], ['s', 0x9000], ...port(0x37)],
  },
  {
    name: 'a plain Ultimax cartridge',
    image: run => ({ hw: 0, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40, 0) }, { bank: 0, load: 0xe000, bytes: startHi(run) }] }),
    steps: [['s', 0x9000], ['s', 0xf000], ['w', 0x0c00, 0x12], ['s', 0x0c00],
      // (whatever $01 says: a write to ROML's place goes nowhere)
      ...port(0x34), ['s', 0x9000], ['s', 0xf000], ['w', 0x9000, 0x55], ['s', 0x9000], ...port(0x37)],
  },
  {
    name: 'Magic Desk',
    image: run => ({ hw: 19, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, ...[1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40, b) }))] }),
    steps: [['s', 0x9000], ['w', 0x9000, 0x55], ['w', 0xde00, 1], ['s', 0x9000], ['w', 0xde00, 3], ['s', 0x9000], ['s', 0xa000],
      // bit 7: the cartridge is gone, RAM is there; then back in another bank
      ['w', 0xde00, 0x80], ['s', 0x9000], ['w', 0xde00, 0x82], ['s', 0x9000], ['w', 0xde00, 2], ['s', 0x9000], ['w', 0xde00, 0], ['s', 0x9000]],
  },
  {
    name: 'Ocean',
    image: run => ({ hw: 5, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, ...[1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40, b) }))] }),
    steps: [['s', 0x9000], ['s', 0xb000], ['w', 0xde00, 1], ['s', 0x9000], ['s', 0xb000], ['w', 0xde00, 3], ['s', 0x9000], ['s', 0xb000],
      ['w', 0xde00, 0x82], ['s', 0x9000], ['s', 0xb000], ['w', 0xde00, 0], ['s', 0x9000], ['s', 0xe000]],
  },
  {
    name: 'Fun Play',
    image: run => ({ hw: 7, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, // (a Fun Play's banks are numbered by the register value that chooses them)
      ...[0x08, 0x10, 0x01, 0x09].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40, b) }))] }),
    steps: [['s', 0x9000], ['w', 0x9000, 0x55], ['w', 0xde00, 0x08], ['s', 0x9000], ['w', 0xde00, 0x10], ['s', 0x9000], ['w', 0xde00, 0x01], ['s', 0x9000],
      ['w', 0xde01, 0x09], ['s', 0x9000], ['w', 0xde00, 0x86], ['s', 0x9000], ['w', 0xde00, 0x08], ['s', 0x9000], ['w', 0xde00, 0x40], ['s', 0x9000], ['w', 0xde00, 0x00], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Super Games',
    image: run => ({ hw: 8, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: lo16(0, startLo(run)) }, ...[1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: lo16(b) }))] }),
    steps: [['s', 0x9000], ['s', 0xb000], ['w', 0x9000, 0x55], ['w', 0xb000, 0x66], ['w', 0xdf00, 1], ['s', 0x9000], ['s', 0xb000], ['w', 0xdf00, 2], ['s', 0x9000], ['s', 0xb000],
      // bit 2: the cartridge is gone; then back, and bit 3 locks the register
      ['w', 0xdf00, 7], ['s', 0x9000], ['s', 0xb000], ['w', 0xdf00, 3], ['s', 0x9000], ['s', 0xb000], ['w', 0xdf00, 9], ['s', 0x9000], ['w', 0xdf00, 2], ['s', 0x9000], ['s', 0xb000]],
  },
  {
    name: 'C64 Games System',
    image: run => ({ hw: 15, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, ...[1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40, b) }))] }),
// (a read chooses the bank by its address too; I/O 2 does nothing)
    steps: [['s', 0x9000], ['w', 0xde03, 0], ['s', 0x9000], ['w', 0xde01, 0xff], ['s', 0x9000], ['r', 0xde02], ['s', 0x9000], ['w', 0xdf03, 0], ['s', 0x9000],
      ['w', 0xde00, 2], ['s', 0x9000], ['r', 0xde03], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Dinamic',
    image: run => ({ hw: 17, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, ...[1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: rom(0x40, b) }))] }),
    steps: [['s', 0x9000], ['r', 0xde02], ['s', 0x9000], ['r', 0xde01], ['s', 0x9000], ['w', 0xde03, 0], ['s', 0x9000], ['r', 0xde03], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'EasyFlash',
    image: run => ({ hw: 32, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40, 0) }, { bank: 0, load: 0xa000, bytes: startHi(run) },
      ...[1, 2].flatMap(b => [{ bank: b, load: 0x8000, bytes: rom(0x40, b) }, { bank: b, load: 0xa000, bytes: rom(0x80, b) }])] }),
    steps: [['s', 0x9000], ['s', 0xf000],
      // 16 KB: the same ROMH at $a000, the KERNAL at $e000; another bank; its RAM at $df00
      ['w', 0xde02, 0x87], ['s', 0x9000], ['s', 0xb000], ['s', 0xe000], ['w', 0xde00, 1], ['s', 0x9000], ['s', 0xb000], ['w', 0xdf10, 0xab], ['s', 0xdf10],
      // 8 KB: BASIC at $a000; off: RAM; Ultimax by the register: ROMH of the bank at $e000
      ['w', 0xde02, 0x86], ['s', 0x9000], ['s', 0xa000], ['w', 0x9000, 0x55], ['w', 0xde02, 0x84], ['s', 0x9000], ['w', 0xde00, 2], ['w', 0xde02, 0x85], ['s', 0x9000], ['s', 0xf000],
      ['w', 0xde02, 0x87], ['s', 0xb000]],
  },
  // ---- the freezers: their registers, their RAM (the freeze button is further down) ----
  {
    name: 'Action Replay',
    image: run => ({ hw: 1, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: b ? rom(0x40, b) : startLo(run) })) }),
    steps: [['w', 0x9000, 0x11], ['s', 0x9000], ['s', 0xdf00],
      ['w', 0xde00, 0x08], ['s', 0x9000], ['s', 0xdf10],
      // bank 3 in 16K mode: the bank shows as ROMH too
      ['w', 0xde00, 0x19], ['s', 0x9000], ['s', 0xb000], ['s', 0xe000],
      // Ultimax with the RAM in: written at ROML, its last page in I/O 2 too; ROMH is the bank
      ['w', 0xde00, 0x23], ['w', 0x9000, 0x5a], ['w', 0x9f05, 0x77], ['s', 0x9000], ['s', 0xf000], ['s', 0xdf05],
      ['w', 0xde00, 0x03], ['s', 0x9000], ['w', 0x9000, 0x99],
      // 8K with the RAM in: a write at ROML is the C64's RAM's, I/O 2 writes the cartridge's
      ['w', 0xde00, 0x20], ['s', 0x9000], ['w', 0x9000, 0x34], ['s', 0x9000], ['w', 0xdf06, 0x66], ['s', 0x9f06],
      // the faulty mode: the C64's RAM and the cartridge's together
      ['w', 0xde00, 0x22], ['s', 0x9000],
      ['w', 0xde00, 0x00], ...port(0x36), ['s', 0x9000], ...port(0x37),
      // the register taken away: bank 1 stays
      ['w', 0xde00, 0x0c], ['s', 0x9000], ['w', 0xde00, 0x10], ['s', 0x9000]],
  },
  {
    name: 'Atomic Power',
    image: run => ({ hw: 9, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: b ? rom(0x40, b) : startLo(run) })) }),
    steps: [['w', 0xa000, 0x11], ['s', 0x9000], ['s', 0xdf00], ['s', 0xa000],
      ['w', 0xde00, 0x23], ['w', 0x9000, 0x5a], ['s', 0x9000], ['s', 0xf000],
      // its own mode: 16K, the ROM at ROML and the RAM at $a000, read and written
      ['w', 0xde00, 0x22], ['s', 0x9000], ['w', 0xa000, 0x3c], ['s', 0xa000], ['s', 0xb000], ['w', 0xdf07, 0x44], ['s', 0xdf07],
      ['w', 0xde00, 0x2a], ['s', 0x9000], ['s', 0xa000],
      // (the write at $a000 did not reach the C64's RAM)
      ['w', 0xde00, 0x00], ...port(0x36), ['s', 0xa000], ...port(0x37),
      ['w', 0xde00, 0x20], ['s', 0x9000], ['s', 0x9f07],
      ['w', 0xde00, 0x19], ['s', 0x9000], ['s', 0xb000]],
  },
  {
    name: 'Super Snapshot V5',
    image: run => ({ hw: 20, exrom: 0, game: 0, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...rom(0x40, b), ...(b ? rom(0x80, b) : startHi(run))]) })) }),
    // it starts in Ultimax mode with its RAM at ROML
    steps: [['w', 0x9000, 0x5a], ['s', 0x9000], ['s', 0xf000],
      ['w', 0xde00, 0x02], ['s', 0x9000], ['s', 0xb000], ['s', 0xde10], ['s', 0xe000],
      ['w', 0xde00, 0x06], ['s', 0x9000], ['s', 0xb000], ['s', 0xde10],
      ['w', 0xde00, 0x13], ['s', 0x9000], ['s', 0xa000],
      ['w', 0xde00, 0x14], ['s', 0x9000], ['s', 0xf000],
      // no cartridge: the C64's RAM
      ['w', 0xde00, 0x01], ['w', 0x9000, 0x21], ['s', 0x9000],
      // the register and ROML's ROM taken away, in 16K mode: ROMH stays
      ['w', 0xde00, 0x0a], ['s', 0xb000], ['s', 0x9000], ['w', 0xde00, 0x06], ['s', 0xb000]],
  },
  {
    name: 'The Final Cartridge III',
    image: run => ({ hw: 3, exrom: 0, game: 0, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: lo16(b, b ? undefined : startLo(run)) })) }),
    steps: [['s', 0x9000], ['s', 0xb000], ['s', 0xde10], ['s', 0xdf10],
      ['w', 0xdfff, 0x41], ['s', 0x9000], ['s', 0xb000], ['s', 0xde10], ['s', 0xdf10],
      ['w', 0xdfff, 0x62], ['s', 0x9000], ['s', 0xa000],
      ['w', 0xdfff, 0x73], ['s', 0xde10],
      ['w', 0xdfff, 0x50], ['s', 0x9000], ['s', 0xf000],
      // (only $dfff is the register)
      ['w', 0xdf00, 0x42], ['s', 0x9000],
      // hidden: bank 1 in 16K mode stays
      ['w', 0xdfff, 0xc1], ['s', 0x9000], ['w', 0xdfff, 0x42], ['s', 0x9000], ['s', 0xb000]],
  },
  {
    name: 'Retro Replay',
    image: run => ({ hw: 36, exrom: 0, game: 1, chips: [0, 1, 2, 3, 4, 5, 6, 7].map(b => ({ bank: b, load: 0x8000, bytes: b ? rom(0x40, b) : startLo(run) })) }),
    steps: [['w', 0x9000, 0x11], ['s', 0x9000], ['s', 0xdf00], ['s', 0xde00],
      // bank 5: bit 3 and bit 7
      ['w', 0xde00, 0x88], ['s', 0x9000], ['s', 0xde01],
      // $de01's first write: the RAM's bank in the I/O, the page at $9e00 in I/O 1; bank 2
      ['w', 0xde01, 0x52], ['s', 0x9000], ['s', 0xde00], ['s', 0xde80],
      ['w', 0xde01, 0x00], ['s', 0xde00],
      ['w', 0xde00, 0x23], ['w', 0x9000, 0x5a], ['s', 0x9000],
      ['w', 0xde00, 0x2b], ['w', 0x9000, 0x6b], ['s', 0x9000], ['s', 0xf000],
      // 8K with the RAM in: a write at ROML is the cartridge's RAM's
      ['w', 0xde00, 0x20], ['s', 0x9000], ['w', 0x9000, 0x34], ['s', 0x9000], ['w', 0xde80, 0x71], ['s', 0xde80], ['s', 0x9e80],
      ['w', 0xde00, 0x01], ['s', 0xb000],
      ['w', 0xde00, 0x00], ...port(0x36), ['s', 0x9000], ...port(0x37),
      ['w', 0xde00, 0x0c], ['s', 0x9000], ['w', 0xde00, 0x00], ['s', 0x9000]],
  },
  // ---- the older freezers ----
  {
    name: 'KCS Power',
    image: run => ({ hw: 2, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }, { bank: 0, load: 0xa000, bytes: rom(0x80, 0) }] }),
    // a read of I/O 1 is 8K (bit 1 of the address: none), a write 16K (bit 1: Ultimax); a sample of it is a read
    steps: [['s', 0x9000], ['s', 0xb000],
      ['r', 0xde00], ['s', 0x9000], ['s', 0xa000],
      ['w', 0xde02, 0], ['s', 0x9000], ['s', 0xf000],
      ['w', 0xde00, 0], ['s', 0xb000],
      ['s', 0xde10], ['s', 0xa000],
      ['w', 0xdf10, 0x5a], ['s', 0xdf10],
      ['r', 0xde02], ['w', 0x9000, 0x21], ['s', 0x9000]],
  },
  {
    name: 'Action Replay MK2',
    image: run => ({ hw: 50, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40, 0) }, { bank: 1, load: 0x8000, bytes: startLo(run, 1) }] }),
    // bank 1; its last page at ROML is the C64's RAM; 162 accesses of I/O 2 take it away, 65 of I/O 1 bring it back
    steps: [['s', 0x9000], ['s', 0xdf10], ['w', 0x9f10, 0x33], ['s', 0x9f10],
      ['n', 0xdf00, 161], ['w', 0x9000, 0x21], ['s', 0x9000], ['s', 0xa000],
      ['n', 0xde00, 64], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000]],
  },
  {
    name: 'Action Replay MK3',
    image: run => ({ hw: 35, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: rom(0x40, 0) }, { bank: 1, load: 0x8000, bytes: startLo(run, 1) }] }),
    steps: [['s', 0x9000], ['s', 0xdf10],
      ['w', 0xde00, 0x08], ['s', 0x9000], ['s', 0xdf10],
      ['w', 0xde00, 0x01], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['w', 0xde00, 0x0d], ['s', 0x9000], ['w', 0xde00, 0x08], ['s', 0x9000]],
  },
  {
    name: 'Action Replay MK4',
    image: run => ({ hw: 30, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: b === 1 ? startLo(run, 1) : rom(0x40, b) })) }),
    steps: [['s', 0x9000], ['s', 0xdf10],
      ['w', 0xde00, 0x0a], ['s', 0x9000],
      ['w', 0xde00, 0x1b], ['s', 0x9000], ['s', 0xdf10],
      ['w', 0xde00, 0x18], ['s', 0x9000], ['s', 0xb000],
      ['w', 0xde00, 0x10], ['s', 0x9000], ['s', 0xf000],
      ['w', 0xde00, 0x02], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['w', 0xde00, 0x0e], ['s', 0x9000], ['w', 0xde00, 0x1b], ['s', 0x9000]],
  },
  {
    name: 'The Final Cartridge',
    image: run => ({ hw: 13, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: lo16(0, startLo(run)) }] }),
    // any access of I/O 1 takes it away, any of I/O 2 brings it back
    steps: [['s', 0x9000], ['s', 0xb000],
      ['s', 0xde10], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['s', 0xdf10], ['s', 0x9000], ['s', 0xb000],
      ['w', 0xde00, 0], ['s', 0x9000], ['w', 0xdf00, 0], ['s', 0xb000]],
  },
  {
    name: 'Freeze Frame',
    image: run => ({ hw: 45, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: startLo(run) }] }),
    steps: [['s', 0x9000], ['s', 0xa000],
      ['r', 0xde00], ['s', 0x9000], ['s', 0xb000],
      ['r', 0xde01], ['r', 0xdf01], ['s', 0x9000],
      ['r', 0xdf00], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['w', 0xde00, 0], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000]],
  },
  {
    name: 'Freeze Machine',
    image: run => ({ hw: 46, exrom: 0, game: 1, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: lo16(b, startLo(run, b)) })) }),
    steps: [['s', 0x9000], ['s', 0xa000],
      ['r', 0xde00], ['s', 0x9000], ['s', 0xb000],
      ['r', 0xdf00], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['r', 0xde10], ['s', 0x9000]],
  },
  {
    name: 'Super Snapshot V4',
    image: run => ({ hw: 40, exrom: 0, game: 0, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: lo16(b, b ? startLo(run, 1) : undefined) })) }),
    steps: [['s', 0x9000], ['s', 0xb000], ['s', 0xdf10], ['w', 0xde10, 0x5a], ['s', 0xde10], ['s', 0xdf01],
      ['w', 0xdf00, 0x01], ['s', 0x9000], ['s', 0xa000],
      ['w', 0xdf00, 0x84], ['s', 0x9000], ['s', 0xb000],
      ['w', 0xdf00, 0x00], ['w', 0x9000, 0x6b], ['s', 0x9000], ['s', 0xf000], ['s', 0x9e10],
      ['w', 0xdf01, 0xfe], ['s', 0xdf01], ['s', 0x9000],
      ['w', 0xdf01, 0xff], ['s', 0x9000], ['s', 0xb000],
      ['w', 0xdf00, 0x08], ['w', 0x9000, 0x21], ['s', 0x9000]],
  },
  {
    name: 'Game Killer',
    image: run => ({ hw: 42, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes: startHi(run) }] }),
    // its ROM at $e000 with the C64's own memory under it; the second write to its I/O takes it away
    steps: [['s', 0xf000], ['w', 0x9000, 0x21], ['s', 0x9000], ['s', 0xa000],
      ['w', 0xde00, 0x55], ['s', 0xf000], ['w', 0xdf00, 0x55], ['s', 0xf000], ['s', 0xe000]],
  },
  {
    name: 'Expert',
    image: run => ({ hw: 6, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: startHi(run) }] }),
    // its RAM (what the image holds) at $8000 and $e000; an access of $de00 or $de01 takes it out, or brings it in,
    // and from then it is not written
    steps: [['s', 0xf000], ['s', 0x9000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['s', 0xf000], ['s', 0xa000],
      ['r', 0xde00], ['s', 0xf000], ['w', 0x9000, 0x21], ['s', 0x9000],
      ['w', 0xde01, 0], ['s', 0x9000], ['w', 0x9000, 0x99], ['s', 0x9000],
      ['r', 0xde02], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000]],
  },
];

/** the checksum Sindri's C64 ends with: the cartridge in, reset, run until the runner hangs */
function inSindri(image: CartImage, hang: number): number | null {
  const m = new C64(roms!), cpu = m.cpu;
  m.ram.set(POWER_ON);
  m.attachCart(new Cart(image));
  m.reset();
  for (let n = 0; n < 2_000_000; n++) {
    if (cpu.pc === hang && m.map[hang >> 8] <= 1) return m.sidRegs[0x1f];
    const iWas = cpu.i;
    m.dmaWait();
    const cycles = cpu.step();
    m.icount++;
    if (cpu.jammed) return null;
    m.advance(cycles);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }
  return null;
}

/** VICE's exit code with the cartridge in: what the runner wrote to $d7ff */
// (`image`: the cartridge, or a .crt file's bytes as they are)
async function inVice(image: CartImage | Uint8Array): Promise<number | null> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-cart-vice-'));
  try {
    const path = join(dir, 'test.crt');
    await writeFile(path, image instanceof Uint8Array ? image : makeCrt({ name: 'SINDRI TEST', hw: image.hw, exrom: image.exrom, game: image.game, chips: image.chips.map(c => ({ bank: c.bank, load: c.load, bytes: c.bytes })) }));
    const args = ['-config', join(dir, 'vice.ini'), '-default', '-console', '-sounddev', 'dummy', '+confirmonexit', '-debugcart', '-warp', '-limitcycles', '30000000'];
    const { argv } = await prepareVice({ args, prgPath: path, cart: true });
    return spawnSync(vice!, argv, { timeout: 120_000, windowsHide: true }).status;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe.skipIf(!vice || !roms)(`a cartridge in Sindri's C64, as the real VICE sees it (${vice ?? 'not found'})`, () => {
  for (const c of CASES) {
    it(`${c.name}: the banks, the lines and what $01 shows`, async () => {
      const { bytes, hang } = runner(c.steps);
      const image = c.image(bytes);
      const sindri = inSindri(image, hang), real = await inVice(image);
      // (VICE ends with 1 when it ran out of cycles: the runner never wrote its checksum)
      if (process.env.CART_TRACE) console.log('CART', c.name, 'vice', real, 'sindri', sindri);
      // (CART_STEPS: the first step after which the two differ, by running the list a step longer each time)
      if (process.env.CART_STEPS && sindri !== real) {
        for (let n = 1; n <= c.steps.length; n++) {
          const part = runner(c.steps.slice(0, n)), img = c.image(part.bytes);
          const s = inSindri(img, part.hang), v = await inVice(img);
          if (s !== v) { console.log('CART', c.name, 'differs after step', n, JSON.stringify(c.steps[n - 1].map((x, i) => (i ? `$${(x as number).toString(16)}` : x))), 'vice', v, 'sindri', s); break; }
        }
      }
      expect(real, 'VICE ran the runner to its end').not.toBe(1);
      expect(sindri, 'Sindri ran the runner to its end').not.toBeNull();
      expect(sindri).toBe(real);
    }, 180_000);
  }

  it('an 8 KB ROM under a header for 16 KB: VICE does not attach the file, and runs it once Mimir has repaired it', async () => {
    const { bytes, hang } = runner([['s', 0x9000], ['s', 0xa000], ['s', 0xe000], ...port(0x36), ['s', 0x9000], ['s', 0xa000]]);
    // as a converter wrote it: EXROM and GAME low, a CHIP of $4000 bytes, and the file ends after 8 KB of them
    const whole = makeCrt({ name: 'CUT', hw: 0, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: Uint8Array.from([...startLo(bytes), ...new Uint8Array(0x2000)]) }] });
    const cut = whole.slice(0, whole.length - 0x2000), fixed = repairCrt(cut);
    expect(fixed).not.toBeNull();
    const c = parseCrt(fixed!.bytes);
    const sindri = inSindri({ hw: c.hw, exrom: c.exrom, game: c.game, chips: c.chips.map(x => ({ bank: x.bank, load: x.load, bytes: x.data })) }, hang);
    const asItWas = await inVice(cut), real = await inVice(fixed!.bytes);
    expect(real, 'VICE ran the runner to its end').not.toBe(1);
    expect(sindri).toBe(real);
    // (the file as it was: VICE ends at once, with no checksum of the runner's)
    expect(asItWas).not.toBe(real);
  }, 180_000);
});

/* ---- the freeze button (C64.freeze): a freezer's cartridge takes the machine as the CPU takes its NMI ----
 * The cartridge's first runner goes through its steps (a bank chosen, the register taken away) and hangs. Then the
 * freeze button: in VICE from its monitor (cartfreeze, over the remote monitor), in Sindri C64.freeze(). The NMI's
 * vector, at the end of what every bank shows as ROMH, goes to code that copies a second runner to $0200: its
 * checksum of what the cartridge shows now, and after its software ends the freeze, is the exit code. */

/** 8 KB a bank shows as ROMH in Ultimax mode, with the NMI's vector, the code it goes to at $e300 and the second
 *  runner at $e400 */
// (a Snapshot 64's ROM is 4 KB: its vector is at the end of those)
function frozenRom(b: Uint8Array, run2: Uint8Array, size = 0x2000): Uint8Array {
  const out = b.slice();
  out.set(fromSource('nmi.prg', `.pc = $e300
        ldx #0
copy:   lda $e400,x
        sta $0200,x
        inx
        bne copy
        jmp $0200
`).bytes, 0x300);
  out.set(run2, 0x400);
  out.set([0x00, 0xe3], size - 6);
  return out;
}

// (`idle`: the cartridge does not start by itself: the button is pressed with the C64 at READY)
interface FreezeCase { name: string; image: (run1: Uint8Array, run2: Uint8Array) => CartImage; before: Step[]; after: Step[]; idle?: boolean }

const replay = (hw: number, banks: number) => (r1: Uint8Array, r2: Uint8Array): CartImage =>
  ({ hw, exrom: 0, game: 1, chips: Array.from({ length: banks }, (_, b) => ({ bank: b, load: 0x8000, bytes: frozenRom(b ? rom(0x40, b) : startLo(r1), r2) })) });

const FREEZES: FreezeCase[] = [
  {
    name: 'Action Replay',
    image: replay(1, 4),
    // bank 3, the register taken away: the freeze brings it back, with bank 0, Ultimax and the RAM in
    before: [['w', 0xde00, 0x1c]],
    after: [['s', 0xf000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['w', 0xdf10, 0x31], ['s', 0x9f10], ['w', 0xde00, 0x48], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Atomic Power',
    image: replay(9, 4),
    before: [['w', 0xde00, 0x1c]],
    after: [['s', 0xf000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['w', 0xdf10, 0x31], ['s', 0x9f10], ['w', 0xde00, 0x48], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Super Snapshot V5',
    image: (r1, r2) => ({ hw: 20, exrom: 0, game: 0, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...rom(0x40, b), ...frozenRom(b ? rom(0x80, b) : startHi(r1), r2)]) })) }),
    // bank 3 in 16K mode, the register taken away
    before: [['w', 0xde00, 0x1e]],
    after: [['s', 0xf000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['w', 0xde00, 0x07], ['s', 0x9000], ['s', 0xde10], ['s', 0xa000]],
  },
  {
    name: 'The Final Cartridge III',
    image: (r1, r2) => ({ hw: 3, exrom: 0, game: 0, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...(b ? rom(0x40, b) : startLo(r1)), ...frozenRom(rom(0x80, b), r2)]) })) }),
    // bank 1 in 16K mode, the register hidden: the freeze keeps the bank
    before: [['w', 0xdfff, 0xc1]],
    after: [['s', 0xf000], ['s', 0x9000], ['w', 0xdfff, 0x62], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Retro Replay',
    image: replay(36, 8),
    before: [['w', 0xde00, 0x08]],
    // (frozen, its register says the button was pressed, and the lines stay Ultimax's until bit 6 ends it)
    after: [['s', 0xf000], ['s', 0xde00], ['w', 0xde00, 0x20], ['s', 0xf000], ['w', 0xde00, 0x48], ['s', 0x9000], ['s', 0xde01], ['s', 0xa000]],
  },
  // ---- the older freezers ----
  {
    name: 'KCS Power',
    image: (r1, r2) => ({ hw: 2, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: startLo(r1) }, { bank: 0, load: 0xa000, bytes: frozenRom(rom(0x80, 0), r2) }] }),
    before: [],
    after: [['s', 0xf000], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Action Replay MK2',
    image: (r1, r2) => ({ hw: 50, exrom: 0, game: 1, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: frozenRom(b ? startLo(r1, 1) : rom(0x40, 0), r2) })) }),
    before: [],
    // bank 0 in Ultimax mode, until I/O 1 has been accessed 65 times
    after: [['s', 0xf000], ['s', 0x9000], ['n', 0xde00, 65], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Action Replay MK3',
    image: (r1, r2) => ({ hw: 35, exrom: 0, game: 1, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: frozenRom(b ? startLo(r1, 1) : rom(0x40, 0), r2) })) }),
    before: [['w', 0xde00, 0x0d]],
    after: [['s', 0xf000], ['s', 0x9000], ['w', 0xde00, 0x0c], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Action Replay MK4',
    image: (r1, r2) => ({ hw: 30, exrom: 0, game: 1, chips: [0, 1, 2, 3].map(b => ({ bank: b, load: 0x8000, bytes: frozenRom(b === 1 ? startLo(r1, 1) : rom(0x40, b), r2) })) }),
    before: [['w', 0xde00, 0x1f]],
    after: [['s', 0xf000], ['s', 0x9000], ['s', 0xdf10], ['w', 0xde00, 0x0e], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'The Final Cartridge',
    image: (r1, r2) => ({ hw: 13, exrom: 0, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: Uint8Array.from([...startLo(r1), ...frozenRom(rom(0x80, 0), r2)]) }] }),
    before: [],
    after: [['s', 0xf000], ['s', 0x9000], ['r', 0xdf00], ['s', 0x9000], ['s', 0xb000], ['s', 0xe000]],
  },
  {
    name: 'Freeze Frame',
    image: (r1, r2) => ({ hw: 45, exrom: 0, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: frozenRom(startLo(r1), r2) }] }),
    before: [],
    after: [['s', 0xf000], ['s', 0x9000], ['r', 0xdf00], ['w', 0x9000, 0x21], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Freeze Machine',
    image: (r1, r2) => ({ hw: 46, exrom: 0, game: 1, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...startLo(r1, b), ...frozenRom(rom(0x80, b), r2)]) })) }),
    before: [],
    after: [['s', 0xf000], ['s', 0x9000], ['r', 0xdf00], ['w', 0x9000, 0x21], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Super Snapshot V4',
    image: (r1, r2) => ({ hw: 40, exrom: 0, game: 0, chips: [0, 1].map(b => ({ bank: b, load: 0x8000, bytes: Uint8Array.from([...(b ? startLo(r1, 1) : rom(0x40, 0)), ...frozenRom(rom(0x80, b), r2)]) })) }),
    before: [],
    after: [['s', 0xf000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['w', 0xdf00, 0x03], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Game Killer',
    image: (r1, r2) => ({ hw: 42, exrom: 1, game: 0, chips: [{ bank: 0, load: 0xe000, bytes: frozenRom(startHi(r1), r2) }] }),
    // taken away by its two writes: the button brings it back
    before: [['w', 0xde00, 1], ['w', 0xdf00, 1], ['w', 0x9000, 0x21]],
    after: [['s', 0xf000], ['s', 0x9000], ['w', 0xde00, 0], ['s', 0xf000], ['w', 0xde00, 0], ['s', 0xf000]],
  },
  {
    name: 'Snapshot 64',
    image: (_r1, r2) => ({ hw: 47, exrom: 1, game: 1, chips: [{ bank: 0, load: 0x8000, bytes: frozenRom(rom(0x40, 0).slice(0, 0x1000), r2, 0x1000) }] }),
    before: [], idle: true,
    // its 4 KB twice at $8000 and twice at $e000, until any write to I/O 2
    after: [['s', 0xe800], ['s', 0x8800], ['s', 0xf800], ['s', 0x9800], ['w', 0xdf00, 0], ['w', 0x9000, 0x21], ['s', 0x9000], ['s', 0xa000]],
  },
  {
    name: 'Expert',
    image: (r1, r2) => ({ hw: 6, exrom: 1, game: 0, chips: [{ bank: 0, load: 0x8000, bytes: frozenRom(startHi(r1), r2) }] }),
    // its RAM taken out: the button brings it in, and it can be written again
    before: [['r', 0xde00], ['w', 0x9000, 0x21]],
    after: [['s', 0xf000], ['w', 0x9000, 0x5a], ['s', 0x9000], ['r', 0xde00], ['s', 0x9000], ['s', 0xa000]],
  },
];

/** Sindri's C64 through both runners, the freeze button pressed where the first hangs */
function frozenInSindri(image: CartImage, hang1: number, hang2: number): number | null {
  const m = new C64(roms!), cpu = m.cpu;
  m.ram.set(POWER_ON);
  m.attachCart(new Cart(image));
  m.reset();
  let pressed = false;
  for (let n = 0; n < 4_000_000; n++) {
    // (hang1 < 0: nothing of the cartridge runs by itself: the button after three seconds at READY)
    if (!pressed && (hang1 < 0 ? m.cycles > 3_000_000 : cpu.pc === hang1 && m.map[hang1 >> 8] <= 1)) { if (!m.freeze()) return null; pressed = true; }
    else if (pressed && m.cart!.frozen === false && cpu.pc === hang2 && m.map[hang2 >> 8] <= 1) return m.sidRegs[0x1f];
    const iWas = cpu.i;
    m.dmaWait();
    const cycles = cpu.step();
    m.icount++;
    if (cpu.jammed) return null;
    m.advance(cycles);
    if (m.irqDue() && !(cpu.lastOp === 0x40 ? cpu.i : iWas)) m.advance(m.takeIrq());
    if (m.nmiDue()) m.advance(m.takeNmi());
  }
  return null;
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/** VICE's exit code: the first runner run to its hang, cartfreeze from the monitor, then what the second runner wrote
 *  to $d7ff */
async function frozenInVice(image: CartImage): Promise<number | null> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-cart-freeze-'));
  const at = 6520 + Math.floor(Math.random() * 3000);
  try {
    const path = join(dir, 'test.crt');
    await writeFile(path, makeCrt({ name: 'SINDRI TEST', hw: image.hw, exrom: image.exrom, game: image.game, chips: image.chips.map(c => ({ bank: c.bank, load: c.load, bytes: c.bytes })) }));
    const args = ['-config', join(dir, 'vice.ini'), '-default', '-console', '-sounddev', 'dummy', '+confirmonexit', '-debugcart', '-limitcycles', '40000000',
      '-remotemonitor', '-remotemonitoraddress', `ip4://127.0.0.1:${at}`];
    const { argv } = await prepareVice({ args, prgPath: path, cart: true });
    const child = spawn(vice!, argv, { windowsHide: true, stdio: 'ignore' });
    const ended = new Promise<number | null>(res => { child.on('exit', code => res(code)); child.on('error', () => res(null)); });
    // (the C64's start-up and the first runner take under three seconds of its time)
    await sleep(5000);
    await new Promise<void>(res => {
      const s = connect(at, '127.0.0.1', () => { s.write('cartfreeze\n'); setTimeout(() => { s.write('x\n'); setTimeout(() => { s.destroy(); res(); }, 300); }, 300); });
      s.on('error', () => res());
    });
    const code = await Promise.race([ended, sleep(60_000).then(() => null)]);
    if (code == null) child.kill();
    return code;
  } finally {
    await sleep(200);
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

describe.skipIf(!vice || !roms)(`a freezer's freeze button in Sindri's C64, as the real VICE has it (${vice ?? 'not found'})`, () => {
  for (const c of FREEZES) {
    it(`${c.name}: what the cartridge shows as its NMI runs, and after its software ends the freeze`, async () => {
      const one = runner(c.before, true), two = runner(c.after);
      const image = c.image(one.bytes, two.bytes);
      const h1 = c.idle ? -1 : one.hang;
      const sindri = frozenInSindri(image, h1, two.hang), real = await frozenInVice(image);
      if (process.env.CART_TRACE) console.log('FREEZE', c.name, 'vice', real, 'sindri', sindri);
      if (process.env.CART_STEPS && sindri !== real) {
        for (let n = 1; n <= c.after.length; n++) {
          const part = runner(c.after.slice(0, n)), img = c.image(one.bytes, part.bytes);
          const s = frozenInSindri(img, h1, part.hang), v = await frozenInVice(img);
          if (s !== v) { console.log('FREEZE', c.name, 'differs after step', n, JSON.stringify(c.after[n - 1].map((x, i) => (i ? `$${(x as number).toString(16)}` : x))), 'vice', v, 'sindri', s); break; }
        }
      }
      expect(real, 'VICE ran the second runner to its end').not.toBe(1);
      expect(real, 'VICE ended by itself').not.toBeNull();
      expect(sindri, 'Sindri ran the second runner to its end').not.toBeNull();
      expect(sindri).toBe(real);
    }, 240_000);
  }
});
