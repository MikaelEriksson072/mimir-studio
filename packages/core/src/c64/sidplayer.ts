/* Playing a music block on a C64 (VICE): a PRG that RUN starts, with the block's bytes and a small driver. The
 * driver puts the bytes where the player runs, calls init with the song number in A (and in X and Y, where some
 * players take it) and then play once a frame, from
 * a raster interrupt, with the time play takes shown as a bar in the border. Keys 1-9 and 0 start songs $00-$09, +
 * and - the next and the one before. It holds exactly the bytes the export's .sid file does, so what plays is what
 * the .sid holds.
 * A .sid from elsewhere can ask for more than a call each PAL frame (SidPlayerOptions.timer): play called by CIA 1's
 * timer A, or that timer's interrupt running for an RSID's init to use, and more SIDs than one. */
import type { Addr, DigiInfo, InitRegs, MusicSong } from '../types';
import { assemble } from '../verify/kick-subset-assembler';
import { makePrg } from './prg';
import { makePsid } from './psid';
import { DIGI_UNLOADED, digiPlays, runDigi, runPlayer } from './sidrun';
import { h2, h4 } from '../util/hex';

export interface SidPlayerOptions {
  /** the block's bytes and where they go */
  data: Uint8Array;
  load: Addr;
  init: Addr;
  play: Addr;
  /** the song init gets in A first (0: the first) */
  song?: number;
  /** shown on the screen: the block's label, say */
  title?: string;
  /** more bytes the driver puts in place with the block: a sample player's samples and song (MusicInfo.digi) */
  parts?: { load: Addr; data: Uint8Array }[];
  /** a sample player: init starts the timer interrupt that plays the samples, and with play 0 nothing is called each
   *  frame (no raster interrupt); a song started again stops the timers first */
  digi?: { nmi: boolean; hz: number; irq?: { handler: Addr; kernal: boolean } };
  /** what init writes outside the bytes (a sample player's): the driver is not put there */
  busy?: [Addr, Addr][];
  /** X and Y as the program gives them, which `init` (a routine next to the block, MusicPlayData.regs) loads: shown on
   *  the screen in place of the song in them */
  fixed?: { x?: number; y?: number };
  /** the SIDs the tune plays on beside the one at $d400: silenced with it before each song */
  sids?: Addr[];
  /** CIA 1's timer A in place of the raster line: it runs with this latch (a period is a cycle more) and its interrupt
   *  calls play, or with nothing to call each frame it is there for init to use, as the KERNAL leaves it (an RSID).
   *  `own`: a latch init writes is kept (the tune sets its own rate); else this one is put back after init */
  timer?: { latch: number; own?: boolean };
  /** made for an NTSC C64: its clock is the pitch and the time Mimir's own player has (its raster lines stay PAL's) */
  ntsc?: boolean;
}

export interface SidPlayer {
  prg: Uint8Array;
  /** where the driver runs (end excluded) */
  driver: { start: Addr; end: Addr };
  /** the processor port ($01) while the tune plays: $37, $36 with the block under BASIC, $35 under the KERNAL */
  port: number;
  /** the screen shows the addresses and the song (the block is not over it) */
  screen: boolean;
  /** what may not play as on the C64 the program ran on */
  warnings: string[];
  /** places in the driver, for a player that runs it itself (Mimir's own, c64/tune-player.ts): `start`, where all is in
   *  place and the first song is about to be started; `call` and `back`, the call of play each frame and where it comes
   *  back to (null: nothing is called each frame) */
  marks: { start: Addr; call: Addr | null; back: Addr | null };
}

/** where the block's bytes are in the PRG, before the driver moves them */
export const SID_PLAYER_DATA = 0x0c00;
/** the PRG must stay below the I/O area: what loads there goes to the VIC, SID and CIAs */
const PRG_END = 0xd000;
/** the raster line play is called at */
export const SID_PLAYER_LINE = 0x40;
const SCREEN = 0x0400, SCREEN_END = 0x07e8;
/** the text rows, from the screen's second one */
const TEXT_AT = SCREEN + 40;
/** where the song number is on the screen (two hex digits) */
export const SID_PLAYER_SONG_AT = TEXT_AT + 6 * 40 + 6;

/** the keyboard matrix row (written to $dc00) and column bit ($dc01) of 1-9, 0, + and - */
const KEY_ROWS = [0x7f, 0x7f, 0xfd, 0xfd, 0xfb, 0xfb, 0xf7, 0xf7, 0xef, 0xef, 0xdf, 0xdf];
const KEY_COLS = [0x01, 0x08, 0x01, 0x08, 0x01, 0x08, 0x01, 0x08, 0x01, 0x08, 0x01, 0x08];

const overlaps = (s: number, e: number, s2: number, e2: number) => s < e2 && s2 < e;
const hex = (v: number) => `$${v.toString(16).padStart(v > 0xff ? 4 : 2, '0')}`;
const bytes = (v: number[]) => v.map(x => `$${h2(x)}`).join(',');

/** Screen codes (upper case set) of a line, 40 wide. */
function screenLine(s: string): number[] {
  const out: number[] = [];
  for (const c of s.slice(0, 40)) {
    const k = c.toUpperCase().charCodeAt(0);
    out.push(k >= 0x41 && k <= 0x5a ? k - 0x40 : c === '@' ? 0 : c === '_' ? 0x64 : k >= 0x20 && k < 0x40 ? k : 0x3f);
  }
  while (out.length < 40) out.push(0x20);
  return out;
}

/** The screen's song line: the registers init gets the song in, and X and Y where the program gives them
 *  (`SONG $00 (A AT INIT), X $28 AND Y $B7`) */
function songLine(song: number, fixed?: { x?: number; y?: number }): string {
  const set = (['x', 'y'] as const).filter(r => fixed?.[r] != null);
  const free = ['A', ...(['x', 'y'] as const).filter(r => fixed?.[r] == null).map(r => r.toUpperCase())];
  const regs = free.length === 3 ? 'A, X AND Y' : free.join(' AND ');
  return `SONG $${h2(song)} (${regs} AT INIT)${set.length ? `, ${set.map(r => `${r.toUpperCase()} $${h2(fixed![r]!)}`).join(' AND ')}` : ''}`;
}

