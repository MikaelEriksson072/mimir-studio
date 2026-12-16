/* Integration (spec 10.7): the blocks Insert block writes build with the real KickAss.jar and 64tass to the bytes
 * Mimir's own assembler makes of them, as .byte lines and as files the source imports. Runs when the assemblers are
 * found (KICKASS_JAR / JAVA / TASS64 env vars or the usual install folders); otherwise skipped. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { asmBlockText, asmCurve, asmSequence, asmTextBytes, asmTypedTexts, type AsmBlockRequest, type AsmCurve, type AsmDataAs, type AsmTextEnd } from '../src/asm-blocks';
import { checkAsm } from '../src/asm-project';
import { makePsid } from '../src/c64/psid';
import { picture, pictureData, writePicture } from '../src/c64/pictures';
import { find64tass, findKickAssJar, runKickAssembler, writeVfs } from '../src/node';
import type { ScriptLang, TextEncoding, Vfs } from '../src/types';

const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass();

const bytes = (n: number, f: (i: number) => number) => Uint8Array.from({ length: n }, (_, i) => f(i) & 0xff);
const pic = picture({ mc: true, bitmap: bytes(8000, i => i * 13), screen: bytes(1000, i => i * 3), color: bytes(1000, i => i & 15), bg: 11 });
const sid = makePsid(bytes(300, i => i * 5 + 1), 0x1000, 0x1000, 0x1003, 'Tune');
const FILES: Vfs = {
  'sprites/ship.spr': Uint8Array.from([0x00, 0x20, ...bytes(192, i => i * 7)]),
  'bitmaps/pic.kla': writePicture('koala', pic),
  'music/tune.sid': sid,
  'data/tab.bin': bytes(33, i => 200 - i),
};
/** each kind, as .byte lines and imported (none over another: those at the caret first) */
const BLOCKS: Omit<AsmBlockRequest, 'lang'>[] = [
  { kind: 'sprite', name: 'ship', bytes: bytes(192, i => i * 7), mc: true, at: null },
  { kind: 'charset', name: 'font', bytes: bytes(64, i => i ^ 0xa5), at: null },
  { kind: 'screen', name: 'scr', bytes: bytes(1000, i => i), at: null },
  { kind: 'data', name: 'tab', bytes: bytes(33, i => 200 - i), at: null },
  { kind: 'data', name: 'tab_f', bytes: bytes(33, i => 200 - i), at: null, file: { path: 'data/tab.bin' } },
  { kind: 'sprite', name: 'ship_f', bytes: bytes(192, i => i * 7), mc: false, at: 0x3000, file: { path: 'sprites/ship.spr', offset: 2 } },
  { kind: 'bitmap', name: 'pic', bytes: pictureData(pic), picture: true, mc: true, at: 0x4000 },
  { kind: 'bitmap', name: 'pic_f', bytes: pictureData(pic), picture: true, mc: true, at: 0x8000, file: { path: 'bitmaps/pic.kla', offset: 2 } },
];
/** a text block of a typed text: its texts in the encoding, with their ends */
const text = (name: string, typed: string, enc: TextEncoding, end: AsmTextEnd, lines: 'texts' | 'return' = 'texts'): Omit<AsmBlockRequest, 'lang'> => {
  const { texts, bad } = asmTypedTexts(typed, enc, lines);
  if (bad.length) throw new Error(`${name}: ${bad.join(' ')}`);
  return { kind: 'text', name, bytes: asmTextBytes(texts, end), texts, enc, end, at: null };
};
const rows = asmSequence(0x0400, 40, 25, 'lohi') as { values: string[] };
/** data as words and as low/high tables (of bytes, of values with a label and an expression), and text in each encoding
 *  with each end: every character a keyboard gives, " £ ↑ ← and RETURN among them */
