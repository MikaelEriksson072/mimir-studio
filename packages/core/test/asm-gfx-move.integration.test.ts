/* Integration (spec 10.7, Flytta grafiken): sprites, a charset, a screen and a bitmap moved to every bank of the VIC, under
 * the ROMs and under the I/O too, with the lines Mimir shows for the place (asmVicCode). Built by the real KickAss.jar and
 * 64tass to the bytes Mimir's own check gives, and the real VICE (x64sc) shows the same picture as before the move, pixel
 * for pixel. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install folders). What it builds
 * stays in the system's temporary folder (mimir-movegfx-…, some 100 KB). */
import { describe, expect, it } from 'vitest';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asmBlockText, asmPictureCode, asmPictureMove, asmPictureOf, asmBlockMarks, asmGfxBlock, asmGfxMove, asmGfxRooms, asmVicCode, asmVicSetup, checkAsm, type AsmGfxKind, type AsmMemoryPart, type ScriptLang, type Vfs } from '../src';
import { find64tass, findKickAssJar, findVice, runKickAssembler, writeVfs } from '../src/node';
import { readPng } from './helpers/png';

const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = findVice();
const h4 = (n: number) => n.toString(16).padStart(4, '0');

const run = (exe: string, args: string[], cwd: string) => new Promise<{ code: number | string | null; out: string }>(done => {
  execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => done({ code: e ? e.code ?? e.signal ?? -1 : 0, out: `${so}${se}` }));
});

const SIZE: Record<AsmGfxKind, number> = { sprite: 128, charset: 2048, screen: 1000, bitmap: 8000 };
const FROM: Record<AsmGfxKind, number> = { sprite: 0x3000, charset: 0x2000, screen: 0x2000, bitmap: 0x2000 };
/** a place in each bank, the ROMs and the I/O among them */
const TO: Record<AsmGfxKind, number[]> = {
  sprite: [0x3c40, 0x5000, 0xa040, 0xd000, 0xe000], charset: [0x3000, 0x5800, 0xa000, 0xd800, 0xe800],
  screen: [0x2c00, 0x4400, 0xa400, 0xd000, 0xe000], bitmap: [0x4000, 0x6000, 0xa000, 0xc000, 0xe000],
};
/** what is shown together with it, in the bank it is in: the program fills it itself */
function partner(kind: AsmGfxKind, at: number): AsmMemoryPart {
  const k = kind === 'screen' ? 'charset' : 'screen';
  const taken: AsmMemoryPart[] = [{ start: 0x0801, end: 0x0c00, kind: 'code', name: '' }, { start: at, end: at + SIZE[kind], kind, name: '' }];
  const room = asmGfxRooms(k, SIZE[k], taken).find(r => r.bank === at >> 14)!;
  return { kind: k, start: room.to, end: room.to + SIZE[k], name: 'partner' };
}
const seed = (n: number) => Array.from({ length: n }, (_, i) => (i * 73 + (i >> 3) * 29 + (i >> 8) * 131 + 7) & 0xff);

/** the program's lines that set the VIC for the place: its partner filled, and Mimir's own lines */
function setup(kind: AsmGfxKind, at: number, lang: ScriptLang): string[] {
  const s = asmVicSetup(kind, SIZE[kind], at, [partner(kind, at)], false), w = s.with.find(x => x.name === 'partner')!;
  // (sprites: the screen is switched off, what is seen are the border's colour and they)
  const pages = kind === 'screen' ? 8 : 4, fill = Array.from({ length: pages }, (_, i) => `        sta $${h4(w.at + i * 256)},x`);
  const second = s.pointers ? [`        lda #$${(s.pointers.first + 1).toString(16)}`, `        sta $${h4(w.at + 0x3f9)}`] : [];
  // (all is RAM as it is filled, and as the pointers are written: a screen can be under a ROM or the I/O)
  const own = asmVicCode(s, w, lang).trimEnd().split('\n');
  const io = own.map(l => (/sprite 0 shows/.test(l) ? `        ldy #$34\n        sty $01\n${l}` : s.pointers && l.includes(`sta $${h4(w.at + 0x3f8)}`) ? `${l}\n        ldy #$37\n        sty $01` : l));
  return ['        lda #$34', '        sta $01', '        ldx #0', 'fill:', '        txa', '        eor #$35', ...fill, '        inx', '        bne fill', ...second, '        lda #$37', '        sta $01',
    ...(s.pointers ? ['        lda #$1b', '        sta $d011', `        lda #$${(w.d018 & 0xff).toString(16)}`, '        sta $d018'] : []), ...io];
}
function source(kind: AsmGfxKind, lang: ScriptLang): string {
  const k = lang === 'kickass', c = k ? '//' : ';', b = seed(SIZE[kind]), rows: string[] = [];
  for (let i = 0; i < b.length; i += 16) rows.push(`        .byte ${b.slice(i, i + 16).join(', ')}`);
  return [...(k ? ['BasicUpstart2(start)'] : ['        * = $0801', '        .byte $0b, $08, $ea, $07, $9e', '        .text "2061"', '        .byte 0, 0, 0']),
    // (sprites are seen over a screen in the background's colour: its characters are black on black)
    'start:  sei', '        lda #6', '        sta $d020', '        lda #0', '        sta $d021', '        ldx #0', `        lda #${kind === 'sprite' ? 0 : 1}`,
    'colours:', ...[0, 1, 2, 3].map(i => `        sta $d${(8 + i).toString(16)}00,x`), '        inx', '        bne colours',
    `${c} setup`,
    ...(kind === 'sprite' ? ['        lda #3', '        sta $d015', '        lda #100', '        sta $d000', '        sta $d001', '        sta $d003', '        lda #160', '        sta $d002', '        lda #0', '        sta $d010', '        lda #1', '        sta $d027', '        lda #2', '        sta $d028'] : []),
    'wait:   jmp wait', '', `${c} @block ${kind}`, `        * = $${h4(FROM[kind])}`, 'moved:', ...rows, `${c} @end`, ''].join('\n');
}
const withSetup = (text: string, lines: string[]) => text.split('\n').flatMap(l => (/^(\/\/|;) setup$/.test(l) ? [l, ...lines] : [l])).join('\n');

