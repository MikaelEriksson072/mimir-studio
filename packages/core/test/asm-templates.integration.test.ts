/* Integration (spec 10.7): each of the Assembler's templates, imported (64tass: included) by a main file and its init
 * called, is a program the real KickAss.jar and 64tass make, with the bytes Mimir's own check gives. Runs when the
 * assemblers are found (KICKASS_JAR / JAVA / TASS64 env vars or the usual install folders); otherwise skipped. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkAsm } from '../src/asm-project';
import { ASM_TEMPLATES, asmTemplateFile, asmTemplateText } from '../src/asm-templates';
import { hardwareInclude } from '../src/render/include';
import { find64tass, findKickAssJar, runKickAssembler, writeVfs } from '../src/node';
import { trkExport, trkSidFile } from '../src/tracker/player-6510';
import { newInstrument, newPattern, newSong, rowOf, tidySong, type TrkSong } from '../src/tracker/song';
import type { ScriptLang, Vfs } from '../src/types';
import { animFile, anims, infoOf, program as animProgram } from './helpers/sprite-anim';

const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass();

/** a PSID v2 whose music is 10 bytes at $c000 */
function sid(): Uint8Array {
  const h = new Uint8Array(0x7c);
  h.set([...'PSID'].map(c => c.charCodeAt(0)), 0);
  h[5] = 2; h[7] = 0x7c; h[0x0a] = 0xc0; h[0x0c] = 0xc0; h[0x0d] = 0x04; h[0x0f] = 1; h[0x11] = 1;
  const data = [0x00, 0xc0, 0x8d, 0x10, 0xc0, 0x60, 0xee, 0x11, 0xc0, 0x60];
  const out = new Uint8Array(h.length + data.length); out.set(h); out.set(data, h.length);
  return out;
}

