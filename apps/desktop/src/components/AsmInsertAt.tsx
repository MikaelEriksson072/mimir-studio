/* Insert block's Insert at… (spec 10.7): the dialog that Move… has, for a block that is not in the program yet. A block of
 * sprites, a charset, a bitmap or a screen is put where the VIC can show it (AsmGfxPlace), music is moved as it goes in
 * (AsmMusicPlace), in the map of the memory as the program has it now. The program is assembled with the block there
 * (core asmInsertAt) before anything is written, and the rest of it stays where it is. Insert block is still under this
 * window, and is there again when it is closed. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asmGfxRooms, asmPictureScreen, h4, type Addr, type AsmGfxKind, type AsmInsertAt as Placed, type AsmMemoryPart, type AsmPicture, type ScriptLang } from '@mimir/core';
import { GFX_THE, gfxSpot } from '../lib/gfx-place';
import { canMove, placeOf, type MusicPlace } from '../lib/music-move';
import { fmtBytes } from '../lib/util';
import { AsmGfxPlace } from './AsmGfxPlace';
import { AsmMusicPlace } from './AsmMusicPlace';
import { Modal } from './Modal';
import { PlayTune } from './tracker/TrkImport';

/** the address graphics are first at: the first free place in a bank the program shows, else the first one */
export function firstPlace(kind: AsmGfxKind, size: number, parts: readonly AsmMemoryPart[], shown: readonly number[], vic: number = size): Addr | null {
  const rooms = asmGfxRooms(kind, size, parts, vic);
  return (rooms.find(r => shown.includes(r.bank)) ?? rooms[0])?.to ?? null;
}

export interface AsmInsertAtProps {
  /** what goes in ("sprites ship"), the source and the line it goes above (null: the caret's) */
  name: string; file: string; line: number | null; lang: ScriptLang;
  /** what the program has in memory now, the VIC banks it selects */
  parts: readonly AsmMemoryPart[]; shown: readonly number[];
  /** graphics: their kind, how many bytes they take, how many of those the VIC reads (none said: all), multicolour; or
   *  music, with its place */
  gfx: { kind: AsmGfxKind; size: number; vic?: number; mc: boolean | null } | null;
  music: MusicPlace | null;
  /** more about it, first in the window (the script that writes it) */
  about?: ReactNode;
  /** the screen and the colours of the picture it is of, with it at an address (none said: it is no picture) */
  picture?: (to: Addr) => AsmPicture | null;
  /** the program with it there, and its screen at `screenTo` (null: right after it), assembled (nothing is written);
   *  another `dep`: the block is another than it was */
  plan: (to: Addr, screenTo: Addr | null) => Placed;
  dep: unknown;
  /** it is on its way in; what stopped it then */
  busy?: string | null; failed?: string | null;
  onInsert: (r: Placed, to: Addr, screenTo: Addr | null) => void;
  onClose: () => void;
}

