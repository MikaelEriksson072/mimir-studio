/* What is done with a song's scenes and with the patterns in them (SidTracker, spec 10.10), and the menus it is in: those of
 * a scene and of a channel in it, by the right button, and Scene and Pattern in the bar, which are for the scene and the
 * pattern that are worked in, in any of the three views. The user: "Brevid file, skapa 2 menyer till. Scene och Pattern
 * ... Så lägg in ett snabbt sätt att ändra i scener och patterns." Nothing is asked first, as Undo has all of it back; what
 * is taken away and cannot be seen to go is said. */
import {
  PATTERN_ROWS_MAX, PATTERNS_MAX, SCENE_ROWS_MAX, SCENES_MAX, trkAddScene, trkAssignPattern, trkChannels, trkClearRange, trkCountUses, trkDeletePatterns, trkDeleteScene, trkDeleteScenes, trkDoublePattern,
  trkDuplicateScene, trkEmptyScene, trkMoveScene, trkNewPatternIn, trkResizePattern, trkTransposeCell, trkUniquePattern, trkUnusedPatterns, type TrkScene, type TrkSong,
} from '@mimir/core';
import { edit, playSong, trk } from '../store/tracker';
import { movesItems } from './tracker-moves';
import { arrangeOff, foldArrange, useLive } from './tracker-perform';
import { rollLonger, rollToLine } from './tracker-roll';
import { cloneInCell, following, goScene, goTo, letFree, patternName, patternNo, pickedVoice, sayRows, transposePattern, useTrkEdit, type PopAt } from './tracker-typing';
import { trkChannelName, trkUi } from './tracker-ui';
import type { MenuItem } from './types';

/** the lengths there are to pick from, in rows */
const LENGTHS = [16, 32, 48, 64, 96, 128];
export const signed = (n: number): string => (n > 0 ? `+${n}` : `−${-n}`);
/** `Scene 2: Verse`; one that is called what its place is has no name of its own */
const sayScene = (i: number, name: string): string => (name && name !== `Scene ${i + 1}` ? `Scene ${i + 1}: ${name}` : `Scene ${i + 1}`);
/** `Pattern 03 bass` */
const sayPattern = (song: TrkSong, k: number): string => `Pattern ${patternNo(k)}${song.patterns[k]?.name ? ` ${song.patterns[k].name}` : ''}`;

// ---- where one is ---------------------------------------------------------------------------------------------------
/** The scene and the channel that are worked in: where the cursor is, and in Live where the frame of the keys is (on the
 *  scene's own button: the cursor's channel). */
export const workedIn = (): { scene: number; ch: number } => ({ scene: trk().view === 'live' ? useLive.getState().at.scene : trk().scene, ch: pickedVoice() });
/** A scene gone to that was made, moved or changed: the cursor, and in Live the frame. */
function go(scene: number, ch?: number): void {
  goScene(scene, ch);
  if (trk().view === 'live') useLive.setState(({ at }) => ({ at: { scene: trk().scene, ch: ch ?? at.ch } }));
}

// ---- what is done to patterns ---------------------------------------------------------------------------------------
const full = (what = 'another pattern'): void => trkUi.toast(`There is no room for ${what}: a song has ${PATTERNS_MAX} at the most.`, 'err');
/** an edit that needs room for one pattern more */
export const editMore = (what: string, f: (s: TrkSong) => TrkSong): void => { if (trk().song.patterns.length >= PATTERNS_MAX) full(); else edit(what, f); };
export function renamePattern(k: number, text: string): void {
  edit('Rename a pattern', s => { const x = s.patterns[k], name = text.trim().slice(0, 40); return !x || x.name === name ? s : { ...s, patterns: s.patterns.map((y, i) => (i === k ? { ...x, name } : y)) }; });
}
/** Patterns deleted: out of the song, and out of every scene that has them. Of the last one there is an empty one left, in
 *  the channel that is worked in. `said`: what is told of it. */
