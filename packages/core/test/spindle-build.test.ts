/* Spindle in an Assembler project (spec 10.7): what the loads come to, the disk (read back load by load), the files that
 * go with it. */
import { describe, expect, it } from 'vitest';
import {
  asmLineAt, checkAsm, createProject, deserializeProject, DiskEdit, newSpindle, newSpindleSide, parseD64, readSpindleDisk, readSpinScript, serializeProject, spindleAddDos, spindleArt, spindleCheck, spindleDisk, spindleFront, spindleIsHere, spindleMemory, spindlePaths,
  spindlePicture, spindlePlan, spindleRenamed, spindleSourceNotes, spinLoadScript, tidySpindle, type SpindleBytes, type SpindleProject,
} from '../src';

const seq = (n: number, k = 1) => Uint8Array.from({ length: n }, (_, i) => (i * k + (i >> 5)) & 0xff);
const prg = (at: number, d: Uint8Array) => Uint8Array.from([at & 0xff, at >> 8, ...d]);
const FILES: Record<string, SpindleBytes> = {
  '': { bytes: prg(0x0810, seq(300)), prg: true, entry: 0x0810 },
  'pic.kla': { bytes: prg(0x6000, seq(10001, 3)) },
  'data/tab.bin': { bytes: seq(256, 7) },
  'part.asm': { bytes: prg(0x3000, seq(700, 5)), prg: true },
};
const read = (p: string): SpindleBytes => FILES[p] ?? { problem: 'it is not in the project' };
const project = (o: Partial<SpindleProject> = {}): SpindleProject => {
  const p = newSpindle('My demo', 'spindle.asm');
  p.sides[0].loads.push({ name: 'Picture', files: spindlePicture('pic.kla', 10003)! }, { name: 'Part 2', files: [{ path: 'part.asm' }, { path: 'data/tab.bin', at: 0xd000 }] });
  return { ...p, ...o };
};
const errors = (p: SpindleProject, side = 0) => spindlePlan(p, side, read).notes.filter(n => n.level === 'err').map(n => n.text);

