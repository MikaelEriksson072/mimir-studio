/* What comes out of SidTracker (spec 10.10): the song as a .sid for any SID player, a program a C64 runs, its source with
 * its data, or sound. The song is made as the dialog is open (core's player-6510.ts, in a worker), so what it takes of
 * memory and of the C64's time is seen before it is saved, and it can be played from its file: what is heard then is the
 * 6510's own player, in Mimir's SID player. */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { libraryStem, type TrkSong } from '@mimir/core';
import { stopSong, useTracker } from '../../store/tracker';
import { useLibrary } from '../../store/library';
import { addressOf, addressProblem, MEMORY_FIXED, songName, songSeconds, timeText } from '../../lib/tracker-bar';
import { closeTrkDialog, exportFile, saveTrkFile, trkDesktop, trkWork, useTrkFiles, type TrkExportKind } from '../../lib/tracker-files';
import { LIB_KIND, sameInLibrary } from '../../lib/library';
import { ultimateDo, ultimateName, ultimateWindow, useUltimate } from '../../lib/ultimate';
import { trkUi } from '../../lib/tracker-ui';
import { Icon, type IconName } from '../../lib/icons';
import { cx, errorText, fmtBytes } from '../../lib/util';
import type { TrkMade } from '../../workers/tracker-files.worker';
import { TrkDialog } from './TrkDialog';
import { SidChoices } from './TrkBar';
import { PlayTune } from './TrkImport';
import { SongText } from './TrkSongInfo';

/** a file's size; a sound is some megabytes */
const sizeText = (n: number) => (n < 1048576 ? fmtBytes(n) : `${(n / 1048576).toFixed(1)} MB`);
const h4 = (a: number) => a.toString(16).toUpperCase().padStart(4, '0');
const KINDS: { k: TrkExportKind; name: string; ext: string; icon: IconName; what: string }[] = [
  { k: 'sid', name: 'SID file', ext: '.sid', icon: 'music', what: 'For any SID player' },
  { k: 'prg', name: 'C64 program', ext: '.prg', icon: 'chip', what: 'Starts on any C64' },
  { k: 'asm', name: 'Source', ext: '.asm', icon: 'code', what: 'For Kick Assembler' },
  { k: 'wav', name: 'Sound', ext: '.wav', icon: 'speaker', what: 'For any computer' },
];

/** the song made at an address, anew as either changes; what was made last stays shown until the next is there */
function useMade(song: TrkSong, at: number | null, kind: TrkExportKind): { made: TrkMade | null; problem: string | null; busy: boolean } {
  const [state, set] = useState<{ made: TrkMade | null; problem: string | null; busy: boolean }>({ made: null, problem: null, busy: true });
  useEffect(() => {
    if (at === null || kind === 'wav') { set(s => ({ ...s, busy: false })); return; }
    const stop = new AbortController();
    set(s => ({ ...s, busy: true }));
    const t = setTimeout(() => {
      trkWork({ op: 'make', song, at, kind }, undefined, stop.signal).then(made => set({ made, problem: null, busy: false }), e => set({ made: null, problem: errorText(e).replace(/\$[0-9a-f]{4}\b/g, x => x.toUpperCase()), busy: false }));
    }, 200);
    return () => { clearTimeout(t); stop.abort(); };
  }, [song, at, kind]);
  return state;
}

