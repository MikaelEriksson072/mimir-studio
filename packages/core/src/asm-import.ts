/* =====================================================================
 * Import into an Assembler project (spec 10.7): files of the PC's, and the files on a disk or tape image, put in the
 * project's folder as they are or made what a source uses:
 *  - a program (a PRG) as it is, as raw bytes without its load address, as .byte lines, or disassembled into a source
 *    by the re-assembler's analysis (asmImportProgram: its code, labels and blocks marked);
 *  - a .sid, a C64 picture (Koala, Advanced Art Studio, Art Studio, Doodle!), sprites and a charset, as files a source
 *    loads (or converted: a picture to Koala or Art Studio), and a picture of the PC's (PNG, GIF, BMP, JPEG, decoded by
 *    the caller) made a multicolour or hires bitmap, sprites or a charset (rgb-picture.ts);
 *  - labels (VICE's .vs, Kick Assembler's and 64tass's symbols, name = value lines) as constants in a source, and bytes
 *    written as text (a C array, a hex dump, .byte lines of any assembler, BASIC DATA lines) as a file or .byte lines.
 * Each file can have a source made for it that loads it (or has its bytes as .byte lines instead), a block marked for
 * what it is (asmBlockText), at its address or aligned where it is imported.
 * ===================================================================== */
import type { Addr, ScriptLang, Settings, Vfs } from './types';
import { ASM_SOURCE, importsOf } from './asm-project';
import { asmBlockBytes, asmBlockText, asmLabel, assemblerSources, type AsmBlockKind, type AsmBlockRequest } from './asm-blocks';
import { analyze, render, verify } from './spaces';
import { createProject } from './project';
import { langIs } from './code-lang';
import { makePrg } from './c64/prg';
import { parsePsid, type PsidInfo } from './c64/psid';
import { pictureData, pictureFormatOf, PICTURE_INFO, readPicture, writePicture, type C64Picture, type PictureFormat } from './c64/pictures';
import { rgbCharset, rgbPicture, rgbSprites, type Rgba } from './c64/rgb-picture';
import { d64FileName, isDiskImage, parseD64, readD64File } from './c64/d64';
import { DiskEdit, diskKindOf } from './c64/diskedit';
import { isTap, readTape, tapeFileName } from './c64/tap';
import { isT64 } from './c64/t64';
import { verifyProblemText } from './group-export';
import { h2, h4 } from './util/hex';

/** what a file is, as Import reads it */
export type AsmImportKind = 'source' | 'text' | 'prg' | 'sid' | 'picture' | 'sprites' | 'charset' | 'image' | 'labels' | 'c' | 'hex' | 'bytes' | 'basic' | 'disk' | 'tape' | 'data';
/** what it becomes: the file as it is, its bytes without a load address or header, a picture converted (Koala,
 *  Art Studio), sprites or a charset made of a picture, constants in a source, a disassembled source, or (an image) its files */
export type AsmImportAs = 'copy' | 'bin' | 'koala' | 'hires' | 'sprites' | 'charset' | 'consts' | 'source' | 'files';
/** the source made with it: none, one that loads the file, or one with its bytes as .byte lines in place of the file */
export type AsmImportSrc = 'none' | 'load' | 'bytes';

/** a file to import: its name and bytes, the disk or tape image it is on, (a picture of the PC's) the picture the caller
 *  decoded, and (a file of the project's folder) its path there: taken as it is where it is, not copied */
export interface AsmImportItem { name: string; bytes: Uint8Array; from?: string | null; rgba?: Rgba | null; inside?: string | null }

export interface AsmImportInfo {
  kind: AsmImportKind;
  /** what it is, in a few words */
  what: string;
  /** its bytes and where they go: a PRG's after its load address, the numbers of a text (null: not said) */
  data?: { start: Addr | null; bytes: Uint8Array } | null;
  labels?: [string, number][];
  sid?: PsidInfo;
  picture?: { format: PictureFormat; pic: C64Picture };
  /** why it can only be copied (a text that says no bytes, a picture that was not read) */
  problem?: string | null;
}

/** a choice of what a file becomes */
export interface AsmImportChoice {
  as: AsmImportAs;
  label: string;
  /** the sources it can have made with it (the first the default); none: it is one, or has none */
  srcs: AsmImportSrc[];
  /** it can be drawn multicolour or hires (sprites, a charset) */
  mc?: boolean;
}

/** what is chosen for a file */
export interface AsmImportPick { as: AsmImportAs; src: AsmImportSrc; mc?: boolean; at?: Addr | null }

/** where the files go: the folder chosen (null: each by its kind, the sources beside the main file), the project's
 *  main file, the paths taken (the planned ones are added) and the program's names (a new label is another) */
export interface AsmImportContext { lang: ScriptLang; folder: string | null; main: string | null; taken: Set<string>; names: Set<string> }

/** a file Import writes: a text or bytes */
export interface AsmImportFile { path: string; text?: string; bytes?: Uint8Array }
export interface AsmImportOut { files: AsmImportFile[]; open: string | null; problem: string | null; note: string | null }

/* ---- what a file is ---- */

const extOf = (name: string) => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';
const stemOf = (name: string) => name.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') || 'file';
const PC_PICTURE = /^(png|gif|bmp|jpe?g|webp)$/;
export const ASM_IMPORT_PICTURES = ['png', 'gif', 'bmp', 'jpg', 'jpeg', 'webp'];
const kb = (n: number) => (n < 1024 ? `${n} bytes` : `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`);
const span = (start: Addr, n: number) => `$${h4(start)}-$${h4(Math.min(0xffff, start + n - 1))}`;

