/* What the Scripts dashboard (spec 10.3, Dashboarden) says of a script on its row: what the script is for (the
 * comment its code starts with), how it stands (its check, its last run, what it changed in the program), whether a
 * row matches the words typed in the dashboard's search, and the order the lists are in. No window here: the unit
 * tests read these. */
import { endedWell, scriptEndText, scriptPatches, type Patch, type ScriptCheck, type ScriptRun } from '@mimir/core';

/** a line of a comment box's frame: nothing but the characters a frame is drawn with */
const FRAME = /^[=\-*#_~+/\\|.\s]*$/;
/** the comment the code starts with says this much on a row, at most */
export const ABOUT_MAX = 220;

/**
 * What a script is for, as its own code says it: the comment the code starts with (`//`, `;`, `#` lines or a block
 * comment), as one line of text. A comment box's frame, the library's head line (`mimir-script {…}`) and empty
 * comment lines before the text are left out; the text ends at the first empty line after it, at the first line of code, or after
 * `ABOUT_MAX` characters. A heading on the first line (short, no stop at its end, a capital letter starting the next
 * line) gets a colon before what follows.
 * Empty when the code starts with no comment.
 */
export function scriptAbout(source: string): string {
  const out: string[] = [];
  let block = false, size = 0;
  for (const raw of source.split(/\r?\n/, 60)) {
    let l = raw.trim();
    if (!block) {
      if (!l) { if (out.length) break; continue; }
      if (l.startsWith('/*')) { block = true; l = l.slice(2); }
      else if (l.startsWith('//')) l = l.slice(2);
      else if (l.startsWith(';') || l.startsWith('#')) l = l.slice(1);
      else break;
    }
    if (block) { const e = l.indexOf('*/'); if (e >= 0) { l = l.slice(0, e); block = false; } }
    // (a template's box says "Mimir template" at the right end of its heading's line)
    l = l.replace(/^[\s*]+/, '').replace(/\s{2,}Mimir template$/, '').trim();
    if (/^mimir-script\b/.test(l)) continue;
    if (FRAME.test(l)) { if (!l && out.length) break; continue; }
    out.push(l.replace(/\s+/g, ' '));
    size += l.length + 1;
    if (size >= ABOUT_MAX) break;
  }
  let text = '';
  // (a heading: a short first line with no stop at its end, and a capital letter starting the line after it)
  for (const [i, l] of out.entries()) text += i === 0 ? l : `${i === 1 && out[0].length <= 48 && !/[.:;,!?]$/.test(out[0]) && /^[A-Z]/.test(l) ? ':' : ''} ${l}`;
  return text.length > ABOUT_MAX ? `${text.slice(0, ABOUT_MAX - 1).trimEnd()}…` : text;
}

/** how a script stands: `bad` it does not check out or its last run ended badly, `running`, `changed` its run's
 *  changes are in the program, `ran` it ran and changed none of the program's bytes, `ready` it has not run */
export type ScriptTone = 'bad' | 'running' | 'changed' | 'ran' | 'ready';
export interface ScriptStatus { text: string; tone: ScriptTone }

/** a script's last run, as much of it as its status reads */
export interface RunSeen { run: Pick<ScriptRun, 'end' | 'at' | 'instructions' | 'cycles'> & Partial<Pick<ScriptRun, 'error' | 'js' | 'prints'>>; safe?: boolean; would?: readonly Patch[] }

const bytesText = (n: number) => `${n} byte${n === 1 ? '' : 's'}`;

/**
 * A script's status in a line: running; the first error of its check; how its last run ended when it ended badly;
 * what a run in safe mode would change; how many of the program's bytes its changes are; that it ran and changed
 * none; or that it is ready to run.
 */
export function scriptStatus(sc: { id: string; safe?: boolean }, check: Pick<ScriptCheck, 'ok' | 'problems'> | undefined, kept: RunSeen | undefined, patches: readonly Patch[], running: boolean): ScriptStatus {
  if (running) return { text: 'running…', tone: 'running' };
  const e = check?.problems.find(p => p.level === 'error');
  if (check && !check.ok) return { text: `${e?.line ? `Line ${e.line}: ` : ''}${e?.msg ?? 'does not check out'}`, tone: 'bad' };
  if (kept && !endedWell(kept.run.end)) return { text: scriptEndText(kept.run), tone: 'bad' };
  // a run in safe mode: what it would change (nothing went into the program)
  if (kept?.safe) {
    const n = (kept.would ?? []).filter(p => !p.off).reduce((k, p) => k + p.bytes.length, 0);
    const head = sc.safe ? 'safe mode' : 'ran in safe mode';
    return { text: n ? `${head}: ${bytesText(n)} would change` : `${head}: it would change none of the program's bytes`, tone: 'ran' };
  }
  const mine = scriptPatches(patches, sc.id).filter(p => !p.off), bytes = mine.reduce((n, p) => n + p.bytes.length, 0);
  if (mine.length) return { text: `${bytesText(bytes)} changed in the program${sc.safe ? ' · safe mode' : ''}`, tone: 'changed' };
  if (kept) return { text: 'ran: it changed none of the program\'s bytes', tone: 'ran' };
  return { text: sc.safe ? 'safe mode · ready to run' : 'ready to run', tone: 'ready' };
}

/** Whether a row shows with `q` typed in the search: each of its words is in one of the row's texts (case left out). */
export function dashMatch(q: string, ...texts: (string | undefined)[]): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const all = texts.filter(Boolean).join('\n').toLowerCase();
  return words.every(w => all.includes(w));
}

