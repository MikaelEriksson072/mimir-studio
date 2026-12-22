/* The script templates in Python (spec 10.3): each run as it is added, and with its settings set, on a program that
 * has what it is for; test for test what script-templates-js.test.ts (and script-loader.test.ts, for the loader's)
 * asks of the JavaScript ones, so that a template does the same in both languages, and everything a script is given
 * is used from Python. */
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CrtEdit, makeCrt, makeTap, readTape, readT64, DiskEdit, makeD64, openC64File, parseVsf, analyze, createProject, render, scriptBlocksData, libraryHash, makePsid, musicPlayData, parsePsid, checkScript, DEFAULT_PACK, debugLiveData, reasmDebugProgram, reasmMachine, type ReasmDebugProgram, JS_TEMPLATES, PY_TEMPLATES, makeDemo, packWithBrokkr, parsePrg, parseD64, readD64File, readSpindleDisk, runPy, scriptParams, setScriptParams, spinChunkName, spinScript, templateSource, type ScriptEnv, type ScriptLoaderData, type ScriptTemplate } from '../src';
import { findC64Roms } from '../src/node';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';
import { find, stage } from './helpers/gui-stage';

const KEY = 0x5a, TEXT = 'HELLO FROM THE GAME', SCREEN = 'GAME OVER';
const plain = [...TEXT].map(c => c.charCodeAt(0));
/** a program with an encrypted text, a plain one in PETSCII and one in screen codes, a jump table in two halves,
 *  run-length data and a routine that doubles A */
const program = fromSource('game.prg', [
  '.pc = $0810',
  'double: asl', '        rts',
  'r0:     lda #0', '        rts',
  'r1:     lda #1', '        rts',
  'r2:     sta $d020', '        rts',
  '.pc = $0900',
  'lo:     .byte <r0, <r1, <r2, <r0',
  '.pc = $0910',
  'hi:     .byte >r0, >r1, >r2, >r0',
  '.pc = $0920',
  `crypted: .byte ${plain.map(b => b ^ KEY).join(', ')}`,
  '.pc = $0940',
  `petscii: .byte ${plain.join(', ')}, 0`,
  '.pc = $0960',
  `screen: .byte 0, ${[...SCREEN].map(c => (c === ' ' ? 32 : c.charCodeAt(0) - 64)).join(', ')}, 0`,
  '.pc = $0980',
  'packed: .byte 3, $aa, 2, $bb, 5, $00, 1, $cc, 0',
].join('\n'));
const at = (b: number[]) => { for (let a = 0; a < program.bytes.length; a++) if (b.every((v, k) => program.bytes[a + k] === v)) return program.load + a; throw new Error('not there'); };
const R2 = at([0x8d, 0x20, 0xd0]);
const env: ScriptEnv = { files: [program], names: new Map([['double', 0x0810], ['lo', 0x0900], ['hi', 0x0910], ['crypted', 0x0920], ['packed', 0x0980]]) };
const template = (name: string) => PY_TEMPLATES.find(t => t.name === name)!;
/** a template's code with these settings (every one of them a setting it has) */
const source = (t: ScriptTemplate | string, values: Record<string, string> = {}): string => {
  const set = setScriptParams((typeof t === 'string' ? template(t) : t).source, { code: 'py' }, values);
  expect(set.skipped).toEqual([]);
  return set.source;
};
/** the template run with these settings (its scratchpads at $c000 on) */
const run = (t: ScriptTemplate, values: Record<string, string> = {}, extras = {}) => {
  let start = 0xc000;
  const pads = t.pads.map(p => { const q = { ...p, start }; start += p.size; return q; });
  return runPy(env, { source: source(t, values), pads }, extras);
};
/** a setting's name in JavaScript as Python writes it: minLength is MIN_LENGTH */
const capitals = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();

beforeAll(async () => { await loadPython(); });

describe('the Python templates', () => {
  it('are seventy-eight, the JavaScript ones one for one, each Python with a comment that says what it does and settings the Settings tab shows', () => {
    expect(PY_TEMPLATES.map(t => t.name)).toEqual(['xor_py', 'find_text', 'find_bytes', 'jump_table', 'rle_unpack', 'disk_files', 'call_many', 'sindri_unpack', 'sindri_run', 'brokkr_pack', 'loader_files', 'export_own', 'build_packed', 'sid_files', 'sid_notes', 'library_items', 'block_records', 'snapshot_state', 'script_tools', 'disk_make', 'tape_make', 'cart_program', 'cart_make', 'cart_list', 'asm_check', 'debug_trace', 'debug_profile', 'debug_c64', 'debug_live', 'debug_snapshots', 'screen_show', 'screen_hexdump', 'gui_xor', 'gui_sprites', 'gui_find', 'table_sine', 'waveform', 'colortable', 'table_records', 'code_unrolled', 'anim_star', 'anim_ball', 'anim_explosion', 'anim_cube', 'anim_walk', 'anim_rotate', 'anim_zoom', 'anim_flip', 'anim_dissolve', 'anim_invert', 'anim_mask', 'chars_water', 'chars_flames', 'chars_coin', 'chars_twinkle', 'chars_fade', 'chars_stripes', 'chars_scroll', 'chars_turn', 'chars_dissolve', 'chars_invert', 'chars_mask', 'bitmap_tunnel', 'bitmap_spiral', 'bitmap_ripples', 'bitmap_plasma', 'bitmap_waves', 'bitmap_invert', 'bitmap_mask', 'screen_plasma', 'screen_fire', 'screen_tunnel', 'screen_stars', 'screen_checker', 'screen_life', 'screen_scroll', 'screen_wipe', 'screen_shine']);
    expect(PY_TEMPLATES.length).toBe(JS_TEMPLATES.length);
    PY_TEMPLATES.forEach((t, i) => {
      const js = JS_TEMPLATES[i];
      // the JavaScript template of the same place in the list: its name (js in it is py), what the list shows of it,
      // its scratchpads, and its settings, each name in capitals
      expect(t.name).toBe(js.name.replace('js', 'py'));
      expect([t.title, t.about, t.pads, t.safe], t.name).toEqual([js.title, js.about, js.pads, js.safe]);
      expect(scriptParams(t.source, { code: 'py' }).map(p => p.name), t.name).toEqual(scriptParams(js.source, { code: 'js' }).map(p => capitals(p.name)));
      expect(t.source.split('\n')[1].slice(1), t.name).toBe(js.source.split('\n')[1].slice(2));
      expect(t.code).toBe('py');
      expect(t.source.startsWith(`# ${'='.repeat(76)}\n#  `)).toBe(true);
      expect(t.source.split('\n')[1]).toContain('Mimir template');
      expect(scriptParams(t.source, { code: 'py' }).length).toBeGreaterThan(0);
      // each setting's line says what it is
      for (const p of scriptParams(t.source, { code: 'py' })) expect(p.comment.length, `${t.name}.${p.name}`).toBeGreaterThan(8);
      // Python is as it is in a 64tass project too
      expect(templateSource(t, '64tass')).toBe(t.source);
      expect(checkScript(env, { source: t.source, code: 'py', pads: t.pads.map((p, k) => ({ ...p, start: 0xc000 + k * 0x4000 })) }).ok).toBe(true);
      // it is Python as Python is written: four spaces a level, no tabs, no ; at a line's end
      for (const l of t.source.split('\n')) {
        expect(l, t.name).not.toMatch(/\t/);
        if (!/^\s*#/.test(l)) expect(l, t.name).not.toMatch(/;$/);
        expect(/^ */.exec(l)![0].length % 4, `${t.name}: ${l}`).toBe(0);
      }
    });
    expect(template('call_many').safe).toBe(true);
  });

  it('are Python that runs: each as it is added ends well, or says what it has not got', () => {
    const ends = PY_TEMPLATES.map(t => [t.name, (run(t).error?.msg ?? '').replace(/:.*$/s, '')]);
    // (what a template, or what it uses, says of a thing that is not there is a RuntimeError, of a setting that does not fit a
    // ValueError: sid_notes' TUNE is 0 and the program has no tune; a name that is none, a member a thing has not
    // got and a line that is no Python would be a NameError, an AttributeError and a SyntaxError)
    expect(ends.filter(([, e]) => e !== '')).toEqual([['disk_files', 'RuntimeError'], ['sindri_run', 'RuntimeError'], ['brokkr_pack', 'RuntimeError'], ['loader_files', 'RuntimeError'], ['export_own', 'RuntimeError'],
      ['build_packed', 'RuntimeError'], ['sid_files', 'RuntimeError'], ['sid_notes', 'ValueError'], ['snapshot_state', 'RuntimeError'], ['cart_list', 'RuntimeError'], ['debug_trace', 'RuntimeError'], ['debug_profile', 'RuntimeError'], ['debug_c64', 'RuntimeError'], ['debug_live', 'RuntimeError'], ['debug_snapshots', 'RuntimeError'],
      // (the three with windows: this run has nobody to show one)
      ['gui_xor', 'RuntimeError'], ['gui_sprites', 'RuntimeError'], ['gui_find', 'RuntimeError']]);
  });

  it('XOR key byte decrypts a block into the scratchpad, or in place', () => {
    const r = run(template('xor_py'), { SOURCE: '"crypted"', LENGTH: String(plain.length), KEY: '0x5a' });
    expect(r.error).toBeUndefined();
    expect([...r.pads[0].bytes.subarray(0, plain.length)]).toEqual(plain);
    expect(r.changes).toEqual([]);
    expect(r.prints).toEqual([`$0920-$${(0x0920 + plain.length - 1).toString(16).padStart(4, '0')} EOR $5a -> $c000`]);
    const inPlace = run(template('xor_py'), { SOURCE: '0x0920', DEST: '0x0920', LENGTH: String(plain.length), KEY: '0x5a' });
    expect([...inPlace.changes[0].bytes]).toEqual(plain);
    expect(run(template('xor_py'), { LENGTH: '0x1000' }).error?.msg).toContain('LENGTH is more than the scratchpad result holds');
  });

  it('Find text finds the texts in PETSCII or in screen codes, and marks them when asked', () => {
    const r = run(template('find_text'));
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([`$0940-$${(0x0940 + TEXT.length - 1).toString(16).padStart(4, '0')}  ${TEXT}`, '1 text found']);
    expect(r.actions).toBeUndefined();
    const sc = run(template('find_text'), { SCREEN_CODES: 'True', MARK_THEM: 'True' });
    expect(sc.prints).toEqual([`$0961-$${(0x0961 + SCREEN.length - 1).toString(16).padStart(4, '0')}  ${SCREEN}`, '1 text found']);
    expect(sc.actions).toEqual([{ kind: 'mark', line: 0, start: 0x0961, end: 0x0961 + SCREEN.length, as: 'textsc' }]);
    expect(run(template('find_text'), { MIN_LENGTH: '40' }).prints).toEqual(['0 texts found']);
  });

  it('Find bytes finds a pattern, ?? for any byte', () => {
    const r = run(template('find_bytes'));
    expect(r.prints).toEqual([`$${R2.toString(16).padStart(4, '0')}  8d 20 d0 `, '1 place']);
    const any = run(template('find_bytes'), { PATTERN: '"a9 ?? 60"' });
    expect(any.prints).toHaveLength(3);
    expect(any.prints![2]).toBe('2 places');
    expect(run(template('find_bytes'), { PATTERN: '"zz"' }).error?.msg).toContain('PATTERN is hex bytes');
  });

  it('Name a jump table prints where its entries go, and names them when asked', () => {
    const t = template('jump_table');
    const r = run(t, { LO: '"lo"', HI: '"hi"', COUNT: '4' });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['  0  $0812  routine_00', '  1  $0815  routine_01', `  2  $${R2.toString(16).padStart(4, '0')}  routine_02`, '  3  $0812  (as an entry before)']);
    expect(r.actions).toBeUndefined();
    const named = run(t, { LO: '0x0900', HI: '0x0910', COUNT: '4', PREFIX: '"state"', NAME_THEM: 'True' });
    expect(named.actions).toEqual([
      { kind: 'name', line: 0, at: 0x0812, name: 'state_00' }, { kind: 'name', line: 0, at: 0x0815, name: 'state_01' }, { kind: 'name', line: 0, at: R2, name: 'state_02' }]);
    // a table of addresses less one
    expect(run(t, { LO: '"lo"', HI: '"hi"', COUNT: '1', PLUS_ONE: 'True' }).prints).toEqual(['  0  $0813  routine_00']);
  });

  it('Unpack RLE unpacks counts and bytes into the scratchpad', () => {
    const r = run(template('rle_unpack'), { SOURCE: '"packed"' });
    expect(r.error).toBeUndefined();
    expect([...r.pads[0].bytes.subarray(0, 12)]).toEqual([0xaa, 0xaa, 0xaa, 0xbb, 0xbb, 0, 0, 0, 0, 0, 0xcc, 0]);
    expect(r.prints).toEqual(['9 packed bytes -> 11 unpacked, at $c000']);
    expect(r.changes).toEqual([]);
  });

  it('Read the disk lists the directory, and copies a file into the scratchpad', () => {
    const disk = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/d64/mimir-demo.d64')));
    const sprite = readD64File(disk, parseD64(disk).files.find(f => f.name === 'SPRITE')!);
    const dir = run(template('disk_files'), {}, { disk });
    expect(dir.error).toBeUndefined();
    expect(dir.prints![0]).toMatch(/^MIMIR DEMO  /);
    expect(dir.prints!.slice(1).map(l => l.trim().split(/\s{2,}/))).toEqual([
      ['49', 'RASTER DEMO', 'PRG', expect.stringMatching(/^\$0801-\$[0-9a-f]{4}$/)], ['1', 'SPRITE', 'PRG', `$c000-$${(0xc000 + sprite.length - 3).toString(16)}`], ['1', 'NOTES', 'SEQ']]);
    const one = run(template('disk_files'), { FILE_NAME: '"SPRITE"' }, { disk });
    expect(one.prints).toEqual([`SPRITE: ${sprite.length - 2} bytes, loads at $c000`]);
    expect([...one.pads[0].bytes.subarray(0, sprite.length - 2)]).toEqual([...sprite.subarray(2)]);
    expect(run(template('disk_files')).error?.msg).toBe('RuntimeError: no disk is mounted: File, Mount disk image');
  });

  it('Call a routine calls it with every value and prints what it gives back', () => {
    const r = run(template('call_many'), { ROUTINE: '"double"', FIRST: '126', LAST: '129' });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['A=$7e  ->  A=$fc X=$00 Y=$00', 'A=$7f  ->  A=$fe X=$00 Y=$00', 'A=$80  ->  A=$00 X=$00 Y=$00  carry set', 'A=$81  ->  A=$02 X=$00 Y=$00  carry set']);
  });

  it('Show a screen puts the screen codes, colours and character set of the program on the C64 screen', () => {
    const r = run(template('screen_show'), { SCREEN_AT: '0x0960', COLORS_AT: '"packed"', BORDER: '"black"', BACKGROUND: '0' });
    expect(r.error).toBeUndefined();
    const s = r.screen!;
    expect(s).toMatchObject({ cols: 40, rows: 25, border: 0, background: 0, wrote: true });
    expect([...s.codes.subarray(1, 10)]).toEqual([...SCREEN].map(c => (c === ' ' ? 32 : c.charCodeAt(0) - 64)));
    expect(s.colors[0]).toBe(3);
    expect(s.font).toBeUndefined();
    expect(r.prints).toEqual(['Shown: $0960-$0d47, colours from $0980']);
    expect(run(template('screen_show'), { CHARSET_AT: '0x0800' }).screen!.font!.length).toBe(2048);
  });

  it('Hex dump on the screen fills the rows of the screen, more bytes a row on a wider screen', () => {
    const r = run(template('screen_hexdump'), { START: '"crypted"' });
    expect(r.error).toBeUndefined();
    const s = r.screen!, row0 = [...s.codes.subarray(0, 40)];
    // "0920 " in yellow, then the bytes
    expect(row0.slice(0, 4)).toEqual([0x30, 0x39, 0x32, 0x30]);
    expect(s.colors[0]).toBe(7);
    expect(r.prints).toEqual(['A dump of $0920 on the C64 screen: 8 bytes a row, 40 x 25']);
    const wide = run(template('screen_hexdump'), { START: '"crypted"' }, { screen: { cols: 80, rows: 30 } });
    expect(wide.prints).toEqual(['A dump of $0920 on the C64 screen: 16 bytes a row, 80 x 30']);
    // the 29th row (the last of the dump) starts at $0920 + 28 * 16
    expect([...wide.screen!.codes.subarray(28 * 80, 28 * 80 + 4)]).toEqual([0x30, 0x01, 0x05, 0x30]);
  });
});

