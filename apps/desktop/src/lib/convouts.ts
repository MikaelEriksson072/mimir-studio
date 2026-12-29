/* What a picture of sprites or of characters is written as (spec 13.5w): a program that shows it, its source, or its data as
 * ordinary files. Convert picture writes them, and the library exports them of the pictures it has (10.6). Pure. */
import { charProgram, charsetFile, charSource, matProgram, matSource, type CharPicture, type SpriteMat } from '@mimir/core';

export type SpriteOut = 'prg' | 'kickass' | '64tass' | 'spr';
export type CharOut = 'prg' | 'kickass' | '64tass' | 'set';
export interface ConvOut<T extends string> { value: T; label: string; what: string; /** the extensions of its files, the one named first */ exts: readonly string[] }
export const SPRITE_OUTS: readonly ConvOut<SpriteOut>[] = [
  { value: 'prg', label: 'Program that shows them (.prg)', what: 'RUN shows the sprites until a key is pressed', exts: ['prg'] },
  { value: 'kickass', label: 'Source for Kick Assembler (.asm)', what: 'the program\'s source, with the sprites in it, to build on', exts: ['asm'] },
  { value: '64tass', label: 'Source for 64tass (.asm)', what: 'the program\'s source, with the sprites in it, to build on', exts: ['asm'] },
  { value: 'spr', label: 'The sprites alone (.spr)', what: '64 bytes a sprite, layer after layer from the front, each row by row; the 64th has its colour, and bit 7 set in a multicolour one', exts: ['spr'] },
];
export const CHAR_OUTS: readonly ConvOut<CharOut>[] = [
  { value: 'prg', label: 'Program that shows them (.prg)', what: 'RUN shows the characters until a key is pressed', exts: ['prg'] },
  { value: 'kickass', label: 'Source for Kick Assembler (.asm)', what: 'the program\'s source, with the charset and the screen in it, to build on', exts: ['asm'] },
  { value: '64tass', label: 'Source for 64tass (.asm)', what: 'the program\'s source, with the charset and the screen in it, to build on', exts: ['asm'] },
  { value: 'set', label: 'Charset, screen and colours (.64c .scr .col)', what: 'three files: the charset with its load address, the screen\'s codes and colour RAM\'s, a byte a cell', exts: ['64c', 'scr', 'col'] },
];

/** A file of what is made: its bytes, and where they go in a C64's memory when the file does not say it itself (as a file
 *  on a disk of the C64's has to: there it gets a load address). */
export interface MadeFile { bytes: Uint8Array; load?: number }
/** a source, as the one file it is */
export const sourceFile = (s: string): MadeFile[] => [{ bytes: new TextEncoder().encode(s) }];
export function spriteFiles(m: SpriteMat, out: SpriteOut, name: string): MadeFile[] {
  if (out === 'spr') return [{ bytes: m.sprites, load: 0x2000 }];
  return out === 'prg' ? [{ bytes: matProgram(m, { name }) }] : sourceFile(matSource(m, out, { name }));
}
export function charFiles(p: CharPicture, out: CharOut, name: string): MadeFile[] {
  if (out === 'set') return [{ bytes: charsetFile(p.chars, 0x2000) }, { bytes: p.screen, load: 0x0400 }, { bytes: p.color, load: 0xd800 }];
  return out === 'prg' ? [{ bytes: charProgram(p, { name }) }] : sourceFile(charSource(p, out, { name }));
}

/** the names of all its files, from the name of the first: "cat.64c", "cat.scr", "cat.col" */
export function madeNames(first: string, exts: readonly string[]): string[] {
  const own = first.toLowerCase().endsWith(`.${exts[0]}`) ? first.slice(0, -exts[0].length - 1) : first;
  return exts.map((e, i) => (i ? `${own}.${e}` : first));
}
