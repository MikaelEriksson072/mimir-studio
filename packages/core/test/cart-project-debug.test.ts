/* A cartridge project in the debugger's C64 (spec 10.7, Cartridge): it stands where the program starts, knows each source's
 * lines by the bank that is in, and the project file keeps the cartridge. */
import { describe, expect, it } from 'vitest';
import { analyze, type CartProfileKey, asmCallSite, asmProfile, cartHasBasic, cartSpaces, type AsmCheck, type Profile, asmAddrOf, asmBlockMarks, asmC64Notes, asmLineAt, asmLint, asmProgram, cartOfProgram, cartStems, cartUses, cartBetween, cartC64, cartFileText, cartLabelsOf, cartPacker, makePsid, cartFoundation, cartFront, cartIsHere, cartNames, cartNamesIn, cartParts, cartPlan, cartRenamed, cartSettle, CART_HOMES, CART_PROFILES, createProject, deserializeProject, newCart, serializeProject, spindleCheck, tidyCart, type AsmC64 } from '../src';
import { findC64Roms } from '../src/node';
import { psidFile } from '../src/c64/psid';

const roms = findC64Roms();
const go = (m: AsmC64, stop: () => boolean, cycles = 6_000_000): boolean => { const end = m.cycles + cycles; while (m.cycles < end) { if (stop()) return true; if (!m.step()) throw new Error(`jammed at $${m.at.toString(16)}`); } return stop(); };