/** Moving `len` bytes from `from` to `to` (6510 lines): forward when they go down, from the top when they go up.
 *  `tag` keeps the labels of several moves apart. */
function moveCode(from: number, to: number, len: number, tag: string): string[] {
  if (from === to) return [];
  const pages = len >> 8, rem = len & 0xff;
  const src = (from + pages * 256) & 0xffff, dst = (to + pages * 256) & 0xffff;
  return to < from ? [
    ...(pages ? [` ldx #${hex(pages)}`, ' ldy #0', `mf${tag}: lda ${hex(from)},y`, ` sta ${hex(to)},y`, ' iny', ` bne mf${tag}`, ` inc mf${tag}+2`, ` inc mf${tag}+5`, ' dex', ` bne mf${tag}`] : []),
    ...(rem ? [' ldy #0', `mr${tag}: lda ${hex(src)},y`, ` sta ${hex(dst)},y`, ' iny', ` cpy #${hex(rem)}`, ` bne mr${tag}`] : []),
  ] : [
    ...(rem ? [` ldy #${hex(rem)}`, `mr${tag}: dey`, ` lda ${hex(src)},y`, ` sta ${hex(dst)},y`, ' cpy #0', ` bne mr${tag}`] : []),
    // the operands' high bytes go one page down before each page
    ...(pages ? [` ldx #${hex(pages)}`, `mp${tag}: dec mb${tag}+2`, ` dec mb${tag}+5`, ' ldy #$ff', `mb${tag}: lda ${hex(src)},y`, ` sta ${hex(dst)},y`, ' dey', ' cpy #$ff', ` bne mb${tag}`, ' dex', ` bne mp${tag}`] : []),
  ];
}

