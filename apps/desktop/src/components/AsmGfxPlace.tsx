/* The place in memory sprites, a charset, a bitmap or a screen are put at (spec 10.7, Flytta grafiken): the map of the C64's
 * memory (MemoryMap) with the VIC's banks and where it can show them from, the address, the free places, and how $dd00,
 * $d018, the sprites' pointers and $01 are set for the place chosen, as a table and as lines to copy. In the dialog that
 * moves a block (AsmMoveGfx) and in Insert block's Insert at… (AsmInsertAt). A picture's screen can be put where the VIC
 * reads it too, and the lines that copy its colours (and its screen, when it is left) are here to copy. */
import { useEffect, useMemo, useState } from 'react';
import { ASM_GFX_RULE, asmGfxRooms, asmPictureCode, asmPictureScreen, asmVicCode, asmVicSetup, h4, type Addr, type AsmGfxKind, type AsmMemoryPart, type AsmPicture, type ScriptLang, type SidSpan } from '@mimir/core';
import { GFX_KEYS, GFX_THE, gfxPlaceAt, gfxSpot, gfxStep, UNDER_SAID, vicRows, vicWithText } from '../lib/gfx-place';
import { Icon } from '../lib/icons';
import { kindStyle } from '../lib/kindcolor';
import { placeOf, spanText } from '../lib/music-move';
import { cx, fmtBytes } from '../lib/util';
import { MemoryMap } from './MemoryMap';

export interface AsmGfxPlaceProps {
  kind: AsmGfxKind; size: number; mc: boolean | null; lang: ScriptLang;
  /** how many of its bytes the VIC reads (none said: all) */
  vic?: number;
  /** the address as it is typed */
  text: string; onText: (t: string) => void;
  /** what the program has in memory, but the block; the VIC banks it selects */
  parts: readonly AsmMemoryPart[]; shown: readonly number[];
  /** where the block is now (null: it is not in the program yet) */
  now: SidSpan | null;
  /** the picture it is of: its screen and its colours (null: none), and whether the screen is put where the VIC reads it */
  pic?: AsmPicture | null; own?: boolean; onOwn?: (on: boolean) => void;
}

