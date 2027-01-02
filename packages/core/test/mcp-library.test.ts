/* library_add, the MCP tool that adds the program's music and graphics to the library (spec 13.11): what it takes, how
 * it is asked wrongly, and its answers. What is added is made in the desktop app (its test: mcp-library.test.ts). */
import { describe, expect, it } from 'vitest';
import {
  analyze, MCP_LIBRARY_LIMITS, MCP_LIBRARY_TOOLS, MCP_TOOLS, mcpCallText, mcpLibraryAnswer, mcpLibraryAsk, mcpLibraryNot, mcpNames, mcpTool, render, showcaseProject,
  type McpLibraryAdd, type McpLibraryAsk, type McpLibraryPlan,
} from '../src';

const project = showcaseProject(), A = analyze(project);
const names = mcpNames({ project, A, R: render(A, project), S: A.S });
const ask = (items: unknown, more: Record<string, unknown> = {}): McpLibraryAsk => { const a = mcpLibraryAsk({ items, ...more }, names); if ('error' in a) throw new Error(a.error); return a; };
const add = (o: Partial<McpLibraryAdd>): McpLibraryAdd => ({ line: 1, kind: 'sprites', name: 'spr_2000', bytes: new Uint8Array(64), data: new Uint8Array(64), from: {}, text: 'Sprites: spr_2000 (1 sprite, $2000-$203f)', ...o });
const plan = (o: Partial<McpLibraryPlan>): McpLibraryPlan => ({ reason: '', adds: [], there: [], refused: [], ...o });

