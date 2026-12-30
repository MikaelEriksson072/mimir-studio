/* =====================================================================
 * How SidTracker's music is written to and by an AI client over MCP (spec 13.11): a pattern's rows as a string of
 * tokens, and an instrument as an object with words for the SID's bits. What a tool shows is what another tool takes:
 * the same text read again is the same rows, the same object the same instrument.
 *
 * A token is a row: `C-4` a note, `C-4:05` with an instrument, `C-4:05:40F` with a command too, `.` nothing (the note
 * goes on), `=` the gate let go. The numbers in it are the tracker's own, hexadecimal. A model that writes music counts
 * rows badly, so a line may begin with the number of its first row (`16:`), which is held against the rows before it,
 * and `.*12` is twelve tokens.
 *
 * What cannot be read is said in words with where it stands, and all of it, not the first only; nothing is quietly
 * brought into its range, for the one who wrote it does not hear what came of it.
 * ===================================================================== */
import {
  BEND_MAX, CMD, CUTOFF_MAX, emptyRow, INSTRUMENTS_MAX, isEmptyRow, newInstrument, NOTE_MAX, NOTE_OFF, noteName, PATTERN_ROWS_MAX, POINTS_MAX, PULSE_MAX, SEGMENT_FRAMES_MAX, SPEED_MAX, SPEED_MIN,
  STEP_FRAMES_MAX, STEPS_MAX, TRK_COMMANDS, TUNE_MAX, WAVE, type TrkCurve, type TrkInstrument, type TrkPoint, type TrkRow, type TrkStep,
} from './tracker/song';

const HEX2 = /^[0-9a-f]{1,2}$/i;
/** an instrument's or a sample's number as the tracker shows it */
export const trkNo = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');
const shown = (v: unknown): string => { const t = typeof v === 'string' ? JSON.stringify(v) : v !== null && typeof v === 'object' ? 'what is given' : String(v); return t.length > 40 ? `${t.slice(0, 40)}…` : t; };
const rec = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
/** where what is wrong is, and what is wrong */
export type Wrong = (why: string) => void;

