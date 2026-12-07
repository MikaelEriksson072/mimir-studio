/* =====================================================================
 * The Assembler's text files besides its sources (spec 10.7): a note, a batch file or a shell script that builds the
 * program, a makefile. What each file is by its name (the editor's language), the name a new one is offered with, and
 * what a new one starts with: a batch file, shell script or makefile that builds the main file as Run does (in its
 * folder, with the toolchain's KickAss.jar or 64tass and their arguments) and starts it in VICE; a note empty.
 * ===================================================================== */
import type { ScriptLang, Settings } from './types';
import { DEFAULT_SETTINGS } from './model';
import { buildScripts } from './export';
import { TASS_FIXED_ARGS } from './render/dialect';
import { ASM_SOURCE, ASM_TEXT } from './asm-project';

/** what a file of the folder is to the editor, by its name: a source, a text of a kind the editor colours, a text, or
 *  data (not opened as text) */
export type AsmFileKind = 'source' | 'make' | 'bat' | 'shell' | 'powershell' | 'markdown' | 'javascript' | 'python' | 'ini' | 'text' | 'data';

/** a makefile by its name: Makefile, makefile or GNUmakefile (Makefile.win, Makefile.c64, Makefile.am … too), or a .make,
 *  .mk or .mak file */
export const ASM_MAKE = /(^|[\\/])(gnu)?makefile(\.(win|w32|w64|nt|unix|linux|mac|osx|c64|am|in|local|common|config|defs|rules))?$|\.(make|mk|mak)$/i;

/** what a file is by its name (a source first: Makefile.asm is one) */
export function asmFileKind(path: string): AsmFileKind {
  if (ASM_SOURCE.test(path)) return 'source';
  if (ASM_MAKE.test(path)) return 'make';
  if (/\.(bat|cmd)$/i.test(path)) return 'bat';
  if (/\.sh$/i.test(path)) return 'shell';
  if (/\.ps1$/i.test(path)) return 'powershell';
  if (/\.md$/i.test(path)) return 'markdown';
  if (/\.js$/i.test(path)) return 'javascript';
  if (/\.py$/i.test(path)) return 'python';
  if (/\.(ini|cfg|conf|toml)$/i.test(path)) return 'ini';
  return ASM_TEXT.test(path) ? 'text' : 'data';
}

/** the kinds of new file the Assembler offers when a name is typed for one */
export type AsmNewKind = 'source' | 'text' | 'bat' | 'make' | 'shell';
export interface AsmNewKindInfo {
  kind: AsmNewKind;
  label: string;
  /** what a new file of the kind starts with */
  about: string;
  /** its usual names, the first the folder does not have yet is offered (the last with -2, -3 … when it has them all) */
  names: readonly string[];
  /** the extension a name typed without one is given for the kind */
  ext: string;
}
export const ASM_NEW_KINDS: readonly AsmNewKindInfo[] = [
  { kind: 'source', label: 'Source', about: 'a Kick Assembler or 64tass source, empty', names: ['main.asm'], ext: '.asm' },
  { kind: 'text', label: 'Text', about: 'a text file (.txt), empty', names: ['notes.txt'], ext: '.txt' },
  { kind: 'bat', label: 'Batch', about: 'a batch file (.bat) that builds the main file as Run does and starts it in VICE', names: ['build.bat'], ext: '.bat' },
  { kind: 'make', label: 'Makefile', about: 'a makefile: make builds the main file as Run does, make run starts it in VICE, make clean deletes what the build wrote', names: ['Makefile', 'build.make'], ext: '.make' },
  { kind: 'shell', label: 'Shell', about: 'a shell script (.sh) that builds the main file as Run does and starts it in VICE', names: ['build.sh'], ext: '.sh' },
];

