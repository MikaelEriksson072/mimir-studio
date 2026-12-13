/* Keys and joystick to a C64 Ultimate (spec 13.2k): what the device's `machine:input` call takes, made from the PC's
 * keys. The call (POST /v1/machine:input, a JSON body `{ events: [...] }`; an Ultimate 64 or a Commodore 64 Ultimate
 * with firmware from June 2026 on) holds keys of the C64's keyboard matrix and a joystick's switches down until they
 * are released: a key is named (`return`, `a`, `left_shift`, `run_stop` …), a joystick's switch too (`up`, `down`,
 * `left`, `right`, `fire`) with its port. RESTORE is no key of the matrix: it can only be tapped. A reset of the C64
 * lets go of everything. Pure: the events are made here, sent by node/ultimate.ts.
 *
 * A device whose firmware has no such call takes what is typed through the KERNAL's keyboard buffer instead
 * (ultimateKeyCode: the PETSCII code a key types), which a program that reads the keyboard itself does not see, and
 * no joystick at all. */
import { C64_KEYS, type C64Key } from './asm-c64';
import { ultimateKeys } from './ultimate';

/** the device's name of each key of the C64's matrix, by where it is in it (C64_KEYS has the same two numbers) */
export const ULTIMATE_KEY_NAMES: readonly (readonly string[])[] = [
  ['inst_del', 'return', 'cursor_left_right', 'f7', 'f1', 'f3', 'f5', 'cursor_up_down'],
  ['3', 'w', 'a', '4', 'z', 's', 'e', 'left_shift'],
  ['5', 'r', 'd', '6', 'c', 'f', 't', 'x'],
  ['7', 'y', 'g', '8', 'b', 'h', 'u', 'v'],
  ['9', 'i', 'j', '0', 'm', 'k', 'o', 'n'],
  ['plus', 'p', 'l', 'minus', 'period', 'colon', 'at', 'comma'],
  ['pound', 'star', 'semicolon', 'clr_home', 'right_shift', 'equals', 'arrow_up', 'slash'],
  ['1', 'arrow_left', 'ctrl', '2', 'space', 'commodore', 'q', 'run_stop'],
];
/** every key the device knows by name: the matrix's 64 and RESTORE */
export const ULTIMATE_KEYS: readonly string[] = [...ULTIMATE_KEY_NAMES.flat(), 'restore'];
/** a joystick's switches, by their bit in Mimir's own joystick byte (bit 0 up, 1 down, 2 left, 3 right, 4 fire) */
export const ULTIMATE_JOY_NAMES: readonly string[] = ['up', 'down', 'left', 'right', 'fire'];
/** the switches the device knows: the five, and the second and third fire buttons of some joysticks */
export const ULTIMATE_JOY_INPUTS: readonly string[] = [...ULTIMATE_JOY_NAMES, 'fire2', 'fire3'];

/** the device's name of a key of the matrix (a pair of C64_KEYS) */
export const ultimateKeyName = (k: readonly [number, number]): string => ULTIMATE_KEY_NAMES[k[0] & 7][k[1] & 7];

export type UltimateTransition = 'press' | 'release' | 'tap';
/** one event of `machine:input` */
export type UltimateInputEvent =
  | { kind: 'keyboard'; inputs: string[]; transition: UltimateTransition }
  | { kind: 'joystick'; port: 1 | 2; inputs: string[]; transition: UltimateTransition }
  | { kind: 'release_all' };
/** what the device holds down after a call: the keys, and each port's switches */
export interface UltimateInputState { keys: string[]; joy: [string[], string[]] }

/** at most this many keys in one keyboard event, and events in one call */
export const ULTIMATE_INPUT_KEYS = 8, ULTIMATE_INPUT_EVENTS = 64;

const parts = <T>(all: T[], n: number): T[][] => { const out: T[][] = []; for (let i = 0; i < all.length; i += n) out.push(all.slice(i, i + n)); return out; };

/** The events that take the device from the keys `was` held down to the keys `now`: those let go released first,
 *  then the new ones pressed (a key held in both is left alone, so a key held down sends nothing more). */
