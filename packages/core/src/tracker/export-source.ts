/* SidTracker's 6510 player as Kick Assembler source text (spec 10.10), with a song's tables (export-tables.ts) under it.
 * It leaves the same registers after every frame as the engine (engine.ts), and is written from it: what a frame does
 * and in which order is told there.
 *
 * A voice's variables and its registers have the same index: X is 0, 7 or 14, and the variables are laid out in groups
 * of seven so that voice 2's are seven bytes after voice 1's. A second SID's voices are at `X2` on; the high and low
 * bytes of the instructions that write a voice's registers are changed on the way from one SID to the other.
 *
 * The frames of a row are counted down in `count`, and the work is spread over them:
 *   3: the order list is looked in when the pattern is at its end
 *   2: the row is read, and the gate let go for a note that comes
 *   1: what the note's vibrato adds each frame is worked out; without one the order list is looked in, when the song
 *      has rows of three frames (after a note with vibrato in such a row that waits for the next one)
 *   0: the row starts
 * A late note is counted down in `lag`, over the row's start: at 2 the gate is let go, at 0 it sounds; when the next row
 * is read first, it sounds then, before that. What was worked out for it keeps until there.
 * The envelope and the pulse width are written when they change, the pitch and the waveform each frame.
 *
 * What a pattern has moved (export-moves.ts) goes on in `put`, when all else of the voice's frame is done: its lanes go on
 * by what is added to them, its stream says what changes, and then the pitch and the pulse width are what they are with it.
 * The filter's are put together after all voices. A pattern's stream is started in the frame its first row starts in, two
 * after that row was read (`moveNew`).
 *
 * A sample is played by CIA 2's timer A through the NMI. Each interrupt writes the value the one before it fetched,
 * so the time from the timer to the volume register is the same whichever way it goes on: to a byte's other half, over
 * a page, back to where the sample goes round.
 *
 * Only what the song needs is in the text (TrkPlayerUses).
 */
import { h2, h4 } from '../util/hex';
import { CMD, LATE_MAX, noteName, trkFrequencies } from './song';
import { THIN, TRK_SWING } from './engine';
import { LANE } from './export-moves';
import { TRK_MOVE_KINDS, trkIsFilterMove, type TrkMoveKind } from './moves';
import { FILTER_JOIN, INS, MORE, ORDER_LOOP, ORDER_REPEAT, PACK, TRK_PLAYER_BEND, TRK_PLAYER_MORE, TRK_PLAYER_MOVES, TRK_PLAYER_PARTS, TRK_PLAYER_STEP_FILTERS, TRK_PLAYER_VERSION, trkBendBytes, trkCutoffBytes, trkPulseBytes, type TrkTables } from './export-tables';

/** a program around the player: a .sid that starts its own interrupts, or a PRG with its text on the screen */
export type TrkShell = 'none' | 'rsid' | 'prg';
export interface TrkSourceOptions {
  at: number; zp: number; shell: TrkShell;
  /** bytes left empty before the sample player, so that all of it is in one page */
  pad?: number;
  /** $01 while it plays, for a tune that is under BASIC's ROM (null: left as it is) */
  port?: number | null;
}

/** the index of the second SID's first voice: with its address at $d420 the same instructions write both */
export const trkSecondIndex = (address2: number): number => ((address2 & 0xff) === 0x20 ? 32 : 21);

const hex = (v: number) => `$${v > 0xff ? h4(v) : h2(v & 0xff)}`;
/** the places the voices' writes are sent from one SID to the other: filled in when all of them are known */
const TO_SECOND = '@second', TO_FIRST = '@first';
/** a name in a comment */
const said = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, ' ').trim();

