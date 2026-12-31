/* SidTracker's menus for scenes and patterns (src/lib/tracker-scenes.ts; spec 10.10): what Scene and Pattern in the bar have,
 * and the right button in the list of scenes and at a voice, what they say of it, and what is left of a song that has had
 * its scenes or its patterns deleted. The rows and the scenes are core's (packages/core/test/tracker-edit.test.ts). */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => { const g = globalThis as unknown as Record<string, unknown>; g.window ??= globalThis; g.addEventListener ??= () => undefined; g.requestAnimationFrame ??= (f: () => void) => { f(); return 0; }; });
vi.mock('../src/lib/tracker-audio', () => ({ trkDo: vi.fn(), trkHooks: vi.fn(), trkLatency: vi.fn(), trkOther: vi.fn(), trkSong: vi.fn(), trkTell: vi.fn(), trkVolume: vi.fn(), trkDry: { count: 0 }, trkScope: () => false }));

import { newInstrument, newPattern, newScene, newSong, noteOf, PATTERNS_MAX, SCENES_MAX, type TrkCell, type TrkSong } from '@mimir/core';
import { openTrkSong, setPref, trk, undo, useTrkNow } from '../src/store/tracker';
import { useLive } from '../src/lib/tracker-perform';
import { cellMenu, renamePattern, renameScene, sceneMenu, workedIn } from '../src/lib/tracker-scenes';
import { goScene, useTrkEdit } from '../src/lib/tracker-typing';
import { trkUi } from '../src/lib/tracker-ui';
import type { MenuItem } from '../src/lib/types';

const at = { left: 0, top: 0, right: 0, bottom: 0 }, cell = (pattern: number): TrkCell => ({ pattern, transpose: 0 });
/** three scenes: A is in the first two of them, B in the first, C in the third, D in none */
function song(): TrkSong {
  const s = newSong(), of = (name: string, ...cells: (TrkCell | null)[]) => ({ ...newScene(s, 64, name), cells: [...cells, null, null, null, null].slice(0, 4) });
  const patterns = ['A', 'B', 'C', 'D'].map(x => newPattern(64, x)); patterns[0].rows[0] = { ...patterns[0].rows[0], note: noteOf('C-4')!, ins: 1 };
  return { ...s, instruments: [newInstrument('First')], patterns, scenes: [of('One', cell(0), cell(1)), of('Two', cell(0)), of('Scene 3', null, cell(2))], loop: 0 };
}
const said: string[] = [], named: unknown[] = [];
const scenes = (i = workedIn().scene) => sceneMenu(i, { rename: () => named.push('scene') }), patterns = () => { const { scene, ch } = workedIn(); return cellMenu(scene, ch, at, { rename: k => named.push(k) }); };
const label = (x: MenuItem): string => ('sep' in x ? '-' : 'header' in x ? `# ${x.header}` : x.label), labels = (m: MenuItem[]) => m.map(label);
/** one of a menu's items chosen, by how it begins; those of a menu in it by `>` */
function choose(m: MenuItem[], what: string): void {
  const [first, then] = what.split(' > '), x = m.find(y => !('sep' in y) && !('header' in y) && y.label.startsWith(first)) as { run?: () => void; children?: MenuItem[] } | undefined;
  if (!x) throw new Error(`no ${first} in ${labels(m).join(', ')}`);
  if (then) choose(x.children!, then); else x.run!();
}
/** the song's scenes as the names of their patterns, and those there are */
const text = (): string => `${trk().song.scenes.map(s => s.cells.map(c => (c ? trk().song.patterns[c.pattern].name || c.pattern + 1 : '.')).join('')).join(' ')} | ${trk().song.patterns.map((p, i) => p.name || i + 1).join('')}`;
const steps = () => trk().past.length;

beforeEach(() => { openTrkSong(song(), 'My song.mtrk'); setPref('view', 'edit'); goScene(0, 0); useLive.setState({ at: { scene: 0, ch: 0 } }); useTrkEdit.setState({ picker: null, naming: null, namingScene: null }); trkUi.toast = m => { said.push(m); }; said.length = named.length = 0; });

