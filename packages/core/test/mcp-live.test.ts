/* The tools of an AI client that run the program and work on an Assembler project's files (spec 13.11, mcp-live.ts):
 * the debugger as it is read, debug's actions as the requests a script's run leaves, the C64's screen with its
 * picture, an Assembler project's files read, checked and changed as a plan, and a build's answer. */
import { describe, expect, it } from 'vitest';
import {
  analyze, createProject, debugLiveData, MCP_LIMITS, MCP_LIVE_TOOLS, MCP_READ_ONLY, MCP_TOOLS, mcpAsmCheck, mcpAsmRead, mcpAsmWriteAnswer, mcpAsmWritePlan, mcpBreakpointsOf, mcpBuildAnswer,
  mcpDebugAnswer, mcpDebugPlan, mcpDebuggerText, mcpNames, mcpRead, mcpScreen, mcpTool, mcpWriteCheck, mcpWriteLine, reasmC64, reasmDebugProgram, reasmMachine, render,
  type McpAsmWritePlan, type McpDebugCtx, type McpDebugInfo, type McpDebugPlan, type ReasmDebugProgram, type ScriptAssemblerData, type ScriptDebugMarks,
} from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';

const roms = findC64Roms();
const program = fromSource('p.prg', ['.pc = $0810', 'start: ldx #3', 'loop: inc $0900', ' dex', ' bne loop', ' jsr sub', ' rts', 'sub: lda #$41', ' sta $0901', ' rts'].join('\n'));
const project = createProject({ name: 'p', files: [program] }), A = analyze(project), R = render(A, project);
const names = mcpNames({ project, A, R, S: A.S });
const marks = (m: Partial<ScriptDebugMarks> = {}): ScriptDebugMarks => ({ breakpoints: [], conds: {}, accessStops: [], watches: [], ...m });
const off = (more: Partial<McpDebugInfo> = {}): McpDebugInfo => ({ in: 'reassembler', machine: 'memory', live: null, names, breakpoints: [], ...more });
const reasm = (more: Partial<McpDebugCtx> = {}): McpDebugCtx => ({ in: 'reassembler', names, marks: marks(), ...more });
const planOf = (ctx: McpDebugCtx, args: unknown): McpDebugPlan => { const p = mcpDebugPlan(ctx, args); if ('error' in p) throw new Error(p.error); return p; };
const refusedPlan = (ctx: McpDebugCtx, args: unknown): string => { const p = mcpDebugPlan(ctx, args); if (!('error' in p)) throw new Error('planned'); return p.error; };

const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:', '    ldx #3', 'loop:', '    inc counter', '    dex', '    bne loop', '    rts', 'counter: .byte 0', ''].join('\n');
const asm = (more: Partial<ScriptAssemblerData> = {}): ScriptAssemblerData => {
  const files = { 'main.asm': MAIN, 'notes.txt': 'one\r\ntwo\r\nthree\r\n', 'gfx/logo.bin': new Uint8Array([1, 2, 3, 4]), ...(more.files ?? {}) };
  return { name: 'demo', lang: 'kickass', main: 'main.asm', args: [], paths: Object.entries(files).map(([path, t]) => ({ path, size: t.length })), outside: {}, caret: null, selection: null, ...more, files };
};
const writePlan = (args: unknown, d = asm()): McpAsmWritePlan => { const p = mcpAsmWritePlan(d, true, args); if ('error' in p) throw new Error(p.error); return p; };
const noWrite = (args: unknown, d: ScriptAssemblerData | null = asm(), isAsm = true): string => { const p = mcpAsmWritePlan(d, isAsm, args); if (!('error' in p)) throw new Error('planned'); return p.error; };

