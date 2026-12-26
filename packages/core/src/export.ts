/* Files of an exported Kick Assembler or 64tass project besides the generated sources (spec 11.4, 11.8). */
import type { BuildScript, Cartridge, FileInput, Project, RenderResult, Settings, VerifyResult, Vfs } from './types';
import { h4 } from './util/hex';
import { sourceStem } from './util/names';
import { assemblerOf, isTass } from './render/dialect';
import { originalTemplate, renderTemplate, sfxEntry, templateText } from './build-template';
import { makePrg } from './c64/prg';
import { filesSids, viceArgsWithSids } from './c64/program-sids';
import { cartridgeSource, chipFromPrg, crtBase, crtOutputName, crtSourceName, describeCrt, parseCrt, rebuildCrt, type Crt } from './c64/crt';
import { projectFileName, serializeProject } from './project';
import { NOTES_TEXT_FILE, notesExport, notesFor } from './notes-doc';
import { patchEnd, patchFileName, patchSource, projectUnpatched } from './patch';

/**
 * A project's cartridge (spec 13.9): its source, which builds the image, and the image's name; null without one.
 * `one`: every bank is in that source (Settings.cartOneSource, 13.9c), and `chips` are the files that then have no
 * source of their own (their names without .asm).
 */
export interface CartBuild { entry: string; output: string; one: boolean; chips: string[] }
export const cartBuild = (project: { cart?: Cartridge | null; files?: readonly FileInput[]; settings?: Partial<Settings> }): CartBuild | null => {
  if (!project.cart) return null;
  const base = crtBase(project.cart), one = !!project.settings?.cartOneSource;
  const chips = one ? (project.files ?? []).flatMap((f, i) => (f.chip != null ? [sourceStem(f.name, i)] : [])) : [];
  return { entry: crtSourceName(base), output: crtOutputName(base), one, chips };
};

/** The generated build.bat and build.sh: the original template (spec 11.4b) filled in from the toolchain settings.
 *  `cart`: the sources build a cartridge, whose own source comes last and which VICE then starts (-cartcrt); with every
 *  bank in it (`one`) it is the only source of the chips, and VICE gets its labels. 64tass runs as Mimir runs it
 *  (run64tass): -a -C, a PRG (a cartridge's image as it is) and a VICE label file in the output folder, which 64tass
 *  does not make itself. */
export function buildScripts(S: Settings, names: string[], cart: CartBuild | null = null): { 'build.bat': string; 'build.sh': string } {
  return renderTemplate(originalTemplate(S, !!cart), S, { names, cart });
}

/** the project's cartridge image read, or null (none, or one that cannot be read) */
const projectCrt = (project: Partial<Pick<Project, 'cart'>>): Crt | null => {
  try { return project.cart ? parseCrt(project.cart.crt, project.cart.name) : null; } catch { return null; }
};

/**
 * The cartridge's own source (`<name>.crt.asm`) and the binaries of the chips the project does not re-assemble
 * (`banks/<chip>.bin`); null without a cartridge. A chip is re-assembled by the first file that is it, whole.
 */
export function cartridgeFiles(project: { files: readonly FileInput[]; cart?: Cartridge | null; settings?: Partial<Settings> }, R: Pick<RenderResult, 'fileNames'>, S: Pick<Settings, 'outDir' | 'hexCase'>): (CartBuild & { files: Vfs }) | null {
  const crt = projectCrt(project), build = cartBuild(project);
  if (!crt || !build || !project.cart) return null;
  // every bank in one source (13.9c): the render writes it, with the chips that are not in the project
  if (build.one) return { ...build, files: {} };
  const sources = new Map<number, string>();
  project.files.forEach((f, i) => { const c = f.chip != null ? crt.chips[f.chip] : undefined; if (c && f.bytes.length === c.data.length && !sources.has(c.index) && R.fileNames[i]) sources.set(c.index, R.fileNames[i]); });
  const { source, files } = cartridgeSource(project.cart.name, crt, { outDir: S.outDir, sources, hexCase: S.hexCase, assembler: assemblerOf(project.settings) });
  return { ...build, files: { [build.entry]: source, ...files } };
}

/** The image the project's chips make: the one opened, with what the project wrote over its chips (patches) */
export function expectedCartridge(project: { files: readonly FileInput[]; cart?: Cartridge | null }): Uint8Array | null {
  return builtCartridge(project, project.files.map(f => makePrg(f.load, f.bytes)))?.crt ?? null;
}

