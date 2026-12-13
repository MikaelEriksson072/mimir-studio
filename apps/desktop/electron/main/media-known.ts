/* The disk and tape images the user mounted (spec 13.5t): the paths of the image files picked in a dialog, kept as JSON
 * in the user data folder so they survive a restart. A project opened again has the images it had mounted put in again,
 * without a dialog; only an image the user picked before is read that way (the paths come from a project file or from
 * the window, see PathPolicy). */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, normalize, resolve } from 'node:path';
import { z } from 'zod';
import { writeFileSafeSync } from './safe-write';

/** how many images are kept (the ones mounted last) */
export const KNOWN_MEDIA = 2000;

const fileSchema = z.object({ paths: z.array(z.string().min(1).max(4096)).max(KNOWN_MEDIA * 2).default([]) });
const key = (p: string) => resolve(normalize(p)).toLowerCase();

export class KnownMedia {
  private readonly file: string;
  /** the paths as picked, by their key (the newest last) */
  private paths = new Map<string, string>();

  constructor(dir: string) {
    this.file = join(dir, 'known-media.json');
    try {
      if (existsSync(this.file)) for (const p of fileSchema.parse(JSON.parse(readFileSync(this.file, 'utf8'))).paths) this.paths.set(key(p), p);
    } catch {
      this.paths = new Map(); // an unreadable file only means no project gets its images back by itself
    }
  }

  /** an image the user mounted before */
  has(path: string): boolean {
    return typeof path === 'string' && !!path && this.paths.has(key(path));
  }

  /** images the user picked: known from now on */
  remember(paths: readonly (string | null | undefined)[]): void {
    let changed = false;
    for (const p of paths) {
      if (!p) continue;
      const k = key(p);
      changed ||= !this.paths.has(k) || [...this.paths.keys()].at(-1) !== k;
      this.paths.delete(k);
      this.paths.set(k, p);
    }
    if (!changed) return;
    while (this.paths.size > KNOWN_MEDIA) this.paths.delete(this.paths.keys().next().value!);
    try {
      mkdirSync(join(this.file, '..'), { recursive: true });
      writeFileSafeSync(this.file, JSON.stringify({ paths: [...this.paths.values()] }, null, 1));
    } catch { /* remembering is best effort */ }
  }
}
