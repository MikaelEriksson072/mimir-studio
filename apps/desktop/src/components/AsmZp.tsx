/* The Assembler's Zero page (spec 10.7), a tab of the output under the code: the zero page's 256 bytes in a map of 16
 * rows, each coloured by who uses it on a C64 (the 6510, BASIC, the KERNAL, the KERNAL's tape and RS-232 routines,
 * nobody: asm-zp.ts), the bytes the program uses marked (written, or only read). A byte chosen says what it is and the
 * program's lines that use it; without one, the bytes the program uses, with a warning at the KERNAL's it writes, and
 * those free for it. */
import { useState } from 'react';
import { ZERO_PAGE, ZP_OWNER_TEXT, type ZpMap, type ZpOwner, type ZpUse } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

const h2 = (n: number) => n.toString(16).padStart(2, '0');
const OWNER_LABEL: Record<ZpOwner, string> = { cpu: '6510', basic: 'BASIC', kernal: 'KERNAL', tape: 'Tape, RS-232', free: 'Free' };

/** a list of addresses as ranges: $02, $fb-$fe */
const ranges = (xs: number[]): string => {
  const out: string[] = [];
  for (let i = 0; i < xs.length;) {
    let j = i;
    while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
    out.push(j > i ? `$${h2(xs[i])}-$${h2(xs[j])}` : `$${h2(xs[i])}`);
    i = j + 1;
  }
  return out.join(', ');
};

function UseLines({ u, onGo }: { u: ZpUse; onGo: (file: string, line: number) => void }) {
  return <span className="zp-lines">{u.lines.slice(0, 12).map((l, i) => (
    <button key={i} className="linkish mono" onClick={() => onGo(l.file, l.line)} title={`${l.how === 'pointer' ? 'A pointer read' : l.how === 'rmw' ? 'Read and written' : l.how === 'write' ? 'Written' : 'Read'}${l.indexed ? ' (indexed)' : ''} at ${l.file} line ${l.line}`}>{l.file}:{l.line}</button>))}{u.lines.length > 12 ? ` +${u.lines.length - 12}` : ''}</span>;
}

