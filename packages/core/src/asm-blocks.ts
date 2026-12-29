/* =====================================================================
 * Blocks in an Assembler project's sources (spec 10.7). What the sources make counts as code, the BASIC line it starts
 * with as BASIC, except the bytes of a block marked in a comment: sprites, a charset, a bitmap, a screen, music, text,
 * data, words, a table or a fill, which Graphics, Memory, the inspector and the Explorer then show as what they are. A
 * block is the lines between `// @block <kind>` (`; @block` in 64tass) and `// @end`; after the kind the marker says
 * how it is drawn (multicolor, hires) or played (init=$1000 play=$1003).
 *
 * asmBlockText writes a new block (Insert block in the Assembler): its bytes as .byte lines formatted as the kind is
 * drawn (a sprite's 21 rows of 3 bytes in binary, a char a line, a screen row a line), or a file of the project the
 * source imports, put where the caret is (aligned as the VIC needs it) or at an address. Data is bytes, words (.word)
 * or a table of the words' low bytes and one of their high bytes, of bytes or of values as the source writes them
 * (numbers, labels); text is .text lines in its encoding, each text with its end (a 0, its length first, bit 7 of its
 * last character). A table is data marked as a table (the re-assembler's Table (curve/values)), its values a curve
 * too (a sine, a cosine, half sines, a triangle: asmCurve), written as values or as the formula the assembler works
 * out; a fill is one value repeated (.fill).
 * ===================================================================== */
import type { Addr, AnalysisResult, BlockKind, OverrideProps, ProjectInput, ScriptLang, TextEncoding, Vfs } from './types';
import { render } from './render/kick';
import { isTass } from './render/dialect';
import type { AsmLineSpan, AsmProblem } from './asm-project';
import { codeEnd, items } from './asm-write';
import type { LibraryKind } from './library';
import { gfxPicByRow, gfxPicOwn, gfxPicRuns, type GfxPic, type GfxPicParts } from './gfx-pic';
import { OPC } from './cpu/opcodes';
import { langIs } from './code-lang';
import { parsePsid, type PsidInfo } from './c64/psid';
import { pictureData, pictureFormatOf, readPicture } from './c64/pictures';
import { petsciiControl, textBytes, textEncoding } from './c64/text';
import { TRK_SIGNATURE } from './tracker/export-tables';
import { h2, h4 } from './util/hex';
import { MARK_AS, TYPE_BY_KEY, TYPE_INFO } from './model';

/** the kinds Insert block makes: the re-assembler's types of block but code (what is not in a block) */
export type AsmBlockKind = 'sprite' | 'charset' | 'bitmap' | 'screen' | 'music' | 'data' | 'table' | 'text' | 'fill';
export const ASM_BLOCK_KINDS: readonly AsmBlockKind[] = ['sprite', 'charset', 'bitmap', 'screen', 'music', 'data', 'table', 'text', 'fill'];

/** how a data block's values are written: bytes (.byte), words (.word, the low byte first), or two tables, one of the
 *  words' low bytes (`<name>_lo`) and one of their high bytes (`<name>_hi`) */
export type AsmDataAs = 'bytes' | 'words' | 'lohi';
export const ASM_DATA_AS: readonly AsmDataAs[] = ['bytes', 'words', 'lohi'];
/** how each text of a text block ends: nothing said, a 0 after it, its length in a byte before it, or bit 7 set in its
 *  last character */
export type AsmTextEnd = 'none' | 'zero' | 'length' | 'bit7';
export const ASM_TEXT_ENDS: readonly AsmTextEnd[] = ['none', 'zero', 'length', 'bit7'];

export interface AsmBlockInfo {
  label: string;
  /** what a new one is aligned to where the caret is (the VIC sees sprites at 64, a charset at 2 KB, a bitmap at 8 KB) */
  align: number;
  /** the bytes of one (a sprite, a char, a bitmap, a screen); 1: any number */
  unit: number;
  /** the folder of the project a file of it goes in, and the file's extension */
  folder: string;
  ext: string;
  /** the library's kind of it (null: the library has none) */
  library: LibraryKind | null;
  /** it can be multicolour */
  mc: boolean;
}
export const ASM_BLOCK_INFO: Record<AsmBlockKind, AsmBlockInfo> = {
  sprite: { label: 'Sprites', align: 64, unit: 64, folder: 'sprites', ext: 'spr', library: 'sprites', mc: true },
  charset: { label: 'Charset', align: 0x800, unit: 8, folder: 'charsets', ext: 'bin', library: 'chars', mc: true },
  bitmap: { label: 'Bitmap', align: 0x2000, unit: 8000, folder: 'bitmaps', ext: 'bin', library: 'bitmaps', mc: true },
  screen: { label: 'Screen', align: 0x400, unit: 1000, folder: 'screens', ext: 'bin', library: null, mc: false },
  music: { label: 'Music', align: 1, unit: 1, folder: 'music', ext: 'sid', library: 'sid', mc: false },
  data: { label: 'Data', align: 1, unit: 1, folder: 'data', ext: 'bin', library: null, mc: false },
  // (the library's colour tables too: Insert block lists both)
  table: { label: 'Table', align: 1, unit: 1, folder: 'data', ext: 'bin', library: 'tables', mc: false },
  text: { label: 'Text', align: 1, unit: 1, folder: 'data', ext: 'bin', library: null, mc: false },
  fill: { label: 'Fill', align: 1, unit: 1, folder: 'data', ext: 'bin', library: null, mc: false },
};

/* ---- a table of a curve ---- */

/** the curves a table can be: a sine (from the middle up), a cosine (from the top), half sines (a ball's bounce: from
 *  the lowest up and down again, a wave each) and a triangle (from the lowest straight up and down) */
export type AsmCurveShape = 'sine' | 'cosine' | 'bounce' | 'triangle';
export const ASM_CURVE_SHAPES: readonly AsmCurveShape[] = ['sine', 'cosine', 'bounce', 'triangle'];
/** a curve's values: `count` of them from `low` to `high`, `waves` times over (a fraction too: 0.25 is a quarter) */
export interface AsmCurve { shape: AsmCurveShape; count: number; low: number; high: number; waves: number }

/** a number as both assemblers read it (a float as it is: 127.5) */
const lit = (v: number) => String(v);

/**
 * A curve's formula for an assembler, with `i` the value's number (Kick Assembler's .fill has it) or `range(n)` (64tass
 * works a list out at once), and its value for one `i`. The two are the same sums in the same order, so the value is
 * the one the assemblers work out (the integration test builds them with the real ones). Each value is rounded
 * (floor(x + 0.5): both assemblers and JavaScript round so); a negative one (`low` under 0) is its two's complement,
 * `mask` ($ff, $ffff) kept of it.
 */
function curveFormula(c: AsmCurve, tass: boolean, mask: number): { text: (i: string) => string; value: (i: number) => number } {
  const { count: n, low, high, waves: w } = c, pi = tass ? 'pi' : 'PI';
  // (64tass divides whole numbers as whole numbers: the count as a float keeps the fraction)
  const over = (i: string) => `${w === 1 ? '' : `${lit(w)} * `}${i} / ${lit(n)}${tass ? '.0' : ''}`;
  const at = (i: number) => (w === 1 ? i : w * i) / n;
  const plus = (base: number, rest: string) => (base === 0 ? rest : `${lit(base)} + ${rest}`);
  let text: (i: string) => string, raw: (i: number) => number;
  switch (c.shape) {
    case 'sine': case 'cosine': {
      const mid = (low + high) / 2, amp = (high - low) / 2, f = c.shape === 'sine' ? Math.sin : Math.cos, fn = c.shape === 'sine' ? 'sin' : 'cos';
      text = i => plus(mid, `${lit(amp)} * ${fn}(2 * ${pi} * ${over(i)})`);
      raw = i => mid + amp * f(2 * Math.PI * at(i));
      break;
    }
    case 'bounce': {
      const span = high - low;
      text = i => plus(low, `${lit(span)} * abs(sin(${pi} * ${over(i)}))`);
      raw = i => low + span * Math.abs(Math.sin(Math.PI * at(i)));
      break;
    }
    case 'triangle': {
      const span = high - low;
      text = i => plus(low, `${lit(span)} * (1 - abs(2 * (${over(i)} - floor(${over(i)})) - 1))`);
      raw = i => low + span * (1 - Math.abs(2 * (at(i) - Math.floor(at(i))) - 1));
      break;
    }
  }
  const signed = low < 0;
  return {
    text: i => `floor(${text(i)} + 0.5)${signed ? ` & $${mask.toString(16)}` : ''}`,
    value: i => { const v = Math.floor(raw(i) + 0.5); return signed ? v & mask : v; },
  };
}

const SHAPE_WORD: Record<AsmCurveShape, string> = { sine: 'sine', cosine: 'cosine', bounce: 'half sines (a bounce)', triangle: 'triangle' };

