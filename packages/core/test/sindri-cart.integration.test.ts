/* Integration: a cartridge in Sindri's C64 (packages/sindri/src/cart.ts) is seen as the real VICE sees it. For each
 * kind of cartridge a test cartridge is made whose code copies a small runner into RAM at $0200 and lets it go through
 * a list of steps: write a byte somewhere (the cartridge's registers, $01, RAM under a ROM), read somewhere (a read can
 * choose a bank), or sample an address into a checksum. Each bank's ROM holds its own marker bytes, so the checksum
 * says which bank and which of ROML, ROMH, RAM, BASIC and the character ROM were where. The runner ends by writing the
 * checksum to $d7ff: VICE's debug cartridge makes that its exit code, and Sindri's C64 keeps it in the SID's mirror.
 * The two must give the same.
 * VICE runs headless (-console) with a config file of its own. Runs when VICE and its ROMs are found. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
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
type Step = ['w', number, number] | ['r', number] | ['s', number];
const KIND = { s: 2, r: 1, w: 0 } as const;

/** the runner at $0200, its steps after it (four bytes each: the kind, the address, the value) and $ff at their end */
function runner(steps: Step[]): { bytes: Uint8Array; hang: number } {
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
        lda steps+2,y
        sta ptr+2
        sta ptr2+2
        sta ptr3+2
        lda steps+3,y
        iny
        iny
        iny
        iny
        cpx #0
        beq write
        cpx #1
        beq read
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
done:   lda sum
        sta $d7ff
hang:   jmp hang
sum:    .byte 0
tmp:    .byte 0
steps:
`).bytes;
  const table = steps.flatMap(s => [KIND[s[0]], s[1] & 0xff, s[1] >> 8, s[0] === 'w' ? s[2] : 0]);
  const bytes = Uint8Array.from([...code, ...table, 0xff]);
  if (bytes.length > 0x100) throw new Error(`the runner and its ${steps.length} steps are ${bytes.length} bytes: more than the 256 the cartridge copies`);
  // (the jmp to itself: where the run ends)
  let hang = -1;
  for (let i = 0; i + 2 < code.length; i++) if (code[i] === 0x4c && (code[i + 1] | (code[i + 2] << 8)) === 0x0200 + i) hang = 0x0200 + i;
  return { bytes, hang };
}

/** 8 KB of a bank's ROM: a marker a 4 KB that says which bank and which of ROML (base $40) and ROMH (base $80) */
const rom = (base: number, bank: number) => Uint8Array.from({ length: 0x2000 }, (_, o) => (base + bank * 4 + (o >> 12)) & 0xff);

/** the code that copies the runner (256 bytes after it, at `at` + $100) to $0200 and starts it, assembled at `at` */
const boot = (at: number, head: string) => fromSource('boot.prg', `.pc = $${at.toString(16)}
${head}
start:  sei
        ldx #$ff
        txs
        ldx #0
copy:   lda $${(at + 0x100).toString(16)},x
        sta $0200,x
        inx
        bne copy
        jmp $0200
`).bytes;

/** bank 0's ROML with the CBM80 start (the KERNAL's reset jumps to it) and the runner */
function startLo(run: Uint8Array): Uint8Array {
  const b = rom(0x40, 0);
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
