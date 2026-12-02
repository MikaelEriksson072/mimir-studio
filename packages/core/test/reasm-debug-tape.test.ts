/* The re-assembler's debugger with a tape's boot file that starts itself as it loads (spec 13.2c): the whole C64 loads
 * it as a C64 does, LOAD typed at READY and the KERNAL reading the tape's pulses, and stands at the first instruction of
 * the file's that runs. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readyC64 } from '@mimir/sindri';
import { analyze, createProject, makeTap, readTape, reasmC64, reasmDebugProgram, reasmTapeLoad, type FileInput, type ReasmDebugProgram, type TapeFile } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

/** what a C64 at READY has at $0300-$0327: BASIC's vectors, the SYS registers, USR's jump, and the KERNAL's vectors up
 *  to CHROUT's; with the IRQ vector as the KERNAL has it while it reads a tape ($f92c) */
const SYSTEM = [0x8b, 0xe3, 0x83, 0xa4, 0x7c, 0xa5, 0x1a, 0xa7, 0xe4, 0xa7, 0x86, 0xae, 0x00, 0x00, 0x00, 0x00, 0x4c, 0x48, 0xb2, 0x00,
  0x2c, 0xf9, 0x66, 0xfe, 0x47, 0xfe, 0x4a, 0xf3, 0x91, 0xf2, 0x0e, 0xf2, 0x50, 0xf2, 0x33, 0xf3, 0x57, 0xf1, 0xca, 0xf1];
/** $02c0 sei / $02c1 inc $d020 / $02c4 jmp $02c1 */
const CODE = [0x78, 0xee, 0x20, 0xd0, 0x4c, 0xc1, 0x02];
/**
 * A boot file as Novaload's: it loads from $02c0 over the system's vectors, each with the value it has, up to STOP's
 * ($0328), which it gives its own code's address. The KERNAL asks for the STOP key all through a LOAD, so the code
 * starts as soon as the vector's two bytes are in: in the middle of the KERNAL's LOAD.
 */
const boot = (): Uint8Array => { const b = new Uint8Array(0x032a - 0x02c0); b.set(CODE); b.set(SYSTEM, 0x40); b.set([0xc0, 0x02], 0x68); return b; };
const TAPE = makeTap({ files: [{ name: 'VECTOR BOOT', data: boot(), load: 0x02c0 }, { name: 'AFTER', data: Uint8Array.from([1, 2, 3, 4]), load: 0xc000 }] });
const FIXTURE = fileURLToPath(new URL('../../../fixtures/tap/vector-start-demo.tap', import.meta.url));

const programOf = (files: FileInput[], more: Parameters<typeof reasmDebugProgram>[1], o: Parameters<typeof reasmDebugProgram>[2]): ReasmDebugProgram => {
  const r = reasmDebugProgram(analyze(createProject({ files })), more, o);
  if ('problem' in r) throw new Error(r.problem);
  return r;
};
const fileOf = (f: TapeFile): FileInput => ({ name: 'boot.prg', load: f.load!, bytes: f.data });
/** the text screen as text (upper case set: letters, digits and signs) */
const screenOf = (m: { text(): { codes: Uint8Array } }): string => [...m.text().codes].map(c => { const v = c & 0x7f; return v === 0 ? '@' : v < 27 ? String.fromCharCode(64 + v) : v >= 32 && v < 64 ? String.fromCharCode(v) : ' '; }).join('');

describe('a program that is loaded from its tape for the debugger', () => {
  it('is asked for by the project: not with a start of its own, or a start that is asked for', () => {
    const f = readTape(TAPE).files[0], load = { tap: TAPE, at: 0, to: f.to };
    expect([f.format, f.load, f.data.length]).toEqual(['cbm', 0x02c0, 0x6a]);
    expect(programOf([fileOf(f)], {}, { load }).load).toBe(load);
    expect(programOf([fileOf(f)], {}, {}).load).toBeNull();
    expect(programOf([fileOf(f)], {}, { load, from: 0x02c1 }).load).toBeNull();
    expect(programOf([fileOf(f)], { entryPoint: 0x02c1 }, { load }).load).toBeNull();
  });

  it('a KERNAL file over the system\'s vectors is loaded from its tape: as the tape has it, or written again when the project has changed it', () => {
    const img = readTape(TAPE), [f, after] = img.files, tape = { bytes: TAPE, files: img.files };
    // as the tape has it: the tape itself, from its start to the file's end
    expect(reasmTapeLoad(tape, f, fileOf(f), null)).toEqual({ tap: TAPE, at: 0, to: f.to });
    expect(reasmTapeLoad(tape, f, fileOf(f), { bytes: f.header! })).toEqual({ tap: TAPE, at: 0, to: f.to });
    // a file that does not reach the vectors is put in memory and started; and so is one that is no KERNAL file
    expect(reasmTapeLoad(tape, after, { load: after.load!, bytes: after.data }, null)).toBeNull();
    expect(reasmTapeLoad(tape, { ...f, format: 'turbotape' }, fileOf(f), null)).toBeNull();
    // the file after another is loaded from where that one ended
    const two = makeTap({ files: [{ name: 'FIRST', data: Uint8Array.from([1, 2, 3]), load: 0xc000 }, { name: 'VECTOR BOOT', data: boot(), load: 0x02c0 }] });
    const img2 = readTape(two);
    expect(reasmTapeLoad({ bytes: two, files: img2.files }, img2.files[1], fileOf(img2.files[1]), null)).toEqual({ tap: two, at: img2.files[0].to, to: img2.files[1].to });
    // a patch: the border's colour register is another ($d021). The tape is another, with the file as the project has
    // it for its first, under the tape's own name, and what came after it on the tape
    const patched = f.data.slice(); patched[2] = 0x21;
    const l = reasmTapeLoad(tape, f, { load: 0x02c0, bytes: patched }, null)!;
    expect(l.tap).not.toBe(TAPE);
    const again = readTape(l.tap).files;
    expect(again.map(x => [x.name, x.load, x.data.length])).toEqual([['VECTOR BOOT', 0x02c0, 0x6a], ['AFTER', 0xc000, 4]]);
    expect([...again[0].data]).toEqual([...patched]);
    expect([l.at, l.to]).toEqual([0, again[0].to]);
  });

  it('the fixture is the tape made here', () => {
    if (process.env.WRITE_FIXTURES) writeFileSync(FIXTURE, TAPE);
    expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(TAPE);
  });
});