/** What a curve's table is, in words ("sine from 0 to 255, 1 wave in 256 values") */
export function asmCurveText(c: AsmCurve): string {
  return `${SHAPE_WORD[c.shape]} from ${c.low} to ${c.high}, ${lit(c.waves)} wave${c.waves === 1 ? '' : 's'} in ${c.count} value${c.count === 1 ? '' : 's'}${c.low < 0 ? ', signed' : ''}`;
}

/**
 * A curve's values for a table of bytes, words or low/high bytes (as Insert block's Table writes them: hex numbers, a
 * negative value as its two's complement), the comment that says what they are with the formula that gives them, and
 * the table's bytes; or why the curve cannot be one: a value a byte (a word) does not hold, lowest not under highest,
 * no waves.
 */
export function asmCurve(c: AsmCurve, as: AsmDataAs, lang: ScriptLang): { values: string[]; note: string; bytes: Uint8Array } | { problem: string } {
  const word = as !== 'bytes', what = word ? 'a word' : 'a byte', top = word ? 0xffff : 0xff;
  if (!Number.isInteger(c.count) || c.count < 1 || c.count > (word ? 0x8000 : 0x10000)) return { problem: `a table has 1 to ${word ? 32768 : 65536} values` };
  if (!Number.isInteger(c.low) || !Number.isInteger(c.high)) return { problem: 'the lowest and the highest value are whole numbers' };
  if (c.low >= c.high) return { problem: 'the lowest value is under the highest' };
  if (c.low < 0 ? c.low < -(top + 1) / 2 || c.high > top >> 1 : c.high > top) {
    return { problem: `${what} holds ${-(top + 1) / 2} to ${top >> 1} (signed) or 0 to ${top}: ${c.low < 0 ? `${c.low} to ${c.high}` : c.high} does not fit` };
  }
  if (!(c.waves > 0) || c.waves > c.count || !Number.isFinite(c.waves) || String(c.waves).includes('e')) return { problem: `the waves: more than 0, ${c.count} at most` };
  const f = curveFormula(c, langIs(lang) === '64tass', top);
  const nums = Array.from({ length: c.count }, (_, i) => f.value(i));
  return {
    values: nums.map(v => `$${word ? h4(v) : h2(v)}`),
    note: `${asmCurveText(c)}: ${f.text('i')}, i = 0-${c.count - 1}`,
    // (low/high tables: all the low bytes, then all the high ones)
    bytes: as === 'bytes' ? Uint8Array.from(nums) : as === 'words' ? Uint8Array.from(nums.flatMap(v => [v & 0xff, v >> 8])) : Uint8Array.from([...nums.map(v => v & 0xff), ...nums.map(v => v >> 8)]),
  };
}

/** A curve's lines as a formula the assembler works out: a `.fill` (`.fillword`) with it in Kick Assembler, a
 *  `.byte` (`.word`) of it over `range(count)` in 64tass; low/high tables a line each, of the low and of the high
 *  bytes. `label` puts a table's label (low/high: `<name>_lo`, `<name>_hi`), `note` the comment under the first. */
function curveLines(c: AsmCurve, as: AsmDataAs, tass: boolean, out: string[], label: (n: string) => void, name: string, note: () => void): void {
  const f = curveFormula(c, tass, as === 'bytes' ? 0xff : 0xffff), n = c.count;
  const line = (pre: string, words = false) => out.push(tass ? `${IN}${words ? '.word' : '.byte'} ${pre}${f.text(`range(${n})`)}` : `${IN}${words ? '.fillword' : '.fill'} ${n}, ${pre}${f.text('i')}`);
  if (as === 'lohi') { label(`${name}_lo`); note(); line('<'); label(`${name}_hi`); line('>'); }
  else { label(name); note(); line('', as === 'words'); }
}

/* ---- the marks ---- */

/** a block marked in a source: the line of its `@block` and of its `@end` (a block without one: the line after the
 *  file's last), what it is and how it is drawn or played */
export interface AsmBlockMark { file: string; line: number; end: number; kind: BlockKind; props: OverrideProps }

const BEGIN = /^\s*(?:\/\/|;)\s*@block\b\s*([A-Za-z-]*)(.*)$/;
/** a mark's word that says its bytes are colours (`colours`, `colors`), with how many a row (`colours=14`) */
const COLOURS_WORD = /^colou?rs?(?:=(\d+))?$/;
/** the most colours a row of a block of colours has */
export const ASM_COLOURS_ROW_MAX = 4096;
const END = /^\s*(?:\/\/|;)\s*@end\b/;
/** the words a marker takes for each kind */
const MARK_KINDS: Record<string, BlockKind> = {
  sprite: 'sprite', sprites: 'sprite', charset: 'charset', chars: 'charset', char: 'charset', font: 'charset',
  bitmap: 'bitmap', screen: 'screen', music: 'music', sid: 'music', data: 'data', bytes: 'data', text: 'text',
  words: 'words', table: 'table', fill: 'fill',
};
export const ASM_MARK_WORDS = Object.keys(MARK_KINDS);
const ENCS: Record<string, TextEncoding> = { petscii: 'petscii', screen: 'screen', 'petscii-mixed': 'petscii-mixed', 'screen-mixed': 'screen-mixed', screencodes: 'screen' };

const num = (s: string): number | null => {
  const m = s.match(/^(?:\$|0x)([0-9a-f]{1,4})$/i) ?? null;
  const v = m ? parseInt(m[1], 16) : /^\d{1,5}$/.test(s) ? Number(s) : NaN;
  return Number.isInteger(v) && v >= 0 && v <= 0xffff ? v : null;
};

/** The blocks marked in the sources, and what in the marks is not understood (said on its line; the rest is still read). */
export function asmBlockMarks(files: readonly { path: string; text: string }[]): { marks: AsmBlockMark[]; warnings: AsmProblem[] } {
  const marks: AsmBlockMark[] = [], warnings: AsmProblem[] = [];
  for (const f of files) {
    const lines = f.text.split(/\r?\n/);
    let open: AsmBlockMark | null = null;
    const close = (end: number) => { if (open) { open.end = end; marks.push(open); open = null; } };
    lines.forEach((t, i) => {
      const n = i + 1;
      if (END.test(t)) { if (open) close(n); else warnings.push({ file: f.path, line: n, msg: '@end without a @block before it' }); return; }
      const m = t.match(BEGIN);
      if (!m) return;
      if (open) { warnings.push({ file: f.path, line: n, msg: `a @block before the @end of the one on line ${(open as AsmBlockMark).line}: that one ends here` }); close(n); }
      const word = m[1].toLowerCase(), kind = MARK_KINDS[word];
      if (!kind) warnings.push({ file: f.path, line: n, msg: `@block ${m[1] || '(no kind)'}: not a kind of block (${ASM_MARK_CHOICES.filter(k => k !== 'code').join(', ')}); its bytes are data` });
      const props: OverrideProps = {};
      for (const a of m[2].trim().split(/[\s,]+/).filter(Boolean)) {
        const w = a.toLowerCase(), kv = w.match(/^(init|play)=(.+)$/), col = COLOURS_WORD.exec(w);
        if (col) {
          // (colours: a row a line; colours=14: rows of 14)
          const row = col[1] != null ? Number(col[1]) : null;
          if (row != null && (row < 1 || row > ASM_COLOURS_ROW_MAX)) { warnings.push({ file: f.path, line: n, msg: `@block: ${a}: 1 to ${ASM_COLOURS_ROW_MAX} colours a row` }); props.colours = {}; }
          else props.colours = row != null ? { row } : {};
        }
        else if (/^(multicolou?r|mc)$/.test(w)) props.mc = true;
        else if (w === 'hires') props.mc = false;
        else if (kv) { const v = num(kv[2]); if (v != null) props[kv[1] as 'init' | 'play'] = v; else warnings.push({ file: f.path, line: n, msg: `@block: ${a} is not an address` }); }
        else if (ENCS[w]) props.enc = ENCS[w];
        else if (w.startsWith('//') || w.startsWith(';')) break;
        else { warnings.push({ file: f.path, line: n, msg: `@block: "${a}" is not understood (multicolor, hires, init=$xxxx, play=$xxxx, petscii, screen, colours, colours=14)` }); break; }
      }
      open = { file: f.path, line: n, end: lines.length + 1, kind: kind ?? 'data', props };
    });
    close(lines.length + 1);
  }
  return { marks, warnings };
}

/** the block a line of a file is in (between its marks), or null */
export function asmMarkAt(marks: readonly AsmBlockMark[], file: string, line: number): AsmBlockMark | null {
  return marks.find(m => m.file === file && line > m.line && line < m.end) ?? null;
}

/* ---- a block's type changed (the Inspector's Type in the Assembler) ---- */

/** the types a block of the sources can be given: code (no mark) and the kinds a mark says */
export const ASM_MARK_CHOICES: readonly BlockKind[] = ['code', 'sprite', 'charset', 'bitmap', 'screen', 'music', 'data', 'text', 'words', 'table', 'fill'];

/** a choice of the Inspector's Type in the Assembler: the re-assembler's Mark as, by its names (text in each of its
 *  encodings), and code, which has no mark */