/**
 * The cartridge image rebuilt from the PRGs the sources built (one per project file, in order; null where none was
 * built): what `<name>.crt.asm` writes. `problems`: chips whose PRG does not fit the chip.
 */
export function builtCartridge(project: { files: readonly FileInput[]; cart?: Cartridge | null }, prgs: readonly (Uint8Array | null | undefined)[]): { name: string; crt: Uint8Array; problems: string[] } | null {
  const crt = projectCrt(project), build = cartBuild(project);
  if (!crt || !build) return null;
  const built = new Map<number, Uint8Array>(), problems: string[] = [];
  project.files.forEach((f, i) => {
    const c = f.chip != null ? crt.chips[f.chip] : undefined;
    if (!c || f.bytes.length !== c.data.length || built.has(c.index)) return;
    const bytes = chipFromPrg(crt, c, prgs[i] ?? null);
    if (bytes) built.set(c.index, bytes); else problems.push(`${f.name}: no PRG built at the chip's address`);
  });
  const r = rebuildCrt(crt, built);
  return { name: build.output, crt: r.crt, problems: [...problems, ...r.problems] };
}

/** `notes`: the notes document the export writes (NOTES.html or NOTES.txt: the project has bookmarks or comments) */
export function readme(project: Pick<Project, 'name' | 'files'> & Partial<Pick<Project, 'patches' | 'cart' | 'settings' | 'buildTemplate'>>, R: RenderResult, notes: string | null = null): string {
  const patches = project.patches ?? [], on = patches.filter(p => !p.off).length;
  const crt = projectCrt(project), cart = cartBuild(project);
  const names = cart?.one ? R.fileNames.filter(n => !cart.chips.includes(n)) : R.fileNames;
  const chips = project.files.filter(f => f.chip != null).length;
  const tass = isTass(project.settings), binary = tass ? '.binary' : '.import binary';
  return [`# ${project.name} — ${tass ? '64tass' : 'Kick Assembler'} project`, '', 'Generated by Mimir Studio from:', '',
    ...(crt && project.cart ? [`- the cartridge \`${project.cart.name}\`: ${describeCrt(crt)}${crt.name ? `, "${crt.name}"` : ''}, ${crt.chips.length} chip${crt.chips.length === 1 ? '' : 's'}; ${chips === 1 ? 'this chip is' : `these ${chips} chips are`} re-assembled:`] : []),
    ...project.files.map(f => `- \`${f.name}\` loaded at $${h4(f.load)} (${f.bytes.length} bytes)`),
    ...(on ? ['', `with ${on === 1 ? 'a patch' : `${on} patches`} written over them: the sources and \`out/\` have ${on === 1 ? 'it' : 'them'} in, \`original/\` has the files as they were loaded.`] : []),
    '', '## Layout', '',
    ...names.map(n => `- \`${n}.asm\` — re-assembled source`),
    ...(cart && crt ? [cart.one
      ? `- \`${cart.entry}\` — every bank of the cartridge in one source: assemble it alone, it writes \`${cart.output}\` (each chip in a segment, each bank in a namespace, then the header and the CHIP packets${crt.chips.length > chips ? ', the chips not re-assembled from `banks/`' : ''})`
      : `- \`${cart.entry}\` — the cartridge: writes \`${cart.output}\` (its header and CHIP packets, the re-assembled chips from their PRGs${crt.chips.length > chips ? ', the others from `banks/`' : ''}); build it after the sources`] : []),
    ...(cart && crt && crt.chips.length > chips ? ['- `banks/` — the chips that are not re-assembled, as they are in the cartridge'] : []),
    // not written when the source uses the raw addresses (hwInclude 'none')
    ...(R.files['include/c64-hardware.asm'] != null ? ['- `include/c64-hardware.asm` — VIC-II, SID, CIA, KERNAL and system symbols'] : []),
    ...Object.keys(R.files).filter(f => f.startsWith('data/')).map(f => `- \`${f}\` — a block saved as a binary file, loaded with \`${binary}\``),
    ...Object.keys(R.files).filter(k => typeof R.files[k] !== 'string' && !k.startsWith('data/')).map(k => `- \`${k}\` — binary data referenced from the source`),
    ...(notes ? [`- \`${notes}\` — your bookmarks and comments, each with the code around it${notes === NOTES_TEXT_FILE ? ', as plain text' : ' (open it in a browser)'}`] : []),
    ...patches.map(p => `- \`patches/${patchFileName(p.name, 'asm')}\` — the patch "${p.name}", $${h4(p.start)}-$${h4(patchEnd(p) - 1)} (${p.bytes.length} bytes), as a source of its own: it assembles to a PRG that loads where it goes${p.off ? ' (switched off: not in the sources)' : ''}`),
    `- \`original/\` — the input PRG files${cart ? ' and the cartridge' : ''}`, `- \`out/\` — the verified re-assembled PRG files${cart ? ` and \`${cart.output}\`` : ''}`, '', '## Build', '',
    tass ? 'Windows: `build.bat` · macOS/Linux: `sh build.sh` (set TASS to your 64tass). The sources need 64tass 1.57 or later, run with `-a` (ASCII source: the PETSCII encodings) and `-C` (case-sensitive names).'
      : 'Windows: `build.bat` · macOS/Linux: `sh build.sh` (set KICKASS to your KickAss.jar).', '',
    ...(project.buildTemplate ? [`The build scripts are made from the build template "${project.buildTemplate.name}"${project.buildTemplate.builtIn === 'exomizer' ? ': they pack the program with Exomizer (set EXOMIZER to your exomizer) and start the packed file' : ''}.`, ''] : []),
    'Every exported source was re-assembled and compared byte for byte with the original before export.', ''].join('\n');
}

export const BUILD_SCRIPTS: readonly BuildScript[] = ['build.bat', 'build.sh'];

type ScriptsOf = Partial<Pick<Project, 'scripts' | 'buildTemplate' | 'cart' | 'files' | 'settings' | 'entryPoint'>>;

/** build.bat and build.sh before the user's edits: the project's build template filled in (spec 11.4b), else the
 *  generated ones (VICE with the SIDs its music is for: a song of SidTracker's for two) */
export function templateScripts(project: ScriptsOf, set: Settings, names: string[]): Record<BuildScript, string> {
  const cart = cartBuild(project), sids = filesSids(project.files ?? []), S = sids.length ? { ...set, viceArgs: viceArgsWithSids(set.viceArgs, sids) } : set;
  if (!project.buildTemplate) return buildScripts(S, names, cart);
  return renderTemplate(templateText(project.buildTemplate, S, !!cart), S, { names, cart, entry: sfxEntry(project) });
}

/** the build scripts the export writes: the user's edited ones (Project.scripts), else the template's or the generated */
export function projectScripts(project: ScriptsOf, S: Settings, names: string[]): Record<BuildScript, string> {
  const out = templateScripts(project, S, names);
  for (const k of BUILD_SCRIPTS) { const t = project.scripts?.[k]; if (typeof t === 'string') out[k] = t; }
  return out;
}

/** Generated sources plus build scripts and README (and a cartridge's source): everything the source view shows. */
export function projectTextFiles(project: Project, R: RenderResult, S: Settings): Vfs {
  const cart = cartridgeFiles(project, R, S);
  return { ...(cart && !cart.one ? { [cart.entry]: cart.files[cart.entry] } : {}), ...projectScripts(project, S, R.fileNames), 'README.md': readme(project, R, notesFor(project, R, S)) };
}

/** The complete exported project folder: sources, binaries, scripts, project file, the notes document, inputs and
 *  verified outputs. `generated`: the export time shown in the notes document (Settings.notesFormat). */
export function exportFiles(project: Project, R: RenderResult, S: Settings, verified?: VerifyResult | null, generated?: Date): Vfs {
  const out: Vfs = { ...R.files, ...cartridgeFiles(project, R, S)?.files, ...projectTextFiles(project, R, S) };
  const notes = notesExport(project, R, S, generated);
  if (notes) out[notes[0]] = notes[1];
  out[projectFileName(project.name)] = JSON.stringify(serializeProject(project), null, 1);
  // the input files as they were loaded; each patch as a source of its own, for the project's assembler
  for (const f of projectUnpatched(project)) out[`original/${f.name}`] = makePrg(f.load, f.bytes);
  if (project.cart) out[`original/${project.cart.name}`] = project.cart.crt;
  for (const p of project.patches ?? []) {
    const from = project.files.find(f => p.start >= f.load && patchEnd(p) <= f.load + f.bytes.length)?.name;
    out[`patches/${patchFileName(p.name, 'asm')}`] = patchSource(R, S, p, from, assemblerOf(S));
  }
  if (verified && verified.ok) for (const r of verified.results) if (r.prg) out[`${S.outDir}/${r.path.replace(/\.asm$/, '.prg')}`] = r.prg;
  const crt = verified && verified.ok ? builtCartridge(project, verified.results.map(r => r.prg)) : null;
  if (crt && !crt.problems.length) out[`${S.outDir}/${crt.name}`] = crt.crt;
  return out;
}
