/* Snapshots for a script (spec 10.3, Snapshots i skript): a session of the script's own kept as it stands and set back
 * to (its memory; a whole C64), a snapshot read afterwards and compared, and the app's debugger's snapshots: read as
 * they stood, and what the script asks it to do with them. */
import { describe, expect, it } from 'vitest';
import { analyze, createProject, debugCommandText, debugRequestText, isSnapshotCommand, reasmC64, reasmDebugProgram, runJs, runPy, snapshotInfo, type ReasmDebugProgram, type ScriptDebugData, type ScriptDebugProgram, type ScriptDebugSnap, type ScriptEnv, type UserScript } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';

const roms = findC64Roms();

const program = fromSource('p.prg', ['.pc = $0810', 'start: ldx #3', 'loop: inc $0900', ' dex', ' bne loop', ' jsr sub', ' rts', 'sub: lda #$41', ' sta $0901', ' rts'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['loop', 0x0812], ['sub', 0x081c]]) };
const js = (lines: string[]): UserScript => ({ id: 's', name: 's', lang: 'kickass', code: 'js', source: lines.join('\n'), pads: [] });
const run = (lines: string[], o: { debug?: ScriptDebugData | null; roms?: typeof roms } = {}) => runJs(env, js(lines), o);
const reasm = (more: Partial<ScriptDebugData> = {}): ScriptDebugData => ({ kind: 'reassembler', breakpoints: [], machine: 'c64', marks: { breakpoints: [], conds: {}, accessStops: [], watches: [] }, stopWritten: false, live: null, ...more });

