/* Ready-made code for the Assembler (asm-templates.ts, spec 10.7): each template assembles in Kick Assembler and 64tass
 * to the same bytes with no likely mistake, takes its settings, and (with VICE's ROMs) does what it says in the C64. */
import { describe, expect, it } from 'vitest';
import { AsmC64, FRAME_CYCLES } from '../src/asm-c64';
import { ASM_TEMPLATES, asmTemplateText, type AsmTemplateId } from '../src/asm-templates';
import { checkAsm } from '../src/asm-project';
import { asmLint } from '../src/asm-lint';
import { findC64Roms } from '../src/node';
import { VIC_SCREEN } from '../src/c64/vicscreen';

const roms = findC64Roms();

/** a PSID v2 of a music whose init writes the song (A) to $c010 and whose play counts in $c011, at $c000 */
function testSid(): Uint8Array {
  const h = new Uint8Array(0x7c);
  h.set([...'PSID'].map(c => c.charCodeAt(0)), 0);
  h[5] = 2; h[7] = 0x7c; // version, the data's offset; load address 0: in the data
  h[0x0a] = 0xc0; h[0x0b] = 0x00; // init $c000
  h[0x0c] = 0xc0; h[0x0d] = 0x04; // play $c004
  h[0x0f] = 3; h[0x11] = 1; // 3 songs, the first
  h.set([...'Test tune'].map(c => c.charCodeAt(0)), 0x16);
  h.set([...'Mimir'].map(c => c.charCodeAt(0)), 0x36);
  const data = [0x00, 0xc0, 0x8d, 0x10, 0xc0, 0x60, 0xee, 0x11, 0xc0, 0x60];
  const out = new Uint8Array(h.length + data.length);
  out.set(h); out.set(data, h.length);
  return out;
}

/** the program: the template's init called, a loop, the file imported (64tass: included) */
function program(id: AsmTemplateId, lang: 'kickass' | '64tass', values: Record<string, number | string> = {}, loop = ['loop:', '  jmp loop']) {
  const t = ASM_TEMPLATES.find(x => x.id === id)!, sid = id === 'music' ? { file: 'tune.sid', bytes: testSid() } : null;
  const text = asmTemplateText(id, lang, values, sid);
  const vfs: Record<string, string | Uint8Array> = {
    'main.asm': ['* = $1000', 'start:', `  jsr ${t.init}`, ...loop, lang === 'kickass' ? `#import "${t.file}"` : `.include "${t.file}"`, ''].join('\n'),
    [t.file]: text, ...(sid ? { 'tune.sid': sid.bytes } : {}),
  };
  const c = checkAsm(vfs, 'main.asm', lang);
  return { t, text, vfs, c };
}

