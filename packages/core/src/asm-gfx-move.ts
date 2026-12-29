/* =====================================================================
 * A block of sprites, a charset, a bitmap or a screen in an Assembler source moved in memory (spec 10.7, Flytta
 * grafiken): its bytes are the same wherever they are, so only its `* =` changes, and what comes after it stays where it
 * was. What else has to follow is what the program shows it with: the lines that have its old address as a number, and
 * the ones that write $d018, $dd00 and the sprites' pointers. Those that are a number for its old place are changed when
 * that is all it takes (the block is in the same VIC bank); the others are said, with what they have to be.
 * Where it can be, and what the VIC is set to there, is asm-gfx-place.ts's work.
 * ===================================================================== */
import type { Addr, ScriptLang, Vfs } from './types';
import { asmBlockMarks, type AsmBlockMark } from './asm-blocks';
import { asmBlockLines, type AsmBlockLines } from './asm-block-edit';
import { ASM_D018_MASK, asmGfxRefusal, asmVicSetup, isAsmGfxKind, type AsmGfxKind } from './asm-gfx-place';
import { ASM_ORG, asmAddressCalls, asmBlockSpan, asmPlacedAfter, asmShifted, type AsmMusicCall } from './asm-music-move';
import { asmScriptBlockAt, asmScriptBlocks } from './asm-script-blocks';
import { asmLineSpans, checkAsm, type AsmCheck } from './asm-project';
import { codeEnd } from './asm-write';
import type { SidSpan } from './c64/sid-relocate';
import { langIs } from './code-lang';
import { OPC } from './cpu/opcodes';
import { h2, h4 } from './util/hex';

/* ---- the lines that set the VIC ---- */

/** A line of the program that writes a register the VIC finds graphics by, or a sprite's pointer */
export interface AsmVicWrite {
  file: string; line: number;
  reg: 'dd00' | 'd018' | 'pointer';
  /** the address written, and what is written there ($dd00: its bits 0-1; null: it is not a number the lines before say) */
  at: Addr; value: number | null;
  /** the line that has the number (the load, or the ORA of $dd00's bits), when there is one */
  from: { file: string; line: number } | null;
}
/** what changes A, X and Y but a load of a number */
const SETS: Record<'a' | 'x' | 'y', ReadonlySet<string>> = {
  a: new Set(['LDA', 'TXA', 'TYA', 'PLA', 'ADC', 'SBC', 'AND', 'ORA', 'EOR', 'LAX', 'ALR', 'ANC', 'ARR', 'XAA', 'LAS', 'SLO', 'RLA', 'SRE', 'RRA', 'ISC']),
  x: new Set(['LDX', 'TAX', 'TSX', 'INX', 'DEX', 'LAX', 'AXS', 'LAS']), y: new Set(['LDY', 'TAY', 'INY', 'DEY']),
};
const LOADS = { a: 0xa9, x: 0xa2, y: 0xa0 } as const;

/** The lines that write $dd00, $d018 and the pointers of the sprites: those of code, an instruction each. `screens`: the
 *  screens the program has besides the ones its $d018 says. */
