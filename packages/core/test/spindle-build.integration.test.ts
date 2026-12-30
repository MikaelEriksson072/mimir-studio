/* Disks made by spindle/disk.ts against those Spindle's own spin.exe makes of the same load script, byte for byte. It
 * needs spin.exe: from SPINDLE_DIR, or where the user has unpacked Spindle 3.1; without it the tests are left out (the
 * disks are also checked in spindle-build.test.ts, by reading their loads back). */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spindleDisk, spindleText, SPINDLE_KNOCK, type SpindleBlock, type SpindleDiskOptions } from '../src/spindle/disk';

const HOME = process.env.SPINDLE_DIR ?? join(homedir(), 'Desktop', 'C64', 'spindle-3.1', 'spindle-3.1');
const SPIN = join(HOME, 'prebuilt-binaries', 'windows', 'spin.exe');

/** the same numbers every time */
function rng(seed: number) { let s = seed >>> 0; return (n: number) => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor((s / 2 ** 32) * n); }; }
type R = ReturnType<typeof rng>;

/** bytes of the kinds a demo has: noise, runs, repeats, a table with small steps, zeros */
function bytes(r: R, n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n;) {
    const run = Math.min(n - i, 1 + r(r(4) ? 60 : 900)), kind = r(6), v = r(256), back = 1 + r(1400);
    for (let k = 0; k < run; k++, i++) out[i] = kind === 0 ? r(256) : kind === 1 ? v : kind === 2 ? 0 : kind === 3 ? (v + k) & 0xff : kind === 4 ? (i >= back ? out[i - back] : r(256)) : r(4);
  }
  return out;
}

const OPTIONS: SpindleDiskOptions = {
  title: 'SPINDLE DISK', id: 'uk', dir: [spindleText('DEMO')], dirEntry: 0, tracks: 35, squeeze: false,
  resident: 2, buffer: 3, zp: 0xf4, entry: 0x0800, knock: SPINDLE_KNOCK, next: 0, errors: 0,
};
const hx = (v: number, w = 4) => v.toString(16).padStart(w, '0');
const first = (a: Uint8Array, b: Uint8Array) => {
  if (a.length !== b.length) return `${a.length} bytes, not ${b.length}`;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return `byte $${hx(i, 5)} is ${hx(a[i], 2)}, not ${hx(b[i], 2)}`;
  return 'the same';
};

describe.skipIf(!existsSync(SPIN))('a Spindle disk made by Mimir is the one spin.exe makes', () => {
  let dir = '';
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'mimir-spin-')); });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function spin(loads: SpindleBlock[][], labels: number[][], args: string[]): Uint8Array {
    const lines: string[] = [];
    loads.forEach((l, i) => {
      lines.push('');
      for (const n of labels[i] ?? []) lines.push(`${hx(n, 2)}:`);
      l.forEach((b, k) => { writeFileSync(join(dir, `f${i}_${k}.bin`), b.data); lines.push(`f${i}_${k}.bin ${hx(b.at)}`); });
    });
    writeFileSync(join(dir, 'script'), lines.join('\n'));
    execFileSync(SPIN, ['-o', 'x.d64', ...args, 'script'], { cwd: dir, stdio: 'pipe' });
    return readFileSync(join(dir, 'x.d64'));
  }

  it('for its own example', () => {
    const ex = (f: string, at?: number, off = 0, len = 0xffff): SpindleBlock => {
      const b = readFileSync(join(HOME, 'examples', 'spin', f));
      const a = at ?? b[off] | (b[off + 1] << 8), o = at == null ? off + 2 : off;
      return { at: a, data: b.subarray(o, o + len) };
    };
    const loads = [[ex('demo.prg'), ex('Specular_Highlight.sid', 0x1000, 0x7e)], ...[1, 2, 3].map(n => [ex(`pic${n}.kla`, 0x6000, 2, 0x1f40), ex(`pic${n}.kla`, 0x4000, 0x1f42)])];
    const mine = spindleDisk(OPTIONS, loads);
    expect(first(mine.image!, spin(loads, [], []))).toBe('the same');
    expect([mine.free, mine.dosFree]).toEqual([557, 538]);
  });

  it('for loads of all kinds and sizes, with every option', () => {
    const count = Number(process.env.SPINDLE_RUNS ?? 40);
    let made = 0;
    for (let n = 0; n < count; n++) {
      const r = rng(n * 7919 + 1), loads: SpindleBlock[][] = [], labels: number[][] = [], unused = Array.from({ length: 64 }, (_, i) => i);
      for (let i = 1 + r(12); i > 0; i--) {
        const l: SpindleBlock[] = [];
        // pieces one after the other, over the I/O area too
        let at = 0x400 + r(0xd800);
        for (let k = 1 + r(5); k > 0 && at < 0xfff0; k--) { const len = Math.min(0x10000 - at, 1 + r(r(3) ? 1500 : 9000)); l.push({ at, data: bytes(r, len) }); at += len + r(2000); }
        if (r(2)) l.reverse();
        loads.push(l);
        labels.push(r(3) ? [] : unused.splice(r(unused.length - 2), 1 + r(2)));
      }
      const o: SpindleDiskOptions = {
        ...OPTIONS, tracks: r(2) ? 40 : 35, squeeze: !r(2), resident: [2, 4, 0x0c, 0xcf, 0xff][r(5)], buffer: [3, 5, 0x0d, 0xe0][r(4)], zp: [0xf4, 2, 0xfb, 0x80][r(4)],
        entry: 1 + r(0xffff), errors: r(3) ? 0 : 1 + r(99), knock: r(0x1000000), next: r(2) ? 0 : r(0x1000000),
      };
      const args = ['-r', hx(o.resident, 2), '-b', hx(o.buffer, 2), '-z', hx(o.zp, 2), '-e', hx(o.entry), '-E', String(o.errors), '-m', hx(o.knock, 6), '-n', hx(o.next, 6), ...(o.squeeze ? ['-q'] : []), ...(o.tracks === 40 ? ['-F'] : [])];
      const mine = spindleDisk(o, loads, labels);
      if (!mine.image) continue;
      made++;
      expect(first(mine.image, spin(loads, labels, args)), `disk ${n}: ${args.join(' ')}`).toBe('the same');
    }
    expect(made).toBeGreaterThan(count / 2);
  });
});
