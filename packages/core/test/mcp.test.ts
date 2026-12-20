/* The tools an AI client calls over MCP (spec 13.11), answered from the showcase project: what each says, how it is
 * asked wrongly, and annotate's plan carried out in a project. */
import { describe, expect, it } from 'vitest';
import {
  analyze, applyActionsPlan, createProject, MCP_LIMITS, MCP_TOOLS, mcpAnnotateAnswer, mcpAnnotatePlan, mcpCallText, mcpNotDone, mcpRead, mcpTool, render, showcaseProject,
  type McpAnnotatePlan, type McpContext, type Project,
} from '../src';

const ctxOf = (project: Project, more: Partial<McpContext> = {}): McpContext => { const A = analyze(project); return { project, A, R: render(A, project), S: A.S, home: null, ...more }; };
const ctx = ctxOf(showcaseProject());
const read = (tool: string, args: unknown = {}) => mcpRead(ctx, tool, args);
const text = (tool: string, args: unknown = {}) => { const r = read(tool, args); expect(r.isError, r.text).toBeFalsy(); return r.text; };
const refused = (tool: string, args: unknown = {}) => { const r = read(tool, args); expect(r.isError).toBe(true); return r.text; };
const plan = (args: unknown, c = ctx): McpAnnotatePlan => { const p = mcpAnnotatePlan(c, args); if ('error' in p) throw new Error(p.error); return p; };