describe.skipIf(!roms)('a tape\'s boot file loaded by the KERNAL in the whole C64', () => {
  it('the boot file\'s bytes over the vectors are what a C64 has there', () => {
    const m = readyC64(roms!)!;
    const now = [...m.ram.subarray(0x0300, 0x0328)];
    // (the SYS registers are whatever was left in them; the IRQ vector is the KERNAL's own until it reads a tape)
    for (const k of [0x0c, 0x0d, 0x0e, 0x0f]) now[k] = 0;
    expect([now[0x14], now[0x15]]).toEqual([0x31, 0xea]);
    now[0x14] = 0x2c; now[0x15] = 0xf9;
    expect(now).toEqual(SYSTEM);
    // the KERNAL's table of IRQ vectors for the tape: its fourth is the one for reading
    const k = (a: number) => m.kernal[a - 0xe000];
    expect(k(0xfd9b + 6) | (k(0xfd9b + 7) << 8)).toBe(0xf92c);
  });

  it('starts itself as the KERNAL loads it: the debugger stands at its first instruction, in the middle of the LOAD', () => {
    const f = readTape(TAPE).files[0];
    const p = programOf([fileOf(f)], {}, { load: { tap: TAPE, at: 0, to: f.to } });
    const m = reasmC64(p, { roms: roms!, tape: { tap: TAPE, at: f.to } });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc, m.instructions]).toEqual(['LOAD', true, null, 0x02c0, 0]);
    // the KERNAL's own messages are on the screen, and the STOP vector is the file's
    const text = screenOf(m);
    expect(text).toContain('FOUND VECTOR BOOT');
    expect(text).toContain('LOADING');
    expect(m.peek(0x0328) | (m.peek(0x0329) << 8)).toBe(0x02c0);
    // the tape is in the file still (its first data block just read up to the vector), and running
    expect(m.tapeAt!.pos).toBeGreaterThan(f.at);
    expect(m.tapeAt!.pos).toBeLessThan(f.to);
    expect(m.tapeAt!.motor).toBe(true);
    // nothing of a SYS is on the stack: the return is the KERNAL's own, into its LOAD
    expect(m.stack().some(e => e.ret?.by === 'start')).toBe(false);
    // and it runs: sei, then the border counted
    const border = m.text().border;
    m.step(); m.step();
    expect([m.cpu.pc, m.cpu.i, m.text().border]).toEqual([0x02c4, 1, (border + 1) & 15]);
  });

  it('a patched boot file is loaded from the tape written again, and runs as patched', () => {
    const img = readTape(TAPE), f = img.files[0];
    const patched = f.data.slice(); patched[2] = 0x21;
    const file: FileInput = { name: 'boot.prg', load: 0x02c0, bytes: patched };
    const p = programOf([file], {}, { load: reasmTapeLoad({ bytes: TAPE, files: img.files }, f, file, null) });
    const m = reasmC64(p, { roms: roms! });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc]).toEqual(['LOAD', true, null, 0x02c0]);
    const was = m.text();
    m.step(); m.step();
    expect([m.text().border, m.text().background]).toEqual([was.border, (was.background + 1) & 15]);
  });

  it('a file that loads and does not start itself is started after it: RUN at READY, the tape after the file', () => {
    const count = fromSource('count.prg', `.pc = $0801
.byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00
.pc = $080d
start:  inc $d020
        jmp start
`);
    const tap = makeTap({ files: [{ name: 'COUNT', data: count.bytes, load: 0x0801, basic: true }] }), f = readTape(tap).files[0];
    const p = programOf([count], {}, { load: { tap, at: 0, to: f.to } });
    const m = reasmC64(p, { roms: roms! });
    expect([m.typed, m.byLoad, m.loadFailed, m.cpu.pc]).toEqual(['LOAD, then RUN', false, null, 0x080d]);
    expect(m.tapeAt!.pos).toBeGreaterThanOrEqual(f.to - 2);
    expect(screenOf(m)).toContain('FOUND COUNT');
  });

  it('a file the KERNAL cannot load is put in memory and started as before, and the machine says why', () => {
    // a demo tape's boot file has filler over BASIC's vectors: a C64 that loads it does not come back
    const tap = new Uint8Array(readFileSync(fileURLToPath(new URL('../../../fixtures/tap/firebird-demo.tap', import.meta.url))));
    const f = readTape(tap).files[0];
    const files: FileInput[] = [fileOf(f), { name: 'header.prg', load: 0x033c, bytes: f.header! }];
    const p = programOf(files, {}, { load: { tap, at: 0, to: f.to } });
    const m = reasmC64(p, { roms: roms!, tape: { tap, at: f.to } });
    expect([m.byLoad, m.typed, m.cpu.pc]).toEqual([false, `SYS${f.load}`, f.load]);
    expect(m.loadFailed).toMatch(/the KERNAL had not loaded it after \d+ seconds|the C64 jammed at \$[0-9a-f]{4} as the KERNAL loaded it/);
    // (the tape is where the old start has it: after the file)
    expect(m.tapeAt!.pos).toBe(f.to);
  });
});