export interface AsmTypeChoice { id: string; label: string; kind: BlockKind; enc?: TextEncoding }
// (not the Colour table: an Assembler mark of data or a table is made one of colours by the Inspector's Colours)
export const ASM_TYPE_CHOICES: readonly AsmTypeChoice[] = MARK_AS.filter(m => m.id !== 'colours').map(m => ({
  id: m.id, label: m.id === 'code' ? 'Code (no mark)' : m.label, kind: TYPE_INFO[m.type].key, ...(m.props?.enc ? { enc: m.props.enc } : {}),
}));
/** The Type choice a block's mark is (`kind` and its encoding; null: code) */
export function asmTypeChoiceOf(kind: BlockKind | null, enc?: TextEncoding | null): AsmTypeChoice {
  const k = kind ?? 'code';
  return ASM_TYPE_CHOICES.find(c => c.kind === k && (k !== 'text' || c.enc === (enc ?? 'petscii')))
    ?? { id: k, label: k === 'lohi' ? 'Lo/Hi table' : TYPE_INFO[TYPE_BY_KEY[k]]?.label ?? k, kind: k };
}

/** The lines a type applies to: a mark's (its `@block` line, its `@end` line when it has one, the lines between: `kind`
 *  is the mark's, `enc` a text mark's encoding when it says one), or lines with no mark that one goes around (`kind`
 *  null); `colours`: a mark's word `colours` (`colours=14`: rows of 14), its bytes the C64's colours (the Inspector plays
 *  them) */
export interface AsmTypeTarget { file: string; from: number; to: number; kind: BlockKind | null; markLine: number | null; endLine: number | null; enc?: TextEncoding; colours?: { row?: number } }

const DATA_LINE = /^\s*(?:[A-Za-z_@!][\w.]*:?\s+)?(?:\.(?:byte|by|text|fill|fillword|word|wo|dword|lohifill|import\s+binary|binary|char|ptext|null|shift|shiftl|rta|addr|long|sint|dint|lint|db|dw)|!(?:byte|by|8|08|word|wo|16|fill|fi|text|tx|pet|scr|binary|bin)|dc\.[bw])\b/i;
/** a label alone on its line (Kick Assembler's with a colon, 64tass's at the start), not an instruction */
const isLabelLine = (t: string) => { const m = /^\s*([A-Za-z_@!][\w.]*):?\s*(?:(?:\/\/|;).*)?$/.exec(t); return !!m && !MNEMONICS.has(m[1].toUpperCase()); };

/**
 * The lines the Inspector's Type applies to where the caret is in a source: the block's mark the caret's line is in
 * (or on); else the lines selected (none of a mark in them); else the data around the caret's line (its .byte, .text,
 * .fill, .import binary … lines and labels, as far as they go), or the line alone. Null: the lines selected have a
 * mark's line in them.
 */
export function asmTypeTarget(text: string, file: string, line: number, selection: { from: number; to: number } | null, marks: readonly AsmBlockMark[]): AsmTypeTarget | null {
  const lines = text.split(/\r?\n/), n = lines.length;
  const mine = marks.filter(m => m.file === file);
  const m = mine.find(k => line >= k.line && line <= k.end);
  if (m) {
    const endLine = m.end <= n && END.test(lines[m.end - 1]) ? m.end : null;
    return { file, from: m.line + 1, to: Math.min(m.end - 1, n), kind: m.kind, markLine: m.line, endLine, ...(m.props.enc ? { enc: m.props.enc } : {}), ...(m.props.colours ? { colours: { ...m.props.colours } } : {}) };
  }
  if (selection && selection.to > selection.from) {
    if (mine.some(k => (k.line >= selection.from && k.line <= selection.to) || (k.end >= selection.from && k.end <= selection.to))) return null;
    return { file, from: selection.from, to: selection.to, kind: null, markLine: null, endLine: null };
  }
  const ok = (l: number) => l >= 1 && l <= n && (DATA_LINE.test(lines[l - 1]) || isLabelLine(lines[l - 1]));
  if (!ok(line)) return { file, from: line, to: line, kind: null, markLine: null, endLine: null };
  let from = line, to = line;
  while (ok(from - 1)) from--;
  while (ok(to + 1)) to++;
  // (a label after the data is the next thing's)
  while (to > line && !DATA_LINE.test(lines[to - 1])) to--;
  return { file, from, to, kind: null, markLine: null, endLine: null };
}

/** a change of a line: a new line put before line `at` (one past the last: at the end), line `line` written again, or
 *  taken away */
export type AsmLineEdit = { at: number; text: string } | { line: number; text: string } | { line: number; remove: true };

/** what of a mark's words a kind keeps: multicolour or hires for graphics, init and play for music, the encoding for
 *  text, colours for data and tables */
const KEEPS: Partial<Record<BlockKind, RegExp>> = { sprite: /^(multicolou?r|mc|hires)$/i, charset: /^(multicolou?r|mc|hires)$/i, bitmap: /^(multicolou?r|mc|hires)$/i, music: /^(init|play)=/i, text: /^(petscii|screen|petscii-mixed|screen-mixed|screencodes)$/i, data: /^colou?rs?(=\d+)?$/i, table: /^colou?rs?(=\d+)?$/i };

/** The edit that makes a data or table mark's block one of colours (`on`: the word `colours` after its kind, the
 *  Inspector's Colours, spec 10.7) or not (its word `colours`, `colours=14`, taken away). None: no mark of data or a
 *  table, or it says so already. */
export function asmColoursEdits(text: string, t: AsmTypeTarget, on: boolean): AsmLineEdit[] {
  if (t.markLine == null || (t.kind !== 'data' && t.kind !== 'table') || !!t.colours === on) return [];
  const line = text.split('\n')[t.markLine - 1]?.replace(/\r$/, '') ?? '';
  const m = /^(\s*(?:\/\/|;)\s*@block\b\s*)([A-Za-z-]+)(.*)$/.exec(line);
  if (!m) return [];
  const rest = on ? ` colours${m[3]}` : m[3].replace(/([ \t,]+)colou?rs?(?:=\d+)?(?=[\s,]|$)/i, '');
  return rest === m[3] ? [] : [{ line: t.markLine, text: `${m[1]}${m[2]}${rest}` }];
}

/** The edits that give the target's lines the type `kind` (text: in the encoding `enc`, which the mark then says): the
 *  mark's word changed (the words of it the kind keeps), the mark taken away (code), or a mark put around the lines.
 *  None: they have it already. */
export function asmTypeEdits(text: string, t: AsmTypeTarget, kind: BlockKind, lang: ScriptLang, enc?: TextEncoding | null): AsmLineEdit[] {
  const lines = text.split(/\r?\n/), cm = langIs(lang) === '64tass' ? ';' : '//';
  const encWord = kind === 'text' && enc ? enc : null;
  if (t.markLine != null) {
    if (kind === t.kind && (!encWord || encWord === (t.enc ?? 'petscii'))) return [];
    if (kind === 'code') return [{ line: t.markLine, remove: true }, ...(t.endLine != null ? [{ line: t.endLine, remove: true as const }] : [])];
    const mm = /^(\s*(?:\/\/|;)\s*@block\b\s*)([A-Za-z-]*)(.*)$/.exec(lines[t.markLine - 1] ?? '');
    if (!mm) return [];
    const rest = mm[3].trim(), cut = rest.search(/(^|\s)(\/\/|;)/), words = (cut >= 0 ? rest.slice(0, cut) : rest).split(/[\s,]+/).filter(Boolean);
    // (text in another encoding: its word in place of the one the mark had)
    const kept = words.filter(w => KEEPS[kind]?.test(w)), keep = encWord ? [encWord, ...kept.filter(w => !KEEPS.text!.test(w))] : kept;
    const note = cut >= 0 ? rest.slice(cut).trim() : '';
    return [{ line: t.markLine, text: `${mm[1]}${kind}${keep.length ? ` ${keep.join(' ')}` : ''}${note ? ` ${note}` : ''}` }];
  }
  if (kind === 'code') return [];
  return [{ at: t.from, text: `${cm} @block ${kind}${encWord ? ` ${encWord}` : ''}` }, { at: Math.min(t.to, lines.length) + 1, text: `${cm} @end` }];
}

/** The edit that says in a block's mark (`line`, its `@block` line, line `at`) how the block is drawn: multicolour
 *  (`multicolor`), hires (`hires`) or as the VIC registers say (`mc` null: neither word); its other words and a comment
 *  after them stay. Null: the line is no mark, or says so already. */