describe('the Python templates that use Sindri', () => {
  const demo = makeDemo(), demoFile = parsePrg(demo.name, demo.prg), roms = findC64Roms();
  const runIn = (e: ScriptEnv, t: ScriptTemplate, values: Record<string, string>, extras = {}) => runPy(e, { source: source(t, values), pads: [] }, extras);

  it('Unpack with Sindri prints the layers and makes a file of the unpacked program', async () => {
    const p = await packWithBrokkr([{ name: demo.name, prg: demo.prg }], { ...DEFAULT_PACK, format: 'exomizer', effect: 'none' });
    const r = runIn({ files: [parsePrg('packed.prg', p.prg!)], names: new Map() }, template('sindri_unpack'), {});
    expect(r.error).toBeUndefined();
    expect(r.prints).toHaveLength(4);
    expect(r.prints![0]).toMatch(/^0  \$[0-9a-f]{4}  \S/);
    expect(r.prints![3]).toMatch(/^Unpacked \(Brokkr \/ Exomizer format \(stage 1\) → Brokkr \/ Exomizer format \(depacker\)\): \$[0-9a-f]{4}-\$[0-9a-f]{4}, \d+ bytes, starts at \$0810, \$01 = \$37$/);
    expect(r.made).toHaveLength(1);
    const made = r.made![0];
    expect(made.name).toBe('unpacked.prg');
    expect(made.bytes.subarray(demoFile.load - made.load!, demoFile.load - made.load! + demoFile.bytes.length)).toEqual(demoFile.bytes);
    expect(r.changes).toEqual([]);
  });

  it('Unpack with Sindri takes a file of the disk by its name, says when one is not packed, and makes no file with no name', () => {
    const disk = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/d64/mimir-demo.d64')));
    const r = runIn({ files: [demoFile], names: new Map() }, template('sindri_unpack'), { FILE_NAME: '"SPRITE"' }, { disk });
    expect(r.error).toBeUndefined();
    expect(r.prints![r.prints!.length - 1]).toMatch(/^Not unpacked\. /);
    expect(r.made).toBeUndefined();
    expect(runIn({ files: [demoFile], names: new Map() }, template('sindri_unpack'), { FILE_NAME: '"SPRITE"' }).error?.msg).toBe('RuntimeError: No disk is mounted: FILE_NAME needs one');
  });

  it.skipIf(!roms)('Run in a C64 starts the program with RUN, prints the screen and makes a file of its memory', () => {
    const e: ScriptEnv = { files: [demoFile], names: new Map() };
    const r = runIn(e, template('sindri_run'), { SECONDS: '1', SAVE_FROM: '0x0400', SAVE_TO: '0x07e8' }, { roms });
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toMatch(/^Ran 1 s, now at \$[0-9a-f]{4} after \d+ cycles; \$01 = \$3[0-7]$/);
    expect(r.prints!.length).toBeGreaterThan(1);
    expect(r.made!.map(m => [m.name, m.load, m.bytes.length])).toEqual([['memory_0400.prg', 0x0400, 1000]]);
    // the C64 screen of the script shows the C64's own
    expect(r.screen).toMatchObject({ cols: 40, rows: 25, wrote: true });
    // to an address: the demo's start, which RUN's SYS gets to
    const s = runIn(e, template('sindri_run'), { SECONDS: '2', STOP_AT: '0x0810' }, { roms });
    expect(s.prints![0]).toMatch(/^Got to \$0810 after \d+ cycles/);
    expect(s.made).toBeUndefined();
    // without the ROMs it says what it needs
    expect(runIn(e, template('sindri_run'), {}).error?.msg).toMatch(/^RuntimeError: sindri\.c64 needs the C64's ROM files/);
  });
});

describe('the Python template that uses Brokkr', () => {
  it('Pack with Brokkr prints each format\'s size, checks the packed file with Sindri and makes a file of it', () => {
    const demo = makeDemo(), demoFile = parsePrg(demo.name, demo.prg);
    const go = (values: Record<string, string>) => runPy({ files: [demoFile], names: new Map() }, { source: source('brokkr_pack', values), pads: [] });
    const r = go({});
    expect(r.error).toBeUndefined();
    expect(r.prints).toHaveLength(5);
    for (const [i, f] of ['exomizer', 'brokkr', 'fast'].entries()) expect(r.prints![i]).toMatch(new RegExp(`^${f} +\\d+ bytes +[\\d.]+ % smaller  unpacks in [\\d.]+ s$`));
    expect(r.prints![3]).toMatch(new RegExp(`^Packed \\(exomizer\\): ${demo.prg.length} -> \\d+ bytes, starts at \\$0810$`));
    expect(r.prints![4]).toBe('Checked: Sindri unpacks it to the program, byte for byte');
    expect(r.made!.map(m => [m.name, m.load])).toEqual([['packed.prg', 0x0801]]);
    expect(r.made![0].bytes.length).toBeLessThan(demo.prg.length);
    expect(r.changes).toEqual([]);
    // another format, unchecked, and no file
    const o = go({ FORMAT: '"brokkr"', CHECK: 'False', SAVE_AS: '""' });
    expect(o.prints![3]).toMatch(/^Packed \(brokkr\): /);
    // Brokkr's warnings are printed: its own format's decruncher has no room but on the screen here
    expect(o.prints!.slice(4)).toEqual([expect.stringMatching(/^Warning: The decruncher runs on the screen /)]);
    expect(o.made).toBeUndefined();
  });
});

describe('the Python template for the loader', () => {
  it('List the loader\'s files lists a real Spindle disk\'s jobs, group by group, and makes files of them', () => {
    const image = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/d64/spindle-demo.d64')));
    const d = readSpindleDisk(image)!;
    expect(d.jobs.length).toBeGreaterThan(0);
    const data: ScriptLoaderData = { name: 'Spindle', from: 'spindle-demo.d64', script: spinScript(d, 'spindle-demo.d64'),
      groups: d.jobs.map(j => ({ name: `job${j.n.toString(16).padStart(2, '0')}`, what: `job ${j.n} of spindle-demo.d64`, files: j.chunks.map(c => ({ name: spinChunkName(j, c).replace(/\.bin$/, '.prg'), load: c.start, bytes: c.bytes })) })) };
    const chunks = d.jobs.flatMap(j => j.chunks);
    const go = (values: Record<string, string>, loaders: ScriptLoaderData[] = [data]) => runPy(env, { source: source('loader_files', values), pads: [] }, { loaders });
    const r = go({});
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toBe(`Spindle on spindle-demo.d64: ${d.jobs.length} group${d.jobs.length === 1 ? '' : 's'}, ${chunks.length} file${chunks.length === 1 ? '' : 's'}`);
    expect(r.prints![1]).toBe('job01  (job 1 of spindle-demo.d64)');
    expect(r.prints).toHaveLength(1 + d.jobs.length + chunks.length);
    expect(r.prints![2]).toMatch(/^  job01_[0-9a-f]{4}\.prg +\$[0-9a-f]{4}-\$[0-9a-f]{4} +\d+ bytes$/);
    expect(r.made).toBeUndefined();
    // every file made a file, and the script printed
    const all = go({ SAVE_FILE: '"*"', SHOW_SCRIPT: 'True' });
    expect(all.made!.map(m => [m.load, m.bytes.length])).toEqual(chunks.map(c => [c.start, c.bytes.length]));
    expect(all.prints!.slice(r.prints!.length)).toEqual(data.script);
    // one by its name, without its extension
    const first = data.groups[0].files[0];
    expect(go({ SAVE_FILE: JSON.stringify(first.name.replace('.prg', '')) }).made!.map(m => m.name)).toEqual([first.name]);
    expect(go({ SAVE_FILE: '"nope"' }).error?.msg).toBe('RuntimeError: The loader has no file nope');
    expect(go({}, []).error?.msg).toMatch(/^RuntimeError: The mounted disk or tape has no loader Mimir knows/);
  });
});

describe('the Python template that writes the export', () => {
  it('Export with a header and a file list puts the line first in each source, adds the list and asks for the export', () => {
    const data = { name: 'demo', assembler: 'kickass', folder: null as string | null, main: 'a.asm', sources: ['a.asm', 'b.asm'], outDir: 'out',
      files: { 'a.asm': '.pc = $0810\n', 'b.asm': '.pc = $2000\n', 'build.bat': 'x', 'bin/a.bin': Uint8Array.of(1, 2) } };
    const go = (values: Record<string, string>, d = data) => runPy(env, { source: source('export_own', values), pads: [] }, { export: d });
    const r = go({});
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['demo (kickass): 5 files to a folder that is asked for', 'Changed: a.asm, b.asm', 'Added: FILES.txt']);
    expect(r.exports!.files['a.asm']).toBe('// Exported by a script\n.pc = $0810\n');
    expect(r.exports!.files['b.asm']).toBe('// Exported by a script\n.pc = $2000\n');
    expect((r.exports!.files['FILES.txt'] as string).split('\n').slice(0, 4).map(l => l.split(/\s+/))).toEqual([['a.asm', '36', 'source'], ['b.asm', '36', 'source'], ['build.bat', '1', 'script'], ['bin/a.bin', '2', 'binary']]);
    expect(r.exports).toMatchObject({ changed: ['a.asm', 'b.asm'], removed: [], elsewhere: false });
    // 64tass comments, no list, elsewhere
    const o = go({ LIST_FILE: '""', ELSEWHERE: 'True', HEADER: '"x"' }, { ...data, assembler: '64tass', folder: 'C:\\p\\source' });
    expect(o.prints![0]).toBe('demo (64tass): 4 files to a folder that is asked for');
    expect(o.exports!.files).toEqual({ 'a.asm': '; x\n.pc = $0810\n', 'b.asm': '; x\n.pc = $2000\n' });
    expect(o.exports!.elsewhere).toBe(true);
    expect(go({ HEADER: '""', LIST_FILE: '""' }, { ...data, folder: 'C:\\p\\source' }).prints).toEqual(['demo (kickass): 4 files to C:\\p\\source']);
  });
});