const TYPED: Omit<AsmBlockRequest, 'lang'>[] = [
  { kind: 'data', as: 'words', name: 'w_bytes', bytes: bytes(33, i => i * 11), at: null },
  { kind: 'data', as: 'words', name: 'w_vals', bytes: new Uint8Array(8), values: ['start', 'start + 3', '$1234', '4096'], at: null },
  { kind: 'data', as: 'words', name: 'w_file', bytes: bytes(33, i => 200 - i), at: null, file: { path: 'data/tab.bin' } },
  { kind: 'data', as: 'lohi', name: 'rows', bytes: new Uint8Array(50), values: rows.values, note: '$0400 + 40 * i', at: null },
  { kind: 'data', as: 'lohi', name: 'jumps', bytes: new Uint8Array(6), values: ['start', 'start + 3', 'start-1'], at: null },
  { kind: 'data', as: 'lohi', name: 'l_bytes', bytes: bytes(9, i => i * 29), at: null },
  { kind: 'data', name: 'b_vals', bytes: new Uint8Array(5), values: ['1', '%1010', '$ff', '<start', '>start'], at: null },
  text('t_zero', 'Hello World 0123456789', 'screen', 'zero'),
  text('t_len', ' !#$%&\'()*+,-./:;<=>?@[]', 'screen', 'length'),
  text('t_bit', 'ONE\nTWO\nThree', 'screen', 'bit7'),
  text('t_marks', 'Say "Hi" for £5 ↑ ←', 'screen', 'none'),
  text('t_mixed', 'The Quick Brown Fox jumps over @ [lazy] dog', 'screen-mixed', 'length'),
  text('t_pet', 'READY. !#$%&\'()*+,-./:;<=>?@[] 0123456789 abcxyz', 'petscii', 'zero'),
  text('t_pet_bit', 'LOAD"*",8,1\nRUN', 'petscii', 'bit7'),
  text('t_pet_ret', 'Line One\nLine Two £ ↑ ←\n', 'petscii-mixed', 'zero', 'return'),
  text('t_long', 'this is a scroll text that goes on for more than forty characters, so it is written on several lines... ', 'screen', 'zero'),
  // (what starts a comment outside a string is a character in one)
  text('t_cmt', 'http://c64.example ; a // b', 'petscii-mixed', 'zero'),
  // (after the texts the encoding is the assembler's own again: this one says none)
  text('t_last', 'the end', 'petscii', 'none'),
];
/** tables of curves, as values and as the formula the assembler works out (the formula differs between the two:
 *  each language's own), of bytes, words and low/high tables, signed, waves a fraction; and fills */
const CURVES: [string, AsmCurve, AsmDataAs][] = [
  ['c_sine', { shape: 'sine', count: 256, low: 0, high: 255, waves: 1 }, 'bytes'],
  ['c_cos', { shape: 'cosine', count: 64, low: 0, high: 2000, waves: 2 }, 'words'],
  ['c_bounce', { shape: 'bounce', count: 32, low: 10, high: 100, waves: 2 }, 'bytes'],
  ['c_tri', { shape: 'triangle', count: 40, low: 5, high: 55, waves: 3 }, 'bytes'],
  ['c_signed', { shape: 'sine', count: 16, low: -64, high: 63, waves: 1 }, 'bytes'],
  ['c_x', { shape: 'sine', count: 16, low: 24, high: 320, waves: 1 }, 'lohi'],
  ['c_sx', { shape: 'cosine', count: 24, low: -300, high: 300, waves: 1 }, 'lohi'],
  ['c_half', { shape: 'sine', count: 50, low: 0, high: 99, waves: 0.5 }, 'bytes'],
  ['c_wsigned', { shape: 'triangle', count: 20, low: -1000, high: 1000, waves: 1.5 }, 'words'],
  ['c_quarter', { shape: 'bounce', count: 100, low: 0, high: 255, waves: 0.25 }, 'bytes'],
];
const tables = (lang: ScriptLang): Omit<AsmBlockRequest, 'lang'>[] => CURVES.flatMap(([name, c, as]) => {
  const r = asmCurve(c, as, lang);
  if ('problem' in r) throw new Error(`${name}: ${r.problem}`);
  return [
    { kind: 'table', name, bytes: r.bytes, values: r.values, as, formula: c, at: null },
    { kind: 'table', name: `${name}_v`, bytes: r.bytes, values: r.values, note: r.note, as, at: null },
  ] as Omit<AsmBlockRequest, 'lang'>[];
}).concat([
  { kind: 'fill', name: 'gap', bytes: new Uint8Array(300).fill(0xea), at: null },
  { kind: 'fill', name: 'zeros', bytes: new Uint8Array(1), at: null },
]);
const MUSIC: Omit<AsmBlockRequest, 'lang'>[] = [
  { kind: 'music', name: 'tune', bytes: sid, at: null },
  { kind: 'music', name: 'tune', bytes: sid, at: null, file: { path: 'music/tune.sid' } },
];