export function asmMarkMcEdit(line: string, at: number, mc: boolean | null): AsmLineEdit | null {
  const mm = /^(\s*(?:\/\/|;)\s*@block\b\s*)([A-Za-z-]*)(.*)$/.exec(line);
  if (!mm) return null;
  const rest = mm[3].trim(), cut = rest.search(/(^|\s)(\/\/|;)/);
  const words = (cut >= 0 ? rest.slice(0, cut) : rest).split(/[\s,]+/).filter(w => w && !/^(multicolou?r|mc|hires)$/i.test(w));
  const all = [...(mc == null ? [] : [mc ? 'multicolor' : 'hires']), ...words], note = cut >= 0 ? rest.slice(cut).trim() : '';
  const text = `${mm[1].trimEnd()} ${mm[2]}${all.length ? ` ${all.join(' ')}` : ''}${note ? ` ${note}` : ''}`;
  return text === line ? null : { line: at, text };
}

/** A text with the edits made (each by the line it was on before any of them). */
export function asmApplyLineEdits(text: string, edits: readonly AsmLineEdit[]): string {
  const nl = /\r\n/.test(text) ? '\r\n' : '\n', lines = text.split(/\r?\n/), out: string[] = [];
  const before = new Map<number, string[]>();
  for (const e of edits) if ('at' in e) before.set(e.at, [...(before.get(e.at) ?? []), ...e.text.split(/\r?\n/)]);
  lines.forEach((l, i) => {
    const n = i + 1, e = edits.find(x => 'line' in x && x.line === n);
    out.push(...(before.get(n) ?? []));
    if (!e) out.push(l); else if ('text' in e) out.push(e.text);
  });
  // (at the end: before an empty last line, the newline the text ends with)
  const end = before.get(lines.length + 1) ?? [];
  if (end.length) { if (out.length && out[out.length - 1] === '' && lines[lines.length - 1] === '') out.splice(out.length - 1, 0, ...end); else out.push(...end); }
  return out.join(nl);
}

/* ---- a sprite or charset block's count changed (the Inspector's Sprites and Chars in the Assembler) ---- */

/** the blocks whose count the Inspector changes: a sprite is 64 bytes, a char 8; at most a VIC bank's 256 sprites, a
 *  charset's 256 chars */
const COUNTED: Partial<Record<BlockKind, { unit: number; one: string; max: number }>> = {
  sprite: { unit: 64, one: 'sprite', max: 256 }, charset: { unit: 8, one: 'char', max: 256 },
};

/** How many sprites or chars a block marked in a source has, as the check of the source says its bytes are (`spans`,
 *  asmLineSpans' of its file): the block's mark (`markLine`) and the lines between its marks (`from`-`to`), the bytes
 *  they write (`start`-`end`), how many sprites or chars those are (a part of one more counted: `extra` bytes of it),
 *  and the most it can have (`max`: 256, or as many as it has). `problem`: its lines do not write its bytes one after
 *  another, so the count is not changed here. */
export interface AsmBlockCount {
  file: string; markLine: number; from: number; to: number; kind: 'sprite' | 'charset';
  unit: number; count: number; extra: number; start: Addr; end: Addr; max: number; problem?: string;
}

/** The count of the block a target is (asmTypeTarget's: a mark's lines); null: not a sprite or charset block, or its
 *  lines write no bytes. */
export function asmBlockCount(t: AsmTypeTarget, spans: ReadonlyMap<number, AsmLineSpan> | undefined): AsmBlockCount | null {
  const u = t.kind ? COUNTED[t.kind] : undefined;
  if (!u || t.markLine == null || !spans) return null;
  const seen: AsmLineSpan[] = [];
  for (let l = t.from; l <= t.to; l++) { const s = spans.get(l); if (s) seen.push(s); }
  if (!seen.length) return null;
  seen.sort((a, b) => a.start - b.start);
  const start = seen[0].start, end = Math.max(...seen.map(s => s.end)), size = end - start, count = Math.ceil(size / u.unit);
  // (one run: each line's bytes right after the line's before, none written twice, as a loop or a macro would)
  const run = seen.every((s, i) => i === 0 || s.start === seen[i - 1].end);
  return {
    file: t.file, markLine: t.markLine, from: t.from, to: t.to, kind: t.kind as 'sprite' | 'charset', unit: u.unit, count, extra: size % u.unit, start, end, max: Math.max(u.max, count),
    ...(run ? {} : { problem: `Its lines do not write its bytes one after another (a * =, a loop or a macro among them): change its ${u.one}s in the source` }),
  };
}

/** a label a line starts with (Kick Assembler's with a colon, 64tass's at the line's start), not an instruction */
function lineLabel(t: string, tass: boolean): string | null {
  const m = /^\s*([A-Za-z_@!][\w.]*):/.exec(t) ?? (tass ? /^([A-Za-z_][\w.]*)(?=\s|$)/.exec(t) : null);
  return m && !MNEMONICS.has(m[1].toUpperCase()) ? m[1] : null;
}
/** a comment Insert block writes over a sprite: "sprite 2 of 3: 24×21" (one alone: "sprite 0: 24×21") */
const SPRITE_HEAD = /^(\s*(?:\/\/|;)\s*sprite \d+)(?: of \d+)?(: 24×21.*)$/;
/** one the listing's source writes (Continue in the Assembler): "sprite $2040 · pointer $81 (sprite 0) · 24×21" */
const SPRITE_ADDR_HEAD = /^\s*(?:\/\/|;)\s*sprite \$[0-9a-f]{4}\b/i;

/** A line that writes `len` bytes made to write the first `keep` of them: a .byte's values, a .fill's count, the
 *  length a file is read with (its comment's count of sprites or chars with it); else what stops it. */
function shortened(line: string, keep: number, len: number, tass: boolean, u: { unit: number; one: string }): { text: string } | { problem: string } {
  const end = codeEnd(line, tass), head = line.slice(0, end);
  const m = /(^|[\s:])(\.(?:byte|by|fill|import\s+binary|binary)|!(?:byte|by|8|08|fill|fi|binary|bin))(?=\s)/i.exec(head);
  if (!m) return { problem: 'writes bytes of the last one and of one before it, and is no .byte, .fill or .import binary line' };
  const dir = m[2].toLowerCase().replace(/^!/, '.').replace(/\s+/g, ' '), args = items(line, m.index + m[0].length, end);
  if (dir === '.byte' || dir === '.by' || dir === '.8' || dir === '.08') {
    if (args.length !== len) return { problem: 'writes its bytes more than once (a loop or a macro), or a value of more than one byte' };
    return { text: line.slice(0, args[keep - 1].end) + line.slice(args[len - 1].end) };
  }
  /** (a count the line says that is not the bytes it writes: it is written more than once) */
  const twice = (s: string | undefined) => { const v = s == null ? null : asmNumber(s); return v != null && v !== len; };
  const more = { problem: 'writes its bytes more than once (a loop or a macro)' };
  if (dir === '.fill' || dir === '.fi') return !args[0]?.text ? { problem: 'has a .fill with no count' } : twice(args[0].text) ? more : { text: line.slice(0, args[0].start) + keep + line.slice(args[0].end) };
  // a file read: its length (an offset 0 put before it when the line has none)
  if (!/^"[^"]*"$/.test(args[0]?.text ?? '')) return { problem: 'reads a file whose name is an expression' };
  const at = args[2] ?? null, after = args[1] ?? args[0];
  if (twice(at?.text)) return more;
  let text = at ? line.slice(0, at.start) + keep + line.slice(at.end) : `${line.slice(0, after.end)}${args[1] ? '' : ', 0'}, ${keep}${line.slice(after.end)}`;
  // (its comment, "3 sprites, 64 bytes each": the count it reads now)
  const cm = codeEnd(text, tass);
  if (keep % u.unit === 0) text = text.slice(0, cm) + text.slice(cm).replace(new RegExp(`\\b\\d+ ${u.one}s?\\b`), `${keep / u.unit} ${u.one}${keep / u.unit === 1 ? '' : 's'}`);
  return { text };
}

/**
 * The edits that give a sprite or charset block (asmBlockCount's `c`, of the source `text` the check was of) `want`
 * sprites or chars. More: empty ones (zeros) after the line that writes its last byte, written as Insert block writes
 * them (a sprite's comment, its 21 rows of 3 bytes in binary and its 64th byte; a char a line in hex with its number;
 * a part of one first, to a whole one). Fewer: the lines of the last ones taken away, with the comments and labels
 * among them, and a line that writes bytes of both those kept and those not shortened (a .byte's values, a .fill's
 * count, the length an .import binary reads). Insert block's "sprite 1 of 3" comments say the new count. `gone`: the
 * labels taken away. `problem`: why it is not done (a line among those of the last ones is no data, a line that cannot
 * be shortened).
 */
