/* Projects: a project is a folder of its own, named after it, with its project file <name>.mimir and what Mimir
 * writes for it: source\ (the Kick Assembler export), build\ (KickAss.jar's output) and packed\ (the packed file).
 * What was worked on last (a project, or work without one, which the window keeps), the projects opened last and
 * where new projects go are kept as JSON in the user data folder, so the start screen can offer them. */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { copyFile, cp, mkdir, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { z } from 'zod';
import type { ProjectCreateResult, ProjectHome, ProjectStartInfo, RecentProject } from '../../shared/ipc';
import { isProjectFile } from '@mimir/core';
import { PROJECT_FOLDERS, projectFileName, projectNameOf, projectNameProblem, type ProjectFolder } from '../../shared/projects';
import { writeFileSafeSync } from './safe-write';

/** how many projects the start screen lists */
export const RECENT_PROJECTS = 10;

const path = z.string().min(1).max(4096);
const fileSchema = z.object({
  last: z.union([z.object({ kind: z.literal('project'), file: path }), z.object({ kind: z.literal('unsaved') })]).optional(),
  // asm: an Assembler project's (spec 10.7); missing in entries kept before the kind was kept (read once from the file);
  // tracker: a SidTracker project's (spec 10.11), only with those
  recent: z.array(z.object({ file: path, opened: z.number(), asm: z.boolean().optional(), tracker: z.boolean().optional() })).max(100).default([]),
  parent: path.optional(),
});
type Stored = z.output<typeof fileSchema>;

const isDir = (p: string | undefined): p is string => { try { return !!p && existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };
const same = (a: string, b: string) => resolve(normalize(a)).toLowerCase() === resolve(normalize(b)).toLowerCase();

/** `dir`, or the nearest folder above it that is there: a folder dialog opened at one that is not there asks at once
 *  whether to create it */
export function nearestFolder(dir: string): string {
  let d = resolve(dir);
  while (!isDir(d)) {
    const up = dirname(d);
    if (up === d) return d;
    d = up;
  }
  return d;
}

/** the kind of a project: neither is the re-assembler's */
export interface ProjectKind { asm: boolean; tracker: boolean }
/** the kind of the project whose project file is `file` (spec 10.7: an Assembler project has `asm`, 10.11: a SidTracker
 *  project `tracker`); neither when it cannot be read */
export function kindOfProjectFile(file: string): ProjectKind {
  try {
    const json: unknown = JSON.parse(readFileSync(file, 'utf8')), o = (json && typeof json === 'object' ? json : {}) as { asm?: unknown; tracker?: unknown };
    const is = (v: unknown) => !!v && typeof v === 'object';
    return { asm: is(o.asm), tracker: !is(o.asm) && is(o.tracker) };
  } catch { return { asm: false, tracker: false }; }
}
export const isAsmProjectFile = (file: string): boolean => kindOfProjectFile(file).asm;

/** the project whose project file is `file` */
export const homeOf = (file: string): ProjectHome => ({ name: projectNameOf(file), dir: dirname(resolve(file)), file: resolve(file) });

/** the project file among a start's arguments (`argv`, the program first): Windows starts Mimir with the file that was
 *  double-clicked; null: none */
export function projectOfArgs(argv: readonly string[], cwd: string): string | null {
  const file = argv.slice(1).find(a => !a.startsWith('-') && isProjectFile(a));
  return file ? resolve(cwd, file) : null;
}

/** The project file of `home`, a `.mimir.json` of an older Mimir, renamed to `<name>.mimir` beside it: what is in it stays
 *  as it is. A file of that name that is there already is not written over. */
export async function renameProjectFile(home: ProjectHome): Promise<ProjectHome> {
  const file = join(home.dir, projectFileName(home.name));
  if (same(file, home.file)) return home;
  if (existsSync(file)) throw new Error(`${projectFileName(home.name)} is in ${home.dir} already: move it away first`);
  await rename(home.file, file);
  return homeOf(file);
}

export class ProjectStore {
  private readonly file: string;
  private value: Stored = { recent: [] };
  /** the project this run works on (null: work without a project) */
  current: ProjectHome | null = null;
  /** the folder of the SidTracker project it works on (null: another kind, or none): its songs are opened and saved there */
  get songs(): string | null { return this.tracker ? this.current?.dir ?? null : null; }
  private tracker = false;
  /** chosen in this run: a reloaded window goes on with it instead of showing the start screen again */
  private chosen = false;

  /** `dir`: the user data folder; `documents`: the user's documents folder (new projects go in Mimir there) */
  constructor(dir: string, private readonly documents: string) {
    this.file = join(dir, 'projects.json');
    try {
      if (existsSync(this.file)) this.value = fileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8')));
    } catch {
      this.value = { recent: [] }; // an unreadable file only means the start screen has nothing to offer
    }
  }

  start(): ProjectStartInfo {
    const last = this.value.last, recent = this.recent();
    const kind = (file: string): ProjectKind => { const r = recent.find(x => same(x.file, file)) ?? kindOfProjectFile(file); return { asm: r.asm, tracker: r.tracker }; };
    return {
      last: last?.kind === 'project' ? { kind: 'project', home: homeOf(last.file), exists: existsSync(last.file), ...kind(last.file) } : last ? { kind: 'unsaved' } : null,
      resume: !this.chosen ? null : this.current ? { kind: 'project', home: this.current } : { kind: 'unsaved' },
      recent,
      parent: this.parent(),
    };
  }

  recent(): RecentProject[] {
    this.learnKinds();
    return this.value.recent.map(r => ({ ...homeOf(r.file), opened: r.opened, exists: existsSync(r.file), asm: !!r.asm, tracker: !!r.tracker }));
  }

  /** the kind of the projects kept before it was kept with them: read from their project files once (those that are
   *  there), then kept */
  private learnKinds(): void {
    if (this.value.recent.every(r => r.asm !== undefined || !existsSync(r.file))) return;
    this.value = { ...this.value, recent: this.value.recent.map(r => r.asm !== undefined || !existsSync(r.file) ? r : { ...r, ...kindOfProjectFile(r.file) }) };
    this.write();
  }

  /** work on `home` from now on: it is what was worked on last, at the top of the projects opened last; `asm`: it is
   *  an Assembler project (the start screen shows those in orange), unknown when left out (read from its file then);
   *  `tracker`: a SidTracker project */
  enter(home: ProjectHome, asm?: boolean, tracker = false): void {
    this.current = home;
    this.tracker = tracker;
    this.chosen = true;
    const entry = { file: home.file, opened: Date.now(), ...(asm !== undefined ? { asm } : {}), ...(tracker ? { tracker } : {}) };
    this.value = { ...this.value, last: { kind: 'project', file: home.file }, recent: [entry, ...this.value.recent.filter(r => !same(r.file, home.file))].slice(0, RECENT_PROJECTS) };
    this.write();
  }

  /** work without a project from now on */
  unsaved(): void {
    this.current = null;
    this.tracker = false;
    this.chosen = true;
    this.value = { ...this.value, last: { kind: 'unsaved' } };
    this.write();
  }

  /** a project opened before (one the start screen may open again without a dialog) */
  isRecent(file: string): boolean {
    return this.value.recent.some(r => same(r.file, file)) || (this.value.last?.kind === 'project' && same(this.value.last.file, file));
  }

  /** the open project's file has another name now: it is the same project, at its place in the list */
  renamed(home: ProjectHome): void {
    const was = this.current?.file;
    if (!was) return;
    this.current = home;
    this.value = { ...this.value, last: { kind: 'project', file: home.file }, recent: this.value.recent.filter(r => !same(r.file, home.file)).map(r => (same(r.file, was) ? { ...r, file: home.file } : r)) };
    this.write();
  }

  forget(file: string): RecentProject[] {
    const last = this.value.last;
    this.value = { ...this.value, recent: this.value.recent.filter(r => !same(r.file, file)), ...(last?.kind === 'project' && same(last.file, file) ? { last: undefined } : {}) };
    this.write();
    return this.recent();
  }

  /** where a new project's folder goes: where the last one went, else Mimir in the documents folder */
  parent(): string {
    return isDir(this.value.parent) ? this.value.parent : join(this.documents, 'Mimir');
  }

  rememberParent(dir: string): void {
    this.value = { ...this.value, parent: dir };
    this.write();
  }

  /** the folder of the current project for `kind` (made when it is missing); null without a project */
  folder(kind: ProjectFolder): string | null {
    if (!this.current) return null;
    const dir = join(this.current.dir, PROJECT_FOLDERS[kind]);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  private write(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSafeSync(this.file, JSON.stringify(this.value, null, 2));
    } catch { /* remembering is best effort */ }
  }
}

/** The folder `<parent>/<name>` of a new project (made when missing); refused when a project of that name is there. */
export async function createProjectFolder(parent: string, name: string): Promise<ProjectHome> {
  const problem = projectNameProblem(name);
  if (problem) throw new Error(problem);
  const n = name.trim(), dir = join(resolve(parent), n), file = join(dir, projectFileName(n));
  if (existsSync(file) || existsSync(`${file}.json`)) throw new Error(`There is a project called ${n} in ${parent} already: open it, or give this one another name`);
  if (existsSync(dir) && !isDir(dir)) throw new Error(`${dir} is a file`);
  await mkdir(dir, { recursive: true });
  return { name: n, dir, file };
}

/** a folder the app made in the OS temp folder (a build or pack folder): it can be moved, not only copied */
export const isOwnTemp = (dir: string): boolean => {
  const rel = relative(resolve(tmpdir()), resolve(dir));
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel) && !/[\\/]/.test(rel) && rel.startsWith('mimir-');
};

/**
 * The work done without a project, into the new project's folder: the last export is copied to source\ (the folder the
 * user picked stays as it is), the last build moves to build\ and the packed file to packed\ (from the app's own
 * folders in temp, which go). Returns where each one is now.
 */
export async function gatherWork(home: ProjectHome, from: { exportDir?: string; buildDir?: string; packed?: string }): Promise<ProjectCreateResult['moved']> {
  const moved: ProjectCreateResult['moved'] = {};
  const into = (kind: ProjectFolder) => join(home.dir, PROJECT_FOLDERS[kind]);
  if (from.exportDir && isDir(from.exportDir)) {
    await cp(from.exportDir, into('source'), { recursive: true });
    moved.source = into('source');
  }
  if (from.buildDir && isDir(from.buildDir)) {
    await cp(from.buildDir, into('build'), { recursive: true });
    moved.build = into('build');
    if (isOwnTemp(from.buildDir)) await rm(from.buildDir, { recursive: true, force: true }).catch(() => null);
  }
  if (from.packed && existsSync(from.packed)) {
    await mkdir(into('packed'), { recursive: true });
    moved.packed = join(into('packed'), basename(from.packed));
    await copyFile(from.packed, moved.packed);
    if (isOwnTemp(dirname(from.packed))) await rm(dirname(from.packed), { recursive: true, force: true }).catch(() => null);
  }
  return moved;
}
