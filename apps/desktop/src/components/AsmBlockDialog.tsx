/* Insert block (the Assembler, spec 10.7): a block of sprites, a charset, a bitmap, a screen, music, data, a table, text
 * or a fill put in the source where the caret is: the re-assembler's types of block. Its bytes come from the library,
 * from a file, or are empty .byte lines to fill in; they are written as .byte lines formatted as the kind is drawn, or as
 * a file of the project the source imports. Data is bytes, words (.word) or a table of the low bytes and one of the high
 * bytes, empty, of a file, of values typed here (numbers, labels) or a sequence; a table (the re-assembler's Table
 * (curve/values)) is data marked as a table, its values a curve too (a sine, a cosine, half sines, a triangle, drawn as
 * it is chosen), written as a block that calls the waveform script (a script block: its inputs say the curve, and Edit…
 * on it gives the script's every shape and input; the template goes in the project the first time), as values, or as the
 * formula the assembler works out; or colours (a colour table: a ramp to start from, the palette's colours clicked or
 * dragged into a strip, an effect that animates them played as raster bars: AsmColorTable.tsx), written as a block that
 * calls the script colortable (its template goes in the project the first time) or as its values; text is typed here
 * and written as .text
 * lines in screen codes or PETSCII, each text with its end (a 0 after it, its length before it, bit 7 of its last
 * character); a fill is one value repeated (.fill). The block's marks (`// @block sprite` … `// @end`) make the
 * project's views show its bytes as what they are; the rest of the program is code. Core asm-blocks.ts writes the lines
 * (asmBlockText, asmCurve). Script is a block that calls a script and holds the tables it gave (AsmScriptBlock.tsx), and
 * Comment a framed comment made from a template (AsmCommentBlock.tsx). Each kind can be
 * made by a script as it goes in (Animations and scripts…): an animation to start from (its template's copy goes in the
 * project), a script of the project or the library that makes them, or a new one, with its inputs typed in fields read
 * as the block reads them, and its frames played as they are typed (the script run for a preview); the block goes in
 * and the script is given to it with those inputs, as the Inspector's Script does (AssemblerView's attachGfxScript), one
 * step to undo: its run is the preview's when that was made with the same (blockRunKey), else the script runs. Music
 * goes where it is made for, graphics at the caret. Insert at… has the window of Move… for them (AsmInsertAt.tsx), over
 * this one: the place is chosen in a map of the memory, music is moved there as it goes in, and graphics have the places
 * the VIC can show them from and its registers there. */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { asmPictureApart, asmPictureIn, gfxPicBytes, gfxPicNames, type GfxPic, type GfxPicParts, asmInsertAt, isAsmGfxKind, type AsmGfxKind, ASM_BLOCK_INFO, ASM_BLOCK_KINDS, ASM_CURVE_SHAPES, BLOCK_GFX, COLORTABLE_JS, COLORTABLE_SCRIPT, COLOR_TABLE_DEFAULTS, asmColorTableBlock, colorByte, colorTableFrames, colorTableLabels, colortableFits, h2, type ColorTable, JS_TEMPLATES, PY_TEMPLATES, TEXT_ENCODINGS, WAVEFORM_SCRIPT, asmWaveformBlock, asmGfxSeries, gfxOutputs, gfxScriptFits, gfxScriptGives, gfxScriptMoves, gfxScriptStarter, gfxSourceInput, gfxSourceValue, blockRunKey, scriptBlockFinish, scriptBlockPrepare, scriptBlockRoom, scriptBlockRun, scriptBlockSeries, scriptBlockSpec, scriptReadsRoom, type AsmScriptBlock, type BlockInputInfo, type BlockStep, type GfxScriptGives, scriptName, waveformFits, type BlockGfx, type BlockScript, type ScriptBlockJob, asmBlockBytes, asmBlockText, asmCurve, asmCurveText, asmLabel, asmNumber, asmSequence, asmTextBytes, asmTextProblem, asmTypedTexts, asmValues, h4, libraryLabel, parsePsid, pictureFromData, writePicture, type AsmBlockKind, type AsmBlockRequest, type AsmCurve, type AsmCurveShape, type AsmDataAs, type AsmTextEnd, type LibraryItem, type ScriptLang, type TextEncoding } from '@mimir/core';
import type { AsmPickDataResult } from '../../shared/ipc';
import { tuneSidsText } from '../lib/c64-sids';
import { graphPaths, graphValueText, graphWidth, seriesOf } from '../lib/datagraph';
import { Icon } from '../lib/icons';
import { itemWhat, LIB_COLORS, libraryOrder } from '../lib/library';
import { picViews } from '../lib/gfxpic';
import { cx, errorText, fmtBytes } from '../lib/util';
import { relPath } from '../../shared/projects';
import { sameRef, useLibrary, type LibraryRef } from '../store/library';
import { LibraryThumb } from './LibraryThumb';
import { GFX_THE } from '../lib/gfx-place';
import { canMove, partText, useMusicPlace } from '../lib/music-move';
import { programMemory } from '../lib/program-memory';
import { AsmInsertAt } from './AsmInsertAt';
import { Modal } from './Modal';
import { AsmScriptBlockPane, type AsmScriptBlockHost, type BlockRan } from './AsmScriptBlock';
import { AsmCommentPane, type AsmCommentHost } from './AsmCommentBlock';
import { FramesPlayer } from './AsmFramePlayer';
import { kindStyle } from '../lib/kindcolor';
import { CountStepper, GfxScriptFields, scriptInRow, type GfxScriptStep } from './AsmGfxScript';
import { codeWord, ownPick, scriptPickInfo, shortAbout, shortTitle, templatePick, type ScriptPick } from '../lib/scriptpick';
import { ColorFramesPreview, ColorTableEditor, EFFECT_INFO, STRIP_MAX } from './AsmColorTable';
import { asmDataGives, asmDataPut, asmDataShape, blockTakesFrom, dataScriptStarter, isBlockGfx, isLibraryTable, madeWords, type AsmDataGives, type AsmGfxStep, type AsmMadeKind, type Vfs, libraryColourRows, libraryTableBlock, libraryTableValues, type ScriptBlockPlan } from '@mimir/core';

const kr = typeof window !== 'undefined' ? window.kr : undefined;

/** the script a block of graphics is given as it goes in: a template's copy (the project's copy of it, as it was added,
 *  when it has one), a new one to start from, or a script of the project or the library by its name */
export type AsmGfxPick = { kind: 'template'; name: string; code: 'js' | 'py' } | { kind: 'new'; code: 'js' | 'py' } | { kind: 'script'; name: string };
/** a block to put in the source: its lines (the label's from 0), and the file of the project it imports, to write first;
 *  `script`: a block a script makes, given that script once it is in (its lines then what the script makes; `shape`: for
 *  one that is no graphics, the type a new script has its data as, asmDataShape, and
 *  `reads` the file the block imports, which the Assembler may not have read yet),
 *  with the inputs typed for it (`ins`, the head's @in lines), the scripts that go on with what it made, in series,
 *  each with the inputs typed for it (`then`), and the preview's run of it with them (`ran`, its key blockRunKey's, of
 *  a script alone): the block's run is that one when its key is the same, else the script runs */
/** (`placed`: it goes in where Insert at… assembled the program with it, above the line `script.at` of the source as it
 *  was then) */
export interface AsmBlockInsert { text: string; labelLine: number; placed?: boolean; file: { path: string; bytes: Uint8Array } | null; what: string; script?: { gfx: AsmMadeKind; pick: AsmGfxPick; shape?: string; reads?: Vfs; ins: Readonly<Record<string, string>>; then?: readonly { pick: AsmGfxPick; ins: Readonly<Record<string, string>> }[]; ran?: AsmPreviewRan | null } }
/** a run of a script for Insert block's preview, and its key (blockRunKey) */
export interface AsmPreviewRan { key: string; result: BlockRan }

export interface AsmBlockDialogProps {
  lang: ScriptLang;
  /** the project's folder, the source the block goes in (its path in the folder), the folder's files */
  dir: string;
  source: string;
  paths: ReadonlySet<string>;
  /** the program's names (a new label is another) */
  names: ReadonlySet<string>;
  /** where to start: a kind, a library item */
  kind?: AsmBlockKind;
  lib?: LibraryRef | null;
  /** the assembler's text encoding where the block goes (asmEncodingAt): a text block's lines put it back */
  encBefore?: string;
  /** a script block (the kind Script): what its dialog works on; `block` in it: the dialog is that block's alone.
   *  `startScript`: the kind the dialog starts at is Script */
  script?: AsmScriptBlockHost | null;
  startScript?: boolean;
  onScriptBlock?: (plan: ScriptBlockPlan, what: string) => void;
  /** a comment block (the kind Comment): what it is made in; `startComment`: the kind the dialog starts at is Comment */
  comment?: AsmCommentHost | null;
  startComment?: boolean;
  onComment?: (text: string, what: string) => void;
  onInsert: (b: AsmBlockInsert) => void;
  onClose: () => void;
}

/** where a block's bytes come from; `typed`: values (data, a table) or the text (text) typed in the dialog,
 *  `sequence`: values counted up from the first (data, a table), `curve`: a curve's values (a table), `colors`: a
 *  colour table's (a table) */
type From = 'library' | 'file' | 'empty' | 'typed' | 'sequence' | 'curve' | 'colors';
/** the player in Insert block before there are frames: nothing in it (a black frame), a tile of one char */
const NO_BYTES = new Uint8Array(0), NO_TILE = { cols: 1, rows: 1 };
/** how many of a kind an empty block has, at first */
const EMPTY_COUNT: Record<AsmBlockKind, number> = { sprite: 1, charset: 128, bitmap: 1, screen: 1, music: 0, data: 16, table: 256, text: 0, fill: 256 };
const KIND_ICON: Record<AsmBlockKind, 'sprite' | 'grid' | 'image' | 'screen' | 'music' | 'list' | 'graph' | 'text' | 'fill'> = { sprite: 'sprite', charset: 'grid', bitmap: 'image', screen: 'screen', music: 'music', data: 'list', table: 'graph', text: 'text', fill: 'fill' };
/** the kinds whose values are written as data's are: bytes, words or low/high tables */
const isTabular = (k: AsmBlockKind) => k === 'data' || k === 'table';
const SHAPE_LABEL: Record<AsmCurveShape, { label: string; title: string }> = {
  sine: { label: 'Sine', title: 'From the middle up to the highest, down to the lowest and back: a sprite moving smoothly to and fro' },
  cosine: { label: 'Cosine', title: 'A sine a quarter wave on: from the highest down and back up. A sine and a cosine of the same table move a sprite round a circle' },
  bounce: { label: 'Half sines', title: 'From the lowest up and down again, each wave: a ball bouncing, slow at the top and fast at the bottom' },
  triangle: { label: 'Triangle', title: 'From the lowest straight up to the highest and straight down again, each wave' },
};
/** a curve's choices as they were last, for the next table in this session (`written`: as a block of the waveform
 *  script, as values, or as the formula) */
const lastCurve = { shape: 'sine' as AsmCurveShape, count: '256', low: '0', high: '255', waves: '1', written: 'script' as 'script' | 'bytes' | 'formula' };
/** a colour table as it was last, for the next in this session (`written`: as a block of the script colortable, or as
 *  values) */
const lastColors: { table: ColorTable; written: 'script' | 'bytes' } = { table: { ...COLOR_TABLE_DEFAULTS }, written: 'script' };
/** the script a curve's block calls: the template, a copy of it in the project */
const WAVE_TEMPLATE = JS_TEMPLATES.find(t => t.name === WAVEFORM_SCRIPT)!;
/** what a curve is called in what is said: the sine table, the half sine table */
const curveWord = (c: AsmCurveShape) => (c === 'bounce' ? 'half sine' : c);
/** the graphics a kind of block is, as a script's output type says them */
const GFX_OF: Partial<Record<AsmBlockKind, BlockGfx>> = { sprite: 'sprite', charset: 'char', bitmap: 'bitmap', screen: 'screen' };
/** a script that can make a block: what it is called, what it does, whether it moves what it is given (the block's own
 *  graphics or data, kept as label_base: asmGfxWrap, asmDataWrap) or makes its own, whether it can go on with what a script before
 *  it made (`moves`: the series' Then), and the row of the window it is chosen in (none: a new script, the window's
 *  New script) */
interface GfxChoice { key: string; pick: AsmGfxPick; title: string; about: string; mover: boolean; moves: boolean; code: 'js' | 'py'; from: 'template' | 'project' | 'library' | 'new'; name: string; base: string; source: string; row: ScriptPick | null }
/** the templates that make each kind of block (the animations, a sine), in JavaScript and Python (read once, when first asked) */
const gfxTemplateCache: Partial<Record<AsmMadeKind, GfxChoice[]>> = {};
const gfxTemplates = (g: AsmMadeKind): GfxChoice[] => (gfxTemplateCache[g] ??= [...JS_TEMPLATES, ...PY_TEMPLATES]
  .filter(t => (t.code === 'js' || t.code === 'py') && gfxScriptFits({ source: t.source, code: t.code }, g)).map((t): GfxChoice => {
    const code = t.code as 'js' | 'py', key = `tpl:${code}:${t.name}`, sc = { source: t.source, code };
    return { key, pick: { kind: 'template', name: t.name, code }, title: shortTitle(t.title), about: shortAbout(t.about), mover: !!gfxSourceInput(scriptBlockSpec(t.source, code), g), moves: gfxScriptMoves(sc, g), code, from: 'template', name: t.name,
      base: t.name.replace(/^(?:anim|chars|screen|bitmap|table|data|text)_/, ''), source: t.source, row: templatePick(t, key, scriptPickInfo(t)) };
  }));