export function asmBlockCountEdits(text: string, c: AsmBlockCount, spans: ReadonlyMap<number, AsmLineSpan>, want: number, lang: ScriptLang): { edits: AsmLineEdit[]; gone: string[] } | { problem: string } {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//', u = COUNTED[c.kind]!;
  const lines = text.split(/\r?\n/), size = c.end - c.start, bytes = want * c.unit;
  if (c.problem) return { problem: c.problem };
  if (!Number.isInteger(want) || want < 1 || want > c.max) return { problem: `A ${c.kind === 'sprite' ? 'sprite block' : 'charset'} has 1 to ${c.max} ${u.one}s` };
  if (bytes === size) return { edits: [], gone: [] };
  const writers: { line: number; s: AsmLineSpan }[] = [];
  for (let l = c.from; l <= c.to; l++) { const s = spans.get(l); if (s) writers.push({ line: l, s }); }
  if (!writers.length) return { problem: 'The block\'s lines write no bytes' };
  const last = writers.reduce((a, w) => (w.s.end > a.s.end ? w : a)).line;
  const edits: AsmLineEdit[] = [], gone: string[] = [], changed = new Set<number>();
  /** Insert block's sprite comments on the lines kept, with the new count */
  const heads = (upTo: number) => {
    if (c.kind !== 'sprite') return;
    for (let l = c.from; l <= upTo; l++) {
      const h = changed.has(l) ? null : SPRITE_HEAD.exec(lines[l - 1] ?? '');
      if (!h) continue;
      const t = `${h[1]}${want > 1 ? ` of ${want}` : ''}${h[2]}`;
      if (t !== lines[l - 1]) edits.push({ line: l, text: t });
    }
  };

  if (bytes > size) {
    // empty ones after the last byte, indented as the line of it is (one with a label first: as Insert block does)
    const ind = /^\s+/.exec(lines[last - 1] ?? '')?.[0] ?? IN, out: string[] = [];
    const cmt = (line: string, t: string) => `${line.padEnd(Math.max(tass ? 40 : 48, line.length + 2))}${cm} ${t}`;
    const addrs = lines.slice(c.from - 1, c.to).some(l => SPRITE_ADDR_HEAD.test(l));
    const mc = /^\s*(?:\/\/|;)\s*@block\s+\S+[^/;]*\b(multicolou?r|mc)\b/i.test(lines[c.markLine - 1] ?? '');
    for (let p = size; p < bytes;) {
      if (c.kind === 'sprite') {
        const k = p % 64;
        if (k === 0) out.push(`${ind}${cm} ${addrs ? `sprite $${h4(c.start + p)} · 24×21` : `sprite ${p / 64}${want > 1 ? ` of ${want}` : ''}: 24×21${mc ? ', multicolour' : ''}`}`);
        if (k === 63) { out.push(cmt(`${ind}.byte $00`, 'the 64th byte: not drawn')); p++; continue; }
        const n = Math.min(3 - (k % 3), 63 - k);
        out.push(`${ind}.byte ${Array(n).fill(bin8(0)).join(', ')}`);
        p += n;
      } else {
        const k = p % 8, n = 8 - k, line = `${ind}.byte ${Array(n).fill('$00').join(', ')}`;
        out.push(k === 0 ? cmt(line, `char $${h2(p >> 3)}`) : line);
        p += n;
      }
    }
    heads(c.to);
    edits.push({ at: last + 1, text: out.join('\n') });
    return { edits, gone };
  }

  // fewer: the lines whose bytes are all past the cut go, one with bytes on both sides of it is shortened
  const cut = c.start + bytes, what = `the last ${u.one}${size - bytes > c.unit ? 's' : ''}`;
  let keepLast = c.from - 1;
  for (const w of writers) {
    const t = lines[w.line - 1] ?? '';
    if (w.s.end <= cut) { keepLast = Math.max(keepLast, w.line); continue; }
    if (w.s.start >= cut) {
      const name = lineLabel(t, tass);
      if (name) gone.push(name);
      edits.push({ line: w.line, remove: true }); changed.add(w.line);
      continue;
    }
    const r = shortened(t, cut - w.s.start, w.s.end - w.s.start, tass, u);
    if ('problem' in r) return { problem: `${c.file} line ${w.line} ${r.problem}: change ${what} in the source` };
    edits.push({ line: w.line, text: r.text }); changed.add(w.line);
    keepLast = Math.max(keepLast, w.line);
  }
  // (the lines among those taken away that write nothing: their comments and labels go with them, other lines stop it)
  for (let l = keepLast + 1; l < last; l++) {
    if (changed.has(l)) continue;
    const t = lines[l - 1] ?? '';
    if (/^\s*$/.test(t) || /^\s*(?:\/\/|;)/.test(t) || /^\s*\.align\b/i.test(t)) { edits.push({ line: l, remove: true }); changed.add(l); continue; }
    if (isLabelLine(t)) { const name = lineLabel(t, tass); if (name) gone.push(name); edits.push({ line: l, remove: true }); changed.add(l); continue; }
    return { problem: `${c.file} line ${l}, among the lines of ${what}, is no data, comment or label: change ${what} in the source` };
  }
  heads(keepLast);
  return { edits, gone };
}

/* ---- a new block's lines ---- */

export interface AsmBlockRequest {
  kind: AsmBlockKind;
  lang: ScriptLang;
  /** the label of its first byte (a SID read with LoadSid: the variable's name) */
  name: string;
  /** its bytes: sprites (64 each), a charset (8 a char), a bitmap (8000), a picture (`picture`: as pictureData has it,
   *  the bitmap, its screen, its colours and the background), a screen, a .sid file whole, data */
  bytes: Uint8Array;
  picture?: boolean;
  /** sprites or a charset that are a picture (gfx-pic.ts), with the screen and the colours that are asked for as blocks of
   *  their own after them: `bytes` is gfxPicBytes of it */
  pic?: { of: GfxPic; parts: GfxPicParts } | null;
  /** drawn multicolour (null: not said) */
  mc?: boolean | null;
  /** where: null at the caret, aligned as the kind needs; an address: from there (music: its load address always) */
  at: Addr | null;
  /** imported from a file of the project (its path from the source's folder, the bytes from `offset` in it) in place of
   *  .byte lines */
  file?: { path: string; offset?: number } | null;
  /** data: how its values are written (missing: bytes). Words and low/high tables take the bytes two and two, the low
   *  byte first */
  as?: AsmDataAs;
  /** data: its values as the source writes them (numbers, labels, expressions: asmValues, asmSequence), in place of
   *  `bytes` */
  values?: readonly string[] | null;
  /** data: a comment under its label (what a sequence is) */
  note?: string | null;
  /** data, table: how many values a line (missing: 8) */
  per?: number | null;
  /** data, table: its bytes are the C64's colours, said by the mark's word `colours` (the Assembler's editor draws them
   *  as colours): `true` a row a line, a number rows of so many (`colours=14`: a frame each) */
  colours?: number | true | null;
  /** table: a curve the assembler works out from its formula (curveLines) in place of `values` */
  formula?: AsmCurve | null;
  /** text: its encoding (missing: PETSCII), how each of its texts ends (missing: none), and the texts' characters
   *  without their ends (missing: `bytes` as one text) */
  enc?: TextEncoding;
  end?: AsmTextEnd;
  texts?: readonly Uint8Array[] | null;
  /** text: the assembler's encoding where the block goes (asmEncodingAt; missing: the assembler's own), which the
   *  lines after the block get back */
  encBefore?: string | null;
}

/** the lines of a new block, and the one of its label (from 0: where the caret goes) */
export interface AsmBlockText { text: string; labelLine: number }

/** A name a label can have in both assemblers: letters, digits and _, not a digit first, not a mnemonic or register. */
export function asmLabel(s: string, fallback = 'block'): string {
  let t = s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  if (!t) t = fallback;
  if (/^\d/.test(t)) t = `_${t}`;
  if (/^[axy]$/i.test(t) || MNEMONICS.has(t.toUpperCase())) t = `${t}_`;
  return t.slice(0, 64);
}
const MNEMONICS = new Set(OPC.map(o => o.mn));

/** A label for a library item's name: what it was ("spr_2000" of "Comaland - file25 - spr_2000 ($2000-$203f)"). */
export function libraryLabel(name: string): string {
  const last = name.split(' - ').pop() ?? name;
  return asmLabel(last.replace(/\s*\(\$[0-9a-f]{4}-\$[0-9a-f]{4}\)\s*$/i, '') || name);
}

const bin8 = (v: number) => `%${v.toString(2).padStart(8, '0')}`;
const hex = (v: number) => `$${h2(v)}`;
const IN = '        ';

/** Whether a .sid is a SidTracker song with samples: an RSID, whose header has the init that starts its interrupts and no
 *  play. A program that plays it itself calls the two jumps the player begins with, where it is loaded and three bytes on. */
const isTrkRsid = (s: PsidInfo): boolean => !s.play && [...TRK_SIGNATURE].every((c, i) => s.data[6 + i] === c.charCodeAt(0));