describe('snapshots in a script: a session in the script\'s memory', () => {
  it('keeps the session as it stands with a name, reads it afterwards, compares it, and sets the session back to it', () => {
    const r = run([
      'const d = debug.start("start");',
      'print(d.snapshots.length, d.snapshot(), d.removeSnapshot("none"));',
      'd.step(2); const a = d.takeSnapshot("one round");',
      'print(a.name, a.where, hex(a.pc), a.x, a.a, hex(a.sp, 2), a.instructions, a.cycles, a.seconds, a.raster, a.port, a.io, a.screen(), a.picture(), a.earlier, JSON.stringify(a.flags), a.mem.length, a.peek(0x0900), a.peek("start"), hex(a.word("start")), Array.from(a.get(0x0810, 2)).join(), String(a));',
      // the run goes on; the snapshot stays as it was
      'd.run(); print(d.ended, mem[0x0900], mem[0x0901], a.peek(0x0900), a.peek(0x0901));',
      // what is not the same: as ranges, against the session now, the script\'s memory, and within a part of it
      'print(JSON.stringify(a.diff(d)), JSON.stringify(a.diff(mem, 0x0900, 0x0902)), JSON.stringify(a.diff(mem, 0x0901, 0x0902)), JSON.stringify(a.diff(a)), a.diff(mem, 0x0200, 0x0800).length);',
      // back to it: the memory, the registers and the counts; and on again, the same run
      'let s = d.restoreSnapshot(a); print(JSON.stringify(s), d.x, mem[0x0900], mem[0x0901], d.ended, d.instructions, d.cycles === a.cycles, JSON.stringify(d.stopped) === JSON.stringify(s));',
      'd.run(); print(d.ended, mem[0x0900], d.a);',
      // more of them: by name, the one taken last, their order; a name taken again takes the place of the one that had it
      'd.restoreSnapshot("one round"); d.step(3); const b = d.takeSnapshot(); const c = d.takeSnapshot();',
      'print(d.snapshots.map(x => x.name).join(), d.snapshot() === c, d.snapshot("Snapshot 1") === b, d.snapshot("nope"), b.x, JSON.stringify(a.diff(b)));',
      'd.step(); const a2 = d.takeSnapshot("  one   round "); print(d.snapshots.map(x => x.name).join(), d.snapshot("one round") === a2, a2.x, d.snapshots.includes(a));',
      'print(d.restoreSnapshot().snapshot, d.restoreSnapshot(b).snapshot, d.x, d.removeSnapshot(b), d.removeSnapshot(b), d.snapshots.length, d.clearSnapshots(), d.snapshots.length, d.takeSnapshot().name);',
      // what is refused
      'const other = debug.start("sub"), o = other.takeSnapshot("x");',
      'for (const g of [() => other.restoreSnapshot(a), () => d.restoreSnapshot("gone"), () => debug.start("sub").restoreSnapshot(), () => d.takeSnapshot(5), () => d.removeSnapshot(), () => a.diff(5), () => a.diff(mem, 0x0900, 0x0900), () => a.get(0xffff, 2)]) try { g(); print("ok"); } catch (e) { print(e.constructor.name + ": " + e.message); }',
      'for (let i = 0; i < 31; i++) other.takeSnapshot("n" + i); try { other.takeSnapshot("one more"); } catch (e) { print(e.message); } print(other.takeSnapshot("n3").name, other.snapshots.length, o.name);',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '0 null false',
      'one round $0815 $0815 3 0 $fd 2 8 null null null null null null false {"n":false,"v":false,"b":false,"d":false,"i":true,"z":false,"c":false} 65536 1 162 $03a2 162,3 the snapshot "one round", $0815: A $00 X $03 Y $00 SP $fd P $24',
      'rts 3 65 1 0',
      // (the stack too: the JSR's return address)
      '[{"start":508,"end":510},{"start":2304,"end":2306}] [{"start":2304,"end":2306}] [{"start":2305,"end":2306}] [] 0',
      '{"why":"snapshot","pc":2069,"line":null,"where":"$0815","snapshot":"one round"} 3 1 0 null 2 true true',
      'rts 3 65',
      'one round,Snapshot 1,Snapshot 2 true true null 2 [{"start":2304,"end":2305}]',
      'Snapshot 1,Snapshot 2,one round true 1 false',
      'one round Snapshot 1 2 true false 2 2 0 Snapshot 3',
      'RangeError: restoreSnapshot: a snapshot of this session is wanted (what its takeSnapshot() gave), or a snapshot\'s name',
      'RangeError: restoreSnapshot: this session has no snapshot named "gone" (it has "Snapshot 3")',
      'Error: restoreSnapshot: no snapshot is taken yet: takeSnapshot() takes one',
      'TypeError: takeSnapshot: a snapshot\'s name is a text (not 5)',
      'TypeError: removeSnapshot: which snapshot is wanted: a snapshot, or its name (clearSnapshots() lets all of them go)',
      'TypeError: diff: what to compare with is wanted: another snapshot, a session, debug.live, or bytes (mem)',
      'RangeError: diff: the end ($0900) is not after the start ($0900): the end is the address after the last byte',
      'RangeError: get: 2 bytes from $ffff are not in memory',
      'takeSnapshot: a session keeps 32 snapshots at most: removeSnapshot(which) lets one go, and a name taken again takes the place of the one that had it',
      'n3 32 x',
    ]);
    expect(r.debug).toBeUndefined();
  });
});