describe('the Python template that builds and starts', () => {
  it('Pack and start packs the program, asks for the check and for the packed file to be started', () => {
    const demo = makeDemo(), demoFile = parsePrg(demo.name, demo.prg);
    const data = { assembler: 'kickass', emulator: 'VICE', debugger: 'Retro Debugger', last: null as null | { ok: boolean; fresh: boolean; by: string; log: string; files: [] } };
    const go = (values: Record<string, string>, d = data) => runPy({ files: [demoFile], names: new Map() }, { source: source('build_packed', values), pads: [] }, { build: d });
    const r = go({});
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toBe('Not built yet');
    expect(r.prints![1]).toMatch(new RegExp(`^Packed \\(exomizer\\): ${demo.prg.length} -> \\d+ bytes, unpacks in [\\d.]+ s$`));
    expect(r.prints!.slice(2)).toEqual(['Then: Verify: the round-trip check (as F7)', expect.stringMatching(/^Then: packed\.prg \(\d+ bytes, loads at \$0801\) started in VICE with RUN$/)]);
    expect(r.builds!.map(b => b.kind)).toEqual(['verify', 'start']);
    const start = r.builds![1] as { kind: 'start'; prg: Uint8Array; name: string; debugger: boolean };
    expect(start.name).toBe('packed.prg');
    expect(start.prg.length).toBeLessThan(demo.prg.length);
    expect(start.debugger).toBe(false);
    // in the debugger, unchecked, after a build that is no longer of the program as it is
    const o = go({ VERIFY_FIRST: 'False', IN_DEBUGGER: 'True' }, { ...data, last: { ok: true, fresh: false, by: 'built-in', log: '', files: [] } });
    expect(o.prints![0]).toBe('Last build (built-in): OK, of the program before its last change');
    expect(o.builds).toEqual([expect.objectContaining({ kind: 'start', debugger: true })]);
  });
});

describe('the Python templates for SID music', () => {
  /** a player at $1000: init sets the volume, play starts a sawtooth note in each voice */
  const tune = fromSource('tune.prg', ['.pc = $1000', ' jmp init', ' jmp play', 'init: lda #$0f', ' sta $d418', ' rts',
    'play: ldx #14', 'v: lda #$10', ' sta $d400,x', ' sta $d401,x', ' lda #$21', ' sta $d404,x', ' lda #$09', ' sta $d405,x', ' txa', ' sec', ' sbc #7', ' tax', ' bpl v', ' rts'].join('\n'));
  const end = tune.load + tune.bytes.length;
  const data = { player: 'vice' as const, tunes: [{ name: 'music', file: 'tune.prg', start: 0x1000, end, init: 0x1000, play: 0x1003, why: [], score: 1, data: musicPlayData(tune.bytes, 0x1000, 0x1000, 0x1003) }] };
  const go = (name: string, values: Record<string, string> = {}, d: typeof data | null = data) =>
    runPy({ files: [tune], names: new Map([['music', 0x1000]]) }, { source: source(name, values), pads: [] }, { sid: d });

  it('List the music and make .sid files lists each tune, makes its .sid and asks for one to be played', () => {
    const r = go('sid_files');
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([`0: music  $1000-$${(end - 1).toString(16)}  init $1000  play $1003  3 notes in 5 s`]);
    expect(r.made!.map(m => m.name)).toEqual(['music.sid']);
    expect(parsePsid(r.made![0].bytes).data).toEqual(tune.bytes);
    expect(r.plays).toBeUndefined();
    const p = go('sid_files', { MAKE_FILES: 'False', AUTHOR: '"Me"', PLAY_TUNE: '0', PLAY_SONG: '2' });
    expect(p.made).toBeUndefined();
    expect(p.prints![1]).toBe('Then: music played in VICE: init $1000 with song $02, then play $1003 each frame');
    expect(p.plays).toHaveLength(1);
    expect(go('sid_files', { PLAY_TUNE: '3' }).error?.msg).toBe('ValueError: There is no tune 3: the program has 1');
    expect(go('sid_files', {}, null).error?.msg).toMatch(/^RuntimeError: The program has no music block/);
    // the author is written in the .sid
    expect(parsePsid(go('sid_files', { AUTHOR: '"Me"' }).made![0].bytes).author).toBe('Me');
  });

  it('Print the notes a tune plays prints each frame that differs, for a tune or for routines given', () => {
    const r = go('sid_notes');
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toBe('frame  voice 1          voice 2          voice 3          volume');
    expect(r.prints![1]).toBe('    0   --- none         --- none         --- none        15');
    expect(r.prints![2]).toMatch(/^    1  \*[A-G][-#]\d sawtooth {4}\*[A-G][-#]\d sawtooth {4}\*[A-G][-#]\d sawtooth {4}15$/);
    expect(r.prints![3]).toMatch(/^100 frames: 3 notes started, 13 SID registers written, play takes \d+ cycles at most$/);
    expect(r.prints).toHaveLength(4);
    // the routines given, in memory as the script has it
    const own = go('sid_notes', { TUNE: '-1', INIT: '"music"', PLAY: '0x1003', FRAMES: '10' }, null);
    expect(own.prints![3]).toMatch(/^10 frames: 3 notes started/);
    expect(go('sid_notes', { TUNE: '2' }).error?.msg).toMatch(/^ValueError: There is no tune 2: the program has 1/);
    expect(go('sid_notes', { TUNE: '-1', PLAY: '0x1000' }).prints!.at(-1)).toMatch(/^It does not play: /);
  });
});

describe('the Python template for the library', () => {
  const tune = fromSource('tune.prg', ['.pc = $1000', ' jmp init', ' jmp play', 'init: rts', 'play: rts'].join(String.fromCharCode(10)));
  const end = tune.load + tune.bytes.length;
  const sidData = { player: 'vice' as const, tunes: [{ name: 'music', file: 'tune.prg', start: 0x1000, end, init: 0x1000, play: 0x1003, why: [], score: 1, data: musicPlayData(tune.bytes, 0x1000, 0x1000, 0x1003) }] };
  const other = makePsid(Uint8Array.of(0x60, 0, 0, 0x60), 0x2000, 0x2000, 0x2003, 'Other');
  const sprites = new Uint8Array(128);
  const lib = (items: { kind: 'sid' | 'sprites'; file: string; name: string; data: Uint8Array }[]) => ({ dir: 'C:/Lib', formats: { mc: 'koala' as const, hires: 'art' as const },
    items: items.map(i => ({ ...i, added: 1, hash: libraryHash(i.data), from: { project: 'Game' } })) });
  const both = lib([{ kind: 'sid', file: 'Other.sid', name: 'Other', data: other }, { kind: 'sprites', file: 'ship.spr', name: 'ship', data: sprites }]);
  const go = (values: Record<string, string> = {}, library = both) =>
    runPy({ files: [tune], names: new Map() }, { source: source('library_items', values), pads: [] }, { sid: sidData, library });

  it('List the library and add the music lists the items, one kind or a search, and asks for the tunes it does not hold', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['C:/Lib: 2 items', `sid     Other                       ${String(other.length).padStart(6)} bytes  init $2000 play $2003, 1 song  (Game)`, 'sprites ship                           128 bytes  2 sprites  (Game)']);
    expect(r.library).toBeUndefined();
    expect(go({ KIND: '"sprites"' }).prints![0]).toBe('C:/Lib: 2 items, 1 listed');
    expect(go({ SEARCH: '"oth"' }).prints).toHaveLength(2);
    const a = go({ ADD_MUSIC: 'True', AUTHOR: '"Me"' });
    expect(a.prints!.at(-1)).toMatch(/^Then added: music \(SID, \d+ bytes\)$/);
    expect(a.library!.map(x => [x.kind, x.name, parsePsid(x.bytes).author])).toEqual([['sid', 'music', 'Me']]);
    // a tune the library holds already is not asked for again
    const has = go({ ADD_MUSIC: 'True' }, lib([{ kind: 'sid', file: 'music.sid', name: 'm', data: a.library![0].bytes }]));
    expect(has.prints!.at(-1)).toBe('music is in the library already: music.sid');
    expect(has.library).toBeUndefined();
  });
});

