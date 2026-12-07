/* The Assembler's text files besides its sources (spec 10.7, asm-files.ts): what each is by its name, the name a new one
 * is offered with, and what a new batch file, shell script or makefile starts with. */
import { describe, expect, it } from 'vitest';
import { ASM_SOURCE, ASM_TEXT, asmDropPath } from '../src/asm-project';
import { asmFileKind, asmMakefile, asmMakeProblems, asmNewFileName, asmNewFilePath, asmNewFileText, asmRelDir, type AsmNewFileInfo } from '../src/asm-files';
import { DEFAULT_SETTINGS } from '../src/model';

const tools = { ...DEFAULT_SETTINGS, javaPath: 'C:\\jdk\\bin\\java.exe', kickJar: 'C:\\C64\\KickAss\\KickAss.jar', vicePath: 'C:\\Program Files\\VICE\\bin\\x64sc.exe', tassPath: 'C:\\C64\\64tass\\64tass.exe', kickArgs: '-vicesymbols', tassArgs: '-Wall', viceArgs: '-autostartprgmode 1', outDir: 'out' };
const info = (o: Partial<AsmNewFileInfo> = {}): AsmNewFileInfo => ({ lang: 'kickass', main: 'main.asm', project: 'Demo', tools, ...o });

describe('what a file is by its name', () => {
  it('sources, makefiles, batch files, scripts, notes and data', () => {
    const kinds: [string, string][] = [
      ['main.asm', 'source'], ['lib/irq.inc', 'source'], ['Makefile.asm', 'source'],
      ['Makefile', 'make'], ['makefile', 'make'], ['GNUmakefile', 'make'], ['tools/Makefile', 'make'], ['Makefile.win', 'make'], ['c64.make', 'make'], ['rules.mk', 'make'], ['NMAKE.MAK', 'make'],
      ['build.bat', 'bat'], ['RUN.CMD', 'bat'], ['build.sh', 'shell'], ['pack.ps1', 'powershell'], ['README.md', 'markdown'],
      ['tool.js', 'javascript'], ['conv.py', 'python'], ['vice.ini', 'ini'], ['x.toml', 'ini'],
      ['notes.txt', 'text'], ['README', 'text'], ['LICENSE', 'text'], ['main.sym', 'text'], ['log.log', 'text'], ['.gitignore', 'text'],
      ['music/tune.sid', 'data'], ['out/main.prg', 'data'], ['makefile.prg', 'data'], ['amake', 'data'], ['notmakefile', 'data'],
    ];
    for (const [p, k] of kinds) expect([p, asmFileKind(p)]).toEqual([p, k]);
    // (a makefile, a batch file and a note are text the Assembler reads and writes; data is not)
    for (const p of ['Makefile', 'GNUmakefile', 'Makefile.win', 'x.make', 'x.mk', 'x.mak', 'build.bat', 'notes.txt', 'a.text']) expect([p, ASM_TEXT.test(p)]).toEqual([p, true]);
    for (const p of ['x.prg', 'x.sid', 'x.bin', 'makefile.prg']) expect([p, ASM_TEXT.test(p)]).toEqual([p, false]);
    expect(ASM_SOURCE.test('Makefile')).toBe(false);
  });

  it('a name typed for a new file: as typed with an extension or a text file\'s own name, else a source', () => {
    expect(asmNewFilePath('colors')).toBe('colors.asm');
    expect(asmNewFilePath('lib/irq')).toBe('lib/irq.asm');
    expect(asmNewFilePath('Makefile')).toBe('Makefile');
    expect(asmNewFilePath('tools/GNUmakefile')).toBe('tools/GNUmakefile');
    expect(asmNewFilePath('README')).toBe('README');
    expect(asmNewFilePath('build.bat')).toBe('build.bat');
    expect(asmNewFilePath('c64.make')).toBe('c64.make');
    expect(asmNewFilePath('notes.txt')).toBe('notes.txt');
    expect(asmNewFilePath('data.xyz')).toBe('data.xyz');
  });

  it('the name a kind is offered with: the usual one the folder does not have, or the name typed with the kind\'s extension', () => {
    const none = new Set<string>();
    expect(asmNewFileName('text', '', '', none)).toBe('notes.txt');
    expect(asmNewFileName('bat', '', '', none)).toBe('build.bat');
    expect(asmNewFileName('make', '', '', none)).toBe('Makefile');
    expect(asmNewFileName('shell', '', '', none)).toBe('build.sh');
    expect(asmNewFileName('source', '', '', none)).toBe('main.asm');
    // (taken, any case, in the folder it goes in)
    const taken = new Set(['makefile', 'tools/build.bat', 'tools/BUILD-2.BAT', 'notes.txt', 'Build.make']);
    expect(asmNewFileName('make', '', '', taken)).toBe('build-2.make');
    expect(asmNewFileName('make', '', 'tools', taken)).toBe('Makefile');
    expect(asmNewFileName('bat', '', 'tools', taken)).toBe('build-3.bat');
    expect(asmNewFileName('bat', '', '', taken)).toBe('build.bat');
    expect(asmNewFileName('text', '', '', taken)).toBe('notes-2.txt');
    // (what is typed keeps its stem: the kind gives the extension)
    expect(asmNewFileName('bat', 'pack', '', none)).toBe('pack.bat');
    expect(asmNewFileName('bat', 'pack.txt', '', none)).toBe('pack.bat');
    expect(asmNewFileName('make', 'c64', '', none)).toBe('c64.make');
    expect(asmNewFileName('text', 'Makefile', '', none)).toBe('notes.txt');
    expect(asmNewFileName('source', 'build.bat', '', none)).toBe('build.asm');
  });

  it('the way from one folder to another', () => {
    expect(asmRelDir('', '')).toBe('');
    expect(asmRelDir('src', 'src')).toBe('');
    expect(asmRelDir('', 'src')).toBe('src');
    expect(asmRelDir('tools', '')).toBe('..');
    expect(asmRelDir('tools', 'src/main')).toBe('../src/main');
    expect(asmRelDir('a/b', 'a/c')).toBe('../c');
  });

  it('build scripts and makefiles dropped on the project go to its top', () => {
    const o = { dirs: new Set<string>(), taken: new Set<string>(), main: 'src/main.asm' };
    expect(asmDropPath('build.bat', o)).toBe('build.bat');
    expect(asmDropPath('C:\\x\\Makefile', o)).toBe('Makefile');
    expect(asmDropPath('rules.mk', o)).toBe('rules.mk');
    expect(asmDropPath('tune.sid', o)).toBe('music/tune.sid');
  });
});