/** the bytes are a text: no control codes but tab, CR, LF and form feed (and none of 0) */
function isText(b: Uint8Array): boolean {
  const n = Math.min(b.length, 64 * 1024);
  if (!n) return false;
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13 && c !== 12 && c !== 26)) return false; }
  return true;
}
const textOf = (b: Uint8Array) => new TextDecoder('utf-8').decode(b).replace(/^﻿/, '');

/** a number as assemblers and C write it: $1f, 0x1f, &1f, %101, 0b101, 31, 'A' (null: not one) */
export function importNumber(s: string): number | null {
  const t = s.trim();
  let m: RegExpExecArray | null;
  if ((m = /^(?:\$|0x|&h?)([0-9a-f]+)$/i.exec(t))) return parseInt(m[1], 16);
  if ((m = /^([0-9a-f]+)h$/i.exec(t)) && /^\d/.test(t)) return parseInt(m[1], 16);
  if ((m = /^(?:%|0b)([01]+)$/i.exec(t))) return parseInt(m[1], 2);
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  if ((m = /^'(.)'$/.exec(t))) return m[1].charCodeAt(0);
  return null;
}

/** Labels in a text: VICE's (`al C:0810 .loop`), Kick Assembler's symbols (`.label loop=$0810`, `.const`, `.var`),
 *  `name = value` (64tass, ACME, ca65 …), `name equ value`; a name with a namespace's dot gets _ for it. */
export function parseImportLabels(text: string): [string, number][] {
  const out: [string, number][] = [], seen = new Set<string>();
  const add = (n: string, v: number | null) => {
    if (v == null || v < 0 || v > 0xffff) return;
    const name = n.replace(/^[.@!]+/, '').replace(/[.:]+/g, '_');
    if (!/^[A-Za-z_]\w*$/.test(name) || seen.has(name)) return;
    seen.add(name); out.push([name, v]);
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s*(\/\/|;).*$/, '').trim();
    if (!line) continue;
    let m: RegExpExecArray | null;
    if ((m = /^al\s+(?:[A-Z]:)?\$?([0-9a-f]{1,4})\s+(\S+)$/i.exec(line))) add(m[2], parseInt(m[1], 16));
    else if ((m = /^\.(?:label|const|var|equ)\s+([A-Za-z_.@][\w.]*)\s*[=,]\s*(\S+)$/i.exec(line))) add(m[1], importNumber(m[2]));
    else if ((m = /^([A-Za-z_.@][\w.]*):?\s*(?::?=|\bequ\b|\.equ\b|\.set\b)\s*(\S+)$/i.exec(line))) add(m[1], importNumber(m[2]));
  }
  return out;
}

/** The bytes of a C array (`{ 0x12, 34, … }`, the first in the text) and the address a `#define …_ADDR` (or _LOAD, _START)
 *  gives them, or why there are none. */
export function parseImportC(text: string): { start: Addr | null; bytes: Uint8Array; arrays: number } | { problem: string } {
  const body = text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
  const arrays = [...body.matchAll(/=\s*\{([^{}]*)\}/g)];
  if (!arrays.length) return { problem: 'no array of numbers ({ … })' };
  const vals: number[] = [];
  for (const t of arrays[0][1].split(',').map(x => x.trim()).filter(Boolean)) {
    const v = importNumber(t.replace(/[uUlL]+$/, ''));
    if (v == null || v > 255) return { problem: `${t} is not a byte` };
    vals.push(v);
  }
  if (!vals.length) return { problem: 'the array is empty' };
  const d = /#define\s+\w*_(?:ADDR|ADDRESS|LOAD|START)\s+(\S+)/i.exec(body);
  const start = d ? importNumber(d[1]) : null;
  return { start: start != null && start <= 0xffff ? start : null, bytes: Uint8Array.from(vals), arrays: arrays.length };
}

/** A hex dump's bytes: lines of an address and bytes (Mimir's `0801  0b 08 …  text`, VICE's monitor `>C:0801  0b 08 0a
 *  00  9e 32 …`, `0801: 0b 08`, `$0801 0b 08`), the text after them left out (3 spaces or more before it, or past as
 *  many bytes as the lines step by); or lines of bytes alone after a first with an address. Each stretch the addresses
 *  skip to is a part of its own. */
export function parseImportHex(text: string): { parts: { start: Addr; bytes: Uint8Array }[] } | { problem: string } {
  const rows: { at: number | null; bytes: number[] }[] = [];
  let lines = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    lines++;
    const m = /^\s*(?:>?[A-Z]:|\$|0x)?([0-9a-f]{4})(?::|\s)\s*(.*)$/i.exec(raw);
    const rest = m ? m[2] : raw.trim();
    const bytes: number[] = [];
    // tokens of two hex digits, one or two spaces between them
    const t = /^([0-9a-f]{2})(?=\s|$)( {1,2}|\t|$)/i;
    let s = rest;
    for (let k: RegExpExecArray | null; (k = t.exec(s)); ) { bytes.push(parseInt(k[1], 16)); s = s.slice(k[0].length); if (!k[2] || /^ /.test(s)) break; }
    if (!bytes.length) continue;
    rows.push({ at: m ? parseInt(m[1], 16) : null, bytes });
  }
  if (!rows.length || rows[0].at == null) return { problem: 'no lines of an address and bytes' };
  if (rows.length < lines / 2) return { problem: 'most of its lines are not an address and bytes' };
  // how many bytes a line has, from how the addresses step (a line's text read as bytes is cut off there)
  const steps = new Map<number, number>();
  for (let i = 1; i < rows.length; i++) if (rows[i].at != null && rows[i - 1].at != null) { const d = rows[i].at! - rows[i - 1].at!; if (d > 0 && d <= 64) steps.set(d, (steps.get(d) ?? 0) + 1); }
  const step = [...steps].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const parts: { start: Addr; bytes: number[] }[] = [];
  let at = rows[0].at!;
  for (const [i, r] of rows.entries()) {
    const next = rows[i + 1]?.at;
    const room = r.at != null && next != null && next > r.at ? next - r.at : step;
    const b = room != null ? r.bytes.slice(0, room) : r.bytes;
    if (r.at != null) at = r.at;
    const last = parts[parts.length - 1];
    if (last && last.start + last.bytes.length === at) last.bytes.push(...b); else parts.push({ start: at, bytes: [...b] });
    at += b.length;
  }
  if (parts.some(p => p.start + p.bytes.length > 0x10000)) return { problem: 'its bytes go past $ffff' };
  return { parts: parts.map(p => ({ start: p.start, bytes: Uint8Array.from(p.bytes) })) };
}

