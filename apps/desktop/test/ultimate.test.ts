/* The C64 Ultimate (spec 13.2i), the desktop's side: what is typed in the window's address and byte fields, and
 * what the main process takes over ultimate:call. */
import { describe, expect, it } from 'vitest';
import { ultimateSchema } from '../electron/main/schemas';
import { typedAddress, typedBytes } from '../src/lib/ultimate-typed';

describe('the C64 Ultimate window\'s fields', () => {
  it('reads an address in hex, with $ or 0x or bare, and in decimal with + or five digits', () => {
    expect(typedAddress('$0801')).toBe(0x0801);
    expect(typedAddress(' c000 ')).toBe(0xc000);
    expect(typedAddress('0xD020')).toBe(0xd020);
    expect(typedAddress('d')).toBe(0x0d);
    expect(typedAddress('+2061')).toBe(2061);
    expect(typedAddress('#53280')).toBe(53280);
    expect(typedAddress('49152')).toBe(49152);
    // four digits are hex, as everywhere in the app
    expect(typedAddress('2061')).toBe(0x2061);
  });
  it('refuses what is no address, or one past $ffff', () => {
    for (const t of ['', 'start', '$10000', '+65536', '99999', '$-1', '08 01']) expect(typedAddress(t), t).toBeNull();
  });
  it('reads bytes in hex, two digits each, with spaces, commas, $ and 0x between', () => {
    expect([...typedBytes('a9 00')!]).toEqual([0xa9, 0x00]);
    expect([...typedBytes('$a9,$00, $8D 20 d0')!]).toEqual([0xa9, 0x00, 0x8d, 0x20, 0xd0]);
    expect([...typedBytes('0x4c0xe20xfc')!]).toEqual([0x4c, 0xe2, 0xfc]);
    expect([...typedBytes('EAEAEA')!]).toEqual([0xea, 0xea, 0xea]);
  });
  it('refuses half a byte, other letters and nothing', () => {
    for (const t of ['', '  ', 'a', 'a9 0', 'zz', 'lda #0']) expect(typedBytes(t), t).toBeNull();
  });
});

describe('ultimate:call', () => {
  const ok = (v: unknown) => ultimateSchema.safeParse(v).success;
  it('takes the calls the window makes', () => {
    expect(ok({ op: 'info' })).toBe(true);
    expect(ok({ op: 'info', host: '192.168.1.64', password: 'x' })).toBe(true);
    expect(ok({ op: 'find' })).toBe(true);
    expect(ok({ op: 'machine', cmd: 'reset' })).toBe(true);
    expect(ok({ op: 'drive', drive: 'a', cmd: 'eject' })).toBe(true);
    expect(ok({ op: 'read', from: 0x0801, to: 0xcfff, pause: true })).toBe(true);
    expect(ok({ op: 'write', parts: [{ address: 0xd020, bytes: new Uint8Array([0]) }] })).toBe(true);
    expect(ok({ op: 'type', text: 'load"$",8\n' })).toBe(true);
    expect(ok({ op: 'mount', drive: 'b', image: new Uint8Array(174848), type: 'd64' })).toBe(true);
    expect(ok({ op: 'play', kind: 'sid', file: new Uint8Array(200), song: 2 })).toBe(true);
    expect(ok({ op: 'start', start: { prg: new Uint8Array([1, 8, 0x60]), run: true } })).toBe(true);
    // its picture and sound watched (13.2j), and the watching ended
    expect(ok({ op: 'watch', video: true, audio: true })).toBe(true);
    expect(ok({ op: 'watch', video: false, audio: false })).toBe(true);
    // the picture drawn from the C64's memory, so many times a second, with a character ROM
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 2, chars: new Uint8Array(0x1000) } })).toBe(true);
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 5 } })).toBe(true);
    // keys and joystick (13.2k): the device's own names only
    expect(ok({ op: 'input', events: [{ kind: 'keyboard', inputs: ['left_shift', 'a'], transition: 'press' }, { kind: 'joystick', port: 2, inputs: ['up', 'fire'], transition: 'release' }, { kind: 'release_all' }] })).toBe(true);
    expect(ok({ op: 'input', events: [{ kind: 'keyboard', inputs: ['restore'], transition: 'tap' }] })).toBe(true);
    expect(ok({ op: 'input', events: [{ kind: 'keyboard', inputs: ['hyper'], transition: 'press' }] })).toBe(false);
    expect(ok({ op: 'input', events: [{ kind: 'joystick', port: 3, inputs: ['up'], transition: 'press' }] })).toBe(false);
    expect(ok({ op: 'input', events: [] })).toBe(false);
    expect(ok({ op: 'key', codes: [0x41, 13] })).toBe(true);
    expect(ok({ op: 'key', codes: [300] })).toBe(false);
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 25 } })).toBe(true);
    // (0: one picture, when it is asked for)
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 0 } })).toBe(true);
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 500 } })).toBe(false);
    expect(ok({ op: 'watch', video: false, audio: false, memory: { rate: 2, chars: new Uint8Array(100) } })).toBe(false);
  });
  it('refuses what is no call: another op, a command the device has not, an address past $ffff, more fields', () => {
    expect(ok({ op: 'format' })).toBe(false);
    expect(ok({ op: 'machine', cmd: 'flash' })).toBe(false);
    expect(ok({ op: 'drive', drive: 'c', cmd: 'eject' })).toBe(false);
    expect(ok({ op: 'read', from: 0, to: 0x10000 })).toBe(false);
    expect(ok({ op: 'write', parts: [] })).toBe(false);
    expect(ok({ op: 'write', parts: [{ address: 0xd020, bytes: [0] }] })).toBe(false);
    expect(ok({ op: 'type', text: '' })).toBe(false);
    expect(ok({ op: 'mount', drive: 'a', image: new Uint8Array(10), type: 'tap' })).toBe(false);
    expect(ok({ op: 'find', url: 'http://example.com/' })).toBe(false);
    // where the streams go is this computer, never an address the window gives
    expect(ok({ op: 'watch', video: true, audio: true, ip: '10.0.0.9' })).toBe(false);
    expect(ok({ op: 'watch', video: true })).toBe(false);
    expect(ok(undefined)).toBe(false);
  });
});