describe('the Python template for the debugger', () => {
  const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:', '    ldx #2', 'loop:', '    inc count', '    dex', '    bne loop', '    jsr sub', '    rts', 'sub:', '    lda #$41', '    rts', 'count: .byte 0', ''].join('\n');
  const asm = { name: 'demo', lang: 'kickass' as const, main: 'main.asm', args: [], files: { 'main.asm': MAIN }, paths: [{ path: 'main.asm', size: MAIN.length }], outside: {}, caret: null, selection: null };
  const go = (values: Record<string, string> = {}, project = true, bps: { file: string; line: number }[] = []) =>
    runPy(env, { source: source('debug_trace', values), pads: [] }, project ? { assembler: asm, debug: { breakpoints: bps, machine: 'memory' } } : {});

  it('Step through code traces an Assembler project\'s program: each instruction with the registers after it and its line', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'Started at $0810 start (main.asm line 4)',
      '$0810  a2 02     ldx #$02      A $00 X $02 Y $00 SP $fd nvdIzc  main.asm:4',
      '$0812  ee 1f 08  inc count     A $00 X $02 Y $00 SP $fd nvdIzc  main.asm:6',
      '$0815  ca        dex           A $00 X $01 Y $00 SP $fd nvdIzc  main.asm:7',
      '$0816  d0 fa     bne loop      A $00 X $01 Y $00 SP $fd nvdIzc  main.asm:8',
      '$0812  ee 1f 08  inc count     A $00 X $01 Y $00 SP $fd nvdIzc  main.asm:6',
      '$0815  ca        dex           A $00 X $00 Y $00 SP $fd nvdIZc  main.asm:7',
      '$0816  d0 fa     bne loop      A $00 X $00 Y $00 SP $fd nvdIZc  main.asm:8',
      '$0818  20 1c 08  jsr sub       A $41 X $00 Y $00 SP $fd nvdIzc  main.asm:9',
      '$081b  60        rts           A $41 X $00 Y $00 SP $ff nvdIzc  main.asm:10',
      'ended (it returned) at $0000: A $41 X $00 Y $00 SP $ff P $24, 11 instructions, 43 cycles',
    ]);
    expect(r.debug).toBeUndefined();
    // into the call, from a breakpoint, a byte watched; then the Assembler's own Debug asked for
    const s = go({ BREAK_AT: '"sub"', STEP_OVER: 'False', STEPS: '2', OPEN_DEBUG: 'True' });
    expect(s.prints).toEqual([
      'Started at $0810 start (main.asm line 4)',
      'Ran to $081c sub (main.asm line 12) after 8 instructions',
      '  $081c  a9 41     lda #$41      A $41 X $00 Y $00 SP $fb nvdIzc  main.asm:12',
      '  $081e  60        rts           A $41 X $00 Y $00 SP $fd nvdIzc  main.asm:13',
      'at $081b (main.asm line 10): A $41 X $00 Y $00 SP $fd P $24, 10 instructions, 37 cycles',
    ]);
    expect(s.debug).toEqual({ breakpoints: [{ file: 'main.asm', line: 12 }], open: { go: true } });
    const w = go({ WATCH_AT: '"count"', STEPS: '3' });
    expect(w.prints![2]).toBe('$0812  ee 1f 08  inc count     A $00 X $02 Y $00 SP $fd nvdIzc  main.asm:6  wrote $081f: $00 to $01');
    // the Assembler's breakpoints are the session's
    expect(go({ STEPS: '2' }, true, [{ file: 'main.asm', line: 6 }]).prints![2]).toMatch(/inc count .* main\.asm:6$/);
  });

  it('in another project it steps the program in memory from an address or a label', () => {
    const r = go({ START_AT: '"double"', STEPS: '5' }, false);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'Started at $0810 double',
      '$0810  0a        asl           A $00 X $00 Y $00 SP $fd nvdIZc',
      '$0811  60        rts           A $00 X $00 Y $00 SP $ff nvdIZc',
      'ended (it returned) at $0000: A $00 X $00 Y $00 SP $ff P $26, 2 instructions, 8 cycles',
    ]);
    expect(go({}, false).error?.msg).toMatch(/^RuntimeError: Set START_AT to where the code starts/);
    expect(go({ START_AT: '0x0810', OPEN_DEBUG: 'True' }, false).error?.msg).toMatch(/^RuntimeError: OPEN_DEBUG is for an Assembler project/);
  });

  const tpl = (name: string, values: Record<string, string> = {}, extras: Record<string, unknown> = {}) =>
    runPy(env, { source: source(name, values), pads: [] }, { assembler: asm, debug: { breakpoints: [], machine: 'memory' }, ...extras });

  it('Profile code says where a run\'s time went, what ran and what it wrote; a condition and a stop on a write end it sooner', () => {
    const r = tpl('debug_profile', { SHOW_TRACE: '2', TOP: '3' });
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'From $0810: 11 instructions, 43 cycles, ended (rts)',
      'Routines:',
      '  $0810 start                 35 cycles  81.4%  0 calls',
      '  $081c sub                    8 cycles  18.6%  1 calls',
      'Lines:',
      '  main.asm:6                  12 cycles  27.9%  2 runs',
      '  main.asm:9                   6 cycles  14.0%  1 runs',
      '  main.asm:10                  6 cycles  14.0%  1 runs',
      'Hottest instructions:',
      '  $0812  ee 1f 08  inc count              12 cycles  27.9%  2 runs',
      '  $0818  20 1c 08  jsr sub                 6 cycles  14.0%  1 runs',
      '  $081b  60        rts                     6 cycles  14.0%  1 runs',
      'Ran: $0810-$081e',
      'Wrote: $01fc-$01fd, $081f-$081f',
      'The last instructions:',
      '  $081e  rts                A $41 X $00 Y $00 SP $fb',
      '  $081b  rts                A $41 X $00 Y $00 SP $fd',
    ]);
    // the second time round the loop
    expect(tpl('debug_profile', { BREAK_AT: '"loop"', BREAK_WHEN: '"x == 1"' }).prints![0]).toBe('From $0810: 4 instructions, 13 cycles, stopped (breakpoint) at $0812 loop (main.asm line 6)');
    // a breakpoint with no condition: the first time there
    expect(tpl('debug_profile', { BREAK_AT: '"loop"' }).prints![0]).toBe('From $0810: 1 instructions, 2 cycles, stopped (breakpoint) at $0812 loop (main.asm line 6)');
    expect(tpl('debug_profile', { STOP_ON_WRITE: '"count"', SHOW_COVERAGE: 'False' }).prints).toEqual([
      'From $0810: 1 instructions, 2 cycles, stopped before a write of $081f at $0812 loop (main.asm line 6)',
      'Routines:', '  $0810 start                  2 cycles 100.0%  0 calls', 'Lines:', '  main.asm:4                   2 cycles 100.0%  1 runs',
      'Hottest instructions:', '  $0810  a2 02     ldx #$02                2 cycles 100.0%  1 runs',
    ]);
    expect(tpl('debug_profile', { BREAK_AT: '"loop"', BREAK_WHEN: '"x =="' }).error?.msg).toMatch(/^ValueError: BREAK_WHEN: /);
    // another project: the program in memory from a label
    const o = runPy(env, { source: source('debug_profile', { START_AT: '"double"' }), pads: [] }, {});
    expect([o.error, o.prints![0], o.prints![2]]).toEqual([undefined, 'From $0810: 2 instructions, 8 cycles, ended (rts)', '  $0810 double                 8 cycles 100.0%  0 calls']);
  });

  const roms = findC64Roms();
  it.skipIf(!roms)('Debug in a whole C64 starts the program as Debug does, runs it to a breakpoint, a raster line and for frames, and shows the screen, the interrupts and the chips', () => {
    const c64 = { roms, debug: { breakpoints: [], machine: 'c64' } };
    const r = tpl('debug_c64', { FRAMES: '3', SHOW_CHIPS: 'True' }, c64);
    expect(r.error).toBeUndefined();
    expect(r.prints!.slice(0, 9)).toEqual([
      'Started at $0810 start (main.asm line 4), RUN typed at READY',
      '3 frames: at $e5cd (raster line 224 cycle 45, 0.06 s)',
      'the whole C64 at $e5cd: A $00 X $00 Y $0a SP $f2 P $22, raster line 224 cycle 45, 0.06 s',
      'The screen:',
      '      **** COMMODORE 64 BASIC V2 ****',
      '   64K RAM SYSTEM  38911 BASIC BYTES FREE',
      '  READY.',
      '  RUN',
      '  READY.',
    ]);
    expect(r.prints![9]).toMatch(/^Interrupts: 1 routines in \d+ frames, \d\.\d% of the frame's time$/);
    expect(r.prints![10]).toMatch(/^ {2}\$ff48 irq \(cia1\) on line [\d, ]+: \d+-\d+ cycles, 1 a frame$/);
    expect(r.prints![11]).toBe('$01 $37, raster line 224 cycle 45');
    expect(r.prints![14]).toBe('  VIC  $d020: 0e 06 01 02 03 04 00 01 02 03 04 05 06 07 4c');
    expect(r.prints![15]).toMatch(/^ {2}CIA1 port A \$7f port B \$ff, timer A \$[0-9a-f]{4} \(latch \$4025\), timer B \$ffff, interrupts \$00 of \$01$/);
    // to a breakpoint with a condition, then to a raster line
    const s = tpl('debug_c64', { BREAK_AT: '"sub"', BREAK_WHEN: '"x == 0 && a == 0"', RASTER_LINE: '100', FRAMES: '0', SHOW_SCREEN: 'False', SHOW_RASTER: 'False' }, c64);
    expect([s.error, s.prints!.slice(0, 3)]).toEqual([undefined, [
      'Started at $0810 start (main.asm line 4), RUN typed at READY',
      'To the breakpoint: at $081c sub (main.asm line 12) (raster line 225 cycle 10, 0.00 s)',
      'To raster line 100: at $e5cd (raster line 100 cycle 1, 0.01 s)',
    ]]);
    // from an address, keys typed and the joystick held for the frames
    const k = tpl('debug_c64', { START_AT: '"start"', FRAMES: '2', TYPE_TEXT: '"A"', JOYSTICK: '"fire"', USE_BREAKPOINTS: 'False', SHOW_RASTER: 'False' }, c64);
    expect([k.error, k.prints![0]]).toEqual([undefined, expect.stringMatching(/^Started at \$0810 start \(main\.asm line 4\)/)]);
    // the C64 is the script's own: nothing is asked of the app, nothing of the program is changed
    expect([r.debug, r.changes, s.changes]).toEqual([undefined, [], []]);
    expect(tpl('debug_c64').error?.msg).toMatch(/^RuntimeError: debug\.c64: a whole C64 needs the ROM files of VICE/);
  });

  it.skipIf(!roms)('Snapshots takes a snapshot of a whole C64, sets it back to it for each try, says what each try left, and lists the app\'s debugger\'s', () => {
    const c64 = { roms, debug: { breakpoints: [], machine: 'c64' } };
    const r = tpl('debug_snapshots', { FRAMES: '10', TRY_FRAMES: '5', TRIES: '"fire, left"', PORT: '1', SHOW_MOST: '3', TO: '0x0800' }, c64);
    expect(r.error).toBeUndefined();
    // (the joystick in port 1 is on the keyboard's lines: at READY the KERNAL's scan reads it as keys)
    expect(r.prints).toEqual([
      'The snapshot "start": 0.20 s, at $e5d4',
      'With nothing held 2 bytes changed in 5 frames',
      'Joystick fire: 13 bytes are not as with nothing held',
      '  $0091: ff with nothing held, ef with fire',
      '  $00c5: 40 with nothing held, 3c with fire',
      '  $00cb: 40 with nothing held, 3c with fire',
      '  … and 6 more places',
      'Joystick left: 13 bytes are not as with nothing held',
      '  $0091: ff with nothing held, fb with left',
      '  $00c5: 40 with nothing held, 32 with left',
      '  $00cb: 40 with nothing held, 32 with left',
      '  … and 6 more places',
      'Kept: start, nothing held, fire, left',
      'The debugger has no snapshot (Snapshots in its row, or Ctrl+F9 while it debugs in the whole C64)',
    ]);
    expect([r.debug, r.changes]).toEqual([undefined, []]);
    // the app's debugger's snapshots, each with what is not as in the one before it; and one more asked for
    const snap = (id: number, name: string, seconds: number, at2: number[], earlier = false) => {
      const mem = new Uint8Array(0x10000); mem.set(at2, 2);
      return { id, name, time: `${seconds.toFixed(2)} s`, where: `$${(0x0810 + id).toString(16).padStart(4, '0')}`, earlier, regs: { pc: 0x0810 + id, a: 0, x: 0, y: 0, s: 0xf6, p: 0x24 }, cycles: 0, instructions: 0, seconds, raster: { line: 0, cycle: 0 }, port: 0x37, mem, io: null, screen: [], picture: null };
    };
    const a = tpl('debug_snapshots', { FRAMES: '0', TRY_FRAMES: '1', TRIES: '""', TAKE_IN_APP: '"from the script"' }, { roms, debug: { breakpoints: [], machine: 'c64', snapshots: [snap(1, 'Snapshot 1', 1.5, [1, 2, 3], true), snap(2, 'the boss', 12.25, [1, 9, 9])] } });
    expect([a.error, a.prints!.slice(2)]).toEqual([undefined, [
      'Kept: start, nothing held',
      'The debugger\'s snapshots:',
      '  Snapshot 1: 1.50 s, at $0811 (an earlier Debug)',
      '  the boss: 12.25 s, at $0812, 2 bytes not as in Snapshot 1',
      'Asked of the debugger: take the snapshot "from the script"',
    ]]);
    expect(a.debug).toEqual({ commands: [{ do: 'snapshot', name: 'from the script' }] });
    expect(tpl('debug_snapshots').error?.msg).toMatch(/^RuntimeError: debug\.c64: a whole C64 needs the ROM files of VICE/);
  });

  it('Ask the debugger reads the app\'s debugger as it stands and tells it what to do; one that is not on is started', () => {
    const off = tpl('debug_live', { START_IT: 'True', THEN_DO: '"over"', TIMES: '2' });
    expect([off.error, off.prints, off.debug]).toEqual([undefined, [
      'The Assembler\'s debugger, in memory: not debugging', '0 breakpoints', 'Debug is started when the run has ended', 'Asked: step over', 'Asked: step over',
    ], { open: { go: false }, commands: [{ do: 'over' }, { do: 'over' }] }]);
    expect(tpl('debug_live').debug).toBeUndefined();
    expect(tpl('debug_live', { THEN_DO: '"jump"', START_IT: 'True' }).error?.msg).toBe('ValueError: THEN_DO is step, over, out, loop, continue or stop, not jump');
    // continue is a word of Python's: the template asks for it as continue_
    expect(tpl('debug_live', { THEN_DO: '"continue"', START_IT: 'True' }).debug).toEqual({ open: { go: false }, commands: [{ do: 'continue' }] });
    expect(runPy(env, { source: template('debug_live').source, pads: [] }, {}).error?.msg).toMatch(/^RuntimeError: This run has no debugger to ask/);

    // the re-assembler's Debug in memory, in a call
    const hx = (n: number) => '$' + n.toString(16).padStart(4, '0');
    const p = reasmDebugProgram(analyze(createProject({ name: 'game', files: [program] })), {}, { from: 0x0810 }) as ReasmDebugProgram, m = reasmMachine(p);
    m.poke(0x0810, 0x20); m.poke(0x0811, R2 & 0xff); m.poke(0x0812, R2 >> 8);
    m.step();
    const live = debugLiveData(m, { in: 'reassembler', running: false, place: { kind: 'listing', address: m.cpu.pc, at: m.cpu.pc }, line: null, where: 'r2', hits: [[R2, 1], [0x0810, 0]], has: ['game.prg'] });
    const marks = { breakpoints: [R2], conds: {}, accessStops: [{ start: 0xd020, end: 0xd021, on: 'write' as const }], watches: [0xd020, 0x0900] };
    const on = runPy(env, { source: source('debug_live', { MEMORY_AT: '"lo"', THEN_DO: '"step"', RUN_TO: '"double"', SHOW_TRACE: '1' }), pads: [] },
      { debug: { kind: 'reassembler', breakpoints: [], machine: 'memory', marks, live } });
    expect([on.error, on.prints, on.debug]).toEqual([undefined, [
      'The re-assembler\'s debugger, in memory: stopped at r2',
      '1 breakpoints, 1 stops on access, 2 watches',
      'A $00 X $00 Y $00 SP $fb nvdIzc, 1 instructions, 6 cycles',
      'Next: sta $d020',
      'The breakpoint at ' + hx(R2) + ' was reached 1 times',
      'In a call from $0810 to ' + hx(R2) + ', returns to $0813',
      'The last instructions:',
      '  $0810  jsr ' + hx(R2) + '          A $00 X $00 Y $00 SP $fd',
      '$0900: ' + [...program.bytes.subarray(0x0900 - program.load, 0x0910 - program.load)].map(b => b.toString(16).padStart(2, '0')).join(' '),
      'Asked: step', 'Asked: run to $0810',
    ], { commands: [{ do: 'step', n: 1 }, { do: 'runTo', at: 0x0810 }] }]);
  });
});