const BYTE_DIRS = /^(?:\.byte|\.by|\.db|db|!byte|!by|!08|!8|dc\.b|\.dc\.b|\.char|\.fcb|\.dfb|byte)$/i;
const WORD_DIRS = /^(?:\.word|\.wo|\.dw|dw|!word|!wo|!16|dc\.w|\.dc\.w|\.addr|\.fdb|word)$/i;
/** The bytes of .byte lines of any assembler (`.byte`, `!byte`, `dc.b`, `db`, `.word` …, numbers only) and where a
 *  `* =` (`.org`, `.pc =`) puts them; or the first line that is not one. */
export function parseImportBytes(text: string): { parts: { start: Addr | null; bytes: Uint8Array }[] } | { problem: string } {
  const parts: { start: Addr | null; bytes: number[] }[] = [];
  let any = false;
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.replace(/\s*(\/\/|;).*$/, '').trim();
    if (!line) continue;
    let m: RegExpExecArray | null;
    if ((m = /^(?:\*\s*=|\.org\b|org\b|\.pc\s*=)\s*(\S+?)(?:\s+".*")?$/i.exec(line))) {
      const v = importNumber(m[1]);
      if (v == null || v > 0xffff) return { problem: `line ${i + 1}: ${m[1]} is not an address` };
      parts.push({ start: v, bytes: [] });
      continue;
    }
    // (a label before it is left out, and one on a line of its own: 64tass's has no colon)
    if (/^[A-Za-z_.@][\w.]*:?$/.test(line)) continue;
    const body = line.replace(/^[A-Za-z_.@][\w.]*:\s*/, '').replace(/^[A-Za-z_][\w]*\s+(?=[.!]?\w+\s)/, w => (BYTE_DIRS.test(w.trim()) || WORD_DIRS.test(w.trim()) ? w : ''));
    if (!body) continue;
    const d = /^(\S+)\s+(.+)$/.exec(body);
    const word = d && WORD_DIRS.test(d[1]);
    if (!d || (!BYTE_DIRS.test(d[1]) && !word)) return { problem: `line ${i + 1} is not a line of bytes: ${raw.trim().slice(0, 40)}` };
    if (!parts.length) parts.push({ start: null, bytes: [] });
    for (const t of d[2].split(',')) {
      const v = importNumber(t);
      if (v == null || v > (word ? 0xffff : 0xff)) return { problem: `line ${i + 1}: ${t.trim()} is not a ${word ? 'word' : 'byte'}` };
      if (word) parts[parts.length - 1].bytes.push(v & 255, v >> 8); else parts[parts.length - 1].bytes.push(v);
      any = true;
    }
  }
  if (!any) return { problem: 'no .byte lines' };
  return { parts: parts.filter(p => p.bytes.length).map(p => ({ start: p.start, bytes: Uint8Array.from(p.bytes) })) };
}

/** The bytes of a BASIC program's DATA lines (as text: `100 data 169,0,141`), and where its POKE loop puts them
 *  (`poke 49152+i,b`, `poke 49152+x`); or why there are none. */
export function parseImportBasic(text: string): { start: Addr | null; bytes: Uint8Array } | { problem: string } {
  const vals: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*\d+\s*(.*)$/.exec(raw);
    if (!m) continue;
    for (const st of m[1].split(':')) {
      const d = /^\s*data\s*(.*)$/i.exec(st);
      if (!d) continue;
      for (const t of d[1].split(',')) {
        const v = importNumber(t);
        if (v == null || v > 255) return { problem: `${t.trim()} in a DATA line is not a byte` };
        vals.push(v);
      }
    }
  }
  if (!vals.length) return { problem: 'no DATA lines' };
  const p = /poke\s*(\d{1,5})\s*\+/i.exec(text);
  const start = p ? Number(p[1]) : null;
  return { start: start != null && start <= 0xffff ? start : null, bytes: Uint8Array.from(vals) };
}

/** parts joined into one stretch from the first (what is between them 0), as a file of bytes has them */
function joined(parts: readonly { start: Addr | null; bytes: Uint8Array }[]): { start: Addr | null; bytes: Uint8Array } {
  if (parts.length === 1 || parts.some(p => p.start == null)) {
    const n = parts.reduce((s, p) => s + p.bytes.length, 0), out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p.bytes, o); o += p.bytes.length; }
    return { start: parts[0]?.start ?? null, bytes: out };
  }
  const lo = Math.min(...parts.map(p => p.start!)), hi = Math.max(...parts.map(p => p.start! + p.bytes.length));
  const out = new Uint8Array(hi - lo);
  for (const p of parts) out.set(p.bytes, p.start! - lo);
  return { start: lo, bytes: out };
}

/** What a file to import is: a source, a program, a .sid, a picture, sprites, a charset, labels, bytes as text, a
 *  disk or tape image, or data. */