function source(lang: ScriptLang, blocks: readonly Omit<AsmBlockRequest, 'lang'>[]): string {
  const head = lang === '64tass'
    ? '        * = $0801\n        .byte $0b, $08, $ea, $07, $9e\n        .text "2061"\n        .byte 0, 0, 0\nstart   rts\n'
    : 'BasicUpstart2(start)\nstart:  rts\n';
  return head + blocks.map(b => asmBlockText({ ...b, lang }).text).join('');
}

async function build(lang: ScriptLang, text: string): Promise<Uint8Array> {
  const dir = await mkdtemp(join(tmpdir(), 'mimir-blocks-'));
  try {
    await writeVfs(dir, { ...FILES, 'main.asm': text });
    if (lang === 'kickass') {
      const r = await runKickAssembler({ java, jar: jar!, cwd: dir, entry: 'main.asm', outDir: 'out' });
      expect(r.output ?? '').not.toMatch(/error/i);
      return new Uint8Array(await readFile(join(dir, 'out', 'main.prg')));
    }
    const r = spawnSync(tass!, ['-a', '-C', '-o', 'main.prg', 'main.asm'], { cwd: dir, windowsHide: true, encoding: 'utf8' });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    return new Uint8Array(await readFile(join(dir, 'main.prg')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const cases: [ScriptLang, boolean][] = [['kickass', kick], ['64tass', !!tass]];
for (const [lang, there] of cases) {
  describe.skipIf(!there)(`blocks built with the real ${lang === '64tass' ? '64tass' : 'Kick Assembler'}`, () => {
    for (const [what, blocks] of [['every kind, as .byte lines and imported', BLOCKS], ['words, low/high tables and texts', TYPED], ['tables of curves (their values and their formulas) and fills', tables(lang)], ['music, as .byte lines', MUSIC.slice(0, 1)], ['music, from its .sid', MUSIC.slice(1)]] as const) {
      it(`gives the bytes Mimir's assembler gives: ${what}`, async () => {
        const text = source(lang, blocks);
        const c = checkAsm({ ...FILES, 'main.asm': text }, 'main.asm', lang);
        expect(c.problems).toEqual([]);
        // (a text's bytes are the ones its request says: the characters in the encoding, with their ends)
        for (const b of blocks) if (b.kind === 'text') { const a = c.names.get(b.name)!; expect([...c.asm.mem.subarray(a, a + b.bytes.length)], b.name).toEqual([...b.bytes]); }
        // (a table's and a fill's too: those asmCurve worked out, a low/high table's halves at its two labels)
        for (const b of blocks) {
          if (b.kind !== 'table' && b.kind !== 'fill') continue;
          const parts = b.as === 'lohi' ? [[`${b.name}_lo`, b.bytes.subarray(0, b.bytes.length / 2)], [`${b.name}_hi`, b.bytes.subarray(b.bytes.length / 2)]] as const : [[b.name, b.bytes]] as const;
          for (const [n, want] of parts) { const a = c.names.get(n)!; expect([...c.asm.mem.subarray(a, a + want.length)], n).toEqual([...want]); }
        }
        expect([...await build(lang, text)]).toEqual([...c.asm.prg!]);
      }, 60_000);
    }
  });
}