/**
 * Whether a script of the library shows with `q` typed in a search, and why: by its name and its other `texts` (what it
 * is for, its language), or only by its code too (the list says "found in the code"); null: it does not show.
 */
export function scriptLibHit(q: string, texts: readonly (string | undefined)[], code: string): 'text' | 'code' | null {
  if (dashMatch(q, ...texts)) return 'text';
  return dashMatch(q, ...texts, code) ? 'code' : null;
}

const NAMES = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
/** the order of the dashboard's lists: by name as the alphabet has them, capitals and small letters together, `part2`
 *  before `part10` */
export const byName = (a: string, b: string): number => NAMES.compare(a, b);

/**
 * A list of the dashboard as it shows with `q` typed in the search: the rows that match (dashMatch over the name and
 * `texts`), in the alphabet's order by name. With something typed, the names that start with it come first, then the
 * names that have it in them, then the rows that match by their other texts, so that a few letters typed put the
 * script they start first.
 */
export function dashList<T>(items: readonly T[], q: string, name: (t: T) => string, texts: (t: T) => (string | undefined)[] = () => []): T[] {
  const typed = q.trim().toLowerCase();
  const rank = (t: T) => { if (!typed) return 0; const n = name(t).toLowerCase(); return n.startsWith(typed) ? 0 : n.includes(typed) ? 1 : 2; };
  return items.filter(t => dashMatch(q, name(t), ...texts(t))).map(t => ({ t, r: rank(t) })).sort((a, b) => a.r - b.r || byName(name(a.t), name(b.t))).map(x => x.t);
}

/** a favourite of the dashboard that is not a script of the project (those have UserScript.fav): a script of the
 *  library, by its name. (A template is no favourite: it is in its folder of templates alone.) */
export const libFavKey = (name: string): string => `l:${name.toLowerCase()}`;

/** the names of the program a JavaScript or Python script uses that the user gave: what it needs of another program (kept
 *  with it in the library) */
export const scriptNeeds = (source: string, given: ReadonlySet<string>): string[] => [...new Set([...source.matchAll(/["']([A-Za-z_][\w.]*)["']/g)].map(m => m[1]).filter(n => given.has(n)))];

/** how a script stands with the script library: not in it (`new`), in it with other code under the same name (`other`),
 *  in it as it is (`same`; also a script of the library itself, that the project has no copy of). Null: there is no such
 *  script */
export type ScriptInLibrary = 'new' | 'other' | 'same' | null;
export function scriptInLibrary(name: string, mine: readonly { name: string; source: string; code?: string }[], library: readonly { name: string; source: string; code?: string }[]): ScriptInLibrary {
  const s = mine.find(x => x.name === name && x.code), l = library.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!s) return l ? 'same' : null;
  const plain = (t: string) => t.replace(/\r\n?/g, '\n').trimEnd();
  return !l ? 'new' : l.code === s.code && plain(l.source) === plain(s.source) ? 'same' : 'other';
}
/** what a menu's item or a button that keeps a script in the library says */
export const scriptLibraryLabel = (name: string, is: Exclude<ScriptInLibrary, null>): string =>
  (is === 'new' ? `Add the script ${name} to the library` : is === 'other' ? `Update the script ${name} in the library` : `The script ${name} is in the library`);
/** and what it says once it is kept (`had`: one of the same name was there) */
export const scriptLibrarySaid = (name: string, had: boolean): string => (had ? `"${name}" in the library is replaced by this one` : `"${name}" saved in the library: every project can add it`);