export function asmImportInfo(item: AsmImportItem): AsmImportInfo {
  const { name, bytes } = item, ext = extOf(name);
  if (/^(d64|g64|d81)$/.test(ext) || (isDiskImage(bytes) && ext !== 'prg') || (ext !== 'prg' && diskKindOf(bytes) === 'd81')) {
    const l = asmImportImageFiles(item);
    return 'problem' in l ? { kind: 'disk', what: 'a disk image', problem: l.problem } : { kind: 'disk', what: `${l.title}, ${l.files.length} file${l.files.length === 1 ? '' : 's'}` };
  }
  if (/^(tap|t64)$/.test(ext) || isTap(bytes) || isT64(bytes)) {
    const l = asmImportImageFiles(item);
    return 'problem' in l ? { kind: 'tape', what: 'a tape image', problem: l.problem } : { kind: 'tape', what: `${l.title}, ${l.files.length} file${l.files.length === 1 ? '' : 's'}` };
  }
  if (PC_PICTURE.test(ext)) {
    const r = item.rgba;
    return r ? { kind: 'image', what: `a picture, ${r.width}×${r.height}` } : { kind: 'image', what: 'a picture', problem: 'it was not read as a picture' };
  }
  const pf = pictureFormatOf(name);
  if (pf) {
    const p = readPicture(pf, bytes);
    return 'problem' in p ? { kind: 'picture', what: `a${/^[AEIOU]/.test(PICTURE_INFO[pf].label) ? 'n' : ''} ${PICTURE_INFO[pf].label} picture`, problem: p.problem }
      : { kind: 'picture', what: `a${/^[AEIOU]/.test(PICTURE_INFO[pf].label) ? 'n' : ''} ${PICTURE_INFO[pf].label} picture, ${p.mc ? 'multicolour' : 'hires'}`, picture: { format: pf, pic: p } };
  }
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (ext === 'sid' || magic === 'PSID' || magic === 'RSID') {
    try {
      const s = parsePsid(bytes);
      return { kind: 'sid', what: `music: ${s.name || '(no name)'}${s.author && s.author !== '<?>' ? ` by ${s.author}` : ''}, ${span(s.location, s.size)}`, sid: s, data: { start: s.location, bytes: s.data } };
    } catch { return { kind: 'data', what: kb(bytes.length), problem: 'not a PSID or RSID file' }; }
  }
  if (/^(spr|spd)$/.test(ext) || /^(chr|64c|fnt|font)$/.test(ext)) {
    const kind: AsmBlockKind = /^(spr|spd)$/.test(ext) ? 'sprite' : 'charset';
    const r = asmBlockBytes(kind, name, bytes);
    if ('problem' in r) return { kind: kind === 'sprite' ? 'sprites' : 'charset', what: kb(bytes.length), problem: r.problem };
    const n = kind === 'sprite' ? Math.ceil(r.bytes.length / 64) : r.bytes.length >> 3;
    return { kind: kind === 'sprite' ? 'sprites' : 'charset', what: `${n} ${kind === 'sprite' ? 'sprite' : 'char'}${n === 1 ? '' : 's'}`, data: { start: r.offset ? bytes[0] | (bytes[1] << 8) : null, bytes: r.bytes } };
  }
  if (ASM_SOURCE.test(name)) return { kind: 'source', what: 'a source' };
  if (isText(bytes)) {
    const text = textOf(bytes);
    const labels = () => { const l = parseImportLabels(text); return l.length ? { kind: 'labels' as const, what: `${l.length} label${l.length === 1 ? '' : 's'}`, labels: l } : null; };
    const c = () => { const r = parseImportC(text); return 'problem' in r ? null : { kind: 'c' as const, what: `a C array, ${kb(r.bytes.length)}${r.start != null ? ` for ${span(r.start, r.bytes.length)}` : ''}${r.arrays > 1 ? ` (the first of ${r.arrays})` : ''}`, data: r }; };
    const hex = () => { const r = parseImportHex(text); if ('problem' in r) return null; const j = joined(r.parts); return { kind: 'hex' as const, what: `a hex dump, ${kb(j.bytes.length)} for ${span(j.start!, j.bytes.length)}${r.parts.length > 1 ? ` in ${r.parts.length} stretches` : ''}`, data: j }; };
    const byteLines = () => { const r = parseImportBytes(text); if ('problem' in r) return null; const j = joined(r.parts); return { kind: 'bytes' as const, what: `.byte lines, ${kb(j.bytes.length)}${j.start != null ? ` for ${span(j.start, j.bytes.length)}` : ''}`, data: j }; };
    const basic = () => { const r = parseImportBasic(text); return 'problem' in r ? null : { kind: 'basic' as const, what: `BASIC DATA lines, ${kb(r.bytes.length)}${r.start != null ? ` for ${span(r.start, r.bytes.length)}` : ''}`, data: r }; };
    const tries = /^(vs|sym|lbl|labels|lab|vice)$/.test(ext) ? [labels] : /^(h|c)$/.test(ext) ? [c] : ext === 'bas' ? [basic] : [hex, c, byteLines, basic, labels];
    for (const t of tries) { const r = t(); if (r) return r; }
    return { kind: 'text', what: `a text, ${kb(bytes.length)}` };
  }
  if (ext === 'prg' && bytes.length >= 3) {
    const load = bytes[0] | (bytes[1] << 8), n = bytes.length - 2;
    if (load + n > 0x10000) return { kind: 'data', what: kb(bytes.length), problem: `its bytes from $${h4(load)} go past $ffff` };
    return { kind: 'prg', what: `a program, ${span(load, n)} (${kb(n)})${load === 0x0801 ? ', BASIC' : ''}`, data: { start: load, bytes: bytes.slice(2) } };
  }
  return { kind: 'data', what: kb(bytes.length), data: { start: null, bytes } };
}