/** bytes summed (FNV-1a), to tell whether those a script is given changed */
const bytesSum = (b: ArrayLike<number>) => { let h = 0x811c9dc5; for (let i = 0; i < b.length; i++) h = Math.imul(h ^ b[i], 0x01000193); return `${b.length}:${(h >>> 0).toString(16)}`; };
/** a block that is not in the source yet, as a series is wired for it (asmGfxSeries reads the labels its outputs have) */
const NO_BLOCK = { outs: [] } as unknown as AsmScriptBlock;
/** a script's inputs as typed, those it declares and that are not empty (`hide`: not fields, the block's own) */
const typedIns = (c: Pick<GfxChoice, 'source' | 'code'>, given: Readonly<Record<string, string>>, hide?: ReadonlySet<string>): Record<string, string> => {
  const spec = scriptBlockSpec(c.source, c.code);
  return Object.fromEntries(Object.entries(given).filter(([k, v]) => v.trim() !== '' && !hide?.has(k) && spec.inputs.some(i => i.name === k)).map(([k, v]) => [k, v.trim()]));
};
/** a text block's choices as they were last, for the next text in this session */
const lastText: { enc: 'screen' | 'petscii'; mixed: boolean; end: AsmTextEnd; breaks: 'texts' | 'return' } = { enc: 'screen', mixed: false, end: 'zero', breaks: 'texts' };
const SHAPES: { id: AsmDataAs; label: string; title: string; word: string; name: string; empty: string }[] = [
  { id: 'bytes', label: 'Bytes', title: '.byte lines, 8 a line', word: 'Bytes', name: 'data', empty: 'Empty .byte lines to fill in' },
  { id: 'words', label: 'Words', title: '.word lines: 16-bit values, the low byte first', word: 'Words', name: 'words', empty: 'Empty .word lines to fill in' },
  { id: 'lohi', label: 'Low/high byte tables', title: 'Two tables of 16-bit values: their low bytes at <name>_lo, their high bytes at <name>_hi (lda name_lo,x / lda name_hi,x)', word: 'Values', name: 'table', empty: 'Empty tables to fill in' },
];
const ENDS: { id: AsmTextEnd; label: string; title: string }[] = [
  { id: 'none', label: 'Nothing', title: 'Only the characters: the program knows how long the text is' },
  { id: 'zero', label: 'A 0', title: 'Zero terminated: a 0 is written after the text' },
  { id: 'length', label: 'Its length first', title: 'A byte before the text says how many characters follow (255 at most)' },
  { id: 'bit7', label: 'Bit 7 of its last character', title: 'The last character of the text has its bit 7 set ($80 added)' },
];

const dirOf = (p: string) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i); };
const parseAddr = (s: string): number | null => {
  const t = s.trim().replace(/^\$|^0x/i, '');
  return /^[0-9a-f]{1,4}$/i.test(t) ? parseInt(t, 16) : null;
};