/** Write a new block (AsmBlockRequest) for its assembler. */
export function asmBlockText(r: AsmBlockRequest): AsmBlockText {
  const tass = langIs(r.lang) === '64tass', cm = tass ? ';' : '//';
  const info = ASM_BLOCK_INFO[r.kind], b = r.bytes, name = r.name;
  const out: string[] = [];
  let labelLine = -1;
  const label = (n: string) => { if (labelLine < 0) labelLine = out.length; out.push(tass ? n : `${n}:`); };
  const comment = (t: string, indent = IN) => out.push(`${indent}${cm} ${t}`);
  /** a line with a comment after it, in the comment column (two spaces at least before it) */
  const cmt = (line: string, t: string) => `${line.padEnd(Math.max(tass ? 40 : 48, line.length + 2))}${cm} ${t}`;
  const rows = (bytes: Uint8Array, per: number, fmt: (v: number) => string, note?: (i: number) => string) => {
    for (let i = 0; i < bytes.length; i += per) {
      const line = `${IN}.byte ${[...bytes.subarray(i, i + per)].map(fmt).join(', ')}`, n = note?.(i);
      out.push(n ? cmt(line, n) : line);
    }
  };
  const imported = (off: number, len: number | null, note: string) => {
    const f = r.file!, o = (f.offset ?? 0) + off, args = `"${f.path}"${o || len != null ? `, ${o}` : ''}${len != null ? `, ${len}` : ''}`;
    out.push(cmt(`${IN}${tass ? '.binary' : '.import binary'} ${args}`, note));
  };
  const where = (title: string) => {
    if (r.at != null) out.push(tass ? `${IN}* = $${h4(r.at)}` : `${IN}* = $${h4(r.at)} "${title}"`);
    else if (info.align > 1) out.push(`${IN}.align $${info.align.toString(16)}`);
  };
  const mark = (kind: string, extra = '') => out.push(`${cm} @block ${kind}${extra}`);
  const end = () => out.push(`${cm} @end`);
  const mcWord = r.mc == null ? '' : r.mc ? ' multicolor' : ' hires';
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // (a .label and no .const: Kick Assembler lets the lines above the block use it)
  const constant = (n: string, v: string | number, t: string) => out.push(cmt(`${tass ? '' : '.label '}${name}_${n} = ${v}`, t));
  /** bytes after a picture's charset or sprites, a block of their own: from `off` in its file */
  const beside = (what: string, m: string, suffix: string, bytes: Uint8Array, per: number, off: number) => {
    comment(what, ''); mark(m); label(`${name}_${suffix}`);
    if (r.file) imported(off, bytes.length, plural(bytes.length, 'byte')); else rows(bytes, per, hex);
    end();
  };
  /** a picture of characters: its charset, the screen's codes, colour RAM, and the colours it shares */
  const charPic = (p: Extract<GfxPic, { kind: 'chars' }>['pic'], parts: GfxPicParts) => {
    const n = p.chars.length, cells = p.cols * p.rows, multi = p.mode === 'multi', whole = p.cols === 40 && p.rows === 25, ecm = p.mode === 'ecm';
    comment(`a picture of ${p.cols} × ${p.rows} cells, ${multi ? 'multicolour ($d016 bit 4)' : ecm ? 'in extended colour mode ($d011 bit 6)' : 'hires'}: its charset`, '');
    where(name); mark('charset', multi ? ' multicolor' : ' hires'); label(name);
    if (r.file) imported(0, n, `${plural(n >> 3, 'char')}, 8 bytes each`); else rows(p.chars, 8, hex, i => `char $${h2(i >> 3)}`);
    end();
    if (parts.alone) return;
    // (named as the screen editor names a screen's parts, screen-doc.ts: it opens one of 40 across from its block)
    beside(`the screen's codes of its cells, a row a line: a program copies them to its screen ($0400)${ecm ? '; bits 6 and 7 are the background' : ''}`, p.cols === 40 ? 'screen' : 'data', 'screen', p.screen, p.cols, n);
    beside(`the colour of each cell: a program copies them to colour RAM ($d800)${multi ? '; a cell with a colour under 8 is a hires one' : ''}`, p.cols === 40 ? 'screen' : `data colours=${p.cols}`, 'screen_colors', p.color, p.cols, n + cells);
    if (!whole) { constant('cols', p.cols, 'the cells across'); constant('rows', p.rows, 'and down'); }
    constant('screen_background', hex(p.bgs[0]), 'its background colour ($d021)');
    if (multi || ecm) for (const k of multi ? [1, 2] : [1, 2, 3]) constant(`screen_bg${k}`, hex(p.bgs[k]), `${multi ? `its multicolour ${k}, the pairs ${k === 1 ? '01' : '10'}` : `the background of its codes from $${h2(k * 64)}`} ($d02${k + 1})`);
  };
  /** a picture of sprites, those of a kind as a block, their colours, and the ones they share */
  const spritePic = (m: Extract<GfxPic, { kind: 'sprites' }>['mat'], parts: GfxPicParts) => {
    const layer = parts.layer ?? null, runs = gfxPicRuns(m, layer), layers = layer == null ? m.hires + m.multi : 1, each = m.cols * m.rows, big = [m.wide ? 'wide ($d01d)' : '', m.tall ? 'high ($d017)' : ''].filter(Boolean).join(' and as ');
    comment(`a picture of ${m.cols} × ${m.rows} sprites${layers > 1 ? ` in ${layers} layers, the front one first` : ''}${big ? `, twice as ${big}` : ''}${m.whole ? ', over the whole screen and its borders' : ''}`, '');
    where(name);
    let off = 0;
    runs.forEach((run, k) => {
      mark('sprite', run.mc ? ' multicolor' : ' hires'); label(k ? `${name}_multi` : name);
      if (r.file) imported(off, run.count * 64, `${plural(run.count, 'sprite')}, 64 bytes each`);
      else for (let s = 0; s < run.count; s++) {
        const i = run.first + s, one = m.sprites.subarray(i * 64, i * 64 + 64);
        comment(`sprite ${s}${run.count > 1 ? ` of ${run.count}` : ''}: 24×21${run.mc ? ', multicolour' : ''}${layers > 1 ? `, layer ${Math.floor(i / each) + 1}` : ''}, row ${Math.floor(i / m.cols) % m.rows + 1}, column ${i % m.cols + 1}`);
        rows(one.subarray(0, 63), 3, bin8);
        rows(one.subarray(63), 1, hex, () => `the 64th byte: its colour, ${one[63] & 15}${one[63] & 0x80 ? ', and bit 7: multicolour' : ''}`);
      }
      end();
      off += run.count * 64;
    });
    constant('cols', m.cols, 'the sprites across'); constant('rows', m.rows, 'and down');
    if (parts.alone) return;
    const own = gfxPicOwn(m, layer), multi = runs.some(x => x.mc), byRow = multi && gfxPicByRow(m);
    beside(`each sprite's own colour ($d027-$d02e), a row of them a line${layers > 1 ? ', layer after layer' : ''}`, `data colours=${m.cols}`, 'colors', own, m.cols, off);
    if (byRow) beside('the two colours the multicolour ones share ($d025 and $d026), for each row of sprites', 'data colours=2', 'shared', m.mc, 2, off + own.length);
    else if (multi) { constant('mc1', hex(m.mc[0]), 'the first colour the multicolour ones share ($d025)'); constant('mc2', hex(m.mc[1]), 'and the second ($d026)'); }
    constant('bg', hex(m.bg), 'the colour behind them ($d021)');
  };

  switch (r.kind) {
    case 'sprite': {
      if (r.pic?.of.kind === 'sprites') { spritePic(r.pic.of.mat, r.pic.parts); break; }
      const n = Math.ceil(b.length / 64);
      where(name); mark('sprite', mcWord); label(name);
      if (r.file) imported(0, b.length, `${plural(n, 'sprite')}, 64 bytes each`);
      else for (let s = 0; s < n; s++) {
        const one = new Uint8Array(64); one.set(b.subarray(s * 64, s * 64 + 64));
        comment(`sprite ${s}${n > 1 ? ` of ${n}` : ''}: 24×21${r.mc ? ', multicolour' : ''}`);
        rows(one.subarray(0, 63), 3, bin8);
        rows(one.subarray(63), 1, hex, () => 'the 64th byte: not drawn');
      }
      end();
      break;
    }
    case 'charset': {
      if (r.pic?.of.kind === 'chars') { charPic(r.pic.of.pic, r.pic.parts); break; }
      where(name); mark('charset', mcWord); label(name);
      if (r.file) imported(0, b.length, `${plural(b.length >> 3, 'char')}, 8 bytes each`);
      else rows(b, 8, hex, i => `char $${h2(i >> 3)}`);
      end();
      break;
    }
    case 'bitmap': {
      const bitmap = b.subarray(0, 8000);
      where(name); mark('bitmap', mcWord); label(name);
      if (r.file) imported(0, bitmap.length, `the bitmap, ${bitmap.length} bytes`);
      else rows(bitmap, 8, hex, i => (i % 320 === 0 ? `row ${i / 320}` : ''));
      end();
      if (r.picture && b.length >= 9000) {
        // a picture: the screen (the colours of each 8×8 cell) and, multicolour, those of colour RAM, which the program
        // copies to $d800, and the background
        comment('its screen: the colours of each 8×8 cell (the VIC reads it where $d018 says, in the bitmap\'s bank)', '');
        mark('screen'); label(`${name}_screen`);
        if (r.file) imported(8000, 1000, 'the screen, 1000 bytes'); else rows(b.subarray(8000, 9000), 40, hex);
        end();
        if (r.mc !== false && b.length >= 10000) {
          comment('its colours: a program copies them to colour RAM at $d800', '');
          mark('data'); label(`${name}_colors`);
          if (r.file) imported(9000, 1000, 'the colours, 1000 bytes'); else rows(b.subarray(9000, 10000), 40, hex);
          end();
          const bg = (b[10000] ?? 0) & 0x0f;
          out.push(cmt(tass ? `${name}_bg = ${hex(bg)}` : `.label ${name}_bg = ${hex(bg)}`, 'its background colour ($d021)'));
        }
      }
      break;
    }
    case 'screen': {
      where(name); mark('screen'); label(name);
      if (r.file) imported(0, b.length, `${b.length} bytes`); else rows(b, 40, hex, i => (b.length > 40 ? `row ${i / 40}` : ''));
      end();
      break;
    }
    case 'music': {
      const s = parsePsid(b), at = `init=$${h4(s.init)}${s.play ? ` play=$${h4(s.play)}` : ''}`;
      const what = `${s.name || 'music'}${s.author && s.author !== '<?>' ? ` by ${s.author}` : ''}`.replace(/[^\x20-\x7e]/g, '?');
      const trk = isTrkRsid(s);
      if (r.file && !tass) {
        // Kick Assembler reads the .sid itself: where it goes, init and play are the variable's
        // (of a .sid without a play, .play is 0: calling it would be jsr $0000)
        out.push(cmt(`${IN}.var ${name} = LoadSid("${r.file.path}")`, `${what}: ${s.play ? `jsr ${name}.init, jsr ${name}.play` : trk ? `jsr ${name}.location, jsr ${name}.location + 3 (it has samples: no .play)` : `jsr ${name}.init, whose interrupts play it (no .play)`}`));
        out.push(`${IN}* = ${name}.location "${name}"`);
        mark('music', ` ${at}`);
        out.push(`${IN}.fill ${name}.size, ${name}.getData(i)`);
        end();
        labelLine = 0;
        break;
      }
      const def = (n: string, v: Addr, note: string) => out.push(cmt(tass ? `${n} = $${h4(v)}` : `.label ${n} = $${h4(v)}`, note));
      const play = trk ? s.location + 3 : s.play;
      def(`${name}_init`, trk ? s.location : s.init, `${what}: jsr ${name}_init starts it (the song in A)${play ? '' : ', and its interrupts play it'}`);
      if (play) def(`${name}_play`, play, 'and jsr ' + `${name}_play once a frame plays it`);
      out.push(tass ? `${IN}* = $${h4(s.location)}` : `${IN}* = $${h4(s.location)} "${name}"`);
      mark('music', ` ${at}`); label(name);
      if (r.file) {
        // (the bytes after the .sid's header and the load address)
        const be = (o: number) => (b[o] << 8) | b[o + 1];
        const off = be(6) + (be(8) === 0 ? 2 : 0);
        imported(off, null, `${s.size} bytes at $${h4(s.location)}-$${h4(s.location + s.size - 1)}`);
      } else rows(s.data, 16, hex);
      end();
      break;
    }
    case 'fill': {
      // one value, the block's bytes over and over
      if (b.some(v => v !== b[0])) throw new Error('A fill is one value repeated: these bytes are not');
      where(name); mark('fill'); label(name);
      out.push(cmt(`${IN}.fill ${b.length}, ${hex(b[0])}`, `${plural(b.length, 'byte')} of ${hex(b[0])}`));
      end();
      break;
    }
    case 'data': case 'table': {
      const as = r.as ?? 'bytes', per = Math.max(1, r.per ?? 8);
      if (r.kind === 'table' && r.formula) {
        // a curve the assembler works out: its lines are the formula
        where(name); mark(as === 'words' ? 'words' : 'table');
        curveLines(r.formula, as, tass, out, label, name, () => comment(asmCurveText(r.formula!)));
        end();
        break;
      }
      // (a table's values are written as data's are, marked as a table)
      // the values as the source writes them: those given, or the bytes' words
      const vals = r.values ? [...r.values] : as === 'bytes' ? null : Array.from({ length: as === 'lohi' ? Math.ceil(b.length / 2) : b.length >> 1 }, (_, i) => `$${h4(b[i * 2] | ((b[i * 2 + 1] ?? 0) << 8))}`);
      const list = (dir: string, v: readonly string[], per: number) => { for (let i = 0; i < v.length; i += per) out.push(`${IN}${dir} ${v.slice(i, i + per).join(', ')}`); };
      /** the low (<) or high (>) byte of a value: an expression in brackets */
      const half = (op: string) => (v: string) => `${op}${/^(\$[0-9a-f]+|%[01]+|\d+|[A-Za-z_][\w.]*)$/i.test(v) ? v : `(${v})`}`;
      where(name);
      if (as === 'lohi') {
        if (r.file) throw new Error('Low and high byte tables are written in the source: a file has the bytes in another order');
        mark('table'); label(`${name}_lo`);
        if (r.note) comment(r.note);
        list('.byte', vals!.map(half('<')), per);
        label(`${name}_hi`);
        list('.byte', vals!.map(half('>')), per);
      } else if (as === 'words') {
        mark('words'); label(name);
        if (r.note) comment(r.note);
        if (r.file) imported(0, b.length, `${plural(b.length >> 1, 'word')}, the low byte first`);
        else {
          list('.word', vals!, per);
          if (!r.values && b.length & 1) out.push(cmt(`${IN}.byte ${hex(b[b.length - 1])}`, 'a byte left over: half a word'));
        }
      } else {
        mark(r.kind === 'table' ? 'table' : 'data', r.colours === true ? ' colours' : r.colours ? ` colours=${r.colours}` : ''); label(name);
        if (r.note) comment(r.note);
        if (r.file) imported(0, b.length, `${b.length} bytes`); else if (vals) list('.byte', vals, per); else rows(b, per, hex);
      }
      end();
      break;
    }
    case 'text': {
      const enc = r.enc ?? 'petscii', info = textEncoding(enc), chr = tass ? info.tass.char : info.char, pet = enc.startsWith('petscii');
      const texts = r.texts ?? [b], endOf = r.end ?? 'none';
      // the assembler's encoding for the block's lines, and the one the source had put back after them
      const want = tass ? info.tass.enc : info.kick, had = r.encBefore ?? (tass ? 'none' : 'screencode_mixed');
      const encLine = (n: string, note?: string) => { const l = `${IN}${tass ? '.enc' : '.encoding'} "${n}"`; out.push(note ? cmt(l, note) : l); };
      where(name); mark('text', ` ${enc}`); label(name);
      if (r.file) imported(0, b.length, `${plural(b.length, 'character')}`);
      else {
        if (want !== had) encLine(want);
        for (const t of texts) {
          if (endOf === 'length') out.push(cmt(`${IN}.byte ${t.length}`, `its length: ${plural(t.length, 'character')}`));
          let run = '';
          const flush = () => { if (run) out.push(`${IN}.text "${run}"`); run = ''; };
          t.forEach((v, i) => {
            const last = endOf === 'bit7' && i === t.length - 1, c = chr(v);
            if (c != null && !last) { run += c; if (run.length >= 40) flush(); return; }
            // a byte the assembler's strings have no character for, and the last one with its bit 7: a .byte
            flush();
            const shown = v === 0x22 ? 'a quotation mark' : info.char(v) ?? info.tass.char(v);
            const note = last ? `${shown == null ? '' : shown.length > 1 ? `${shown}, ` : `"${shown}" `}with bit 7 set: the last character` : shown ?? (pet ? petsciiControl(v)?.desc : undefined);
            const line = `${IN}.byte ${hex(last ? v | 0x80 : v)}`;
            out.push(note ? cmt(line, note) : line);
          });
          flush();
          if (endOf === 'zero') out.push(cmt(`${IN}.byte 0`, 'the end of the text'));
        }
        if (want !== had) encLine(had, 'as before the block');
      }
      end();
      break;
    }
  }
  return { text: `${out.join('\n')}\n`, labelLine: Math.max(0, labelLine) };
}