/* ---- the files on a disk or tape image ---- */

/** a file of a disk or tape image: its name for the project's folder, what it is and its bytes (a program's with its
 *  load address first) */
export interface AsmImageFile { name: string; c64: string; type: string; bytes: Uint8Array; note?: string }

/** The files on a disk image (D64, G64, D81) or a tape image (TAP, T64), or why it is not read. */
export function asmImportImageFiles(item: AsmImportItem): { title: string; files: AsmImageFile[] } | { problem: string } {
  const b = item.bytes, ext = extOf(item.name);
  try {
    if (ext === 'd81' || diskKindOf(b) === 'd81') {
      const d = new DiskEdit(b), files: AsmImageFile[] = [];
      for (const f of d.files) {
        if (f.type === 'DEL' || f.type === 'CBM' || f.type === 'REL') continue;
        try { files.push({ name: d64FileName({ name: f.name, type: f.type }), c64: f.name, type: f.type, bytes: d.read(f.name) }); }
        catch (e) { files.push({ name: d64FileName({ name: f.name, type: f.type }), c64: f.name, type: f.type, bytes: new Uint8Array(0), note: (e as Error).message }); }
      }
      return { title: `a D81 disk "${d.name}"`, files };
    }
    if (isDiskImage(b)) {
      const d = parseD64(b), files: AsmImageFile[] = [];
      for (const f of d.files) {
        if (f.type === 'DEL' || f.type === 'REL') continue;
        let bytes: Uint8Array = new Uint8Array(0), note: string | undefined;
        try { bytes = readD64File(b, f); } catch (e) { note = (e as Error).message; }
        if (f.pastEnd) note = 'cut short: it goes on past the image\'s last track';
        files.push({ name: d64FileName(f), c64: f.name, type: f.type, bytes, ...(note ? { note } : {}) });
      }
      return { title: `a ${d.format} disk "${d.name}"`, files };
    }
    if (isTap(b) || isT64(b)) {
      const t = readTape(b), files: AsmImageFile[] = [];
      for (const f of t.files) {
        const prg = f.type !== 'SEQ' && f.type !== 'DATA' && f.type !== 'END' && f.load != null;
        if (f.type === 'END' || !f.data.length) continue;
        files.push({ name: tapeFileName(f), c64: f.name, type: f.type === 'BASIC' ? 'PRG' : f.type, bytes: prg ? makePrg(f.load!, f.data) : f.data });
      }
      return { title: t.t64 ? `a T64 tape "${t.t64.name}"` : 'a TAP tape', files };
    }
  } catch (e) { return { problem: (e as Error).message }; }
  return { problem: 'not a disk image (D64, G64, D81) or a tape image (TAP, T64)' };
}

/* ---- what a file can become ---- */

/** the default for a picture of the PC's: sprites when it is a grid of them, a charset when a small grid of chars, else
 *  a multicolour bitmap */
function imageAs(r: Rgba | null | undefined): AsmImportAs {
  if (!r) return 'copy';
  const bitmap = (r.width === 320 || r.width === 160 || r.width === 384) && (r.height === 200 || r.height === 272);
  if (!bitmap && r.width % 24 === 0 && r.height % 21 === 0 && (r.width / 24) * (r.height / 21) <= 256) return 'sprites';
  if (!bitmap && r.width % 8 === 0 && r.height % 8 === 0 && (r.width / 8) * (r.height / 8) <= 256) return 'charset';
  return 'koala';
}

/** What a file can become, the default first; and the source each can have made with it. */
export function asmImportChoices(item: AsmImportItem, info: AsmImportInfo): AsmImportChoice[] {
  const ext = extOf(item.name) || 'bin', copy = (srcs: AsmImportSrc[] = ['none']): AsmImportChoice => ({ as: 'copy', label: `As it is (.${ext})`, srcs });
  const load = (first: 'load' | 'none' = 'load'): AsmImportSrc[] => (first === 'load' ? ['load', 'none', 'bytes'] : ['none', 'load', 'bytes']);
  if (info.problem && info.kind !== 'disk' && info.kind !== 'tape') return [copy()];
  switch (info.kind) {
    case 'prg': return [copy(load('none')), { as: 'bin', label: 'Raw bytes (.bin), without its load address', srcs: load('none') }, { as: 'source', label: 'Disassembled into a source (.asm): code, labels and blocks', srcs: [] }];
    case 'sid': return [copy(load()), { as: 'bin', label: 'The music (.bin), without the .sid\'s header', srcs: load() }];
    case 'picture': {
      const p = info.picture!, f = p.format;
      // (a source loads a Koala or Art Studio file where it is: the others' layout is converted first)
      const conv: AsmImportChoice = p.pic.mc ? { as: 'koala', label: 'Converted to Koala Painter (.kla)', srcs: load() } : { as: 'hires', label: 'Converted to Art Studio (.art)', srcs: load() };
      return f === 'koala' || f === 'art' ? [copy(load())] : [conv, copy()];
    }
    case 'sprites': case 'charset': return [{ ...copy(load()), mc: true }];
    case 'image': {
      const all: AsmImportChoice[] = [
        { as: 'koala', label: 'A multicolour picture, 160×200 (Koala Painter .kla)', srcs: load() },
        { as: 'hires', label: 'A hires picture, 320×200 (Art Studio .art)', srcs: load() },
        { as: 'sprites', label: 'Sprites (.spr), 24×21 each', srcs: load(), mc: true },
        { as: 'charset', label: 'A charset (.bin), 8×8 chars', srcs: load(), mc: true },
        copy(),
      ];
      if (!item.rgba) return [copy()];
      const first = imageAs(item.rgba);
      return [...all.filter(c => c.as === first), ...all.filter(c => c.as !== first)];
    }
    case 'labels': return [{ as: 'consts', label: 'Constants in a source (.asm)', srcs: [] }, copy()];
    case 'c': case 'hex': case 'bytes': case 'basic': return [{ as: 'bin', label: 'Its bytes (.bin)', srcs: load() }, copy()];
    case 'disk': case 'tape': return info.problem ? [copy()] : [{ as: 'files', label: 'Its files (chosen below)', srcs: [] }, copy()];
    case 'data': return [copy(['none', 'load', 'bytes'])];
    default: return [copy()];
  }
}