export function AsmGfxPlace({ kind, size, vic = size, mc, lang, text, onText, parts, shown, now, pic = null, own = false, onOwn }: AsmGfxPlaceProps) {
  const to = placeOf(text), rooms = useMemo(() => asmGfxRooms(kind, size, parts, vic), [kind, size, parts, vic]);
  const spot = useMemo(() => (to != null ? gfxSpot(kind, size, to, parts, vic) : null), [kind, size, to, parts, vic]), moving = !now || to !== now.start, bad = !!spot?.problem;
  const put = (a: Addr) => onText(`$${h4(a)}`), the = GFX_THE[kind], many = kind === 'sprite', the1 = the.replace('the ', '');
  const screen = to != null ? asmPictureScreen(pic, size, to, parts) : null, alone = !!pic?.screen && own && !!screen && !screen.there && screen.to != null;
  return (
    <div className="agp"><div className="agp-in" style={kindStyle(kind)}>
      <div className="amp" style={kindStyle(kind)}>
      <MemoryMap what={the} kind={kind} grid={ASM_GFX_RULE[kind].align} parts={parts} now={now} spot={spot && moving ? spot.area : null} bad={bad} value={to} keys={GFX_KEYS[kind]}
        vic={{ bank: to == null ? null : to >> 14, shown, can: rooms }} onPick={a => put(gfxPlaceAt(kind, size, a))} onStep={(x, y) => { put(gfxStep(kind, size, to ?? now?.start ?? 0x2000, x, y)); }} />
      <div className="amp-choose">
        <label className="field"><span>Begin{many ? '' : 's'} at</span><input className={cx('mono', (to == null || (bad && moving)) && 'bad')} aria-label="Begins at" value={text} spellCheck={false} onChange={e => onText(e.target.value)} /></label>
        <div className="amp-rooms" role="group" aria-label="Free places the VIC can show it from">
          <span className="amp-rooms-head">{rooms.length ? `Free places the VIC can show ${many ? 'them' : 'it'} from` : `The program leaves no free place the VIC can show ${many ? 'them' : 'it'} from`}</span>
          {rooms.map(r => <button key={r.start} type="button" className={cx('amp-room', moving && !bad && spot && spot.area.start >= r.start && spot.area.start < r.end && 'on')} onClick={() => put(r.to)}
            title={`Free: ${spanText(r)}, in VIC bank ${r.bank}${shown.includes(r.bank) ? ', which the program shows now' : ''}${r.under === 'ram' ? '' : `, ${UNDER_SAID[r.under]}`}. ${the[0].toUpperCase()}${the.slice(1)} begin${many ? '' : 's'} at $${h4(r.to)} there`}>
            <span className="mono">{spanText(r)}</span><small>{fmtBytes(r.end - r.start)} · <span className={cx(shown.includes(r.bank) && 'amp-room-shown')}>bank {r.bank}</span>{r.under === 'ram' ? '' : ` · ${UNDER_SAID[r.under]}`}</small></button>)}
        </div>
      </div>
      <div className="amp-status" role="status" aria-label="What the place is">
        {to == null ? <p className="amp-say warn"><Icon name="warn" size={14} />An address: $0400 to $ffff.</p>
          : !moving ? <>
            <p className="amp-say muted">{many ? 'They are' : 'It is'} at ${h4(to)} now. {alone ? `It can stay there: its screen is put at $${h4(screen!.to!)}. Or choose another place.` : <>Choose where {many ? 'they are' : 'it is'} to be.</>}</p>
            {spot?.problem && <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>}
          </>
          : spot?.problem ? <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>
          : <p className="amp-say ok"><Icon name="check" size={14} />Nothing of the program is there, and the VIC can show {many ? 'them' : `the ${the1}`} from it: ${h4(to)}–${h4(spot!.area.end - 1)}, VIC bank {to >> 14}.</p>}
        {spot && !spot.problem && spot.notes.map(n => <p key={n} className="amp-say warn"><Icon name="warn" size={14} />{n}</p>)}
      </div>
      </div>
      {to != null && spot && (!bad || !moving) ? <AsmVicTable kind={kind} size={size} seen={vic} at={to} mc={mc} lang={lang} parts={parts} shown={shown} pic={pic} own={own} onOwn={onOwn} inserts={!now} />
        : <section className="agp-vic" aria-label="How the VIC is set there"><div className="sec-sub">How the VIC and $01 are set</div><p className="muted small">Choose a place that is free, and the registers for it are here.</p></section>}
    </div></div>
  );
}