/* ---- a data block's values, a text block's texts ---- */

/** A number as an assembler's source writes it ($1000, %1010, 4096; -40 too): its value, or null */
export function asmNumber(s: string): number | null {
  const t = s.trim(), neg = t.startsWith('-'), u = neg ? t.slice(1).trim() : t;
  const v = /^\$[0-9a-f]+$/i.test(u) ? parseInt(u.slice(1), 16) : /^%[01]+$/.test(u) ? parseInt(u.slice(1), 2) : /^\d+$/.test(u) ? Number(u) : NaN;
  return Number.isSafeInteger(v) ? (neg ? -v : v) : null;
}

const HOLDS: Record<AsmDataAs, { max: number; what: string }> = { bytes: { max: 0xff, what: 'a byte' }, words: { max: 0xffff, what: 'a word' }, lohi: { max: 0xffff, what: 'a word' } };

/** The values typed for a data block (Insert block): numbers, labels or expressions with commas between them, or where
 *  a line has no comma, spaces. They are written as typed; a number that a byte (or a word) does not hold and what is
 *  no value are said. */
export function asmValues(text: string, as: AsmDataAs): { values: string[] } | { problem: string } {
  const values: string[] = [], { max, what } = HOLDS[as];
  for (const line of text.split(/\r?\n/)) {
    for (const raw of line.includes(',') ? line.split(',') : line.split(/\s+/)) {
      const t = raw.trim();
      if (!t) continue;
      const n = asmNumber(t);
      if (n != null && (n > max || n < -(max + 1) / 2)) return { problem: `${t} is more than ${what} holds` };
      if (n == null && (!/^[\w.$%+\-*/()<>&|^~! ]+$/.test(t) || /^\d+[A-Za-z_]/.test(t) || /[\w$%.)]\s+[\w$%.(]/.test(t))) return { problem: `"${t.length > 24 ? `${t.slice(0, 24)}…` : t}" is not a value: a number ($1000, %1010, 4096), a label or an expression` };
      values.push(t);
    }
  }
  return { values };
}

