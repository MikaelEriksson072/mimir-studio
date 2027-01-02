/* Open in Mimir (the file manager, spec 13.5u): what Mimir opens a file as, by its name (an entry of a disk image, a
 * tape or an archive by its C64 type). A program is analysed in the re-assembler, as are what loads like one (a
 * picture's file, a PC64 file's program, a .sid's music) and a VICE snapshot or a cartridge; a disk or a tape goes in
 * Mimir's drive or datasette; a source opens in the Assembler, a project as a project, a song or an
 * instrument of SidTracker's in SidTracker, a picture of Paint's or of this computer's in Paint; and what Mimir does not open is
 * said, with why. */
import { ASM_SOURCE, ASM_TEXT, isPcPicture, opensAsProject, pc64TypeOf, PICTURE_READS } from '@mimir/core';

export type MimirOpenKind =
  /** analysed in the re-assembler: a program (also a picture's file and a file whose name says nothing), a PC64 file's
   *  program (.p00), a VICE snapshot, a cartridge, a .sid's music at its address */
  | { mode: 'analyse'; as: 'prg' | 'p00' | 'vsf' | 'crt' | 'sid' }
  /** Mimir's drive (a 1541: .d64, .g64) or its datasette (.tap, .t64) */
  | { mode: 'disk' } | { mode: 'tape' }
  /** the Assembler: a source (its folder an Assembler project), or a text file of an Assembler project's folder */
  | { mode: 'source' } | { mode: 'text' }
  /** a project file */
  | { mode: 'project' }
  /** a song (.mtrk) or an instrument (.mins) of SidTracker's, in its tab (spec 10.10) */
  | { mode: 'tracker'; as: 'song' | 'instrument' }
  /** Paint (spec 10.12): a picture of its own (.mpnt), characters or sprites with their colours (.mchr, .mspr), sprites
   *  (.spr), or any C64 picture when Paint is asked for; `convert`: a picture of this computer's, made a C64's there first */
  | { mode: 'paint'; as: 'picture' | 'convert' }
  | { mode: 'none'; why: string };

/** the name's extension, lower case, without its dot ('' for none) */
const extOf = (name: string): string => { const m = /\.([^.\\/]+)$/.exec(name); return m ? m[1].toLowerCase() : ''; };

/** files of this computer's own: what each is, for the reason Mimir does not open it */
const PC_ONLY: [RegExp, string][] = [
  [/^(zip|7z|rar|gz|tgz|bz2|xz|lha|lzh|cab)$/, 'an archive: unpack it first, then open its files'],
  [/^(exe|dll|msi)$/, 'a program of this computer\'s, not of a C64'],
  [/^(pdf|docx?|xlsx?|pptx?|odt|ods|rtf|html?)$/, 'a document'],
  [/^(mp3|wav|flac|ogg|m4a|aac|mp4|mkv|avi|mov|wmv|webm)$/, 'sound or video of this computer\'s'],
];

/** What Mimir opens the file as: `name` the file's (or the C64 file's) name, `kind` the file manager's (a C64 file is
 *  an entry of a disk image, a tape or an archive, with its `type`), `holds`: a file the file manager goes into as a
 *  folder (a disk image, a tape, an archive) */
export function mimirOpenKind(e: { name: string; kind: 'dir' | 'file' | 'c64'; type?: string; holds?: string }): MimirOpenKind {
  if (e.kind === 'dir') return { mode: 'none', why: 'it is a folder: open the files in it' };
  if (e.kind === 'c64') return e.type === 'PRG' ? { mode: 'analyse', as: 'prg' } : { mode: 'none', why: `it is a ${e.type ?? 'C64'} file, not a program: Mimir opens programs` };
  const ext = extOf(e.name);
  if (opensAsProject(e.name)) return { mode: 'project' };
  if (ext === 'd64' || ext === 'g64') return { mode: 'disk' };
  if (ext === 'tap' || ext === 't64') return { mode: 'tape' };
  if (e.holds) return { mode: 'none', why: `Mimir's drive is a 1541, for .d64 and .g64: Enter goes into ${e.name} in Files, and its programs open in Mimir from there` };
  if (ext === 'prg' || PICTURE_READS.includes(ext)) return { mode: 'analyse', as: 'prg' };
  const pc64 = pc64TypeOf(e.name);
  if (pc64) return pc64 === 'PRG' ? { mode: 'analyse', as: 'p00' } : { mode: 'none', why: `it is a ${pc64} file (PC64), not a program: Mimir opens programs` };
  if (ext === 'vsf') return { mode: 'analyse', as: 'vsf' };
  if (ext === 'crt') return { mode: 'analyse', as: 'crt' };
  if (ext === 'sid') return { mode: 'analyse', as: 'sid' };
  if (ext === 'mtrk' || ext === 'mins') return { mode: 'tracker', as: ext === 'mtrk' ? 'song' : 'instrument' };
  if (ext === 'mpnt' || ext === 'mchr' || ext === 'mspr' || ext === 'spr') return { mode: 'paint', as: 'picture' };
  if (isPcPicture(e.name)) return { mode: 'paint', as: 'convert' };
  if (ASM_SOURCE.test(e.name)) return { mode: 'source' };
  if (ASM_TEXT.test(e.name)) return { mode: 'text' };
  const pc = PC_ONLY.find(([re]) => re.test(ext));
  if (pc) return { mode: 'none', why: pc[1] };
  // (no extension, or one Mimir does not know: a C64 program saved to a folder, its first two bytes where it loads)
  return { mode: 'analyse', as: 'prg' };
}

