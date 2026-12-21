/* =====================================================================
 * Script blocks (spec 10.7, 10.3): what a script says it takes and what it gives, so that a block of an Assembler
 * project's source can call it (asm-script-blocks.ts): the block's values go in, the script's tables come out as lines
 * of the source.
 *
 * A script declares them in comments, a line each, anywhere in its code (`#` in Python):
 *
 *     // @about  A sine table of any length and height
 *     // @in  count: word = 256            // how many values
 *     // @in  height: byte = 127           // the highest one
 *     // @in  source: byte[]               // a table of the source to start from
 *     // @out sine: byte[count]            // the table
 *
 * and is given them as `block`:
 *
 *     block.inputs.count, block.input("count")     the values (a run in the Scripts tab: what the declarations give)
 *     block.output("sine", values)                 an output: checked against its type there and then
 *     block.run                                    true when a block of the source runs the script
 *     block.writes("sine")                         whether the block writes an output (gives it a label): a script
 *                                                  can make only what is written (run by itself: every one)
 *     block.room                                   how many bytes the block's lines can be where it is in the program,
 *                                                  before they run past $ffff or into bytes that stay where they are
 *                                                  (null: not known, run by itself)
 *
 * The types (a value's bytes are what the type says, so a table of the source can be read as one, and written as one):
 *
 *     byte  sbyte  word  sword  bool          numbers that are bytes (a word: the low byte first); `hex`, `dec` or
 *                                             `bin` after one says how it is written (byte dec)
 *     number                                  any number: a value of the script's, written as a constant; no bytes
 *     text  textsc  textmix  textscmix        a text in PETSCII, screen codes, or their mixed-case sets (struct.ts):
 *                                             text[16] is 16 characters (filled out with spaces), `text zero` ends
 *                                             with a 0, `text length` has its length in a byte first, `text bit7` has
 *                                             bit 7 set in its last character; alone: the characters and nothing more
 *     text of over|cut|after                  the values a text or a number is meant to be (words; numbers in
 *     byte of 1|2|4|8                         decimal): an input's field is then a list of them. Another value can
 *                                             still be written (a name of the program, arithmetic, a word the
 *                                             script knows besides): the script says what it takes. A bool's field
 *                                             is a list of true and false as it is
 *     T[]  T[8]  T[count]                     a series: of any length, of 8, of as many as the input `count` says
 *     word[] lohi                             a series of words as two tables: their low bytes, then their high bytes
 *     byte[] table                            a series of numbers that is a table (an output's block is marked
 *                                             `@block table`, as the re-assembler's Table (curve/values), not data)
 *     byte[] colours                          a series of bytes that are the C64's colours (an output's block is
 *                                             marked `@block table colours`: the Assembler's editor draws them as
 *                                             colours, a row a line; with `size a line`, rows of that many, a frame
 *                                             of an animation each, `colours=14`)
 *     byte[] 40 a line                        how many of a series of numbers an output writes a line (1 to 64;
 *                                             missing: 8): colour RAM a row of 40 a line; or as many as an input
 *                                             that is a number says (byte[] cols a line), or an output that is
 *                                             one (byte[] size a line, @out size: number: a frame a line)
 *     { x: byte, y: byte, name: textsc[8] }   a record: fields of any type, also series and records ({ … }[] is a
 *                                             table of them: mixed types in a series)
 *     code                                    an output only: assembler code. The script gives lines of source (a
 *                                             text, or a list of them), bytes (a list of numbers: they are written
 *                                             as the instructions they are) or a list of both
 *     sprite  char  bitmap  screen            graphics: a sprite (64 bytes), a char (8), a bitmap (8000), a screen
 *                                             (1000, a byte a cell). An output is written as a block of its kind
 *                                             (`@block sprite`, `charset`, `bitmap`, `screen`); sprite[] is as many
 *                                             sprites as the script makes (an animation), char[] a charset.
 *                                             `multicolor` or `hires` after one says how it is drawn (the mark says
 *                                             it; with neither, an output is marked multicolor when the script ran
 *                                             with an input multicolor that is true). The script gives one as its bytes, or as its rows of pixels: a
 *                                             text a row ("..##..", . or space 0, 1 2 3 a multicolour pixel's
 *                                             colour, any other character a hires pixel set), a list of numbers a
 *                                             row ([0, 1, 1, 0]), or one text with a row a line. A row as wide as
 *                                             the graphics (24 for a sprite) is hires, half as wide multicolour;
 *                                             a series of them can also be all their bytes one after the other
 * ===================================================================== */
import type { NumberFormat, ScriptCode, TextEncoding } from './types';
import type { AsmTextEnd } from './asm-blocks';
import { textBytes, textEncoding } from './c64/text';
import { h2, h4 } from './util/hex';

/** the numbers that are bytes, and the one that is not */
export type BlockNumber = 'byte' | 'sbyte' | 'word' | 'sword' | 'bool' | 'number';
/** a type of an input or an output */
export type BlockType =
  /** `choices`: the values it is meant to be, which an input's field offers as a list (byte of 1|2|4|8) */
  | { kind: 'num'; of: BlockNumber; fmt?: NumberFormat; choices?: number[] }
  /** `length`: so many characters (a number, or the name of a number input); `end`: how it ends; neither: its
   *  characters and nothing more */
  | { kind: 'text'; enc: TextEncoding; length?: number | string; end?: Exclude<AsmTextEnd, 'none'>; choices?: string[] }
  | { kind: 'record'; fields: { name: string; type: BlockType }[] }
  /** `count`: how many (a number, or the name of a number input; missing: any number); `lohi`: words as two tables;
   *  `table`: numbers that are a table (an output is written as a block marked table); `colours`: bytes that are the
   *  C64's colours (an output is written as a block marked table colours); `line`: how many numbers an output writes a
   *  line (`40 a line`, or the name of a number input: `cols a line`; missing: 8) */
  | { kind: 'list'; of: BlockType; count?: number | string; lohi?: boolean; table?: boolean; colours?: boolean; line?: number | string }
  /** assembler code, an output only: its value is a BlockCode */
  | { kind: 'code' }
  /** graphics: a sprite, a char, a bitmap or a screen; `mc`: drawn multicolour (false: hires; missing: as the VIC
   *  registers say). Its value is its bytes (a list of numbers, BLOCK_GFX's `bytes` of them) */
  | { kind: 'gfx'; of: BlockGfx; mc?: boolean };

/** the graphics a value can be */
export type BlockGfx = 'sprite' | 'char' | 'bitmap' | 'screen';
/** what each is: its bytes, its rows and how many pixels wide a row is (hires; multicolour half as many), whether it is
 *  pixels at all (a screen is a byte a cell), and what one and more of it are called */
export const BLOCK_GFX: Readonly<Record<BlockGfx, { bytes: number; rows: number; width: number; pixels: boolean; one: string; many: string }>> = {
  sprite: { bytes: 64, rows: 21, width: 24, pixels: true, one: 'sprite', many: 'sprites' },
  char: { bytes: 8, rows: 8, width: 8, pixels: true, one: 'char', many: 'chars' },
  bitmap: { bytes: 8000, rows: 200, width: 320, pixels: true, one: 'bitmap', many: 'bitmaps' },
  screen: { bytes: 1000, rows: 25, width: 40, pixels: false, one: 'screen', many: 'screens' },
};

/** code as a script gives it, made plain: its parts in order, a text a line of source, a list of numbers bytes that
 *  are written as the instructions they are */
export type BlockCode = (string | number[])[];

/** an input or an output a script declares: its name, its type (and as it is written), an input's value when none is
 *  given (as the declaration writes it), what the comment says it is, and the line of the declaration */
export interface BlockPort { name: string; type: BlockType; typeText: string; default?: string; comment: string; line: number }
/** what a script declares: what it is for, what it takes and what it gives; `problems`: declarations that are not read */
export interface ScriptBlockSpec { about: string; inputs: BlockPort[]; outputs: BlockPort[]; problems: { line: number; msg: string }[] }

/** the most values a series has, the most bytes a block's outputs are together, and how deep types go */
export const BLOCK_VALUES = 0x10000;
export const BLOCK_BYTES = 0x10000;
const DEPTH = 8;

/** what is wrong with a type, a value or a table: said as it is to the one who wrote it */
export class BlockError extends Error { constructor(msg: string) { super(msg); this.name = 'BlockError'; } }
const fail = (msg: string): never => { throw new BlockError(msg); };

const TEXT_ENC: Record<string, TextEncoding> = { text: 'petscii', petscii: 'petscii', textsc: 'screen', screen: 'screen', textmix: 'petscii-mixed', textscmix: 'screen-mixed' };
const NUMBERS: Record<string, BlockNumber> = { byte: 'byte', u8: 'byte', sbyte: 'sbyte', s8: 'sbyte', i8: 'sbyte', word: 'word', u16: 'word', addr: 'word', address: 'word', sword: 'sword', s16: 'sword', i16: 'sword', bool: 'bool', boolean: 'bool', number: 'number', num: 'number' };
const FMTS: readonly string[] = ['hex', 'dec', 'bin'];
const ENDS: readonly string[] = ['zero', 'length', 'bit7'];
const GFX: Record<string, BlockGfx> = { sprite: 'sprite', char: 'char', bitmap: 'bitmap', screen: 'screen' };
/** the words after graphics that say how they are drawn */
const MCS: Record<string, boolean> = { multicolor: true, multicolour: true, mc: true, hires: false };
const RANGE: Record<Exclude<BlockNumber, 'number' | 'bool'>, [number, number]> = { byte: [0, 0xff], sbyte: [-128, 127], word: [0, 0xffff], sword: [-32768, 32767] };
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
/** the type names, for what says them */
export const BLOCK_TYPE_WORDS: readonly string[] = ['byte', 'sbyte', 'word', 'sword', 'bool', 'number', 'text', 'textsc', 'textmix', 'textscmix', 'code', 'sprite', 'char', 'bitmap', 'screen'];
/** the most characters a line of code has */
export const BLOCK_CODE_LINE = 400;

