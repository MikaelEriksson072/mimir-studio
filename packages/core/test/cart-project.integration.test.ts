/* Integration (spec 10.7, Cartridge): what a new cartridge project begins with is built by the real KickAss.jar and 64tass to
 * the bytes Mimir's own check gives, and the .crt made of them starts in the real VICE (x64sc), for every kind of
 * cartridge, in the cartridge and in RAM. And for every kind a program that loads files of all lengths to all of RAM,
 * calls from bank to bank and has an interrupt that calls too, which adds up what it got: $2a written to $d7ff is VICE's
 * exit code then. Runs what is found (KICKASS_JAR, JAVA, TASS64, VICE env vars or the usual install folders). */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cartFoundation, CART_HOMES } from '../src/cart-project/foundation';
import { cartPlan, newCart, type CartResource } from '../src/cart-project/project';
import { CART_PROFILES } from '../src/cart-project/profiles';
import { cartBytesOf, cartPacker, cartSettle } from '../src/cart-project/work';
import { TASS_FIXED_ARGS } from '../src/render/dialect';
import { find64tass, findKickAssJar, findVice, prepareVice, writeVfs } from '../src/node';

const jar = process.env.KICKASS_JAR || findKickAssJar(), java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass(), vice = process.env.VICE || findVice();
const dirs: string[] = [];
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); });
const folder = async (name: string) => { const d = await mkdtemp(join(tmpdir(), `mimir-cart-${name}-`)); dirs.push(d); return d; };

const run = (exe: string, args: string[], cwd: string) => new Promise<string>(ok => { execFile(exe, args, { cwd, windowsHide: true, timeout: 90_000 }, (e, so, se) => ok(e ? `${so}${se}${e.message}` : '')); });
async function build(dir: string, file: string, lang: 'kickass' | '64tass'): Promise<Uint8Array> {
  const out = file.replace(/\.asm$/, '.prg');
  const said = lang === 'kickass' ? await run(java, ['-jar', jar!, file, '-odir', '.'], dir) : await run(tass!, [...TASS_FIXED_ARGS, '-o', out, file], dir);
  expect(said, file).toBe('');
  return new Uint8Array(await readFile(join(dir, out)));
}
async function inVice(crt: Uint8Array): Promise<number | null> {
  const dir = await folder('vice'), path = join(dir, 'test.crt');
  await writeFile(path, crt);
  const { argv } = await prepareVice({ args: ['-config', join(dir, 'vice.ini'), '-default', '-console', '-sounddev', 'dummy', '+confirmonexit', '-debugcart', '-warp', '-limitcycles', '120000000'], prgPath: path, cart: true });
  return new Promise(ok => { const x = spawn(vice!, argv, { windowsHide: true, stdio: 'ignore', timeout: 100_000 }); x.on('close', c => ok(c)); x.on('error', () => ok(null)); });
}

describe.concurrent('a new cartridge project, built and started', () => {
  for (const lang of ['kickass', '64tass'] as const) for (const profile of CART_PROFILES) for (const home of CART_HOMES) {
    it.skipIf(!vice || !(lang === 'kickass' ? kick : tass))(`${profile.title}, ${home.title.toLowerCase()}, ${lang}`, async () => {
      const f = cartFoundation({ name: 'My game', lang, profile: profile.key, home: home.key });
      const vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
      // (the first letter of the last line it writes is what VICE ends with)
      const alone = profile.key === 'standard8' && home.key === 'rom', says = alone ? '$' : home.key === 'ram' ? 'L' : profile.banking ? 'B' : '$';
      vfs[f.main] = vfs[f.main].replace(/\n([;/]+ the main loop)/, `\n        lda $0400 + ${alone ? 4 : 5} * 40 + 2\n        sta $d7ff\n$1`);
      const s = cartSettle(f.cart, { vfs, main: f.main, lang });
      expect([...s.checks.values()].flatMap(c => c.problems)).toEqual([]);
      const dir = await folder('build'), built = new Map<string, Uint8Array>();
      await writeVfs(dir, { ...vfs, 'cart.asm': s.include });
      for (const [p, c] of s.checks) {
        const prg = await build(dir, p, lang);
        expect(Buffer.from(prg).equals(Buffer.from(c.asm.prg!)), `${p} as Mimir's check has it`).toBe(true);
        built.set(p === f.main ? '' : p, prg);
      }
      const plan = cartPlan(f.cart, p => { const c = cartBytesOf(s.checks.get(p || f.main)!); return c && 'bytes' in c ? { ...c, bytes: built.get(p)! } : c; }, cartPacker());
      expect(plan.notes).toEqual([]);
      expect(await inVice(plan.image!)).toBe(says === '$' ? 0x24 : says.charCodeAt(0) & 0x3f);
    }, 180_000);
  }
});

const noise = (n: number, k: number): Uint8Array => { let s = k * 7919 + 1; return Uint8Array.from({ length: n }, () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s >>> 16; }); };
const mixed = (n: number, k: number): Uint8Array => { const r = noise(n, k); return r.map((v, i) => { const part = Math.floor(i / 97) % 5; return part === 0 ? v : part === 1 ? k : part === 2 ? (i >= 50 ? r[i - 50] : v) : part === 3 ? (i >= 2000 ? r[i - 2000] : i) : (i * k) & 0xff; }); };
const sums = (b: Uint8Array): [number, number] => { let a = 0, c = 0; for (const x of b) { a = (a + x) & 255; c = (c + a) & 255; } return [a, c]; };