describe('the MCP tools', () => {
  it('start with nine that read and annotate, each with a schema that takes nothing it does not name', () => {
    // (the seven after them run the program and write an Assembler project: mcp-live.test.ts; then one runs a script:
    // mcp-script.test.ts; the last adds to the library: mcp-library.test.ts)
    expect(MCP_TOOLS).toHaveLength(18);
    expect(MCP_TOOLS.slice(0, 9).map(t => t.name)).toEqual(['project_overview', 'listing', 'blocks', 'xrefs', 'memory', 'search', 'problems', 'help', 'annotate']);
    for (const t of MCP_TOOLS) {
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false });
      expect(t.description.length).toBeGreaterThan(40);
      expect(mcpTool(t.name)).toBe(t);
    }
    expect(MCP_TOOLS.slice(0, 9).filter(t => t.write || t.act).map(t => t.name)).toEqual(['annotate']);
    expect(mcpTool('format_disk')).toBeUndefined();
    expect(read('format_disk')).toMatchObject({ isError: true });
  });

  it('project_overview says what is open: the file, the start, the blocks, the music and the interrupts', () => {
    const t = text('project_overview');
    expect(t).toContain('Project: mimir-showcase (work with no project');
    expect(t).toContain('mimir-showcase.prg  $0801-$613f  22847 bytes');
    expect(t).toContain('Program start: $0810 (start), from the BASIC line\'s SYS');
    expect(t).toMatch(/Blocks \(50\): .*code 16 \(842 bytes\)/);
    expect(t).toContain('Code: 842 bytes, 10 routines, 4 interrupt handlers');
    expect(t).toContain('Music: $1800-$19cc, init $1800, play $1803');
    expect(t).toMatch(/Raster interrupts \(3\): irq_top at line 20, irq_split at line 113, irq_scroll at line 233/);
    expect(t).toContain('Problems: 0 errors, 0 warnings, 0 tips');
    // a project in a folder says where; one with no file says so
    expect(mcpRead({ ...ctx, home: { name: 'demo', dir: 'C:\\Projects\\demo' } }, 'project_overview', {}).text).toContain('Project: demo (in C:\\Projects\\demo)');
    expect(mcpRead(ctxOf(createProject({ name: 'empty', files: [] })), 'project_overview', {}).text).toContain('No file is open');
  });

  it('listing gives the source from an address or a name, with addresses and an instruction\'s bytes, and says where it goes on', () => {
    const t = text('listing', { from: 'irq_top', lines: 8 }).split('\n');
    expect(t[0]).toBe('Listing from $0943 (8 lines; address, an instruction\'s bytes, the source line):');
    expect(t).toContain('0943            irq_top:');
    expect(t.find(l => l.startsWith('0943  ee 19 d0'))).toMatch(/inc VIC_IRQ_STATUS/);
    expect(t[t.length - 1]).toBe('… more follows: call listing with from "$0951"');
    // a few lines asked for at a block's start: its head and label, and the first instruction with them, so that
    // the next part starts after it
    const few = text('listing', { from: 'start', lines: 2 }).split('\n');
    expect(few.some(l => l.startsWith('0810  20 44 e5'))).toBe(true);
    expect(few[few.length - 1]).toBe('… more follows: call listing with from "$0813"');
    // the part asked for goes on where the last ended
    expect(text('listing', { from: '$0951', lines: 1 })).toContain('0951  ');

    // an address inside an instruction: the instruction; `to` is the address after the last byte
    const part = text('listing', { from: '$0811', to: '$0818' });
    expect(part).toContain('0810  20 44 e5          jsr CLRSCR');
    expect(part).toContain('0815  8d 20 d0          sta VIC_BORDER_COLOR');
    expect(part).not.toContain('0818  ');
    expect(part).not.toContain('more follows');
    // without from: the start of the program; decimal and 0x addresses
    expect(text('listing', { lines: 5 })).toContain('.pc = $0801 "Basic"');
    expect(text('listing', { from: 2064, lines: 4 })).toBe(text('listing', { from: '0x810', lines: 4 }));
    expect(text('listing', { head: true })).toContain('#import "include/c64-hardware.asm"');
    // never more than the most lines
    expect(text('listing', { lines: 100000 }).split('\n').length).toBeLessThanOrEqual(MCP_LIMITS.lines + 2);

    expect(refused('listing', { from: 'nope' })).toContain('the program has no name "nope"');
    expect(refused('listing', { from: '$0900', to: '$0900' })).toContain('is not after from');
    expect(refused('listing', { from: '$fff0' })).toContain('after the last line');
    expect(refused('listing', { from: '$12345' })).toContain('outside $0000-$ffff');
  });

  it('blocks lists the blocks, by type and range', () => {
    const code = text('blocks', { type: 'code', limit: 3 }).split('\n');
    expect(code[0]).toBe('16 blocks of the type code, the first 3 shown (give from "$0903" for the rest):');
    expect(code[1]).toMatch(/^\$0810-\$086e {2}code {4} {2,}95 bytes {2}start\s+entry/);
    expect(text('blocks', { from: '$1800', to: '$2000' }).split('\n')).toHaveLength(3);
    expect(text('blocks').split('\n')).toHaveLength(51);
    expect(refused('blocks', { type: 'wavetable' })).toContain('Its types: ');
  });

  it('xrefs says who refers to an address and what its line refers to', () => {
    const t = text('xrefs', { address: 'setup_screen' });
    expect(t).toContain('$087d setup_screen: in the code block $087d-$0902 (setup_screen)');
    expect(t).toContain('Referred to from 1 place:');
    expect(t).toMatch(/0821 {2}call {4}jsr setup_screen {3}\(in start\)/);
    const from = text('xrefs', { address: '$0867' });
    expect(from).toContain('Nothing the analysis traced refers to it.');
    expect(from).toMatch(/The line at \$0867 \(bne \w+\) refers to:\n {2}0862 {2}branch/);
    expect(text('xrefs', { address: '$c000' })).toContain('not a byte of the program');
    expect(refused('xrefs')).toContain('an address is missing');
  });

  it('memory dumps the program\'s bytes with their text, and says what is not loaded', () => {
    const t = text('memory', { address: '$0801', length: 20 }).split('\n');
    expect(t[0]).toContain('$0801-$0814 (20 bytes), starting in the basic block $0801-$080c');
    expect(t[1]).toMatch(/^0801 {2}0b 08 ea 07 9e 32 30 36 {2}34 00 00 00 00 00 00 20 {3}.*2064/);
    expect(t[2]).toMatch(/^0811 {2}44 e5 a9 00 /);
    expect(text('memory', { address: 'start' }).split('\n')).toHaveLength(5);
    // the end of the file: what is after it is not loaded
    expect(text('memory', { address: '$6138', length: 16 })).toContain(' -- --');
    expect(text('memory', { address: '$0801', length: 99999 }).split('\n')).toHaveLength(1 + MCP_LIMITS.bytes / 16);
    expect(refused('memory', { address: '$c000' })).toContain('holds no byte of the program (it loads $0801-$613f)');
  });

  it('search finds lines of the source and bytes in memory', () => {
    const lines = text('search', { text: 'vic_border', limit: 3 }).split('\n');
    expect(lines[0]).toMatch(/^\d+ lines with "vic_border", the first 3 shown:$/);
    expect(lines[1]).toBe('0815  sta VIC_BORDER_COLOR // Border color');
    expect(text('search', { text: 'no such thing here' })).toBe('No line of the source has "no such thing here".');

    const bytes = text('search', { bytes: 'A9 ?? 8D 20 D0' }).split('\n');
    expect(bytes[0]).toBe('3 places with a9 ?? 8d 20 d0:');
    expect(bytes[1]).toBe('0813  in the code block $0810-$086e (start)');
    expect(text('search', { bytes: '$de,$ad,$be,$ef' })).toContain('do not have de ad be ef anywhere');
    expect(refused('search')).toContain('Give one of text');
    expect(refused('search', { text: 'a', bytes: 'a9' })).toContain('Give one of text');
    expect(refused('search', { bytes: 'a9 2' })).toContain('two hex digits a byte');
    expect(refused('search', { bytes: '?? ??' })).toContain('at least one byte');
  });

  it('problems lists what the analysis is unsure of', () => {
    expect(text('problems')).toBe('No problems: the analysis has no errors, warnings or tips.');
    expect(text('problems', { level: 'warn' })).toBe('The analysis has no warnings.');
    // a jump into nothing is a problem of the program below
    const bad = ctxOf(createProject({ name: 'bad', files: [{ name: 'bad.prg', load: 0xc000, bytes: new Uint8Array([0x4c, 0x00, 0xd0, 0x02, 0x02, 0x60]) }] }));
    const t = mcpRead(bad, 'problems', {});
    expect(t.isError).toBeFalsy();
    if (!t.text.startsWith('No problems')) expect(t.text).toMatch(/^\d+ problems?:\n(error|warning|tip) /);
  });
});

