/* SidTracker's shortcuts, as the panel at the right lists them (spec 10.10, Genvägarna): the keys of the view that is
 * shown, in groups by what they are for. Most can be clicked too: the click presses the key, so that what a row does is
 * what its key does (lib/tracker-keys.ts and the views' own). The manual has every key (17-sidtracker.md, Keys), and
 * test/tracker-shortcuts.test.ts checks these against it. */
import type { TrkView } from '../store/tracker';

/** a key as an event has it */
export interface Press { key: string; code?: string; ctrl?: boolean; shift?: boolean; alt?: boolean }
/** a key drawn; without `press` it is only shown (one that is held, or one of many) */
export interface Cap { label: string; press?: Press }
/** `with`: the key held with each of the caps; `on`: the caps are for the list of scenes, which has keys of its own */
export interface Shortcut { what: string; with?: string; caps: Cap[]; on?: 'scenes' }
export interface ShortcutGroup { title: string; /** when the keys are so */ note?: string; keys: Shortcut[] }

/** the names drawn on the caps, and the key each is */
const KEY: Record<string, string> = { '↑': 'ArrowUp', '↓': 'ArrowDown', '←': 'ArrowLeft', '→': 'ArrowRight', Space: ' ', PgUp: 'PageUp', PgDn: 'PageDown', Esc: 'Escape', '−': '-' };
const CODE: Record<string, string> = { ',': 'Comma', '.': 'Period', '1': 'Digit1' };

/** `keys`: 'Ctrl+Z' is one cap that is pressed; `held` 'Ctrl' with '↑' '↓' is one key held and two caps */
const row = (what: string, keys: string | string[], held = '', on?: 'scenes'): Shortcut => {
  const caps = (Array.isArray(keys) ? keys : [keys]).map((label): Cap => {
    const parts = [...(held ? held.split('+') : []), ...(label === '+' ? ['+'] : label.split('+'))], last = parts.pop()!, has = (m: string) => parts.includes(m);
    const key = KEY[last] ?? (/^[A-Z]$/.test(last) ? (has('Shift') ? last : last.toLowerCase()) : last);
    return { label, press: { key, ...(CODE[last] ? { code: CODE[last] } : {}), ...(has('Ctrl') ? { ctrl: true } : {}), ...(has('Shift') ? { shift: true } : {}), ...(has('Alt') ? { alt: true } : {}) } };
  });
  return { what, caps, ...(held ? { with: held } : {}), ...(on ? { on } : {}) };
};
/** keys that are only shown */
const shown = (what: string, keys: string[], held = ''): Shortcut => ({ what, caps: keys.map(label => ({ label })), ...(held ? { with: held } : {}) });
const digits = (what: string, held: 'Shift' | 'Ctrl', channels: number): Shortcut => ({
  what, with: held,
  caps: Array.from({ length: channels }, (_, i) => ({ label: `${i + 1}`, press: { key: `${i + 1}`, code: `Digit${i + 1}`, ...(held === 'Ctrl' ? { ctrl: true } : { shift: true }) } })),
});

const NOTES = [shown('play notes', ['Z … M', 'Q … P']), row('an octave down / up', [',', '.'])];
const COPY = [row('copy', 'Ctrl+C'), row('cut', 'Ctrl+X')];

