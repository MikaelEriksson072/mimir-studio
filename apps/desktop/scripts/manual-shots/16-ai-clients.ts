/* The pictures of docs/manual/16-ai-clients.md (scripts/manual-shots.ts makes them, see its head). One entry a picture: its
 * name is its file in docs/manual/images, and its markers are numbered as the list under the picture is
 * (test/manual.test.ts counts them: one marker a line, each line starting with `page =>`, `{ at:` or a helper's call).
 * The MCP server is on in the profile's settings; the client is the official MCP client, calling as an assistant would. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { button, stubDialogs, type Shot } from '../manual-shots';
import { ready } from './10-assembler';
import { opened, sunset } from './18-paint';

const settings = (page: Page): Locator => page.getByRole('dialog', { name: 'Settings' });
const approve = (page: Page): Locator => page.getByRole('alertdialog', { name: 'An AI client asks to change the project' });
const approveLibrary = (page: Page): Locator => page.getByRole('alertdialog', { name: 'An AI client asks to add to the library' });
const approveTracker = (page: Page): Locator => page.getByRole('alertdialog', { name: 'An AI client asks to change the song in SidTracker' });
const approvePaint = (page: Page): Locator => page.getByRole('alertdialog', { name: 'An AI client asks to change the picture in Paint' });
const activity = (page: Page): Locator => page.getByRole('dialog', { name: 'MCP: what AI clients asked' });
const panels = (page: Page): Locator => page.getByRole('region', { name: 'Panels' });
const term = (page: Page): Locator => page.getByRole('region', { name: 'MCP terminal' });

/** a client connected to the app's server, named as Claude Code names itself */
async function connect(page: Page): Promise<Client> {
  const s = await page.evaluate(() => (window as unknown as { kr: { mcpStatus(): Promise<{ url: string; token: string }> } }).kr.mcpStatus());
  const client = new Client({ name: 'claude-code', version: '2.1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(s.url), { requestInit: { headers: { Authorization: `Bearer ${s.token}` } } }));
  return client;
}
const CHANGES = {
  reason: 'The loop at $0862 waits for the space bar, and setup_screen draws the frame round the logo',
  changes: [
    { op: 'name', address: '$0862', name: 'wait_space' },
    { op: 'comment', address: '$0862', text: 'wait until space is pressed' },
    { op: 'block_comment', address: 'setup_screen', text: 'Clears the screen and draws the logo\'s frame' },
    { op: 'name', address: '$0810', name: 'irq_top' },
  ],
};

/** the Assembler project of the picture of a client's change to its files */
/** run_script's picture: a script that comments every instruction that sets the border colour */
const SCRIPT = {
  apply: true,
  reason: 'Comment every instruction that sets the border colour, to see which interrupts change it',
  code: [
    '// every instruction that sets the border colour',
    'let n = 0;',
    'for (const b of blocks.all.filter(b => b.type === "code"))',
    '  for (let a = b.start; a < b.end - 2; a++)',
    '    if (mem[a] === 0x8d && word(a + 1) === 0xd020) { note(a, "sets the border colour"); n++; }',
    'print(n, "places set the border colour");',
  ].join('\n'),
};
/** library_add's picture: the showcase's tune and its graphics, and one thing that is neither */
const LIBRARY = {
  reason: 'The demo\'s tune and graphics, to have for other projects',
  items: [
    { address: '$1800', name: 'Showcase tune', author: 'Mimir' },
    { address: '$2000' },
    { address: '$2800' },
    { address: '$4000' },
    { address: '$0810' },
  ],
};
/** tracker_edit's picture: a short tune with its sounds, asked for in the empty song */
/** a sailing boat on the sea of the sunset, drawn as a client does it */
const BOAT = {
  reason: 'A sailing boat in front of the island to the right, as you asked, with its light on the water',
  layer: 'Evening',
  steps: [
    { do: 'path', d: 'M212 138 H268 L260 148 H220 Z', fill: 'brown', color: 'black' },
    { do: 'line', points: '240,92 240,138', color: 'brown', size: 2 },
    { do: 'path', d: 'M244 94 L266 132 H244 Z', fill: 'white' },
    { do: 'path', d: 'M236 98 L218 132 H236 Z', fill: 'light grey' },
    { do: 'rect', x: 220, y: 150, w: 40, h: 6, fill: '6+1:30' },
  ],
};
const MUSIC = {
  reason: 'A short tune in D minor, as you asked: a bass, chords as an arpeggio, and a melody from the second scene on',
  song: { title: 'Bifrost', author: 'Mimir', bpm: 125 },
  instruments: [
    { number: '01', from: 'Bass with kick', name: 'Bass' },
    { number: '02', from: 'Minor chord' },
    { number: '03', name: 'Melody', attack: 1, decay: 8, sustain: 10, release: 9, steps: [{ wave: 'pulse' }], pulse: { points: [[0, 1200], [60, 2800], [120, 1200]], loop: 1 }, vibrato: { speed: 3, depth: 4, delay: 16 } },
  ],
  patterns: [
    { number: 1, name: 'Bass', instrument: '01', notes: '0: D-2 . . . | D-2 . . . | A-2 . . . | D-2 . . .\n16: C-2 . . . | C-2 . . . | G-2 . . . | C-2 . . .' },
    { number: 2, name: 'Chords', instrument: '02', notes: '0: D-4 .*15\n16: C-4 .*15' },
    { number: 3, name: 'Melody', instrument: '03', notes: '0: A-4 . . . | D-5 . . . | F-5 . E-5 . | D-5 . . .\n16: C-5 .*7 | = .*7' },
  ],
  scenes: [{ number: 1, name: 'Intro', voices: [1, 2], rows: 32 }, { number: 2, name: 'Verse', voices: [1, 2, 3] }],
  order: [1, 2, 2],
};
const HELLO = [
  'BasicUpstart2(start)', '', 'start:  lda #$00', '        sta $d020', '        sta $d021', '        ldx #0', 'loop:   lda message,x', '        beq done', '        sta $0400,x',
  '        inx', '        bne loop', 'done:   rts', '', 'message:', '        .text "hello from mimir"', '        .byte 0', '',
].join('\n');
const EDITS = {
  reason: 'The letters are written with no colour set: write white into the colour RAM for each, on a blue screen',
  edits: [
    { file: 'main.asm', from: 3, to: 3, text: 'start:  lda #$06' },
    { file: 'main.asm', from: 10, text: '        lda #$01\n        sta $d800,x' },
  ],
};
/** script_block's picture: a program that shows sprite 0 and has no sprite yet, and the block a client asks for */
const SHIP = [
  'BasicUpstart2(start)', '', 'start:  lda #(ship & $3fff) / 64', '        sta $07f8', '        lda #1', '        sta $d015', '        lda #120', '        sta $d000', '        sta $d001',
  '        rts', '', '* = $2000 "sprites"', '',
].join('\n');
const BLOCK = {
  file: 'main.asm', line: 13, script: 'anim_star', inputs: { frames: 8, filled: false }, outputs: { sprites: 'ship', count: 'ship_frames' },
  reason: 'The program shows sprite 0 and has no sprite yet: a star that turns, in eight frames',
};

export const SHOTS: Shot[] = [
  {
    name: 'mcp-settings',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await settings(page).getByRole('tab', { name: 'MCP', exact: true }).click();
      await settings(page).locator('#mcp-command').waitFor();
    },
    area: page => settings(page),
    callouts: [
      page => settings(page).getByLabel('Let AI clients on this computer connect (MCP server)'),
      page => settings(page).getByLabel('What clients may do'),
      page => settings(page).getByLabel('Port'),
      { at: page => settings(page).locator('#mcp-status'), place: 'left' },
      { at: page => settings(page).locator('#mcp-command'), place: 'left' },
      { at: page => settings(page).locator('#mcp-install'), place: 'left' },
      page => settings(page).getByRole('button', { name: 'Copy as JSON' }),
      page => settings(page).getByRole('button', { name: 'New key' }),
    ],
  },
  {
    // the MCP tab the first time it is shown, the server off as the app comes (nothing is started)
    name: 'mcp-tab',
    // (the side panel and the inspector narrow: the row's buttons stand apart from the note's)
    storage: { 'kr.bottomPanel': 'true', 'kr.sizes': '{"side":200,"insp":240,"bottom":230}' },
    setup: async ({ page }) => {
      await panels(page).getByRole('tab', { name: 'MCP', exact: true }).click();
      await term(page).getByRole('button', { name: /^Switch the server on and start/ }).waitFor();
      await page.waitForTimeout(300);
    },
    area: page => [panels(page).getByRole('tablist'), term(page).locator('.mcp-term-bar'), term(page).getByRole('note')],
    pad: 30,
    zoom: 1.25,
    callouts: [
      { at: page => panels(page).getByRole('tab', { name: 'MCP', exact: true }), place: 'top' },
      { at: page => term(page).getByRole('status'), place: 'right' },
      { at: page => term(page).getByRole('button', { name: /^Switch the server on and start/ }), place: 'bottom' },
      { at: page => term(page).getByRole('button', { name: 'Start without it' }), place: 'bottom' },
      { at: page => term(page).getByRole('button', { name: 'Start', exact: true }), place: 'bottom' },
      { at: page => term(page).getByRole('button', { name: 'Stop', exact: true }), place: 'bottom' },
      { at: page => term(page).getByRole('button', { name: 'MCP settings' }), place: 'bottom' },
    ],
  },
  {
    name: 'mcp-approve',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'annotate', arguments: CHANGES }).catch(() => undefined);
      await approve(page).waitFor();
    },
    area: page => approve(page),
    callouts: [
      { at: page => approve(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approve(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approve(page).getByLabel('Changes', { exact: true }), place: 'left' },
      { at: page => approve(page).getByLabel('Not possible'), place: 'left' },
      page => approve(page).getByRole('button', { name: 'Decline' }),
      page => approve(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-approve-write',
    start: 'start',
    settings: { mcpOn: true },
    prepare: ({ work }) => { mkdirSync(join(work, 'hello')); writeFileSync(join(work, 'hello', 'main.asm'), HELLO); },
    setup: async ctx => {
      const { page } = ctx;
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [join(ctx.work, 'hello')] });
      await button(page, 'Open folder…').click();
      await ready(page);
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'asm_write', arguments: EDITS }).catch(() => undefined);
      await approve(page).waitFor();
    },
    area: page => approve(page),
    callouts: [
      { at: page => approve(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approve(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approve(page).getByLabel('Changes to main.asm'), place: 'left' },
      { at: page => approve(page).locator('#mcp-write-check'), place: 'left' },
      page => approve(page).getByRole('button', { name: 'Decline' }),
      page => approve(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-approve-block',
    start: 'start',
    settings: { mcpOn: true },
    prepare: ({ work }) => { mkdirSync(join(work, 'ship')); writeFileSync(join(work, 'ship', 'main.asm'), SHIP); },
    setup: async ctx => {
      const { page } = ctx;
      await button(page, 'Assembler…').click();
      await stubDialogs(ctx.app, { open: [join(ctx.work, 'ship')] });
      await button(page, 'Open folder…').click();
      await page.locator('.scr-editor .view-lines').first().waitFor();
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'script_block', arguments: BLOCK }).catch(() => undefined);
      await approve(page).waitFor();
    },
    area: page => approve(page),
    callouts: [
      { at: page => approve(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approve(page).getByLabel('The script block'), place: 'left' },
      { at: page => approve(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approve(page).getByLabel('Changes to main.asm'), place: 'left' },
      { at: page => approve(page).locator('#mcp-write-check'), place: 'left' },
      page => approve(page).getByRole('button', { name: 'Decline' }),
      page => approve(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-approve-script',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'run_script', arguments: SCRIPT }).catch(() => undefined);
      await approve(page).waitFor();
      await approve(page).locator('.mcp-script summary').click();
    },
    area: page => approve(page),
    callouts: [
      { at: page => approve(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approve(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approve(page).getByLabel('Changes', { exact: true }), place: 'left' },
      { at: page => approve(page).locator('.mcp-script summary'), place: 'left' },
      page => approve(page).getByRole('button', { name: 'Decline' }),
      page => approve(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-approve-library',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'library_add', arguments: LIBRARY }).catch(() => undefined);
      await approveLibrary(page).waitFor();
    },
    area: page => approveLibrary(page),
    callouts: [
      { at: page => approveLibrary(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approveLibrary(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approveLibrary(page).getByLabel('Files to add'), place: 'left' },
      { at: page => approveLibrary(page).getByLabel('Not added'), place: 'left' },
      page => approveLibrary(page).getByRole('button', { name: 'Decline' }),
      page => approveLibrary(page).getByRole('button', { name: 'Add', exact: true }),
    ],
  },
  {
    name: 'mcp-approve-tracker',
    // (a port of its own: a Mimir that is open on this computer has the usual one, and would be asked in its place)
    settings: { mcpOn: true, mcpPort: 6474 },
    setup: async ({ page }) => {
      const client = await connect(page);
      // (not waited for: the call is answered when the dialog is, and the app closes with it open)
      void client.callTool({ name: 'tracker_edit', arguments: MUSIC }).catch(() => undefined);
      await approveTracker(page).waitFor();
    },
    area: page => approveTracker(page),
    callouts: [
      { at: page => approveTracker(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approveTracker(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approveTracker(page).getByLabel('Changes', { exact: true }), place: 'left' },
      page => approveTracker(page).getByRole('button', { name: 'Decline' }),
      page => approveTracker(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-approve-paint',
    start: 'empty',
    settings: { mcpOn: true, mcpPort: 6474 },
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset({ still: true }));
      const client = await connect(page);
      // (not waited for, as above)
      void client.callTool({ name: 'paint_draw', arguments: BOAT }).catch(() => undefined);
      await approvePaint(page).waitFor();
      await page.waitForTimeout(300);
    },
    area: page => approvePaint(page),
    callouts: [
      { at: page => approvePaint(page).locator('.modal-head span').first(), place: 'left' },
      { at: page => approvePaint(page).locator('.mcp-reason'), place: 'left' },
      { at: page => approvePaint(page).getByRole('img', { name: 'As it is' }), bare: true },
      { at: page => approvePaint(page).getByRole('img', { name: 'As it would be' }), bare: true },
      { at: page => approvePaint(page).getByLabel('Changes', { exact: true }), place: 'left' },
      page => approvePaint(page).getByRole('button', { name: 'Decline' }),
      page => approvePaint(page).getByRole('button', { name: 'Apply' }),
    ],
  },
  {
    name: 'mcp-activity',
    settings: { mcpOn: true },
    setup: async ({ page }) => {
      const client = await connect(page);
      const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });
      await call('project_overview');
      await call('listing', { from: 'start', lines: 60 });
      await call('xrefs', { address: 'setup_screen' });
      await call('search', { bytes: 'a9 ?? 8d 20 d0' });
      await call('memory', { address: '$c000' });
      const asked = call('annotate', CHANGES);
      await approve(page).waitFor();
      await approve(page).getByRole('button', { name: 'Apply' }).click();
      await asked;
      await call('listing', { from: 'wait_space', lines: 20 });
      await client.close();
      await page.getByRole('button', { name: 'MCP server', exact: true }).click();
      await activity(page).waitFor();
    },
    area: page => [page.getByRole('button', { name: 'MCP server', exact: true }), activity(page)],
    callouts: [
      { at: page => page.getByRole('button', { name: 'MCP server', exact: true }), place: 'left' },
      { at: page => activity(page).getByRole('status'), place: 'left' },
      { at: page => activity(page).locator('tbody tr').filter({ hasText: 'annotate' }), place: 'left' },
      { at: page => activity(page).locator('tbody tr').filter({ hasText: 'memory' }), place: 'left' },
      page => activity(page).getByRole('button', { name: 'Settings…' }),
    ],
  },
];