/* ---- a type read ---- */

/** A type as it is written (`byte[16]`, `word[] lohi`, `{ x: byte, name: textsc[8] }[]`). Throws a BlockError that
 *  says what is not understood. */
export function parseBlockType(text: string): BlockType {
  const toks = text.match(/[{}[\]:,]|[A-Za-z_]\w*|\d+|\S/g) ?? [];
  let i = 0;
  const peek = () => toks[i], take = () => toks[i++];
  const type = (depth: number): BlockType => {
    if (depth > DEPTH) fail('the type is nested too deep');
    let t: BlockType;
    const first = take();
    if (first === undefined) return fail('a type is wanted: byte, word, text, a series as byte[16], a record as { x: byte, y: byte }');
    if (first === '{') {
      const fields: { name: string; type: BlockType }[] = [];
      for (;;) {
        const n = take();
        if (n === '}' && !fields.length) fail('a record has no fields: { x: byte, y: byte }');
        if (n === undefined || !NAME.test(n)) fail(`"${n ?? ''}" is no name of a field: { x: byte, y: byte }`);
        if (fields.some(f => f.name === n)) fail(`the field ${n} is there twice`);
        if (take() !== ':') fail(`a : and a type are wanted after the field ${n}`);
        fields.push({ name: n!, type: type(depth + 1) });
        const sep = take();
        if (sep === '}') break;
        if (sep !== ',') fail(`a , or a } is wanted after the field ${n}${sep ? ` (not "${sep}")` : ''}`);
      }
      t = { kind: 'record', fields };
    } else {
      const w = first!.toLowerCase();
      if (NUMBERS[w]) t = { kind: 'num', of: NUMBERS[w] };
      else if (w === 'code' || w === 'asm') t = { kind: 'code' };
      else if (GFX[w]) t = { kind: 'gfx', of: GFX[w] };
      else if (TEXT_ENC[w]) {
        t = { kind: 'text', enc: TEXT_ENC[w] };
        // (the brackets right after a text say its length; empty ones start a series of texts)
        if (peek() === '[' && toks[i + 1] !== ']') {
          take();
          const n = take();
          if (n === undefined || take() !== ']') fail(`a text's length is a number: ${w}[16]`);
          t.length = /^\d+$/.test(n!) ? +n! : NAME.test(n!) ? n! : fail(`"${n}" is no length of a text: a number, or the name of an input`);
          if (typeof t.length === 'number' && (t.length < 1 || t.length > BLOCK_VALUES)) fail(`a text of ${t.length} characters: 1 to ${BLOCK_VALUES}`);
        }
      } else return fail(`"${first}" is no type: ${BLOCK_TYPE_WORDS.join(', ')}, a series as byte[16], a record as { x: byte, y: byte }`);
    }
    // what follows it: a series' brackets, and the words that say how it is written
    for (;;) {
      const p = peek();
      if (t.kind === 'code' && p !== undefined && (p === '[' || /^\d+$/.test(p) || FMTS.includes(p.toLowerCase()) || ENDS.includes(p.toLowerCase()) || p.toLowerCase() === 'lohi' || p.toLowerCase() === 'table')) fail(`"${toks.slice(i).join(' ')}" after code is not understood: code is a whole output (its lines and bytes are what the script gives)`);
      if (p === '[') {
        take();
        const n = take();
        let count: number | string | undefined;
        if (n !== ']') {
          if (n === undefined || take() !== ']') fail('a series is written T[] or T[16]');
          count = /^\d+$/.test(n!) ? +n! : NAME.test(n!) ? n! : fail(`"${n}" is no count of a series: a number, or the name of an input`);
          if (typeof count === 'number' && count > BLOCK_VALUES) fail(`a series of ${count} values: ${BLOCK_VALUES} at most`);
        }
        t = { kind: 'list', of: t, ...(count !== undefined ? { count } : {}) };
        continue;
      }
      const w = p?.toLowerCase();
      if (w && FMTS.includes(w)) {
        take();
        let inner: BlockType = t;
        while (inner.kind === 'list') inner = inner.of;
        if (inner.kind !== 'num' || inner.of === 'bool') fail(`"${w}" says how a number is written: this is ${inner.kind === 'text' ? 'a text' : inner.kind === 'record' ? 'a record (say it after a field\'s type)' : inner.kind === 'gfx' ? `a ${inner.of}` : 'a bool'}`);
        (inner as { fmt?: NumberFormat }).fmt = w as NumberFormat;
        continue;
      }
      if (w && ENDS.includes(w)) {
        take();
        let inner: BlockType = t;
        while (inner.kind === 'list') inner = inner.of;
        if (inner.kind !== 'text') fail(`"${w}" says how a text ends: this is no text`);
        const tx = inner as Extract<BlockType, { kind: 'text' }>;
        if (tx.length != null) fail(`a text of a length has no end: write ${typeName(tx)} ${w}[4] for 4 texts that end so`);
        if (tx.end) fail(`the text ends in two ways (${tx.end}, ${w})`);
        tx.end = w as 'zero' | 'length' | 'bit7';
        continue;
      }
      if (w && w in MCS) {
        take();
        let inner: BlockType = t;
        while (inner.kind === 'list') inner = inner.of;
        if (inner.kind !== 'gfx' || !BLOCK_GFX[inner.of].pixels) fail(`"${w}" says how graphics are drawn: ${inner.kind === 'gfx' ? 'a screen is a byte a cell, not pixels' : 'this is no sprite, char or bitmap'}`);
        const g = inner as Extract<BlockType, { kind: 'gfx' }>;
        if (g.mc !== undefined) fail(`how the ${g.of} is drawn is said twice`);
        g.mc = MCS[w];
        continue;
      }
      // (the values it is meant to be, a list in an input's field: text of over|cut|after, byte of 1|2|4|8)
      if (w === 'of') {
        take();
        if (t.kind !== 'text' && !(t.kind === 'num' && t.of !== 'bool')) fail(`"of" names the values a text or a number can be (text of over|cut|after, byte of 1|2|4): this is ${t.kind === 'num' ? 'a bool, which is true or false' : t.kind === 'list' ? 'a series' : t.kind === 'record' ? 'a record' : t.kind === 'gfx' ? `a ${t.of}` : 'code'}`);
        const c = t as { choices?: (string | number)[] };
        if (c.choices) fail('the values it can be are named twice');
        const list: (string | number)[] = [];
        for (;;) {
          let v = take(), neg = false;
          if (t.kind === 'num' && v === '-') { neg = true; v = take(); }
          if (v === undefined) fail(`a value is wanted after ${list.length ? '|' : 'of'}: ${t.kind === 'text' ? 'text of over|cut|after' : 'byte of 1|2|4'}`);
          if (t.kind === 'text') { if (!/^\w+$/.test(v!)) fail(`"${v}" is no word a text can be: letters, digits and _ (text of over|cut|after)`); list.push(v!); }
          else {
            if (!/^\d+$/.test(v!)) fail(`"${neg ? '-' : ''}${v}" is no number it can be: whole numbers in decimal (byte of 1|2|4)`);
            const n = neg ? -+v! : +v!, r = t.kind === 'num' && t.of !== 'number' && t.of !== 'bool' ? RANGE[t.of] : null;
            if (r && (n < r[0] || n > r[1])) fail(`${n} is not a ${(t as { of: string }).of} (${r[0]} to ${r[1]})`);
            list.push(n);
          }
          if (list.indexOf(list[list.length - 1]) !== list.length - 1) fail(`${list[list.length - 1]} is named twice`);
          if (peek() !== '|') break;
          take();
        }
        c.choices = list;
        continue;
      }
      if (w === 'lohi') {
        take();
        if (t.kind !== 'list' || t.of.kind !== 'num' || (t.of.of !== 'word' && t.of.of !== 'sword')) fail('lohi is for a series of words: word[] lohi');
        if ((t as { table?: boolean }).table) fail('a series that is lohi is two tables already: table is for one');
        (t as { lohi?: boolean }).lohi = true;
        continue;
      }
      // (how many numbers a line: 40 a line, or as many as an input says: cols a line)
      const word = toks[i];
      if (word && /^(?:\d+|[A-Za-z_]\w*)$/.test(word) && toks[i + 1]?.toLowerCase() === 'a' && toks[i + 2]?.toLowerCase() === 'line') {
        i += 3;
        if (t.kind !== 'list' || t.of.kind !== 'num' || t.of.of === 'number' || t.of.of === 'bool') fail(`${word} a line is for a series of numbers: byte[] ${word} a line`);
        const l = t as { line?: number | string };
        if (l.line !== undefined) fail('how many a line is said twice');
        if (/^\d+$/.test(word) && (+word < 1 || +word > 64)) fail(`${word} a line: 1 to 64 numbers a line`);
        l.line = /^\d+$/.test(word) ? +word : word;
        continue;
      }
      if (w === 'table') {
        take();
        if (t.kind !== 'list' || t.of.kind !== 'num' || t.of.of === 'number' || t.of.of === 'bool') fail('table is for a series of numbers: byte[] table, word[16] table');
        if ((t as { lohi?: boolean }).lohi) fail('a series that is lohi is two tables already: table is for one');
        (t as { table?: boolean }).table = true;
        continue;
      }
      if (w === 'colours' || w === 'colors') {
        take();
        if (t.kind !== 'list' || t.of.kind !== 'num' || t.of.of !== 'byte') fail(`${w} is for a series of bytes: byte[] ${w}`);
        if ((t as { colours?: boolean }).colours) fail(`${w} is said twice`);
        (t as { colours?: boolean }).colours = true;
        continue;
      }
      return t;
    }
  };
  const t = type(0);
  if (i < toks.length) fail(`"${toks.slice(i).join(' ')}" after the type is not understood`);
  check(t, true);
  return t;
}