function moved(kind: AsmGfxKind, to: number, lang: ScriptLang): Vfs {
  const text = source(kind, lang), vfs: Vfs = { 'main.asm': text }, check = checkAsm(vfs, 'main.asm', lang);
  expect(check.problems).toEqual([]);
  if (to === FROM[kind]) return { 'main.asm': withSetup(text, setup(kind, to, lang)) };
  const g = asmGfxBlock(vfs, check, lang, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks[0].line);
  if ('problem' in g) throw new Error(g.problem);
  const r = asmGfxMove({ vfs, main: 'main.asm', lang, check, b: g.b, span: g.span, script: g.script, to, calls: true });
  expect(r.problem).toBeFalsy();
  return { 'main.asm': withSetup(r.texts['main.asm'], setup(kind, to, lang)) };
}

async function build(vfs: Vfs, lang: ScriptLang, dir: string, at: number, kind: AsmGfxKind): Promise<string> {
  const k = lang === 'kickass', prgPath = k ? join(dir, 'out', 'main.prg') : join(dir, 'main.prg');
  await writeVfs(dir, vfs);
  if (k) { const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' }); expect(existsSync(prgPath), r.output).toBe(true); }
  else { const r = await run(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], dir); expect(r.code, r.out).toBe(0); }
  const prg = new Uint8Array(await readFile(prgPath)), load = prg[0] | (prg[1] << 8), c = checkAsm(vfs, 'main.asm', lang);
  expect(c.problems.map(x => x.msg)).toEqual([]);
  let differ = 0;
  for (let a = 0; a < 0x10000; a++) if (c.asm.written[a] && prg[a - load + 2] !== c.asm.mem[a]) differ++;
  expect(differ).toBe(0);
  expect([...prg.slice(at - load + 2, at - load + 2 + SIZE[kind])]).toEqual(seed(SIZE[kind]));
  return prgPath;
}

async function shot(prg: string, dir: string) {
  const png = join(dir, 'shot.png');
  const r = await run(vice!, ['-config', join(dir, 'vice.ini'), '-default', '-console', '-warp', '-sounddev', 'dummy', '+confirmonexit', '-autostartprgmode', '1', '-limitcycles', '6000000', '-exitscreenshot', png, '-autostart', prg], dir);
  expect(existsSync(png), `VICE: ${r.code} ${r.out.slice(-400)}`).toBe(true);
  return readPng(new Uint8Array(await readFile(png)));
}

