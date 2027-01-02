/* Which assembler a source is written for (guessAssembler, spec 11.8), with no project to say: small sources, where one
 * line tells or none does, the sources Mimir writes itself, and the directives it goes by asked of the two assemblers. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { analyze, ASM_TEMPLATES, asmTemplate, asmTemplateText, guessAsmLang, guessAssembler, render, SCRIPT_TEMPLATES, templateSource, sourceLang } from '../src';
import { find64tass, findKickAssJar, run64tass, runKickAssembler, writeVfs } from '../src/node';
import { OWN_DIRECTIVES } from '../src/render/dialect';
import { demo } from './helpers/cases';
import { animFile, anims } from './helpers/sprite-anim';

/** what the text itself says: the assembler it is taken for whichever a tie would give, or null when nothing tells */
const told = (text: string) => { const a = guessAssembler(text, 'kick'), b = guessAssembler(text, '64tass'); return a === b ? a : null; };

describe('the assembler a source is written for', () => {
  const LOOP = 'start:\n        inc $d020\n        jmp start\n';

  it('tells a small Kick Assembler source by one line of it', () => {
    for (const text of [
      `* = $1000 "Main"\n${LOOP}`,
      `*=$1000 "Main" virtual\n${LOOP}`,
      `* = $1000\n// flash the border\n${LOOP}`,
      `* = $1000\n${LOOP}        lda #0 // black\n`,
      `/* flash the border;\n   name = 5\nstart nop\n*/\n* = $1000\n${LOOP}`,
      `.pc = $1000 "Main"\n${LOOP}`,
      `BasicUpstart2(start)\n* = $1000\n${LOOP}`,
      '* = $1000\n!:      inc $d020\n        jmp !-\n',
      '* = $1000\nstart:  bne !loop+\n        rts\n',
      '* = $1000\nstart:  {\nloop:   jmp loop\n        }\n',
      `* = $1000\n.const BORDER = $d020\n${LOOP}`,
      '* = $1000\n.for (var i = 0 ; i < 8 ; i++) .byte i\n',
      '* = $1000\n.for (var i = 0; i < 8; i++) {\n        lda #i\n}\n',
      '* = $1000\n.if (x) .byte 1\nelse .byte 2\n.var x = 1\n',
      '.enum {\n  red = 2,\n  blue = 6,\n  green = 5\n}\n* = $1000\n        lda #red\n',
      '* = $1000\n.by 1, 2\n',
      '.macro flash(colour) {\n        lda #colour\n}\n',
      '* = $1000\n.segment Code\n        nop\n',
    ]) expect(told(text), text).toBe('kick');
  });

  it('tells a small 64tass source by one line of it', () => {
    for (const text of [
      `* = $1000\n; flash the border\n${LOOP}`,
      `* = $1000\n${LOOP}        lda #0 ; black\n`,
      `; flash the border: // or /* are no comments here\n* = $1000\n${LOOP}`,
      '* = $1000\nstart   inc $d020\n        jmp start\n',
      '* = $1000\nstart\n        inc $d020\n        jmp start\n',
      `border = $d020\n* = $1000\n${LOOP}`,
      '* = $1000\n-       inc $d020\n        jmp -\n',
      '* = $1000\nstart:  bne +\n        rts\n',
      '* = $1000\nstart:  rts\ntext:   .null "HELLO"\n',
      'flash   .macro colour\n        lda #\\colour\n        .endm\n',
      'flash:  .macro\n        nop\n        .endm\n',
      'flash:  .segment\n        nop\n        .endsegment\n',
      '* = $1000\nstart:  rts\ntext    .text "// no comment"\n',
      '* = $1000\n        .null "HELLO"\n',
      `* = $1000\nx = 1\n.if !x+1\n        nop\n.fi\n`,
    ]) expect(told(text), text).toBe('64tass');
  });

  it('goes by nothing that both take, and gives the one asked for then', () => {
    for (const text of ['', LOOP, `* = $1000\n${LOOP}`, `*=$1000\n${LOOP}text: .text "; not a comment, nor // this"\n.byte 1, 2\n.word start\n.fill 8, 0\n`, `* = $1000\n;;;;;;;;\n${LOOP}`,
      // two statements on a line in Kick Assembler
      '* = $1000\n        lda #0 ; sta $d020\n        nop ; rts\n']) {
      expect(told(text), text).toBeNull();
      expect([sourceLang(text), sourceLang(text, '64tass'), guessAsmLang(text), guessAsmLang(text, '64tass')], text).toEqual(['kickass', '64tass', 'kickass', '64tass']);
    }
  });

  it('knows the sources Mimir writes in each', () => {
    const written = (assembler: 'kick' | '64tass') => { const p = demo(), q = { ...p, settings: { ...p.settings, assembler } }, R = render(analyze(q), q); return R.files[`${R.fileNames[0]}.asm`] as string; };
    const hero = { file: 'hero.msan', bytes: animFile(anims()['eight sprites']) };
    for (const [asm, lang] of [['kick', 'kickass'], ['64tass', '64tass']] as const) {
      const texts = [written(asm), asmTemplate(lang, 'demo'), ...ASM_TEMPLATES.filter(t => !t.settings.some(x => x.kind === 'sid' || x.kind === 'picture')).map(t => asmTemplateText(t.id, lang, {}, t.id === 'spriteanim' ? hero : undefined)), ...SCRIPT_TEMPLATES.map(t => templateSource(t, lang))];
      for (const t of texts) expect(told(t), t.slice(0, 300)).toBe(asm);
    }
  });
});

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java', tass = process.env.TASS64 || find64tass();
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;