/** the PRG the real assembler makes of `vfs` (main.asm): its load address and bytes */
async function build(lang: ScriptLang, vfs: Vfs): Promise<{ load: number; bytes: Uint8Array }> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-templates-'));
  try {
    await writeVfs(dir, vfs);
    let prg: Uint8Array;
    if (lang === 'kickass') {
      const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' });
      expect(r.output ?? '').not.toMatch(/error/i);
      prg = new Uint8Array(await readFile(join(dir, 'out', 'main.prg')));
    } else {
      const r = spawnSync(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], { cwd: dir, windowsHide: true, encoding: 'utf8' });
      expect(r.status, r.stdout + r.stderr).toBe(0);
      expect(existsSync(join(dir, 'main.prg'))).toBe(true);
      prg = new Uint8Array(await readFile(join(dir, 'main.prg')));
    }
    return { load: prg[0] | (prg[1] << 8), bytes: prg.subarray(2) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

for (const lang of ['kickass', '64tass'] as const) {
  describe.skipIf(lang === 'kickass' ? !kick : !tass)(`the templates with the real ${lang === 'kickass' ? 'Kick Assembler' : '64tass'}`, () => {
    // (the pictures' viewers: asm-picture-templates.integration.test.ts)
    for (const t of ASM_TEMPLATES.filter(x => !x.picture)) it(`${t.title}: the bytes Mimir's check gives`, async () => {
      const s = t.id === 'music' || t.id === 'sidtune' ? { file: 'tune.sid', bytes: sid() } : t.id === 'spriteanim' ? { file: 'hero.msan', bytes: animFile(anims()['a sprite that is not there in some frames']) } : null;
      const vfs: Vfs = {
        'main.asm': ['* = $1000', 'start:', `        jsr ${t.init}`, 'loop:   jmp loop', lang === 'kickass' ? `#import "${t.file}"` : `.include "${t.file}"`, ''].join('\n'),
        [t.file]: asmTemplateText(t.id, lang, {}, s), ...(s ? { [s.file]: s.bytes } : {}),
      };
      const c = checkAsm(vfs, 'main.asm', lang);
      expect(c.ok, c.problems.map(p => p.msg).join('; ')).toBe(true);
      const real = await build(lang, vfs);
      expect(real.load).toBe(0x1000);
      for (let i = 0; i < real.bytes.length; i++) if (c.asm.written[real.load + i]) expect(real.bytes[i], `$${(real.load + i).toString(16)}`).toBe(c.asm.mem[real.load + i]);
      // (all of Mimir's bytes in the real program)
      for (let a = 0; a < 0x10000; a++) if (c.asm.written[a]) expect(a - real.load).toBeLessThan(real.bytes.length);
      // by name: from include/c64-hardware.asm, imported at the main file's end, and defined in the file; the same
      // program (the names' uses come before their definitions in the first, which the assemblers take as absolute)
      const imp = (p: string) => (lang === 'kickass' ? `#import "${p}"` : `.include "${p}"`);
      for (const hw of ['import', 'inline'] as const) {
        const f = asmTemplateFile(t.id, lang, {}, s, { hw });
        const named: Vfs = {
          ...vfs, [t.file]: f.text,
          ...(f.include ? { 'main.asm': `${vfs['main.asm'] as string}${imp('include/c64-hardware.asm')}\n`, 'include/c64-hardware.asm': hardwareInclude({ hexCase: 'lower', assembler: lang === '64tass' ? '64tass' : 'kick' }) } : {}),
        };
        expect(f.include, hw).toBe(hw === 'import' && t.id !== 'sidtune');
        const r = await build(lang, named);
        expect(r.load, hw).toBe(real.load);
        expect([...r.bytes], `${t.id} ${hw}`).toEqual([...real.bytes]);
      }
    });

    it('Sprite animation macro: with each of its tables and without, in the first sprites and the last: the bytes Mimir\'s check gives', async () => {
      for (const [what, d] of Object.entries(anims())) {
        const bytes = animFile(d), vfs = animProgram(lang, bytes, { at: 0x2000, sprite: 8 - infoOf(bytes).sprites }), c = checkAsm(vfs, 'main.asm', lang);
        expect(c.problems.map(x => x.msg), what).toEqual([]);
        const real = await build(lang, vfs), wrong: number[] = [];
        for (let a = 0; a < 0x10000; a++) if (c.asm.written[a] ? real.bytes[a - real.load] !== c.asm.mem[a] : real.bytes[a - real.load]) wrong.push(a);
        expect(wrong, what).toEqual([]);
      }
    }, 60_000);

    it('SID tune macro: songs of SidTracker\'s for two SIDs and one, with samples, and by BASIC\'s ROM: the bytes Mimir\'s check gives', async () => {
      const p = newPattern(16); p.rows[0] = rowOf('C-4 01 ...');
      const two = (more: Partial<TrkSong> = {}) => tidySong({ ...newSong(), sids: 2, address2: 0xd420, instruments: [newInstrument()], patterns: [p], scenes: [{ name: '', rows: 16, cells: [0, 1, 2, 3, 4, 5, 6].map(v => (v === 1 || v === 4 || (v === 6 && more.samples) ? { pattern: 0, transpose: 0 } : null)) }], ...more });
      const drum = { name: 'Drum', pcm: Int8Array.from({ length: 200 }, (_, i) => i - 100), pcmRate: 8000, rate: 6000, from: 0, to: 200, loop: -1, gain: 100, dither: false };
      const plain = two(), { size, codeSize } = trkExport(plain);
      const songs = {
        'two SIDs': trkSidFile(plain), 'at $de00': trkSidFile(two({ address2: 0xde00 })), 'one SID': trkSidFile(two({ sids: 1 })), 'with samples': trkSidFile(two({ samples: [drum] })), 'with samples at $de00': trkSidFile(two({ samples: [drum], address2: 0xde00 })),
        'over $9fff': trkSidFile(plain, { at: 0xa000 - codeSize - 0x40 }), 'up to $9fff': trkSidFile(plain, { at: 0xa000 - size }),
      };
      for (const [what, bytes] of Object.entries(songs)) {
        const vfs: Vfs = { 'main.asm': `* = $0900\n        jsr tune.start\n        jsr tune.play\n        rts\n${lang === 'kickass' ? '#import' : '        .include'} "sid_tune.asm"\n`, 'sid_tune.asm': asmTemplateText('sidtune', lang, {}, { file: 'tune.sid', bytes }), 'tune.sid': bytes };
        const c = checkAsm(vfs, 'main.asm', lang);
        expect(c.problems.map(x => x.msg), what).toEqual([]);
        const real = await build(lang, vfs), wrong: number[] = [];
        for (let a = 0; a < 0x10000; a++) if (c.asm.written[a] && real.bytes[a - real.load] !== c.asm.mem[a]) wrong.push(a);
        expect(wrong, what).toEqual([]);
        // (nothing in the real one that Mimir's lacks: the gaps are zeros)
        for (let i = 0; i < real.bytes.length; i++) if (!c.asm.written[real.load + i] && real.bytes[i]) wrong.push(real.load + i);
        expect(wrong, what).toEqual([]);
      }
    }, 60_000);
  });
}
