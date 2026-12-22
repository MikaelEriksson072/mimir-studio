/* Snapshots while a program is debugged in the whole C64 (spec 10.7, Snapshots): the user keeps the machine as it
 * stands (its CPU, memory, the VIC and its picture, the CIAs, the drive and the disk under its head, the datasette and
 * where its tape stands, a cartridge), with a name, and sets the C64 back to it whenever it is asked for, to start from
 * that moment again: after the run went on, after other things were done to it, and after the debugger was stopped.
 * The machine's part is AsmC64.snapshot / restore; here are the snapshots taken in this window (a store, so that they
 * outlive the Debug they were taken in) and the button of the debugger's row with its box: Take a snapshot, and the
 * ones taken, each with the picture the screen had, its name, the C64's time and where the run stood. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { snapshotInfo, type AsmC64, type C64Snapshot, type LibraryMedia, type ScriptDebugSnap, type ScriptSnapInfo, type SnapshotParts, type VicScreen } from '@mimir/core';
import { Icon } from '../lib/icons';
import { C64, hexRgb } from '../lib/palette';
import { cx } from '../lib/util';

/** A snapshot taken: `by`, the debugger it is of (the re-assembler's, the Assembler's); `run`, that debugger's own
 *  record of the Debug it was taken in, which goes on from it; `kept`, what that debugger keeps beside the machine (its
 *  counts of the run); `time` and `where`, the C64's time and the place of the run in words; `pic`, the screen's
 *  picture then, small (a data URL; null: none could be made); `info`, what a script is given of it (spec 10.3,
 *  debug.live.snapshots: the registers, the memory, the screen as they were); `parts`, the C64 as it stood for a
 *  file of the library (spec 10.6, core's writeSnapshot), and `saved`, the library's file it was saved as; `build`,
 *  the Assembler's: the build of the program it was taken of (core's buildHash), which its file keeps; `mounted`, the
 *  disks and tapes mounted as it was taken, for the library (another may be in when it is saved). */
export interface DebugSnap<R extends object = object, K = unknown> {
  id: number; name: string;
  by: 'reasm' | 'asm';
  run: R; s: C64Snapshot; kept: K;
  time: string; where: string; pic: string | null;
  info: ScriptSnapInfo;
  parts: SnapshotParts;
  saved?: string;
  build?: string;
  mounted?: SnapMounted;
}

/** The images mounted as a snapshot is taken: `media`, those with a file of their own, and where the tape stood;
 *  `name`, the one in drive 8 (else in the datasette); `loose`, the names of those with no file to read again (dropped
 *  on the window) */
export interface SnapMounted { media?: LibraryMedia; name?: string; loose: string[] }

/** the snapshots one debugger keeps at the most: each holds what a whole C64 had that the others do not share */
export const SNAPS_MOST = 24;

const useSnaps = create<{ list: DebugSnap[] }>(() => ({ list: [] }));
let lastId = 0;
/** how many each debugger has taken since it had none: the number in the next one's name */
const numbered: Record<DebugSnap['by'], number> = { reasm: 0, asm: 0 };
const none = (by: DebugSnap['by']) => { if (!useSnaps.getState().list.some(x => x.by === by)) numbered[by] = 0; };

/** the snapshots of a debugger, the newest first (drawn again as one is taken, named or removed) */
export function useDebugSnaps<R extends object, K>(by: DebugSnap['by']): DebugSnap<R, K>[] {
  const list = useSnaps(s => s.list);
  return list.filter(x => x.by === by) as DebugSnap<R, K>[];
}
export const debugSnaps = <R extends object, K>(by: DebugSnap['by']): DebugSnap<R, K>[] => useSnaps.getState().list.filter(x => x.by === by) as DebugSnap<R, K>[];

/** the screen's picture small, as a data URL (null: the window gives no canvas) */
export function snapPicture(p: VicScreen): string | null {
  try {
    const cv = document.createElement('canvas');
    cv.width = p.width; cv.height = p.height;
    const ctx = cv.getContext('2d');
    if (!ctx) return null;
    const img = ctx.createImageData(p.width, p.height), px = img.data, pal = C64.map(hexRgb);
    for (let i = 0; i < p.pixels.length; i++) { const [r, g, b] = pal[p.pixels[i] & 15], o = i * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = 255; }
    ctx.putImageData(img, 0, 0);
    const small = document.createElement('canvas');
    small.width = 192; small.height = Math.round(p.height * 192 / p.width);
    const sc = small.getContext('2d');
    if (!sc) return null;
    sc.imageSmoothingEnabled = true; sc.imageSmoothingQuality = 'high';
    sc.drawImage(cv, 0, 0, small.width, small.height);
    return small.toDataURL('image/png');
  } catch { return null; }
}

/**
 * A snapshot of the machine `m` taken and kept, the newest first: named "Snapshot n", n counted from the debugger's
 * first (again from 1 once it has none). Null: the debugger has SNAPS_MOST already. `name`: the name a script
 * gave it (debug.live.takeSnapshot("name")); a snapshot of the debugger that has the name already is let go, so that a
 * script run again keeps one.
 */