export function TrkExport() {
  const kind = useTrkFiles(s => s.kind), song = useTracker(s => s.song), file = useTracker(s => s.name);
  const [addr, setAddr] = useState('1000'), at = addressOf(addr);
  const { made, problem, busy } = useMade(song, at !== null && addressProblem(at) ? null : at, kind);
  const wrong = at === null ? 'An address is up to four hex digits, as $1000' : addressProblem(at);
  const it = KINDS.find(x => x.k === kind)!, name = songName(song, file), good = !!made && !wrong && !busy && !problem;
  const [saving, setSaving] = useState(false);
  const save = async (bytes: Uint8Array, ext: string) => {
    setSaving(true);
    try {
      const r = await saveTrkFile(exportFile(song, file, ext), bytes, `Export the song as ${ext}`);
      if (r) { trkUi.toast(`Exported ${r.path ?? r.name} (${sizeText(bytes.length)})`, 'ok'); closeTrkDialog(); }
    } catch (e) { trkUi.toast(`The song was not exported: ${errorText(e)}`, 'err'); }
    setSaving(false);
  };
  return (
    <TrkDialog title="Export the song" onClose={closeTrkDialog} className="trk-export" step={good ? 'made' : 'makes'}>
      <div className="trk-ex">
        <nav className="trk-kinds" aria-label="What to export">
          {KINDS.map(x => <button key={x.k} className={cx(x.k === kind && 'on')} aria-pressed={x.k === kind} onClick={() => useTrkFiles.setState({ kind: x.k })}><Icon name={x.icon} size={18} /><span><b>{x.name}</b><small>{x.what}</small></span><code>{x.ext}</code></button>)}
        </nav>
        {kind === 'wav' ? <Sound song={song} name={name} saving={saving} save={b => save(b, '.wav')} /> : (
          <div className="trk-ex-main">
            <div className="trk-ex-body">
              {kind !== 'asm' && <div className="trk-ex-two">
                <div><SongText of="title" label="Name" hint="Untitled song" /><SongText of="author" label="By" hint="Who made it" /><SongText of="released" label="Released" hint={`${new Date().getFullYear()} and the group or label`} /></div>
                <div><SidChoices /></div>
              </div>}
              <div className="trk-ex-at">
                <label title="Where the song and its player lie in the C64's memory. $1000 is where most SID music is; a game or a demo that uses the song may need it elsewhere"><span>At address</span><input className={cx(wrong && 'bad')} value={addr} maxLength={5} spellCheck={false} aria-invalid={!!wrong} onChange={e => setAddr(e.target.value)} onBlur={() => at !== null && setAddr(h4(at))} /></label>
                <MemoryMap at={at ?? 0x1000} size={made?.size ?? 0} busy={busy} />
              </div>
              {wrong ? <p className="trk-warnings"><span><Icon name="warn" size={14} />{wrong}</span></p> : problem ? <p className="trk-warnings"><span><Icon name="err" size={14} />{problem}</span></p> : <Facts made={made} />}
              {kind === 'sid' && made?.samples && !wrong && <p className="trk-pop-note">The song has samples, so the file is an RSID: it starts its own interrupts, as a program on a C64 does. Players that are a whole C64 play it (Mimir&apos;s, VICE, sidplayfp, a C64 Ultimate), a few simple ones do not.</p>}
              {kind === 'prg' && !wrong && <p className="trk-pop-note">Load it and type RUN: the names above are on the screen while the song plays.</p>}
              {made && !wrong && made.warnings.length > 0 && <div className="trk-warnings">{made.warnings.map((w, i) => <span key={i}><Icon name="warn" size={14} />{w}</span>)}</div>}
              {kind === 'asm' && made && <div className="trk-source"><button className="btn small" title="Copies all of the source" onClick={() => void navigator.clipboard.writeText(made.source).then(() => trkUi.toast('Copied the source', 'ok'), e => trkUi.toast(`It was not copied: ${errorText(e)}`, 'err'))}><Icon name="copy" size={12} />Copy</button><pre tabIndex={0} aria-label="The source">{made.source.split('\n', 400).join('\n')}</pre></div>}
            </div>
            <div className="modal-foot">
              {made && good ? <PlayMade made={made} name={name} /> : <button className="btn" disabled><Icon name="play" size={13} />Play the file</button>}
              {kind === 'sid' && trkDesktop() && <><ToLibrary made={good ? made : null} name={name} /><ToUltimate made={good ? made : null} name={name} /></>}
              <span className="grow" />
              <button className="btn" onClick={closeTrkDialog}>Close</button>
              <button className="btn primary" disabled={!good || saving} onClick={() => { if (made) void save(made.file, it.ext); }}>Export {it.ext}…</button>
            </div>
          </div>)}
      </div>
    </TrkDialog>
  );
}

