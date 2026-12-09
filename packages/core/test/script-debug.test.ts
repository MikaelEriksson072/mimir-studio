/* A debugger for a JavaScript script (spec 10.3): code started, stepped, run to breakpoints and watches in the script's
 * memory, with the lines of its source, and what a run shows (its trace, profile and coverage); a session in a whole
 * C64; the app's own debuggers, the re-assembler's and the Assembler's: their breakpoints and Debug asked for, and the
 * debugger read as it stands and told what to do (debug.live). */
import { describe, expect, it } from 'vitest';
import { analyze, createProject, debugLiveData, debugRequestText, reasmC64, reasmDebugProgram, reasmMachine, runJs, type ReasmDebugProgram, type ScriptAssemblerData, type ScriptDebugData, type ScriptDebugProgram, type ScriptEnv, type UserScript } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();

const program = fromSource('p.prg', ['.pc = $0810', 'start: ldx #3', 'loop: inc $0900', ' dex', ' bne loop', ' jsr sub', ' rts', 'sub: lda #$41', ' sta $0901', ' rts'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['loop', 0x0812], ['sub', 0x081c]]) };
const js = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'js', source: lines.join('\n'), pads: [] });

const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:', '    ldx #3', 'loop:', '    inc counter', '    dex', '    bne loop', '    jsr sub', '    rts', 'sub:', '    lda #$41', '    sta result', '    rts', 'counter: .byte 0', 'result: .byte 0', ''].join('\n');
const project = (): ScriptAssemblerData => ({ name: 'demo', lang: 'kickass', main: 'main.asm', args: [], files: { 'main.asm': MAIN }, paths: [{ path: 'main.asm', size: MAIN.length }], outside: {}, caret: null, selection: null });
const run = (lines: string[], o: { assembler?: ScriptAssemblerData | null; debug?: ScriptDebugData | null; roms?: typeof roms } = {}) => runJs(env, js(lines), o);
/** the re-assembler's debugger as the app gives it to a run */
const reasm = (more: Partial<ScriptDebugData> = {}): ScriptDebugData => ({ kind: 'reassembler', breakpoints: [], machine: 'memory', marks: { breakpoints: [], conds: {}, accessStops: [], watches: [] }, stopWritten: false, live: null, ...more });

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
      '1 2 [{"id":1,"address":2066,"file":null,"line":null,"once":false,"hits":0,"conditional":false,"when":null,"every":1}] [{"id":2,"address":2305,"length":1,"hits":0}]',
      'breakpoint 1 1 $0812 3',
      'breakpoint 2 2 1',
      'breakpoint true 1 [{"id":3,"address":2066,"file":null,"line":null,"once":false,"hits":1,"conditional":true,"when":null,"every":1}]',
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
      'breakAt: when is a function of the session (s => s.a === 0) or an expression as text ("a == 0 && x > 2")',
      'debug.open: the app\'s debugger is not given to this run: it is the re-assembler\'s or the Assembler\'s, in a pro',
      'debug.setBreakpoints: the app\'s debugger is not given to this run: it is the re-assembler\'s or the Assembler\'s',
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
    expect(debugRequestText(r.debug!)).toEqual(['breakpoints: main.asm line 9', 'Debug started, in the whole C64, run to the first breakpoint']);
    // the list set whole, cleared; a run that ends with an error asks for nothing
    const s = run(['debug.setBreakpoints([{ file: "b.asm", line: 2 }, { file: "a.asm", line: 9 }, { file: "a.asm", line: 9 }]);', 'print(debug.clearBreakpoints("b.asm"), JSON.stringify(debug.breakpoints));', 'debug.open();'], { assembler: project(), debug: { breakpoints: [], machine: 'c64' } });
    expect([s.prints, s.debug, debugRequestText(s.debug!)]).toEqual([['1 [{"file":"a.asm","line":9}]'], { breakpoints: [{ file: 'a.asm', line: 9 }], open: { go: false } }, ['breakpoints: a.asm line 9', 'Debug started, stopped at the program\'s first instruction']]);
    expect(run(['debug.addBreakpoint("main.asm", 4);', 'throw new Error("no");'], { assembler: project(), debug: { breakpoints: [], machine: 'memory' } }).debug).toBeUndefined();
    expect(run(['debug.clearBreakpoints();', 'debug.removeBreakpoint("main.asm", 4);'], { assembler: project(), debug: { breakpoints: [], machine: 'memory' } }).debug).toBeUndefined();
  });
  it('breakpoints with a condition as text and every n-th time, stops on access, a loop run to its end, a run for so many cycles', () => {
    const r = run([
      'const d = debug.start("start");',
      'd.breakAt("loop", { when: "x == 1" }); print(JSON.stringify(d.breakpoints));',
      'let s = d.run(); print(s.why, d.x, s.hits);',
      'const f = debug.start("start"); f.breakAt("loop", { every: 2 }); s = f.run(); print(s.why, f.x, s.hits, f.run().why, f.x);',
      'const g = debug.start("start"); const a = g.stopOnAccess(0x0900, "write"); print(a, JSON.stringify(g.stops)); s = g.run(); print(JSON.stringify(s), g.next, mem[0x0900]);',
      'g.remove(a); g.stopOnAccess(0x0900, 2, "access"); g.step(); s = g.run(); print(s.why, hex(s.address), s.how, g.next, JSON.stringify(g.stops));',
      'const l = debug.start("start"); l.step(); print(JSON.stringify(l.loopAt)); s = l.loop(); print(s.why, hex(s.pc), l.x, l.loopAt); try { l.loop(); } catch (x) { print(x.message.slice(0, 60)); }',
      'const t = debug.start("start"); s = t.runFor(10); print(s.why, t.cycles, t.instructions, t.machine);',
      'print(debug.checkCondition("a == $20 && x > 2"), debug.checkCondition("a =="), debug.checkCondition("[loop] != 0"));',
      'for (const k of [() => d.breakAt("loop", { when: "a ==" }), () => d.breakAt("loop", { every: 0 }), () => d.stopOnAccess(0x900, 1, "exec"), () => t.runFor(0)]) try { k(); print("ok"); } catch (x) { print(x.message); }',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '[{"id":1,"address":2066,"file":null,"line":null,"once":false,"hits":0,"conditional":true,"when":"x == 1","every":1}]',
      'breakpoint 1 1',
      'breakpoint 2 1 ended 0',
      '1 [{"id":1,"address":2304,"length":1,"on":"write","hits":0}]',
      '{"why":"access","pc":2066,"line":null,"where":"$0812 loop","id":1,"address":2304,"how":"read and write"} inc $0900 5',
      'access $0900 read and write inc $0900 [{"id":2,"address":2304,"length":2,"on":"access","hits":1}]',
      '{"from":2066,"at":2070,"end":2072}',
      'loop $0818 0 null',
      'loop: $0818 is in no loop: no branch or JMP after it goes ba',
      'cycles 10 3 memory',
      'null The condition ends where a value is expected null',
      'breakAt: the condition "a ==" cannot be read: The condition ends where a value is expected',
      'breakAt: every is a whole number, 1 or more (not 0)',
      'stopOnAccess: which access stops is "write", "read" or "access" (both), not "exec"',
      'runFor: how many cycles, 1 or more (not 0)',
    ]);
  });

  it('shows what a run did: the trace of its last instructions, where the time went, what ran and what it wrote; a state saved and gone back to; a stop where it jumps into code it wrote', () => {
    const r = run([
      'const t = debug.start("start"); t.run();',
      't.trace(3).forEach(x => print(JSON.stringify(x)));',
      'const p = t.profile(); print(p.total, p.own, p.kernal, JSON.stringify(p.routines.map(x => [hex(x.address), x.name, x.cycles, x.runs, x.calls, Math.round(x.share * 100)])), JSON.stringify(p.spots.slice(0, 2).map(x => [hex(x.address), x.cycles, x.runs])), p.lines.length);',
      'print(JSON.stringify(t.coverage()), t.ran("sub"), t.ran(0x0900), JSON.stringify(t.written()), t.trace().length);',
      't.resetProfile(); print(t.profile().total, t.profile().routines.length);',
      'const v = debug.start("start"); const st = v.save(); v.run(); print(mem[0x0900], v.ended); v.restore(st); print(mem[0x0900], v.ended, hex(v.pc), v.instructions, v.run().why, mem[0x0900]);',
      'try { v.restore({}); } catch (x) { print(x.message); }',
      // a source of the script's own: the profile's lines
      'const c = debug.start(assembler.assemble("* = $c000\\nstart: ldy #2\\nagain: dey\\n bne again\\n rts\\n")); c.run(); print(JSON.stringify(c.profile().lines.map(x => [x.file, x.line, x.cycles, x.runs])), JSON.stringify(c.profile().routines.map(x => [x.name, x.file, x.line])));',
      // code that writes code and jumps into it
      'mem.set([0xa9, 0x60, 0x8d, 0x00, 0x0a, 0x4c, 0x00, 0x0a], 0x0980); const w = debug.start(0x0980); w.stopOnWritten = true; const s = w.run(); print(JSON.stringify(s), w.stopOnWritten, w.run().why);',
    ], { assembler: null });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '{"n":13,"pc":2078,"bytes":[141,1,9],"text":"sta $0901","a":65,"x":0,"y":0,"sp":251,"p":36,"interrupt":null}',
      '{"n":14,"pc":2081,"bytes":[96],"text":"rts","a":65,"x":0,"y":0,"sp":251,"p":36,"interrupt":null}',
      '{"n":15,"pc":2075,"bytes":[96],"text":"rts","a":65,"x":0,"y":0,"sp":253,"p":36,"interrupt":null}',
      '58 58 0 [["$0810","start",46,12,0,79],["$081c","sub",12,3,1,21]] [["$0812",18,3],["$0816",8,3]] 0',
      '[{"start":2064,"end":2082}] true false [{"start":508,"end":510},{"start":2304,"end":2306}] 15',
      '0 0',
      '6 rts',
      '3 null $0810 0 ended 6',
      'restore: a state of this session is wanted (what its save() gave)',
      '[["script.asm",5,6,1],["script.asm",4,5,2],["script.asm",3,4,2],["script.asm",2,2,1]] [["start","script.asm",2]]',
      '{"why":"written","pc":2560,"line":null,"where":"$0a00","from":2437} true ended',
    ]);
  });

  it('the re-assembler\'s debugger: its breakpoints with their conditions, stops on access, watches, the stop at written code, and Debug from an address to another', () => {
    const debug = reasm({ marks: { breakpoints: [0x0812], conds: { 0x0812: { when: 'x == 1' } }, accessStops: [], watches: [0x0900] } });
    const r = run([
      'print(debug.project, debug.assembler, debug.machine, JSON.stringify(debug.breakpoints), JSON.stringify(debug.watches), JSON.stringify(debug.accessStops), debug.stopWritten);',
      'debug.addBreakpoint("sub", { when: "a != 0", every: 3 }); debug.addBreakpoint(0x0815); debug.setCondition("loop", null); debug.setCondition(0x0815, "y == 0");',
      'print(JSON.stringify(debug.breakpoints), debug.removeBreakpoint(0x0815), debug.removeBreakpoint(0x0999));',
      'debug.addAccessStop(0x0900, 0x0902, "access"); debug.addAccessStop(0xd020); debug.addAccessStop("loop", "access"); print(JSON.stringify(debug.accessStops), debug.removeAccessStop(0xd020));',
      'debug.addWatch(0x0901); debug.removeWatch(0x0900); print(JSON.stringify(debug.watches));',
      'debug.setStopWritten(true); print(debug.stopWritten);',
      'debug.open({ machine: "c64", from: "start", to: "sub" });',
      'for (const g of [() => debug.addBreakpoint("main.asm", 4), () => debug.setCondition(0x0999, "a == 1"), () => debug.addBreakpoint(0x0820, { when: "a ==" }), () => debug.addAccessStop(0x900, 0x900), () => debug.addAccessStop(0x900, 0x901, "run"), () => debug.addBreakpoint(0x0820, { when: x => 1 })]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 120)); }',
      // a session of the script's own does not take them: they are the app's
      'print(debug.start("start").breakpoints.length);',
    ], { debug });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'reassembler false memory [{"address":2066,"when":"x == 1","every":1}] [2304] [] false',
      '[{"address":2066,"when":null,"every":1},{"address":2069,"when":"y == 0","every":1},{"address":2076,"when":"a != 0","every":3}] true false',
      '[{"start":2066,"end":2067,"on":"access"},{"start":2304,"end":2306,"on":"access"},{"start":53280,"end":53281,"on":"write"}] true',
      '[2305]',
      'true',
      '"main.asm" is not a name of the program or a scratchpad',
      'debug.setCondition: there is no breakpoint at $0999: debug.addBreakpoint(address, { when, every }) sets one with its con',
      'debug.addBreakpoint: the condition "a ==" cannot be read: The condition ends where a value is expected',
      'debug.addAccessStop: the end ($0900) is not after the start ($0900): the end is the address after the last byte',
      'debug.addAccessStop: the app\'s debugger stops on "write", on "read", on "access" (read or written) or on "change" (after',
      'debug.addBreakpoint: when is an expression as text ("a == $20 && x > 2"): the app\'s debugger keeps it with the project',
      '0',
    ]);
    expect(r.debug).toEqual({
      marks: { breakpoints: [0x0812, 0x081c], conds: { 0x081c: { when: 'a != 0', every: 3 } }, accessStops: [{ start: 0x0812, end: 0x0813, on: 'access' }, { start: 0x0900, end: 0x0902, on: 'access' }], watches: [0x0901] },
      stopWritten: true, open: { go: false, machine: 'c64', from: 0x0810, to: 0x081c },
    });
    expect(debugRequestText(r.debug!)).toEqual([
      'breakpoints: $0812, $081c (when a != 0, every 3rd time)',
      'stops on access: $0812 (read or written), $0900-$0901 (read or written)',
      'watches: $0901',
      'Debug stops where the run jumps into code the program wrote',
      'Debug started, in the whole C64, from $0810, run to $081c',
    ]);
    // the list set whole (an address alone keeps its condition), all cleared
    const s = run(['debug.setBreakpoints([0x0812, { address: "sub", when: "a == 1" }, 0x0812]); print(JSON.stringify(debug.breakpoints), debug.clearBreakpoints(), debug.clearWatches(), debug.clearAccessStops());', 'debug.open({ go: true });'], { debug });
    expect([s.prints, s.debug, debugRequestText(s.debug!)]).toEqual([
      ['[{"address":2066,"when":"x == 1","every":1},{"address":2076,"when":"a == 1","every":1}] 2 1 0'],
      { marks: { breakpoints: [], conds: {}, accessStops: [], watches: [] }, open: { go: true } },
      ['breakpoints: none', 'Debug started, run to the first breakpoint'],
    ]);
    // an Assembler project: Debug run to a line; what is the re-assembler's says so
    const a = run(['debug.open({ to: { file: "main.asm", line: 3 } });', 'for (const g of [() => debug.open({ from: 0x0810 }), () => debug.addWatch(1), () => debug.open({ to: 0x0810 })]) try { g(); print("ok"); } catch (e) { print(e.message); }'], { debug: { breakpoints: [], machine: 'memory' } });
    expect([a.debug, debugRequestText(a.debug!), a.prints]).toEqual([{ open: { go: false, to: { file: 'main.asm', line: 3 } } }, ['Debug started, run to main.asm line 3'], [
      'debug.open: from (Debug from an address) is the re-assembler\'s: the Assembler\'s Debug starts the program as it is built',
      'debug.addWatch: this is the re-assembler\'s: an Assembler project\'s debugger has breakpoints on lines (debug.addBreakpoint(file, line))',
      'debug.open: to is a line of the sources in an Assembler project: { file: "main.asm", line: 12 }',
    ]]);
  });

  it('reads the app\'s debugger as it stands (debug.live) and says what it is to do next', () => {
    // with no debugger on: nothing to read, and what is asked still goes to the app (after debug.open())
    const off = run(['const l = debug.live; print(l.on, l.running, l.project, l.machine, l.pc, l.where, l.mem, l.trace().length, l.stack().length, l.profile(), l.screen(), String(l), JSON.stringify(debug.requests));', 'try { l.peek(0); } catch (e) { print(e.message); }', 'debug.open(); l.continue(); print(JSON.stringify(debug.requests));'], { debug: reasm() });
    expect(off.prints).toEqual([
      'false false reassembler null null null null 0 0 null null the app\'s debugger is not on []',
      'debug.live.peek: the app\'s debugger was not on when the script started (debug.live.on says so; debug.open() starts it)',
      '["Debug started, stopped at the program\'s first instruction","the debugger: continue"]',
    ]);
    expect(off.debug).toEqual({ open: { go: false }, commands: [{ do: 'continue' }] });
    expect(run(['print(debug.project, debug.live.on);', 'try { debug.live.step(); } catch (e) { print(e.message.slice(0, 60)); }']).prints).toEqual(['null false', 'debug.live: the app\'s debugger is not given to this run: it ']);

    // the re-assembler's Debug in memory, six instructions in
    const p = reasmDebugProgram(analyze(createProject({ name: 'p', files: [program] })), {}) as ReasmDebugProgram, m = reasmMachine(p);
    for (let i = 0; i < 6; i++) m.step();
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: { kind: 'listing', address: m.cpu.pc, at: m.cpu.pc }, line: null, where: 'loop + 4', hits: [[0x0812, 2]], has: ['p.prg'] });
    const r = run([
      'const l = debug.live; print(l.on, l.running, l.project, l.machine, hex(l.pc), l.a, l.x, l.y, hex(l.sp, 2), hex(l.p, 2), JSON.stringify(l.flags), l.cycles, l.instructions, l.seconds, l.ended);',
      'print(l.where, JSON.stringify(l.place), l.line, l.next, l.raster, l.port, l.io, l.peek(0x0900), hex(l.word("start")), Array.from(l.get("loop", 3)).join(), l.mem.length);',
      'print(JSON.stringify(l.stack()), JSON.stringify(l.calls()), JSON.stringify(l.hits), JSON.stringify(l.has), l.typed, l.tape, l.canFreeze, l.frozen, l.screen(), JSON.stringify(l.loads()));',
      'l.code("start", 2).forEach(x => print(x)); print(JSON.stringify(l.trace(2).map(x => [hex(x.pc), x.text, x.x])), JSON.stringify(l.coverage()), l.ran("loop"), l.ran("sub"), l.profile(), l.rasterTime(), JSON.stringify(l.findings()), String(l));',
      'l.step(); l.step(3); l.over(); l.out(); l.loop(); l.runTo("sub"); l.runToRaster(100); l.set("a", 5); l.set("pc", "start"); l.set("sp", 0xf0); l.poke(0x0900, [1, 2]); l.poke("loop", 0xea); l.resetProfile(); l.freeze(); l.continue(); l.pause(); l.stop();',
      'print(JSON.stringify(l.commands));',
      'for (const g of [() => l.runTo("main.asm", 3), () => l.set("q", 1), () => l.set("a", 256), () => l.step(0), () => l.runToRaster(400), () => l.poke(0xffff, [1, 2])]) try { g(); print("ok"); } catch (e) { print(e.message.slice(0, 120)); }',
    ], { debug: reasm({ live }) });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'true false reassembler memory $0816 0 1 0 $fd $24 {"n":false,"v":false,"b":false,"d":false,"i":true,"z":false,"c":false} 21 6 null null',
      'loop + 4 {"kind":"listing","address":2070,"at":2070} null bne loop null null null 2 $03a2 238,0,9 65536',
      '[{"addr":511,"value":255,"returnsTo":0,"by":"start"},{"addr":510,"value":255}] [] [{"address":2066,"hits":2}] ["p.prg"] null null false false null []',
      '$0810  a2 03     ldx #$03',
      '$0812  ee 00 09  inc $0900',
      '[["$0812","inc $0900",2],["$0815","dex",2]] [{"start":2064,"end":2072}] true false null null [] the re-assembler\'s debugger, memory only, stopped at loop + 4',
      '["step","step 3 instructions","step over","step out","run the loop to its end","run to $081c","run to raster line 100","A = $05","PC = $0810","SP = $f0","$0900 = $01 $02","$0812 = $ea","count the profile anew","press the freeze button","continue","pause","stop debugging"]',
      'debug.live.runTo: a file and a line are the Assembler\'s: this project\'s debugger runs to an address (or a name)',
      'debug.live.set: the registers are pc, a, x, y, sp and p (not "q")',
      'debug.live.set: a byte is 0 to 255 (not 256)',
      'debug.live.step: how many instructions, 1 to 100000 (not 0)',
      'debug.live.runToRaster: a raster line is 0 to 311 (not 400)',
      'debug.live.poke: 2 bytes from $ffff are not in memory',
    ]);
    expect(r.debug!.commands!.slice(0, 3)).toEqual([{ do: 'step', n: 1 }, { do: 'step', n: 3 }, { do: 'over' }]);
    expect(r.debug!.commands!.slice(5, 12)).toEqual([{ do: 'runTo', at: 0x081c }, { do: 'runToRaster', line: 100 }, { do: 'set', reg: 'a', value: 5 }, { do: 'set', reg: 'pc', value: 0x0810 }, { do: 'set', reg: 's', value: 0xf0 }, { do: 'poke', at: 0x0900, bytes: [1, 2] }, { do: 'poke', at: 0x0812, bytes: [0xea] }]);
    expect(debugRequestText(r.debug!)).toEqual(['the debugger: step, then step 3 instructions, then step over, then step out, then run the loop to its end, then run to $081c, then run to raster line 100, then A = $05, and 9 more']);
    // a run asks 64 things of it at most; the Assembler's runs to a line
    expect(run(['for (let i = 0; i < 65; i++) debug.live.step();'], { debug: reasm({ live }) }).error?.msg).toBe('RangeError: debug.live: a run asks 64 things of the app\'s debugger at most');
    // steps back: the debugger's Back, Back over and Back out; in memory only none can be taken
    const k = run(['const l = debug.live; print(l.canBack, l.canBackOut); l.back(); l.back(3); l.backOver(); l.backOut(); print(JSON.stringify(l.commands)); try { l.back(0); } catch (e) { print(e.message); }'], { debug: reasm({ live }) });
    expect([k.error, k.prints]).toEqual([undefined, ['false false', '["step back","step back 3 instructions","step back over","step back out"]', 'debug.live.back: how many instructions, 1 to 100000000 (not 0)']]);
    expect(k.debug).toEqual({ commands: [{ do: 'back', n: 1 }, { do: 'back', n: 3 }, { do: 'backOver' }, { do: 'backOut' }] });
    const a = run(['debug.live.runTo("main.asm", 6); debug.live.runTo(0x0812); print(debug.live.project);'], { debug: { breakpoints: [], machine: 'memory', live: { ...live, in: 'assembler' } } });
    expect([a.prints, a.debug]).toEqual([['assembler'], { commands: [{ do: 'runToLine', file: 'main.asm', line: 6 }, { do: 'runTo', at: 0x0812 }] }]);
  });
});