/** the default pick of a file: its first choice with that choice's first source, multicolour when the file is said to be */
export function asmImportDefault(item: AsmImportItem, info: AsmImportInfo): AsmImportPick {
  const c = asmImportChoices(item, info)[0];
  return { as: c.as, src: c.srcs[0] ?? 'none', mc: c.mc ? !!(item.rgba && c.as === 'sprites' && item.rgba.width % 12 === 0 && item.rgba.width % 24 !== 0) : undefined, at: info.data?.start ?? null };
}

/* ---- the files a pick writes ---- */

const slash = (f: string) => (f && !f.endsWith('/') ? `${f}/` : f);
const folderOf = (p: string) => { const i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); };
/** `to` as a path from the folder `from` (both in the project, `from` ending in / or empty) */
const relTo = (from: string, to: string) => {
  const a = from.split('/').filter(Boolean), b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
};
/** a path the folder does not have yet (any case): `name-2.ext`, `name-3.ext` … */
function unique(ctx: AsmImportContext, path: string): string {
  const dot = path.lastIndexOf('.'), cut = dot > path.lastIndexOf('/') ? dot : path.length;
  let p = path;
  for (let n = 2; ctx.taken.has(p.toLowerCase()); n++) p = `${path.slice(0, cut)}-${n}${path.slice(cut)}`;
  ctx.taken.add(p.toLowerCase());
  return p;
}
/** a label the program does not have yet */
function newLabel(ctx: AsmImportContext, base: string): string {
  const b = asmLabel(base);
  let n = b;
  for (let i = 2; ctx.names.has(n); i++) n = `${b}_${i}`;
  ctx.names.add(n);
  return n;
}
/** the folder a file of `kind` goes in (each by its kind: Insert block's folders, the sources beside the main file) */
const folderFor = (ctx: AsmImportContext, kind: 'data' | 'music' | 'bitmaps' | 'sprites' | 'charsets' | 'source' | 'top') =>
  ctx.folder != null ? slash(ctx.folder) : kind === 'source' ? folderOf(ctx.main ?? '') : kind === 'top' ? '' : `${kind}/`;

const comment = (lang: ScriptLang) => (langIs(lang) === '64tass' ? ';' : '//');