export function asmVicWrites(check: AsmCheck, sources: readonly { path: string; text: string }[], lang: ScriptLang, screens: readonly Addr[] = []): AsmVicWrite[] {
  const tass = langIs(lang) === '64tass', { mem } = check.asm, spans = asmLineSpans(check), marks = asmBlockMarks(sources).marks;
  const code: { file: string; line: number; start: Addr }[] = [];
  for (const { path, text } of sources) {
    const own = marks.filter(m => m.file === path), lines = text.split(/\r?\n/);
    for (const [line, s] of spans.get(path) ?? []) {
      const o = OPC[mem[s.start]], t = lines[line - 1] ?? '';
      if (o.len !== s.end - s.start || own.some(m => line > m.line && line < m.end)) continue;
      if (new RegExp(`(?:^|[\\s:])${o.mn}\\b`, 'i').test(t.slice(0, codeEnd(t, tass)))) code.push({ file: path, line, start: s.start });
    }
  }
  code.sort((x, y) => x.start - y.start);
  const out: AsmVicWrite[] = [], maybe: AsmVicWrite[] = [];
  code.forEach((c, i) => {
    const o = OPC[mem[c.start]];
    if ((o.mn !== 'STA' && o.mn !== 'STX' && o.mn !== 'STY') || (o.mode !== 'abs' && o.mode !== 'abx' && o.mode !== 'aby')) return;
    const at = mem[c.start + 1] | (mem[c.start + 2] << 8), reg = at === 0xdd00 ? 'dd00' : at === 0xd018 ? 'd018' : (at & 0x3f8) === 0x3f8 && (at < 0xd000 || at >= 0xe000) ? 'pointer' : null;
    if (!reg || (reg !== 'pointer' && o.mode !== 'abs')) return;
    const r = o.mn[2].toLowerCase() as 'a' | 'x' | 'y', w: AsmVicWrite = { file: c.file, line: c.line, reg, at, value: null, from: null };
    let or: { bits: number; at: (typeof code)[number] } | null = null;
    for (let k = i - 1, next = c.start; k >= 0 && k > i - 14; k--) {
      const p = code[k], q = OPC[mem[p.start]], v = mem[(p.start + 1) & 0xffff];
      if (p.start + q.len !== next || q.flow === 'jmp' || q.flow === 'jsr' || q.flow === 'ret' || q.flow === 'jmpi' || q.flow === 'brk') break;
      next = p.start;
      if (mem[p.start] === LOADS[r]) { w.value = or ? v | or.bits : v; w.from = or ? { file: or.at.file, line: or.at.line } : { file: p.file, line: p.line }; break; }
      if (!SETS[r].has(q.mn) && !(r === 'a' && q.mode === 'acc')) continue;
      // (lda $dd00, and #$fc, ora #$02: the bits of the bank are said)
      if (reg === 'dd00' && r === 'a' && q.mode === 'imm' && q.mn === 'ORA' && !or) { or = { bits: v, at: p }; continue; }
      if (reg === 'dd00' && r === 'a' && q.mode === 'imm' && q.mn === 'AND' && !(v & 3)) { w.value = or?.bits ?? 0; w.from = or ? { file: or.at.file, line: or.at.line } : { file: p.file, line: p.line }; }
      break;
    }
    if (reg === 'dd00' && w.value != null) w.value &= 3;
    (reg === 'pointer' ? maybe : out).push(w);
  });
  // (a pointer is one only right after a screen: those $d018 says, those marked, the C64's own)
  const known = new Set<number>([0x0400, ...screens]), banks = asmVicBanks(out);
  for (const w of out) if (w.reg === 'd018' && w.value != null) for (const b of banks) known.add(b * 0x4000 + (w.value >> 4) * 0x400);
  return [...out, ...maybe.filter(w => known.has(w.at & 0xfc00))].sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line));
}
/** The VIC banks the lines select (bank 0, the C64's own, when none does) */
export function asmVicBanks(writes: readonly AsmVicWrite[]): number[] {
  const b = [...new Set(writes.filter(w => w.reg === 'dd00' && w.value != null).map(w => 3 - w.value!))].sort();
  return b.length ? b : [0];
}