describe('the Assembler\'s templates', () => {
  it('each assembles in both languages to the same bytes, with no likely mistake', () => {
    for (const t of ASM_TEMPLATES) {
      const k = program(t.id, 'kickass'), s = program(t.id, '64tass');
      expect(k.c.ok, `${t.id} kickass: ${k.c.problems.map(p => `${p.line} ${p.msg}`).join('; ')}`).toBe(true);
      expect(s.c.ok, `${t.id} 64tass: ${s.c.problems.map(p => `${p.line} ${p.msg}`).join('; ')}`).toBe(true);
      // (Kick Assembler's .align writes the gap's zeros, 64tass's leaves it: the same once loaded)
      for (let a = 0; a < 0x10000; a++) if (k.c.asm.written[a] && s.c.asm.written[a]) expect(s.c.asm.mem[a], `${t.id} $${a.toString(16)}`).toBe(k.c.asm.mem[a]);
      for (const p of [k, s]) {
        const files = Object.entries(p.vfs).filter(([, v]) => typeof v === 'string').map(([path, text]) => ({ path, text: text as string }));
        expect(asmLint(p.c, files, p === k ? 'kickass' : '64tass').filter(l => l.level === 'warning'), t.id).toEqual([]);
      }
      expect(k.text).toMatch(new RegExp(`^${t.init}:`, 'm'));
      expect(s.text).not.toMatch(/\/\/|\.const|\.import/);
    }
  });

  it('take their settings: a raster line, the sprites, the row and the text, the song', () => {
    expect(program('raster', 'kickass', { line: 0x123 }).text).toContain('.const IRQ_LINE = $0123');
    expect(program('raster', '64tass', { line: 999 }).text).toContain('IRQ_LINE = $0137'); // (311 at most)
    expect(program('mux', 'kickass', { sprites: 24 }).c.names.get('MUX_SPRITES')).toBe(24);
    const sc = program('scroller', '64tass', { row: 10, text: 'abc "x"' });
    expect(sc.text).toContain('SCROLL_ROW = 10');
    expect(sc.text).toContain('        .enc "screen"\n        .text "abc \'x\'"\n        .enc "none"');
    expect(program('music', 'kickass', { song: 2 }).text).toContain('.const MUSIC_SONG = 1');
    expect(program('music', 'kickass').text).toMatch(/^\* = \$c000 "Music"\n {8}\.import binary "tune\.sid", \$7e$/m);
    expect(program('music', '64tass').text).toMatch(/^\* = \$c000\n {8}\.binary "tune\.sid", \$7e$/m);
    expect(() => asmTemplateText('music', 'kickass')).toThrow('Choose the SID');
  });

  describe.skipIf(!roms)('in the whole C64', () => {
    it('the raster IRQ comes on its line once a frame', () => {
      const { c } = program('raster', 'kickass', { line: 0x90 });
      const m = new AsmC64(c, { roms: roms! });
      m.runFor(FRAME_CYCLES * 8, null);
      const s = m.rasterTime();
      expect(s.routines).toHaveLength(1);
      expect(s.routines[0]).toMatchObject({ addr: c.names.get('irq_handler'), lines: [0x90], perFrame: 1, compares: [0x90] });
    });

    it('the stable raster IRQ\'s code runs once a frame, on the same cycle every frame, the main loop\'s jitter up to 7 cycles', () => {
      for (const lang of ['kickass', '64tass'] as const) {
        const { c } = program('stable', lang, {}, ['loop:', '  inc $c000,x', '  lda ($fb),y', '  inx', '  jmp loop']);
        const m = new AsmC64(c, { roms: roms! });
        const at = c.names.get('stable_code')!, hits: { cycles: number; at: string; s: number }[] = [];
        m.runUntil(x => x.cpu.pc === at, 2_000_000);
        const jiffy = () => (m.m.ram[0xa0] << 16) | (m.m.ram[0xa1] << 8) | m.m.ram[0xa2], j0 = jiffy();
        // each time stable_code is entered in 40 frames: once a frame, a frame apart, on the line's cycle 9, in the
        // second interrupt (its jsr's return on the stack under the two interrupts' and the KERNAL's 12 bytes)
        const record = (x: AsmC64) => { hits.push({ cycles: x.cycles, at: `${x.m.vic.line}:${x.m.vic.lineCycle}`, s: x.cpu.s }); };
        record(m);
        m.runFor(FRAME_CYCLES * 40 - 100, x => { if (x.cpu.pc === at) record(x); return false; });
        expect(hits.map(h => h.at), lang).toEqual(Array(40).fill('129:9'));
        expect(hits.slice(1).map((h, k) => h.cycles - hits[k].cycles), lang).toEqual(Array(39).fill(FRAME_CYCLES));
        expect(new Set(hits.map(h => h.s)).size, lang).toBe(1);
        // the KERNAL's interrupt (its jiffy clock) once a frame too: 40 times, the first frame's after stable_code
        expect(jiffy() - j0, lang).toBe(40);
        expect(m.end, lang).toBeNull();
      }
    });

    it('the multiplexer shows its 16 sprites with 8: each on its row in the picture, an interrupt for each reused slot', () => {
      const { c } = program('mux', 'kickass');
      const m = new AsmC64(c, { roms: roms! });
      m.runFor(FRAME_CYCLES * 10, null);
      expect(m.end).toBeNull();
      const s = m.rasterTime(a => c.check.labels.get(a) ?? null);
      expect(s.routines.map(r => [c.check.labels.get(r.addr), r.perFrame])).toEqual([['mux_irq_top', 1], ['mux_irq_split', 8]]);
      expect(m.m.vic.regs[0x15]).toBe(0xff);
      const p = m.picture(), names = c.names;
      for (let k = 0; k < 16; k++) {
        const y = m.m.ram[names.get('mux_y')! + k], col = m.m.ram[names.get('mux_color')! + k];
        if (col === 14 || col === 6) continue; // (the border's and the background's colours)
        const row = y + 10 - VIC_SCREEN.firstLine;
        let n = 0;
        for (let x = 0; x < p.width; x++) if (p.pixels[row * p.width + x] === col) n++;
        expect(n, `sprite ${k} (y ${y}, colour ${col})`).toBeGreaterThan(2);
      }
    });

    it('the scroller moves its text in from the right on its row, its $d016 back below it', () => {
      const { c } = program('scroller', 'kickass');
      const m = new AsmC64(c, { roms: roms! });
      const row = () => Array.from(m.m.ram.subarray(0x0400 + 24 * 40, 0x0400 + 25 * 40)).map(b => (b >= 1 && b <= 26 ? String.fromCharCode(b + 96) : b === 0x20 ? ' ' : '.')).join('');
      m.runFor(FRAME_CYCLES * 100, null);
      expect(row().trimEnd()).toMatch(/hello from m$/);
      expect(m.m.vic.regs[0x16]).toBe(0xc8);
      const s = m.rasterTime(a => c.check.labels.get(a) ?? null);
      expect(s.routines.map(r => [c.check.labels.get(r.addr), r.lines, r.perFrame])).toEqual([['scroll_irq_top', [0xf2], 1], ['scroll_irq_below', [0xfb], 1]]);
    });

    it('the music is started with the song chosen and played once a frame', () => {
      for (const lang of ['kickass', '64tass'] as const) {
        const { c } = program('music', lang, { song: 2 });
        const m = new AsmC64(c, { roms: roms! });
        m.runFor(FRAME_CYCLES * 10 + 100, null);
        expect(m.m.ram[0xc010], lang).toBe(1);
        expect(m.m.ram[0xc011], lang).toBeGreaterThanOrEqual(9);
        expect(m.m.ram[0xc011], lang).toBeLessThanOrEqual(11);
      }
    });
  });
});