/** a folder for the assembler's files, removed after */
async function inFolder<T>(run: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-guess-'));
  try { return await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

describe.skipIf(!kick)(`the directives of one of them only, asked of ${jar ?? 'KickAss.jar'}`, () => {
  /** the names Kick Assembler has no directive for, one on each line */
  const unknown = (names: readonly string[]) => inFolder(async dir => {
    await writeVfs(dir, { 'a.asm': names.map(n => `.${n}\n`).join('') });
    await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'a.asm', outDir: '.', args: ['-asminfo', 'errors', '-asminfofile', 'errors.txt'] });
    return [...(await readFile(join(dir, 'errors.txt'), 'utf8')).matchAll(/^Error;(\d+),.*;Invalid directive/gm)].map(m => names[+m[1] - 1]);
  });
  it('has none of 64tass\'s, and all of its own', async () => {
    const [theirs, own] = await Promise.all([unknown(OWN_DIRECTIVES['64tass']), unknown(['nosuchthing', ...OWN_DIRECTIVES.kick])]);
    expect(theirs).toEqual(OWN_DIRECTIVES['64tass']);
    expect(own).toEqual(['nosuchthing']);
  }, 60_000);
});

describe.skipIf(!tass)(`the directives of one of them only, asked of ${tass ?? '64tass'}`, () => {
  it('has none of Kick Assembler\'s, and all of its own', () => inFolder(async dir => {
    // Kick Assembler's in one source; its own each in one, as some take the lines after them (.comment, .end)
    const sources = [['nosuchthing', ...OWN_DIRECTIVES.kick], ...OWN_DIRECTIVES['64tass'].map(n => [n])], unknown: string[] = [];
    await writeVfs(dir, Object.fromEntries(sources.map((names, i) => [`a${i}.asm`, `* = $1000\n${names.map(n => `.${n}\n`).join('')}`])));
    let at = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (at < sources.length) {
        const i = at++, { output } = await run64tass({ exe: tass!, cwd: dir, entry: `a${i}.asm`, outDir: '.' });
        unknown.push(...sources[i].filter(n => output.includes(`not defined symbol '${n}'`)));
      }
    }));
    expect(unknown.sort()).toEqual([...sources[0]].sort());
  }), 60_000);
});
