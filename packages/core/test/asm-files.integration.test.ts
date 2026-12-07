/* Integration (spec 10.7): the makefile and batch file a new file starts as in the Assembler build the program with the
 * real KickAss.jar and 64tass, beside the main file and from another folder; GNU make runs them both in sh and, on
 * Windows, in cmd (GNU make for Windows with no sh on the PATH), `make run` starts "VICE" (node standing in, saying where
 * it ran and with what) and `make clean` deletes what the build wrote. Runs when GNU make and the assemblers are found
 * (MAKE / KICKASS_JAR / JAVA / TASS64 env vars, or the usual install folders); otherwise skipped. */
import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { asmNewFileText, type AsmNewFileInfo } from '../src/asm-files';
import { checkAsm } from '../src/asm-project';
import { DEFAULT_SETTINGS } from '../src/model';
import { find64tass, findKickAssJar } from '../src/node';
import type { ScriptLang } from '../src/types';

const win = process.platform === 'win32';
const jar = process.env.KICKASS_JAR || findKickAssJar();
const java = process.env.JAVA || 'java';
const kick = !!jar && spawnSync(java, ['-version'], { windowsHide: true }).status === 0;
const tass = find64tass();
const make = [process.env.MAKE, 'make', 'C:\\Program Files (x86)\\GnuWin32\\bin\\make.exe']
  .find(m => !!m && spawnSync(m, ['--version'], { windowsHide: true }).status === 0) ?? null;
/** a PATH with sh on it (Git's on Windows) and, on Windows, one without any (make runs the commands in cmd then) */
const PATH = process.env.PATH ?? process.env.Path ?? '';
const gitSh = ['C:\\Program Files\\Git\\usr\\bin', 'C:\\Program Files\\Git\\bin'].find(d => existsSync(join(d, 'sh.exe')));
const shells: { name: string; path: string }[] = [
  ...(!win || gitSh ? [{ name: 'sh', path: win ? `${gitSh}${delimiter}${PATH}` : PATH }] : []),
  ...(win ? [{ name: 'cmd', path: PATH.split(delimiter).filter(d => d && !existsSync(join(d, 'sh.exe')) && !existsSync(join(d, 'bash.exe'))).join(delimiter) }] : []),
];

const SOURCES: Record<ScriptLang, string> = {
  kickass: 'BasicUpstart2(start)\nstart:\n        inc $d020\n        jmp start\n',
  '64tass': '        * = $0801\n        .word (+), 10\n        .null $9e, format("%d", start)\n+       .word 0\nstart   inc $d020\n        jmp start\n',
};
const node = process.execPath.replace(/\\/g, '/');
/** "VICE": node, writing where it ran and its arguments */
const VICE_ARGS = '-e "require(\'fs\').writeFileSync(\'vice.txt\', process.cwd() + \'|\' + process.argv.slice(1).join(\' \'))"';

const cases: [ScriptLang, boolean][] = [['kickass', kick], ['64tass', !!tass]];
describe.each(cases)('the makefile and batch file of a new file, for %s', (lang, can) => {
  const tools = { ...DEFAULT_SETTINGS, javaPath: java, kickJar: jar ?? '', tassPath: tass ?? '', vicePath: node, viceArgs: '' };
  // the bytes Mimir's own assembler makes of the source: what the build has to write
  const prg = checkAsm({ 'main.asm': SOURCES[lang] }, 'main.asm', lang).asm.prg;

  it.skipIf(!can || !make || !shells.length)('make builds the main file, make run starts VICE in its folder, make clean deletes what was built', () => {
    expect(prg?.length).toBeGreaterThan(10);
    for (const sh of shells) for (const [file, main] of [['Makefile', 'main.asm'], ['tools/c64.make', 'src/main.asm']] as const) {
      const root = mkdtempSync(join(tmpdir(), 'mimir-make-'));
      try {
        const info: AsmNewFileInfo = { lang, main, project: 'Test', tools };
        mkdirSync(join(root, 'src'), { recursive: true }); mkdirSync(join(root, 'tools'), { recursive: true });
        writeFileSync(join(root, main), SOURCES[lang]);
        writeFileSync(join(root, file), asmNewFileText(file, info));
        const at = join(root, file.replace(/\/[^/]*$|^[^/]*$/, '')), name = file.replace(/^.*\//, '');
        const run = (...args: string[]) => spawnSync(make!, ['-f', name, ...args], { cwd: at, env: { ...process.env, PATH: sh.path, Path: sh.path }, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        const where = `${sh.name}, ${file}`;
        const out = join(root, main.replace(/[^/]*$/, ''), 'out');
        const r = run('run', `VICEARGS=${VICE_ARGS} --`);
        expect([where, r.status, r.status ? r.stdout + r.stderr : '']).toEqual([where, 0, '']);
        expect([where, [...readFileSync(join(out, 'main.prg'))]]).toEqual([where, [...prg!]]);
        expect(readdirSync(out).sort()).toEqual(lang === '64tass' ? ['main.prg', 'main.vs'] : ['main.prg', 'main.sym', 'main.vs']);
        // ("VICE" ran in the main file's folder, with its labels and the program)
        const [cwd, argv] = readFileSync(join(out, '..', 'vice.txt'), 'utf8').split('|');
        expect([where, cwd.replace(/\\/g, '/').toLowerCase()]).toEqual([where, join(root, main.replace(/\/?[^/]*$/, '')).replace(/\\/g, '/').replace(/\/$/, '').toLowerCase()]);
        expect([where, argv]).toEqual([where, '-moncommands out/main.vs -autostart out/main.prg']);
        const c = run('clean');
        expect([where, c.status]).toEqual([where, 0]);
        expect([where, readdirSync(out)]).toEqual([where, []]);
      } finally { rmSync(root, { recursive: true, force: true }); }
    }
  }, 240_000);

  it.skipIf(!can || !win)('the batch file builds the main file from wherever it is started', () => {
    for (const [file, main] of [['build.bat', 'main.asm'], ['tools/run.bat', 'src/main.asm']] as const) {
      const root = mkdtempSync(join(tmpdir(), 'mimir-bat-'));
      try {
        mkdirSync(join(root, 'src'), { recursive: true }); mkdirSync(join(root, 'tools'), { recursive: true });
        writeFileSync(join(root, main), SOURCES[lang]);
        // (VICE left out: the last line starts it)
        const text = asmNewFileText(file, { lang, main, project: 'Test', tools }), lines = text.split('\r\n');
        expect(lines.filter(l => /^start "" "%VICE%"/.test(l))).toHaveLength(1);
        writeFileSync(join(root, file), lines.filter(l => !/^start /.test(l)).join('\r\n'));
        const r = spawnSync('cmd.exe', ['/c', join(root, file)], { cwd: tmpdir(), encoding: 'utf8', windowsHide: true, timeout: 60_000 });
        expect([file, r.status, r.status ? r.stdout + r.stderr : '']).toEqual([file, 0, '']);
        expect([file, [...readFileSync(join(root, main.replace(/[^/]*$/, ''), 'out', 'main.prg'))]]).toEqual([file, [...prg!]]);
      } finally { rmSync(root, { recursive: true, force: true }); }
    }
  }, 120_000);
});