describe.concurrent('the routines', () => {
  for (const profile of CART_PROFILES) for (const kb of profile.key === 'ocean' ? [0, 512] : profile.key === 'magicdesk' ? [0, 1024] : [0]) it.skipIf(!vice)(`load and call in VICE: ${profile.title}${kb ? ` ${kb} KB` : ''}`, async () => {
    const big = profile.banking != null, p = newCart('routines', 'cart.asm', profile.key), vfs: Record<string, string | Uint8Array> = {};
    p.size = kb;
    const want: { at: number; bytes: Uint8Array }[] = [];
    const add = (at: number, bytes: Uint8Array, packed: boolean, bank: number | null = null) => { const n = want.length; vfs[`r${n}.bin`] = bytes; p.resources.push({ name: `r${n}`, path: `r${n}.bin`, whole: false, packed, at, bank } satisfies CartResource); want.push({ at, bytes }); };
    add(0x1003, mixed(big ? 20000 : 700, 3), true); add(0x8000, noise(big ? 8193 : 257, 4), false); add(0xe000, mixed(big ? 7000 : 900, 5), true); add(0xa0ff, noise(256, 6), false); add(0xc400, mixed(big ? 3000 : 400, 7), true); add(0x7fff, noise(1, 8), false);
    // (the last banks too)
    if (kb) { add(0x2000, mixed(9000, 9), true, kb / 8 - 3); add(0x6000, noise(5000, 10), false, kb / 8 - 1); }
    if (big) for (const [name, bank] of [['one', 1], ['two', 2]] as const) p.placements.push({ name, path: `${name}.asm`, role: 'code', form: 'payload', window: 'auto', bank, offset: null, align: 1 });
    vfs['main.asm'] = `#import "cart.asm"
* = $8000
        CartHeader(start)
start:  CartStart()
        sei
        ldx #0
move:   lda inRam,x
        sta $c300,x
        inx
        bne move
        lda #<irq
        sta $0314
        lda #>irq
        sta $0315
        lda #<733
        sta $dc04
        lda #>733
        sta $dc05
        lda #$11
        sta $dc0e
        cli
        lda #3
        sta $2f
again:
${want.map((w, i) => `        CartLoad(R${i}_ID)
        ldx #5
        lda table${i},x
        sta $22,x
        dex
        bpl *-6
        ldx #${i + 1}
        jsr verify`).join('\n')}
${big ? `        CartCall(ONE_BANK, ONE_hello)
        bcc bad
        cmp #$11
        bne bad
        cpx #$22
        bne bad
        cpy #$33
        bne bad
        lda $0345
        cmp #$77
        bne bad
        lda #0
        sta $0345` : ''}
        dec $2f
        beq done
        jmp again
bad:    lda #$55
        sta $d7ff
        jmp *
done:   lda $0346
        ora $0347
        beq bad
        lda #$2a
        sta $d7ff
        jmp *
mine:   lda #$77
        sta $0345
        rts
${want.map((w, i) => `table${i}: .word ${w.at}, ${w.bytes.length}\n        .byte ${sums(w.bytes).join(', ')}`).join('\n')}
inRam:
.pseudopc $c300 {
irq:    ${big ? 'CartCall(TWO_BANK, TWO_tick)' : 'inc $0346'}
        lda $dc0d
        jmp $ea81
verify: sei                             // the sum of the bytes, and the sum of its sums
        lda #$34
        sta $01
        ldy #0
        sty $28
        sty $29
each:   lda ($22),y
        clc
        adc $28
        sta $28
        clc
        adc $29
        sta $29
        inc $22
        bne !+
        inc $23
!:      lda $24
        bne !+
        dec $25
!:      dec $24
        lda $24
        ora $25
        bne each
        lda #$37
        sta $01
        lda $28
        cmp $26
        bne wrong
        lda $29
        cmp $27
        bne wrong
        cli
        rts
wrong:  stx $d7ff
        jmp *
}
`;
    vfs['one.asm'] = `#import "cart.asm"
* = $8000
        .fill 3, 0
hello:  CartCall(TWO_BANK, TWO_deep)
        lda #$11
        ldx #$22
        ldy #$33
        rts
`;
    vfs['two.asm'] = `#import "cart.asm"
* = $8000
tick:   inc $0346
        bne !+
        inc $0347
!:      rts
deep:   CartCall(MAIN_BANK, MAIN_mine)
        sec
        rts
`;
    const s = cartSettle(p, { vfs, main: 'main.asm', lang: 'kickass' });
    expect([...s.checks].flatMap(([f, c]) => c.problems.map(x => `${f} ${x.file} ${x.line} ${x.msg}`))).toEqual([]);
    expect(s.plan.notes).toEqual([]);
    expect(s.plan.resources.map(x => x.packed)).toEqual(want.map((_, i) => p.resources[i].packed));
    if (kb) expect(s.plan.resources[7].bank).toBe(kb / 8 - 1);
    expect(await inVice(s.plan.image!)).toBe(0x2a);
  }, 180_000);
});