/** the part of a block of `size` bytes at `at` that a line's value shows in the bank `k`: how far into it (null: none) */
function partShown(w: AsmVicWrite, kind: AsmGfxKind, size: number, k: number, at: Addr): number | null {
  if (w.value == null || at >> 14 !== k || w.reg === 'dd00') return null;
  if (kind === 'sprite') { const a = k * 0x4000 + w.value * 64; return w.reg === 'pointer' && w.at >> 14 === k && a >= at && a < at + size ? a - at : null; }
  if (w.reg !== 'd018') return null;
  // (bit 3 is the bitmap's; bits 1 and 2 are left 0 with one, and say a charset without)
  if (kind === 'bitmap' && w.value & 6) return null;
  const a = k * 0x4000 + (kind === 'screen' ? (w.value >> 4) * 0x400 : kind === 'charset' ? ((w.value >> 1) & 7) * 0x800 : ((w.value >> 3) & 1) * 0x2000);
  return a >= at && a < at + Math.max(size, 1) ? a - at : null;
}
/** Whether the program's lines that set the VIC show graphics at `span`, in a bank it selects. */
export function asmGfxShown(vfs: Vfs, check: AsmCheck, lang: ScriptLang, kind: AsmGfxKind, span: SidSpan): boolean {
  const src = check.files.filter(f => typeof vfs[f] === 'string').map(path => ({ path, text: vfs[path] as string })), spans = asmLineSpans(check);
  const screens = asmBlockMarks(src).marks.flatMap(m => { if (m.kind !== 'screen') return []; let at = 0x10000; for (let l = m.line + 1; l < m.end; l++) at = Math.min(at, spans.get(m.file)?.get(l)?.start ?? 0x10000); return at < 0x10000 ? [at] : []; });
  const writes = asmVicWrites(check, src, lang, screens), bank = span.start >> 14;
  return asmVicBanks(writes).includes(bank) && writes.some(w => partShown(w, kind, span.end - span.start, bank, span.start) != null);
}

/* ---- the move ---- */

/** A block of graphics to move: its lines, its mark, where its bytes are */
export interface AsmGfxBlock {
  kind: AsmGfxKind; mark: AsmBlockMark; b: AsmBlockLines; span: SidSpan;
  /** the script that writes it (null: none). All the script's block is moved then, the tables after the graphics too, and
   *  its lines stay as the script wrote them: it can run again there */
  script: string | null;
}
/** The block of graphics marked on line `line`, or that of the script block there, or why it cannot be moved. */
export function asmGfxBlock(vfs: Vfs, check: AsmCheck, lang: ScriptLang, file: string, line: number): AsmGfxBlock | { problem: string } {
  const sources = Object.entries(vfs).flatMap(([path, text]) => (typeof text === 'string' && check.files.includes(path) ? [{ path, text }] : []));
  const marks = asmBlockMarks(sources).marks.filter(m => m.file === file), text = vfs[file];
  const sb = asmScriptBlockAt(asmScriptBlocks(sources).blocks, file, line);
  const mark = sb ? marks.find(m => m.line > sb.line && m.line <= sb.last) : marks.find(m => m.line === line);
  if (typeof text !== 'string' || !mark) return { problem: 'There is no block of graphics on that line' };
  const kind = mark.kind;
  if (!isAsmGfxKind(kind)) return { problem: sb ? `What the script ${sb.script} writes first is no graphics` : 'It is no graphics' };
  if (!sb) {
    const b = asmBlockLines(text, mark, lang);
    if ('problem' in b) return b;
    const span = asmBlockSpan(vfs, check, b);
    return 'problem' in span ? span : { kind, mark, b, span, script: null };
  }
  if (sb.end == null) return { problem: `The script block on line ${sb.line} has no @endscript` };
  // (all of the script's block: its * = goes over its head)
  const lines = text.split(/\r?\n/), org = sb.line > 1 && ASM_ORG.test(lines[sb.line - 2]) ? sb.line - 1 : null;
  const inside = lines.findIndex((x, i) => i >= sb.line && i < sb.last && ASM_ORG.test(x));
  const b: AsmBlockLines = { mark: { ...mark, line: sb.line, end: sb.last }, from: org ?? sb.line, to: sb.last, org, heading: false, split: inside < 0 ? null : inside + 1 };
  const span = asmBlockSpan(vfs, check, b);
  if ('problem' in span) return span;
  // (an .align before its first bytes may have written some: they are not its own)
  let start = 0x10000;
  for (let l = mark.line + 1; l < mark.end; l++) start = Math.min(start, asmLineSpans(check).get(file)?.get(l)?.start ?? 0x10000);
  return { kind, mark, b, span: { start, end: span.end }, script: sb.script };
}