// ---- notes ----------------------------------------------------------------------------------------------------------
const TONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** A note's number (1-96) from its name: C-4, C4, C#4, Db4. null: it is none; 0: it is outside C-0 to B-7. */
export function trkNoteOf(text: string): number | null {
  const m = /^([a-g])([-#b]?)([0-9])$/i.exec(text.trim());
  if (!m) return null;
  const n = 1 + TONES[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2].toLowerCase() === 'b' ? -1 : 0) + 12 * Number(m[3]);
  return n >= 1 && n <= NOTE_MAX ? n : 0;
}
/** what a command's three digits are: its letter's and its value */
function commandOf(t: string): { cmd: number; arg: number } | string {
  if (!/^[0-9a-f]{3}$/i.test(t)) return `"${t.slice(0, 16)}" is no command: three hexadecimal digits, the command and its value (40F)`;
  const cmd = parseInt(t[0], 16), arg = parseInt(t.slice(1), 16);
  if (!TRK_COMMANDS.some(c => c.cmd === cmd)) return `there is no command ${t[0].toUpperCase()} (there are ${TRK_COMMANDS.map(c => c.cmd.toString(16).toUpperCase()).join(' ')})`;
  if (cmd === CMD.speed && (arg < SPEED_MIN || arg > SPEED_MAX)) return `${t.toUpperCase()}: a row has ${SPEED_MIN} to ${SPEED_MAX} frames (F03 to F${trkNo(SPEED_MAX)})`;
  if (cmd === CMD.volume && arg > 15) return `${t.toUpperCase()}: the volume is 0 to 15 (D00 to D0F)`;
  return { cmd, arg };
}
/** a token as a row, or what is wrong with it */
function rowOfToken(token: string): TrkRow | string {
  const [note, ins = '', cmd = '', ...more] = token.split(':');
  const r = emptyRow();
  if (more.length) return `"${token.slice(0, 24)}" has too many parts: note:instrument:command`;
  if (note === '' || /^\.{1,3}$/.test(note) || /^-{1,3}$/.test(note)) r.note = 0;
  else if (/^={1,3}$/.test(note) || /^off$/i.test(note)) r.note = NOTE_OFF;
  else if (/^[.\-=]+$/.test(note)) return `"${note.slice(0, 24)}": one token is one row, so rows are parted by spaces (or ".*${note.length}")`;
  else {
    const n = trkNoteOf(note);
    if (n === null) return `"${note.slice(0, 24)}" is no note: C-4, C#4, Eb4, "." nothing, "=" the gate let go`;
    if (!n) return `${note} is outside the tracker's notes, C-0 to B-7`;
    r.note = n;
  }
  if (ins && !/^\.+$/.test(ins)) {
    if (/^[0-9a-f]{3}$/i.test(ins)) return `"${token.slice(0, 24)}": an instrument has two digits; a command without one is written ${note || '.'}::${ins}`;
    if (!HEX2.test(ins)) return `"${ins.slice(0, 16)}" is no instrument's number: two hexadecimal digits`;
    r.ins = parseInt(ins, 16);
  }
  if (cmd && !/^\.+$/.test(cmd)) {
    const c = commandOf(cmd);
    if (typeof c === 'string') return c;
    r.cmd = c.cmd; r.arg = c.arg;
  }
  return r;
}
/** The rows of a text of tokens; what is wrong goes to `wrong`, and such a row is empty. `from`: the row the first one
 *  is, for the numbers lines begin with. At most a pattern's rows. */
export function trkRowsOf(text: unknown, wrong: Wrong, from = 0): TrkRow[] {
  const lines = typeof text === 'string' ? text.split(/\r?\n/) : Array.isArray(text) && text.every(t => typeof t === 'string') ? text.flatMap(t => String(t).split(/\r?\n/)) : null;
  if (!lines) { wrong('notes: a string of tokens, one a row ("C-4:01 . . . E-4 . . .")'); return []; }
  const rows: TrkRow[] = [];
  let said = 0, over = false;
  const tell = (why: string) => { if (++said <= 12) wrong(why); else if (said === 13) wrong('and more like it'); };
  for (const line of lines) {
    let rest = line.trim();
    const head = /^(\d{1,4}):(?=\s|$)/.exec(rest);
    if (head) {
      const at = Number(head[1]), is = from + rows.length;
      if (at !== is) tell(`a line begins with row ${at}, but ${at > is ? `only ${is - from} rows are` : `${is - from} rows are`} before it (it is row ${is}): count the tokens of the line before`);
      rest = rest.slice(head[0].length);
    }
    for (const token of rest.split(/[\s|,]+/).filter(Boolean)) {
      const m = /^(.+?)\*(\d{1,4})$/.exec(token), n = m ? Number(m[2]) : 1, r = rowOfToken(m ? m[1] : token);
      if (typeof r === 'string') tell(`row ${from + rows.length}: ${r}`);
      for (let i = 0; i < n; i++) {
        if (rows.length >= PATTERN_ROWS_MAX) { if (!over) tell(`more than ${PATTERN_ROWS_MAX} rows: that is the longest a pattern can be`); over = true; break; }
        rows.push(typeof r === 'string' ? emptyRow() : { ...r });
      }
    }
  }
  return rows;
}
/** a row as its token */
export function trkToken(r: TrkRow): string {
  const note = r.note === 0 ? '.' : r.note === NOTE_OFF ? '=' : noteName(r.note), cmd = r.cmd ? r.cmd.toString(16).toUpperCase() + trkNo(r.arg) : '';
  return `${note}${r.ins || cmd ? `:${r.ins ? trkNo(r.ins) : ''}` : ''}${cmd ? `:${cmd}` : ''}`;
}
/** A pattern's rows as lines of tokens, a bar each with the number of its first row and a bar line at each beat. */
export function trkNotesText(rows: readonly TrkRow[], beat: number, bar: number): string {
  const out: string[] = [], wide = String(Math.max(0, rows.length - 1)).length;
  for (let at = 0; at < rows.length; at += bar) {
    const part = rows.slice(at, at + bar), head = `${String(at).padStart(wide)}:`;
    if (part.every(isEmptyRow)) { out.push(`${head} .*${part.length}`); continue; }
    const beats: string[] = [];
    for (let i = 0; i < part.length; i += beat) beats.push(part.slice(i, i + beat).map(trkToken).join(' '));
    out.push(`${head} ${beats.join(' | ')}`);
  }
  return out.join('\n');
}

// ---- waveforms ------------------------------------------------------------------------------------------------------
const WAVES: readonly [string, number][] = [['tri', WAVE.tri], ['saw', WAVE.saw], ['pulse', WAVE.pulse], ['noise', WAVE.noise], ['sync', WAVE.sync], ['ring', WAVE.ring], ['test', WAVE.test]];
const WAVE_NAMES: Record<string, number> = {
  ...Object.fromEntries(WAVES), triangle: WAVE.tri, sawtooth: WAVE.saw, square: WAVE.pulse, none: 0,
};
/** a waveform's register in words: "pulse", "saw+sync", "noise+off" (the gate let go), "none" */
export function trkWaveText(wave: number): string {
  const w = WAVES.filter(([, b]) => wave & b).map(([n]) => n);
  return `${w.length ? w.join('+') : 'none'}${wave & WAVE.gate ? '' : '+off'}`;
}
/** the register of a waveform in words, or as a number ("$41"); null: it is none */
export function trkWaveOf(v: unknown): number | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v <= 255 ? v : null;
  if (typeof v !== 'string') return null;
  const t = v.trim().toLowerCase(), m = /^(?:\$|0x)([0-9a-f]{1,2})$/.exec(t);
  if (m) return parseInt(m[1], 16);
  let w: number = WAVE.gate;
  for (const p of t.split(/[\s+]+/)) {
    if (p === 'off') { w &= ~WAVE.gate; continue; }
    if (!Object.hasOwn(WAVE_NAMES, p)) return null;
    w |= WAVE_NAMES[p];
  }
  return w;
}