const EDIT: ShortcutGroup[] = [
  { title: 'Play', keys: [
    row('play, stop', 'Space'), row('from the start', 'F1'), row('from the scene', 'F2'), row('from the cursor', 'Shift+Space'),
    row('the scene round and round', 'Ctrl+Space'), row('follow the song, or stay', 'F8'),
  ] },
  { title: 'Notes', keys: [
    ...NOTES, row('Write notes, on or off', 'F4'), row('let the note go', '='), row('clear', 'Delete'), row('put a row in', 'Insert'),
    row('take the row above away', 'Backspace'), row('the commands; on an instrument: pick it', 'Enter'),
  ] },
  { title: 'Mark and change', keys: [
    row('mark rows and channels', ['↑', '↓', '←', '→'], 'Shift'), row('mark the channel; again: all', 'Ctrl+A'), ...COPY, row('paste', 'Ctrl+V'),
    row('duplicate after it', 'Ctrl+D'), row('a semitone up / down', ['↑', '↓'], 'Ctrl'), row('an octave up / down', ['↑', '↓'], 'Ctrl+Shift'),
    row('even out the values between', 'Ctrl+I'), row('take the marking away', 'Esc'),
  ] },
  { title: 'Go to', keys: [
    row('the next / previous channel', ['Tab', 'Shift+Tab']), row('16 rows up / down', ['PgUp', 'PgDn']), row('the first / last row', ['Home', 'End']),
    row('the previous / next scene', ['PgUp', 'PgDn'], 'Ctrl'),
  ] },
];
const ROLL: ShortcutGroup[] = [
  { title: 'Play', keys: [
    row('the scene, or the part picked on the bars', 'Space'), row('all of the scene, round and round', 'Ctrl+Space'), row('from the start', 'F1'), row('from the scene', 'F2'),
    row('from the line', 'Shift+Space'), row('follow the song, or stay', 'F8'),
  ] },
  { title: 'Notes', keys: [
    ...NOTES, row('Write notes, on or off', 'F4'), row('end the note at the line', '='), row('Quantize, as the last time', 'Ctrl+Q'), row('take the notes away', 'Delete'),
    shown('single rows, not the grid, as you drag', ['Alt']),
  ] },
  { title: 'Marked notes', note: 'With none marked the arrows move the line and the view', keys: [
    row('mark all the voice\'s notes', 'Ctrl+A'), row('along the grid', ['←', '→']), row('a semitone up / down', ['↑', '↓']), row('an octave up / down', ['↑', '↓'], 'Shift'),
    row('shorter / longer', ['←', '→'], 'Shift'), ...COPY, row('paste at the line', 'Ctrl+V'), row('once more after themselves', 'Ctrl+D'), row('the effects of a note', 'Enter'),
    row('mark nothing; the Draw tool', 'Esc'),
  ] },
  { title: 'A picked effect', note: 'After a click on its sign, its line or its knob', keys: [
    shown('to another row', ['←', '→']), shown('more / less', ['↑', '↓']), shown('a slide shorter / longer', ['←', '→'], 'Shift'), shown('its box', ['Enter']), shown('take it away', ['Delete']), shown('let go of it', ['Esc']),
  ] },
  { title: 'Go to', keys: [
    row('the next / previous voice', ['Tab', 'Shift+Tab']), row('the start / the end', ['Home', 'End']), row('see an octave higher / lower', ['PgUp', 'PgDn']),
    row('the previous / next scene', ['PgUp', 'PgDn'], 'Ctrl'), row('the instrument, shown or folded', 'F7'),
  ] },
];
const LIVE: ShortcutGroup[] = [
  { title: 'Play', keys: [
    row('the scene in the frame; stop', 'Space'), row('move the frame', ['↑', '↓', '←', '→']), row('start or stop the clip', 'Enter'), row('start or stop the scene', 'Shift+Enter'),
    row('stop the channel', 'Delete'), row('stop all channels', 'Shift+Delete'), row('the song goes on by itself, or not', 'Ctrl+Space'),
  ] },
  { title: 'As it plays', keys: [
    shown('hold the last 1, 2, 4, 8 rows', ['Home', 'PgUp', 'End', 'PgDn']), row('the pitch, a semitone up / down', ['↑', '↓'], 'Shift'),
    { what: 'tap the tempo', caps: [{ label: 'left of 1' }] }, row('let the filter and the pitch go', 'Esc'),
  ] },
  { title: 'Notes', keys: [...NOTES, row('write what you play', 'F6'), row('a new clip in an empty pad', 'Insert')] },
  { title: 'The set', keys: [row('record the set, end it', 'F4'), row('the instrument, shown or folded', 'F7')] },
];
const SCENES: ShortcutGroup = { title: 'Scenes', note: 'After a click in the list of scenes, or with a click here', keys: [
  row('play from the scene', 'Shift+Enter', '', 'scenes'), row('choose a pattern', 'Enter', '', 'scenes'), row('a new scene', 'Insert', '', 'scenes'), row('duplicate the scene', 'Ctrl+D', '', 'scenes'),
  row('delete the scene', 'Ctrl+Delete', '', 'scenes'), row('move the scene', ['↑', '↓'], 'Alt', 'scenes'), row('the pattern a semitone up / down', ['+', '−'], '', 'scenes'),
  row('take the pattern out', 'Delete', '', 'scenes'), row('rename the scene', 'F2', '', 'scenes'),
] };

/** The shortcuts of a view, with those that are the same in all three last. `channels`: the song's, the samples' too. */
export function shortcutsOf(view: TrkView, channels: number): ShortcutGroup[] {
  return [
    ...(view === 'edit' ? [...EDIT, SCENES] : view === 'roll' ? [...ROLL, SCENES] : LIVE),
    { title: 'Channels', keys: [digits('mute a channel', 'Shift', channels), digits('hear only that one; again: all', 'Ctrl', channels)] },
    { title: 'Song', keys: [
      row('the next / previous view', ['F3', 'Shift+F3']), row('the metronome, on or off', 'F9'), row('undo / redo', ['Ctrl+Z', 'Ctrl+Y']), row('open', 'Ctrl+O'), row('save', 'Ctrl+S'), row('save as', 'Ctrl+Shift+S'), row('export', 'Ctrl+E'),
    ] },
  ];
}

/** a key and those held with it, in words: Ctrl+↑ */
export const comboOf = (s: Shortcut, c: Cap): string => (s.with ? `${s.with}+${c.label}` : c.label);