/** a line that has to change with the block and is not changed for the user: what it writes now, and what it has to */
export interface AsmGfxHand { file: string; line: number; text: string; needs: string }

export interface AsmGfxMove {
  /** the sources changed, whole */
  texts: Record<string, string>;
  /** the `* =` put after the block, so that what follows it is where it was (null: none was needed) */
  kept: Addr | null;
  /** the lines elsewhere that are changed with it, when that is asked */
  calls: AsmMusicCall[];
  /** the lines that set the VIC and do not show the block at its new place yet */
  hand: AsmGfxHand[];
  /** the program's lines that set the VIC show the block at its new place */
  shown: boolean;
  /** graphics that were in the same VIC bank as the block and no longer are */
  left: { kind: AsmGfxKind; name: string; at: Addr }[];
  /** why it was not done (null: the program assembles with it, and has the same bytes there) */
  problem: string | null;
  /** a line of the changed sources, in the sources as they were (0: it is new) */
  then: (file: string, line: number) => number;
}
export interface AsmGfxMoveJob {
  vfs: Vfs; main: string; lang: ScriptLang; args?: readonly string[];
  /** the program as it is, the block in it and where its bytes are (asmGfxBlock) */
  check: AsmCheck; b: AsmBlockLines; span: SidSpan; to: Addr;
  /** a script writes it: its lines are left as they are */
  script?: string | null;
  /** the lines elsewhere that name its old place change too */
  calls: boolean;
}

