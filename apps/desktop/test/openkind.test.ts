/* Open in Mimir (the file manager, spec 13.5u): what Mimir opens a file as, by its name or its C64 type. */
import { describe, expect, it } from 'vitest';
import { mimirOpenGroups, mimirOpenKind, mimirOpenText, pathsInFolder, type MimirOpenFile } from '../src/lib/openkind';

const file = (name: string, holds?: string) => mimirOpenKind({ name, kind: 'file', ...(holds ? { holds } : {}) });
const mode = (name: string, holds?: string) => file(name, holds).mode;

describe('what Open in Mimir opens a file as', () => {
  it('analyses programs and what loads like one in the re-assembler', () => {
    expect(['GAME.PRG', 'koala.koa', 'pic.KLA', 'studio.art', 'adv.ocp', 'doodle.dd', 'file25', 'dump.bin', 'x.raw'].map(n => file(n))).toEqual(Array(9).fill({ mode: 'analyse', as: 'prg' }));
    expect(file('game.p00')).toEqual({ mode: 'analyse', as: 'p00' });
    expect(file('game.P12')).toEqual({ mode: 'analyse', as: 'p00' });
    expect(file('frozen.vsf')).toEqual({ mode: 'analyse', as: 'vsf' });
    expect(file('action.crt')).toEqual({ mode: 'analyse', as: 'crt' });
    expect(file('Commando.sid')).toEqual({ mode: 'analyse', as: 'sid' });
  });

  it('puts disks and tapes in, opens sources in the Assembler and project files as projects', () => {
    expect([mode('side1.d64', 'd64'), mode('prot.G64', 'g64'), mode('game.tap', 'tap'), mode('games.t64', 't64')]).toEqual(['disk', 'disk', 'tape', 'tape']);
    expect(['main.asm', 'demo.s', 'macros.inc', 'irq.a', 'x.tas', 'lib.lib', 'x.a65'].map(n => mode(n))).toEqual(Array(7).fill('source'));
    expect(['build.bat', 'notes.txt', 'Makefile', 'README', 'x.sym', 'run.sh'].map(n => mode(n))).toEqual(Array(6).fill('text'));
    expect([mode('Ratatosk.mtrk'), mode('TAKE2.MTRK'), mode('Bass.mins')]).toEqual(['tracker', 'tracker', 'tracker']);
    expect(mimirOpenText('Bass.mins', file('Bass.mins'))).toMatch(/into the song in SidTracker/);
    // (an .msi is Windows' installer, whatever it was called)
    expect(mode('setup.msi')).toBe('none');
    expect([mode('demo.mimir'), mode('demo.mimir.json'), mode('project.json')]).toEqual(['project', 'project', 'project']);
  });

  it('opens in Paint what is Paint\'s, and a picture of this computer in its Convert', () => {
    expect(['Dragon.mpnt', 'Town.MCHR', 'Ship.mspr', 'bullets.spr'].map(n => file(n))).toEqual(Array(4).fill({ mode: 'paint', as: 'picture' }));
    expect(['shot.png', 'photo.JPG', 'anim.gif', 'deluxe.iff'].map(n => file(n))).toEqual(Array(4).fill({ mode: 'paint', as: 'convert' }));
    // (a program in a disk image is one, whatever it is called)
    expect(mimirOpenKind({ name: 'SHOT.PNG', kind: 'c64', type: 'PRG' })).toEqual({ mode: 'analyse', as: 'prg' });
    expect(mimirOpenText('Dragon.mpnt', file('Dragon.mpnt'))).toMatch(/^Dragon\.mpnt opens in Paint/);
    expect(mimirOpenText('shot.png', file('shot.png'))).toMatch(/^shot\.png is a picture of this computer's: it opens in Paint, where Convert/);
  });

  it('says why it does not open what it cannot', () => {
    const why = (name: string, holds?: string) => { const k = file(name, holds); return k.mode === 'none' ? k.why : null; };
    expect(why('big.d81', 'd81')).toMatch(/Mimir's drive is a 1541, for \.d64 and \.g64: Enter goes into big\.d81 in Files/);
    expect(why('two.d71', 'd71')).toMatch(/a 1541/);
    expect(why('arc.lnx', 'lnx')).toMatch(/Enter goes into arc\.lnx/);
    expect(why('text.s00')).toBe('it is a SEQ file (PC64), not a program: Mimir opens programs');
    expect(why('games.zip')).toMatch(/an archive/);
    expect(why('setup.exe')).toMatch(/not of a C64/);
    expect(why('manual.pdf')).toBe('a document');
    expect(why('tune.mp3')).toMatch(/sound or video/);
    expect(mimirOpenKind({ name: 'sub', kind: 'dir' })).toEqual({ mode: 'none', why: 'it is a folder: open the files in it' });
  });

  it('takes a C64 file of a disk image, a tape or an archive by its type', () => {
    expect(mimirOpenKind({ name: 'GAME', kind: 'c64', type: 'PRG' })).toEqual({ mode: 'analyse', as: 'prg' });
    // (the name says nothing in an image: MAIN.ASM saved as a PRG is a program)
    expect(mimirOpenKind({ name: 'MAIN.ASM', kind: 'c64', type: 'PRG' })).toEqual({ mode: 'analyse', as: 'prg' });
    expect(mimirOpenKind({ name: 'NOTES', kind: 'c64', type: 'SEQ' })).toEqual({ mode: 'none', why: 'it is a SEQ file, not a program: Mimir opens programs' });
  });

  it('takes one kind at a time: programs with disks and tapes, sources, or one project', () => {
    const of = (...names: string[]): MimirOpenFile[] => names.map(name => ({ name, bytes: new Uint8Array(0), kind: file(name), path: null }));
    const names = (l: MimirOpenFile[]) => l.map(f => f.name);
    const g = mimirOpenGroups(of('game.prg', 'side1.d64', 'games.zip', 'game.tap'));
    expect([names(g.programs), g.sources, g.projects, g.problem]).toEqual([['game.prg', 'side1.d64', 'game.tap'], [], [], null]);
    expect(names(mimirOpenGroups(of('main.asm', 'irq.asm')).sources)).toEqual(['main.asm', 'irq.asm']);
    expect(names(mimirOpenGroups(of('Ratatosk.mtrk')).songs)).toEqual(['Ratatosk.mtrk']);
    expect(names(mimirOpenGroups(of('a.mpnt', 'shot.png')).pictures)).toEqual(['a.mpnt', 'shot.png']);
    expect(mimirOpenGroups(of('game.prg', 'shot.png')).problem).toBe('Open one kind at a time: programs, disks and tapes (game.prg) in the re-assembler, pictures (shot.png) in Paint. Mark only one kind');
    expect(mimirOpenGroups(of('main.asm', 'game.prg')).problem).toBe('Open one kind at a time: sources (main.asm) open in the Assembler, programs, disks and tapes (game.prg) in the re-assembler. Mark only one kind');
    expect(mimirOpenGroups(of('a.mimir', 'b.mimir')).problem).toMatch(/^Open one kind at a time: a project file \(a\.mimir\)/);
  });

  it('names the sources in their project\'s folder as the Assembler does', () => {
    expect(pathsInFolder('C:\\Demo\\', ['c:\\demo\\main.asm', 'C:\\Demo\\lib\\irq.asm', 'C:\\Demo2\\x.asm', null, 'C:\\Demo\\main.asm'])).toEqual(['main.asm', 'lib/irq.asm']);
    expect(pathsInFolder('/home/demo', ['/home/demo/lib/irq.asm', '/home/demos/x.asm'])).toEqual(['lib/irq.asm']);
  });

  it('says in a sentence what it does with the file', () => {
    expect(mimirOpenText('game.prg', file('game.prg'))).toBe('game.prg: the program analysed in the re-assembler, without a project (an Assembler project open is closed first), and the Analysis overview opens');
    expect(mimirOpenText('Commando.sid', file('Commando.sid'))).toMatch(/^Commando\.sid: its music, at the address the \.sid loads it to, with init and play as entry points analysed/);
    expect(mimirOpenText('side1.d64', file('side1.d64', 'd64'))).toBe('side1.d64 goes in Mimir\'s drive (8), and its directory is in the Explorer');
    expect(mimirOpenText('main.asm', file('main.asm'))).toMatch(/^main\.asm opens in the Assembler: the Assembler project of its folder/);
    expect(mimirOpenText('games.zip', file('games.zip'))).toMatch(/^games\.zip is not opened in Mimir: it is an archive|^games\.zip is not opened in Mimir: an archive/);
  });
});
