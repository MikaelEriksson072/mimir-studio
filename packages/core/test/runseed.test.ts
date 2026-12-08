/* 8.11j The analysis seeded from a run: what a run of the program showed (Project.ran) kept in the project and taken
 * into the analysis. */
import { describe, expect, it } from 'vitest';
import { FILE_ARG, FILE_RAN, FILE_READ, FILE_WRITTEN } from '@mimir/sindri';
import {
  addRunSeed, analyze, checkRun, createProject, deserializeProject, dropRunSeed, makePrg, ownRun, packRunSeed, RAN_READ,
  RAN_START, runSeedText, seedFromCover, seedFromFileUse, serializeProject, stretchBytes, unpackPrg, unpackRunSeed,
  unseenUse, type RunSeed,
} from '../src';
import { fromSource } from './helpers/programs';

const BASIC = '.pc = $0801\n.byte $0b,$08,$0a,$00,$9e,$32,$30,$36,$31,$00,$00,$00\n.pc = $080d\n';
const SINDRI = { by: 'sindri' as const, at: '2026-12-08T12:00:00.000Z', what: 'p.prg' };
const DEBUGGER = { by: 'debugger' as const, at: '2026-12-08T12:05:00.000Z', what: 'the whole C64' };

describe('what a run showed, as a seed', () => {
  it('takes the starts Sindri ran and the bytes it only read from fileUse, in the file alone', () => {
    const use = new Uint8Array(0x10000), file = { load: 0x1000, bytes: Uint8Array.of(0xa9, 0x01, 0x60, 1, 2, 3, 4, 5) };
    use[0x1000] = FILE_RAN; use[0x1001] = FILE_ARG; use[0x1002] = FILE_RAN;
    use[0x1003] = FILE_READ; use[0x1004] = FILE_READ | FILE_WRITTEN; // read, then written: still only read as loaded
    use[0x1005] = FILE_READ | FILE_ARG; // an operand read as data: it ran as a part of an instruction
    use[0x1006] = FILE_WRITTEN; // written first: says nothing
    use[0x1007] = FILE_READ;
    use[0x0fff] = FILE_RAN; use[0x1008] = FILE_READ; // outside the file
    expect(seedFromFileUse(use, file)).toEqual({ starts: [0x1000 * 256 + 0xa9, 0x1002 * 256 + 0x60], read: [[0x1003, 0x1005], [0x1007, 0x1008]] });
  });

  it('takes the starts the debugger ran where the program\'s bytes are and the opcode is the loaded one', () => {
    const cover = new Uint16Array(0x10000), loaded = new Uint8Array(0x10000), written = new Uint8Array(0x10000);
    loaded[0x2000] = 0xa9; written[0x2000] = 1; cover[0x2000] = 0x1a9;
    loaded[0x2002] = 0x60; written[0x2002] = 1; cover[0x2002] = 0x1ea; // the program wrote a NOP over its RTS
    cover[0xe000] = 0x1a9; // the KERNAL: no byte of the program
    loaded[0x2003] = 0x60; written[0x2003] = 1; // never ran
    expect(seedFromCover(cover, loaded, written)).toEqual({ starts: [0x2000 * 256 + 0xa9], read: [] });
  });

  it('adds runs together: the starts of both, the newer opcode, and no byte read where a start runs', () => {
    const one = addRunSeed(null, { starts: [0x1000 * 256 + 0xa9, 0x1010 * 256 + 0x60], read: [[0x1003, 0x1008]] }, SINDRI);
    expect(one).toEqual({ from: [{ ...SINDRI, starts: 2, read: 5 }], starts: [0x1000 * 256 + 0xa9, 0x1010 * 256 + 0x60], read: [[0x1003, 0x1008]] });
    // the debugger ran a STA at $1005 (its operand $1006-$1007) and an INX at $1010 where the RTS was
    const two = addRunSeed(one, { starts: [0x1005 * 256 + 0x8d, 0x1010 * 256 + 0xe8], read: [[0x1020, 0x1022]] }, DEBUGGER);
    expect(two.starts).toEqual([0x1000 * 256 + 0xa9, 0x1005 * 256 + 0x8d, 0x1010 * 256 + 0xe8]);
    expect(two.read).toEqual([[0x1003, 0x1005], [0x1020, 0x1022]]);
    expect(two.from.map(f => [f.by, f.starts, f.read])).toEqual([['sindri', 2, 5], ['debugger', 2, 2]]);
    expect(runSeedText(two)).toBe("Sindri's run of p.prg and the debugger's run (the whole C64)");
    expect(runSeedText({ from: [] })).toBe('a run');
    expect(stretchBytes(two.read)).toBe(4);
  });

  it('is kept as bytes and read back, and what is no seed is left out', () => {
    const seed: RunSeed = { from: [{ ...SINDRI, starts: 2, read: 3 }], starts: [0x0810 * 256 + 0x20, 0xfffe * 256 + 0xea], read: [[0x0900, 0x0903], [0xfff0, 0x10000]] };
    const { from, starts, read } = packRunSeed(seed);
    expect(starts.length).toBe(6);
    expect(read.length).toBe(8);
    expect(unpackRunSeed(from, starts, read)).toEqual(seed);
    expect(unpackRunSeed('nonsense', starts.subarray(0, 4), Uint8Array.of(5, 0, 4, 0))).toEqual({ from: [], starts: [0x0810 * 256 + 0x20], read: [] });
    expect(unpackRunSeed([], new Uint8Array(0), new Uint8Array(0))).toBeNull();
  });

  it('leaves out what it has in a range, and is gone when nothing is left', () => {
    const seed = addRunSeed(null, { starts: [0x1000 * 256 + 0xea, 0x2000 * 256 + 0xea], read: [[0x0ff0, 0x1010], [0x2010, 0x2020]] }, SINDRI);
    expect(dropRunSeed(seed, 0x1000, 0x1100)).toMatchObject({ starts: [0x2000 * 256 + 0xea], read: [[0x0ff0, 0x1000], [0x2010, 0x2020]] });
    expect(dropRunSeed(seed, 0x0f00, 0x2100)).toBeNull();
    expect(dropRunSeed(null, 0, 0x10000)).toBeNull();
  });

  it('measures what a shorter run did not see: its starts and its bytes only read are cleared', () => {
    const full = new Uint8Array(0x10000), seen = new Uint8Array(0x10000);
    full[0x1000] = FILE_RAN; seen[0x1000] = FILE_RAN;
    full[0x1001] = FILE_ARG; seen[0x1001] = FILE_ARG; // an operand stays: its start is the one cleared
    full[0x1003] = FILE_READ; seen[0x1003] = FILE_READ;
    full[0x1004] = FILE_RAN; // only the full run ran it
    full[0x1005] = FILE_READ | FILE_RAN; seen[0x1005] = FILE_READ; // the short run only read what ran later
    const u = unseenUse(full, seen);
    expect([u[0x1000], u[0x1001], u[0x1003], u[0x1004], u[0x1005]]).toEqual([0, FILE_ARG, 0, FILE_RAN, 0]);
  });

  it('is Sindri\'s run of the file itself only when it did not run a boot file to load it', () => {
    expect(ownRun({ boot: null })).toBe(true);
    expect(ownRun({})).toBe(true);
    expect(ownRun({ boot: { after: null } })).toBe(true);
    expect(ownRun({ boot: { after: 123456 } })).toBe(false);
  });
});

