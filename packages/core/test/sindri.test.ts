/* Sindri (packages/sindri) as Mimir uses it: fakePack's decruncher gives the demo back byte for
 * byte, with the stand-ins and with VICE's ROMs when VICE is installed; the layer report and the summary the packed
 * notice shows; VICE's ROMs found next to the x64sc in the settings; an Exomizer self-extracting file named by its
 * fingerprint when Exomizer is installed; and, with VICE's 1541 DOS ROM, a program that loads its next file from the
 * disk it came from; and a VICE snapshot, which Sindri goes on from where it was taken. */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conclusive, DEFAULT_PACK, depackers, ioSummary, makeD64, makeDemo, makePrg, notPacked, openC64File, packedData, packerNames, parsePrg, unpackedName, unpackLog, unpackPrg, unpackSummary, type Roms } from '../src';
import { findC64Roms, findExomizer, runExomizer, viceRomFolders } from '../src/node';
import { fakePack } from './helpers/fake-packer';
import { fromSource } from './helpers/programs';

const demo = makeDemo().prg;
const packed = fakePack(demo, 0x0810);
/** fixtures/prg/packed-menu.prg, packed twice with a wait between, as a cracked game's trainer menu waits in front of
 *  the packed game: fakePack unpacks $07f0-$390c and starts it at $07f8, which waits for a key (GETIN) and then starts
 *  the demo packed by fakePack ($080d); $07f0-$07f7 and $0800 hold JAMs, so neither SYS to where it loads nor RUN
 *  starts it */
const menuPacked = (() => {
  const head = [0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x02, 0x20, 0xe4, 0xff, 0xf0, 0xfb, 0x4c, 0x0d, 0x08, 0x02];
  return fakePack(makePrg(0x07f0, Uint8Array.from([...head, ...packed.subarray(2)])), 0x07f8);
})();
/** fixtures/prg/packed-rom.prg, as Cybernoid 2's game starts at $a2ab with $01 = $36: fakePack unpacks a stage at
 *  $0900 that copies a program to $a000, under the BASIC ROM, and starts it with $01 = $36 */
const romPacked = (() => {
  const f = fromSource('rom.prg', '.pc = $0900\n ldx #5\nc:\n lda game,x\n sta $a000,x\n dex\n bpl c\n lda #$36\n sta $01\n jmp $a000\ngame:\n inc $d020\n jmp $a000\n.fill 400, $55');
  return fakePack(makePrg(f.load, f.bytes), 0x0900);
})();
const roms = findC64Roms();
const modes: [string, Roms | null][] = roms ? [['stand-ins', null], ['ROMs', roms]] : [['stand-ins', null]];

