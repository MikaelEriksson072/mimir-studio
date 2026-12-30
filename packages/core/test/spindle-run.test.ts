/* Spindle's disks run in Mimir's whole C64 with its 1541: the boot program loaded with LOAD"*",8,1, Spindle's own drive
 * code and loader, and every load in memory byte for byte. It needs VICE's ROMs. */
import { describe, expect, it } from 'vitest';
import { AsmC64, checkAsm, spindleC64, spindleDemo, spindleNames, spindlePlan, spindleInclude, spindleLoadTimes, newSpindle, newSpindleSide } from '../src';
import { findC64Roms } from '../src/node';
import { spindleDisk, spindleText, SPINDLE_KNOCK, type SpindleBlock, type SpindleDiskOptions } from '../src/spindle/disk';
import { spindleBoot } from '../src/spindle/run';

const roms = findC64Roms();
const O: SpindleDiskOptions = { title: 'TEST', id: 'M1', dir: [spindleText('DEMO')], dirEntry: 0, tracks: 35, squeeze: false, resident: 2, buffer: 3, zp: 0xf4, entry: 0x0810, knock: SPINDLE_KNOCK, next: 0, errors: 0 };
const noise = (n: number, k: number) => Uint8Array.from({ length: n }, (_, i) => (i % 97 < 40 ? (i * 73 + k * 29 + ((i * i) >> 3)) & 0xff : k));

