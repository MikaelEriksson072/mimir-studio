// Keys and joystick to a C64 Ultimate (spec 13.2k): the events made of the PC's keys, and the call that sends them,
// against the tests' made device (machine:input as the firmware's route_input.cc has it).
import { afterEach, describe, expect, it } from 'vitest';
import {
  C64_KEYS, c64Held, c64Key, ULTIMATE_KEYS, ULTIMATE_KEY_NAMES, ultimateInputOf, ultimateJoyEvents, ultimateKeyCode, ultimateKeyEvents, ultimateKeyName,
  ultimateKeysHeld,
} from '../src';
import { Ultimate, UltimateError } from '../src/node';
import { fakeUltimate, type FakeUltimate } from './helpers/fake-ultimate';

/** the device's names of the C64 keys the PC's keys held (code, key) hold down */
const held = (...keys: [string, string][]) => ultimateKeysHeld(c64Held(keys.map(([code, key]) => ({ code, key: c64Key(code, key)! }))));

describe('the device\'s names of the C64\'s keys', () => {
  it('has a name for each of the matrix\'s 64 keys, where Mimir\'s own C64 has the key', () => {
    expect(ULTIMATE_KEY_NAMES.flat()).toHaveLength(64);
    expect(new Set(ULTIMATE_KEYS).size).toBe(65);
    // as the firmware's table (input_api.h): name, row, col
    for (const [name, a, b] of [['inst_del', 0, 0], ['return', 0, 1], ['left_shift', 1, 7], ['a', 1, 2], ['space', 7, 4], ['run_stop', 7, 7], ['commodore', 7, 5], ['clr_home', 6, 3], ['pound', 6, 0], ['cursor_up_down', 0, 7]] as const) {
      expect(ULTIMATE_KEY_NAMES[a][b]).toBe(name);
    }
    expect(ultimateKeyName(C64_KEYS.RETURN)).toBe('return');
    expect(ultimateKeyName(C64_KEYS.STOP)).toBe('run_stop');
    expect(ultimateKeyName(C64_KEYS.A)).toBe('a');
    expect(ultimateKeyName(C64_KEYS['↑'])).toBe('arrow_up');
    expect(ultimateKeyName(C64_KEYS.CBM)).toBe('commodore');
  });

  it('names what the PC\'s keys hold down: a letter, a shifted character, a cursor key that is SHIFT and its key', () => {
    expect(held(['KeyA', 'a'])).toEqual(['a']);
    expect(held(['ShiftLeft', 'Shift'], ['KeyA', 'A'])).toEqual(['left_shift', 'a']);
    // " is SHIFT and 2 on the C64, whatever the PC's Shift keys do
    expect(held(['ShiftLeft', 'Shift'], ['Digit2', '"']).sort()).toEqual(['2', 'left_shift']);
    expect(held(['ArrowLeft', 'ArrowLeft']).sort()).toEqual(['cursor_left_right', 'left_shift']);
    expect(held(['ArrowDown', 'ArrowDown'])).toEqual(['cursor_up_down']);
    expect(held(['Escape', 'Escape'])).toEqual(['run_stop']);
    expect(held(['F2', 'F2']).sort()).toEqual(['f1', 'left_shift']);
  });
});

describe('the events of a change', () => {
  it('releases what was let go, then presses what is new, and says nothing of a key still held', () => {
    expect(ultimateKeyEvents([], ['a'])).toEqual([{ kind: 'keyboard', inputs: ['a'], transition: 'press' }]);
    expect(ultimateKeyEvents(['a'], ['a'])).toEqual([]);
    expect(ultimateKeyEvents(['a', 'left_shift'], ['a', 'b'])).toEqual([
      { kind: 'keyboard', inputs: ['left_shift'], transition: 'release' },
      { kind: 'keyboard', inputs: ['b'], transition: 'press' },
    ]);
    // more than eight keys: in events of eight
    const many = 'abcdefghij'.split('');
    expect(ultimateKeyEvents([], many).map((e) => (e.kind === 'keyboard' ? e.inputs.length : 0))).toEqual([8, 2]);
  });

  it('a joystick\'s switches, by Mimir\'s joystick byte', () => {
    expect(ultimateJoyEvents(2, 0, 1 | 16)).toEqual([{ kind: 'joystick', port: 2, inputs: ['up', 'fire'], transition: 'press' }]);
    expect(ultimateJoyEvents(1, 1 | 16, 8 | 16)).toEqual([
      { kind: 'joystick', port: 1, inputs: ['up'], transition: 'release' },
      { kind: 'joystick', port: 1, inputs: ['right'], transition: 'press' },
    ]);
    expect(ultimateJoyEvents(2, 5, 5)).toEqual([]);
  });

  it('reads the device\'s answer', () => {
    expect(ultimateInputOf({ keyboard: { inputs: ['a'] }, joysticks: [{ port: 1, inputs: [] }, { port: 2, inputs: ['fire'] }], mouse: {} })).toEqual({ keys: ['a'], joy: [[], ['fire']] });
    expect(ultimateInputOf(null)).toEqual({ keys: [], joy: [[], []] });
  });
});