for (const lang of ['kickass', '64tass'] as const) describe.skipIf(lang === 'kickass' ? !kick : !tass)(`graphics moved, with the real ${lang === 'kickass' ? 'Kick Assembler' : '64tass'}${vice ? ' and VICE' : ''}`, () => {
  for (const kind of ['sprite', 'charset', 'screen', 'bitmap'] as const) it.concurrent(`${kind}: the same picture from every bank`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-movegfx-'));
    const see = async (at: number) => {
      const d = join(dir, h4(at)), prg = await build(moved(kind, at, lang), lang, d, at, kind);
      return vice && lang === 'kickass' ? shot(prg, d) : null;
    };
    const was = await see(FROM[kind]);
    if (was) {
      // (the graphics are seen: their colour is over a good part of where they are)
      const n = new Map<string, number>();
      for (let y = 0; y < was.height; y++) for (let x = 0; x < was.width; x++) { const c = was.pixel(x, y).join(','); n.set(c, (n.get(c) ?? 0) + 1); }
      expect([...n.values()].filter(v => v > 200).length, JSON.stringify([...n])).toBeGreaterThan(kind === 'sprite' ? 3 : 2);
    }
    for (const at of TO[kind]) {
      const now = await see(at);
      if (!was || !now) continue;
      let differ = 0;
      for (let y = 0; y < was.height; y++) for (let x = 0; x < was.width; x++) if (was.pixel(x, y).join() !== now.pixel(x, y).join()) differ++;
      expect(differ, `${kind} at $${h4(at)}`).toBe(0);
    }
  }, 180_000);
});

describe.skipIf(!kick || !vice)('a picture with its screen and colours, with the real Kick Assembler and VICE', () => {
  it('Mimir\'s lines show the same picture with the screen moved, copied, and as one laid out by hand', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-movegfx-')), lang = 'kickass' as const, bytes = Uint8Array.from([...seed(10000), 6]);
    const r = asmBlockText({ kind: 'bitmap', lang, name: 'pic', bytes, picture: true, mc: true, at: 0x6000 });
    if (!('text' in r)) throw new Error('no text');
    const text = ['BasicUpstart2(start)', '* = $0810 "Program"', 'start:  sei', '        lda #0', '        sta $d020', '// setup', 'wait:   jmp wait', r.text].join('\n');
    const vfs: Vfs = { 'main.asm': text }, check = checkAsm(vfs, 'main.asm', lang), g = asmGfxBlock(vfs, check, lang, 'main.asm', asmBlockMarks([{ path: 'main.asm', text }]).marks[0].line);
    if ('problem' in g) throw new Error(g.problem);
    const p = asmPictureOf(vfs, check, lang, g)!, s = asmVicSetup('bitmap', 8000, 0x6000, [{ kind: 'screen', start: 0x4000, end: 0x43e8, name: 'pic_screen' }], true);
    const m = asmPictureMove({ vfs, main: 'main.asm', lang, check, b: g.b, span: g.span, to: 0x6000, calls: true }, p, 0x4000);
    expect(m.problem).toBeNull();
    const set = (code: string) => (asmVicCode(s, s.with[0], lang) + code).trimEnd().split('\n');
    // by hand, without any of Mimir's lines: bank 0, each part where the VIC has it
    const at = (a: number, b: Uint8Array) => `* = $${h4(a)}\n        .byte ${[...b].join(', ')}`;
    const hand = ['BasicUpstart2(start)', '* = $0810', 'start:  sei', '        lda #0', '        sta $d020', '        lda #6', '        sta $d021', '        lda #$38', '        sta $d018', '        lda #$3b', '        sta $d011', '        lda #$d8', '        sta $d016', '        ldx #0',
      'c:', ...[0, 1, 2, 3].flatMap(i => [`        lda $${h4(0x4000 + i * 256)},x`, `        sta $${h4(0xd800 + i * 256)},x`]), '        inx', '        bne c', 'wait:   jmp wait', at(0x0c00, bytes.slice(8000, 9000)), at(0x2000, bytes.slice(0, 8000)), at(0x4000, bytes.slice(9000, 10000)), ''].join('\n');
    const see = async (name: string, t: string) => {
      const d = join(dir, name);
      await writeVfs(d, { 'main.asm': t });
      const k = await runKickAssembler({ java, jar: jar!, cwd: d, entry: 'main.asm', outDir: 'out' });
      expect(existsSync(join(d, 'out', 'main.prg')), k.output).toBe(true);
      return shot(join(d, 'out', 'main.prg'), d);
    };
    const [was, ...now] = await Promise.all([see('hand', hand), see('moved', withSetup(m.texts['main.asm'] as string, set(asmPictureCode(p, null, lang).code))), see('copied', withSetup(text, set(asmPictureCode(p, 0x4000, lang).code)))]);
    const colours = new Set<string>();
    for (let y = 0; y < was.height; y += 3) for (let x = 0; x < was.width; x++) colours.add(was.pixel(x, y).join());
    expect(colours.size).toBeGreaterThan(8);
    for (const n of now) { let differ = 0; for (let y = 0; y < was.height; y++) for (let x = 0; x < was.width; x++) if (was.pixel(x, y).join() !== n.pixel(x, y).join()) differ++; expect(differ).toBe(0); }
  }, 180_000);
});