describe('library_add', () => {
  it('is the eighteenth of the tools, one that changes: it writes files of the user\'s, and nothing of the project', () => {
    expect(MCP_LIBRARY_TOOLS.map(t => t.name)).toEqual(['library_add']);
    expect(MCP_TOOLS).toHaveLength(33);
    expect(MCP_TOOLS[17]).toBe(MCP_LIBRARY_TOOLS[0]);
    const t = mcpTool('library_add')!;
    expect(t.write).toBe(true);
    expect(t.act).toBeUndefined();
    expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false, required: ['items'] });
    const item = (t.inputSchema as { properties: { items: { maxItems: number; items: { properties: Record<string, unknown>; required: string[]; additionalProperties: boolean } } } }).properties.items;
    expect(item.maxItems).toBe(MCP_LIBRARY_LIMITS.items);
    expect(item.items).toMatchObject({ required: ['address'], additionalProperties: false });
    expect(Object.keys(item.items.properties)).toEqual(['address', 'kind', 'end', 'length', 'name', 'from', 'author', 'multicolor', 'colors', 'screen', 'color_ram', 'background', 'format', 'again']);
    expect(mcpCallText('library_add', { items: [{ address: '$1800' }, { address: '$2000' }] })).toBe('library_add: 2 items');
  });

  it('reads a block by an address or a name, and bytes as a kind with an end or a length', () => {
    const a = ask([{ address: '$1800' }, { address: 'spr_2000', name: '  The  ship ', from: 'Showcase', again: true }, { address: 0x2000, kind: 'sprites', end: '$2080' }, { address: '$2800', kind: 'chars', length: 64 }, { address: '$4000', kind: 'bitmap' }], { reason: ' the game\'s\ngraphics ' });
    expect(a.refused).toEqual([]);
    expect(a.reason).toBe('the game\'s graphics');
    expect(a.wants.map(w => [w.line, w.at, w.range])).toEqual([[1, 0x1800, null], [2, 0x2000, null], [3, 0x2000, { kind: 'sprites', end: 0x2080 }], [4, 0x2800, { kind: 'chars', end: 0x2840 }], [5, 0x4000, { kind: 'bitmap', end: 0x4000 + 8000 }]]);
    expect(a.wants[0]).toMatchObject({ name: null, from: null, author: null, mc: null, colors: {}, screen: null, colorRam: null, background: null, format: null, again: false });
    expect(a.wants[1]).toMatchObject({ name: 'The ship', from: 'Showcase', again: true });
  });

  it('reads how it is drawn and how a bitmap gets its colours', () => {
    const a = ask([{ address: '$2000', multicolor: true, colors: { bg: 0, fg: 1, mc2: 14 } }, { address: '$4000', kind: 'bitmap', multicolor: false, screen: '$6000', background: 6, format: 'doodle' }, { address: '$4000', color_ram: 'screen_6000', author: 'x'.repeat(40) }]);
    expect(a.refused).toEqual([]);
    expect(a.wants[0]).toMatchObject({ mc: true, colors: { bg: 0, fg: 1, mc2: 14 } });
    expect(a.wants[1]).toMatchObject({ mc: false, screen: 0x6000, background: 6, format: 'doodle' });
    expect(a.wants[2]).toMatchObject({ colorRam: 0x6000, author: 'x'.repeat(31) });
  });

  it('says how an item is asked wrongly, and reads the others', () => {
    const a = ask([
      { address: '$2000', kind: 'sprites', length: 100 }, { address: '$2800', kind: 'chars', end: '$2805' }, { address: '$2000', kind: 'sprites' },
      { address: '$1800', kind: 'music' }, { address: '$2000', kind: 'tiles', length: 64 }, { address: '$2000', end: '$2040' }, { address: 'nowhere' },
      { address: '$2000', colors: { fg: 16 } }, { address: '$4000', format: 'png' }, { address: '$4000', kind: 'bitmap', length: 9000 }, { address: '$4000', screen: '$fff0' },
      { address: '$2000', kind: 'sprites', end: '$2000' }, { address: '$2040' },
    ]);
    expect(a.wants.map(w => w.line)).toEqual([13]);
    expect(a.refused.map(r => r.line)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    const why = a.refused.map(r => r.why);
    expect(why[0]).toBe('sprites are 64 bytes each: 100 bytes is not whole sprites');
    expect(why[1]).toBe('a character is 8 bytes: 5 bytes is not whole characters');
    expect(why[2]).toBe('give end (the address after the last byte) or length');
    expect(why[3]).toContain('music is added as its music block');
    expect(why[4]).toBe('kind: "tiles" is none of sprites, chars, bitmap');
    expect(why[5]).toContain('end and length go with kind');
    expect(why[6]).toContain('the program has no name "nowhere"');
    expect(why[7]).toBe('colors.fg: a C64 colour is 0-15');
    expect(why[8]).toBe('format: "png" is none of koala, ocp, art, doodle');
    expect(why[9]).toBe('a bitmap is 8000 bytes: 9000 given');
    expect(why[10]).toBe('screen: 1000 bytes from $fff0 run past $ffff');
    expect(why[11]).toContain('is not after the start');
  });

  it('wants one item at least, and no more than a call may have', () => {
    expect(mcpLibraryAsk({}, names)).toEqual({ error: 'items: give at least one thing to add' });
    expect(mcpLibraryAsk({ items: [] }, names)).toEqual({ error: 'items: give at least one thing to add' });
    expect(mcpLibraryAsk({ items: Array.from({ length: 17 }, () => ({ address: '$2000' })) }, names)).toEqual({ error: 'items: at most 16 in one call (17 given)' });
  });

  it('answers with the files as the library names them, what it had already and what could not be added', () => {
    const p = plan({
      adds: [add({ line: 1 }), add({ line: 4, kind: 'sid', name: 'tune', text: 'SIDs: tune (PSID, $1800-$19cc)' })],
      there: [{ line: 3, text: 'Chars: charset_2800 (256 characters, $2800-$2fff)', file: 'Chars\\showcase - charset_2800 ($2800-$2fff).64c' }],
      refused: [{ line: 2, why: '$0810 is in a code block ($0810-$08ff)' }],
    });
    expect(mcpLibraryNot(p)).toEqual([
      'item 2: $0810 is in a code block ($0810-$08ff)',
      'item 3: Chars: charset_2800 (256 characters, $2800-$2fff): the library has these bytes already, as Chars\\showcase - charset_2800 ($2800-$2fff).64c (again: true adds them once more)',
    ]);
    const a = mcpLibraryAnswer(p, 'done', { files: ['Sprites\\showcase - spr_2000 ($2000-$203f).spr', 'SIDs\\showcase - tune ($1800-$19cc).sid'] });
    expect(a.isError).toBeUndefined();
    expect(a.text.split('\n')).toEqual([
      'Added 2 files to the library:',
      '- item 1: Sprites\\showcase - spr_2000 ($2000-$203f).spr  (Sprites: spr_2000 (1 sprite, $2000-$203f))',
      '- item 4: SIDs\\showcase - tune ($1800-$19cc).sid  (SIDs: tune (PSID, $1800-$19cc))',
      'Not added (2):',
      '- item 2: $0810 is in a code block ($0810-$08ff)',
      '- item 3: Chars: charset_2800 (256 characters, $2800-$2fff): the library has these bytes already, as Chars\\showcase - charset_2800 ($2800-$2fff).64c (again: true adds them once more)',
      'The Library tab in Mimir shows them. Nothing of the project was changed.',
    ]);
  });

  it('is no failure when the library has it all, and one when nothing could be added or the adding stopped', () => {
    const had = mcpLibraryAnswer(plan({ there: [{ line: 1, text: 'Sprites: spr_2000 (4 sprites, $2000-$20ff)', file: 'Sprites\\a.spr' }] }), 'done');
    expect(had.isError).toBeUndefined();
    expect(had.text).toMatch(/^Nothing was added to the library:\n- item 1: .*the library has these bytes already, as Sprites\\a\.spr/);
    const none = mcpLibraryAnswer(plan({ refused: [{ line: 1, why: 'no' }] }), 'done');
    expect(none).toEqual({ text: 'Nothing was added to the library:\n- item 1: no', isError: true });
    const stopped = mcpLibraryAnswer(plan({ adds: [add({ line: 1 }), add({ line: 2, text: 'Sprites: b (1 sprite)' })] }), 'done', { files: ['Sprites\\a.spr'], error: 'the disk is full' });
    expect(stopped.isError).toBe(true);
    expect(stopped.text).toContain('Added 1 file to the library:\n- item 1: Sprites\\a.spr');
    expect(stopped.text).toContain('Then the adding stopped: the disk is full. Not added (1):\n- item 2: Sprites: b (1 sprite)');
  });

  it('says so when the user declined, did not answer, or lets clients read only', () => {
    const p = plan({ adds: [add({})] });
    for (const [outcome, said] of [['declined', 'The user declined it in Mimir: nothing was added to the library.'], ['unanswered', 'The user did not answer in Mimir in time'], ['readonly', 'Mimir is set to let MCP clients read only']] as const) {
      const a = mcpLibraryAnswer(p, outcome);
      expect(a.isError).toBe(true);
      expect(a.text).toContain(said);
      expect(a.text).toContain('What was asked for:\n- item 1: Sprites: spr_2000 (1 sprite, $2000-$203f)');
    }
  });
});