describe('the MCP tools that run the program and write an Assembler project', () => {
  it('are seven after the nine that read and annotate: two act, one writes, and each schema takes nothing it does not name', () => {
    expect(MCP_LIVE_TOOLS.map(t => t.name)).toEqual(['debugger_state', 'debug', 'screen', 'asm_read', 'asm_check', 'asm_write', 'build_run']);
    expect(MCP_TOOLS.slice(9, 16)).toEqual(MCP_LIVE_TOOLS);
    expect(MCP_TOOLS.filter(t => t.write).map(t => t.name)).toEqual(['annotate', 'asm_write', 'run_script', 'library_add', 'script_block', 'tracker_edit', 'tracker_file', 'paint_draw', 'paint_edit', 'paint_file']);
    expect(MCP_TOOLS.filter(t => t.act).map(t => t.name)).toEqual(['debug', 'build_run', 'run_script', 'tracker_play', 'paint_play']);
    for (const t of MCP_LIVE_TOOLS) {
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      expect(t.description.length).toBeGreaterThan(60);
      expect(mcpTool(t.name)).toBe(t);
    }
    // an action and an edit take nothing they do not name either
    const actions = (mcpTool('debug')!.inputSchema as { properties: { actions: { items: object; maxItems: number } } }).properties.actions;
    expect(actions.items).toMatchObject({ type: 'object', additionalProperties: false, required: ['do'] });
    expect(actions.maxItems).toBe(MCP_LIMITS.actions);
    expect((mcpTool('asm_write')!.inputSchema as { properties: { edits: { items: object } } }).properties.edits.items).toMatchObject({ additionalProperties: false, required: ['file', 'text'] });
  });

  it('debugger_state says the debugger is off, with the breakpoints and how it is started', () => {
    const t = mcpDebuggerText(off({ breakpoints: mcpBreakpointsOf(marks({ breakpoints: [0x081c, 0x0812], off: ['2076'] })) }));
    expect(t.split('\n')).toEqual([
      'The debugger is not on (the re-assembler\'s; Debug is set to run in memory only).',
      'debug with the action start starts it, stopped at the program\'s start; build_run builds the project and runs it in Mimir\'s C64.',
      'Breakpoints (2): $0812 loop_0812, $081c sub_081c (switched off)',
    ]);
    expect(mcpDebuggerText(off({ in: 'assembler', machine: 'c64', breakpoints: [{ file: 'main.asm', line: 6 }] }))).toMatch(/^The debugger is not on \(the Assembler's; Debug is set to run in the whole C64\)\.[^]*Breakpoints \(1\): main\.asm line 6$/);
  });

  it('debugger_state reads a stopped run in memory: the registers, the next instruction, the calls, the code and the trace', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmMachine(p);
    // (three times round the loop, the jsr, and one instruction of sub)
    for (let i = 0; i < 12; i++) m.step();
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: null, line: null, where: 'sub + 2', hits: [[0x0812, 3]] });
    const info = off({ live, breakpoints: mcpBreakpointsOf(marks({ breakpoints: [0x0812] })) });
    const t = mcpDebuggerText(info, { code: 3, trace: 2, stack: true }).split('\n');
    expect(t[0]).toBe('The re-assembler\'s debugger, memory only (the 6510 and the program\'s memory: no screen, raster or interrupts): stopped at sub + 2');
    expect(t[1]).toMatch(/^PC \$081e {2}A \$41 {2}X \$00 {2}Y \$00 {2}SP \$f[0-9a-f] {2}P \$[0-9a-f]{2} [Nn][Vv]-[Bb][Dd][Ii][Zz][Cc]$/);
    expect(t[2]).toBe('Next: 081e  8d 01 09  sta $0901');
    expect(t[3]).toMatch(/^Ran: 12 instructions, \d+ cycles$/);
    expect(t).toContain('In 1 call, the innermost first:');
    expect(t).toContain('  $081c sub_081c, called from $0818 (returns to $081b)');
    expect(t.find(l => l.startsWith('Stack, from the top'))).toMatch(/: 1a 08/);
    expect(t).toContain('Breakpoints (1): $0812 loop_0812 (reached 3 times)');
    const code = t.slice(t.indexOf('Code from the PC (address, bytes, instruction):') + 1);
    expect(code.slice(0, 2)).toEqual(['081e  8d 01 09  sta $0901', '0821  60        rts']);
    // the default: eight instructions of code, no trace, no stack
    const plain = mcpDebuggerText(info);
    expect(plain).toContain('Code from the PC');
    expect(plain).not.toContain('Stack, from the top');
    expect(plain).not.toContain('that ran');
    expect(mcpDebuggerText(info, { code: 0 })).not.toContain('Code from the PC');
  });

  it.skipIf(!roms)('debugger_state and screen read the whole C64: the raster, $01, the text screen and its picture', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmC64(p, { roms: roms! });
    m.runUntil(null, 4);
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: null, line: null, where: 'loop', name: () => null });
    const t = mcpDebuggerText(off({ machine: 'c64', live }));
    expect(t).toMatch(/^The re-assembler's debugger, the whole C64: stopped at loop\n/);
    expect(t).toMatch(/\nRaster: line \d+, cycle \d+; the raster interrupt is set for line \d+ \(not switched on\); \$01 = \$37\n/);
    expect(t).toContain('Started by: SYS2064 typed at READY');
    expect(t).toContain('No step back can be taken');

    const s = mcpScreen(live);
    expect(s.isError).toBeFalsy();
    const lines = s.text.split('\n');
    expect(lines[0]).toMatch(/^The C64's screen, stopped at loop, \d+\.\d\d s into the run\.$/);
    expect(lines[1]).toBe('Border light blue (14), background blue (6); the VIC shows text.');
    expect(lines).toContain(' 6 |READY.');
    expect(lines.filter(l => /^[ \d]\d \|/.test(l))).toHaveLength(25);
    expect(s.text).toContain('The picture follows (384 × 272 pixels, the border included).');
    // a PNG of the screen's size
    const png = s.image!;
    expect(Array.from(png.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect([(png[16] << 24) | (png[17] << 16) | (png[18] << 8) | png[19], (png[20] << 24) | (png[21] << 16) | (png[22] << 8) | png[23]]).toEqual([384, 272]);
    // the text only
    const textOnly = mcpScreen(live, { picture: false });
    expect(textOnly.image).toBeUndefined();
    expect(textOnly.text).not.toContain('The picture follows');
    // the machine's memory is read with memory and live
    const ctx = { project, A, R, S: A.S, home: null, liveMem: () => live.mem };
    expect(mcpRead(ctx, 'memory', { address: '$0400', length: 8, live: true }).text).toMatch(/^\$0400-\$0407 \(8 bytes\) of the machine the debugger runs, as the CPU sees it now\./);
  });

  it('screen needs the debugger on in the whole C64', () => {
    expect(mcpScreen(null)).toMatchObject({ isError: true, text: expect.stringContaining('The debugger is not on') });
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmMachine(p);
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: null, line: null, where: 'start' });
    expect(mcpScreen(live)).toMatchObject({ isError: true, text: expect.stringContaining('runs in memory only') });
    // and memory with live says when there is no machine
    const none = mcpRead({ project, A, R, S: A.S, home: null, liveMem: () => null }, 'memory', { address: '$0810', live: true });
    expect(none).toMatchObject({ isError: true, text: expect.stringContaining('The debugger is not on') });
  });

  it('debug plans its actions as a script\'s requests: breakpoints, then Debug started, then commands', () => {
    const p = planOf(reasm({ marks: marks({ breakpoints: [0x0812], conds: { 0x0812: { reg: 'x', op: '==', value: 1 } as never } }) }), { actions: [
      { do: 'breakpoint', address: 'sub_081c' }, { do: 'breakpoint', address: '$0812', on: false },
      { do: 'start', machine: 'c64' }, { do: 'step', count: 3 }, { do: 'over' }, { do: 'run_to', address: 'sub_081c' },
    ] });
    expect(p.steps).toHaveLength(1);
    expect(p.steps[0].request).toEqual({
      marks: { breakpoints: [0x081c], conds: {}, accessStops: [], watches: [] },
      open: { go: false, machine: 'c64' },
      commands: [{ do: 'step', n: 3 }, { do: 'over' }, { do: 'runTo', at: 0x081c }],
    });
    expect(p.steps[0].text.slice(0, 3)).toEqual(['a breakpoint at $081c sub_081c', 'no breakpoint at $0812 loop_0812', 'Debug started in the whole C64']);
    expect([p.wait, p.ends]).toEqual([5, 'run']);

    // what comes after a command and belongs before it is a request of its own, in the order asked
    const q = planOf(reasm(), { wait: 0, actions: [{ do: 'continue' }, { do: 'pause' }, { do: 'breakpoint', address: 'loop_0812' }, { do: 'start', go: true, from: 'sub_081c' }, { do: 'start' }, { do: 'stop' }] });
    expect(q.steps.map(s => s.request)).toEqual([
      { commands: [{ do: 'continue' }, { do: 'pause' }] },
      { marks: { breakpoints: [0x0812], conds: {}, accessStops: [], watches: [] }, open: { go: true, from: 0x081c } },
      { open: { go: false }, commands: [{ do: 'stop' }] },
    ]);
    expect([q.wait, q.ends]).toEqual([0, 'stop']);
    // the other commands
    const all = planOf(reasm(), { wait: 99, actions: [{ do: 'out' }, { do: 'back', count: 2 }, { do: 'back_over' }, { do: 'back_out' }, { do: 'run_to_raster', raster: 100 },
      { do: 'set', register: 'sp', value: '$f0' }, { do: 'set', register: 'pc', value: 'start' }, { do: 'poke', address: '$0900', bytes: [1, 2] }, { do: 'poke', address: 'loop_0812', value: 234 }] });
    expect(all.steps[0].request.commands).toEqual([{ do: 'out' }, { do: 'back', n: 2 }, { do: 'backOver' }, { do: 'backOut' }, { do: 'runToRaster', line: 100 },
      { do: 'set', reg: 's', value: 0xf0 }, { do: 'set', reg: 'pc', value: 0x0810 }, { do: 'poke', at: 0x0900, bytes: [1, 2] }, { do: 'poke', at: 0x0812, bytes: [234] }]);
    expect(all.wait).toBe(MCP_LIMITS.wait);
  });

  it('debug in an Assembler project: breakpoints and run_to by a file\'s line', () => {
    const ctx: McpDebugCtx = { in: 'assembler', names: { byName: new Map([['start', 0x0810]]), of: a => (a === 0x0810 ? 'start' : null) }, lines: [{ file: 'main.asm', line: 4 }], files: ['main.asm', 'lib/irq.asm'] };
    const p = planOf(ctx, { actions: [{ do: 'breakpoint', file: 'LIB\\irq.asm', line: 12 }, { do: 'breakpoint', file: 'main.asm', line: 4, on: false }, { do: 'start' }, { do: 'run_to', file: 'main.asm', line: 6 }, { do: 'run_to', address: 'start' }] });
    expect(p.steps.map(s => s.request)).toEqual([{ breakpoints: [{ file: 'lib/irq.asm', line: 12 }], open: { go: false }, commands: [{ do: 'runToLine', file: 'main.asm', line: 6 }, { do: 'runTo', at: 0x0810 }] }]);
    expect(refusedPlan(ctx, { actions: [{ do: 'breakpoint', address: 'start' }] })).toContain('an Assembler project\'s breakpoint is on a file\'s line');
    expect(refusedPlan(ctx, { actions: [{ do: 'breakpoint', file: 'other.asm', line: 1 }] })).toContain('the project has no file "other.asm"');
    expect(refusedPlan(ctx, { actions: [{ do: 'breakpoint', file: 'main.asm' }] })).toContain('the line is missing');
    expect(refusedPlan(ctx, { actions: [{ do: 'start', from: 'start' }] })).toContain('starts at the program\'s start');
  });

  it('debug refuses all its actions when one cannot be done', () => {
    expect(refusedPlan(reasm(), {})).toContain('give at least one action');
    expect(refusedPlan(reasm(), { actions: Array(MCP_LIMITS.actions + 1).fill({ do: 'step' }) })).toContain(`at most ${MCP_LIMITS.actions}`);
    for (const [action, why] of [
      [{ do: 'fly' }, 'action 2: do: "fly" is none of start, stop, step'],
      [{ do: 'run_to', address: 'nowhere' }, 'action 2 (run_to): address'],
      [{ do: 'run_to', file: 'main.asm', line: 3 }, 'a file and a line are an Assembler project\'s'],
      [{ do: 'run_to_raster', raster: 400 }, 'a raster line is 0 to 311'],
      [{ do: 'set', register: 'q', value: 1 }, 'register: one of pc, a, x, y, sp, p'],
      [{ do: 'set', register: 'a', value: 256 }, 'action 2 (set): value'],
      [{ do: 'poke', address: '$ffff', bytes: [1, 2] }, '2 bytes from $ffff are not in memory'],
      [{ do: 'poke', address: '$0900', bytes: [300] }, 'bytes: 1 to 256 bytes, each 0 to 255'],
      [{ do: 'breakpoint' }, 'action 2 (breakpoint): address'],
    ] as const) {
      const e = refusedPlan(reasm(), { actions: [{ do: 'step' }, action] });
      expect(e).toContain(why);
      expect(e).toMatch(/None of the actions was done\.$/);
    }
  });

  it('debug answers with what was asked, what Mimir said meanwhile and the debugger as it stands', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmMachine(p);
    m.step();
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: null, line: null, where: 'loop' });
    const plan = planOf(reasm(), { actions: [{ do: 'start' }, { do: 'step' }] });
    const a = mcpDebugAnswer(off({ live }), plan, [{ msg: 'Debug started in memory only', kind: 'ok' }]);
    expect(a.isError).toBeFalsy();
    expect(a.text.split('\n').slice(0, 4)).toEqual(['Asked of the debugger, in order: Debug started; step.', 'Mimir said meanwhile:', '- Debug started in memory only', '']);
    expect(a.text).toContain('stopped at loop');
    // the debugger did not start: an error, with why
    const failed = mcpDebugAnswer(off(), plan, [{ msg: 'The C64\'s ROMs were not found', kind: 'err' }]);
    expect(failed).toMatchObject({ isError: true, text: expect.stringContaining('- error: The C64\'s ROMs were not found') });
    expect(failed.text).toContain('The debugger is not on now: it did not start, or the run ended');
    // stopped as asked: no error
    expect(mcpDebugAnswer(off(), planOf(reasm(), { actions: [{ do: 'stop' }] }), []).isError).toBeFalsy();
  });

  it('asm_read lists an Assembler project\'s files and reads a file\'s lines', () => {
    const list = mcpAsmRead(asm(), true).text.split('\n');
    expect(list[0]).toBe('Assembler project demo, written for Kick Assembler. Main file: main.asm.');
    expect(list[1]).toBe('Files of its folder (3):');
    expect(list[2]).toMatch(/^ {2}main\.asm +10 lines +\d+ bytes {2}\(the main file\)$/);
    expect(list[3]).toMatch(/^ {2}notes\.txt +3 lines +\d+ bytes$/);
    expect(list[4]).toMatch(/^ {2}gfx\/logo\.bin +4 bytes {2}\(data\)$/);

    expect(mcpAsmRead(asm(), true, { file: 'main.asm', from: 4, lines: 3 }).text.split('\n')).toEqual(['main.asm (the main file): lines 4-6 of 10', '4      ldx #3', '5  loop:', '6      inc counter', '… more follows: call asm_read with from 7']);
    // a file by another case and with backslashes; CRLF lines; the end of a file says nothing follows
    expect(mcpAsmRead(asm(), true, { file: 'NOTES.TXT' }).text.split('\n')).toEqual(['notes.txt: lines 1-3 of 3', '1  one', '2  two', '3  three']);
    expect(mcpAsmRead(asm(), true, { file: 'gfx\\logo.bin' }).text).toMatch(/^gfx\/logo\.bin is a data file \(4 bytes\), not text\. Its first bytes:\n0000 {2}01 02 03 04/);
    // asked wrongly
    expect(mcpAsmRead(asm(), true, { file: 'other.asm' })).toMatchObject({ isError: true, text: expect.stringContaining('the project has no file "other.asm". Its files: main.asm, notes.txt, gfx/logo.bin') });
    expect(mcpAsmRead(asm(), true, { file: 'main.asm', from: 40 })).toMatchObject({ isError: true, text: 'from: main.asm has 10 lines' });
    expect(mcpAsmRead(null, false)).toMatchObject({ isError: true, text: expect.stringContaining('This is not an Assembler project') });
    expect(mcpAsmRead(null, true)).toMatchObject({ isError: true, text: expect.stringContaining('not read yet') });
  });

  it('asm_check says whether the sources assemble, and what is wrong', () => {
    const ok = mcpAsmCheck(asm(), true);
    expect(ok.isError).toBeFalsy();
    expect(ok.text).toMatch(/^The sources assemble \(main\.asm with Mimir's own assembler, as Kick Assembler\): \d+ bytes in \$0801-\$[0-9a-f]{4}, \$0810-\$[0-9a-f]{4}; the program starts at \$0810 \(the SYS of its BASIC line\)\./);
    const bad = mcpAsmCheck(asm({ files: { 'main.asm': MAIN.replace('inc counter', 'inc countr') } }), true);
    expect(bad.text.split('\n')[0]).toBe('The sources do not assemble (main.asm with Mimir\'s own assembler, as Kick Assembler): 1 error.');
    expect(bad.text.split('\n')[1]).toMatch(/^ {2}main\.asm:6 {2}.*countr/);
    expect(mcpAsmCheck(asm({ main: null }), true)).toMatchObject({ isError: true, text: expect.stringContaining('no main file yet') });
    expect(mcpAsmCheck(null, false)).toMatchObject({ isError: true });
  });

  it('asm_write plans lines replaced, put in and taken away, a whole file and a new one', () => {
    const p = writePlan({ reason: '  count   down from five ', edits: [
      { file: 'main.asm', from: 4, to: 4, text: '    ldx #5' },
      { file: 'main.asm', from: 9, text: '    inc $d020\n' },
      { file: 'notes.txt', from: 2, to: 3, text: '' },
      { file: 'lib/new.asm', text: '// a new file\nnop' },
    ] });
    expect(p.writes.map(w => [w.path, w.isNew])).toEqual([['main.asm', false], ['notes.txt', false], ['lib/new.asm', true]]);
    const main = p.writes[0].text.split('\n');
    expect([main[3], main[8], main[9], main.length]).toEqual(['    ldx #5', '    inc $d020', '    rts', 12]);
    // a file's line ends are kept; a new file ends in one
    expect(p.writes[1].text).toBe('one\r\n');
    expect(p.writes[2].text).toBe('// a new file\nnop\n');
    expect(p.shown.map(mcpWriteLine)).toEqual(['main.asm: 2 lines put in, 1 taken away', 'notes.txt: 2 taken away', 'lib/new.asm: a new file of 2 lines']);
    expect(p.shown[0].hunks).toEqual([{ at: 4, del: ['    ldx #3'], add: ['    ldx #5'] }, { at: 9, del: [], add: ['    inc $d020'] }]);
    expect(p.before).toEqual({ 'main.asm': MAIN, 'notes.txt': 'one\r\ntwo\r\nthree\r\n', 'lib/new.asm': null });
    expect([p.reason, p.asked]).toEqual(['count down from five', 4]);
    expect(p.check).toEqual({ was: true, ok: true, errors: [] });
    expect(mcpWriteCheck(p)).toBe('With the changes the sources assemble.');

    // a whole file: only what differs is the change; lines put in at the end
    const whole = writePlan({ edits: [{ file: 'main.asm', text: MAIN.replace('ldx #3', 'ldx #9') }, { file: 'notes.txt', from: 4, text: 'four' }] });
    expect(whole.shown[0].hunks).toEqual([{ at: 4, del: ['    ldx #3'], add: ['    ldx #9'] }]);
    expect(whole.writes[1].text).toBe('one\r\ntwo\r\nthree\r\nfour\r\n');
    // a change that breaks the sources is planned, and says so
    const broken = writePlan({ edits: [{ file: 'main.asm', from: 6, to: 6, text: '    inc countr' }] });
    expect(broken.check).toMatchObject({ was: true, ok: false });
    expect(mcpWriteCheck(broken)).toMatch(/^With the changes the sources do not assemble \(they did before\): main\.asm:6 .*countr/);
  });

  it('asm_write writes nothing when an edit cannot be made', () => {
    for (const [edits, why] of [
      [[{ file: 'main.asm', from: 4, to: 5, text: 'a' }, { file: 'main.asm', from: 5, to: 6, text: 'b' }], 'edit 2: its lines of main.asm are another edit\'s of this call too (edit 1)'],
      [[{ file: 'main.asm', text: 'x' }, { file: 'main.asm', from: 1, to: 1, text: 'y' }], 'main.asm is written whole by another edit'],
      [[{ file: 'main.asm', from: 12, text: 'x' }], 'edit 1: from: main.asm has 10 lines: a line is 1 to 10 (11 puts the text at the end)'],
      [[{ file: 'main.asm', from: 3, to: 2, text: 'x' }], 'edit 1: to: the last line replaced is 3 to 10'],
      [[{ file: 'main.asm', to: 2, text: 'x' }], 'to: give from too'],
      [[{ file: 'main.asm', from: 2, text: '' }], 'the lines to put in before line 2 are missing'],
      [[{ file: 'main.asm', from: 2, to: 2 }], 'text: the new lines are missing'],
      [[{ file: 'gfx/logo.bin', text: 'x' }], 'gfx/logo.bin is not a text file the Assembler edits'],
      [[{ file: '../out.asm', text: 'x' }], 'is not a path in the project\'s folder'],
      [[{ file: 'build.bat', text: 'x' }], 'build.bat is a file that runs on the user\'s computer'],
      [[{ file: 'tools/Makefile', text: 'x' }], 'tools/Makefile is a file that runs on the user\'s computer'],
      [[{ file: 'deploy.ps1', text: 'x' }], 'a client does not write those, the user does'],
      [[{ file: 'C:\\out.asm', text: 'x' }], 'is not a path in the project\'s folder'],
      [[{ file: '.git/hooks/x.txt', text: 'x' }], 'is not a client\'s to write'],
      [[{ file: 'new.asm', from: 1, to: 1, text: 'x' }], 'new.asm is not there yet: a new file is written whole'],
      [[{ text: 'x' }], 'the file is missing'],
    ] as const) {
      const e = noWrite({ edits });
      expect(e).toContain(why);
      expect(e).toMatch(/Nothing was written\.$/);
    }
    expect(noWrite({})).toContain('give at least one edit');
    expect(noWrite({ edits: Array(MCP_LIMITS.edits + 1).fill({ file: 'main.asm', text: 'x' }) })).toContain(`at most ${MCP_LIMITS.edits}`);
    expect(noWrite({ edits: [{ file: 'main.asm', from: 4, to: 4, text: '    ldx #3' }] })).toBe('Nothing to write: the files have these lines already.');
    expect(noWrite({ edits: [{ file: 'main.asm', text: 'x' }] }, null, false)).toContain('This is not an Assembler project');
  });

  it('asm_write answers with what was written, or why nothing was', () => {
    const p = writePlan({ edits: [{ file: 'main.asm', from: 4, to: 4, text: '    ldx #5' }] });
    const done = mcpAsmWriteAnswer(p, 'done');
    expect(done.isError).toBeFalsy();
    expect(done.text.split('\n')).toEqual([
      'Wrote 1 file of the Assembler project (the user can undo each in its editor with Ctrl+Z; a file that was not open in an editor is written as it is):',
      '- main.asm: 1 line put in, 1 taken away', 'With the changes the sources assemble.',
    ]);
    expect(mcpAsmWriteAnswer(p, 'done', [{ msg: 'main.asm was not written: the disk is full', kind: 'err' }, { msg: 'saved', kind: 'ok' }])).toMatchObject({ isError: true, text: expect.stringMatching(/- error: main\.asm was not written: the disk is full$/) });
    for (const [outcome, why] of [['declined', 'The user declined the changes in Mimir: nothing was written.'], ['unanswered', 'did not answer in Mimir in time'], ['debugging', 'debug with the action stop'], ['changed', 'Read them again (asm_read)'], ['readonly', 'read only (Settings → MCP → What clients may do): nothing was written']] as const) {
      const a = mcpAsmWriteAnswer(p, outcome);
      expect(a.isError).toBe(true);
      expect(a.text).toContain(why);
      expect(a.text).toContain('- main.asm: 1 line put in, 1 taken away');
    }
    expect(MCP_READ_ONLY).toContain('nothing was done');
  });

  it('build_run answers with how the build went and, started, how the debugger stands', () => {
    const p = reasmDebugProgram(A, {}) as ReasmDebugProgram, m = reasmMachine(p);
    const live = debugLiveData(m, { in: 'reassembler', running: true, place: null, line: null, where: 'start' });
    const run = mcpBuildAnswer({ in: 'reassembler', tool: 'Mimir\'s own assembler', ok: true, log: 'verified', problems: [], run: true, started: true }, off({ machine: 'c64', live }), [{ msg: 'Mimir\'s C64 runs it', kind: 'ok' }]);
    expect(run.isError).toBeFalsy();
    expect(run.text).toMatch(/^Built and verified \(Mimir's own assembler\): the source assembles to the original bytes\.\nMimir said meanwhile:\n- Mimir's C64 runs it\n\nMimir's C64 runs the program with the debugger on[^\n]*\nThe re-assembler's debugger, [^\n]*: running \([^\n]*\)\n/);
    expect(run.text).not.toContain('Code from the PC');
    // built only: the end of the log
    const built = mcpBuildAnswer({ in: 'assembler', tool: 'KickAss.jar', ok: true, log: 'parsing\n\nWriting prg file: main.prg\n', problems: [], run: false, started: false }, off(), []);
    expect(built).toEqual({ text: 'Built with KickAss.jar.\nThe end of the build\'s log:\n  parsing\n  Writing prg file: main.prg' });
    // a failed build, one that did not run, and a program that did not start: errors
    const failed = mcpBuildAnswer({ in: 'assembler', tool: 'KickAss.jar', ok: false, log: 'Error: Unknown symbol', problems: [{ file: 'main.asm', line: 6, msg: 'Unknown symbol \'countr\'' }], run: true, started: false }, off(), []);
    expect(failed).toMatchObject({ isError: true });
    expect(failed.text.split('\n').slice(0, 3)).toEqual(['The build with KickAss.jar failed, so the program was not started.', 'Problems (1):', '  main.asm:6  Unknown symbol \'countr\'']);
    expect(mcpBuildAnswer({ in: 'reassembler', tool: 'Mimir\'s own assembler', ok: false, log: '', problems: [], run: false, started: false }, off(), []).text).toMatch(/^The build failed its verification \(Mimir's own assembler\): what the source assembles to is not the original bytes\.$/);
    expect(mcpBuildAnswer({ in: 'assembler', tool: '64tass', ok: null, log: '', problems: [], run: true, started: false }, off(), [{ msg: '64tass is not set (Settings → Toolchain)', kind: 'err' }])).toMatchObject({ isError: true, text: 'The project was not built (64tass).\nMimir said meanwhile:\n- error: 64tass is not set (Settings → Toolchain)' });
    expect(mcpBuildAnswer({ in: 'reassembler', tool: 'Mimir\'s own assembler', ok: true, log: '', problems: [], run: true, started: false }, off(), [])).toMatchObject({ isError: true, text: expect.stringContaining('The program was not started in Mimir\'s C64') });
  });
});
