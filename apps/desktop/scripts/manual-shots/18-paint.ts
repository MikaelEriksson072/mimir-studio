/* The pictures of docs/manual/18-paint.md (scripts/manual-shots.ts makes them, see its head): a sunset drawn here, pixel by
 * pixel, with a balloon of sprites over it that floats up into the border in eight frames. */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { addFrame, addLayer, celOf, newPaint, NONE, setLayer, withCel, withCels, writePaint, type PaintDoc } from '@mimir/core';
import { stubDialogs, tab, until, type Ctx, type Shot } from '../manual-shots';

const field = (page: Page) => page.getByRole('img', { name: 'The drawing field' });
const bar = (page: Page) => page.getByRole('toolbar', { name: 'Paint', exact: true });
const part = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const time = (page: Page) => page.getByRole('toolbar', { name: 'Animation' });
const dialog = (page: Page, name: string) => page.getByRole('dialog', { name });

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** between two colours, in dots: so much of the second */
const dots = (x: number, y: number, a: number, b: number, share: number): number => (share * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5 ? b : a);
/** the sky from blue to yellow with the sun half down, the sea with its light, and dark land, 160 × 200; the background is black.
 *  The colours change where the cells do, so that none has more than three beside the background. */
function evening(): Uint8Array {
  const px = new Uint8Array(160 * 200).fill(NONE), SKY: [number, number][] = [[0, 6], [32, 6], [64, 4], [96, 10], [128, 7]];
  for (let y = 0; y < 200; y++) for (let x = 0; x < 160; x++) {
    const at = y * 160 + x, sun = Math.hypot((x - 58) * 2, y - 120), hill = 128 - 30 * Math.exp(-(((x - 10) / 24) ** 2)) - 46 * Math.exp(-(((x - 150) / 26) ** 2)) - 8 * Math.exp(-(((x - 118) / 16) ** 2)), shore = 176 - 10 * Math.exp(-(((x - 20) / 40) ** 2)) + 4 * Math.sin(x / 9);
    if (y > shore || (y > hill && y < 131 && (x < 38 || x > 92))) continue;
    if (y < 128) {
      const k = SKY.findIndex(([to]) => to > y), [y0, a] = SKY[k - 1], [y1, b] = SKY[k];
      px[at] = sun < 24 ? dots(x, y, 1, 7, (sun - 9) / 11) : dots(x, y, a, b, (y - y0) / (y1 - y0));
    } else {
      const light = Math.abs(x - 58) < 7 + (y - 128) * 0.35 && ((y >> 1) + (x >> 3)) % 3 !== 0;
      px[at] = light ? dots(x, y, 7, 6, (y - 128) / 60) : dots(x, y, 14, 6, 0.35 + (y - 128) / 60);
    }
  }
  return px;
}
/** the balloon in multicolour sprites, 3 × 3 of them (36 × 63 pixels, two wide), and the light on it in hires ones */
function balloon(): { body: Uint8Array; light: Uint8Array } {
  const body = new Uint8Array(36 * 63).fill(NONE), light = new Uint8Array(72 * 63).fill(NONE);
  const half = (y: number): number => { const v = (y - 25) / 25; return y < 0 || y > 51 ? 0 : v < 0.1 ? 29 * Math.sqrt(Math.max(0, 1 - v * v)) : 29 * (1 - 0.8 * ((v - 0.1) / 0.95) ** 1.5); };
  for (let y = 0; y < 63; y++) for (let x = 0; x < 72; x++) {
    const h = half(y), u = h ? (x + 0.5 - 36) / h : 2;
    if (Math.abs(u) < 1) {
      const turn = Math.floor((Math.asin(u) / Math.PI + 0.5) * 7), shade = u > 0.72 && ((x >> 1) + y) % 2 === 0;
      body[y * 36 + (x >> 1)] = shade ? 9 : turn % 2 ? 7 : 2;
      if (Math.abs(Math.hypot((x - 24) / 11, (y - 15) / 12) - 0.8) < 0.13 && x < 23 && y < 22) light[y * 72 + x] = 1;
    } else if (y > 50 && y < 57 && (Math.abs(x - 29) < 1 || Math.abs(x - 42) < 1)) body[y * 36 + (x >> 1)] = 9;
    else if (y >= 57 && Math.abs(x - 35.5) < 7) body[y * 36 + (x >> 1)] = (x >> 1) % 2 ^ (y % 2) ? 9 : 7;
  }
  return { body, light };
}
/** all of it: eight frames, a clip, the border open above and below; `still`: the picture alone, one frame */
export function sunset(o: { still?: boolean } = {}): PaintDoc {
  let d = newPaint({ mode: 'mc', name: 'Sunset', bg: 0, border: 6 });
  const sky = d.layers[0].id;
  d = setLayer(d, sky, { name: 'Evening' }, 0);
  d = withCel(d, 0, sky, { ...celOf(d, 0, d.layers[0]), px: evening() });
  if (o.still) return d;
  const { body, light } = balloon(), at = { x: 208, y: -26 };
  const b = addLayer(d, { name: 'Balloon', over: sky, sprites: { mc: true, cols: 3, rows: 3, ...at } }), l = addLayer(b.doc, { name: 'Its light', over: b.id, sprites: { mc: false, cols: 3, rows: 3, ...at } });
  d = { ...l.doc, ends: true, side: false, mc: [9, 7] };
  d = withCel(withCel(d, 0, b.id, { px: body }), 0, l.id, { px: light });
  d = setLayer(addFrame(d, 1, 0, 7), sky, { still: true }, 0);
  const up = [0, -2, -5, -7, -8, -7, -5, -2], over = [0, 1, 2, 3, 3, 3, 2, 1];
  for (const [id, px] of [[b.id, body], [l.id, light]] as const) d = withCels(d, id, up.map((v, f) => [f, { px, x: at.x + over[f], y: at.y + v }]));
  return { ...d, clips: [{ name: 'Float', from: 0, to: 7, way: 'loop' }] };
}
/** the same evening with more colours than there is room for: a rainbow, and birds in cyan */
function tooMany(): PaintDoc {
  const d = sunset({ still: true }), id = d.layers[0].id, px = evening(), put = (x: number, y: number, c: number) => { if (x >= 0 && x < 160 && y >= 0 && y < 200) px[y * 160 + x] = c; };
  for (let x = 0; x < 160; x++) for (const [k, c] of [2, 8, 7, 5, 14].entries()) { const y = 92 - Math.sqrt(Math.max(0, 1 - ((x - 84) / 62) ** 2)) * 66 + k * 2; if (Math.abs(x - 84) < 60) { put(x, Math.round(y), c); put(x, Math.round(y) + 1, c); } }
  for (const [bx, by] of [[26, 30], [36, 24], [47, 33]]) for (const [dx, dy] of [[-4, -2], [-3, -3], [-2, -2], [-1, -1], [0, 0], [1, -1], [2, -2], [3, -3], [4, -2]]) put(bx + dx, by + dy, 1);
  return withCel({ ...d, name: 'Rainbow' }, 0, id, { ...celOf(d, 0, d.layers[0]), px });
}