/** The PRG that plays the block in VICE (see the file head). */
export function sidPlayer(o: SidPlayerOptions): SidPlayer {
  const D = o.load, end = D + o.data.length, S = SID_PLAYER_DATA;
  if (!o.data.length) throw new Error('The music block is empty');
  if (end > 0x10000) throw new Error('The music block runs past $ffff');
  if (D < 0x0002) throw new Error('The music block is over the processor port ($00-$01)');
  const parts = (o.parts ?? []).filter(p => p.data.length);
  for (const p of parts) if (p.load < 0x0002 || p.load + p.data.length > 0x10000) throw new Error(`The music's bytes at $${h4(p.load)} run past $ffff or over the processor port`);
  // (with parts, each split where the PRG's room starts and ends: what is in it stays where it runs)
  const segs = [{ load: D, data: o.data }, ...parts].flatMap(g => !parts.length ? [g] : [S, PRG_END].reduce((pieces, cut) => pieces.flatMap(x =>
    x.load < cut && cut < x.load + x.data.length ? [{ load: x.load, data: x.data.subarray(0, cut - x.load) }, { load: cut, data: x.data.subarray(cut - x.load) }] : [x]), [g]));
  const L = segs.reduce((n, g) => n + g.data.length, 0);
  // where each is in the PRG: a block alone from S on; with parts each where it runs when that is in the PRG's room,
  // the others in the room left (out of where any of them runs)
  const froms = placeSegments(segs, S, PRG_END, parts.length > 0);
  if (!froms) throw new Error(parts.length ? `The music block and its samples are too big to play (${L} bytes): the player's PRG would load into the I/O area at $d000`
    : `The music block is too big to play (${L} bytes): the player's PRG would load into the I/O area at $d000`);
  const top = Math.max(S, ...segs.map((g, k) => froms[k] + g.data.length));
  const inBlock = (s: number, e: number) => segs.some(g => overlaps(g.load, g.load + g.data.length, s, e));
  // nothing is called each frame: a sample player's init starts what plays
  const frames = !o.digi || o.play !== 0;
  const warnings: string[] = [], sids = o.sids ?? [], timer = o.timer;
  if (timer && (timer.latch < 1 || timer.latch > 0xffff)) throw new Error(`CIA 1's timer cannot have the latch ${timer.latch}`);
  // CIA 1's timer A given its latch and started
  const setTimer = timer ? [` lda #${hex(timer.latch & 0xff)}`, ' sta $dc04', ` lda #${hex(timer.latch >> 8)}`, ' sta $dc05', ' lda #$11', ' sta $dc0e'] : [];

  // the KERNAL stays in unless the block is under it or over its IRQ vector; then the CPU's own vectors are used
  const ramVectors = inBlock(0xe000, 0x10000) || inBlock(0x0314, 0x031a);
  if (ramVectors && inBlock(0xfffa, 0x10000)) throw new Error('The music block is over the CPU\'s interrupt vectors ($fffa-$ffff): play cannot be called from an interrupt');
  const port = ramVectors ? 0x35 : inBlock(0xa000, 0xc000) ? 0x36 : 0x37;
  if (inBlock(0xd000, 0xe000)) warnings.push('The block is under the I/O area ($d000-$dfff): the player reads the VIC, SID and CIAs there, not its bytes');
  const screen = !inBlock(SCREEN, SCREEN_END);
  const song = (o.song ?? 0) & 0xff;

  // the text: what plays, the song (its digits change), the keys
  const text = [
    'MIMIR STUDIO - MUSIC BLOCK PLAYER',
    '',
    o.title ?? `MUSIC $${h4(D)}`,
    `$${h4(D)}-$${h4(end - 1)}  INIT $${h4(o.init)}  ${frames ? `PLAY $${h4(o.play)}` : 'NO PLAY'}`,
    frames ? `PLAY ${timer ? 'BY TIMER (CIA 1 IRQ)' : 'EACH FRAME (RASTER IRQ)'}, $01 = $${h2(port)}` : `SAMPLES: ITS ${o.digi!.nmi ? 'NMI' : 'IRQ'}, ${o.digi!.hz} HZ, $01 = $${h2(port)}`,
    parts.length ? `+ $${h4(parts[0].load)}-$${h4(parts[parts.length - 1].load + parts[parts.length - 1].data.length - 1)}, ${parts.length} PART${parts.length === 1 ? '' : 'S'}` : '',
    songLine(song, o.fixed),
    '',
    'KEYS 1-9 AND 0: SONG $00-$09',
    '+ AND -: THE NEXT SONG, THE ONE BEFORE',
    '',
    frames ? 'BORDER BAR: THE RASTER TIME OF PLAY' : 'NOTHING IS CALLED EACH FRAME',
  ].flatMap(screenLine);
  const half = text.length / 2;

  // move the bytes from the PRG to where the player runs, each part only when where it goes holds no part that is
  // still to move
  const moves = segs.map((g, k) => ({ from: froms[k], to: g.load, len: g.data.length }));
  const order: typeof moves = [];
  for (const left = [...moves]; left.length;) {
    const i = left.findIndex(m => !left.some(n => n !== m && overlaps(m.to, m.to + m.len, n.from, n.from + n.len)));
    if (i < 0) throw new Error('The music\'s parts cannot be put in place: each goes where another one still is in the PRG');
    order.push(left.splice(i, 1)[0]);
  }
  const copy = order.flatMap((m, k) => moveCode(m.from, m.to, m.len, order.length === 1 ? '' : `_${k}`));
  const vectors = [
    ...(inBlock(0x0314, 0x031a) ? [] : [' lda #<irq_kernal', ' sta $0314', ' lda #>irq_kernal', ' sta $0315', ' lda #<nmi', ' sta $0318', ' lda #>nmi', ' sta $0319']),
    // also under the KERNAL: a player that switches it off still gets its interrupt
    ' lda #<irq', ' sta $fffe', ' lda #>irq', ' sta $ffff', ' lda #<nmi', ' sta $fffa', ' lda #>nmi', ' sta $fffb',
  ];
  const driver = [
    // all RAM while the bytes are moved: under the ROMs and the I/O area too
    ' lda #$34', ' sta $01',
    ...copy,
    ` lda #${hex(port)}`, ' sta $01',
    ' ldx #$ff', ' txs',
    // the CIAs' interrupts off: play is called from the raster interrupt only
    ' lda #$7f', ' sta $dc0d', ' sta $dd0d', ' lda $dc0d', ' lda $dd0d',
    ...vectors,
    ' lda #$1b', ' sta $d011', ` lda #${hex(SID_PLAYER_LINE)}`, ' sta $d012', ` lda #${frames && !timer ? '$01' : '$00'}`, ' sta $d01a', ' lda #$ff', ' sta $d019',
    `first_song: lda #${hex(song)}`, ' jsr start_song',
    // the keys: a key pressed starts its song once, until no key is held
    'keys: ldx #11',
    'scan: lda key_rows,x', ' sta $dc00', ' lda $dc01', ' and key_cols,x', ' beq pressed', ' dex', ' bpl scan',
    ' inx', ' stx held', ' beq keys',
    'pressed: lda held', ' bne keys', ' inc held',
    ' txa', ' cpx #10', ' bcc new_song',
    ' lda song', ' cpx #11', ' beq song_down', ' clc', ' adc #1', ' jmp new_song',
    'song_down: sec', ' sbc #1',
    'new_song: jsr start_song', ' jmp keys',
    // start the song in A: the SID silenced, init called with the song in A, X and Y
    'start_song: sei', ' sta song',
    // a sample player started again: its timers stopped while init runs
    ...(o.digi ? [' lda #$7f', ' sta $dc0d', ' sta $dd0d', ' lda $dc0d', ' lda $dd0d', ' lda song'] : []),
    ...(screen ? [' lsr', ' lsr', ' lsr', ' lsr', ' jsr hex_digit', ` sta ${hex(SID_PLAYER_SONG_AT)}`, ' lda song', ' and #$0f', ' jsr hex_digit', ` sta ${hex(SID_PLAYER_SONG_AT + 1)}`] : []),
    ' lda #0', ' ldx #$18', 'silence: sta $d400,x', ...sids.map(a => ` sta ${hex(a)},x`), ' dex', ' bpl silence',
    // (the timer's interrupt is on as init is called, and held off by the CPU until init is done)
    ...(timer ? [...(timer.own || !frames ? setTimer : []), ' lda #$81', ' sta $dc0d'] : []),
    // the song in X and Y too: a player may take it there (Cybernoid II's init is `lda $aeed,x`, the game does
    // `ldx #0 / jsr $a620`), and the silencing loop above leaves X at $ff
    ' lda song', ' tax', ' tay', ` jsr ${hex(o.init)}`,
    // (play is called by the timer whatever init did to it: only its rate is init's)
    ...(timer && frames ? [...(timer.own ? [' lda #$01', ' sta $dc0e'] : setTimer), ' lda #$81', ' sta $dc0d'] : []), ' cli', ' rts',
    ...(screen ? ['hex_digit: cmp #10', ' bcc decimal', ' sbc #9', ' rts', 'decimal: adc #$30', ' rts'] : []),
    // the interrupt: straight from the CPU's vector, or through the KERNAL's (which saved the registers)
    'irq: pha', ' txa', ' pha', ' tya', ' pha',
    ...(frames ? ['irq_kernal: lda #$ff', ' sta $d019', ...(timer ? [' lda $dc0d'] : []), ' inc $d020', `call_play: jsr ${hex(o.play)}`, 'played: dec $d020'] : ['irq_kernal: lda #$ff', ' sta $d019', ' lda $dc0d']),
    ' pla', ' tay', ' pla', ' tax', ' pla',
    'nmi: rti',
    `key_rows: .byte ${bytes(KEY_ROWS)}`,
    `key_cols: .byte ${bytes(KEY_COLS)}`,
    `song: .byte ${hex(song)}`,
    'held: .byte $01',
  ];

  const build = (at: Addr, size: number) => {
    const source = [
      '.pc = $0801',
      '.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00',
      '.pc = $080d',
      // no interrupt from here: the KERNAL's would write its keyboard buffer and clock while the driver is put in place
      ' sei',
      ...(screen ? [
        ' lda #0', ' sta $d020', ' sta $d021', ' ldx #0',
        'cls: lda #$20', ' sta $0400,x', ' sta $0500,x', ' sta $0600,x', ' sta $06e8,x',
        ' lda #$0f', ' sta $d800,x', ' sta $d900,x', ' sta $da00,x', ' sta $dae8,x', ' inx', ' bne cls',
        ` ldx #${hex(half - 1)}`,
        'show: lda screen_text,x', ` sta ${hex(TEXT_AT)},x`, ` lda screen_text+${half},x`, ` sta ${hex(TEXT_AT + half)},x`, ' dex', ' cpx #$ff', ' bne show',
      ] : []),
      // the driver to where it runs: its first 256 bytes, then the rest (or all of it, from its end)
      ...(size >= 256 ? [' ldx #0', 'put: lda driver,x', ` sta ${hex(at)},x`, ' inx', ' bne put'] : []),
      ...(size !== 256 ? [
        ` ldx #${hex(size > 256 ? size - 256 : size)}`,
        `put_end: lda driver+${size > 256 ? 255 : -1},x`, ` sta ${hex(at + (size > 256 ? 255 : -1))},x`, ' dex', ' bne put_end',
      ] : []),
      ` jmp ${hex(at)}`,
      ...(screen ? ['screen_text:', ...Array.from({ length: text.length / 20 }, (_, i) => `.byte ${bytes(text.slice(i * 20, i * 20 + 20))}`)] : []),
      'driver:',
      `.pseudopc ${hex(at)} {`,
      ...driver,
      '}',
      'driver_end:',
    ].join('\n');
    const r = assemble({ 'player.asm': source }, 'player.asm');
    if (r.errors.length) throw new Error(`The player did not assemble: ${r.errors.map(e => `line ${e.line}: ${e.msg}`).join('; ')}`);
    const sym = (n: string) => Number(r.symbols.get(n));
    return { mem: r.mem, codeEnd: sym('driver_end'), size: sym('driver_end') - sym('driver'),
      marks: { start: sym('first_song'), call: frames ? sym('call_play') : null, back: frames ? sym('played') : null } };
  };

  // the driver's size does not depend on where it runs: measured once, then put where it is out of the way
  const size = build(0xc000, 300).size;
  if (size < 1 || size > 511) throw new Error(`The player's driver is ${size} bytes: it must be 1-511`);
  const at = driverPlace(size, [...segs.map((g): [number, number] => [g.load, g.load + g.data.length]), [0x0801, S], ...moves.map((m): [number, number] => [m.from, m.from + m.len]),
    ...(screen ? [[SCREEN, SCREEN_END] as [number, number]] : []), ...(o.busy ?? [])]);
  if (at == null) throw new Error('No room for the player\'s driver: the music block and the PRG fill the free RAM');
  const b = build(at, size);
  if (b.codeEnd > S) throw new Error(`The player's code runs past $${h4(S)}`);
  const body = new Uint8Array(top - 0x0801);
  body.set(b.mem.subarray(0x0801, S));
  segs.forEach((g, k) => body.set(g.data, froms[k] - 0x0801));
  return { prg: makePrg(0x0801, body), driver: { start: at, end: at + size }, port, screen, warnings, marks: b.marks };
}

