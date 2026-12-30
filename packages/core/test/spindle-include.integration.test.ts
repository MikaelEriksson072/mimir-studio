/* The file of macros Mimir writes for Spindle (spindle/include.ts): Mimir's check and the real KickAss.jar and 64tass make
 * the same bytes of a source that uses every macro in it. Left out for an assembler that is not found. */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkAsm, newSpindle, newSpindleSide, spindleCall, spindleImport, spindleInclude, spindleNames, SPINDLE_MACROS, type ScriptLang, type SpindleIncludeSide } from '../src';
import { find64tass, findKickAssJar, runKickAssembler, writeVfs } from '../src/node';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass();

const SIDES: SpindleIncludeSide[] = [
  [{ name: 'Program', label: 0, at: null }, { name: 'Bild på ön', label: 1, at: 0x6000 }, { name: 'bild pa on', label: 2, at: null }, { name: '3', label: null, at: 0x4000 }],
  [{ name: 'Program', label: 0, at: 0x0900 }],
];
const project = () => { const p = newSpindle('x', 'spindle.asm'); p.sides.push(newSpindleSide('y', 2, [], 5)); return p; };
const ARGS: Record<string, string> = { load: 'LOAD_BILD_PA_ON', bank: '1', line: '260', handler: 'irq', from: '$4000 + 1000', start: 'AT_PROGRAM_SIDE2' };
const source = (lang: ScriptLang) => [
  spindleImport('spindle.asm', lang), '* = $1000', lang === '64tass' ? 'start' : 'start:',
  ...SPINDLE_MACROS.map(m => `        ${spindleCall(m.name, m.args.map(a => ARGS[a.name]), lang)}`), lang === '64tass' ? 'irq' : 'irq:', '        rts', '',
].join('\n');
const check = (lang: ScriptLang) => {
  const vfs = { 'main.asm': source(lang), 'spindle.asm': spindleInclude(project(), SIDES, lang) };
  return { vfs, c: checkAsm(vfs, 'main.asm', lang) };
};

describe('the Spindle macros', () => {
  it('have names of their own for loads called the same', () => {
    expect(spindleNames(SIDES)).toEqual([
      [{ load: 'LOAD_PROGRAM', at: null }, { load: 'LOAD_BILD_PA_ON', at: 'AT_BILD_PA_ON' }, { load: 'LOAD_BILD_PA_ON_2', at: null }, { load: null, at: 'AT_3' }],
      [{ load: 'LOAD_PROGRAM_SIDE2', at: 'AT_PROGRAM_SIDE2' }],
    ]);
  });
  it('make the same bytes for both assemblers in Mimir\'s check, and none of their own', () => {
    const [k, t] = (['kickass', '64tass'] as const).map(l => check(l).c);
    expect([k.problems, t.problems]).toEqual([[], []]);
    expect([...t.asm.prg!]).toEqual([...k.asm.prg!]);
    expect(k.ranges).toHaveLength(1);
    expect(k.names.get('AT_PROGRAM_SIDE2')).toBe(0x0900);
  });
  it('leave the disk sides out of a program on one side', () => {
    const one = spindleInclude(newSpindle('x', 'spindle.asm'), [SIDES[0]], 'kickass');
    expect(one).not.toContain('SpindleNextSide');
    expect(one).toContain('SpindleLoadPart');
  });
  it.runIf(kick || !!tass)('are what the real assemblers make of them', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'mimir-spininc-'));
    try {
      await Promise.all([
        (async () => {
          if (!kick) return;
          const { vfs, c } = check('kickass'), at = join(dir, 'k');
          await writeVfs(at, vfs);
          const r = await runKickAssembler({ java, jar: jar!, cwd: at, entry: 'main.asm', outDir: 'out' });
          expect(r.output ?? '').not.toMatch(/error/i);
          expect([...await readFile(join(at, 'out', 'main.prg'))]).toEqual([...c.asm.prg!]);
        })(),
        (async () => {
          if (!tass) return;
          const { vfs, c } = check('64tass'), at = join(dir, 't');
          await writeVfs(at, vfs);
          const r = spawnSync(tass, ['-a', '-C', '-o', 'main.prg', 'main.asm'], { cwd: at, windowsHide: true, encoding: 'utf8' });
          expect(r.status, r.stdout + r.stderr).toBe(0);
          expect([...await readFile(join(at, 'main.prg'))]).toEqual([...c.asm.prg!]);
        })(),
      ]);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
