/* Paint's MCP tools in the real app (spec 13.11): an AI client (the official MCP client) sees the picture that is open in Paint,
 * draws in it, makes layers and frames, plays them to the user, and saves, opens and exports. The user is shown the picture as it
 * is and as it would be first; a call is one step to undo; what the user is in the middle of is never drawn over, and a picture
 * that is not saved is asked about by Paint itself. What the steps draw is in the core's own tests (mcp-paint-*.test.ts). */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { convColors, newPaint, readSpriteAnim, paintBytes, rgbHex } from '@mimir/core';
import { expect, test } from './fixtures';
import type { McpStatus } from '../shared/mcp';
import { dialogOptions, stubDialogs, toast, waitForListing } from './helpers';
import { dialog, field, frameList, fromMenu, inkAt, inks, layers, paintFile, places, savedAs, title } from './paint-helpers';

/** a port nothing listens on */
const freePort = () => new Promise<number>((done, fail) => {
  const s = createServer();
  s.once('error', fail);
  s.listen(0, '127.0.0.1', () => { const a = s.address(); const port = typeof a === 'object' && a ? a.port : 0; s.close(() => done(port)); });
});
interface PageApi { mcpStatus(): Promise<McpStatus>; setSettings(s: object): Promise<unknown> }
/** a screenshot for a person looking at the work (MIMIR_E2E_SHOTS: the folder they go in) */
const shot = async (page: Page, name: string) => { if (process.env.MIMIR_E2E_SHOTS) await page.screenshot({ path: join(process.env.MIMIR_E2E_SHOTS, `${name}.png`) }); };
interface Content { type: string; text?: string; data?: string; mimeType?: string }

