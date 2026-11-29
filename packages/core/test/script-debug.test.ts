/* A debugger for a JavaScript script (spec 10.3): code started, stepped, run to breakpoints and watches in the script's
 * memory, with the lines of its source; and the Assembler's own breakpoints and Debug asked for. */
import { describe, expect, it } from 'vitest';
import { debugRequestText, runJs, type ScriptAssemblerData, type ScriptDebugData, type ScriptEnv, type UserScript } from '../src';
import { fromSource } from './helpers/programs';

const program = fromSource('p.prg', ['.pc = $0810', 'start: ldx #3', 'loop: inc $0900', ' dex', ' bne loop', ' jsr sub', ' rts', 'sub: lda #$41', ' sta $0901', ' rts'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['loop', 0x0812], ['sub', 0x081c]]) };
const js = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'js', source: lines.join('\n'), pads: [] });

const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:', '    ldx #3', 'loop:', '    inc counter', '    dex', '    bne loop', '    jsr sub', '    rts', 'sub:', '    lda #$41', '    sta result', '    rts', 'counter: .byte 0', 'result: .byte 0', ''].join('\n');
const project = (): ScriptAssemblerData => ({ name: 'demo', lang: 'kickass', main: 'main.asm', args: [], files: { 'main.asm': MAIN }, paths: [{ path: 'main.asm', size: MAIN.length }], outside: {}, caret: null, selection: null });
const run = (lines: string[], o: { assembler?: ScriptAssemblerData | null; debug?: ScriptDebugData | null } = {}) => runJs(env, js(lines), o);