/** Where each segment's bytes are in the PRG, from `lo` up to `hi`: one after the other, or (`inPlace`) where it runs
 *  when that is between `lo` and `hi`, the others in the room left out of where any of them runs (the biggest first),
 *  so that no move overwrites bytes still to move. Null when they do not fit. */
function placeSegments(segs: { load: Addr; data: Uint8Array }[], lo: number, hi: number, inPlace: boolean): number[] | null {
  if (!inPlace) {
    let f = lo;
    const out = segs.map(g => { const a = f; f += g.data.length; return a; });
    return f <= hi ? out : null;
  }
  const out = segs.map(g => (g.load >= lo && g.load + g.data.length <= hi ? g.load : -1));
  const taken = segs.map((g): [number, number] => [g.load, g.load + g.data.length]);
  const rest = segs.map((_, k) => k).filter(k => out[k] < 0).sort((x, y) => segs[y].data.length - segs[x].data.length);
  for (const k of rest) {
    const n = segs[k].data.length;
    let at = lo;
    for (let hit = taken.find(([s, e]) => overlaps(at, at + n, s, e)); hit; hit = taken.find(([s, e]) => overlaps(at, at + n, s, e))) at = hit[1];
    if (at + n > hi) return null;
    out[k] = at; taken.push([at, at + n]);
  }
  return out;
}

/** Where the driver goes: the first place out of `busy` in the RAM every port setting shows ($c000-$cfff, else
 *  below BASIC's ROM, from the top). */
function driverPlace(size: number, busy: [number, number][]): Addr | null {
  const places = [0xc000, 0xc800, 0xcc00];
  for (let p = 0x9f00; p >= 0x0800; p -= 0x100) places.push(p);
  const limit = (p: number) => (p >= 0xc000 ? 0xd000 : 0xa000);
  return places.find(p => p + size <= limit(p) && !busy.some(([s, e]) => overlaps(p, p + size, s, e))) ?? null;
}