describe('the Python template for the Assembler', () => {
  const MAIN = ['BasicUpstart2(start)', '* = $0810', 'start:', '    ldx #4', 'loop:', '    dex', '    bne loop', '    rts', ''].join('\n');
  const asm = (main = MAIN) => ({ name: 'demo', lang: 'kickass' as const, main: 'main.asm', args: [], files: { 'main.asm': main, 'data/table.bin': Uint8Array.of(1, 2, 3) }, paths: [{ path: 'main.asm', size: main.length }, { path: 'data/table.bin', size: 3 }], outside: {}, caret: { file: 'main.asm', line: 6 }, selection: { file: 'main.asm', from: 6, to: 7 } });
  const go = (values: Record<string, string> = {}, data: ReturnType<typeof asm> | null = asm()) => runPy(env, { source: source('asm_check', values), pads: [] }, { assembler: data });

  it('Check the Assembler project lists the files, checks the program, prints its names and the cycles of the lines selected', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'the Assembler project demo: 1 source, main main.asm, Kick Assembler',
      '  data/table.bin              data, 3 bytes',
      '  main.asm                    source, 9 lines  (the main file)',
      'main.asm: 18 bytes at $0801-$0815, starts at $0810',
      '  start               $0810  main.asm line 4',
      '  loop                $0812  main.asm line 6',
      'main.asm lines 6-7: 4 cycles ($0812-$0814, 1 branches, 0 calls)',
    ]);
    expect([r.made, r.assembler]).toEqual([undefined, undefined]);
    // an export as a file of the run, and the size written on the main file's first line: asked of the Assembler
    const w = go({ LIST_NAMES: 'False', EXPORT_AS: '"vs"', SIZE_COMMENT: 'True' });
    expect(w.error).toBeUndefined();
    expect(w.prints!.slice(-2)).toEqual([expect.stringMatching(/^Saved as demo\.vs, \d+ characters$/), 'On the first line of main.asm: // 18 bytes, $0801-$0815, starts at $0810']);
    expect([w.made![0].name, new TextDecoder().decode(w.made![0].bytes)]).toEqual(['demo.vs', 'al C:0810 .start\nal C:0812 .loop\n']);
    expect(w.assembler!.writes.map(x => [x.path, x.isNew, x.text!.split('\n').slice(0, 2)])).toEqual([['main.asm', false, ['// 18 bytes, $0801-$0815, starts at $0810', 'BasicUpstart2(start)']]]);
    // an export that is bytes (the JavaScript test has none): the load address and $0801-$0815
    const b = go({ LIST_NAMES: 'False', EXPORT_AS: '"prg"' });
    expect([b.error, b.prints!.at(-1), b.made!.map(x => [x.name, x.bytes.length, x.bytes[0], x.bytes[1]])]).toEqual([undefined, 'Saved as demo.prg, 23 bytes', [['demo.prg', 23, 0x01, 0x08]]]);
    // run again on the changed source, the comment is replaced, not put in again
    const again = go({ SIZE_COMMENT: 'True', LIST_NAMES: 'False' }, asm(w.assembler!.writes[0].text!.replace('ldx #4', 'ldx #4\n    nop')));
    expect(again.assembler!.writes[0].text!.split('\n').slice(0, 2)).toEqual(['// 19 bytes, $0801-$0816, starts at $0810', 'BasicUpstart2(start)']);
    // what does not assemble: the problems, and nothing else
    const bad = go({}, asm(MAIN.replace('dex', 'dxe')));
    expect(bad.prints!.slice(3)).toEqual([expect.stringMatching(/^main\.asm: 1 problem: main\.asm line 6: /), expect.stringMatching(/^ {2}main\.asm line 6: /)]);
  });

  it('in another project it assembles a routine of its own and calls it', () => {
    const r = go({}, null);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      'This is not an Assembler project: a routine of the script\'s own, script.asm: 15 bytes at $c000-$c00e, starts at $c000',
      'Called at $c000: result = 21 (7 times 3), the loop 8 cycles a pass',
    ]);
    expect(go({ ROUTINE_AT: '0x9000' }, null).prints![1]).toMatch(/^Called at \$9000: result = 21 /);
  });
});