export function ZeroPagePane({ map, onGo }: { map: ZpMap | null; onGo: (file: string, line: number) => void }) {
  const [sel, setSel] = useState<number | null>(null);
  if (!map) return <section className="scr-pane" aria-label="Zero page"><p className="muted small asm-out-p">The zero page map shows once the program assembles in Mimir.</p></section>;
  const used = new Map(map.used.map(u => [u.addr, u]));
  const count = (o: ZpOwner) => map.used.filter(u => ZERO_PAGE[u.addr].owner === o).length;
  const tip = (a: number) => {
    const z = ZERO_PAGE[a], u = used.get(a);
    return `$${h2(a)}${z.name ? ` ${z.name}` : ''}: ${z.desc}${u ? `\nThe program: ${u.names.length ? `${u.names.join(', ')}, ` : ''}${u.writes ? 'written' : 'read'}${u.pointer ? ', a pointer' : ''} (${u.lines.length} line${u.lines.length === 1 ? '' : 's'})` : ''}`;
  };
  const s = sel != null ? ZERO_PAGE[sel] : null, su = sel != null ? used.get(sel) : undefined;
  const byOwner = (o: ZpOwner) => map.free.filter(f => f.owner === o).map(f => f.addr);
  return (
    <section className="scr-pane asm-zp" aria-label="Zero page">
      <div className="scr-pane-bar">
        <span className="small" role="status">The program uses {map.used.length} byte{map.used.length === 1 ? '' : 's'} of the zero page{map.used.length ? `: ${(['free', 'tape', 'basic', 'kernal', 'cpu'] as ZpOwner[]).filter(o => count(o)).map(o => `${count(o)} ${o === 'free' ? 'free' : `${OWNER_LABEL[o]}'s`}`).join(', ')}` : ''}</span>
        <span className="grow" />
        <span className="zp-legend small">{(['free', 'tape', 'basic', 'kernal', 'cpu'] as ZpOwner[]).map(o => <span key={o}><i className={`zp-sw o-${o}`} />{OWNER_LABEL[o]}</span>)}<span><i className="zp-sw used" />The program&apos;s</span></span>
      </div>
      <div className="scr-pane-body asm-pane-scroll zp-body">
        <div className="zp-grid" role="grid" aria-label="The zero page">
          <div className="zp-row zp-head" role="row"><span />{Array.from({ length: 16 }, (_, c) => <span key={c} className="mono">{c.toString(16)}</span>)}</div>
          {Array.from({ length: 16 }, (_, r) => (
            <div key={r} className="zp-row" role="row">
              <span className="mono zp-rowh">${h2(r * 16)}</span>
              {Array.from({ length: 16 }, (_, c) => {
                const a = r * 16 + c, u = used.get(a);
                return <button key={c} role="gridcell" aria-label={`$${h2(a)}`} aria-selected={sel === a} title={tip(a)}
                  className={cx('zp-cell mono', `o-${ZERO_PAGE[a].owner}`, u && 'used', !!u?.writes && 'w', sel === a && 'on')}
                  onClick={() => setSel(sel === a ? null : a)}>{h2(a)}</button>;
              })}
            </div>))}
        </div>
        <div className="zp-side">
          {s ? <>
            <h4 className="asm-out-head mono">${h2(s.addr)}{s.name ? ` ${s.name}` : ''} <button className="linkish small" onClick={() => setSel(null)}>All the program&apos;s</button></h4>
            <p className="small asm-out-p">{s.desc[0].toUpperCase()}{s.desc.slice(1)}. {ZP_OWNER_TEXT[s.owner][0].toUpperCase()}{ZP_OWNER_TEXT[s.owner].slice(1)}.</p>
            {su ? <p className="small asm-out-p">The program {su.names.length ? <>calls it <span className="mono">{su.names.join(', ')}</span> and </> : ''}{su.writes && su.reads ? 'reads and writes' : su.writes ? 'writes' : 'reads'} it{su.pointer ? ' (a pointer, with the byte after it)' : ''}: <UseLines u={su} onGo={onGo} /></p>
              : <p className="muted small asm-out-p">The program does not use it.</p>}
          </> : <>
            <h4 className="asm-out-head">The program&apos;s</h4>
            {!map.used.length ? <p className="muted small asm-out-p">No instruction of the program uses the zero page.</p>
              : <ul className="zp-used" aria-label="The bytes the program uses">{map.used.map(u => {
                const z = ZERO_PAGE[u.addr], risky = u.writes > 0 && (z.owner === 'kernal' || z.owner === 'cpu');
                return <li key={u.addr} className={cx(risky && 'warn')}>
                  <button className="linkish mono" onClick={() => setSel(u.addr)}>${h2(u.addr)}</button>
                  {u.names.length > 0 && <span className="mono">{u.names.join(', ')}</span>}
                  <span className={cx('zp-owner', `o-${z.owner}`)} title={ZP_OWNER_TEXT[z.owner]}>{z.name || OWNER_LABEL[z.owner]}</span>
                  {risky && z.owner === 'kernal' && <span className="zp-warn small" title="The KERNAL uses this byte: with its IRQ or its I/O routines running they change it too, and what the program wrote there changes what they do"><Icon name="warn" size={12} />the KERNAL&apos;s</span>}
                  <UseLines u={u} onGo={onGo} />
                </li>;
              })}</ul>}
            <h4 className="asm-out-head">Free for it</h4>
            <p className="small asm-out-p"><b>Free:</b> <span className="mono">{ranges(byOwner('free')) || 'none left'}</span></p>
            <p className="small asm-out-p muted"><b>Without tape and RS-232:</b> <span className="mono">{ranges(byOwner('tape'))}</span></p>
            <p className="small asm-out-p muted"><b>Without BASIC:</b> <span className="mono">{ranges(byOwner('basic'))}</span></p>
            <p className="muted small asm-out-p">Where a name is given an address (.label name = …), the editor suggests these.</p>
          </>}
        </div>
      </div>
    </section>
  );
}