describe('what a new file starts with', () => {
  it('a note and a source empty', () => {
    expect(asmNewFileText('notes.txt', info())).toBe('');
    expect(asmNewFileText('README', info())).toBe('');
    expect(asmNewFileText('irq.asm', info())).toBe('');
  });

  it('a batch file: Release\'s build.bat that goes to the main file\'s folder first, CRLF', () => {
    const t = asmNewFileText('build.bat', info({ args: '-define DEBUG' }));
    expect(t).not.toMatch(/[^\r]\n/);
    expect(t.split('\r\n')).toEqual([
      '@echo off', 'rem Build script generated by Mimir Studio', 'cd /d "%~dp0"',
      'set JAVA=C:\\jdk\\bin\\java.exe', 'set KICKASS=C:\\C64\\KickAss\\KickAss.jar', 'set VICE=C:\\Program Files\\VICE\\bin\\x64sc.exe', '',
      '"%JAVA%" -jar "%KICKASS%" main.asm -odir out -vicesymbols -define DEBUG || exit /b 1',
      'start "" "%VICE%" -autostartprgmode 1 -moncommands out\\main.vs -autostart out\\main.prg', '',
    ]);
    // (elsewhere than the main file: to its folder from the batch file's)
    expect(asmNewFileText('tools/run.cmd', info({ main: 'src/game.asm', lang: '64tass' })).split('\r\n').slice(2, 8)).toEqual([
      'cd /d "%~dp0..\\src"', 'set TASS=C:\\C64\\64tass\\64tass.exe', 'set VICE=C:\\Program Files\\VICE\\bin\\x64sc.exe', '',
      'if not exist out mkdir out', '"%TASS%" -a -C --cbm-prg -Wall -o out\\game.prg --vice-labels -l out\\game.vs game.asm || exit /b 1',
    ]);
  });

  it('a shell script: Release\'s build.sh that goes to the main file\'s folder first', () => {
    const t = asmNewFileText('build.sh', info({ main: 'src/main.asm' }));
    expect(t).not.toContain('\r');
    expect(t.split('\n').slice(0, 4)).toEqual(['#!/bin/sh', '# Build script generated by Mimir Studio', 'set -e', 'cd "$(dirname "$0")/src"']);
    expect(asmNewFileText('build.sh', info())).toContain('\ncd "$(dirname "$0")"\n');
  });

  it('a makefile for Kick Assembler beside the main file', () => {
    const t = asmNewFileText('Makefile', info({ args: '-define DEBUG' }));
    expect(t).toBe(asmMakefile('Makefile', info({ args: '-define DEBUG' })));
    const lines = t.split('\n');
    expect(lines).toContain('JAVA     = C:/jdk/bin/java.exe');
    expect(lines).toContain('KICKASS  = C:/C64/KickAss/KickAss.jar');
    expect(lines).toContain('KICKARGS = -vicesymbols -define DEBUG');
    expect(lines).toContain('VICE     = C:/Program Files/VICE/bin/x64sc.exe');
    expect(lines).toContain('MAIN = main');
    expect(lines).not.toContain('IN   = cd "$(DIR)" &&');
    expect(t).toContain('\nbuild:\n\t"$(JAVA)" -jar "$(KICKASS)" $(MAIN).asm -odir $(OUT) $(KICKARGS)\n');
    expect(t).toContain('\nrun: build\n\t"$(VICE)" $(VICEARGS) -moncommands $(OUT)/$(MAIN).vs -autostart $(OUT)/$(MAIN).prg\n');
    expect(t).toContain('\nclean:\n\t-$(DELETE)\n');
    expect(t).toContain('ifeq ($(SHELL),sh.exe)\nDELETE = del /q $(subst /,\\,$(OUT))\\$(MAIN).*\nelse\nDELETE = rm -f $(OUT)/$(MAIN).*\nendif');
    // (the first rule is what make alone does; no blank at a line's end, no line starting with spaces)
    expect(lines.find(l => /^[a-z]+:/.test(l))).toBe('build:');
    expect(lines.filter(l => /[ \t]$/.test(l) || /^ /.test(l))).toEqual([]);
    expect(asmMakeProblems(t)).toEqual([]);
  });

  it('a makefile for 64tass in another folder than the main file', () => {
    const t = asmNewFileText('tools/c64.make', info({ lang: '64tass', main: 'src/game.asm' }));
    expect(t).toContain('# Makefile of Demo, written by Mimir Studio: GNU make builds game.asm with 64tass as Mimir\'s Run does.');
    expect(t).toContain('builds ../src/out/game.prg and its labels for VICE, ../src/out/game.vs');
    expect(t).toContain('\nTASS     = C:/C64/64tass/64tass.exe\nTASSARGS = -Wall\n');
    expect(t).toContain('\nMAIN = game\nOUT  = out\nDIR  = ../src\nIN   = cd "$(DIR)" &&\n');
    expect(t).toContain('\nbuild: | $(DIR)/$(OUT)\n\t$(IN) "$(TASS)" -a -C --cbm-prg $(TASSARGS) -o $(OUT)/$(MAIN).prg --vice-labels -l $(OUT)/$(MAIN).vs $(MAIN).asm\n');
    expect(t).toContain('\n$(DIR)/$(OUT):\n\t$(IN) mkdir $(OUT)\n');
    expect(t).toContain('\nclean:\n\t-$(IN) $(DELETE)\n');
    expect(asmMakeProblems(t)).toEqual([]);
    // (no main file yet: main.asm, as Release takes it)
    expect(asmNewFileText('Makefile', info({ main: null, lang: '64tass' }))).toContain('\nMAIN = main\n');
  });
});