describe.skipIf(!roms?.drive)('a Spindle disk in the whole C64', () => {
  it('starts, and each call of the loader brings the next load, under the I/O area too', () => {
    const c = checkAsm({ 'main.asm': `
.pc = $0810 "Main"
start:  jsr $0200
        inc $0700
        jsr $0200
        inc $0700
        lda #$34
        sta $01
        lda $d000
        sta $0701
        lda #$35
        sta $01
done:   jmp done
` }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const main: SpindleBlock = { at: 0x0810, data: c.asm.prg!.subarray(2) };
    const loads = [[main], [{ at: 0x4000, data: noise(9000, 1) }], [{ at: 0xc800, data: noise(0x2800, 2) }]];
    const disk = spindleDisk(O, loads);
    const boot = spindleBoot(disk.image!)!;
    const m = new AsmC64(boot.program, { roms: roms!, disk: disk.image, load: boot.load });
    const at = (n: string) => [...c.check.labels].find(([, x]) => x === n)![0];
    expect(m.runUntil(x => x.cpu.pc === at('start') && x.m.peek(at('start')) === 0x20, 20_000_000)).toBe('stopped');
    expect(m.runUntil(x => x.cpu.pc === at('done') && x.m.peek(at('done')) === 0x4c, 40_000_000)).toBe('stopped');
    for (const l of loads.slice(1)) for (const b of l) expect(Buffer.compare(Buffer.from(m.m.ram.subarray(b.at, b.at + b.data.length)), Buffer.from(b.data)), `the bytes at $${b.at.toString(16)}`).toBe(0);
    expect(m.m.ram[0x0701]).toBe(loads[2][0].data[0x800]);
  });

  it('each load timed: more blocks take longer, and the user\'s names are there at the program\'s start', () => {
    const c = checkAsm({ 'main.asm': '* = $0810\nstart:  jmp start\n' }, 'main.asm', 'kickass');
    const loads = [[{ at: 0x0810, data: c.asm.prg!.subarray(2) }], [{ at: 0x4000, data: noise(9000, 1) }], [{ at: 0xc800, data: noise(0x2800, 2) }], [{ at: 0x2000, data: noise(300, 3) }]];
    const disk = spindleDisk(O, loads), seen: number[] = [];
    const times = spindleLoadTimes(disk.image!, { roms: roms!, resident: 2, entry: 0x0810, loads: 4, done: i => { seen.push(i); return true; } }).map(t => t.cycles! / 985248);
    expect(seen).toEqual([0, 1, 2, 3]);
    times.forEach((s, i) => { expect(s).toBeGreaterThan(0.005); expect(s).toBeLessThan(i ? 3 : 10); });
    expect(times[2]).toBeGreaterThan(times[3]);
    const m = spindleC64(c, disk.image!, { roms: roms! });
    expect(m.wroteAt(0x0810)).toBe(false);
    expect(m.runUntil(x => x.cpu.pc === 0x0810 && x.wroteAt(0x0810) && x.m.peek(0x0810) === 0x4c, 20_000_000)).toBe('stopped');
    expect(m.check).toBe(c.check);
  });

  it('the macros: a part chosen by its name, out of order, and a colour table copied', () => {
    const p = newSpindle('x', 'spindle.asm');
    const c = checkAsm({ 'spindle.asm': spindleInclude(p, [[{ name: 'Program', label: 0, at: null }, { name: 'one', label: 1, at: 0x4000 }, { name: 'two', label: 2, at: 0x5000 }]], 'kickass'), 'main.asm': `
#import "spindle.asm"
* = $0810
start:  SpindleLoadPart(LOAD_TWO)
        SpindleLoadPart(LOAD_ONE)
        SpindleSetIrq(100, irq)
        SpindleLoad()
        SpindleColours(AT_TWO)
done:   jmp done
irq:    SpindleIrqBegin()
        inc $0702
        SpindleIrqEnd()
` }, 'main.asm', 'kickass');
    expect(c.problems).toEqual([]);
    const loads = [[{ at: 0x0810, data: c.asm.prg!.subarray(2) }], [{ at: 0x4000, data: noise(3000, 1) }], [{ at: 0x5000, data: noise(9000, 2) }]];
    const m = spindleC64(c, spindleDisk(O, loads, [[0], [1], [2]]).image!, { roms: roms! });
    const at = c.names.get('done')!;
    expect(m.runUntil(x => x.cpu.pc === at && x.m.peek(at) === 0x4c, 60_000_000)).toBe('stopped');
    for (const b of [loads[1][0], loads[2][0]]) expect([...m.m.ram.subarray(b.at, b.at + b.data.length)]).toEqual([...b.data]);
    expect([...m.m.color.subarray(0, 1000)].map(v => v & 15)).toEqual([...loads[2][0].data.subarray(0, 1000)].map(v => v & 15));
    expect(m.m.ram[0x0702]).toBeGreaterThan(5);
  });

  it('two sides: the program waits for the second one, and goes on in it when it is put in the drive', () => {
    const p = newSpindle('x', 'spindle.asm');
    p.sides[0].loads.push({ name: 'one', files: [{ path: 'one.bin', at: 0x4000 }] });
    p.sides.push(newSpindleSide('SIDE 2', 2, [{ name: 'there', files: [{ path: 'there.asm' }] }, { name: 'last', files: [{ path: 'last.bin', at: 0x5000 }] }], 0x123456));
    const inc = spindleInclude(p, [[{ name: 'Program', label: 0, at: null }, { name: 'one', label: null, at: 0x4000 }], [{ name: 'there', label: 0, at: 0x3000 }, { name: 'last', label: null, at: 0x5000 }]], 'kickass');
    const vfs = { 'spindle.asm': inc, 'main.asm': `
#import "spindle.asm"
* = $0810
start:  SpindleSetIrq(100, irq)
        SpindleLoad()
        SpindleNextSide(AT_THERE)
irq:    SpindleIrqBegin()
        inc $0702
        SpindleIrqEnd()
`, 'there.asm': `
#import "spindle.asm"
* = $3000
start:  SpindleLoad()
done:   jmp done
` };
    const [c, there] = ['main.asm', 'there.asm'].map(f => checkAsm(vfs, f, 'kickass'));
    expect([c.problems, there.problems]).toEqual([[], []]);
    const bytes: Record<string, Uint8Array> = { 'one.bin': noise(5000, 1), 'last.bin': noise(6000, 2) };
    const sides = [0, 1].map(k => spindlePlan(p, k, f => (!f ? { bytes: c.asm.prg!, prg: true, entry: c.entry } : f === 'there.asm' ? { bytes: there.asm.prg!, prg: true, entry: 0x3000 } : { bytes: bytes[f] })));
    expect(sides.flatMap(s => s.notes.filter(n => n.level === 'err'))).toEqual([]);
    const [one, two] = sides.map(s => spindleDisk(s.disk!.options, s.disk!.loads, s.disk!.labels).image!);
    const m = spindleC64(c, one, { roms: roms! }), done = there.names.get('done')!;
    // (the irq handler is the first side's: it is in memory still)
    const arrived = () => m.cpu.pc === done && m.m.ram[done] === 0x4c && m.m.ram[0x5000 + 5999] === bytes['last.bin'][5999];
    expect(m.runFor(12_000_000, arrived)).not.toBe('stopped');
    expect(Buffer.compare(Buffer.from(m.m.ram.subarray(0x4000, 0x4000 + 5000)), Buffer.from(bytes['one.bin']))).toBe(0);
    m.changeDisk(two);
    expect(m.runUntil(arrived, 40_000_000)).toBe('stopped');
    expect(Buffer.compare(Buffer.from(m.m.ram.subarray(0x5000, 0x5000 + 6000)), Buffer.from(bytes['last.bin']))).toBe(0);
  });

  it('a part, or the next side\'s program, that lies over the one that calls for it', () => {
    const p = newSpindle('x', 'spindle.asm');
    p.sides.push(newSpindleSide('SIDE 2', 2, [{ name: 'there', files: [{ path: 'there.asm' }] }], 0x123456));
    p.sides[0].loads.push({ name: 'over', files: [{ path: 'over.asm' }] });
    const inc = spindleInclude(p, [[{ name: 'Program', label: 0, at: null }, { name: 'over', label: 1, at: 0x0810 }], [{ name: 'there', label: 0, at: 0x0810 }]], 'kickass');
    const src = (n: number, then: string) => `#import "spindle.asm"\n* = $0810\nstart: lda #${n}\n ora $0700\n sta $0700\n${then}\n .fill 200, i ^ ${n * 37}\n`;
    const vfs = { 'spindle.asm': inc, 'main.asm': src(1, ' SpindleLoadGo(AT_OVER)'), 'over.asm': src(2, ' SpindleNextSide(AT_THERE)'), 'there.asm': src(4, 'done: jmp done') };
    const [c, over, there] = ['main.asm', 'over.asm', 'there.asm'].map(f => checkAsm(vfs, f, 'kickass'));
    expect([c.problems, over.problems, there.problems]).toEqual([[], [], []]);
    const of = (x: typeof c) => ({ bytes: x.asm.prg!, prg: true, entry: x.entry });
    const [one, two] = [0, 1].map(k => { const d = spindlePlan(p, k, f => of(!f ? c : f === 'over.asm' ? over : there)).disk!; return spindleDisk(d.options, d.loads, d.labels).image!; });
    const m = spindleC64(c, one, { roms: roms! }), done = there.names.get('done')!, arrived = () => m.cpu.pc === done && m.m.ram[done] === 0x4c && (m.m.ram[0x0700] & 4) === 4;
    m.m.ram[0x0700] = 0;
    m.runFor(12_000_000, arrived);
    expect(m.m.ram[0x0700]).toBe(3);
    m.changeDisk(two);
    expect(m.runUntil(arrived, 40_000_000)).toBe('stopped');
    expect(m.m.ram[0x0700]).toBe(7);
  });

  it('the program\'s second SID is in the C64 that the boot program starts', () => {
    const c = checkAsm({ 'main.asm': '* = $0810\nstart:  jmp start\n' }, 'main.asm', 'kickass'), disk = spindleDisk(O, [[{ at: 0x0810, data: c.asm.prg!.subarray(2) }]]).image!;
    expect(spindleC64({ ...c, asm: { ...c.asm, sids: [0xd420] } }, disk, { roms: roms! }).musicSids).toEqual([0xd420]);
    expect(spindleC64(c, disk, { roms: roms! }).musicSids).toEqual([]);
  });

  it.each(['kickass', '64tass'] as const)('the example (%s): it loads its second part on space, and goes back', lang => {
    const d = spindleDemo('My demo', 'spindle.asm', lang);
    const vfs = { ...Object.fromEntries(d.files.map(f => [f.path, f.text])), 'spindle.asm': spindleInclude(d.spindle, [[{ name: 'Program', label: 0, at: null }, { name: 'Part 2', label: 1, at: 0x3000 }]], lang) };
    const [c, part] = d.files.map(f => checkAsm(vfs, f.path, lang));
    expect([c.problems, part.problems]).toEqual([[], []]);
    const plan = spindlePlan(d.spindle, 0, p => (p ? { bytes: part.asm.prg!, prg: true } : { bytes: c.asm.prg!, prg: true, entry: c.entry }));
    expect(plan.notes).toEqual([]);
    expect(spindleNames([plan.loads.map((l, i) => ({ name: l.name, label: l.label, at: i ? l.files[0].at : null }))])[0].map(n => n.at)).toEqual([null, 'AT_PART_2']);
    const m = spindleC64(c, spindleDisk(plan.disk!.options, plan.disk!.loads, plan.disk!.labels).image!, { roms: roms! });
    const line = () => String.fromCharCode(...m.m.ram.subarray(0x0594, 0x05b3)).replace(/[\x01-\x1a]/g, k => String.fromCharCode(k.charCodeAt(0) + 0x60)).trim();
    const until = (t: string) => { for (let i = 0; i < 40 && line() !== t; i++) m.runFor(500_000, () => false); expect(line()).toBe(t); };
    // (the space bar: column 7, row 4)
    const space = () => { m.setKeys([[7, 4]]); m.runFor(200_000, () => false); m.setKeys([]); };
    until('part one: space loads part two');
    const bar = m.m.ram[0x10]; m.runFor(200_000, () => false);
    expect(m.m.ram[0x10]).not.toBe(bar);
    space(); until('part two: space goes back');
    space(); until('part one: space loads part two');
  });
});
