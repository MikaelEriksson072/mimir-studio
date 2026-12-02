/* Disks as Ocean's disk loader has them (spec 13.5q), made for the tests: a boot file over the KERNAL's vectors, a
 * loader file with the check of the protection's sector, the drive code and the part for the stack page, and the game.
 * The files are put together here from the routines the loader is known by (analyze/loaders.ts, c64/ocean-disk.ts),
 * with NOPs between them: they are for the analysis and the reader, not for a C64 to run. */
import { makeD64 } from '../../src';

const sectorsOn = (t: number) => (t <= 17 ? 21 : t <= 24 ? 19 : t <= 30 ? 18 : 17);
/** a sector's number on the disk, from 1/0 */
const index = (t: number, s: number) => { let n = 0; for (let k = 1; k < t; k++) n += sectorsOn(k); return n + s; };
const hex = (s: string): number[] => s.trim().split(/\s+/).map(x => parseInt(x, 16));
const text = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const lo = (a: number) => a & 0xff, hi = (a: number) => a >> 8;

/** how the drive code starts in both versions: the job that reads a sector */
const DRIVE_START = hex('A9 03 85 31 20 0A F5 50 FE B8 AD 01 1C 99 00 03 C8 D0 F4 A0 BA 50 FE B8 AD 01 1C 99 00 01 C8 D0 F4 20 E0 F8');
/** where M-E starts it: the file's first sector from $18/$19, the job $e0 again for each sector */
const DRIVE_ENTRY = hex('20 00 C1 A5 18 A6 19 85 0C 86 0D 8D 00 03 8E 01 03 A9 E0 85 03 A5 03 30 FC C9 02 90 F4 C9 7F F0 03 4C 0A E6 4C 9E C1');
const SEND = {
  1: hex('85 85 2C 00 18 10 FB A9 10 8D 00 18 2C 00 18 30 FB A9 00 06 85 2A 0A 06 85 2A 0A 8D 00 18 A9 0F 8D 00 18 60'),
  2: hex('85 85 86 82 AA 2C 00 18 10 FB A0 10 8C 00 18 29 03 A8 B9 7C 06 2C 00 18 30 FB 8D 00 18 A6 82 A9 0F 8D 00 18 60'),
};
/** where the send routine and the M-E start are in the 256 bytes of each version, and where the drive code ends */
const AT = { 1: { send: 0x86, entry: 0xd5, end: 0xfc }, 2: { send: 0x80, entry: 0xcc, end: 0xf3 } };
const RECEIVE = {
  1: hex('AD 00 DD 0A 08 0A 26 A4 28 26 A4 AD 00 DD 0A 08 0A 26 A4 28 26 A4 AD 00 DD 0A 08 0A 26 A4 28 26 A4 AD 00 DD 0A 08 0A 26 A4 28 26 A4 A5 A4 49 FF 60'),
  2: hex('AD 00 DD 0A 66 A4 0A 66 A4 AD 00 DD 0A 66 A4 0A 66 A4 AD 00 DD 0A 66 A4 0A 66 A4 AD 00 DD 0A 66 A4 0A 66 A4 EE 20 D0 A5 A4 60'),
};

/** the 256 bytes the loader sends to $0600 */
export function oceanDriveCode(version: 1 | 2): Uint8Array {
  const d = new Uint8Array(0x100).fill(0xea), at = AT[version];
  d.set(DRIVE_START);
  d.set(SEND[version], at.send);
  d.set(DRIVE_ENTRY, at.entry);
  d.fill(0, at.end);
  return d;
}

/** the part the loader copies to the stack page: $e7 bytes in the first version (it ends in the jump to the game),
 *  $d8 in the second */
