/* The re-assembler's debugger with a disk's boot file that starts itself as it loads (spec 13.2c): the whole C64 loads
 * it as a C64 does, LOAD"name",8,1 typed at READY and the KERNAL taking it from the 1541 over the serial bus, and stands
 * at the first instruction of the file's that runs. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyze, createProject, makeD64, makePrg, parseD64, readD64File, reasmC64, reasmDebugProgram, reasmDiskLoad, FRAME_CYCLES, type D64File, type FileInput, type ReasmDebugProgram } from '../src';
import { findC64Roms } from '../src/node';

const roms = findC64Roms();

/** what a C64 at READY has at $0302-$0333: BASIC's vectors from its main loop's, the SYS registers, USR's jump, and
 *  the KERNAL's vectors */
const SYSTEM = [0x83, 0xa4, 0x7c, 0xa5, 0x1a, 0xa7, 0xe4, 0xa7, 0x86, 0xae, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x48, 0xb2, 0x00,
  0x31, 0xea, 0x66, 0xfe, 0x47, 0xfe, 0x4a, 0xf3, 0x91, 0xf2, 0x0e, 0xf2, 0x50, 0xf2, 0x33, 0xf3, 0x57, 0xf1, 0xca, 0xf1,
  0xed, 0xf6, 0x3e, 0xf1, 0x2f, 0xf3, 0x66, 0xfe, 0xa5, 0xf4, 0xed, 0xf5];
/** $0334 lda #2 / $0336 sta $d020 / $0339 inc $c000 / $033c jmp $0339 */
const CODE = [0xa9, 0x02, 0x8d, 0x20, 0xd0, 0xee, 0x00, 0xc0, 0x4c, 0x39, 0x03];
/**
 * A boot file as Ocean's Miami Vice has: it loads from $0302 over the system's vectors, each with the value it has, but
 * the first, BASIC's main loop's, which it gives its own code's address. BASIC goes through that vector when the LOAD
 * typed at READY is done: the code starts by itself, and no SYS can start it as the LOAD does.
 */
const boot = (start = true): Uint8Array => { const b = Uint8Array.from([...SYSTEM, ...CODE]); if (start) b.set([0x34, 0x03]); return b; };
const DISK = makeD64({ name: 'VECTOR START', id: 'VS', files: [
  { name: 'BOOT', data: makePrg(0x0302, boot()) },
  { name: 'GAME', data: makePrg(0x0801, Uint8Array.from([0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00, 0xee, 0x20, 0xd0, 0x4c, 0x0d, 0x08])) },
] });
const FIXTURE = fileURLToPath(new URL('../../../fixtures/d64/vector-start-demo.d64', import.meta.url));

const programOf = (files: FileInput[], more: Parameters<typeof reasmDebugProgram>[1], o: Parameters<typeof reasmDebugProgram>[2]): ReasmDebugProgram => {
  const r = reasmDebugProgram(analyze(createProject({ files })), more, o);
  if ('problem' in r) throw new Error(r.problem);
  return r;
};
const fileOf = (disk: Uint8Array, f: D64File): FileInput => { const b = readD64File(disk, f); return { name: `${f.name}.prg`, load: b[0] | (b[1] << 8), bytes: b.subarray(2) }; };
/** the text screen as text (upper case set: letters, digits and signs) */
const screenOf = (m: { text(): { codes: Uint8Array } }): string => [...m.text().codes].map(c => { const v = c & 0x7f; return v === 0 ? '@' : v < 27 ? String.fromCharCode(64 + v) : v >= 32 && v < 64 ? String.fromCharCode(v) : ' '; }).join('');