/** The files a pick of a file writes (a disassembled source is asmImportProgram's: see asmImportProgramFiles). */
export function asmImportPlan(item: AsmImportItem, info: AsmImportInfo, pick: AsmImportPick, ctx: AsmImportContext): AsmImportOut {
  const stem = stemOf(item.name), ext = extOf(item.name);
  const none = (problem: string): AsmImportOut => ({ files: [], open: null, problem, note: null });
  const fromText = `${item.name}${item.from ? ` on ${item.from}` : ''}`;
  if (pick.as === 'files') return none('its files are imported one by one');
  if (pick.as === 'source') return none('a disassembled source is made by asmImportProgram');

  /** a source of the block: the file it loads (or none: .byte lines); `before`: lines before the block (its name's) */
  const source: SourceOf = (r, file, what, before) => {
    const at = folderFor(ctx, 'source'), path = unique(ctx, `${at}${stem}.asm`);
    const name = newLabel(ctx, stem);
    const t = asmBlockText({ ...r, lang: ctx.lang, name, file: file ? { path: relTo(at, file.path), ...(file.offset ? { offset: file.offset } : {}) } : null });
    const pre = before?.(name, langIs(ctx.lang) === '64tass') ?? [];
    return { path, text: `${comment(ctx.lang)} ${what}: ${fromText}, imported by Mimir Studio\n\n${pre.length ? `${pre.join('\n')}\n` : ''}${t.text}` };
  };
  const out = (files: AsmImportFile[], note: string | null = null): AsmImportOut => ({ files, open: files.find(f => f.text != null)?.path ?? files[0]?.path ?? null, problem: null, note });
  const at = pick.at ?? null;

  switch (pick.as) {
    case 'consts': {
      const c = comment(ctx.lang), tass = langIs(ctx.lang) === '64tass', labels = info.labels ?? [];
      if (!labels.length) return none('it has no labels');
      const w = Math.max(...labels.map(([n]) => n.length));
      let had = 0;
      const lines = labels.map(([n, v]) => {
        const val = v <= 0xff ? `$${h2(v)}` : `$${h4(v)}`, line = tass ? `${n.padEnd(w)} = ${val}` : `.label ${n.padEnd(w)} = ${val}`;
        if (ctx.names.has(n)) { had++; return `${c} ${line}    (the program has ${n} already)`; }
        ctx.names.add(n);
        return line;
      });
      const path = unique(ctx, `${folderFor(ctx, 'source')}${stem}.asm`);
      return out([{ path, text: `${c} the labels of ${fromText} (${labels.length}), imported by Mimir Studio\n\n${lines.join('\n')}\n` }],
        had ? `${had} of its names the program has already: those lines are comments` : null);
    }
    case 'copy': {
      const folder: Parameters<typeof folderFor>[1] = info.kind === 'source' || info.kind === 'labels' ? 'source' : info.kind === 'text' || info.kind === 'disk' || info.kind === 'tape' ? 'top'
        : info.kind === 'sid' ? 'music' : info.kind === 'picture' || info.kind === 'image' ? 'bitmaps' : info.kind === 'sprites' ? 'sprites' : info.kind === 'charset' ? 'charsets' : 'data';
      if (pick.src === 'bytes') return out([sourceOf(info, pick, null, at, source, item)]);
      // (a file of the project's folder is loaded where it is)
      const file = { path: item.inside ?? unique(ctx, `${folderFor(ctx, folder)}${stem}${ext ? `.${ext}` : ''}`), bytes: item.bytes };
      if (pick.src === 'none') return item.inside ? none(`it is in the project already: ${item.inside}`) : out([file]);
      const offset = info.kind === 'prg' ? 2 : info.kind === 'picture' ? 2 : info.kind === 'sprites' || info.kind === 'charset' ? (info.data?.start != null ? 2 : 0) : 0;
      const made = sourceOf(info, pick, { path: file.path, offset }, at, source, item);
      return out(item.inside ? [made] : [file, made]);
    }
    case 'bin': {
      const bytes = info.kind === 'sid' ? info.sid!.data : info.data?.bytes;
      if (!bytes) return none('it has no bytes to write');
      if (pick.src === 'bytes') return out([sourceOf(info, pick, null, at, source, item)]);
      const file = { path: unique(ctx, `${folderFor(ctx, info.kind === 'sid' ? 'music' : 'data')}${stem}.bin`), bytes };
      if (pick.src === 'none') return out([file]);
      return out([file, sourceOf(info, pick, { path: file.path }, at, source, item)]);
    }
    case 'koala': case 'hires': {
      const pic = info.kind === 'image' ? (item.rgba ? rgbPicture(item.rgba, pick.as === 'koala') : null) : info.picture?.pic ?? null;
      if (!pic) return none('it was not read as a picture');
      const fmt: PictureFormat = pick.as === 'koala' ? 'koala' : 'art';
      const p = fmt === 'koala' ? { ...pic, mc: true } : { ...pic, mc: false };
      const what = `a ${p.mc ? 'multicolour' : 'hires'} picture`;
      if (pick.src === 'bytes') return out([source({ kind: 'bitmap', bytes: pictureData(p), picture: true, mc: p.mc, at }, null, what)]);
      const file = { path: unique(ctx, `${folderFor(ctx, 'bitmaps')}${stem}.${PICTURE_INFO[fmt].ext}`), bytes: writePicture(fmt, p) };
      if (pick.src === 'none') return out([file]);
      return out([file, source({ kind: 'bitmap', bytes: pictureData(p), picture: true, mc: p.mc, at }, { path: file.path, offset: 2 }, what)]);
    }
    case 'sprites': case 'charset': {
      if (!item.rgba) return none('it was not read as a picture');
      const mc = !!pick.mc, cells = pick.as === 'sprites' ? rgbSprites(item.rgba, mc) : rgbCharset(item.rgba, mc);
      const kind: AsmBlockKind = pick.as === 'sprites' ? 'sprite' : 'charset';
      const what = `${cells.count} ${pick.as === 'sprites' ? 'sprite' : 'char'}${cells.count === 1 ? '' : 's'}${mc ? ', multicolour' : ''}`;
      if (pick.src === 'bytes') return out([source({ kind, bytes: cells.bytes, mc, at }, null, what)]);
      const file = { path: unique(ctx, `${folderFor(ctx, pick.as === 'sprites' ? 'sprites' : 'charsets')}${stem}.${pick.as === 'sprites' ? 'spr' : 'bin'}`), bytes: cells.bytes };
      if (pick.src === 'none') return out([file]);
      return out([file, source({ kind, bytes: cells.bytes, mc, at }, { path: file.path }, what)]);
    }
  }
  return none('nothing to import');
}

/** a source of a block, loading `file` (null: .byte lines), with lines before it made with its label's name */
type SourceOf = (r: Omit<AsmBlockRequest, 'lang' | 'name' | 'file'>, file: { path: string; offset?: number } | null, what: string, before?: (name: string, tass: boolean) => string[]) => AsmImportFile;

/** the source of a file's bytes (its block of the kind the file is): loading `file`, or with .byte lines when null */
function sourceOf(info: AsmImportInfo, pick: AsmImportPick, file: { path: string; offset?: number } | null, at: Addr | null, source: SourceOf, item: AsmImportItem): AsmImportFile {
  switch (info.kind) {
    case 'sid': {
      // (a .sid loaded where it is: the block reads its header; its music as raw bytes: at its address, with its init
      // and play)
      const s = info.sid!;
      if (file && pick.as === 'copy') return source({ kind: 'music', bytes: item.bytes, at: null }, file, 'music');
      if (file) {
        const def = (n: string, v: Addr, tass: boolean) => (tass ? `${n} = $${h4(v)}` : `.label ${n} = $${h4(v)}`);
        return source({ kind: 'data', bytes: s.data, at: s.location }, file, 'music',
          (n, tass) => [def(`${n}_init`, s.init, tass), ...(s.play ? [def(`${n}_play`, s.play, tass)] : [])]);
      }
      return source({ kind: 'music', bytes: item.bytes, at: null }, null, 'music');
    }
    case 'picture': {
      const p = info.picture!.pic;
      return source({ kind: 'bitmap', bytes: pictureData(p), picture: true, mc: p.mc, at }, file, `a ${p.mc ? 'multicolour' : 'hires'} picture`);
    }
    case 'sprites': return source({ kind: 'sprite', bytes: info.data!.bytes, mc: pick.mc ?? null, at }, file, 'sprites');
    case 'charset': return source({ kind: 'charset', bytes: info.data!.bytes, mc: pick.mc ?? null, at }, file, 'a charset');
    default: {
      const bytes = info.data?.bytes ?? item.bytes;
      return source({ kind: 'data', bytes, at }, file, info.kind === 'prg' ? 'a program' : 'data');
    }
  }
}