function deletePatterns(what: string, which: readonly number[], { scene, ch }: { scene: number; ch: number }, said: string): void {
  const { song } = trk(), cell = song.scenes[scene].cells[ch], all = which.length === song.patterns.length;
  if (edit(what, s => trkDeletePatterns(s, which, { scene, ch }))) { if (all || (cell && which.includes(cell.pattern))) toStart({ scene, ch }); trkUi.toast(said, 'ok'); }
  else trkUi.toast('There is nothing to delete: a song has at least one pattern, and this one is empty.', 'info');
}
/** Where a pattern was that is deleted, the cursor (in the piano roll the line) is at its start: what comes in its place is
 *  written from there. Not while the view goes along with the song, for that has the cursor; nor for a scene that is not shown. */
function toStart({ scene, ch }: { scene: number; ch: number }): void {
  const st = trk();
  if (scene !== st.scene || following()) return;
  goTo({ ...st.cursor, ch, row: 0 });
  if (st.view === 'roll') rollToLine();
}
/** (what plays goes on: a voice whose pattern is gone falls silent) */
const deletePattern = (k: number, at: { scene: number; ch: number }): void => {
  const { song } = trk(), used = trkCountUses(song).patterns[k], rest = song.patterns.length - 1;
  deletePatterns('Delete a pattern', [k], at, `${sayPattern(song, k)} is deleted${used > 1 ? `, in ${used === 2 ? 'both' : `all ${used}`} places that had it` : ''}${k < rest ? '. The patterns after it are renumbered' : ''} (Undo has it back)`);
};
function allPatterns(at: { scene: number; ch: number }): MenuItem[] {
  const { song } = trk(), n = song.patterns.length, idle = trkUnusedPatterns(song);
  return [
    ...(idle.length && idle.length < n ? [{ label: `Delete the patterns no scene has (${idle.length})`, icon: 'trash', run: () => deletePatterns('Delete the patterns no scene has', idle, at, `${idle.length === 1 ? `${sayPattern(song, idle[0])}, which no scene had, is` : `${idle.length} patterns that no scene had are`} deleted (Undo has ${idle.length === 1 ? 'it' : 'them'} back)`) } as MenuItem] : []),
    { label: `Delete all patterns (${n})`, icon: 'trash', run: () => deletePatterns('Delete all patterns', song.patterns.map((_, k) => k), at, `${n === 1 ? 'The song\'s pattern is' : `All ${n} patterns are`} deleted. The scenes are still there, with nothing in them (Undo has the patterns back)`) },
  ];
}

/** What can be done with a scene's channel and its pattern: the menu of a cell, of a channel's head in the pattern editor and
 *  of the voice in the piano roll. `at`: where the patterns to choose from open. `bar`: it is Pattern in the bar, which says
 *  whose the pattern is, has a field of its own for the name, and what is done to all patterns. */