describe('a cartridge in the debugger', () => {
  for (const profile of CART_PROFILES) for (const home of CART_HOMES) it.skipIf(!roms)(`${profile.title}, ${home.title.toLowerCase()}`, () => {
    const f = cartFoundation({ name: 'My game', lang: 'kickass', profile: profile.key, home: home.key }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
    const s = cartSettle(f.cart, { vfs, main: f.main, lang: 'kickass' });
    const parts = cartParts(s.plan, f.cart, p => s.checks.get(p || f.main) ?? null), main = s.checks.get(f.main)!, part = s.checks.get('part2.asm') ?? null;
    expect(parts.map(p => [p.check.files[0], p.bank])).toEqual([['main.asm', home.key === 'ram' ? null : 0], ...(part ? [['part2.asm', home.key === 'ram' ? null : 1]] : [])]);
    const all = spindleCheck(main, parts.slice(1).map(p => p.check)), m = cartC64(all, s.plan.image!, s.plan, parts, { roms: roms! });
    // it gets to the program's first instruction, which is the one at start
    const start = vfs[f.main].split('\n').findIndex(l => /^start:/.test(l)) + 1;
    expect(go(m, () => m.cpu.pc === s.plan.entry && cartIsHere(parts[0], m, m.cpu.pc))).toBe(true);
    const at = asmLineAt(all, m.cpu.pc);
    expect(at?.file).toBe('main.asm');
    expect(at!.line).toBeGreaterThanOrEqual(start);
    expect(at!.line).toBeLessThanOrEqual(start + 1);
    expect(cartFront(parts, m, m.cpu.pc)).toBe(main);
    if (part) {
      // and to the second part's first line, with its bank in
      const show = vfs['part2.asm'].split('\n').findIndex(l => /^show:/.test(l)) + 2, a = asmAddrOf(part, 'part2.asm', show)!;
      expect(go(m, () => m.cpu.pc === a && cartIsHere(parts[1], m, a))).toBe(true);
      expect(cartFront(parts, m, a)).toBe(part);
      expect(m.romBank()).toBe(home.key === 'ram' ? null : 1);
      // and back in the program, at its main loop
      const loop = vfs[f.main].split('\n').findIndex(l => /^loop:/.test(l)) + 2, b = asmAddrOf(main, 'main.asm', loop)!;
      expect(go(m, () => m.cpu.pc === b && cartIsHere(parts[0], m, b))).toBe(true);
      expect(cartFront(parts, m, b)).toBe(main);
    }
    // (the KERNAL's own code is none of theirs)
    expect(go(m, () => m.cpu.pc >= 0xe000 && m.romBank() == null)).toBe(true);
    expect(cartFront(parts, m, m.cpu.pc)).toBe(null);
  });
  it.skipIf(!roms)('EasyFlash with its own Ultimax start stops at its reset vector and maps both $e000 and $a000', () => {
    const p = newCart('ef', 'cart.asm', 'easyflash', 'payload');
    const src = `* = $8000
enter:  lda #$87
        sta $de02
low:    jsr high
        jmp low
* = $a000
high:   inc $d020
        rts
* = $ff80
reset:  sei
        ldx #$ff
        txs
        jmp enter
* = $fffa
        .word reset, reset, reset
`;
    const s = cartSettle(p, { vfs: { 'main.asm': src }, main: 'main.asm', lang: 'kickass' });
    expect(s.plan.notes).toEqual([]);
    expect(s.plan.entry).toBe(0xff80);
    const main = s.checks.get('main.asm')!, parts = cartParts(s.plan, p, () => main), spaces = cartSpaces(parts, s.plan.profile.bankSize);
    const m = cartC64(main, s.plan.image!, s.plan, parts, { roms: roms! }, spaces);
    // stops right at $ff80 in Ultimax mode, with main recognised as the active source
    expect(go(m, () => m.cpu.pc === s.plan.entry && cartIsHere(parts[0], m, m.cpu.pc), 1000)).toBe(true);
    expect(m.here(0xff80)).toBe(0x1ff80);
    expect(cartFront(parts, m, 0xff80)).toBe(main);
    expect(spaces.at(0x1ff80)).toEqual({ c: main, a: 0xff80 });
    // switches to 16K mode and runs both ROML ($8000) and ROMH ($a000)
    expect(go(m, () => m.cpu.pc === 0xa000 && cartIsHere(parts[0], m, 0xa000), 1000)).toBe(true);
    expect(m.here(0xa000)).toBe(0x1a000);
    expect(cartFront(parts, m, 0xa000)).toBe(main);
    const prof = asmProfile(spaces.program(main), m.profile);
    expect(prof.routines.map(r => r.name)).toEqual(expect.arrayContaining(['reset', 'enter']));
  });
});

describe('a new project', () => {
  for (const lang of ['kickass', '64tass'] as const) for (const profile of CART_PROFILES) it(`has nothing to remark on: ${profile.title}, ${lang}`, () => {
    for (const home of CART_HOMES) {
      const f = cartFoundation({ name: 'My game', lang, profile: profile.key, home: home.key }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text])), s = cartSettle(f.cart, { vfs, main: f.main, lang });
      const c = s.checks.get(f.main)!, at = cartOfProgram(f.cart, s.plan.kb)!, st = cartStems(f.cart), stems = [...st.placements, ...st.resources];
      expect(at).toEqual({ rom: home.key === 'rom', end: home.key === 'ram' && profile.off && !f.cart.resources.length ? null : cartHasBasic(profile, s.plan.kb) ? 0xa000 : 0xc000 });
      for (const x of s.checks.values()) expect(asmLint(x, f.files, lang, { rom: at.rom, stems })).toEqual([]);
      expect([...cartUses(f.files.filter(x => x.path !== 'cart.asm').map(x => x.text), stems)].every(n => s.include.includes(n))).toBe(true);
      const prog = asmProgram(c, f.main, asmBlockMarks(f.files).marks);
      const A = analyze({ ...createProject({ name: 'p', files: prog.files, settings: { deepAnalysis: false } }), overrides: prog.overrides, labels: prog.labels, entryPoint: prog.entryPoint });
      expect(asmC64Notes(A, at)).toEqual([]);
    }
  });
});

