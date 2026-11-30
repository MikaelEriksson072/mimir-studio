/* What an address of the hardware is (spec 14.3), in a box over the listing when the pointer rests on an operand that
 * names one: an I/O register (the 6510 port's, the VIC-II's, the SID's or a CIA's) and what each of its bits controls,
 * a vector (the KERNAL's at $0314-$0333, BASIC's at $0300-$030b, $0311 and $a000, the 6510's at $fffa-$ffff), or a
 * routine of the KERNAL or BASIC with what it is called with and gives back. On a store's operand also what the store writes there, on a call's the registers it is made with. The
 * Monaco editors say the same in their hover (monaco/providers.ts). */
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { bitsText, cyclesWords, fieldValue, flagStrip, h2, hwHead, hwInfo, MODE_NAMES, regValue, routineCall, vectorWritten, type HwContext, type HwInfo, type InstructionInfo } from '@mimir/core';

/** the register, a table of its bits and what each controls, and with `value` what each is in it */
function RegisterRows({ info, value }: { info: Extract<HwInfo, { kind: 'register' }>; value: number | null }) {
  const r = info.r, known = value != null;
  return <>
    {known && <p className="hw-card-value">Written here: <b className="mono">${h2(value)}</b> = <span className="mono">%{value.toString(2).padStart(8, '0')}</span> ({value}){r.summary ? `, ${r.summary(value)}` : ''}</p>}
    {r.bits.length > 0 && <table>
      <thead><tr><th>Bit</th><th>Name</th><th>What it controls</th>{known && <th>Here</th>}</tr></thead>
      <tbody>{r.bits.map(b => <tr key={b.hi}>
        <td className="mono">{bitsText(b)}</td><td className="mono">{b.name || '–'}</td><td>{b.desc}</td>{known && <td className="mono hw-card-here">{fieldValue(b, value).text}</td>}
      </tr>)}</tbody>
    </table>}
    {r.notes.map((n, i) => <p key={i} className="hw-card-note">{n}</p>)}
  </>;
}

/** What the hardware address is: a register bit by bit, a vector, a routine with what it is called with and gives back;
 *  `ctx` what the instructions before the line say (a store's load, a call's registers). */
export function HwCard({ info, ctx }: { info: HwInfo; ctx: HwContext }) {
  const { head, lines } = hwHead(info);
  return <div className="hw-card">
    <div className="hw-card-head">{head}</div>
    {lines.map((l, i) => <p key={i}>{l}</p>)}
    {info.kind === 'register' && <RegisterRows info={info} value={ctx.load?.imm ?? null} />}
    {info.kind === 'vector' && <>
      {ctx.load?.imm != null && <p className="hw-card-value">Written here: <b className="mono">{vectorWritten(info, ctx.load)}</b></p>}
      {info.notes.map((n, i) => <p key={i} className="hw-card-note">{n}</p>)}
    </>}
    {info.kind === 'routine' && (() => {
      const regs = ctx.regs ?? null, known = !!regs && info.inputs.some(x => !!regValue(x.reg, regs)), call = routineCall(info);
      return <>
        {call && <p className="mono">Call: {call}</p>}
        {info.inputs.length ? <table aria-label="Call with">
          <thead><tr><th>Call with</th><th />{known && <th>Here</th>}</tr></thead>
          <tbody>{info.inputs.map(x => <tr key={x.reg}><td className="mono">{x.reg}</td><td>{x.desc}</td>{known && <td className="mono hw-card-here">{regValue(x.reg, regs!) ?? '?'}</td>}</tr>)}</tbody>
        </table> : <p className="hw-card-note">It takes nothing in its registers.</p>}
        {info.outputs.length > 0 && <table aria-label="Gives back">
          <thead><tr><th>Gives back</th><th /></tr></thead>
          <tbody>{info.outputs.map(x => <tr key={x.reg}><td className="mono">{x.reg}</td><td>{x.desc}</td></tr>)}</tbody>
        </table>}
        <p>Changes: {info.changes || 'no register'}{info.first ? <><br />Call first: {info.first}</> : null}{info.errors ? <><br />Errors: {info.errors}</> : null}</p>
        {info.notes.map((n, i) => <p key={i} className="hw-card-note">{n}</p>)}
      </>;
    })()}
  </div>;
}

/** What an instruction is and does (spec 7.2), as the Monaco hover says it: its name, opcode, mode, bytes and cycles,
 *  what it does, the flags it changes (each with how) and reads, its notes; `word` the mnemonic as the line writes it. */