/** the MCP server on, and a client connected to it */
async function withMcp(page: Page, o: { start?: boolean } = {}) {
  const port = await freePort(), settings = page.getByRole('dialog', { name: 'Settings' });
  const access = async (to: 'read' | 'ask' | 'write', on = false) => {
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await settings.getByRole('tab', { name: 'MCP', exact: true }).click();
    if (on) { await settings.getByLabel('Let AI clients on this computer connect (MCP server)').check(); await settings.getByLabel('Port').fill(String(port)); }
    await settings.getByLabel('What clients may do').selectOption(to);
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await expect(settings).toBeHidden();
  };
  // (the start screen has no Settings)
  if (o.start) await page.evaluate((p) => (window as unknown as { kr: PageApi }).kr.setSettings({ mcpOn: true, mcpPort: p }), port);
  else {
    await access('ask', true);
    await expect(page.getByRole('button', { name: 'MCP server', exact: true })).toHaveAttribute('data-state', 'on');
  }
  const status = await page.evaluate(() => (window as unknown as { kr: PageApi }).kr.mcpStatus());
  const client = new Client({ name: 'e2e-client', version: '1.0' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  await client.connect(new StreamableHTTPClientTransport(new URL(status.url), { requestInit: { headers: { Authorization: `Bearer ${status.token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args }), content = (r.content ?? []) as Content[], i = content.find(c => c.type === 'image');
    return { text: content.filter(c => c.type === 'text').map(c => c.text ?? '').join('\n'), isError: !!r.isError, image: i ? { mime: i.mimeType, data: i.data! } : null };
  };
  return { client, call, access };
}
/** an answer's picture, as the window's own decoder reads it: its size, and some of its pixels */
const pixels = (page: Page, png: { mime?: string; data: string }, at: readonly (readonly [number, number])[]) => page.evaluate(async ([data, type, list]) => {
  const b = await createImageBitmap(new Blob([Uint8Array.from(atob(data as string), c => c.charCodeAt(0))], { type: type as string })), c = new OffscreenCanvas(b.width, b.height).getContext('2d')!;
  c.drawImage(b, 0, 0);
  return { size: [b.width, b.height], at: (list as [number, number][]).map(([x, y]) => `#${[...c.getImageData(x, y, 1, 1).data.slice(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('')}`) };
}, [png.data, png.mime ?? '', at] as const);

const SEA = {
  reason: 'A ship at sea, as you asked',
  steps: [
    { do: 'rect', x: 0, y: 120, w: 320, h: 80, fill: '6+14:30' },
    { do: 'ellipse', cx: 250, cy: 50, r: 20, fill: 'yellow' },
    { do: 'path', d: 'M60 110 H160 L140 135 H80 Z', fill: 9 },
    { do: 'pixels', x: 96, y: 96, rows: ['1111', '1..1', '1111'] },
  ],
};

test('MCP: an AI client draws in Paint: shown first, made in one step, seen, animated, played, saved and exported', async ({ app, page, userData, workDir }) => {
  test.setTimeout(240_000);
  await waitForListing(page);
  const { client, call, access } = await withMcp(page);
  const approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the picture in Paint' }), rows = approve.getByRole('list', { name: 'Changes' }).getByRole('listitem');

  await test.step('the seven tools are listed, and the picture is read and seen though the tab was never shown', async () => {
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).slice(26)).toEqual(['paint_picture', 'paint_look', 'paint_kit', 'paint_draw', 'paint_edit', 'paint_play', 'paint_file']);
    expect(tools.filter(t => t.name.startsWith('paint_') && t.annotations?.readOnlyHint).map(t => t.name)).toEqual(['paint_picture', 'paint_look', 'paint_kit']);
    const r = await call('paint_picture');
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toContain('"Untitled", open in Paint: Multicolour (mode mc, format koala: Koala Painter), 320 × 200 pixels.');
    expect(r.text).toContain('* 1 "Layer 1": drawn in, 160 × 200 pixels');
    const see = await call('paint_look', { grid: true });
    expect(see.image?.mime).toBe('image/png');
    expect((await pixels(page, see.image!, [])).size).toEqual([30 + 960, 16 + 600]);
    const kit = (await call('paint_kit')).text;
    for (const s of ['- "Fire" (Mimir\'s)', '- gradient: ', 'Fonts: c64, ']) expect(kit).toContain(s);
    await expect(page.locator('.pnt')).toBeHidden();
  });

  await test.step('what is wrong in a call is all said, and the user is not asked', async () => {
    const r = await call('paint_draw', { steps: [{ do: 'rect', x: 1, y: 1, w: 5, fill: 'mauve' }, { do: 'flood', x: 3, y: 3, color: 77, layer: 'Sky' }] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^Nothing was changed: 4 things are wrong in the call\. Put them right and send all of it again:\n- /);
    for (const s of ['"mauve" is no colour', 'h: it has to be said', 'there is no layer "Sky"', '77 is no colour']) expect(r.text).toContain(s);
    await expect(approve).toBeHidden();
    // (what the schema does not know is refused before Mimir has it)
    expect((await call('paint_draw', { strokes: [] }).catch((e: Error) => ({ text: e.message, isError: true }))).isError).toBe(true);
  });

  await test.step('declined, nothing is drawn', async () => {
    const asked = call('paint_draw', SEA);
    await expect(approve).toBeVisible();
    await expect(approve).toContainText('e2e-client 1.0 asks to change the picture in Paint');
    await expect(approve.locator('q')).toHaveText('A ship at sea, as you asked');
    await expect(rows).toHaveText([/^rect: 0,120 320 × 80.*6 blue \+ 14 light blue \(30 %\)/, /^ellipse: /, /^path: /, /^pixels: /]);
    await expect(approve.getByRole('button', { name: 'Decline' })).toBeFocused();
    // the picture as it is, and as it would be: nothing in the one, the sun in the other (it has its border around it, 32 and 35 wide)
    const sun = (name: string) => approve.getByRole('img', { name }).evaluate(c => [...(c as HTMLCanvasElement).getContext('2d')!.getImageData(250 + 32, 50 + 35, 1, 1).data.slice(0, 3)]);
    await expect.poll(() => sun('As it would be')).toEqual(convColors('pepto')[7]);
    expect(await sun('As it is')).toEqual([0, 0, 0]);
    await shot(page, 'mcp-paint-approve');
    await page.keyboard.press('Escape');
    const r = await asked;
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^The user declined it in Mimir: nothing was changed\./);
    expect((await call('paint_picture')).text).toContain('nothing drawn');
  });

  await test.step('applied, it is in Paint, in the answer as a picture, and one step to undo', async () => {
    const asked = call('paint_draw', SEA);
    await approve.getByRole('button', { name: 'Apply' }).click();
    const r = await asked;
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toMatch(/^Done in Paint, as one step the user can undo there \(Ctrl\+Z\):\n- rect: /);
    const rgb = convColors('pepto');
    expect(await pixels(page, r.image!, [[250 * 3, 50 * 3], [110 * 3, 120 * 3], [5, 5]])).toEqual({ size: [960, 600], at: [rgbHex(rgb[7]), rgbHex(rgb[9]), rgbHex(rgb[0])] });
    await expect(toast(page, /^e2e-client 1\.0 made 4 changes to the picture in Paint over MCP/)).toBeVisible();
    await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible();
    await shot(page, 'mcp-paint-made');
    await field(page).hover();
    await page.keyboard.press('Control+z');
    await expect.poll(async () => (await call('paint_picture')).text).toContain('nothing drawn');
    await page.keyboard.press('Control+y');
    await expect.poll(async () => (await call('paint_picture')).text).toContain('7 yellow');
    const d = await savedAs(page, app, join(workDir, 'sea.mpnt'));
    expect([inkAt(d, 250, 50), inkAt(d, 110, 120), inkAt(d, 96, 96), inkAt(d, 98, 97), inkAt(d, 5, 5)]).toEqual([7, 9, 1, 255, 255]);
    expect([...inks(d, 200, 140, 64, 32).keys()].sort((a, b) => a - b)).toEqual([6, 14]);
  });

  await test.step('what it did last it takes back itself, and never what the user did', async () => {
    const more = call('paint_draw', { steps: [{ do: 'text', text: 'MIMIR', x: 8, y: 8, color: 1 }] });
    await approve.getByRole('button', { name: 'Apply' }).click();
    // (the C64's own letters, each pixel of them one of the layer's: two wide in multicolour)
    expect(await more).toMatchObject({ isError: false, text: expect.stringContaining('"MIMIR" at 8,8, 80 × 8 of the screen\'s pixels, in 1 white') });
    const back = call('paint_edit', { undo: true });
    await expect(approve).toContainText('asks to take back its own last change to "sea" in Paint');
    await approve.getByRole('button', { name: 'Undo it' }).click();
    expect((await back).text).toMatch(/^Undone: the picture is as it was before your last change\.\nFrame 1 of "sea"/);
    const again = await call('paint_edit', { undo: true, steps: [{ do: 'add_layer' }] });
    expect(again).toMatchObject({ isError: true, text: expect.stringContaining('undo: true is given alone') });
    await page.keyboard.press('b');
    const at = await places(page), p = at(20, 20);
    await page.mouse.click(p.x, p.y);
    const no = await call('paint_edit', { undo: true });
    expect(no).toMatchObject({ isError: true, text: expect.stringMatching(/^The last thing done in Paint is not yours: "/) });
    await page.keyboard.press('Control+z');
    await expect(approve).toBeHidden();
  });

  await test.step('layers, frames and a movement, all in one step', async () => {
    const asked = call('paint_edit', { reason: 'The gull flies', steps: [{ do: 'picture', border: 6, open_border: 'ends' }, { do: 'add_layer', kind: 'hires', name: 'Gull', x: 20, y: 30 }, { do: 'add_frames', count: 7, time: 4, clip: 'Fly', way: 'pingpong' }] });
    await expect(rows).toHaveCount(3);
    await approve.getByRole('button', { name: 'Apply' }).click();
    expect((await asked).isError).toBe(false);
    await expect(frameList(page)).toHaveCount(8);
    await expect(layers(page)).toHaveCount(2);
    await access('write');
    const r = await call('paint_draw', { layer: 'Gull', frames: 'all', steps: [{ do: 'pixels', origin: 'sprite 1', rows: ['1......1', '.11..11.', '...11...'] }] });
    expect(r.isError, r.text).toBe(false);
    const m = await call('paint_edit', { steps: [{ do: 'move', layer: 'Gull', dx: 210, dy: -40, frames: 'all' }] });
    expect(m.isError, m.text).toBe(false);
    expect((await call('paint_picture', { layer: 'Gull' })).text).toMatch(/frame 1: at 20,30; drawn in 20,30 8 × 3: 1 white 8\n(.*\n)*.*frame 8: at 230,-10;/);
    const sheet = await call('paint_look', { frames: 'Fly', grid: false });
    expect(sheet.text).toMatch(/^Frames 2-8 of "sea", as the C64 shows it, each with its number over it/);
    expect(sheet.image).not.toBeNull();
    await shot(page, 'mcp-paint-frames');
  });

  await test.step('it plays to the user, is stopped, and shows them a place', async () => {
    const r = await call('paint_play', { do: 'play', clip: 'Fly' });
    expect(r.text).toMatch(/^"sea" plays to the user: the clip "Fly", frames 2-8, \d\.\d seconds, round and round until it is stopped/);
    expect((await call('paint_picture')).text).toContain('and it is being played');
    expect((await call('paint_play', { do: 'stop' })).text).toMatch(/^Stopped at frame \d\.$/);
    expect((await call('paint_play', { do: 'stop' })).text).toBe('Nothing was playing.');
    expect((await call('paint_play', { do: 'show', frame: 3, layer: 'Layer 1', select: '230,30,40,40' })).text).toBe('Shown to the user in Paint: frame 3, layer "Layer 1", 230,30 40 × 40 selected.');
    await expect(frameList(page).nth(2)).toHaveAttribute('aria-selected', 'true');
    const t = (await call('paint_picture')).text;
    expect(t).toContain('The user has selected 230,30 40 × 40'); expect(t).toContain('* 2 "Layer 1"');
    await shot(page, 'mcp-paint-shown');
    // what is selected is where it draws, when it says so
    await call('paint_draw', { steps: [{ do: 'recolor', map: 'yellow>orange', within: 'selection', frames: 'all' }] });
    expect((await call('paint_play', { do: 'show', select: 'none' })).text).toContain('nothing selected');
    expect((await call('paint_play', { do: 'show', clip: 'Run' })).text).toContain('there is no clip called "Run": "Fly"');
  });

  await test.step('it is saved over its file when the user allows it, and where they say', async () => {
    await access('ask');
    const asked = call('paint_file', { do: 'save', reason: 'The gull flies now' });
    await expect(approve).toContainText('asks to save "sea" over its file, ');
    await shot(page, 'mcp-paint-save');
    await approve.getByRole('button', { name: 'Save', exact: true }).click();
    expect((await asked).isError).toBe(false);
    const d = paintFile(join(workDir, 'sea.mpnt'));
    expect([d.frames.length, d.layers.length, d.clips[0]?.name, inkAt(d, 250, 50, { frame: 7 })]).toEqual([8, 2, 'Fly', 8]);
    expect((await call('paint_file', { do: 'save' })).text).toMatch(/^"sea" is saved already, in /);
    await stubDialogs(app, { save: join(workDir, 'copy.mpnt') });
    expect((await call('paint_file', { do: 'save_as' })).text).toContain('copy');
    expect(existsSync(join(workDir, 'copy.mpnt'))).toBe(true);
  });

  await test.step('it is exported as a C64 file, a program and a GIF, where the user says, and put in the library', async () => {
    const d = paintFile(join(workDir, 'copy.mpnt')), out = async (args: object, name: string) => { await stubDialogs(app, { save: join(workDir, name) }); const r = await call('paint_file', { do: 'export', ...args }); expect(r.isError, r.text).toBe(false); expect(r.text).toMatch(/^Exported as /); return readFileSync(join(workDir, name)); };
    expect(Buffer.compare(await out({ as: 'c64', frames: 1 }, 'sea.kla'), Buffer.from(paintBytes(d, 0, 'c64')))).toBe(0);
    expect((await dialogOptions(app)).at(-1)?.defaultPath).toMatch(/\.kla$/);
    const prg = await out({ as: 'prg' }, 'sea.prg'); expect([prg[0] | (prg[1] << 8), prg.length > 9000]).toEqual([0x0801, true]);
    expect((await out({ as: 'gif', scale: 1 }, 'sea.gif')).subarray(0, 6).toString('latin1')).toBe('GIF89a');
    expect((await out({ as: 'kickass' }, 'sea.asm')).toString('utf8')).toContain('BasicUpstart');
    // (a client can name no place of its own while no Assembler project is open)
    expect(await call('paint_file', { do: 'export', file: 'x.kla' })).toMatchObject({ isError: true, text: expect.stringContaining('no Assembler project is open in Mimir') });
    const asked = call('paint_file', { do: 'library' });
    await expect(approve).toContainText(/asks to add frame \d of "sea|asks to add frame \d of "copy/);
    await approve.getByRole('button', { name: 'Add', exact: true }).click();
    expect((await asked).text).toContain('library');
    const lib = join(userData, 'library', 'Bitmaps');
    expect(existsSync(lib) ? readdirSync(lib).filter(f => f.endsWith('.kla')) : []).toHaveLength(1);
  });

  await test.step('another picture: one that is not saved is asked about by Paint, also when clients may change without asking', async () => {
    await access('write');
    await call('paint_draw', { steps: [{ do: 'line', points: '0,0 319,199', color: 1 }] });
    await expect(approve).toBeHidden();
    const name = (await title(page).textContent())!, asked = call('paint_file', { do: 'new', mode: 'sprites', name: 'Hero', cols: 2, rows: 1, hires: 1, multicolor: 1 }), ask = dialog(page, 'Save the picture first?');
    await expect(ask).toBeVisible();
    await shot(page, 'mcp-paint-new');
    // while it stands there nothing else is done with the picture, and a call says so
    await ask.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(await asked).toMatchObject({ isError: true, text: `The user kept the picture that is open, "${name}": nothing was changed.` });
    const go = call('paint_file', { do: 'new', mode: 'sprites', name: 'Hero', cols: 2, rows: 1, hires: 1, multicolor: 1 });
    await ask.getByRole('button', { name: 'Do not save' }).click();
    const r = await go;
    expect(r.isError, r.text).toBe(false);
    expect(r.text).toMatch(/^A new picture is open: Sprites, 2 × 1 sprites in 2 layers\. paint_draw draws in it\.\n"Hero", open in Paint: Sprites \(mode sprites\), 2 × 1 sprites, 48 × 21 pixels\./);
    await expect(title(page)).toHaveText('Hero');
    // from the library by its name, which nothing stands in the way of
    const lib = readdirSync(join(userData, 'library', 'Bitmaps')).find(f => f.endsWith('.kla'))!;
    const open = await call('paint_file', { do: 'open', from: 'library', name: lib });
    expect(open.isError, open.text).toBe(false);
    expect(open.text).toContain('the library\'s file stays as it is.');
    expect((await call('paint_file', { do: 'open', from: 'library', name: 'Dragon' })).text).toContain('The library has no picture, characters or sprites called "Dragon".');
  });

  await test.step('a client that is to read only looks, and does nothing', async () => {
    await access('read');
    for (const [tool, args] of [['paint_draw', { steps: [{ do: 'line', points: '1,1', color: 2 }] }], ['paint_edit', { steps: [{ do: 'picture', name: 'Mine' }] }], ['paint_edit', { undo: true }], ['paint_play', { do: 'show', frame: 1 }], ['paint_file', { do: 'new' }]] as const) {
      const r = await call(tool, args);
      expect(r.isError, tool).toBe(true); expect(r.text, tool).toContain('Mimir is set to let MCP clients read only');
    }
    for (const tool of ['paint_picture', 'paint_look', 'paint_kit']) expect((await call(tool)).isError, tool).toBe(false);
  });
  await client.close();
});

test('MCP: what the user is doing in Paint is waited for, and what they only try is not drawn over', async ({ page, app, workDir }) => {
  test.setTimeout(180_000);
  await waitForListing(page);
  const { client, call, access } = await withMcp(page);
  await access('write');
  await call('paint_file', { do: 'new', mode: 'hires', name: 'Both' });
  await expect(title(page)).toHaveText('Both');

  await test.step('a stroke in the middle of being drawn: the call is made when it is let go, and both are there', async () => {
    const at = await places(page), [a, b] = [at(40, 40), at(80, 40)];
    await page.keyboard.press('b');
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 });
    let done = false;
    const asked = call('paint_draw', { steps: [{ do: 'rect', x: 200, y: 100, w: 16, h: 16, fill: 5 }] }).then((r) => { done = true; return r; });
    await page.waitForTimeout(700);
    expect(done).toBe(false);
    await page.mouse.up();
    expect((await asked).isError).toBe(false);
    const d = await savedAs(page, app, join(workDir, 'both.mpnt'));
    expect(inkAt(d, 60, 40)).not.toBe(255); expect(inkAt(d, 208, 108)).toBe(5);
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z');
    await expect.poll(async () => (await call('paint_picture')).text).toContain('nothing drawn');
    await page.keyboard.press('Control+y'); await page.keyboard.press('Control+y');
  });

  await test.step('calls that come at once are done one after the other', async () => {
    const all = await Promise.all([1, 2, 3, 4, 5].map(c => call('paint_draw', { picture: false, steps: [{ do: 'rect', x: c * 16, y: 160, w: 16, h: 8, fill: c }] })));
    expect(all.map(r => r.isError)).toEqual([false, false, false, false, false]);
    const d = await savedAs(page, app, join(workDir, 'both.mpnt'));
    expect([1, 2, 3, 4, 5].map(c => inkAt(d, c * 16 + 8, 164))).toEqual([1, 2, 3, 4, 5]);
  });

  await test.step('the tab is brought forward for a picture once, and the user goes where they like meanwhile', async () => {
    await page.getByRole('tab', { name: 'Listing', exact: true }).click();
    expect((await call('paint_draw', { steps: [{ do: 'line', points: '10,10 30,10', color: 3 }] })).isError).toBe(false);
    await expect(toast(page, /^e2e-client 1\.0 made 1 change to the picture in Paint over MCP/)).toHaveCount(1);
    await expect(page.locator('.pnt')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Paint', exact: true }).click();
    await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible();
  });

  await test.step('Adjust and dither open beside the picture: nothing is done until the user is done with it', async () => {
    await fromMenu(page, 'Picture', /^Adjust and dither/);
    const r = await call('paint_draw', { steps: [{ do: 'line', points: '1,1', color: 2 }] });
    expect(r).toMatchObject({ isError: true, text: expect.stringMatching(/^The user has Adjust and dither open beside the picture in Paint/) });
    expect((await call('paint_look')).isError).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await call('paint_draw', { steps: [{ do: 'line', points: '1,1', color: 2 }] })).isError).toBe(false);
  });
  await client.close();
});

test('MCP: graphics of the program that is open are opened in Paint', async ({ page }) => {
  test.setTimeout(180_000);
  await waitForListing(page);
  await page.getByRole('button', { name: 'Demo', exact: true }).click();
  await expect(toast(page, 'Showcase loaded: the Bookmarks view is a tour of it, F2 goes to the next stop')).toBeVisible();
  await waitForListing(page);
  const { client, call } = await withMcp(page), approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the picture in Paint' });
  const asked = call('paint_file', { do: 'open', from: 'program', address: 'spr_2000' });
  await expect(approve).toContainText(/asks to open .*, from the program in Paint\. "Untitled", which is open there now, has nothing that is not saved\./);
  await approve.getByRole('button', { name: 'Open it' }).click();
  const r = await asked;
  expect(r.isError, r.text).toBe(false);
  expect(r.text).toMatch(/is open in Paint, as a picture of its own: the program stays as it is\.\n/); expect(r.text).toContain('Sprites (mode sprites)');
  const picture = call('paint_file', { do: 'open', address: '$4000' });
  await approve.getByRole('button', { name: 'Open it' }).click();
  expect((await picture).text).toContain('Multicolour (mode mc');
  expect(await call('paint_file', { do: 'open', from: 'program', address: '$7000' })).toMatchObject({ isError: true, text: expect.stringContaining('$7000') });
  await client.close();
});

test.describe('beside an Assembler project', () => {
  test.use({ start: 'none' });

  test('MCP: a picture of the project\'s is opened, drawn in and saved, and a picture is exported among its files', async ({ workDir, app, page }) => {
    test.setTimeout(180_000);
    const dir = join(workDir, 'mcpart');
    mkdirSync(join(dir, 'gfx'), { recursive: true });
    writeFileSync(join(dir, 'main.asm'), 'BasicUpstart2(start)\nstart:  rts\n');
    const KOALA = paintBytes(newPaint({ mode: 'mc', bg: 6 }), 0, 'c64');
    writeFileSync(join(dir, 'gfx', 'title.kla'), KOALA);
    await page.getByRole('button', { name: 'Assembler…' }).click();
    await stubDialogs(app, { open: [dir] });
    await page.getByRole('button', { name: 'Open folder…' }).click();
    await expect(page.locator('.scr-check')).toContainText('Ready');
    const { client, call, access } = await withMcp(page), approve = page.getByRole('alertdialog', { name: 'An AI client asks to change the picture in Paint' });

    await test.step('the project\'s file, which it is saved in again', async () => {
      const asked = call('paint_file', { do: 'open', from: 'assembler', name: 'gfx/title.kla' });
      await expect(approve).toContainText('asks to open gfx/title.kla in Paint');
      await approve.getByRole('button', { name: 'Open it' }).click();
      const r = await asked;
      expect(r.isError, r.text).toBe(false);
      expect(r.text).toContain('gfx/title.kla is open: paint_file save writes it there again.');
      await access('write');
      expect((await call('paint_draw', { steps: [{ do: 'rect', x: 0, y: 0, w: 16, h: 16, fill: 1 }] })).isError).toBe(false);
      const s = await call('paint_file', { do: 'save' });
      expect(s.isError, s.text).toBe(false);
      const now = readFileSync(join(dir, 'gfx', 'title.kla'));
      expect([now.length, Buffer.compare(now, Buffer.from(KOALA)) !== 0]).toEqual([KOALA.length, true]);
      expect((await call('paint_file', { do: 'open', from: 'assembler', name: 'gfx/none.kla' })).text).toContain('has no file gfx/none.kla');
    });

    await test.step('exports are written in its folder, over what is there only when it says so', async () => {
      const first = await call('paint_file', { do: 'export', as: 'c64', file: 'gfx/new.kla' });
      expect(first.isError, first.text).toBe(false);
      expect(first.text).toMatch(/^Written in the Assembler project, Koala Painter \(10,003 bytes\): gfx\/new\.kla\./);
      expect(readFileSync(join(dir, 'gfx', 'new.kla'))).toHaveLength(10003);
      expect(await call('paint_file', { do: 'export', as: 'c64', file: 'gfx/new.kla' })).toMatchObject({ isError: true, text: expect.stringContaining('gfx/new.kla already: give replace: true') });
      await access('ask');
      const over = call('paint_file', { do: 'export', as: 'c64', file: 'gfx/new.kla', replace: true });
      await expect(approve).toContainText('over the file that is there');
      await approve.getByRole('button', { name: 'Write', exact: true }).click();
      expect((await over).isError).toBe(false);
      const source = call('paint_file', { do: 'export', as: 'kickass', file: 'show.asm' });
      await approve.getByRole('button', { name: 'Write', exact: true }).click();
      expect((await source).text).toMatch(/^Written in the Assembler project, source for Kick Assembler/);
      expect(readFileSync(join(dir, 'show.asm'), 'utf8')).toContain('BasicUpstart');
      for (const file of ['../out.kla', '.git/hooks/x.kla', 'x.exe']) expect(await call('paint_file', { do: 'export', as: 'c64', file, replace: true }), file).toMatchObject({ isError: true });
      expect(existsSync(join(workDir, 'out.kla'))).toBe(false);
      // (they are in the project's list of files at once)
      await page.getByRole('tab', { name: 'Assembler', exact: true }).click();
      await expect(page.getByRole('tree', { name: 'Files' }).getByRole('treeitem', { name: 'show.asm' })).toBeVisible();
    });

    await test.step('its sprites are exported as an animation for the program, and the answer says what the clips are called by', async () => {
      await access('write');
      expect(await call('paint_file', { do: 'export', as: 'animation', file: 'sprites/hero.msan' })).toMatchObject({ isError: true, text: expect.stringContaining('it has no sprites that are seen') });
      const made = await call('paint_edit', { steps: [{ do: 'add_layer', kind: 'hires', name: 'Hero' }, { do: 'add_frames', count: 2, clip: 'Walk' }] });
      expect(made.isError, made.text).toBe(false);
      expect((await call('paint_draw', { layer: 'Hero', origin: 'layer', steps: [{ do: 'rect', x: 0, y: 0, w: 8, h: 8, fill: 'white' }] })).isError).toBe(false);
      const r = await call('paint_file', { do: 'export', as: 'animation', file: 'sprites/hero.msan' });
      expect(r.isError, r.text).toBe(false);
      expect(r.text).toMatch(/^Written in the Assembler project, a sprite animation \([\d,]+ bytes\): sprites\/hero\.msan\. Worth knowing: 1 sprite · \d frames · .*clips: 0 all the frames, 1 Walk\.$/);
      expect(readSpriteAnim(new Uint8Array(readFileSync(join(dir, 'sprites', 'hero.msan'))))?.clips.map(c => c.name)).toEqual(['All the frames', 'Walk']);
    });
    await client.close();
  });
});

test.describe('the start screen', () => {
  test.use({ start: 'none' });
  test('MCP: with the start screen shown a client is told how Paint is opened, and draws once it is', async ({ page }) => {
    test.setTimeout(120_000);
    const { client, call, access } = await withMcp(page, { start: true });
    const no = await call('paint_picture');
    expect(no).toMatchObject({ isError: true, text: expect.stringMatching(/^Mimir shows its start screen, where Paint is not open\. Ask the user to press .*Paint/) });
    await page.getByRole('button', { name: /^Paint/ }).first().click();
    await expect(page.locator('.pnt[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
    expect((await call('paint_picture')).text).toContain('"Untitled", open in Paint');
    await access('write');
    expect((await call('paint_draw', { steps: [{ do: 'text', text: 'HELLO', x: 8, y: 8, color: 1, size: 16 }] })).isError).toBe(false);
    await client.close();
  });
});