const typeName = (t: Extract<BlockType, { kind: 'text' }>): string => Object.keys(TEXT_ENC).find(k => k.startsWith('text') && TEXT_ENC[k] === t.enc)!;

/** what a type cannot be where it is: a number that is no bytes inside a series or a record, lohi inside one, graphics
 *  anywhere but alone or in a series of them (`series`: t is what a whole input's or output's series is of) */
function check(t: BlockType, top: boolean, series = false): void {
  if (t.kind === 'code' && !top) fail('code is a whole output, not a part of a series or a record');
  if (t.kind === 'gfx' && !top && !series) fail(`a ${t.of} is a whole input or output, or a series of them (${t.of}[]): not a part of a record or of a series of series`);
  if ((t.kind === 'num' || t.kind === 'text') && t.choices && !top) fail('the values named after "of" are for a whole input or output, not inside a series or a record');
  if (t.kind === 'num' && t.of === 'number' && !top) fail('a number is a value of the script\'s, not bytes: in a series or a record write byte, sbyte, word or sword');
  if (t.kind === 'list') { if (t.lohi && !top) fail('lohi is for a whole input or output, not inside a series or a record'); if (t.table && !top) fail('table is for a whole input or output, not inside a series or a record'); if (t.colours && !top) fail('colours is for a whole input or output, not inside a series or a record'); if (t.line && !top) fail('a line\'s numbers are said for a whole input or output, not inside a series or a record'); check(t.of, false, top); }
  if (t.kind === 'record') for (const f of t.fields) check(f.type, false);
}

/** graphics as they are called: "a sprite", "a multicolour sprite", "a hires char" */
const gfxName = (t: Extract<BlockType, { kind: 'gfx' }>): string => `a ${t.mc === true ? 'multicolour ' : t.mc === false ? 'hires ' : ''}${BLOCK_GFX[t.of].one}`;

/** a type as it is written */
export function blockTypeText(t: BlockType): string {
  switch (t.kind) {
    case 'num': return `${t.of}${t.fmt && t.fmt !== 'hex' ? ` ${t.fmt}` : ''}${t.choices ? ` of ${t.choices.join('|')}` : ''}`;
    case 'text': return `${typeName(t)}${t.length != null ? `[${t.length}]` : ''}${t.end ? ` ${t.end}` : ''}${t.choices ? ` of ${t.choices.join('|')}` : ''}`;
    case 'record': return `{ ${t.fields.map(f => `${f.name}: ${blockTypeText(f.type)}`).join(', ')} }`;
    case 'list': {
      // (the words of what it is a series of go after its brackets: byte[8] dec, textsc zero[4])
      const m = /^(.*?)((?: (?:dec|bin|multicolor|hires))?)$/.exec(blockTypeText(t.of))!;
      return `${m[1]}[${t.count ?? ''}]${m[2]}${t.lohi ? ' lohi' : ''}${t.table ? ' table' : ''}${t.colours ? ' colours' : ''}${t.line ? ` ${t.line} a line` : ''}`;
    }
    case 'code': return 'code';
    case 'gfx': return `${t.of}${t.mc === true ? ' multicolor' : t.mc === false ? ' hires' : ''}`;
  }
}

/** a count or a length that is the name of an input: its value (a whole number, not below 0) */
function countOf(c: number | string | undefined, counts: Readonly<Record<string, unknown>>, what: string): number | undefined {
  if (c === undefined || typeof c === 'number') return c;
  const v = counts[c];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > BLOCK_VALUES) return fail(`${what} is as many as the input ${c} says, which is ${v === undefined ? 'not given' : JSON.stringify(v)}: a whole number, 0 to ${BLOCK_VALUES}`);
  return v;
}

/** how many bytes a value of a type is, when every value of it is as many (null: it depends on the value) */
export function blockTypeSize(t: BlockType, counts: Readonly<Record<string, unknown>> = {}): number | null {
  switch (t.kind) {
    case 'num': return t.of === 'number' ? null : t.of === 'word' || t.of === 'sword' ? 2 : 1;
    case 'text': { if (t.length == null) return null; try { return countOf(t.length, counts, 'the text') ?? null; } catch { return null; } }
    case 'record': { let n = 0; for (const f of t.fields) { const s = blockTypeSize(f.type, counts); if (s == null) return null; n += s; } return n; }
    case 'list': { if (t.count == null) return null; let c: number | undefined; try { c = countOf(t.count, counts, 'the series'); } catch { return null; } const s = blockTypeSize(t.of, counts); return s == null || c == null ? null : s * c; }
    case 'code': return null;
    case 'gfx': return BLOCK_GFX[t.of].bytes;
  }
}

/** Whether an input of the type `to` can be given a value of the type `from` (what another script gave, in a block
 *  whose scripts run in series): a number a number, a text a text, graphics graphics of its kind, a series a series
 *  of what its values can be given (a series of graphics also one of them alone), a record a record of its fields.
 *  The value itself is checked against `to` when it is there (blockValue): a byte must still be 0 to 255. */
export function blockTypeTakes(to: BlockType, from: BlockType): boolean {
  switch (to.kind) {
    case 'num': return from.kind === 'num';
    case 'text': return from.kind === 'text';
    case 'gfx': return from.kind === 'gfx' && from.of === to.of;
    case 'list': return (from.kind === 'list' && blockTypeTakes(to.of, from.of)) || (to.of.kind === 'gfx' && from.kind === 'gfx' && from.of === to.of.of);
    case 'record': return from.kind === 'record' && from.fields.length === to.fields.length && to.fields.every(f => { const x = from.fields.find(y => y.name === f.name); return !!x && blockTypeTakes(f.type, x.type); });
    case 'code': return false;
  }
}

/* ---- what a script declares ---- */

/** a declaration's line: what starts the comment, the word, the rest */
const DECL = /^\s*(?:\/\/|#|;)\s*@(in|out|about)\b[ \t]*(.*)$/;

/** where the first of `marks` is in `s` outside quotes and brackets (-1: nowhere) */
function outside(s: string, marks: readonly string[], from = 0): number {
  let depth = 0, q = '';
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = ''; continue; }
    if (c === '"' || c === '\'') { q = c; continue; }
    if (c === '[' || c === '{' || c === '(') depth++;
    else if (c === ']' || c === '}' || c === ')') depth--;
    else if (depth <= 0 && marks.some(m => s.startsWith(m, i))) return i;
  }
  return -1;
}

/**
 * A script's output `out` made a series of the C64's colours (`on`) or not, in its source (the Assembler Inspector's
 * Colours, spec 10.7): the word `colours` in its type in place of `table`, else after its series (`byte[] colours`),
 * and `table` again for off. The rest of its line as it was, its comment where it was while there is room. The source
 * as it was when the type says so already; null when there is no such output or it is no series of bytes.
 */
export function scriptOutColours(source: string, code: ScriptCode | null | undefined, out: string, on: boolean): string | null {
  const note = code === 'py' ? ['#'] : ['//'], lines = source.split('\n');
  for (let k = 0; k < lines.length; k++) {
    const cr = lines[k].endsWith('\r') ? '\r' : '', l = cr ? lines[k].slice(0, -1) : lines[k];
    const m = DECL.exec(l);
    if (!m || m[1] !== 'out') continue;
    const d = /^([A-Za-z_]\w*)\s*:\s*/.exec(m[2]);
    if (!d || d[1] !== out) continue;
    // (the type: from after the name to the comment)
    const at = l.length - m[2].length + d[0].length, rest = l.slice(at), c = outside(rest, note), end = c >= 0 ? c : rest.length;
    const typeText = rest.slice(0, end).trimEnd(), pad = rest.slice(typeText.length, end);
    let t: BlockType;
    try { t = parseBlockType(typeText); } catch { return null; }
    if (t.kind !== 'list' || t.of.kind !== 'num' || t.of.of !== 'byte') return null;
    if (!!t.colours === on) return source;
    const next = on
      ? (/(^|\s)table(?=\s|$)/.test(typeText) ? typeText.replace(/(^|\s)table(?=\s|$)/, (_, s: string) => `${s}colours`) : typeText.replace(/^(byte\s*\[[^\]]*\])/, (_, s: string) => `${s} colours`))
      : typeText.replace(/(^|\s)colou?rs(?=\s|$)/, (_, s: string) => `${s}table`);
    try { const n = parseBlockType(next); if (n.kind !== 'list' || !!n.colours !== on) return null; } catch { return null; }
    const gap = c >= 0 ? ' '.repeat(Math.max(1, pad.length - (next.length - typeText.length))) : pad;
    lines[k] = `${l.slice(0, at)}${next}${gap}${rest.slice(end)}${cr}`;
    return lines.join('\n');
  }
  return null;
}