/** the Paint tab with a picture of ours in it, all of it in the window */
export async function opened({ app, page, work }: Ctx, doc: PaintDoc): Promise<void> {
  const file = join(work, `${doc.name}.mpnt`);
  writeFileSync(file, writePaint(doc));
  await stubDialogs(app, { open: [file] });
  await tab(page, 'Paint').click();
  await page.locator('.pnt[data-ready="true"]').waitFor({ timeout: 30_000 });
  await page.keyboard.press('Control+o');
  await until(async () => (await page.locator('.pnt-file b').textContent()) === doc.name, 20_000);
  await page.keyboard.press('Home');
  await page.waitForTimeout(500);
}
/** where a pixel of the picture is in the window */
async function places(page: Page): Promise<(x: number, y: number) => { x: number; y: number }> {
  const b = (await field(page).boundingBox())!, dpr = await page.evaluate(() => devicePixelRatio), z = Number(/^(\d+)×/.exec((await page.locator('.pnt-zoom').textContent())!)![1]) / dpr, cx = Math.round(b.x + b.width / 2), cy = Math.round(b.y + b.height / 2);
  const read = async (x: number, y: number) => { await page.mouse.move(x, y); await page.waitForTimeout(60); return (await page.locator('.pnt-where b').textContent())!.split(',').map(Number); };
  const edge = async (k: 0 | 1): Promise<number> => { const at = k ? cy : cx, from = (await read(cx, cy))[k]; for (let i = 1; i < 40; i++) { const now = (await read(k ? cx : cx + i, k ? cy + i : cy))[k]; if (now !== from) return at + i - now * z; } throw new Error('no edge'); };
  const ox = await edge(0), oy = await edge(1);
  return (x, y) => ({ x: ox + x * z, y: oy + y * z });
}
/** a part of the picture that a marker points at: from a pixel to another, as an element over it */
async function mark(page: Page, name: string, at: (x: number, y: number) => { x: number; y: number }, [x0, y0, x1, y1]: [number, number, number, number]): Promise<void> {
  const a = at(x0, y0), b = at(x1, y1);
  await page.evaluate(([n, x, y, w, h]) => { const e = document.createElement('i'); e.dataset.shot = String(n); e.style.cssText = `position:fixed;pointer-events:none;left:${x}px;top:${y}px;width:${w}px;height:${h}px`; document.body.append(e); }, [name, a.x, a.y, b.x - a.x, b.y - a.y] as const);
}
const marked = (name: string) => (page: Page) => page.locator(`[data-shot="${name}"]`);

