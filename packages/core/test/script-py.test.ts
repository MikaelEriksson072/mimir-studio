/* User scripts in Python (spec 10.3): what a JavaScript script is given, in Python: one memory with the program and the
 * scratchpads read and written as Python's bytes, the program's names, its own 6510 code called with values by name,
 * the disk, what a run prints and marks up, the errors it raises, its settings and the scripts it calls. */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { checkScript, endedWell, fileRunPlan, fileRunResults, newScript, parseD64, PYTHON_VERSION, readD64File, readScriptFile, runPy, runScript, scriptEndText, scriptFileName, scriptFileText, scriptParams, setPython, setScriptParams, type ScriptEnv, type UserScript } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';

const KEY = 0x5a;
const PLAIN = [...'HELLO, SCRIPTS!!'].map(c => c.charCodeAt(0));
/** a program with a block encrypted with EOR #$5a, its own loop that decrypts it in place, and a routine that adds */
const program = fromSource('crypt.prg', [
  '.pc = $0810',
  'decrypt: ldx #0',
  'loop:   lda data,x', `        eor #$${KEY.toString(16)}`, '        sta data,x', '        inx', '        cpx #16', '        bne loop', '        rts',
  'add:    stx $fb', '        clc', '        adc $fb', '        rts',
  'forever: jmp forever',
  'jam:    .byte $02',
  '.pc = $0840',
  `data:   .byte ${PLAIN.map(b => b ^ KEY).join(', ')}`,
].join('\n'));
const at = (b: number[]) => { for (let a = 0; a < program.bytes.length; a++) if (b.every((v, k) => program.bytes[a + k] === v)) return program.load + a; throw new Error('not there'); };
const env: ScriptEnv = { files: [program], names: new Map([['decrypt', 0x0810], ['add', at([0x86, 0xfb, 0x18])], ['forever', at([0x4c])], ['jam', at([0x02])], ['data', 0x0840]]) };
const py = (lines: string[], pads: UserScript['pads'] = []): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'py', source: lines.join('\n'), pads });

beforeAll(async () => { await loadPython(); });