/** What a script declares for a block of the source (its `@in`, `@out` and `@about` comment lines). */
export function scriptBlockSpec(source: string, code?: ScriptCode | null): ScriptBlockSpec {
  const spec: ScriptBlockSpec = { about: '', inputs: [], outputs: [], problems: [] };
  const note = code === 'py' ? ['#'] : ['//'];
  source.split('\n').forEach((raw, k) => {
    const m = DECL.exec(raw.replace(/\r$/, '')), line = k + 1;
    if (!m) return;
    if (m[1] === 'about') { spec.about = spec.about ? `${spec.about} ${m[2].trim()}` : m[2].trim(); return; }
    const what = m[1] === 'in' ? 'input' : 'output', bad = (msg: string) => { spec.problems.push({ line, msg }); };
    const d = /^([A-Za-z_]\w*)\s*:\s*(.*)$/.exec(m[2]);
    if (!d) { bad(`@${m[1]}: write @${m[1]} name: type (${m[1] === 'in' ? '@in count: word = 256' : '@out table: byte[]'})`); return; }
    const name = d[1];
    let rest = d[2], comment = '';
    const c = outside(rest, note);
    if (c >= 0) { comment = rest.slice(c + note[0].length).trim(); rest = rest.slice(0, c); }
    const eq = outside(rest, ['=']);
    const typeText = (eq >= 0 ? rest.slice(0, eq) : rest).trim(), def = eq >= 0 ? rest.slice(eq + 1).trim() : undefined;
    if (!NAME.test(name)) { bad(`"${name}" is too long a name`); return; }
    const list = m[1] === 'in' ? spec.inputs : spec.outputs;
    if (list.some(p => p.name === name)) { bad(`the ${what} ${name} is declared twice`); return; }
    if (m[1] === 'out' && def !== undefined) { bad(`the output ${name} has a value after its type: an output is what the script gives`); return; }
    let type: BlockType;
    try { type = parseBlockType(typeText); } catch (e) { bad(`the ${what} ${name}: ${(e as Error).message}`); return; }
    if (type.kind === 'code' && m[1] === 'in') { bad(`the input ${name}: code is what a script gives (@out ${name}: code): an input that is text or byte[] takes a text or bytes`); return; }
    list.push({ name, type, typeText: blockTypeText(type), ...(def !== undefined && def !== '' ? { default: def } : {}), comment, line });
  });
  // a count or a length by name is an input that is a number; how many an output writes a line also an output that is
  // a number (`frames: byte[] size a line` with `@out size: number`: the script gives it, the block lays the lines out
  // by it)
  const isNum = (p: BlockPort) => p.type.kind === 'num' && p.type.of !== 'bool';
  const numbers = new Set(spec.inputs.filter(isNum).map(p => p.name)), outNumbers = new Set(spec.outputs.filter(isNum).map(p => p.name));
  const named = (t: BlockType, out: { n: string; line: boolean }[] = []): { n: string; line: boolean }[] => {
    if (t.kind === 'text' && typeof t.length === 'string') out.push({ n: t.length, line: false });
    if (t.kind === 'list') { if (typeof t.count === 'string') out.push({ n: t.count, line: false }); if (typeof t.line === 'string') out.push({ n: t.line, line: true }); named(t.of, out); }
    if (t.kind === 'record') for (const f of t.fields) named(f.type, out);
    return out;
  };
  for (const [p, isOut] of [...spec.inputs.map(x => [x, false] as const), ...spec.outputs.map(x => [x, true] as const)]) for (const { n, line } of named(p.type)) {
    if (!numbers.has(n) && !(line && isOut && outNumbers.has(n))) spec.problems.push({ line: p.line, msg: `${p.name}: "${n}" in its type is no input that is a number (declare it: @in ${n}: word = 16)${line && isOut ? `, or an output that is one (@out ${n}: number)` : ''}` });
    else if (n === p.name) spec.problems.push({ line: p.line, msg: `${p.name}: its type counts by itself` });
  }
  return spec;
}

/* ---- a number as the source or a declaration writes it ---- */

/** the functions an expression can call */
const NUM_FUNCS: Readonly<Record<string, { min: number; max: number; f: (...a: number[]) => number }>> = {
  abs: { min: 1, max: 1, f: Math.abs }, floor: { min: 1, max: 1, f: Math.floor }, ceil: { min: 1, max: 1, f: Math.ceil },
  round: { min: 1, max: 1, f: Math.round }, int: { min: 1, max: 1, f: Math.trunc }, sqrt: { min: 1, max: 1, f: Math.sqrt },
  sin: { min: 1, max: 1, f: Math.sin }, cos: { min: 1, max: 1, f: Math.cos },
  min: { min: 1, max: 64, f: Math.min }, max: { min: 1, max: 64, f: Math.max }, pow: { min: 2, max: 2, f: Math.pow },
  mod: { min: 2, max: 2, f: (a, b) => a % b },
  lo: { min: 1, max: 1, f: a => Math.trunc(a) & 0xff }, hi: { min: 1, max: 1, f: a => (Math.trunc(a) >> 8) & 0xff },
};
/** the names of the functions an expression can call: abs(-3), min(a, b), floor(7 / 2) … */
export const BLOCK_NUMBER_FUNCS: readonly string[] = Object.keys(NUM_FUNCS);
/** a number as a message says it: at most six decimals */
const said = (v: number): string => String(Number.isInteger(v) ? v : Number(v.toFixed(6)));

/**
 * The value of an expression, worked out as arithmetic is: numbers ($7f, 0x7f, %1010, 127, 1.5), names (`names`: the
 * program's labels and constants; PI when the program has none of that name), brackets, and from what binds most:
 * ** (to the power of), - + ~ before a value, * / %, + -, << >>, &, ^, |; the functions abs, floor, ceil, round, int,
 * sqrt, sin, cos, min, max, pow, mod, lo and hi; and < or > first for the low or the high byte of all that follows
 * (as the assemblers read them); true and false. A division keeps its fraction (7/2 is 3.5: floor, round and int
 * make a whole number). Throws a BlockError.
 */
export function blockNumber(text: string, names?: ReadonlyMap<string, number> | null): number {
  const toks = text.match(/\$[0-9a-fA-F]+|0x[0-9a-fA-F]+|%[01]+|\d+(?:\.\d+)?|[A-Za-z_][\w.]*|<<|>>|\*\*|[-+*/()<>%&|^~,]|\S/g) ?? [];
  const all = text.trim();
  let i = 0, depth = 0;
  if (!toks.length) fail('a value is wanted');
  // (the bit operations are for whole numbers that fit 32 bits)
  const bits = (v: number, op: string): number => Number.isInteger(v) && Math.abs(v) <= 0xffffffff ? v : fail(`${op} in "${all}" is for whole numbers, and ${said(v)} is none it takes`);
  const pos = (v: number): number => v < 0 ? v + 0x100000000 : v;
  const atom = (): number => {
    const t = toks[i++];
    if (t === undefined) return fail(`"${all}" ends where a value is wanted`);
    if (t === '(') {
      if (++depth > 64) fail(`"${all}" has too many brackets in each other`);
      const v = or();
      if (toks[i++] !== ')') fail(`a ) is missing in "${all}"`);
      depth--;
      return v;
    }
    if (t[0] === '$') return parseInt(t.slice(1), 16);
    if (/^0x/i.test(t)) return parseInt(t.slice(2), 16);
    if (t[0] === '%' && t.length > 1) return parseInt(t.slice(1), 2);
    if (/^\d/.test(t)) return Number(t);
    if (t === 'true') return 1;
    if (t === 'false') return 0;
    if (/^[A-Za-z_]/.test(t)) {
      if (toks[i] === '(') {
        // a function: its values in brackets, apart by commas
        const fn = Object.prototype.hasOwnProperty.call(NUM_FUNCS, t) ? NUM_FUNCS[t] : fail(`"${t}" is no function: there are ${BLOCK_NUMBER_FUNCS.join(', ')}`);
        i++;
        if (++depth > 64) fail(`"${all}" has too many brackets in each other`);
        const args: number[] = [];
        if (toks[i] !== ')') for (;;) { args.push(or()); if (toks[i] === ',') { i++; continue; } break; }
        if (toks[i++] !== ')') fail(`a ) is missing after ${t}( in "${all}"`);
        depth--;
        if (args.length < fn.min || args.length > fn.max) fail(`${t}( ) takes ${fn.min === fn.max ? (fn.min === 1 ? 'one value' : `${fn.min} values`) : 'one value or more'}, and "${all}" gives it ${args.length || 'none'}`);
        if (t === 'mod' && args[1] === 0) fail(`"${all}" divides by 0`);
        if (t === 'sqrt' && args[0] < 0) fail(`"${all}" takes the root of ${said(args[0])}`);
        return fn.f(...args);
      }
      const v = names?.get(t);
      if (v != null) return v;
      if (t === 'PI') return Math.PI;
      return fail(names ? `"${t}" is no label or constant of the program` : `"${t}" is a name: a value here is a number`);
    }
    return fail(`"${t}" in "${all}" is not understood`);
  };
  // (as Python and 64tass have it: -2**2 is -4, 2**-1 is 0.5, 2**3**2 is 2**9)
  const power = (): number => { const v = atom(); if (toks[i] === '**') { i++; return Math.pow(v, unary()); } return v; };
  function unary(): number {
    const t = toks[i];
    if (t === '-') { i++; return -unary(); }
    if (t === '+') { i++; return unary(); }
    if (t === '~') { i++; return ~bits(unary(), '~'); }
    return power();
  }
  const product = (): number => {
    let v = unary();
    for (;;) {
      const t = toks[i];
      if (t === '*') { i++; v *= unary(); }
      else if (t === '/') { i++; const d = unary(); if (d === 0) fail(`"${all}" divides by 0`); v /= d; }
      else if (t !== undefined && t[0] === '%') {
        // (after a value a % is the remainder, also where its digits read as a binary number: 10%10)
        if (t.length > 1) toks[i] = t.slice(1); else i++;
        const d = unary();
        if (d === 0) fail(`"${all}" divides by 0`);
        v %= d;
      } else return v;
    }
  };
  const sum = (): number => { let v = product(); for (;;) { const t = toks[i]; if (t === '+') { i++; v += product(); } else if (t === '-') { i++; v -= product(); } else return v; } };
  const shift = (): number => {
    let v = sum();
    for (;;) {
      const t = toks[i];
      if (t !== '<<' && t !== '>>') return v;
      i++;
      const a = bits(v, t), n = bits(sum(), t);
      if (n < 0 || n > 32) fail(`"${all}" shifts by ${n}: 0 to 32 steps`);
      v = t === '<<' ? a * 2 ** n : Math.floor(a / 2 ** n);
    }
  };
  const and = (): number => { let v = shift(); while (toks[i] === '&') { i++; v = pos(bits(v, '&') & bits(shift(), '&')); } return v; };
  const xor = (): number => { let v = and(); while (toks[i] === '^') { i++; v = pos(bits(v, '^') ^ bits(and(), '^')); } return v; };
  function or(): number { let v = xor(); while (toks[i] === '|') { i++; v = pos(bits(v, '|') | bits(xor(), '|')); } return v; }
  const whole = (): number => {
    if (toks[i] === '<') { i++; return Math.trunc(whole()) & 0xff; }
    if (toks[i] === '>') { i++; return (Math.trunc(whole()) >> 8) & 0xff; }
    return or();
  };
  const v = whole();
  if (i < toks.length) fail(`"${toks[i]}" in "${all}" is not understood`);
  if (!Number.isFinite(v)) fail(`"${all}" is no number`);
  return v;
}