export const SHOTS: Shot[] = [
  {
    // (the server off, as the app comes: nothing is started)
    name: 'paint-mcp',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      await bar(page).getByRole('button', { name: 'MCP', exact: true }).click();
      await page.getByRole('region', { name: 'MCP terminal' }).getByRole('button', { name: /^Switch the server on and start/ }).waitFor();
      await page.keyboard.press('Home');
      await page.waitForTimeout(600);
    },
    callouts: [
      { at: page => bar(page).getByRole('button', { name: 'MCP', exact: true }), place: 'bottom' },
      { at: page => page.getByRole('region', { name: 'MCP terminal' }).getByRole('status'), place: 'right' },
      { at: page => page.getByRole('button', { name: /^Switch the server on and start/ }), place: 'bottom' },
      { at: page => page.locator('.pnt-mcp-split'), place: 'right' },
    ],
  },
  {
    name: 'paint-window',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      // (the picture's own layer: the cell has its colours then, and the brushes are in sight)
      await page.getByRole('listbox', { name: /^Layers/ }).getByRole('option').last().click();
      const at = await places(page);
      await mark(page, 'picture', at, [0, 0, 320, 200]);
      await mark(page, 'border', at, [-32, 60, 0, 140]);
      await page.keyboard.press('b');
      const p = at(150, 140);
      await page.mouse.move(p.x, p.y);
      await page.waitForTimeout(400);
    },
    keepPointer: true,
    callouts: [
      { at: page => tab(page, 'Paint'), place: 'right' },
      { at: page => page.locator('.pnt-bar'), place: 'left' },
      { at: page => page.getByRole('radiogroup', { name: 'Tool', exact: true }), place: 'bottom' },
      { at: page => page.locator('.pnt-options'), place: 'bottom' },
      { at: marked('picture'), place: 'top', bare: true },
      { at: marked('border'), place: 'center', bare: true },
      { at: page => page.locator('.pnt-sight'), place: 'left' },
      { at: page => page.locator('.pnt-time'), place: 'left' },
      { at: page => part(page, 'Colours'), place: 'left' },
      { at: page => part(page, 'Cell'), place: 'left' },
      { at: page => part(page, 'Layers'), place: 'left' },
      { at: page => part(page, 'Brushes'), place: 'left' },
    ],
  },
  {
    name: 'paint-new',
    start: 'empty',
    setup: async ({ page }) => {
      await tab(page, 'Paint').click();
      await page.locator('.pnt[data-ready="true"]').waitFor({ timeout: 30_000 });
      await page.keyboard.press('Control+n');
      await dialog(page, 'New picture').getByRole('radio', { name: /^Multicolour/ }).first().click();
      await dialog(page, 'New picture').getByText('A layer of sprites over it').click();
    },
    area: page => dialog(page, 'New picture'),
    callouts: [
      { at: page => dialog(page, 'New picture').getByRole('radiogroup', { name: 'What is drawn' }), place: 'left' },
      { at: page => dialog(page, 'New picture').getByRole('combobox', { name: 'File' }), place: 'right' },
      { at: page => dialog(page, 'New picture').getByText('A layer of sprites over it'), place: 'right' },
      { at: page => dialog(page, 'New picture').getByText('Border', { exact: true }), place: 'left' },
      { at: page => dialog(page, 'New picture').getByRole('button', { name: 'Create' }), place: 'top' },
    ],
  },
  {
    name: 'paint-wheel',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      const at = await places(page), p = at(150, 100);
      await page.mouse.move(p.x, p.y);
      await page.keyboard.press('q');
      await page.getByRole('group', { name: 'Tools and colours' }).waitFor();
      await page.waitForTimeout(300);
    },
    keepPointer: true,
    area: page => page.getByRole('group', { name: 'Tools and colours' }),
    pad: 24,
    callouts: [
      { at: page => page.locator('.pnt-wt').first(), place: 'top', bare: true },
      { at: page => page.locator('.pnt-wc').first(), place: 'top', bare: true },
    ],
  },
  {
    name: 'paint-room',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, tooMany());
      const at = await places(page);
      await mark(page, 'cell', at, [160, 24, 168, 32]);
      await bar(page).getByRole('button', { name: 'Picture', exact: true }).click();
      await page.getByRole('menu').getByRole('menuitem', { name: /^Put right what the C64 has no room for/ }).click();
      await part(page, 'Room for the colours').waitFor();
      await page.waitForTimeout(3000);
    },
    area: page => [page.locator('.pnt-stage'), page.locator('.pnt-bar'), part(page, 'Room for the colours')],
    callouts: [
      { at: page => page.locator('.pnt-wrong'), place: 'bottom' },
      { at: marked('cell'), place: 'top' },
      { at: page => part(page, 'Room for the colours').getByText('Draw it in the colours there are'), place: 'left' },
      { at: page => part(page, 'Room for the colours').getByText('Give it more room'), place: 'left' },
    ],
  },
  {
    name: 'paint-border',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      // (the frames folded: the picture has more room)
      await page.locator('.pnt-time').getByRole('button', { name: 'Animation', exact: true }).click();
      await page.waitForTimeout(300);
      const at = await places(page);
      await mark(page, 'open', at, [60, -35, 190, 0]);
      await mark(page, 'shut', at, [-32, 20, 0, 120]);
      await mark(page, 'sprites', at, [206, -28, 282, 40]);
      await page.getByRole('listbox', { name: 'Layers, the one in front first' }).getByRole('option', { name: /^Balloon/ }).click();
      await page.keyboard.press('v');
      await page.waitForTimeout(400);
    },
    area: page => [page.locator('.pnt-stage'), part(page, 'Layers')],
    callouts: [
      { at: marked('open'), place: 'left' },
      { at: marked('shut'), place: 'bottom' },
      { at: marked('sprites'), place: 'left' },
      { at: page => part(page, 'Layers'), place: 'left' },
    ],
  },
  {
    name: 'paint-frames',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      await page.getByRole('listbox', { name: 'Frames', exact: true }).getByRole('option').nth(2).click();
      await page.waitForTimeout(400);
    },
    area: page => page.locator('.pnt-time'),
    pad: 26,
    callouts: [
      { at: page => time(page).getByRole('button', { name: 'Play' }), place: 'top' },
      { at: page => time(page).getByRole('button', { name: 'Frame', exact: true }), place: 'top' },
      { at: page => time(page).getByText('Each for'), place: 'left' },
      { at: page => time(page).getByText('Plays', { exact: true }), place: 'top' },
      { at: page => time(page).getByRole('button', { name: 'Onion skin' }), place: 'top' },
      { at: page => time(page).getByRole('button', { name: 'Effects…' }), place: 'top' },
      { at: page => page.locator('.pnt-clip').first(), place: 'left' },
      { at: page => page.locator('.pnt-frame').nth(2), place: 'right' },
    ],
  },
  {
    name: 'paint-palette',
    start: 'empty',
    size: [1480, 1130],
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      await page.keyboard.press('Control+p');
      const p = part(page, 'Palette');
      await p.waitFor();
      await p.getByRole('radiogroup', { name: 'The colour that is changed' }).getByRole('radio').nth(10).click();
      await p.getByRole('textbox', { name: 'The colour as hex' }).fill('#e8735c');
      await p.getByRole('textbox', { name: 'The colour as hex' }).press('Enter');
      await page.waitForTimeout(500);
    },
    area: page => [page.locator('.pnt-stage'), part(page, 'Palette')],
    callouts: [
      { at: page => part(page, 'Palette').getByLabel('Palette', { exact: true }), place: 'left' },
      { at: page => part(page, 'Palette').getByRole('radiogroup', { name: 'The colour that is changed' }), place: 'left' },
      { at: page => part(page, 'Palette').locator('.pnt-colourbox'), place: 'left' },
      { at: page => part(page, 'Palette').getByText('All sixteen', { exact: true }), place: 'left' },
      { at: page => part(page, 'Palette').getByRole('button', { name: 'A picture…' }), place: 'left' },
      { at: page => part(page, 'Palette').getByRole('button', { name: 'Save…' }), place: 'bottom' },
      { at: page => part(page, 'Palette').getByRole('button', { name: 'Send it' }), place: 'bottom' },
    ],
  },
  {
    name: 'paint-export',
    start: 'empty',
    setup: async (ctx) => {
      const { page } = ctx;
      await opened(ctx, sunset());
      await page.keyboard.press('Control+Shift+e');
      const d = dialog(page, 'Export');
      await d.waitFor();
      await d.locator('[data-v="prg"]').click();
      await until(async () => d.getByRole('button', { name: 'Save…' }).isEnabled(), 20_000);
      await page.waitForTimeout(600);
    },
    area: page => dialog(page, 'Export'),
    callouts: [
      { at: page => dialog(page, 'Export').locator('[data-v="prg"]'), place: 'left' },
      { at: page => dialog(page, 'Export').locator('.pnt-exppic'), place: 'left' },
      { at: page => dialog(page, 'Export').getByRole('radiogroup', { name: 'What it shows' }), place: 'left' },
      { at: page => dialog(page, 'Export').getByRole('button', { name: 'Show in VICE' }), place: 'top' },
      { at: page => dialog(page, 'Export').getByRole('button', { name: 'Save…' }), place: 'top' },
    ],
  },
];