export function takeDebugSnap<R extends object, K>(by: DebugSnap['by'], run: R, m: AsmC64, kept: K, time: string, where: string, name?: string, build?: string): DebugSnap<R, K> | null {
  const mine = debugSnaps(by), old = name ? mine.find(x => x.name === name) : undefined;
  if (mine.length - (old ? 1 : 0) >= SNAPS_MOST) return null;
  const pic = m.picture(true), on = snapSaver.mounted?.() ?? null, pos = m.tapeIn ? m.tapeAt?.pos : undefined;
  const mounted = on && { ...on, ...(on.media?.tapes && pos != null ? { media: { ...on.media, tapePos: pos } } : {}) };
  // (what did not change since the last one of this machine is shared with it)
  const snap: DebugSnap<R, K> = { id: ++lastId, name: name || `Snapshot ${++numbered[by]}`, by, run, s: m.snapshot(mine.find(x => x.s.of === m)?.s ?? null), kept, time, where, pic: snapPicture(pic), info: snapshotInfo(m, pic), parts: m.fileParts(), ...(build ? { build } : {}), ...(mounted ? { mounted } : {}) };
  useSnaps.setState(s => ({ list: [snap as DebugSnap, ...s.list.filter(x => x !== old)] }));
  return snap;
}
/** The snapshot of a debugger a script's command is about (spec 10.3, debug.live): the one with the app's number of
 *  it (`id`), else the one taken last with the name, else the one taken last. `run`: only those of that Debug. */
export function findDebugSnap(by: DebugSnap['by'], which: { id?: number; name?: string }, run?: object): DebugSnap | null {
  const list = debugSnaps(by).filter(x => !run || x.run === run);
  return (which.id != null ? list.find(x => x.id === which.id) : which.name ? list.find(x => x.name === which.name) : list[0]) ?? null;
}
/** a debugger's snapshots as a script is given them, in the order taken; `run`: the Debug going on (one of another
 *  is of an earlier Debug) */
export const scriptDebugSnaps = (by: DebugSnap['by'], run?: object | null): ScriptDebugSnap[] =>
  debugSnaps(by).map(x => ({ ...x.info, id: x.id, name: x.name, time: x.time, where: x.where, earlier: run !== undefined && x.run !== run })).reverse();
export const renameDebugSnap = (id: number, name: string): void => useSnaps.setState(s => ({ list: s.list.map(x => (x.id === id ? { ...x, name } : x)) }));
/** What saves a snapshot to the library's Snapshots (spec 10.6): the app's, which knows the project, the disk in the
 *  drive and the library (App sets it; null: there is no library here, and the button is not shown). `mounted`: what is mounted now, asked as one is taken. */
export const snapSaver: { save: ((s: DebugSnap) => void) | null; mounted: (() => SnapMounted) | null } = { save: null, mounted: null };
/** the snapshot is in the library as `file` (of its Snapshots) */
export const savedDebugSnap = (id: number, file: string): void => useSnaps.setState(s => ({ list: s.list.map(x => (x.id === id ? { ...x, saved: file } : x)) }));
export const removeDebugSnap = (id: number): void => { const by = useSnaps.getState().list.find(x => x.id === id)?.by; useSnaps.setState(s => ({ list: s.list.filter(x => x.id !== id) })); if (by) none(by); };
/** a debugger's snapshots let go (the program in the window is another), or those of one Debug of it */
export const dropDebugSnaps = (by: DebugSnap['by'], run?: object): void => {
  if (useSnaps.getState().list.some(x => x.by === by && (!run || x.run === run))) useSnaps.setState(s => ({ list: s.list.filter(x => !(x.by === by && (!run || x.run === run))) }));
  none(by);
};

/**
 * The button of a debugger's row, and its box: Take a snapshot (`cannot`: why none can be taken now, said in the box),
 * and the snapshots taken, the newest first. A click on one sets the C64 back to it (`onGo`) and closes the box; its
 * name is changed with the pen (Enter keeps it, Esc leaves it), the library's button saves it as a file of the
 * library's Snapshots (snapSaver), and the cross lets it go. `run`: the Debug going on
 * (null: none); a snapshot of another one says so, as going to it takes that Debug up again. `takeKey`: the key of
 * Take a snapshot, shown in its button. In a toolbar (the Assembler's) the button is its flag and the count.
 */