/** the file's own song in the SID player; the tracker is quiet for it */
function PlayMade({ made, name }: { made: TrkMade; name: string }) {
  return <span onClickCapture={() => stopSong()}><PlayTune sid={made.sid} name={name} from="SidTracker's export" label="Play the file" stop="Stop the file" /></span>;
}

/** the 64 KB from left to right, with what is the C64's own and where the song lies */
function MemoryMap({ at, size, busy }: { at: number; size: number; busy: boolean }) {
  const part = (from: number, to: number) => ({ left: `${from / 655.36}%`, width: `${Math.max(0.4, (Math.min(0x10000, to) - from) / 655.36)}%` });
  return (
    <div className={cx('trk-map', busy && 'busy')} role="img" aria-label={`The C64's memory: the song takes $${h4(at)} to $${h4(Math.min(0xffff, at + Math.max(1, size) - 1))}`}>
      <div>{MEMORY_FIXED.map(p => <i key={p.from} className={p.kind} style={part(p.from, p.to)} title={`$${h4(p.from)}-$${h4(p.to - 1)}: ${p.what}`} />)}
        {size > 0 && <i className="song" style={part(at, at + size)} title={`$${h4(at)}-$${h4(Math.min(0xffff, at + size - 1))}: the song with its player`} />}</div>
      <span>{[0, 4, 8, 0xa, 0xc, 0xd, 0xe].map(n => <small key={n} style={{ left: `${n * 6.25}%` }}>{n ? `${n.toString(16).toUpperCase()}000` : '0000'}</small>)}</span>
    </div>
  );
}
function Facts({ made }: { made: TrkMade | null }) {
  const ntsc = useTracker(s => s.song.clock === 'ntsc');
  const v = (x: string | null) => x ?? '…', m = made;
  return (
    <dl className="trk-facts four">
      <div title="The song and its player, as they lie in the C64's memory"><dt>Takes</dt><dd>{v(m && fmtBytes(m.size))}<small className="ok">{m ? `player ${fmtBytes(m.codeSize)}` : ''}</small></dd></div>
      <div title="From the first byte to the last"><dt>In memory</dt><dd>{v(m && `$${h4(m.at)}-${h4(m.at + m.size - 1)}`)}</dd></div>
      <div title={`The C64's time the player takes each frame, in lines of the screen: ${ntsc ? '263 on an NTSC' : '312 on a PAL'} C64. A game or a demo has the rest`}><dt>Raster lines, at most</dt><dd>{v(m && String(Math.ceil(m.lines.worst)))}<small className="ok">{m ? `${Math.round(m.lines.mean)} as a rule` : ''}</small></dd></div>
      <div title="Where a program calls the player: init once with the song's number in A, then play each frame"><dt>{m && !m.play ? 'Init (it plays by itself)' : 'Init and play'}</dt><dd>{v(m && `$${h4(m.init)}${m.play ? ` $${h4(m.play)}` : ''}`)}</dd></div>
    </dl>
  );
}

function ToLibrary({ made, name }: { made: TrkMade | null; name: string }) {
  const listing = useLibrary(s => s.listing), load = useLibrary(s => s.load), [busy, setBusy] = useState(false);
  useEffect(() => { if (!listing) void load(); }, [listing, load]);
  const same = useMemo(() => (made ? sameInLibrary(listing?.items ?? [], 'sid', made.sid) : null), [listing, made]);
  const add = async () => {
    if (!made) return;
    setBusy(true);
    try {
      const from = { text: 'SidTracker' };
      const r = await useLibrary.getState().add({ kind: 'sid', stem: libraryStem(name, from), bytes: made.sid, entry: { name, from } });
      trkUi.toast(`Added to the library: ${LIB_KIND.sid.folder}\\${r.item.file}`, 'ok');
    } catch (e) { trkUi.toast(`It was not added to the library: ${errorText(e)}`, 'err'); }
    setBusy(false);
  };
  return <button className="btn" disabled={!made || busy || !!same} title={same ? `This song is in the library already, as ${same.name}` : 'Puts the .sid in Mimir\'s library, with your other music'} onClick={() => void add()}><Icon name={same ? 'check' : 'library'} size={13} />{same ? 'In the library' : 'To the library'}</button>;
}
function ToUltimate({ made, name }: { made: TrkMade | null; name: string }) {
  const host = useUltimate(s => s.host), busy = useUltimate(s => !!s.busy);
  const send = async () => {
    if (!made) return;
    if (!host) { ultimateWindow(); trkUi.toast('No C64 Ultimate is set yet: give its address here, then send the song again', 'info'); return; }
    stopSong();
    const r = await ultimateDo(`Sending ${name}`, { op: 'play', kind: 'sid', file: made.sid });
    trkUi.toast(r.ok ? `${name} plays on ${ultimateName(host)}` : r.error, r.ok ? 'ok' : 'err');
  };
  return <button className="btn" disabled={!made || busy} title="Plays the song on a real SID: the C64 Ultimate on your network gets the .sid and starts it" onClick={() => void send()}><Icon name="ultimate" size={14} />C64 Ultimate</button>;
}