/** a name with its extension taken off ('' for a makefile's own name, which is all extension to it) */
const stemOf = (name: string): string => {
  if (/^(gnu)?makefile$/i.test(name)) return '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/**
 * The name the list's input is given when a kind is chosen for a new file in `parent` ('' the top): the name typed so
 * far with the kind's extension (a makefile's: .make), or with nothing typed the kind's usual name, one the folder does
 * not have (`taken`: the folder's paths, any case).
 */
export function asmNewFileName(kind: AsmNewKind, typed: string, parent: string, taken: ReadonlySet<string>): string {
  const k = ASM_NEW_KINDS.find(x => x.kind === kind) ?? ASM_NEW_KINDS[0];
  const stem = stemOf(typed.trim());
  if (stem) return `${stem}${k.ext}`;
  const lower = new Set([...taken].map(p => p.toLowerCase())), at = (n: string) => (parent ? `${parent}/${n}` : n).toLowerCase();
  const free = k.names.find(n => !lower.has(at(n)));
  if (free) return free;
  const last = k.names[k.names.length - 1], s = stemOf(last), ext = last.slice(s.length);
  for (let n = 2; ; n++) if (!lower.has(at(`${s}-${n}${ext}`))) return `${s}-${n}${ext}`;
}

/** the name a new file is made with: as typed when it has an extension or is a text file by its name (Makefile, README),
 *  else a source (.asm) */
export function asmNewFilePath(name: string): string {
  const base = name.replace(/^.*[\\/]/, '');
  return /\.[^./\\]+$/.test(base) || ASM_TEXT.test(base) ? name : `${name}.asm`;
}

/** the toolchain a new build script names (Settings → Toolchain) */
export type AsmTools = Pick<Settings, 'javaPath' | 'kickJar' | 'tassPath' | 'vicePath' | 'viceArgs' | 'outDir' | 'kickArgs' | 'tassArgs'>;
/** what a new file's text is made from: the project's assembler, its main file (null: none yet), the project's name,
 *  the toolchain and the project's own arguments (Settings → Assembler project) */
export interface AsmNewFileInfo { lang: ScriptLang; main: string | null; project: string; tools: AsmTools; args?: string | null }

/** the folder part of a path in the project ('' at the top) */
const folderOf = (path: string): string => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
/** the way from one folder of the project to another, with / ('' when they are the same) */
export function asmRelDir(from: string, to: string): string {
  const a = from ? from.split('/') : [], b = to ? to.split('/') : [];
  let i = 0;
  while (i < a.length && i < b.length && a[i].toLowerCase() === b[i].toLowerCase()) i++;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

/** the main file's name without .asm, and the way from `path`'s folder to the main file's (the build runs there) */
const mainOf = (path: string, o: AsmNewFileInfo) => {
  const main = o.main ?? 'main.asm';
  return { stem: main.replace(/^.*\//, '').replace(/\.[^.]*$/, ''), main: main.replace(/^.*\//, ''), rel: asmRelDir(folderOf(path), folderOf(main)) };
};
/** the project's own arguments after the toolchain's, as Run gives them */
const withOwn = (tool: string, own?: string | null) => [tool.trim(), own?.trim() ?? ''].filter(Boolean).join(' ');

/**
 * What a new file starts with, by its name: a batch file (.bat, .cmd) and a shell script (.sh) are the build.bat and
 * build.sh that Release writes beside the main file (they build it into the output folder and start it in VICE), which
 * first go to the main file's folder from their own, so that they build from anywhere; a makefile is asmMakefile; any
 * other file starts empty. A batch file's lines end with CRLF.
 */
export function asmNewFileText(path: string, o: AsmNewFileInfo): string {
  const kind = asmFileKind(path);
  if (kind === 'make') return asmMakefile(path, o);
  if (kind !== 'bat' && kind !== 'shell') return '';
  const { stem, rel } = mainOf(path, o);
  const S: Settings = { ...DEFAULT_SETTINGS, ...o.tools, assembler: o.lang === '64tass' ? '64tass' : 'kick', kickArgs: withOwn(o.tools.kickArgs, o.args), tassArgs: withOwn(o.tools.tassArgs, o.args) };
  const s = buildScripts(S, [stem]);
  if (kind === 'bat') {
    const lines = s['build.bat'].split('\r\n');
    lines.splice(2, 0, `cd /d "%~dp0${rel.replace(/\//g, '\\')}"`);
    return lines.join('\r\n');
  }
  const lines = s['build.sh'].split('\n'), at = lines.indexOf('set -e') + 1;
  lines.splice(at, 0, `cd "$(dirname "$0")${rel ? `/${rel}` : ''}"`);
  return lines.join('\n');
}

/** a path of the computer's for make: / between its parts (make takes a \ at a line's end as going on) */
const slashed = (p: string) => p.replace(/\\/g, '/');

/**
 * A makefile for GNU make that builds the main file as Run does: in the main file's folder (a makefile elsewhere goes
 * there first, `cd <folder> &&`, which both sh and cmd take), with the toolchain's KickAss.jar (java) or 64tass and its
 * and the project's arguments, into the output folder (64tass's made first: it does not make it), with VICE's labels.
 * `make` (make build) builds, `make run` builds and starts the program in VICE with its labels, `make clean` deletes
 * what the build wrote there (<main>.*). GNU make for Windows runs a rule's lines in cmd when it finds no sh on the
 * PATH (its SHELL is then plain sh.exe); clean deletes with del there and rm elsewhere.
 */
export function asmMakefile(path: string, o: AsmNewFileInfo): string {
  const { stem, main, rel } = mainOf(path, o), tass = o.lang === '64tass', out = o.tools.outDir.trim() || 'out';
  const t = o.tools, inDir = rel ? '$(IN) ' : '', outIn = `${rel ? `${rel}/` : ''}${slashed(out)}/`;
  const tool = tass ? '64tass' : 'Kick Assembler';
  const lines = [
    `# Makefile of ${o.project}, written by Mimir Studio: GNU make builds ${main} with ${tool} as Mimir's Run does.`,
    `#   make          builds ${outIn}${stem}.prg and its labels for VICE, ${outIn}${stem}.vs`,
    '#   make run      builds it and starts it in VICE',
    `#   make clean    deletes what the build wrote (${outIn}${stem}.*)`,
    '# Each line of a rule\'s commands starts with a tab, not with spaces.',
    '',
    ...(tass ? [`TASS     = ${slashed(t.tassPath.trim() || '64tass')}`, `TASSARGS = ${withOwn(t.tassArgs, o.args)}`]
      : [`JAVA     = ${slashed(t.javaPath.trim() || 'java')}`, `KICKASS  = ${slashed(t.kickJar.trim() || 'KickAss.jar')}`, `KICKARGS = ${withOwn(t.kickArgs, o.args)}`]),
    `VICE     = ${slashed(t.vicePath.trim() || 'x64sc')}`,
    `VICEARGS = ${t.viceArgs.trim()}`,
    '',
    rel ? '# the main file, in its folder (the build runs there), and the output folder in that' : '# the main file (the build runs in its folder, this one) and the output folder',
    `MAIN = ${stem}`,
    `OUT  = ${slashed(out)}`,
    ...(rel ? [`DIR  = ${rel}`, 'IN   = cd "$(DIR)" &&'] : []),
    '',
    '# (GNU make for Windows runs the commands in cmd when it finds no sh on the PATH: its SHELL is then sh.exe alone)',
    'ifeq ($(SHELL),sh.exe)',
    'DELETE = del /q $(subst /,\\,$(OUT))\\$(MAIN).*',
    'else',
    'DELETE = rm -f $(OUT)/$(MAIN).*',
    'endif',
    '',
    ...(tass
      ? [`build: | ${rel ? '$(DIR)/' : ''}$(OUT)`, `\t${inDir}"$(TASS)" ${TASS_FIXED_ARGS.join(' ')} $(TASSARGS) -o $(OUT)/$(MAIN).prg --vice-labels -l $(OUT)/$(MAIN).vs $(MAIN).asm`, '',
        '# (64tass does not make the output folder)', `${rel ? '$(DIR)/' : ''}$(OUT):`, `\t${inDir}mkdir $(OUT)`]
      : ['build:', `\t${inDir}"$(JAVA)" -jar "$(KICKASS)" $(MAIN).asm -odir $(OUT) $(KICKARGS)`]),
    '',
    'run: build',
    `\t${inDir}"$(VICE)" $(VICEARGS) -moncommands $(OUT)/$(MAIN).vs -autostart $(OUT)/$(MAIN).prg`,
    '',
    'clean:',
    `\t-${inDir}$(DELETE)`,
    '',
    '.PHONY: build run clean',
    '',
  ];
  // (no blank at a line's end: make keeps it in a variable's value)
  return lines.map(l => l.replace(/[ \t]+$/, '')).join('\n');
}

/** a line of a makefile that make cannot read as it stands */
export interface AsmMakeProblem { line: number; msg: string }

/** a makefile's directive (they may stand after spaces) */
const MAKE_DIRECTIVE = /^\s*-?(ifn?eq|ifn?def|else|endif|s?-?include|define|endef|export|unexport|override|private|vpath|undefine)\b/;
/** an assignment: a name and =, :=, ::=, ?=, += or != (before any : of a rule) */
const MAKE_ASSIGN = /^\s*[^\s:#=]+\s*(::?|\?|\+|!)?=/;

/**
 * The lines of a makefile that make stops at: a rule's commands that start with spaces, not a tab (make says "missing
 * separator"). A rule is a line at the left edge with a : that is not an assignment's (TARGET: PREREQUISITES), and its
 * commands are the lines after it up to the next line at the left edge; a line with spaces there that is a directive
 * or an assignment is make's own, not a command.
 */
export function asmMakeProblems(text: string): AsmMakeProblem[] {
  const out: AsmMakeProblem[] = [];
  let inRule = false, cont = false, inDefine = false;
  text.split('\n').forEach((raw, i) => {
    const line = raw.replace(/\r$/, ''), wasCont = cont;
    cont = /(^|[^\\])(\\\\)*\\$/.test(line);
    // (a line that goes on from the one before belongs to it; a define's lines are its text, up to endef)
    if (inDefine) { if (/^\s*endef\b/.test(line)) inDefine = false; return; }
    if (wasCont || !line.trim() || line.startsWith('\t')) return;
    if (/^\s*((override|export)\s+)?define\b/.test(line)) { inDefine = true; inRule = false; return; }
    if (/^\s*#/.test(line)) return;
    if (/^ /.test(line)) {
      if (inRule && !MAKE_DIRECTIVE.test(line) && !MAKE_ASSIGN.test(line)) out.push({ line: i + 1, msg: 'make reads a rule\'s commands only after a tab: this line starts with spaces (make stops here with "missing separator")' });
      return;
    }
    inRule = !MAKE_DIRECTIVE.test(line) && !MAKE_ASSIGN.test(line) && /^[^#=]*?[^:]:(?!=)/.test(` ${line}`);
  });
  return out;
}
