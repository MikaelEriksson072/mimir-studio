/* Notes played by hand in SidTracker (spec 10.10): which key of the computer's keyboard is which note, and which voice
 * a note gets when several are held at once. Pure: lib/tracker-keys.ts plays them. */
import { NOTE_MAX } from '@mimir/core';

/** the two rows of keys a piano's octaves are played on, by the key's place (not its letter): semitones over the
 *  octave's C. The lower row is the octave that is set, the upper one the octave over it and a little more. */
const LOWER = ['KeyZ', 'KeyS', 'KeyX', 'KeyD', 'KeyC', 'KeyV', 'KeyG', 'KeyB', 'KeyH', 'KeyN', 'KeyJ', 'KeyM'];
const UPPER = ['KeyQ', 'Digit2', 'KeyW', 'Digit3', 'KeyE', 'KeyR', 'Digit5', 'KeyT', 'Digit6', 'KeyY', 'Digit7', 'KeyU', 'KeyI', 'Digit9', 'KeyO', 'Digit0', 'KeyP'];
export const PIANO_KEYS: ReadonlyMap<string, number> = new Map([...LOWER.map((k, i) => [k, i] as const), ...UPPER.map((k, i) => [k, i + 12] as const)]);
/** the key a semitone over the set octave is played with, and what stands on it on a keyboard with English letters */
export const pianoKeyAt = (semitone: number): string | null => (semitone < 0 ? null : LOWER[semitone] ?? UPPER[semitone - 12] ?? null);
export const keyLabel = (code: string): string => code.replace(/^(Key|Digit)/, '');

/** the note (1-96) a key plays with an octave set, 0: it plays none */
export function keyNote(code: string, octave: number): number {
  const n = PIANO_KEYS.get(code);
  if (n === undefined) return 0;
  const note = octave * 12 + n + 1;
  return note >= 1 && note <= NOTE_MAX ? note : 0;
}
/** a MIDI key's note: 60 is C-4 (0: outside what the SID's notes are) */
export const midiNote = (key: number): number => (key - 11 >= 1 && key - 11 <= NOTE_MAX ? key - 11 : 0);
export const isBlack = (note: number): boolean => [1, 3, 6, 8, 10].includes((note - 1) % 12);

/** a note to be started or let go on a channel */
export interface HandDo { on: boolean; ch: number; note: number }
/** a note that is held: by which key, on which channel (-1: its voice was taken by a later one) */
export interface HandNote { src: string; note: number; ch: number; at: number }

/**
 * The voices shared out among the notes held. A note gets a voice that is free, the one that has been free the
 * longest, so that the last note's release is heard; with none free the oldest note gives its voice up. With one voice
 * to play on, a key let go gives it back to the key that is still held, as on a synthesizer with one voice.
 */
export class HandVoices {
  held: HandNote[] = [];
  private readonly used = new Map<number, number>();
  private clock = 0;

  on(src: string, note: number, voices: readonly number[]): HandDo[] {
    if (!voices.length || this.held.some(h => h.src === src)) return [];
    const taken = new Set(this.held.map(h => h.ch)), free = voices.filter(v => !taken.has(v));
    const last = (v: number) => this.used.get(v) ?? -1;
    let ch: number;
    if (free.length) ch = free.reduce((a, b) => (last(b) < last(a) ? b : a));
    else {
      const old = this.held.filter(h => voices.includes(h.ch)).reduce((a, b) => (b.at < a.at ? b : a));
      ch = old.ch;
      this.held = this.held.map(h => (h === old ? { ...h, ch: -1 } : h));
    }
    const at = ++this.clock;
    this.used.set(ch, at);
    this.held = [...this.held, { src, note, ch, at }];
    return [{ on: true, ch, note }];
  }
  off(src: string, voices: readonly number[] = []): HandDo[] {
    const h = this.held.find(x => x.src === src);
    if (!h) return [];
    this.held = this.held.filter(x => x !== h);
    if (h.ch < 0) return [];
    this.used.set(h.ch, ++this.clock);
    if (voices.length === 1 && voices[0] === h.ch) {
      const back = this.held.filter(x => x.ch < 0).reduce<HandNote | null>((a, b) => (!a || b.at > a.at ? b : a), null);
      if (back) { this.held = this.held.map(x => (x === back ? { ...x, ch: h.ch } : x)); return [{ on: true, ch: h.ch, note: back.note }]; }
    }
    return [{ on: false, ch: h.ch, note: h.note }];
  }
  all(): HandDo[] {
    const out = this.held.filter(h => h.ch >= 0).map(h => ({ on: false, ch: h.ch, note: h.note }));
    this.held = [];
    return out;
  }
}

/** the channels a bit each stands for */
export const bits = (mask: number, n: number): number[] => Array.from({ length: n }, (_, i) => i).filter(i => mask & (1 << i));