/* ---- a value as it is written: [1, 2, $ff], { x: 1, y: 2 }, "TEXT", an expression ---- */

/** a value as written, before its type is known: a series, a record, a text, or what is none of them (a number, a
 *  name, an expression) as its text */
export type BlockWritten = { list: BlockWritten[] } | { record: [string, BlockWritten][] } | { text: string } | { raw: string };

/** A value as it is written, read. Throws a BlockError. */
export function parseBlockWritten(text: string): BlockWritten {
  let i = 0;
  const s = text, ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const value = (depth: number): BlockWritten => {
    if (depth > DEPTH * 2) fail('the value is nested too deep');
    ws();
    const c = s[i];
    if (c === '[') {
      i++;
      const list: BlockWritten[] = [];
      for (;;) {
        ws();
        if (s[i] === ']') { i++; return { list }; }
        list.push(value(depth + 1));
        ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === ']') { i++; return { list }; }
        return fail(`a , or a ] is wanted in the series${i < s.length ? ` (not "${s[i]}")` : ': it does not end'}`);
      }
    }
    if (c === '{') {
      i++;
      const record: [string, BlockWritten][] = [];
      for (;;) {
        ws();
        if (s[i] === '}') { i++; return { record }; }
        const m = /^[A-Za-z_]\w*/.exec(s.slice(i));
        if (!m) return fail('a record is written { x: 1, y: 2 }');
        i += m[0].length; ws();
        if (s[i] !== ':') return fail(`a : and a value are wanted after ${m[0]}`);
        i++;
        record.push([m[0], value(depth + 1)]);
        ws();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === '}') { i++; return { record }; }
        return fail(`a , or a } is wanted in the record${i < s.length ? ` (not "${s[i]}")` : ': it does not end'}`);
      }
    }
    if (c === '"' || c === '\'') {
      let out = '';
      for (i++; i < s.length; i++) {
        if (s[i] === '\\' && i + 1 < s.length) { out += s[++i]; continue; }
        if (s[i] === c) { i++; return { text: out }; }
        out += s[i];
      }
      return fail('the text does not end: a " is missing');
    }
    // an expression: to the , ] or } that ends it (brackets of its own counted)
    const from = i;
    let depthIn = 0;
    for (; i < s.length; i++) {
      const x = s[i];
      if (x === '(' || x === '[') depthIn++;
      else if (x === ')' || (x === ']' && depthIn > 0)) depthIn--;
      else if ((x === ',' || x === ']' || x === '}') && depthIn <= 0) break;
    }
    const raw = s.slice(from, i).trim();
    if (!raw) return fail('a value is wanted');
    return { raw };
  };
  const v = value(0);
  ws();
  if (i < s.length) fail(`"${s.slice(i).trim()}" after the value is not understood`);
  return v;
}

/** A value as written, taken as one of a type (numbers read with `names`). Not checked against the type's limits:
 *  blockValue does that. */
export function blockFromWritten(t: BlockType, w: BlockWritten, names?: ReadonlyMap<string, number> | null): unknown {
  switch (t.kind) {
    case 'num': {
      if (!('raw' in w)) return fail(`a number is wanted, not ${'text' in w ? 'a text' : 'list' in w ? 'a series' : 'a record'}`);
      if (t.of === 'bool' && /^(yes|on)$/i.test(w.raw)) return true;
      if (t.of === 'bool' && /^(no|off)$/i.test(w.raw)) return false;
      const v = blockNumber(w.raw, names);
      // (a division keeps its fraction: said here, where what was written is known)
      if (t.of !== 'number' && t.of !== 'bool' && !Number.isInteger(v)) return fail(`${w.raw} is ${said(v)}, and a ${t.of} is a whole number: floor(${w.raw}), round(${w.raw}) or int(${w.raw}) makes it one`);
      return t.of === 'bool' ? v !== 0 : v;
    }
    case 'text': return 'text' in w ? w.text : fail(`a text is wanted, in quotes: "HELLO"${'raw' in w ? ` (not ${w.raw})` : ''}`);
    case 'list': {
      if (!('list' in w)) return fail(`a series is wanted: [1, 2, 3]${'raw' in w ? ` (not ${w.raw})` : ''}`);
      // (graphics written as all their bytes one after the other: blockValue takes them so many at a time)
      if (t.of.kind === 'gfx' && w.list.length && w.list.every(x => 'raw' in x)) return w.list.map(x => blockNumber((x as { raw: string }).raw, names));
      return w.list.map(x => blockFromWritten(t.of, x, names));
    }
    case 'gfx': {
      // its bytes, or its rows: texts, or lists of numbers (one text: a row a line)
      const g = BLOCK_GFX[t.of];
      if ('text' in w) return w.text;
      if (!('list' in w)) return fail(`${gfxName(t)} is wanted: its ${g.bytes} bytes [$00, $3c, …]${g.pixels ? ' or its rows ["..##..", …]' : ''}${'raw' in w ? ` (not ${w.raw})` : ''}`);
      return w.list.map(x => ('raw' in x ? blockNumber(x.raw, names) : 'text' in x ? x.text : 'list' in x ? x.list.map(y => ('raw' in y ? blockNumber(y.raw, names) : fail(`a row of ${gfxName(t).slice(2)} is numbers: [0, 1, 1, 0]`))) : fail(`${gfxName(t)} is bytes or rows, not records`)));
    }
    case 'record': {
      if (!('record' in w)) return fail(`a record is wanted: { ${t.fields.map(f => `${f.name}: …`).join(', ')} }`);
      return Object.fromEntries(w.record.map(([k, v]) => { const f = t.fields.find(x => x.name === k); return [k, f ? blockFromWritten(f.type, v, names) : fail(`the record has no field ${k} (it has ${t.fields.map(x => x.name).join(', ')})`)]; }));
    }
    case 'code': return fail('code is what a script gives: a value cannot be written for it');
  }
}

/* ---- a value checked, its bytes, and read back from bytes ---- */

const show = (v: unknown): string => { const s = typeof v === 'string' ? JSON.stringify(v) : typeof v === 'number' || typeof v === 'boolean' ? String(v) : v === null ? 'null' : v === undefined ? 'nothing' : Array.isArray(v) ? 'a series' : typeof v === 'object' ? 'a record' : typeof v; return s.length > 40 ? `${s.slice(0, 40)}…` : s; };
const ENC_LABEL = (enc: TextEncoding) => textEncoding(enc).label;

