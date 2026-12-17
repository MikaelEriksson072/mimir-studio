/* Insert block (the Assembler, spec 10.7): a block of sprites, a charset, a bitmap, a screen, music, data, a table, text
 * or a fill put in the source where the caret is: the re-assembler's types of block. Its bytes come from the library,
 * from a file, or are empty .byte lines to fill in; they are written as .byte lines formatted as the kind is drawn, or as
 * a file of the project the source imports. Data is bytes, words (.word) or a table of the low bytes and one of the high
 * bytes, empty, of a file, of values typed here (numbers, labels) or a sequence; a table (the re-assembler's Table
 * (curve/values)) is data marked as a table, its values a curve too (a sine, a cosine, half sines, a triangle, drawn as
 * it is chosen), written as a block that calls the waveform script (a script block: its inputs say the curve, and Edit…
 * on it gives the script's every shape and input; the template goes in the project the first time), as values, or as the
 * formula the assembler works out; text is typed here and written as .text
 * lines in screen codes or PETSCII, each text with its end (a 0 after it, its length before it, bit 7 of its last
 * character); a fill is one value repeated (.fill). The block's marks (`// @block sprite` … `// @end`) make the
 * project's views show its bytes as what they are; the rest of the program is code. Core asm-blocks.ts writes the lines
 * (asmBlockText, asmCurve). Script is a block that calls a script and holds the tables it gave (AsmScriptBlock.tsx), and
 * Comment a framed comment made from a template (AsmCommentBlock.tsx). */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ASM_BLOCK_INFO, ASM_BLOCK_KINDS, ASM_CURVE_SHAPES, JS_TEMPLATES, TEXT_ENCODINGS, WAVEFORM_SCRIPT, asmWaveformBlock, scriptBlockFinish, scriptBlockPrepare, scriptBlockRun, scriptName, waveformFits, type BlockScript, type ScriptBlockJob, asmBlockBytes, asmBlockText, asmCurve, asmCurveText, asmLabel, asmNumber, asmSequence, asmTextBytes, asmTextProblem, asmTypedTexts, asmValues, h4, libraryLabel, parsePsid, pictureFromData, writePicture, type AsmBlockKind, type AsmBlockRequest, type AsmCurve, type AsmCurveShape, type AsmDataAs, type AsmTextEnd, type LibraryItem, type ScriptLang, type TextEncoding } from '@mimir/core';
import type { AsmPickDataResult } from '../../shared/ipc';
import { graphPaths, graphValueText, graphWidth, seriesOf } from '../lib/datagraph';
import { Icon } from '../lib/icons';
import { LIB_COLORS, libraryOrder } from '../lib/library';
import { cx, errorText, fmtBytes } from '../lib/util';
import { relPath } from '../../shared/projects';
import { useLibrary, type LibraryRef } from '../store/library';
import { LibraryThumb } from './LibraryThumb';
import { Modal } from './Modal';
import { AsmScriptBlockPane, type AsmScriptBlockHost } from './AsmScriptBlock';
import { AsmCommentPane, type AsmCommentHost } from './AsmCommentBlock';
import type { ScriptBlockPlan } from '@mimir/core';

const kr = typeof window !== 'undefined' ? window.kr : undefined;

/** a block to put in the source: its lines (the label's from 0), and the file of the project it imports, to write first */
export interface AsmBlockInsert { text: string; labelLine: number; file: { path: string; bytes: Uint8Array } | null; what: string }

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
 *  `sequence`: values counted up from the first (data, a table), `curve`: a curve's values (a table) */
