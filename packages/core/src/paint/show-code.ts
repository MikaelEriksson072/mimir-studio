/* =====================================================================
 * The source of a program that shows what Paint has (spec 10.12, Export): show.ts says what is shown and when, and here it is
 * written, with what is new in each frame of an animation and where all of it goes in memory.
 *
 *   $0801 the program; $4000 the screen, and at $4400 the same one again where sprites are used twice; characters: $4800 the
 *   charset; then the sprites; $6000 the bitmap (all in the VIC's bank 1); $7fff the byte the VIC draws where the border is open:
 *   0; from $8000 the colours and what is new in the frames. That goes under BASIC's ROM too, and where the program and the
 *   sprites leave room.
 *
 * Once a frame, below the picture, the animation's clock goes down. When it is out the next step has its numbers put where they
 * are used, and what is new in the picture is written with interrupts on again, so the next frame can begin meanwhile.
 * With every frame in memory (show-fast.ts) the step says where the VIC has the new one, and only its colours are written.
 * ===================================================================== */
import { bytes, h2, h4, L, plural, showUntilKey, source, timerStart, wait } from '../asm-show';
import type { ScriptLang } from '../types';
import { LINE } from '../c64/sprite-mat';
import { edgeOf, lostOf, SHOW_AT, still, type Cell, type Look, type Made, type Scene, type Shapes, type Val } from './show';
import { FAST_GAP, fastRegs } from './show-fast';
import { LINES, ShowError, SIDE_NOPS } from './show-plan';

/** the first byte after the BASIC line and the call that start the program */
const CODE = 0x0812;
/** the cycles that are needed to write what is new: for each run, and each byte; and for a frame's own numbers */
const RUN = 74, BYTE = 16, STEP = 330, NUMBER = 8;
/** fiftieths of a second in one step of the list (the clock goes below 0 when one is late): a longer one has several */
const STEP_MAX = 120;

// ---- the animation's data -----------------------------------------------------------------------------------------
/** bytes that are written from `to` on */
interface Run { to: number; bytes: Uint8Array }
/** What is not the same in `now` as in `was` (null: nobody knows what is there), for `at` on. A few bytes between two runs are
 *  written with them: a run of its own has three bytes more, and takes longer. */
function runsOf(was: Uint8Array | null, now: Uint8Array, at: number, from = 0, to = now.length): Run[] {
  const out: Run[] = [], differs = (i: number) => !was || was[i] !== now[i];
  for (let i = from; i < to; i++) {
    if (!differs(i)) continue;
    let end = i + 1;
    for (let k = end; k < to && k - end < 4 && k - i < 255; k++) if (differs(k)) end = k + 1;
    out.push({ to: at + i, bytes: now.slice(i, end) });
    i = end - 1;
  }
  return out;
}

/** Where each of the sprites' pictures is, and which of them is in each place after each step. When there is not room for all of
 *  them, what a step has is written during the one before, where that one shows nothing from; `tight`: there is no room for that
 *  either, and it is written as it is shown. */
function placed(s: Scene, needs: readonly (readonly number[])[], shapes: Shapes): { block: number[]; has: Map<number, number>[]; tight: boolean } {
  const n = needs.length, all = shapes.list.length, room = s.blocks;
  if (all <= room.length) { const there = new Map(shapes.list.map((_, i) => [room[i], i])); return { block: room.slice(0, all), has: needs.map(() => there), tight: false }; }
  for (const ahead of [1, 0]) {
    const near = Array.from({ length: all }, () => new Set<number>()), block = new Array<number>(all).fill(-1);
    for (let i = 0; i < n; i++) { const both = new Set([...needs[i], ...(ahead ? needs[(i + 1) % n] : [])]); for (const a of both) for (const b of both) near[a].add(b); }
    for (let a = 0; a < all; a++) { const taken = new Set([...near[a]].map(b => block[b])); block[a] = room.find(k => !taken.has(k)) ?? -1; }
    if (block.some(k => k < 0)) continue;
    // in each place what is needed now, else what comes next, else what was there last
    const has = needs.map((now, i) => {
      const out = new Map<number, number>();
      for (const a of ahead ? needs[(i + 1) % n] : []) out.set(block[a], a);
      for (const a of now) out.set(block[a], a);
      for (let back = 1; back < n; back++) for (const a of needs[(i - back + n) % n]) if (!out.has(block[a])) out.set(block[a], a);
      return out;
    });
    return { block, has, tight: !ahead };
  }
  throw new ShowError(`a frame has ${plural(Math.max(...needs.map(x => x.length)), 'sprite')} that are not alike, and the VIC has room for ${room.length} beside the picture`);
}

/** Whether the beam comes to what is new before it is written, after an interrupt that is done on raster line `end`: then the frame
 *  before is seen for a while in what is left. (After `gap` cycles the next frame's interrupts begin, and leave `share` of the
 *  time.) */