describe('Spindle\'s loads', () => {
  it('each file goes where it says, or where it is told to, and the disk has them', () => {
    const p = project(), plan = spindlePlan(p, 0, read);
    expect(plan.ok).toBe(true);
    expect([plan.entry, plan.entryFrom]).toEqual([0x0810, 'program']);
    expect(plan.loads.map(l => [l.name, l.label, l.files.map(f => [f.at, f.end])])).toEqual([
      ['Program', 0, [[0x0810, 0x093c]]], ['Picture', 1, [[0x6000, 0x7f40], [0x4000, 0x47d1]]], ['Part 2', 2, [[0x3000, 0x32bc], [0xd000, 0xd100]]],
    ]);
    const d = spindleDisk(plan.disk!.options, plan.disk!.loads, plan.disk!.labels), back = readSpindleDisk(d.image!)!;
    expect(back.start).toBe(0x0810);
    expect(back.jobs.map(j => j.labels)).toEqual([[0], [1], [2]]);
    plan.disk!.loads.forEach((l, i) => {
      const chunks = back.jobs[i].chunks;
      for (const b of l) { const c = chunks.find(x => x.start <= b.at && x.end >= b.at + b.data.length)!; expect([...c.bytes.subarray(b.at - c.start, b.at - c.start + b.data.length)]).toEqual([...b.data]); }
    });
    const file = parseD64(d.image!).files[0];
    expect([file.name, parseD64(d.image!).name.trim()]).toEqual(['MY DEMO', 'MY DEMO']);
    // the map has each load's blocks, and all of them are somewhere
    const uses = d.map.flat();
    d.loads.forEach((l, i) => expect(uses.filter(u => u.use === 'load' && u.load === i)).toHaveLength(l.blocks));
    expect(d.free).toBe(uses.filter((u, i) => (u.use === 'free' || u.use === 'copy') && !(i >= 357 && i < 376)).length);
  });

  it('a .sid is loaded without its header, and a program where it is told to', () => {
    const sid = new Uint8Array(0x7c + 2 + 50); sid.set([0x50, 0x53, 0x49, 0x44, 0, 2, 0, 0x7c]); sid.set([0x00, 0x10], 0x7c); sid.fill(0xea, 0x7e);
    const got = (path: string): SpindleBytes => (path === 'a.sid' ? { bytes: sid } : read(path));
    const p = project(); p.sides[0].loads[1].files = [{ path: 'a.sid' }, { path: 'part.asm', at: 0x5000 }];
    expect(spindlePlan(p, 0, got).loads[1].files.map(f => [f.at, f.end, f.skip])).toEqual([[0x1000, 0x1032, 0x7e], [0x5000, 0x52bc, 2]]);
  });

  it('a program with a BASIC line starts where its SYS says', () => {
    const line = [0x0c, 0x08, 0x0a, 0x00, 0x9e, 0x20, 0x32, 0x30, 0x36, 0x34, 0, 0, 0, 0, 0, 0xea, 0x60];
    const plan = spindlePlan(project(), 0, x => (x === '' ? { bytes: prg(0x0801, Uint8Array.from(line)), prg: true } : read(x)));
    expect([plan.entry, plan.entryFrom]).toEqual([2064, 'basic']);
  });

  it('says what cannot be', () => {
    const with2 = (files: SpindleProject['sides'][0]['loads'][0]['files']) => { const p = project(); p.sides[0].loads[1].files = files; return errors(p).join(' '); };
    expect(with2([{ path: 'data/tab.bin' }])).toContain('no load address');
    expect(with2([{ path: 'gone.bin' }])).toContain('not in the project');
    expect(with2([{ path: 'data/tab.bin', at: 0x0280 }])).toContain('goes over the loader ($0200-$02ff)');
    expect(with2([{ path: 'data/tab.bin', at: 0x0300 }])).toContain('buffer');
    expect(with2([{ path: 'data/tab.bin', at: 0x0100 }])).toContain('stack');
    expect(with2([{ path: 'data/tab.bin', at: 0xff80 }])).toContain('past the end of memory');
    expect(with2([{ path: 'data/tab.bin', at: 0x4000 }, { path: 'part.asm', at: 0x40ff }])).toContain('another file of the same load, at $40ff');
    expect(with2([])).toContain('no files');
    expect(errors(project({ resident: 8 })).join()).toContain('boot program');
    expect(errors(project({ resident: 3 })).join()).toContain('same page');
    const p = project(); p.sides[0].entry = 0x2000; p.sides[0].loads[2].label = 1; p.sides[0].loads[1].label = 1;
    expect(errors(p).join()).toMatch(/number 1.*starts at \$2000/s);
    const over = spindlePlan((() => { const q = project(); q.sides[0].loads[1].files = [{ path: 'part.asm', at: 0x0900 }]; return q; })(), 0, read);
    expect(over.ok).toBe(true);
    expect(over.notes.find(n => n.level === 'warn')!.text).toContain('writes over the program at $0900-$093b');
  });

  it('knows how much too much there is', () => {
    const noise = Uint8Array.from({ length: 50000 }, (_, i) => (Math.imul(i ^ (i >>> 7), 2654435761) >>> 13) & 0xff);
    const p = project();
    for (let i = 0; i < 5; i++) p.sides[0].loads.push({ name: `N${i}`, files: [{ path: 'n', at: 0x1000 }] });
    const plan = spindlePlan(p, 0, x => (x === 'n' ? { bytes: Uint8Array.from(noise, v => v ^ 0x5a) } : read(x)));
    const d = spindleDisk(plan.disk!.options, plan.disk!.loads, plan.disk!.labels);
    expect(d.image).toBeNull();
    expect(d.over).toBeGreaterThan(200);
    expect(d.map).toHaveLength(35);
  });

  it('the pages in memory after each load', () => {
    const m = spindleMemory(spindlePlan(project(), 0, read));
    expect([m[0][0x08], m[0][0x40], m[1][0x40], m[2][0x40], m[2][0xd0], m[2][0x08], m[2][0x20]]).toEqual([0, -1, 1, 1, 2, 0, -1]);
  });
});

