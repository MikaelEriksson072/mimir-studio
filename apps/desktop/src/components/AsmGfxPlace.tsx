/* The place in memory sprites, a charset, a bitmap or a screen are put at (spec 10.7, Flytta grafiken): the map of the C64's
 * memory (MemoryMap) with the VIC's banks and where it can show them from, the address, the free places, and how $dd00,
 * $d018, the sprites' pointers and $01 are set for the place chosen, as a table and as lines to copy. In the dialog that
 * moves a block (AsmMoveGfx) and in Insert block's Insert at… (AsmInsertAt). */
import { useEffect, useMemo, useState } from 'react';
import { ASM_GFX_RULE, asmGfxRooms, asmVicCode, asmVicSetup, h4, type Addr, type AsmGfxKind, type AsmMemoryPart, type ScriptLang, type SidSpan } from '@mimir/core';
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
}

export function AsmGfxPlace({ kind, size, vic = size, mc, lang, text, onText, parts, shown, now }: AsmGfxPlaceProps) {
  const to = placeOf(text), rooms = useMemo(() => asmGfxRooms(kind, size, parts, vic), [kind, size, parts, vic]);
  const spot = useMemo(() => (to != null ? gfxSpot(kind, size, to, parts, vic) : null), [kind, size, to, parts, vic]), moving = !now || to !== now.start, bad = !!spot?.problem;
  const put = (a: Addr) => onText(`$${h4(a)}`), the = GFX_THE[kind], many = kind === 'sprite', the1 = the.replace('the ', '');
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
            <p className="amp-say muted">{many ? 'They are' : 'It is'} at ${h4(to)} now. Choose where {many ? 'they are' : 'it is'} to be.</p>
            {spot?.problem && <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>}
          </>
          : spot?.problem ? <p className="amp-say warn"><Icon name="warn" size={14} />{spot.problem}.</p>
          : <p className="amp-say ok"><Icon name="check" size={14} />Nothing of the program is there, and the VIC can show {many ? 'them' : `the ${the1}`} from it: ${h4(to)}–${h4(spot!.area.end - 1)}, VIC bank {to >> 14}.</p>}
        {spot && !spot.problem && spot.notes.map(n => <p key={n} className="amp-say warn"><Icon name="warn" size={14} />{n}</p>)}
      </div>
      </div>
      {to != null && spot && (!bad || !moving) ? <AsmVicTable kind={kind} size={size} seen={vic} at={to} mc={mc} lang={lang} parts={parts} shown={shown} />
        : <section className="agp-vic" aria-label="How the VIC is set there"><div className="sec-sub">How the VIC and $01 are set</div><p className="muted small">Choose a place that is free, and the registers for it are here.</p></section>}
    </div></div>
  );
}

/** How the VIC and $01 are set to show a block at `at`: a register a row, for what it is shown with, and the lines */
function AsmVicTable({ kind, size, seen, at, mc, lang, parts, shown }: { kind: AsmGfxKind; size: number; seen: number; at: Addr; mc: boolean | null; lang: ScriptLang; parts: readonly AsmMemoryPart[]; shown: readonly number[] }) {
  const s = useMemo(() => asmVicSetup(kind, size, at, parts, mc, seen), [kind, size, at, parts, mc, seen]), [pick, setPick] = useState(0), [copied, setCopied] = useState(false);
  // (another bank has other screens)
  useEffect(() => setPick(0), [s.bank, kind]);
  const w = s.with[pick] ?? s.with[0] ?? null, code = asmVicCode(s, w, lang);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1600); return () => clearTimeout(t); }, [copied]);
  return (
    <section className="agp-vic" aria-label="How the VIC is set there">
      <div className="sec-sub">How the VIC and $01 are set for ${h4(at)}</div>
      {s.with.length > 1 && <div className="agp-with" role="radiogroup" aria-label="Shown with">
        <span className="muted small">Shown with</span>
        {s.with.slice(0, 8).map((x, i) => <button key={`${x.as}${x.at}`} type="button" role="radio" aria-checked={x === w} className={cx('amp-room', x === w && 'on')} onClick={() => setPick(i)}>{vicWithText(x)}</button>)}
      </div>}
      {!w && <p className="small warn-text">VIC bank {s.bank} has no room for a {kind === 'screen' ? 'charset' : 'screen'}, which has to be in the same bank.</p>}
      {w?.kind === 'free' && <p className="muted small">The program has no {w.as} in VIC bank {s.bank}, where one has to be too: ${h4(w.at)} is free for it.</p>}
      <div className="agp-cols">
        <table className="agp-regs"><tbody>
          {vicRows(s, w, shown).map(r => <tr key={r.reg}><th scope="row" className="mono">{r.reg}</th><td className="mono agp-val">{r.value}</td><td className="mono agp-bits">{r.bits}</td><td>{r.said}.</td></tr>)}
        </tbody></table>
        <div className="agp-code">
          <pre className="mono small" aria-label="The lines that set it">{code.replace(/^ {8}/gm, '').trimEnd()}</pre>
          <button type="button" className="btn small" onClick={() => void navigator.clipboard.writeText(code).then(() => setCopied(true))} title="Copy the lines that set the VIC so, to put in the program where it starts showing it"><Icon name={copied ? 'check' : 'copy'} size={13} />{copied ? 'Copied' : 'Copy the lines'}</button>
        </div>
      </div>
    </section>
  );
}