export function cellMenu(scene: number, ch: number, at: PopAt, bar?: { rename: (pattern: number) => void }): MenuItem[] {
  const { song } = trk(), sc = song.scenes[scene], cell = sc.cells[ch], n = trkChannels(song), samples = ch === n - 1, here = { scene, ch };
  const who = bar ? `${trkChannelName(ch, n)} in scene ${scene + 1}` : trkChannelName(ch, n), all = bar ? [{ sep: true } as MenuItem, ...allPatterns(here)] : [];
  const pick: MenuItem = { label: 'Choose a pattern…', icon: 'grid', run: () => useTrkEdit.setState({ picker: { scene, ch, at } }) };
  const fresh: MenuItem = { label: 'New empty pattern', icon: 'plus', run: () => { editMore('New pattern', s => trkNewPatternIn(s, scene, ch)); go(scene, ch); } };
  if (!cell) return [{ header: `${who}: no pattern` }, pick, fresh, ...all];
  const k = cell.pattern, p = song.patterns[k], used = trkCountUses(song).patterns[k], len = p.rows.length;
  const by = (d: number, label: string): MenuItem => ({ label, run: () => edit('Transpose a pattern in a scene', s => trkTransposeCell(s, scene, ch, d)) });
  const notes = (d: number, label: string): MenuItem => ({ label, run: () => edit('Transpose a pattern', s => transposePattern(s, k, d)) });
  // (in the piano roll it is said when the scene does not play all of it)
  const size = (what: string, f: (s: TrkSong) => TrkSong) => { edit(what, f); if (scene === trk().scene && ch === trk().cursor.ch) rollLonger(); };
  const long = (r: number, label = sayRows(r)): MenuItem => ({ label, checked: len === r, run: () => size('Length of a pattern', s => trkResizePattern(s, k, r)) });
  return [
    { header: `${bar ? `${who}: ` : ''}${patternNo(k)} ${patternName(p, k)}` },
    pick, fresh,
    // (used in one place only it is its own already: then a copy is for trying something else)
    used > 1 ? { label: `Make its own copy here (used ${used} times)`, icon: 'split', run: () => editMore('Make a pattern its own', s => trkUniquePattern(s, scene, ch)) }
      : { label: 'Go on with a copy of it', icon: 'copy', run: () => editMore('Copy a pattern', s => cloneInCell(s, scene, ch)) },
    // (the view stays here, though it went along with the song: else it would be the next scene's pattern that gets the name)
    { label: 'Rename the pattern…', icon: 'pencil', run: () => { if (bar) { bar.rename(k); return; } goScene(scene, ch); letFree(); useTrkEdit.setState({ naming: ch }); } },
    { sep: true },
    { label: `Length: ${sayRows(len)}`, icon: 'rows', children: [
      ...LENGTHS.map(r => long(r)), ...(sc.rows <= PATTERN_ROWS_MAX && !LENGTHS.includes(sc.rows) ? [long(sc.rows, `${sayRows(sc.rows)}, as the scene`)] : []),
      ...(LENGTHS.includes(len) ? [] : [long(len)]), { sep: true },
      ...(len * 2 <= PATTERN_ROWS_MAX ? [{ label: `Double: the same twice, ${len * 2} rows`, run: () => size('Double a pattern', s => trkDoublePattern(s, k)) } as MenuItem] : []),
    ] },
    ...(samples ? [] : [
      { label: `Transpose in this scene: ${cell.transpose ? signed(cell.transpose) : 'none'}`, icon: 'up', children: [by(12, 'An octave up'), by(7, 'A fifth up (+7)'), by(5, 'A fourth up (+5)'), by(1, 'A semitone up'), by(-1, 'A semitone down'), by(-5, 'A fourth down (−5)'), by(-7, 'A fifth down (−7)'), by(-12, 'An octave down'), ...(cell.transpose ? [{ sep: true } as MenuItem, by(-cell.transpose, 'As it is written')] : [])] } as MenuItem,
      { label: 'Transpose it wherever it is used', icon: 'music', children: [notes(12, 'An octave up'), notes(1, 'A semitone up'), notes(-1, 'A semitone down'), notes(-12, 'An octave down')] } as MenuItem,
    ]),
    { sep: true },
    ...movesItems(scene, ch),
    { label: 'Clear its notes', icon: 'x', run: () => edit('Clear a pattern', s => trkClearRange(s, k, 0, len - 1)) },
    { label: 'Take it out of this scene', icon: 'minus', run: () => edit('Take out a pattern', s => trkAssignPattern(s, scene, ch, null)) },
    { label: `Delete the pattern${used > 1 ? ` (used ${used} times)` : ''}`, icon: 'trash', run: () => deletePattern(k, here) },
    ...all,
  ];
}

