/* What a build found and the sources as they are now (asmbuild.ts, spec 10.7): a file changed since the build loses
 * what the build found in it, one not changed keeps it. */
import { describe, expect, it } from 'vitest';
import { buildSeen, changedSince, problemsNow, withChanged } from '../src/lib/asmbuild';

type Build = { problems: { file: string; line: number; msg: string }[]; seen?: Record<string, string>; changed?: string[] };
const problems = [
  { file: 'main.asm', line: 39, msg: 'Pseudo command \'rts8\' not defined' },
  { file: 'lib/util.asm', line: 4, msg: 'Unknown symbol' },
  { file: 'main.asm', line: 12, msg: 'Another' },
  { file: '', line: 0, msg: 'No file' },
];

describe('the build\'s problems and the files changed since', () => {
  it('keeps the texts the build read of the files its problems are in', () => {
    const read: Record<string, string> = { 'main.asm': 'rts8\n', 'lib/util.asm': 'x\n', 'other.asm': 'y\n' };
    expect(buildSeen(problems, f => read[f])).toEqual({ 'main.asm': 'rts8\n', 'lib/util.asm': 'x\n' });
  });

  it('names a file whose text is not what the build read, or that is gone', () => {
    const seen = { 'main.asm': 'rts8\n', 'lib/util.asm': 'x\n' };
    expect(changedSince(seen, f => ({ 'main.asm': 'rts8\n', 'lib/util.asm': 'x\n' } as Record<string, string>)[f])).toEqual([]);
    expect(changedSince(seen, f => ({ 'main.asm': 'rts\n', 'lib/util.asm': 'x\n' } as Record<string, string>)[f])).toEqual(['main.asm']);
    expect(changedSince(seen, f => ({ 'main.asm': 'rts\n' } as Record<string, string>)[f])).toEqual(['lib/util.asm', 'main.asm']);
    expect(changedSince(undefined, () => 'x')).toEqual([]);
  });

  it('shows only what the build found in the files not changed (and what has no file)', () => {
    const seen: Record<string, string> = { 'main.asm': 'rts8\n', 'lib/util.asm': 'x\n' };
    const build: Build = { problems, seen };
    // nothing changed: the same build, all its problems
    const same = withChanged(build, f => seen[f]);
    expect(same).toBe(build);
    expect(problemsNow(same)).toHaveLength(4);
    // main.asm put right: its two go, the others stay
    const fixed = withChanged(build, f => (f === 'main.asm' ? 'rts\n' : seen[f]));
    expect(fixed?.changed).toEqual(['main.asm']);
    expect(problemsNow(fixed).map(p => p.msg)).toEqual(['Unknown symbol', 'No file']);
    // and back as it was: they are there again
    expect(problemsNow(withChanged(build, f => seen[f]))).toHaveLength(4);
    // a build from before this (no texts kept) and none
    expect(problemsNow(withChanged<Build>({ problems }, () => 'other'))).toHaveLength(4);
    expect(withChanged(null, () => 'x')).toBeNull();
    expect(problemsNow(null)).toEqual([]);
  });
});