describe('a step into another bank', () => {
  it.skipIf(!roms)('goes through Mimir\'s routines, there and back', () => {
    const f = cartFoundation({ name: 'My game', lang: 'kickass', profile: 'magicdesk', home: 'rom' }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
    const s = cartSettle(f.cart, { vfs, main: f.main, lang: 'kickass' }), main = s.checks.get(f.main)!, part = s.checks.get('part2.asm')!;
    const parts = cartParts(s.plan, f.cart, p => s.checks.get(p || f.main) ?? null), m = cartC64(spindleCheck(main, [part]), s.plan.image!, s.plan, parts, { roms: roms! });
    expect(go(m, () => m.cpu.pc === s.plan.entry)).toBe(true);
    const inIt = () => cartBetween(s.plan, m.cpu.pc), call = s.plan.routines!.call!;
    expect(go(m, () => m.cpu.pc === call)).toBe(true);
    const n = m.serving;
    expect(go(m, () => !inIt() && m.serving <= n, 400)).toBe(true);
    expect([cartFront(parts, m, m.cpu.pc), m.cpu.pc]).toEqual([part, asmAddrOf(part, 'part2.asm', vfs['part2.asm'].split('\n').findIndex(l => /^show:/.test(l)) + 2)]);
    // (its rts goes to the routines again)
    expect(go(m, () => inIt() && m.serving <= n)).toBe(true);
    expect(go(m, () => !inIt() && m.serving <= n, 400)).toBe(true);
    expect(cartFront(parts, m, m.cpu.pc)).toBe(main);
    expect(asmLineAt(main, m.cpu.pc - 1)).toEqual({ file: 'main.asm', line: vfs[f.main].split('\n').findIndex(l => /CartCall/.test(l)) + 1 });
  });
  for (const lang of ['kickass', '64tass'] as const) it.skipIf(!roms)(`what the run keeps is of the bank it was in, ${lang}`, () => {
    const f = cartFoundation({ name: 'My game', lang, profile: 'magicdesk', home: 'rom' }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
    const s = cartSettle(f.cart, { vfs, main: f.main, lang }), main = s.checks.get(f.main)!, part = s.checks.get('part2.asm')!;
    const parts = cartParts(s.plan, f.cart, p => s.checks.get(p || f.main) ?? null), spaces = cartSpaces(parts, s.plan.profile.bankSize), all = spindleCheck(main, [part]), front = spindleCheck(main, [part], part);
    const m = cartC64(all, s.plan.image!, s.plan, parts, { roms: roms! }, spaces), lines = (t: string, re: RegExp) => t.split('\n').findIndex(l => re.test(l)) + 1;
    expect([...spaces.bases]).toEqual([[0, { lo: 0x18000, hi: 0x18000 }], [1, { lo: 0x28000, hi: 0x28000 }]]);
    expect(go(m, () => m.cpu.pc === s.plan.entry)).toBe(true);
    // the program alone has run: none of the time is the other bank's, whose code is at the same addresses
    const call = lines(vfs[f.main], /CartCall/), to = s.plan.routines!.call!;
    expect(go(m, () => m.cpu.pc === to)).toBe(true);
    const ran = (c: AsmCheck) => { const p = asmProfile(spaces.program(c), m.profile); return Object.fromEntries([...p.byFile].map(([n, l]) => [n, [...l.keys()].sort((x, y) => x - y)])); };
    for (const c of [all, front]) { expect(Object.keys(ran(c))).toEqual(['main.asm']); expect(ran(c)['main.asm']).toContain(call); }
    // (by the addresses alone it would be: this is what was wrong)
    expect(asmProfile(front, { ...m.profile, cycles: m.profile.cycles.subarray(0x10000, 0x20000), runs: m.profile.runs.subarray(0x10000, 0x20000), calls: m.profile.calls } as unknown as Profile).byFile.has('part2.asm')).toBe(true);
    // in the second part, the call is known to be from the bank that is out now
    const a = asmAddrOf(part, 'part2.asm', lines(vfs['part2.asm'], /^show/) + 1)!;
    expect(go(m, () => m.cpu.pc === a && cartIsHere(parts[1], m, a))).toBe(true);
    const from = m.stack().filter(x => x.ret?.by === 'program').map(x => spaces.at(x.ret!.from!));
    expect(from.map(x => x && [x.c?.files[0], asmLineAt(x.c!, x.a)?.line])).toContainEqual(['main.asm', call]);
    expect(asmCallSite(front, m, spaces.at)).toMatchObject({ file: 'main.asm', line: call, by: 'jsr' });
    // and its own time is its own
    expect(go(m, () => m.cpu.pc === to + 3 || m.romBank() === 0)).toBe(true);
    const after = asmProfile(spaces.program(front), m.profile);
    expect(after.byFile.get('part2.asm')!.size).toBeGreaterThan(2);
    expect(after.byFile.get('part2.asm')!.has(lines(vfs['part2.asm'], /^show/) + 1)).toBe(true);
    expect(after.routines.find(r => r.name === 'show')).toMatchObject({ file: 'part2.asm' });
    expect(after.routines.find(r => r.name === 'start')).toMatchObject({ file: 'main.asm' });
    // an address in a bank that has no source is nobody's
    expect(spaces.at(0x1000_8000)).toEqual({ c: null, a: 0x8000 });
    expect(spaces.at(0x8000)).toBe(null);
  });
  it.skipIf(!roms)('knows when an interrupt is being served', () => {
    const f = cartFoundation({ name: 'My game', lang: 'kickass', profile: 'standard8', home: 'rom' }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
    const s = cartSettle(f.cart, { vfs, main: f.main, lang: 'kickass' }), main = s.checks.get(f.main)!, parts = cartParts(s.plan, f.cart, p => s.checks.get(p || f.main) ?? null);
    const m = cartC64(main, s.plan.image!, s.plan, parts, { roms: roms! });
    const loop = asmAddrOf(main, 'main.asm', vfs[f.main].split('\n').findIndex(l => /^loop:/.test(l)) + 2)!;
    expect(go(m, () => m.cpu.pc === loop)).toBe(true);
    expect(m.serving).toBe(0);
    expect(go(m, () => m.serving === 1)).toBe(true);
    expect(m.cpu.pc).toBeGreaterThan(0xff00);
    expect(go(m, () => m.serving === 0)).toBe(true);
    expect(main.asm.written[m.cpu.pc]).toBe(1);
  });
});

describe('what is put in it', () => {
  const base = newCart('x', 'cart.asm', 'magicdesk', 'payload'), prg = (at: number, n: number, v = 1) => Uint8Array.from([at & 255, at >> 8, ...new Uint8Array(n).fill(v)]);
  const main = prg(0x8000, 300);
  main.set([0x09, 0x80, 0xbc, 0xfe, 0xc3, 0xc2, 0xcd, 0x38, 0x30], 2);
  const files: Record<string, { bytes: Uint8Array; prg?: boolean; entry?: number }> = {
    '': { bytes: main, prg: true, entry: 0x8009 }, 'font.64c': { bytes: prg(0x3800, 2048) }, 'table.prg': { bytes: prg(0xc000, 500) }, 'here.prg': { bytes: prg(0x9000, 500) },
    'tune.sid': { bytes: makePsid(new Uint8Array(900).fill(5), 0x1000, 0x1000, 0x1003, 'Tune') }, 'bad.sid': { bytes: new Uint8Array(300) }, 'lib.asm': { bytes: prg(0xc000, 40), prg: true, entry: 0xc000 },
  };
  const at = (name: string, path: string, role: 'code' | 'data' | 'asset', more = {}) => ({ name, path, role, form: 'payload' as const, window: 'auto' as const, bank: null, offset: null, align: 1, ...more });
  const plan = (p: ReturnType<typeof newCart>) => cartPlan(p, path => files[path] ?? { problem: 'not there' }, cartPacker());
  it('data made for a place in RAM lies where there is room; what is made for the cartridge lies there', () => {
    const p = { ...base, placements: [...base.placements, at('font', 'font.64c', 'asset', { align: 2048 }), at('table', 'table.prg', 'data'), at('here', 'here.prg', 'data')] }, r = plan(p);
    expect(r.ok).toBe(true);
    expect(r.placements.slice(1).map(x => [x.at! % 2048, x.size, !!x.found])).toEqual([[0, 2048, true], [expect.any(Number), 500, true], [0x9000 % 2048, 500, false]]);
    expect(r.placements[3].at).toBe(0x9000);
    expect(r.notes.map(n => [n.level, n.text])).toEqual([
      ['info', 'The program sees font here, and the VIC does not: it sees no cartridge. Copy it to RAM to show it, or make it a resource.'],
      ['info', 'table is made for $c000: here it lies where there is room, and TABLE_AT is where.'],
    ]);
    // (the bytes themselves, without the load address)
    const q = r.placements[1], chip = r.image!.length > 0x40 ? 0x40 + q.bank! * 0x2010 + 0x10 + q.at! - 0x8000 : 0;
    expect([...r.image!.subarray(chip, chip + 2048)].every(v => v === 1)).toBe(true);
  });
  it('code is where it was assembled to, and it is said when that is not in the cartridge', () => {
    const r = plan({ ...base, placements: [...base.placements, at('lib', 'lib.asm', 'code'), at('table', 'table.prg', 'code')] });
    expect(r.notes.filter(n => n.level === 'err').map(n => n.text)).toEqual([
      'lib is assembled to $c000-$c027, and the C64 sees a bank at $8000-$9fff: begin it with * = $8000.',
      'table is a program for $c000-$c1f3, and the C64 sees a bank at $8000-$9fff: make it a resource, which is put there in RAM.',
    ]);
  });
  it('Window ROML on a 16 KB cartridge does not spill into ROMH with an explicit offset', () => {
    const ef = { ...newCart('x', 'cart.asm', 'easyflash', 'payload') };
    const r1 = plan({ ...ef, placements: [...ef.placements, at('font', 'font.64c', 'asset', { window: 'roml', bank: 1, offset: 0x1c00 })] });
    expect(r1.notes.filter(n => n.level === 'err').map(n => n.text)).toEqual([expect.stringContaining('ends past ROML\'s end from offset $1c00')]);
    const r2 = plan({ ...ef, placements: [...ef.placements, at('table', 'table.prg', 'data', { window: 'roml', bank: 1, offset: 0x2100 })] });
    expect(r2.notes.filter(n => n.level === 'err').map(n => n.text)).toEqual([expect.stringContaining('ends past ROML\'s end from offset $2100')]);
    // within ROML ($1800 + 2048 = $2000) fits cleanly
    const ok = plan({ ...ef, placements: [...ef.placements, at('font', 'font.64c', 'asset', { window: 'roml', bank: 1, offset: 0x1800 })] });
    expect(ok.ok).toBe(true);
    expect(ok.placements[1]).toMatchObject({ bank: 1, at: 0x9800, size: 2048 });
    // clash with EasyFlash's own start reports the offending placement even when two share a name
    const dup = plan({ ...ef, placements: [...ef.placements, at('dup', 'table.prg', 'data', { bank: 0, offset: 0x1000 }), at('dup', 'table.prg', 'data', { bank: 0, window: 'romh', offset: 0x1e00 })] });
    expect(dup.notes.find(n => n.level === 'err')).toMatchObject({ of: { list: 'placements', index: 2 }, text: expect.stringContaining('EasyFlash\'s start') });
  });
  it('a tune for a second SID where the cartridge has its register is said, a source\'s too', () => {
    const tune = (second?: number) => ({ bytes: psidFile({ data: new Uint8Array(900).fill(5), load: 0x1000, init: 0x1000, play: 0x1003, title: 'Tune', author: '', released: '', sids: [{ address: 0xd400 }, ...(second ? [{ address: second }] : [])] }) });
    const said = (profile: CartProfileKey, second: number | undefined, as: 'sid' | 'source') => {
      const p = { ...base, profile, resources: [{ name: 'music', path: as === 'sid' ? 'two.sid' : 'two.asm', whole: false, packed: true, at: null, bank: null }] };
      return cartPlan(p, path => (path === 'two.sid' ? tune(second) : path === 'two.asm' ? { bytes: prg(0x1000, 900), prg: true, entry: 0x1000, sids: second ? [second] : [] } : files[path]), cartPacker()).notes.filter(n => /second SID/.test(n.text)).map(n => [n.level, n.of?.list, n.text]);
    };
    for (const as of ['sid', 'source'] as const) {
      const file = as === 'sid' ? 'Two.sid' : 'Two.asm';
      for (const k of ['magicdesk', 'easyflash', 'ocean', 'c64gs'] as const) expect(said(k, 0xde00, as)).toEqual([['warn', 'resources', `${file} has music for a second SID at $de00, where the cartridge has its own register: each note would change the bank. Give it another address, $d420 say.`]]);
      expect(said('easyflash', 0xdf00, as)).toEqual([['warn', 'resources', expect.stringContaining('where an EasyFlash has RAM of its own')]]);
      // (the plain ones have no register, and most of the others nothing at $df00)
      for (const [k, at] of [['standard8', 0xde00], ['standard16', 0xde00], ['magicdesk', 0xdf00], ['magicdesk', 0xd420], ['easyflash', 0xd420], ['easyflash', undefined]] as const) expect(said(k, at, as)).toEqual([]);
    }
  });
  it('a tune is a resource at its own address, with its init and play by name', () => {
    const p = { ...base, resources: [{ name: 'music', path: 'tune.sid', whole: false, packed: true, at: null, bank: null }] }, r = plan(p);
    expect(r.notes).toEqual([]);
    expect(r.resources[0]).toMatchObject({ ram: { at: 0x1000, size: 900 }, packed: true, tune: { init: 0x1000, play: 0x1003 } });
    const labels = cartLabelsOf(p, r, () => null, new Map());
    expect(labels).toEqual(new Map([['MUSIC', new Map([['init', 0x1000], ['play', 0x1003]])]]));
    expect(cartNames(p, r, labels).get('MUSIC_play')).toMatchObject({ value: 0x1003, label: 'play' });
    const text = cartFileText(p, r, { checkOf: () => null, uses: new Set(['MUSIC_init', 'MUSIC_play']), was: '', lang: 'kickass' });
    expect(text).toMatch(/MUSIC_init = \$1000/);
    expect(text).toMatch(/MUSIC_play = \$1003/);
    // as a placement it is there, and cannot play from there; and a file that is no tune is said to be none
    expect(plan({ ...base, placements: [...base.placements, at('music', 'tune.sid', 'asset')] }).notes.map(n => [n.level, n.text])).toEqual([['warn', 'music plays only at $1000-$1383, in RAM: copy it there, or make it a resource, which CartLoad puts there.']]);
    expect(plan({ ...base, resources: [{ name: 'bad', path: 'bad.sid', whole: false, packed: true, at: null, bank: null }] }).notes.map(n => n.text)).toEqual(['bad.sid is not a PSID or RSID file.']);
  });
});

describe('the settings', () => {
  it('are kept in the project file, and mended as they are read', () => {
    const cart = { ...newCart('Ångström & co', 'cart.asm', 'magicdesk'), size: 128, resources: [{ name: 'level', path: 'data/level.bin', whole: false, packed: true, at: 0x4000, bank: null }] };
    expect(cart.name).toBe('ANGSTROM & CO');
    const p = createProject({ name: 'x', files: [], asm: { lang: 'kickass', main: 'main.asm', cart } });
    expect(p.asm?.cart).toEqual(cart);
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(p)))).asm?.cart).toEqual(cart);
    expect(tidyCart(null)).toBe(undefined);
    expect(tidyCart({ file: 'cart.asm', profile: 'nothing' })).toBe(undefined);
    // (a size the kind does not come in, a bank there is not, no list)
    expect(tidyCart({ file: 'cart.asm', profile: 'ocean', size: 256, output: 'C:\\x\\My game', fill: 300, placements: [{ path: 'a.bin', bank: 200, role: 'x', align: 3 }, 'x', { name: 'no path' }] })).toEqual({
      file: 'cart.asm', name: 'CARTRIDGE', profile: 'ocean', size: 0, output: 'My game.crt', fill: 255, routines: 0xc000, zp: 0xf7,
      placements: [{ name: '', path: 'a.bin', role: 'data', form: 'payload', window: 'auto', bank: null, offset: null, align: 1 }], resources: [],
    });
  });
  it('follow files that are renamed, and folders', () => {
    const cart = { ...newCart('x', 'cart.asm', 'magicdesk'), resources: [{ name: 'level', path: 'data/level.bin', whole: false, packed: true, at: 0x4000, bank: null }] };
    expect(cartRenamed(cart, 'data', 'files').resources[0].path).toBe('files/level.bin');
    expect(cartRenamed(cart, 'cart.asm', 'inc/cart.asm').file).toBe('inc/cart.asm');
    expect(cartRenamed(cart, 'dat', 'files')).toBe(cart);
    expect(cartRenamed(cart, '', 'files')).toBe(cart);
  });
});

