/* SidTracker's song info (spec 10.10): the names a .sid has in it, the SIDs the song is for, how it goes on at its end,
 * and what is in it. All of it is the song's, changed as it is typed, and undone like any other edit. */
import React, { useEffect, useMemo } from 'react';
import { trkCleanUp, trkCountUses } from '@mimir/core';
import { edit, editDone, editHeld, useTracker } from '../../store/tracker';
import { lengthText, useSongLength } from '../../lib/tracker-length';
import { closeTrkDialog } from '../../lib/tracker-files';
import { trkUi } from '../../lib/tracker-ui';
import { cx } from '../../lib/util';
import { TrkDialog } from './TrkDialog';
import { SidChoices } from './TrkBar';

type Texts = 'title' | 'author' | 'released';
const UNDONE: Record<Texts, string> = { title: 'The song\'s name', author: 'Who made the song', released: 'When it was released' };
/** One of the song's three texts: a .sid has 32 characters for each. What is typed until the field is left is undone as
 *  one. */
export function SongText({ of, label, hint }: { of: Texts; label: string; hint: string }) {
  const value = useTracker(s => s.song[of]);
  // (a field that goes with its dialog is not heard to be left)
  useEffect(() => editDone, []);
  return (
    <label className="field trk-text"><span>{label}<small>{value.length > 24 ? `${32 - value.length} left` : ''}</small></span>
      <input value={value} maxLength={32} placeholder={hint} spellCheck={false} onChange={e => { const v = e.target.value; edit(UNDONE[of], s => ({ ...s, [of]: v }), of); }} onFocus={editHeld} onBlur={editDone} />
    </label>
  );
}

export function TrkSongInfo() {
  const song = useTracker(s => s.song), path = useTracker(s => s.path), name = useTracker(s => s.name);
  const seconds = useSongLength();
  const uses = useMemo(() => trkCountUses(song), [song]);
  const idle = uses.patterns.filter(n => !n).length, idleIns = uses.instruments.filter(n => !n).length;
  const clean = () => {
    const r = trkCleanUp(song);
    if (!r.patterns && !r.duplicates && !r.instruments) { trkUi.toast('There is nothing to clean up: all of it is used', 'info'); return; }
    edit('Clean up', () => r.song);
    const said = [r.patterns && `${r.patterns} unused ${r.patterns === 1 ? 'pattern' : 'patterns'}`, r.duplicates && `${r.duplicates} ${r.duplicates === 1 ? 'pattern' : 'patterns'} that ${r.duplicates === 1 ? 'was' : 'were'} there twice`, r.instruments && `${r.instruments} unused ${r.instruments === 1 ? 'instrument' : 'instruments'}`].filter(Boolean);
    trkUi.toast(`Taken away: ${said.join(', ')}. The song sounds as before (Undo has them back)`, 'ok');
  };
  const count = (n: number, one: string, many: string, unused = 0) => <div><dt>{n === 1 ? one : many}</dt><dd>{n}{unused > 0 && n > 0 ? <small>{unused === n && n === 1 ? 'unused' : `${unused} unused`}</small> : null}</dd></div>;
  return (
    <TrkDialog title="Song info" onClose={closeTrkDialog} className="trk-info">
      <div className="modal-body">
        <SongText of="title" label="Name" hint="Untitled song" />
        <SongText of="author" label="By" hint="Who made it" />
        <SongText of="released" label="Released" hint={`${new Date().getFullYear()} and the group or label`} />
        <h3>The SIDs it is for</h3>
        <SidChoices />
        <h3>After the last scene</h3>
        <select className="trk-select" aria-label="After the last scene" title="What the song does when its last scene is over" value={song.loop} onChange={e => edit('How the song goes on', s => ({ ...s, loop: Number(e.target.value) }))}>
          <option value={-1}>The song ends</option>
          {song.scenes.map((s, i) => <option key={i} value={i}>{i === 0 ? `It starts again from the first scene (${s.name || 'Scene 1'})` : `It goes on from scene ${i + 1}${s.name ? ` (${s.name})` : ''}`}</option>)}
        </select>
        <h3>What is in it</h3>
        <dl className="trk-facts">
          <div><dt>Length</dt><dd>{lengthText(seconds)}</dd></div>
          {count(song.scenes.length, 'Scene', 'Scenes')}
          {count(song.patterns.length, 'Pattern', 'Patterns', idle)}
          {count(song.instruments.length, 'Instrument', 'Instruments', idleIns)}
          {count(song.samples.length, 'Sample', 'Samples', uses.samples.filter(n => !n).length)}
        </dl>
        <p className={cx('trk-pop-note', path && 'trk-where')} title={path ?? undefined}>{path ? `Its file: ${path}` : name ? `Its file: ${name}` : 'It is in no file yet. Mimir keeps it all the same, also when it is closed and started again.'}</p>
      </div>
      <div className="modal-foot"><button className="btn" title="Takes away patterns in no scene, patterns that are there twice, and instruments no note uses" onClick={clean}>Clean up</button><span className="grow" /><button className="btn primary" onClick={closeTrkDialog}>Done</button></div>
    </TrkDialog>
  );
}