export function AsmInsertAt({ name, file, line, lang, parts, shown, gfx, music, about, picture, plan, dep, busy, failed, onInsert, onClose }: AsmInsertAtProps) {
  const [text, setText] = useState(() => { const a = gfx ? firstPlace(gfx.kind, gfx.size, parts, shown, gfx.vic) : null; return a == null ? '' : `$${h4(a)}`; });
  const many = gfx?.kind === 'sprite', it = many ? 'them' : 'it', to = gfx ? placeOf(text) : music?.to ?? null;
  const free = gfx ? to != null && !gfxSpot(gfx.kind, gfx.size, to, parts, gfx.vic).problem : !!music?.spot && !music.spot.problem;
  const moved = music && music.to !== music.from ? music.moved : null, can = free && (!music || music.to === music.from || canMove(moved));
  const [own, setOwn] = useState(true), pic = useMemo(() => (to != null ? picture?.(to) ?? null : null), [to, dep]); // eslint-disable-line react-hooks/exhaustive-deps
  /** where its screen goes (null: right after it) */
  const screenTo = useMemo(() => { const s = own && gfx && to != null ? asmPictureScreen(pic, gfx.size, to, parts) : null; return s && !s.there ? s.to : null; }, [own, pic, to, parts]); // eslint-disable-line react-hooks/exhaustive-deps
  // Escape closes this window alone: Insert block under it has its own
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); close.current(); } };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  }, []);
  // the program with it there, a moment after the last key or step of the pointer
  const [made, setMade] = useState<{ to: Addr; screenTo: Addr | null; dep: unknown; r: Placed } | null>(null);
  useEffect(() => {
    if (!can || to == null) return;
    const t = setTimeout(() => setMade({ to, screenTo, dep, r: plan(to, screenTo) }), 180);
    return () => clearTimeout(t);
  }, [can, to, screenTo, dep]); // eslint-disable-line react-hooks/exhaustive-deps
  const r = can && made?.to === to && made.screenTo === screenTo && made.dep === dep ? made.r : null, ready = !!r && !r.problem && !busy;
  return (
    <Modal title={`Insert the ${name.replace(/^(\S+) \1$/, '$1')} at…`} onClose={onClose} className={`asm-block asm-move-music asm-insert-at${gfx ? ' asm-move-gfx' : ''}`} wide>
      <div className="modal-body ab-fields">
        <p className="amp-intro">{gfx ? <>{GFX_THE[gfx.kind][0].toUpperCase()}{GFX_THE[gfx.kind].slice(1)} take{many ? '' : 's'} {fmtBytes(gfx.vic ?? gfx.size)}{gfx.vic != null && gfx.vic < gfx.size ? `, with ${fmtBytes(gfx.size - gfx.vic)} of ${gfx.kind === 'charset' ? 'its screen and colours' : 'their colours'} after ${gfx.kind === 'charset' ? 'it' : 'them'}` : ''}, and go{many ? '' : 'es'} in {file} above {line == null ? 'the caret\'s line' : `line ${line}`}.</> : <>The music goes in {file} above {line == null ? 'the caret\'s line' : `line ${line}`}{music ? <>. It is made for <b className="mono">${h4(music.from)}</b></> : null}.</>} The map is the memory as the program has it now.{about ? <> {about}</> : null}</p>
        {gfx ? <AsmGfxPlace kind={gfx.kind} size={gfx.size} vic={gfx.vic} mc={gfx.mc} lang={lang} text={text} onText={setText} parts={parts} shown={shown} now={null} pic={pic} own={own} onOwn={setOwn} />
          : music && <AsmMusicPlace place={music} parts={parts} now={null} />}
        {r && !r.problem && <div className="amp-changes" aria-label="What changes">
          <div className="sec-sub">What changes in the source</div>
          <ul>
            <li>The block goes in with a <span className="mono">* = ${h4(to!)}</span>.</li>
            {screenTo != null && <li>Its screen, <span className="mono">{pic!.screen!.name}</span>, has a <span className="mono">* = ${h4(screenTo)}</span> of its own.</li>}
            {r.kept != null ? <li>What comes after the block stays at <span className="mono">${h4(r.kept)}</span>, with a <span className="mono">* =</span> of its own.</li>
              : !r.unchecked && <li>The rest of the program stays where it is.</li>}
          </ul>
          {r.unchecked && <p className="small warn-text">The program does not assemble as it is now: {r.unchecked}. The map has what Mimir could read of it, and what comes after the block has no <span className="mono">* =</span> to stay in its place with.</p>}
          {gfx && !r.shown && !r.unchecked && <p className="small muted">No line of the program was found that points the VIC at {it} there: the lines under <i>How the VIC and $01 are set</i> do.</p>}
        </div>}
        {r?.problem && <p className="small warn-text" role="alert">{r.problem}.</p>}
        {!r?.problem && failed && <p className="small warn-text" role="alert">{failed}</p>}
      </div>
      <div className="modal-foot">
        {moved && canMove(moved) ? <PlayTune sid={moved.sid} name={name} from="the moved music" label="Listen to it there" stop="Stop" /> : null}
        <span className="muted small grow">{busy || (ready ? `Ctrl+Z in the editor takes ${it} out.` : '')}</span>
        <button className="btn" onClick={onClose}>Back</button>
        <button className="btn primary" disabled={!ready} onClick={() => { if (ready && r && to != null) onInsert(r, to, screenTo); }}>{ready && moved && !moved.check.same ? 'Insert it anyway' : 'Insert'}</button>
      </div>
    </Modal>
  );
}