/** a file opened in Mimir from the file manager: its name and bytes (none read when Mimir does not open it), what Mimir
 *  opens it as, and its path on this computer (null: on the C64 Ultimate, or in a disk image, a tape or an archive).
 *  `disk`: a program of a .d64 or a .g64, the disk it is on (its file name, its path on this computer, null on the C64
 *  Ultimate, its bytes) and the sector it starts at: the disk is mounted, and the program opened as a file of it */
export interface MimirOpenFile { name: string; bytes: Uint8Array; kind: MimirOpenKind; path: string | null; disk?: MimirOpenDisk }
export interface MimirOpenDisk { name: string; path: string | null; bytes: Uint8Array; track: number; sector: number }

/** what Open in Mimir does with the file, in a sentence (the button's tip) */
export function mimirOpenText(name: string, k: MimirOpenKind): string {
  switch (k.mode) {
    case 'analyse': {
      const what = k.as === 'sid' ? 'its music, at the address the .sid loads it to, with init and play as entry points' : k.as === 'p00' ? 'the program in the PC64 file' : k.as === 'vsf' ? 'the snapshot\'s memory' : k.as === 'crt' ? 'the cartridge\'s chips' : 'the program';
      return `${name}: ${what} analysed in the re-assembler, without a project (an Assembler project open is closed first), and the Analysis overview opens`;
    }
    case 'disk': return `${name} goes in Mimir's drive (8), and its directory is in the Explorer`;
    case 'tape': return `${name} goes in Mimir's datasette`;
    case 'source': return `${name} opens in the Assembler: the Assembler project of its folder (or of a folder above it), and a folder without one becomes one`;
    case 'text': return `${name} opens in the Assembler, when it is in the folder of an Assembler project`;
    case 'project': return `${name} opens as the project`;
    case 'tracker': return k.as === 'instrument' ? `${name} goes into the song in SidTracker, as an instrument of its own` : `${name} opens in SidTracker, in place of the song that is there (it asks first when that one is not saved)`;
    case 'paint': return k.as === 'convert' ? `${name} is a picture of this computer's: it opens in Paint, where Convert makes it a C64's first` : `${name} opens in Paint, in place of the picture that is there (it asks first when that one is not saved)`;
    case 'none': return `${name} is not opened in Mimir: ${k.why}`;
  }
}

/** The files to open by where they open: sources (and text files) in the Assembler, a project file as the project, a
 *  song or an instrument in SidTracker, pictures in Paint, the rest (programs, disks and tapes) in the re-assembler; `problem`: they are of several kinds, or several projects,
 *  and only one kind is opened at a time. What Mimir does not open is in none of them. */
export function mimirOpenGroups(list: readonly MimirOpenFile[]): { sources: MimirOpenFile[]; projects: MimirOpenFile[]; programs: MimirOpenFile[]; songs: MimirOpenFile[]; pictures: MimirOpenFile[]; problem: string | null } {
  const of = (...modes: MimirOpenKind['mode'][]) => list.filter(f => modes.includes(f.kind.mode));
  const sources = of('source', 'text'), projects = of('project'), programs = of('analyse', 'disk', 'tape'), songs = of('tracker'), pictures = of('paint');
  const mixed = [sources, projects, programs, songs, pictures].filter(x => x.length).length > 1 || projects.length > 1 || songs.length > 1;
  return { sources, projects, programs, songs, pictures, problem: mixed
    ? `Open one kind at a time: ${[sources.length && `sources (${sources[0].name}) open in the Assembler`, projects.length && `a project file (${projects[0].name}) as its project`, programs.length && `programs, disks and tapes (${programs[0].name}) in the re-assembler`, songs.length && `${songs[0].kind.mode === 'tracker' && songs[0].kind.as === 'instrument' ? 'an instrument' : 'a song'} (${songs[0].name}) in SidTracker`, pictures.length && `pictures (${pictures[0].name}) in Paint`].filter(Boolean).join(', ')}. Mark only one kind`
    : null };
}

/** the files (their paths on this computer) that are in the project's folder `dir`, as the Assembler names them */
export function pathsInFolder(dir: string, paths: readonly (string | null)[]): string[] {
  const at = dir.replace(/[\\/]+$/, ''), low = at.toLowerCase();
  const inDir = (p: string) => (/^[\\/]/.test(p.slice(at.length)) && p.toLowerCase().startsWith(low) ? p.slice(at.length + 1).replace(/\\/g, '/') : null);
  return [...new Set(paths.map(p => (p ? inDir(p) : null)).filter((p): p is string => !!p))];
}