export interface MusicPlayData {
  /** the bytes to play and where they go, init and play */
  data: Uint8Array; load: Addr; init: Addr; play: Addr;
  /** a snapshot's player played on without its own init: where the routine that puts its bytes back went */
  resume?: { at: Addr; bytes: number };
  /** why it cannot play on from the snapshot as `resume` says (it plays with its init then) */
  problem?: string;
  /** why the bytes do not play with nothing else in memory, as the player's PRG has them (a run of init and play
   *  that stops: its code runs out of the block, say) */
  alone?: string;
  /** a sample player's (MusicInfo.digi): the bytes outside the block it plays from (its samples and song), its timer
   *  interrupt, and what its init writes outside them */
  parts?: { load: Addr; data: Uint8Array }[];
  digi?: { nmi: boolean; hz: number; irq?: { handler: Addr; kernal: boolean } };
  busy?: [Addr, Addr][];
  /** a sample player with nothing to call each frame: init is a routine put next to the block that sets $01, calls
   *  the player's init and switches off the interrupts it leaves that are not the samples' (a demo's raster
   *  interrupt, CIA 1's beside an NMI) */
  wrapped?: { at: Addr; bytes: number; init: Addr };
  /** the song init gets in A first: the one the program starts (MusicInfo.initRegs.a); 0 when not given */
  song?: number;
  /** a player the program gives X and Y (MusicInfo.initRegs: The Last Ninja's song address): init is a routine put
   *  next to the block that loads them as the program does and jumps to the player's init, with the song in A */
  regs?: { at: Addr; bytes: number; init: Addr; x?: number; y?: number };
  /** a player whose songs routines of the program start (MusicInfo.songs, Bomb Jack's): init is a routine put next to
   *  the block that writes what song A's routine leaves for play (song 0 for a number past the last); `from`: those
   *  routines, in the program. `play`: the player's play, when what it reads outside the block is under a ROM: `play`
   *  above is then a routine after init that calls it with $01 = $35 */
  songs?: { at: Addr; bytes: number; count: number; from: Addr[]; play?: Addr };
  /** a player the program calls with a command in A (MusicInfo.commands, Rambo's): init is a routine put next to the
   *  block that calls `routine` with song A's command in A, X and Y (song 0 for a number past the last), play one
   *  after it that calls it with the frame's (`frame`, as A) */
  commands?: { at: Addr; bytes: number; count: number; routine: Addr; frame: number; numbers: number[] };
  /** a player that never writes the volume (MusicInfo.volume): init is a routine put next to the block that sets $d418
   *  to `value` and jumps to `init` */
  volume?: { at: Addr; bytes: number; value: number; init: Addr };
  /** a player that reads bytes outside the block (MusicInfo.reads): init is a routine put next to the block, with their
   *  values after it, that puts the `count` bytes in place (`ranges`, which `busy` has too) and calls `init`; with some
   *  under BASIC or the KERNAL, `play` is a routine after it that calls the player's (`play` here) with $01 = $35, and
   *  init runs so too */
  reads?: { at: Addr; bytes: number; count: number; ranges: [Addr, Addr][]; init: Addr; play?: Addr };
}

/** what more musicPlayData is given (MusicInfo's): a player the program calls with a command, the volume the program
 *  sets, the bytes outside the block the player reads */
export interface MusicPlayMore { commands?: { play: InitRegs; songs: InitRegs[] }; volume?: number; reads?: [Addr, number][] }

/** what a sample player gives musicPlayData: its run's findings and the bytes of its parts */
export interface MusicPlayDigi extends Pick<DigiInfo, 'nmi' | 'hz' | 'wrote'>, Partial<Pick<DigiInfo, 'latch' | 'loop' | 'timer' | 'irq'>> {
  parts: { load: Addr; data: Uint8Array }[];
}

/**
 * What a music block plays with (in VICE and in DeepSID): its bytes, init and play. For a snapshot's player that init
 * no longer starts again (`MusicInfo.resume`), init is a routine put right after the block (or before it) that writes
 * back the bytes outside the block the player reads, as the snapshot has them, and returns: play goes on from where
 * the demo was. A sample player (`MusicInfo.digi`) plays with its parts, and with play 0 init is wrapped (`wrapped`);
 * one whose init does not return plays from what init left (`resume`, then its timer started again). A player the
 * program gives registers (`MusicInfo.initRegs`) gets them: the first song in A, and X and Y through a routine put
 * next to the block as init (`regs`). A player whose songs the program's own routines start (`MusicInfo.songs`) has
 * a routine next to the block as init that writes what song A's routine leaves for play (`songs`). One the program
 * calls with a command in A (`more.commands`) has routines next to the block as init and play that call it with the
 * song's command and the frame's (`commands`); one that never writes the volume (`more.volume`) an init before the
 * others that sets it (`volume`).
 * The export's .sid file is the block's bytes alone (render/kick.ts).
 */
export function musicPlayData(block: Uint8Array, load: Addr, init: Addr, play: Addr, resume?: [Addr, number][], digi?: MusicPlayDigi, regs?: InitRegs, songs?: MusicSong[], more?: MusicPlayMore): MusicPlayData {
  // (the bytes outside the block a player that plays with its init reads: no routine next to the block goes over them)
  const reads = !resume && !digi && more?.reads?.length ? more.reads : null;
  const avoid: [Addr, Addr][] = [...(digi ? [...digi.parts.map((p): [Addr, Addr] => [p.load, p.load + p.data.length]), ...digi.wrote] : []), ...(reads ? spans(reads.map(([a]) => a)) : [])];
  let d: MusicPlayData;
  if (more?.commands?.songs.length && !resume) d = commandsInit({ data: block, load, init, play }, more.commands, avoid);
  else if (songs?.length && !resume && !regs) d = songsInit({ data: block, load, init, play }, songs, avoid);
  else {
    const r = resumed(block, load, init, play, resume, avoid);
    // (a player that plays on without init, or a sample player whose init is wrapped, is given nothing)
    d = regs && !r.resume && !(digi && play === 0) ? given(r, regs, avoid) : r;
  }
  if (digi) d = sampled(d, digi);
  // (a player whose songs the program's routines start has the bytes outside the block in each song's)
  if (reads && !d.resume && !d.songs) d = withReads(d, reads, avoid);
  // (the bytes the songs' init writes outside the block are not where the volume's routine goes)
  if (more?.volume != null && !d.resume && !d.wrapped) d = volumed(d, more.volume, [...avoid, ...(songs ?? []).flatMap(s => s.state.map(([a]): [Addr, Addr] => [a, a + 1]))]);
  return withAlone(d);
}

/** addresses as ranges (end excluded), in order */
function spans(as: Addr[]): [Addr, Addr][] {
  const out: [Addr, Addr][] = [];
  for (const a of [...as].sort((x, y) => x - y)) { const l = out[out.length - 1]; if (l && l[1] === a) l[1] = a + 1; else if (!l || l[1] < a) out.push([a, a + 1]); }
  return out;
}

/** a run of bytes this long or longer is copied by a loop from its values after the routine; shorter ones are stored */
const COPY_RUN = 6;

