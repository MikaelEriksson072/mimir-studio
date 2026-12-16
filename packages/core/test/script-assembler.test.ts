/* The Assembler for a JavaScript script (spec 10.3, 10.7): an Assembler project's sources read and changed in the
 * script's own copy, the program they make checked, a source of the script's own assembled, and what is asked of the
 * Assembler when the run has ended. */
import { describe, expect, it } from 'vitest';
import { assemblerRequestText, runJs, type ScriptAssemblerData, type ScriptEnv, type UserScript } from '../src';
import { fromSource } from './helpers/programs';

const program = fromSource('p.prg', ['.pc = $0810', 'start: rts'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810]]) };
const js = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'js', source: lines.join('\n'), pads: [] });

const MAIN = ['BasicUpstart2(start)', '// a demo', '* = $0810', 'start:', '    lda #BLUE', '    sta $d020', '    ldx #4', 'loop:', '    dex', '    bne loop', '    jsr flash', '    rts', 'sprite:', '    .byte $01, $02, $03, $04', '.import binary "data/table.bin"', '#import "lib/colours.asm"', ''].join('\n');
const LIB = ['.const BLUE = 6', 'flash:', '    inc $d021', '    rts', ''].join('\n');
const project = (o: Partial<ScriptAssemblerData> = {}): ScriptAssemblerData => ({
  name: 'demo', lang: 'kickass', main: 'main.asm', args: [],
  files: { 'main.asm': MAIN, 'lib/colours.asm': LIB, 'data/table.bin': Uint8Array.of(9, 8, 7), 'readme.txt': 'hello\n' },
  paths: [{ path: 'main.asm', size: MAIN.length }, { path: 'lib/colours.asm', size: LIB.length }, { path: 'data/table.bin', size: 3 }, { path: 'readme.txt', size: 6 }, { path: 'music/tune.sid', size: 4000 }],
  outside: {}, caret: { file: 'main.asm', line: 5 }, selection: { file: 'main.asm', from: 5, to: 6 }, ...o,
});
const run = (lines: string[], data: ScriptAssemblerData | null = project()) => runJs(env, js(lines), { assembler: data });

