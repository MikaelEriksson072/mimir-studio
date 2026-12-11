/* Integration (spec 10.7, Kommentarsblock): each comment block template, above the code of a program, filled with
 * what could end a comment early (`*/`, `/*`, `.endc`, `.comment` after a label, `;`, quotes, brackets), changes
 * nothing in the program the real KickAss.jar and 64tass make. Runs when the assemblers are found (KICKASS_JAR /
 * JAVA / TASS64 env vars or the usual install folders); otherwise skipped. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMENT_TEMPLATES, commentBlockText, commentFieldValue, commentTitleValue } from '../src/comment-blocks';
import { find64tass, findKickAssJar, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang, Vfs } from '../src/types';

const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass();

/** the bytes the real assembler makes of main.asm */
async function build(lang: ScriptLang, vfs: Vfs): Promise<number[]> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-comments-'));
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
    return [...prg];
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const cx = { now: new Date(2026, 11, 11, 9, 5), file: 'main.asm', project: 'demo', author: 'Ada', label: 'start' };
const HOSTILE = ['ends */ here /* and opens', 'x .endc', 'loop .comment', '.endcomment', '; "quoted ( [ {', '*/', 'lda #1 // }'];

for (const lang of ['kickass', '64tass'] as const) {
  describe.skipIf(lang === 'kickass' ? !kick : !tass)(`comment blocks with the real ${lang === 'kickass' ? 'Kick Assembler' : '64tass'}`, () => {
    it('every template, its own values and hostile ones: the same program as without it', async () => {
      const code = lang === 'kickass' ? 'start:  lda #1\n        sta $d020\n        rts\n' : 'start   lda #1\n        sta $d020\n        rts\n';
      const blocks: string[] = [];
      for (const t of COMMENT_TEMPLATES) for (const values of [t.fields.map(f => commentFieldValue(f, t, cx)), t.fields.map((f, i) => (f.kind === 'lines' ? HOSTILE.join('\n') : HOSTILE[i % HOSTILE.length]))]) {
        const r = commentBlockText(t, { title: commentTitleValue(t, cx) || 'title */', values }, lang);
        if ('problem' in r) throw new Error(`${t.id}: ${r.problem}`);
        blocks.push(r.text);
      }
      const plain = await build(lang, { 'main.asm': `* = $1000\n${code}` });
      expect(plain).toEqual([0x00, 0x10, 0xa9, 0x01, 0x8d, 0x20, 0xd0, 0x60]);
      // all the blocks in one source, each above a copy of the code (a label of its own), and the program the same as
      // the code written that many times
      const copy = (i: number) => code.replace(/start/, `start${i}`);
      const many = blocks.map((b, i) => `${b}${copy(i)}`).join('');
      const copies = blocks.map((_, i) => copy(i)).join('');
      expect(await build(lang, { 'main.asm': `* = $1000\n${many}` })).toEqual(await build(lang, { 'main.asm': `* = $1000\n${copies}` }));
    }, 60_000);
  });
}