const NUMBER = /^(.*#\s*)(\$[0-9a-f]{1,2}|%[01]{1,8}|\d{1,3})(\s*)$/i;
const as = (was: string, v: number) => (was[0] === '$' ? `$${/[A-F]/.test(was) ? h2(v).toUpperCase() : h2(v).toLowerCase()}` : was[0] === '%' ? `%${v.toString(2).padStart(8, '0')}` : String(v));

/** The block at its new place in the sources, checked: the program is assembled with it and has its bytes there. Nothing
 *  is written here. */
export function asmGfxMove(o: AsmGfxMoveJob): AsmGfxMove {
  const { b, vfs, lang, to, check } = o, { start, end } = o.span, tass = langIs(lang) === '64tass', file = b.mark.file, by = to - start, size = end - start;
  const out: AsmGfxMove = { texts: {}, kept: null, calls: [], hand: [], shown: false, left: [], problem: null, then: (_f, l) => l }, no = (problem: string): AsmGfxMove => ({ ...out, texts: {}, hand: [], problem });
  const kind = b.mark.kind;
  if (!isAsmGfxKind(kind)) return no('It is no graphics');
  if (!by) return no('It is there already');
  if (asmGfxRefusal(kind, size, to)) return no(`The VIC cannot show it at $${h4(to)}`);
  const text = vfs[file] as string, nl = text.includes('\r\n') ? '\r\n' : '\n', lines = text.split(/\r?\n/), cm = tass ? ';' : '//';
  const sources = (v: Vfs, c: AsmCheck) => c.files.filter(f => typeof v[f] === 'string').map(path => ({ path, text: v[path] as string }));

  // what sets the VIC now, and what of it is for the block where it is
  const src = sources(vfs, check), marks = asmBlockMarks(src).marks, spans = asmLineSpans(check);
  const gfx = marks.flatMap(m => {
    if (!isAsmGfxKind(m.kind) || (m.file === file && m.line >= b.from && m.line <= b.to)) return [];
    let at = 0x10000, name = '';
    for (let l = m.line + 1; l < m.end; l++) at = Math.min(at, spans.get(m.file)?.get(l)?.start ?? 0x10000);
    for (const [n, a] of check.names) if (a === at && (!name || n.length < name.length)) name = n;
    return at < 0x10000 ? [{ kind: m.kind, at, name }] : [];
  });
  const before = asmVicWrites(check, src, lang, [...gfx.filter(g => g.kind === 'screen').map(g => g.at), ...(kind === 'screen' ? [start] : [])]);
  const oldBank = start >> 14, bank = to >> 14, was = asmVicBanks(before);
  const shows = (w: AsmVicWrite, k: number, at: Addr) => partShown(w, kind, size, k, at);
  const wasFor = new Map<AsmVicWrite, number>();
  if (was.includes(oldBank)) for (const w of before) { const off = shows(w, oldBank, start); if (off != null) wasFor.set(w, off); }

  // the lines elsewhere: its address as a number (a screen's sprite pointers are after it), and what shows it, when a
  // number is all that differs
  out.calls = asmAddressCalls(o, { start, end: kind === 'screen' ? Math.max(end, start + 0x400) : end }, by, new Set([start]));
  if (bank === oldBank) for (const [w, off] of wasFor) {
    if (!w.from || out.calls.some(c => c.file === w.from!.file && c.line === w.from!.line)) continue;
    if (w.from.file === file && w.from.line >= b.from && w.from.line <= b.to) continue;
    const t = (vfs[w.from.file] as string).split(/\r?\n/)[w.from.line - 1], code = t.slice(0, codeEnd(t, tass)), m = NUMBER.exec(code);
    if (!m) continue;
    const at = to + off, off14 = at & 0x3fff;
    const v = kind === 'sprite' ? off14 >> 6 : kind === 'screen' ? (w.value! & 0x0f) | ((off14 >> 10) << 4) : kind === 'charset' ? (w.value! & 0xf1) | ((off14 >> 11) << 1) : (w.value! & 0xf7) | ((off14 >> 13) << 3);
    if (v !== w.value) out.calls.push({ file: w.from.file, line: w.from.line, was: code.trim(), now: `${m[1]}${as(m[2], v)}`.trim() });
  }
  out.calls.sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line));

  // the block's own lines: its * = (in place of its .align), and the addresses its comments have
  const shift = asmShifted(o.span, by), org = `* = $${h4(to).toLowerCase()}`;
  let placed = false, top = 0;
  for (let l = b.from; l <= b.to; l++) {
    const t = lines[l - 1], m = l === b.org ? ASM_ORG.exec(t) : null, al = /^(\s*)\.align\b/i.exec(t);
    if (m) { placed = true; lines[l - 1] = `${m[1]}$${h4(to).toLowerCase()}${shift(m[3])}`; continue; }
    if (al && b.org == null && !placed && l < b.mark.line) { placed = true; lines[l - 1] = `${al[1]}${org}`; continue; }
    if (o.script) continue;
    const n = codeEnd(t, tass);
    lines[l - 1] = t.slice(0, n) + shift(t.slice(n));
  }
  if (asmPlacedAfter(lines, b.to, tass)) { out.kept = end; lines.splice(b.to, 0, `        * = $${h4(end).toLowerCase()} ${cm} what comes after the block stays where it was`); }
  if (!placed) { top = 1; lines.splice(b.from - 1, 0, `        ${org}`); }
  out.texts[file] = lines.join(nl);
  /** a line of the sources as they were, in the changed ones; and back (0: a line that is new) */
  const now = (f: string, l: number) => (f !== file ? l : l + (l >= b.from ? top : 0) + (l > b.to && out.kept != null ? 1 : 0));
  const then = (f: string, l: number) => { for (let k = l; k >= l - 2 && k > 0; k--) if (now(f, k) === l) return k; return 0; };
  out.then = then;
  if (o.calls) for (const c of out.calls) {
    const ls = (out.texts[c.file] ?? vfs[c.file] as string).split(/\r?\n/), sep = (vfs[c.file] as string).includes('\r\n') ? '\r\n' : '\n', l = now(c.file, c.line) - 1, n = codeEnd(ls[l], tass);
    ls[l] = ls[l].slice(0, n).replace(c.was, () => c.now) + ls[l].slice(n);
    out.texts[c.file] = ls.join(sep);
  }

  // the program with it
  const next: Vfs = { ...vfs, ...out.texts };
  let c: AsmCheck;
  try { c = checkAsm(next, o.main, lang, { args: o.args }); } catch (e) { return no(e instanceof Error ? e.message : String(e)); }
  if (c.problems.length) {
    const p = c.problems[0], bad = (next[p.file] as string | undefined)?.split(/\r?\n/)[p.line - 1] ?? '', im = /#\s*(.+?)\s*$/.exec(bad.slice(0, codeEnd(bad, tass)));
    // (64tass: #ship/64 is over a byte in banks 1-3, where Kick Assembler takes its low byte)
    const hint = kind === 'sprite' && bank && im && /8 bit/.test(p.msg) ? `. A sprite's pointer counts from its VIC bank: write #(${im[1]}) & 255 there first` : '';
    return no(`The program does not assemble with it at $${h4(to)}: ${p.msg} (${p.file} line ${then(p.file, p.line) || p.line})${hint}`);
  }
  for (let i = 0; i < size; i++) {
    if (!c.asm.written[to + i]) return no(`The block has no byte at $${h4(to + i)} at its new place`);
    if (c.asm.mem[to + i] !== check.asm.mem[start + i]) return no(`The block's byte at $${h4(start + i)} is another one at its new place: its lines are worked out from where they are`);
  }

  // what of the VIC is not set for it there yet
  const screens = gfx.filter(g => g.kind === 'screen').map(g => g.at), after = asmVicWrites(c, sources(next, c), lang, kind === 'screen' ? [...screens, to] : screens), banks = asmVicBanks(after);
  const setup = asmVicSetup(kind, size, to, []), needs = (w: AsmVicWrite, off = 0): string => {
    if (w.reg === 'dd00') return `bits 0-1 %${setup.dd00.toString(2).padStart(2, '0')}, for VIC bank ${bank}`;
    if (w.reg === 'pointer') return `$${h2(((to + off) & 0x3fff) >> 6)}${w.at >> 14 !== bank ? `, after a screen in VIC bank ${bank}` : ''}`;
    const d = setup.d018!, hi = kind === 'screen' ? 'bits 4-7' : kind === 'charset' ? 'bits 1-3' : 'bit 3', n = kind === 'screen' ? 4 : kind === 'charset' ? 1 : 3;
    return `${hi} %${(d.bits >> n).toString(2).padStart(kind === 'screen' ? 4 : kind === 'charset' ? 3 : 1, '0')}${w.value != null ? `: $${h2((w.value & ~ASM_D018_MASK[kind as 'screen' | 'charset' | 'bitmap'] & 0xff) | d.bits)}` : ''}`;
  };
  const told = new Set(o.calls ? [] : out.calls.map(x => `${x.file}:${x.line}`));
  const hand = (w: AsmVicWrite, off?: number) => {
    const from = w.from ?? w, l = then(from.file, from.line);
    if (!l || told.has(`${from.file}:${l}`)) return;
    told.add(`${from.file}:${l}`);
    out.hand.push({ file: from.file, line: l, text: (vfs[from.file] as string).split(/\r?\n/)[l - 1].trim(), needs: needs(w, off) });
  };
  const showing = banks.includes(bank) ? after.filter(w => shows(w, bank, to) != null) : [];
  out.shown = showing.length > 0;
  if (!banks.includes(bank)) for (const w of after) if (w.reg === 'dd00') hand(w);
  const had = new Map([...wasFor].map(([w, off]) => [`${w.file}:${w.line}`, off]));
  for (const w of after) {
    if (w.reg !== (kind === 'sprite' ? 'pointer' : 'd018') || showing.includes(w)) continue;
    const off = had.get(`${w.file}:${then(w.file, w.line)}`);
    // (those that showed it; and when nothing does and nothing did, any that may)
    if (off != null || (!out.shown && !had.size)) hand(w, off ?? 0);
  }
  out.hand.sort((x, y) => (x.file < y.file ? -1 : x.file > y.file ? 1 : x.line - y.line));
  if (bank !== oldBank) out.left = gfx.filter(g => g.at >> 14 === oldBank && !asmGfxRefusal(g.kind, 8, g.at));
  return out;
}