describe.skipIf(!roms)('the debugger in a JavaScript script: a whole C64 (VICE\'s ROMs)', () => {
  const A = analyze(createProject({ name: 'p', files: [program] }));
  const prog: ScriptDebugProgram = { insLen: A.insLen, basics: A.basics, entry: A.entry, blocks: A.blocks, relocs: A.relocs, files: A.files, project: {} };

  it('needs the ROMs', () => {
    expect(run(['debug.c64();']).error?.msg).toBe('Error: debug.c64: a whole C64 needs the ROM files of VICE (Settings → Toolchain): this run has none. debug.start(address) steps code in the script\'s memory without them');
  });

  it('starts the program as the app\'s Debug does and runs it: stepping, the app\'s breakpoints, the raster, the screen, what the run shows', () => {
    const r = run([
      'const d = debug.c64();',
      'print(d.machine, hex(d.pc), hex(d.entry), d.typed, d.where, JSON.stringify(d.place), d.next, d.port, JSON.stringify(d.raster), d.ended, d.stopped, d.disk, d.tape, d.canFreeze, d.frozen, JSON.stringify(d.breakpoints.map(b => hex(b.address))));',
      'let s = d.step(); print(s.why, hex(s.pc), s.where, s.raster, s.cycle, s.seconds > 0, d.x);',
      // the C64 is the script's own: what runs in it does not write the script's memory
      's = d.run(); print(s.why, s.where, d.x, d.peek(0x0900), mem[0x0900], d.ram[0x0900], JSON.stringify(d.calls()));',
      'print(d.out().why, hex(d.pc), d.a, d.peek(0x0901));',
      'd.trace(3).forEach(x => print(hex(x.pc), x.text, x.a, x.x));',
      'const p = d.profile(); print(p.own > 0, JSON.stringify(p.routines.map(x => [hex(x.address), x.name, x.cycles, x.calls])));',
      'print(JSON.stringify(d.coverage()), d.ran("sub"), d.ran(0x0900), JSON.stringify(d.written().filter(x => x.start >= 0x0800)), JSON.stringify(d.findings()));',
      // back at READY: two frames on, the screen; on to a raster line
      's = d.runFrames(2); print(s.why, d.seconds.toFixed(2), d.screen()[1], d.screen()[5], d.screen().length);',
      's = d.runToRaster(100); print(s.why, s.raster, d.raster.line, d.raster.cycle < 12);',
      'const pic = d.picture(), io = d.io; print(pic.width, pic.height, pic.pixels.length, pic.pixels[0], d.sprites().length, d.vicLines().length, hex(io.vic[0x20], 2), hex(io.vic[0x21], 2), io.colour.length, io.sid.length, hex(io.cia1.latchA), JSON.stringify(d.rasterTime().routines.map(x => [hex(x.addr), x.kind, x.source])));',
      'print(String(d).replace(/A .*$/, ""), d.loads().length, d.code(0x0810, 2).join(" / "), d.history(2).length, d.memory().length, Array.from(d.get(0xfffc, 2)).map(x => hex(x, 2)).join());',
      'screen.show(d);',
    ], { debug: reasm({ machine: 'c64', marks: { breakpoints: [0x081c], conds: {}, accessStops: [], watches: [] }, program: prog }), roms });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'c64 $0810 $0810 SYS2064 $0810 start {"kind":"listing","address":2064,"at":2064} ldx #$03 55 {"line":286,"cycle":55,"compare":311,"irq":false} null null false null false false ["$081c"]',
      'step $0812 $0812 loop 286 57 true 3',
      'breakpoint $081c sub 0 3 0 3 [{"from":2072,"to":2076,"returnsTo":2075,"by":"jsr","line":null,"name":"sub"}]',
      'step $081b 65 65',
      '$081c lda #$41 0 0',
      '$081e sta $0901 65 0',
      '$0821 rts 65 0',
      'true [["$0810","start",40,0],["$081c","sub",12,1]]',
      '[{"start":2064,"end":2075},{"start":2076,"end":2082}] true false [{"start":2304,"end":2306}] []',
      'cycles 0.04     **** COMMODORE 64 BASIC V2 **** READY. 25',
      'raster 100 100 true',
      '384 272 104448 14 0 312 $0e $06 1024 25 $4025 [["$ff48","irq","cia1"]]',
      'the whole C64 at $e5d4:  0 $0810  a2 03     ldx #$03 / $0812  ee 00 09  inc $0900 2 65536 $e2,$fc',
    ]);
  });

  it('starts where it is asked to; watches, stops on access, conditions with the raster, the joystick and the keyboard; a source of the script\'s own', () => {
    const r = run([
      'const e = debug.c64("sub", { breakpoints: false }); print(hex(e.pc), e.typed, e.breakpoints.length); e.watch(0x0901); let s = e.run(); print(s.why, hex(s.address), s.value, s.old, hex(s.by));',
      // a loop of the script's own poked into the C64
      'e.clear(); e.stopOnAccess(0xd020, "write"); e.pc = 0x0900; e.poke(0x0900, [0xee, 0x20, 0xd0, 0x4c, 0x00, 0x09]); s = e.run(); print(s.why, hex(s.address), s.how, e.next, JSON.stringify(e.place));',
      'e.clear(); e.breakAt(0x0903, { when: "raster == 50", every: 2 }); s = e.run(); print(s.why, s.raster, s.hits, e.breakpoints[0].when, JSON.stringify(e.loopAt));',
      'e.clear(); const t0 = e.seconds; s = e.runSeconds(0.1); print(s.why, Math.abs(s.seconds - t0 - 0.1) < 0.001); s = e.run(1000); print(s.why, s.cycles >= 1000, e.ended);',
      // the joystick in port 2 and a key, read by code with the interrupts off
      'e.poke(0x0900, [0x78, 0xa9, 0x7f, 0x8d, 0x00, 0xdc, 0xad, 0x00, 0xdc, 0x8d, 0x20, 0x09, 0xad, 0x01, 0xdc, 0x8d, 0x21, 0x09, 0x4c, 0x06, 0x09]); e.pc = 0x0900;',
      'e.joystick(2, "fire left"); e.keys(["SPACE"]); e.runFor(200); print(hex(e.peek(0x0920), 2), hex(e.peek(0x0921), 2)); e.joystick(2, { up: true }); e.keys(); e.runFor(200); print(hex(e.peek(0x0920), 2), hex(e.peek(0x0921), 2)); e.joystick(2, 0);',
      's = e.press("A", 1); print(s.why, hex(e.peek(0x0921), 2), e.type("run\\r"), e.ram[0xc6]);',
      'for (const g of [() => debug.c64(0x4000), () => e.keys(["NOPE"]), () => e.joystick(3, 1), () => e.joystick(1, "jump"), () => e.runTo("main.asm", 3), () => e.insertDisk(5), () => debug.c64({ disk: 5 }), () => e.runToRaster(312)]) try { g(); print("ok"); } catch (x) { print(x.message.slice(0, 60)); }',
      // a source of the script's own: its lines, a breakpoint on one
      'const c = debug.c64(assembler.assemble("* = $c000\\nstart: ldy #2\\nagain: dey\\n bne again\\n rts\\n")); print(hex(c.pc), c.typed, JSON.stringify(c.line), c.breakAt("script.asm", 4), c.run().why, JSON.stringify(c.line), c.y, c.remove(1), c.runTo("script.asm", 5).why, JSON.stringify(c.profile().lines.map(x => [x.line, x.cycles])));',
    ], { debug: reasm({ machine: 'c64', program: prog }), roms });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '$081c SYS2076 0',
      'watch $0901 65 0 $081e',
      'access $d020 read and write inc $d020 {"kind":"live","address":2304,"at":2304}',
      'breakpoint 50 1 raster == 50 {"from":2304,"at":2307,"end":2310}',
      'cycles true',
      'limit true null',
      '$6b $ef',
      '$7e $ff',
      'cycles $ff 4 4',
      'debug.c64: $4000 is not in the program\'s bytes: a run starts',
      'keys: "NOPE" is no key of the C64\'s keyboard (its keys: 0 1 ',
      'joystick: the port is 1 or 2 (not 3)',
      'joystick: "jump" is none of up, down, left, right, fire',
      'runTo: a file and a line need the source the program was ass',
      'insertDisk: a disk image\'s bytes are wanted (a Uint8Array), ',
      'debug.c64: disk is an image\'s bytes (a Uint8Array), or false',
      'runToRaster: a raster line is 0 to 311 (not 312)',
      '$c000 SYS49152 {"file":"script.asm","line":2} 1 breakpoint {"file":"script.asm","line":4} 1 true reached [[4,5],[3,4],[2,2]]',
    ]);
  });

  it('runs the files as the script\'s memory has them when the app gave no analysis, and the Assembler project\'s program with its breakpoints', () => {
    const r = run(['mem[0x0811] = 5; const d = debug.c64(); print(hex(d.pc), d.typed, JSON.stringify(d.place)); d.step(); print(d.x, JSON.stringify(d.findings()), d.breakpoints.length);'], { roms });
    expect([r.error, r.prints]).toEqual([undefined, ['$0810 SYS2064 {"kind":"listing","address":2064,"at":2064}', '5 [] 0']]);
    const a = run([
      'const d = debug.c64(); print(hex(d.pc), d.typed, JSON.stringify(d.line), JSON.stringify(d.breakpoints.map(b => [b.file, b.line, hex(b.address)])));',
      'let s = d.run(); print(s.why, JSON.stringify(s.line), s.where, d.x);',
      'd.clear(); print(d.runTo("main.asm", 13).why, d.next, d.peek("counter"), JSON.stringify(d.calls().map(c => [hex(c.from), c.name, c.line.line])));',
      'const at = debug.c64("sub"); print(hex(at.pc), at.typed);',
    ], { assembler: project(), debug: { breakpoints: [{ file: 'main.asm', line: 6 }], machine: 'c64' }, roms });
    expect([a.error, a.prints]).toEqual([undefined, [
      '$0810 RUN {"file":"main.asm","line":4} [["main.asm",6,"$0812"]]',
      'breakpoint {"file":"main.asm","line":6} $0812 loop (main.asm line 6) 3',
      'reached sta result 3 [["$0818","sub",9]]',
      '$081c SYS2076',
    ]]);
  });

  it('the app\'s debugger in the whole C64 as a script reads it: the raster, $01, the chips, the screen', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmC64(p, { roms: roms! });
    m.runUntil(null, 4);
    const live = debugLiveData(m, { in: 'reassembler', running: true, place: null, line: null, where: 'loop', name: () => null });
    const r = run(['const l = debug.live; print(l.on, l.running, l.machine, hex(l.pc), l.x, l.seconds > 0, JSON.stringify(l.raster), l.port, hex(l.io.vic[0x20], 2), l.io.cia1.mask, l.typed, l.screen()[5], l.trace(1)[0].text, l.rasterTime().routines.length, l.canFreeze, JSON.stringify(l.tape), l.next);'], { debug: reasm({ machine: 'c64', live }) });
    expect([r.error, r.prints]).toEqual([undefined, ['true true c64 $0812 2 true {"line":287,"cycle":5,"compare":311,"irq":false} 55 $0e 1 SYS2064 READY. bne loop 0 false null inc $0900']]);
    // with the run's past kept a step back can be taken; in the routine the program called, one out of it too
    const canBack = (x: typeof m) => run(['print(debug.live.canBack, debug.live.canBackOut);'], { debug: reasm({ machine: 'c64', live: debugLiveData(x, { in: 'reassembler', running: false, place: null, line: null, where: '', name: () => null }) }), roms }).prints;
    expect(canBack(m)).toEqual(['false false']);
    const b = reasmC64(p, { roms: roms! });
    b.keepPast(true);
    expect(canBack(b)).toEqual(['false false']);
    b.runUntil(null, 4);
    expect(canBack(b)).toEqual(['true false']);
    b.runUntil(x => x.cpu.pc === 0x081e, 100);
    expect([b.cpu.pc, canBack(b)]).toEqual([0x081e, ['true true']]);
  });

  it('steps back in a whole C64 of the script\'s own: back(n), over a routine that returned, out to the JSR that called one; a register set by hand, an ended run, and none with rewind off', () => {
    const r = run([
      'const d = debug.c64(null, { breakpoints: false });',
      // where the program starts is as far back as it goes
      'print(d.rewind, d.canBack, d.canBackOut, JSON.stringify(d.back()));',
      'd.step(3); let s = d.back(); print(s.why, s.steps, hex(s.pc), d.x, d.peek(0x0900), d.instructions, d.canBack, JSON.stringify(d.stopped) === JSON.stringify(s));',
      's = d.back(5); print(s.steps, hex(d.pc), d.x, d.peek(0x0900), d.canBack);',
      // out of the routine: to its JSR; the main line was called before the past kept
      'd.runTo("sub"); d.step(); print(hex(d.pc), d.canBackOut); s = d.backOut(); print(s.steps, hex(d.pc), d.canBackOut, d.backOut().steps);',
      // over the JSR and back over all of it
      'd.over(); print(hex(d.pc), d.a, d.peek(0x0901)); s = d.backOver(); print(s.steps, hex(d.pc), d.a, d.peek(0x0901));',
      // a register set by hand is in the past: where it was set the machine has it, before that not, and the run made again runs with it
      'd.step(2); d.a = 7; d.step(); print(hex(d.pc), d.a); d.back(); print(hex(d.pc), d.a); d.back(); print(hex(d.pc), d.a); d.step(2); print(hex(d.pc), d.a, d.peek(0x0901));',
      // typed keys too: READY again, a key typed, on, and back to before it; a long way back at once
      'd.runSeconds(1); const n0 = d.instructions; const row = () => d.screen().filter(x => x).pop(); d.type("A"); d.runFrames(3); print(row()); s = d.back(d.instructions - n0); print(s.steps > 1000, d.instructions === n0, d.peek(0xc6), row()); d.runFrames(3); print(row());',
      's = d.back(100000000); print(d.instructions, hex(d.pc), d.x, d.canBack, s.steps > 20000);',
      // no past kept: none can be taken, and back() says why
      'const n = debug.c64(null, { breakpoints: false, rewind: false }); n.step(3); print(n.rewind, n.canBack, n.canBackOut); for (const g of [() => n.back(), () => n.backOver(), () => n.backOut(), () => d.back(0)]) try { g(); } catch (e) { print(e.message); }',
      // a run that ended goes back to before its end
      'const c = debug.c64(assembler.assemble("* = $c000\\nstart: lda #1\\n ldx #2\\n .byte $02\\n")); s = c.run(); print(s.why, c.ended, hex(c.pc), c.canBack); s = c.back(2); print(s.why, s.steps, c.ended, hex(c.pc), c.x, s.ended); print(c.run().why, c.ended, c.x);',
    ], { debug: reasm({ machine: 'c64', program: prog }), roms });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'true false false {"why":"back","pc":2064,"line":null,"where":"$0810 start","raster":286,"cycle":55,"seconds":0,"steps":0}',
      'back 1 $0815 3 1 2 true true',
      '2 $0810 0 0 false',
      '$081e true',
      '2 $0818 false 0',
      '$081b 65 65',
      '4 $0818 0 0',
      '$0821 7',
      '$081e 7',
      '$081c 0',
      '$0821 7 7',
      'A',
      // (back where the key was typed: it is in the keyboard buffer, not on the screen yet)
      'true true 1 READY.',
      'A',
      '0 $0810 0 false true',
      'false false false',
      'back: this session keeps no past: debug.c64(…, { rewind: false }) started it so (rewind says so first)',
      'backOver: this session keeps no past: debug.c64(…, { rewind: false }) started it so (rewind says so first)',
      'backOut: this session keeps no past: debug.c64(…, { rewind: false }) started it so (rewind says so first)',
      'back: how many instructions, 1 or more (not 0)',
      'ended jam $c004 true',
      'back 2 null $c002 0 undefined',
      'ended jam 2',
    ]);
  });
});