describe('the Python templates for cartridges', () => {
  it('Make a cartridge of the program makes a Magic Desk cartridge that starts it, saves it and starts it in VICE', () => {
    const r = runPy(env, { source: source('cart_program', {}), pads: [] }, {});
    expect(r.error).toBeUndefined();
    const end = program.load + program.bytes.length, h = (v: number) => '$' + v.toString(16).padStart(4, '0');
    expect(r.prints![0]).toBe('"MIMIR"  Magic Desk (Domark, HES Australia) (type 19), 8K mode (EXROM 0, GAME 1), 4 chips, 32 KB');
    expect(r.prints!.slice(-2)).toEqual([`The program: ${h(program.load)}-${h(end - 1)}, ${program.bytes.length} bytes, started at ${h(program.load)}`, 'Saved as mimir.crt, 32896 bytes']);
    const c = CrtEdit.open(r.made![0].bytes, r.made![0].name);
    expect([c.hw, c.name, c.start]).toEqual([19, 'MIMIR', { kind: 'cbm80', cold: 0x8009, warm: 0xfe5e }]);
    // the program is in the cartridge, after its boot
    const rom = c.chips[0].data, where = Buffer.from(rom).indexOf(Buffer.from(program.bytes));
    expect(where).toBeGreaterThan(9);
    expect(Array.from(rom.subarray(where - 4, where))).toEqual([0x58, 0x4c, program.load & 0xff, program.load >> 8]);
    expect(r.cartridge).toBeUndefined();
    // started where it is said, by a label; saved under a name and started in VICE
    const s = runPy(env, { source: source('cart_program', { CART_NAME: '"GAME"', START_AT: '"double"', SAVE_AS: '"game"', RUN_IT: 'True' }), pads: [] }, {});
    expect(s.error).toBeUndefined();
    expect(s.prints!.slice(-2)).toEqual([`The program: ${h(program.load)}-${h(end - 1)}, ${program.bytes.length} bytes, started at $0810`, 'Saved as game.crt, 32896 bytes']);
    expect([s.made![0].name, s.cartridge!.name, s.cartridge!.chips, s.cartridge!.total]).toEqual(['game.crt', 'game.crt', 4, 32768]);
  });

  it('Make a cartridge of a standard structure makes one with the program\'s bytes in its boot bank and its start set', () => {
    const rom = fromSource('rom.prg', ['.pc = $8000', '.word start, start', '.byte $c3, $c2, $cd, $38, $30', 'start: inc $d020', 'jmp start'].join('\n'));
    const romEnv: ScriptEnv = { files: [rom], names: new Map([['start', 0x8009]]) };
    const go = (values: Record<string, string> = {}, e = romEnv) => runPy(e, { source: source('cart_make', values), pads: [] }, {});
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '"MIMIR"  Normal cartridge (type 0), 8K mode (EXROM 0, GAME 1), 1 chip, 4 KB',
      '  0  bank   0  $8000-$8fff   4096 bytes  ROM',
      `${rom.bytes.length} bytes of the program in the boot bank, which starts at $8009`,
      'Saved as mimir.crt, 4176 bytes',
    ]);
    const c = CrtEdit.open(r.made![0].bytes);
    expect(Array.from(c.chips[0].data.subarray(0, rom.bytes.length))).toEqual(Array.from(rom.bytes));
    expect(c.chips[0].data[rom.bytes.length]).toBe(0xff);
    // another structure and size, the cold start set, the structures listed, started in VICE
    const o = go({ STRUCTURE: '"ocean"', ROM_SIZE: '131072', CART_NAME: '"BIG"', COLD_START: '0x8010', LIST_STRUCTURES: 'True', SAVE_AS: '"big"', RUN_IT: 'True' });
    expect(o.error).toBeUndefined();
    expect(o.prints!.slice(0, 2)).toEqual(['normal        0  Normal cartridge (8K or 16K mode): 4 KB, 8 KB, 12 KB, 16 KB', 'ulti          0  Normal cartridge in Ultimax mode: 4 KB, 8 KB, 16 KB']);
    expect(o.prints![84]).toBe('"BIG"  Ocean (type 5), 16K mode (EXROM 0, GAME 0), 16 chips, 128 KB');
    expect(o.prints!.slice(-2)).toEqual([`${rom.bytes.length} bytes of the program in the boot bank, which starts at $8010`, 'Saved as big.crt, 131392 bytes']);
    expect([o.cartridge!.name, o.cartridge!.type, o.cartridge!.chips]).toEqual(['big.crt', 'Ocean', 16]);
    // a program that is not at the chips' addresses leaves them empty
    const none = go({}, env);
    expect(none.prints!.at(-2)).toBe('0 bytes of the program in the boot bank, which has no CBM80 vectors and no reset vector yet');
    expect(go({ STRUCTURE: '"nothing"' }).error?.msg).toMatch(/^TypeError: cartridges\.create: "nothing" is no standard structure/);
    expect(go({ ROM_SIZE: '5000' }).error?.msg).toMatch(/^ValueError: cartridges\.create: Normal cartridge \(8K or 16K mode\) \(normal\) does not come with 5000 bytes/);
  });

  it('List the cartridge prints the project\'s cartridge: its chips, how it starts and each bank', () => {
    const boot = new Uint8Array(8192).fill(0xff); boot.set([0x09, 0x80, 0x5e, 0xfe, 0xc3, 0xc2, 0xcd, 0x38, 0x30, 0x78]);
    const crt = makeCrt({ name: 'GAME', hw: 19, exrom: 0, game: 1, chips: [boot, new Uint8Array(8192).fill(1), new Uint8Array(8192).fill(0xff)].map((bytes, bank) => ({ bank, load: 0x8000, bytes })) });
    const go = (values: Record<string, string> = {}, c: Uint8Array | null = crt) => runPy(env, { source: source('cart_list', values), pads: [] }, { cartridges: c ? { name: 'game.crt', bytes: c } : null });
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual([
      '"GAME"  Magic Desk (Domark, HES Australia) (type 19), 8K mode (EXROM 0, GAME 1), 3 chips, 24 KB',
      '  0  bank   0  $8000-$9fff   8192 bytes  ROM', '  1  bank   1  $8000-$9fff   8192 bytes  ROM', '  2  bank   2  $8000-$9fff   8192 bytes  ROM',
      'It starts at $8009 (the CBM80 vectors; RESTORE goes to $fe5e)',
      'bank 0: $8000-$9fff, CBM80: cold $8009, warm $fe5e', 'bank 1: $8000-$9fff', 'bank 2: $8000-$9fff, empty',
    ]);
    expect(r.made).toBeUndefined();
    const few = go({ MAX_BANKS: '1', SAVE_AS: '"copy"' });
    expect(few.prints!.slice(-3)).toEqual(['bank 0: $8000-$9fff, CBM80: cold $8009, warm $fe5e', '… and 2 more banks', `Saved as copy.crt, ${crt.length} bytes`]);
    expect(Buffer.from(few.made![0].bytes).equals(Buffer.from(crt))).toBe(true);
    expect(go({}, null).error?.msg).toMatch(/^RuntimeError: The project was not opened from a cartridge/);
  });
});

describe('the Python template for tapes', () => {
  const inDatasette = makeTap({ files: [{ name: 'INTRO', data: Uint8Array.of(0x60), load: 0x0810 }, { name: 'LEVEL', data: new Uint8Array(40).fill(9), load: 0x4000 }] });
  const go = (values: Record<string, string> = {}, tape: Uint8Array | null = inDatasette) =>
    runPy(env, { source: source('tape_make', values), pads: [] }, { tapes: tape ? { name: 'game.tap', bytes: tape } : null });

  it('Make a tape of the program makes a TAP or a T64 with the program on it, copies the datasette\'s tape, saves and inserts it', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    const end = program.load + program.bytes.length;
    expect(r.prints![0]).toBe(` 0  "PROGRAM"          PRG   $${program.load.toString(16).padStart(4, '0')}-$${(end - 1).toString(16).padStart(4, '0')}  ${String(program.bytes.length).padStart(5)} bytes`);
    expect(r.prints![1]).toMatch(/^Saved as mimir\.tap, \d+ bytes, \d+(\.\d)? seconds of tape$/);
    const made = readTape(r.made![0].bytes);
    expect(made.files.map(f => [f.name, f.load, f.errors])).toEqual([['PROGRAM', program.load, []]]);
    expect(made.files[0].data).toEqual(program.bytes);
    expect(r.tape).toBeUndefined();
    // a T64, with the datasette's tape's files copied onto it, and put in the datasette
    const a = go({ KIND: '"t64"', TAPE_NAME: '"COLLECTION"', FILE_NAME: '"GAME"', COPY_MOUNTED: 'True', SAVE_AS: '"all"', INSERT_IT: 'True' });
    expect(a.error).toBeUndefined();
    expect(a.prints!.slice(0, 3).map(l => l.slice(0, 22).trimEnd())).toEqual([' 0  "GAME"', ' 1  "INTRO"', ' 2  "LEVEL"']);
    expect(a.prints!.at(-1)).toMatch(/^Saved as all\.t64, \d+ bytes$/);
    expect(readT64(a.made![0].bytes).files.map(f => [f.name, f.load, f.data.length])).toEqual([['GAME', program.load, program.bytes.length], ['INTRO', 0x0810, 1], ['LEVEL', 0x4000, 40]]);
    expect([a.tape!.name, a.tape!.kind, a.tape!.files]).toEqual(['all.t64', 't64', 3]);
    // a pause after each file makes the tape longer
    const quiet = go({ PAUSE: '2' }), plainTape = go();
    expect(readTape(quiet.made![0].bytes).seconds - readTape(plainTape.made![0].bytes).seconds).toBeCloseTo(2, 0);
    expect(go({ COPY_MOUNTED: 'True' }, null).error?.msg).toMatch(/^RuntimeError: No tape is in the datasette to copy the files of/);
    expect(go({ KIND: '"tzx"' }).error?.msg).toMatch(/^TypeError: tapes\.create: the kind is "tap"/);
  });
});

