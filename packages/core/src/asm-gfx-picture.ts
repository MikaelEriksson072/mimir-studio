/* =====================================================================
 * The parts of a picture that go with its bitmap or its charset (spec 10.7, Skärmen och färgerna med): its screen, which
 * the VIC reads from a multiple of $0400 in the same bank, its colours, which are always at $d800 and so are copied as the
 * program runs, and its background colours. Insert block writes them right after the bitmap, where the VIC cannot read the
 * screen: it is put where it can with a `* =` of its own (asmPictureMove, asmPictureApart), or copied there by the program
 * with the colours (asmPictureCode).
 * ===================================================================== */
import type { Addr, ScriptLang, Vfs } from './types';
import { asmBlockMarks } from './asm-blocks';
import { asmGfxBlock, asmGfxMove, asmGfxShown, type AsmGfxBlock, type AsmGfxHand, type AsmGfxMove, type AsmGfxMoveJob } from './asm-gfx-move';
import { asmGfxRefusal, asmGfxRooms, asmUnder, asmVicSetup, isAsmGfxKind, type AsmGfxKind } from './asm-gfx-place';
import { ASM_ORG, type AsmMemoryPart } from './asm-music-move';
import { checkAsm, type AsmCheck } from './asm-project';
import { langIs } from './code-lang';
import { h2, h4 } from './util/hex';

/** the cells of a whole screen: what is read of a picture's screen and of its colours */
const CELLS = 1000;

export interface AsmPicture {
  /** its screen and its colours: their labels and where they are (null: it has none, or not of a whole screen) */
  screen: { name: string; at: Addr } | null;
  colors: { name: string; at: Addr } | null;
  /** the registers its background colours go in, by the names it has them under. `byte`: the name is of a byte in memory,
   *  not of the colour itself */
  bgs: { reg: Addr; name: string; byte: boolean }[];
}
/** what Insert block (asm-blocks.ts) and the screen editor call the parts of the picture `name` */
const BGS: Record<'bitmap' | 'charset', readonly [string, Addr][]> = {
  bitmap: [['_bg', 0xd021]], charset: [['_screen_background', 0xd021], ['_screen_bg1', 0xd022], ['_screen_bg2', 0xd023], ['_screen_bg3', 0xd024]],
};
const COLORS = { bitmap: '_colors', charset: '_screen_colors' } as const;
const some = (p: AsmPicture) => (p.screen || p.colors || p.bgs.length ? p : null);

/** The parts of the picture whose bitmap or charset is the block `g` of the program (null: it has none). */
export function asmPictureOf(vfs: Vfs, check: AsmCheck, lang: ScriptLang, g: AsmGfxBlock): AsmPicture | null {
  if (g.kind !== 'bitmap' && g.kind !== 'charset') return null;
  const kind = g.kind, { file } = g.mark, whole = (at: Addr) => { for (let i = 0; i < CELLS; i++) if (!check.asm.written[at + i]) return false; return true; };
  const labels = [...check.names].filter(([, a]) => a === g.span.start).map(([n]) => n);
  const find = (suffix: string) => { for (const n of labels) { const at = check.names.get(n + suffix); if (at != null) return { name: n + suffix, at }; } return null; };
  const marks = asmBlockMarks([{ path: file, text: vfs[file] as string }]).marks;
  let screen: AsmPicture['screen'] = null;
  for (const m of marks) {
    if (m.kind !== 'screen' || m.line <= g.b.to) continue;
    const s = asmGfxBlock(vfs, check, lang, file, m.line);
    // (one its picture's script writes is moved by the script's block)
    if ('problem' in s || s.kind !== 'screen' || s.b.from <= g.b.to || s.span.end - s.span.start < CELLS || s.span.end - s.span.start > 0x400) continue;
    const names = [...check.names].filter(([, a]) => a === s.span.start).map(([n]) => n), own = names.find(n => labels.some(l => n === `${l}_screen`));
    // (by its name; or, when it has another one, as the block right after the picture's)
    const next = marks.find(x => x.line > g.b.to) === m;
    if (own || (next && names.length && !screen)) screen = { name: own ?? names[0], at: s.span.start };
    if (own) break;
  }
  const colors = find(COLORS[kind]);
  return some({
    screen, colors: colors && whole(colors.at) ? colors : null,
    bgs: BGS[kind].flatMap(([s, reg]) => { const f = find(s); return f ? [{ reg, name: f.name, byte: f.at > 0xff }] : []; }),
  });
}
/** The same of a block's lines that are not in the program yet: the picture `name` as Insert block writes it, its bitmap
 *  or charset of `vic` bytes at `to`. */
export function asmPictureIn(text: string, name: string, kind: AsmGfxKind, to: Addr, vic: number): AsmPicture | null {
  if (kind !== 'bitmap' && kind !== 'charset') return null;
  const lines = text.split(/\r?\n/), has = (n: string) => lines.some(l => new RegExp(`^(?:\\.label\\s+)?${n}(?![\\w])`).test(l));
  // (a picture of characters that is not a whole screen says how large it is)
  const whole = !has(`${name}_rows`), screen = whole && has(`${name}_screen`), colors = whole && has(name + COLORS[kind]);
  return some({
    screen: screen ? { name: `${name}_screen`, at: to + vic } : null, colors: colors ? { name: name + COLORS[kind], at: to + vic + (screen ? CELLS : 0) } : null,
    bgs: BGS[kind].flatMap(([s, reg]) => (has(name + s) ? [{ reg, name: name + s, byte: false }] : [])),
  });
}