export function AsmBlockDialog(p: AsmBlockDialogProps) {
  const { listing, load } = useLibrary();
  useEffect(() => { if (!listing) void load(); }, [listing, load]);
  const libItems = useMemo(() => libraryOrder(listing?.items ?? []), [listing]);
  const startItem = p.lib ? libItems.find(i => i.kind === p.lib!.kind && i.file === p.lib!.file) ?? null : null;
  const [isScript, setIsScriptState] = useState(!!p.script && (!!p.script.block || !!p.startScript));
  const [isComment, setIsComment] = useState(!!p.comment && !!p.startComment && !p.script?.block);
  const setIsScript = (on: boolean) => { setIsScriptState(on); if (on) setIsComment(false); };
  const [kind, setKindState] = useState<AsmBlockKind>(p.kind ?? (p.lib ? (p.lib.kind === 'colours' ? 'table' : ASM_BLOCK_KINDS.find(k => ASM_BLOCK_INFO[k].library === p.lib!.kind) ?? 'sprite') : 'sprite'));
  const info = ASM_BLOCK_INFO[kind];
  // (a table: the library's tables and its colour tables; a bitmap: not a picture in a FLI or interlace mode, which
  // the Templates show)
  const ofKind = useMemo(() => libItems.filter(i => (i.kind === info.library && !i.conv) || (kind === 'table' && i.kind === 'colours')), [libItems, info.library, kind]);
  const [from, setFrom] = useState<From>(p.lib ? 'library' : p.kind === 'text' ? 'typed' : p.kind === 'table' ? 'curve' : 'empty');
  const [libSel, setLibSel] = useState<LibraryItem | null>(startItem);
  // a picture of characters or sprites of the library (gfx-pic.ts): its charset, or its sprites, without the rest, and the
  // layer of its sprites (null: all)
  const [picAlone, setPicAlone] = useState(false);
  const [picLayer, setPicLayer] = useState<number | null>(null);
  const [picked, setPicked] = useState<AsmPickDataResult | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [count, setCount] = useState(String(EMPTY_COUNT[kind]));
  const [name, setName] = useState('');
  const [named, setNamed] = useState(false);
  const [mc, setMc] = useState<boolean | null>(null);
  /** written as .byte lines, a file of the project, or (a curve) the formula the assembler works out, or a block of the
   *  waveform script (a script block; there is none without the project's main file) */
  const curveWritten = () => (lastCurve.written === 'script' && !p.script ? 'bytes' : lastCurve.written);
  const [as, setAs] = useState<'bytes' | 'file' | 'formula' | 'script'>(() => (p.kind === 'table' && !p.lib ? curveWritten() : 'bytes'));
  const [where, setWhere] = useState<'caret' | 'address'>('caret');
  const [addr, setAddr] = useState('');
  // data: how its values are written, the values typed, a sequence
  const [shape, setShapeState] = useState<AsmDataAs>('bytes');
  const [valuesText, setValuesText] = useState('');
  const [seq, setSeq] = useState({ first: '$0400', step: '40', count: '25' });
  // text: what is typed, its characters, how each text ends, what a new line is
  const [typed, setTyped] = useState('');
  const [enc, setEnc] = useState(lastText.enc);
  const [mixed, setMixed] = useState(lastText.mixed);
  const [textEnd, setTextEnd] = useState(lastText.end);
  const [breaks, setBreaks] = useState(lastText.breaks);
  // a table's curve; a fill's value
  const [curve, setCurveState] = useState(() => ({ ...lastCurve }));
  const setCurve = (c: Partial<typeof curve>) => setCurveState(x => ({ ...x, ...c }));
  const [fillValue, setFillValue] = useState('$00');
  // a colour table: its colours and what is done to them
  const [colorTab, setColorTab] = useState<ColorTable>(() => ({ ...lastColors.table, colors: [...lastColors.table.colors] }));
  const changeColors = (t: Partial<ColorTable>) => setColorTab(x => ({ ...x, ...t }));
  // the script that makes the block (none: the bytes chosen): `gfx` the graphics it is, `made` what it is to a script (a
  // block of words is one whether it is data or a table). Low and high bytes are two tables, which no script makes as one
  const gfx = GFX_OF[kind] ?? null;
  // (a colour table is bytes)
  const shapeNow: AsmDataAs = kind === 'table' && from === 'colors' ? 'bytes' : shape;
  const made: AsmMadeKind | null = gfx ?? (kind === 'data' || kind === 'table' ? (shapeNow === 'words' ? 'words' : shapeNow === 'lohi' ? null : kind) : (kind as 'music' | 'text' | 'fill'));
  const [gfxKey, setGfxKey] = useState<string | null>(null);
  /** the scripts that can make the kind of block: the templates to start from (the animations), the project's and the
   *  library's scripts that make it, a new one (none without the project's main file: what a script makes is checked in
   *  it). Music only by those that are given it: a script that makes its own says no address, init and play */
  const gfxChoices = useMemo((): GfxChoice[] => {
    if (!made || !p.script) return [];
    const own = p.script.scripts.filter(s => gfxScriptFits(s, made)).map((s): GfxChoice => {
      const code = s.code === 'py' ? 'py' : 'js', spec = scriptBlockSpec(s.source, code), key = `script:${s.name}`;
      return { key, pick: { kind: 'script', name: s.name }, title: s.name, about: spec.about, mover: !!gfxSourceInput(spec, made), moves: gfxScriptMoves(s, made), code, from: s.from, name: s.name, base: s.name, source: s.source, row: { ...ownPick(s, scriptPickInfo(s)), key } };
    });
    const fresh = (['js', 'py'] as const).map((code): GfxChoice => {
      const t = isBlockGfx(made) ? gfxScriptStarter(made, code) : dataScriptStarter(made, code);
      return { key: `new:${code}`, pick: { kind: 'new', code }, title: `A new script · ${codeWord(code)}`, about: `${t.about}: a script to start from, which goes in the project's scripts (${t.name}) to write as you like`, mover: !isBlockGfx(made), moves: false, code, from: 'new', name: t.name, base: made === 'char' ? 'charset' : made, source: t.source, row: null };
    });
    return [...gfxTemplates(made), ...own, ...fresh].filter(c => made !== 'music' || c.mover);
  }, [made, p.script]);
  const gfxPicked = gfxKey ? gfxChoices.find(c => c.key === gfxKey) ?? null : null;
  /** the script's inputs as typed (empty: the script's own value, which its field shows in grey) */
  const [gfxIns, setGfxIns] = useState<Record<string, string>>({});
  /** the scripts that go on with what it made, in series (the Inspector's Then), each with its inputs as typed */
  const [gfxThen, setGfxThen] = useState<{ key: string; ins: Record<string, string> }[]>([]);
  // (no script: no series; another script in its place: the ones after it stay, as in the Inspector)
  const chooseGfx = (key: string | null) => { setGfxKey(key); setGfxIns({}); if (!key) setGfxThen([]); };
  /** a script that draws its own graphics or makes its own values: the block's bytes are what it makes (nothing to
   *  choose); one that moves the ones it is given moves the block's (graphics: from the library, a file, or none: its
   *  own; data: whatever the block is given below) */
  const drawer = !!gfxPicked && !gfxPicked.mover;
  // a table or data of bytes whose bytes are the C64's colours (the Inspector's Colours: the mark's word colours)
  const [colours, setColours] = useState(false);
  const textEnc: TextEncoding = `${enc}${mixed ? '-mixed' : ''}`;
  const isData = isTabular(kind), isText = kind === 'text', isFill = kind === 'fill', isCurve = kind === 'table' && from === 'curve' && !drawer, isColors = kind === 'table' && from === 'colors' && !drawer;
  /** where the bytes come from as the block goes in (a script that draws its own: an empty block, which it fills) */
  const fromNow: From = drawer ? 'empty' : from;
  const shapeInfo = SHAPES.find(s => s.id === shapeNow)!;
  /** a new block's name: a table of bytes is a table, words and low/high tables as data's are named */
  const tabName = kind === 'table' && shapeNow === 'bytes' ? 'table' : shapeInfo.name;

  const setKind = (k: AsmBlockKind) => {
    setIsScript(false); setIsComment(false);
    setKindState(k); setLibSel(null); setPicked(null); setPickError(null); setCount(String(EMPTY_COUNT[k])); setMc(null);
    // (the scripts are another kind's: none is chosen)
    chooseGfx(null);
    setFrom(f => (k === 'text' ? 'typed' : k === 'table' ? (f === 'empty' || f === 'library' ? 'curve' : f) : k === 'music' ? (f === 'file' ? 'file' : 'library') : (f === 'typed' || f === 'sequence') && k !== 'data' ? 'empty' : f === 'curve' || f === 'colors' ? 'empty' : f === 'library' && !ASM_BLOCK_INFO[k].library ? 'empty' : f));
    setAs(k === 'bitmap' || k === 'music' ? 'file' : k === 'table' ? curveWritten() : 'bytes');
  };
  /** (low/high tables are written in the source: a file has its bytes in another order) */
  const setShape = (s: AsmDataAs) => { setShapeState(s); if (s === 'lohi') setFrom(f => (f === 'file' ? 'empty' : f)); };
  useEffect(() => { if (p.lib) setAs(kind === 'bitmap' || kind === 'music' ? 'file' : 'bytes'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** an item of the library chosen: a table is written as the library says it is (bytes, words, low/high tables), a
   *  colour table marked as colours, in lines of its rows */
  const chooseLib = (i: LibraryItem) => {
    setLibSel(i); setPicLayer(null);
    if (!isLibraryTable(i.kind)) return;
    const b = libraryTableBlock(i);
    setShapeState(b.as ?? 'bytes'); setColours(!!b.colours);
    if (b.as === 'lohi') setAs('bytes');
  };
  // (the item the dialog was opened with, as soon as the library is read)
  const begun = useRef(false);
  useEffect(() => { if (startItem && !begun.current) { begun.current = true; chooseLib(startItem); } }, [startItem]); // eslint-disable-line react-hooks/exhaustive-deps
  /** a colour table of the library chosen: its rows, a frame each */
  const libRows = useMemo(() => (kind === 'table' && fromNow === 'library' && libSel?.kind === 'colours' ? libraryColourRows(libSel) : null), [kind, fromNow, libSel]);
  /** those colours in the dialog's editor (Colours), to change or animate */
  const editLibColours = () => {
    if (!libRows || !libSel) return;
    setColorTab({ ...COLOR_TABLE_DEFAULTS, colors: libRows[0].slice(0, STRIP_MAX), nibble: libSel.data.some(v => v >> 4) && libSel.data.every(v => !(v & 15)) ? 'high' : COLOR_TABLE_DEFAULTS.nibble });
    setFrom('colors'); setAs(p.script ? lastColors.written : 'bytes');
  };

  /** the curve the fields say (a number not typed yet: NaN, which asmCurve says) */
  const curveNow = useMemo((): AsmCurve => {
    const int = (s: string) => { const v = asmNumber(s); return v == null ? NaN : v; };
    return { shape: curve.shape, count: /^\s*\d+\s*$/.test(curve.count) ? Number(curve.count) : NaN, low: int(curve.low), high: int(curve.high), waves: /^\s*\d+(\.\d+)?\s*$/.test(curve.waves) ? Number(curve.waves) : NaN };
  }, [curve]);

  /** the picture of characters or sprites that goes in, and what of it: a script that makes or moves the block's graphics
   *  has them alone, a charset or sprites as any other */
  const pic = useMemo((): { of: GfxPic; parts: GfxPicParts } | null => (fromNow === 'library' && !gfxPicked && libSel?.pic ? { of: libSel.pic, parts: { layer: picLayer, alone: picAlone } } : null), [fromNow, gfxPicked, libSel, picLayer, picAlone]);
  /** the block's bytes, what they are, and where a file of them is (or why there are none yet) */
  const srcMade = useMemo((): { bytes: Uint8Array; picture?: boolean; mc?: boolean; label: string; inside?: { path: string; offset: number }; fileName?: string; what: string; values?: string[]; note?: string; texts?: Uint8Array[]; raw?: number[]; colorFrames?: number[][]; auto?: number } | { problem: string } | null => {
    // (a script that makes its own: a byte, a character, till it has run)
    if (drawer && kind === 'fill') return { bytes: new Uint8Array(1), label: 'fill', what: 'a fill' };
    if (drawer && kind === 'text') return { bytes: Uint8Array.of(0x20), texts: [Uint8Array.of(0x20)], label: 'text', what: 'typed' };
    if (kind === 'fill') {
      const n = /^\s*\d+\s*$/.test(count) ? Number(count) : NaN, v = asmNumber(fillValue);
      if (!(n >= 1 && n <= 0x10000)) return { problem: 'a fill has 1 to 65536 bytes' };
      if (v == null || v < 0 || v > 0xff) return { problem: 'the value: a byte, $00-$ff (0-255)' };
      return { bytes: new Uint8Array(n).fill(v), label: 'fill', what: 'a fill' };
    }
    if (isCurve) {
      const c = curveNow;
      if (Number.isNaN(c.count)) return { problem: 'the values: how many, a number' };
      if (Number.isNaN(c.low) || Number.isNaN(c.high)) return { problem: 'the lowest and the highest value: numbers (0, 255, $ff, -64)' };
      if (Number.isNaN(c.waves)) return { problem: 'the waves: a number (1, 2, 0.5)' };
      const r = asmCurve(c, shape, p.lang);
      if ('problem' in r) return r;
      return { bytes: r.bytes, values: r.values, note: r.note, label: c.shape, what: 'a curve', raw: r.values.map(v => parseInt(v.slice(1), 16)) };
    }
    if (isColors) {
      // the table, or its frames one after the other (an effect), each colour in its byte as the nibble says
      const r = colorTableFrames(colorTab);
      if ('problem' in r) return r;
      const shown = colorTab.effect === 'none' ? r.frames.slice(0, 1) : r.frames, size = r.frames[0].length;
      const flat = shown.flat().map(c => colorByte(c, colorTab.nibble));
      return {
        bytes: Uint8Array.from(flat), values: flat.map(v => `$${h2(v)}`), label: 'colors', what: 'colours', colorFrames: r.frames, auto: r.auto,
        note: colorTab.effect === 'none' ? `colours: ${size} colour${size === 1 ? '' : 's'}` : `colours: ${shown.length} frames of ${EFFECT_INFO[colorTab.effect].label.toLowerCase()}, ${size} colour${size === 1 ? '' : 's'} a frame, a frame a line`,
      };
    }
    if (kind === 'text') {
      // the text typed: each line a text (or one text with RETURN between its lines), with its end
      const r = asmTypedTexts(typed, textEnc, breaks);
      if (r.bad.length) return { problem: `${r.bad.slice(0, 6).map(c => (c === '\t' ? 'a tab' : `"${c}"`)).join(', ')}${r.bad.length > 6 ? ' …' : ''}: ${r.bad.length === 1 ? 'not a character' : 'not characters'} of ${TEXT_ENCODINGS[textEnc].label}` };
      if (!r.texts.some(t => t.length)) return null;
      const why = asmTextProblem(r.texts, textEnd, textEnc);
      return why ? { problem: why } : { bytes: asmTextBytes(r.texts, textEnd), texts: r.texts, label: 'text', what: 'typed' };
    }
    if (isTabular(kind) && fromNow === 'typed') {
      const r = asmValues(valuesText, shape);
      if ('problem' in r) return r;
      return r.values.length ? { bytes: new Uint8Array(r.values.length * (shape === 'bytes' ? 1 : 2)), values: r.values, label: tabName, what: 'typed' } : null;
    }
    if (isTabular(kind) && fromNow === 'sequence') {
      const first = asmNumber(seq.first), step = asmNumber(seq.step), n = /^\d+$/.test(seq.count.trim()) ? Number(seq.count) : NaN;
      if (first == null || first < 0) return { problem: 'the first value: a number ($0400, 1024)' };
      if (step == null) return { problem: 'the step: a number (40, $28, -1)' };
      const r = asmSequence(first, step, n, shape);
      if ('problem' in r) return r;
      const hex = /^\s*\$/.test(seq.first), v = (x: number) => (hex ? `$${x.toString(16).padStart(shape === 'bytes' ? 2 : 4, '0')}` : String(x));
      return { bytes: new Uint8Array(n * (shape === 'bytes' ? 1 : 2)), values: r.values, note: `${v(first)} ${step < 0 ? '-' : '+'} ${Math.abs(step)} * i, i = 0-${n - 1}`, label: tabName, what: 'a sequence' };
    }
    if (fromNow === 'library') {
      if (!libSel) return null;
      return { bytes: pic ? gfxPicBytes(pic.of, pic.parts) : libSel.data, picture: kind === 'bitmap', mc: libSel.mc, label: libraryLabel(libSel.name), fileName: libSel.file, what: `${libSel.name} from the library` };
    }
    if (fromNow === 'file') {
      if (!picked) return null;
      const r = asmBlockBytes(kind, picked.name, picked.bytes);
      if ('problem' in r) return r;
      // a file in the project's folder is imported where it is (a picture only as a Koala file, or raw)
      const inPlace = picked.inside && (kind !== 'bitmap' || !r.picture || r.koala);
      return { bytes: r.bytes, picture: r.picture, mc: r.mc, label: asmLabel(picked.name.replace(/\.[^.]*$/, '')), fileName: picked.name, ...(inPlace ? { inside: { path: picked.inside!, offset: r.offset } } : {}), what: picked.name };
    }
    const n = Math.max(1, Math.min(kind === 'charset' ? 256 : kind === 'sprite' ? 256 : 0x10000, Number(count) || 0));
    if (kind === 'music') return null;
    const len = kind === 'sprite' ? n * 64 : kind === 'charset' ? n * 8 : kind === 'bitmap' ? 8000 : kind === 'screen' ? 1000 : shapeNow === 'bytes' ? n : Math.min(n * 2, 0x10000);
    return { bytes: new Uint8Array(len).fill(kind === 'screen' ? 0x20 : 0), label: kind === 'sprite' ? 'sprite' : kind === 'charset' ? 'charset' : kind === 'bitmap' ? 'bitmap' : kind === 'screen' ? 'screen' : tabName, what: 'empty' };
  }, [from, fromNow, drawer, isCurve, isColors, shapeNow, libSel, picked, kind, count, shape, tabName, valuesText, seq, typed, textEnc, textEnd, breaks, fillValue, curveNow, p.lang, colorTab, pic]);
  // music moved to another place than the one it is made for (AsmMusicPlace): its bytes are then the moved tune's, a copy
  // of its own
  const [moving, setMoving] = useState(false), tune = kind === 'music' && srcMade && !('problem' in srcMade) ? srcMade : null;
  /** the kinds that Move… moves, whose place Insert at… chooses (`moving`: its window is open) */
  const placed = kind === 'music' || isAsmGfxKind(kind), atButton = useRef<HTMLButtonElement>(null);
  const { parts: memory, shown: banks } = useMemo(() => programMemory(placed ? p.script?.world : null, p.lang), [placed]); // eslint-disable-line react-hooks/exhaustive-deps
  const place = useMusicPlace(tune?.bytes ?? null, memory, moving), away = moving && !!tune && !!place && place.to !== place.from;
  useEffect(() => setMoving(false), [kind]);
  /** what the music would lie over where it is made for */
  const inWay = useMemo(() => {
    if (!tune) return null;
    try { const s = parsePsid(tune.bytes), end = s.location + s.size; return memory.find(m => m.kind !== 'used' && m.start < end && m.end > s.location) ?? null; } catch { return null; }
  }, [tune, memory]);
  const src = useMemo(() => {
    if (!away || !srcMade || 'problem' in srcMade || !place?.moved) return srcMade;
    const { inside: _was, ...rest } = srcMade;
    return { ...rest, bytes: place.moved.sid };
  }, [srcMade, away, place?.moved]);
  const ok = src && !('problem' in src) ? src : null;
  /** the type a new script has the block's data as (asmDataShape: a text as a text, words as words), from its bytes */
  const dataShape = useMemo(() => (made && !isBlockGfx(made) ? asmDataShape(made, textEnc, kind === 'music' ? null : ok?.bytes ?? null) : null), [made, textEnc, kind, ok]);
  /** the script chosen (a new one for a block that is no graphics: written for its data as it is now) */
  const gfxNow = useMemo((): GfxChoice | null => (gfxPicked?.from === 'new' && made && !isBlockGfx(made) && dataShape ? { ...gfxPicked, source: dataScriptStarter(made, gfxPicked.code, dataShape).source } : gfxPicked), [gfxPicked, made, dataShape]);
  const gfxSteps = useMemo(() => (gfxNow ? gfxThen.flatMap(t => { const c = gfxChoices.find(x => x.key === t.key); return c ? [{ c, ins: t.ins }] : []; }) : []), [gfxNow, gfxThen, gfxChoices]);
  /** the scripts' inputs as their block will read them (scriptBlockPrepare: a number, arithmetic, a name of the program,
   *  a table of the source by its label): a row each, and those given, which the block's head writes. A script that
   *  moves what it is given gets the block's own (graphics with their multicolour): those are not fields. In series (asmGfxSeries, as the
   *  Inspector wires it) each script after the first takes what the ones before it made: `then` its steps as the
   *  block's job has them, `thenRows` their inputs. */
  const gfxPrep = useMemo(() => {
    if (!gfxNow || !made || !p.script) return null;
    const h = p.script, s0: BlockScript = { name: gfxNow.name, source: gfxNow.source, code: gfxNow.code }, src = gfxSourceInput(scriptBlockSpec(gfxNow.source, gfxNow.code), made);
    const hide = new Set<string>(gfxNow.mover ? [src?.name ?? '', ...(gfx ? ['multicolor'] : [])] : []);
    const ins = typedIns(gfxNow, gfxIns, hide);
    const steps = gfxSteps.map(x => ({ script: { name: x.c.name, source: x.c.source, code: x.c.code } as BlockScript, ins: typedIns(x.c, x.ins) }));
    const read = (then: readonly BlockStep[]) => scriptBlockPrepare({ world: h.world, file: h.file, text: h.text, block: null, at: h.at, script: s0, ins, outs: {}, ...(then.length ? { then } : {}) });
    const none = { rows: [] as BlockInputInfo[], then: [] as BlockStep[], thenRows: [] as BlockInputInfo[][], ins, steps, problem: null as string | null };
    try {
      const c = steps.length ? asmGfxSeries(NO_BLOCK, h.world, made, [{ script: s0, ins }, ...steps], null) : null;
      // (a series that cannot be wired: the first script's inputs are still shown, and what is wrong is said)
      if (c && 'problem' in c) return { ...none, rows: read([]).info.filter(i => !hide.has(i.name)), problem: c.problem };
      const then = c ? c.then : [], prep = read(then);
      return { ...none, rows: prep.info.filter(i => !hide.has(i.name)), then, thenRows: (prep.then ?? []).map(x => x.info) };
    } catch (e) { return { ...none, problem: errorText(e) }; }
  }, [gfxNow, gfx, made, p.script, gfxIns, gfxSteps]);
  /** the first input that cannot be read, of any of the scripts */
  const gfxInProblem = gfxPrep ? [...gfxPrep.rows, ...gfxPrep.thenRows.flat()].find(i => i.problem)?.problem ?? null : null;
  /** the rows of the window a script is chosen in: those that make the kind of block, and those that can go on with
   *  what a script before them made (the Inspector's lists: AssemblerView's scriptNow; data of a kind is numbers, words
   *  or texts, and only the scripts that take what the ones chosen give are there) */
  const gfxRows = useMemo(() => {
    const chain = made && !isBlockGfx(made) && gfxNow ? [gfxNow, ...gfxSteps.map(x => x.c)].map(c => scriptBlockSpec(c.source, c.code)) : null;
    return { first: gfxChoices.flatMap(c => (c.row ? [c.row] : [])), movers: gfxChoices.flatMap(c => (c.row && c.moves && (!chain || blockTakesFrom(chain, scriptBlockSpec(c.source, c.code))) ? [c.row] : [])) };
  }, [gfxChoices, gfxNow, gfxSteps, made]);
  const sid = useMemo(() => { if (kind !== 'music' || !ok) return null; try { return parsePsid(ok.bytes); } catch { return null; } }, [kind, ok]);

  // the label: the source's own name until one is typed, another than the program's (low/high tables: the two tables')
  const lohi = isData && shapeNow === 'lohi';
  // (a colour table's block names its constants after it too: name_size, name_count)
  const colorsByScript = isColors && as === 'script' && !!p.script && !gfxNow;
  const taken = (n: string) => (lohi ? [`${n}_lo`, `${n}_hi`] : colorsByScript ? Object.values(colorTableLabels(colorTab.effect, n)) : pic ? gfxPicNames(pic.of, pic.parts, n) : [n]).find(x => p.names.has(x)) ?? null;
  const unique = (base: string) => { let n = base, i = 2; while (taken(n)) n = `${base}_${i++}`; return n; };
  // (a block a script makes is named for what it makes, the animation; one that moves graphics of the library or a file
  //  keeps their name)
  const baseLabel = ok ? (gfxNow && (drawer || (gfx && fromNow === 'empty')) ? asmLabel(gfxNow.base) || ok.label : ok.label) : null;
  useEffect(() => { if (!named) setName(baseLabel ? unique(baseLabel) : ''); }, [baseLabel, lohi, colorsByScript, colorTab.effect === 'none', pic]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawMc = mc ?? ok?.mc ?? false;
  const label = name.trim();
  const labelProblem = !label ? 'a block needs a name' : asmLabel(label) !== label ? 'letters, digits and _ only, not a digit first or a mnemonic' : taken(label) ? (lohi || taken(label) !== label ? `the program has the name ${taken(label)} already` : 'the program has that name already') : null;
  const at = where === 'address' && !placed ? parseAddr(addr) : null;
  const addrProblem = where === 'address' && !placed ? (at == null ? 'an address, $0000-$ffff' : ok && at + ok.bytes.length > 0x10000 ? `${fmtBytes(ok.bytes.length)} from $${h4(at)} go past $ffff` : null) : null;
  const fileOnly = (fromNow === 'library' && !lohi) || fromNow === 'file';
  // (a block a script makes is .byte lines: the script writes them, and the graphics it moves are kept as lines too; the
  // data it is given is kept as it is written here, a file or a curve's formula too. A curve and colours given to a
  // script are values: they are no block of the waveform script or colortable then)
  const asFile = as === 'file' && fileOnly && !(gfx && gfxNow), asFormula = as === 'formula' && isCurve, asScript = as === 'script' && (isCurve || isColors) && !!p.script && !gfxNow;

  // a curve as a block of the waveform script: the project's or the library's script of that name when it is one
  // (the template's inputs and outputs, changed or not), else the template, put in the project when the block goes in
  // (under a name of its own when the project has a script of that name that is another)
  const waveScript = useMemo((): { script: BlockScript; add: boolean; from: 'project' | 'library' | 'template' } | null => {
    if (!p.script) return null;
    const own = p.script.scripts.find(x => x.name.toLowerCase() === WAVEFORM_SCRIPT);
    if (own && waveformFits(own)) return { script: own, add: false, from: own.from };
    return { script: { name: scriptName(p.script.scripts.filter(x => x.from === 'project'), WAVEFORM_SCRIPT), source: WAVE_TEMPLATE.source, code: 'js' }, add: true, from: 'template' };
  }, [p.script]);
  // a colour table as a block of the script colortable: the project's or the library's of that name when it is one,
  // else the template, put in the project when the block goes in
  const colorScript = useMemo((): { script: BlockScript; add: boolean; from: 'project' | 'library' | 'template' } | null => {
    if (!p.script) return null;
    const own = p.script.scripts.find(x => x.name.toLowerCase() === COLORTABLE_SCRIPT);
    if (own && colortableFits(own)) return { script: own, add: false, from: own.from };
    return { script: { name: scriptName(p.script.scripts.filter(x => x.from === 'project'), COLORTABLE_SCRIPT), source: COLORTABLE_JS.source, code: 'js' }, add: true, from: 'template' };
  }, [p.script]);
  /** the script the block calls: the waveform script (a curve) or colortable (colours) */
  const blockScript = isColors ? colorScript : waveScript;
  // the block's job, and its lines as they will be (the curve's values are what the script makes: asmCurve works
  // them out; a colour table's frames colorTableFrames), shown before the script runs
  const wave = useMemo((): { job: ScriptBlockJob; plan: ReturnType<typeof scriptBlockFinish> } | { problem: string } | null => {
    if (!asScript || !blockScript || !p.script || !ok || !label || labelProblem) return null;
    const b = isColors ? asmColorTableBlock(colorTab, label) : asmWaveformBlock(curveNow, shape, label, p.lang);
    if ('problem' in b) return b;
    const h = p.script, job: ScriptBlockJob = { world: h.world, file: h.file, text: h.text, block: null, at: h.at, script: blockScript.script, ins: b.ins, outs: b.outs };
    try { return { job, plan: scriptBlockFinish(job, scriptBlockPrepare(job), b.gives, h.sources, null, true) }; } catch (e) { return { problem: errorText(e) }; }
  }, [asScript, blockScript, isColors, colorTab, p.script, ok, label, labelProblem, curveNow, shape, p.lang]);
  const [busy, setBusy] = useState(false);
  const [runProblem, setRunProblem] = useState<string | null>(null);
  useEffect(() => setRunProblem(null), [wave]);
  const alive = useRef(true);
  // (closed while the preview's script runs: it is stopped)
  useEffect(() => () => { alive.current = false; if (pv.current.going) p.script?.stop(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** the file of the project the block imports: one there already, or a new one (a copy) beside the source (`bytes`,
   *  to write); `whole`: what is in it, for a script that is given the block's data */
  const filePlan = useMemo((): { path: string; bytes: Uint8Array | null; offset: number; whole: Uint8Array | null } | null => {
    if (!ok || !asFile) return null;
    if (ok.inside) return { path: ok.inside.path, bytes: null, offset: ok.inside.offset, whole: picked?.bytes ?? null };
    const base = asmLabel(label || ok.label);
    const koala = kind === 'bitmap' && ok.picture && drawMc;
    const ext = koala ? 'kla' : pic && !pic.parts.alone ? 'bin' : info.ext, data = koala ? writePicture('koala', pictureFromData(ok.bytes, true)) : ok.bytes;
    const folder = [dirOf(p.source), info.folder].filter(Boolean).join('/');
    let path = `${folder}/${base}.${ext}`, i = 2;
    while (p.paths.has(path)) path = `${folder}/${base}_${i++}.${ext}`;
    return { path, bytes: data, offset: koala ? 2 : 0, whole: data };
  }, [ok, picked, asFile, label, kind, drawMc, info, p.source, p.paths, pic]);

  /** Colours can be ticked: data or a table of bytes that is no curve and no colour table (that one says it itself) */
  const coloursCan = isData && shapeNow === 'bytes' && !isColors && !isCurve, coloursOn = coloursCan && colours;
  const req = useMemo((): AsmBlockRequest | null => {
    if (!ok || !label) return null;
    return {
      kind, lang: p.lang, name: label, bytes: ok.bytes, picture: !!ok.picture, ...(pic ? { pic } : {}), mc: info.mc ? drawMc : null, at: kind === 'music' ? null : at,
      file: filePlan ? { path: relPath(dirOf(p.source), filePlan.path), offset: filePlan.offset } : null,
      ...(isTabular(kind) ? { as: shapeNow, values: ok.values ?? null, note: ok.note ?? null } : {}),
      // (a colour table's frames a line each, 64 colours a line at most)
      ...(isColors && ok.colorFrames ? { per: Math.min(64, ok.colorFrames[0].length), colours: ok.colorFrames[0].length }
        : coloursOn ? (libRows ? { per: Math.min(64, libRows[0].length), colours: libRows[0].length } : { colours: true as const }) : {}),
      ...(asFormula ? { formula: curveNow } : {}),
      ...(kind === 'text' ? { enc: textEnc, end: textEnd, texts: ok.texts ?? null, encBefore: p.encBefore ?? null } : {}),
    };
  }, [ok, label, kind, p.lang, info.mc, drawMc, at, filePlan, p.source, shapeNow, textEnc, textEnd, p.encBefore, asFormula, curveNow, isColors, coloursOn, libRows, pic]);
  const text = useMemo(() => { if (!req) return null; try { return asmBlockText(req); } catch (e) { return { problem: errorText(e) }; } }, [req]);
  // the frames the chosen script makes, before the block is in the source: the script run with the inputs as they are
  // read (a moment after the last key, as the block's run gives them), one that moves graphics given the block's bytes
  // (those drawn: none, its own) and their multicolour, and what it gives drawn by the Inspector's player. A block that
  // is no graphics is put in a copy of the source with its scripts (core asmDataPut): what is shown are the lines it will
  // have, and what it is given is what it will be given there
  const pvWant = useMemo(() => {
    if (!gfxNow || !made || !p.script || !gfxPrep || gfxPrep.problem || gfxInProblem) return null;
    if (!isBlockGfx(made)) {
      if (!text || !('text' in text) || labelProblem || addrProblem) return null;
      const bins: Vfs = filePlan?.whole ? { [filePlan.path]: filePlan.whole } : {};
      return { choice: gfxNow, gfx: null, ins: gfxPrep.ins, then: gfxPrep.then, source: null, data: { lines: text.text, steps: gfxPrep.steps as AsmGfxStep[], bins, sum: filePlan?.whole ? bytesSum(filePlan.whole) : '' } };
    }
    const source = gfxNow.mover && ok && ok.bytes.some(v => v) ? { bytes: ok.bytes, mc: drawMc } : null;
    return { choice: gfxNow, gfx: made, ins: gfxPrep.ins, then: gfxPrep.then, source, data: null };
  }, [gfxNow, made, p.script, gfxPrep, gfxInProblem, ok, drawMc, text, labelProblem, addrProblem, filePlan]);
  /** the scripts chosen, as a key: the preview shown is theirs (not that of ones chosen before, while it runs) */
  const gfxChain = gfxNow ? [gfxNow.key, ...gfxSteps.map(x => x.c.key)].join('>') : null;
  // (what it is run with, as a key: the props are new objects each time the Assembler draws, the key only when a value
  // changes; the bytes moved by their FNV-1a sum)
  const pvKey = pvWant ? [gfxChain, JSON.stringify(pvWant.ins), pvWant.source ? `${pvWant.source.mc}:${bytesSum(pvWant.source.bytes)}` : '', JSON.stringify(pvWant.then.map(t => [t.ins, t.takes])), ...(pvWant.data ? [pvWant.choice.source, pvWant.data.lines, pvWant.data.sum] : [])].join('|') : null;
  /** what the last run for the preview gave (`key`: the script's), and whether one is running */
  type Preview = { key: string; gives: GfxScriptGives; said: string | null; ran: AsmPreviewRan | null } | { key: string; data: AsmDataGives; said: string | null; ran: AsmPreviewRan | null } | { key: string; problem: string };
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pvBusy, setPvBusy] = useState(false);
  // (`key`: what is wanted now, `running`: what the run going on is for, `last`: the last run and what it was for)
  const pv = useRef<{ want: typeof pvWant; key: string | null; running: string | null; going: Promise<void> | null; last: { k: string | null; r: Preview } | null; inserting: boolean; chain: string | null }>({ want: null, key: null, chain: null, running: null, going: null, last: null, inserting: false });
  /** one run for the preview: what the script gives, or why it gives nothing */
  const previewRun = async (w: NonNullable<typeof pvWant>, key: string): Promise<Preview> => {
    const h = p.script!, s: BlockScript = { name: w.choice.name, source: w.choice.source, code: w.choice.code };
    if (w.data || !w.gfx) {
      if (!w.data) return { key, problem: 'there is nothing to give it' };
      try {
        const put = asmDataPut({ text: h.text, file: h.file, at: h.at, lines: w.data.lines }, s, h.world, { ...h.sources, vfs: { ...h.sources.vfs, ...w.data.bins } }, w.ins, w.data.steps);
        if ('problem' in put) return { key, problem: put.problem };
        let said: string | null = null, ran: AsmPreviewRan | null = null;
        const g = await asmDataGives(put, async (inputs, prep, step) => {
          const room = prep.room?.bytes ?? null, x = await h.run(step.script, inputs, step.outputs, room), k = step.of === 1 ? blockRunKey(s, inputs, room) : null;
          said = x.prints?.find(t => t.trim())?.trim() ?? said;
          ran = k ? { key: k, result: x } : null;
          return x;
        });
        return 'problem' in g ? { key, problem: g.problem } : { key, data: g, said, ran };
      } catch (e) { return { key, problem: errorText(e) }; }
    }
    const spec = scriptBlockSpec(s.source, s.code), last = w.then.length ? w.then[w.then.length - 1].script : s, lastSpec = w.then.length ? scriptBlockSpec(last.source, last.code) : spec;
    if (!gfxOutputs(lastSpec, w.gfx).length) return { key, problem: `the script ${w.then.length ? `${last.name} ` : ''}makes no ${BLOCK_GFX[w.gfx].many}` };
    // (every output of the last script: its count, colour RAM and colour cycle are drawn with its graphics)
    const job: ScriptBlockJob = { world: h.world, file: h.file, text: h.text, block: null, at: h.at, script: s, ins: w.ins, outs: Object.fromEntries(lastSpec.outputs.map(o => [o.name, `mimir_preview_${o.name}`])), ...(w.then.length ? { then: w.then } : {}) };
    try {
      const prep = scriptBlockPrepare(job);
      if (prep.problems.length) return { key, problem: prep.problems[0] };
      const from = gfxSourceInput(spec, w.gfx);
      /** the graphics the first script moves: the block's own, and their multicolour */
      const given = (inputs: Record<string, unknown>) => {
        if (!w.source || !from) return;
        inputs[from.name] = gfxSourceValue(from, w.gfx, w.source.bytes);
        if (w.source.mc && spec.inputs.some(i => i.name === 'multicolor' && i.type.kind === 'num' && i.type.of === 'bool')) inputs.multicolor = true;
      };
      if (w.then.length) {
        // (in series: each script with what the ones before it made, as the block's run goes)
        const room = [s, ...w.then.map(x => x.script)].some(scriptReadsRoom) ? scriptBlockRoom(job, h.sources) : null;
        let said: string | null = null;
        const r = await scriptBlockSeries(job, { ...prep, room }, async (inputs, pr, step) => {
          if (step.index === 0) given(inputs);
          const x = await h.run(step.script, inputs, step.outputs, pr.room?.bytes ?? null);
          said = x.prints?.find(t => t.trim())?.trim() ?? said;
          return x;
        });
        if (r.problem || !r.block) return { key, problem: r.problem ?? 'the scripts gave nothing' };
        return { key, gives: gfxScriptGives(lastSpec, w.gfx, r.block.outputs, r.inputs ?? {}), said, ran: null };
      }
      const inputs = { ...prep.inputs };
      given(inputs);
      const room = scriptReadsRoom(s) ? scriptBlockRoom(job, h.sources)?.bytes ?? null : null;
      const r = await h.run(s, inputs, spec.outputs.map(o => o.name), room);
      if (r.problem || !r.block) return { key, problem: r.problem ?? 'the script gave nothing' };
      const runKey = blockRunKey(s, inputs, room);
      return { key, gives: gfxScriptGives(spec, w.gfx, r.block.outputs, inputs), said: r.prints?.find(x => x.trim())?.trim() ?? null, ran: runKey ? { key: runKey, result: r } : null };
    } catch (e) { return { key, problem: errorText(e) }; }
  };
  /** the preview's runs one at a time: when the inputs change while one runs, the next runs with them when it is done */
  const previewPump = () => {
    if (pv.current.going) return;
    setPvBusy(true);
    pv.current.going = (async () => {
      while (alive.current) {
        const w = pv.current.want, k = pv.current.key, chain = pv.current.chain;
        if (!w || !chain) return;
        pv.current.running = k;
        const r = await previewRun(w, chain);
        pv.current.running = null; pv.current.last = { k, r };
        if (!alive.current) return;
        if (pv.current.key === k) { setPreview(r); return; }
      }
    })().finally(() => { pv.current.going = null; if (alive.current) setPvBusy(false); });
  };
  /** the preview of the script chosen now (not one chosen before, while it runs) */
  const pvShown = preview && gfxChain && preview.key === gfxChain ? preview : null;
  useEffect(() => {
    pv.current.want = pvWant; pv.current.key = pvKey; pv.current.chain = gfxChain;
    if (!pvWant) { setPreview(null); return; }
    const t = setTimeout(previewPump, 300);
    return () => clearTimeout(t);
  }, [pvKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** the bytes graphics take where they go: what a script makes when it has made it, a picture with its screen and colours */
  const placeSize = gfxNow && gfx && preview && 'gives' in preview && preview.key === gfxChain && preview.gives.bytes.length ? preview.gives.bytes.length : ok?.picture ? (drawMc ? 10000 : 9000) : ok?.bytes.length ?? 0;
  /** those of them the VIC reads: not the screen and the colours after a picture's charset or sprites */
  const vicSize = pic ? gfxPicBytes(pic.of, { ...pic.parts, alone: true }).length : placeSize;

  // Insert at…: the program with the block at the place that is chosen
  const waits = !!gfxNow && gfx != null && !!pvWant && !pvShown;
  /** the graphics a script moves are kept right after what it makes of them */
  const keeps = gfxNow?.mover && gfx && ok?.bytes.some(v => v !== (kind === 'screen' ? 0x20 : 0)) ? ok.bytes.length : 0;
  const textAt = (to: number) => (kind === 'music' || !req ? text : asmBlockText({ ...req, at: to }));
  /** a picture's screen and colours: right after its bitmap or charset, or the screen at an address of its own */
  const picBytes = Math.min(vicSize, kind === 'bitmap' ? 8000 : vicSize);
  const pictureAt = (to: number) => { const b = gfx && !gfxNow ? textAt(to) : null; return b && 'text' in b ? asmPictureIn(b.text, label, kind as AsmGfxKind, to, picBytes) : null; };
  const planAt = (to: number, screenTo: number | null): ReturnType<typeof asmInsertAt> => {
    const none = { text: '', kept: null, shown: false, unchecked: null, problem: null }, b = textAt(to), h = p.script, c = h?.world.check;
    if (!b || !('text' in b)) return { ...none, problem: b?.problem ?? 'There are no lines to put in' };
    const after = keeps ? memory.find(m => m.kind !== 'used' && m.start < to + placeSize + keeps && m.end > to + placeSize) : null;
    if (after) return { ...none, problem: `The ${BLOCK_GFX[gfx!].many} the script moves are kept right after what it makes, ${fmtBytes(keeps)}: ${partText(after)} is there` };
    if (!h || !c) return { ...none, text: screenTo != null ? asmPictureApart(b.text, label, screenTo, to + picBytes, p.lang) : b.text, unchecked: 'it has no main file' };
    return asmInsertAt({ vfs: { ...h.sources.vfs, ...(filePlan?.whole ? { [filePlan.path]: filePlan.whole } : {}) }, main: h.sources.main, lang: p.lang, args: h.sources.args, check: c, file: h.file, at: h.at, text: screenTo != null ? asmPictureApart(b.text, label, screenTo, to + picBytes, p.lang) : b.text, kind: kind as AsmGfxKind | 'music', to, size: kind === 'music' ? null : placeSize });
  };
  const closeAt = () => { setMoving(false); requestAnimationFrame(() => atButton.current?.focus()); };

  // (a block of the waveform script: its lines)
  const waveText = wave && 'plan' in wave && wave.plan.ok ? wave.plan.text : null;
  const shown = asScript ? waveText : text && 'text' in text ? text.text : null;
  const lines = shown ? shown.split('\n').length - 1 : 0;
  // (nothing chosen or typed yet: nothing is wrong, there is only nothing to insert)
  const problem = !src ? null : ('problem' in src ? src.problem : null) ?? (asScript ? null : text && 'problem' in text ? text.problem : null) ?? labelProblem ?? (asScript ? null : addrProblem)
    ?? (asScript && wave ? ('problem' in wave ? wave.problem : wave.plan.problems[0] ?? null) : null) ?? (asScript ? runProblem : null)
    // (a block a script makes: an input it cannot read)
    ?? (gfxPrep ? gfxPrep.problem ?? (gfxInProblem ? `the input ${gfxInProblem}` : null) : null);
  const ready = (asScript ? !!waveText && !busy : !!text && 'text' in text) && !problem && (!away || canMove(place?.moved ?? null));
  /** what the block is, in what is said when it goes in */
  const whatWord = () => (isColors || (coloursOn && libRows) ? 'colour table' : isData && shape === 'words' ? (kind === 'table' ? 'table of words' : 'words') : lohi ? 'low/high byte tables' : kind === 'table' ? (isCurve ? `${curveWord(curve.shape)} table` : 'table') : info.label.toLowerCase());

  const pick = async () => {
    setPickError(null);
    if (kind === 'text' || kind === 'fill') return;
    // (a table's file is any file of data)
    try { const r = await kr?.assemblerPickData({ dir: p.dir, kind: kind === 'table' ? 'data' : kind }); if (r) { setPicked(r); setFrom('file'); } }
    catch (e) { setPickError(errorText(e)); }
  };
  const insert = (over?: { text: string; labelLine: number }) => {
    if (asScript) { void insertWave(); return; }
    if (!ready || !text || !('text' in text)) return;
    if (isText) Object.assign(lastText, { enc, mixed, end: textEnd, breaks });
    if (isCurve) Object.assign(lastCurve, curve, { written: asFormula ? 'formula' : 'bytes' });
    if (isColors) Object.assign(lastColors, { table: colorTab, written: 'bytes' });
    const go: AsmBlockInsert = { text: text.text, labelLine: text.labelLine, ...(over ? { ...over, placed: true } : {}), file: filePlan?.bytes ? { path: filePlan.path, bytes: filePlan.bytes } : null, what: `${whatWord()} ${label}`, ...(gfxNow && made ? { script: { gfx: made, pick: gfxNow.pick, ...(dataShape ? { shape: dataShape } : {}), ...(filePlan?.whole ? { reads: { [filePlan.path]: filePlan.whole } } : {}), ins: gfxPrep?.ins ?? {}, ...(gfxPrep?.steps.length ? { then: gfxSteps.map((x, k) => ({ pick: x.c.pick, ins: gfxPrep.steps[k]?.ins ?? {} })) } : {}) } } : {}) };
    // the preview's last run goes with it when it was made with what is chosen and typed now (the block's run checks
    // its key against its own inputs)
    const now = pvKey;
    const send = () => {
      const l = pv.current.last, ran = go.script && now && l && l.k === now && !('problem' in l.r) ? l.r.ran : null;
      p.onInsert(ran && go.script ? { ...go, script: { ...go.script, ran } } : go);
    };
    const going = pv.current.going;
    if (!going) { send(); return; }
    // (the preview's script running: only one script runs at a time, and the block's own run follows. One running with
    // what is there now is waited for and used; one with what was there before is stopped)
    if (pv.current.inserting) return;
    pv.current.inserting = true; pv.current.want = null;
    if (pv.current.running !== now) { pv.current.key = null; p.script?.stop(); }
    void going.then(() => { if (alive.current) send(); });
  };
  /** a curve as a block of the waveform script, a colour table as one of colortable: the script run (the block's run,
   *  as Run again runs it), the template put in the project when it is not there, and the block's lines in the source */
  const insertWave = async () => {
    if (!ready || !wave || !('job' in wave) || !p.script || !blockScript) return;
    const h = p.script, job = wave.job;
    setBusy(true); setRunProblem(null);
    try {
      const { plan } = await scriptBlockRun(job, h.sources, (inputs, prep, step) => h.run(step.script, inputs, step.outputs, prep.room?.bytes ?? null));
      if (!alive.current) return;
      if (!plan.ok) { setRunProblem(plan.problems[0] ?? 'the block could not be written'); return; }
      let done = plan, name = job.script.name;
      if (blockScript.add) {
        // (the project names the copy: should that be another name than the one the block was run with, the block calls it so)
        name = h.addTemplate(isColors ? COLORTABLE_JS : WAVE_TEMPLATE);
        if (name !== job.script.name) done = { ...plan, text: plan.text.replace(/^(\s*(?:\/\/|;)\s*@script )\S+/, (_m, a: string) => `${a}${name}`) };
      }
      if (isColors) Object.assign(lastColors, { table: colorTab, written: 'script' }); else Object.assign(lastCurve, curve, { written: 'script' });
      p.onScriptBlock?.(done, `${whatWord()} of the script ${name}`);
    } catch (e) { if (alive.current) setRunProblem(`the script did not run: ${errorText(e)}`); }
    finally { if (alive.current) setBusy(false); }
  };

  const kinds = (
    <div className="seg wide ab-kinds" role="radiogroup" aria-label="Kind of block">
      {ASM_BLOCK_KINDS.map(k => (
        <button key={k} role="radio" aria-checked={!isScript && !isComment && kind === k} className={cx(!isScript && !isComment && kind === k && 'on')} style={kindStyle(k)} onClick={() => setKind(k)} title={KIND_TITLE[k]}>
          <Icon name={KIND_ICON[k]} size={13} />{ASM_BLOCK_INFO[k].label}</button>
      ))}
      {p.script && <button role="radio" aria-checked={isScript} className={cx(isScript && 'on')} style={kindStyle('script')} onClick={() => setIsScript(true)} title="A block that calls a script (JavaScript or Python) and holds the tables it gave: the script's inputs are given numbers, names or tables of the source, its outputs get labels">
        <Icon name="script" size={13} />Script</button>}
      {p.comment && <button role="radio" aria-checked={isComment} className={cx(isComment && 'on')} style={kindStyle('comment')} onClick={() => { setIsScriptState(false); setIsComment(true); }} title="A comment in a frame, made from a template: a routine's, a file's header, a section … with the date it is made; or a template of your own design">
        <Icon name="comment" size={13} />Comment</button>}
    </div>
  );
  if (isComment && p.comment) return (
    <Modal title="Insert block" onClose={p.onClose} className="asm-block asm-comment-block" wide>
      <AsmCommentPane host={p.comment} kinds={kinds} onInsert={(text, what) => p.onComment?.(text, what)} onClose={p.onClose} />
    </Modal>
  );
  if (isScript && p.script) return (
    <Modal title={p.script.block ? 'Script block' : 'Insert block'} onClose={p.onClose} className="asm-block asm-script-block" wide>
      <AsmScriptBlockPane host={p.script} kinds={p.script.block ? null : kinds} onApply={(plan, what) => p.onScriptBlock?.(plan, what)} onClose={p.onClose} />
    </Modal>
  );
  return (<>
    <Modal title="Insert block" onClose={p.onClose} className="asm-block" wide>
      <div className="modal-body ab-fields" style={kindStyle(kind)}>
        {kinds}
        {!made && p.script && <p className="muted small ab-gfx-said" aria-label="About the script">Low and high bytes are two tables, and a script makes a block of one: choose Bytes or Words to give the block a script (the kind Script has scripts that give both tables).</p>}
        {made && p.script && <div className="ab-script" role="group" aria-label="Made by a script">
          <GfxScriptFields gfx={made} cm={p.lang === '64tass' ? ';' : '//'} typing onEnter={insert} first={gfxRows.first} movers={gfxRows.movers}
            script={gfxNow ? stepOf(gfxNow, gfxPrep?.rows ?? [], gfxIns) : null} then={gfxSteps.map((x, k) => stepOf(x.c, gfxPrep?.thenRows[k] ?? [], x.ins))}
            onScript={row => chooseGfx(row.key)} onNoScript={() => chooseGfx(null)} onNew={code => chooseGfx(`new:${code}`)}
            onThen={(row, step, between) => setGfxThen(t => { const x = { key: row.key, ins: {} }; return step == null ? [...t, x] : between ? [...t.slice(0, step - 1), x, ...t.slice(step - 1)] : t.map((y, k) => (k === step - 1 ? x : y)); })}
            onThenRemove={step => setGfxThen(t => t.filter((_, k) => k !== step - 1))}
            onInput={(step, name, value) => { if (step) setGfxThen(t => t.map((x, k) => (k === step - 1 ? { ...x, ins: { ...x.ins, [name]: value } } : x))); else setGfxIns(x => ({ ...x, [name]: value })); }}
            none={!gfx ? <p className="muted small" aria-label="Without a script">None: the block is {kind === 'music' ? 'the music' : kind === 'text' ? 'the text' : kind === 'fill' ? 'the fill' : `the ${madeWords(made).many}`} chosen below. A script can go on from {kind === 'music' || kind === 'text' || kind === 'fill' ? 'it' : 'them'} (it has {kind === 'music' || kind === 'text' || kind === 'fill' ? 'it' : 'them'} as its input <span className="mono">data</span>, <span className="mono">block.inputs.data</span>){kind === 'music' ? '' : ', or make the block\'s own'}, and others after it in series: as the Inspector's Script has it once the block is in.</p>
              : <p className="muted small" aria-label="About the script">None: the block is the {BLOCK_GFX[gfx].many} chosen below. A script can make them instead, an animation of the templates or one of your own, and others can go on with what it made, in series: as the Inspector's Script has it once the block is in.</p>}
            status={gfxNow && <p className="muted small ab-gfx-said" aria-label="About the script">{gfxNow.about ? `${gfxNow.about.replace(/\.?$/, '.')} ` : ''}
              {gfxNow.from === 'template' ? 'A copy of the template goes in the project\'s scripts. ' : ''}
              {!gfx ? (gfxNow.mover ? <>It is given what the block has below, as its input <span className="mono">{gfxSourceInput(scriptBlockSpec(gfxNow.source, gfxNow.code), made)?.name}</span>; that is kept after the block as <span className="mono">{label || 'name'}_base</span>.</> : <>It makes the block's {madeWords(made).many}, as many as it makes.</>)
                : gfxNow.mover ? <>It moves the {BLOCK_GFX[gfx].many} the block is given below, kept above it as <span className="mono">{label || 'name'}_base</span> (none drawn: its own).</> : <>It makes the block's {BLOCK_GFX[gfx].many}, as many as it makes.</>}
              {gfxPrep && gfxPrep.rows.length > 0 ? ' Its inputs are below: an empty one is the script\'s own value.' : null}</p>}>
          {/* (the player is there before the frames are, a black picture with its buttons off, and the line under it has
              room for two lines: what comes and goes as the script runs does not move the rest of the dialog) */}
          {gfxNow && !gfx && <div className="ab-gfx-preview ab-data-preview" role="group" aria-label="What the script makes">
            {pvShown && 'data' in pvShown && <>
              {kind !== 'music' && seriesBits(pvShown.data.type) && <CurveGraph raw={rawValues(pvShown.data)} bits={seriesBits(pvShown.data.type)!} />}
              <pre className="mono small" aria-label="The lines the script makes">{pvShown.data.lines.slice(0, 10).join('\n')}{pvShown.data.lines.length > 10 ? `\n… ${pvShown.data.lines.length - 10} more` : ''}</pre>
            </>}
            <p className={cx('small ab-gfx-pv-say', pvShown && 'problem' in pvShown && !pvBusy ? 'warn-text' : 'muted')} role="status" aria-label="The preview">
              {pvBusy ? `The ${gfxSteps.length ? 'scripts are' : 'script is'} running${pvShown ? ' with what was changed' : ''}…`
                : !pvWant ? `What ${gfxSteps.length ? 'they make' : 'it makes'} is shown here once ${gfxNow.mover ? 'the block has its ' + (kind === 'music' ? 'music' : madeWords(made).many) + ' and ' : ''}the inputs can be read.`
                : !pvShown ? ''
                : 'problem' in pvShown ? <>It makes nothing yet: {pvShown.problem}. Insert puts the block in all the same, its lines its own until the script runs.</>
                : 'data' in pvShown ? <>It makes {countOf(pvShown.data.bytes.length, 'byte')}: as the block will have them.{pvShown.said ? <> The script says: <i>{pvShown.said}</i></> : null}</> : null}
            </p>
          </div>}
          {gfxNow && gfx && <div className="ab-gfx-preview" role="group" aria-label="What the script makes" data-gfx={gfx}>
            {pvShown && 'gives' in pvShown ? <FramesPlayer key={pvShown.key} gfx={gfx} bytes={pvShown.gives.bytes} count={pvShown.gives.count} cycle={pvShown.gives.cycle} colorram={pvShown.gives.colorram}
              tile={pvShown.gives.tile} look={{ mc: pvShown.gives.mc, colors: gfxNow.mover && fromNow === 'library' ? libSel?.colors ?? LIB_COLORS : LIB_COLORS }} label="The script's frames" one />
              : <FramesPlayer key="none" gfx={gfx} bytes={NO_BYTES} count={0} tile={NO_TILE} look={{ mc: false, colors: LIB_COLORS }} label="The script's frames" one />}
            <p className={cx('small ab-gfx-pv-say', pvShown && 'problem' in pvShown && !pvBusy ? 'warn-text' : 'muted')} role="status" aria-label="The preview">
              {pvBusy ? (pvShown ? `The ${gfxSteps.length ? 'scripts are' : 'script is'} running with what was changed…` : `The ${gfxSteps.length ? 'scripts are' : 'script is'} running for ${gfxSteps.length ? 'their' : 'its'} frames…`)
                : !pvWant ? 'Its frames are shown here once its inputs can be read.'
                : !pvShown ? ''
                : 'problem' in pvShown ? <>It gives no frames: {pvShown.problem}. Insert puts the block in all the same, its lines its own until the script runs.</>
                : !('gives' in pvShown) ? null : <>{pvShown.gives.bytes.length ? <>It makes {pvShown.gives.count != null ? `${pvShown.gives.count} ${pvShown.gives.count === 1 ? 'frame' : 'frames'}, ` : ''}{fmtBytes(pvShown.gives.bytes.length)}{pvShown.gives.colorram?.length ? `, with ${fmtBytes(pvShown.gives.colorram.length)} of colours` : ''}{pvShown.gives.cycle?.length ? `, a colour cycle of ${Math.floor(pvShown.gives.cycle.length / 3)} steps` : ''}: as the block will have them.</> : <>It makes no {BLOCK_GFX[gfx].many}.</>}
                  {pvShown.said ? <> The script says: <i>{pvShown.said}</i></> : null}</>}
            </p>
          </div>}
          </GfxScriptFields>
        </div>}
        {isData && !(kind === 'table' && from === 'colors') && <div className="ab-row" role="radiogroup" aria-label="Its values as">
          <span className="ab-head">As</span>
          {SHAPES.map(s => <label key={s.id} className={cx('check', s.id === 'lohi' && gfxNow && 'muted')} title={s.id === 'lohi' && gfxNow ? 'Two tables: a script makes a block of one (✕ at Script takes it away)' : s.title}><input type="radio" name="ab-shape" disabled={s.id === 'lohi' && !!gfxNow} checked={shape === s.id} onChange={() => setShape(s.id)} /><span>{s.label}</span></label>)}
        </div>}
        {!isText && !isFill && !drawer && <div className="ab-row" role="radiogroup" aria-label="Its bytes">
          <span className="ab-head">Its {kind === 'table' ? 'values' : 'bytes'}</span>
          {kind === 'table' && <label className="check" title="A sine, a cosine, half sines or a triangle: the values worked out from its lowest and highest value and how many waves"><input type="radio" name="ab-from" checked={from === 'curve'} onChange={() => { setFrom('curve'); setAs(curveWritten()); }} /><span>A curve</span></label>}
          {kind === 'table' && <label className="check" title="A colour table: raster bars, a colour wash, colour RAM to cycle, a fade. The colours from the palette or a ramp, and an effect that animates them, played here as they are chosen"><input type="radio" name="ab-from" checked={from === 'colors'} onChange={() => { setFrom('colors'); setAs(p.script ? lastColors.written : 'bytes'); }} /><span>Colours</span></label>}
          {info.library && <label className="check"><input type="radio" name="ab-from" checked={from === 'library'} onChange={() => setFrom('library')} /><span>From the library</span></label>}
          {!lohi && <label className="check"><input type="radio" name="ab-from" checked={from === 'file'} onChange={() => { setFrom('file'); if (!picked) void pick(); }} /><span>From a file…</span></label>}
          {kind !== 'music' && <label className="check"><input type="radio" name="ab-from" checked={from === 'empty'} onChange={() => setFrom('empty')} /><span>{isData ? shapeInfo.empty : 'Empty .byte lines to fill in'}</span></label>}
          {isData && <label className="check" title="Numbers, labels or expressions, written as they are typed"><input type="radio" name="ab-from" checked={from === 'typed'} onChange={() => setFrom('typed')} /><span>Values typed here</span></label>}
          {isData && <label className="check" title="Values counted up from the first: the addresses of a screen's rows are $0400, 40, 25"><input type="radio" name="ab-from" checked={from === 'sequence'} onChange={() => setFrom('sequence')} /><span>A sequence</span></label>}
        </div>}
        {isData && fromNow === 'typed' && <label className="field ab-typed"><span>Values <span className="muted">· numbers ($1000, %1010, 4096), labels or expressions, with commas or spaces between them</span></span>
          <textarea aria-label="Values" className="mono" rows={3} value={valuesText} spellCheck={false} autoFocus placeholder={shape === 'bytes' ? '1, 2, $ff, %1010, <start' : '$0400, irq1, irq2 + 1'}
            onChange={e => setValuesText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) insert(); }} /></label>}
        {isData && fromNow === 'sequence' && <div className="ab-row">
          <label className="gfxv-field small">First<input className="mono ab-num" aria-label="First value" value={seq.first} spellCheck={false} autoFocus onChange={e => setSeq(s => ({ ...s, first: e.target.value }))} /></label>
          <label className="gfxv-field small">Step<input className="mono ab-num" aria-label="Step" value={seq.step} spellCheck={false} onChange={e => setSeq(s => ({ ...s, step: e.target.value }))} /></label>
          <label className="gfxv-field small">Count<input className="mono ab-num" aria-label="Count" value={seq.count} spellCheck={false} onChange={e => setSeq(s => ({ ...s, count: e.target.value.replace(/[^\d]/g, '') }))} /></label>
        </div>}
        {isCurve && <>
          <div className="ab-row" role="radiogroup" aria-label="Curve">
            <span className="ab-head">Curve</span>
            {ASM_CURVE_SHAPES.map(c => <label key={c} className="check" title={SHAPE_LABEL[c].title}><input type="radio" name="ab-curve" checked={curve.shape === c} onChange={() => setCurve({ shape: c })} /><span>{SHAPE_LABEL[c].label}</span></label>)}
          </div>
          <div className="ab-row">
            <label className="gfxv-field small" title="How many values the table has: 256 is a table an 8-bit index goes round">Values<input className="mono ab-num" aria-label="How many values" value={curve.count} spellCheck={false} onChange={e => setCurve({ count: e.target.value.replace(/[^\d]/g, '') })} /></label>
            <label className="gfxv-field small" title="The lowest value of the curve ($10, 16; under 0 the table is signed, each value its two's complement)">Lowest<input className="mono ab-num" aria-label="Lowest value" value={curve.low} spellCheck={false} onChange={e => setCurve({ low: e.target.value })} /></label>
            <label className="gfxv-field small" title="The highest value of the curve">Highest<input className="mono ab-num" aria-label="Highest value" value={curve.high} spellCheck={false} onChange={e => setCurve({ high: e.target.value })} /></label>
            <label className="gfxv-field small" title="How many times the curve goes round in the table: 2 is two waves, 0.5 half of one">Waves<input className="mono ab-num" aria-label="Waves" value={curve.waves} spellCheck={false} onChange={e => setCurve({ waves: e.target.value.replace(/[^\d.]/g, '') })} /></label>
          </div>
        </>}
        {isColors && <ColorTableEditor table={colorTab} onChange={changeColors} auto={ok?.auto ?? null} />}
        {isColors && <ColorFramesPreview frames={ok?.colorFrames ?? []} />}
        {isFill && !drawer && <div className="ab-row">
          <label className="gfxv-field small" title="How many bytes: 1 to 65536">Bytes<input className="mono ab-num" aria-label="How many" value={count} spellCheck={false} autoFocus onChange={e => setCount(e.target.value.replace(/[^\d]/g, ''))} /></label>
          <label className="gfxv-field small" title="The byte each of them is: $00-$ff, 0-255, %00000000">Value<input className="mono ab-num" aria-label="Value" value={fillValue} spellCheck={false} onChange={e => setFillValue(e.target.value)} /></label>
        </div>}
        {isText && !drawer && <>
          <label className="field ab-typed"><span>Text <span className="muted">· as it is shown on the C64{breaks === 'texts' || enc === 'screen' ? '; each line is a text of its own' : ''}</span></span>
            <textarea aria-label="Text" className="mono" rows={3} value={typed} spellCheck={false} autoFocus placeholder="HELLO WORLD"
              onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) insert(); }} /></label>
          <div className="ab-row" role="radiogroup" aria-label="Characters">
            <span className="ab-head">Characters</span>
            <label className="check" title="The bytes the screen's memory has: written straight to the screen ($0400)"><input type="radio" name="ab-enc" checked={enc === 'screen'} onChange={() => setEnc('screen')} /><span>Screen codes</span></label>
            <label className="check" title="The bytes the KERNAL prints: sent to CHROUT ($ffd2)"><input type="radio" name="ab-enc" checked={enc === 'petscii'} onChange={() => setEnc('petscii')} /><span>PETSCII</span></label>
            <label className="check" title="The C64's second character set: lower case letters and capitals. Not ticked: its first, which has capitals only, so a letter typed in either case is that one letter"><input type="checkbox" checked={mixed} onChange={e => setMixed(e.target.checked)} /><span>Lower and upper case</span></label>
          </div>
          <div className="ab-row" role="radiogroup" aria-label="Ends with">
            <span className="ab-head">Ends with</span>
            {ENDS.map(x => <label key={x.id} className="check" title={x.title}><input type="radio" name="ab-end" checked={textEnd === x.id} onChange={() => setTextEnd(x.id)} /><span>{x.label}</span></label>)}
          </div>
          <div className="ab-row" role="radiogroup" aria-label="A new line">
            <span className="ab-head">A new line</span>
            <label className="check" title="Each line typed is a text of its own, with its own end"><input type="radio" name="ab-nl" checked={breaks === 'texts' || enc === 'screen'} onChange={() => setBreaks('texts')} /><span>Starts a text of its own</span></label>
            <label className={cx('check', enc === 'screen' && 'muted')} title={enc === 'screen' ? 'Screen codes have no RETURN: PETSCII has' : 'One text: a RETURN ($0d) where a new line starts'}><input type="radio" name="ab-nl" disabled={enc === 'screen'} checked={breaks === 'return' && enc !== 'screen'} onChange={() => setBreaks('return')} /><span>Is a RETURN ($0d) in the text</span></label>
          </div>
        </>}
        {fromNow === 'library' && <div className="ab-lib" role="listbox" aria-label="The library's">
          {!ofKind.length ? <p className="muted small ab-none">{listing ? `The library has no ${LIB_WORD[kind]} yet: add some from a project's blocks (Add to library), or put files in its folder.` : 'Reading the library…'}</p>
            : ofKind.map(i => (
              <div key={`${i.kind}/${i.file}`} role="option" aria-selected={!!libSel && sameRef(libSel, i)} className={cx('lib-row', libSel && sameRef(libSel, i) && 'on')} onClick={() => chooseLib(i)} title={i.file}>
                <div className="lib-row-pic">{i.kind === 'sid' ? <Icon name="music" size={18} />
                  : <LibraryThumb item={i} mc={!!i.mc} colors={i.colors ?? LIB_COLORS} per={i.kind === 'chars' ? 8 : i.kind === 'bitmaps' ? 1 : 2} count={i.kind === 'chars' ? 16 : 2} scale={1} max={48} maxHigh={i.pic ? 48 : undefined} />}</div>
                <div className="lib-row-meta"><div className="lib-row-name">{i.name}</div><div className="muted small">{isLibraryTable(i.kind) || i.pic ? itemWhat(i) : `${fmtBytes(i.data.length)}${i.mc ? ' · multicolour' : ''}`}</div></div>
              </div>
            ))}
        </div>}
        {pic && <div className="ab-row ab-pic" role="group" aria-label="What of the picture">
          <span className="ab-head">Goes in</span>
          {pic.of.kind === 'sprites' && picViews(pic.of).length > 1 && <label className="gfxv-field small">Layer <select aria-label="Layer" value={picLayer ?? 'all'} onChange={e => setPicLayer(e.target.value === 'all' ? null : +e.target.value)}>
            <option value="all">All of them</option>{picViews(pic.of).filter(v => v.view !== 'all').map(v => <option key={v.view} value={v.view} title={v.title}>{v.label}</option>)}</select></label>}
          <label className="check" title={pic.of.kind === 'chars' ? 'The screen\'s codes and the colour of each cell as blocks of their own after the charset, and the colours it shares as names: the program copies them to the screen ($0400) and to colour RAM ($d800)' : 'Each sprite\'s own colour ($d027–$d02e) as a block of its own after the sprites, and the two they share ($d025, $d026) for each row, or as names where all rows have the same'}>
            <input type="checkbox" checked={!picAlone} onChange={e => setPicAlone(!e.target.checked)} /><span>{pic.of.kind === 'chars' ? 'Its screen and its colours with the charset' : 'Their colours with them'}</span></label>
        </div>}
        {libRows && <>
          <ColorFramesPreview frames={libRows} />
          <div className="ab-row"><button type="button" className="btn small" onClick={editLibColours} title="The colours in the editor of a colour table, to change them or to give them an effect (a wash, a fade, a shine …)"><Icon name="pencil" size={13} />{libRows.length > 1 ? 'Change or animate the first frame…' : 'Change or animate them…'}</button></div>
        </>}
        {fromNow === 'file' && <div className="ab-row">
          <button className="btn small" onClick={() => void pick()}><Icon name="folder" size={13} />{picked ? 'Another file…' : 'Choose a file…'}</button>
          {picked && <span className="small"><span className="mono">{picked.inside ?? picked.name}</span> <span className="muted">· {fmtBytes(picked.bytes.length)}{picked.inside ? ' · in the project' : ''}</span></span>}
          {pickError && <span className="small err-text">{pickError}</span>}
        </div>}
        {from === 'empty' && !gfxNow && (kind === 'sprite' || kind === 'charset') && <div className="insp-asm-count ab-count">
          <CountStepper label={kind === 'sprite' ? 'Sprites' : 'Chars'} one={kind === 'sprite' ? 'sprite' : 'char'} n={Math.max(1, Math.min(256, Number(count) || 1))} max={256} live onAsk={v => setCount(String(v))} />
        </div>}
        {from === 'empty' && !drawer && isData && <div className="ab-row">
          <label className="gfxv-field small">{shapeInfo.word}
            <input className="mono ab-num" aria-label="How many" value={count} spellCheck={false} onChange={e => setCount(e.target.value.replace(/[^\d]/g, ''))} /></label>
        </div>}
        {ok && kind !== 'music' && !drawer && <div className="ab-what">
          {(kind === 'sprite' || kind === 'charset' || (kind === 'bitmap' && ok.picture)) && ok.bytes.some(v => v) && <LibraryThumb item={{ kind: kind === 'sprite' ? 'sprites' : kind === 'charset' ? 'chars' : 'bitmaps', data: ok.bytes, ...(pic ? { pic: pic.of } : {}) }} view={pic ? (pic.of.kind === 'chars' ? (picAlone ? 'set' : 'all') : picLayer ?? 'all') : undefined} maxHigh={pic ? 200 : undefined} mc={drawMc} colors={libSel?.colors ?? LIB_COLORS}
            per={kind === 'charset' ? 32 : kind === 'bitmap' ? 1 : 8} count={kind === 'charset' ? 128 : 16} scale={kind === 'bitmap' ? 1 : 2} max={kind === 'bitmap' ? 240 : 300} />}
          {isCurve && ok.raw && <CurveGraph raw={ok.raw} bits={shape === 'bytes' ? 8 : 16} />}
          {kind === 'table' && fromNow === 'library' && !libRows && <CurveGraph raw={libraryTableValues({ data: ok.bytes, as: shape })} bits={shape === 'bytes' ? 8 : 16} />}
          <span className="muted small" aria-label="What the block is">{isColors && ok.colorFrames ? colorWhat(ok.colorFrames, colorTab.effect, ok.bytes.length) : isCurve ? `${asmCurveText(curveNow)}${shape !== 'bytes' ? `; ${dataWhat(shape, curveNow.count, ok.bytes.length)}` : ''}` : isFill ? `${ok.bytes.length} byte${ok.bytes.length === 1 ? '' : 's'} of $${ok.bytes[0].toString(16).padStart(2, '0')}` : isText && ok.texts ? textWhat(ok.texts, ok.bytes.length) : isData && shape !== 'bytes' ? dataWhat(shape, ok.values?.length ?? Math.ceil(ok.bytes.length / 2), ok.bytes.length) : pic ? picBlockWhat(pic, vicSize, ok.bytes.length) : blockWhat(kind, ok.bytes.length, !!ok.picture)}</span>
        </div>}
        {sid && <p className="small ab-sid mono">{sid.name || '(no name)'}{sid.author && sid.author !== '<?>' ? ` · ${sid.author}` : ''} · ${h4(sid.location)}-${h4(sid.location + sid.size - 1)} · init ${h4(sid.init)}{sid.play ? ` · play $${h4(sid.play)}` : ' · no play (it plays from its interrupt)'}{sid.sids.length > 1 ? ` · ${tuneSidsText(sid.sids)}` : ''}</p>}
        {sid && sid.sids.length > 1 && <p className="muted small">Run and Debug give Mimir's C64 and VICE those SIDs. In a C64 with one, its voices would be written over each other: <b>SID tune macro</b>, in Templates of Macros and code, plays the first SID's voices there.</p>}
        <div className="ab-grid">
          <label className="field"><span>Name (its label)</span><input aria-label="Name" className={cx('mono', labelProblem && label && 'bad')} value={name} spellCheck={false} onChange={e => { setName(e.target.value); setNamed(true); }} onKeyDown={e => { if (e.key === 'Enter') insert(); }} /></label>
          {info.mc && !drawer && !pic && <label className="check ab-mc"><input type="checkbox" checked={drawMc} onChange={e => setMc(e.target.checked)} /><span>Multicolour</span></label>}
          {coloursCan && <label className="check ab-mc" title="The bytes are the C64's colours: the mark gets the word colours, and they are drawn as colours in the editor and played in the Inspector (its Colours)"><input type="checkbox" aria-label="Colours" checked={colours} onChange={e => setColours(e.target.checked)} /><span>Colours<i className="c64-strip" aria-hidden="true" /></span></label>}
        </div>
        {!isText && !isFill && !drawer && !(gfx && gfxNow) && <div className="ab-row" role="radiogroup" aria-label="Written as">
          <span className="ab-head">Written as</span>
          {isColors && p.script && !gfxNow && <label className="check" title="A script block: the script colortable makes the table and its frames, and the block holds them. Its inputs in the source say the colours and the effect; Edit… on the block shows them here again, with every other input (repeat, length, the nibble …), and Run again makes it anew"><input type="radio" name="ab-as" checked={asScript} onChange={() => setAs('script')} />
            <span>A block of the script {colorScript?.script.name ?? COLORTABLE_SCRIPT}</span></label>}
          {isCurve && p.script && !gfxNow && <label className="check" title="A script block: the waveform script makes the table and the block holds it. Its inputs in the source say the curve; Edit… on the block gives every one of the script's (24 shapes, phase, duty, harmonics, an envelope, steps, noise, rounding, upside down, back to front, mirrored), and Run again makes it anew"><input type="radio" name="ab-as" checked={asScript} onChange={() => setAs('script')} />
            <span>A block of the script {waveScript?.script.name ?? WAVEFORM_SCRIPT}</span></label>}
          <label className="check"><input type="radio" name="ab-as" checked={!asFile && !asFormula && !asScript} onChange={() => setAs('bytes')} /><span>{isData && shapeNow === 'words' ? '.word' : '.byte'} lines {isCurve || isColors ? 'of its values' : 'in the source'}</span></label>
          {isColors ? null : isCurve ? <label className="check" title={p.lang === '64tass' ? 'A line of its formula over range(): 64tass works the values out as it builds the program' : 'A .fill (.fillword) of its formula, i the value\'s number: Kick Assembler works the values out as it builds the program'}><input type="radio" name="ab-as" checked={asFormula} onChange={() => setAs('formula')} />
            <span>Its formula, {p.lang === '64tass' ? `${shape === 'words' ? '.word' : '.byte'} … range()` : shape === 'words' ? '.fillword' : '.fill'}</span></label>
          : <label className={cx('check', !fileOnly && 'muted')} title={fileOnly ? '' : lohi ? 'Low and high byte tables are written in the source' : 'Empty bytes and typed values are written in the source'}><input type="radio" name="ab-as" disabled={!fileOnly} checked={asFile} onChange={() => setAs('file')} />
            <span>A file of the project, {p.lang === '64tass' ? '.binary' : kind === 'music' ? 'LoadSid' : '.import binary'}</span></label>}
        </div>}
        {asScript && isColors && colorScript && <p className="muted small ab-wave" aria-label="About the script">{colorScript.from === 'template'
          ? <>The script <span className="mono">{colorScript.script.name}</span> goes in the project's scripts with the block (the template <i>{COLORTABLE_JS.title}</i>): <i>Edit…</i> on the block brings these colours back to change, and every input it has.</>
          : <>The block calls the {colorScript.from === 'project' ? 'project\'s' : 'library\'s'} script <span className="mono">{colorScript.script.name}</span>: <i>Edit…</i> on the block brings these colours back to change.</>} {colorTab.effect === 'none' ? <>The table is <span className="mono">{label || 'name'}</span>, how many colours it has <span className="mono">{label || 'name'}_size</span>.</> : <>The frames are <span className="mono">{label || 'name'}</span>, a frame a line, how many colours a frame has <span className="mono">{label || 'name'}_size</span> and how many frames <span className="mono">{label || 'name'}_count</span>.</>} A script block goes where the caret is.</p>}
        {asScript && isCurve && waveScript && <p className="muted small ab-wave" aria-label="About the script">{waveScript.from === 'template'
          ? <>The script <span className="mono">{waveScript.script.name}</span> goes in the project's scripts with the block (the template <i>{WAVE_TEMPLATE.title}</i>): a wave of 24 shapes with every input, which <i>Edit…</i> on the block gives.</>
          : <>The block calls the {waveScript.from === 'project' ? 'project\'s' : 'library\'s'} script <span className="mono">{waveScript.script.name}</span>: <i>Edit…</i> on the block gives every input it has.</>} A script block goes where the caret is.</p>}
        {asScript ? null : kind === 'music'
          ? <>
            <div className="ab-row" aria-label="Where"><span className="ab-head">Where</span>
              <span>Where it is made for{place ? <>, <span className="mono">${h4(place.from)}</span></> : ''}.</span> <span className="muted small"><i>Insert at…</i> moves it to another place, chosen in a map of what is free.</span></div>
            {inWay && <p className="small warn-text" role="note" aria-label="In its way">The program has something there already: {partText(inWay)}. <i>Insert at…</i> moves the music to where there is room.</p>}
            <p className="muted small">It gets a <span className="mono">* =</span> of its own there; the code after it goes on after the music.</p>
          </>
          : placed ? <div className="ab-row" aria-label="Where"><span className="ab-head">Where</span>
            <span>At the caret, aligned to <span className="mono">${info.align.toString(16)}</span>.</span> <span className="muted small"><i>Insert at…</i> puts {kind === 'sprite' ? 'them' : 'it'} at an address, chosen in a map of what is free, with how the VIC is set there.</span></div>
          : <div className="ab-row" role="radiogroup" aria-label="Where">
            <span className="ab-head">Where</span>
            <label className="check"><input type="radio" name="ab-where" checked={where === 'caret'} onChange={() => setWhere('caret')} /><span>At the caret{info.align > 1 ? `, aligned to $${info.align.toString(16)}` : ''}</span></label>
            <label className="check"><input type="radio" name="ab-where" checked={where === 'address'} onChange={() => setWhere('address')} /><span>At</span></label>
            <input className={cx('mono ab-num', addrProblem && where === 'address' && 'bad')} aria-label="Address" value={addr} placeholder="$2000" spellCheck={false} onFocus={() => setWhere('address')} onChange={e => { setAddr(e.target.value); setWhere('address'); }} />
          </div>}
        {filePlan && <p className="small"><span className="muted">{filePlan.bytes ? 'A copy goes in' : 'It imports'}</span> <span className="mono">{filePlan.path}</span>{filePlan.offset ? <span className="muted"> (from byte {filePlan.offset}, after its load address)</span> : null}</p>}
        {gfxNow && made && (drawer || (gfx && fromNow === 'empty')) && label && !labelProblem && <p className="muted small ab-gfx-lines" aria-label="The lines">
          The block goes in {p.source} above line {p.script!.at} as a block of the script{gfxSteps.length ? 's' : ''} {[gfxNow.from === 'new' ? `${gfxNow.name} (new)` : gfxNow.name, ...gfxSteps.map(x => x.c.name)].join(' → ')}, which write{gfxSteps.length ? '' : 's'} its lines when it goes in: as many {madeWords(made).many} as it makes, under the label <span className="mono">{label}</span>.</p>}
        {shown && !(gfxNow && (drawer || (gfx && fromNow === 'empty'))) && <div className="ab-preview">
          <div className="muted small">{gfxNow && !gfx ? `What the script is given, ${lines} line${lines === 1 ? '' : 's'}, kept as ${label}_base after the block, which goes in ${p.source} above line ${p.script!.at}` : gfxNow ? `The ${BLOCK_GFX[gfx!].many} the script moves, ${lines} line${lines === 1 ? '' : 's'} in ${p.source} above line ${p.script!.at}, kept as ${label}_base before the script's lines` : `${lines} line${lines === 1 ? '' : 's'} go in ${p.source} above the caret's line${asScript ? ', as the script will write them' : ''}`}:</div>
          <pre className="mono small" aria-label="The lines">{shown.split('\n').slice(0, asScript ? 18 : 14).join('\n')}{lines > (asScript ? 18 : 14) ? `\n… ${lines - (asScript ? 18 : 14)} more` : ''}</pre>
        </div>}
        {problem && <p className="small warn-text" role="alert">{problem}</p>}
      </div>
      <div className="modal-foot">
        <span className="muted small grow">{busy ? `The ${isColors ? 'colortable' : 'waveform'} script is running…` : gfxNow ? <>The block goes in with what the script{gfxSteps.length ? 's' : ''} made ({gfxSteps.length ? 'they run as it goes in' : 'its preview\'s run; changed since, it runs again'}), one step to undo; the Inspector then has {gfxSteps.length ? 'their' : 'its'} inputs{gfx ? <>, Run and {gfxSteps.length ? 'the' : 'its'} frames</> : ' and Run'}.</> : <>Graphics and Memory show its bytes as {isData && shape === 'words' ? 'words' : lohi ? 'a table' : LIB_WORD[kind]}{kind === 'table' ? ', the Graphs button as a curve' : ''}; the rest of the program is code.</>}</span>
        <button className="btn" onClick={p.onClose}>Cancel</button>
        {placed && <button ref={atButton} className="btn" disabled={!ready || waits} onClick={() => setMoving(true)} title={waits ? 'The script is running: how many bytes it makes is known then' : `Choose where in memory ${kind === 'sprite' ? 'the sprites are' : `the ${info.label.toLowerCase()} is`} to be, in a map of what is free (as Move… has)`}>Insert at…</button>}
        <button className="btn primary" disabled={!ready || moving} onClick={() => insert()}>Insert</button>
      </div>
    </Modal>
    {moving && placed && ok && <AsmInsertAt name={`${kind === 'music' ? 'music' : GFX_THE[kind as AsmGfxKind].slice(4)} ${label}`} file={p.source} line={p.script?.at ?? null} lang={p.lang} parts={memory} shown={banks}
      gfx={kind === 'music' ? null : { kind: kind as AsmGfxKind, size: placeSize, vic: vicSize, mc: info.mc ? drawMc : null }} music={kind === 'music' ? place : null}
      about={gfxNow ? <>The script{gfxSteps.length ? 's' : ''} <span className="mono">{[gfxNow, ...gfxSteps.map(x => x.c)].map(c => c.name).join(' → ')}</span> write{gfxSteps.length ? '' : 's'} its lines there.</> : filePlan ? <>{filePlan.bytes ? 'A copy goes in' : 'It imports'} <span className="mono">{filePlan.path}</span>.</> : null}
      picture={pictureAt} plan={planAt} dep={text} onInsert={(r, to) => { const b = textAt(to); if (b && 'text' in b) insert({ text: r.text, labelLine: b.labelLine }); }} onClose={closeAt} />}
  </>);
}

/** what goes in of a picture of characters or sprites: "211 chars, 1688 bytes, and their screen and colours, 2000 bytes" */
const picBlockWhat = (p: { of: GfxPic; parts: GfxPicParts }, gfx: number, all: number): string => {
  const n = gfx / (p.of.kind === 'chars' ? 8 : 64), one = p.of.kind === 'chars' ? 'char' : 'sprite';
  return `${n} ${one}${n === 1 ? '' : 's'}, ${fmtBytes(gfx)}${all > gfx ? `, and ${p.of.kind === 'chars' ? 'the screen and its colours' : 'their colours'}, ${fmtBytes(all - gfx)}` : ''}`;
};

/** a script chosen in Insert block as its button says it (a template by its title, its name after it), with its inputs
 *  as their fields show them: what is typed as it is typed (the block reads it trimmed) */
function stepOf(c: GfxChoice, rows: readonly BlockInputInfo[], typed: Readonly<Record<string, string>>): GfxScriptStep {
  return {
    script: c.name, key: c.row ? c.key : null, known: true, text: c.from === 'template' ? c.title : c.name,
    lang: c.from === 'template' ? `${c.name} · ${codeWord(c.code)}` : c.from === 'new' ? `new · ${codeWord(c.code)}` : codeWord(c.code),
    ins: rows.map(i => { const r = scriptInRow(i), t = typed[i.name] ?? ''; return i.takes ? r : t.trim() ? { ...r, text: t, given: true } : r; }),
  };
}

const KIND_TITLE: Record<AsmBlockKind, string> = {
  sprite: 'Sprites: 64 bytes each, 21 rows of 3 bytes, aligned to 64 where the VIC can see them',
  charset: 'A charset: 8 bytes a char, aligned to 2 KB',
  bitmap: 'A bitmap of 8000 bytes, aligned to 8 KB; a picture\'s screen and colours with it',
  screen: 'A screen: 1000 bytes, 40 a row, aligned to 1 KB',
  music: 'SID music, at the address it is played from, with its init and play',
  data: 'Data: bytes, words or tables of low and high bytes; empty, from a file, typed here or a sequence',
  table: 'A table (the re-assembler\'s Table (curve/values)): a curve (a sine, a cosine, half sines, a triangle) written as a block of the waveform script, as its values or as its formula; colours (raster bars, a colour wash, fades) animated by the script colortable; or values empty, from a file, typed here or a sequence; bytes, words or tables of low and high bytes',
  text: 'Text typed here, in screen codes or PETSCII; each text can end with a 0, start with its length, or have bit 7 set in its last character',
  fill: 'A fill: one value repeated, as many bytes as asked (.fill)',
};
const LIB_WORD: Record<AsmBlockKind, string> = { sprite: 'sprites', charset: 'charsets', bitmap: 'bitmaps', screen: 'a screen', music: 'music', data: 'data', table: 'tables or colour tables', text: 'text', fill: 'a fill' };

/** A curve drawn as the editor's graphs of data draw a table (lib/datagraph): its values, the highest and lowest at
 *  its left (signed when that is how they read) */
function CurveGraph({ raw, bits }: { raw: readonly number[]; bits: 8 | 16 }) {
  const s = seriesOf(raw, 0, 1, bits, bits === 8 ? 'bytes' : 'words');
  if (!s) return null;
  const w = Math.min(320, graphWidth(raw.length)), h = 46, g = graphPaths(s, w, h);
  return (
    <div className="dgraph ab-graph" style={{ '--gc': 'var(--g-table)' } as CSSProperties} aria-label="The curve">
      <div className="dgraph-axis" aria-hidden="true"><span>{graphValueText(s, s.max)}</span><span>{graphValueText(s, s.min)}</span></div>
      <svg className="dgraph-plot" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
        {g.zero != null && <line className="dgraph-zero" x1={0} x2={w} y1={g.zero} y2={g.zero} />}
        <path className="dgraph-area" d={g.area} />
        <path className="dgraph-line" d={g.line} />
      </svg>
    </div>
  );
}

/** how many bits the numbers of what a script makes have, when it is a series of them, drawn as a curve (else null) */
const seriesBits = (t: AsmDataGives['type']): 8 | 16 | null => (t.kind !== 'list' || t.of.kind !== 'num' || t.of.of === 'bool' || t.of.of === 'number' ? null : t.of.of === 'word' || t.of.of === 'sword' ? 16 : 8);
const rawValues = (g: AsmDataGives): number[] => (seriesBits(g.type) === 16 ? Array.from({ length: g.bytes.length >> 1 }, (_, i) => g.bytes[i * 2] | (g.bytes[i * 2 + 1] << 8)) : [...g.bytes]);

const countOf = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** what a text block is: its texts, their characters, and the bytes with their ends */
function textWhat(texts: readonly Uint8Array[], bytes: number): string {
  const chars = texts.reduce((n, t) => n + t.length, 0);
  return `${texts.length > 1 ? `${texts.length} texts, ` : ''}${countOf(chars, 'character')}${bytes !== chars || texts.length > 1 ? `, ${countOf(bytes, 'byte')}` : ''}`;
}
/** what a colour table is: its colours, its frames, its bytes */
function colorWhat(frames: readonly (readonly number[])[], effect: keyof typeof EFFECT_INFO, bytes: number): string {
  const n = frames[0]?.length ?? 0;
  return effect === 'none' ? `${countOf(n, 'colour')}, ${countOf(bytes, 'byte')}` : `${countOf(frames.length, 'frame')} of ${EFFECT_INFO[effect].label.toLowerCase()}, ${countOf(n, 'colour')} a frame: ${countOf(bytes, 'byte')}`;
}
/** what a data block of words or of low/high tables is */
function dataWhat(as: AsmDataAs, values: number, bytes: number): string {
  return as === 'lohi' ? `${countOf(values, 'value')}: two tables of ${countOf(values, 'byte')}` : `${countOf(values, 'word')}, ${countOf(bytes, 'byte')}`;
}

function blockWhat(kind: AsmBlockKind, n: number, picture: boolean): string {
  switch (kind) {
    case 'sprite': return `${Math.ceil(n / 64)} sprite${n > 64 ? 's' : ''}, ${n} bytes`;
    case 'charset': return `${n >> 3} char${n === 8 ? '' : 's'}, ${n} bytes`;
    case 'bitmap': return picture ? 'a picture: the bitmap (8000 bytes), its screen and colours, and its background' : 'a bitmap, 8000 bytes';
    case 'screen': return `${n} bytes`;
    default: return `${n} byte${n === 1 ? '' : 's'}`;
  }
}