/** The bytes outside the block a player reads, put in place before its init: a routine next to the block keeps A and X
 *  (the song: `sta`/`stx` into its own `lda #`/`ldx #` at its end), copies each run of them from their values after it
 *  (`ldx #n / lda v-1,x / sta at-1,x / dex / bne`), stores the short ones (`lda #v / sta`), loads A and X back and
 *  jumps to init. With some under BASIC or the KERNAL (the program ran with them switched out), init is called with
 *  $01 = $35 and play through a routine after it that does the same */
function withReads(d: MusicPlayData, reads: [Addr, number][], avoid: [Addr, Addr][]): MusicPlayData {
  const runs: { at: Addr; v: number[] }[] = [];
  for (const [a, v] of [...reads].sort((x, y) => x[0] - y[0])) {
    const r = runs[runs.length - 1];
    if (r && r.at + r.v.length === a && r.v.length < 255) r.v.push(v); else runs.push({ at: a, v: [v] });
  }
  const long = runs.filter(r => r.v.length >= COPY_RUN);
  const short = runs.filter(r => r.v.length < COPY_RUN).flatMap(r => r.v.map((v, k): [Addr, number] => [r.at + k, v]));
  const underRom = reads.some(([a]) => (a >= 0xa000 && a < 0xc000) || a >= 0xe000);
  const st = stores(short);
  // (the routine: sta ra+1 / stx rx+1, the copies and stores, [lda $01 / pha / lda #$35 / sta $01], ra: lda #0 /
  // rx: ldx #0, then jmp init, or [jsr init / pla / sta $01 / rts] and play's: lda $01 / pha / lda #$35 / sta $01 /
  // jsr play / pla / sta $01 / rts)
  const body = 6 + long.length * 11 + st.length;
  const size = body + (underRom ? 7 : 0) + 4 + (underRom ? 7 + 14 : 3);
  const build = (at: Addr): number[] => {
    const ra = at + body + (underRom ? 7 : 0), rx = ra + 2;
    const code: number[] = [0x8d, (ra + 1) & 0xff, (ra + 1) >> 8, 0x8e, (rx + 1) & 0xff, (rx + 1) >> 8];
    let v = at + size;
    for (const r of long) {
      const src = (v - 1) & 0xffff, dst = (r.at - 1) & 0xffff;
      code.push(0xa2, r.v.length, 0xbd, src & 0xff, src >> 8, 0x9d, dst & 0xff, dst >> 8, 0xca, 0xd0, 0xf7);
      v += r.v.length;
    }
    code.push(...st);
    if (underRom) code.push(0xa5, 0x01, 0x48, 0xa9, 0x35, 0x85, 0x01);
    code.push(0xa9, 0x00, 0xa2, 0x00);
    if (underRom) code.push(0x20, d.init & 0xff, d.init >> 8, 0x68, 0x85, 0x01, 0x60,
      0xa5, 0x01, 0x48, 0xa9, 0x35, 0x85, 0x01, 0x20, d.play & 0xff, d.play >> 8, 0x68, 0x85, 0x01, 0x60);
    else code.push(0x4c, d.init & 0xff, d.init >> 8);
    return [...code, ...long.flatMap(r => r.v)];
  };
  const n = build(0).length;
  const where = nextTo(d, Array<number>(n).fill(0), avoid);
  if (!where) return { ...d, problem: `no room next to the block for the ${n} bytes that put in place the ${reads.length} bytes the player reads outside it` };
  where.data.set(build(where.at), where.at - where.load);
  const ranges = spans(reads.map(([a]) => a)), play = where.at + size - 14;
  return { ...d, data: where.data, load: where.load, init: where.at, ...(underRom ? { play } : {}), busy: [...(d.busy ?? []), ...ranges],
    reads: { at: where.at, bytes: n, count: reads.length, ranges, init: d.init, ...(underRom ? { play: d.play } : {}) } };
}

/** The init and play of a player the program calls with a command in A: init takes song A's command, X and Y from
 *  three tables (`cmp #count / bcc / lda #0 / tax / ldy y,x / lda a,x / pha / lda x,x / tax / pla / jmp routine`), play
 *  calls it with the frame's (`lda #a / ldx #x / ldy #y / jmp routine`) */
function commandsInit(d: MusicPlayData, c: { play: InitRegs; songs: InitRegs[] }, avoid: [Addr, Addr][]): MusicPlayData {
  const n = c.songs.length, D = d.init, lo = D & 0xff, hi = D >> 8;
  const p = c.play;
  const build = (at: Addr): number[] => {
    const ta = at + 22, tx = ta + n, ty = tx + n;
    return [
      0xc9, n, 0x90, 0x02, 0xa9, 0x00, 0xaa, 0xbc, ty & 0xff, ty >> 8, 0xbd, ta & 0xff, ta >> 8, 0x48, 0xbd, tx & 0xff, tx >> 8, 0xaa, 0x68, 0x4c, lo, hi,
      // (the tables, then play)
      ...c.songs.map(g => (g.a ?? 0) & 0xff), ...c.songs.map(g => (g.x ?? 0) & 0xff), ...c.songs.map(g => (g.y ?? 0) & 0xff),
      0xa9, (p.a ?? 0) & 0xff, 0xa2, (p.x ?? 0) & 0xff, 0xa0, (p.y ?? 0) & 0xff, 0x4c, lo, hi,
    ];
  };
  const size = build(0).length;
  const where = nextTo(d, Array<number>(size).fill(0), avoid);
  if (!where) return { ...d, problem: `no room next to the block for the ${size} bytes that call ${'$' + h4(D)} with each song's command and the frame's, as the program does` };
  where.data.set(build(where.at), where.at - where.load);
  return { ...d, data: where.data, load: where.load, init: where.at, play: where.at + size - 9, song: 0,
    commands: { at: where.at, bytes: size, count: n, routine: D, frame: (p.a ?? 0) & 0xff, numbers: c.songs.map(g => (g.a ?? 0) & 0xff) } };
}

/** The volume a player never writes, set before its init: `pha / lda #v / sta $d418 / pla / jmp init` next to the
 *  block (init gets the song in A as it would) */