describe('snapshots in a script: the app\'s debugger\'s', () => {
  const info = (pc: number, x: number, at900: number): Omit<ScriptDebugSnap, 'id' | 'name' | 'time' | 'where' | 'earlier'> => {
    const mem = new Uint8Array(0x10000); mem[0x0900] = at900; mem[1] = 0x37;
    return { regs: { pc, a: 0, x, y: 0, s: 0xf6, p: 0x24 }, cycles: 1000 * x, instructions: 400 * x, seconds: x / 50, raster: { line: 100 + x, cycle: 7 }, port: 0x37, mem, io: null, screen: ['', 'READY.'], picture: { width: 2, height: 1, pixels: Uint8Array.of(14, 6) } };
  };
  const snapshots: ScriptDebugSnap[] = [
    { ...info(0x0812, 3, 0), id: 4, name: 'Snapshot 1', time: '0.06 s', where: '$0812 loop', earlier: true },
    { ...info(0x0815, 2, 1), id: 7, name: 'in the loop', time: '0.04 s', where: '$0815 loop+3', earlier: false },
  ];

  it('are read as they stood when the script started: in the order taken, by name, the one taken last; each as a session\'s', () => {
    const r = run([
      'const l = debug.live, [a, b] = l.snapshots;',
      'print(l.on, l.snapshots.length, a.name, a.where, a.earlier, b.name, b.earlier, hex(b.pc), b.x, hex(b.sp, 2), b.seconds, JSON.stringify(b.raster), b.port, b.cycles, b.instructions, b.screen()[1], JSON.stringify(Array.from(b.picture().pixels)), b.io);',
      'print(l.snapshot() === b, l.snapshot("Snapshot 1") === a, l.snapshot("nope"), l.snapshot(a) === a, JSON.stringify(a.diff(b)), JSON.stringify(b.diff(mem, 0x0900, 0x0a00)), b.peek(0x0900), String(b));',
    ], { debug: reasm({ snapshots }) });
    expect([r.error, r.prints]).toEqual([undefined, [
      'false 2 Snapshot 1 $0812 loop true in the loop false $0815 2 $f6 0.04 {"line":102,"cycle":7} 55 2000 800 READY. [14,6] null',
      'true true null true [{"start":2304,"end":2305}] [{"start":2304,"end":2305}] 1 the snapshot "in the loop" at 0.04 s, $0815 loop+3: A $00 X $02 Y $00 SP $f6 P $24',
    ]]);
    expect(r.debug).toBeUndefined();
    // a run that is not given them has none
    expect(run(['print(debug.live.snapshots.length, debug.live.snapshot());'], { debug: reasm() }).prints).toEqual(['0 null']);
  });

  it('are asked for with the rest of what the debugger is asked to do: one taken, the C64 set back to one, a name, one or all let go', () => {
    const r = run([
      'const l = debug.live, [a, b] = l.snapshots;',
      'l.takeSnapshot(); l.takeSnapshot("  before  the boss "); l.runTo("sub"); l.takeSnapshot("at sub");',
      'l.restoreSnapshot(); l.restoreSnapshot("at sub"); l.restoreSnapshot(a); l.renameSnapshot(b, "kept"); l.renameSnapshot("at sub", "the call"); l.removeSnapshot(a); l.removeSnapshot("kept"); l.clearSnapshots();',
      'print(JSON.stringify(l.commands));',
      'for (const g of [() => l.takeSnapshot(5), () => l.restoreSnapshot(5), () => l.restoreSnapshot({}), () => l.renameSnapshot(a), () => l.renameSnapshot(a, " "), () => l.removeSnapshot(), () => l.removeSnapshot("")]) try { g(); print("ok"); } catch (e) { print(e.constructor.name + ": " + e.message); }',
    ], { debug: reasm({ snapshots }) });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '["take a snapshot","take the snapshot \\"before the boss\\"","run to $081c","take the snapshot \\"at sub\\"","set the C64 back to the snapshot taken last","set the C64 back to the snapshot \\"at sub\\"","set the C64 back to the snapshot \\"Snapshot 1\\"","name the snapshot \\"in the loop\\" \\"kept\\"","name the snapshot \\"at sub\\" \\"the call\\"","let the snapshot \\"Snapshot 1\\" go","let the snapshot \\"kept\\" go","let every snapshot go"]',
      'TypeError: debug.live.takeSnapshot: a snapshot\'s name is a text (not 5)',
      'TypeError: debug.live.restoreSnapshot: which snapshot is wanted: one of debug.live.snapshots, or a snapshot\'s name',
      'TypeError: debug.live.restoreSnapshot: which snapshot is wanted: one of debug.live.snapshots, or a snapshot\'s name',
      'TypeError: debug.live.renameSnapshot: the new name is wanted, a text: renameSnapshot(which, "before the boss")',
      'TypeError: debug.live.renameSnapshot: the new name is wanted, a text: renameSnapshot(which, "before the boss")',
      'TypeError: debug.live.removeSnapshot: which snapshot is wanted: one of debug.live.snapshots, or a snapshot\'s name',
      'TypeError: debug.live.removeSnapshot: which snapshot is wanted: one of debug.live.snapshots, or a snapshot\'s name',
    ]);
    expect(r.debug).toEqual({ commands: [
      { do: 'snapshot' }, { do: 'snapshot', name: 'before the boss' }, { do: 'runTo', at: 0x081c }, { do: 'snapshot', name: 'at sub' },
      { do: 'toSnapshot' }, { do: 'toSnapshot', name: 'at sub' }, { do: 'toSnapshot', id: 4, name: 'Snapshot 1' },
      { do: 'nameSnapshot', id: 7, name: 'in the loop', to: 'kept' }, { do: 'nameSnapshot', name: 'at sub', to: 'the call' },
      { do: 'dropSnapshot', id: 4, name: 'Snapshot 1' }, { do: 'dropSnapshot', name: 'kept' }, { do: 'clearSnapshots' },
    ] });
    expect(r.debug!.commands!.map(isSnapshotCommand)).toEqual([true, true, false, true, true, true, true, true, true, true, true, true]);
    expect(debugRequestText({ commands: [{ do: 'snapshot', name: 'a' }, { do: 'toSnapshot' }] })).toEqual(['the debugger: take the snapshot "a", then set the C64 back to the snapshot taken last']);
    expect(debugCommandText({ do: 'clearSnapshots' })).toBe('let every snapshot go');
    // a run that is not given the app's debugger cannot ask it
    expect(run(['debug.live.takeSnapshot();']).error?.msg).toMatch(/^Error: debug\.live: the app's debugger is not given to this run/);
  });

  it('in Python: the same, in its own spelling', async () => {
    await loadPython();
    const r = runPy(env, { id: 's', name: 's', lang: 'kickass', code: 'py', source: [
      'l = debug.live',
      'a, b = l.snapshots',
      'print(len(l.snapshots), a.name, b.earlier, hex(b.pc), b.peek(0x0900), l.snapshot("Snapshot 1") == a, l.snapshot("nope"), [(x.start, x.end) for x in a.diff(b)])',
      'l.take_snapshot("from python"); l.restore_snapshot(b); l.rename_snapshot(a, "first"); l.remove_snapshot("first"); l.clear_snapshots()',
      'd = debug.start("start"); d.step(2); s = d.take_snapshot("here"); d.run(); print(s.x, mem[0x0900], d.restore_snapshot("here").why, mem[0x0900], [x.name for x in d.snapshots], d.remove_snapshot(s), d.clear_snapshots())',
    ].join('\n'), pads: [] }, { debug: reasm({ snapshots }) });
    expect([r.error, r.prints]).toEqual([undefined, ['2 Snapshot 1 False 0x815 1 True None [(2304, 2305)]', '3 3 snapshot 1 [\'here\'] True 0']]);
    expect(r.debug).toEqual({ commands: [{ do: 'snapshot', name: 'from python' }, { do: 'toSnapshot', id: 7, name: 'in the loop' }, { do: 'nameSnapshot', id: 4, name: 'Snapshot 1', to: 'first' }, { do: 'dropSnapshot', name: 'first' }, { do: 'clearSnapshots' }] });
  });
});