describe('Spindle in the project file', () => {
  it('is kept, with what makes no sense left out', () => {
    const p = createProject({ name: 'x', files: [], asm: { lang: 'kickass', spindle: project() } });
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(p)))).asm!.spindle).toEqual(project());
    expect(createProject({ files: [], asm: { lang: 'kickass' } }).asm).toEqual({ lang: 'kickass', main: null });
    for (const v of [null, 3, 'x', [], {}, { file: 'a' }, { file: 'a', sides: [] }, { file: 'a', sides: [7] }]) expect(tidySpindle(v)).toBeUndefined();
    expect(tidySpindle({ file: 'a', resident: 900, tracks: 7, errors: 'no', sides: [{ title: 4, loads: [{ name: 'a', label: 99, files: [{ path: 'x', at: -1, skip: 2 }, {}, null] }, 0] }] }))
      .toEqual({ file: 'a', resident: 2, buffer: 3, zp: 0xf4, tracks: 35, squeeze: false, errors: 0, sides: [{ title: '', id: '', loads: [{ name: 'a', files: [{ path: 'x', skip: 2 }] }] }] });
  });

  it('follows files that are renamed', () => {
    const p = project();
    expect(spindlePaths(p)).toEqual(['pic.kla', 'part.asm', 'data/tab.bin']);
    expect(spindlePaths(spindleRenamed(p, 'data', 'bin'))).toEqual(['pic.kla', 'part.asm', 'bin/tab.bin']);
    expect(spindleRenamed(p, 'dat', 'bin')).toBe(p);
  });
});