/** the characters of a text as its type's bytes, without its end; filled out with spaces to a length */
function textOf(t: Extract<BlockType, { kind: 'text' }>, v: string, where: string, counts: Readonly<Record<string, unknown>>): Uint8Array {
  const r = textBytes(v, t.enc);
  if (r.bad.length) fail(`${where}: ${r.bad.slice(0, 4).map(c => JSON.stringify(c)).join(', ')} ${r.bad.length === 1 ? 'is no character' : 'are no characters'} of ${ENC_LABEL(t.enc)}`);
  const n = countOf(t.length, counts, `${where}: the text`);
  if (n != null) {
    if (r.bytes.length > n) fail(`${where}: ${JSON.stringify(v.length > 24 ? `${v.slice(0, 24)}…` : v)} has ${r.bytes.length} characters: ${n} at most`);
    const out = new Uint8Array(n).fill(0x20); out.set(r.bytes); return out;
  }
  if (t.end === 'zero' && r.bytes.includes(0)) fail(`${where}: ${t.enc.startsWith('screen') ? '@ is 0 in screen codes' : 'the text has a 0 in it'}: it would end there`);
  if (t.end === 'length' && r.bytes.length > 255) fail(`${where}: a text of ${r.bytes.length} characters: the byte before it counts 255 at most`);
  if (t.end === 'bit7' && !r.bytes.length) fail(`${where}: an empty text has no last character to set bit 7 in`);
  if (t.end === 'bit7' && r.bytes.some(b => b >= 0x80)) fail(`${where}: a character of the text has bit 7 set: bit 7 cannot say which is the last`);
  return r.bytes;
}

/**
 * A value checked against its type and made plain (a copy: numbers, booleans, strings, arrays and objects): what a
 * script gives as an output, and what an input is given. `where` names it in what is said; `counts`: the inputs'
 * values, for a count or a length by name. Throws a BlockError that says which value is wrong and why.
 */
export function blockValue(t: BlockType, v: unknown, where: string, counts: Readonly<Record<string, unknown>> = {}): unknown {
  switch (t.kind) {
    case 'num': {
      if (t.of === 'bool') { if (v === true || v === false) return v; if (v === 1 || v === 0) return v === 1; return fail(`${where}: ${show(v)} is no bool (true or false)`); }
      if (typeof v === 'boolean' && t.of !== 'number') v = v ? 1 : 0;
      if (typeof v !== 'number' || !Number.isFinite(v)) return fail(`${where}: ${show(v)} is no number`);
      if (t.of === 'number') return v;
      const [lo, hi] = RANGE[t.of];
      if (!Number.isInteger(v)) return fail(`${where}: ${v} is not a whole number (a ${t.of} is ${lo} to ${hi}): round it in the script`);
      if (v < lo || v > hi) return fail(`${where}: ${v} is not a ${t.of} (${lo} to ${hi})`);
      return v;
    }
    case 'text': {
      if (typeof v !== 'string') return fail(`${where}: ${show(v)} is no text`);
      textOf(t, v, where, counts);
      return v;
    }
    case 'record': {
      if (!v || typeof v !== 'object' || Array.isArray(v) || ArrayBuffer.isView(v)) return fail(`${where}: ${show(v)} is no record ({ ${t.fields.map(f => f.name).join(', ')} })`);
      const o = v as Record<string, unknown>, out: Record<string, unknown> = {};
      for (const k of Object.keys(o)) if (!t.fields.some(f => f.name === k)) fail(`${where}: the record has a field ${k} its type has not (${t.fields.map(f => f.name).join(', ')})`);
      for (const f of t.fields) { if (o[f.name] === undefined) fail(`${where}: the record has no ${f.name}`); out[f.name] = blockValue(f.type, o[f.name], `${where}.${f.name}`, counts); }
      return out;
    }
    case 'list': {
      if (!Array.isArray(v) && !ArrayBuffer.isView(v)) return fail(`${where}: ${show(v)} is no series (a list of values)`);
      let a = Array.from(v as ArrayLike<unknown>);
      const n = countOf(t.count, counts, `${where}: the series`);
      if (a.length > BLOCK_VALUES) fail(`${where}: a series of ${a.length} values: ${BLOCK_VALUES} at most`);
      if (t.of.kind === 'gfx' && a.length && a.every(x => typeof x === 'number')) {
        // graphics as all their bytes one after the other: so many bytes each
        const g = BLOCK_GFX[t.of.of];
        if (a.length % g.bytes) fail(`${where}: ${a.length} bytes, which are not a whole number of ${g.many} (${g.bytes} bytes each)`);
        const all = a;
        a = Array.from({ length: all.length / g.bytes }, (_, k) => all.slice(k * g.bytes, (k + 1) * g.bytes));
      }
      if (n != null && a.length !== n) fail(`${where}: ${a.length} value${a.length === 1 ? '' : 's'}, and its type says ${n}${typeof t.count === 'string' ? ` (the input ${t.count})` : ''}`);
      return a.map((x, k) => blockValue(t.of, x, `${where}[${k}]`, counts));
    }
    case 'code': return codeValue(v, where);
    case 'gfx': return gfxValue(t, v, where);
  }
}

/** what a pixel written in a text is: 0 for . space 0 - _, a multicolour pixel 1 2 or 3, a hires pixel set for any
 *  other character (null: none of them) */
function pixelOf(c: string, mc: boolean): number | null {
  if (c === '.' || c === ' ' || c === '0' || c === '-' || c === '_') return 0;
  if (c === '1' || c === '2' || c === '3') return mc || c === '1' ? Number(c) : null;
  return mc ? null : 1;
}

/**
 * Graphics as a script gives them, made their bytes: the bytes themselves (a sprite's 63 or 64), or the rows of pixels
 * (a text a row, a list of numbers a row, one text with a row a line). A row as wide as the graphics is hires, half as
 * wide multicolour (two bits a pixel); a bitmap's rows are put in its cells as the VIC reads them (8×8 pixels, 8 bytes
 * a cell, 40 cells a row of them).
 */
function gfxValue(t: Extract<BlockType, { kind: 'gfx' }>, v: unknown, where: string): number[] {
  const g = BLOCK_GFX[t.of], name = gfxName(t);
  const what = `its ${g.bytes} bytes${g.pixels ? `, or its ${g.rows} rows of ${g.width} pixels (${g.width / 2} multicolour): "..##..", [0, 1, 1, 0], or one text with a row a line` : `, or its ${g.rows} rows of ${g.width} bytes`}`;
  // (one text: its lines are the rows, an empty first and last line left out)
  if (typeof v === 'string') {
    const rows = v.replace(/\r\n?/g, '\n').split('\n');
    if (rows.length > 1 && !rows[0].trim()) rows.shift();
    if (rows.length > 1 && !rows[rows.length - 1].trim()) rows.pop();
    v = rows;
  }
  if (!Array.isArray(v) && !ArrayBuffer.isView(v)) return fail(`${where}: ${show(v)} is no ${g.one}: ${what}`);
  const a = Array.from(v as ArrayLike<unknown>);
  if (a.every(x => typeof x === 'number' || typeof x === 'boolean')) {
    // its bytes (a sprite's 64th, which is not drawn, may be left out)
    if (a.length !== g.bytes && !(t.of === 'sprite' && a.length === 63)) fail(`${where}: ${a.length} byte${a.length === 1 ? '' : 's'}, and ${name} is ${g.bytes}${t.of === 'sprite' ? ' (or 63: the 64th is not drawn)' : ''}${g.pixels ? `; or give its ${g.rows} rows of pixels` : ''}`);
    const out = a.map((x, k) => { const b = typeof x === 'boolean' ? +x : x as number; if (!Number.isInteger(b) || b < 0 || b > 255) fail(`${where}[${k}]: ${show(x)} is not a byte (0 to 255)`); return b; });
    while (out.length < g.bytes) out.push(0);
    return out;
  }
  if (a.length !== g.rows) fail(`${where}: ${a.length} row${a.length === 1 ? '' : 's'}, and ${name} has ${g.rows}: ${what}`);
  if (!g.pixels) {
    // a screen: a row a list of 40 bytes
    const out: number[] = [];
    a.forEach((row, r) => {
      if (!Array.isArray(row) && !ArrayBuffer.isView(row)) fail(`${where}[${r}]: a row of a screen is a list of ${g.width} bytes (screen codes or colours), not ${show(row)}`);
      const b = Array.from(row as ArrayLike<unknown>);
      if (b.length !== g.width) fail(`${where}[${r}]: ${b.length} bytes, and a row of a screen is ${g.width}`);
      b.forEach((x, c) => { if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x > 255) fail(`${where}[${r}][${c}]: ${show(x)} is not a byte (0 to 255)`); out.push(x as number); });
    });
    return out;
  }
  // rows of pixels: as wide as the graphics (hires), or half as wide (multicolour)
  const widthOf = (row: unknown, r: number): number => {
    if (typeof row === 'string') return [...row].length;
    if (Array.isArray(row) || ArrayBuffer.isView(row)) return (row as ArrayLike<unknown>).length;
    return fail(`${where}[${r}]: a row is a text ("..##..") or a list of numbers ([0, 1, 1, 0]), not ${show(row)}`);
  };
  const w = widthOf(a[0], 0), mc = w === g.width / 2;
  if (w !== g.width && !mc) fail(`${where}[0]: a row of ${w} pixel${w === 1 ? '' : 's'}: ${name}'s rows are ${g.width} pixels, or ${g.width / 2} multicolour ones (two bits each)`);
  if (t.mc === true && !mc) fail(`${where}: rows of ${w} pixels, and ${name}'s rows are ${g.width / 2} pixels, each two bits wide (0 to 3)`);
  if (t.mc === false && mc) fail(`${where}: rows of ${w} pixels, and ${name}'s rows are ${g.width} pixels (multicolour ones, ${g.width / 2} wide, are for a multicolour ${g.one})`);
  const px: number[][] = a.map((row, r) => {
    const n = widthOf(row, r);
    if (n !== w) fail(`${where}[${r}]: a row of ${n} pixels, and the first row has ${w}: the rows are as wide as each other`);
    if (typeof row === 'string') return [...row].map((c, x) => { const p = pixelOf(c, mc); if (p == null) fail(`${where}[${r}]: "${c}" at pixel ${x} is no ${mc ? 'multicolour pixel (. or 0, 1, 2, 3)' : 'hires pixel (. space or 0 for one not set, another character for one set)'}`); return p!; });
    return Array.from(row as ArrayLike<unknown>, (x, k) => {
      const p = typeof x === 'boolean' ? +x : x as number;
      if (typeof p !== 'number' || !Number.isInteger(p) || p < 0 || p > (mc ? 3 : 1)) fail(`${where}[${r}][${k}]: ${show(x)} is no ${mc ? 'multicolour pixel (0 to 3)' : 'hires pixel (0 or 1)'}`);
      return p;
    });
  });
  // the bytes: each 8 hires pixels (4 multicolour ones) of a row a byte, the leftmost in its top bits
  const per = mc ? 4 : 8, bits = mc ? 2 : 1, rowBytes = g.width / 8, out = new Array<number>(g.bytes).fill(0);
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < rowBytes; c++) {
    let b = 0;
    for (let k = 0; k < per; k++) b = (b << bits) | px[r][c * per + k];
    const at = t.of === 'bitmap' ? (r >> 3) * 320 + c * 8 + (r & 7) : r * rowBytes + c;
    out[at] = b;
  }
  return out;
}