function volumed(d: MusicPlayData, value: number, avoid: [Addr, Addr][]): MusicPlayData {
  const code = [0x48, 0xa9, value & 0xff, 0x8d, 0x18, 0xd4, 0x68, 0x4c, d.init & 0xff, d.init >> 8];
  const at = nextTo(d, code, avoid);
  if (!at) return { ...d, problem: `no room next to the block for the ${code.length} bytes that set the volume ($d418), which the player never writes` };
  return { ...d, data: at.data, load: at.load, init: at.at, volume: { at: at.at, bytes: code.length, value: value & 0xff, init: d.init } };
}

/** lda #v once for each value, then a sta (zero page or absolute) for each byte that has it; $01 last (the SID
 *  registers are written while the I/O area shows) */
function stores(bytes: [Addr, number][]): number[] {
  const byValue = new Map<number, Addr[]>();
  for (const [a, v] of bytes) { if (a === 1) continue; let l = byValue.get(v); if (!l) byValue.set(v, l = []); l.push(a); }
  const code: number[] = [];
  for (const [v, as] of byValue) {
    code.push(0xa9, v);
    for (const a of as) code.push(...(a < 0x100 ? [0x85, a] : [0x8d, a & 0xff, a >> 8]));
  }
  for (const [a, v] of bytes) if (a === 1) code.push(0xa9, v, 0x85, 0x01);
  return code;
}

/** The init of a player whose songs the program's routines start: song A's bytes written, then rts; for each song
 *  after the first `cmp #k / beq / jmp` past it, and song 0 last (also for a number past the last). A player whose
 *  bytes outside the block are under BASIC or the KERNAL (Untouchables keeps its variables at $feea-$ffc4, the game
 *  runs with $01 = $35) is called through a routine after it that switches them out for the call and back */
function songsInit(d: MusicPlayData, songs: MusicSong[], avoid: [Addr, Addr][]): MusicPlayData {
  const end = d.load + d.data.length;
  const underRom = songs.some(s => s.state.some(([a]) => (a < d.load || a >= end) && ((a >= 0xa000 && a < 0xc000) || a >= 0xe000)));
  const build = (at: Addr): number[] => {
    const code: number[] = [];
    for (let k = 1; k < songs.length; k++) {
      const body = [...stores(songs[k].state), 0x60];
      const next = at + code.length + 7 + body.length;
      code.push(0xc9, k, 0xf0, 0x03, 0x4c, next & 0xff, next >> 8, ...body);
    }
    code.push(...stores(songs[0].state), 0x60);
    // lda $01 / pha / lda #$35 / sta $01 / jsr play / pla / sta $01 / rts
    if (underRom) code.push(0xa5, 0x01, 0x48, 0xa9, 0x35, 0x85, 0x01, 0x20, d.play & 0xff, d.play >> 8, 0x68, 0x85, 0x01, 0x60);
    return code;
  };
  const n = build(0).length;
  const busy: [Addr, Addr][] = [...avoid, ...songs.flatMap(s => s.state.map(([a]): [Addr, Addr] => [a, a + 1]))];
  const where = nextTo(d, Array<number>(n).fill(0), busy);
  if (!where) return { ...d, problem: `no room next to the block for the ${n} bytes that put each song's bytes in place as the program's routines leave them` };
  where.data.set(build(where.at), where.at - where.load);
  return { ...d, data: where.data, load: where.load, init: where.at, ...(underRom ? { play: where.at + n - 14 } : {}),
    songs: { at: where.at, bytes: n, count: songs.length, from: songs.map(s => s.at), ...(underRom ? { play: d.play } : {}) } };
}

/** The registers the program gives init: A is the first song; X and Y are loaded by a routine next to the block that
 *  then jumps to init (`ldx #x / ldy #y / jmp init`), out of `avoid` */
function given(d: MusicPlayData, regs: InitRegs, avoid: [Addr, Addr][]): MusicPlayData {
  const song = regs.a != null ? { song: regs.a & 0xff } : {};
  if (regs.x == null && regs.y == null) return { ...d, ...song };
  const code = [...(regs.x != null ? [0xa2, regs.x & 0xff] : []), ...(regs.y != null ? [0xa0, regs.y & 0xff] : []), 0x4c, d.init & 0xff, d.init >> 8];
  const at = nextTo(d, code, avoid);
  if (!at) return { ...d, ...song, problem: `no room next to the block for the ${code.length} bytes that give init ${regs.x != null && regs.y != null ? 'X and Y' : regs.x != null ? 'X' : 'Y'} as the program does` };
  return { ...d, ...song, data: at.data, load: at.load, init: at.at,
    regs: { at: at.at, bytes: code.length, init: d.init, ...(regs.x != null ? { x: regs.x & 0xff } : {}), ...(regs.y != null ? { y: regs.y & 0xff } : {}) } };
}

/** $01 while the music plays (sidPlayer's): $35 with bytes under the KERNAL or over its IRQ vector, $36 under BASIC */
function playPort(segs: { load: Addr; data: Uint8Array }[]): number {
  const covers = (s: number, e: number) => segs.some(g => overlaps(g.load, g.load + g.data.length, s, e));
  return covers(0xe000, 0x10000) || covers(0x0314, 0x031a) ? 0x35 : covers(0xa000, 0xc000) ? 0x36 : 0x37;
}

/** `code` right after the block's bytes, else right before them, out of `avoid`, the I/O area and the vectors; where
 *  no ROM is over it first (an RSID starts with the ROMs in: DeepSID runs init there) */
function nextTo(d: MusicPlayData, code: number[], avoid: [Addr, Addr][]): { data: Uint8Array; load: Addr; at: Addr } | null {
  const n = code.length, end = d.load + d.data.length;
  const free = (s: number, rom: boolean) => s >= 0x0200 && s + n <= 0xfffa && !overlaps(s, s + n, 0xd000, 0xe000) && !avoid.some(([a, b]) => overlaps(s, s + n, a, b))
    && (rom || (!overlaps(s, s + n, 0xa000, 0xc000) && !overlaps(s, s + n, 0xe000, 0x10000)));
  for (const rom of [false, true]) {
    if (free(end, rom)) { const data = new Uint8Array(d.data.length + n); data.set(d.data); data.set(code, d.data.length); return { data, load: d.load, at: end }; }
    if (free(d.load - n, rom)) { const data = new Uint8Array(d.data.length + n); data.set(code); data.set(d.data, n); return { data, load: d.load - n, at: d.load - n }; }
  }
  return null;
}