describe('the Python template for disks', () => {
  const mounted = makeD64({ name: 'OLD DISK', id: 'OD', files: [{ name: 'INTRO', data: Uint8Array.of(0x01, 0x08, 0x60) }, { name: 'PROGRAM', data: Uint8Array.of(1, 2, 3) }, { name: 'NOTES', type: 'SEQ', data: new Uint8Array(600).fill(0x41) }] });
  const go = (values: Record<string, string> = {}, disk: Uint8Array | null = mounted) =>
    runPy(env, { source: source('disk_make', values), pads: [] }, { disk });

  it('Make a disk of the program makes a D64 or a D81 with the program on it, copies the mounted disk\'s files, saves and mounts it', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    const blocks = Math.ceil((program.bytes.length + 2) / 254);
    expect(r.prints).toEqual(['0 "MIMIR           " 01 2A', `${String(blocks).padEnd(5)}"PROGRAM"          PRG`, `${664 - blocks} BLOCKS FREE.`, 'Saved as mimir.d64, 174848 bytes']);
    expect(r.made!.map(f => [f.name, f.bytes.length])).toEqual([['mimir.d64', 174848]]);
    const d = new DiskEdit(r.made![0].bytes);
    expect(d.read('program')).toEqual(Uint8Array.of(program.load & 0xff, program.load >> 8, ...program.bytes));
    expect(r.disk).toBeUndefined();
    // a D81, with the mounted disk's files copied onto it, and mounted
    const big = go({ KIND: '"d81"', DISK_NAME: '"COLLECTION"', DISK_ID: '"81"', FILE_NAME: '"GAME"', COPY_MOUNTED: 'True', SAVE_AS: '"all"', MOUNT_IT: 'True' });
    expect(big.error).toBeUndefined();
    expect(big.prints![0]).toBe('0 "COLLECTION      " 81 3D');
    expect(big.prints!.slice(1, 5).map(l => l.replace(/^\d+ +/, ''))).toEqual(['"GAME"             PRG', '"INTRO"            PRG', '"PROGRAM"          PRG', '"NOTES"            SEQ']);
    expect(big.prints!.at(-1)).toBe('Saved as all.d81, 819200 bytes');
    const e = new DiskEdit(big.made![0].bytes);
    expect([e.kind, e.read('notes').length, e.read('intro'), e.validate()]).toEqual(['d81', 600, Uint8Array.of(0x01, 0x08, 0x60), []]);
    expect([big.disk!.name, big.disk!.kind, big.disk!.files]).toEqual(['all.d81', 'd81', 4]);
    // a file of the mounted disk with the name the program's has is left out, and said
    expect(go({ COPY_MOUNTED: 'True' }).prints).toContain('Left out: PROGRAM (the disk has a file of that name)');
    expect(go({ COPY_MOUNTED: 'True' }, null).error?.msg).toMatch(/^RuntimeError: No disk is mounted to copy the files of/);
    expect(go({ KIND: '"d71"' }).error?.msg).toMatch(/^TypeError: disks\.create: the kind is "d64"/);
  });
});

describe('the Python template for the scripts', () => {
  const go = (values: Record<string, string> = {}, more: { name: string; source: string; code?: 'js' | 'py' }[] = []) => {
    const src = source('script_tools', values);
    return runPy(env, { source: src, pads: [] }, { scripts: { self: 'script_tools', library: [], scripts: [
      { name: 'script_tools', lang: 'kickass', code: 'py', source: src, key: 'Alt+2' }, { name: 'decrypt', lang: 'kickass', source: '.var key = $5a   // the key\n        rts', when: 'build', safe: true }, ...more.map(m => ({ lang: 'kickass' as const, ...m }))] } });
  };

  it('List the scripts and use one as a library lists them, makes the helpers, uses them and asks for a script to be run', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toMatch(/^2 scripts in the project, 0 in the library, \d+ templates$/);
    expect(r.prints![1]).toMatch(/^> script_tools {12}Python {6,8}\d+ lines {2}Alt\+2$/);
    expect(r.prints!.slice(2, 5)).toEqual(['      SHOW_SETTINGS = True   print each script\'s settings under it: True or False',
      '      HELPERS = ""   the name of a script of helpers: made when the project has none of that name, used when it has; "" for none', '      RUN_AFTER = ""   a script to run when this one has ended; "" for none']);
    expect(r.prints!.slice(5)).toEqual(['  decrypt                 assembler      2 lines  safe mode  runs on build', '      key = $5a   the key']);
    expect(r.scripts).toBeUndefined();
    expect(go({ SHOW_SETTINGS: 'False' }).prints).toHaveLength(3);
    // the helpers made, and used once they are there: the code it made runs as a library
    const made = go({ HELPERS: '"tools"', SHOW_SETTINGS: 'False' });
    expect(made.prints!.at(-1)).toBe('Then added: tools. Run this again to use it');
    expect(made.scripts).toEqual([expect.objectContaining({ kind: 'add', name: 'tools', code: 'py' })]);
    const lib = (made.scripts![0] as { source: string }).source;
    expect(lib.split('\n')[0]).toBe('# Helpers for other scripts: tools = scripts.use("tools")');
    const used = go({ HELPERS: '"tools"', SHOW_SETTINGS: 'False' }, [{ name: 'tools', source: lib, code: 'py' }]);
    expect(used.error).toBeUndefined();
    const sum = program.bytes.reduce((s, b) => (s + b) & 0xffff, 0);
    const sums = ['tools gives: sum, find, text', `  $${program.load.toString(16).padStart(4, '0')}-$${(program.load + program.bytes.length - 1).toString(16).padStart(4, '0')}  sum $${sum.toString(16).padStart(4, '0')}`];
    expect(used.prints!.slice(-2)).toEqual(sums);
    expect(used.scripts).toBeUndefined();
    // helpers written in JavaScript are used the same way
    const js = go({ HELPERS: '"tools"', SHOW_SETTINGS: 'False' }, [{ name: 'tools', code: 'js', source: ['const sum = (start, end) => { let s = 0; for (let a = start; a < end; a++) s = (s + mem[a]) & 0xffff; return s; };', 'const find = () => -1, text = () => "";', 'return { sum, find, text };'].join('\n') }]);
    expect([js.error, js.prints!.slice(-2)]).toEqual([undefined, sums]);
    const after = go({ RUN_AFTER: '"decrypt"', SHOW_SETTINGS: 'False' });
    expect(after.prints!.at(-1)).toBe('Then run: decrypt');
    expect(after.scripts).toEqual([{ kind: 'run', name: 'decrypt' }]);
    expect(go({ RUN_AFTER: '"nothing"' }).error?.msg).toMatch(/^NameError: scripts\.run: "nothing" is not a script of the project/);
  });

  it('the helpers it makes are a library: each of them does what it says', () => {
    const lib = (go({ HELPERS: '"tools"' }).scripts![0] as { source: string }).source;
    const r = runPy(env, { source: ['tools = scripts.use("tools")', 'print(tools["sum"](0x0940, 0x0945), tools["find"](b"FROM"), tools["find"](b"FROM", 0x0950), tools["text"](0x0940, 0x0945))'].join('\n'), pads: [] },
      { scripts: { self: 's', library: [], scripts: [{ name: 's', lang: 'kickass', code: 'py', source: '' }, { name: 'tools', lang: 'kickass', code: 'py', source: lib }] } });
    expect([r.error, r.prints]).toEqual([undefined, [`${[...'HELLO'].reduce((s, c) => s + c.charCodeAt(0), 0)} ${0x0946} -1 HELLO`]]);
  });
});

describe('the Python template for the snapshot', () => {
  const vsf = new Uint8Array(readFileSync(join(__dirname, '../../../fixtures/vsf/raster-demo.vsf')));
  const opened = openC64File('raster-demo.vsf', vsf);
  const go = (values: Record<string, string> = {}, given = true) =>
    runPy({ files: [opened], names: new Map([['irq', 0x08b7]]) }, { source: source('snapshot_state', values), pads: [] }, given ? { snapshot: { name: 'raster-demo.vsf', vsf } } : {});

  it('Print the snapshot and change it prints the C64, the VIC-II and the drive, and asks for the changed snapshot', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toBe(`raster-demo.vsf: C64SC, VICE 3.10, 26 modules, ${vsf.length} bytes`);
    expect(r.prints![1]).toMatch(/^CPU {4}pc \$08c7 {2}a \$[0-9a-f]{2} {2}x \$[0-9a-f]{2} {2}y \$[0-9a-f]{2} {2}sp \$[0-9a-f]{2} {2}[NV.\-BDIZC]{8}$/);
    expect(r.prints![2]).toBe('Memory $01 = $37 (configuration 7), IRQ $08b7, NMI $fe47');
    expect(r.prints![3]).toMatch(/^VIC-II text, bank 0, screen \$0400, characters \$3000, bitmap \$2000$/);
    expect(r.prints![4]).toMatch(/^ {7}border \d+, background \d+, raster line \d+ cycle \d+, interrupt at line \d+$/);
    expect(r.prints!.some(l => /^Drive {2}1541-II, head on track 18\.5, motor off, LED off$/.test(l))).toBe(true);
    expect(r.prints!.some(l => /^ {7}jobs \$[0-9a-f]{2}( \$[0-9a-f]{2}){4}, track and sector of job 0: \d+,\d+$/.test(l))).toBe(true);
    expect(r.snapshot).toBeUndefined();
    expect(go({ SHOW_DRIVE: 'False' }).prints!.some(l => l.startsWith('Drive'))).toBe(false);
    const c = go({ BORDER: '2', BACKGROUND: '6', GO_ON_AT: '"irq"', TRACK: '1' });
    expect(c.error).toBeUndefined();
    expect(c.prints!.filter(l => l.startsWith('Changed: ')).map(l => l.replace(/\d+ bytes?/, 'n bytes'))).toEqual(['Changed: MAINCPU: n bytes changed (the CPU, now at $08b7)', 'Changed: DRIVE8: n bytes changed', 'Changed: VIC-II: n bytes changed']);
    const s = parseVsf(c.snapshot!.vsf);
    expect([s.cpu!.pc, s.vic!.regs[0x20] & 15, s.vic!.regs[0x21] & 15]).toEqual([0x08b7, 2, 6]);
    expect(go({}, false).error?.msg).toMatch(/^RuntimeError: The project was not opened from a VICE snapshot/);
  });
});