describe('a program that is loaded from its disk for the debugger', () => {
  it('a program file over the system\'s vectors is loaded from its disk: as the disk has it, or written again when the project has changed it', () => {
    const [f, game] = parseD64(DISK).files;
    // as the disk has it: the disk itself, the file's name as the directory has it, where its last byte ends
    const l = reasmDiskLoad(DISK, f, fileOf(DISK, f))!;
    expect(l.disk).toBe(DISK);
    expect([String.fromCharCode(...l.name), l.shown, l.blocks, l.end]).toEqual(['BOOT', 'BOOT', 1, 0x0302 + SYSTEM.length + CODE.length]);
    // a file that does not reach the vectors is put in memory and started; and so is one that is no program file
    expect(reasmDiskLoad(DISK, game, fileOf(DISK, game))).toBeNull();
    expect(reasmDiskLoad(DISK, { ...f, type: 'SEQ' }, fileOf(DISK, f))).toBeNull();
    // a patch: the border's colour is another. The disk is a copy with the file as the project has it, the rest as it was
    const patched = boot(); patched[SYSTEM.length + 1] = 0x05;
    const p = reasmDiskLoad(DISK, f, { load: 0x0302, bytes: patched })!;
    expect(p.disk).not.toBe(DISK);
    expect([...readD64File(p.disk, f)]).toEqual([...makePrg(0x0302, patched)]);
    expect([...readD64File(p.disk, game)]).toEqual([...readD64File(DISK, game)]);
    // (bytes that do not fill the blocks the file has on the disk cannot be written there)
    expect(reasmDiskLoad(DISK, f, { load: 0x0302, bytes: new Uint8Array(600) })).toBeNull();
  });

  it('is asked for by the project: not with a start of its own, or a start that is asked for', () => {
    const f = parseD64(DISK).files[0], file = fileOf(DISK, f), load = reasmDiskLoad(DISK, f, file)!;
    expect(programOf([file], {}, { load }).load).toBe(load);
    expect(programOf([file], {}, {}).load).toBeNull();
    expect(programOf([file], {}, { load, from: 0x0334 }).load).toBeNull();
    expect(programOf([file], { entryPoint: 0x0334 }, { load }).load).toBeNull();
  });

  it('the fixture is the disk made here', () => {
    if (process.env.WRITE_FIXTURES) writeFileSync(FIXTURE, DISK);
    expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(DISK);
  });
});

