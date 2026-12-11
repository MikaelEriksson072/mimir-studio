/* The Pack view's defaults and the command it shows (spec 13.8). The main process runs the same command on the
 * built PRGs (Exomizer), or packs them the same way with Brokkr, which Build & Run verified to be the loaded files
 * byte for byte. */
import {
  brokkrCommands, brokkrPlan, DEFAULT_PACK, h4, packArgs, packEffective, packFileName, packImage, packInputs, packOutName, packParts, rangeCover, shellWord,
  type AnalysisResult, type FileInput, type PackPart, type PackPrefs, type Project,
} from '@mimir/core';

/** How a project is packed until the user changes something: the whole build, self-extracting, started where
 *  Build & Run starts it (the SYS of the BASIC line, else the program start), with the $01 the program start has (the
 *  one Sindri found it started with, as Build & Run sets it: a program that starts under the BASIC ROM needs it). */
export function packDefaults(A: Pick<AnalysisResult, 'basics' | 'entry' | 'files'>, project: Pick<Project, 'entryPoint' | 'entryPort'>): PackPrefs {
  const sys = basicSys(A);
  const ep = project.entryPoint;
  if (sys != null && (ep == null || ep === sys)) return { ...DEFAULT_PACK, start: 'sys' };
  return { ...DEFAULT_PACK, start: 'jmp', jmp: ep ?? A.entry ?? A.files[0]?.load ?? null, ...(ep != null && project.entryPort != null ? { ramExit: project.entryPort } : {}) };
}

/** A project's pack settings (packDefaults until it has its own), with no folder: the Pack view writes the packed file
 *  in the project's packed folder, and Save as… on the result puts it elsewhere. A folder a project kept from before,
 *  when the Pack view had one, is left out. */
export const projectPack = (A: Pick<AnalysisResult, 'basics' | 'entry' | 'files'>, project: Pick<Project, 'entryPoint' | 'entryPort' | 'pack'>): PackPrefs =>
  ({ ...(project.pack ?? packDefaults(A, project)), dir: '' });

/** the SYS of the first file's BASIC line, if it has one */
export const basicSys = (A: Pick<AnalysisResult, 'basics'>): number | null => A.basics.find(b => b.sys != null && (b.file ?? 0) === 0)?.sys ?? null;

/** the built files as the pack folder names them: `<source name>.prg`, as Kick Assembler writes them */
export const packNames = (fileNames: readonly string[]): string[] => fileNames.map(n => packFileName(`${n}.prg`));

/** `outs`: every file it writes (Brokkr: one for each part, with `split`, and the decruncher's PRG and source) */
export interface PackCommand { args: string[]; text: string; out: string; outs: string[]; parts: PackPart[]; size: number }

/** The command for `prefs` on these files (`exe`: Exomizer's executable name as shown); for Brokkr, the standalone
 * Brokkr's command that makes the same file in the pack folder. */
export function packCommand(prefs: PackPrefs, files: readonly Pick<FileInput, 'load' | 'bytes'>[], fileNames: readonly string[], exe = 'exomizer'): PackCommand {
  const names = packNames(fileNames);
  const named = files.map((f, i) => ({ name: names[i] ?? `file${i + 1}.prg`, load: f.load, bytes: f.bytes }));
  const parts = packParts(prefs.ranges, named, prefs.from ?? null);
  const out = packOutName(prefs, names[0] ?? 'packed.prg');
  const size = packImage(parts)?.bytes.length ?? 0;
  if (prefs.packer !== 'exomizer') {
    const plan = brokkrPlan(prefs, named), commands = brokkrCommands(prefs, plan);
    const outs = [...plan.files.map(f => f.out), ...(plan.decruncher ? [plan.decruncher.prg, plan.decruncher.source] : [])];
    return { args: commands[0].slice(1), out: plan.files[0].out, outs, parts, size, text: commands.map(c => c.map(shellWord).join(' ')).join('\n') };
  }
  const args = packArgs(prefs, packInputs(parts), out);
  return { args, out, outs: [out], parts, size, text: [exe, ...args].map(shellWord).join(' ') };
}

/** A warning about settings the packer would refuse or that would not start the program, or null. */
export function packWarning(prefs: PackPrefs, A: Pick<AnalysisResult, 'basics'>): string | null {
  if (prefs.mode !== 'sfx') return null;
  // Pack from leaves out the bytes before it (the whole build only)
  const from = prefs.ranges ? null : prefs.from ?? null, fromText = from != null ? `Pack from $${h4(from)}` : '';
  if (from != null && prefs.start === 'jmp' && prefs.jmp != null && prefs.jmp < from) return `The program starts at $${h4(prefs.jmp)}, which ${fromText} leaves out: pack from $${h4(prefs.jmp)} or lower, or start it elsewhere.`;
  if (from != null && prefs.start === 'basic' && from > 0x0801) return `${fromText} leaves out the start of the BASIC program that RUN starts: pack from $0801 or lower.`;
  if (prefs.start !== 'sys') return null;
  const b = A.basics.find(x => x.sys != null && (x.file ?? 0) === 0);
  if (!b) return 'There is no BASIC line with a SYS to start from: choose “Jump to address”.';
  if (prefs.ranges && rangeCover(prefs.ranges, b.start, b.end) < b.end - b.start) return 'The chosen blocks leave out the BASIC line, so there is no SYS to start from: add it, or choose “Jump to address”.';
  if (from != null && b.start < from) return `${fromText} leaves out the BASIC line, so there is no SYS to start from: pack from $${h4(b.start)} or lower, or choose “Jump to address”.`;
  return null;
}

/** what a pack result belongs to: the settings that take effect and the generated files (a result with another key is
 * stale; a hidden setting changes nothing) */
export const packKeyOf = (prefs: PackPrefs, filesKey: string): string => `${JSON.stringify(packEffective(prefs))}|${filesKey}`;