describe('the bar\'s menu Scene', () => {
  it('has all that is done to the scene that is worked in', () => {
    expect(labels(scenes())).toEqual(['# Scene 1: One', 'New scene after it', 'Duplicate', 'Duplicate with copies of its patterns', 'Rename…', 'Length: 64 rows', 'Move down', '-', 'The song ends after the last scene', '-', 'Take all patterns out of it', 'Delete the scene', '-', 'Delete all scenes (3)']);
    goScene(2); expect(labels(scenes())).toEqual(['# Scene 3', 'New scene after it', 'Duplicate', 'Duplicate with copies of its patterns', 'Rename…', 'Length: 64 rows', 'Move up', '-', 'The song goes round to here', '-', 'Take all patterns out of it', 'Delete the scene', '-', 'Delete all scenes (3)']);
  });
  it('leaves out what does not apply: a scene with nothing in it, and the only one', () => {
    choose(scenes(), 'Take all patterns out'); expect(text()).toBe('.... A... .C.. | ABCD'); expect(labels(scenes())).not.toContain('Duplicate with copies of its patterns'); expect(labels(scenes())).not.toContain('Take all patterns out of it');
    choose(scenes(), 'Delete all scenes'); expect(labels(scenes())).toEqual(['# Scene 1', 'New scene after it', 'Duplicate', 'Rename…', 'Length: 64 rows', '-', 'The song ends here', '-', 'Delete the scene']);
  });
  it('and the list of scenes has the same by the right button, with its keys and what plays', () => {
    const list = sceneMenu(0), keys = list.flatMap(x => ('key' in x && x.key ? [`${label(x)}: ${x.key}`] : [])), own = labels(list).slice(4);
    expect(labels(list).slice(0, 4)).toEqual(['# Scene 1: One', 'Play from here', 'Play it round and round', '-']); expect(own).toEqual(labels(scenes()).slice(1));
    expect(keys).toEqual(['Play from here: Double-click', 'New scene after it: Insert', 'Duplicate: Ctrl+D', 'Rename…: F2', 'Move down: Alt+↓', 'Delete the scene: Ctrl+Del']); expect(scenes().some(x => 'key' in x)).toBe(false);
  });
  it('goes to the scene it made, moved or duplicated', () => {
    choose(scenes(), 'New scene'); expect([text(), trk().scene]).toEqual(['AB.. .... A... .C.. | ABCD', 1]); choose(scenes(), 'Move down'); expect([text(), trk().scene]).toEqual(['AB.. A... .... .C.. | ABCD', 2]);
    choose(scenes(), 'Delete the scene'); expect([text(), trk().scene]).toEqual(['AB.. A... .C.. | ABCD', 2]); choose(scenes(), 'Duplicate'); expect([text(), trk().scene]).toEqual(['AB.. A... .C.. .C.. | ABCD', 3]);
    choose(scenes(), 'Length > 128'); expect(trk().song.scenes[3].rows).toBe(128); choose(scenes(), 'The song goes round'); expect(trk().song.loop).toBe(3); choose(scenes(), 'The song ends here'); expect(trk().song.loop).toBe(-1);
  });
  it('duplicates it with patterns of its own, so that what is written in the one is not in the other', () => {
    choose(scenes(), 'Duplicate with copies'); expect(trk().song.scenes[1].cells.slice(0, 2)).toEqual([cell(4), cell(5)]); expect(trk().scene).toBe(1); expect(trk().song.patterns[4].rows).toEqual(trk().song.patterns[0].rows); undo(); expect(text()).toBe('AB.. A... .C.. | ABCD');
    // no room for all of them: none is made, and it is said
    openTrkSong({ ...song(), patterns: Array.from({ length: PATTERNS_MAX - 1 }, () => newPattern(64, 'x')) }, 'b.mtrk'); const was = trk().song; choose(scenes(), 'Duplicate with copies'); expect(trk().song).toBe(was); expect([steps(), trk().scene]).toEqual([0, 0]); expect(said.pop()).toBe(`There is no room for copies of all its patterns: a song has ${PATTERNS_MAX} at the most.`);
  });
  it('deletes all scenes and leaves an empty one: the patterns are still there, and one Undo has it all back', () => {
    const was = trk().song; goScene(2); choose(scenes(), 'Delete all scenes'); expect(text()).toBe('.... | ABCD'); expect([trk().scene, trk().song.scenes[0].name, trk().song.scenes[0].rows]).toEqual([0, 'Scene 1', 64]);
    expect(said).toEqual(['All 3 scenes are deleted: there is an empty one to go on in. The patterns are still in the song (Undo has the scenes back)']); undo(); expect(trk().song).toBe(was);
  });
  it('does not delete the last one, nor make more than there is room for', () => {
    choose(scenes(), 'Delete all scenes'); const was = trk().song; choose(scenes(), 'Delete the scene'); expect(trk().song).toBe(was); expect(said.pop()).toBe('A song has at least one scene.');
    openTrkSong({ ...song(), scenes: Array.from({ length: SCENES_MAX }, (_, i) => newScene(song(), 64, `Scene ${i + 1}`)) }, 'c.mtrk'); choose(scenes(), 'New scene'); choose(scenes(), 'Duplicate'); expect(trk().song.scenes.length).toBe(SCENES_MAX); expect(said.pop()).toBe(`A song has ${SCENES_MAX} scenes at the most.`);
  });
});