// ---- sound ----------------------------------------------------------------------------------------------------------
const RATE = 44_100;
function Sound({ song, name, saving, save }: { song: TrkSong; name: string; saving: boolean; save: (b: Uint8Array) => Promise<void> }) {
  const once = useMemo(() => songSeconds(song, 600), [song]), goesOn = song.loop >= 0;
  const [times, setTimes] = useState(1), [fade, setFade] = useState(true), [part, setPart] = useState<number | null>(null), stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  const tail = goesOn && fade ? 6 : 0, seconds = Math.min(1200, goesOn ? once * times + tail : once + 1.5), bytes = Math.round(seconds * RATE) * 2 * song.sids;
  const make = async () => {
    const s = stop.current = new AbortController();
    setPart(0);
    try { await save(await trkWork({ op: 'sound', song, seconds, fade: tail, rate: RATE }, setPart, s.signal)); } catch (e) { trkUi.toast(`The sound was not made: ${errorText(e)}`, 'err'); }
    setPart(null);
  };
  const cancel = () => { stop.current?.abort(); setPart(null); };
  return (
    <div className="trk-ex-main">
      <div className="trk-ex-body">
        <p className="trk-explain">{name} as Mimir plays it, {song.sids === 2 ? 'in stereo, the first SID to the left and the second to the right' : 'on one SID'} ({song.sids === 2 && song.models[0] !== song.models[1] ? song.models.join(' and ') : song.models[0]}).</p>
        {goesOn && <>
          <div className="trk-ask"><span>The song goes round: play it</span><div className="trk-seg" role="group" aria-label="How many times">{[1, 2, 3].map(n => <button key={n} className={cx(n === times && 'on')} aria-pressed={n === times} title={`${n === 1 ? 'The song once' : `The song ${n} times over`}, before it ends`} onClick={() => setTimes(n)}>{n === 1 ? 'Once' : n === 2 ? 'Twice' : 'Three times'}</button>)}</div></div>
          <label className="check" title="Off, the sound is cut where the song would go round, for a loop in another program"><input type="checkbox" checked={fade} onChange={e => setFade(e.target.checked)} /><span>Fade out as it begins again</span></label>
        </>}
        <dl className="trk-facts four"><div><dt>Length</dt><dd>{timeText(seconds)}</dd></div><div><dt>The file</dt><dd>{sizeText(bytes)}</dd></div><div><dt>Sound</dt><dd>{song.sids === 2 ? 'Stereo' : 'Mono'}</dd></div><div><dt>Quality</dt><dd>{RATE / 1000} kHz<small className="ok">16 bits</small></dd></div></dl>
        {part !== null && <div className="trk-working" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)} aria-label="Making the sound"><p>{saving ? 'Saving the file' : `Playing the song into the file: ${Math.round(part * 100)} %`}</p><div className="trk-run part"><i style={{ width: `${part * 100}%` }} /></div></div>}
      </div>
      <div className="modal-foot"><span className="grow" />
        {part !== null ? <button className="btn" onClick={cancel}>Cancel</button> : <button className="btn" onClick={closeTrkDialog}>Close</button>}
        <button className="btn primary" disabled={part !== null || saving} onClick={() => void make()}>Export .wav…</button></div>
    </div>
  );
}