export function SnapshotsButton({ by, run, cannot, takeKey, onTake, onGo, onClose, foot = 'Kept until this project is closed, also after the debugger is stopped. One saved to the library is kept as a file, for every project.' }: {
  by: DebugSnap['by']; run: object | null; cannot: string | null; takeKey: string;
  /** how long they are kept, said under them */
  foot?: string;
  onTake: () => void; onGo: (s: DebugSnap) => void;
  /** Esc closed the box: the keys go back where the host puts them */
  onClose?: () => void;
}) {
  const list = useDebugSnaps(by);
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);
  const [edit, setEdit] = useState<{ id: number; text: string } | null>(null);
  const editing = useRef(false); editing.current = !!edit;
  const btn = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null);
  const closed = useRef(onClose); closed.current = onClose;
  useEffect(() => {
    if (!at) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setAt(null); };
    // (Esc closes the box; with a name being changed, it leaves the name as it was)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopPropagation();
      if (editing.current) { setEdit(null); return; }
      setAt(null); closed.current?.();
    };
    document.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc, true);
    box.current?.querySelector<HTMLButtonElement>('.dsnap-take')?.focus();
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc, true); };
  }, [at]);
  useEffect(() => { if (!at) setEdit(null); }, [at]);
  const open = () => {
    if (at) { setAt(null); return; }
    const r = btn.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 4, right: Math.max(4, Math.min(window.innerWidth - r.right, window.innerWidth - 348)) });
  };
  const keep = () => { if (!edit) return; const name = edit.text.trim().replace(/\s+/g, ' ').slice(0, 60); if (name) renameDebugSnap(edit.id, name); setEdit(null); };
  const n = list.length;
  return (
    <>
      <button ref={btn} className={cx('btn dsnap-btn', by === 'reasm' && 'small ghost', n > 0 && 'has')} aria-label="Snapshots" aria-haspopup="dialog" aria-expanded={!!at} onClick={open}
        title={`Snapshots: keep the whole C64 as it stands now (${takeKey}), and set it back to a snapshot later to start from that moment again${n ? `. ${n} taken` : ''}`}>
        <Icon name="flag" size={13} /><span className="lbl">Snapshots</span>{n > 0 && <span className="dsnap-n" aria-hidden="true">{n}</span>}
      </button>
      {at && createPortal(
        <div ref={box} className="c64s-views dsnap-box" role="dialog" aria-label="Snapshots" style={{ top: at.top, right: at.right, maxHeight: `calc(100vh - ${at.top + 8}px)` }}>
          <div className="dsnap-head">
            <button className="btn small primary dsnap-take" disabled={!!cannot} onClick={onTake}
              title={cannot ?? 'Keep the whole C64 as it stands now, running or stopped: its CPU, memory, screen, the drive with the disk under its head, the datasette and where its tape stands. The run goes on as if nothing was done'}>
              <Icon name="flag" size={13} />Take a snapshot<kbd>{takeKey}</kbd>
            </button>
          </div>
          {cannot && <p className="dsnap-why" role="note">{cannot}</p>}
          {n === 0 ? <p className="dsnap-none">No snapshot is taken yet. A snapshot is the whole C64 as it stands at a moment of the run; a click on it later sets the C64 back to that moment.</p> : (
            <ul className="dsnap-list" aria-label="Snapshots taken">
              {list.map(s => (
                <li key={s.id} className={cx('dsnap-row', s.run !== run && 'old')}>
                  <button className="dsnap-go" aria-label={`Go to ${s.name}`} onClick={() => { setAt(null); onGo(s); }}
                    title={`Set the C64 back to ${s.name}: the machine as it stood at ${s.time}, ${s.where}${s.run !== run ? '. It is of an earlier Debug, which is taken up again from it' : ''}`}>
                    {s.pic ? <img src={s.pic} alt="" draggable={false} /> : <span className="dsnap-nopic" aria-hidden="true" />}
                  </button>
                  <div className="dsnap-text">
                    {edit?.id === s.id
                      ? <input className="dsnap-name-in" aria-label={`Name of ${s.name}`} autoFocus value={edit.text} maxLength={60} onFocus={e => e.currentTarget.select()}
                        onChange={e => setEdit({ id: s.id, text: e.target.value })} onBlur={keep}
                        onKeyDown={e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); keep(); } }} />
                      : <button className="dsnap-name" onClick={() => { setAt(null); onGo(s); }} title={`Set the C64 back to ${s.name}`}>{s.name}</button>}
                    <span className="dsnap-at"><span className="mono">{s.time}</span> · {s.where}</span>
                    {s.run !== run && <span className="dsnap-old">Earlier Debug</span>}
                  </div>
                  {snapSaver.save && <button className={cx('dsnap-act', s.saved && 'dsnap-saved')} aria-label={`Save ${s.name} to the library`} onClick={() => snapSaver.save?.(s)}
                    title={s.saved ? `In the library as Snapshots\\${s.saved}. A click saves it again, under the name it has now` : 'Save it to the library, as a file of its Snapshots: kept for every project, to debug from this moment again another day'}><Icon name={s.saved ? 'check' : 'library'} size={13} /></button>}
                  <button className="dsnap-act" aria-label={`Rename ${s.name}`} title="Change its name" onClick={() => setEdit({ id: s.id, text: s.name })}><Icon name="pencil" size={13} /></button>
                  <button className="dsnap-act" aria-label={`Remove ${s.name}`} title="Let this snapshot go" onClick={() => removeDebugSnap(s.id)}><Icon name="x" size={13} /></button>
                </li>
              ))}
            </ul>
          )}
          <p className="dsnap-foot">{foot}</p>
        </div>,
        document.body,
      )}
    </>
  );
}