/** A sequence for a data block: `count` values from `first`, each `step` more than the one before it (the addresses of
 *  a screen's rows: $0400, 40, 25), as hex numbers; or why not. */
export function asmSequence(first: number, step: number, count: number, as: AsmDataAs): { values: string[] } | { problem: string } {
  const { max, what } = HOLDS[as], values: string[] = [];
  if (!Number.isInteger(count) || count < 1 || count > 0x10000) return { problem: 'a sequence has 1 to 65536 values' };
  for (let i = 0; i < count; i++) {
    const v = first + step * i;
    if (v < 0) return { problem: `value ${i} of the sequence is ${v}: less than 0` };
    if (v > max) return { problem: `value ${i} of the sequence is $${v.toString(16)}: more than ${what} holds` };
    values.push(`$${as === 'bytes' ? h2(v) : h4(v)}`);
  }
  return { values };
}

/** The texts of a text typed for a text block, in its encoding: each line a text of its own (the empty lines at its end
 *  left out), or (`lines` 'return', PETSCII only) one text with RETURN ($0d) for each line break. `bad`: the characters
 *  the encoding has none for. */
export function asmTypedTexts(text: string, enc: TextEncoding, lines: 'texts' | 'return' = 'texts'): { texts: Uint8Array[]; bad: string[] } {
  const rows = text.replace(/\r\n?/g, '\n').split('\n'), bad: string[] = [];
  const one = (s: string) => { const r = textBytes(s, enc); for (const c of r.bad) if (!bad.includes(c)) bad.push(c); return r.bytes; };
  if (lines === 'return' && enc.startsWith('petscii')) {
    const parts = rows.map(one), out: number[] = [];
    parts.forEach((p, i) => { if (i) out.push(0x0d); out.push(...p); });
    return { texts: out.length ? [Uint8Array.from(out)] : [], bad };
  }
  while (rows.length && !rows[rows.length - 1]) rows.pop();
  return { texts: rows.map(one), bad };
}

/** Why a text block's texts cannot end as `end` says, or null: a 0 in a text that a 0 ends (@ in screen codes), more
 *  characters than the length's byte counts, a character that has bit 7 already, no last character. */
export function asmTextProblem(texts: readonly Uint8Array[], end: AsmTextEnd, enc: TextEncoding): string | null {
  for (const t of texts) {
    if (end === 'zero' && t.includes(0)) return `${enc.startsWith('screen') ? '@ is 0 in screen codes' : 'the text has a 0 in it'}: the text would end there`;
    if (end === 'length' && t.length > 255) return `a text of ${t.length} characters: the byte before it counts 255 at most`;
    if (end === 'bit7' && !t.length) return 'an empty text has no last character to set bit 7 in';
    if (end === 'bit7' && t.some(v => v >= 0x80)) return `${enc === 'petscii-mixed' ? 'capital letters have bit 7 set in PETSCII\'s lower case set' : 'a character of the text has bit 7 set'}: bit 7 cannot say which is the last`;
  }
  return null;
}

/** The bytes a text block's texts make with their ends */
export function asmTextBytes(texts: readonly Uint8Array[], end: AsmTextEnd): Uint8Array {
  const out: number[] = [];
  for (const t of texts) {
    if (end === 'length') out.push(t.length & 0xff);
    t.forEach((v, i) => out.push(end === 'bit7' && i === t.length - 1 ? v | 0x80 : v));
    if (end === 'zero') out.push(0);
  }
  return Uint8Array.from(out);
}

/** The assembler's text encoding in a source before line `line` (from 1): its last `.encoding "…"` (Kick Assembler) or
 *  `.enc "…"` (64tass) above it, else the assembler's own (screencode_mixed, none). */
export function asmEncodingAt(text: string, line: number, lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass', re = tass ? /^\s*(?:[A-Za-z_][\w.]*\s+)?\.enc\s+"?([\w-]+)"?/ : /^\s*(?:[A-Za-z_!@][\w.]*:\s*)?\.encoding\s+"([^"]*)"/;
  const lines = text.split(/\r?\n/);
  for (let i = Math.min(line - 1, lines.length) - 1; i >= 0; i--) { const m = re.exec(lines[i]); if (m) return m[1]; }
  return tass ? 'none' : 'screencode_mixed';
}

/* ---- the bytes of a file picked for a block ---- */

/** What a block of `kind` takes from a file's bytes (its name says its format): the block's bytes, where in the file they
 *  start (after a load address), and what a picture or a .sid says of them; or why it cannot be one. */
export function asmBlockBytes(kind: AsmBlockKind, fileName: string, bytes: Uint8Array): { bytes: Uint8Array; offset: number; picture?: boolean; mc?: boolean; koala?: boolean } | { problem: string } {
  if (!bytes.length) return { problem: `${fileName} is empty` };
  const prg = /\.prg$/i.test(fileName);
  const skip = (unit: number) => (prg || /\.64c$/i.test(fileName) || (unit > 1 && bytes.length > 2 && bytes.length % unit === 2) ? 2 : 0);
  switch (kind) {
    case 'music': {
      try { parsePsid(bytes); } catch { return { problem: `${fileName} is not a PSID or RSID file` }; }
      return { bytes, offset: 0 };
    }
    case 'bitmap': {
      const f = pictureFormatOf(fileName);
      if (f) {
        const p = readPicture(f, bytes);
        if ('problem' in p) return { problem: `${fileName}: ${p.problem}` };
        return { bytes: pictureData(p), offset: f === 'koala' ? 2 : 0, picture: true, mc: p.mc, koala: f === 'koala' };
      }
      const o = skip(8000);
      if (bytes.length - o < 8000) return { problem: `${fileName} has ${bytes.length - o} bytes: a bitmap is 8000 (or a picture: Koala, Advanced Art Studio, Art Studio or Doodle)` };
      return { bytes: bytes.slice(o, o + 8000), offset: o };
    }
    default: {
      const unit = ASM_BLOCK_INFO[kind].unit, o = skip(unit);
      if (bytes.length - o > 0x10000) return { problem: `${fileName} has more bytes than a C64 holds` };
      if (bytes.length <= o) return { problem: `${fileName} has no bytes after its load address` };
      return { bytes: bytes.slice(o), offset: o };
    }
  }
}

/* ---- an Assembler project of a re-assembled program ---- */

/** What an Assembler project made of a re-assembled program has (`assemblerSources`): the source of each file with its
 *  blocks marked, the binary files they load and the include, the main file (the file the program starts in), the
 *  language, and how many blocks are marked */
export interface AssemblerSources { files: Vfs; main: string; lang: ScriptLang; blocks: number; sources: string[] }

/**
 * The project's program as an Assembler project's sources (Continue in the Assembler, spec 10.7): the re-assembled
 * source with every block the analysis found (or the user marked) that is not code between `@block` and `@end`, so the
 * Assembler shows them as what they are and the rest as code. The main file is the source of the file the program
 * starts in (its entry), else the first. A cartridge's sources build an image, not a program the Assembler runs.
 */
export function assemblerSources(A: AnalysisResult, project: ProjectInput): AssemblerSources {
  if (project.cart) throw new Error('A cartridge\'s sources build its image (a .crt): the Assembler builds and runs programs');
  if (!A.files.length) throw new Error('The project has no program to continue with');
  const R = render(A, project, { blockMarks: true });
  const at = A.entry != null ? A.owner[A.entry] : -1, main = `${R.fileNames[at >= 0 ? at : 0]}.asm`;
  const sources = R.fileNames.map(n => `${n}.asm`);
  let blocks = 0;
  for (const n of sources) { const t = R.files[n]; if (typeof t === 'string') blocks += asmBlockMarks([{ path: n, text: t }]).marks.length; }
  return { files: R.files, main, lang: isTass(project.settings) ? '64tass' : 'kickass', blocks, sources };
}