describe('a script in Python', () => {
  it(`runs in Python ${PYTHON_VERSION}`, () => {
    const run = runPy(env, py(['import sys', 'print(sys.version_info.major, sys.version_info.minor)']));
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual([PYTHON_VERSION.replace('.', ' ')]);
    expect(run).toMatchObject({ js: true, py: true, end: 'rts' });
  });

  it('changes the program\'s bytes in mem by its names: they are the run\'s changes', () => {
    const s = py(['d = addr("data")', 'for i in range(16):', `    mem[d + i] ^= ${KEY}`]);
    const c = checkScript(env, s);
    expect(c).toMatchObject({ ok: true, problems: [], entry: null, bytes: 0 });
    const run = runScript(env, s, c);
    expect(run.error).toBeUndefined();
    expect(run.end).toBe('rts');
    expect(endedWell(run.end)).toBe(true);
    expect(run.changes).toHaveLength(1);
    expect(run.changes[0]).toMatchObject({ start: 0x0840, end: 0x0850 });
    expect([...run.changes[0].bytes]).toEqual(PLAIN);
    expect(run.wrote).toEqual([{ start: 0x0840, end: 0x0850 }]);
    expect(scriptEndText(run)).toBe('Ran to its end.');
    // the program in the env is as it was
    expect(program.bytes[0x30]).toBe(PLAIN[0] ^ KEY);
  });

  it('reads and writes memory as Python\'s bytes: a slice is a copy, a slice written goes into memory', () => {
    const run = runPy(env, py([
      'd = addr("data")',
      'crypted = mem[d:d + 16]',
      'print(type(crypted).__name__, len(crypted), len(mem), mem[-1])',
      `mem[d:d + 16] = bytes(b ^ ${KEY} for b in crypted)`,
      'print(mem[d:d + 5].decode("ascii"), mem[d:d + 16] == b"HELLO, SCRIPTS!!", crypted == mem[d:d + 16])',
      // a value is taken & 0xff, as a store on the C64
      'mem[0xc000] = 0x1ff; mem[0xc001] = -1',
      'print(mem[0xc000], mem[0xc001], mem.find(b"SCRIPTS"), mem.index(0x48) == d, 0x48 in mem.subarray(d, d + 16))',
      // the standard library works on it
      'import struct, zlib',
      'set_word(0xc010, 0x1234); setWord(0xc012, 0xbeef)',
      'print(struct.unpack_from("<HH", mem, 0xc010), word(0xc010) == 0x1234, zlib.crc32(mem[d:d + 16]) == zlib.crc32(b"HELLO, SCRIPTS!!"))',
      // a view writes what it is a view of
      'p = pad("out"); p[0:4] = [1, 2, 3, 0x104]; p[4] = 5',
      'print(mem[addr("out"):addr("out") + 5].hex(), p.subarray(0, 3), sum(p), list(p[0:3]))',
      'try:',
      '    mem[0:2] = b"abc"',
      'except ValueError as e:',
      '    print(e)',
      'try:',
      '    mem[0x10000]',
      'except IndexError as e:',
      '    print(e)',
    ], [{ name: 'out', start: 0xc100, size: 16 }]));
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual([
      'bytes 16 65536 0',
      'HELLO True False',
      `255 255 ${0x0840 + 7} True True`,
      '(4660, 48879) True True',
      '0102030405 01 02 03 15 [1, 2, 3]',
      '3 bytes do not go into the 2 of the slice: memory does not change its size',
      'index 65536 is outside the bytes (there are 65536)',
    ]);
    expect([...run.changes[0].bytes]).toEqual(PLAIN);
    expect([...run.pads[0].bytes.subarray(0, 5)]).toEqual([1, 2, 3, 4, 5]);
  });

  it('calls the program\'s own 6510 code with registers by name and gets them back', () => {
    const run = runPy(env, py(['cpu.call("decrypt")', 'r = cpu.call("add", a=40, x=2)', 'r2 = cpu.call("add", {"a": 1, "x": 1})', 'print("sum", r.a, r.c, r["a"], r2.a, mimir.hex(addr("data")), mimir.hex(255, 2), hex(255))',
      'pad("out").set(mem.subarray(addr("data"), addr("data") + 16))'], [{ name: 'out', start: 0xc000, size: 16 }]));
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['sum 42 False 42 2 $0840 $ff 0xff']);
    expect([...run.pads[0].bytes]).toEqual(PLAIN);
    expect(run.pads[0].wrote).toEqual([0, 16]);
    expect([...run.changes[0].bytes]).toEqual(PLAIN);
    expect(run.instructions).toBeGreaterThan(16 * 6);
    expect(run.changes).toHaveLength(1);
    expect(scriptEndText(run)).toMatch(/^Ran to its end, with [\d,]+ instructions, [\d,]+ cycles of the program's code\.$/);
  });

  it('ends with the error it raises and its line, keeping what it did until then', () => {
    const run = runPy(env, py(['mem[addr("data")] = 1', 'x = addr("nowhere")', 'mem[addr("data") + 1] = 2']));
    expect(run.end).toBe('error');
    expect(endedWell(run.end)).toBe(false);
    expect(run.error).toEqual({ msg: 'NameError: "nowhere" is not a name of the program or a scratchpad', line: 2 });
    expect(scriptEndText(run)).toBe('Stopped with an error on line 2: NameError: "nowhere" is not a name of the program or a scratchpad');
    expect([run.mem[0x0840], run.mem[0x0841]]).toEqual([1, PLAIN[1] ^ KEY]);
    // a syntax error is said by the run, with its line
    expect(runPy(env, py(['x = 1', 'for i in range(3)', '    pass'])).error).toEqual({ msg: 'SyntaxError: expected \':\'', line: 2 });
    // an error in a function of the script's: the line it was raised on
    expect(runPy(env, py(['def half(v):', '    return v // 0', '', 'half(4)'])).error).toEqual({ msg: 'ZeroDivisionError: division by zero', line: 2 });
    // code that never returns, and code that jams
    expect(runPy(env, py(['cpu.limit = 1000', 'cpu.call("forever")'])).error?.msg).toMatch(/^RuntimeError: the code called at \$[0-9a-f]{4} did not return after 1,000 instructions \(it was at \$[0-9a-f]{4}\)/);
    expect(runPy(env, py(['cpu.call("jam")'])).error?.msg).toMatch(/jammed at \$[0-9a-f]{4} \(a JAM opcode\)/);
    expect(runPy(env, py(['pad("none")'])).error?.msg).toBe('NameError: "none" is not a scratchpad of the script (it has none)');
    // Mimir's errors are Python's: caught as such, and the run goes on
    const caught = runPy(env, py(['try:', '    addr("nowhere")', 'except NameError as e:', '    print("no name:", e)', 'try:', '    cpu.nope', 'except AttributeError as e:', '    print(e)', 'print("went on")']));
    expect(caught.error).toBeUndefined();
    expect(caught.prints).toEqual(['no name: "nowhere" is not a name of the program or a scratchpad', 'it has no "nope" (it has limit, call)', 'went on']);
  });

  it('ends at a return at its top, and at exit()', () => {
    expect(runPy(env, py(['print("a")', 'if mem[addr("data")] != 0:', '    return', 'print("not here")'])).prints).toEqual(['a']);
    const run = runPy(env, py(['import sys', 'print("b")', 'sys.exit()', 'print("not here")']));
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['b']);
    expect(runPy(env, py(['raise SystemExit(3)'])).error?.msg).toBe('RuntimeError: the script ended with exit(3)');
    // a module's names are global, as in any Python module
    expect(runPy(env, py(['count = 0', 'def bump():', '    global count', '    count += 1', 'bump(); bump()', 'print(count)'])).prints).toEqual(['2']);
  });

  it('has nothing of the worker to reach out with, and Python\'s own library', () => {
    const run = runPy(env, py(['import js', 'print(hasattr(js, "fetch"), hasattr(js, "process"), hasattr(js, "postMessage"), hasattr(js, "globalThis"))',
      'import itertools, re, json, hashlib, collections', 'print(json.dumps({"a": [1, 2]}), re.sub("l+", "L", "hello"), hashlib.md5(b"mimir").hexdigest() == "29bebd00fe38aa84241b42691e19357a")',
      'import mimir', 'from mimir import mem as m2, addr as a2', 'print(m2 is mem, a2("data") == addr("data"), mimir.word(0x0810) == word(0x0810))']));
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(['False False False False', '{"a": [1, 2]} heLo True', 'True True True']);
  });

  it('has nobody to ask: input() has nothing to read, and what a thing does not have is said with what it has', () => {
    expect(runPy(env, py(['print("before")', 'x = input("key? ")', 'print(x)'])).error).toEqual({ msg: 'EOFError: EOF when reading a line', line: 2 });
    const run = runPy(env, py(['r = cpu.call("add", a=1, x=2)', 'print(hasattr(r, "a"), hasattr(r, "tune"), "a" in r, "tune" in r, sorted(k for k in r)[:2])', 'print(r.tune)']));
    expect(run.prints).toEqual(['True False True False [\'a\', \'brk\']']);
    expect(run.error).toEqual({ msg: 'AttributeError: it has no "tune" (it has a, x, y, p, c, z, n, brk)', line: 3 });
  });

  it('says what to do to the program beyond its bytes, as the directives do', () => {
    const run = runPy(env, py(['mark("data", addr("data") + 16, "text")', 'name("data", "secret")', 'note("decrypt", "decrypts the text")', 'junk(0x0850, 0x0858)']));
    expect(run.actions).toEqual([
      { kind: 'mark', line: 0, start: 0x0840, end: 0x0850, as: 'text' },
      { kind: 'name', line: 0, at: 0x0840, name: 'secret' },
      { kind: 'note', line: 0, at: 0x0810, text: 'decrypts the text' },
      { kind: 'junk', line: 0, start: 0x0850, end: 0x0858 },
    ]);
    expect(runPy(env, py(['mark("data", "data", "text")'])).error?.msg).toMatch(/^ValueError: the end \(\$0840\) is not after the start/);
    expect(runPy(env, py(['mark(0x0840, 0x0850, "poem")'])).error?.msg).toMatch(/^TypeError: mark: "poem" is no type/);
    expect(runPy(env, py(['name(0x0840, "9lives")'])).error?.msg).toMatch(/is no label/);
  });

  it('reads the mounted disk: its directory, a file, a sector, with lists and things of Mimir\'s as Python\'s', () => {
    const disk = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/d64/mimir-demo.d64')));
    const sprite = readD64File(disk, parseD64(disk).files.find(f => f.name === 'SPRITE')!);
    const run = runPy(env, py([
      'print(disk.name, ",".join(f.name + ":" + f.type for f in disk.files))',
      'f = disk.read("SPRITE")',
      'pad("out")[0:16] = f[2:18]',
      'print(len(f), mimir.hex(f[0] | f[1] << 8), len(disk.sector(18, 0)), type(f[0:2]).__name__)',
      'try:',
      '    disk.sector(99, 0)',
      'except RuntimeError as e:',
      '    print(e)',
      // a list of Mimir's: indexed, sliced, looped over, sorted; JavaScript's methods with a lambda; a file by itself
      'files = disk.files',
      'print(len(files), files[0].name, files[-1].name, [x.name for x in files[1:]], sorted(files, key=lambda x: x.name)[0].name)',
      'print(files.find(lambda x: x.type == "SEQ").name, [x.name for x in files.filter(lambda x, i: i < 2)], files.map(lambda x: x.blocks) == [x.blocks for x in files])',
      'print(len(disk.read(files[1])) == len(f), "name" in files[0], files[0]["name"], py(files[0])["type"], py(files)[2]["name"])',
      'print(files[0])',
    ], [{ name: 'out', start: 0xc000, size: 16 }]), { disk });
    expect(run.error).toBeUndefined();
    const first = parseD64(disk).files[0];
    expect(run.prints).toEqual(['MIMIR DEMO RASTER DEMO:PRG,SPRITE:PRG,NOTES:SEQ', `${sprite.length} $c000 256 bytes`, 'track 99 sector 0 is not on the disk',
      '3 RASTER DEMO NOTES [\'SPRITE\', \'NOTES\'] NOTES', 'NOTES [\'RASTER DEMO\', \'SPRITE\'] True', 'True True RASTER DEMO PRG NOTES',
      JSON.stringify({ name: first.name, type: first.type, blocks: first.blocks, track: first.track, sector: first.sector })]);
    expect([...run.pads[0].bytes]).toEqual([...sprite.subarray(2, 18)]);
    // without a disk it is None
    expect(runPy(env, py(['print(disk is None)'])).prints).toEqual(['True']);
  });

  it('saves files from Python\'s bytes and lists, and prints as Python does', () => {
    const run = runPy(env, py(['save("a.prg", mem[0x0840:0x0850], 0x0840)', 'save("b.bin", [1, 2, 3])', 'save("c.bin", bytearray(b"xyz"))', 'save("d.prg", pad("out"), "data")',
      'print("a", 1, sep="-", end="!")', 'print()', 'print(f"{addr(\'data\'):04x}", [1, 2], {"k": 1}, None, True)', 'print(pad("out"))', 'print("one\\ntwo")'], [{ name: 'out', start: 0xc000, size: 4 }]));
    expect(run.error).toBeUndefined();
    expect(run.made?.map(f => [f.name, f.load, [...f.bytes]])).toEqual([['a.prg', 0x0840, PLAIN.map(b => b ^ KEY)], ['b.bin', null, [1, 2, 3]], ['c.bin', null, [120, 121, 122]], ['d.prg', 0x0840, [0, 0, 0, 0]]]);
    expect(run.prints).toEqual(['a-1!', '0840 [1, 2] {\'k\': 1} None True', '00 00 00 00', 'one', 'two']);
  });

  it('writes a thing of Mimir\'s that says what it is as it says it: str, print and an f-string; repr is all of it', () => {
    const run = runPy(env, py(['d = debug.start("decrypt")', 'c = cartridges.create("normal")',
      'print(d)', 'print(str(d) == f"{d}" == d.toString(), repr(d)[0], "pc" in py(d))', 'print(f"made: {c}")', 'print(repr(c)[0])',
      // a thing with nothing to say of itself, a list and bytes are as they were
      'print(cpu.call("add", a=1, x=2))', 'print(str(cartridges.layouts) == repr(cartridges.layouts), str(mem.subarray(0x0840, 0x0842)))']));
    expect(run.error).toBeUndefined();
    expect(run.prints![0]).toMatch(/^at \$0810\b.*: A \$00 X \$00 Y \$00 /);
    expect(run.prints!.slice(1, 4)).toEqual(['True { True', 'made: cartridge: Normal cartridge, 1 chip, 4 KB', '{']);
    expect(run.prints![4]).toMatch(/^\{"a":3,/);
    expect(run.prints![5]).toBe(`True ${PLAIN.slice(0, 2).map(b => (b ^ KEY).toString(16).padStart(2, '0')).join(' ')}`);
  });

  it('runs on a file as an assembler script does: the file in its scratchpad, the result a file', () => {
    const s = { ...py(['p = pad("inp")', 'for i in range(len(p)):', `    p[i] ^= ${KEY}`, 'print(mimir.hex(addr("inp_load")), addr("inp_end") - addr("inp"))'], [{ name: 'inp', start: 0xc000, size: 4, role: 'file' }]), name: 'unxor' };
    const file = { name: 'LEVEL1', load: 0x6000, bytes: Uint8Array.from(PLAIN.map(b => b ^ KEY)) };
    const plan = fileRunPlan(env, s, file);
    if ('error' in plan) throw new Error(plan.error);
    const run = runScript(env, plan.script, plan.check);
    expect(run.prints).toEqual(['$6000 16']);
    expect(fileRunResults(plan, file, run, s.name)).toEqual([{ name: 'LEVEL1_unxor.prg', load: 0x6000, bytes: Uint8Array.from(PLAIN), from: 'file', pad: 'inp' }]);
  });

  it('has its settings in the lines that give a name in capitals one value', () => {
    const source = ['# decrypts', 'SOURCE = "data"      # where the bytes are', 'LENGTH = 16', 'KEY = 0x5a           # the key', 'step = 1', 'TOTAL = LENGTH * 2', '', 'for i in range(LENGTH):', '    mem[addr(SOURCE) + i] ^= KEY'].join('\n');
    expect(scriptParams(source, { code: 'py' })).toEqual([
      { name: 'SOURCE', value: '"data"', line: 2, comment: 'where the bytes are' }, { name: 'LENGTH', value: '16', line: 3, comment: '' }, { name: 'KEY', value: '0x5a', line: 4, comment: 'the key' }]);
    const set = setScriptParams(source, { code: 'py' }, { KEY: '0x77', LENGTH: '4', step: '2' });
    expect(set.skipped).toEqual(['step']);
    expect(set.source.split('\n').slice(1, 4)).toEqual(['SOURCE = "data"      # where the bytes are', 'LENGTH = 4', 'KEY = 0x77           # the key']);
    const run = runPy(env, py(set.source.split('\n')));
    expect(run.error).toBeUndefined();
    expect([...run.changes[0].bytes]).toEqual(PLAIN.slice(0, 4).map(b => b ^ KEY ^ 0x77));
  });

  it('is a file of the library: name.py, with what it is besides its code in a comment at the top', () => {
    const s = { ...py(['print("hi")'], [{ name: 'out', start: 0xc000, size: 16 }]), name: 'say hi', safe: true };
    expect(scriptFileName(s)).toBe('say hi.py');
    const text = scriptFileText(s);
    expect(text.split('\n')[0]).toBe('# mimir-script {"lang":"kickass","pads":[{"name":"out","start":49152,"size":16}],"safe":true}');
    expect(readScriptFile('say hi.py', text)).toEqual({ name: 'say hi', lang: 'kickass', code: 'py', source: 'print("hi")', pads: [{ name: 'out', start: 0xc000, size: 16 }], safe: true });
    // a file without the line is a script too
    expect(readScriptFile('plain.py', 'print(1)\n')).toMatchObject({ name: 'plain', code: 'py', source: 'print(1)\n', pads: [] });
  });

  it('checks its scratchpads, and starts as a script that does nothing', () => {
    const c = checkScript(env, py(['mem[0] = 1'], [{ name: 'a', start: 0xc000, size: 16 }, { name: 'a', start: 0xc100, size: 16 }]));
    expect(c.ok).toBe(false);
    expect(c.problems[0].msg).toBe('There are two scratchpads called "a".');
    const s = newScript([], [], 'id', '64tass', 'py');
    expect(s).toMatchObject({ name: 'script', lang: '64tass', code: 'py', pads: [] });
    expect(s.source.startsWith('# script: Python that runs in Mimir.')).toBe(true);
    expect(runPy(env, s)).toMatchObject({ end: 'rts', changes: [] });
    // a body of several lines keeps its lines
    expect(runPy(env, newScript([], ['x = 1', 'print(x)'], 'id', 'kickass', 'py')).prints).toEqual(['1']);
  });

  it.skipIf(!findC64Roms())('steps back in a whole C64 of its own and asks the app\'s debugger to, by Python\'s names', () => {
    const run = runPy(env, py([
      'd = debug.c64("decrypt", breakpoints=False)', 'd.step(3)', 's = d.back(2)', 'print(s.why, s.steps, mimir.hex(d.pc), d.can_back, d.can_back_out, d.rewind)',
      's = d.back_over()', 'print(s.steps, d.can_back, d.pc == d.entry, d.back_out().steps)',
      'n = debug.c64("decrypt", breakpoints=False, rewind=False)', 'n.step()', 'print(n.rewind, n.can_back)',
      'try:', '    n.back()', 'except RuntimeError as e:', '    print(str(e)[:36])',
      'l = debug.live', 'l.back(2)', 'l.back_over()', 'l.back_out()', 'print(l.can_back, l.can_back_out, list(l.commands))',
    ]), { roms: findC64Roms(), debug: { kind: 'reassembler', breakpoints: [], machine: 'memory', marks: { breakpoints: [], conds: {}, accessStops: [], watches: [] }, stopWritten: false, live: null } });
    expect(run.error).toBeUndefined();
    expect(run.prints).toEqual(["back 2 $0812 True False True", "1 False True 0", "False False", "back: this session keeps no past: de", "False False ['step back 2 instructions', 'step back over', 'step back out']"]);
    expect(run.debug).toEqual({ commands: [{ do: 'back', n: 2 }, { do: 'backOver' }, { do: 'backOut' }] });
  });

  it('says so when Python is not loaded', async () => {
    const loaded = await loadPython();
    setPython(null);
    try {
      const run = runScript(env, py(['print(1)']));
      expect(run.end).toBe('error');
      expect(run.error?.msg).toMatch(/^Python is not loaded here/);
    } finally { setPython(loaded); }
  });
});
