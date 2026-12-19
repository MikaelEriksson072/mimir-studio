/* A script block taken out of the source (the Assembler's Delete…, spec 10.7): what its lines define, who names it
 * (code and other blocks' inputs, not its own lines or comments), and the lines that go. */
import { describe, expect, it } from 'vitest';
import { asmScriptBlocks, scriptBlockRemoval } from '../src';

const lines = (...l: string[]) => l.join('\n');
const SRC = lines(
  'BasicUpstart2(start)',           // 1
  'start:',                         // 2
  '  ldx #0',                       // 3
  '  lda colors,x      // the bar', // 4
  '  sta $d020',                    // 5
  '  ldy #colors_count',            // 6
  '  rts',                          // 7
  '',                               // 8
  '// @script colortable',          // 9
  '// @in  colors = [6, 14]',       // 10
  '// @out frames = colors',        // 11
  '// @out count  = colors_count',  // 12
  '// @generated 0a1b2c3d 4e5f6a7b - Mimir wrote the lines',
  '// @block table colours=2',      // 14
  'colors:',                        // 15
  '        .byte $06, $0e',         // 16
  '// @end',                        // 17
  '.const colors_count = $01',      // 18
  '// @endscript',                  // 19
  '',                               // 20
  '// @script waveform',            // 21
  '// @in  count = colors_count * 2 // "colors" in a comment is no name', // 22
  '// @out wave = sine',            // 23
  '// @endscript',                  // 24
);

describe('a script block taken out of the source', () => {
  it('names what its lines define, and the code and the other blocks\' inputs that name them', () => {
    const files = [{ path: 'main.asm', text: SRC }, { path: 'other.asm', text: 'show:\n  lda colors+1\n  // colors in a comment\n  rts\n' }];
    const b = asmScriptBlocks(files).blocks.find(x => x.script === 'colortable')!;
    const r = scriptBlockRemoval(files, 'kickass', b);
    expect(r.names).toEqual(['colors', 'colors_count']);
    expect(r.refs.map(x => [x.file, x.line, x.name, x.text, x.input ?? null])).toEqual([
      ['main.asm', 4, 'colors', 'lda colors,x      // the bar', null],
      ['main.asm', 6, 'colors_count', 'ldy #colors_count', null],
      ['main.asm', 22, 'colors_count', '// @in  count = colors_count * 2 // "colors" in a comment is no name', { script: 'waveform', block: 21, name: 'count' }],
      ['other.asm', 2, 'colors', 'lda colors+1', null],
    ]);
    expect(r.refs[0].col).toBe(7);
    expect(r.refs[2].col).toBe(17);
    // (lines 9 to 19, and the empty line after it: there is one before it too)
    expect([r.from, r.to]).toEqual([9, 20]);
  });

  it('keeps the empty line after it when there is code right before it; a block not run yet names its outputs\' labels', () => {
    const src = lines('start: rts', '// @script waveform', '// @out wave = sine', '// @endscript', '', 'lda sine');
    const files = [{ path: 'main.asm', text: src }];
    const r = scriptBlockRemoval(files, 'kickass', asmScriptBlocks(files).blocks[0]);
    expect(r.names).toEqual(['sine']);
    expect(r.refs.map(x => x.line)).toEqual([6]);
    expect([r.from, r.to]).toEqual([2, 4]);
  });

  it('reads 64tass\'s comments and labels', () => {
    const src = lines('; @script colortable', '; @out frames = bar', '; @generated 0a1b2c3d 4e5f6a7b - Mimir', 'bar', '        .byte $06', '; @endscript', '', '        lda bar ; bar', '        rts');
    const files = [{ path: 'main.asm', text: src }];
    const r = scriptBlockRemoval(files, '64tass', asmScriptBlocks(files).blocks[0]);
    expect(r.names).toEqual(['bar']);
    expect(r.refs.map(x => [x.line, x.col])).toEqual([[8, 13]]);
    expect([r.from, r.to]).toEqual([1, 7]);
  });
});
