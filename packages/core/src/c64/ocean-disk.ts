/* Ocean's disk loader (Ocean and Imagine, 1987-89), read from the disk (spec 13.5q).
 *
 * The disk's files are in its directory, and the loader loads them by name: there is nothing on the disk that the
 * directory does not show. What a disk has of its own is the way it starts and its copy protection:
 *
 * - The boot file LOADER (1 block) loads over the KERNAL's vectors ($0314 or $0316 on) and starts through CHROUT's
 *   vector ($0326 -> $0363) as LOAD prints. It puts CHROUT back and loads the loader file ("F", "Z") with the KERNAL.
 * - The loader file opens buffer channel 2 and sends U1:2,0,22,10: the DOS reads sector 22/10, which has a read error
 *   on the original. An answer on the command channel that starts with "2" (20 to 29) lets the loader store what it
 *   loads with all of the RAM in ($30); anything else (00, OK on a copy) sends it into the stack page at $0150, in the
 *   middle of an instruction.
 * - A file is opened by its name, so that the DOS finds its first sector (left at $18/$19 in the drive). The drive
 *   code, 256 bytes sent to $0600 with M-W and started with M-E, reads each sector of the chain (the DOS finds the
 *   header and decodes the GCR bytes it read) and sends all 256 bytes, the link first: a track of 0 ends the file, and
 *   the sector byte is then the number of the last byte. The C64 gets two bits at a time from code in the stack page.
 * - The first version (Mag Max, Top Gun) puts itself in the LOAD vector at $0330 and loads the game with the KERNAL's
 *   LOAD; the second (Rastan, Typhoon) loads a picture and the game itself, and the games keep the loader for their
 *   levels ("DAVE'S ROUTINES", "LAY"). The Untouchables has the second version in its boot file, with no loader file
 *   and no check there.
 *
 * Not read here: the disks of 1990-92 (The Addams Family, Hook, Terminator 2), which have the same boot and check and
 * another loader after them; and a disk with only the first version's drive code and routines, which other
 * publishers' loaders have too (Firebird's turbo, Heartland).
 */
import { diskSectors, parseD64, readD64File, sectorOffset, sectorsOnTrack, type D64File } from './d64';

/** A file of the disk with the loader's code, as the directory has it. */
export interface OceanDiskFile { name: string; track: number; sector: number; blocks: number; load: number; end: number }

export interface OceanDisk {
  summary: string;
  /** 1: the loader of 1987 (in the LOAD vector, bytes sent inverted); 2: of 1988-89 (bit pairs from a table) */
  version: 1 | 2;
  /** the boot file, which loads over the vectors: where CHROUT's vector starts it, and the file it loads; null when
   *  the disk has none (a copy started another way) */
  boot: (OceanDiskFile & { start: number; loads: string | null }) | null;
  /** the file with the loader: the one the boot loads, or the boot itself (The Untouchables) */
  loader: OceanDiskFile;
  /** where the drive code runs in the 1541 and where M-E starts it */
  drive: { at: number; start: number | null };
  /** the sector the copy protection has the DOS read, the DOS error the image has there (0: it reads), and whether
   *  the loader goes on with that (an answer from 20 to 29); null: this loader has no check */
  check: { track: number; sector: number; error: number; passes: boolean } | null;
  /** the files the loader file loads when it has started, by name, and whether the directory has them */
  loads: { name: string; found: boolean }[];
  /** where the first version starts the game after its load */
  start: number | null;
  /** other files that keep the loader's code (a game's own copy, for its levels) */
  copies: string[];
}

type Pattern = (number | null)[];
const pat = (s: string): Pattern => s.trim().split(/\s+/).map(t => (t === '..' ? null : parseInt(t, 16)));
const BOOT = pat('78 A9 37 85 01 A9 F1 8D 27 03 A9 CA 8D 26 03 A9 00 85 9D 58');
const CHECK = pat('C9 32 D0 07 A9 30 8D .. .. D0 08 A9 37 8D .. .. 4C 50 01');
const DRIVE = pat('A9 03 85 31 20 0A F5 50 FE B8 AD 01 1C 99 00 03 C8 D0 F4 A0 BA 50 FE B8 AD 01 1C 99 00 01 C8 D0 F4 20 E0 F8');
const SEND2 = pat('2C 00 18 10 FB A0 10 8C 00 18 29 03 A8 B9 .. .. 2C 00 18 30 FB 8D 00 18');
const RECV2 = pat('AD 00 DD 0A 66 A4 0A 66 A4 AD 00 DD 0A 66 A4 0A 66 A4');
const RECV1 = pat('AD 00 DD 0A 08 0A 26 A4 28 26 A4 AD 00 DD 0A 08 0A 26 A4 28 26 A4');
/** "M-W" "M-E" and where M-E starts the drive code */
const COMMANDS = pat('4D 2D 57 4D 2D 45 .. 06');
/** lda #length / ldx #<name / ldy #>name / jsr SETNAM */
const SETNAM = pat('A9 .. A2 .. A0 .. 20 BD FF');
/** the second version's own: lda #length / sta $b7 / lda #8 / sta $b8 / sta $ba / lda #$ff / sta $b9 / lda #<name /
 *  sta $bb / lda #>name / sta $bc */
