/* The Assembler's Move… of a block of music (spec 10.7, Flytta musiken): asked from the line over the block (⇄ Move…) or
 * from the Inspector's Type. The memory as the program has it now is a map (AsmMusicPlace), where the music's new place
 * is chosen; the tune is played there and compared, and the program is assembled with it (core asmMusicMove) before
 * anything is written. Move changes the sources, one step to undo in each. */
import { useEffect, useMemo, useState } from 'react';
import { h4, type Addr, type AsmMemoryPart, type AsmMusicMove, type AsmMusicSource, type SidMoveMap, type SidSpan } from '@mimir/core';
import { canMove, spanText, useMusicPlace } from '../lib/music-move';
import { fmtBytes } from '../lib/util';
import { CountStepper } from './AsmGfxScript';
import { AsmMusicPlace } from './AsmMusicPlace';
import { Modal } from './Modal';
import { PlayTune } from './tracker/TrkImport';

export interface AsmMovePlan { source: AsmMusicSource; map: SidMoveMap; moved: Uint8Array; to: Addr; calls: boolean }

export function AsmMoveMusic({ name, file, parts, source: sourceOf, plan, onMove, onGo, onClose }: {
  name: string; file: string;
  /** what the program has in memory now, but the music */
  parts: readonly AsmMemoryPart[];
  /** the block's tune, with as many songs as are said */
  source: (songs: number) => AsmMusicSource | { problem: string };
  /** the sources with it moved, assembled (nothing is written) */
  plan: (p: AsmMovePlan) => AsmMusicMove;
  onMove: (m: AsmMusicMove, to: Addr) => void;
  onGo: (file: string, line: number) => void;
  onClose: () => void;
}) {
  const [songs, setSongs] = useState(1), [calls, setCalls] = useState(true);
  const src = useMemo(() => sourceOf(songs), [songs]); // eslint-disable-line react-hooks/exhaustive-deps
  const source = 'problem' in src ? null : src, now: SidSpan | null = source?.span ?? null;
  const place = useMusicPlace(source?.sid ?? null, parts);
  // the program with it, as soon as it has been played there
  const moved = place?.moved ?? null, [made, setMade] = useState<{ moved: Uint8Array; calls: boolean; m: AsmMusicMove } | null>(null);
  useEffect(() => {
    if (!moved || !source || !place?.map || place.to == null) return;
    const p: AsmMovePlan = { source, map: place.map, moved: moved.sid, to: place.to, calls };
    // (the answer is drawn first: a large program takes a moment to assemble)
    const t = setTimeout(() => setMade({ moved: p.moved, calls, m: plan(p) }), 30);
    return () => clearTimeout(t);
  }, [moved, calls]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = moved && made?.moved === moved.sid && made.calls === calls ? made.m : null, ready = !!m && !m.problem && canMove(moved);
  const go = () => { if (ready && m && place?.to != null) onMove(m, place.to); };
  return (
    <Modal title={`Move the ${name}`} onClose={onClose} className="asm-block asm-move-music" wide>
      <div className="modal-body ab-fields">
        <p className="amp-intro">{now ? <>The player and its data are at <b className="mono">{spanText(now)}</b> ({fmtBytes(now.end - now.start)}) in {file}. The map is the memory as the program has it now.</> : <>The block in {file} cannot be moved.</>}</p>
        {source && !source.songsKnown && <div className="amp-songs"><CountStepper label="Songs" one="song" n={songs} max={32} onAsk={setSongs}
          after={<span className="muted small">The bytes do not say how many songs it has. Each is played, for the addresses in it to be found.</span>} /></div>}
        {'problem' in src ? <p className="small warn-text" role="alert">{src.problem}.</p> : place && <AsmMusicPlace place={place} parts={parts} now={now} />}
        {m && !m.problem && <div className="amp-changes" aria-label="What changes">
          <div className="sec-sub">What changes in the source</div>
          <ul>
            <li>The block&apos;s <span className="mono">* =</span>, and the addresses its mark and its lines name.</li>
            {m.path && <li>{m.file ? 'The moved music is a file of its own' : 'The file with the music at that address is there already'}: <span className="mono">{m.path}</span>. The file it is read from now is left as it is.</li>}
            {m.kept != null && <li>What comes after the block stays at <span className="mono">${h4(m.kept)}</span>, with a <span className="mono">* =</span> of its own.</li>}
          </ul>
          {m.calls.length > 0 && <>
            <label className="check"><input type="checkbox" checked={calls} onChange={e => setCalls(e.target.checked)} /><span>Change the {m.calls.length === 1 ? 'line' : `${m.calls.length} lines`} elsewhere that name{m.calls.length === 1 ? 's' : ''} its old address by number</span></label>
            <ul className="adb-refs" aria-label="Lines that name its old address">{m.calls.map(c => <li key={`${c.file}:${c.line}`}><button type="button" className="adb-ref" onClick={() => onGo(c.file, c.line)} title={`Go to ${c.file} line ${c.line} (nothing is moved)`}>
              <span className="mono adb-at">{c.file}:{c.line}</span><span className="mono adb-text">{c.was}{calls ? ` → ${c.now}` : ''}</span></button></li>)}</ul>
          </>}
        </div>}
        {m?.problem && <p className="small warn-text" role="alert">{m.problem}.</p>}
      </div>
      <div className="modal-foot">
        {moved && canMove(moved) ? <PlayTune sid={moved.sid} name={name} from="the moved music" label="Listen to it there" stop="Stop" /> : null}
        <span className="muted small grow">{ready ? 'Ctrl+Z in the editor moves it back.' : ''}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!ready} onClick={go}>{ready && !moved!.check.same ? 'Move it anyway' : 'Move'}</button>
      </div>
    </Modal>
  );
}
