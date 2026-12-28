/* A .sid taken into SidTracker (spec 10.10): a .sid is a program, not notes, so Mimir runs it, listens to what it does
 * with the SID and writes that down as patterns and instruments (core's import-sid.ts, in a worker). The dialog has what
 * the file says of itself, which of its songs and how long to listen, and afterwards an honest account of how near it
 * came, before the song takes the place of the one in the tracker. The original can be played beside it all along. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { parsePsid, type LibraryItem, type PsidInfo, type TrkImportReport, type TrkSong } from '@mimir/core';
import { songSeconds, stemOf, timeText } from '../../lib/tracker-bar';
import { closeTrkDialog, openTrkMade, trkWork } from '../../lib/tracker-files';
import { c64Roms, sidClose, sidPlay, sidSong, tuneOfLibrary, useSidPlayer } from '../../lib/sid-player';
import { trkUi } from '../../lib/tracker-ui';
import { Icon } from '../../lib/icons';
import { cx, errorText } from '../../lib/util';
import { TrkDialog } from './TrkDialog';

const LENGTHS = [60, 120, 180, 300, 600];
const minutes = (s: number) => `${s / 60} min`;
/** the original in Mimir's SID player, and stopped again */
export function PlayTune({ sid, name, from, song, label, stop }: { sid: Uint8Array; name: string; from: string; song?: number; label: string; stop: string }) {
  const mine = useSidPlayer(s => !!s.tune && s.open && s.tune.from === from && (s.status === 'playing' || s.status === 'starting'));
  const go = () => {
    if (mine) { sidClose(); return; }
    try {
      const t = tuneOfLibrary({ kind: 'sid', name, file: `${name}.sid`, data: sid } as LibraryItem, song);
      void sidPlay({ ...t, from });
    } catch (e) { trkUi.toast(`It cannot be played: ${errorText(e)}`, 'err'); }
  };
  return <button className="btn" title={mine ? 'Stops it, and closes the SID player' : `${label}, in Mimir's own SID player`} onClick={go}><Icon name={mine ? 'stop' : 'play'} size={13} />{mine ? stop : label}</button>;
}

/** how exact it came out, in a word that promises no more than the number does */
const verdict = (e: number): string => (e >= 0.97 ? 'Very close to the original' : e >= 0.9 ? 'Close to the original' : e >= 0.75 ? 'The tune is there, some sounds differ' : e >= 0.5 ? 'Parts of the tune are there' : 'Little of the tune came over');