/** Where the picture's screen has to go for the VIC to read it with the bitmap or charset at `at` (`there`: it can where
 *  it is; `to` null: the bank has no room for it). Null: the picture has no screen. */
export function asmPictureScreen(p: AsmPicture | null, size: number, at: Addr, parts: readonly AsmMemoryPart[]): { there: boolean; to: Addr | null } | null {
  if (!p?.screen) return null;
  const s = p.screen.at, own = { start: at, end: Math.min(0x10000, at + size) };
  if (s >> 14 === at >> 14 && !asmGfxRefusal('screen', CELLS, s) && (s + CELLS <= own.start || s >= own.end)) return { there: true, to: s };
  const rooms = asmGfxRooms('screen', 0x400, [...parts, own]).filter(r => r.bank === at >> 14);
  return { there: false, to: (rooms.find(r => r.under !== 'io') ?? rooms[0])?.to ?? null };
}

/* ---- the lines that copy ---- */

/** The lines that set the picture's background colours and copy its colours to colour RAM, and its screen to `copyTo`
 *  (null: it is where the VIC reads it). `code` is '' when there is nothing to do; `problem`: why something is left out. */
export function asmPictureCode(p: AsmPicture, copyTo: Addr | null, lang: ScriptLang): { code: string; problem: string | null } {
  const tass = langIs(lang) === '64tass', cm = tass ? ';' : '//', out: string[] = [];
  const L = (code: string, note = '', label = '') => out.push(`${label.padEnd(8)}${note ? `${code.padEnd(28)}${cm} ${note}` : code}`);
  for (const b of p.bgs) { L(`lda ${b.byte ? '' : '#'}${b.name}`, b.reg === 0xd021 ? 'the background colour' : ''); L(`sta $${h4(b.reg).toLowerCase()}`); }
  const jobs: { from: string; at: Addr; to: Addr; what: string }[] = [];
  let problem: string | null = null;
  const io = (at: Addr) => asmUnder(at, at + CELLS) === 'io';
  if (p.colors) {
    if (io(p.colors.at)) problem = `The colours are under the I/O registers, at $${h4(p.colors.at)}: the CPU cannot read them there and write colour RAM at once. Put them somewhere else`;
    else jobs.push({ from: p.colors.name, at: p.colors.at, to: 0xd800, what: 'the colours to colour RAM' });
  }
  if (p.screen && copyTo != null) {
    if (io(p.screen.at) || io(copyTo)) problem = `The screen cannot be copied from $${h4(p.screen.at)} to $${h4(copyTo)} with the I/O registers there: move it instead`;
    else jobs.push({ from: p.screen.name, at: p.screen.at, to: copyTo, what: `the screen to $${h4(copyTo)}` });
  }
  if (jobs.length) {
    // (what they are read from can be under a ROM: it is switched out meanwhile)
    const under = jobs.map(j => asmUnder(j.at, j.at + CELLS)), kernal = under.includes('kernal'), rom = kernal || under.includes('basic');
    if (kernal) { L('php'); L('sei', 'no interrupts without the KERNAL'); }
    if (rom) { L(`lda #$${kernal ? '35' : '36'}`, `the ROM${kernal ? 's' : ''} out, to read what is under`); L('sta $01'); }
    L('ldx #0');
    let label = tass ? '-' : '!:';
    for (const j of jobs) for (const off of [0, 0x100, 0x200, CELLS - 0x100]) {
      L(`lda ${j.from}${off ? ` + $${off.toString(16)}` : ''},x`, off ? '' : j.what, label); label = '';
      L(`sta $${h4(j.to + off).toLowerCase()},x`);
    }
    L('inx'); L(tass ? 'bne -' : 'bne !-');
    if (rom) { L('lda #$37'); L('sta $01'); }
    if (kernal) L('plp');
  }
  return { code: out.length ? `${out.join('\n')}\n` : '', problem };
}

/* ---- the screen put where the VIC reads it ---- */

export interface AsmPictureMove extends AsmGfxMove {
  /** where its screen was put, and its label (null: it was left) */
  screen: { name: string; to: Addr } | null;
  /** the `* =`s put in so that what comes after stays */
  keeps: Addr[];
}
/** A block of graphics moved (asmGfxMove; `to` where it is: it stays), and the screen of its picture with it, to
 *  `screenTo`. Checked as a move is; nothing is written here. */