/** Code as a script gives it (lines of source as a text or a list of texts, bytes as a list of numbers, or a list of
 *  both), made a BlockCode: a line a text, the bytes that follow each other one list. */
function codeValue(v: unknown, where: string): BlockCode {
  const out: BlockCode = [];
  let lines = 0, bytes = 0;
  const text = (t: string, at: string): void => {
    for (const raw of t.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')) {
      const l = raw.replace(/\s+$/, '');
      // eslint-disable-next-line no-control-regex
      const bad = /[\u0000-\u0008\u000b-\u001f\u007f\u0085\u2028\u2029]/.exec(l);
      if (bad) fail(`${at}: a line of the code has a character that is none of a source (code ${bad[0].charCodeAt(0)})`);
      if (l.length > BLOCK_CODE_LINE) fail(`${at}: a line of the code has ${l.length} characters: ${BLOCK_CODE_LINE} at most`);
      if (++lines > BLOCK_VALUES) fail(`${where}: more than ${BLOCK_VALUES} lines of code`);
      out.push(l);
    }
  };
  const byte = (x: unknown, at: string): void => {
    if (typeof x !== 'number' || !Number.isInteger(x) || x < 0 || x > 255) fail(`${at}: ${show(x)} is no byte of code (0 to 255)`);
    if (++bytes > BLOCK_BYTES) fail(`${where}: more than ${BLOCK_BYTES} bytes of code`);
    const last = out[out.length - 1];
    if (Array.isArray(last)) last.push(x as number); else out.push([x as number]);
  };
  const many = (a: unknown): a is ArrayLike<unknown> => Array.isArray(a) || (ArrayBuffer.isView(a) && !(a instanceof DataView));
  if (typeof v === 'string') text(v, where);
  else if (many(v)) Array.from(v).forEach((x, k) => {
    if (typeof x === 'string') text(x, `${where}[${k}]`);
    else if (many(x)) Array.from(x).forEach((y, j) => byte(y, `${where}[${k}][${j}]`));
    else byte(x, `${where}[${k}]`);
  });
  else fail(`${where}: ${show(v)} is no code: lines of source (a text, or a list of texts), bytes (a list of numbers), or a list of both`);
  if (!out.some(p => (typeof p === 'string' ? p.trim() !== '' : p.length > 0))) fail(`${where}: the code is empty`);
  return out;
}

/** The bytes of a value of a type (checked: blockValue), as the source has them: a word's low byte first, a text with
 *  its end, a record's fields one after the other. A series of words as lohi: the low bytes, then the high bytes. */
export function blockBytes(t: BlockType, v: unknown, counts: Readonly<Record<string, unknown>> = {}): Uint8Array {
  const out: number[] = [];
  const put = (t: BlockType, v: unknown): void => {
    switch (t.kind) {
      case 'num': {
        if (t.of === 'number') { fail('a number has no bytes'); return; }
        const n = t.of === 'bool' ? (v ? 1 : 0) : (v as number);
        out.push(n & 0xff); if (t.of === 'word' || t.of === 'sword') out.push((n >> 8) & 0xff);
        return;
      }
      case 'text': {
        const b = textOf(t, v as string, 'the text', counts);
        if (t.end === 'length') out.push(b.length);
        b.forEach((x, k) => out.push(t.end === 'bit7' && k === b.length - 1 ? x | 0x80 : x));
        if (t.end === 'zero') out.push(0);
        return;
      }
      case 'record': for (const f of t.fields) put(f.type, (v as Record<string, unknown>)[f.name]); return;
      case 'list': {
        const a = v as unknown[];
        if (t.lohi) { for (const x of a) out.push((x as number) & 0xff); for (const x of a) out.push(((x as number) >> 8) & 0xff); return; }
        for (const x of a) put(t.of, x);
        return;
      }
      case 'code': fail('code has no bytes until it is assembled'); return;
      case 'gfx': for (const b of v as number[]) out.push(b); return;
    }
  };
  put(t, v);
  if (out.length > BLOCK_BYTES) fail(`${out.length} bytes: ${BLOCK_BYTES} at most`);
  return Uint8Array.from(out);
}

/** A value of a type read from bytes: `byte(a)` gives the byte at an address (and throws a BlockError where there is
 *  none to read), `end` is the address after the last byte of the table (null: not known, so what is read has to say
 *  its own length). Gives the value and the address after it. */
export function blockRead(t: BlockType, byte: (a: number) => number, at: number, end: number | null, counts: Readonly<Record<string, unknown>> = {}): { value: unknown; next: number } {
  const need = (a: number, n: number, what: string) => { if (end != null && a + n > end) fail(`${what} at $${h4(a & 0xffff)} goes past the end of the table ($${h4((end - 1) & 0xffff)} is its last byte)`); };
  const read = (t: BlockType, a: number): { value: unknown; next: number } => {
    switch (t.kind) {
      case 'num': {
        if (t.of === 'number') return fail('a number is not read from bytes: byte, sbyte, word and sword are');
        const two = t.of === 'word' || t.of === 'sword';
        need(a, two ? 2 : 1, `a ${t.of}`);
        const raw = two ? byte(a) | (byte(a + 1) << 8) : byte(a);
        const value = t.of === 'bool' ? raw !== 0 : t.of === 'sbyte' ? (raw << 24) >> 24 : t.of === 'sword' ? (raw << 16) >> 16 : raw;
        return { value, next: a + (two ? 2 : 1) };
      }
      case 'text': {
        const char = textEncoding(t.enc).char;
        let n: number, from = a, hi = false;
        const len = countOf(t.length, counts, 'the text');
        if (len != null) n = len;
        else if (t.end === 'length') { need(a, 1, 'a text'); n = byte(a); from = a + 1; }
        else if (t.end === 'zero') { n = 0; while (byte(a + n) !== 0) { n++; if (end != null ? a + n >= end : n > BLOCK_VALUES) fail(`the text at $${h4(a)} has no 0 that ends it${end != null ? ' before the end of the table' : ''}`); } }
        else if (t.end === 'bit7') { n = 1; hi = true; while (byte(a + n - 1) < 0x80) { n++; if (end != null ? a + n > end : n > BLOCK_VALUES) fail(`the text at $${h4(a)} has no character with bit 7 set that ends it${end != null ? ' before the end of the table' : ''}`); } }
        else if (end != null) n = Math.max(0, end - a);
        else return fail('a text with no length and no end cannot be read from a table: its type says neither (textsc[16], textsc zero)');
        need(from, n, 'a text');
        let s = '';
        for (let k = 0; k < n; k++) {
          const b = byte(from + k) & (hi && k === n - 1 ? 0x7f : 0xff), c = char(b);
          if (c == null) fail(`the byte $${h2(b)} at $${h4((from + k) & 0xffff)} is no character of ${ENC_LABEL(t.enc)}: an input that is byte[] takes the bytes as they are`);
          s += c;
        }
        return { value: s, next: from + n + (t.end === 'zero' ? 1 : 0) };
      }
      case 'record': {
        const o: Record<string, unknown> = {};
        let p = a;
        for (const f of t.fields) { const r = read(f.type, p); o[f.name] = r.value; p = r.next; }
        return { value: o, next: p };
      }
      case 'list': {
        const n = countOf(t.count, counts, 'the series'), out: unknown[] = [];
        let p = a;
        if (t.lohi) return fail('a series that is lohi is two tables: it is read from each');
        if (n != null) { for (let k = 0; k < n; k++) { const r = read(t.of, p); out.push(r.value); p = r.next; } return { value: out, next: p }; }
        if (end == null) return fail('a series of any length cannot be read where the table\'s end is not known');
        const size = blockTypeSize(t.of, counts);
        if (size != null && (end - a) % size) fail(`the table has ${end - a} bytes from $${h4(a)}: not a whole number of ${size}-byte ${t.of.kind === 'record' ? 'records' : 'values'}`);
        while (p < end) { const r = read(t.of, p); if (r.next <= p) fail('a value of the series has no bytes'); out.push(r.value); p = r.next; if (out.length > BLOCK_VALUES) fail(`more than ${BLOCK_VALUES} values`); }
        return { value: out, next: p };
      }
      case 'code': return fail('code is not read from a table: it is what a script gives');
      case 'gfx': {
        const g = BLOCK_GFX[t.of];
        need(a, g.bytes, gfxName(t));
        return { value: Array.from({ length: g.bytes }, (_, k) => byte(a + k)), next: a + g.bytes };
      }
    }
  };
  return read(t, at);
}

