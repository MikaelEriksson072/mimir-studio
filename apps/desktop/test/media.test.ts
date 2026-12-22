/* The images a project has mounted again as it opens, and the ones it keeps (spec 13.5t). */
import { describe, expect, it } from 'vitest';
import { demoProject } from '@mimir/core';
import { mediaIsIn, mediaKept, mediaWanted } from '../src/lib/media';

const A = 'C:\\d\\game_a.d64', B = 'C:\\d\\game_b.d64', X = 'C:\\d\\other.d64', T = 'C:\\d\\game.tap';
const file = (from?: object) => ({ ...demoProject().files[0], ...(from ? { from } : {}) }) as ReturnType<typeof demoProject>['files'][number];

describe('the images a project has mounted again', () => {
  it('none for a project that had none mounted and whose files are from no image', () => {
    expect(mediaWanted({ files: [file()] })).toBeNull();
    expect(mediaWanted({ files: [], media: {} })).toBeNull();
  });

  it('the ones that were mounted, the one that was in drive 8 in again', () => {
    expect(mediaWanted({ files: [file()], media: { disks: [A, B], disk: 1 } })).toEqual({ disks: [A, B], disk: B, tapes: [], tape: null });
    expect(mediaWanted({ files: [file({ disk: A, track: 17, sector: 0 })], media: { disks: [A, B], disk: 1, tapes: [T], tape: 0 } })).toEqual({ disks: [A, B], disk: B, tapes: [T], tape: T });
  });

  it('the disk the files were opened from first when another was mounted in its place since', () => {
    expect(mediaWanted({ files: [file({ disk: A, track: 17, sector: 0 }), file({ disk: A, track: 17, sector: 5 })], media: { disks: [X], disk: 0 } })).toEqual({ disks: [A, X], disk: A, tapes: [], tape: null });
    // (nothing mounted when it was worked on last: the files' own image still)
    expect(mediaWanted({ files: [file({ tape: T, index: 0 }), file({ tape: T, index: 0, header: true })] })).toEqual({ disks: [], disk: null, tapes: [T], tape: T });
    expect(mediaWanted({ files: [file({ disk: 7 })] })).toBeNull();
  });
});

describe('whether the images wanted are the ones mounted', () => {
  it('the same ones in the same order, with the same one in; one dropped on the window is another', () => {
    const a = { path: A }, b = { path: B }, t = { path: T }, dropped = { path: null };
    const want = mediaWanted({ files: [], media: { disks: [A, B], disk: 1 } })!;
    expect(mediaIsIn(want, [a, b], b, [], null)).toBe(true);
    expect(mediaIsIn(want, [a, b], a, [], null)).toBe(false);
    expect(mediaIsIn(want, [b, a], b, [], null)).toBe(false);
    expect(mediaIsIn(want, [a, b, dropped], b, [], null)).toBe(false);
    expect(mediaIsIn(want, [a, b], b, [t], t)).toBe(false);
    expect(mediaIsIn(want, [], null, [], null)).toBe(false);
  });
});

describe('the images mounted as a project keeps them', () => {
  it('their paths in order and which is in; one dropped on the window has no file and is left out', () => {
    const a = { path: A }, b = { path: B }, dropped = { path: null }, t = { path: T };
    expect(mediaKept([a, b], b, [], null)).toEqual({ disks: [A, B], disk: 1 });
    expect(mediaKept([dropped, a], dropped, [t], t)).toEqual({ disks: [A], disk: 0, tapes: [T], tape: 0 });
    expect(mediaKept([dropped], dropped, [], null)).toBeUndefined();
    expect(mediaKept([], null, [], null)).toBeUndefined();
  });
});
