/* The folder each file dialog was last used in (PRG, cartridge, VICE snapshot, disk image, tape image, project, export, packed file, saved snapshot, Smart attach, a tool's folder in Settings, the macro and code libraries' import and export, the scripting guide as a PDF, SidTracker's songs), stored as JSON in
 * the user data folder so it survives a restart. A dialog opens there, or else where any dialog was last used. It only sets
 * where a dialog starts: access still comes from what the user picks (see PathPolicy). */
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { opensAsProject } from '@mimir/core';
import { writeFileSafeSync } from './safe-write';

export type RecentKind = 'prg' | 'crt' | 'vsf' | 'disk' | 'tape' | 'project' | 'export' | 'pack' | 'snapshot' | 'asm' | 'asmdata' | 'asmimport' | 'smart' | 'tool' | 'codelib' | 'pdf' | 'script' | 'ultimate' | 'library' | 'tracker' | 'paint';

const KINDS = ['prg', 'crt', 'vsf', 'disk', 'tape', 'project', 'export', 'pack', 'snapshot', 'asm', 'asmdata', 'asmimport', 'smart', 'tool', 'codelib', 'pdf', 'script', 'ultimate', 'library', 'tracker', 'paint'] as const satisfies readonly RecentKind[];
const folder = z.string().min(1).max(4096);
const fileSchema = z.object({ last: folder.optional(), ...Object.fromEntries(KINDS.map(k => [k, folder.optional()])) }).partial();

/** the dialog of its own a file of this name is opened with: a disk image the disks', a tape the tapes', a cartridge
 *  the cartridges', a VICE snapshot the snapshots', a program the programs', a song or an instrument of SidTracker's
 *  the tracker's, a picture of Paint's its own; null: none of those */
export function recentKindOfPicked(name: string): RecentKind | null {
  return /\.(d64|g64|d71|g71|d81)$/i.test(name) ? 'disk' : /\.(tap|t64)$/i.test(name) ? 'tape' : /\.crt$/i.test(name) ? 'crt'
    : /\.vsf$/i.test(name) ? 'vsf' : /\.(prg|p\d\d)$/i.test(name) ? 'prg' : /\.(mtrk|mins)$/i.test(name) ? 'tracker' : /\.mpnt$/i.test(name) ? 'paint' : null;
}

/** whose dialog a file of this name is opened with: those of recentKindOfPicked, a project the projects', any other
 *  file the programs' (a file dropped on the window: 13.5u) */
export function recentKindOfFile(name: string): RecentKind {
  return recentKindOfPicked(name) ?? (opensAsProject(name) ? 'project' : 'prg');
}

const isDir = (p: string | undefined): p is string => { try { return !!p && existsSync(p) && statSync(p).isDirectory(); } catch { return false; } };

export class RecentFolders {
  private readonly file: string;
  private value: Partial<Record<RecentKind | 'last', string>> = {};

  constructor(dir: string) {
    this.file = join(dir, 'recent-folders.json');
    try {
      if (existsSync(this.file)) this.value = fileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8'))) as typeof this.value;
    } catch {
      this.value = {}; // an unreadable file only means the dialogs start where Windows puts them
    }
  }

  /** where a dialog of this kind starts: its own last folder, else the last folder of any dialog (if it still exists) */
  folder(kind: RecentKind): string | undefined {
    return [this.value[kind], this.value.last].find(isDir);
  }

  remember(kind: RecentKind, dir: string): void {
    this.value = { ...this.value, [kind]: dir, last: dir };
    try {
      mkdirSync(join(this.file, '..'), { recursive: true });
      writeFileSafeSync(this.file, JSON.stringify(this.value, null, 2));
    } catch { /* remembering is best effort */ }
  }
}