describe('the Assembler in a JavaScript script', () => {
  it('reads an Assembler project: what it is, its files, the caret and the lines selected', () => {
    const r = run([
      'print(assembler.open, assembler.name, assembler.lang, assembler.main, assembler.args.length, String(assembler));',
      'assembler.files.forEach(f => print(f.path, f.kind, f.size, f.lines, f.main, f.read, f.changed));',
      'print(assembler.sources.join(), assembler.has("MAIN.ASM"), assembler.has("music/tune.sid"), assembler.has("nothing.asm"));',
      'print(assembler.read("lib/colours.asm").split("\\n")[0], assembler.lines("main.asm").length, assembler.lines("main.asm")[3], Array.from(assembler.bytes("data/table.bin")).join(), assembler.bytes("readme.txt").length);',
      'print(JSON.stringify(assembler.caret), JSON.stringify(assembler.selection), JSON.stringify(assembler.selectedText), assembler.langs.join(), assembler.blockKinds.join());',
      'for (const g of [() => assembler.read("nothing.asm"), () => assembler.read("music/tune.sid"), () => assembler.read("data/table.bin"), () => assembler.read("../x.asm"), () => assembler.read(5)]) try { g(); print("ok"); } catch (e) { print(e.message); }',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'true demo kickass main.asm 0 the Assembler project demo: 2 sources, main main.asm, Kick Assembler',
      'data/table.bin data 3 null false true false',
      'lib/colours.asm source 45 5 false true false',
      'main.asm source 231 17 true true false',
      'music/tune.sid data 4000 null false false false',
      'readme.txt text 6 2 false true false',
      'lib/colours.asm,main.asm true true false',
      '.const BLUE = 6 17 start: 9,8,7 6',
      '{"file":"main.asm","line":5} {"file":"main.asm","from":5,"to":6} "    lda #BLUE\\n    sta $d020" kickass,64tass sprite,charset,bitmap,screen,music,data,table,text,fill',
      'read: the project has no file "nothing.asm"',
      'read: the project has no file "music/tune.sid" the Assembler has read (a data file no source loads)',
      'read: "data/table.bin" is a data file: bytes("data/table.bin") gives its bytes',
      'read: "../x.asm" is not a path in the project\'s folder (no drive, no .., no <>:"|?*)',
      'read: a file\'s path in the project\'s folder is wanted, a text ("main.asm", "lib/irq.asm")',
    ]);
    expect(r.assembler).toBeUndefined();
  });

  it('checks the program the sources make: its bytes, names, problems, lines and addresses, cycles', () => {
    const r = run([
      'const c = assembler.check();',
      'print(c.ok, c.lang, c.main, c.problems.length, c.warnings.length, hex(c.entry), c.entryFrom, hex(c.start), hex(c.end), c.size, String(c));',
      'print(JSON.stringify(c.ranges), c.files.join(), c.programFile, c.cpus.length, c.missing.length, c.outputs.length);',
      'print(c.prg.length, hex(c.prg[0] | c.prg[1] << 8), c.memory.length, c.written(0x0810), c.written(0x0900), Array.from(c.get("start", 5)).map(v => hex(v, 2)).join(" "));',
      'print(JSON.stringify(c.names), c.name("flash") === c.names.flash, c.name("nothing"), c.nameAt(0x0810), c.nameAt(0x0811));',
      'print(JSON.stringify(c.lineAt(0x0810)), JSON.stringify(c.lineAt(c.name("flash"))), c.lineAt(0x4000), hex(c.addrOf("main.asm", 9)), hex(c.addrOf(6)), c.addrOf("main.asm", 4), Array.from(c.lineBytes("main.asm", 6)).map(v => hex(v, 2)).join(" "), Array.from(c.lineBytes(14)).join(), Array.from(c.lineBytes(15)).join());',
      'print(JSON.stringify(c.lineCycles("main.asm").slice(0, 5)));',
      'const y = c.cycles("main.asm", 5, 12); print(hex(y.start), hex(y.end), y.total, y.straight, y.calls, y.steps, JSON.stringify(y.branches));',
      'const t = c.cycles("main.asm", 5, 12, [y.branches[0].addr]); print(t.total, c.cycles("main.asm", 4), c.cycles("lib/colours.asm", 3, 4).total);',
      'print(c.load(), hex(mem[0x0810], 2), hex(mem[0x0801], 2));',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'true kickass main.asm 0 0 $0810 basic $0801 $0829 37 main.asm: 37 bytes at $0801-$0828, starts at $0810',
      '[{"start":2049,"end":2061,"size":12},{"start":2064,"end":2089,"size":25}] main.asm,lib/colours.asm null 0 0 0',
      '42 $0801 65536 true false $a9 $06 $8d $20 $d0',
      '{"BLUE":6,"start":2064,"loop":2071,"sprite":2078,"flash":2085} true null start null',
      '{"file":"main.asm","line":5} {"file":"lib/colours.asm","line":3} null $0817 $0812 null $8d $20 $d0 1,2,3,4 9,8,7',
      '[{"line":5,"addr":2064,"cycles":2,"taken":null,"page":false},{"line":6,"addr":2066,"cycles":4,"taken":null,"page":false},{"line":7,"addr":2069,"cycles":2,"taken":null,"page":false},{"line":9,"addr":2071,"cycles":2,"taken":null,"page":false},{"line":10,"addr":2072,"cycles":2,"taken":3,"page":false}]',
      '$0810 $081e 24 24 1 7 [{"addr":2072,"line":10,"taken":false,"onPath":true,"back":true,"other":25,"pass":5}]',
      '25 null 12',
      '37 $a9 $0b',
    ]);
  });

  it('exports the program and makes a release of it', () => {
    const r = run([
      'const c = assembler.check();',
      'print(c.exports.map(f => f.kind).join());',
      'print(c.export("prg").length === c.prg.length, c.export("bin").length, c.export("bin", { from: "start", to: 0x0812 }).length, c.export("prg", { file: "lib/colours.asm" }).length);',
      'print(c.export("bytes", { from: "sprite", to: c.name("sprite") + 3 }));',
      'print(c.export("vs").split("\\n").filter(l => /flash|sprite/.test(l)).join(" | "));',
      'print(c.export("sym").split("\\n").filter(l => /BLUE|loop/.test(l)).join(" | "));',
      'print(c.export("hex", { from: 0x0810, to: 0x0814 }).trim());',
      'print(c.export("one").includes("inc $d021"), c.export("one").includes("#import"), c.export("lst", { file: "lib/colours.asm" }).split("\\n").length > 2);',
      'const d = c.release("d64", { name: "demo", disk: "MY DISK" }), t = c.release("tap"), k = c.release("crt"), p = c.release("prg");',
      'print(d.length, disks.open(d).files.map(f => f.name + ":" + f.type).join(), disks.open(d).name, tapes.open(t).files.map(f => f.name + ":" + f.type).join(), cartridges.open(k).type, p.length === c.prg.length, c.releaseStarts("d64"));',
      'for (const g of [() => c.export("zip"), () => c.export("one", { from: 0x0810, to: 0x0820 }), () => c.export("bin", { file: "x.asm" }), () => c.release("zip"), () => c.export("bin", { from: 9, to: 2 })]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 90)); }',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'bin,prg,bytes,one,vs,sym,c,bas,hex,lst',
      'true 40 3 6',
      '// demo: $081e–$0821, 4 bytes (exported by Mimir Studio)\n\n* = $081e\ndemo:\n    .byte $01, $02, $03, $04\n',
      'al C:081e .sprite | al C:0825 .flash',
      '.label BLUE=$06 | .label loop=$0817',
      '0810  a9 06 8d 20 d0                                   ... .',
      'true false true',
      '174848 DEMO:prg MY DISK DEMO:basic,(no name):end Magic Desk (Domark, HES Australia) true null',
      'export: "zip" is no format: bin, prg, bytes, one, vs, sym, c, bas, hex, lst',
      'export: "one" does not fit a range: bin, prg, bytes, vs, sym, c, bas, hex, lst do',
      'export: no line of "x.asm" writes a byte of the program (its files: main.asm, lib/colours.',
      'release: the kind is "d64", "d81", "tap", "crt" or "prg", not "zip"',
      'export: $0009 to $0002 is no range (to is the last byte, and not before from)',
    ]);
  });

  it('changes the sources in its own copy, and says what is to be written when the run has ended', () => {
    const d = project();
    const r = run([
      'assembler.replaceLines("main.asm", 5, 5, "    lda #RED");',
      'assembler.insert("lib/colours.asm", 2, ".const RED = 2");',
      'assembler.append("readme.txt", "more");',
      'assembler.write("lib/new.asm", "// new\\nnop\\n");',
      'assembler.write("data/extra.bin", [1, 2, 3, 4]);',
      'assembler.insert("main.asm", 13, "    nop\\n    nop");',
      'const c = assembler.check();',
      'print(c.ok, c.size, hex(c.get(0x0811)[0], 2), c.names.RED, assembler.lines("main.asm")[4], assembler.lines("main.asm").length, assembler.read("readme.txt") === "hello\\nmore");',
      'assembler.rename("lib/colours.asm", "lib/c64.asm");',
      'print(assembler.check().ok, assembler.check().problems[0].text);',
      'assembler.replaceLines("main.asm", 18, 18, "#import \\"lib/c64.asm\\"");',
      'print(assembler.check().ok, assembler.sources.join(), assembler.has("lib/colours.asm"));',
      'assembler.remove("readme.txt"); assembler.remove("music/tune.sid");',
      'assembler.write("other.asm", "* = $1000\\nstart: rts\\n"); assembler.setMain("other.asm");',
      'print(assembler.main, String(assembler.check()), assembler.files.filter(f => f.changed).map(f => f.path).join());',
      'assembler.setMain("main.asm");',
      'assembler.changes.forEach(l => print(l));',
      'for (const g of [() => assembler.write("C:/x.asm", ""), () => assembler.write("a/../b.asm", ""), () => assembler.write("x.bin", "text"), () => assembler.write("x.asm", [1]), () => assembler.write(".git/config", ""), () => assembler.insert("main.asm", 99, "x"), () => assembler.replaceLines("main.asm", 5, 4, "x"), () => assembler.remove("nothing.asm"), () => assembler.rename("main.asm", "other.asm"), () => assembler.rename("main.asm", "main.bin"), () => assembler.setMain("readme.md"), () => assembler.setLang("ca65"), () => assembler.append("data/table.bin", "x")]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 96)); }',
      'assembler.show("main.asm", 5); assembler.build(); assembler.run();',
    ], d);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'true 39 $02 2     lda #RED 19 true',
      'false main.asm: Can\'t open file "lib/colours.asm"',
      'true lib/c64.asm,lib/new.asm,main.asm false',
      'other.asm other.asm: 1 bytes at $1000-$1000, starts at $1000 data/extra.bin,lib/c64.asm,lib/new.asm,main.asm,other.asm',
      'new file: data/extra.bin (4 bytes)',
      'new file: lib/c64.asm (6 lines)',
      'new file: lib/new.asm (3 lines)',
      'changed: main.asm (19 lines)',
      'new file: other.asm (3 lines)',
      'removed: lib/colours.asm',
      'removed: music/tune.sid',
      'removed: readme.txt',
      'write: "C:/x.asm" is not a path in the project\'s folder (no drive, no .., no <>:"|?*)',
      'write: "a/../b.asm" is not a path in the project\'s folder (no drive, no .., no <>:"|?*)',
      'write: "x.bin" is not a text file by its name: a data file takes bytes (a Uint8Array)',
      'write: "x.asm" is a text file by its name: it takes a text, not bytes',
      'write: ".git/config" is not a script\'s to write (the project\'s own file, git\'s folder)',
      'insert: a line is 1 to 20 (not 99)',
      'replaceLines: line 4 is before line 5',
      'remove: the project has no file "nothing.asm"',
      'rename: the project has a file "other.asm" already',
      'rename: "main.asm" and "main.bin" are not both text files or both data files by their names',
      'setMain: "readme.md" is not a source of the project (it has lib/c64.asm, lib/new.asm, main.asm, ',
      'setLang: the assembler is "kickass" or "64tass", not "ca65"',
      'append: "data/table.bin" is a data file: bytes("data/table.bin") gives its bytes',
    ]);
    // the project given is as it was
    expect(d.files['main.asm']).toBe(MAIN);
    expect(assemblerRequestText(r.assembler!)).toEqual([
      'new file: data/extra.bin (4 bytes)', 'new file: lib/c64.asm (6 lines)', 'new file: lib/new.asm (3 lines)', 'changed: main.asm (19 lines)', 'new file: other.asm (3 lines)',
      'removed: lib/colours.asm', 'removed: music/tune.sid', 'removed: readme.txt', 'built and started in VICE', 'shown: main.asm line 5',
    ]);
    expect(r.assembler!.writes.map(w => [w.path, w.isNew, w.text?.split('\n').length ?? Array.from(w.bytes!)])).toEqual([['data/extra.bin', true, [1, 2, 3, 4]], ['lib/c64.asm', true, 6], ['lib/new.asm', true, 3], ['main.asm', false, 19], ['other.asm', true, 3]]);
    expect([r.assembler!.removes, r.assembler!.main, r.assembler!.lang, r.assembler!.then, r.assembler!.show]).toEqual([['lib/colours.asm', 'music/tune.sid', 'readme.txt'], undefined, undefined, 'run', { file: 'main.asm', line: 5 }]);
    expect(r.assembler!.writes[3].text).toContain('    lda #RED\n');
    // a run that ends with an error asks for nothing
    expect(run(['assembler.write("x.asm", "nop");', 'throw new Error("no");']).assembler).toBeUndefined();
    // what is put back as it was is no change
    expect(run(['const t = assembler.read("main.asm");', 'assembler.write("main.asm", "x");', 'assembler.write("main.asm", t);']).assembler).toBeUndefined();
  });

  it('writes bytes of the program back into the lines that write them, and renames a name in every source', () => {
    const r = run([
      'const c = assembler.check(), at = c.name("sprite");',
      'print(JSON.stringify(assembler.patch(at, [0xff, 0x80])), assembler.lines("main.asm")[13]);',
      'print(JSON.stringify(assembler.patch([{ addr: at + 3, value: 9 }])), assembler.lines("main.asm")[13], Array.from(assembler.check().get(at, 4)).join());',
      'print(JSON.stringify(assembler.patch(at + 4, 0x55)), Array.from(assembler.bytes("data/table.bin")).join());',
      'print(JSON.stringify(assembler.names("lib/colours.asm")), assembler.names().length);',
      'print(JSON.stringify(assembler.refs("flash")), assembler.refs("nothing").length);',
      'print(assembler.renameName("flash", "blink"), assembler.lines("main.asm")[10], assembler.lines("lib/colours.asm")[1], assembler.check().ok, assembler.check().name("blink") != null);',
      'for (const g of [() => assembler.patch(0x4000, [1]), () => assembler.patch(at, [256]), () => assembler.patch("x"), () => assembler.renameName("nothing", "x"), () => assembler.renameName("blink", "loop"), () => assembler.renameName("blink", "1x")]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 96)); }',
      'assembler.changes.forEach(l => print(l));',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '[{"file":"main.asm","line":14}]     .byte $ff, $80, $03, $04',
      '[{"file":"main.asm","line":14}]     .byte $ff, $80, $03, $09 255,128,3,9',
      '[{"file":"main.asm","line":15}] 85,8,7',
      '[{"file":"lib/colours.asm","name":"BLUE","line":1,"col":8,"def":true,"how":"value"},{"file":"lib/colours.asm","name":"flash","line":2,"col":1,"def":true,"how":"label"}] 9',
      '[{"file":"lib/colours.asm","name":"flash","line":2,"col":1,"def":true},{"file":"main.asm","name":"flash","line":11,"col":9,"def":false}] 0',
      '2     jsr blink blink: true true',
      'patch: $4000 is not written by a line of the sources',
      'patch: a byte is 0 to 255 at an address of the program (not 256 at $081e)',
      'patch: patch(address, bytes) or patch([{ addr, value }, …]) is wanted',
      'renameName: no source of the project defines "nothing"',
      'renameName: The sources have a loop already',
      'renameName: 1x is not a name: letters, digits and _, not a digit first',
      'changed: data/table.bin (3 bytes)',
      'changed: lib/colours.asm (5 lines)',
      'changed: main.asm (17 lines)',
    ]);
  });

  it('assembles a source of the script\'s own, in either assembler, in any project', () => {
    const r = run([
      'print(assembler.open, assembler.name, assembler.lang, assembler.main, assembler.files.length, assembler.sources.length, assembler.caret, assembler.selectedText, String(assembler));',
      'const c = assembler.assemble("* = $c000\\nstart: lda #$01\\n sta $d020\\n rts\\n");',
      'print(c.ok, c.lang, c.main, hex(c.entry), c.entryFrom, c.size, Array.from(c.get(0xc000, 6)).map(v => hex(v, 2)).join(" "), JSON.stringify(c.names), JSON.stringify(c.lineAt(0xc002)));',
      'print(c.load(), hex(mem[0xc000], 2)); cpu.call(0xc000); print(mem[0xd020]);',
      'const t = assembler.assemble("*=$c000\\nstart lda #2\\n sta $d021\\n rts\\n", { lang: "64tass" });',
      'print(t.ok, t.lang, t.size, t.cycles("script.asm", 2, 4).total, t.export("bytes").split("\\n").filter(l => l.includes(".byte")).length);',
      'const bad = assembler.assemble("* = $c000\\n lda #\\n bogus\\n");',
      'print(bad.ok, bad.problems.map(p => p.text).join(" | "), bad.prg, String(bad));',
      'const m = assembler.assemble({ "main.asm": "* = $1000\\n#import \\"inc.asm\\"\\n.import binary \\"d.bin\\"\\n", "inc.asm": "one: .byte 1\\n", "d.bin": [7, 8] }, { main: "main.asm" });',
      'print(m.ok, m.files.join(), Array.from(m.get(0x1000, 3)).join(), assembler.assemble({ "a.asm": "BasicUpstart2(s)\\ns: rts\\n" }).main);',
      'print(assembler.template("kickass", "game").split("\\n").length > 3, assembler.template("64tass", "game").includes("*"), assembler.blockText("data", [1, 2, 3], { name: "my table" }).trim().split("\\n").length);',
      'print(assembler.blockText("sprite", new Uint8Array(64).fill(0xaa), { name: "ship", lang: "64tass", at: 0x2000 }).split("\\n").slice(0, 4).join(" | "));',
      'for (const g of [() => assembler.check(), () => assembler.write("x.asm", ""), () => assembler.read("main.asm"), () => assembler.build(), () => assembler.assemble(5), () => assembler.assemble("nop", { lang: "ca65" }), () => assembler.assemble({ "d.bin": [1] }), () => assembler.blockText("tune", [1]), () => assembler.blockText("data", []), () => assembler.blockText("data", [1], { as: "dwords" }), () => assembler.blockText("text", [8, 0, 9], { enc: "screen", end: "zero" })]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 96)); }',
      // data as words and as low/high tables, a text with its encoding and its end
      'print(assembler.blockText("data", [0, 4, 0x28, 4], { name: "rows", as: "words" }).split("\\n").slice(0, 3).join(" | "));',
      'print(assembler.blockText("data", [0, 4, 0x28, 4], { name: "rows", as: "lohi", lang: "64tass" }).split("\\n").join(" | "));',
      'print(assembler.blockText("text", [8, 9], { name: "hi", enc: "screen", end: "bit7" }).split("\\n").map(l => l.trim().replace(/ +/g, " ")).join(" | "));',
    ], null);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'false null null null 0 0 null null not an Assembler project',
      'true kickass script.asm $c000 label 6 $a9 $01 $8d $20 $d0 $60 {"start":49152} {"file":"script.asm","line":3}',
      '6 $a9',
      '1',
      'true 64tass 6 12 1',
      'false script.asm line 2: incomplete expression "" | script.asm line 3: unsupported statement: bogus null script.asm: 2 problems: script.asm line 2: incomplete expression ""',
      'true inc.asm,main.asm 1,7,8 a.asm',
      'true true 4',
      '        * = $2000 | ; @block sprite | ship |         ; sprite 0: 24×21',
      'check: this is not an Assembler project (assembler.open is false): assembler.assemble(text) asse',
      'write: this is not an Assembler project (assembler.open is false): assembler.assemble(text) asse',
      'read: this is not an Assembler project (assembler.open is false): assembler.assemble(text) assem',
      'build: this is not an Assembler project (assembler.open is false): assembler.assemble(text) asse',
      'assemble: a source\'s text is wanted, or files by their paths: { "main.asm": text, "data.bin": by',
      'assemble: the assembler is "kickass" or "64tass", not "ca65"',
      'assemble: no source among the files to start from: assemble({ "main.asm": text }, { main: "main.',
      'blockText: "tune" is no kind of block: sprite, charset, bitmap, screen, music, data, table, text',
      'blockText: the block has no bytes',
      'blockText: as "dwords" is not one of bytes, words, lohi',
      'blockText: @ is 0 in screen codes: the text would end there',
      '// @block words | rows: |         .word $0400, $0428',
      '; @block table | rows_lo |         .byte <$0400, <$0428 | rows_hi |         .byte >$0400, >$0428 | ; @end | ',
      '// @block text screen | hi: | .encoding "screencode_upper" | .text "H" | .byte $89 // "I" with bit 7 set: the last character | .encoding "screencode_mixed" // as before the block | // @end | ',
    ]);
    expect(r.assembler).toBeUndefined();
  });

  it('reads the blocks marked in the sources, a 64tass project and what the sources import from outside the folder', () => {
    const src = ['*=$0810', 'start', '  lda #WHITE', '  rts', '; @block sprite multicolor', 'ship .byte 1, 2, 3', '; @end', '  .include "C:/lib/c64.asm"', ''].join('\n');
    const r = run([
      'print(assembler.lang, JSON.stringify(assembler.marks), assembler.outside.join());',
      'const c = assembler.check(); print(c.ok, c.size, c.name("WHITE"), c.files.join(), assembler.read("C:/lib/c64.asm").trim());',
      'const o = assembler.oneSource(); print(o.inlined.join(), o.problems.length, o.text.includes("WHITE = 1"));',
      'assembler.setLang("kickass"); print(assembler.lang, assembler.check().ok); assembler.changes.forEach(l => print(l));',
    ], project({ lang: '64tass', files: { 'main.asm': src }, paths: [{ path: 'main.asm', size: src.length }], outside: { 'C:/lib/c64.asm': 'WHITE = 1\n' }, caret: null, selection: null }));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '64tass [{"file":"main.asm","line":5,"end":7,"kind":"sprite","mc":true}] C:/lib/c64.asm',
      'true 6 1 main.asm WHITE = 1',
      'C:/lib/c64.asm 0 true',
      'kickass false',
      'the assembler: Kick Assembler',
    ]);
  });
});