function sampled(d: MusicPlayData, s: MusicPlayDigi): MusicPlayData {
  const out: MusicPlayData = { ...d, parts: s.parts, digi: { nmi: s.nmi, hz: s.hz, ...(s.irq ? { irq: s.irq } : {}) }, busy: s.wrote };
  if (d.play !== 0) return out;
  // $01 as the player's PRG has it and init (with an init that does not return, the routine that puts back what it
  // left, and its timer started again); then no raster interrupt but the program's that starts the samples (and with an
  // NMI player none from CIA 1): what a demo's init starts beside the samples runs code the block does not hold
  const port = playPort([{ load: d.load, data: d.data }, ...s.parts]);
  const t = s.loop ? s.timer : undefined, base = t?.cia === 2 ? 0xdd00 : 0xdc00, lo = t?.b ? 6 : 4;
  const st = (v: number, a: Addr) => [0xa9, v & 0xff, 0x8d, a & 0xff, a >> 8];
  const vec = s.irq?.kernal ? 0x0314 : 0xfffe;
  const code = [0xa9, port, 0x85, 0x01, 0x20, d.init & 0xff, d.init >> 8,
    ...(t && s.latch != null ? [...st(s.latch, base + lo), ...st(s.latch >> 8, base + lo + 1), ...st(t.b ? 0x82 : 0x81, base + 0x0d), ...st(t.ctl | 0x11, base + (t.b ? 0x0f : 0x0e))] : []),
    0x78,
    ...(s.irq ? [...st(s.irq.handler, vec), ...st(s.irq.handler >> 8, vec + 1), ...st(1, 0xd01a)] : st(0, 0xd01a)), ...st(0xff, 0xd019),
    ...(s.nmi ? [0xa9, 0x7f, 0x8d, 0x0d, 0xdc, 0xad, 0x0d, 0xdc] : [0x58]), 0x60];
  const at = nextTo(d, code, [...s.parts.map((p): [Addr, Addr] => [p.load, p.load + p.data.length]), ...s.wrote]);
  if (!at) return { ...out, problem: `no room next to the block for the ${code.length} bytes that call init and switch off the demo's other interrupts` };
  // (the program's IRQ through $0314 needs the KERNAL, which bytes under it switch off)
  const kernalOff = s.irq?.kernal && !(port & 2);
  return { ...out, data: at.data, load: at.load, init: at.at, wrapped: { at: at.at, bytes: code.length, init: d.init },
    ...(kernalOff ? { problem: `the program's IRQ at $${h4(s.irq!.handler)} goes through the KERNAL ($0314), which the bytes under it switch off: the samples it starts do not play` } : {}) };
}

/**
 * The .sid file a music block plays from in DeepSID: a PSID of its bytes, init and play; a sample player with nothing
 * to call each frame an RSID (a real C64's interrupts) of its block and parts from the lowest to the highest, zeros
 * between them.
 */
export function musicSidFile(d: MusicPlayData, name?: string): Uint8Array {
  if (!d.digi || d.play !== 0) return makePsid(d.data, d.load, d.init, d.play, name, false, d.song ?? 0, d.songs?.count ?? d.commands?.count);
  const segs = [{ load: d.load, data: d.data }, ...(d.parts ?? [])];
  const lo = Math.min(...segs.map(g => g.load)), hi = Math.max(...segs.map(g => g.load + g.data.length));
  const all = new Uint8Array(hi - lo);
  for (const g of segs) all.set(g.data, g.load - lo);
  return makePsid(all, lo, d.init, 0, name, true);
}

function resumed(block: Uint8Array, load: Addr, init: Addr, play: Addr, resume?: [Addr, number][], avoid: [Addr, Addr][] = []): MusicPlayData {
  if (!resume) return { data: block, load, init, play };
  const code = [...stores(resume), 0x60];
  const end = load + block.length, n = code.length;
  const free = (s: number) => s >= 0x0200 && s + n <= 0xfffa && !overlaps(s, s + n, 0xd000, 0xe000) && !resume.some(([a]) => a >= s && a < s + n)
    && !avoid.some(([a, b]) => overlaps(s, s + n, a, b));
  if (free(end)) {
    const data = new Uint8Array(block.length + n); data.set(block); data.set(code, block.length);
    return { data, load, init: end, play, resume: { at: end, bytes: n } };
  }
  if (free(load - n)) {
    const data = new Uint8Array(block.length + n); data.set(code); data.set(block, n);
    return { data, load: load - n, init: load - n, play, resume: { at: load - n, bytes: n } };
  }
  return { data: block, load, init, play, problem: `no room next to the block for the ${n} bytes that put back the bytes the player reads outside it` };
}

/** The bytes run with nothing else in memory, as the player's PRG has them (c64/sidrun.ts): why they would not play */
function withAlone(d: MusicPlayData): MusicPlayData {
  const mem = new Uint8Array(0x10000);
  const segs = [{ load: d.load, data: d.data }, ...(d.parts ?? [])];
  for (const g of segs) mem.set(g.data.subarray(0, 0x10000 - g.load), g.load);
  // (and the bytes outside the block that init puts in place: a routine of the program's the player calls, say)
  const loaded = (a: Addr) => segs.some(g => a >= g.load && a < g.load + g.data.length) || !!d.reads?.ranges.some(([s, e]) => a >= s && a < e);
  if (d.digi && d.play === 0) {
    const r = runDigi(mem, { init: d.init, frames: 150, port: playPort(segs), loaded, ...(d.digi.irq ? { irq: d.digi.irq } : {}) });
    return digiPlays(r) ? d : { ...d, alone: r.stop ?? (r.unloaded > DIGI_UNLOADED ? `its interrupt reads ${r.unloaded} bytes outside what plays` : 'its interrupt writes no samples to the SID') };
  }
  const r = runPlayer(mem, { init: d.init, play: d.play, frames: 150, loaded, ...(d.song != null ? { song: d.song } : {}) });
  return r.stop ? { ...d, alone: r.stop } : d;
}