describe('a makefile\'s lines make stops at', () => {
  it('a rule\'s commands after spaces, not a tab', () => {
    const t = ['CC = gcc', '', 'all: main.prg', '    java -jar KickAss.jar main.asm', '\techo ok', '', '  echo again', '# a note', 'main.prg: main.asm', '\tjava -jar KickAss.jar main.asm'].join('\n');
    expect(asmMakeProblems(t).map(p => p.line)).toEqual([4, 7]);
    expect(asmMakeProblems(t)[0].msg).toMatch(/tab.*missing separator/);
    // (CRLF lines too)
    expect(asmMakeProblems(t.replace(/\n/g, '\r\n')).map(p => p.line)).toEqual([4, 7]);
  });

  it('what is make\'s own after spaces: directives, assignments, defines, lines that go on, and lines outside a rule', () => {
    const t = [
      '  X = 1', 'ifeq ($(OS),Windows_NT)', '  RM = del /q', '  include win.mk', 'else', '  RM := rm -f', 'endif',
      'all: a \\', '  b c', '\techo $@', 'build:', '  ifdef DEBUG', '  FLAGS += -debug', '  endif',
      'define CMD', '  echo inside', 'endef', 'X := a:b', '  echo after an assignment',
    ].join('\n');
    expect(asmMakeProblems(t)).toEqual([]);
  });
});
