/* Integration (spec 10.7, Spindle): a disk Mimir makes works in the real VICE with its true 1541: started from READY, the
 * program loads its parts in order and by name with an interrupt going on, copies a colour table, and has every byte
 * where it should be. It writes $2a to $d7ff then, which VICE's debug cartridge ends with, and $55 when it has not. VICE
 * runs headless with a config file of its own. Runs when VICE is found; otherwise skipped. */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkAsm, newSpindle, spindleInclude, spindlePlan, type SpindleProject } from '../src';
import { spindleDisk } from '../src/spindle/disk';
import { findVice, prepareVice } from '../src/node';

const vice = process.env.VICE || findVice();
const noise = (n: number, k: number) => Uint8Array.from({ length: n }, (_, i) => (i % 97 < 40 ? (i * 73 + k * 29 + ((i * i) >> 3)) & 0xff : k));
/** the 16-bit sum of 32 pages (the program's own works the same way: with the carry left as it is, a page at a time) */
const sum = (b: Uint8Array) => { let lo = 0, hi = 0; for (const x of b) { lo += x; if (lo > 255) { lo &= 255; hi = (hi + 1) & 255; } } return [lo, hi]; };

async function exitOf(image: Uint8Array): Promise<number | null> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-spindle-vice-'));
  try {
    const path = join(dir, 'demo.d64');
    await writeFile(path, image);
    const args = ['-config', join(dir, 'vice.ini'), '-default', '-console', '-sounddev', 'dummy', '+confirmonexit', '-debugcart', '-warp', '-limitcycles', '60000000', '-drive8truedrive', '-autostart-warp'];
    const { argv } = await prepareVice({ args, prgPath: path });
    return await new Promise(ok => { const x = spawn(vice!, argv, { windowsHide: true, stdio: 'ignore', timeout: 100_000 }); x.on('close', c => ok(c)); x.on('error', () => ok(null)); });
  } finally { await rm(dir, { recursive: true, force: true }); }
}

function disk(change: Partial<SpindleProject>, spoil = false): Uint8Array {
  const a = noise(0x2000, 1), b = noise(0x2000, 2), p: SpindleProject = { ...newSpindle('vice', 'spindle.asm'), ...change };
  p.sides[0].loads.push({ name: 'one', files: [{ path: 'a.bin', at: 0x4000 }] }, { name: 'two', files: [{ path: 'b.bin', at: 0xc000 }] });
  const inc = spindleInclude(p, [[{ name: 'Program', label: 0, at: null }, { name: 'one', label: 1, at: 0x4000 }, { name: 'two', label: 2, at: 0xc000 }]], 'kickass');
  const c = checkAsm({ 'spindle.asm': inc, 'main.asm': `
#import "spindle.asm"
* = $0810
start:  SpindleSetIrq(100, irq)
        SpindleLoad()
        ldx #>$4000
        jsr check
        .byte ${sum(a).join(', ')}
        SpindleLoad()
        lda #0
        ldx #0
wipe:   sta $4000,x
        sta $5f00,x
        inx
        bne wipe
        SpindleLoadPart(LOAD_ONE)
        ldx #>$4000
        jsr check
        .byte ${sum(a).join(', ')}
        lda #$34
        sei
        sta $01
        ldx #>$c000
        jsr check
        .byte ${sum(b).join(', ')}
        lda #$35
        sta $01
        cli
        SpindleColours($4000)
        lda $d800 + 999
        eor $4000 + 999
        and #$0f
        bne bad
        lda $20
        beq bad
        lda #$2a
        sta $d7ff
        jmp *
bad:    lda #$35
        sta $01
        lda #$55
        sta $d7ff
        jmp *
irq:    SpindleIrqBegin()
        inc $20
        SpindleIrqEnd()
check:  stx page + 2
        pla
        sta $22
        pla
        sta $23
        lda #0
        sta $24
        ldy #$20
        tax
        clc
page:   adc $4000,x
        bcc !+
        inc $24
        clc
!:      inx
        bne page
        inc page + 2
        dey
        bne page
        ldy #1
        cmp ($22),y
        bne bad
        iny
        lda $24
        cmp ($22),y
        bne bad
        lda $22
        clc
        adc #2
        tax
        lda $23
        adc #0
        pha
        txa
        pha
        rts
` }, 'main.asm', 'kickass');
  expect(c.problems).toEqual([]);
  if (spoil) b[77] ^= 1;
  const plan = spindlePlan(p, 0, f => (!f ? { bytes: c.asm.prg!, prg: true, entry: c.entry } : { bytes: f === 'a.bin' ? a : b }));
  expect(plan.notes.filter(n => n.level === 'err')).toEqual([]);
  return spindleDisk(plan.disk!.options, plan.disk!.loads, plan.disk!.labels).image!;
}

describe.runIf(!!vice).concurrent('a Spindle disk in VICE', () => {
  it('its loads in order and by name, under the I/O area, with an interrupt', async () => { expect(await exitOf(disk({}))).toBe(0x2a); }, 120_000);
  it('the loader elsewhere, squeezed, 40 tracks', async () => { expect(await exitOf(disk({ resident: 0x0c, buffer: 0x0d, zp: 0x40, squeeze: true, tracks: 40 }))).toBe(0x2a); }, 120_000);
  it('a wrong byte is found', async () => { expect(await exitOf(disk({}, true))).toBe(0x55); }, 120_000);
});