/** `first`: the song picked before the dialog opened, from 0 (none: the one the tune starts with) */
export function TrkImport({ name, bytes, first }: { name: string; bytes: Uint8Array; first?: number }) {
  const info = useMemo((): PsidInfo | string => { try { return parsePsid(bytes); } catch (e) { return errorText(e); } }, [bytes]);
  const [song, setSong] = useState(typeof info === 'string' ? 1 : first != null && first < info.songs ? first + 1 : Math.max(1, info.startSong)), [seconds, setSeconds] = useState(180);
  const [state, setState] = useState<'ask' | 'work'>('ask'), [made, setMade] = useState<{ song: TrkSong; report: TrkImportReport } | null>(null), [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<AbortController | null>(null), [from, setFrom] = useState(0), [, tick] = useState(0);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => { if (state !== 'work') return; const t = setInterval(() => tick(n => n + 1), 250); return () => clearInterval(t); }, [state]);
  if (typeof info === 'string') return <TrkDialog title={name} onClose={closeTrkDialog}><div className="modal-body"><p>{name} is not a .sid Mimir reads: {info}</p></div><div className="modal-foot"><span className="grow" /><button className="btn primary" onClick={closeTrkDialog}>OK</button></div></TrkDialog>;

  const text = (t: string) => (t.trim() === '<?>' ? '' : t.trim()), title = text(info.name) || stemOf(name), by = text(info.author);
  const source = `${name}, the original`;
  /** another of its songs: the original that plays goes over to it too */
  const pick = (n: number) => { setSong(n); const p = useSidPlayer.getState(); if (p.open && p.tune?.from === source && p.song !== n - 1) sidSong(n - 1); };
  const listen = async () => {
    const s = stop.current = new AbortController();
    setProblem(null); setMade(null); setFrom(performance.now()); setState('work');
    try {
      const roms = await c64Roms();
      // (cancelled while they were read: nothing is started)
      if (s.signal.aborted) return;
      setMade(await trkWork({ op: 'import', bytes, song, seconds, roms }, undefined, s.signal));
    } catch (e) { setProblem(errorText(e)); }
    setState('ask');
  };
  const cancel = () => { stop.current?.abort(); setState('ask'); };
  const open = async () => { if (made && await openTrkMade(made.song, title)) { sidClose(); trkUi.toast(`${title} is in SidTracker, as patterns and instruments of its own. Save it to keep it as a song`, 'ok'); } };
  const original = <PlayTune sid={bytes} name={title} from={source} song={song - 1} label="Play the original" stop="Stop the original" />;
  return (
    <TrkDialog title="Import a .sid" onClose={() => { cancel(); closeTrkDialog(); }} className="trk-import" step={made ? 'made' : state}>
      <div className="modal-body">
        <div className="trk-tune">
          <Icon name="music" size={22} />
          <div><b>{title}</b><span>{[by, text(info.released)].filter(Boolean).join(' · ') || 'The file does not say who made it'}</span>
            <small>{[info.sids.length > 1 ? `${info.sids.length} SIDs` : 'One SID', ...[...new Set(info.sids.map(x => x.model))].filter(m => m === 6581 || m === 8580), info.clock === 'pal' ? 'PAL' : info.clock === 'ntsc' ? 'NTSC' : null, info.songs > 1 ? `${info.songs} songs` : null].filter(Boolean).join(' · ')}</small></div>
          {original}
        </div>
        {made ? <Report {...made} title={title} /> : state === 'work'
          ? <div className="trk-working" role="status"><p>Listening to {info.songs > 1 ? `song ${song} of ` : ''}{title} and writing it down<span className="trk-dots" /></p><div className="trk-run"><i /></div><small>{timeText((performance.now() - from) / 1000)} so far. {timeText(seconds)} of music takes a few seconds; a tune with samples may take a minute.</small></div>
          : <>
            <p className="trk-explain">A .sid is a program, not notes. Mimir runs it, listens to what it does with the SID, and writes that down as patterns and instruments you can change. It is a transcription: near the original, seldom the same.</p>
            {info.songs > 1 && <label className="trk-ask"><span>Which song</span>
              <select className="trk-select" value={song} onChange={e => pick(Number(e.target.value))}>{Array.from({ length: Math.min(256, info.songs) }, (_, i) => <option key={i} value={i + 1}>{`Song ${i + 1}${i + 1 === info.startSong ? ', the one the file starts with' : ''}`}</option>)}</select></label>}
            <div className="trk-ask"><span>How long to listen</span>
              <div className="trk-seg" role="group" aria-label="How long to listen">{LENGTHS.map(s => <button key={s} className={cx(s === seconds && 'on')} aria-pressed={s === seconds} title={`Listen to ${s === 60 ? 'the first minute' : `the first ${s / 60} minutes`} at most: when the tune is heard to go round before that, Mimir stops there`} onClick={() => setSeconds(s)}>{minutes(s)}</button>)}</div></div>
            {problem && <p className="trk-warnings" role="alert"><span><Icon name="warn" size={14} />{problem}</span></p>}
          </>}
      </div>
      <div className="modal-foot">
        {made && <button className="btn" title="Another song of the file, or another length" onClick={() => setMade(null)}>Listen again…</button>}
        <span className="grow" />
        <button className="btn" onClick={() => { if (state === 'work') cancel(); else closeTrkDialog(); }}>Cancel</button>
        {made ? <button className="btn primary" onClick={() => void open()}>Open the song</button>
          : <button className="btn primary" disabled={state === 'work'} onClick={() => void listen()}>Listen and write it down</button>}
      </div>
    </TrkDialog>
  );
}

function Report({ song, report, title }: { song: TrkSong; report: TrkImportReport; title: string }) {
  const p = Math.floor(report.exactness * 100), g = Math.floor(report.gates * 100), length = useMemo(() => songSeconds(song), [song]);
  return (
    <div className="trk-report">
      <p>Mimir listened to {timeText(report.seconds)} of {title} and wrote it down.</p>
      <div className="trk-exact" title={`In ${p} % of the frames where the original is heard, the song has the same waveform and the same note (within half a semitone). In ${g} % of them the envelope is held or let go as in the original too`}>
        <b>{p}<small>%</small></b><div><span>{verdict(report.exactness)}</span><i><i style={{ width: `${p}%` }} /></i><small>The same waveform and note, frame by frame. Notes held as long: {g} %</small></div>
      </div>
      <dl className="trk-facts">
        <div><dt>Length</dt><dd>{timeText(length)}</dd></div>
        <div><dt>{report.voices === 1 ? 'Voice' : 'Voices'}</dt><dd>{report.voices}</dd></div>
        <div><dt>Scenes</dt><dd>{song.scenes.length}</dd></div>
        <div><dt>Patterns</dt><dd>{report.patterns}</dd></div>
        <div><dt>Instruments</dt><dd>{report.instruments}</dd></div>
      </dl>
      {report.notes.length > 0 && <><h3>What to know</h3><ul className="trk-notes">{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ul></>}
    </div>
  );
}