describe('a key through the KERNAL\'s keyboard buffer', () => {
  it('gives the PETSCII code a key types, and none for a key that types nothing', () => {
    expect(ultimateKeyCode('KeyA', 'a')).toBe(0x41);
    expect(ultimateKeyCode('KeyA', 'A', true)).toBe(0x41);
    expect(ultimateKeyCode('Digit2', '"', true)).toBe(0x22);
    expect(ultimateKeyCode('Enter', 'Enter')).toBe(13);
    expect(ultimateKeyCode('Backspace', 'Backspace')).toBe(0x14);
    expect(ultimateKeyCode('Home', 'Home')).toBe(0x13);
    expect(ultimateKeyCode('Home', 'Home', true)).toBe(0x93);
    expect([ultimateKeyCode('ArrowUp', 'ArrowUp'), ultimateKeyCode('ArrowDown', 'ArrowDown'), ultimateKeyCode('ArrowLeft', 'ArrowLeft'), ultimateKeyCode('ArrowRight', 'ArrowRight')]).toEqual([0x91, 0x11, 0x9d, 0x1d]);
    expect([ultimateKeyCode('F1', 'F1'), ultimateKeyCode('F2', 'F2'), ultimateKeyCode('F7', 'F7'), ultimateKeyCode('F8', 'F8')]).toEqual([0x85, 0x89, 0x88, 0x8c]);
    expect(ultimateKeyCode('Space', ' ')).toBe(0x20);
    expect(ultimateKeyCode('ShiftLeft', 'Shift')).toBeNull();
    expect(ultimateKeyCode('ControlLeft', 'Control')).toBeNull();
    expect(ultimateKeyCode('BracketLeft', '{')).toBeNull();
  });
});

describe('the call to the device', () => {
  let fake: FakeUltimate | null = null;
  afterEach(async () => { await fake?.close(); fake = null; });

  it('holds keys and a joystick\'s switches down and lets them go, in the order asked', async () => {
    fake = await fakeUltimate();
    const u = new Ultimate({ host: fake.address });
    expect(await u.input(ultimateKeyEvents([], ['left_shift', 'a']))).toEqual({ keys: ['left_shift', 'a'], joy: [[], []] });
    expect(fake.held.keys).toEqual(['left_shift', 'a']);
    // the body is JSON with its type said (the firmware takes no other)
    const call = fake.calls[fake.calls.length - 1];
    expect(`${call.verb} ${call.route}`).toBe('POST machine:input');
    expect(JSON.parse(Buffer.from(call.body).toString('utf8'))).toEqual({ events: [{ kind: 'keyboard', inputs: ['left_shift', 'a'], transition: 'press' }] });
    expect(await u.input([...ultimateKeyEvents(['left_shift', 'a'], ['a']), ...ultimateJoyEvents(2, 0, 4 | 16)])).toEqual({ keys: ['a'], joy: [[], ['left', 'fire']] });
    // RESTORE is tapped, and everything let go at once
    await u.input([{ kind: 'keyboard', inputs: ['restore'], transition: 'tap' }]);
    expect(fake.taps).toEqual(['restore']);
    expect(await u.input([{ kind: 'release_all' }])).toEqual({ keys: [], joy: [[], []] });
    expect(fake.held).toEqual({ keys: [], joy: [[], []] });
    // nothing to say: no call
    const n = fake.calls.length;
    await u.input([]);
    expect(fake.calls.length).toBe(n);
  });

  it('a reset of the C64 lets go of everything', async () => {
    fake = await fakeUltimate();
    const u = new Ultimate({ host: fake.address });
    await u.input(ultimateJoyEvents(2, 0, 16));
    await u.machine('reset');
    expect(fake.held).toEqual({ keys: [], joy: [[], []] });
  });

  it('says in words that a device has no keys or joystick over the network: an older firmware, a 1541 Ultimate', async () => {
    fake = await fakeUltimate();
    fake.noInput = true;
    let e = await new Ultimate({ host: fake.address }).input(ultimateKeyEvents([], ['a'])).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(UltimateError);
    expect((e as UltimateError).kind).toBe('input');
    expect((e as UltimateError).message).toBe(`The C64 Ultimate at ${fake.address} takes no keys or joystick over the network (it said: Unknown route or command: POST machine:input): that needs an Ultimate 64 or a Commodore 64 Ultimate with firmware from June 2026 or later`);
    await fake.close();
    fake = await fakeUltimate({ whole: false });
    e = await new Ultimate({ host: fake.address }).input(ultimateKeyEvents([], ['a'])).catch((x: unknown) => x);
    expect((e as UltimateError).kind).toBe('input');
    expect((e as UltimateError).message).toContain('(it said: Keyboard and joystick injection require Ultimate 64-class hardware.)');
  });

  it('a name the device does not know is its own error, not a missing call', async () => {
    fake = await fakeUltimate();
    const e = await new Ultimate({ host: fake.address }).input([{ kind: 'keyboard', inputs: ['hyper'], transition: 'press' }]).catch((x: unknown) => x);
    expect((e as UltimateError).kind).toBe('refused');
    expect((e as UltimateError).message).toContain('events[0]: `hyper` is not a valid keyboard input.');
    expect(fake.held.keys).toEqual([]);
  });

  it('types codes that are no characters through the keyboard buffer', async () => {
    fake = await fakeUltimate();
    expect(await new Ultimate({ host: fake.address }).typeCodes([0x11, 0x85, 13])).toBe(3);
    expect(fake.typed).toEqual([0x11, 0x85, 13]);
  });
});