/** How the VIC and $01 are set to show a block at `at`: a register a row, for what it is shown with, and the lines */
function AsmVicTable({ kind, size, seen, at, mc, lang, parts, shown, pic, own, onOwn, inserts }: { kind: AsmGfxKind; size: number; seen: number; at: Addr; mc: boolean | null; lang: ScriptLang; parts: readonly AsmMemoryPart[]; shown: readonly number[]; pic: AsmPicture | null; own: boolean; onOwn?: (on: boolean) => void; inserts: boolean }) {
  // (the picture's own screen first, where it will be: it is what the picture is shown with)
  const screen = useMemo(() => asmPictureScreen(pic, size, at, parts), [pic, size, at, parts]), mine = screen?.to ?? null, name = pic?.screen?.name ?? '';
  const s = useMemo(() => asmVicSetup(kind, size, at, mine == null ? parts : [{ kind: 'screen', start: mine, end: mine + 1000, name }, ...parts], mc, seen), [kind, size, at, parts, mc, seen, mine, name]), [pick, setPick] = useState(0);
  // (another bank has other screens)
  useEffect(() => setPick(0), [s.bank, kind]);
  const w = s.with[pick] ?? s.with[0] ?? null, code = asmVicCode(s, w, lang);
  // what the program has to do as it runs: the colours, and the screen when it is left where it is
  const moves = pic ? asmPictureCode(pic, screen && !screen.there && !own && w?.at === mine ? mine : null, lang) : null;
  return (<>
    <section className="agp-vic" aria-label="How the VIC is set there">
      <div className="sec-sub">How the VIC and $01 are set for ${h4(at)}</div>
      {s.with.length > 1 && <div className="agp-with" role="radiogroup" aria-label="Shown with">
        <span className="muted small">Shown with</span>
        {s.with.slice(0, 8).map((x, i) => <button key={`${x.as}${x.at}`} type="button" role="radio" aria-checked={x === w} className={cx('amp-room', x === w && 'on')} onClick={() => setPick(i)}>{vicWithText(x)}</button>)}
      </div>}
      {!w && <p className="small warn-text">VIC bank {s.bank} has no room for a {kind === 'screen' ? 'charset' : 'screen'}, which has to be in the same bank.</p>}
      {pic?.screen && screen && !screen.there && (screen.to == null ? <p className="small warn-text">VIC bank {s.bank} has no room for its screen, <span className="mono">{name}</span>: choose another place.</p>
        : <div className="agp-own">
          <label className="check"><input type="checkbox" checked={own} onChange={e => onOwn?.(e.target.checked)} /><span>Put its screen, <span className="mono">{name}</span>, at <b className="mono">${h4(screen.to)}</b></span></label>
          <p className="muted small">{inserts ? 'Right after the block' : `At $${h4(pic.screen.at)}, where it is now,`} the VIC cannot show it with {GFX_THE[kind]}. {own ? <>It gets a <span className="mono">* =</span> of its own, and the program has nothing to copy.</> : 'Left there, the program has to copy it: the lines under the map do.'}</p>
        </div>)}
      {w?.kind === 'free' && <p className="muted small">The program has no {w.as} in VIC bank {s.bank}, where one has to be too: ${h4(w.at)} is free for it.</p>}
      <div className="agp-cols">
        <table className="agp-regs"><tbody>
          {vicRows(s, w, shown).map(r => <tr key={r.reg}><th scope="row" className="mono">{r.reg}</th><td className="mono agp-val">{r.value}</td><td className="mono agp-bits">{r.bits}</td><td>{r.said}.</td></tr>)}
        </tbody></table>
        <div className="agp-code">
          <pre className="mono small" aria-label="The lines that set it">{code.replace(/^ {8}/gm, '').trimEnd()}</pre>
          <CopyLines code={code} label="Copy the lines" title="Copy the lines that set the VIC so, to put in the program where it starts showing it" />
        </div>
      </div>
    </section>
      {moves && (moves.code || moves.problem) && <section className="agp-code agp-moves" aria-label="The picture's colours">
        <div className="sec-sub">{movesWhat(moves.code, pic!, screen != null && !screen.there && !own && w?.at === mine)}</div>
        {moves.problem && <p className="small warn-text">{moves.problem}.</p>}
        {moves.code && <>
          <pre className="mono small" aria-label="The lines that copy the colours">{moves.code.trimEnd()}</pre>
          <div className="agp-copies">
            <CopyLines code={moves.code} label="Copy these lines" title="Copy the lines that put the picture's colours where the VIC has them, to run once before it is shown" />
            <CopyLines code={code + moves.code} label="Copy all of it" title="Copy the lines that set the VIC and these after them: all the program needs to show the picture" />
          </div>
        </>}
      </section>}
  </>);
}
/** what the picture's lines do, over them */
function movesWhat(code: string, p: AsmPicture, screen: boolean): string {
  const what = [...(p.bgs.length ? ['the background'] : []), ...(p.colors && code.includes('$d800') ? ['the colours'] : []), ...(screen && p.screen && code.includes(p.screen.name) ? ['the screen'] : [])];
  return `The lines that set ${what.length > 1 ? `${what.slice(0, -1).join(', ')} and ${what.at(-1)}` : what[0] ?? 'the colours'}`;
}
/** a button that copies lines, and says so for a moment */
function CopyLines({ code, label, title }: { code: string; label: string; title: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(t); }, [copied]);
  return <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))} title={title}><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : label}</button>;
}