function stackPart(version: 1 | 2, start: number): number[] {
  const n = version === 1 ? 0xe7 : 0xd8, p = new Array<number>(n).fill(0xea);
  const put = (b: number[], at: number) => b.forEach((v, i) => { p[at + i] = v; });
  if (version === 1) {
    put(hex('4C 00 01 20 8B 01 85 AE 20 8B 01 85 AF A5 02 D0 08 A5 C3 85 AE A5 C4 85 AF 60'), 0);
    put(RECEIVE[1], 0x60);
    // … lda $dc0d / lda $dd0d / cld / sei / jmp start
    put([0xad, 0x0d, 0xdc, 0xad, 0x0d, 0xdd, 0xd8, 0x78, 0x4c, lo(start), hi(start)], n - 11);
  } else {
    put(hex('A0 00 A2 04 20 82 01 F0 1B 20 82 01 E0 02 F0 03 20 67 01 60'), 0);
    put(RECEIVE[2], 0x60);
    p[n - 1] = 0x60;
  }
  return p;
}

export interface OceanLoaderFile { load: number; bytes: Uint8Array; drive: number; stack: number }
/**
 * The loader file: its check of the protection's sector (unless `check` is false: a game's own copy of the loader),
 * the names of the files it loads, the drive code, the drive commands, the loop that sends them and the part for the
 * stack page. `drive` and `stack`: where the drive code and that part are in it.
 */
export function oceanLoaderFile(o: { version: 1 | 2; load?: number; loads: string[]; start?: number; check?: boolean; sector?: [number, number] }): OceanLoaderFile {
  const load = o.load ?? (o.version === 1 ? 0x4000 : 0x1000), [ct, cs] = o.sector ?? [22, 10], check = o.check ?? true;
  const build = (at: Record<string, number>): { name: string; b: number[] }[] => {
    const A = (k: string) => at[k] ?? 0;
    const code: number[] = [0x78, 0xa2, 0xff, 0x9a];
    if (check) {
      // … jsr GETIN / cmp #"2" / bne / lda #$30 / sta flag / bne / lda #$37 / sta flag / jmp $0150
      code.push(0x20, 0xe4, 0xff, 0xc9, 0x32, 0xd0, 0x07, 0xa9, 0x30, 0x8d, lo(A('flag')), hi(A('flag')), 0xd0, 0x08, 0xa9, 0x37, 0x8d, lo(A('flag')), hi(A('flag')), 0x4c, 0x50, 0x01);
    }
    o.loads.forEach((n, i) => {
      const a = A('name' + i);
      if (o.version === 1) code.push(0xa9, n.length, 0xa2, lo(a), 0xa0, hi(a), 0x20, 0xbd, 0xff, 0xa0, 0x04, 0xa2, 0x00, 0xa9, 0x00, 0x20, 0xd5, 0xff);
      else code.push(0xa9, n.length, 0x85, 0xb7, 0xa9, 0x08, 0x85, 0xb8, 0x85, 0xba, 0xa9, 0xff, 0x85, 0xb9, 0xa9, lo(a), 0x85, 0xbb, 0xa9, hi(a), 0x85, 0xbc, 0x20, lo(A('send')), hi(A('send')));
    });
    code.push(0x4c, 0x00, 0x01);
    const out = [{ name: 'code', b: code }];
    if (check) out.push({ name: 'cmd', b: [...text('I0:#'), ...text(`U1:2,0,${ct},${cs}`), 0] }, { name: 'flag', b: [0] });
    o.loads.forEach((n, i) => out.push({ name: 'name' + i, b: text(n) }));
    out.push({ name: 'drive', b: [...oceanDriveCode(o.version)] });
    // the first version's LOAD: a name that starts with $ goes to the KERNAL
    if (o.version === 1) out.push({ name: 'hook', b: [...hex('86 C3 84 C4 85 93 A0 00 8C A1 02 8C 15 D0 B1 BB C9 24 D0 03 4C A7 F4'), 0x60] });
    out.push({ name: 'commands', b: [...text('M-WM-E'), AT[o.version].entry, 0x06] });
    // the loop that sends M-W, the address and 32 bytes at a time
    out.push({ name: 'send', b: [0xb9, lo(A('commands')), hi(A('commands')), ...hex('20 DD ED C8 C0 03 D0 F5 A5 05 20 DD ED A5 06 20 DD ED A9 20 20 DD ED'), 0x60] });
    out.push({ name: 'stack', b: stackPart(o.version, o.start ?? 0x080d) });
    return out;
  };
  const place = (chunks: { name: string; b: number[] }[]) => { const at: Record<string, number> = {}; let a = load; for (const c of chunks) { at[c.name] = a; a += c.b.length; } return at; };
  const at = place(build({})), chunks = build(at);
  return { load, bytes: Uint8Array.from(chunks.flatMap(c => c.b)), drive: at.drive, stack: at.stack };
}