/** a value in a few words, for what shows it: `256 values: 0, 3, 6, 9 …`, `"HELLO"`, `{ x: 1, y: 2 }` */
export function blockValueText(t: BlockType, v: unknown, max = 60): string {
  const one = (t: BlockType, v: unknown): string => {
    switch (t.kind) {
      case 'num': return t.of === 'bool' ? String(!!v) : t.fmt === 'dec' || t.of === 'number' || (v as number) < 0 ? String(v) : t.fmt === 'bin' ? `%${(v as number).toString(2)}` : `$${t.of === 'byte' || t.of === 'sbyte' ? h2(v as number) : h4(v as number)}`;
      case 'text': return JSON.stringify(v);
      case 'record': return `{ ${t.fields.map(f => `${f.name}: ${one(f.type, (v as Record<string, unknown>)[f.name])}`).join(', ')} }`;
      case 'list': return `[${(v as unknown[]).slice(0, 12).map(x => one(t.of, x)).join(', ')}${(v as unknown[]).length > 12 ? ', …' : ''}]`;
      case 'code': { const c = v as BlockCode, l = c.filter(p => typeof p === 'string').length, b = c.reduce((n, p) => n + (typeof p === 'string' ? 0 : p.length), 0); return [l ? `${l} line${l === 1 ? '' : 's'}` : '', b ? `${b} byte${b === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') + ' of code'; }
      case 'gfx': return `${gfxName(t)} (${BLOCK_GFX[t.of].bytes} bytes)`;
    }
  };
  let s: string;
  if (t.kind === 'list' && t.of.kind === 'gfx') { const a = v as unknown[], g = BLOCK_GFX[t.of.of]; s = `${a.length} ${t.of.mc === true ? 'multicolour ' : t.of.mc === false ? 'hires ' : ''}${a.length === 1 ? g.one : g.many} (${a.length * g.bytes} bytes)`; }
  else if (t.kind === 'list') { const a = v as unknown[], what = t.of.kind === 'record' ? 'record' : t.of.kind === 'text' ? 'text' : 'value'; s = `${a.length} ${what}${a.length === 1 ? '' : 's'}${a.length ? `: ${one(t, v).slice(1, -1)}` : ''}`; }
  else s = one(t, v);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/* ---- `block`, as a script has it ---- */

/** what a block of the source gives the script it runs: its inputs' values (checked), and its name */
export interface ScriptBlockData {
  inputs: Record<string, unknown>;
  /** the assembler of the source the block is in (a script that gives code writes its lines for it) */
  assembler?: 'kickass' | '64tass';
  /** the outputs the block writes (those it gives a label; missing: every one) */
  outputs?: readonly string[];
  /** how many bytes the block's lines can be where it is (scriptBlockRoom; null or missing: not known) */
  room?: number | null;
}
/** what a run gave a block: its outputs by name (checked against their types, plain values) */
export interface ScriptBlockResult { outputs: Record<string, unknown> }

/** A type without the values it names: what is compared when an input is to keep its value under another script (an
 *  older copy of a template says text where the template now says text of over|cut|after: the same input) */
export function blockTypeBase(t: BlockType): string {
  return blockTypeText((t.kind === 'num' || t.kind === 'text') && t.choices ? { ...t, choices: undefined } : t);
}

/** a value an input's field offers in place of typing: as it is written for the input (true, "over", 2) and as the
 *  list shows it (true, over, 2) */
export interface BlockChoice { value: string; label: string }

/** The values the field of an input of a type offers as a list: a bool's two, or the ones the type names (text of
 *  over|cut|after, byte of 1|2|4). null: any value, typed. */
export function blockChoices(t: BlockType): BlockChoice[] | null {
  if (t.kind === 'num' && t.of === 'bool') return [{ value: 'true', label: 'true' }, { value: 'false', label: 'false' }];
  if (t.kind === 'text' && t.choices) return t.choices.map(c => ({ value: JSON.stringify(c), label: c }));
  if (t.kind === 'num' && t.choices) return t.choices.map(c => ({ value: String(c), label: String(c) }));
  return null;
}

/** Which of an input's choices a value as it is written is: "over" or 'over' the word over, $02 or 1+1 the number 2,
 *  1 a bool's true. null: none of them (nothing, a name of the program, another value). */
export function blockChoiceOf(t: BlockType, written: string): BlockChoice | null {
  const choices = blockChoices(t), text = written.trim();
  if (!choices || !text) return null;
  try {
    const w = parseBlockWritten(text);
    if (t.kind === 'text') return 'text' in w ? choices.find(c => c.label === w.text) ?? null : null;
    if (!('raw' in w)) return null;
    const n = blockNumber(w.raw, null);
    if (t.kind === 'num' && t.of === 'bool') return n === 1 ? choices[0] : n === 0 ? choices[1] : null;
    return choices.find(c => +c.value === n) ?? null;
  } catch { return null; }
}

/** An input's value when a run is given none: what its declaration says (a number, a text, a series written out; a
 *  name of the program cannot be read here), else nothing of its type: 0, "", an empty series. */
export function blockDefault(p: BlockPort, counts: Readonly<Record<string, unknown>> = {}): unknown {
  const empty = (t: BlockType): unknown => (t.kind === 'code' ? [] : t.kind === 'gfx' ? new Array<number>(BLOCK_GFX[t.of].bytes).fill(0) : t.kind === 'num' ? (t.of === 'bool' ? false : 0) : t.kind === 'text' ? '' : t.kind === 'record' ? Object.fromEntries(t.fields.map(f => [f.name, empty(f.type)])) : Array.from({ length: typeof t.count === 'number' ? t.count : 0 }, () => empty(t.of)));
  if (p.default != null) { try { return blockValue(p.type, blockFromWritten(p.type, parseBlockWritten(p.default), null), p.name, counts); } catch { /* it names the program: nothing here */ } }
  return empty(p.type);
}

/**
 * `block` for a run: the inputs (`data`'s, else the declarations' own values), and output(name, value), which checks
 * the value against the output's type and throws what is wrong with it (the script's line says where). `given` is
 * told each output.
 */
export function blockApi(spec: ScriptBlockSpec, data: ScriptBlockData | null, given: (r: ScriptBlockResult) => void): Record<string, unknown> {
  const inputs: Record<string, unknown> = {};
  // (the numbers first: a series' count may be one of them)
  for (const p of [...spec.inputs].sort((a, b) => +(b.type.kind === 'num') - +(a.type.kind === 'num'))) inputs[p.name] = data && p.name in data.inputs ? data.inputs[p.name] : blockDefault(p, inputs);
  const ordered = Object.fromEntries(spec.inputs.map(p => [p.name, inputs[p.name]]));
  const outputs: Record<string, unknown> = {};
  const port = (p: BlockPort) => Object.freeze({ name: p.name, type: p.typeText, comment: p.comment, ...(p.default != null ? { default: p.default } : {}) });
  const api = {
    run: !!data,
    about: spec.about,
    assembler: data?.assembler ?? 'kickass',
    room: data?.room ?? null,
    inputs: Object.freeze(ordered),
    declared: Object.freeze({ inputs: Object.freeze(spec.inputs.map(port)), outputs: Object.freeze(spec.outputs.map(port)) }),
    input(name: unknown) {
      if (!spec.inputs.some(p => p.name === name)) throw new ReferenceError(`block.input: the script declares no input "${String(name)}"${spec.inputs.length ? ` (it has ${spec.inputs.map(p => p.name).join(', ')})` : ': a line // @in name: type declares one'}`);
      return ordered[String(name)];
    },
    writes(name: unknown) {
      if (!spec.outputs.some(p => p.name === name)) throw new ReferenceError(`block.writes: the script declares no output "${String(name)}"${spec.outputs.length ? ` (it has ${spec.outputs.map(x => x.name).join(', ')})` : ': a line // @out name: type declares one'}`);
      return !data?.outputs || data.outputs.includes(String(name));
    },
    output(name: unknown, value: unknown) {
      const p = spec.outputs.find(x => x.name === name);
      if (!p) throw new ReferenceError(`block.output: the script declares no output "${String(name)}"${spec.outputs.length ? ` (it has ${spec.outputs.map(x => x.name).join(', ')})` : ': a line // @out name: type declares one'}`);
      try { outputs[p.name] = blockValue(p.type, value, p.name, ordered); if (p.type.kind !== 'code' && (p.type.kind !== 'num' || p.type.of !== 'number')) blockBytes(p.type, outputs[p.name], ordered); }
      catch (e) { if (e instanceof BlockError) throw new TypeError(`block.output: ${e.message} (the output ${p.name} is ${p.typeText})`); throw e; }
      given({ outputs: { ...outputs } });
    },
    toString: () => `a script block: ${spec.inputs.length} input${spec.inputs.length === 1 ? '' : 's'}, ${spec.outputs.length} output${spec.outputs.length === 1 ? '' : 's'}`,
  };
  Object.defineProperty(api, 'outputs', { enumerable: true, get: () => Object.freeze({ ...outputs }) });
  return api;
}