for (const [mode, r] of modes) {
  describe(`Sindri with the ${mode}`, () => {
    it('unpacks fakePack: the demo, byte for byte, starting at $0810', () => {
      const run = unpackPrg(packed, r);
      expect(run.unpacked).toBe(true);
      expect(run.saved).toMatchObject({ layer: 2, start: 0x0801, end: 0x37ff, entry: 0x0810, basic: false });
      expect(run.saved!.prg).toEqual(demo);
      expect(run.layers.map(l => [l.entry, l.kind])).toEqual([[0x080d, 'mover'], [0x0340, 'decoder'], [0x0810, 'program']]);
      expect(depackers(run).map(l => l.entry)).toEqual([0x080d, 0x0340]);
      expect(conclusive(run)).toBe(true);
      // fakePack is no packer the signatures know: its layers go by their fingerprints
      expect(packerNames(run)).toBeNull();
      expect(unpackSummary(run)).toMatch(/^Sindri peels off 2 layers: an unknown mover at \$080d \(fingerprint [0-9a-f]{8}\), then an unknown decoder at \$0340 \(fingerprint [0-9a-f]{8}\); the program starts at \$0810$/);
      const log = unpackLog(run, 'packed.prg', 0x0801, packed.length - 2).split('\n');
      expect(log.slice(0, 2)).toEqual(['packed.prg: $0801-$390c (12.3 KB), 10 SYS2061', `ROMs: ${r ? r.source : 'stand-ins (no ROM files)'}`]);
      expect(log).toContain('layer 1  $0340  jmp from $0839  decoder');
      expect(log).toContain('         text: "FAKEPACK"');
      expect(log.at(-1)).toBe('saved layer 2: $0801-$37ff (12.0 KB), start with SYS 2064 = $0810');
    });

    it('unpacks a program that waits for a key in front of more packing when it is run from its start', () => {
      // the first run stops at the wait (no keys once something was unpacked), and saves it with its start
      const first = unpackPrg(menuPacked, r);
      expect(first.layers.map(l => [l.entry, l.kind])).toEqual([[0x080d, 'mover'], [0x0340, 'decoder'], [0x07f8, 'program']]);
      expect(first.saved).toMatchObject({ start: 0x07f0, end: 0x390c, entry: 0x07f8, basic: false });
      // run as LOAD leaves it, SYS to where it loads hits a JAM; from its start, the keys Sindri presses go on to the demo
      expect(unpackPrg(first.saved!.prg, r)).toMatchObject({ unpacked: false, stop: { reason: 'jam' } });
      const second = unpackPrg(first.saved!.prg, r, null, 0x07f8);
      expect(second.layers.map(l => [l.entry, l.kind])).toEqual([[0x07f8, 'mover'], [0x0340, 'decoder'], [0x0810, 'program']]);
      expect(second.layers[0].presses.length).toBeGreaterThan(0);
      expect(second.saved).toMatchObject({ start: 0x0801, end: 0x37ff, entry: 0x0810 });
      expect(second.saved!.prg).toEqual(demo);
      // the fire button pressed latched the light pen ($d013, $d014): read only, so no I/O the program started in
      expect(second.saved!.io ?? null).toBeNull();
    });

    it('finds the plain demo not packed', () => {
      const run = unpackPrg(demo, r);
      expect(run).toMatchObject({ unpacked: false, saved: null, stop: { reason: 'settled' } });
      expect(notPacked(run)).toBe(true);
      expect(packerNames(run)).toBeNull();
      expect(unpackSummary(run)).toMatch(/^Sindri finds it not packed: it ran as it is and never jumped into code it wrote \(it stopped: settled/);
      const log = unpackLog(run, 'demo.prg', 0x0801, demo.length - 2).split('\n');
      // the program itself is no depacker
      expect(log.find(l => l.startsWith('layer 0'))).toMatch(/ program$/);
      expect(log.join('\n')).not.toContain('depacker');
      expect(log.at(-1)).toBe('not packed: it ran as it is and never jumped into code it wrote');
      // a run cut short says nothing either way
      const cut = { ...run, stop: { ...run.stop, reason: 'budget' as const } };
      expect(notPacked(cut)).toBe(false);
      expect(unpackSummary(cut)).toMatch(/^Sindri peels off no layer \(it stopped: budget/);
      expect(unpackLog(cut, 'demo.prg', 0x0801, demo.length - 2).split('\n').at(-1)).toBe('nothing was unpacked');
    });
  });
}

describe('the C64 ROMs for Sindri', () => {
  it('are looked for in VICE\'s C64 folder: beside its bin folder, beside the program, in share/vice', () => {
    expect(viceRomFolders(join('vice', 'bin', 'x64sc.exe'))).toEqual([join('vice', 'C64'), join('vice', 'bin', 'C64'), join('vice', 'share', 'vice', 'C64')]);
    expect(viceRomFolders('  ')).toEqual([]);
  });

  it('come from the VICE in the settings first', () => {
    const vice = mkdtempSync(join(tmpdir(), 'mimir-vice-'));
    mkdirSync(join(vice, 'bin'));
    mkdirSync(join(vice, 'C64'));
    writeFileSync(join(vice, 'C64', 'kernal-901227-03.bin'), new Uint8Array(0x2000));
    writeFileSync(join(vice, 'C64', 'basic-901226-01.bin'), new Uint8Array(0x2000));
    writeFileSync(join(vice, 'C64', 'chargen-901225-01.bin'), new Uint8Array(0x1000));
    const found = findC64Roms(join(vice, 'bin', 'x64sc.exe'));
    expect(found?.source).toBe(join(vice, 'bin', '..', 'C64'));
    expect([found?.kernal.length, found?.basic.length, found?.chargen.length]).toEqual([0x2000, 0x2000, 0x1000]);
  });
});

describe('the fixture fixtures/prg/start-io.prg', () => {
  it('starts its program in I/O of its own, which Unpack keeps with the start: VIC bank 1, the raster interrupt, the colours', () => {
    // as Elite's chain leaves the game: CIA 1's interrupts off, VIC bank 1, black border, the raster interrupt on at line
    // $28, the volume, light green colours; then the program it copied to $1000 starts with interrupts off
    const f = fromSource('start-io.prg', `*=$0801
.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00
*=$080d
       sei
       lda #$7f
       sta $dc0d
       lda $dc0d
       lda #$c6
       sta $dd00
       lda #$00
       sta $d020
       lda #$28
       sta $d012
       lda #$01
       sta $d01a
       lda #$0f
       sta $d418
       ldx #0
       lda #$0d
col:   sta $d800,x
       sta $d900,x
       sta $da00,x
       sta $db00,x
       inx
       bne col
       ldx #6
cp:    lda prog,x
       sta $1000,x
       dex
       bpl cp
       jmp $1000
prog:  .byte $ee,$21,$d0,$4c,$00,$10,$00
`);
    const prg = makePrg(f.load, f.bytes);
    const path = join(__dirname, '../../../fixtures/prg/start-io.prg');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, prg);
    expect(new Uint8Array(readFileSync(path))).toEqual(prg);
    for (const r of roms ? [null, roms] : [null]) {
      const run = unpackPrg(prg, r);
      expect(run.saved).toMatchObject({ entry: 0x1000, start: 0x1000, interrupts: false });
      const io = run.saved!.io!;
      expect(io.steps[0]).toEqual({ at: 0xdc0d, value: 0x7f });
      expect(io.steps.slice(-3)).toEqual([{ at: 0xdc0d, value: null }, { at: 0xd019, value: 0x0f }, { at: 0xd01a, value: 0x01 }]);
      expect(io.color).toBe('d'.repeat(1000));
      expect(ioSummary(io)).toMatch(/^\d+ steps: VIC bank 1, \d+ VIC registers?, the raster interrupt on, CIA 1's interrupts off, the SID's volume 15, interrupts off$/);
      expect(unpackLog(run, 'start-io.prg', 0x0801, prg.length - 2).split('\n').at(-1)).toMatch(/^saved layer 1: \$1000-\$1006 \(7 bytes\), start with SYS 4096 = \$1000, interrupts off, and the I\/O it started in \(\d+ steps: VIC bank 1, /);
    }
  });
});

describe.skipIf(!roms?.drive)('Sindri with the disk in a 1541', () => {
  // 10 SYS2061: LOAD "PART2",8,1 through the KERNAL, then JMP $C000
  const boot = makePrg(0x0801, Uint8Array.from([
    0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00,
    0xa9, 0x05, 0xa2, 0x2f, 0xa0, 0x08, 0x20, 0xbd, 0xff, 0xa9, 0x01, 0xa2, 0x08, 0xa0, 0x01, 0x20, 0xba, 0xff,
    0xa9, 0x00, 0x20, 0xd5, 0xff, 0xb0, 0x03, 0x4c, 0x00, 0xc0, 0xee, 0x20, 0xd0, 0x4c, 0x29, 0x08,
    0x50, 0x41, 0x52, 0x54, 0x32,
  ]));
  // inc $d020 / dec $d021 / jmp $c000, and 600 bytes after it
  const part2 = makePrg(0xc000, Uint8Array.from([0xee, 0x20, 0xd0, 0xce, 0x21, 0xd0, 0x4c, 0x00, 0xc0, ...Array.from({ length: 600 }, (_, i) => (i * 37) & 0xff)]));
  const disk = makeD64({ name: 'mimir test', id: 'mt', files: [{ name: 'boot', data: boot }, { name: 'part2', data: part2 }] });

  it('follows the next file the program loads from the disk, and the report names the drive', () => {
    const run = unpackPrg(boot, roms, disk);
    expect(run.layers.map(l => l.entry)).toEqual([0x080d, 0xc000]);
    expect(run.saved).toMatchObject({ entry: 0xc000, start: 0xc000 });
    expect(run.saved!.prg).toEqual(part2);
    expect(unpackLog(run, 'boot', 0x0801, boot.length - 2).split('\n')[2]).toMatch(/^Drive: 1541 with "MIMIR TEST" MT, \d+ bytes read$/);
  });

  it('stops where the program loads without the disk', () => {
    expect(unpackPrg(boot, roms).stop).toMatchObject({ reason: 'load', detail: 'loads "PART2" from device 8' });
  });

  it('turns to the next side the program asks for, and the report says when (fixtures/d64/turn-disk-a.d64 and -b.d64, which the e2e tests mount)', () => {
    // side 1's boot prints the request, waits for a key and loads PART2, again while it is not there
    const ascii = (t: string) => [...t].map(c => '$' + c.charCodeAt(0).toString(16)).join(',');
    const turn = fromSource('turn.prg', `*=$0801
.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00
*=$080d
ask:   ldx #0
show:  lda text,x
       beq wait
       jsr $ffd2
       inx
       bne show
wait:  jsr $ffe4
       beq wait
       lda #5
       ldx #<name
       ldy #>name
       jsr $ffbd
       lda #1
       ldx #8
       ldy #1
       jsr $ffba
       lda #0
       jsr $ffd5
       bcs ask
       jmp $c000
text:  .byte ${ascii('TURN DISK AND PRESS SPACE')},13,0
name:  .byte ${ascii('PART2')}
`);
    const prg = makePrg(turn.load, turn.bytes);
    const side1 = makeD64({ name: 'side 1', id: 's1', files: [{ name: 'boot', data: prg }] });
    const side2 = makeD64({ name: 'side 2', id: 's2', files: [{ name: 'part2', data: part2 }] });
    for (const [name, d] of [['turn-disk-a.d64', side1], ['turn-disk-b.d64', side2]] as const) {
      const path = join(__dirname, '../../../fixtures/d64', name);
      if (process.env.WRITE_FIXTURES) writeFileSync(path, d);
      expect(new Uint8Array(readFileSync(path))).toEqual(d);
    }
    expect(unpackPrg(prg, roms, side1).layers.map(l => l.entry)).toEqual([0x080d]);
    const run = unpackPrg(prg, roms, side1, null, null, null, null, [side2]);
    expect(run.layers.map(l => l.entry)).toEqual([0x080d, 0xc000]);
    expect(unpackLog(run, 'boot', 0x0801, prg.length - 2).split('\n')[2]).toMatch(/^Drive: 1541 with "SIDE 1" S1, then "SIDE 2" S2 at \d+\.\d s, \d+ bytes read$/);
  });

  it('runs a file a loader on the disk loads, which does not run alone, from the disk\'s boot file (Elite\'s 2NDBIT)', () => {
    // BOOT copies a decoder to $c000, loads DATA to $4000 and jumps to the decoder, which takes the EOR $5a off DATA and
    // starts it: DATA alone starts on a JAM, as Elite's files from the Disk-Speed table do one by one
    const plain = Uint8Array.from([0x58, 0xee, 0x20, 0xd0, 0x4c, 0x01, 0x40, ...Array.from({ length: 249 }, (_, i) => (i * 7) & 0xff)]);
    const data = makePrg(0x4000, plain.map(b => b ^ 0x5a));
    const src = fromSource('boot.prg', `*=$0801
.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00
*=$080d
       ldx #15
cp:    lda dec,x
       sta $c000,x
       dex
       bpl cp
       lda #4
       ldx #<name
       ldy #>name
       jsr $ffbd
       lda #1
       ldx #8
       ldy #1
       jsr $ffba
       lda #0
       jsr $ffd5
       jmp $c000
name:  .byte $44,$41,$54,$41
dec:   .byte $a2,$00,$bd,$00,$40,$49,$5a,$9d,$00,$40,$e8,$d0,$f5,$4c,$00,$40
`);
    const boot = makePrg(src.load, src.bytes);
    const disk = makeD64({ name: 'disk boot', id: 'db', files: [{ name: 'boot', data: boot }, { name: 'data', data }] });
    const at = (start: number, end: number) => ({ name: 'BOOT', prg: boot, start, end });
    expect(unpackPrg(data, roms, disk)).toMatchObject({ unpacked: false, stop: { reason: 'jam', pc: 0x4000 } });
    const run = unpackPrg(data, roms, disk, null, null, null, null, [], at(0x4000, 0x40ff));
    expect(run.boot).toEqual({ name: 'BOOT', after: 1, loading: [], alone: { entry: 0x4000, stop: expect.objectContaining({ reason: 'jam', pc: 0x4000 }) }, from: 'disk' });
    expect(run.layers.map(l => l.entry)).toEqual([0x080d, 0xc000, 0x4000]);
    expect(run.unpacked).toBe(true);
    expect(run.saved).toMatchObject({ entry: 0x4000, start: 0x4000, end: 0x40ff });
    expect(run.saved!.prg).toEqual(makePrg(0x4000, plain));
    expect(notPacked(run)).toBe(false);
    expect(unpackSummary(run)).toMatch(/^A loader on the disk loads it: Sindri ran the disk's boot file "BOOT", and after its loader had loaded it peels off 1 layer: an unknown decoder at \$c000 \(fingerprint [0-9a-f]{8}\); the program starts at \$4000$/);
    const log = unpackLog(run, 'data.prg', 0x4000, 256).split('\n');
    expect(log).toContain('Alone, started at $4000, it stopped: jam, the CPU stopped on the JAM opcode at $4000');
    expect(log).toContain('A loader on the disk loads it: run from the disk\'s boot file "BOOT"; layer 1 on started after its loader had loaded the file');
    // a file the boot never loads: the file's own run, and why
    const never = unpackPrg(makePrg(0x6000, Uint8Array.from([0x02, 1, 2, 3])), roms, disk, null, null, null, null, [], at(0x6000, 0x6003));
    expect(never).toMatchObject({ unpacked: false, boot: { name: 'BOOT', after: null, from: 'disk' } });
    expect(unpackSummary(never)).toMatch(/; the disk's boot file "BOOT", run too, never loaded it$/);
    expect(unpackLog(never, 'never.prg', 0x6000, 4).split('\n')).toContain('The disk\'s boot file "BOOT", run too, never loaded it: its loader did not load the file');
  });
});

const vendored = join(__dirname, '..', '..', '..', 'apps', 'desktop', 'vendor', 'exomizer', 'exomizer.exe');
const EXO = findExomizer([process.env.EXOMIZER || '', process.platform === 'win32' && existsSync(vendored) ? vendored : ''].filter(Boolean));

describe.skipIf(!EXO)('an Exomizer self-extracting file', () => {
  it('is named by its fingerprint and unpacks to the demo', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-unpacker-'));
    try {
      const sfx = await runExomizer({ exe: EXO!, dir, files: [{ name: 'demo.prg', prg: demo }], prefs: DEFAULT_PACK });
      expect(sfx.ok).toBe(true);
      const run = unpackPrg(sfx.out!.prg, roms);
      expect(packerNames(run)).toMatch(/^Exomizer/);
      expect(unpackSummary(run)).toMatch(/^Sindri peels off \d layers?: .*Exomizer.* \(a decruncher at \$[0-9a-f]{4}\).*; the program starts at \$0810$/);
      // the demo's bytes are all there, in place
      const out = parsePrg('out', run.saved!.prg), d = parsePrg('demo', demo);
      expect(out.load).toBeLessThanOrEqual(d.load);
      expect(out.bytes.subarray(d.load - out.load, d.load - out.load + d.bytes.length)).toEqual(d.bytes);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('the fixture fixtures/prg/packed-menu.prg', () => {
  it('is the demo packed twice with a wait for a key between, which the e2e tests unpack in two steps', () => {
    const path = join(__dirname, '../../../fixtures/prg/packed-menu.prg');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, menuPacked);
    expect(new Uint8Array(readFileSync(path))).toEqual(menuPacked);
  });
});

describe('the fixture fixtures/prg/packed-rom.prg', () => {
  it('unpacks to a program under the BASIC ROM that starts with $01 = $36, and runs again from there with it', () => {
    const path = join(__dirname, '../../../fixtures/prg/packed-rom.prg');
    if (process.env.WRITE_FIXTURES) writeFileSync(path, romPacked);
    expect(new Uint8Array(readFileSync(path))).toEqual(romPacked);
    for (const [mode, r] of modes) {
      const run = unpackPrg(romPacked, r);
      expect(run.saved, mode).toMatchObject({ entry: 0xa000, port: 0x36, basic: false });
      // Unpack again from that start (the app's runStart): with its $01 the program runs; with $37, BASIC's ROM
      const again = (port: number | null) => unpackPrg(run.saved!.prg, r, null, 0xa000, null, null, port);
      expect(again(0x36).layers[0]?.entry, mode).toBe(0xa000);
      expect(again(null).layers[0]?.entry, mode).not.toBe(0xa000);
    }
  });
});

describe.skipIf(!roms)('Sindri going on from a VICE snapshot', () => {
  const fixture = (name: string) => new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/vsf', name)));
  const run = (vsf: Uint8Array) => { const f = openC64File('snap.vsf', vsf); return { f, run: unpackPrg(makePrg(f.load, f.bytes), roms, null, null, null, vsf) }; };

  it('unpacks what was still packed: packed-menu.vsf, stopped where it waits for a key, gives the demo', () => {
    // fixtures/vsf/packed-menu.vsf: fixtures/prg/packed-menu.prg in x64sc 3.10, stopped at $07f8 (make-packed-menu.mon)
    const { f, run: r } = run(fixture('packed-menu.vsf'));
    expect(r.snapshot).toBe(0x07f8);
    expect(r.layers.map(l => [l.entry, l.kind])).toEqual([[0x07f8, 'mover'], [0x0340, 'decoder'], [0x0810, 'program']]);
    expect(r.layers[0].presses.length).toBeGreaterThan(0);
    expect(packedData(r)).toEqual([{ start: 0x090e, end: 0x390c }]);
    expect(unpackSummary(r)).toMatch(/^Going on from the snapshot \(the CPU at \$07f8\), Sindri peels off 2 layers: an unknown mover at \$07f8 \(fingerprint [0-9a-f]{8}\), then an unknown decoder at \$0340 \(fingerprint [0-9a-f]{8}\); the packed data was at \$090e-\$390c; the program starts at \$0810$/);
    expect(unpackLog(r, f.name, f.load, f.bytes.length).split('\n')[2]).toBe('Snapshot: going on from where it was taken, the CPU at $07f8 (its RAM, VIC-II and CIAs; not its 1541)');
    const s = r.saved!, at = 0x0801 - s.start + 2, d = demo.subarray(2);
    expect(s.entry).toBe(0x0810);
    expect(s.prg.subarray(at, at + d.length)).toEqual(d);
  });

  it('finds the snapshot of the raster demo not packed', () => {
    const { run: r } = run(fixture('raster-demo.vsf'));
    expect(r).toMatchObject({ unpacked: false, snapshot: 0x08c7 });
    expect(packedData(r)).toEqual([]);
    expect(unpackSummary(r)).toMatch(/^Going on from the snapshot \(the CPU at \$08c7\), Sindri finds it not packed: it ran as it is and never jumped into code it wrote \(it stopped: settled/);
  });
});

describe('the name of an unpacked file', () => {
  it('counts the Unpacks instead of repeating -unpacked', () => {
    expect(unpackedName('game.prg')).toBe('game-unpacked.prg');
    expect(unpackedName('game-unpacked.prg')).toBe('game-unpacked_2.prg');
    expect(unpackedName('game-unpacked_2.prg')).toBe('game-unpacked_3.prg');
    expect(unpackedName('game-unpacked_3.PRG')).toBe('game-unpacked_4.prg');
    expect(unpackedName('MIMIR TAPE')).toBe('MIMIR TAPE-unpacked.prg');
  });
  it('counts the -unpacked-unpacked names of before', () => {
    expect(unpackedName('game-unpacked-unpacked.prg')).toBe('game-unpacked_3.prg');
    expect(unpackedName('game-unpacked_2-unpacked.prg')).toBe('game-unpacked_4.prg');
  });
  it('leaves names that only look alike', () => {
    expect(unpackedName('unpacked.prg')).toBe('unpacked-unpacked.prg');
    expect(unpackedName('game-unpacked-v2.prg')).toBe('game-unpacked-v2-unpacked.prg');
  });
});