describe('what is easily got wrong', () => {
  const plan1 = (files: Record<string, SpindleBytes>, loads: SpindleProject['sides'][0]['loads'], o: Partial<SpindleProject> = {}) => { const p = { ...newSpindle('x', 's.asm'), ...o }; p.sides[0].loads = loads; return spindlePlan(p, 0, x => files[x] ?? { problem: 'none' }); };
  const main = { '': { bytes: prg(0x1000, seq(40)), prg: true, entry: 0x1003 } };

  it('the program starts at its label, also when its own address is typed', () => {
    for (const at of [undefined, 0x1000]) expect(plan1(main, [{ name: 'P', files: [{ path: '', ...(at ? { at } : {}) }] }]).entry).toBe(0x1003);
    expect(plan1(main, [{ name: 'P', files: [{ path: '', at: 0x2000 }] }]).entryFrom).toBe('first');
  });

  it('bytes left out of a file do not move it, but a line of spin\'s with no address has it after them', () => {
    const f = { 'a.prg': { bytes: prg(0x4000, seq(200)) }, 'b.bin': { bytes: seq(200) } }, first = (x: object) => plan1(f, [{ name: 'a', files: [{ path: 'a.prg', ...x }] }]).loads[0].files[0];
    expect([first({}).at, first({ skip: 2 }).at, first({ skip: 2 }).size, first({ skip: 102 }).at, first({ skip: 102 }).size]).toEqual([0x4000, 0x4000, 200, 0x4000, 100]);
    expect(plan1(f, [{ name: 'b', files: [{ path: 'b.bin', skip: 100 }] }]).notes[0].text).toContain('say where it goes');
    const line = readSpinScript('b.bin 0 4', x => x).loads;
    expect(line[0].files).toEqual([{ path: 'b.bin', skip: 4, inside: true }]);
    expect(plan1(f, line).loads[0].files[0]).toMatchObject({ at: 0x0504, size: 194 });
    expect(tidySpindle({ file: 'a', sides: [{ loads: line }] })!.sides[0].loads).toEqual(line);
    // told to go elsewhere: its two address bytes are still not data
    expect(plan1(f, [{ name: 'b', files: [{ path: 'b.bin', skip: 4, inside: true, at: 0x5000 }] }]).loads[0].files[0]).toMatchObject({ at: 0x5000, size: 194 });
  });

  it('the zero page can be loaded to, not the loader\'s bytes there, nor the stack', () => {
    const at = (a: number, n: number) => plan1({ ...main, z: { bytes: seq(n) } }, [{ name: 'P', files: [{ path: '' }] }, { name: 'z', files: [{ path: 'z', at: a }] }]).notes.filter(n => n.level === 'err').map(n => n.text);
    expect([at(0x20, 0x90), at(0x02, 0xf2)]).toEqual([[], []]);
    expect([at(0xf0, 8)[0], at(0, 4)[0], at(0x120, 4)[0]].map(t => /(\$f4-\$00f8|loader's bytes|\$00 and \$01|stack)/.exec(t)?.[1])).toEqual(['loader\'s bytes', '$00 and $01', 'stack']);
  });

  it('another file before the program is said, and a line that is not there', () => {
    const p = plan1({ ...main, m: { bytes: seq(9) } }, [{ name: 'm', files: [{ path: 'm', at: 0x2000 }] }, { name: 'P', files: [{ path: '' }] }]);
    expect(p.notes.find(n => n.level === 'warn')?.text).toContain('put the program first');
    const q = newSpindle('x', 's.asm'); q.sides[0].start = 2;
    expect(spindlePlan(q, 0, x => (main as Record<string, SpindleBytes>)[x]).notes.map(n => n.text).join()).toContain('Line 3 of the directory');
  });

  it('a script for spin: the directory as typed, a title with quotation marks; one read: names and numbers', () => {
    const p = project(); Object.assign(p.sides[0], { title: 'THE "X"', art: 'LINE ONE\nLINE TWO\n', start: 1 });
    const s = spinLoadScript(p, 0, spindlePlan(p, 0, read), x => x || 'main.prg', 's.txt', 'd.d64', null, 'dirart.txt');
    expect(s.command).toContain('-t "THE \\"X\\"" ');
    expect(s.command).toContain('-a dirart.txt -d 01');
    expect(s.art).toBe('LINE ONE\nLINE TWO\n');
    const back = readSpinScript('# about\n# after the call returns.\n\npic1.kla\n\n00:\n01:\n# 2: The end\nb.prg\n\n02:\n', x => x);
    expect(back.loads.map(l => [l.name, l.label])).toEqual([['Program', undefined], ['The end', 1]]);
    expect(back.problems.map(x => x.line)).toEqual([6, 11]);
    // a backslash (a pound sign on the C64) at the end or before a quotation mark; a long name Mimir wrote
    const said = (title: string) => { const q = project(); q.sides[0].title = title; return spinLoadScript(q, 0, spindlePlan(q, 0, read), x => x || 'main.prg', 's.txt', 'd.d64', null, 'dirart.txt').command; };
    expect(said('FOO\\')).toContain('-t "FOO\\\\" -i');
    expect(said('A\\"B C')).toContain('-t "A\\\\\\"B C" -i');
    const long = 'The second part of the demo, with the big picture';
    expect(readSpinScript(`# 1: ${long}\na.prg\n\n# ${long}\nb.prg\n`, x => x).loads.map(l => l.name)).toEqual([long, 'b']);
  });
});

describe('beside the loads', () => {
  it('a script for spin, and one read', () => {
    const p = project(), plan = spindlePlan(p, 0, read);
    const s = spinLoadScript(p, 0, plan, x => (x === '' ? 'out/main.prg' : x === 'part.asm' ? 'out/part.prg' : x), 'script.txt', 'demo.d64', null, 'dirart.txt');
    expect(s.script).toContain('# 2: Picture\n01:\npic.kla                      6000 0002 1f40\npic.kla                      4000 1f42\n');
    expect(s.command).toContain('spin -o demo.d64 -t "MY DEMO" -i "S1" -e 0810 -r 02 -b 03 -z f4 -a dirart.txt');
    expect(s.art).toBe('MY DEMO\n');
    const back = readSpinScript(s.script, x => x);
    expect(back.problems).toEqual([]);
    expect(back.loads.map(l => [l.name, l.label, l.files.length])).toEqual([['Program', 0, 1], ['Picture', 1, 2], ['Part 2', 2, 2]]);
    expect(readSpinScript('demo.prg\nx.sid 1000 7e\n\n1f:\n"a b.bin" $4000 0 +32\nc.bin 4000 zz', x => `d/${x}`)).toEqual({
      loads: [{ name: 'Program', files: [{ path: 'd/demo.prg' }, { path: 'd/x.sid', at: 0x1000, skip: 0x7e }] }, { name: 'a b', label: 0x1f, files: [{ path: 'd/a b.bin', at: 0x4000, skip: 0, take: 32 }] }],
      problems: [{ line: 6, text: '"4000 zz" is not an address, an offset and a length' }],
    });
  });

  it('the directory from a text, a disk and a screen', () => {
    const names = (r: ReturnType<typeof spindleArt>) => ('lines' in r ? r.lines.map(l => String.fromCharCode(...l).replace(/\xa0+$/, '')) : r.problem);
    expect(names(spindleArt(new TextEncoder().encode('ONE\r\n\r\nTWO\n')))).toEqual(['ONE', '', 'TWO']);
    const plan = spindlePlan(project(), 0, read), d = spindleDisk({ ...plan.disk!.options, dir: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map(c => Uint8Array.from({ length: 16 }, () => c.charCodeAt(0))) }, plan.disk!.loads);
    expect(names(spindleArt(d.image!))).toEqual([...'ABCDEFGHI'].map(c => c.repeat(16)));
    const screen = new Uint8Array(1002).fill(0x20); screen.set([0, 4, 8, 9]);
    expect(names(spindleArt(screen))).toEqual([`HI${' '.repeat(14)}`]);
    expect(names(spindleArt(Uint8Array.of(0, 4, 1)))).toContain('saved screen');
    expect(names(spindleArt(new TextEncoder().encode('X\n'.repeat(49))))).toContain('49 lines');
  });

  it('the sources\' lines that do not go with it', () => {
    expect(spindleSourceNotes([{ path: 'a.asm', text: '  sta $dd00 // bank\n  lda $dd00\n// sta $dd00\n  jsr $ffd2\n  stx $0314' }], 'kickass').map(n => n.line)).toEqual([1, 4, 5]);
    const lines = (text: string, lang: 'kickass' | '64tass' = 'kickass') => spindleSourceNotes([{ path: 'a.asm', text }], lang).map(n => n.line);
    expect(lines(' lda #0; sta $DD00\n JSR $FFD2\n jmp $ea31\n sta CIA2_PRA\n jsr CHROUT')).toEqual([1, 2, 3, 4, 5]);
    expect(lines(' lda #0 ; sta $dd00\n jsr $ffd2 ; CHROUT', '64tass')).toEqual([2]);
    expect(lines('/* sta $dd00\n sta $dd00 */\nPLOT: rts\n jsr PLOT\n jsr plot_it\n jsr load')).toEqual([]);
    expect(lines('//****\n sta $dd00\n// x /* y\n jsr $ffd2\n/* c */ sta $dd00')).toEqual([2, 4, 5]);
    expect(lines('PLOT rts\n jsr PLOT\nCHROUT = $ffd2\n jsr CHROUT', '64tass')).toEqual([4]);
  });

  it('two sides know each other by a knock code', () => {
    const p = project(); p.sides.push(newSpindleSide('Side two', 2, [{ name: 'Program', files: [{ path: 'part.asm' }] }], 0x123456));
    const disks = [0, 1].map(n => { const d = spindlePlan(p, n, read).disk!; return readSpindleDisk(spindleDisk(d.options, d.loads, d.labels).image!)!; });
    expect(disks.map(d => [d.knock, d.next])).toEqual([[0x54464c, 0x123456], [0x123456, null]]);
    delete p.sides[1].knock;
    expect(errors(p, 1).join()).toContain('knock code');
  });

  it('files for DOS beside Spindle\'s, on the map too', () => {
    const plan = spindlePlan(project(), 0, read), d = spindleDisk(plan.disk!.options, plan.disk!.loads, plan.disk!.labels);
    const with2 = spindleAddDos(d, [{ path: 'docs/note.txt', bytes: seq(600) }, { path: 'part.prg', bytes: prg(0x3000, seq(700)) }]);
    expect(with2.dosProblem).toBeUndefined();
    const e = new DiskEdit(with2.image!);
    expect(e.files.map(f => [f.name, f.type])).toEqual([['MY DEMO', 'PRG'], ['NOTE', 'SEQ'], ['PART', 'PRG']]);
    expect([...e.read('NOTE')]).toEqual([...seq(600)]);
    expect(with2.map.flat().filter(s => s.use === 'dos')).toHaveLength(6);
    expect([with2.free, with2.dosFree]).toEqual([d.free - 6, d.dosFree - 6]);
    expect(readSpindleDisk(with2.image!)!.jobs).toEqual(readSpindleDisk(d.image!)!.jobs);
    expect(spindleAddDos(d, Array.from({ length: 4 }, (_, i) => ({ path: `${i}.bin`, bytes: seq(60000) })))).toHaveProperty('dosProblem');
    // names the disk has already, and one file too large, which does not keep the others off
    const more = spindleAddDos(d, [{ path: 'my demo.txt', bytes: seq(10) }, { path: 'tune.sid', bytes: seq(20) }, { path: 'big.bin', bytes: seq(200000) }, { path: 'tune.txt', bytes: seq(30) }, { path: 'x/tune.txt', bytes: seq(40) }]);
    expect(new DiskEdit(more.image!).files.map(f => f.name)).toEqual(['MY DEMO', 'MY DEMO.TXT', 'TUNE', 'TUNE.TXT', 'TUNE 2']);
    expect(more.dosProblem).toMatch(/^big\.bin: /);
    // a directory with the name in small letters, and a very long extension
    const p = project(); p.sides[0].art = 'demo';
    const small = spindlePlan(p, 0, read), had = spindleAddDos(spindleDisk(small.disk!.options, small.disk!.loads, small.disk!.labels), [{ path: 'demo.txt', bytes: seq(10) }, { path: 'demo.averyveryverylongextension', bytes: seq(10) }]);
    expect(had.dosProblem).toBeUndefined();
    expect(new DiskEdit(had.image!).files).toHaveLength(3);
  });

  it('a program and its parts as one for the debugger', () => {
    const a = checkAsm({ 'a.asm': '* = $1000\nstart: lda #1\n sta $d020\n' }, 'a.asm', 'kickass'), b = checkAsm({ 'b.asm': '.macro M() {\n nop\n}\n* = $1002\nhid: nop\n nop\n nop\n nop\npart: M()\n' }, 'b.asm', 'kickass');
    const c = spindleCheck(a, [b]);
    expect([0x1000, 0x1002, 0x1005, 0x1006].map(x => asmLineAt(c, x))).toEqual([{ file: 'a.asm', line: 2 }, { file: 'a.asm', line: 3 }, { file: 'b.asm', line: 8 }, { file: 'b.asm', line: 9 }]);
    expect([c.names.get('part'), c.entry, c.check.labels.get(0x1006), c.check.labels.get(0x1002)]).toEqual([0x1006, 0x1000, 'part', undefined]);
    expect(a.asm.written[0x1006]).toBe(0);
    expect(spindleCheck(a, [])).toBe(a);
    // the part in front has what they share; which is in front is told from the memory, a changed byte or not
    const f = spindleCheck(a, [b], b);
    expect([0x1000, 0x1002, 0x1005].map(x => asmLineAt(f, x)?.file)).toEqual(['a.asm', 'b.asm', 'b.asm']);
    expect([f.check.labels.get(0x1002), f.entry, spindleCheck(a, [b], a).asm.mem[0x1002]]).toEqual(['hid', 0x1000, 0x8d]);
    const ram = b.asm.mem.slice(); ram[0x1003] = 0x60;
    expect([spindleFront([a, b], x => ram[x], 0x1003), spindleIsHere(b, x => ram[x], 0x1003), spindleIsHere(a, x => ram[x], 0x1003), spindleFront([a, b], () => 0x55, 0x1003)]).toEqual([b, true, false, null]);
  });
});