// $080d: the routine at `hidden` is jumped to through an address the program adds up, which the analysis does not
// follow; a BNE that is always taken skips a table the program only reads, which decodes as code
const SRC = `${BASIC} lda #<hidden-4
 clc
 adc #4
 sta vec
 lda #>hidden
 sta vec+1
 ldx #2
copy: lda table,x
 sta $0400,x
 dex
 bpl copy
 lda #1
 bne go
table: .byte $a9,$20,$8d,$20,$d0,$60
go: jmp (vec)
vec: .word 0
hidden: inc $d020
 lda $d012
 sta $d021
 rts
`;
const file = fromSource('p.prg', SRC);

describe('the analysis seeded from a run', () => {
  const run = unpackPrg(makePrg(file.load, file.bytes));
  const seed = addRunSeed(null, seedFromFileUse(run.fileUse, file), SINDRI);
  const A = analyze({ name: 't', files: [file] });
  const S = analyze({ name: 't', files: [file], ran: seed });
  const hidden = file.load + file.bytes.length - 10; // the last 10 bytes: inc, lda, sta, rts
  const table = hidden - 2 - 3 - 6; // vec (2), jmp ( ) (3), the table (6)

  it('has the program the test means', () => {
    expect(file.bytes[hidden - file.load]).toBe(0xee); // INC abs
    expect(file.bytes[table - file.load]).toBe(0xa9);
    expect(run.fileUse[hidden] & FILE_RAN).toBeTruthy();
    expect(run.fileUse[table] & (FILE_READ | FILE_RAN)).toBe(FILE_READ);
  });

  it('makes the code only the run reached code, traced from where it ran, with a label of its own', () => {
    expect(A.entryKind.get(hidden)).not.toBe('ran');
    expect(S.entryKind.get(hidden)).toBe('ran');
    expect(S.insLen[hidden]).toBe(3);
    expect(S.insLen[hidden + 9]).toBe(1); // the RTS
    expect(S.ran!.roots).toContain(hidden);
    expect(S.ran!.at[hidden] & RAN_START).toBeTruthy();
    expect(S.ran!.who).toBe("Sindri's run of p.prg");
    const blk = S.blocks.find(b => b.start === hidden);
    expect(blk?.type).toBe('code');
    expect(S.labels.get(hidden)?.name).toMatch(/^ran_/);
    expect(S.log.some(l => l.cat === 'run' && /Taken from Sindri's run of p\.prg/.test(l.msg))).toBe(true);
  });

  it('keeps the bytes the run only read as data: the path that falls into them stops before them', () => {
    expect(A.insLen[table]).toBeGreaterThan(0); // the BNE's other side runs into it
    expect(S.insLen[table]).toBe(0);
    expect(S.ran!.at[table] & RAN_READ).toBeTruthy();
    expect(S.blocks.find(b => b.start <= table && b.end > table)?.type).not.toBe('code');
    expect(checkRun(S, run.fileUse)).toMatchObject({ missed: 0, readAsCode: 0 });
    expect(checkRun(A, run.fileUse).readAsCode).toBeGreaterThan(0);
  });

  it('leaves out a start whose byte is not the one that ran any more', () => {
    const bad = addRunSeed(null, { starts: [hidden * 256 + 0xea], read: [] }, SINDRI); // a NOP ran there
    const B = analyze({ name: 't', files: [file], ran: bad });
    expect(B.ran).toMatchObject({ starts: 0, left: 1, ran: 0, roots: [] });
    expect(B.entryKind.get(hidden)).not.toBe('ran');
  });

  it('is kept in the project file and is gone with the analysis\'s seed taken out', () => {
    const p = createProject({ name: 't', files: [file] });
    p.ran = seed;
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(back.ran).toEqual(seed);
    expect(serializeProject({ ...p, ran: null }).ran).toBeUndefined();
    expect(analyze({ name: 't', files: [file], ran: null }).ran).toBeNull();
  });
});