// ---- instruments ----------------------------------------------------------------------------------------------------
export const TRK_MODES = ['off', 'low', 'band', 'low+band', 'high', 'low+high', 'band+high', 'low+band+high'] as const;
const RESTARTS = ['hard', 'soft', 'legato'] as const, USES = ['off', 'own', 'join'] as const;

/** a curve as it is written: its points as [frame, value], and the point it goes round to, from 1 (0: it stays at the last) */
export interface TrkCurveForm { points: [number, number][]; loop: number }
/** an instrument as it is written: the envelope's four parts, words for the bits, steps and points counted from 1 */
export interface TrkInstrumentForm {
  name: string; attack: number; decay: number; sustain: number; release: number;
  restart: string; test: boolean;
  steps: { frames: number; wave: string; pitch: number | string; filter?: string }[]; step_loop: number;
  pulse: TrkCurveForm; pulse_goes_on: boolean;
  vibrato: { speed: number; depth: number; delay: number }; tune: number; bend: TrkCurveForm;
  filter: { use: string; mode: string; resonance: number; cutoff: TrkCurveForm };
}
const curveForm = (c: TrkCurve, by = 1): TrkCurveForm => ({ points: c.points.map((p): [number, number] => [p.t, p.v / by]), loop: c.loop + 1 });
/** an instrument as an object to read and to write again */
export function trkInstrumentForm(i: TrkInstrument): TrkInstrumentForm {
  return {
    name: i.name, attack: i.ad >> 4, decay: i.ad & 15, sustain: i.sr >> 4, release: i.sr & 15, restart: i.restart, test: i.test,
    steps: i.steps.map(s => ({ frames: s.frames, wave: trkWaveText(s.wave), pitch: s.abs ? noteName(s.pitch + 1) : s.pitch, ...(s.filter ? { filter: TRK_MODES[s.filter & 7] } : {}) })), step_loop: i.stepLoop + 1,
    pulse: curveForm(i.pulse), pulse_goes_on: i.pulseGoesOn, vibrato: { ...i.vibrato }, tune: i.tune, bend: curveForm(i.bend, 32),
    filter: { use: i.filter.use, mode: TRK_MODES[i.filter.mode & 7], resonance: i.filter.resonance, cutoff: curveForm(i.filter.cutoff) },
  };
}
/** an instrument's object as text: a key a line, its steps and points on it */
export function trkInstrumentText(i: TrkInstrument): string {
  return `{\n${Object.entries(trkInstrumentForm(i)).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}`;
}