const NAME2 = pat('A9 .. 85 B7 A9 08 85 B8 85 BA A9 FF 85 B9 A9 .. 85 BB A9 .. 85 BC');
/** the end of the first version's part in the stack page: … lda $dd0d / cld / sei / jmp start */
const START1 = pat('AD 0D DC AD 0D DD D8 78 4C');

const find = (b: Uint8Array, p: Pattern, from = 0): number => {
  outer: for (let i = from; i + p.length <= b.length; i++) {
    for (let j = 0; j < p.length; j++) if (p[j] != null && b[i + j] !== p[j]) continue outer;
    return i;
  }
  return -1;
};
const all = (b: Uint8Array, p: Pattern): number[] => { const out: number[] = []; for (let i = find(b, p); i >= 0; i = find(b, p, i + 1)) out.push(i); return out; };
/** the DOS error a D64's error byte stands for (1: none) */
const DOS_ERROR: Record<number, number> = { 2: 20, 3: 21, 4: 22, 5: 23, 6: 24, 7: 25, 8: 26, 9: 27, 10: 28, 11: 29, 15: 74 };
const h4 = (n: number) => n.toString(16).padStart(4, '0');

/** The disk as Ocean's disk loader has it, or null when the loader is not on it. */
export function readOceanDisk(image: Uint8Array): OceanDisk | null {
  const img = parseD64(image);
  const files: { f: D64File; load: number; body: Uint8Array }[] = [];
  for (const f of img.files) {
    if (f.type !== 'PRG') continue;
    let data: Uint8Array;
    try { data = readD64File(image, f); } catch { continue; }
    if (data.length > 2) files.push({ f, load: data[0] | (data[1] << 8), body: data.subarray(2) });
  }
  const has = (x: { body: Uint8Array }, p: Pattern) => find(x.body, p) >= 0;
  const own = (x: { body: Uint8Array }) => has(x, CHECK) || has(x, SEND2) || has(x, RECV2);
  const bootFile = files.find(x => has(x, BOOT)) ?? null;
  // the file a boot names: lda #length / ldx #<name / ldy #>name / jsr SETNAM, the name in the boot itself
  const named = (x: { load: number; body: Uint8Array }): string[] => {
    const out: string[] = [];
    const take = (n: number, at: number) => {
      const o = at - x.load;
      if (n < 1 || n > 16 || o < 0 || o + n > x.body.length) return;
      // (a name padded with spaces to its length is the name without them, as the DOS has it)
      const name = String.fromCharCode(...x.body.subarray(o, o + n)).replace(/ +$/, '');
      // (not the drive's own commands: "I0:", the buffer "#")
      if (name && /^[\x20-\x5f]+$/.test(name) && !/^(I0?:?|#\d*)$/.test(name) && !out.includes(name)) out.push(name);
    };
    for (const i of all(x.body, SETNAM)) take(x.body[i + 1], x.body[i + 3] | (x.body[i + 5] << 8));
    for (const i of all(x.body, NAME2)) take(x.body[i + 1], x.body[i + 15] | (x.body[i + 19] << 8));
    return out;
  };
  const bootLoads = bootFile ? named(bootFile)[0] ?? null : null;
  // the file the DOS opens for a name: the first one it matches, with * for the rest of a name and ? for any character
  const matches = (name: string, n: string): boolean => {
    for (let i = 0; i < n.length; i++) {
      if (n[i] === '*') return true;
      if (i >= name.length || (n[i] !== '?' && n[i] !== name[i])) return false;
    }
    return name.length === n.length;
  };
  const byName = (n: string | null) => (n == null ? undefined : files.find(x => matches(x.f.name, n)));
  // the loader file: the one the boot loads, when it has the loader's code; else the boot itself, when it has (The
  // Untouchables); else the first file with the check
  const loaded = byName(bootLoads);
  const loaderFile = loaded && (own(loaded) || has(loaded, DRIVE)) ? loaded
    : bootFile && own(bootFile) ? bootFile
    : files.find(x => has(x, CHECK))
    // no boot of this kind and no check: a file that sends the second version's drive code (The Untouchables' boot,
    // a second side's copy of the loader for the game's levels)
    ?? files.find(x => (has(x, SEND2) || has(x, RECV2)) && has(x, COMMANDS)) ?? null;
  if (!loaderFile || (!own(loaderFile) && !bootFile)) return null;
  // (the make's shared code alone, with no boot of Ocean's and nothing of Ocean's own, is another publisher's)
  if (!own(loaderFile)) return null;
  const version: 1 | 2 = has(loaderFile, SEND2) || has(loaderFile, RECV2) ? 2 : 1;
  if (version === 1 && !has(loaderFile, RECV1) && !has(loaderFile, DRIVE)) return null;
  const of = (x: { f: D64File; load: number; body: Uint8Array }): OceanDiskFile => ({ name: x.f.name, track: x.f.track, sector: x.f.sector, blocks: x.f.blocks, load: x.load, end: x.load + x.body.length });

  // where CHROUT's vector starts the boot: the file's own bytes at $0326
  let boot: OceanDisk['boot'] = null;
  if (bootFile) {
    const o = 0x0326 - bootFile.load;
    const start = o >= 0 && o + 1 < bootFile.body.length ? bootFile.body[o] | (bootFile.body[o + 1] << 8) : bootFile.load + find(bootFile.body, BOOT);
    boot = { ...of(bootFile), start, loads: bootFile === loaderFile ? null : bootLoads };
  }
  const cmd = find(loaderFile.body, COMMANDS);
  const drive = { at: 0x0600, start: cmd >= 0 ? loaderFile.body[cmd + 6] | (loaderFile.body[cmd + 7] << 8) : null };

  // the check's sector: "U1:channel,0,track,sector" as the loader file has it
  let check: OceanDisk['check'] = null;
  if (has(loaderFile, CHECK)) {
    const text = String.fromCharCode(...[...loaderFile.body].map(b => (b >= 0x20 && b < 0x60 ? b : 0x7f)));
    const m = /U1:\d+,0,(\d+),(\d+)/.exec(text);
    if (m) {
      const track = +m[1], sector = +m[2];
      // the image's error byte for the sector (a G64's sectors are decoded with one each)
      let error = 0;
      if (track >= 1 && track <= img.tracks && sector < sectorsOnTrack(track) && img.errorInfo) {
        let total = 0;
        for (let t = 1; t <= img.tracks; t++) total += sectorsOnTrack(t);
        error = DOS_ERROR[diskSectors(image)[total * 256 + sectorOffset(track, sector, img.tracks) / 256]] ?? 0;
      }
      check = { track, sector, error, passes: error >= 20 && error <= 29 };
    }
  }
  const loads = named(loaderFile).map(name => ({ name, found: !!byName(name) }));
  const s1 = find(loaderFile.body, START1);
  const start = version === 1 && s1 >= 0 && s1 + 10 < loaderFile.body.length ? loaderFile.body[s1 + 9] | (loaderFile.body[s1 + 10] << 8) : null;
  const copies = files.filter(x => x !== loaderFile && x !== bootFile && (has(x, SEND2) || has(x, RECV2) || (has(x, DRIVE) && has(x, RECV1)))).map(x => x.f.name);

  const q = (n: string) => `"${n}"`;
  const way = boot && boot.loads ? `${q(boot.name)} starts through CHROUT's vector ($${h4(boot.start)}) and loads ${q(loaderFile.f.name)}` : boot ? `${q(boot.name)} starts through CHROUT's vector ($${h4(boot.start)}) and holds the loader`
    : loaderFile.load <= 0x0326 && loaderFile.load + loaderFile.body.length > 0x0327 ? `${q(loaderFile.f.name)} loads over the KERNAL's vectors and holds the loader` : `the loader is in ${q(loaderFile.f.name)}`;
  const then = loads.length ? `, which loads ${loads.map(l => q(l.name) + (l.found ? '' : ' (not on the disk)')).join(' and ')}${start != null ? ` and starts it at $${h4(start)}` : ''}` : '';
  const prot = !check ? ''
    : check.passes ? `; its copy protection's sector ${check.track}/${check.sector} has the read error it wants on this image (error ${check.error})`
    // (a crack keeps the check's code and goes round it in a way of its own: what is known is what the check wants)
    : `; its copy protection's sector ${check.track}/${check.sector} reads without an error on this image${img.errorInfo ? '' : ', which has no error bytes'}: the loader stops at its check, unless a crack has it go round the check`;
  const some = copies.slice(0, 3).map(q).join(', ');
  const kept = !copies.length ? '' : copies.length > 3 ? `; ${some} and ${copies.length - 3} more keep the loader too` : `; ${some} keep${copies.length === 1 ? 's' : ''} the loader too`;
  const summary = `Ocean's disk loader (${version === 1 ? 'the first' : 'the second'} version): ${way}${then}${prot}${kept}`;
  return { summary, version, boot, loader: of(loaderFile), drive, check, loads, start, copies };
}