function seenComing(runs: readonly Run[], begins: number, { end, gap }: { end: number; gap: number }, share: number): boolean {
  let t = begins;
  return runs.some(({ to, bytes: b }) => {
    t += RUN + BYTE * b.length;
    const last = to + b.length - 1, row = last >= 0xd800 ? (last - 0xd800) / 40 : last >= SHOW_AT.bitmap && last < SHOW_AT.bitmap + 8000 ? (last - SHOW_AT.bitmap) / 320 : last < SHOW_AT.chars ? (last & 0x3ff) / 40 : 0;
    const until = (LINES - end + 51 + 8 * Math.floor(row)) * LINE - 43 * Math.floor(row);
    return t > (until > gap ? gap + (until - gap) * share : until);
  });
}

/** a step of the animation: its look, how long it is shown, and the name of what is new in it */
interface Step { look: number; ticks: number; data: string }
interface Data { name: string; runs: Run[]; size: number; note: string }

// ---- where it goes ------------------------------------------------------------------------------------------------
/** how many bytes lines of code are, as they are written here and in asm-show.ts */
export function codeSize(lines: readonly string[]): number {
  let n = 0;
  const loops: { at: number; times: number }[] = [];
  for (const l of lines) {
    const code = l.replace(/\/\/.*$/, '').trim().replace(/^\w+:\s*/, '');
    if (!code || code.startsWith('.const')) continue;
    const loop = /^\.for \(var \w+ = (\d+); \w+ < (\d+);/.exec(code), fill = /^\.fill (\d+),/.exec(code);
    if (loop) loops.push({ at: n, times: +loop[2] - +loop[1] });
    else if (code === '}') { const b = loops.pop()!; n = b.at + (n - b.at) * b.times; }
    else if (fill) n += +fill[1];
    else if (code.startsWith('.byte')) n += code.split(',').length;
    else { const arg = code.split(/\s+/).slice(1).join(' '); n += !arg ? 1 : arg.startsWith('#') || /^b(cc|cs|eq|mi|ne|pl|vc|vs)\b/.test(code) || /^(\(\$[0-9a-f]{2}\),y|\$[0-9a-f]{2})$/.test(arg) ? 2 : 3; }
  }
  return n;
}
/** memory from `at` up to `end`, and what is put there */
interface Region { from: number; at: number; end: number; lines: string[] }
const region = (from: number, end: number): Region => ({ from, at: from, end, lines: [] });
/** put in the first of the regions that has room for it */
function put(lines: readonly string[], size: number, where: readonly Region[]): boolean {
  const r = where.find(x => x.at + size <= x.end);
  if (!r) return false;
  r.lines.push(...lines); r.at += size;
  return true;
}

// ---- the source ---------------------------------------------------------------------------------------------------
export function showCode(s: Scene, m: Made, said: string): { source: (lang: ScriptLang) => string; notes: string[] } {
  const { shapes } = m, { d, looks, steps } = s, n = steps.length, plays = n > 1, notes: string[] = [], colours = s.wide || s.kind === 'chars', multi = m.classes.length > 1;
  const classOf = looks.map((_, i) => m.classes.findIndex(c => c.looks.includes(i))), within = looks.map((_, i) => m.classes[classOf[i]].looks.indexOf(i));
  const shapesOf = (i: number): number[] => [...new Set([...m.once.map(c => c.of[0]), ...m.classes[classOf[i]].cells.map(c => c.of[within[i]])].flatMap(v => (typeof v === 'number' ? [] : [v.shape])))];
  const { block, has, tight } = placed(s, steps.map(shapesOf), shapes), num = (v: Val): number => (typeof v === 'number' ? v : block[v.shape]), first = looks[steps[0]];
  if (m.classes.some(c => c.looks.length > 256)) throw new ShowError('there are more than 256 frames, and the sprites lie in another place in each');
  // (the code is in the file as the first frame has it)
  const start = classOf[steps[0]], cellNow = (k: number, c: Cell): Val => c.of[k === start ? within[steps[0]] : 0];

  /* ---- what is new in each step, in the order the beam comes to it; then the sprites of the next */
  const changes = (from: number, to: number): Run[] => {
    const a = looks[steps[from]], b = looks[steps[to]], out: Run[] = [];
    if (a !== b && s.fast) out.push(...runsOf(a.color, b.color, 0xd800));
    else if (a !== b) {
      if (s.kind === 'chars') out.push(...runsOf(a.map, b.map!, SHOW_AT.chars));
      for (let r = 0; r < 25; r++) {
        if (s.kind === 'bitmap') out.push(...runsOf(a.map, b.map!, SHOW_AT.bitmap, r * 320, r * 320 + 320));
        if (s.kind !== 'none') for (const k of m.flips ? [0, 1] : [0]) out.push(...runsOf(a.screen, b.screen, SHOW_AT.screens[k], r * 40, r * 40 + 40));
        if (colours) out.push(...runsOf(a.color, b.color, 0xd800, r * 40, r * 40 + 40));
      }
    }
    for (const [k, now] of has[to]) { const was = has[from].get(k); if (was !== now) out.push(...runsOf(was == null ? null : shapes.list[was], shapes.list[now], SHOW_AT.bank + k * 64)); }
    return out;
  };
  const lists = new Map<string, Data>(), round: Step[] = [], numbers = Math.max(...m.classes.map(c => c.cells.filter(x => !still(x)).length)) + (multi ? 4 : 0);
  let recolours = false, slow = 0, coming = 0;
  for (let i = 0; plays && i < n; i++) {
    const runs = changes((i + n - 1) % n, i), key = runs.map(r => `${r.to}:${String.fromCharCode(...r.bytes)}`).join('|'), size = runs.reduce((a, r) => a + r.bytes.length + 3, 1), total = size - 1 - 3 * runs.length;
    if (runs.some(r => r.to >= 0xd800)) recolours = true;
    if (runs.length && !lists.has(key)) lists.set(key, { name: `pic_data${lists.size + 1}`, runs, size, note: `${plural(total, 'byte')} in ${plural(runs.length, 'place')}` });
    // (sprites' pictures are written where nothing is shown from)
    if (STEP + NUMBER * numbers + RUN * runs.length + BYTE * total > s.ticks[i] * m.free) slow++;
    else if (seenComing(runs.filter(r => r.to < SHOW_AT.bank + 64 * s.blocks[0] || r.to >= SHOW_AT.bitmap && s.kind === 'bitmap' || r.to >= 0xd800), STEP + NUMBER * numbers, m.classes[classOf[steps[(i + n - 1) % n]]], m.free / (LINES * LINE))) coming++;
    for (let left = Math.max(1, s.ticks[i]), at = 0; left > 0; left -= STEP_MAX, at++) round.push({ look: steps[i], ticks: Math.min(left, STEP_MAX), data: !at && runs.length ? lists.get(key)!.name : '' });
  }
  const fast = plays ? s.fast : undefined, regs = fast?.of.map(fastRegs);
  const changing = plays && (multi || m.classes.some(c => c.cells.some(x => !still(x)))), copies = lists.size > 0, once = plays && !s.loop;
  if (changing && STEP + NUMBER * numbers > m.classes[0].gap) throw new ShowError('the sprites have more to change for the next frame than there is time for between two of them');
  if (tight) notes.push('The sprites\' pictures are written as they are shown, as the VIC has no room for those of two frames: they can flicker as they change.');
  if (slow) notes.push(`${slow === n ? 'Its frames have' : `${plural(slow, 'frame')} of ${n} ${slow === 1 ? 'has' : 'have'}`} more that is new than a C64 writes in the time ${slow === 1 ? 'it is' : 'they are'} shown: it goes slower there than here.`);
  if (coming) notes.push(`${coming === n ? 'Its frames are' : `${plural(coming, 'frame')} of ${n} ${coming === 1 ? 'is' : 'are'}`} seen coming in, from the top down: there is more new in ${coming === 1 ? 'it' : 'them'} than a C64 writes between two pictures.`);
  if (m.jumps) notes.push('A sprite twice as high goes on over the frame\'s end: as the sprites move, the picture can jump for a fiftieth of a second.');
  if (m.off) notes.push(`${plural(m.off, 'pixel')} ${m.off === 1 ? 'has' : 'have'} the nearest colour there is: there is no time for ${m.off === 1 ? 'its' : 'their'} own between two rows of sprites.`);
  if (m.shut.lines) notes.push(`The side border stays closed on ${plural(m.shut.lines, 'raster line')}, and what is there is not seen: with the sprites there are on ${m.shut.lines === 1 ? 'it' : 'them'} the VIC-II leaves no time to open it. (Four on a line at most, where there is a picture.)`);
  const lost = lostOf(s);
  if (lost) notes.push(`${plural(lost, 'pixel')} at the edge of the border ${lost === 1 ? 'is' : 'are'} not shown: the VIC-II can start no sprite so far out.`);

  /* ---- the numbers a new frame has: a table for each that is not always the same, and the code that puts them in place */
  const letter = (k: number) => (!multi ? '' : k < 26 ? String.fromCharCode(97 + k) : `z${k}`), part = (k: number, i: number) => (m.exact ? `pic_${letter(k)}${multi ? '' : 'part'}${i + 1}` : `pic_part${i + 1}`), label = (k: number, i: number) => `pic_${letter(k)}value${i + 1}`;
  const all = m.classes.flatMap(c => c.parts), high = all.some(p => p.line > 255), hi = (p: { line: number }, d011: number) => (d011 & 0x7f) | (p.line > 255 ? 0x80 : 0), rest = m.classes[0].parts[m.classes[0].parts.length - 1].after;
  const tables: string[] = [], sets = m.classes.map((c, k) => {
    const by = new Map<string, string[]>(), code = [`pic_${letter(k)}set:`];
    c.cells.forEach((x, i) => { if (!still(x)) { const key = x.of.map(v => h2(num(v))).join(', '); by.set(key, [...(by.get(key) ?? []), x.to || `${label(k, i)} + 1`]); } });
    [...by].forEach(([key, to], i) => {
      const t = `pic_${letter(k)}table${i + 1}`, list = key.split(', ');
      tables.push(`${t}:`, ...Array.from({ length: Math.ceil(list.length / 16) }, (_, q) => L(`.byte ${list.slice(q * 16, q * 16 + 16).join(', ')}`)));
      code.push(L(`lda ${t},x`), ...to.map(a => L(`sta ${a}`)));
    });
    if (multi) code.push(L(`lda #<${part(k, 0)}`, 'the interrupts that show it'), L('sta pic_first + 1'), L(`lda #>${part(k, 0)}`), L('sta pic_first + 6'), L(`lda #${h2(c.parts[0].line)}`), L('sta pic_line + 1'), ...(high ? [L(`lda #${h2(hi(c.parts[0], rest))}`), L('sta pic_line + 6')] : []));
    return [...code, L('rts'), ''];
  });

  /* ---- the code */
  const begin = m.classes[start], timed = m.exact || plays || s.ends, below = plays || (m.exact && m.classes.some(c => c.gap < 60 * 63)), open = s.side || s.ends;
  const vector = (to: string, note = '') => [L(`lda #<${to}`, note), L('sta $0314'), L(`lda #>${to}`), L('sta $0315')], lineOf = (p: { line: number }, d011: number) => [L(`lda #${h2(p.line)}`), L('sta $d012'), ...(high ? [L(`lda #${h2(hi(p, d011))}`, 'the line\'s high bit'), L('sta $d011')] : [])];
  const pokes = (cells: readonly Cell[]): string[] => { let a = -1; return cells.flatMap((c) => { const v = num(c.of[0]), had = v === a; a = v; return [...(had ? [] : [L(`lda #${h2(v)}`)]), L(`sta ${c.to}`, c.note)]; }); };
  const screenOn = [L(`lda #${h2(s.d011)}`, `${s.kind === 'bitmap' ? 'the bitmap mode, ' : d.mode === 'ecm' ? 'the extended colour mode, ' : ''}the screen on`), L('sta $d011')];
  const quarters = (f: (k: number) => string[]) => [0, 250, 500, 750].flatMap(f), plus = (k: number) => (k ? ` + ${k}` : '');
  /** an interrupt of class k: it ends with the next one's line, or, the last, with what is done below the picture */
  const handler = (k: number, i: number): string[] => {
    const { parts, looks: l } = m.classes[k], p = parts[i], next = parts[i + 1];
    return [
      `// ${multi && !i ? `${plural(l.length, 'frame')}: ` : ''}from raster line ${p.line}`, ...(m.exact ? ['// First how late the interrupt came is taken out, so that all after it is on the same cycle each time: each LDA takes a', '// cycle more when X reaches the next page.'] : []),
      `${part(k, i)}:`, ...p.code(v => num(v), q => (still(m.classes[k].cells[q]) ? '' : label(k, q))),
      ...(next ? [...vector(part(k, i + 1), `then from line ${next.line}`), ...lineOf(next, p.after), L('asl $d019'), L('jmp $ea81', 'the KERNAL\'s end of an interrupt'), ''] : m.exact ? [L('jmp pic_end'), ''] : []),
    ];
  };
  const main = (basic: boolean): string[] => [
    `.const PIC_BACK = ${h2(s.backs[0])}`.padEnd(30) + ` // ${s.kind === 'none' ? 'the colour behind the sprites' : 'the background'}`, `.const PIC_BORDER = ${h2(edgeOf(d))}`.padEnd(30) + ` // the border's colour${open ? ', where it is not open' : ''}`, '',
    ...showUntilKey('pic'),
    `// the picture on${timed ? ', and the interrupts that show it' : ''}`, 'pic_on:', L('sei'), L('lda $d020', 'the colours as they were, for the text screen'), L('sta pic_old'), L('lda $d021'), L('sta pic_old + 1'),
    ...(basic ? [L('lda $01'), L('sta pic_old + 2'), L('lda #$36', 'BASIC\'s ROM out: there is data under it'), L('sta $01')] : []),
    L('lda #$00', `no sprites${m.exact ? ' while the timer is started' : ' yet'}`), L('sta $d015'), ...(open || s.kind === 'none' ? [L('sta $7fff', 'drawn where there is no picture: nothing')] : []),
    ...(m.exact ? [L('jsr pic_timer')] : []), L('lda #$0b', 'the screen off while it is filled'), L('sta $d011'),
    ...(!colours && !m.flips ? [] : [
      L('ldx #$00', [m.flips ? 'the screen again at $4400' : '', colours ? 'colour RAM' : ''].filter(Boolean).join(', and ')), 'pic_copy:',
      ...quarters(k => [...(m.flips ? [L(`lda ${h4(SHOW_AT.screens[0] + k)},x`), L(`sta ${h4(SHOW_AT.screens[1] + k)},x`)] : []), ...(colours ? [L(`lda pic_colours${plus(k)},x`), L(`sta ${h4(0xd800 + k)},x`)] : [])]),
      L('inx'), L('cpx #250'), L('bne pic_copy'),
    ]),
    L('lda #PIC_BORDER'), L('sta $d020'), L('lda #PIC_BACK'), L('sta $d021'), ...s.backs.slice(1).flatMap((c, i) => [L(`lda #${h2(c)}`, i ? '' : 'the colours the characters share'), L(`sta ${h4(0xd022 + i)}`)]),
    L('lda $dd00', fast ? 'the VIC\'s bank, as the frame has it' : 'the VIC\'s bank 1: $4000-$7fff'), L('and #$fc'), L(fast ? 'ora pic_bank' : 'ora #$02'), L('sta $dd00'), L(`lda #${h2(s.d016)}`, `${s.wide ? 'multicolour, ' : ''}40 columns`), L('sta $d016'),
    ...(fast ? [L('lda pic_where', 'its screen and its charset'), L('sta $d018')] : m.flips ? [] : [L(`lda #${h2(s.d018[0])}`, `the screen at $4000, the ${s.kind === 'bitmap' ? 'bitmap at $6000' : 'charset at $4800'}`), L('sta $d018')]),
    ...pokes(m.once),
    ...(once ? [L('lda pic_done', 'it has been played: from the first frame again'), L('beq pic_going'), L('lda #$00'), L('sta pic_done'), L('sta pic_clock'), L('jsr pic_step'), ...(copies ? [L('lda pic_new + 1'), L('beq pic_going'), L('jsr pic_write')] : []), 'pic_going:'] : []),
    ...(changing && !m.exact ? [L('ldx pic_frame', 'the sprites as the frame has them'), L('jsr pic_set')] : []),
    ...(!timed ? screenOn : [
      L('lda #$7f'), L('sta $dc0d', 'CIA 1\'s timer IRQ off'), L('lda $dc0d', '(and the one waiting, if any)'), ...(s.kind === 'none' && m.exact ? [] : screenOn),
      L('jsr pic_first', 'the first interrupt'), L('asl $d019'), L('lda #$01'), L('sta $d01a', 'the raster IRQ on'),
    ]), L('cli'), L('rts'), '',

    '// the text screen again, cleared, in the colours it had', 'pic_off:', L('sei'), L('lda #$00'), L('sta $d015', 'the sprites off'),
    ...(!timed ? [] : [L('sta $d01a', 'the raster IRQ off'), L('asl $d019'), ...(m.exact ? [L('lda #$08', 'the timer stopped'), L('sta $dd0f')] : []), L('lda #<$ea31'), L('sta $0314', 'the KERNAL\'s own interrupt again'), L('lda #>$ea31'), L('sta $0315'), L('lda #$81'), L('sta $dc0d', 'from CIA 1\'s timer')]),
    ...(recolours ? [L('ldx #$00', 'the colours as they are now, for the next time'), 'pic_keep:', ...quarters(k => [L(`lda ${h4(0xd800 + k)},x`), L(`sta pic_colours${plus(k)},x`)]), L('inx'), L('cpx #250'), L('bne pic_keep')] : []),
    ...(basic ? [L('lda pic_old + 2'), L('sta $01')] : []),
    L('lda $dd00', 'the VIC\'s bank 0'), L('ora #$03'), L('sta $dd00'), L('lda #$15', 'the screen at $0400'), L('sta $d018'), L('lda #$c8'), L('sta $d016'), L('lda #$1b'), L('sta $d011'),
    L('lda pic_old'), L('sta $d020'), L('lda pic_old + 1'), L('sta $d021'), L('cli'), L('lda #$93', 'cleared'), L('jmp $ffd2'), '',

    ...(!timed ? [] : [
      '// the first interrupt of a frame', 'pic_first:', ...vector(part(start, 0)), 'pic_line:', ...lineOf(begin.parts[0], rest), L('rts'), '',
      ...(m.exact ? [] : begin.parts.flatMap((_, i) => handler(0, i))),
      `// a frame is done${plays ? ': the next one, when it is time for it' : ''}`, 'pic_end:',
      ...(!plays ? [] : [
        ...(once ? [L('lda pic_done', 'the last frame stays'), L('bne pic_same')] : []), L('dec pic_clock'), L('beq pic_due'), L('bpl pic_same'), 'pic_due:',
        ...(copies ? [L('lda pic_busy', 'the one before is not written yet: later'), L('bne pic_same')] : []), L('jsr pic_step'), 'pic_same:',
      ]),
      L('jsr pic_first'), L('asl $d019'),
      ...(!below ? [L('jmp $ea31', 'the KERNAL\'s keyboard scan and clock, once a frame'), ''] : [
        `// ${copies ? 'What is new is written, and the keyboard read,' : 'The keyboard is read'} with interrupts on: the next frame can begin meanwhile, and leaves`, '// that alone.',
        L('jsr $ffea', 'the KERNAL\'s clock'), L('lda pic_busy'), L('bne pic_over'), L('inc pic_busy'), L('cli'), ...(copies ? [L('lda pic_new + 1', 'is there anything new?'), L('beq pic_keys'), L('jsr pic_write'), 'pic_keys:'] : []),
        L('jsr $ff9f', 'the keyboard scan'), L('dec pic_busy'), 'pic_over:', L('jmp $ea81', 'the KERNAL\'s end of an interrupt'), '',
      ]),
    ]),
    ...(!plays ? [] : [
      `// the next step: how long it is shown${copies ? ', where what is new in it is' : ''}${changing ? ', and its own numbers put in place' : ''}`, 'pic_step:', L('lda $fb'), L('pha'), L('lda $fc'), L('pha'), L('lda pic_at'), L('sta $fb'), L('lda pic_at + 1'), L('sta $fc'), L('ldy #$00'),
      L('lda ($fb),y'), L('clc'), L('adc pic_clock', 'less what the one before was late'), L('beq pic_now'), L('bpl pic_wait'), 'pic_now:', L('lda #$01'), 'pic_wait:', L('sta pic_clock'),
      ...(fast ? [L('iny'), L('lda ($fb),y', 'the frame that is there already: its screen and its charset'), L('sta pic_where'), L('sta $d018'), L('iny'), L('lda ($fb),y', 'and the VIC\'s bank they are in'), L('sta pic_bank'), L('lda $dd00'), L('and #$fc'), L('ora pic_bank'), L('sta $dd00')] : []),
      ...(copies ? [L('iny'), L('lda ($fb),y'), L('sta pic_new'), L('iny'), L('lda ($fb),y'), L('sta pic_new + 1')] : []),
      ...(changing ? [L('iny'), L('lda ($fb),y'), L('sta pic_frame'), ...(multi ? [L('iny'), L('lda ($fb),y'), L('sta pic_call + 1'), L('iny'), L('lda ($fb),y'), L('sta pic_call + 2')] : [])] : []),
      L('tya', 'the one after it'), L('sec'), L('adc $fb'), L('sta pic_at'), L('lda $fc'), L('adc #$00'), L('sta pic_at + 1'), L('cmp #>pic_steps_end'), L('bne pic_on_it'), L('lda pic_at'), L('cmp #<pic_steps_end'), L('bne pic_on_it'),
      L('lda #<pic_steps', 'that was the last: then the first'), L('sta pic_at'), L('lda #>pic_steps'), L('sta pic_at + 1'), ...(once ? [L('lda #$01', 'when it is asked for'), L('sta pic_done')] : []),
      'pic_on_it:', L('pla'), L('sta $fc'), L('pla'), L('sta $fb'), ...(changing ? [L('ldx pic_frame'), 'pic_call:', L(`jmp pic_${letter(start)}set`)] : [L('rts')]), '',
      ...(!copies ? [] : [
        '// what is new: how many bytes (0: that is all), where to, less one, and the bytes, written from the last to the first', 'pic_write:', ...[0xfb, 0xfc, 0xfd, 0xfe].flatMap(z => [L(`lda ${h2(z)}`), L('pha')]), L('lda pic_new'), L('sta $fb'), L('lda pic_new + 1'), L('sta $fc'),
        'pic_run:', L('ldy #$00'), L('lda ($fb),y'), L('beq pic_written'), L('tax'), L('iny'), L('lda ($fb),y'), L('sta $fd'), L('iny'), L('lda ($fb),y'), L('sta $fe'), L('lda $fb'), L('clc'), L('adc #$02'), L('sta $fb'), L('bcc pic_bytes'), L('inc $fc'),
        'pic_bytes:', L('txa'), L('tay'), 'pic_byte:', L('lda ($fb),y'), L('sta ($fd),y'), L('dey'), L('bne pic_byte'), L('txa'), L('sec'), L('adc $fb'), L('sta $fb'), L('bcc pic_run'), L('inc $fc'), L('bne pic_run'),
        'pic_written:', L('lda #$00'), L('sta pic_new + 1'), ...[0xfe, 0xfd, 0xfc, 0xfb].flatMap(z => [L('pla'), L(`sta ${h2(z)}`)]), L('rts'), '',
      ]),
      ...(changing ? ['// frame X\'s numbers, from the tables', ...sets.flat()] : []),
    ]),
    ...(m.exact ? timerStart('pic') : []),
    ...(m.calls ? ['// a raster line with nothing to do but to open its side border: as many of the NOPs as there is time for, 38 columns when they', '// have ended already, and 40 again', 'pic_side:', ...wait(2 * SIDE_NOPS), L('stx $d016'), L('sty $d016'), L('rts'), ''] : []),
    ...(below ? ['pic_busy:', L('.byte 0', '1: something is written, or the keyboard read')] : []),
    ...(!plays ? [] : [
      'pic_clock:', L(`.byte ${round[0].ticks}`, 'how long the frame is shown still, in fiftieths of a second'), 'pic_at:', L('.byte <pic_second, >pic_second', 'the next step'), ...(copies ? ['pic_new:', L('.byte 0, 0', 'what is to be written')] : []),
      ...(regs ? ['pic_where:', L(`.byte ${h2(regs[steps[0]].d018)}`, '$d018 of the frame that is shown'), 'pic_bank:', L(`.byte ${regs[steps[0]].bank}`, 'and the bank in $dd00')] : []),
      ...(changing ? ['pic_frame:', L(`.byte ${within[steps[0]]}`, 'whose numbers')] : []), ...(once ? ['pic_done:', L('.byte 0', '1: it has been played')] : []),
    ]),
    'pic_old:', L(`.byte 0, 0${basic ? ', 0' : ''}`), ...(changing ? ['', '// the numbers, one for each frame', ...tables] : []),
  ];
  const interrupts = m.exact ? m.classes.map((c, k) => ['', ...c.parts.flatMap((_, i) => handler(k, i))]) : [];
  const fields = 1 + (fast ? 2 : 0) + (copies ? 2 : 0) + (changing ? 1 + (multi ? 2 : 0) : 0), records = [
    '', `// the steps: how long${fast ? ', $d018 and the bank in $dd00' : ''}${copies ? ', what is new' : ''}${changing ? ', whose numbers' : ''}${changing && multi ? ', and what puts them in place' : ''}`, 'pic_steps:',
    ...round.flatMap((r, i) => [...(i === 1 ? ['pic_second:'] : []), L(`.byte ${[String(r.ticks), ...(regs ? [h2(regs[r.look].d018), String(regs[r.look].bank)] : []), ...(copies ? (r.data ? [`<${r.data}`, `>${r.data}`] : ['0', '0']) : []), ...(changing ? [String(within[r.look]), ...(multi ? [`<pic_${letter(classOf[r.look])}set`, `>pic_${letter(classOf[r.look])}set`] : [])] : [])].join(', ')}`, `frame ${looks[r.look].frame + 1}`)]), 'pic_steps_end:',
  ];

  /* ---- where it all is: the code below the screen; what does not go in there, and the data, from $8000 and where there is room */
  const used = [...new Set(has.flatMap(x => [...x.keys()]))], under = s.kind === 'bitmap' ? used.filter(b => b < 128) : used, none = s.kind === 'bitmap' ? 31 : s.kind === 'chars' ? 63 : 32;
  const gapEnd = s.kind === 'bitmap' ? SHOW_AT.bitmap : d.mode === 'ecm' && open ? 0x79ff : 0x7fff, gapFrom = SHOW_AT.bank + 64 * (Math.max(none, ...under) + 1);
  const until = fast ? Math.min(SHOW_AT.bank, fast.taken[0][0]) : SHOW_AT.bank, above = fast ? Math.max(SHOW_AT.high, fast.taken[fast.taken.length - 1][1]) : SHOW_AT.high;
  let low = region(CODE, until), upper = low, gap = low, basic = false;
  for (;;) {
    low = region(CODE, until); upper = region(above, basic ? SHOW_AT.top : 0xa000); gap = fast ? region(FAST_GAP[0], above > FAST_GAP[0] ? FAST_GAP[1] : FAST_GAP[0]) : region(gapFrom, Math.max(gapFrom, gapEnd));
    const body = main(basic);
    let fits = put(body, codeSize(body), [low]);
    for (const p of interrupts) fits &&= put(p, codeSize(p), [low, upper]);
    if (colours) fits &&= put(['', '// colour RAM', 'pic_colours:', ...bytes(first.color, 40, r => `row ${r + 1}`)], 1000, fast ? [low, upper] : [upper, low]);
    if (plays) fits &&= put(records, round.length * fields, [low, upper, gap]);
    for (const l of [...lists.values()].sort((a, b) => b.size - a.size)) fits &&= put([`${l.name}:`, `        // ${l.note}`, ...l.runs.flatMap(r => bytesOf([r.bytes.length, (r.to - 1) & 255, (r.to - 1) >> 8, ...r.bytes])), L('.byte 0')], l.size, [gap, low, upper]);
    if (fits) break;
    if (basic) {
      const news = [...lists.values()].reduce((a, l) => a + l.size, 0), most = interrupts.reduce((a, p) => a + codeSize(p), 0);
      if (fast) throw new ShowError(`the colours that are not the same in its frames are ${Math.ceil(news / 1024)} KB, and that is more than there is room for beside all of them: show fewer frames, or let what is new be written into the picture`);
      throw new ShowError(multi && most > news ? `the sprites lie in ${m.classes.length} different ways in its frames${s.side ? ', and with the side border open' : ', and'} each takes ${(most / m.classes.length / 1024).toFixed(1)} KB of code: that is more than there is room for` : `what is new in its frames is ${Math.ceil(news / 1024)} KB, and that is more than there is room for beside the picture`);
    }
    basic = true;
  }
  const segment = (at: number, title: string, lines: readonly string[]): string[] => (lines.length ? ['', `* = ${h4(at)} "${title}"`, ...lines] : []), marked = (kind: string, name: string, lines: readonly string[]) => [`${name}:`, `// @block ${kind}`, ...lines, '// @end'];
  const there = [...has[0]].sort(([a], [b]) => a - b), sprites: string[] = [];
  for (let i = 0; i < there.length;) {
    const mc = shapes.multi.has(there[i][1]), data: number[] = [];
    let e = i;
    while (e < there.length && there[e][0] === there[i][0] + e - i && shapes.multi.has(there[e][1]) === mc) data.push(...shapes.list[there[e++][1]], 0);
    if (!i || there[i][0] !== there[i - 1][0] + 1) sprites.push('', `* = ${h4(SHOW_AT.bank + there[i][0] * 64)} "${i ? 'more sprites' : 'the sprites'}"`, ...(i ? [] : ['pic_sprites:']));
    sprites.push(`// @block sprite ${mc ? 'multicolor' : 'hires'}`, ...bytes(Uint8Array.from(data), 64, (b => k => h2(there[b + k][0]))(i)), '// @end');
    i = e;
  }
  const lines = [
    ...low.lines,
    ...(fast ? fast.parts.flatMap(({ at, what, look }) => {
      const l = looks[look], f = l.frame + 1;
      return what === 'chars' ? segment(at, `frame ${f}: the charset`, marked(`charset ${s.wide ? 'multicolor' : 'hires'}`, `pic_chars${f}_${at >> 14}`, bytes(l.map!, 8, k => h2(k)))) : segment(at, `frame ${f}: the screen`, marked('screen', `pic_screen${f}_${at >> 14}`, bytes(l.screen, 40, r => `row ${r + 1}`)));
    }) : segment(SHOW_AT.screens[0], 'the screen', s.kind === 'none' ? (m.exact ? [] : ['pic_screen:', L('.fill 1000, 0')]) : marked('screen', 'pic_screen', bytes(first.screen, 40, r => `row ${r + 1}`)))),
    ...(fast ? [] : s.kind === 'chars' ? segment(SHOW_AT.chars, 'the charset', marked(`charset ${s.wide ? 'multicolor' : 'hires'}`, 'pic_chars', bytes(first.map!, 8, k => h2(k)))) : s.kind === 'none' ? segment(SHOW_AT.chars, 'an empty character', [L('.fill 64, 0')]) : []),
    ...sprites, ...segment(gap.from, 'what is new in the frames', gap.lines),
    ...(s.kind === 'bitmap' ? segment(SHOW_AT.bitmap, 'the bitmap', marked(`bitmap ${s.wide ? 'multicolor' : 'hires'}`, 'pic_bitmap', bytes(first.map!, 320, r => `row ${r + 1}`))) : []),
    ...segment(upper.from, 'the colours, and what is new in the frames'.slice(colours ? 0 : 17, plays ? undefined : 11), upper.lines),
  ];
  return { source: lang => source(lines, about(s, m, looks, { plays, timed, basic, end: upper.at > upper.from ? upper.at : 0, more: [gap, upper].filter(r => r.at > r.from).map(r => [r.from, r.at]), said }), lang, 'pic_show'), notes };
}
const bytesOf = (list: readonly number[]): string[] => Array.from({ length: Math.ceil(list.length / 24) }, (_, q) => L(`.byte ${list.slice(q * 24, q * 24 + 24).map(h2).join(', ')}`));

/** the comment at the top */
function about(s: Scene, m: Made, looks: readonly Look[], o: { plays: boolean; timed: boolean; basic: boolean; end: number; /** what is taken beside the frames */ more: number[][]; said: string }): string[] {
  const fast = o.plays ? s.fast : undefined, n = Math.max(...looks.map(l => l.seen.length)), layers = new Set(looks.flatMap(l => l.seen.map(x => x.slot.layer))).size, over = n ? `${plural(n, 'sprite')}${layers > 1 ? ` in ${layers} layers` : ''}` : '';
  return [
    `${o.said}${s.kind === 'none' ? over || 'nothing' : `${s.kind === 'chars' ? 'characters' : s.wide ? 'a multicolour picture' : 'a hires picture'}${over ? ` with ${over}` : ''}`}${o.plays ? `, ${s.steps.length} frames ${s.loop ? 'round and round' : 'once'}` : ''}. Made by Mimir Studio's Paint.`,
    ...(s.side || s.ends ? [`The ${s.side && s.ends ? 'borders are' : s.side ? 'side border is' : 'upper and the lower border are'} open.${s.side ? ` That takes ${s.ends ? 'nearly all' : 'two thirds'} of a frame: it is done on every line, on one cycle of it.` : ''}`] : []),
    ...(m.exact ? ['The C64\'s eight sprites are written by raster interrupts through the KERNAL\'s vector ($0314), again and again down the', 'screen. The timing is a PAL C64\'s (63 cycles a line).'] : o.timed ? ['It has a raster interrupt through the KERNAL\'s vector ($0314).'] : []),
    'Call pic_show; or pic_on to show it while your code goes on, and pic_off for the text screen again.',
    ...(fast ? ['Every frame is in memory, and the interrupt only tells the VIC where the next one is: it comes at once, below the picture.', ...(s.loop ? ['After pic_off it goes on from the frame it was at.'] : ['After pic_off it goes on from the frame it was at, or from the first when it had been played.'])] : o.plays ? [`The interrupt writes what is new in each frame, and your code stands still meanwhile. After pic_off it goes on from the`, `frame it was at${s.loop ? '' : ', or from the first when it had been played'}.`] : []),
    fast ? `Your program has to end below ${h4(Math.min(SHOW_AT.bank, fast.taken[0][0]))}: the picture has ${[...fast.taken, ...o.more].sort((a, b) => a[0] - b[0]).map(([a, b]) => `${h4(a)}-${h4(b - 1)}`).join(', ')}.${o.basic ? ' BASIC\'s ROM is out while it is shown.' : ''}` : `Your program has to end below $4000: the picture has $4000-$7fff${o.end > SHOW_AT.high ? ` and ${h4(SHOW_AT.high)}-${h4(o.end - 1)}` : ''}.${o.basic ? ' BASIC\'s ROM is out while it is shown.' : ''}`,
  ];
}