// ---- what is done to scenes -----------------------------------------------------------------------------------------
const roomForScene = (): boolean => { const ok = trk().song.scenes.length < SCENES_MAX; if (!ok) trkUi.toast(`A song has ${SCENES_MAX} scenes at the most.`, 'err'); return ok; };
export const addScene = (after: number): void => { if (roomForScene()) { edit('Add a scene', s => trkAddScene(s, after + 1, s.scenes[after].rows)); go(after + 1); } };
/** `own`: with copies of its patterns, so that what is written in the one is not heard in the other */
export const duplicateScene = (i: number, own = false): void => { if (roomForScene()) { if (edit('Duplicate a scene', s => trkDuplicateScene(s, i, own))) go(i + 1); else full('copies of all its patterns'); } };
/** (its patterns stay in the song: Undo is all that is needed to have it back) */
export const deleteScene = (i: number): void => { if (trk().song.scenes.length < 2) trkUi.toast('A song has at least one scene.', 'info'); else { edit('Delete a scene', s => trkDeleteScene(s, i)); go(Math.min(i, trk().song.scenes.length - 1)); } };
function deleteScenes(): void {
  const n = trk().song.scenes.length;
  if (!edit('Delete all scenes', trkDeleteScenes)) return;
  go(0);
  trkUi.toast(`All ${n} scenes are deleted: there is an empty one to go on in. The patterns are still in the song (Undo has the scenes back)`, 'ok');
}
export const moveScene = (from: number, to: number): void => {
  const n = trk().song.scenes.length;
  if (to < 0 || to >= n || to === from) return;
  edit('Move a scene', s => trkMoveScene(s, from, to)); go(to);
};
export const playFrom = (i: number): void => { go(i); playSong('scene'); };
export const setLoop = (i: number): void => { edit(i < 0 ? 'The song ends' : 'Where the song goes round to', s => (s.loop === i ? s : { ...s, loop: i })); };
const setScene = (what: string, i: number, f: (x: TrkScene) => TrkScene): void => { edit(what, s => { const x = s.scenes[i], y = x && f(x); return !x || x === y ? s : { ...s, scenes: s.scenes.map((z, k) => (k === i ? y : z)) }; }); };
export const setRows = (i: number, rows: number): void => { const n = Math.max(1, Math.min(SCENE_ROWS_MAX, Math.round(rows))); if (Number.isFinite(n)) setScene('Length of a scene', i, x => (x.rows === n ? x : { ...x, rows: n })); };
/** (a scene without a name is not given one by a field that is left empty: it keeps what it is called) */
export const renameScene = (i: number, text: string): void => { const name = text.trim().slice(0, 40); if (name) setScene('Rename a scene', i, x => (x.name === name ? x : { ...x, name })); };

/** What can be done with a scene: its right-click menu in the list of scenes, with the keys it has there; and Scene in the
 *  bar (`bar`), which has a field of its own for the name, and has what plays beside it. */
export function sceneMenu(i: number, bar?: { rename: () => void }): MenuItem[] {
  const { song } = trk(), sc = song.scenes[i], last = song.scenes.length - 1, some = sc.cells.some(c => c), key = (k: string) => (bar ? {} : { key: k });
  return [
    { header: sayScene(i, sc.name) },
    ...(bar ? [] : [
      { label: 'Play from here', key: 'Double-click', icon: 'play', run: () => playFrom(i) },
      { label: 'Play it round and round', icon: 'loop', run: () => { go(i); playSong('loop'); } },
      { sep: true },
    ] as MenuItem[]),
    { label: 'New scene after it', ...key('Insert'), icon: 'plus', run: () => addScene(i) },
    { label: 'Duplicate', ...key('Ctrl+D'), icon: 'copy', run: () => duplicateScene(i) },
    ...(some ? [{ label: 'Duplicate with copies of its patterns', icon: 'split', run: () => duplicateScene(i, true) } as MenuItem] : []),
    { label: 'Rename…', ...key('F2'), icon: 'pencil', run: () => { if (bar) { bar.rename(); return; } if (arrangeOff(trk())) foldArrange(false); useTrkEdit.setState({ namingScene: i }); } },
    { label: `Length: ${sayRows(sc.rows)}`, icon: 'rows', children: [...LENGTHS, 192, 256].map(r => ({ label: `${r} rows`, checked: sc.rows === r, run: () => setRows(i, r) })) },
    ...(i > 0 ? [{ label: 'Move up', ...key('Alt+↑'), icon: 'up', run: () => moveScene(i, i - 1) } as MenuItem] : []),
    ...(i < last ? [{ label: 'Move down', ...key('Alt+↓'), icon: 'down', run: () => moveScene(i, i + 1) } as MenuItem] : []),
    { sep: true },
    song.loop === i ? { label: i === last ? 'The song ends here' : 'The song ends after the last scene', icon: 'loop', run: () => setLoop(-1) } : { label: 'The song goes round to here', icon: 'loop', run: () => setLoop(i) },
    { sep: true },
    ...(some ? [{ label: 'Take all patterns out of it', icon: 'minus', run: () => { edit('Take out a scene\'s patterns', s => trkEmptyScene(s, i)); } } as MenuItem] : []),
    { label: 'Delete the scene', ...key('Ctrl+Del'), icon: 'trash', run: () => deleteScene(i) },
    ...(last ? [{ sep: true }, { label: `Delete all scenes (${last + 1})`, icon: 'trash', run: deleteScenes }] as MenuItem[] : []),
  ];
}
