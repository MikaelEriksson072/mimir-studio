/* The Assembler's Move… of a block of sprites, a charset, a bitmap or a screen (spec 10.7, Flytta grafiken): asked from the
 * line over the block (⇄ Move…) or from the Inspector's Type. The memory as the program has it now is a map with the VIC's
 * banks (AsmGfxPlace), where the new place is chosen; the program is assembled with the block there (core asmGfxMove)
 * before anything is written, and the lines that show it are changed with it, or said when they have to be changed by
 * hand. Move changes the sources, one step to undo in each. */
import { useEffect, useMemo, useState } from 'react';
import { asmPictureScreen, h4, type Addr, type AsmGfxKind, type AsmMemoryPart, type AsmPicture, type AsmPictureMove, type ScriptLang, type SidSpan } from '@mimir/core';
import { GFX_THE, gfxSpot } from '../lib/gfx-place';
import { KIND_SAID, placeOf, spanText } from '../lib/music-move';
import { fmtBytes } from '../lib/util';
import { AsmGfxPlace } from './AsmGfxPlace';
import { Modal } from './Modal';

export function AsmMoveGfx({ name, file, kind, mc, lang, parts, shown, span: now, script, pic, plan, onMove, onGo, onClose }: {
  name: string; file: string; kind: AsmGfxKind; mc: boolean | null; lang: ScriptLang;
  /** what the program has in memory now, but the block; the VIC banks it selects */
  parts: readonly AsmMemoryPart[]; shown: readonly number[];
  /** where the block's bytes are, and the script that writes them (null: none) */
  span: SidSpan; script: string | null;
  /** the screen and the colours of the picture it is of (null: none) */
  pic: AsmPicture | null;
  /** the sources with it moved, and its screen to `screenTo` (null: it is left), assembled (nothing is written) */
  plan: (to: Addr, calls: boolean, screenTo: Addr | null) => AsmPictureMove;
  onMove: (m: AsmPictureMove, to: Addr) => void;
  onGo: (file: string, line: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(`$${h4(now.start)}`), [calls, setCalls] = useState(true), [own, setOwn] = useState(true);
  const to = placeOf(text), size = now.end - now.start, many = kind === 'sprite';
  /** where its screen goes with it (null: it is left where it is) */
  const screenTo = useMemo(() => { const s = own && to != null ? asmPictureScreen(pic, size, to, parts) : null; return s && !s.there ? s.to : null; }, [own, to, parts, pic, size]);
  const can = useMemo(() => to != null && (to !== now.start || screenTo != null) && !gfxSpot(kind, size, to, parts).problem, [to, parts, screenTo]); // eslint-disable-line react-hooks/exhaustive-deps
  // the program with it there, a moment after the last key or step of the pointer
  const [made, setMade] = useState<{ to: Addr; calls: boolean; screenTo: Addr | null; m: AsmPictureMove } | null>(null);
  useEffect(() => {
    if (!can || to == null) return;
    const t = setTimeout(() => setMade({ to, calls, screenTo, m: plan(to, calls, screenTo) }), 180);
    return () => clearTimeout(t);
  }, [can, to, calls, screenTo]); // eslint-disable-line react-hooks/exhaustive-deps
  // (the box ticked or not: the lines stay in view till the program is made again)
  const m = can && made?.to === to && made.screenTo === screenTo ? made.m : null, ready = !!m && !m.problem && made!.calls === calls;
  return (
    <Modal title={`Move the ${name}`} onClose={onClose} className="asm-block asm-move-music asm-move-gfx" wide>
      <div className="modal-body ab-fields">
        <p className="amp-intro">{GFX_THE[kind][0].toUpperCase()}{GFX_THE[kind].slice(1)} {many ? 'are' : 'is'} at <b className="mono">{spanText(now)}</b> ({fmtBytes(size)}), VIC bank {now.start >> 14}, in {file}. The map is the memory as the program has it now.{script ? <> The script <span className="mono">{script}</span> writes {many ? 'them' : 'it'}: all of its block is moved, and it can run again there.</> : null}</p>
        <AsmGfxPlace kind={kind} size={size} mc={mc} lang={lang} text={text} onText={setText} parts={parts} shown={shown} now={now} pic={pic} own={own} onOwn={setOwn} />
        {m && !m.problem && <div className="amp-changes" aria-label="What changes">
          <div className="sec-sub">What changes in the source</div>
          <ul>
            {to !== now.start && <li>The block&apos;s <span className="mono">* =</span>{script ? '' : ', and the addresses its comments name'}. Its bytes are the same.</li>}
            {m.screen && <li>Its screen, <span className="mono">{m.screen.name}</span>, is at <span className="mono">${h4(m.screen.to)}</span>, with a <span className="mono">* =</span> of its own.</li>}
            {m.keeps.map(a => <li key={a}>What comes after {to === now.start || (m.screen && a !== m.kept) ? 'the screen' : 'the block'} stays at <span className="mono">${h4(a)}</span>, with a <span className="mono">* =</span> of its own.</li>)}
          </ul>
          {m.calls.length > 0 && <>
            <label className="check"><input type="checkbox" checked={calls} onChange={e => setCalls(e.target.checked)} /><span>Change the {m.calls.length === 1 ? 'line' : `${m.calls.length} lines`} elsewhere that ha{m.calls.length === 1 ? 's' : 've'} its old place as a number</span></label>
            <ul className="adb-refs" aria-label="Lines that name its old place">{m.calls.map(c => <li key={`${c.file}:${c.line}`}><button type="button" className="adb-ref" onClick={() => onGo(c.file, c.line)} title={`Go to ${c.file} line ${c.line} (nothing is moved)`}>
              <span className="mono adb-at">{c.file}:{c.line}</span><span className="mono adb-text">{c.was}{calls ? ` → ${c.now}` : ''}</span></button></li>)}</ul>
          </>}
          {m.hand.length > 0 && <>
            <p className="small warn-text">{m.hand.length === 1 ? 'This line sets' : 'These lines set'} the VIC for where {many ? 'they were' : 'it was'}, or for something else. Change {m.hand.length === 1 ? 'it' : 'them'} yourself where the program is to show {many ? 'the sprites' : `the ${kind}`}:</p>
            <ul className="adb-refs" aria-label="Lines to change by hand">{m.hand.map(c => <li key={`${c.file}:${c.line}`}><button type="button" className="adb-ref" onClick={() => onGo(c.file, c.line)} title={`Go to ${c.file} line ${c.line} (nothing is moved)`}>
              <span className="mono adb-at">{c.file}:{c.line}</span><span className="mono adb-text">{c.text}</span><span className="small agp-needs">needs {c.needs}</span></button></li>)}</ul>
          </>}
          {!m.shown && !m.hand.length && (calls || !m.calls.length) && <p className="small muted">No line of the program was found that points the VIC at {many ? 'them' : 'it'} there: the lines under <i>How the VIC and $01 are set</i> do.</p>}
          {m.left.length > 0 && <p className="small warn-text" aria-label="Left in the old bank">The VIC shows one bank at a time, and {m.left.slice(0, 4).map(g => `${g.name ? `${g.name}, ` : ''}${KIND_SAID[g.kind]} at $${h4(g.at)}`).join('; ')}{m.left.length > 4 ? `; and ${m.left.length - 4} more` : ''} {m.left.length === 1 && m.left[0].kind !== 'sprite' ? 'stays' : 'stay'} in bank {now.start >> 14}. What is shown together with {many ? 'the sprites' : `the ${kind}`} has to be moved to bank {to! >> 14} too.</p>}
        </div>}
        {m?.problem && <p className="small warn-text" role="alert">{m.problem}.</p>}
      </div>
      <div className="modal-foot">
        <span className="muted small grow">{ready ? `Ctrl+Z in the editor moves ${many || m?.screen && to !== now.start ? 'them' : 'it'} back.` : ''}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!ready} onClick={() => { if (ready && m && to != null) onMove(m, to); }}>{to === now.start && screenTo != null ? 'Move its screen' : 'Move'}</button>
      </div>
    </Modal>
  );
}