type From = 'library' | 'file' | 'empty' | 'typed' | 'sequence' | 'curve';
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
/** the script a curve's block calls: the template, a copy of it in the project */
const WAVE_TEMPLATE = JS_TEMPLATES.find(t => t.name === WAVEFORM_SCRIPT)!;
/** what a curve is called in what is said: the sine table, the half sine table */
const curveWord = (c: AsmCurveShape) => (c === 'bounce' ? 'half sine' : c);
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
  const [kind, setKindState] = useState<AsmBlockKind>(p.kind ?? (p.lib ? (ASM_BLOCK_KINDS.find(k => ASM_BLOCK_INFO[k].library === p.lib!.kind) ?? 'sprite') : 'sprite'));
  const info = ASM_BLOCK_INFO[kind];
  const ofKind = useMemo(() => libItems.filter(i => i.kind === info.library), [libItems, info.library]);
  const [from, setFrom] = useState<From>(p.lib ? 'library' : p.kind === 'text' ? 'typed' : p.kind === 'table' ? 'curve' : 'empty');
  const [libSel, setLibSel] = useState<LibraryItem | null>(startItem);
  useEffect(() => { if (!libSel && startItem) setLibSel(startItem); }, [startItem]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const textEnc: TextEncoding = `${enc}${mixed ? '-mixed' : ''}`;
  const isData = isTabular(kind), isText = kind === 'text', isFill = kind === 'fill', isCurve = kind === 'table' && from === 'curve';
  const shapeInfo = SHAPES.find(s => s.id === shape)!;
  /** a new block's name: a table of bytes is a table, words and low/high tables as data's are named */
  const tabName = kind === 'table' && shape === 'bytes' ? 'table' : shapeInfo.name;

  const setKind = (k: AsmBlockKind) => {
    setIsScript(false); setIsComment(false);
    setKindState(k); setLibSel(null); setPicked(null); setPickError(null); setCount(String(EMPTY_COUNT[k])); setMc(null);
    setFrom(f => (k === 'text' ? 'typed' : k === 'table' ? (f === 'empty' || f === 'library' ? 'curve' : f) : k === 'music' ? (f === 'file' ? 'file' : 'library') : (f === 'typed' || f === 'sequence') && k !== 'data' ? 'empty' : f === 'curve' ? 'empty' : f === 'library' && !ASM_BLOCK_INFO[k].library ? 'empty' : f));
    setAs(k === 'bitmap' || k === 'music' ? 'file' : k === 'table' ? curveWritten() : 'bytes');
  };
  /** (low/high tables are written in the source: a file has its bytes in another order) */
  const setShape = (s: AsmDataAs) => { setShapeState(s); if (s === 'lohi') setFrom(f => (f === 'file' ? 'empty' : f)); };
  useEffect(() => { if (p.lib) setAs(kind === 'bitmap' || kind === 'music' ? 'file' : 'bytes'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** the curve the fields say (a number not typed yet: NaN, which asmCurve says) */
  const curveNow = useMemo((): AsmCurve => {
    const int = (s: string) => { const v = asmNumber(s); return v == null ? NaN : v; };
    return { shape: curve.shape, count: /^\s*\d+\s*$/.test(curve.count) ? Number(curve.count) : NaN, low: int(curve.low), high: int(curve.high), waves: /^\s*\d+(\.\d+)?\s*$/.test(curve.waves) ? Number(curve.waves) : NaN };
  }, [curve]);

  /** the block's bytes, what they are, and where a file of them is (or why there are none yet) */
  const src = useMemo((): { bytes: Uint8Array; picture?: boolean; mc?: boolean; label: string; inside?: { path: string; offset: number }; fileName?: string; what: string; values?: string[]; note?: string; texts?: Uint8Array[]; raw?: number[] } | { problem: string } | null => {
    if (kind === 'fill') {
      const n = /^\s*\d+\s*$/.test(count) ? Number(count) : NaN, v = asmNumber(fillValue);
      if (!(n >= 1 && n <= 0x10000)) return { problem: 'a fill has 1 to 65536 bytes' };
      if (v == null || v < 0 || v > 0xff) return { problem: 'the value: a byte, $00-$ff (0-255)' };
      return { bytes: new Uint8Array(n).fill(v), label: 'fill', what: 'a fill' };
    }
    if (kind === 'table' && from === 'curve') {
      const c = curveNow;
      if (Number.isNaN(c.count)) return { problem: 'the values: how many, a number' };
      if (Number.isNaN(c.low) || Number.isNaN(c.high)) return { problem: 'the lowest and the highest value: numbers (0, 255, $ff, -64)' };
      if (Number.isNaN(c.waves)) return { problem: 'the waves: a number (1, 2, 0.5)' };
      const r = asmCurve(c, shape, p.lang);
      if ('problem' in r) return r;
      return { bytes: r.bytes, values: r.values, note: r.note, label: c.shape, what: 'a curve', raw: r.values.map(v => parseInt(v.slice(1), 16)) };
    }
    if (kind === 'text') {
      // the text typed: each line a text (or one text with RETURN between its lines), with its end
      const r = asmTypedTexts(typed, textEnc, breaks);
      if (r.bad.length) return { problem: `${r.bad.slice(0, 6).map(c => (c === '\t' ? 'a tab' : `"${c}"`)).join(', ')}${r.bad.length > 6 ? ' …' : ''}: ${r.bad.length === 1 ? 'not a character' : 'not characters'} of ${TEXT_ENCODINGS[textEnc].label}` };
      if (!r.texts.some(t => t.length)) return null;
      const why = asmTextProblem(r.texts, textEnd, textEnc);
      return why ? { problem: why } : { bytes: asmTextBytes(r.texts, textEnd), texts: r.texts, label: 'text', what: 'typed' };
    }
    if (isTabular(kind) && from === 'typed') {
      const r = asmValues(valuesText, shape);
      if ('problem' in r) return r;
      return r.values.length ? { bytes: new Uint8Array(r.values.length * (shape === 'bytes' ? 1 : 2)), values: r.values, label: tabName, what: 'typed' } : null;
    }
    if (isTabular(kind) && from === 'sequence') {
      const first = asmNumber(seq.first), step = asmNumber(seq.step), n = /^\d+$/.test(seq.count.trim()) ? Number(seq.count) : NaN;
      if (first == null || first < 0) return { problem: 'the first value: a number ($0400, 1024)' };
      if (step == null) return { problem: 'the step: a number (40, $28, -1)' };
      const r = asmSequence(first, step, n, shape);
      if ('problem' in r) return r;
      const hex = /^\s*\$/.test(seq.first), v = (x: number) => (hex ? `$${x.toString(16).padStart(shape === 'bytes' ? 2 : 4, '0')}` : String(x));
      return { bytes: new Uint8Array(n * (shape === 'bytes' ? 1 : 2)), values: r.values, note: `${v(first)} ${step < 0 ? '-' : '+'} ${Math.abs(step)} * i, i = 0-${n - 1}`, label: tabName, what: 'a sequence' };
    }
    if (from === 'library') {
      if (!libSel) return null;
      return { bytes: libSel.data, picture: kind === 'bitmap', mc: libSel.mc, label: libraryLabel(libSel.name), fileName: libSel.file, what: `${libSel.name} from the library` };
    }
    if (from === 'file') {
      if (!picked) return null;
      const r = asmBlockBytes(kind, picked.name, picked.bytes);
      if ('problem' in r) return r;
      // a file in the project's folder is imported where it is (a picture only as a Koala file, or raw)
      const inPlace = picked.inside && (kind !== 'bitmap' || !r.picture || r.koala);
      return { bytes: r.bytes, picture: r.picture, mc: r.mc, label: asmLabel(picked.name.replace(/\.[^.]*$/, '')), fileName: picked.name, ...(inPlace ? { inside: { path: picked.inside!, offset: r.offset } } : {}), what: picked.name };
    }
    const n = Math.max(1, Math.min(kind === 'charset' ? 256 : kind === 'sprite' ? 256 : 0x10000, Number(count) || 0));
    if (kind === 'music') return null;
    const len = kind === 'sprite' ? n * 64 : kind === 'charset' ? n * 8 : kind === 'bitmap' ? 8000 : kind === 'screen' ? 1000 : shape === 'bytes' ? n : Math.min(n * 2, 0x10000);
    return { bytes: new Uint8Array(len).fill(kind === 'screen' ? 0x20 : 0), label: kind === 'sprite' ? 'sprite' : kind === 'charset' ? 'charset' : kind === 'bitmap' ? 'bitmap' : kind === 'screen' ? 'screen' : tabName, what: 'empty' };
  }, [from, libSel, picked, kind, count, shape, tabName, valuesText, seq, typed, textEnc, textEnd, breaks, fillValue, curveNow, p.lang]);
  const ok = src && !('problem' in src) ? src : null;
  const sid = useMemo(() => { if (kind !== 'music' || !ok) return null; try { return parsePsid(ok.bytes); } catch { return null; } }, [kind, ok]);

  // the label: the source's own name until one is typed, another than the program's (low/high tables: the two tables')
  const lohi = isData && shape === 'lohi';
  const taken = (n: string) => (lohi ? [`${n}_lo`, `${n}_hi`].find(x => p.names.has(x)) ?? null : p.names.has(n) ? n : null);
  const unique = (base: string) => { let n = base, i = 2; while (taken(n)) n = `${base}_${i++}`; return n; };
  useEffect(() => { if (!named) setName(ok ? unique(ok.label) : ''); }, [ok?.label, lohi]); // eslint-disable-line react-hooks/exhaustive-deps
  const drawMc = mc ?? ok?.mc ?? false;
  const label = name.trim();
  const labelProblem = !label ? 'a block needs a name' : asmLabel(label) !== label ? 'letters, digits and _ only, not a digit first or a mnemonic' : taken(label) ? (lohi ? `the program has the name ${taken(label)} already` : 'the program has that name already') : null;
  const at = where === 'address' ? parseAddr(addr) : null;
  const addrProblem = where === 'address' && kind !== 'music' ? (at == null ? 'an address, $0000-$ffff' : ok && at + ok.bytes.length > 0x10000 ? `${fmtBytes(ok.bytes.length)} from $${h4(at)} go past $ffff` : null) : null;
  const fileOnly = from === 'library' || from === 'file';
  const asFile = as === 'file' && fileOnly, asFormula = as === 'formula' && isCurve, asScript = as === 'script' && isCurve && !!p.script;

  // a curve as a block of the waveform script: the project's or the library's script of that name when it is one
  // (the template's inputs and outputs, changed or not), else the template, put in the project when the block goes in
  // (under a name of its own when the project has a script of that name that is another)
  const waveScript = useMemo((): { script: BlockScript; add: boolean; from: 'project' | 'library' | 'template' } | null => {
    if (!p.script) return null;
    const own = p.script.scripts.find(x => x.name.toLowerCase() === WAVEFORM_SCRIPT);
    if (own && waveformFits(own)) return { script: own, add: false, from: own.from };
    return { script: { name: scriptName(p.script.scripts.filter(x => x.from === 'project'), WAVEFORM_SCRIPT), source: WAVE_TEMPLATE.source, code: 'js' }, add: true, from: 'template' };
  }, [p.script]);
  // the block's job, and its lines as they will be (the curve's values are what the script makes: asmCurve works
  // them out), shown before the script runs
  const wave = useMemo((): { job: ScriptBlockJob; plan: ReturnType<typeof scriptBlockFinish> } | { problem: string } | null => {
    if (!asScript || !waveScript || !p.script || !ok || !label || labelProblem) return null;
    const b = asmWaveformBlock(curveNow, shape, label, p.lang);
    if ('problem' in b) return b;
    const h = p.script, job: ScriptBlockJob = { world: h.world, file: h.file, text: h.text, block: null, at: h.at, script: waveScript.script, ins: b.ins, outs: b.outs };
    try { return { job, plan: scriptBlockFinish(job, scriptBlockPrepare(job), b.gives, h.sources, null, true) }; } catch (e) { return { problem: errorText(e) }; }
  }, [asScript, waveScript, p.script, ok, label, labelProblem, curveNow, shape, p.lang]);
  const [busy, setBusy] = useState(false);
  const [runProblem, setRunProblem] = useState<string | null>(null);
  useEffect(() => setRunProblem(null), [wave]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  /** the file of the project the block imports: one there already, or a new one (a copy) beside the source */
  const filePlan = useMemo((): { path: string; bytes: Uint8Array | null; offset: number } | null => {
    if (!ok || !asFile) return null;
    if (ok.inside) return { path: ok.inside.path, bytes: null, offset: ok.inside.offset };
    const base = asmLabel(label || ok.label);
    const koala = kind === 'bitmap' && ok.picture && drawMc;
    const ext = koala ? 'kla' : info.ext, data = koala ? writePicture('koala', pictureFromData(ok.bytes, true)) : ok.bytes;
    const folder = [dirOf(p.source), info.folder].filter(Boolean).join('/');
    let path = `${folder}/${base}.${ext}`, i = 2;
    while (p.paths.has(path)) path = `${folder}/${base}_${i++}.${ext}`;
    return { path, bytes: data, offset: koala ? 2 : 0 };
  }, [ok, asFile, label, kind, drawMc, info, p.source, p.paths]);

  const req = useMemo((): AsmBlockRequest | null => {
    if (!ok || !label) return null;
    return {
      kind, lang: p.lang, name: label, bytes: ok.bytes, picture: !!ok.picture, mc: info.mc ? drawMc : null, at: kind === 'music' ? null : at,
      file: filePlan ? { path: relPath(dirOf(p.source), filePlan.path), offset: filePlan.offset } : null,
      ...(isTabular(kind) ? { as: shape, values: ok.values ?? null, note: ok.note ?? null } : {}),
      ...(asFormula ? { formula: curveNow } : {}),
      ...(kind === 'text' ? { enc: textEnc, end: textEnd, texts: ok.texts ?? null, encBefore: p.encBefore ?? null } : {}),
    };
  }, [ok, label, kind, p.lang, info.mc, drawMc, at, filePlan, p.source, shape, textEnc, textEnd, p.encBefore, asFormula, curveNow]);
  const text = useMemo(() => { if (!req) return null; try { return asmBlockText(req); } catch (e) { return { problem: errorText(e) }; } }, [req]);
  // (a block of the waveform script: its lines)
  const waveText = wave && 'plan' in wave && wave.plan.ok ? wave.plan.text : null;
  const shown = asScript ? waveText : text && 'text' in text ? text.text : null;
  const lines = shown ? shown.split('\n').length - 1 : 0;
  // (nothing chosen or typed yet: nothing is wrong, there is only nothing to insert)
  const problem = !src ? null : ('problem' in src ? src.problem : null) ?? (asScript ? null : text && 'problem' in text ? text.problem : null) ?? labelProblem ?? (asScript ? null : addrProblem)
    ?? (asScript && wave ? ('problem' in wave ? wave.problem : wave.plan.problems[0] ?? null) : null) ?? (asScript ? runProblem : null);
  const ready = (asScript ? !!waveText && !busy : !!text && 'text' in text) && !problem;
  /** what the block is, in what is said when it goes in */
  const whatWord = () => (isData && shape === 'words' ? (kind === 'table' ? 'table of words' : 'words') : lohi ? 'low/high byte tables' : kind === 'table' ? (isCurve ? `${curveWord(curve.shape)} table` : 'table') : info.label.toLowerCase());

  const pick = async () => {
    setPickError(null);
    if (kind === 'text' || kind === 'fill') return;
    // (a table's file is any file of data)
    try { const r = await kr?.assemblerPickData({ dir: p.dir, kind: kind === 'table' ? 'data' : kind }); if (r) { setPicked(r); setFrom('file'); } }
    catch (e) { setPickError(errorText(e)); }
  };
  const insert = () => {
    if (asScript) { void insertWave(); return; }
    if (!ready || !text || !('text' in text)) return;
    if (isText) Object.assign(lastText, { enc, mixed, end: textEnd, breaks });
    if (isCurve) Object.assign(lastCurve, curve, { written: asFormula ? 'formula' : 'bytes' });
    p.onInsert({ text: text.text, labelLine: text.labelLine, file: filePlan?.bytes ? { path: filePlan.path, bytes: filePlan.bytes } : null, what: `${whatWord()} ${label}` });
  };
  /** a curve as a block of the waveform script: the script run (the block's run, as Run again runs it), the template
   *  put in the project when it is not there, and the block's lines in the source */
  const insertWave = async () => {
    if (!ready || !wave || !('job' in wave) || !p.script || !waveScript) return;
    const h = p.script, job = wave.job;
    setBusy(true); setRunProblem(null);
    try {
      const { plan } = await scriptBlockRun(job, h.sources, (inputs, prep) => h.run(job.script, inputs, Object.keys(job.outs), prep.room?.bytes ?? null));
      if (!alive.current) return;
      if (!plan.ok) { setRunProblem(plan.problems[0] ?? 'the block could not be written'); return; }
      let done = plan, name = job.script.name;
      if (waveScript.add) {
        // (the project names the copy: should that be another name than the one the block was run with, the block calls it so)
        name = h.addTemplate(WAVE_TEMPLATE);
        if (name !== job.script.name) done = { ...plan, text: plan.text.replace(/^(\s*(?:\/\/|;)\s*@script )\S+/, (_m, a: string) => `${a}${name}`) };
      }
      Object.assign(lastCurve, curve, { written: 'script' });
      p.onScriptBlock?.(done, `${whatWord()} of the script ${name}`);
    } catch (e) { if (alive.current) setRunProblem(`the script did not run: ${errorText(e)}`); }
    finally { if (alive.current) setBusy(false); }
  };

  const kinds = (
    <div className="seg wide ab-kinds" role="radiogroup" aria-label="Kind of block">
      {ASM_BLOCK_KINDS.map(k => (
        <button key={k} role="radio" aria-checked={!isScript && !isComment && kind === k} className={cx(!isScript && !isComment && kind === k && 'on')} onClick={() => setKind(k)} title={KIND_TITLE[k]}>
          <Icon name={KIND_ICON[k]} size={13} />{ASM_BLOCK_INFO[k].label}</button>
      ))}
      {p.script && <button role="radio" aria-checked={isScript} className={cx(isScript && 'on')} onClick={() => setIsScript(true)} title="A block that calls a script (JavaScript or Python) and holds the tables it gave: the script's inputs are given numbers, names or tables of the source, its outputs get labels">
        <Icon name="script" size={13} />Script</button>}
      {p.comment && <button role="radio" aria-checked={isComment} className={cx(isComment && 'on')} onClick={() => { setIsScriptState(false); setIsComment(true); }} title="A comment in a frame, made from a template: a routine's, a file's header, a section … with the date it is made; or a template of your own design">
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
  return (
    <Modal title="Insert block" onClose={p.onClose} className="asm-block" wide>
      <div className="modal-body">
        {kinds}
        {isData && <div className="ab-row" role="radiogroup" aria-label="Its values as">
          <span className="ab-head">As</span>
          {SHAPES.map(s => <label key={s.id} className="check" title={s.title}><input type="radio" name="ab-shape" checked={shape === s.id} onChange={() => setShape(s.id)} /><span>{s.label}</span></label>)}
        </div>}
        {!isText && !isFill && <div className="ab-row" role="radiogroup" aria-label="Its bytes">
          <span className="ab-head">Its {kind === 'table' ? 'values' : 'bytes'}</span>
          {kind === 'table' && <label className="check" title="A sine, a cosine, half sines or a triangle: the values worked out from its lowest and highest value and how many waves"><input type="radio" name="ab-from" checked={from === 'curve'} onChange={() => setFrom('curve')} /><span>A curve</span></label>}
          {info.library && <label className="check"><input type="radio" name="ab-from" checked={from === 'library'} onChange={() => setFrom('library')} /><span>From the library</span></label>}
          {!lohi && <label className="check"><input type="radio" name="ab-from" checked={from === 'file'} onChange={() => { setFrom('file'); if (!picked) void pick(); }} /><span>From a file…</span></label>}
          {kind !== 'music' && <label className="check"><input type="radio" name="ab-from" checked={from === 'empty'} onChange={() => setFrom('empty')} /><span>{isData ? shapeInfo.empty : 'Empty .byte lines to fill in'}</span></label>}
          {isData && <label className="check" title="Numbers, labels or expressions, written as they are typed"><input type="radio" name="ab-from" checked={from === 'typed'} onChange={() => setFrom('typed')} /><span>Values typed here</span></label>}
          {isData && <label className="check" title="Values counted up from the first: the addresses of a screen's rows are $0400, 40, 25"><input type="radio" name="ab-from" checked={from === 'sequence'} onChange={() => setFrom('sequence')} /><span>A sequence</span></label>}
        </div>}
        {isData && from === 'typed' && <label className="field ab-typed"><span>Values <span className="muted">· numbers ($1000, %1010, 4096), labels or expressions, with commas or spaces between them</span></span>
          <textarea aria-label="Values" className="mono" rows={3} value={valuesText} spellCheck={false} autoFocus placeholder={shape === 'bytes' ? '1, 2, $ff, %1010, <start' : '$0400, irq1, irq2 + 1'}
            onChange={e => setValuesText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) insert(); }} /></label>}
        {isData && from === 'sequence' && <div className="ab-row">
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
        {isFill && <div className="ab-row">
          <label className="gfxv-field small" title="How many bytes: 1 to 65536">Bytes<input className="mono ab-num" aria-label="How many" value={count} spellCheck={false} autoFocus onChange={e => setCount(e.target.value.replace(/[^\d]/g, ''))} /></label>
          <label className="gfxv-field small" title="The byte each of them is: $00-$ff, 0-255, %00000000">Value<input className="mono ab-num" aria-label="Value" value={fillValue} spellCheck={false} onChange={e => setFillValue(e.target.value)} /></label>
        </div>}
        {isText && <>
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
        {from === 'library' && <div className="ab-lib" role="listbox" aria-label="The library's">
          {!ofKind.length ? <p className="muted small ab-none">{listing ? `The library has no ${LIB_WORD[kind]} yet: add some from a project's blocks (Add to library), or put files in its folder.` : 'Reading the library…'}</p>
            : ofKind.map(i => (
              <div key={i.file} role="option" aria-selected={libSel?.file === i.file} className={cx('lib-row', libSel?.file === i.file && 'on')} onClick={() => setLibSel(i)} onDoubleClick={() => { setLibSel(i); }} title={i.file}>
                <div className="lib-row-pic">{i.kind === 'sid' ? <Icon name="music" size={18} />
                  : <LibraryThumb item={i} mc={!!i.mc} colors={i.colors ?? LIB_COLORS} per={i.kind === 'chars' ? 8 : i.kind === 'bitmaps' ? 1 : 2} count={i.kind === 'chars' ? 16 : 2} scale={1} max={48} />}</div>
                <div className="lib-row-meta"><div className="lib-row-name">{i.name}</div><div className="muted small">{fmtBytes(i.data.length)}{i.mc ? ' · multicolour' : ''}</div></div>
              </div>
            ))}
        </div>}
        {from === 'file' && <div className="ab-row">
          <button className="btn small" onClick={() => void pick()}><Icon name="folder" size={13} />{picked ? 'Another file…' : 'Choose a file…'}</button>
          {picked && <span className="small"><span className="mono">{picked.inside ?? picked.name}</span> <span className="muted">· {fmtBytes(picked.bytes.length)}{picked.inside ? ' · in the project' : ''}</span></span>}
          {pickError && <span className="small err-text">{pickError}</span>}
        </div>}
        {from === 'empty' && (kind === 'sprite' || kind === 'charset' || isData) && <div className="ab-row">
          <label className="gfxv-field small">{kind === 'sprite' ? 'Sprites' : kind === 'charset' ? 'Chars' : shapeInfo.word}
            <input className="mono ab-num" aria-label="How many" value={count} spellCheck={false} onChange={e => setCount(e.target.value.replace(/[^\d]/g, ''))} /></label>
        </div>}
        {ok && kind !== 'music' && <div className="ab-what">
          {(kind === 'sprite' || kind === 'charset' || (kind === 'bitmap' && ok.picture)) && ok.bytes.some(v => v) && <LibraryThumb item={{ kind: kind === 'sprite' ? 'sprites' : kind === 'charset' ? 'chars' : 'bitmaps', data: ok.bytes }} mc={drawMc} colors={libSel?.colors ?? LIB_COLORS}
            per={kind === 'charset' ? 32 : kind === 'bitmap' ? 1 : 8} count={kind === 'charset' ? 128 : 16} scale={kind === 'bitmap' ? 1 : 2} max={kind === 'bitmap' ? 240 : 300} />}
          {isCurve && ok.raw && <CurveGraph raw={ok.raw} bits={shape === 'bytes' ? 8 : 16} />}
          <span className="muted small">{isCurve ? `${asmCurveText(curveNow)}${shape !== 'bytes' ? `; ${dataWhat(shape, curveNow.count, ok.bytes.length)}` : ''}` : isFill ? `${ok.bytes.length} byte${ok.bytes.length === 1 ? '' : 's'} of $${ok.bytes[0].toString(16).padStart(2, '0')}` : isText && ok.texts ? textWhat(ok.texts, ok.bytes.length) : isData && shape !== 'bytes' ? dataWhat(shape, ok.values?.length ?? Math.ceil(ok.bytes.length / 2), ok.bytes.length) : blockWhat(kind, ok.bytes.length, !!ok.picture)}</span>
        </div>}
        {sid && <p className="small ab-sid mono">{sid.name || '(no name)'}{sid.author && sid.author !== '<?>' ? ` · ${sid.author}` : ''} · ${h4(sid.location)}-${h4(sid.location + sid.size - 1)} · init ${h4(sid.init)}{sid.play ? ` · play $${h4(sid.play)}` : ' · no play (it plays from its interrupt)'}</p>}
        <div className="ab-grid">
          <label className="field"><span>Name (its label)</span><input aria-label="Name" className={cx('mono', labelProblem && label && 'bad')} value={name} spellCheck={false} onChange={e => { setName(e.target.value); setNamed(true); }} onKeyDown={e => { if (e.key === 'Enter') insert(); }} /></label>
          {info.mc && <label className="check ab-mc"><input type="checkbox" checked={drawMc} onChange={e => setMc(e.target.checked)} /><span>Multicolour</span></label>}
        </div>
        {!isText && !isFill && <div className="ab-row" role="radiogroup" aria-label="Written as">
          <span className="ab-head">Written as</span>
          {isCurve && p.script && <label className="check" title="A script block: the waveform script makes the table and the block holds it. Its inputs in the source say the curve; Edit… on the block gives every one of the script's (24 shapes, phase, duty, harmonics, an envelope, steps, noise, rounding, upside down, back to front, mirrored), and Run again makes it anew"><input type="radio" name="ab-as" checked={asScript} onChange={() => setAs('script')} />
            <span>A block of the script {waveScript?.script.name ?? WAVEFORM_SCRIPT}</span></label>}
          <label className="check"><input type="radio" name="ab-as" checked={!asFile && !asFormula && !asScript} onChange={() => setAs('bytes')} /><span>{isData && shape === 'words' ? '.word' : '.byte'} lines {isCurve ? 'of its values' : 'in the source'}</span></label>
          {isCurve ? <label className="check" title={p.lang === '64tass' ? 'A line of its formula over range(): 64tass works the values out as it builds the program' : 'A .fill (.fillword) of its formula, i the value\'s number: Kick Assembler works the values out as it builds the program'}><input type="radio" name="ab-as" checked={asFormula} onChange={() => setAs('formula')} />
            <span>Its formula, {p.lang === '64tass' ? `${shape === 'words' ? '.word' : '.byte'} … range()` : shape === 'words' ? '.fillword' : '.fill'}</span></label>
          : <label className={cx('check', !fileOnly && 'muted')} title={fileOnly ? '' : lohi ? 'Low and high byte tables are written in the source' : 'Empty bytes and typed values are written in the source'}><input type="radio" name="ab-as" disabled={!fileOnly} checked={asFile} onChange={() => setAs('file')} />
            <span>A file of the project, {p.lang === '64tass' ? '.binary' : kind === 'music' ? 'LoadSid' : '.import binary'}</span></label>}
        </div>}
        {asScript && waveScript && <p className="muted small ab-wave" aria-label="About the script">{waveScript.from === 'template'
          ? <>The script <span className="mono">{waveScript.script.name}</span> goes in the project's scripts with the block (the template <i>{WAVE_TEMPLATE.title}</i>): a wave of 24 shapes with every input, which <i>Edit…</i> on the block gives.</>
          : <>The block calls the {waveScript.from === 'project' ? 'project\'s' : 'library\'s'} script <span className="mono">{waveScript.script.name}</span>: <i>Edit…</i> on the block gives every input it has.</>} A script block goes where the caret is.</p>}
        {asScript ? null : kind === 'music'
          ? <p className="muted small">Music goes where it is played from{sid ? `: $${h4(sid.location)}` : ''}, a <span className="mono">* =</span> there; the code after it goes on after the music.</p>
          : <div className="ab-row" role="radiogroup" aria-label="Where">
            <span className="ab-head">Where</span>
            <label className="check"><input type="radio" name="ab-where" checked={where === 'caret'} onChange={() => setWhere('caret')} /><span>At the caret{info.align > 1 ? `, aligned to $${info.align.toString(16)}` : ''}</span></label>
            <label className="check"><input type="radio" name="ab-where" checked={where === 'address'} onChange={() => setWhere('address')} /><span>At</span></label>
            <input className={cx('mono ab-num', addrProblem && where === 'address' && 'bad')} aria-label="Address" value={addr} placeholder={kind === 'bitmap' ? '$4000' : kind === 'screen' ? '$0400' : '$2000'} spellCheck={false} onFocus={() => setWhere('address')} onChange={e => { setAddr(e.target.value); setWhere('address'); }} />
          </div>}
        {filePlan && <p className="small"><span className="muted">{filePlan.bytes ? 'A copy goes in' : 'It imports'}</span> <span className="mono">{filePlan.path}</span>{filePlan.offset ? <span className="muted"> (from byte {filePlan.offset}, after its load address)</span> : null}</p>}
        {shown && <div className="ab-preview">
          <div className="muted small">{lines} line{lines === 1 ? '' : 's'} go in {p.source} above the caret's line{asScript ? ', as the script will write them' : ''}:</div>
          <pre className="mono small" aria-label="The lines">{shown.split('\n').slice(0, asScript ? 18 : 14).join('\n')}{lines > (asScript ? 18 : 14) ? `\n… ${lines - (asScript ? 18 : 14)} more` : ''}</pre>
        </div>}
        {problem && <p className="small warn-text" role="alert">{problem}</p>}
      </div>
      <div className="modal-foot">
        <span className="muted small grow">{busy ? 'The waveform script is running…' : <>Graphics and Memory show its bytes as {isData && shape === 'words' ? 'words' : lohi ? 'a table' : LIB_WORD[kind]}{kind === 'table' ? ', the Graphs button as a curve' : ''}; the rest of the program is code.</>}</span>
        <button className="btn" onClick={p.onClose}>Cancel</button>
        <button className="btn primary" disabled={!ready} onClick={insert}>Insert</button>
      </div>
    </Modal>
  );
}

const KIND_TITLE: Record<AsmBlockKind, string> = {
  sprite: 'Sprites: 64 bytes each, 21 rows of 3 bytes, aligned to 64 where the VIC can see them',
  charset: 'A charset: 8 bytes a char, aligned to 2 KB',
  bitmap: 'A bitmap of 8000 bytes, aligned to 8 KB; a picture\'s screen and colours with it',
  screen: 'A screen: 1000 bytes, 40 a row, aligned to 1 KB',
  music: 'SID music, at the address it is played from, with its init and play',
  data: 'Data: bytes, words or tables of low and high bytes; empty, from a file, typed here or a sequence',
  table: 'A table (the re-assembler\'s Table (curve/values)): a curve (a sine, a cosine, half sines, a triangle) written as a block of the waveform script, as its values or as its formula, or values empty, from a file, typed here or a sequence; bytes, words or tables of low and high bytes',
  text: 'Text typed here, in screen codes or PETSCII; each text can end with a 0, start with its length, or have bit 7 set in its last character',
  fill: 'A fill: one value repeated, as many bytes as asked (.fill)',
};
const LIB_WORD: Record<AsmBlockKind, string> = { sprite: 'sprites', charset: 'charsets', bitmap: 'bitmaps', screen: 'a screen', music: 'music', data: 'data', table: 'a table', text: 'text', fill: 'a fill' };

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

const count = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** what a text block is: its texts, their characters, and the bytes with their ends */
function textWhat(texts: readonly Uint8Array[], bytes: number): string {
  const chars = texts.reduce((n, t) => n + t.length, 0);
  return `${texts.length > 1 ? `${texts.length} texts, ` : ''}${count(chars, 'character')}${bytes !== chars || texts.length > 1 ? `, ${count(bytes, 'byte')}` : ''}`;
}
/** what a data block of words or of low/high tables is */
function dataWhat(as: AsmDataAs, values: number, bytes: number): string {
  return as === 'lohi' ? `${count(values, 'value')}: two tables of ${count(values, 'byte')}` : `${count(values, 'word')}, ${count(bytes, 'byte')}`;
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