/** a whole number in its range, or what it was (said to `wrong`) */
export function trkWhole(v: unknown, lo: number, hi: number, or: number, what: string, wrong: Wrong): number {
  if (v === undefined || v === null) return or;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) { wrong(`${what}: a whole number from ${lo} to ${hi} (${shown(v)} given)`); return or; }
  return v;
}
function curveOf(v: unknown, was: TrkCurve, lo: number, hi: number, by: number, what: string, wrong: Wrong): TrkCurve {
  if (v === undefined || v === null) return was;
  const value = (x: unknown, where: string): number => {
    const n = typeof x === 'number' && Number.isFinite(x) ? Math.round(x * by) : NaN;
    if (!(n >= lo && n <= hi)) { wrong(`${where}: a value from ${lo / by} to ${hi / by} (${shown(x)} given)`); return Math.max(lo, 0); }
    return n;
  };
  // (a number alone: it stands still there)
  if (typeof v === 'number') return { points: [{ t: 0, v: value(v, what) }], loop: -1 };
  const c = rec(v);
  if (!c) { wrong(`${what}: {"points": [[frame, value], …], "loop": 0}, or a number when it stands still`); return was; }
  let points = was.points;
  if (c.points !== undefined) {
    const list = Array.isArray(c.points) ? c.points : [];
    if (!list.length) { wrong(`${what}.points: at least one [frame, value]`); return was; }
    if (list.length > POINTS_MAX) { wrong(`${what}.points: at most ${POINTS_MAX} (${list.length} given)`); return was; }
    points = [];
    for (const [i, p] of list.entries()) {
      const where = `${what}.points ${i + 1}`;
      if (!Array.isArray(p) || p.length !== 2) { wrong(`${where}: [frame, value]`); continue; }
      const t: unknown = p[0], last = points[points.length - 1] as TrkPoint | undefined;
      if (typeof t !== 'number' || !Number.isInteger(t) || t < 0) { wrong(`${where}: the frame is a whole number (${shown(t)} given)`); continue; }
      if (!last && t !== 0) wrong(`${where}: the first point is at frame 0 (${t} given)`);
      else if (last && t <= last.t) wrong(`${where}: its frame (${t}) is not after the one before (${last.t})`);
      else if (last && t - last.t > SEGMENT_FRAMES_MAX) wrong(`${where}: at most ${SEGMENT_FRAMES_MAX} frames after the one before (${t - last.t} given): put a point between them`);
      points.push({ t, v: value(p[1], where) });
    }
    if (!points.length) return was;
  }
  // (new points without a loop: they are played once)
  const loop = c.loop === undefined ? (c.points === undefined ? was.loop : -1) : trkWhole(c.loop, 0, Math.max(0, points.length - 1), 0, `${what}.loop (the number of the point it goes on from after the last, 0: it stays there)`, wrong) - 1;
  return { points, loop };
}
/** a step's pitch: semitones from the note, or a note of its own */
function pitchOf(v: unknown, where: string, wrong: Wrong): Pick<TrkStep, 'pitch' | 'abs'> {
  if (v === undefined || v === null) return { pitch: 0, abs: false };
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[+-]?\d{1,3}$/.test(v.trim()) ? Number(v) : null;
  if (n !== null) {
    if (Number.isInteger(n) && n >= -48 && n <= 48) return { pitch: n, abs: false };
    wrong(`${where}.pitch: semitones from the note, -48 to 48 (${shown(v)} given)`);
    return { pitch: 0, abs: false };
  }
  const note = typeof v === 'string' ? trkNoteOf(v) : null;
  if (note) return { pitch: note - 1, abs: true };
  wrong(`${where}.pitch: semitones from the note (12), or a note it always has ("C-3"; ${shown(v)} given)`);
  return { pitch: 0, abs: false };
}
const known = (o: Record<string, unknown>, keys: readonly string[], what: string, wrong: Wrong): void => {
  const odd = Object.keys(o).filter(k => !keys.includes(k));
  if (odd.length) wrong(`${what ? `${what}: ` : ''}there is no ${odd.slice(0, 6).map(k => `"${k.slice(0, 24)}"`).join(', ')} (there are ${keys.join(', ')})`);
};