describe('annotate', () => {
  const CHANGES = [
    { op: 'name', address: '$0862', name: 'wait_space' },
    { op: 'comment', address: '$0865', text: 'space\npressed?' },
    { op: 'name', address: '$0810', name: 'irq_top' },
    { op: 'mark', address: '$080d', length: 3, type: 'bytes' },
    { op: 'mark', address: '$080d', type: 'bytes' },
    { op: 'block_comment', address: 'start', text: 'The start' },
    { op: 'explode', address: 1 },
    { op: 'name', address: '$0900', name: 'lda' },
    { op: 'junk', address: '$19cd', end: '$2000' },
  ];

  it('plans the changes without making them, and says which cannot be made and why', () => {
    const before = JSON.stringify(ctx.project);
    const p = plan({ reason: '  The loop waits\nfor space ', changes: CHANGES });
    expect(JSON.stringify(ctx.project)).toBe(before);
    expect(p.asked).toBe(9);
    expect(p.reason).toBe('The loop waits for space');
    expect(p.plan.done).toEqual(['$0862 named wait_space', '$0865 commented: space pressed?', '$080d-$080f marked as Bytes (.byte)', 'the block at $0810 commented: The start', expect.stringMatching(/^\$19cd-\$1fff/)]);
    expect(mcpNotDone(p)).toEqual([
      'change 3: the name irq_top is already at $0943',
      'change 5: give end (the address after the last byte) or length',
      'change 7: op: "explode" is none of name, comment, block_comment, mark, junk',
      expect.stringContaining('change 8: "lda" is no label'),
    ]);
  });

  it('is carried out in a project as one step, and the program then has the names and the comments', () => {
    const p = plan({ changes: CHANGES });
    const next = structuredClone(ctx.project);
    applyActionsPlan(next, p.plan);
    expect(next.labels[0x0862]).toBe('wait_space');
    expect(next.comments[0x0865]).toBe('space pressed?');
    expect(next.blockComments[0x0810]).toBe('The start');
    expect(next.overrides.length).toBe(ctx.project.overrides.length + 1);
    expect(next.junk?.some(j => j.start === 0x19cd && j.end === 0x2000)).toBe(true);
    const after = ctxOf(next);
    const t = mcpRead(after, 'listing', { from: 'wait_space', lines: 6 }).text;
    expect(t).toContain('0862            wait_space:');
    expect(t).toMatch(/0865 .*\/\/ space pressed\?/);
    expect(mcpRead(after, 'listing', { from: 'start', lines: 4 }).text).toContain('// The start');

    const done = mcpAnnotateAnswer(p, 'done');
    expect(done.isError).toBeFalsy();
    expect(done.text).toContain('Made 5 changes in the project, as one step the user can undo:');
    expect(done.text).toContain('Not made (4):');
  });

  it('answers a client that was declined, not answered or not allowed, and one with nothing that can be made', () => {
    const p = plan({ changes: CHANGES });
    expect(mcpAnnotateAnswer(p, 'declined')).toMatchObject({ isError: true, text: expect.stringContaining('The user declined the changes in Mimir: none was made') });
    expect(mcpAnnotateAnswer(p, 'unanswered')).toMatchObject({ isError: true, text: expect.stringContaining('did not answer in Mimir in time') });
    expect(mcpAnnotateAnswer(p, 'readonly')).toMatchObject({ isError: true, text: expect.stringContaining('read only') });
    const none = plan({ changes: [{ op: 'name', address: 'nowhere', name: 'x' }] });
    expect(none.plan.done).toEqual([]);
    expect(mcpAnnotateAnswer(none, 'done')).toMatchObject({ isError: true, text: expect.stringContaining('None of the changes could be made:\n- change 1: address: the program has no name "nowhere"') });
  });

  it('is refused whole when there is nothing to change, too much, or an Assembler project', () => {
    expect(mcpAnnotatePlan(ctx, {})).toEqual({ error: 'changes: give at least one change' });
    expect(mcpAnnotatePlan(ctx, { changes: [] })).toEqual({ error: 'changes: give at least one change' });
    expect(mcpAnnotatePlan(ctx, { changes: Array.from({ length: MCP_LIMITS.changes + 1 }, () => ({ op: 'junk', address: 2, length: 1 })) })).toMatchObject({ error: expect.stringContaining('at most 200') });
    expect(mcpAnnotatePlan({ ...ctx, asm: true }, { changes: CHANGES })).toMatchObject({ error: expect.stringContaining('Assembler project') });
    expect(mcpAnnotatePlan(ctxOf(createProject({ name: 'empty', files: [] })), { changes: CHANGES })).toMatchObject({ error: expect.stringContaining('No file is open') });
  });

  it('a call is said in a line', () => {
    expect(mcpCallText('listing', { from: '$0810', lines: 20 })).toBe('listing: from $0810, lines 20');
    expect(mcpCallText('memory', { address: 2064, length: 64 })).toBe('memory: address $0810, length 64');
    expect(mcpCallText('project_overview', {})).toBe('project_overview');
    expect(mcpCallText('annotate', { changes: [{}, {}], reason: 'x' })).toBe('annotate: 2 changes');
    expect(mcpCallText('search', { text: 'x'.repeat(100) })).toHaveLength('search: text '.length + 40);
  });
});
