/* What KickAss.jar or 64tass found in a build and the sources as they are now (spec 10.7, Problems): a problem is of a
 * file's text as the build read it. Once that file has changed, its lines may be others and the problem may be put
 * right: what the build found in it goes from the editor's lines and from Problems, and Run or Build finds it again if it
 * is still there. Debug in Mimir does not build with the assembler, so a build that failed would otherwise keep its
 * marks however the code was put right. A file not changed keeps them. */

/** the texts of the files the problems are in, as the build read them (a file the window does not have, none) */
export function buildSeen(problems: readonly { file: string }[], textOf: (file: string) => string | undefined): Record<string, string> {
  const seen: Record<string, string> = {};
  for (const { file } of problems) {
    if (!file || file in seen) continue;
    const t = textOf(file);
    if (t !== undefined) seen[file] = t;
  }
  return seen;
}

/** the files of `seen` whose text is not that now (gone too), in order */
export function changedSince(seen: Readonly<Record<string, string>> | undefined, textOf: (file: string) => string | undefined): string[] {
  if (!seen) return [];
  return Object.keys(seen).filter(f => textOf(f) !== seen[f]).sort((a, b) => a.localeCompare(b));
}

/** the build with the files changed since it named (`changed`); as it is when none has */
export function withChanged<B extends { seen?: Record<string, string>; changed?: string[] }>(b: B | null, textOf: (file: string) => string | undefined): B | null {
  const changed = changedSince(b?.seen, textOf);
  return b && changed.length ? { ...b, changed } : b;
}

/** what the build found in the files not changed since */
export function problemsNow<P extends { file: string }>(b: { problems: readonly P[]; changed?: readonly string[] } | null): P[] {
  if (!b) return [];
  const changed = new Set(b.changed ?? []);
  return b.problems.filter(p => !changed.has(p.file));
}