describe('what the sources are told', () => {
  const game = (part: string) => ({
    'main.asm': '#import "cart.asm"\n* = $8000\n CartHeader(start)\nstart: CartStart()\n CartLoad(PART2_ID)\n CartCall(FX_BANK, FX_go)\n jsr PART2_show\n jmp *\n',
    'part2.asm': part, 'fx.asm': '#import "cart.asm"\n* = $8000\ngo: rts\n',
  });
  const cart = { ...newCart('x', 'cart.asm', 'magicdesk'), resources: [{ name: 'part2', path: 'part2.asm', whole: false, packed: true, at: null, bank: null }] };
  cart.placements.push({ name: 'fx', path: 'fx.asm', role: 'code', form: 'payload', window: 'auto', bank: 1, offset: null, align: 1 });
  // (the file would be written anew with every line that is half written, and the sources assembled again)
  for (const profile of CART_PROFILES) for (const home of CART_HOMES) it(`a source that does not assemble leaves the file as it is: ${profile.title}, ${home.title.toLowerCase()}`, () => {
    const f = cartFoundation({ name: 'My game', lang: 'kickass', profile: profile.key, home: home.key }), vfs = Object.fromEntries(f.files.map(x => [x.path, x.text]));
    // (and a table that lies where there is room)
    f.cart.placements.push({ name: 'table', path: 'table.bin', role: 'data', form: 'payload', window: 'auto', bank: null, offset: null, align: 256 });
    const files = { ...vfs, 'table.bin': new Uint8Array(3000).fill(1), 'main.asm': vfs['main.asm'] + (home.key === 'rom' ? '\n .fill 4500, 2\n'.replace('4500', profile.bankSize === 0x4000 ? '10' : '4500') : '\n .fill 300, 2\n') };
    const was = cartSettle(f.cart, { vfs: files, main: f.main, lang: 'kickass' });
    expect(was.plan.notes).toEqual([]);
    for (const broken of Object.keys(vfs).filter(x => x !== 'cart.asm')) {
      const text = files[broken as 'main.asm'] as string, now = cartSettle(f.cart, { vfs: { ...files, 'cart.asm': was.include, [broken]: text.replace(/\n( +lda text,x)/, '\n lda nowhere\n$1') }, main: f.main, lang: 'kickass' });
      expect(now.plan.notes.map(n => n.level)).toEqual(['err']);
      expect(now.include, broken).toBe(was.include);
    }
  });
  it('a part that does not assemble is the only thing that is wrong', () => {
    const was = cartSettle(cart, { vfs: game('* = $4000\nshow: rts\n'), main: 'main.asm', lang: 'kickass' });
    expect(was.plan.notes).toEqual([]);
    const now = cartSettle(cart, { vfs: { ...game('* = $4000\nshow: lda nowhere\n rts\n'), 'cart.asm': was.include }, main: 'main.asm', lang: 'kickass' });
    expect(now.checks.get('main.asm')!.problems).toEqual([]);
    expect(now.plan.notes.map(n => n.text)).toEqual([expect.stringContaining('Part2.asm: it does not assemble (part2.asm line 2')]);
    expect(now.include).toBe(was.include);
  });
  it('a label that is renamed or removed in a valid part is dropped from the file', () => {
    const was = cartSettle(cart, { vfs: game('* = $4000\nshow: rts\n'), main: 'main.asm', lang: 'kickass' });
    expect(was.plan.notes).toEqual([]);
    expect(was.include).toContain('PART2_show');
    const now = cartSettle(cart, { vfs: { ...game('* = $4000\ndraw: rts\n'), 'cart.asm': was.include }, main: 'main.asm', lang: 'kickass' });
    expect(now.checks.get('part2.asm')!.problems).toEqual([]);
    expect(now.include).not.toContain('PART2_show');
    expect(now.checks.get('main.asm')!.problems).toEqual([expect.objectContaining({ msg: expect.stringContaining('PART2_show') })]);
  });
  it('the names a program can use, and a program alone in RAM has no macros', () => {
    const s = cartSettle(cart, { vfs: game('* = $4000\nshow: rts\nother: rts\n'), main: 'main.asm', lang: 'kickass' });
    const labels = new Map([['PART2', new Map([['show', 0x4000], ['other', 0x4001]])], ['FX', new Map([['go', 0x8000]])]]);
    const names = cartNames(cart, s.plan, labels);
    expect(names.get('FX_go')).toMatchObject({ stem: 'FX', label: 'go', text: expect.stringContaining('bank 1') });
    expect(names.get('FX_BANK')).toMatchObject({ stem: 'FX', label: null });
    expect(Object.fromEntries([...names].map(([n, x]) => [n, x.value]))).toMatchObject({ FX_BANK: 1, FX_AT: 0x8000, FX_go: 0x8000, PART2_ID: 0, PART2_AT: 0x4000, PART2_show: 0x4000, PART2_other: 0x4001 });
    // (one that nobody uses is not in the file)
    expect(s.include).toContain('PART2_show');
    expect(s.include).not.toContain('PART2_other');
    const alone = cartSettle(newCart('x', 'cart.asm', 'magicdesk', 'wrapped'), { vfs: { 'main.asm': '#import "cart.asm"\n* = $4000\n lda #1\n jmp *\n' }, main: 'main.asm', lang: 'kickass' });
    expect(alone.plan.notes).toEqual([]);
    expect(alone.include).not.toContain('.macro');
    expect([...cartNamesIn(alone.include)]).toEqual([]);
    expect(alone.plan.entry).toBe(0x4000);
  });
  it('a cartridge with nothing in it that starts says so', () => {
    const none = { ...newCart('x', 'cart.asm', 'easyflash'), placements: [] };
    const plan = cartPlan(none, () => null, b => b);
    expect(plan.notes.map(n => n.text)).toEqual(['Nothing starts: one of the placements has to have the role Boot.']);
    expect(plan.image).toBe(null);
  });
  it('Ocean 32/128 KB covers $8000-$bfff while 512 KB leaves BASIC at $a000', () => {
    const ocean = newCart('x', 'cart.asm', 'ocean', 'wrapped');
    expect(cartOfProgram(ocean)).toEqual({ rom: false, end: 0xc000 });
    expect(cartOfProgram({ ...ocean, size: 128 })).toEqual({ rom: false, end: 0xc000 });
    expect(cartOfProgram({ ...ocean, size: 512 })).toEqual({ rom: false, end: 0xa000 });
    expect(cartOfProgram(ocean, 512)).toEqual({ rom: false, end: 0xa000 });
    // a RAM program at $a000 warns about the cartridge on 32 KB Ocean, and about BASIC ROM once automatic sizing grows it to 512 KB
    const prg = Uint8Array.from([0x00, 0xa0, 0x60]);
    const small = cartPlan(ocean, () => ({ bytes: prg, prg: true, entry: 0xa000 }), b => b);
    expect(small.kb).toBe(32);
    expect(small.notes.map(n => [n.level, n.text])).toEqual([['warn', expect.stringContaining('$8000-$bfff')]]);
    const big = cartPlan({ ...ocean, resources: [{ name: 'far', path: 'far.bin', whole: false, packed: false, at: 0x4000, bank: 16 }] }, path => (path ? { bytes: Uint8Array.of(1) } : { bytes: prg, prg: true, entry: 0xa000 }), b => b);
    expect(big.kb).toBe(512);
    expect(big.notes.map(n => [n.level, n.text])).toEqual([['warn', expect.stringContaining('under the BASIC ROM')]]);
  });
});