/** An instrument with what an object says of it changed; what the object leaves out is as it was. */
export function trkInstrumentOf(o: Record<string, unknown>, was: TrkInstrument, wrong: Wrong): TrkInstrument {
  const nib = (k: string, or: number) => trkWhole(o[k], 0, 15, or, k, wrong);
  const flag = (k: string, or: boolean): boolean => { const v = o[k]; if (v === undefined || v === null) return or; if (typeof v !== 'boolean') { wrong(`${k}: true or false (${shown(v)} given)`); return or; } return v; };
  const word = <T extends string>(v: unknown, all: readonly T[], or: T, what: string): T => { if (v === undefined || v === null) return or; const w = all.find(x => x === v); if (!w) wrong(`${what}: ${all.map(x => `"${x}"`).join(', ')} (${shown(v)} given)`); return w ?? or; };
  let { steps, stepLoop } = was;
  if (o.steps !== undefined && o.steps !== null) {
    const list = Array.isArray(o.steps) ? o.steps : [];
    if (!list.length) wrong('steps: at least one {"frames", "wave", "pitch"}');
    else if (list.length > STEPS_MAX) wrong(`steps: at most ${STEPS_MAX} (${list.length} given)`);
    else {
      steps = list.map((x, i) => {
        const s = rec(x), where = `steps ${i + 1}`;
        if (!s) { wrong(`${where}: {"frames", "wave", "pitch"}`); return { frames: 1, wave: 0x41, pitch: 0, abs: false }; }
        known(s, ['frames', 'wave', 'pitch', 'filter'], where, wrong);
        const wave = trkWaveOf(s.wave ?? 'pulse');
        if (wave === null) wrong(`${where}.wave: tri, saw, pulse, noise or none, with +sync, +ring, +test or +off (the gate let go) after it, or the register as "$41" (${shown(s.wave)} given)`);
        const filter = TRK_MODES.indexOf(word(s.filter, TRK_MODES, 'off', `${where}.filter`));
        return { frames: trkWhole(s.frames, 1, STEP_FRAMES_MAX, 1, `${where}.frames`, wrong), wave: wave ?? 0x41, ...pitchOf(s.pitch, where, wrong), ...(filter ? { filter } : {}) };
      });
      stepLoop = -1;
    }
  }
  if (o.step_loop !== undefined && o.step_loop !== null) stepLoop = trkWhole(o.step_loop, 0, steps.length, 0, 'step_loop (the number of the step it goes on from after the last, 0: the last is held)', wrong) - 1;
  const v = o.vibrato === undefined || o.vibrato === null ? {} : rec(o.vibrato), f = o.filter === undefined || o.filter === null ? {} : rec(o.filter);
  if (!v) wrong('vibrato: {"speed", "depth", "delay"}'); else known(v, ['speed', 'depth', 'delay'], 'vibrato', wrong);
  if (!f) wrong('filter: {"use", "mode", "resonance", "cutoff"}'); else known(f, ['use', 'mode', 'resonance', 'cutoff'], 'filter', wrong);
  const vib = v ?? {}, fil = f ?? {}, mode = TRK_MODES.indexOf(word(fil.mode, TRK_MODES, TRK_MODES[was.filter.mode & 7], 'filter.mode'));
  // (a filter that is described is one that is used)
  const use = fil.use === undefined && was.filter.use === 'off' && (fil.cutoff !== undefined || fil.mode !== undefined || fil.resonance !== undefined) ? 'own' : word(fil.use, USES, was.filter.use, 'filter.use');
  if (o.name !== undefined && typeof o.name !== 'string') wrong('name: a text');
  return {
    name: typeof o.name === 'string' ? trkLine(o.name, 40) || was.name : was.name,
    ad: (nib('attack', was.ad >> 4) << 4) | nib('decay', was.ad & 15), sr: (nib('sustain', was.sr >> 4) << 4) | nib('release', was.sr & 15),
    restart: word(o.restart, RESTARTS, was.restart, 'restart'), test: flag('test', was.test), steps, stepLoop,
    pulse: curveOf(o.pulse, was.pulse, 0, PULSE_MAX, 1, 'pulse', wrong), pulseGoesOn: flag('pulse_goes_on', was.pulseGoesOn),
    vibrato: { speed: trkWhole(vib.speed, 0, 63, was.vibrato.speed, 'vibrato.speed', wrong), depth: trkWhole(vib.depth, 0, 15, was.vibrato.depth, 'vibrato.depth', wrong), delay: trkWhole(vib.delay, 0, 255, was.vibrato.delay, 'vibrato.delay', wrong) },
    tune: trkWhole(o.tune, -TUNE_MAX, TUNE_MAX, was.tune, 'tune', wrong), bend: curveOf(o.bend, was.bend, -BEND_MAX, BEND_MAX, 32, 'bend', wrong),
    filter: { use, mode, resonance: trkWhole(fil.resonance, 0, 15, was.filter.resonance, 'filter.resonance', wrong), cutoff: curveOf(fil.cutoff, was.filter.cutoff, 0, CUTOFF_MAX, 1, 'filter.cutoff', wrong) },
  };
}
/** a text of a client's on one line, with nothing in it that draws badly */
export const trkLine = (v: string, max: number): string => v.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
/** an instrument's or a sample's number as a client writes it: the tracker's two digits. null: it is none, said why */
export function trkNumberOf(v: unknown, what: string, wrong: Wrong): number | null {
  // (a number of its own is the same in both ways of counting up to 9)
  if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 9) return v;
  if (typeof v === 'string' && HEX2.test(v.trim())) { const n = parseInt(v, 16); if (n >= 1 && n <= INSTRUMENTS_MAX) return n; }
  wrong(`${what}: ${typeof v === 'number' && Number.isInteger(v) && v > 9 && v <= INSTRUMENTS_MAX ? `write it as the tracker does, in hexadecimal and as a text: ${v} is "${trkNo(v)}"` : `a number as the tracker shows it, two hexadecimal digits as a text ("0A"; ${shown(v)} given)`}`);
  return null;
}
/** a new instrument's beginning when no other is named */
export const trkBlankInstrument = (n: number): TrkInstrument => newInstrument(`Instrument ${trkNo(n)}`);