describe.skipIf(!roms?.drive)('a disk\'s boot file loaded by the KERNAL in the whole C64', () => {
  it('starts itself when the LOAD is done: the debugger stands at its first instruction, the machine as the LOAD left it', () => {
    const f = parseD64(DISK).files[0], file = fileOf(DISK, f);
    const p = programOf([file], {}, { load: reasmDiskLoad(DISK, f, file) });
    const m = reasmC64(p, { roms: roms!, disk: DISK });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc, m.instructions]).toEqual(['LOAD"BOOT",8,1', true, null, 0x0334, 0]);
    expect(m.diskIn).toBe(DISK);
    // the line typed and the KERNAL's own messages are on the screen, and BASIC's main loop vector is the file's
    const text = screenOf(m);
    expect(text).toContain('LOAD"BOOT",8,1');
    expect(text).toContain('SEARCHING FOR BOOT');
    expect(text).toContain('LOADING');
    expect(m.peek(0x0302) | (m.peek(0x0303) << 8)).toBe(0x0334);
    // the zero page is the LOAD's own: the drive's number, the address after the file's last byte
    expect([m.peek(0xba), m.peek(0xae) | (m.peek(0xaf) << 8)]).toEqual([8, 0x0302 + SYSTEM.length + CODE.length]);
    // nothing of a SYS is on the stack
    expect(m.stack().some(e => e.ret?.by === 'start')).toBe(false);
    // and it runs: the border's colour, then its count
    m.runFor(FRAME_CYCLES, null);
    expect(m.text().border).toBe(2);
    expect(m.peek(0xc000)).toBeGreaterThan(0);
  });

  it('a patched boot file is loaded from a copy of the disk with it, and runs as patched; the drive\'s disk is still the one mounted', () => {
    const f = parseD64(DISK).files[0];
    const patched = boot(); patched[SYSTEM.length + 1] = 0x05;
    const file: FileInput = { name: 'boot.prg', load: 0x0302, bytes: patched };
    const p = programOf([file], {}, { load: reasmDiskLoad(DISK, f, file) });
    const m = reasmC64(p, { roms: roms!, disk: DISK });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc]).toEqual(['LOAD"BOOT",8,1', true, null, 0x0334]);
    expect(m.diskIn).toBe(DISK);
    m.runFor(FRAME_CYCLES, null);
    expect(m.text().border).toBe(5);
  });

  it('a boot file over the stack page starts itself when the LOAD returns: the debugger stands at the byte after the address it filled the stack with', () => {
    // (as Licence to Kill's BOOT: 257 bytes of $02 from $0100, two bytes, the code at $0203)
    const stack = Uint8Array.from([...new Array(257).fill(0x02), 0xea, 0xea, 0xa9, 0x02, 0x8d, 0x20, 0xd0, 0xee, 0x00, 0xc0, 0x4c, 0x08, 0x02]);
    const disk = makeD64({ name: 'STACK START', files: [{ name: 'BOOT', data: makePrg(0x0100, stack) }] });
    const f = parseD64(disk).files[0], file = fileOf(disk, f);
    const load = reasmDiskLoad(disk, f, file)!;
    expect([load.shown, load.end]).toEqual(['BOOT', 0x0100 + stack.length]);
    // (a file under the LOAD's return address, or over the page above it only, is put in memory and started)
    expect(reasmDiskLoad(disk, f, { load: 0x0100, bytes: stack.subarray(0, 0xf8) })).toBeNull();
    expect(reasmDiskLoad(disk, f, { load: 0x0200, bytes: stack.subarray(0, 0x80) })).toBeNull();
    const p = programOf([file], {}, { load });
    expect(p.entry).toBe(0x0203);
    const m = reasmC64(p, { roms: roms!, disk });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc, m.instructions]).toEqual(['LOAD"BOOT",8,1', true, null, 0x0203, 0]);
    // the LOAD's own return address was the one taken: the stack pointer is past it
    expect(m.cpu.s).toBe(0xf9);
    m.runFor(FRAME_CYCLES, null);
    expect(m.text().border).toBe(2);
    expect(m.peek(0xc000)).toBeGreaterThan(0);
  });

  it('a file that loads and does not start itself is started after it: SYS at READY', () => {
    // (the vectors as a C64 has them: BASIC's main loop goes on to READY)
    const disk = makeD64({ name: 'NO START', files: [{ name: 'PLAIN', data: makePrg(0x0302, boot(false)) }] });
    const f = parseD64(disk).files[0], file = fileOf(disk, f);
    const p = programOf([file], {}, { load: reasmDiskLoad(disk, f, file) });
    const m = reasmC64(p, { roms: roms!, disk });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc]).toEqual([`LOAD"PLAIN",8,1, then SYS${p.entry}`, false, null, p.entry]);
    expect(screenOf(m)).toContain('SEARCHING FOR PLAIN');
  });

  it('a file the drive does not find is put in memory and started as before, and the machine says why', () => {
    const f = parseD64(DISK).files[0], file = fileOf(DISK, f), load = reasmDiskLoad(DISK, f, file)!;
    const p = programOf([file], {}, { load: { ...load, name: Uint8Array.from([...'NOPE'].map(c => c.charCodeAt(0))), shown: 'NOPE' } });
    const m = reasmC64(p, { roms: roms!, disk: DISK });
    expect([m.typed, m.byLoad, m.cpu.pc]).toEqual([`SYS${p.entry}`, false, p.entry]);
    expect(m.loadFailed).toContain('LOAD"NOPE",8,1 at READY did not get it into memory');
  });

  it('without the 1541\'s DOS ROM the file is put in memory and started as before', () => {
    const f = parseD64(DISK).files[0], file = fileOf(DISK, f);
    const p = programOf([file], {}, { load: reasmDiskLoad(DISK, f, file) });
    const m = reasmC64(p, { roms: { ...roms!, drive: undefined } });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc]).toEqual([`SYS${p.entry}`, false, null, p.entry]);
  });
});