export function asmPictureMove(o: AsmGfxMoveJob, p: AsmPicture | null, screenTo: Addr | null): AsmPictureMove {
  const stays = o.to === o.span.start, file = o.b.mark.file, kind = o.b.mark.kind;
  const first = stays && screenTo != null ? null : asmGfxMove(o);
  if (first?.problem || screenTo == null || !p?.screen || !isAsmGfxKind(kind)) { const m = first ?? asmGfxMove(o); return { ...m, screen: null, keeps: m.kept != null ? [m.kept] : [] }; }
  const none: AsmPictureMove = { texts: {}, kept: null, calls: [], hand: [], shown: false, left: [], problem: null, then: (_f, l) => l, screen: null, keeps: [] };
  const no = (problem: string): AsmPictureMove => ({ ...none, problem });
  const vfs: Vfs = { ...o.vfs, ...first?.texts }, check = first ? checkAsm(vfs, o.main, o.lang, { args: o.args }) : o.check, name = p.screen.name;
  let s: AsmGfxBlock | null = null;
  for (const m of asmBlockMarks([{ path: file, text: vfs[file] as string }]).marks) {
    if (m.kind !== 'screen') continue;
    const x = asmGfxBlock(vfs, check, o.lang, file, m.line);
    if (!('problem' in x) && x.kind === 'screen' && x.span.start === p.screen.at) { s = x; break; }
  }
  if (!s) return no(`Its screen ${name} was not found at $${h4(p.screen.at)}`);
  const second = asmGfxMove({ ...o, vfs, check, b: s.b, span: s.span, script: s.script, to: screenTo });
  if (second.problem) return no(`Its screen ${name}: ${second.problem}`);

  // the two as one: the lines are those of the sources as they were
  const back = (f: string, l: number) => { const k = second.then(f, l); return first && k ? first.then(f, k) : k; }, key = (x: { file: string; line: number }) => `${x.file}:${x.line}`;
  const line = <T extends { file: string; line: number }>(x: T): T => ({ ...x, line: first ? first.then(x.file, x.line) || x.line : x.line });
  const calls = new Map((first?.calls ?? []).map(c => [key(c), c]));
  for (const c of second.calls.map(line)) calls.set(key(c), { ...c, was: calls.get(key(c))?.was ?? c.was });
  const size = o.span.end - o.span.start, d018 = asmVicSetup(kind, size, o.to, [{ kind: 'screen', start: screenTo, end: screenTo + CELLS, name }]).with[0]?.d018;
  const hand = new Map<string, AsmGfxHand>((first?.hand ?? []).map(h => [key(h), h]));
  for (const h of second.hand.map(line)) {
    const was = hand.get(key(h));
    // (a $d018 that is wrong for both: what it has to be for the two)
    if (!was) hand.set(key(h), h); else if (was.needs !== h.needs && d018 != null) hand.set(key(h), { ...was, needs: `$${h2(d018)}` });
  }
  const texts = { ...first?.texts, ...second.texts };
  // (the `* =` for what came after the bitmap is right over the screen's own: it places nothing)
  let keeps = [first?.kept, second.kept].filter((a): a is Addr => a != null);
  if (first?.kept != null) {
    const nl = texts[file].includes('\r\n') ? '\r\n' : '\n', ls = texts[file].split(/\r?\n/);
    const i = ls.findIndex((l, k) => ASM_ORG.test(l) && l.includes(`$${h4(first.kept!).toLowerCase()} `) && l.includes('what comes after the block stays') && ASM_ORG.test(ls[k + 1] ?? ''));
    if (i >= 0) { ls.splice(i, 1); texts[file] = ls.join(nl); keeps = keeps.filter(a => a !== first.kept); }
  }
  const order = (a: { file: string; line: number }, b: { file: string; line: number }) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line);
  return {
    texts, kept: keeps[0] ?? null, keeps, calls: [...calls.values()].sort(order), hand: [...hand.values()].sort(order),
    shown: second.shown && (first ? first.shown : asmGfxShown(o.vfs, o.check, o.lang, kind, o.span)),
    left: (first?.left ?? []).filter(g => g.at !== p.screen!.at), problem: null, then: back, screen: { name, to: screenTo },
  };
}

/** The lines Insert block writes for the picture `name`, with its screen at `screenTo` and what comes after the screen at
 *  `rest`, right after its bitmap or charset. */
export function asmPictureApart(text: string, name: string, screenTo: Addr, rest: Addr, lang: ScriptLang): string {
  const tass = langIs(lang) === '64tass', lines = text.split('\n'), at = lines.findIndex(l => new RegExp(`^${name}_screen(?!\\w)`).test(l));
  let from = at, end = at;
  while (from > 0 && !/@block\b/.test(lines[from])) from--;
  while (end < lines.length && !/@end\b/.test(lines[end])) end++;
  if (at < 0 || !/@block\b/.test(lines[from]) || end >= lines.length) return text;
  if (from > 0 && /^\s*(?:\/\/|;) (?!@)/.test(lines[from - 1])) from--;
  const org = (a: Addr, title: string) => `        * = $${h4(a)}${tass ? '' : ` "${title}"`}`;
  // (the colours, when it has them: they are the only bytes after it)
  if (lines.slice(end + 1).some(l => /@block\b/.test(l))) lines.splice(end + 1, 0, org(rest, `${name} colours`));
  lines.splice(from, 0, org(screenTo, `${name}_screen`));
  return lines.join('\n');
}