/* ---- the sources made put in the program ---- */

/** What puts `sources` (paths in the project) in the program: an `#import` (Kick Assembler) or `.include` (64tass) line
 *  for each the main file does not import yet, its path from the main file's folder. The lines go at the main file's
 *  end, where its code is done (64tass: before its `.end`): at its top a source's bytes would go before the BASIC line.
 *  `offset` is where `insert` goes in `text`; `out` is the text with it. */
export function asmImportInMain(text: string, main: string, sources: readonly string[], lang: ScriptLang): { lines: string[]; offset: number; insert: string; out: string } {
  const tass = langIs(lang) === '64tass', at = folderOf(main);
  const have = new Set(importsOf(main, text, new Set(sources)).map(p => p.toLowerCase()));
  const lines = [...new Set(sources)].filter(p => p !== main && ASM_SOURCE.test(p) && !have.has(p.toLowerCase()))
    .map(p => (tass ? `.include "${relTo(at, p)}"` : `#import "${relTo(at, p)}"`));
  if (!lines.length) return { lines, offset: text.length, insert: '', out: text };
  const rows = text.split('\n');
  // 64tass: before an .end (what comes after it is not assembled)
  const end = tass ? rows.findIndex(r => /^\s*\.end\b/i.test(r)) : -1;
  let offset: number, before: string;
  if (end >= 0) {
    offset = rows.slice(0, end).reduce((n, r) => n + r.length + 1, 0);
    before = end > 0 && rows[end - 1].trim() ? '\n' : '';
    const insert = `${before}${lines.join('\n')}\n`;
    return { lines, offset, insert, out: text.slice(0, offset) + insert + text.slice(offset) };
  }
  // at the end: after a line of its own (an empty one between it and the code)
  const nl = /\r\n/.test(text) ? '\r\n' : '\n', last = text.replace(/\r?\n$/, '').split(/\r?\n/).pop() ?? '';
  offset = text.length;
  before = (text && !/\n$/.test(text) ? nl : '') + (last.trim() ? nl : '');
  const insert = `${before}${lines.join(nl)}${nl}`;
  return { lines, offset, insert, out: text + insert };
}

/* ---- a program disassembled ---- */

/** A program disassembled by the re-assembler's analysis, as Continue in the Assembler makes it: its sources with the
 *  blocks marked, the files they load, the main one, and whether they assemble to the same bytes again (the built-in
 *  assembler's round trip) */
export interface AsmImportedProgram { files: Vfs; main: string; sources: string[]; blocks: number; ok: boolean; problem: string | null }

/** Disassemble a program (a PRG, load address first) into sources for the project's assembler; `entry`: where it
 *  starts when not from its BASIC line or its first byte (an unpacked program's SYS); `hw`: how the hardware registers
 *  and KERNAL routines it uses are written (the Assembler project's choice): by the names in include/c64-hardware.asm,
 *  by names defined in each source, or as their addresses ($d020, $ffd2). */
export function asmImportProgram(name: string, prg: Uint8Array, lang: ScriptLang, entry: Addr | null = null, hw: Settings['hwInclude'] = 'import'): AsmImportedProgram {
  if (prg.length < 3) throw new Error(`${name} has no bytes after its load address`);
  const stem = asmLabel(stemOf(name), 'program'), load = prg[0] | (prg[1] << 8);
  const project = createProject({ name: stem, files: [{ name: `${stem}.prg`, load, bytes: prg.slice(2) }], settings: { assembler: langIs(lang) === '64tass' ? '64tass' : 'kick', hwInclude: hw } });
  if (entry != null) project.entryPoint = entry;
  const A = analyze(project);
  const S = assemblerSources(A, project);
  const V = verify(A, render(A, project));
  const bad = V.results.find(r => !r.ok);
  // (the names defined in the sources: the re-assembler's export keeps the symbol file beside them, nothing here imports it)
  const files = { ...S.files }, HW = 'include/c64-hardware.asm';
  if (hw !== 'import' && HW in files && !Object.values(files).some(t => typeof t === 'string' && t.includes('c64-hardware.asm'))) delete files[HW];
  return { files, main: S.main, sources: S.sources, blocks: S.blocks, ok: V.ok, problem: bad ? verifyProblemText(bad) : null };
}

/** The files of a disassembled program in the project: all in a folder of their own named after it (the sources load
 *  their data from beside them), in the folder chosen or at the top. */
export function asmImportProgramFiles(item: AsmImportItem, p: AsmImportedProgram, ctx: AsmImportContext): AsmImportOut {
  const base = slash(ctx.folder ?? ''), stem = stemOf(item.name).replace(/[^\w .-]/g, '_');
  let dir = `${base}${stem}/`;
  for (let n = 2; [...ctx.taken].some(t => t.startsWith(dir.toLowerCase())); n++) dir = `${base}${stem}-${n}/`;
  const files: AsmImportFile[] = Object.entries(p.files).map(([k, v]) => (typeof v === 'string' ? { path: `${dir}${k}`, text: v } : { path: `${dir}${k}`, bytes: v }));
  for (const f of files) ctx.taken.add(f.path.toLowerCase());
  const note = `${p.sources.length} source${p.sources.length === 1 ? '' : 's'}, ${p.blocks} block${p.blocks === 1 ? '' : 's'} marked; ${p.ok ? 'it assembles to the same bytes again' : `it does not assemble to the same bytes again (${p.problem})`}`;
  return { files, open: `${dir}${p.main}`, problem: null, note };
}
