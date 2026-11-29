/* Integration (spec 10.7): a disk image of an Assembler project's files, as Export to a disk image makes it, works in the
 * real VICE: autostarted, its first file (the program) runs and LOADs the second (data at $c000, put on the disk after
 * the load address the program has it at) through the drive, a 1541 or a 1581, and finds its bytes there. VICE runs
 * headless (-console) with a config file of its own; the debug cartridge makes it exit with what the program writes to
 * $d7ff. Runs when VICE is found; otherwise skipped. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAsm } from '../src/asm-project';
import { asmDiskBytes, asmDiskDefaults, asmDiskImage } from '../src/asm-disk';
import { findVice, prepareVice } from '../src/node';

const vice = process.env.VICE || findVice();

/** LOAD "DATA",8,1 (SETNAM, SETLFS, LOAD), then $2a to $d7ff when $c000 has $42 $43, else $55 */
const SOURCE = `BasicUpstart2(start)
start:  lda #4
        ldx #<name
        ldy #>name
        jsr $ffbd
        lda #1
        ldx #8
        ldy #1
        jsr $ffba
        lda #0
        jsr $ffd5
        bcs fail
        lda $c000
        cmp #$42
        bne fail
        lda $c001
        cmp #$43
        bne fail
        lda #$2a
        sta $d7ff
        jmp *
fail:   lda #$55
        sta $d7ff
        jmp *
name:   .byte $44, $41, $54, $41
* = $c000 "data"
        .import binary "data/table.bin"
`;

/** VICE's exit code for a disk of `files`, autostarted (a D81 too: VICE takes a 1581 for it) */
async function run(kind: 'd64' | 'd81', files: Parameters<typeof asmDiskImage>[3]): Promise<number | null> {
  const img = asmDiskImage(kind, 'test', '01', files);
  if (!('bytes' in img)) throw new Error(img.problem);
  const dir = await mkdtemp(join(tmpdir(), 'mimir-asmdisk-vice-'));
  try {
    const path = join(dir, `game.${kind}`);
    await writeFile(path, img.bytes);
    const args = ['-config', join(dir, 'vice.ini'), '-default', '-console', '-sounddev', 'dummy', '+confirmonexit', '-debugcart', '-warp', '-limitcycles', '80000000', '-autostartprgmode', '1'];
    const { argv } = await prepareVice({ args, prgPath: path });
    return spawnSync(vice!, argv, { timeout: 300_000, windowsHide: true }).status;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe.runIf(!!vice).each(['d64', 'd81'] as const)('a %s of the project\'s files in VICE', kind => {
  it('starts its program, which LOADs the data file off the disk to where it goes', async () => {
    const table = Uint8Array.of(0x42, 0x43);
    const c = checkAsm({ 'main.asm': SOURCE, 'data/table.bin': table }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    // the program as its check makes it, but without the data (the program LOADs it): up to its name's last byte
    const prg = c.asm.prg!.slice(0, 2 + (c.names.get('name')! + 4 - 0x0801));
    const d = asmDiskDefaults('data/table.bin', table, c);
    expect(d).toEqual({ name: 'TABLE', type: 'PRG', how: 'load', at: 0xc000 });
    const data = asmDiskBytes(d, table) as Uint8Array;
    expect(await run(kind, [{ name: 'GAME', type: 'PRG', bytes: prg }, { name: 'DATA', type: 'PRG', bytes: data }])).toBe(0x2a);
    // (and a disk whose DATA has other bytes: the program says so)
    expect(await run(kind, [{ name: 'GAME', type: 'PRG', bytes: prg }, { name: 'DATA', type: 'PRG', bytes: Uint8Array.of(0x00, 0xc0, 0x42, 0x44) }])).toBe(0x55);
  }, 320_000);
});