describe.skipIf(!roms)('snapshots in a script: a whole C64 (VICE\'s ROMs)', () => {
  const A = analyze(createProject({ name: 'p', files: [program] }));
  const prog: ScriptDebugProgram = { insLen: A.insLen, basics: A.basics, entry: A.entry, blocks: A.blocks, relocs: A.relocs, files: A.files, project: {} };

  it('keeps the whole C64 as it stands and sets it back to it: the CPU, memory, the raster, the screen; a new run from it, or within the run recorded', () => {
    const r = run([
      'const d = debug.c64(null, { breakpoints: false });',
      'd.step(2); const a = d.takeSnapshot("one round");',
      'print(a.name, a.where, hex(a.pc), a.x, a.instructions, a.cycles === d.cycles, a.seconds === d.seconds, JSON.stringify(a.raster) === JSON.stringify({ line: d.raster.line, cycle: d.raster.cycle }), a.port, a.peek(0x0900), a.mem.length, a.screen().length, a.picture().pixels.length, hex(a.io.vic[0x20], 2), a.earlier);',
      // on to READY, a key typed: the snapshot is as it was, and says what the run changed since
      'd.runSeconds(1); d.type("A"); d.runFrames(3); const row = () => d.screen().filter(x => x).pop();',
      'print(row(), d.peek(0x0900), d.peek(0x0901), a.peek(0x0900), a.peek(0x0901), JSON.stringify(a.diff(d, 0x0900, 0x0902)), JSON.stringify(a.diff(d.memory(), 0x0900, 0x0902)), a.screen().filter(x => x).pop() === row());',
      // back to it: a new run from there. The key typed after it is not typed again, and a step back goes no further
      'let s = d.restoreSnapshot(a); print(s.why, s.snapshot, s.how, hex(s.pc), d.x, d.peek(0x0900), d.peek(0x0901), d.instructions, d.cycles === a.cycles, d.raster.line === a.raster.line, d.canBack, JSON.stringify(d.stopped) === JSON.stringify(s));',
      'd.runSeconds(1); d.runFrames(3); print(row(), d.peek(0x0900), d.peek(0x0901));',
      // two tries from the same moment: each its own run
      'd.restoreSnapshot("one round"); d.poke(0x0811, 9); d.x = 9; d.step(); const t1 = d.x; d.restoreSnapshot(); d.step(); print(t1, d.x, d.peek(0x0811), d.snapshots.length);',
      // replay: within the run recorded, what was done after the snapshot is done again
      'const b = d.takeSnapshot("b"); d.runSeconds(1); d.type("B"); d.runFrames(3); print(row()); s = d.restoreSnapshot(b, { replay: true }); print(s.how, d.canBack, d.instructions === b.instructions); d.runSeconds(1); d.runFrames(3); print(row());',
      // the names, and what is refused
      'print(d.snapshots.map(x => x.name).join(), d.snapshot() === b, d.removeSnapshot("one round"), d.snapshots.length, d.clearSnapshots());',
      'const e = debug.c64(null, { breakpoints: false, rewind: false }); const k = e.takeSnapshot(); e.step(3); print(e.restoreSnapshot().how, e.instructions, e.canBack, k.name); try { d.restoreSnapshot(k); } catch (x) { print(x.message); }',
    ], { debug: reasm({ program: prog }), roms });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'one round $0815 $0815 3 2 true true true 55 1 65536 25 104448 $0e false',
      'A 3 65 1 0 [{"start":2304,"end":2306}] [{"start":2304,"end":2306}] false',
      'snapshot one round new $0815 3 1 0 2 true true false true',
      'READY. 3 65',
      '8 2 3 1',
      'B',
      'line true true',
      'B',
      'one round,b true true 1 1',
      'new 0 false Snapshot 1',
      'restoreSnapshot: a snapshot of this session is wanted (what its takeSnapshot() gave), or a snapshot\'s name',
    ]);
  });

  it('a whole C64 as a snapshot of the app\'s tells it (snapshotInfo): what a script is given of one', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmC64(p, { roms: roms! });
    m.runUntil(null, 4);
    const i = snapshotInfo(m), at = m.cpu.pc;
    m.runUntil(null, 40);
    const r = run(['const s = debug.live.snapshot(); print(s.name, hex(s.pc), s.x, s.peek(0x0900), s.seconds > 0, s.raster.line, s.port, s.screen()[5], s.picture().width, s.picture().height, hex(s.io.vic[0x21], 2), s.earlier, JSON.stringify(s.diff(mem, 0x0900, 0x0901)));'],
      { debug: reasm({ snapshots: [{ ...i, id: 1, name: 'Snapshot 1', time: '0.00 s', where: '$0812 loop', earlier: false }] }) });
    expect([at, r.error, r.prints]).toEqual([0x0812, undefined, ['Snapshot 1 $0812 2 1 true 287 55 READY. 384 272 $06 false [{"start":2304,"end":2305}]']]);
  });
});