/** the text of the player and the song */
export function trkSource(t: TrkTables, o: TrkSourceOptions): string {
  const { uses: u, song } = t, two = song.sids === 2, X2 = trkSecondIndex(song.address2), digi = t.samples.length > 0;
  // the lanes of what the patterns have moved: a variable of theirs has a byte for each voice of the first lane, then of the
  // second, … (`lane`: where a kind's are, -1: no pattern has it)
  const moves = u.moves.length > 0, V = two ? 6 : 3, lane = (k: TrkMoveKind) => (u.moves.includes(k) ? u.moves.indexOf(k) * V : -1), firstFilter = u.moves.findIndex(trkIsFilterMove);
  const pitches = lane('bend') >= 0 || lane('vibrato') >= 0, widths = lane('pulse') >= 0, sweeps = firstFilter >= 0;
  const lastVoice = two ? X2 + 14 : 14, voiceEnd = lastVoice + 7, DX = voiceEnd, bends = u.bend || pitches, tunes = u.tune || bends, offsets = u.vibrato || u.slide || tunes;
  const voices = two ? [0, 7, 14, X2, X2 + 7, X2 + 14] : [0, 7, 14], channels = [...voices, ...(t.hasSampleChannel ? [DX] : [])];
  // (the second SID's address less its first index: what the voices' instructions have for a base)
  const base2 = (song.address2 - X2) & 0xffff, patch = two && base2 !== 0xd400;
  const out: string[] = [], add = (...x: string[]) => { for (const s of x) out.push(...s.replace(/^\n/, '').replace(/\n[ ]*$/, '').split('\n')); };
  const has = (c: number) => (u.commands & (1 << c)) !== 0;
  // (the tables of steps and of curves that there are more than one of: a voice remembers which its own are in)
  const stepParts = t.steps.length, pulseParts = t.pulses.length, cutParts = u.filter ? t.cutoffs.length : 1, bendParts = u.bend ? t.bends.length : 1, inParts = stepParts > 1 || pulseParts > 1 || cutParts > 1, more = u.late || u.tune || u.manyIns;
  /** a name of the `k`th of them */
  const part = (name: string, k: number) => (k ? `${name}${k + 1}` : name);
  /** goes on to the `k`th's own piece of code, or to the first's that comes after this */
  const byPart = (name: string, which: string, n: number) => (n < 2 ? [] : [`        lda ${which}`, ...Array.from({ length: n - 1 }, (_, k) => [`        cmp #${k + 1}`, `        beq ${part(name, k + 1)}`]).flat()]);
  /** the registers written by the instructions w1, w2, … */
  const writes: number[] = [];
  /** a write to a voice's register */
  const sid = (r: number) => (patch ? `w${writes.push(r)}: ` : '        ').padEnd(8) + `sta SID + ${r},x`;

  // ---- the variables
  const perChannel: [string, string][] = [
    ['ordLo', 'the order list, where it is read next'], ['ordHi', ''], ['patLo', 'the pattern, where it is read next'], ['patHi', ''],
    ['pat', 'the pattern\'s number'], ['repeats', 'the times it is played more'], ['moved', 'the semitones its notes are moved'], ['run', 'rows with nothing in them still to come'],
    ['newKind', `the row that comes: NOTHING, ROW, OFF, GLIDE${u.late ? ', SOUND or LATE' : ' or SOUND'}`], ['newNote', 'its note'], ['newIns', 'its instrument (0: none)'], ['newCmd', 'its command'], ['newArg', 'the command\'s argument'],
    ['ins', 'the instrument'],
  ];
  const perVoice: [string, string][] = [
    ['note', 'the note'], ['gate', '$ff, or $fe with the gate let go'], ...(u.filter ? [['bit', 'the voice\'s bit of $d417']] as [string, string][] : []),
    ['stepLeft', 'frames left of the step (0: held)'], ['stepNext', 'the step after it'], ['wave', 'its waveform'], ['pitch', 'its pitch'], ...(u.stepFilters ? [['through', 'what it has the filter let through (0: it does not say it)']] as [string, string][] : []),
    ['pulseLeft', 'frames left of the pulse curve\'s segment (0: held)'], ['pulseNext', 'the segment after it'], ['pulseFrac', 'the pulse width, four bits under it'], ['pulseLo', ''], ['pulseHi', ''],
    ['pulseAddF', 'what is added to it each frame'], ['pulseAddL', ''], ['pulseAddH', ''],
    ...(u.goesOn ? [['pulseOf', 'the instrument whose curve it is']] as [string, string][] : []),
    ...(stepParts > 1 ? [['stepPart', 'the table its steps are in']] as [string, string][] : []), ...(pulseParts > 1 ? [['pulsePart', 'the table its pulse curve is in']] as [string, string][] : []),
    ...(two && cutParts > 1 ? [['cutPart', 'the table the cutoff curve is in (one a SID)']] as [string, string][] : []),
    ...(u.cut ? [['cut', 'frames until the note is cut (0: it is not)']] as [string, string][] : []),
    ...(u.forced ? [['forced', 'a waveform in place of the steps\' (0: none)']] as [string, string][] : []),
    ...(offsets ? [['offLo', `what the slide${u.bend ? `, the vibrato${u.tune ? ', the fine tuning' : ''} and the pitch curve` : u.tune ? ', the vibrato and the fine tuning' : ' and the vibrato'} add to the frequency${pitches ? ', and what is moved' : ''}`], ['offHi', '']] as [string, string][] : []),
    ...(u.late ? [['lag', 'frames until a late note starts (0: none waits)']] as [string, string][] : []),
    ...(u.tune ? [['tuneBy', 'the fine tuning, thirty-seconds of a semitone']] as [string, string][] : []),
    ...(pitches ? [['byLo', 'the pitch as it is moved: eight a thirty-second of a semitone'], ['byHi', 'and whole semitones']] as [string, string][] : []),
    ...(tunes ? [['tuneLo', `what ${u.bend ? `the pitch curve${u.tune ? ' and the fine tuning add' : ' adds'}` : u.tune ? 'it adds' : 'that adds'} at the pitch that sounds${pitches && (u.bend || u.tune) ? ', with what is moved' : ''}`], ['tuneHi', '']] as [string, string][] : []),
    ...(u.bend ? [['bendOf', 'its pitch curve\'s first segment + 1 (0: it has none)'], ['bendLeft', 'frames left of the curve\'s segment (0: held)'], ['bendNext', 'the segment after it'], ['bendLo', 'the curve, eleven bits under whole semitones'], ['bendMid', ''], ['bendHi', 'the whole semitones of it'], ['bendAddL', 'what is added to it each frame'], ['bendAddM', ''], ['bendAddH', '']] as [string, string][] : []),
    ...(bendParts > 1 ? [['bendPart', 'the table its pitch curve is in']] as [string, string][] : []),
    ...(u.vibrato ? [['vibSpeed', 'frames of vibrato each way (0: none)'], ['vibWait', 'frames before it starts'], ['vibLeft', 'frames left of this way'], ['vibLo', 'what it adds each frame'], ['vibHi', ''], ['newVibLo', 'the same for the row that comes'], ['newVibHi', '']] as [string, string][] : []),
    ...(u.slide ? [['slideHow', '0: no slide, 1: through the row, 2: down to the note, 3: up to it'], ['slideLo', 'how far the pitch is from the note'], ['slideHi', ''], ['slideByLo', 'what is added each frame'], ['slideByHi', '']] as [string, string][] : []),
    ...(two && u.filter ? [['cutLeft', 'frames left of the cutoff curve\'s segment (one a SID)'], ['cutNext', 'the segment after it'], ['cutLo', 'the cutoff, five bits under it'], ['cutHi', ''], ['cutAddL', 'what is added to it each frame'], ['cutAddH', ''], ['route', 'the resonance, and the voices through the filter'], ['mode', 'what the filter lets through']] as [string, string][] : []),
    ...(moves ? [['voiceNo', 'the voice\'s number'], ['moveNew', 'the movements of the pattern that comes, from 1 (0: none comes)'], ['moveOn', 'the pattern has any'], ['moveLo', 'where they are read next'], ['moveHi', ''], ['moveWait', 'frames until that (0: no more comes)']] as [string, string][] : []),
  ];
  const vars: [string, number, string][] = [];
  let size = 0;
  for (const [names, last] of [[perChannel, channels[channels.length - 1]], [perVoice, lastVoice]] as const) {
    names.forEach(([n, what], k) => vars.push([n, size + Math.floor(k / 7) * (last + 7) + (k % 7), what]));
    size += Math.ceil(names.length / 7) * (last + 7) - ((7 - (names.length % 7)) % 7);
  }
  const single = (n: string, what: string) => { vars.push([n, size++, what]); };
  single('count', 'frames left of the row'); single('odd', 'an odd row comes'); single('frames', 'frames of an even and of an odd row'); single('framesOdd', ''); single('volume', 'the volume');
  if (!two && u.filter) for (const [n, w] of [['cutLeft', 'frames left of the cutoff curve\'s segment'], ['cutNext', 'the segment after it'], ['cutLo', 'the cutoff, five bits under it'], ['cutHi', ''], ['cutAddL', 'what is added to it each frame'], ['cutAddH', ''], ['route', 'the resonance, and the voices through the filter'], ['mode', 'what the filter lets through']]) single(n, w);
  if (!two && cutParts > 1) single('cutPart', 'the table the cutoff curve is in');
  if (u.forced) single('first', 'the voice starts with the test bit in this frame');
  if (lane('vibrato') >= 0) for (const [n, w] of [['beat', 'where a vibrato that is moved is in its swing'], ['swing', 'so many quarters of how far it goes'], ['swingBy', ''], ['swingHalf', '']]) single(n, w);
  if (sweeps) for (const [n, w] of [['nowLo', 'the filter as it is with what is moved of it: its cutoff'], ['nowHi', ''], ['nowRoute', 'its resonance and voices'], ['nowMode', 'what it lets through']]) single(n, w);
  if (lane('filter') >= 0 && (lane('cutoff') >= 0 || lane('resonance') >= 0)) single('held', 'it is held');
  if (lane('cutoff') >= 0 || lane('resonance') >= 0) for (const [n, w] of [['turnRes', 'the resonance as it is moved'], ['turnRoute', 'where the song has no filter: the voices through it'], ['turnMode', 'and what it lets through']]) single(n, w);
  // (one lane more is for the waits; the filter's lanes, which are the last, have two bytes that the others have not)
  const array = (n: string, lanes: number, before: number, what: string) => { vars.push([n, size - before * V, what]); size += lanes * V; };
  if (moves) {
    array('laneOn', u.moves.length + 1, 0, `the lanes, ${V} bytes each: a byte for every voice. 0: the lane is over`);
    for (const [n, w] of [['lane0', 'the lane\'s value, from the lowest byte on'], ['lane1', ''], ['lane2', ''], ['laneAdd0', 'what is added to it each frame'], ['laneAdd1', ''], ['laneAdd2', '']]) array(n, u.moves.length, 0, w);
    if (sweeps) { array('laneRoute', u.moves.length - firstFilter, firstFilter, 'the filter\'s lanes: the resonance and the voices'); array('laneMode', u.moves.length - firstFilter, firstFilter, 'and what it lets through'); }
  }
  if (digi) { single('digiOn', 'a sample plays'); single('digiCut', 'frames until it is cut'); single('digiNow', 'the value that is written next'); single('digiAfter', '$d418 when it is over'); }

  // the index of a SID's filter: none with one SID
  const F = two ? ',x' : '';
  /** X on the voice's SID, for its filter, and back */
  const toFilter = two ? `
        stx zp + 1
        cpx #X2
        ldx #0
        bcc !+
        ldx #X2
!:` : '', fromFilter = two ? `
        ldx zp + 1` : '';
  /** a write of the pulse width: with what is moved of it only `put` does it */
  const width = (r: 2 | 3) => (widths ? '' : `\n${sid(r)}`);
  const pulseRegs = `
        and #$0f
        sta pulseHi,x`;

  // ---- the head
  const name = said(song.title) || 'Untitled';
  add(`
// ${name}${song.author ? `, by ${said(song.author)}` : ''}${song.released ? ` (${said(song.released)})` : ''}
// Made with SidTracker, in Mimir Studio. Assemble with Kick Assembler.
//
// jsr ${hex(o.at)}: the start (init). jsr ${hex(o.at + 3)}: a frame (play), ${song.clock === 'ntsc' ? '60 (NTSC)' : '50 (PAL)'} times a second. Both use A, X and Y,
// and the two bytes ${hex(o.zp)}-${hex(o.zp + 1)}.${digi ? ' The samples are played by CIA 2\'s NMI through $0318, with the KERNAL in.' : ''}

.const zp = ${hex(o.zp)}
.const SID = $d400`);
  if (two) add(`
.const SID2 = ${hex(song.address2)}
.const X2 = ${X2}                         // the index of the second SID's voices`);
  add(`
.const VOICES_END = ${voiceEnd}`);
  if (t.hasSampleChannel) add(`.const DIGI = ${DX}                       // the index of the samples' channel`);
  if (digi) add(`
.const SAMPLES = ${t.samples.length}
.const PERIODS = ${t.rates[0].periods.length}                    // the notes they are played at: from ${noteName(t.firstNote + 1)} on`);
  add(`
.const CHANNELS = ${channels.length}
.const VARS = ${size}                      // the bytes of the variables
.const NOTHING = 0
.const ROW = 1
.const OFF = 2
.const GLIDE = 3
.const SOUND = 4${u.late ? '\n.const LATE = 5' : ''}
`);
  if (o.shell === 'prg') prgShell();
  add(`
* = ${hex(o.at)} "SidTracker player"
        jmp init
        jmp ${o.port ? 'playBanked' : 'play'}
        .byte $4d,$53,$54,$52,$4b,${u.stepFilters ? TRK_PLAYER_STEP_FILTERS : moves ? TRK_PLAYER_MOVES : u.bend ? TRK_PLAYER_BEND : more ? TRK_PLAYER_MORE : inParts ? TRK_PLAYER_PARTS : TRK_PLAYER_VERSION}     // MSTRK and the version: Mimir reads the song back from here
        .word about
`);
  if (digi) nmi();
  init();
  play();
  phases();
  sound();
  commands();
  subroutines();
  if (digi) digiSubs();
  if (o.shell === 'rsid') rsidShell();
  if (o.port) add(`
// BASIC's ROM out of the way of the song's bytes
playBanked:
        lda $01
        pha
        lda #${hex(o.port)}
        sta $01
        jsr play
        pla
        sta $01
        rts
`);
  add(`
// ---- the variables ---------------------------------------------------------------------------------------------`);
  add(`.label vars = *`);
  for (const [n, at, what] of vars) add(`${`.label ${n} = vars + ${at}`.padEnd(40)}${what ? `// ${what}` : ''}`.trimEnd());
  add(`        .fill VARS, 0`, '');
  data();
  // the instructions that write a voice's registers are sent to the other SID: only their bytes that differ
  const send = (to: number, was: number, what: string): string[] => {
    if (!patch) return [];
    const lines = [`        // the voices' registers are now the ${what} SID's`], set = (value: string, bytes: string[]) => lines.push(`        lda #${value}`, ...bytes.map(b => `        sta ${b}`));
    if ((to ^ was) & 0xff) for (const r of new Set(writes)) set(`<${hex(to)} + ${r}`, writes.flatMap((x, i) => (x === r ? [`w${i + 1} + 1`] : [])));
    if ((to ^ was) >> 8) set(`>${hex(to)}`, writes.map((_, i) => `w${i + 1} + 2`));
    return lines;
  };
  // (an empty line before each part)
  return out.flatMap(l => (/^(\/\/ ----|\* =)/.test(l) ? ['', l] : l === TO_SECOND ? send(base2, 0xd400, 'second') : l === TO_FIRST ? send(0xd400, base2, 'first') : [l])).join('\n') + '\n';

  // ---- the parts -----------------------------------------------------------------------------------------------------
  function init(): void {
    add(`
// ---- the start -------------------------------------------------------------------------------------------------
init:`);
    if (o.port) add(`
        lda $01
        pha
        lda #${hex(o.port)}
        sta $01`);
    if (digi) add(`
        lda #$7f                        // CIA 2 quiet
        sta $dd0d
        jsr digiStop`);
    add(`
        ldx #0
        txa
!:      sta vars,x`);
    for (let at = 256; at < size - 256; at += 256) add(`        sta vars + ${at},x`);
    if (size > 256) add(`        sta vars + VARS - 256,x`);
    add(`
        inx`, ...(size < 256 ? ['        cpx #VARS'] : []), `
        bne !-
        ldx #$18
!:      sta SID,x`, ...(two ? ['        sta SID2,x'] : []), `
        dex
        bpl !-
        ldy #CHANNELS - 1               // each channel at the start of its order list
!:      ldx channel,y
        lda orderLo,y
        sta ordLo,x
        lda orderHi,y
        sta ordHi,x
        lda #1
        sta ins,x
        tya
        pha
        jsr nextPattern
        pla
        tay
        dey
        bpl !-
        lda #$fe`);
    for (const v of voices) add(`        sta gate + ${v}`);
    if (u.filter) for (const b of [0, 1, 2]) { add(`        lda #${1 << b}`); voices.forEach((v, k) => { if (k % 3 === b) add(`        sta bit + ${v}`); }); }
    if (moves) voices.forEach((v, k) => { if (k) add(`        lda #${k}`, `        sta voiceNo + ${v}`); });
    add(`
        lda #2                          // the first row is read in the first frame
        sta count
        lda #${song.speed[0]}
        sta frames
        lda #${song.speed[1]}
        sta framesOdd
        lda #${song.volume}
        sta volume`);
    if (digi) add(`
        lda #<nmiOver                   // the samples' interrupt
        sta $0318
        lda #>nmiOver
        sta $0319
        lda $dd0d
        lda #$81
        sta $dd0d`);
    if (o.port) add(`
        pla
        sta $01`);
    add(`
        rts
channel:
        .byte ${channels.join(', ')}
`);
  }

  function play(): void {
    add(`
// ---- a frame ---------------------------------------------------------------------------------------------------
play:`);
    if (lane('vibrato') >= 0) add(`
        ldy beat                        // where a vibrato that is moved is in its swing
        iny
        cpy #${TRK_SWING[song.clock].length}
        bcc !+
        ldy #0
!:      sty beat`);
    if (u.filter) {
      if (two) add(`
        ldx #X2                         // each SID's cutoff goes on
        jsr cutoff
        ldx #0
        jsr cutoff`);
      else add(`
        lda cutLeft                     // the cutoff goes on
        beq cutDone
        dec cutLeft
        bne cutMove
        ldy cutNext
        jsr cutLoad
        jmp cutDone
cutMove:
        clc
        lda cutLo
        adc cutAddL
        sta cutLo
        lda cutHi
        adc cutAddH
        sta cutHi
cutDone:`);
    }
    add(`
        ldx #0
voice:`);
    const starts = `${u.late ? `
        lda lag,x                       // a late note
        beq lateNot
        ldy count                       // no later than two frames before the row after its own
        dey
        bne !+
        jsr lateMost
!:      dec lag,x
        beq lateNow
        lda count                       // (at once, as the next row is read in this frame)
        cmp #2
        beq lateNow
        lda lag,x
        cmp #2
        bne lateNot
        ldy newIns,x
        lda insFlags - 1,y${u.legato ? `
        bmi lateNot                     // the envelope goes on` : ''}
        asl
        bpl !+
        lda #$0f                        // the envelope emptied
${sid(5)}
        lda #0
${sid(6)}
!:      lda #$fe                        // the gate let go
        sta gate,x
        bne lateNot
lateNow:
        lda #0
        sta lag,x
        jmp sound
lateNot:` : ''}
        lda count                       // a note that starts now has nothing to go on with
        bne ${u.goesOn ? 'goOn' : 'pulse'}
        lda newKind,x
        cmp #SOUND
        bne ${u.goesOn ? 'goOn' : 'pulse'}
        jmp sound`;
    if (!u.goesOn) add(starts);
    add(`
pulse:                                  // the pulse width goes on
        lda pulseLeft,x
        beq pulseDone
        dec pulseLeft,x
        beq pulseEnd
        clc
        lda pulseFrac,x
        adc pulseAddF,x
        sta pulseFrac,x
        lda pulseLo,x
        adc pulseAddL,x
        sta pulseLo,x${width(2)}
        lda pulseHi,x
        adc pulseAddH,x${pulseRegs}${width(3)}
pulseDone:`);
    if (u.goesOn) add(starts, 'goOn:');
    add(`
        lda stepLeft,x                  // the instrument's steps
        beq stepDone
        dec stepLeft,x
        bne stepDone
        ldy stepNext,x
        jsr stepLoad`, ...(u.bend ? ['        lda bendLeft,x                  // (a pitch curve that moves does the rest)', '        bne bendMoves'] : []), ...(tunes ? ['        jsr retune'] : []));
    add(`stepDone:`);
    if (u.bend) add(`
        lda bendLeft,x                  // the pitch curve goes on
        beq bendDone
bendMoves:
        dec bendLeft,x
        beq bendEnd
        clc
        lda bendLo,x
        adc bendAddL,x
        sta bendLo,x
        lda bendMid,x
        adc bendAddM,x
        sta bendMid,x
        lda bendHi,x
        adc bendAddH,x
        sta bendHi,x
bendTune:
        jsr retune
bendDone:`);
    if (u.cut) add(`
        lda cut,x                       // the note is cut
        beq cutNot
        dec cut,x
        bne cutNot
        lda #$fe
        sta gate,x
cutNot:`);
    if (u.vibrato) add(`
        lda vibSpeed,x                  // the vibrato
        beq vibDone
        lda vibWait,x
        beq vibGo
        dec vibWait,x
        jmp vibDone
vibGo:  clc
        lda offLo,x
        adc vibLo,x
        sta offLo,x
        lda offHi,x
        adc vibHi,x
        sta offHi,x
        dec vibLeft,x
        bne vibDone
        lda vibSpeed,x                  // and now the other way
        sta vibLeft,x
        sec
        lda #0
        sbc vibLo,x
        sta vibLo,x
        lda #0
        sbc vibHi,x
        sta vibHi,x
vibDone:`);
    if (u.slide) {
      add(`
        lda slideHow,x                  // the slide
        beq slideDone
        clc
        lda offLo,x
        adc slideByLo,x
        sta offLo,x
        lda offHi,x
        adc slideByHi,x
        sta offHi,x
        clc
        lda slideLo,x
        adc slideByLo,x
        sta slideLo,x
        lda slideHi,x
        adc slideByHi,x
        sta slideHi,x`);
      if (u.glide) add(`
        ldy slideHow,x
        dey
        beq slideDone
        dey
        beq slideDown
        bcc slideDone                   // up to the note: there when it goes round
        bcs slideThere
slideDown:
        bcc slideThere                  // down to it: there when it is under it, or at it
        ora slideLo,x
        bne slideDone
slideThere:
        jsr slideOff`);
      add(`slideDone:`);
    }
    add(`
        ldy count
        cpy #4
        bcs put
        jmp phase

`);
    if (moves) moved();
    add(`
${moves ? '' : 'put:'}`.padEnd(41) + `// the frequency
        lda pitch,x
        bmi putAbs
        clc
        adc note,x
        and #$7f
        tay
        lda freqLo,y`);
    add(offsets ? `
        adc offLo,x
        sta putLo + 1
        lda freqHi,y
        adc offHi,x
putHi:
${sid(1)}
putLo:  lda #0
${sid(0)}` : `
        sta putLo + 1
        lda freqHi,y
putHi:
${sid(1)}
putLo:  lda #0
${sid(0)}`);
    // (the waveform last, as its gate starts the envelope)
    if (u.forced) add(`
        lda first
        bne putFirst
        lda forced,x
        bne putWave
putStep:
        lda wave,x
putWave:`);
    else add(`        lda wave,x`);
    add(`
        and gate,x
${sid(4)}
        txa
        clc
        adc #7
        cmp #21
        beq voicesDone`, ...(two ? ['        cmp #VOICES_END', '        beq bothDone'] : []), `
        tax
        jmp voice
pulseEnd:
        ldy pulseNext,x                 // the pulse curve's next segment
        jsr pulseLoad
        jmp pulseDone${u.bend ? `
bendEnd:
        ldy bendNext,x                  // the pitch curve's next segment
        jsr bendLoad
        jmp bendTune` : ''}
putAbs: and #$7f                        // a pitch of the step's own
        tay${u.bend ? `
        clc
        lda freqLo,y
        adc tuneLo,x
        sta putLo + 1
        lda freqHi,y
        adc tuneHi,x` : `
        lda freqLo,y
        sta putLo + 1
        lda freqHi,y`}
        jmp putHi`);
    if (u.forced) add(`
putFirst:
        lda #0
        sta first
        beq putStep`);
    add(`
voicesDone:`);
    if (two) {
      add(TO_SECOND, `
        ldx #X2
        jmp voice
bothDone:`, TO_FIRST);
    }
    if (t.hasSampleChannel) sampleChannel();
    const chip = (label: string, x: number) => {
      const at = two && u.filter ? ` + ${x}` : '', of = (n: string) => (sweeps ? `now${n}` : `${n === 'Lo' || n === 'Hi' ? `cut${n}` : n.toLowerCase()}${at}`);
      if (sweeps) swept(at, x ? 3 : 0);
      if (u.filter) add(`
        lda ${of('Lo')}
        lsr
        lsr
        lsr
        lsr
        lsr
        sta ${label} + $15
        lda ${of('Hi')}
        sta ${label} + $16
        lda ${of('Route')}
        sta ${label} + $17
        ${sweeps ? `lda ${of('Mode')}` : lets(at, x, label === 'SID' ? '' : '2')}`);
      if (digi && x === 0) {
        if (u.filter) add(`
        sta nmiModeA + 1                // a sample keeps the filter's bits as they are now
        sta nmiModeB + 1
        ora volume`);
        else add(`        lda volume`);
        add(`
        sta digiAfter
        ldy digiOn
        bne !+                          // while it plays $d418 is the sample's
        sta ${label} + $18
!:`);
      } else add(u.filter ? `        ora volume` : `        lda volume`, `        sta ${label} + $18`);
    };
    add(`
        // the filter and the volume`);
    chip('SID', 0);
    if (two) chip('SID2', X2);
    add(`
        ldy count
        bne !+
        ldy odd                         // the frames of the row that started
        lda frames,y
        sta count
        tya
        eor #1
        sta odd
!:      dec count
        rts
`);
  }

  /** what the pattern has moved of the voice, in `put` */
  function moved(): void {
    const at = (n: string, k: TrkMoveKind) => `${n} + ${lane(k)},y`, BEND = lane('bend') >= 0, VIB = lane('vibrato') >= 0;
    add(`
put:    lda count                       // a pattern starts: its movements from the beginning
        bne moveGoes
        ldy moveNew,x
        beq moveGoes
        lda streamLo - 1,y
        sta zp
        lda streamHi - 1,y
        sta zp + 1
        ldy voiceNo,x
        lda #0
        sta moveNew,x`, ...u.moves.map(k => `        sta ${at('laneOn', k)}`), `
        tay
        jsr moveFrames
        lda moveWait,x
        sta moveOn,x
        jmp moveTime
moveGoes:
        lda moveOn,x
        beq moveNone
        ldy voiceNo,x                   // the lanes that are on go on`);
    for (const k of u.moves) add(`
        lda ${at('laneOn', k)}
        beq !+
        clc
        lda ${at('lane0', k)}
        adc ${at('laneAdd0', k)}
        sta ${at('lane0', k)}
        lda ${at('lane1', k)}
        adc ${at('laneAdd1', k)}
        sta ${at('lane1', k)}
        lda ${at('lane2', k)}
        adc ${at('laneAdd2', k)}
        sta ${at('lane2', k)}
!:`);
    add(`
moveTime:
        lda moveWait,x
        beq moveUse
        dec moveWait,x
        bne moveUse
        jsr moveEvents
moveUse:`);
    if (pitches) add(`
        ldy voiceNo,x                   // the pitch as it is moved
        lda #0
        sta zp
        sta zp + 1`);
    if (BEND) add(`
        lda ${at('laneOn', 'bend')}
        beq !+
        lda ${at('lane1', 'bend')}
        and #$f8
        sta zp
        lda ${at('lane2', 'bend')}
        sta zp + 1
!:`);
    if (VIB) {
      add(`
        lda ${at('laneOn', 'vibrato')}              // with a vibrato that goes so far each way
        beq moveTune
        lda ${at('lane2', 'vibrato')}
        sta swingBy`);
      // (two swings beside each other would now and then put each other out)
      if (u.vibrato) add(`
        lda vibSpeed,x                  // it goes with the instrument's own where that swings
        beq swingFree
        lda vibWait,x
        bne swingFree
        lda vibLo,x
        ora vibHi,x
        beq swingFree
        lda vibHi,x                     // which way
        and #$80
        sta swing
        lda vibSpeed,x                  // and how far from the middle, in quarters
        sec
        sbc vibLeft,x
        sbc vibLeft,x
        bcs !+
        eor #$ff
        adc #1
        tay
        lda swing
        eor #$80
        sta swing
        tya
!:      ldy #4
        cmp vibSpeed,x
        beq swingOwn
        ldy #0
        asl
        cmp vibSpeed,x
        bcc !+
        sbc vibSpeed,x
        ldy #2
!:      asl
        cmp vibSpeed,x
        bcc swingOwn
        iny
swingOwn:
        tya
        ora swing
        jmp swingNow
swingFree:`);
      add(`
        ldy beat
        lda swings,y${u.vibrato ? '\nswingNow:' : ''}
        sta swing
        lda swingBy                     // a quarter of how far it goes, a half, both, or all of it
        lsr
        sta swingHalf
        lsr
        lsr swing
        bcs !+
        lda #0
!:      lsr swing
        bcc !+
        clc
        adc swingHalf
!:      lsr swing
        bcc !+
        lda swingBy
!:      ldy #0
        sty swingHalf
        asl
        rol swingHalf
        asl
        rol swingHalf
        asl
        rol swingHalf
        ldy swing
        bne swingDown
        clc
        adc zp
        sta zp
        lda swingHalf
        adc zp + 1
        sta zp + 1
        jmp moveTune
swingDown:
        sta swingBy
        sec
        lda zp
        sbc swingBy
        sta zp
        lda zp + 1
        sbc swingHalf
        sta zp + 1
moveTune:`);
    }
    if (pitches) add(`
        lda zp
        cmp byLo,x
        bne !+
        lda zp + 1
        cmp byHi,x
        beq moveNone
!:      lda zp
        sta byLo,x
        lda zp + 1
        sta byHi,x
        jsr retune`);
    add('moveNone:');
    if (widths) add(`
        ldy voiceNo,x                   // the pulse width as it is moved
        lda ${at('laneOn', 'pulse')}
        beq widthOwn
        lda ${at('lane2', 'pulse')}
        bmi widthLess
        clc                             // more: to ${hex(0xfff - THIN)} at the most, or as it is
        lda ${at('lane1', 'pulse')}
        adc pulseLo,x
        sta zp
        lda ${at('lane2', 'pulse')}
        adc pulseHi,x
        cmp #${hex((0xfff - THIN) >> 8)}
        bcc widthNow
        bne !+
        ldy zp
        cpy #${hex(((0xfff - THIN) & 0xff) + 1)}
        bcc widthNow
!:      lda pulseHi,x
        cmp #${hex((0xfff - THIN) >> 8)}
        bne !+
        lda pulseLo,x
        cmp #${hex(((0xfff - THIN) & 0xff) + 1)}
        bcs widthOwn
!:      lda #${hex((0xfff - THIN) & 0xff)}
        sta zp
        lda #${hex((0xfff - THIN) >> 8)}
        bne widthNow
widthLess:
        clc                             // less: to ${hex(THIN)} at the least
        lda ${at('lane1', 'pulse')}
        adc pulseLo,x
        sta zp
        lda ${at('lane2', 'pulse')}
        adc pulseHi,x
        bmi !+
        bne widthNow
        ldy zp
        cpy #${hex(THIN)}
        bcs widthNow
!:      lda pulseHi,x
        bne !+
        lda pulseLo,x
        cmp #${hex(THIN)}
        bcc widthOwn
!:      lda #${hex(THIN)}
        sta zp
        lda #0
        beq widthNow
widthOwn:
        lda pulseLo,x
        sta zp
        lda pulseHi,x
widthNow:
${sid(3)}
        lda zp
${sid(2)}`);
  }
  /** what a SID's filter lets through, `x` its first voice's index: as a step has it, the last voice's that has one that
   *  says it, or else as it is set */
  function lets(at: string, x: number, n: string): string {
    if (!u.stepFilters) return `lda mode${at}`;
    return `lda through + ${x + 14}              // what it lets through: as a voice's step has it, the last one's\n${[7, 0].map(v => `        bne lets${n}\n        lda through + ${x + v}`).join('\n')}\n        bne lets${n}\n        lda mode${at}                    // or else as it is set\nlets${n}:`;
  }
  /** the filter of a SID, whose first voice has the number `voice`: the song's, or held, and with what is moved of it */
  function swept(at: string, voice: number): void {
    const n = voice ? '2' : '', [F, C, R] = (['filter', 'cutoff', 'resonance'] as const).map(lane);
    /** Y the last of its voices that has a lane on, or on after it */
    const last = (k: number, found: string) => add(`
        ldy #${voice + 2}
!:      lda laneOn + ${k},y
        bne ${found}
        dey
        ${voice ? `cpy #${voice}\n        bcs !-` : 'bpl !-'}`);
    add(`
        // the filter${voice ? ' of the second SID' : ''} with what is moved of it: the last voice that has any says it`);
    if (F >= 0) last(F, `filterHeld${n}`);
    add(`
        lda cutLo${at}
        sta nowLo
        lda cutHi${at}
        sta nowHi
        lda route${at}
        sta nowRoute
        ${lets(at, voice ? X2 : 0, n)}
        sta nowMode`);
    if (F >= 0) add(...(C >= 0 || R >= 0 ? [`
        lda #0
        sta held`] : []), `
        jmp filterTurn${n}
filterHeld${n}:
        lda lane1 + ${F},y
        sta nowLo
        lda lane2 + ${F},y
        sta nowHi
        lda laneRoute + ${F},y
        sta nowRoute
        lda laneMode + ${F},y
        sta nowMode${C >= 0 || R >= 0 ? `
        lda #1
        sta held` : ''}
filterTurn${n}:`);
    if (C < 0 && R < 0) return;
    add(`
        lda #0                          // more or less of it
        sta zp
        sta zp + 1
        sta turnRes`);
    for (const [k, label, set] of [[R, 'filterRes', `        lda lane2 + ${R},y
        sta turnRes`], [C, 'filterCut', `        lda lane1 + ${C},y
        and #$f0
        sta zp
        lda lane2 + ${C},y
        sta zp + 1`]] as const) if (k >= 0) {
      last(k, `${label}${n}`);
      add(`
        ${voice ? 'bcc' : 'bmi'} ${label}Not${n}
${label}${n}:
${set}
        lda laneRoute + ${k},y
        sta turnRoute
        lda laneMode + ${k},y
        sta turnMode
${label}Not${n}:`);
    }
    add(`
        lda zp
        ora zp + 1
        ora turnRes
        beq filterNow${n}${F >= 0 ? `
        lda held
        bne filterWay${n}` : ''}
        lda nowRoute                    // the song has none here: one that is not heard until it is turned
        and #$07
        beq filterOwn${n}
        lda nowMode
        bne filterWay${n}
filterOwn${n}:
        lda turnRoute
        sta nowRoute
        ldy #$ff
        lda turnMode
        sta nowMode
        and #$10
        bne !+
        iny
        lda turnMode
        and #$20
        beq !+
        sty nowLo
        lda #$80
        sta nowHi
        bne filterWay${n}
!:      sty nowLo
        sty nowHi
filterWay${n}:
        asl zp
        rol zp + 1
        bcs filterDown${n}
        lda nowLo
        adc zp
        sta nowLo
        lda nowHi
        adc zp + 1
        sta nowHi
        ldy #$ff                        // to its end at the most
        bcs filterEnd${n}
        bcc filterRose${n}
filterDown${n}:
        clc
        lda nowLo
        adc zp
        sta nowLo
        lda nowHi
        adc zp + 1
        sta nowHi
        ldy #0
        bcs filterRose${n}
filterEnd${n}:
        sty nowLo
        sty nowHi
filterRose${n}:
        lda nowRoute
        lsr
        lsr
        lsr
        lsr
        clc
        adc turnRes
        bpl !+
        lda #0
!:      cmp #16
        bcc !+
        lda #15
!:      asl
        asl
        asl
        asl
        sta zp
        lda nowRoute
        and #$07
        ora zp
        sta nowRoute
filterNow${n}:`);
  }

  function phases(): void {
    /** not 0 when a pitch curve or a movement counts */
    const bent = [...(u.bend ? ['bendOf,x'] : []), ...(pitches ? ['byLo,x', 'byHi,x'] : [])].map((n, i) => `        ${i ? 'ora' : 'lda'} ${n}`).join('\n');
    add(`
// ---- the frames before a row, and its start --------------------------------------------------------------------
phase:  dey
        bmi begin
        beq prepare
        dey
        beq read
phaseEnd:                               // three before it, when there are so many
        jsr atEnd
        jmp put

begin:                                  // the row starts (a note from its beginning: sound)
        lda newKind,x
        bne beginRow`);
    if (u.updown) add(`
        lda slideHow,x                  // a slide lasts its row
        cmp #1
        bne !+
        lda #0
        sta slideHow,x
!:`);
    add(`
        jmp put
beginRow:
        lda newIns,x
        beq beginGate
        sta ins,x`);
    add(`
beginGate:
        lda newKind,x
        cmp #OFF
        bne beginGlide
        lda #$fe
        sta gate,x
beginGlide:`);
    if (u.glide) add(`
        cmp #GLIDE
        bne beginSlide${bends ? `
        lda pitch,x                     // (the curve counts as it is at the note itself, whatever step sounds)
        pha
        beq !+
${bent}
        beq !+
        lda #0
        sta pitch,x
        jsr retune
!:      clc                             // where the pitch is without its curve, and what the curve adds
        ldy note,x
        lda freqLo,y
        adc slideLo,x
        sta zp
        lda freqHi,y
        adc slideHi,x
        pha
        lda zp
        pha
        lda tuneHi,x
        pha
        lda tuneLo,x
        pha
        jsr slideOff
        lda newNote,x
        sta note,x
        jsr retune
        sec                             // how much less that is at the new note
        pla
        sbc tuneLo,x
        sta zp
        pla
        sbc tuneHi,x
        sta zp + 1
        ldy note,x                      // and how far the pitch is from the new note
        sec
        pla
        sbc freqLo,y
        sta slideLo,x
        pla
        sbc freqHi,y
        sta slideHi,x
        lda newArg,x
        bne !+
        sta slideLo,x
        sta slideHi,x
        beq glideStep
!:      lda #3
        bcc !+
        lda #2
!:      sta slideHow,x${u.bend ? `
        lda bendLeft,x
        bne glideMoves` : ''}
        clc                             // a curve that stands still: as if the notes were written so much higher or lower
        lda slideLo,x
        adc zp
        sta slideLo,x
        lda slideHi,x
        adc zp + 1
        sta slideHi,x${u.tune ? `
${bent}${' '.repeat(41 - bent.length + bent.lastIndexOf('\n'))}// (no curve: the fine tuning is a part of the way only)
        bne !+
        clc
        lda freqLo,y
        adc slideLo,x
        lda freqHi,y
        jmp glideWay` : ''}
!:      clc
        lda freqLo,y
        adc tuneLo,x
        sta zp
        lda freqHi,y
        adc tuneHi,x
        sta zp + 1
        clc
        lda zp
        adc slideLo,x
        lda zp + 1
glideWay:
        adc slideHi,x
        lda #2
        adc #0
        sta slideHow,x
        bne glideStep${u.bend ? `
glideMoves:
        clc                             // one that moves: from where it has the pitch, if that is the shorter way
        lda slideLo,x
        adc zp
        tay
        lda slideHi,x
        adc zp + 1
        sta zp
        lda slideHow,x
        adc #0
        cmp #3
        beq glideNear
        tya                             // (nothing is left of the way: it is there)
        ora zp
        bne glideStep
        lda #2
        sta slideHow,x
glideNear:
        tya
        sta slideLo,x
        lda zp
        sta slideHi,x` : ''}
glideStep:
        pla                             // the step's pitch again
        beq !+
        sta pitch,x
        jsr retune
!:` : `${tunes ? `
        clc                             // the fine tuning of the note before is a part of the slide
        lda slideLo,x
        adc tuneLo,x
        sta slideLo,x
        lda slideHi,x
        adc tuneHi,x
        sta slideHi,x
        lda #0
        sta tuneLo,x
        sta tuneHi,x` : ''}
        clc                             // where the pitch is
        ldy note,x
        lda freqLo,y
        adc slideLo,x
        sta zp
        lda freqHi,y
        adc slideHi,x
        sta zp + 1
        jsr slideOff
        lda newNote,x                   // and how far that is from the new note
        sta note,x${tunes ? `
        lda zp + 1
        pha
        lda zp
        pha
        jsr retune
        sec
        pla
        sbc tuneLo,x
        sta zp
        pla
        sbc tuneHi,x
        sta zp + 1` : ''}
        lda newArg,x
        beq beginSlide
        ldy note,x
        sec
        lda zp
        sbc freqLo,y
        sta slideLo,x
        lda zp + 1
        sbc freqHi,y
        sta slideHi,x
        lda #3
        bcc !+
        lda #2
!:      sta slideHow,x`}
        clc
        lda offLo,x
        adc slideLo,x
        sta offLo,x
        lda offHi,x
        adc slideHi,x
        sta offHi,x
beginSlide:`);
    if (u.updown) add(`
        lda slideHow,x                  // a slide lasts its row
        cmp #1
        bne command
        lda #0
        sta slideHow,x`);
    add(`
command:`);
    if (u.commands) add(`
        ldy newCmd,x
        beq commandNone
        lda commandHi - 1,y
        pha
        lda commandLo - 1,y
        pha
        lda newArg,x
        rts                             // to the command, with its argument in A
commandNone:`);
    add(`
        jmp put

read:                                   // two frames before the row
        lda run,x
        beq readRow
        dec run,x
        lda #NOTHING
        beq readKind
readRow:
        jsr nextRow
        bcc readNote
        lda #ROW
        bcs readKind
readNote:
        cmp #${hex(PACK.off)}
        bcc !+
        lda #OFF
        bne readKind
!:      adc moved,x
        and #$7f
        sta newNote,x`);
    if (u.glide) add(`
        lda newCmd,x                    // a glide needs a note that sounds
        cmp #${CMD.glide}
        bne readSound
        lda gate,x
        lsr
        bcc readSound
        lda #GLIDE
        bne readKind
readSound:`);
    add(`
        ldy newIns,x
        bne !+
        lda ins,x
        sta newIns,x
        tay
!:${u.late ? `      lda newCmd,x
        cmp #${CMD.late}
        bne readNow
        lda newArg,x
        beq readNow
        cmp #${LATE_MAX}
        bcc !+
        lda #${LATE_MAX}
!:      clc                             // a late one: two frames until its row, and so many more
        adc #2
        sta lag,x
        lda #LATE
        bne readKind
readNow:
  ` : ''}      lda insFlags - 1,y`, ...(u.legato ? ['        bmi readStart                   // the envelope goes on'] : []), `
        asl
        bpl !+
        lda #$0f                        // the envelope emptied
${sid(5)}
        lda #0
${sid(6)}
!:      lda #$fe                        // the gate let go
        sta gate,x
readStart:
        lda #SOUND
readKind:
        sta newKind,x
        jmp put

prepare:                                // the frame before the row`);
    if (u.vibrato) {
      add(`
        lda newKind,x
        beq prepareNone
        ldy note,x                      // the note the vibrato is of
        cmp #GLIDE
        bcc !+
        ldy newNote,x
!:`);
      if (u.vibratoCmd) add(`
        lda newCmd,x
        cmp #${CMD.vibrato}
        bne !+
        lda newArg,x
        and #$0f
        bpl vibratoStep
!:      lda newKind,x`);
      add(`
        cmp #SOUND
        ${u.late ? 'bcc' : 'bne'} prepareNone
        sty zp
        ldy newIns,x
        lda insVibSpeed - 1,y
        beq prepareNone
        lda insVibDepth - 1,y
        ldy zp
`);
      if (tunes) add(`
vibratoStep:
        jsr semitone
        sta newVibLo,x
        lda zp
        sta newVibHi,x
        jmp put
prepareNone:`);
      else add(`
vibratoStep:                            // the semitone at the note * the depth / 32
        sta zp + 1
        sec
        lda freqLo + 1,y
        sbc freqLo,y
        sta vibratoLo + 1
        lda freqHi + 1,y
        sbc freqHi,y
        sta vibratoHi + 1
        stx vibratoX + 1
        lda #0
        sta zp
        ldx #4
vibratoBit:
        lsr zp + 1
        bcc vibratoNot
        clc
vibratoLo:
        adc #0
        tay
        lda zp
vibratoHi:
        adc #0
        sta zp
        tya
vibratoNot:
        ror zp
        ror
        dex
        bne vibratoBit
vibratoX:
        ldx #0
        lsr zp
        ror
        sta newVibLo,x
        lda zp
        and #$07
        sta newVibHi,x
        jmp put
prepareNone:`);
    }
    add(`
        jmp ${u.quick ? 'phaseEnd' : 'put'}
`);
  }

  function sound(): void {
    add(`
// ---- a note from its beginning ---------------------------------------------------------------------------------
sound:`);
    if (u.cut && u.legato) add(`
        lda cut,x                       // (the note before it is cut in this very frame)
        cmp #1
        bne !+
        lda #$fe
        sta gate,x
!:`);
    add(`
        lda newNote,x
        sta note,x
        ldy newIns,x
        tya
        sta ins,x`);
    if (u.vibrato) add(`
        lda insVibSpeed - 1,y
        sta vibSpeed,x
        beq soundSteps
        lsr
        bne !+
        lda #1
!:      sta vibLeft,x
        lda insVibDelay - 1,y
        sta vibWait,x
        lda newVibLo,x
        sta vibLo,x
        lda newVibHi,x
        sta vibHi,x
soundSteps:`);
    if (stepParts > 1) add(`
        lda insStepPart - 1,y
        sta stepPart,x`);
    if (u.plainStart) {
      add(`
        lda insFlags - 1,y
        lsr
        bcc soundPlain`);
      if (u.legato) add(`
        and #${hex(INS.legato >> 1)}                        // the test bit only when the envelope starts too
        beq soundTest
        lda gate,x
        lsr
        bcs soundPlain
soundTest:`);
    }
    if (stepParts > 1) add(`
        lda insStep - 1,y               // a frame with the test bit at the first step's pitch, and then that step
        tay
        jsr stepLoad
        tya
        sta stepNext,x
        lda #1
        sta stepLeft,x`);
    else add(`
        lda #1                          // a frame with the test bit, and then the first step
        sta stepLeft,x
        lda insStep - 1,y
        sta stepNext,x
        tay
        lda stepPitch,y
        sta pitch,x${u.stepFilters ? `
        lda stepThrough,y
        sta through,x` : ''}`);
    add(`
        lda #$09
        sta wave,x`);
    if (u.forced) add(`        sta first`);
    if (u.plainStart) {
      add(`
        bne soundGate
soundPlain:
        lda insStep - 1,y`);
      add(`
        tay
        jsr stepLoad
soundGate:`);
    }
    add(`
        lda #$ff
        sta gate,x`);
    const zeros = [...(offsets ? ['offLo', 'offHi'] : []), ...(tunes ? ['tuneLo', 'tuneHi'] : []), ...(u.slide ? ['slideLo', 'slideHi', 'slideHow'] : []), ...(u.forced ? ['forced'] : []), ...(u.cut ? ['cut'] : [])];
    if (zeros.length) add(`        lda #0`, ...zeros.map(z => `        sta ${z},x`));
    if (tunes) add(`
        ldy ins,x${u.tune ? `
        lda insTune - 1,y
        sta tuneBy,x` : ''}${bendParts > 1 ? `
        lda insBendPart - 1,y
        sta bendPart,x` : ''}${u.bend ? `
        lda insBend - 1,y               // its pitch curve from the beginning
        sta bendOf,x
        sta bendLeft,x
        beq !+
        tay
        dey
        jsr bendLoad
!:` : ''}
        jsr retune`);
    add(`
        ldy ins,x
        lda wave,x                      // the gate before the envelope: a slower release first would let the SID's
${sid(4)}
        lda insAd - 1,y                 // counter past the attack's, and the note begin up to 33 ms late
${sid(5)}
        lda insSr - 1,y
${sid(6)}`);
    if (u.goesOn) add(`
        lda insFlags - 1,y              // the pulse width that goes on from note to note
        and #${hex(INS.goesOn)}
        beq !+
        tya
        cmp pulseOf,x
        beq soundPulse
!:      tya
        sta pulseOf,x`);
    if (pulseParts > 1) add(`
        lda insPulsePart - 1,y
        sta pulsePart,x`);
    add(`
        lda insPulse - 1,y
        tay
        jsr pulseLoad
soundPulse:`);
    if (u.filter) {
      add(`
        lda bit,x                       // past the filter, through it, or with a curve of its own
        sta zp
        ldy newIns,x${toFilter}
        lda insFilter - 1,y
        beq soundPast
        cmp #${hex(FILTER_JOIN)}
        beq soundJoin
        pha
        lda insMode - 1,y
        sta mode${F}
        lda route${F}
        and #$07
        ora insResonance - 1,y
        sta route${F}${cutParts > 1 ? `
        lda insCutPart - 1,y
        sta cutPart${F}` : ''}
        pla
        tay
        dey
        jsr cutLoad${u.stepFilters ? `
        ${two ? 'ldy zp + 1\n        lda through,y' : 'lda through,x'}                   // the filter follows this note now: a step the other voices
        pha                             // hold says nothing of it any more
${[0, 7, 14].map((d, k) => `${k ? '!:' : '  '}      lda stepLeft${d ? ` + ${d}` : ''}${F}\n        bne !+\n        sta through${d ? ` + ${d}` : ''}${F}`).join('\n')}
!:      pla
        sta through,${two ? 'y' : 'x'}` : ''}
soundJoin:
        lda route${F}
        ora zp
        bne soundRoute
soundPast:
        lda zp
        eor #$ff
        and route${F}
soundRoute:
        sta route${F}${fromFilter}`);
    }
    add(`
        jmp command
`);
  }

  function commands(): void {
    if (!u.commands) return;
    const names = Array.from({ length: 15 }, (_, k) => (has(k + 1) ? `cmd${h2(k + 1).slice(1)}` : 'command'));
    // (a number below the last one used that no row has goes nowhere, as nothing ever sends it there)
    let n = 15;
    while (!has(n)) n--;
    add(`
// ---- the commands ----------------------------------------------------------------------------------------------
commandLo:
        .byte ${names.slice(0, n).map(x => `<[${x} - 1]`).join(', ')}
commandHi:
        .byte ${names.slice(0, n).map(x => `>[${x} - 1]`).join(', ')}
`);
    if (has(CMD.up)) add(`
cmd1:   jsr slideSpeed                  // up
        jmp slideRow`);
    if (has(CMD.down)) add(`
cmd2:   jsr slideSpeed                  // down
        jsr slideTurn`);
    if (u.updown) add(`
slideRow:
        lda #1
        sta slideHow,x
        jmp put`);
    if (u.glide) add(`
cmd3:   cmp #0                          // the speed of a glide
        beq cmd3Done
        lda slideHow,x
        cmp #2
        bcc cmd3Done
        jsr slideSpeed
        lda slideHow,x
        cmp #2
        bne cmd3Done
        jsr slideTurn
cmd3Done:
        jmp put`);
    if (has(CMD.vibrato)) add(`
cmd4:   lsr                             // vibrato
        lsr
        lsr
        lsr
        sta vibSpeed,x
        lsr
        bne !+
        lda #1
!:      sta vibLeft,x
        lda #0
        sta vibWait,x
        lda newVibLo,x
        sta vibLo,x
        lda newVibHi,x
        sta vibHi,x
${tunes && u.slide ? '        clc\n' : ''}        lda ${u.slide ? 'slideLo,x' : tunes ? 'tuneLo,x' : '#0'}${tunes && u.slide ? '\n        adc tuneLo,x' : ''}
        sta offLo,x
        lda ${u.slide ? 'slideHi,x' : tunes ? 'tuneHi,x' : '#0'}${tunes && u.slide ? '\n        adc tuneHi,x' : ''}
        sta offHi,x
        jmp put`);
    if (has(CMD.ad)) add(`
cmd5:                                   // attack and decay
${sid(5)}
        jmp put`);
    if (has(CMD.sr)) add(`
cmd6:                                   // sustain and release
${sid(6)}
        jmp put`);
    if (has(CMD.wave)) add(`
cmd7:   sta forced,x                    // the waveform
        jmp put`);
    if (has(CMD.pulse)) add(`
cmd8:   pha                             // the pulse width, held
        asl
        asl
        asl
        asl
        sta pulseLo,x${width(2)}
        pla
        lsr
        lsr
        lsr
        lsr
        sta pulseHi,x${width(3)}
        lda #0
        sta pulseLeft,x`, ...(u.goesOn ? ['        sta pulseOf,x'] : []), `        jmp put`);
    if (has(CMD.cutoff)) add(two ? `
cmd9:                                   // the cutoff, held${toFilter}
        sta cutHi,x
        lda #0
        sta cutLo,x
        sta cutLeft,x${fromFilter}
        jmp put` : `
cmd9:   sta cutHi                       // the cutoff, held
        lda #0
        sta cutLo
        sta cutLeft
        jmp put`);
    if (has(CMD.filter)) add(`
cmda:   lda bit,x                       // the resonance, and whether the voice goes through the filter
        sta zp
        lda newArg,x
        tay${toFilter}
        and #$f0
        sta cmdaRes + 1
        tya
        and #$07
        beq cmdaPast
        asl
        asl
        asl
        asl
        sta mode${F}
        lda route${F}
        ora zp
        bne cmdaRoute
cmdaPast:
        sta mode${F}
        lda zp
        eor #$ff
        and route${F}
cmdaRoute:
        and #$07
cmdaRes:
        ora #0
        sta route${F}${fromFilter}
        jmp put`);
    if (has(CMD.late)) add(`
cmdc:   ldy count                       // a late note: it is counted down already. When it has started, the frame's own work
        beq !+
        cpy #4
        bcs !+
        jmp phase
!:      jmp put`);
    if (has(CMD.volume)) add(`
cmdd:   and #$0f                        // the volume
        sta volume
        jmp put`);
    if (has(CMD.cut)) add(`
cmde:   cmp #0                          // the note cut after so many frames
        beq !+
        sta cut,x
        jmp put
!:      lda #$fe
        sta gate,x
        jmp put`);
    if (has(CMD.speed)) add(`
cmdf:   sta frames                      // frames a row
        sta framesOdd
        jmp put`);
    add('');
  }

  function subroutines(): void {
    add(`
// ---- what they share -------------------------------------------------------------------------------------------
atEnd:                                  // channel X: is its pattern at its end?
        lda run,x
        bne atEndNot
        lda patLo,x
        sta zp
        lda patHi,x
        sta zp + 1
        ldy #0
        lda (zp),y
        cmp #${hex(PACK.end)}
        beq nextPattern
atEndNot:
        rts

nextPattern:                            // channel X: its pattern again, or the next one of its order list
        lda repeats,x
        beq !+
        dec repeats,x
        ldy pat,x
        jmp patternStart
!:      lda ordLo,x
        sta zp
        lda ordHi,x
        sta zp + 1
        ldy #0
        lda (zp),y
        cmp #${hex(ORDER_LOOP)}
        bne !+
        iny                             // the list's end: where it goes on from
        lda (zp),y
        sta ordLo,x
        iny
        lda (zp),y
        sta ordHi,x
        bne !-
!:      sta pat,x
        iny
        lda (zp),y
        sta moved,x
        bpl !+
        iny
        lda (zp),y
        sta repeats,x
!:      tya
        sec
        adc ordLo,x
        sta ordLo,x
        bcc !+
        inc ordHi,x
!:      ldy pat,x
patternStart:
        lda patternLo,y
        sta patLo,x
        lda patternHi,y
        sta patHi,x
        rts

nextRow:                                // channel X: the row's command, instrument, and in A its note (carry set: none)
        lda patLo,x
        sta zp
        lda patHi,x
        sta zp + 1
        ldy #0
        tya
        sta newIns,x
        sta newCmd,x
rowByte:
        lda (zp),y
        iny
        cmp #${hex(PACK.ins)}
        bcc rowNote
        cmp #${hex(PACK.cmd)}
        bcs rowCommand
        and #$3f${u.manyIns ? `
        bne !+
        lda (zp),y                      // a number over 63 has a byte of its own
        iny
!:` : ''}
        sta newIns,x
        bne rowByte
rowCommand:
        and #$0f${moves ? `
        beq rowMoves` : ''}
        sta newCmd,x
        lda (zp),y
        iny
        sta newArg,x
        bcs rowByte${moves ? `
rowMoves:
        lda (zp),y                      // a pattern's beginning: which movements it has
        iny
        sta moveNew,x
        bcs rowByte` : ''}
rowNote:
        sta rowIs + 1
        tya
        adc patLo,x
        sta patLo,x
        bcc rowIs
        inc patHi,x
rowIs:  lda #0
        cmp #${hex(PACK.run)}
        bcc !+
        sbc #${hex(PACK.run)}
        cmp #${hex(PACK.end - PACK.run)}
        beq rowEnd
        sta run,x
        sec
!:      rts
rowEnd: jsr nextPattern                 // the pattern's end: its first row again, or the next one's
        jmp nextRow

stepLoad:                               // voice X: step Y of the instruments
`.trimEnd(), ...byPart('stepLoad', 'stepPart,x', stepParts));
    for (let k = 0; k < stepParts; k++) {
      const n = (label: string) => part(label, k);
      add(...(k ? [`${n('stepLoad')}:`] : []), `
        lda ${n('stepWave')},y
        sta wave,x
        lda ${n('stepPitch')},y
        sta pitch,x
        lda ${n('stepFrames')},y
        sta stepLeft,x
        lda ${n('stepThen')},y
        sta stepNext,x${u.stepFilters ? `
        lda ${n('stepThrough')},y
        sta through,x` : ''}
        rts`);
    }
    add('', 'pulseLoad:                              // voice X: segment Y of the pulse curves', ...byPart('pulseLoad', 'pulsePart,x', pulseParts));
    for (let k = 0; k < pulseParts; k++) {
      const n = (label: string) => part(label, k);
      add(...(k ? [`${n('pulseLoad')}:`] : []), `
        lda ${n('pulseSegFrames')},y
        sta pulseLeft,x
        lda ${n('pulseSegThen')},y
        sta pulseNext,x
        lda ${n('pulseSegAddL')},y
        sta pulseAddL,x
        lda ${n('pulseSegAddH')},y
        sta pulseAddH,x
        lda ${n('pulseSegHi')},y
        and #$f0
        sta pulseAddF,x
        lda #0
        sta pulseFrac,x
        lda ${n('pulseSegLo')},y
        sta pulseLo,x${width(2)}
        lda ${n('pulseSegHi')},y${pulseRegs}${width(3)}
        rts`);
    }
    add('');
    if (u.filter) {
      if (two) add(`
cutoff:                                 // SID X: its cutoff goes on
        lda cutLeft,x
        beq cutDone
        dec cutLeft,x
        bne cutMove
        ldy cutNext,x`);
      add('cutLoad:                                // segment Y of the cutoff curves', ...byPart('cutLoad', `cutPart${F}`, cutParts));
      // (the last one's end is after it)
      for (let k = 0; k < cutParts; k++) {
        const n = (label: string) => part(label, k);
        add(...(k ? [`${n('cutLoad')}:`] : []), `
        lda ${n('cutSegFrames')},y
        sta cutLeft${F}
        lda ${n('cutSegThen')},y
        sta cutNext${F}
        lda ${n('cutSegLo')},y
        sta cutLo${F}
        lda ${n('cutSegHi')},y
        sta cutHi${F}
        lda ${n('cutSegAddL')},y
        sta cutAddL${F}
        lda ${n('cutSegAddH')},y
        sta cutAddH${F}`, ...(k < cutParts - 1 ? ['        rts'] : []));
      }
      if (two) add(`
cutDone:
        rts
cutMove:
        clc
        lda cutLo,x
        adc cutAddL,x
        sta cutLo,x
        lda cutHi,x
        adc cutAddH,x
        sta cutHi,x`);
      add(`
        rts
`);
    }
    if (moves) add(`
moveEvents:                             // voice X: what its movements say of this frame
        lda moveLo,x
        sta zp
        lda moveHi,x
        sta zp + 1
        stx moveX + 1
        ldy #0
moveEvent:
        lda (zp),y                      // which lane, and what of it
        iny
        sta moveWhat + 1
        and #${hex(LANE.which)}
        tax
        lda laneAt,x
moveX:  ldx #0
        clc
        adc voiceNo,x
        tax
moveWhat:
        lda #0
        and #${hex(LANE.off)}
        eor #${hex(LANE.off)}
        sta laneOn,x                    // (it is over)
        beq moveMore
        lda moveWhat + 1
        and #${hex(LANE.value)}
        beq !+
        lda (zp),y                      // a value of its own
        iny
        sta lane0,x
        lda (zp),y
        iny
        sta lane1,x
        lda (zp),y
        iny
        sta lane2,x
!:      bit moveWhat + 1
        bvs moveAdd
        lda #0                          // it stands still
        sta laneAdd0,x
        sta laneAdd1,x
        sta laneAdd2,x
        beq moveSet
moveAdd:
        lda (zp),y                      // or goes on by so much
        iny
        sta laneAdd0,x
        lda (zp),y
        iny
        sta laneAdd1,x
        lda (zp),y
        iny
        sta laneAdd2,x
moveSet:${sweeps ? `
        bit moveWhat + 1
        bpl moveMore
        lda (zp),y                      // the filter's resonance and voices, and what it lets through
        iny
        sta laneRoute,x
        lda (zp),y
        iny
        sta laneMode,x` : ''}
moveMore:
        lda moveWhat + 1
        and #${hex(LANE.more)}
        bne moveEvent
        ldx moveX + 1
moveFrames:                             // the frames until the next, at zp + Y
        lda (zp),y
        sta moveWait,x
        tya
        sec
        adc zp
        sta moveLo,x
        lda zp + 1
        adc #0
        sta moveHi,x
        rts
laneAt: .byte ${Array.from({ length: u.moves.length + 1 }, (_, k) => k * V).join(', ')}${lane('vibrato') >= 0 ? `
swings: .byte ${TRK_SWING[song.clock].map(n => (n < 0 ? hex(0x80 - n) : String(n))).join(', ')}        // in quarters, $80: down` : ''}
`);
    if (u.bend) {
      add('bendLoad:                               // voice X: segment Y of the pitch curves', ...byPart('bendLoad', 'bendPart,x', bendParts));
      for (let k = 0; k < bendParts; k++) {
        const n = (label: string) => part(label, k);
        add(...(k ? [`${n('bendLoad')}:`] : []), `
        lda ${n('bendSegFrames')},y
        sta bendLeft,x
        lda ${n('bendSegThen')},y
        sta bendNext,x
        lda ${n('bendSegHi')},y
        sta bendHi,x
        lda ${n('bendSegAddL')},y
        sta bendAddM,x
        lda ${n('bendSegAddH')},y
        sta bendAddH,x
        lda ${n('bendSegLo')},y
        and #$f8
        sta bendMid,x
        lda ${n('bendSegLo')},y
        asl
        asl
        asl
        asl
        asl
        sta bendAddL,x
        lda #0
        sta bendLo,x
        rts`);
      }
      add('');
    }
    if (tunes) add(`
semitone:                               // the semitone at note Y * A / 32: its low byte in A, the high one in zp
        sta zp + 1
        sec
        lda freqLo + 1,y
        sbc freqLo,y
        sta semitoneLo + 1
        lda freqHi + 1,y
        sbc freqHi,y
        sta semitoneHi + 1
        stx semitoneX + 1
        lda #0
        sta zp
        ldx #${bends ? 5 : 4}
semitoneBit:
        lsr zp + 1
        bcc semitoneNot
        clc
semitoneLo:
        adc #0
        tay
        lda zp
semitoneHi:
        adc #0
        sta zp
        tya
semitoneNot:
        ror zp
        ror
        dex
        bne semitoneBit
semitoneX:
        ldx #0${bends ? '' : `
        lsr zp
        ror
        pha
        lda zp
        and #$07
        sta zp
        pla`}
        rts
`);
    if (pitches) add(`
retune:                                 // voice X: its pitch as it is moved${u.bend ? ', its pitch curve' : ''}${u.tune ? ' and its fine tuning' : ''}, at the pitch that sounds now
        lda byLo,x
        ora byHi,x${u.bend ? `
        ora bendOf,x` : ''}
        bne retuneBend
        lda tuneLo,x                    // (nothing is added now, and nothing was)
        ora tuneHi,x${u.tune ? `
        ora tuneBy,x
        beq retuneDone` : `
        bne retuneBend
        rts`}`);
    else if (u.bend) add(`
retune:                                 // voice X: its pitch curve${u.tune ? ' and its fine tuning' : ''}, at the pitch that sounds now
        lda bendOf,x
        bne retuneBend${u.tune ? '' : `
        rts`}`);
    if (u.tune) add(...(bends ? [] : ['retune:                                 // voice X: its fine tuning, at the pitch that sounds now']), `${pitches ? '' : `
        lda tuneBy,x
        beq retuneDone`}
        sec
        lda offLo,x
        sbc tuneLo,x
        sta offLo,x
        lda offHi,x
        sbc tuneHi,x
        sta offHi,x
        lda pitch,x
        bmi retuneNone                  // (a pitch of the step's own has none)
        clc
        adc note,x
        and #$7f
        tay
        lda tuneBy,x
        bpl !+
        eor #$ff
        clc
        adc #1
!:      jsr semitone
        ldy tuneBy,x
        bpl retuneLo
        eor #$ff                        // under the note
        clc
        adc #1
        sta tuneLo,x
        lda zp
        eor #$ff
        adc #0
        jmp retuneHi
retuneNone:
        lda #0
        sta zp
retuneLo:
        sta tuneLo,x
        lda zp
retuneHi:
        sta tuneHi,x
        clc
        lda offLo,x
        adc tuneLo,x
        sta offLo,x
        lda offHi,x
        adc tuneHi,x
        sta offHi,x
retuneDone:
        rts
`);
    if (bends) add(...(u.tune ? [] : ['']), `
retuneBend:
        sec                             // what it added taken away
        lda offLo,x
        sbc tuneLo,x
        sta offLo,x
        lda offHi,x
        sbc tuneHi,x
        sta offHi,x${pitches ? `${u.bend ? `
        ldy #0                          // the curve: whole semitones, and eight a thirty-second of one
        lda bendOf,x
        beq !+
        ldy bendHi,x
        lda bendMid,x
        and #$f8
!:      sta zp + 1
        sty zp
        lda pitch,x                     // with what is moved${u.tune ? ' and the fine tuning' : ''} (a pitch of the step's own has none)
        bmi retunePitch
        clc
        lda byLo,x
        adc zp + 1
        sta zp + 1
        lda byHi,x
        adc zp
        sta zp` : `
        lda #0                          // whole semitones, and eight a thirty-second of one
        sta zp
        sta zp + 1
        lda pitch,x                     // (a pitch of the step's own has none)
        bmi retunePitch
        lda byLo,x
        sta zp + 1
        lda byHi,x
        sta zp`}${u.tune ? `
        ldy #0
        lda tuneBy,x
        bpl !+
        dey
!:      asl
        asl
        asl
        clc
        adc zp + 1
        sta zp + 1
        tya
        adc zp
        sta zp` : ''}
retunePitch:
        lda zp + 1
        lsr
        lsr
        lsr
        sta zp + 1` : `
        ldy bendHi,x                    // the curve: whole semitones, and thirty-seconds of one
        lda bendMid,x
        lsr
        lsr
        lsr
        sta zp + 1${u.tune ? `
        lda pitch,x                     // with the fine tuning (a pitch of the step's own has none)
        bmi retunePitch
        clc
        lda tuneBy,x
        adc zp + 1
        bmi retuneUnder
        cmp #32
        bcc retunePart
        iny
        bcs retunePart
retuneUnder:
        dey
retunePart:
        and #$1f
        sta zp + 1
retunePitch:` : ''}
        sty zp`}
        lda pitch,x                     // the note of the table that sounds without it
        bmi !+
        clc
        adc note,x
!:      and #$7f
        sta retuneFrom + 1
        cmp #112                        // (from there on they are the sixteen under C-0)
        bcc !+
        ora #$80
!:      clc                             // and the one it goes to: the table's first or last at the most
        adc zp
        cmp #111
        bcc retuneTo
        cmp #240
        bcs retuneTo
        ldy #0
        sty zp + 1${pitches ? `
        lda #111
        ldy zp
        bpl retuneTo` : `
        cmp #176
        lda #111
        bcc retuneTo`}
        lda #112
retuneTo:
        and #$7f
        sta retuneAt + 1
        tay
        lda zp + 1
        jsr semitone                    // so many thirty-seconds of the way to the next note
retuneAt:
        ldy #0
        clc
        adc freqLo,y
        sta tuneLo,x
        lda zp
        adc freqHi,y
        sta tuneHi,x
retuneFrom:
        ldy #0
        sec                             // less what is in the frequency already
        lda tuneLo,x
        sbc freqLo,y
        sta tuneLo,x
        lda tuneHi,x
        sbc freqHi,y${u.tune ? `
        jmp retuneHi` : `
        sta tuneHi,x
        clc
        lda offLo,x
        adc tuneLo,x
        sta offLo,x
        lda offHi,x
        adc tuneHi,x
        sta offHi,x
        rts`}
`);
    if (u.late) {
      add(`
lateMost:                               // voice X: a late note waits no longer than the frames of the row that comes
        ldy odd
        lda frames,y
        sta zp`);
      // (which a command of that row may set: the last channel's that has one)
      for (const v of [...(has(CMD.speed) ? voices : []), ...(t.hasSampleChannel && u.sampleCommands & (1 << CMD.speed) ? [DX] : [])]) add(`
        lda newKind + ${v}
        beq !+
        lda newCmd + ${v}
        cmp #${CMD.speed}
        bne !+
        lda newArg + ${v}
        sta zp
!:`);
      add(`
        lda zp
        cmp lag,x
        bcs !+
        sta lag,x
!:      rts
`);
    }
    if (u.slide) add(`
slideSpeed:                             // four times the argument, added each frame
        lda #0
        sta slideByHi,x
        lda newArg,x
        asl
        rol slideByHi,x
        asl
        rol slideByHi,x
        sta slideByLo,x
        rts
`);
    if (has(CMD.down) || u.glide) add(`
slideTurn:                              // taken away instead
        sec
        lda #0
        sbc slideByLo,x
        sta slideByLo,x
        lda #0
        sbc slideByHi,x
        sta slideByHi,x
        rts
`);
    if (u.glide) add(`
slideOff:                               // the slide taken out: the pitch is the note's
        sec
        lda offLo,x
        sbc slideLo,x
        sta offLo,x
        lda offHi,x
        sbc slideHi,x
        sta offHi,x
        lda #0
        sta slideLo,x
        sta slideHi,x
        sta slideHow,x
        rts
`);
  }

  function sampleChannel(): void {
    const c = (n: number) => (u.sampleCommands & (1 << n)) !== 0;
    add(`
        // the samples' channel`);
    if (digi && c(CMD.cut)) add(`
        lda digiCut
        beq !+
        dec digiCut
        bne !+
        jsr digiStop
!:`);
    add(`
        ldx #DIGI
        lda count
        beq digiBegin
        cmp #2                          // (two frames before the row it is read)
        beq digiRead
        bcs digiDone
        jsr atEnd
        jmp digiDone
digiRead:
        lda run,x
        beq !+
        dec run,x
        lda #NOTHING
        beq digiKind
!:      jsr nextRow
        sta newNote,x
        lda #SOUND
        bcc digiKind
        lda #ROW
digiKind:
        sta newKind,x
        jmp digiDone
digiBegin:
        lda newKind,x
        beq digiDone`);
    if (digi) add(`
        cmp #SOUND
        bne digiCommand
        lda newNote,x
        cmp #${hex(PACK.off)}
        bcc !+
        jsr digiStop
        jmp digiCommand
!:      jsr digiStart
digiCommand:`);
    if (u.sampleCommands) {
      add(`
        lda newArg,x
        ldy newCmd,x`);
      if (c(CMD.volume)) add(`
        cpy #$0d
        bne !+
        and #$0f
        sta volume
!:`);
      if (c(CMD.speed)) add(`
        cpy #$0f
        bne !+
        sta frames
        sta framesOdd
!:`);
      if (digi && c(CMD.cut)) add(`
        cpy #$0e
        bne !+
        sta digiCut
        cmp #0
        bne !+
        jsr digiStop
!:`);
    }
    add(`
digiDone:`);
  }

  function digiSubs(): void {
    add(`
// ---- a sample is started ---------------------------------------------------------------------------------------
digiStart:
        lda newIns,x
        beq !+
        sta ins,x
!:      ldy ins,x
        cpy #SAMPLES + 1
        bcs digiNo
        jsr digiStop
        lda smpHi - 1,y
        beq digiNo                      // (one with nothing in it)
        sta zp + 1
        lda smpLo - 1,y
        sta zp
        clc                             // where the interrupts go on from
        adc #1
        sta nmiFrom + 1
        lda zp + 1
        adc #0
        sta nmiFrom + 2
        lda smpEndLo - 1,y
        sta nmiEndLo + 1
        lda smpEndHi - 1,y
        sta nmiEndHi + 1
        lda smpLoopLo - 1,y
        sta nmiLoopLo + 1
        lda smpLoopHi - 1,y
        sta nmiLoopHi + 1
        lda smpLoopRest - 1,y
        sta nmiLoopRest + 1
        lda smpLoopVec - 1,y
        sta nmiLoopVec + 1
        lda smpHow - 1,y
        lsr
        ldy #0
        lda (zp),y                      // its first byte: two values, or with an odd number of them one
        bcs digiOdd
        sta nmiRest + 1
        and #$0f
        ldy #<nmiB
        bcc digiFirst
digiOdd:
        lsr
        lsr
        lsr
        lsr
        ldy #<nmiA
digiFirst:
        ora nmiModeA + 1
        sta digiNow
        sty $0318
        ldy ins,x                       // the cycles between two values: the timer
        lda smpPeriodLo - 1,y
        sta zp
        lda smpPeriodHi - 1,y
        sta zp + 1
        ldy newNote,x
        lda (zp),y
        sta $dd04
        tya
        clc
        adc #PERIODS
        tay
        lda (zp),y
        sta $dd05
        lda #1
        sta digiOn
        lda #$11
        sta $dd0e
digiNo: rts

digiStop:                               // no sample plays
        lda #0
        sta $dd0e
        sta digiOn
        sta digiCut
        lda $dd0d
        rts
`);
  }

  function nmi(): void {
    if (o.pad) add(`        .fill ${o.pad}, 0                      // (the sample player is in one page)`);
    add(`
// ---- the samples: CIA 2's timer A, from the KERNAL through $0318 -------------------------------------------------
nmiA:   pha                             // a byte's low bits come next
        lda digiNow
        sta $d418
nmiFrom:
        lda $ffff
        sta nmiRest + 1
        and #$0f
nmiModeA:
        ora #0
        sta digiNow
        lda #<nmiB
        sta $0318
        inc nmiFrom + 1
        bne nmiDone
        inc nmiFrom + 2
nmiDone:
        lda $dd0d
        pla
        rti
nmiB:   pha                             // its high bits
        lda digiNow
        sta $d418
nmiRest:
        lda #0
        lsr
        lsr
        lsr
        lsr
nmiModeB:
        ora #0
        sta digiNow
        lda #<nmiA
        sta $0318
        lda nmiFrom + 1
nmiEndLo:
        cmp #0
        bne nmiDone
        lda nmiFrom + 2
nmiEndHi:
        cmp #0
        bne nmiDone
nmiLoopLo:
        lda #0                          // the end: from where it goes round, or nmiLast
        sta nmiFrom + 1
nmiLoopHi:
        lda #0
        sta nmiFrom + 2
nmiLoopRest:
        lda #0
        sta nmiRest + 1
nmiLoopVec:
        lda #0
        sta $0318
        lda $dd0d
        pla
        rti
nmiLast:
        pha                             // the last value
        lda digiNow
        sta $d418
        lda #<nmiOver
        sta $0318
        lda $dd0d
        pla
        rti
nmiOver:
        pha                             // and the volume put back
        lda digiAfter
        sta $d418
        lda #0
        sta $dd0e
        sta digiOn
        lda $dd0d
        pla
        rti
nmiEnd:
`);
  }

  function interrupt(): void {
    add(`
        lda #$7f                        // the KERNAL's timer off: a frame is played each time the picture is drawn
        sta $dc0d
        lda $dc0d
        lda #<irq
        sta $0314
        lda #>irq
        sta $0315
        lda $d011
        and #$7f
        sta $d011
        lda #$f8
        sta $d012
        lda #$01
        sta $d01a
        sta $d019
        cli`);
  }
  function irq(): void {
    add(`
irq:    lda #$01
        sta $d019
        jsr play
        jmp $ea81
`);
  }
  function rsidShell(): void {
    add(`
// ---- the start of the .sid: the song's own interrupts ----------------------------------------------------------
start:  sei
        lda #$36                        // BASIC's ROM out: the song may be under it
        sta $01
        jsr init`);
    interrupt();
    add(`        rts`);
    irq();
  }
  function prgShell(): void {
    // the text on the screen: small and capital letters, as the character set has them
    const code = (c: string) => { const k = c.charCodeAt(0); return k >= 97 && k <= 122 ? k - 96 : k >= 32 && k < 96 && c !== '\\' && c !== '^' && c !== '_' ? (k === 64 ? 0 : k) : 0x3f; };
    const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, m => (m === 'ø' ? 'o' : 'O')).replace(/©/g, '(C)');
    const row = (s: string) => { const x = plain(s).slice(0, 40), l = (40 - x.length) >> 1; return Array.from(x.padStart(x.length + l).padEnd(40), code); };
    const lines = [song.title || 'Untitled', song.author ? `by ${song.author}` : '', song.released, 'SidTracker - Mimir Studio'].map(row);
    add(`
// ---- the program: RUN shows the song's name and starts it ------------------------------------------------------
* = $0801 "BASIC"
        .byte $0b,$08,$ea,$07,$9e,$32,$30,$36,$31,$00,$00,$00
* = $080d "Start"
        sei
        lda #$36                        // BASIC's ROM out: the song may be under it
        sta $01
        lda #0
        sta $d020
        sta $d021
        lda #$17                        // small letters
        sta $d018
        ldx #0
!:      lda #$20
        sta $0400,x
        sta $0500,x
        sta $0600,x
        sta $06e8,x
        lda #$0f
        sta $d800,x
        sta $d900,x
        sta $da00,x
        sta $dae8,x
        inx
        bne !-
        ldx #39
!:      lda text,x
        sta $0400 + 9 * 40,x
        lda text + 40,x
        sta $0400 + 11 * 40,x
        lda text + 80,x
        sta $0400 + 13 * 40,x
        lda text + 120,x
        sta $0400 + 22 * 40,x
        lda #$0b
        sta $d800 + 22 * 40,x
        dex
        bpl !-
        jsr init`);
    interrupt();
    add(`        jmp *`);
    irq();
    add(`text:`, ...lines.flatMap(l => [`        .byte ${l.slice(0, 20).map(hex).join(',')}`, `        .byte ${l.slice(20).map(hex).join(',')}`]), '');
  }

  function data(): void {
    const rows = (label: string, values: readonly number[], what = '') => {
      add(`${`${label}:`.padEnd(40)}${what ? `// ${what}` : ''}`.trimEnd());
      for (let i = 0; i < values.length; i += 16) add(`        .byte ${values.slice(i, i + 16).map(v => hex(v & 0xff)).join(',')}`);
    };
    const I = t.instruments;
    add(`
// ---- the frequencies of the notes C-0 to B-7, 16 more on upwards, the 16 under C-0, and C-0 again ----------------`);
    const freq = Array.from(trkFrequencies(song.clock)); freq.push(freq[0]);
    rows('freqLo', freq.map(v => v & 0xff)); rows('freqHi', freq.map(v => v >> 8));
    add(`
// ---- the instruments -------------------------------------------------------------------------------------------`, ...I.map((i, k) => `// ${h2(k + 1)} ${said(i.name)}`.trimEnd()));
    rows('insAd', I.map(i => i.ad), 'attack and decay'); rows('insSr', I.map(i => i.sr), 'sustain and release');
    rows('insFlags', I.map(i => i.flags), '$80: legato, $40: the envelope emptied before a note, $02: the pulse curve goes on, $01: the test bit first');
    rows('insStep', I.map(i => i.step), 'its first step'); rows('insPulse', I.map(i => i.pulse), 'its pulse curve\'s first segment');
    if (u.vibrato) { rows('insVibSpeed', I.map(i => i.vibSpeed), 'vibrato: frames each way'); rows('insVibDepth', I.map(i => i.vibDepth), 'its depth'); rows('insVibDelay', I.map(i => i.vibDelay), 'the frames before it'); }
    if (u.filter) { rows('insFilter', I.map(i => i.filter), '0: past the filter, $ff: through it as it stands, else its cutoff curve\'s first segment + 1'); rows('insResonance', I.map(i => i.resonance << 4), 'the resonance'); rows('insMode', I.map(i => i.mode << 4), 'low, band and high pass'); }
    if (u.tune) rows('insTune', I.map(i => i.tune), 'its fine tuning, thirty-seconds of a semitone up or (from $f1 on) down');
    if (u.bend) rows('insBend', I.map(i => i.bend), 'its pitch curve\'s first segment + 1, 0: it has none');
    // (last of the instruments' columns: there with more tables than one only)
    if (stepParts > 1) rows('insStepPart', I.map(i => i.stepPart), 'which of the tables its steps are in, from 0 on');
    if (pulseParts > 1) rows('insPulsePart', I.map(i => i.pulsePart), 'and its pulse curve');
    if (cutParts > 1) rows('insCutPart', I.map(i => i.cutPart), 'and its cutoff curve');
    if (bendParts > 1) rows('insBendPart', I.map(i => i.bendPart), 'which of the tables its pitch curve is in, from 0 on');
    t.steps.forEach((steps, k) => {
      const n = (label: string) => part(label, k);
      add(`
// ---- the steps of all instruments${k ? `, table ${k + 1}` : ''}`);
      rows(n('stepWave'), steps.map(s => s.wave), 'the waveform'); rows(n('stepPitch'), steps.map(s => s.pitch), 'semitones from the note, or from $80 on a note of its own');
      rows(n('stepFrames'), steps.map(s => s.left), 'its frames, 0: it is held'); rows(n('stepThen'), steps.map(s => s.next), 'the step after it');
      if (u.stepFilters) rows(n('stepThrough'), steps.map(s => s.through << 4), 'what the filter lets through while it lasts, 0: as it is set');
    });
    for (const [label, parts, bytes, what] of [['pulseSeg', t.pulses, trkPulseBytes, 'pulse width'], ...(u.filter ? [['cutSeg', t.cutoffs, trkCutoffBytes, 'cutoff'] as const] : []), ...(u.bend ? [['bendSeg', t.bends, trkBendBytes, 'pitch'] as const] : [])] as const) parts.forEach((segs, k) => {
      const b = segs.map(bytes), n = (end: string) => part(label + end, k);
      add(`
// ---- the ${what} curves of all instruments, a segment from handle to handle${k ? `, table ${k + 1}` : ''}`);
      rows(n('Lo'), b.map(x => x[0]), label === 'bendSeg' ? 'where it starts, eight a thirty-second of a semitone (its low three bits: the lowest of what is added), and' : 'where it starts'); rows(n('Hi'), b.map(x => x[1]), label === 'pulseSeg' ? '(its high four bits: the lowest of what is added)' : label === 'bendSeg' ? 'whole semitones' : '');
      rows(n('AddL'), b.map(x => x[2]), 'what is added each frame'); rows(n('AddH'), b.map(x => x[3]));
      rows(n('Frames'), segs.map(s => s.left), 'its frames, 0: it is held'); rows(n('Then'), segs.map(s => s.next), 'the segment after it');
    });
    if (digi) {
      add(`
// ---- the samples -----------------------------------------------------------------------------------------------`);
      const each = (label: string, f: (s: TrkTables['samples'][number], k: number) => string, what = '') => add(`${`${label}:`.padEnd(40)}${what ? `// ${what}` : ''}`.trimEnd(), `        .byte ${t.samples.map(f).join(', ')}`);
      const from = (s: TrkTables['samples'][number], k: number) => (s.data.length ? `sample${k + 1}` : '0');
      const loop = (s: TrkTables['samples'][number], k: number) => (s.loop < 0 ? '0' : `sample${k + 1} + ${s.loop + (s.half ? 1 : 0)}`);
      each('smpLo', (s, k) => `<[${from(s, k)}]`, 'where it is'); each('smpHi', (s, k) => `>[${from(s, k)}]`);
      each('smpEndLo', (s, k) => `<[${from(s, k)} + ${s.data.length}]`, 'its end'); each('smpEndHi', (s, k) => `>[${from(s, k)} + ${s.data.length}]`);
      each('smpLoopLo', (s, k) => `<[${loop(s, k)}]`, 'where it goes round from'); each('smpLoopHi', (s, k) => `>[${loop(s, k)}]`);
      each('smpLoopRest', s => (s.loop >= 0 && s.half ? hex(s.data[s.loop]) : '0'), 'the byte before that, when it goes round to its high bits');
      each('smpLoopVec', s => (s.loop < 0 ? '<nmiLast' : s.half ? '<nmiB' : '<nmiA'));
      each('smpHow', s => String((s.odd ? 1 : 0) | (s.loop < 0 ? 0 : s.half ? 4 : 2)), '1: its first byte has one value only, 2: goes round, 4: goes round to a byte\'s high bits');
      each('smpPeriodLo', s => `<[periods${s.periods + 1} - ${t.firstNote}]`, 'the cycles between two values, less one, for each note'); each('smpPeriodHi', s => `>[periods${s.periods + 1} - ${t.firstNote}]`);
      each('smpRateLo', s => `<${s.rate}`, 'values a second at C-4 (for Mimir)'); each('smpRateHi', s => `>${s.rate}`);
      t.rates.forEach((r, k) => { rows(`periods${k + 1}`, [...r.periods.map(p => (p - 1) & 0xff), ...r.periods.map(p => (p - 1) >> 8)], `${r.rate} a second`); });
      t.samples.forEach((s, k) => {
        add(`sample${k + 1}:`.padEnd(40) + `// ${h2(k + 1)} ${said(s.name)}`.trimEnd());
        for (let i = 0; i < s.data.length; i += 32) add(`        .byte ${Array.from(s.data.subarray(i, i + 32), hex).join(',')}`);
      });
    }
    add(`
// ---- the order lists: a pattern, the semitones it is moved (with $80 more: and the times it is played again);
//      $ff: the end, and where it goes on from`);
    add('orderLo:', `        .byte ${t.orders.map((_, k) => `<order${k + 1}`).join(', ')}`, 'orderHi:', `        .byte ${t.orders.map((_, k) => `>order${k + 1}`).join(', ')}`);
    t.orders.forEach((r, k) => {
      add(`order${k + 1}:`.padEnd(40) + `// ${k < t.voices ? `voice ${k + 1}` : 'the samples'}`);
      const text = (list: typeof r.entries) => { for (let i = 0; i < list.length; i += 8) add(`        .byte ${list.slice(i, i + 8).map(e => [hex(e.pattern), hex((e.transpose & 0x7f) | (e.repeat ? ORDER_REPEAT : 0)), ...(e.repeat ? [hex(e.repeat)] : [])].join(',')).join(', ')}`); };
      text(r.entries.slice(0, r.loop));
      add(`order${k + 1}Loop:`);
      text(r.entries.slice(r.loop));
      add(`        .byte ${hex(ORDER_LOOP)}`, `        .word order${k + 1}Loop`);
    });
    add(`
// ---- the patterns: $c0 on a command and its argument, $80 on an instrument${u.manyIns ? ' ($80: its number is the byte after)' : ''}, then the row's note (0-95, $60: let go)
//      or from $61 on so many rows with none; $7f: the end${moves ? '. First $c0 itself, and which movements it has: 1 none' : ''}`);
    add('patternLo:'); for (let i = 0; i < t.patterns.length; i += 8) add(`        .byte ${t.patterns.slice(i, i + 8).map((_, k) => `<pattern${i + k}`).join(', ')}`);
    add('patternHi:'); for (let i = 0; i < t.patterns.length; i += 8) add(`        .byte ${t.patterns.slice(i, i + 8).map((_, k) => `>pattern${i + k}`).join(', ')}`);
    t.patterns.forEach((p, k) => rows(`pattern${k}`, p.data, `${said(p.name)}${p.name ? ': ' : ''}${p.rows} rows`));
    if (moves) {
      add(`
// ---- the movements, as the wheels and the knobs were turned: the frames until something changes (0: nothing does any more),
//      and then which lane: ${u.moves.map((k, i) => `${i} ${k}`).join(', ')}. With $08 more another one comes in the same frame, with $10
//      it is over, with $20 its value comes, with $40 what is added to it each frame, with $80 the filter's $d417 and $d418`);
      for (const [label, half] of [['streamLo', '<'], ['streamHi', '>']]) { add(`${label}:`); for (let i = 0; i < t.moves.length; i += 8) add(`        .byte ${t.moves.slice(i, i + 8).map((_, k) => `${half}stream${i + k}`).join(', ')}`); }
      t.moves.forEach((m, k) => rows(`stream${k}`, m, k ? '' : 'nothing is moved'));
    }
    add(`
// ---- where all that is, for Mimir to read the song back --------------------------------------------------------
about:  .byte ${(two ? 1 : 0) | (song.clock === 'ntsc' ? 2 : 0) | (u.vibrato ? 4 : 0) | (u.filter ? 8 : 0) | (t.hasSampleChannel ? 16 : 0) | (t.ends ? 32 : 0) | (song.models[0] === 6581 ? 64 : 0) | (song.models[1] === 6581 ? 128 : 0)}
        .byte ${song.speed[0]}, ${song.speed[1]}, ${song.volume}, ${song.beat}, ${song.bar}
        .byte ${I.length}, ${t.steps[0].length}, ${t.pulses[0].length}, ${t.cutoffs[0].length}, ${t.patterns.length}, ${t.samples.length}
        .word ${hex(song.address2)}, insAd, stepWave, pulseSegLo, ${u.filter ? 'cutSegLo' : '0'}, orderLo, patternLo, ${digi ? 'smpLo' : '0'}`);
    if (more || u.bend || moves || u.stepFilters) add(`        .byte ${(inParts ? MORE.parts : 0) | (u.tune ? MORE.tune : 0) | ((moves || u.stepFilters) && u.bend ? MORE.bend : 0)}`);
    if (inParts) {
      // the tables after the first: how many, and the length and the place of each
      for (const [label, parts] of [['stepWave', t.steps], ['pulseSegLo', t.pulses], ['cutSegLo', t.cutoffs]] as const) {
        add(`        .byte ${parts.length - 1}`);
        parts.forEach((p, k) => { if (k) add(`        .byte ${p.length}`, `        .word ${part(label, k)}`); });
      }
    }
    // the pitch curves' table: its length, its place, and the same of those after it
    if (u.bend) add(`        .byte ${t.bends[0].length}`, '        .word bendSegLo', `        .byte ${bendParts - 1}`, ...t.bends.flatMap((p, k) => (k ? [`        .byte ${p.length}`, `        .word ${part('bendSegLo', k)}`] : [])));
    // the movements: which kinds the lanes have, a bit each, how many streams there are, and where
    if (moves) add(`        .byte ${u.moves.reduce((n, k) => n | (1 << TRK_MOVE_KINDS.indexOf(k)), 0)}, ${t.moves.length}`, '        .word streamLo');
    else if (u.stepFilters) add('        .byte 0');
    add('playerEnd:');
  }
}