export function ultimateKeyEvents(was: readonly string[], now: readonly string[]): UltimateInputEvent[] {
  const a = new Set(was), b = new Set(now);
  const up = [...a].filter((k) => !b.has(k)), down = [...b].filter((k) => !a.has(k));
  return [
    ...parts(up, ULTIMATE_INPUT_KEYS).map((inputs): UltimateInputEvent => ({ kind: 'keyboard', inputs, transition: 'release' })),
    ...parts(down, ULTIMATE_INPUT_KEYS).map((inputs): UltimateInputEvent => ({ kind: 'keyboard', inputs, transition: 'press' })),
  ];
}

/** The events that take the joystick in `port` from the switches `was` to `now` (Mimir's joystick byte: bit 0 up,
 *  1 down, 2 left, 3 right, 4 fire). */
export function ultimateJoyEvents(port: 1 | 2, was: number, now: number): UltimateInputEvent[] {
  const of = (bits: number) => ULTIMATE_JOY_NAMES.filter((_, i) => bits & (1 << i));
  const up = of(was & ~now), down = of(now & ~was);
  return [
    ...(up.length ? [{ kind: 'joystick', port, inputs: up, transition: 'release' } as const] : []),
    ...(down.length ? [{ kind: 'joystick', port, inputs: down, transition: 'press' } as const] : []),
  ];
}

/** the names of the keys a PC's keys held down hold on the C64 (what c64Held gives of them) */
export const ultimateKeysHeld = (held: readonly (readonly [number, number])[]): string[] => [...new Set(held.map(ultimateKeyName))];

/** what the device answered to a call of `machine:input`: the keys and switches it holds now */
export function ultimateInputOf(answer: unknown): UltimateInputState {
  const o = (answer && typeof answer === 'object' ? answer : {}) as { keyboard?: { inputs?: unknown }; joysticks?: unknown };
  const names = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const joy: [string[], string[]] = [[], []];
  if (Array.isArray(o.joysticks)) for (const j of o.joysticks as { port?: unknown; inputs?: unknown }[]) if (j && (j.port === 1 || j.port === 2)) joy[j.port - 1] = names(j.inputs);
  return { keys: names(o.keyboard?.inputs), joy };
}

/**
 * The PETSCII code a key of the PC's keyboard types on the C64 through the KERNAL's keyboard buffer (a device with
 * no `machine:input`): RETURN, DEL and INST, HOME and CLR (Shift), the cursor keys, F1-F8, RUN/STOP's code 3 (Esc),
 * and the characters the C64 has. null: nothing to type (Shift, Ctrl and Alt alone, a key the C64 has not).
 */
export function ultimateKeyCode(code: string, key: string, shift = false): number | null {
  switch (code) {
    case 'Enter': case 'NumpadEnter': return shift ? 0x8d : 13;
    case 'Backspace': case 'Delete': return shift ? 0x94 : 0x14;
    case 'Insert': return 0x94;
    case 'Home': return shift ? 0x93 : 0x13;
    case 'Escape': return 3;
    case 'ArrowRight': return 0x1d;
    case 'ArrowLeft': return 0x9d;
    case 'ArrowDown': return 0x11;
    case 'ArrowUp': return 0x91;
    case 'F1': return 0x85; case 'F3': return 0x86; case 'F5': return 0x87; case 'F7': return 0x88;
    case 'F2': return 0x89; case 'F4': return 0x8a; case 'F6': return 0x8b; case 'F8': return 0x8c;
    case 'Space': return 0x20;
  }
  if ([...key].length !== 1) return null;
  const k = ultimateKeys(key === '^' ? '↑' : key);
  return k.not == null && k.keys.length === 1 ? k.keys[0] : null;
}

/** the PC's keys that are a joystick's switches when one is chosen, as on Mimir's own C64 screen: the arrow keys (and
 *  8 2 4 6 of the number pad) its directions, Right Ctrl and the number pad's 0 its fire button */
export const ULTIMATE_JOY_KEYS: Readonly<Record<string, number>> = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 4, ArrowRight: 8, ControlRight: 16, Numpad8: 1, Numpad2: 2, Numpad4: 4, Numpad6: 8, Numpad0: 16 };

export type { C64Key };
export { C64_KEYS };
