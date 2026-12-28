/* A SidTracker project made (spec 10.11): its folder with the project file and its first song. The start screen makes one
 * here without SidTracker's own code, which comes with its tab. */
import { createProject, newSong, songText, trackerInfo, TRK_EXT, type Project, type TrkSong } from '@mimir/core';
import type { ProjectCreateResult } from '../../shared/ipc';
import { ASM_SETTINGS } from './asmopen';
import { cleanStem } from './tracker-bar';
import { store } from './util';

/** The project made in `parent`. It begins with `song` (else a new one), in a file with the project's name, and with
 *  SidTracker set as it is outside of projects. */
export async function createTrackerProject(name: string, parent: string, git: boolean, song: TrkSong = newSong()): Promise<{ project: Project; made: ProjectCreateResult; file: string }> {
  const kr = window.kr!, file = `${cleanStem(name) || 'song'}${TRK_EXT}`;
  const settings = { hover: store.get<unknown>('kr.tracker.hoverplay', false), ...store.get<Record<string, unknown>>('kr.tracker', {}) };
  const project = createProject({ name, files: [], settings: ASM_SETTINGS, tracker: trackerInfo({ song: file, settings }) });
  const made = await kr.createProject({ name, parent, project, git });
  await kr.assemblerWrite({ dir: made.home.dir, path: file, bytes: new TextEncoder().encode(songText(song)) });
  return { project, made, file };
}
