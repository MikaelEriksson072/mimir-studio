/* The .sid file (c64/psid.ts): all its header says read and written, version 1 to 4, and what is damaged. */
import { describe, expect, it } from 'vitest';
import { isPsidAddress, makePsid, parsePsid, psidFile, psidText, type PsidFile } from '../src/c64/psid';

const data = Uint8Array.from([0x4c, 0x06, 0x10, 0x4c, 0x07, 0x10, 0x60, 0x60]);
const base: PsidFile = { data, load: 0x1000, init: 0x1000, play: 0x1003, title: 'Tune', author: 'Someone', released: '2026 Me' };
const file = (o: Partial<PsidFile> = {}) => psidFile({ ...base, ...o });
/** a file with bytes of it changed */
const patched = (f: Uint8Array, at: number, ...v: number[]) => { const b = f.slice(); b.set(v, at); return b; };

describe('the .sid file', () => {
  it('writes what makePsid always has: the same bytes', () => {
    const f = makePsid(Uint8Array.from([0x60]), 0x1234, 0x1235, 0x1236, 'A name \xe5', false, 2, 7);
    const head = new Uint8Array(0x7f);
    const put = (o: number, s: string) => { for (let i = 0; i < s.length; i++) head[o + i] = s.charCodeAt(i); };
    put(0, 'PSID'); head.set([0, 2, 0, 0x7c, 0, 0, 0x12, 0x35, 0x12, 0x36, 0, 7, 0, 3], 4);
    put(0x16, 'A name e'); put(0x36, '<?>'); put(0x56, 'Ripped with Mimir Studio');
    head.set([0, 0x14], 0x76); head.set([0x34, 0x12, 0x60], 0x7c);
    expect([...f]).toEqual([...head]);
    expect(parsePsid(f)).toMatchObject({ version: 2, clock: 'pal', sids: [{ address: 0xd400, model: 6581 }], speed: 0, mus: false, basic: false });
  });

  it('is read back as it was written, version 2 with one SID, 3 with two and 4 with three', () => {
    const one = file({ songs: 5, startSong: 2, speed: 0x80000002, clock: 'ntsc', sids: [{ address: 0xd400, model: 8580 }], startPage: 0x20, pageLength: 0x10 });
    expect([...one.subarray(4, 8)]).toEqual([0, 2, 0, 0x7c]);
    const p = parsePsid(one);
    expect(p).toMatchObject({ version: 2, location: 0x1000, init: 0x1000, play: 0x1003, size: 8, songs: 5, startSong: 2, name: 'Tune', author: 'Someone', released: '2026 Me', rsid: false,
      speed: 0x80000002, clock: 'ntsc', startPage: 0x20, pageLength: 0x10, sids: [{ address: 0xd400, model: 8580 }] });
    expect([...p.data]).toEqual([...data]);
    const two = file({ clock: 'both', sids: [{ address: 0xd400, model: 6581 }, { address: 0xd420, model: 8580 }] });
    expect([two[5], two[0x7a], two[0x7b]]).toEqual([3, 0x42, 0]);
    expect(parsePsid(two)).toMatchObject({ version: 3, clock: 'both', sids: [{ address: 0xd400, model: 6581 }, { address: 0xd420, model: 8580 }] });
    const three = file({ sids: [{ address: 0xd400, model: 'both' }, { address: 0xde00 }, { address: 0xdfe0, model: 6581 }] });
    expect([three[5], three[0x7a], three[0x7b]]).toEqual([4, 0xe0, 0xfe]);
    expect(parsePsid(three)).toMatchObject({ version: 4, clock: 'unknown', sids: [{ address: 0xd400, model: 'both' }, { address: 0xde00, model: 'unknown' }, { address: 0xdfe0, model: 6581 }] });
  });

  it('says of each song whether CIA 1\'s timer calls play: the songs after the 32nd as that one, an RSID\'s never', () => {
    const p = parsePsid(file({ songs: 40, speed: 0x80000002 }));
    expect([0, 1, 2, 30, 31, 32, 39].map(p.cia)).toEqual([false, true, false, false, true, true, true]);
    expect(parsePsid(file({ songs: 40, speed: 1 })).cia(39)).toBe(false);
    const r = psidFile({ ...base, play: 0, rsid: true, speed: 0xffffffff });
    expect(parsePsid(r)).toMatchObject({ rsid: true, speed: 0, play: 0 });
    expect(parsePsid(patched(r, 0x12, 0xff, 0xff, 0xff, 0xff)).cia(0)).toBe(false);
    // (what is read can be sent to a worker, and is copied, as numbers alone)
    expect(Object.keys(p)).not.toContain('cia');
    expect(structuredClone(p).speed).toBe(0x80000002);
  });

  it('has its texts in Windows-1252, all 32 bytes of them', () => {
    const p = parsePsid(file({ title: 'Åäö – “Ünïcode” €', author: 'x'.repeat(40), released: '12345678901234567890123456789012' }));
    expect(p.name).toBe('Åäö – “Ünïcode” €');
    expect(p.author).toBe('x'.repeat(32));
    expect(p.released).toBe('12345678901234567890123456789012');
    expect([...psidText('Å–€\u0301')]).toEqual([0xc5, 0x96, 0x80, 0x3f]);
    // a letter that is not there: without its accent, else ?
    expect(parsePsid(file({ title: 'ğ ř 音 🎵\n' })).name).toBe('g r ? ??');
  });

  it('reads version 1: no flags, its data from $76, its load address in the header', () => {
    const v2 = file({ songs: 2, speed: 2, clock: 'pal', sids: [{ address: 0xd400, model: 6581 }] });
    const v1 = new Uint8Array(0x76 + data.length);
    v1.set(v2.subarray(0, 0x76)); v1.set([0, 1, 0, 0x76, 0x10, 0x00], 4); v1.set(data, 0x76);
    const p = parsePsid(v1);
    expect(p).toMatchObject({ version: 1, location: 0x1000, size: 8, flags: 0, clock: 'unknown', mus: false, startPage: 0, sids: [{ address: 0xd400, model: 'unknown' }] });
    expect([...p.data]).toEqual([...data]);
    expect([p.cia(0), p.cia(1)]).toEqual([false, true]);
    // a tune of a few bytes is a whole file too
    expect(parsePsid(v1.subarray(0, 0x77)).size).toBe(1);
  });

  it('reads the flags: a .mus song, an RSID\'s BASIC program, init 0 as the load address', () => {
    expect(parsePsid(patched(file(), 0x77, 1))).toMatchObject({ mus: true, basic: false });
    // (the same bit of a PSID says something else: it plays on a PlaySID alone)
    expect(parsePsid(patched(file(), 0x77, 2))).toMatchObject({ basic: false, flags: 2 });
    const r = patched(psidFile({ ...base, init: 0, play: 0, rsid: true }), 0x77, 2);
    expect(parsePsid(r)).toMatchObject({ basic: true, init: 0x1000 });
  });

  it('takes no SID at an address that is none, nor in a version that has none', () => {
    const f = file({ sids: [{ address: 0xd400 }, { address: 0xd420 }, { address: 0xd440 }] });
    const sids = (b: Uint8Array) => parsePsid(b).sids.map(s => s.address);
    expect(sids(f)).toEqual([0xd400, 0xd420, 0xd440]);
    expect(sids(patched(f, 5, 3))).toEqual([0xd400, 0xd420]);
    expect(sids(patched(f, 5, 2))).toEqual([0xd400]);
    // $00, odd, under $42, $80-$df; the third where the second is
    for (const bad of [0x00, 0x43, 0x40, 0x80, 0xc0, 0xff]) expect(sids(patched(f, 0x7a, bad))).toEqual([0xd400, 0xd440]);
    expect(sids(patched(f, 0x7b, 0x42))).toEqual([0xd400, 0xd420]);
    expect([0xd420, 0xd7e0, 0xde00, 0xdfe0].map(isPsidAddress)).toEqual([true, true, true, true]);
    expect([0xd400, 0xd410, 0xd800, 0xdd00, 0xe000].map(isPsidAddress)).toEqual([false, false, false, false, false]);
  });

  it('says what is wrong with a file that is damaged or none', () => {
    expect(() => parsePsid(new Uint8Array(0))).toThrow('not a PSID/RSID file');
    expect(() => parsePsid(new Uint8Array(200))).toThrow('not a PSID/RSID file');
    expect(() => parsePsid(file().subarray(0, 0x70))).toThrow('not a PSID/RSID file');
    expect(() => parsePsid(file().subarray(0, 0x7c))).toThrow(/cut short/);
    expect(() => parsePsid(patched(file(), 6, 0xff, 0xff))).toThrow(/cut short/);
    // (with its load address in the header, or with that alone in front of no bytes)
    expect(() => parsePsid(patched(file(), 6, 0xff, 0xff, 0x10, 0x00))).toThrow(/cut short/);
    expect(() => parsePsid(file().subarray(0, 0x7e))).toThrow(/cut short/);
    expect(parsePsid(file().subarray(0, 0x7f)).size).toBe(1);
    expect(() => parsePsid(patched(file(), 6, 0, 0))).toThrow(/damaged/);
  });

  it('writes no file a player could not read', () => {
    const no = (o: Partial<PsidFile>) => expect(() => file(o));
    no({ data: new Uint8Array(0) }).toThrow(/there are none/);
    no({ load: 0xfffc }).toThrow(/past \$ffff/);
    no({ init: 0x10000 }).toThrow(/init is no address/);
    no({ rsid: true }).toThrow(/an RSID has no play/);
    no({ rsid: true, play: 0, load: 0x0400 }).toThrow(/\$07e8/);
    for (const [load, init] of [[0xa000, 0xa000], [0xe000, 0], [0x1000, 0x1008], [0x1000, 0x0fff]]) no({ rsid: true, play: 0, load, init }).toThrow(/an RSID's init is in its bytes/);
    expect(parsePsid(file({ rsid: true, play: 0, load: 0xc000, init: 0xc007 })).init).toBe(0xc007);
    no({ songs: 257 }).toThrow(/1 to 256 songs/);
    no({ songs: 2, startSong: 3 }).toThrow(/one of its 2/);
    no({ sids: [{ address: 0xd420 }] }).toThrow(/at \$d400/);
    no({ sids: [{ address: 0xd400 }, { address: 0xd800 }] }).toThrow(/cannot be at \$d800/);
    no({ sids: [{ address: 0xd400 }, { address: 0xd420 }, { address: 0xd420 }] }).toThrow(/two SIDs are at \$d420/);
    no({ sids: [0xd400, 0xd420, 0xd440, 0xd460].map(address => ({ address })) }).toThrow(/three SIDs at most/);
  });
});