/** what a C64 has at $0314-$0333, with CHROUT's vector ($0326) at the boot's own code */
const VECTORS = hex('31 EA 66 FE 47 FE 4A F3 91 F2 0E F2 50 F2 33 F3 57 F1 63 03 ED F6 3E F1 2F F3 66 FE A5 F4 ED F5');
/** The boot file: it loads from $0316 (the first version's from $0314) over the vectors, and its code at $0363 puts
 *  CHROUT back and loads the file `loads` with the KERNAL, then jumps to it at `to`. */
export function oceanBoot(o: { version: 1 | 2; loads: string; to: number }): { load: number; bytes: Uint8Array } {
  const load = o.version === 1 ? 0x0314 : 0x0316, b = new Uint8Array(0x03ff - load).fill(o.version === 1 ? 0x00 : 0xff);
  b.set(VECTORS.slice(load - 0x0314), 0);
  // sei / lda #$37 / sta $01 / CHROUT back to $f1ca / lda #0 / sta $9d / cli / SETLFS 1,8,$ff / SETNAM / LOAD / jmp
  const code = (name: number) => [...hex('78 A9 37 85 01 A9 F1 8D 27 03 A9 CA 8D 26 03 A9 00 85 9D 58 A9 01 A2 08 A0 FF 20 BA FF'), 0xa9, o.loads.length, 0xa2, lo(name), 0xa0, hi(name), 0x20, 0xbd, 0xff, ...hex('A0 04 A2 00 A9 00 20 D5 FF'), 0x4c, lo(o.to), hi(o.to)];
  const name = 0x0363 + code(0).length;
  b.set(code(name), 0x0363 - load);
  b.set(text(o.loads), name - load);
  return { load, bytes: b };
}

const prg = (load: number, bytes: Uint8Array): Uint8Array => { const d = new Uint8Array(bytes.length + 2); d[0] = lo(load); d[1] = hi(load); d.set(bytes, 2); return d; };

/**
 * A disk with the loader: the boot LOADER, the loader file "F", the game (`game`: a PRG with its load address; the
 * first version starts it at `start`), and for the second version a picture first and, with `copy`, a file "LAY" that
 * keeps the loader for the game's levels. `error`: the D64 error byte of the protection's sector 22/10 (5: a data
 * checksum error, DOS error 23; 1: none); null: an image with no error bytes.
 */
export function oceanD64(o: { version: 1 | 2; game: Uint8Array; start?: number; error?: number | null; copy?: boolean; boot?: boolean; name?: string }): Uint8Array {
  const loads = o.version === 1 ? ['GAME'] : ['PICCY', 'GAME'];
  const f = oceanLoaderFile({ version: o.version, loads, start: o.start });
  const files: { name: string; data: Uint8Array }[] = [];
  if (o.boot ?? true) { const b = oceanBoot({ version: o.version, loads: 'F', to: f.load }); files.push({ name: 'LOADER', data: prg(b.load, b.bytes) }); }
  files.push({ name: 'F', data: prg(f.load, f.bytes) });
  if (o.version === 2) files.push({ name: 'PICCY', data: prg(0x4000, new Uint8Array(0x400).fill(0x0e)) });
  files.push({ name: 'GAME', data: o.game });
  if (o.copy) { const c = oceanLoaderFile({ version: 2, load: 0x4400, loads: ['A'], check: false }); files.push({ name: 'LAY', data: prg(c.load, c.bytes) }); }
  const d64 = makeD64({ name: o.name ?? 'OCEAN DEMO', id: 'OC', files });
  const error = o.error === undefined ? 5 : o.error;
  if (error == null) return d64;
  const total = index(36, 0), out = new Uint8Array(total * 257);
  out.set(d64);
  out.fill(1, total * 256);
  out[total * 256 + index(22, 10)] = error;
  return out;
}