describe('the debugger in a JavaScript script', () => {
  it('starts code in the script\'s memory and steps it: the registers, the next instruction, into and over a call, out of one', () => {
    const r = run([
      'const d = debug.start("start");',
      'print(debug.assembler, hex(d.pc), hex(d.entry), d.a, d.x, d.y, hex(d.sp, 2), hex(d.p, 2), d.ended, d.stopped, d.line, d.where, d.next, String(d));',
      'let s = d.step(); print(JSON.stringify(s), d.x, d.next, d.instructions, d.cycles);',
      's = d.step(3); print(s.why, hex(s.pc), d.x, mem[0x0900], JSON.stringify(d.flags));',
      'print(d.runTo(0x0818).why, d.next, d.x, mem[0x0900], d.calls().length);',
      'd.step(); print(d.where, JSON.stringify(d.calls()), d.stack().map(e => hex(e.addr) + "=" + hex(e.value, 2)).join(" "));',
      'print(d.out().why, hex(d.pc), d.a, mem[0x0901], d.calls().length);',
      'print(JSON.stringify(d.step()), d.ended, String(d), d.step().why);',
      'const e = debug.start(0x081a); print(e.over().why, hex(e.pc), e.a, e.instructions, e.history().map(a => hex(a)).join());',
      'e.code("start", 4).forEach(l => print(l));',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'false $0810 $0810 0 0 0 $fd $24 null null null $0810 start ldx #$03 at $0810 start: A $00 X $00 Y $00 SP $fd P $24, 0 instructions, 0 cycles',
      '{"why":"step","pc":2066,"line":null,"where":"$0812 loop"} 3 inc $0900 1 2',
      'step $0812 2 1 {"n":false,"v":false,"b":false,"d":false,"i":true,"z":false,"c":false}',
      'reached jsr sub 0 3 0',
      '$081c sub [{"from":2072,"to":2076,"returnsTo":2075,"line":null,"name":"sub"}] $01ff=$ff $01fe=$ff $01fd=$08 $01fc=$1a',
      'step $081b 65 65 0',
      '{"why":"ended","pc":0,"line":null,"where":"$0000","ended":"rts"} rts ended (it returned) at $0000: A $41 X $00 Y $00 SP $ff P $24, 15 instructions, 58 cycles ended',
      'step $081b 0 1 $081a',
      '$0810  a2 03     ldx #$03',
      '$0812  ee 00 09  inc $0900',
      '$0815  ca        dex',
      '$0816  d0 fa     bne loop',
    ]);
    expect(r.debug).toBeUndefined();
  });

  it('runs to breakpoints and watches: at an address or a name, with a condition, once; a byte written; removed and cleared', () => {
    const r = run([
      'const d = debug.start("start");',
      'const b = d.breakAt("loop"), w = d.watch(0x0901);',
      'print(b, w, JSON.stringify(d.breakpoints), JSON.stringify(d.watches));',
      'let s = d.run(); print(s.why, s.id, s.hits, hex(s.pc), d.x);',
      's = d.run(); print(s.why, s.hits, d.x, mem[0x0900]);',
      'd.remove(b); const c = d.breakAt(0x0812, { when: x => x.x === 1 });',
      's = d.run(); print(s.why, s.id === c, d.x, JSON.stringify(d.breakpoints));',
      'd.remove("loop"); print(d.breakpoints.length);',
      's = d.run(); print(JSON.stringify(s), d.next);',
      'print(d.run().why, d.ended, d.a, JSON.stringify(d.watches));',
      'const o = debug.start("start"); o.breakAt("loop", { once: true }); print(o.run().why, o.breakpoints.length, o.run().why, mem[0x0900]);',
      'const p = debug.start("start"); p.poke(0x0811, 200); p.x = 9; p.a = 7; print(p.step().why, p.x, p.peek(0x0811), Array.from(p.get("start", 2)).join(), p.run(50).why, p.instructions, JSON.stringify(p.stopped.instructions));',
      'p.pc = "sub"; p.sp = 0xfd; print(hex(p.pc), p.run().why, p.ended); p.clear();',
      'for (const g of [() => debug.start(), () => debug.start("nothing"), () => d.breakAt("main.asm", 5), () => d.watch(0xffff, 2), () => d.step(0), () => { d.a = 256; }, () => d.breakAt(1, { when: 5 }), () => debug.open(), () => debug.setBreakpoints([])]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 110)); }',
      'const j = debug.start(0x0900); mem[0x0900] = 0x02; print(j.run().why, j.ended, hex(j.pc));',
      'const k = debug.start("loop", { x: 1, limit: 5 }); mem[0x0815] = 0xd0; mem[0x0816] = 0xfb; print(k.run().why);',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '1 2 [{"id":1,"address":2066,"file":null,"line":null,"once":false,"hits":0,"conditional":false}] [{"id":2,"address":2305,"length":1,"hits":0}]',
      'breakpoint 1 1 $0812 3',
      'breakpoint 2 2 1',
      'breakpoint true 1 [{"id":3,"address":2066,"file":null,"line":null,"once":false,"hits":1,"conditional":true}]',
      '0',
      '{"why":"watch","pc":2081,"line":null,"where":"$0821","id":2,"address":2305,"value":65,"old":0,"by":2078} rts',
      'ended rts 65 [{"id":2,"address":2305,"length":1,"hits":1}]',
      'breakpoint 0 ended 6',
      'step 200 200 162,200 limit 51 50',
      '$081c ended rts',
      'debug.start: where the code starts is wanted: an address or a name, or a check (assembler.assemble(text)); in ',
      '"nothing" is not a name of the program or a scratchpad',
      'breakAt: a file and a line need the source the code was assembled from: start the session with a check (debug.',
      'watch: 2 bytes from $ffff are not in memory',
      'step: how many instructions, 1 or more (not 0)',
      'A is 0 to 255 (not 256)',
      'breakAt: when is a function of the session: s => s.a === 0',
      'debug.open: this is not an Assembler project: its debugger is the Assembler\'s. debug.start(address) steps code',
      'debug.setBreakpoints: this is not an Assembler project: its debugger is the Assembler\'s. debug.start(address) ',
      'ended jam $0900',
      'limit',
    ]);
    expect(r.debug).toBeUndefined();
  });

  it('debugs a source of the script\'s own and an Assembler project\'s program by file and line, with the Assembler\'s breakpoints', () => {
    const r = run([
      'const d = debug.start(assembler.assemble("* = $c000\\nstart: ldy #2\\nagain: dey\\n bne again\\n rts\\n"));',
      'print(hex(d.pc), JSON.stringify(d.line), d.where, d.breakAt("script.asm", 3), d.run().why, JSON.stringify(d.line), d.y, d.run().why, d.run().why, d.ended);',
      'const p = debug.start();',
      'print(debug.assembler, debug.machine, JSON.stringify(debug.breakpoints), hex(p.pc), JSON.stringify(p.line), JSON.stringify(p.breakpoints.map(b => [b.file, b.line, hex(b.address)])));',
      'let s = p.run(); print(s.why, JSON.stringify(s.line), s.where, p.x);',
      'p.remove(p.breakpoints[0].id); print(p.runTo("main.asm", 13).why, p.next, JSON.stringify(p.calls().map(c => [hex(c.from), hex(c.to), c.name, c.line.line])), p.peek("counter"));',
      'p.watch("result"); s = p.run(); print(s.why, hex(s.address), s.value, s.old, hex(s.by), p.run().why, p.ended);',
      'const q = debug.start({ breakpoints: false, x: 5 }); print(q.breakpoints.length, q.x, q.run().why);',
      'const at = debug.start(assembler.check(), { at: "sub" }); print(hex(at.pc), at.breakpoints.length, at.run().why, at.peek("result"));',
      'debug.addBreakpoint("main.asm", 9); debug.removeBreakpoint("main.asm", 6); print(JSON.stringify(debug.breakpoints), debug.removeBreakpoint("main.asm", 99));',
      'debug.open({ go: true, machine: "c64" });',
      'for (const g of [() => p.breakAt("main.asm", 17), () => p.breakAt("other.asm", 4), () => debug.open({ machine: "vice" }), () => debug.addBreakpoint("main.asm", 0), () => debug.setBreakpoints("x")]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 110)); }',
    ], { assembler: project(), debug: { breakpoints: [{ file: 'main.asm', line: 6 }], machine: 'memory' } });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '$c000 {"file":"script.asm","line":2} $c000 start (script.asm line 2) 1 breakpoint {"file":"script.asm","line":3} 2 breakpoint ended rts',
      'true memory [{"file":"main.asm","line":6}] $0810 {"file":"main.asm","line":4} [["main.asm",6,"$0812"]]',
      'breakpoint {"file":"main.asm","line":6} $0812 loop (main.asm line 6) 3',
      'reached sta result [["$0818","$081c","sub",9]] 3',
      'watch $0823 65 0 $081e ended rts',
      '0 5 ended',
      '$081c 1 ended 65',
      '[{"file":"main.asm","line":9}] false',
      'breakAt: main.asm line 17 writes no byte of the program',
      'breakAt: other.asm line 4 writes no byte of the program (its files: main.asm)',
      'debug.open: the machine is "memory" (Mimir\'s 6510) or "c64" (the whole C64), not "vice"',
      'debug.addBreakpoint: a file of the project and a line are wanted ("main.asm", 12)',
      'debug.setBreakpoints: a list of { file, line } is wanted',
    ]);
    expect(r.debug).toEqual({ breakpoints: [{ file: 'main.asm', line: 9 }], open: { go: true, machine: 'c64' } });
    expect(debugRequestText(r.debug!)).toEqual(['breakpoints: main.asm line 9', 'Debug started in the Assembler, in the whole C64, run to the first breakpoint']);
    // the list set whole, cleared; a run that ends with an error asks for nothing
    const s = run(['debug.setBreakpoints([{ file: "b.asm", line: 2 }, { file: "a.asm", line: 9 }, { file: "a.asm", line: 9 }]);', 'print(debug.clearBreakpoints("b.asm"), JSON.stringify(debug.breakpoints));', 'debug.open();'], { assembler: project(), debug: { breakpoints: [], machine: 'c64' } });
    expect([s.prints, s.debug, debugRequestText(s.debug!)]).toEqual([['1 [{"file":"a.asm","line":9}]'], { breakpoints: [{ file: 'a.asm', line: 9 }], open: { go: false } }, ['breakpoints: a.asm line 9', 'Debug started in the Assembler, stopped at the program\'s first instruction']]);
    expect(run(['debug.addBreakpoint("main.asm", 4);', 'throw new Error("no");'], { assembler: project(), debug: { breakpoints: [], machine: 'memory' } }).debug).toBeUndefined();
    expect(run(['debug.clearBreakpoints();', 'debug.removeBreakpoint("main.asm", 4);'], { assembler: project(), debug: { breakpoints: [], machine: 'memory' } }).debug).toBeUndefined();
  });
});