describe('the Python template for the blocks', () => {
  const project = createProject({ files: [program] });
  const A = analyze(project), R = render(A, project);
  const go = (values: Record<string, string> = {}) =>
    runPy(env, { source: source('block_records', values), pads: [] }, { blocks: scriptBlocksData(A, R, project) });

  it('List the blocks and mark a table of records lists the blocks, one type or none, and marks records as a struct', () => {
    const r = go();
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toBe(`${A.blocks.length} blocks`);
    expect(r.prints).toHaveLength(A.blocks.length + 1);
    expect(r.prints![1]).toMatch(/^\$0810-\$0811 {2}code {17}2 bytes {2}\S+$/);
    expect(r.actions).toBeUndefined();
    const code = go({ TYPE: '"code"' });
    expect(code.prints![0]).toBe(`${A.blocks.length} blocks, ${A.blocks.filter(b => b.type === 'code').length} of type code`);
    const m = go({ TYPE: '"none"', TABLE: '0x0940', COUNT: '3', TYPE_NAME: '"word"', FIELDS: '"text: text[5], gap: byte"' });
    expect(m.error).toBeUndefined();
    expect(m.prints).toEqual(['A word is 6 bytes: text: text[5], gap: byte', '  0  text="HELLO"  gap=$20', '  1  text="FROM "  gap=$54', '  2  text="HE GA"  gap=$4d', 'Then marked: $0940-$0951 as the struct word']);
    expect(m.actions).toEqual([
      { kind: 'mark', line: 0, start: 0x0940, end: 0x0952, as: 'bytes', props: { struct: [{ name: 'text', type: 'text', count: 5, enc: 'petscii' }, { name: 'gap', type: 'byte' }], custom: 'word' } },
      { kind: 'blockComment', line: 0, at: 0x0940, text: '3 records: text: text[5], gap: byte' },
    ]);
    // a field of several values is a list, a word in four digits
    expect(go({ TYPE: '"none"', TABLE: '"lo"', COUNT: '1', FIELDS: '"pair: byte[2], where: word"' }).prints![1]).toBe(`  0  pair=[${program.bytes[0xf0]},${program.bytes[0xf1]}]  where=$${(program.bytes[0xf2] | program.bytes[0xf3] << 8).toString(16).padStart(4, '0')}`);
    expect(go({ TABLE: '"nowhere"' }).error?.msg).toMatch(/"nowhere" is not a name/);
    expect(go({ TABLE: '0x0940', FIELDS: '"x: float"' }).error?.msg).toMatch(/^TypeError: struct: "float" is no type of a field/);
  });
});

describe('the Python templates with windows of their own', () => {
  /** the template run with someone at its windows: `user` is told what the run says and does things there */
  const go = (name: string, values: Record<string, string>, user: Parameters<typeof stage>[0]) => {
    const s = stage(user);
    return { r: runPy(env, { source: source(name, values), pads: [] }, { gui: s.host }), s };
  };
  const h4 = (v: number) => v.toString(16).padStart(4, '0');

  it('Try XOR keys in a window lists the likeliest keys, shows the bytes with the key chosen and writes them into the program', () => {
    let done = false;
    const { r, s } = go('gui_xor', { SOURCE: '"crypted"', LENGTH: String(plain.length) }, (msg, st) => {
      // the window is there: the user chooses the first key of the list and writes the result
      if (msg.t === 'window' && !done) { done = true; st.change('list', 0); st.click('Write to the program'); }
    });
    expect(r.error).toBeUndefined();
    const first = s.said[0];
    if (first.t !== 'window') throw new Error('no window');
    expect(first.win.title).toBe('XOR key for $0920');
    // the likeliest key is the one the text was encrypted with
    expect((find(first.win, 'list').props.items as string[])[0]).toBe(`Key $5a:  ${plain.length} of ${plain.length} bytes read as text`);
    // with key 0 the bytes are shown as they are
    expect([...find(first.win, 'hex').props.bytes as Uint8Array]).toEqual(plain.map(b => b ^ KEY));
    const hexId = find(first.win, 'hex').id, shown = s.said.filter(m => m.t === 'set' && m.node === hexId);
    expect([...(shown[shown.length - 1] as unknown as { props: { bytes: Uint8Array } }).props.bytes]).toEqual(plain);
    const frames = s.said.filter(m => m.t === 'frame');
    expect((frames[frames.length - 1] as unknown as { frame: { status: string } }).frame.status).toBe(`Key $5a: ${plain.length} of ${plain.length} bytes read as text`);
    expect(r.prints).toEqual([`$0920-$${h4(0x0920 + plain.length - 1)} EOR $5a, written to the program`]);
    expect(r.changes).toHaveLength(1);
    expect([...r.changes[0].bytes]).toEqual(plain);
    // closed without writing: the program is as it was
    let closed = false;
    const none = go('gui_xor', { SOURCE: '"crypted"', LENGTH: String(plain.length), KEY: '0x5a' }, (msg, st) => { if (msg.t === 'window' && !closed) { closed = true; st.change('Key', '$11'); st.click('Close'); } });
    expect(none.r.error).toBeUndefined();
    expect(none.r.changes).toEqual([]);
    expect(none.r.prints).toBeUndefined();
    // a run with nobody to show a window says so
    expect(run(template('gui_xor')).error?.msg).toMatch(/^RuntimeError: gui\.window: this run has no window to show it in/);
  });

  it('Sprites in a window draws the sprites, chooses the one clicked and marks them', () => {
    let done = false;
    const { r, s } = go('gui_sprites', { START: '0x0900', COUNT: '4' }, (msg, st) => {
      if (msg.t === 'app') st.push({ t: 'answer', id: msg.id, value: true });
      if (msg.t !== 'window' || done) return;
      done = true;
      // a click in the second sprite's cell (each 26 × 23), then the buttons
      st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'canvas').id, name: 'click', at: { x: 30, y: 5, button: 0, buttons: 0, shift: false, ctrl: false, alt: false } });
      st.click('Go to it'); st.click('Mark as sprites'); st.click('Close');
    });
    expect(r.error).toBeUndefined();
    const first = s.said[0];
    if (first.t !== 'window') throw new Error('no window');
    const canvas = find(first.win, 'canvas');
    expect(canvas.props).toMatchObject({ width: 4 * 26, height: 23, scale: 3 });
    // four sprites drawn and a frame around the first; after the click around the second
    expect(canvas.draw!.cmds.filter(c => c[0] === 'image')).toHaveLength(4);
    expect(canvas.draw!.cmds.filter(c => c[0] === 'rect')).toEqual([['rect', 0, 0, 26, 23, 7, false, 1]]);
    const draws = s.said.filter(m => m.t === 'draw');
    expect((draws[draws.length - 1] as unknown as { cmds: unknown[][] }).cmds.filter(c => c[0] === 'rect')).toEqual([['rect', 26, 0, 26, 23, 7, false, 1]]);
    const label = s.said.filter(m => m.t === 'set' && typeof m.props.text === 'string' && m.props.text.startsWith('Sprite 1'));
    expect((label[0] as unknown as { props: { text: string } }).props.text).toBe('Sprite 1 at $0940, shown by the pointer value $25');
    expect(s.said.filter(m => m.t === 'app')).toMatchObject([{ ask: 'goto', args: [0x0940] }]);
    expect(s.said.filter(m => m.t === 'toast')).toEqual([{ t: 'toast', text: 'Marked when the window is closed', kind: 'ok' }]);
    expect(r.prints).toEqual(['$0900-$09ff marked as 4 sprites']);
    expect(r.actions).toMatchObject([{ kind: 'mark', start: 0x0900, end: 0x0a00, as: 'sprite' }]);
    expect(go('gui_sprites', { COUNT: '0' }, () => undefined).r.error?.msg).toBe('ValueError: COUNT is 1 to 256 sprites');
  });

  it('Find bytes, with dialogs asks for the pattern until it is one, lists the places, goes to one and names them', () => {
    const asked: string[] = [];
    let done = false;
    const { r, s } = go('gui_find', { PATTERN: '"zz"' }, (msg, st) => {
      if (msg.t === 'dialog') {
        asked.push(msg.dialog.kind);
        // what the dialog starts with is no pattern: it is told, and asks again
        const forms = asked.filter(k => k === 'form').length;
        st.push({ t: 'answer', id: msg.id, value: msg.dialog.kind === 'form' ? { pattern: forms === 1 ? 'zz' : 'a9 ?? 60' } : true });
      } else if (msg.t === 'app') st.push({ t: 'answer', id: msg.id, value: true });
      else if (msg.t === 'window' && !done) {
        done = true;
        st.push({ t: 'event', win: msg.win.id, node: find(msg.win, 'table').id, name: 'open', value: 1 });
        st.click('Name them');
      }
    });
    expect(r.error).toBeUndefined();
    expect(asked).toEqual(['form', 'alert', 'form', 'confirm']);
    const win = s.said.find(m => m.t === 'window');
    if (win?.t !== 'window') throw new Error('no window');
    expect(win.win).toMatchObject({ title: 'Find bytes: a9 ?? 60', status: '2 places' });
    expect(find(win.win, 'table').props).toMatchObject({ rows: [['$0812', 'a9 00 60'], ['$0815', 'a9 01 60']], selected: 0 });
    expect(s.said.filter(m => m.t === 'app')).toMatchObject([{ ask: 'goto', args: [0x0815] }]);
    expect(r.prints).toEqual(['2 places named found_00 on']);
    expect(r.actions).toMatchObject([{ kind: 'name', at: 0x0812, name: 'found_00' }, { kind: 'name', at: 0x0815, name: 'found_01' }]);
    // the dialog cancelled: nothing is looked for
    const none = go('gui_find', {}, (msg, st) => { if (msg.t === 'dialog') st.push({ t: 'answer', id: msg.id, value: null }); });
    expect(none.r.prints).toEqual(['Nothing was looked for']);
    expect(none.s.said.some(m => m.t === 'window')).toBe(false);
  });
});
