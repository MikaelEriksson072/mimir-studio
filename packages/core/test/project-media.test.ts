/* The images mounted with a project and the image a file was opened from, as the project keeps them (spec 13.5t). */
import { describe, expect, it } from 'vitest';
import { createProject, deserializeProject, sameMedia, serializeProject, tidyMedia, tidyOrigin, withId, MEDIA_MAX } from '../src';

const A = 'C:\\d\\game_a.d64', B = 'C:\\d\\game_b.d64', T = 'C:\\d\\game.tap';
const file = { name: 'a.prg', load: 0x0801, bytes: Uint8Array.from([0x60]) };

describe('a file\'s origin', () => {
  it('is a disk\'s file by track and sector, or a tape\'s by its place; anything else is none', () => {
    expect(tidyOrigin({ disk: A, track: 17, sector: 3, more: 1 })).toEqual({ disk: A, track: 17, sector: 3 });
    expect(tidyOrigin({ tape: T, index: 2, header: true })).toEqual({ tape: T, index: 2, header: true });
    expect(tidyOrigin({ tape: T, index: 0, header: false })).toEqual({ tape: T, index: 0 });
    for (const v of [null, 7, {}, { disk: A }, { disk: A, track: 0, sector: 0 }, { disk: A, track: 43, sector: 0 }, { disk: A, track: 1, sector: 21 }, { disk: '', track: 1, sector: 0 }, { tape: T, index: -1 }, { tape: T, index: 1.5 }]) expect(tidyOrigin(v)).toBeUndefined();
  });

  it('goes with the file into a project and through its project file', () => {
    const from = { disk: A, track: 17, sector: 0 };
    expect(withId({ ...file, from }).from).toEqual(from);
    const p = createProject({ files: [{ ...file, from }, file] });
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p))));
    expect(back.files.map(f => f.from)).toEqual([from, undefined]);
    expect('from' in back.files[1]).toBe(false);
  });
});

describe('the images mounted with a project', () => {
  it('are their paths, once each, with the one that is in among them', () => {
    expect(tidyMedia({ disks: [A, B, A], disk: 1, tapes: [T], tape: 0 })).toEqual({ disks: [A, B], disk: 1, tapes: [T], tape: 0 });
    expect(tidyMedia({ disks: [A, B], disk: 2 })).toEqual({ disks: [A, B], disk: 0 });
    expect(tidyMedia({ tapes: [T] })).toEqual({ tapes: [T], tape: 0 });
    expect(tidyMedia({ disks: [A, 7, '', null] })).toEqual({ disks: [A], disk: 0 });
    expect(tidyMedia({ disks: Array.from({ length: 100 }, (_, i) => `d${i}.d64`) })?.disks).toHaveLength(MEDIA_MAX);
    for (const v of [null, undefined, 'x', {}, { disks: [] }, { disks: 'no', tapes: [] }]) expect(tidyMedia(v)).toBeUndefined();
  });

  it('are kept in the project file, and left out when there are none', () => {
    const p = { ...createProject({ files: [file] }), media: { disks: [A, B], disk: 1 } };
    const json = JSON.parse(JSON.stringify(serializeProject(p)));
    expect(json.media).toEqual({ disks: [A, B], disk: 1 });
    expect(deserializeProject(json).media).toEqual({ disks: [A, B], disk: 1 });
    expect('media' in serializeProject({ ...p, media: null })).toBe(false);
    expect('media' in deserializeProject(JSON.parse(JSON.stringify(serializeProject({ ...p, media: {} }))))).toBe(false);
  });

  it('are the same when they are the same images in the same places', () => {
    expect(sameMedia(undefined, null)).toBe(true);
    expect(sameMedia({}, undefined)).toBe(true);
    expect(sameMedia({ disks: [A], disk: 0 }, { disks: [A] })).toBe(true);
    expect(sameMedia({ disks: [A, B], disk: 0 }, { disks: [A, B], disk: 1 })).toBe(false);
    expect(sameMedia({ disks: [A] }, { disks: [B] })).toBe(false);
  });
});