describe('the bar\'s menu Pattern', () => {
  it('has all that is done to the pattern that is worked in, and to all of them', () => {
    expect(labels(patterns())).toEqual(['# Voice 1 in scene 1: 01 A', 'Choose a pattern…', 'New empty pattern', 'Make its own copy here (used 2 times)', 'Rename the pattern…', '-', 'Length: 64 rows', 'Transpose in this scene: none', 'Transpose it wherever it is used', '-',
      'Clear its notes', 'Take it out of this scene', 'Delete the pattern (used 2 times)', '-', 'Delete the patterns no scene has (1)', 'Delete all patterns (4)']);
    goScene(0, 1); expect(labels(patterns()).filter(x => /copy|^# |^Delete the pattern/.test(x))).toEqual(['# Voice 2 in scene 1: 02 B', 'Go on with a copy of it', 'Delete the pattern', 'Delete the patterns no scene has (1)']);
  });
  it('of a voice without one there is a pattern to get, and what is done to all; the samples are not transposed', () => {
    goScene(1, 2); expect(labels(patterns())).toEqual(['# Voice 3 in scene 2: no pattern', 'Choose a pattern…', 'New empty pattern', '-', 'Delete the patterns no scene has (1)', 'Delete all patterns (4)']);
    choose(patterns(), 'New empty'); expect(trk().song.scenes[1].cells[2]).toEqual(cell(4)); goScene(1, 3); choose(patterns(), 'New empty'); expect(labels(patterns())[0]).toBe('# Samples in scene 2: 06 Pattern 6'); expect(labels(patterns()).filter(x => x.startsWith('Transpose'))).toEqual([]);
    choose(patterns(), 'Choose a pattern'); expect(useTrkEdit.getState().picker).toEqual({ scene: 1, ch: 3, at });
  });
  it('and the right button at a voice has what is done to its own, not to all', () => {
    const m = labels(cellMenu(0, 0, at)); expect(m[0]).toBe('# 01 A'); expect(m).toEqual(['# 01 A', ...labels(patterns()).slice(1, -3)]); expect(m).toContain('Delete the pattern (used 2 times)');
  });
  it('deletes the pattern, out of every scene that has it; the others keep their notes with a number less', () => {
    const was = trk().song, b = was.patterns[1]; choose(patterns(), 'Delete the pattern'); expect(text()).toBe('.B.. .... .C.. | BCD'); expect(trk().song.patterns[0]).toBe(b); expect(said).toEqual(['Pattern 01 A is deleted, in both places that had it. The patterns after it are renumbered (Undo has it back)']);
    undo(); expect(trk().song).toBe(was); goScene(2, 1); choose(patterns(), 'Delete the pattern'); expect(text()).toBe('AB.. A... .... | ABD'); expect(said[1]).toBe('Pattern 03 C is deleted. The patterns after it are renumbered (Undo has it back)');
    // the last of the song's patterns leaves none to renumber; in three places it says all three
    openTrkSong({ ...was, patterns: was.patterns.slice(0, 1), scenes: was.scenes.map(s => ({ ...s, cells: [cell(0), null, null, null] })) }, 'd.mtrk'); choose(patterns(), 'Delete the pattern'); expect(text()).toBe('1... .... .... | 1'); expect(said[2]).toBe('Pattern 01 A is deleted, in all 3 places that had it (Undo has it back)');
  });
  it('has the cursor at the start of what is deleted, where it is seen, and not while the view goes along with the song', () => {
    const put = (row: number) => { goScene(0, 1); trk().set({ cursor: { ch: 1, row, col: 3 } }); };
    put(20); choose(patterns(), 'Delete the pattern'); expect(trk().cursor).toEqual({ ch: 1, row: 0, col: 3 });
    // by the right button at another voice; in another scene; one that is not in the scene
    undo(); put(20); choose(cellMenu(0, 0, at), 'Delete the pattern'); expect(trk().cursor).toMatchObject({ ch: 0, row: 0 });
    undo(); put(20); choose(cellMenu(2, 1, at), 'Delete the pattern'); expect(trk()).toMatchObject({ scene: 0, cursor: { ch: 1, row: 20 } });
    undo(); put(20); choose(patterns(), 'Delete the patterns no scene has'); expect(trk().cursor.row).toBe(20);
    undo(); put(20); choose(patterns(), 'Delete all patterns'); expect(trk().cursor).toMatchObject({ ch: 1, row: 0 });
    undo(); setPref('view', 'roll'); put(20); choose(patterns(), 'Delete the pattern'); expect(trk().cursor.row).toBe(0);
    undo(); setPref('view', 'edit'); put(20); useTrkNow.setState({ mode: 'song' }); choose(patterns(), 'Delete the pattern'); expect(trk().cursor.row).toBe(20); useTrkNow.setState({ mode: 'stop' });
  });
  it('deletes those no scene has, and there are none then', () => {
    choose(patterns(), 'Delete the patterns no scene has'); expect(text()).toBe('AB.. A... .C.. | ABC'); expect(said).toEqual(['Pattern 04 D, which no scene had, is deleted (Undo has it back)']); expect(labels(patterns()).some(x => x.includes('no scene has'))).toBe(false);
    choose(scenes(1), 'Take all'); choose(scenes(), 'Take all'); choose(patterns(), 'Delete the patterns no scene has'); expect(text()).toBe('.... .... .C.. | C'); expect(said[1]).toBe('2 patterns that no scene had are deleted (Undo has them back)');
    // (none of them in a scene: that is all patterns)
    choose(scenes(2), 'Take all'); expect(labels(patterns())).toEqual(['# Voice 1 in scene 1: no pattern', 'Choose a pattern…', 'New empty pattern', '-', 'Delete all patterns (1)']);
  });
  it('deletes all patterns: the scenes stay, with an empty one to write in where one is, and then there is nothing to delete', () => {
    const was = trk().song; goScene(1, 2); choose(patterns(), 'Delete all patterns'); expect(text()).toBe('.... ..1. .... | 1'); expect(trk().song.patterns[0].rows.every(r => !r.note && !r.ins && !r.cmd)).toBe(true); expect(trk().song.scenes.map(s => s.name)).toEqual(['One', 'Two', 'Scene 3']);
    expect(said).toEqual(['All 4 patterns are deleted. The scenes are still there, with nothing in them (Undo has the patterns back)']); const n = steps(), empty = trk().song;
    for (const what of ['Delete all patterns', 'Delete the pattern']) { choose(patterns(), what); expect(trk().song).toBe(empty); expect(steps()).toBe(n); expect(said.pop()).toBe('There is nothing to delete: a song has at least one pattern, and this one is empty.'); }
    undo(); expect(trk().song).toBe(was);
  });
  it('clears it, takes it out of the scene, copies it, and makes it longer and higher', () => {
    choose(patterns(), 'Transpose it wherever > An octave up'); expect(trk().song.patterns[0].rows[0].note).toBe(noteOf('C-5')); choose(patterns(), 'Transpose in this scene > A fifth up'); expect(trk().song.scenes[0].cells[0]).toEqual({ pattern: 0, transpose: 7 });
    expect(labels(patterns())).toContain('Transpose in this scene: +7'); choose(patterns(), 'Transpose in this scene > As it is written'); choose(patterns(), 'Length > 128'); expect(trk().song.patterns[0].rows.length).toBe(128); choose(patterns(), 'Make its own copy'); expect(trk().song.scenes.map(s => s.cells[0]?.pattern)).toEqual([4, 0, undefined]);
    choose(patterns(), 'Clear its notes'); expect(trk().song.patterns[4].rows[0].note).toBe(0); expect(trk().song.patterns[0].rows[0].note).toBe(noteOf('C-5')); choose(patterns(), 'Take it out'); expect(trk().song.scenes[0].cells[0]).toBeNull(); expect(trk().song.patterns.length).toBe(5);
  });
});

describe('a name', () => {
  it('is typed under the bar\'s menu, and in its place by the right button', () => {
    choose(scenes(), 'Rename'); choose(patterns(), 'Rename'); expect(named).toEqual(['scene', 0]); expect(useTrkEdit.getState()).toMatchObject({ naming: null, namingScene: null });
    choose(sceneMenu(1), 'Rename'); choose(cellMenu(0, 1, at), 'Rename'); expect(named.length).toBe(2); expect(useTrkEdit.getState()).toMatchObject({ naming: 1, namingScene: 1 });
  });
  it('of a scene is not nothing, of a pattern it may be; the same one is no step to undo', () => {
    renameScene(0, '  '); renameScene(0, 'One '); renamePattern(0, 'A'); expect(steps()).toBe(0); renameScene(0, ' Verse '); renamePattern(0, ''); expect([trk().song.scenes[0].name, trk().song.patterns[0].name, steps()]).toEqual(['Verse', '', 2]); renameScene(1, 'x'.repeat(60)); expect(trk().song.scenes[1].name.length).toBe(40);
  });
});

describe('in Live', () => {
  beforeEach(() => { setPref('view', 'live'); goScene(0, 0); useLive.setState({ at: { scene: 2, ch: 1 } }); });
  it('it is the clip the keys are at, and on a scene\'s own button the voice of the cursor', () => {
    expect(workedIn()).toEqual({ scene: 2, ch: 1 }); expect([labels(scenes())[0], labels(patterns())[0]]).toEqual(['# Scene 3', '# Voice 2 in scene 3: 03 C']); useLive.setState({ at: { scene: 1, ch: -1 } }); expect(workedIn()).toEqual({ scene: 1, ch: 0 });
    setPref('view', 'edit'); expect(workedIn()).toEqual({ scene: 0, ch: 0 });
  });
  it('the frame of the keys goes to the scene that is made, and is in the song when scenes are deleted', () => {
    choose(scenes(), 'New scene'); expect(useLive.getState().at).toEqual({ scene: 3, ch: 1 }); choose(patterns(), 'New empty'); expect(trk().song.scenes[3].cells[1]).toEqual(cell(4)); choose(scenes(), 'Move up'); expect(useLive.getState().at.scene).toBe(2);
    useLive.setState({ at: { scene: 3, ch: 1 } }); choose(scenes(), 'Delete the scene'); expect(useLive.getState().at.scene).toBe(2); choose(scenes(), 'Delete all scenes'); expect(useLive.getState().at).toEqual({ scene: 0, ch: 1 }); expect(text()).toBe('.... | ABCD5');
  });
});