export function InstructionCard({ info, word }: { info: InstructionInfo; word: string }) {
  return <div className="hw-card ins-card">
    <div className="hw-card-head">{word.toLowerCase()} — {info.name}{info.also.length ? `, also called ${info.also.join(', ').toLowerCase()}` : ''}</div>
    {info.op != null && info.mode && info.cycles && <p className="mono">${h2(info.op)} {MODE_NAMES[info.mode]} · {info.bytes} byte{info.bytes === 1 ? '' : 's'} · cycles {cyclesWords(info.cycles, info.cyclesKnown)}</p>}
    <p>{info.does[0].toUpperCase()}{info.does.slice(1)}.</p>
    {info.formula && <p className="mono hw-card-value">{info.formula}</p>}
    {info.flags.length ? <table aria-label="Flags">
      <thead><tr><th>Flags</th><th className="mono">{flagStrip(info)}</th></tr></thead>
      <tbody>{info.flags.map(f => <tr key={f.flag}><td className="mono">{f.flag}</td><td>{f.how}</td></tr>)}</tbody>
    </table> : <p>Flags: none change</p>}
    {info.reads.length > 0 && <p>Reads: <span className="mono">{info.reads.join(' ')}</span></p>}
    {info.notes.map((n, i) => <p key={i} className="hw-card-note">{n}</p>)}
    {info.unstable && <p className="hw-card-note">Unstable: {info.unstable}.</p>}
  </div>;
}

/** the box, under the text it is about (over it where the window ends there), inside the window */
function TipBox({ rect, children }: { rect: DOMRect; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight, W = window.innerWidth, H = window.innerHeight;
    const below = rect.bottom + 4, above = rect.top - h - 4;
    setPos({ left: Math.max(8, Math.min(rect.left, W - w - 8)), top: below + h <= H - 8 || above < 8 ? Math.max(8, Math.min(below, H - h - 8)) : above });
  }, [rect]);
  return <div ref={ref} className="hw-tip" role="tooltip" style={pos ?? { left: -9999, top: 0 }}>{children}</div>;
}

/** An operand's text that shows the card of the hardware address `addr` (hwInfo) when the pointer rests on it (400 ms);
 *  a click, a key, the wheel or the pointer leaving closes it. `ctx`: what the line's instructions before it say. */
export function HwHover({ addr, ctx, className, onClick, children }: { addr: number; ctx?: () => HwContext; className?: string; onClick?: (e: ReactMouseEvent) => void; children: ReactNode }) {
  const info = hwInfo(addr);
  return <HoverCard className={className} onClick={onClick} card={() => { const c = ctx?.() ?? {}; return info ? <HwCard info={info} ctx={c} /> : null; }}>{children}</HoverCard>;
}

/** Text that shows the box `card` gives (worked out when it opens; null: none) when the pointer rests on it (400 ms), as
 *  the hardware's: a click, a key, the wheel or the pointer leaving closes it; Ctrl held shows the listing's peek instead. */
export function HoverCard({ card, className, onClick, children }: { card: () => ReactNode; className?: string; onClick?: (e: ReactMouseEvent) => void; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null), timer = useRef<number | undefined>(undefined);
  const [open, setOpen] = useState<{ rect: DOMRect; card: ReactNode } | null>(null);
  const close = () => { clearTimeout(timer.current); setOpen(null); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const off = () => close();
    for (const k of ['wheel', 'mousedown', 'keydown'] as const) window.addEventListener(k, off, true);
    window.addEventListener('blur', off);
    return () => { for (const k of ['wheel', 'mousedown', 'keydown'] as const) window.removeEventListener(k, off, true); window.removeEventListener('blur', off); };
  }, [open]);
  return <>
    <span ref={ref} className={className} onClick={onClick}
      onMouseEnter={e => {
        clearTimeout(timer.current);
        // (Ctrl held: the listing's peek box is shown instead)
        if (e.ctrlKey || e.buttons) return;
        timer.current = window.setTimeout(() => {
          const el = ref.current; if (!el?.isConnected) return;
          const c = card();
          if (c) setOpen({ rect: el.getBoundingClientRect(), card: c });
        }, 400);
      }}
      onMouseLeave={close}>{children}</span>
    {open && createPortal(<TipBox rect={open.rect}>{open.card}</TipBox>, document.body)}
  </>;
}
