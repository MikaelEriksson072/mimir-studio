/* The Cheats tab (spec 13.2d): the mode for finding cheats in a game, with the methods trainer makers and freezer
 * cartridges use. The game runs in Mimir's debugger (the whole C64, its screen beside this), and here are:
 *  - the search of its memory, a freezer's trainer finder: search as the number on the screen changes, until the byte
 *    that holds it is left;
 *  - the code that writes a byte: the instructions seen writing it in the run and the ones the code read has, each with
 *    what can be written over it so that the count stays;
 *  - the counts found by reading the code alone, the ones that look like lives first, and the collision reads;
 *  - the project's cheats: switched on and off in the run, copied as POKEs, made patches of the files.
 * Without a run the listing's code is scanned as the files have it. */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { CHEAT_TESTS, cheatCode, cheatFollowsRam, cheatFreezes, cheatHitBytes, cheatHitHi, cheatHitLo, cheatHitNumber, cheatHitPokes, cheatHitValue, cheatKeep, cheatKeep16, cheatName, cheatOffers, cheatRuns, cheatScan, cheatState, cheatsText, cheatTestOf, cheatTestText, cheatWriters, h2, h4,
  type Addr, type AnalysisResult, type Cheat, type CheatHit, type CheatOffer, type CheatPoke, type CheatTestHow } from '@mimir/core';
import { cheatRunReset, cheatRunSize, cheatWatchNow, cheatWrites, CHEAT_WATCH_MOST, useCheatRun, type CheatPair } from '../lib/cheatrun';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { DebugValue } from './ScriptDebug';
import { markDebugScreen, showDebugScreen, useDebugSlowTick, type ReasmDebugger } from './ReasmDebug';

/** how many of the bytes a search has left are listed, and how many of the counts a scan found */
const HITS_SHOWN = 200, COUNTS_SHOWN = 80;

export interface CheatsHost {
  g: ReasmDebugger;
  A: Pick<AnalysisResult, 'mem' | 'insLen' | 'owner'>;
  cheats: readonly Cheat[];
  /** the program can be started (it has files, and is not an Assembler project) */
  canStart: boolean;
  /** an address in words: the program's name for it (`lives`), else `$0a00` */
  nameOf: (a: Addr) => string;
  newId: () => string;
  /** the project's cheats changed (one step of the undo history, named `label`) */
  onCheats: (label: string, next: (list: Cheat[]) => Cheat[]) => void;
  /** Debug started for the game: the whole run goes on at once, its screen beside the tab */
  onStart: () => void;
  onNavigate: (a: Addr) => void;
  onMemory: (a: Addr) => void;
  onCopy: (text: string, what: string) => void;
  /** the cheat written into the files as patches (it is then no cheat of the list) */
  onPatch: (c: Cheat) => void;
}

const adr = (a: Addr) => `$${h4(a)}`;
const sameBytes = (a: readonly CheatPoke[], b: readonly CheatPoke[]) => a.length === b.length && a.every((p, i) => p.at === b[i].at && p.value === b[i].value);
/** what the search left, as a byte or a pair of them: its addresses, a value of it in hex, and the number a value is
 *  (BCD as its digits) */
type Kept = Pick<CheatHit, 'addr' | 'size' | 'hiFirst' | 'bcd'>;
const span = (h: Kept) => (h.size === 2 ? `${adr(h.addr)}-${adr(h.addr + 1)}` : adr(h.addr));
const hex = (h: Kept, v: number) => (h.size === 2 ? h4(v) : h2(v));
const num = (h: Kept, v: number) => { const x = cheatHitNumber(h, v); return x < 0 ? v : x; };
const pairOf = (h: Kept): CheatPair | null => (h.size === 2 ? { lo: cheatHitLo(h), hi: cheatHitHi(h) } : null);
/** a value typed for a field that shows hex: hex digits are hex without the $ too */
const hexTyped = (t: string, digits: number) => (new RegExp(`^[0-9a-f]{1,${digits}}$`, 'i').test(t.trim()) ? `$${t.trim()}` : t);

export function CheatsView({ g, A, cheats, canStart, nameOf, newId, onCheats, onStart, onNavigate, onMemory, onCopy, onPatch }: CheatsHost) {
  // (drawn again as the run goes on: the values of the bytes listed)
  useDebugSlowTick();
  const { search, size, sel, pair, how, value, code, scan, from, n } = useCheatRun();
  const [bad, setBad] = useState<string | null>(null);
  const [at, setAt] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; text: string } | null>(null);
  const [maybeOpen, setMaybeOpen] = useState(false);
  const machine = g.d?.m ?? null;
  // the memory read: the run's as it is this moment, else the files' as the listing has them
  const live = g.on ? g.ram() : null, mem = live ?? A.mem;
  const peek = (a: Addr) => mem[a & 0xffff] ?? 0;
  /* The game's own code: what a cheat that is on has written over an instruction is read as it was. A count stays in
     the lists with its cheat on (the scan, the instructions that write a byte and what can be written over them),
     and another recipe for the same instruction is made from the game's bytes, not from the cheat's. */
  const under = useMemo(() => {
    const u = new Map<Addr, { value: number; was: number }>(), starts = new Set<Addr>();
    for (const c of cheats) if (!c.off) { for (const p of c.pokes) if (p.was != null) u.set(p.at, { value: p.value, was: p.was }); for (const r of cheatRuns(c)) starts.add(r.start); }
    return { u, starts };
  }, [cheats]);
  const ownOf = (m: ArrayLike<number>) => (a: Addr) => { const v = m[a & 0xffff] ?? 0, w = under.u.get(a & 0xffff); return w && w.value === v ? w.was : v; };
  const own = ownOf(mem);
  const named = (a: Addr) => { const t = nameOf(a); return t.startsWith('$') ? adr(a) : `${t} (${adr(a)})`; };
  const short = (a: Addr) => { const t = nameOf(a); return t.startsWith('$') ? adr(a) : t; };

  /** the code read again (the instructions that ran and where they lead; the listing's where memory still has them),
   *  and scanned for counts and collision reads */
  const readCode = () => {
    const seeds: number[] = [], ram = g.on ? g.ram() : null, m = ram ?? A.mem, pk = ownOf(m);
    const top = Math.min(0x10000, A.insLen.length);
    if (ram) {
      const cover = g.cover();
      // (what ran inside a cheat's bytes is the cheat's code: the game's instruction starts where the cheat does)
      if (cover) for (let a = 0; a < 0x10000; a++) if ((cover[a] & 0x100) && (cover[a] & 0xff) === ram[a] && (!under.u.has(a) || under.starts.has(a))) seeds.push(a);
      for (let a = 0; a < top; a++) { const len = A.insLen[a]; if (len && A.owner[a] >= 0) { let same = true; for (let i = 0; i < len; i++) if (pk(a + i) !== A.mem[a + i]) same = false; if (same) seeds.push(a); } }
    } else for (let a = 0; a < top; a++) if (A.insLen[a]) seeds.push(a);
    const c = cheatCode(pk, seeds, ram ? cheatFollowsRam : a => a < A.owner.length && A.owner[a] >= 0);
    useCheatRun.setState(s => ({ code: c, scan: cheatScan(pk, c), from: ram ? 'run' : 'listing', n: s.n + 1 }));
    return c;
  };
  // another run, or none: the search is as new, and the code is read from what there is now
  useEffect(() => {
    if (useCheatRun.getState().of !== machine || !useCheatRun.getState().code) { cheatRunReset(machine); readCode(); }
  }, [machine, A]); // eslint-disable-line react-hooks/exhaustive-deps
  // (a run that plays the game shows its screen, where the row is too narrow for the panel too)
  useEffect(() => { if (g.timed) showDebugScreen(); }, [g.timed]);

  const bump = () => useCheatRun.setState(s => ({ n: s.n + 1 }));
  /** the byte looked at; `p`: it is a byte of this value of two bytes */
  const select = (a: Addr | null, p: CheatPair | null = null) => { useCheatRun.setState({ sel: a, pair: p }); cheatWatchNow(); if (a != null) readCode(); };
  /** what the search left looked at: a byte, or the low byte of a pair */
  const pick = (h: Kept) => select(cheatHitLo(h), pairOf(h));
  const picked = (h: Kept) => (h.size === 2 ? !!pair && pair.lo === cheatHitLo(h) && pair.hi === cheatHitHi(h) : !pair && sel === h.addr);
  const tests = CHEAT_TESTS.filter(t => search.started || !t.after), test = cheatTestOf(tests.some(t => t.how === how) ? how : tests[0].how);
  /** the search is for values of 16 bits: pairs of bytes */
  const wideSearch = search.size === 2;
  const doSearch = () => {
    const ram = g.ram();
    if (!ram) return;
    let v: number | undefined;
    if (test.value) { const x = g.host.valueOf(value.trim()); if (x == null) { setBad(wideSearch ? 'The value is a number from 0 to 65535 (1000, $03e8) or a name of the program' : 'The value is a number (3, $03) or a name of the program'); return; } v = x; }
    const r = search.search(ram, { how: test.how, ...(v != null ? { value: v } : {}) });
    if (typeof r === 'string') { setBad(r); return; }
    setBad(null);
    // (after Any value the next search compares with it)
    const one = r === 1 ? search.list(1)[0] : null;
    useCheatRun.setState(s => ({ n: s.n + 1, how: test.how === 'any' ? 'down' : test.how, ...(one ? { sel: cheatHitLo(one), pair: pairOf(one) } : {}) }));
    cheatWatchNow();
    if (r === 1) readCode();
  };
  const undo = () => { if (search.undo()) { setBad(null); bump(); cheatWatchNow(); } };
  const again = () => { cheatRunReset(machine); readCode(); setBad(null); };

  /** a cheat into the project, switched on; one that writes the same bytes is switched on instead, and one that is on
   *  over the same addresses is switched off (its code comes back first) */
  const add = (name: string, pokes: readonly CheatPoke[], what?: string) => {
    if (!pokes.length) return;
    const same = cheats.find(c => sameBytes(c.pokes, pokes));
    if (same) { if (same.off) onCheats(`Cheat "${same.name}" on`, l => l.map(c => (c.id === same.id ? { ...c, off: undefined } : c))); return; }
    const hit = new Set(pokes.map(p => p.at)), unique = cheatName(cheats, name);
    onCheats(`Cheat "${unique}"`, l => [...l.map(c => (!c.off && c.pokes.some(p => hit.has(p.at)) ? { ...c, off: true } : c)), { id: newId(), name: unique, pokes: pokes.map(p => ({ ...p })), ...(what ? { how: what } : {}) }]);
  };
  const useOffer = (o: CheatOffer, a: Addr | null) => add(a != null ? `${o.title}: ${short(a)}` : o.title, o.pokes, `${adr(o.at)}: ${o.text}. ${o.why}`);
  const hold = (a: Addr, sites: readonly Addr[] | null) => {
    const c = code ?? readCode(), k = cheatKeep(own, c, a, sites, cheatWrites.of(a));
    if (!k) { g.host.toast(`No instruction is known to count ${adr(a)} down yet: play until it changes (the run notes what writes it), or hold it at a value with Freeze`, 'info'); return; }
    add(`Unlimited ${short(a)}`, k.pokes, k.how);
  };
  /** the same for a value of two bytes: what counts its low byte down, and its high one */
  const hold2 = (p: CheatPair) => {
    const c = code ?? readCode(), k = cheatKeep16(own, c, p.lo, p.hi, cheatWrites.of(p.lo), cheatWrites.of(p.hi));
    if (!k) { g.host.toast(`No instruction is known to count ${adr(p.lo)} or ${adr(p.hi)} down yet: play until the value changes (the run notes what writes it), or hold it with Freeze`, 'info'); return; }
    add(`Unlimited ${short(Math.min(p.lo, p.hi))}`, k.pokes, k.how);
  };
  /** a byte, or a pair of them, held at the value it has now */
  const freeze = (h: Kept) => {
    const v = cheatHitValue(h, peek);
    add(`${short(h.addr)} held at ${num(h, v)}`, cheatHitPokes(h, v), `${span(h)} is written back to the value each frame of the run: the game can still count it down for a moment`);
  };
  /** the value of two bytes looked at, as the search would have left it */
  const wide: Kept | null = pair ? { addr: Math.min(pair.lo, pair.hi), size: 2, ...(pair.hi < pair.lo ? { hiFirst: true as const } : {}) } : null;
  const looked: Kept | null = wide ?? (sel != null ? { addr: sel } : null);
  const setCheat = (id: string, label: string, f: (c: Cheat) => Cheat) => onCheats(label, l => l.map(c => (c.id === id ? f(c) : c)));

  const hits = useMemo(() => (search.started ? search.list(HITS_SHOWN) : []), [search, n]); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = sel != null ? cheatWrites.of(sel) : [];
  const writers = useMemo(() => (sel != null && code ? cheatWriters(own, code, sel, seen) : []), [sel, code, n, cheatWrites.n, mem, under]); // eslint-disable-line react-hooks/exhaustive-deps
  // (a store through an index that may reach the byte, not seen writing it: a real game has dozens of them near any
  // address, so they are listed only when asked for, or when nothing else is known)
  const known = writers.filter(w => !(w.indexed && w.ran == null)), maybe = writers.filter(w => w.indexed && w.ran == null);
  const listed = known.length && !maybeOpen ? known : writers;
  const stopOn = sel != null ? g.host.accessStops.find(s => s.start === sel && s.end === sel + 1 && s.on !== 'none') : undefined;
  const key = (e: React.KeyboardEvent) => e.stopPropagation();
  const sure = (o: CheatOffer) => (o.sure === 2 ? null : <span className="cheat-try" title="It may change what the code after it reads (a register or a flag): try it in the run">to be tried</span>);
  const offerBtn = (o: CheatOffer, a: Addr | null, i: number) => (
    <li key={i}>
      <button className="btn small" onClick={() => useOffer(o, a)} title={`${o.why}. ${o.pokes.map(p => `${adr(p.at)}: ${h2(p.was)} → ${h2(p.value)}`).join(', ')}`}>{o.title}</button>
      <code className="mono">{o.text}</code>{sure(o)}
    </li>);

  /* ---- the search ---- */
  const searchPane = (
    <section className="cheat-pane" aria-label="Search the memory">
      <h3>Search the memory <span className="muted">· as a freezer's trainer finder does</span></h3>
      {!g.on ? <p className="cheat-note small">The search reads the memory of the game as it runs. Start the game, and search each time the number on the screen has changed (three lives, then two, then one): the bytes that followed it are left.</p> : <>
        <form className="cheat-form" aria-label="Search" onSubmit={e => { e.preventDefault(); doSearch(); }}>
          <select aria-label="Size of the value" value={size} disabled={search.started} onChange={e => { cheatRunSize(e.target.value === '2' ? 2 : 1); setBad(null); }}
            title={search.started ? 'A search keeps the size it started with: New search to pick another' : '8 bits: a byte (lives, energy, most counts). 16 bits: two bytes beside each other, the low byte first or the high one, in binary or BCD (a score, money, a clock: what goes above 255)'}>
            <option value={1}>8 bits</option>
            <option value={2}>16 bits</option>
          </select>
          <select aria-label="What to search for" value={test.how} title={(wideSearch && test.title2) || test.title} onChange={e => { useCheatRun.setState({ how: e.target.value as CheatTestHow }); setBad(null); }}>
            {tests.map(t => <option key={t.how} value={t.how} title={(wideSearch && t.title2) || t.title}>{t.label}</option>)}
          </select>
          {test.value && <input className="mono" aria-label="Value" placeholder={wideSearch ? '1000' : '3'} value={value} spellCheck={false} autoComplete="off" onChange={e => { useCheatRun.setState({ value: e.target.value }); setBad(null); }} onKeyDown={key} />}
          <button className="btn small primary" type="submit" disabled={test.value && !value.trim()} title={`Read the memory as it is this moment (the game goes on running), and keep the ${wideSearch ? 'pairs of bytes' : 'bytes'} that pass`}>Search</button>
          <button className="btn small" type="button" disabled={!search.canUndo} onClick={undo} title="Take the last search back">Undo</button>
          <button className="btn small" type="button" disabled={!search.started} onClick={again} title="Start over: every byte of the memory again">New search</button>
        </form>
        {bad && <p className="cheat-bad small" role="alert">{bad}</p>}
        {search.started ? <>
          <p className="cheat-left small" role="status"><b>{search.count.toLocaleString('en-US')}</b> {wideSearch ? `pair${search.count === 1 ? '' : 's'} of bytes` : `byte${search.count === 1 ? '' : 's'}`} left
            <span className="muted"> · {search.steps.map((s, i) => <span key={i}>{i ? ' → ' : ''}{cheatTestText(s.test)}: {s.left.toLocaleString('en-US')}</span>)}</span></p>
          {search.count > CHEAT_WATCH_MOST && <p className="cheat-note small">Play on until the number changes, and search again. With {CHEAT_WATCH_MOST} {wideSearch ? 'pairs' : 'bytes'} or fewer left, the run notes which instructions write them.</p>}
          {hits.length > 0 && <table className="tbl cheat-hits" aria-label="Bytes left by the search"><thead><tr><th>Address</th><th>Now</th><th>Then</th><th>First</th><th>Holds it</th><th /></tr></thead><tbody>
            {hits.map(h => {
              const v = cheatHitValue(h, peek), w = cheatHitBytes(h).reduce((k, a) => k + cheatWrites.of(a).length, 0), what = h.size === 2 ? `The value at ${span(h)}` : `The byte at ${adr(h.addr)}`;
              return (
                <tr key={h.addr} className={cx(picked(h) && 'on')} onClick={() => pick(h)}>
                  <td className="mono"><button className="addr-link" title={`What writes ${h.size === 2 ? `${span(h)} (its low byte at ${adr(cheatHitLo(h))}, its high one at ${adr(cheatHitHi(h))})` : named(h.addr)}, and what can be done about it`} onClick={e => { e.stopPropagation(); pick(h); }}>{span(h)}</button>{short(h.addr) !== adr(h.addr) && <span className="muted"> {short(h.addr)}</span>}</td>
                  <td className={cx('mono', v !== h.was && 'chg')} onClick={e => e.stopPropagation()}><DebugValue text={hex(h, v)} label={what} max={h.size === 2 ? 0xffff : 0xff} parse={t => g.host.valueOf(hexTyped(t, h.size === 2 ? 4 : 2))} onSet={x => { for (const p of cheatHitPokes(h, x)) g.pokeRam(p.at, p.value); }} /><span className="muted"> {num(h, v)}</span></td>
                  <td className="mono">{hex(h, h.was)}</td><td className="mono">{hex(h, h.first)}</td>
                  <td className="muted">{h.rel ?? ''}{w > 0 && <span className="cheat-ran" title={`${w} instruction${w === 1 ? '' : 's'} seen writing it in the run`}> · {w} writer{w === 1 ? '' : 's'}</span>}</td>
                  <td className="row-actions" onClick={e => e.stopPropagation()}>
                    <button className="btn small" onClick={() => freeze(h)} title={`Hold ${span(h)} at ${num(h, v)} ($${hex(h, v)}): written back each frame of the run. The quick way to see whether it is the one`}>Freeze</button>
                    <button className="btn small ghost" aria-label={`Take ${span(h)} out of the search`} title="Not this one: take it out of the list" onClick={() => { search.drop(h.addr); if (picked(h)) select(null); else { bump(); cheatWatchNow(); } }}>×</button>
                  </td>
                </tr>);
            })}
          </tbody></table>}
          {search.count > hits.length && hits.length > 0 && <p className="muted small">The first {hits.length} of {search.count.toLocaleString('en-US')} are listed.</p>}
          {search.count === 0 && <p className="cheat-note small">{wideSearch
            ? <>Nothing is left: the game may keep the number another way (take the last search back and try Decreased or Changed), in one byte (a New search for 8 bits), as a digit a byte, or with its two bytes apart.</>
            : <>Nothing is left: the game may keep the number another way (take the last search back and try Decreased or Changed), or in two bytes (a New search for 16 bits).</>}</p>}
        </> : <p className="cheat-note small">{wideSearch
          ? <>For a number that goes above 255 (a score, money, a clock): pick <i>The number shown is</i>, type it, and Search; search again each time it has changed. Two bytes beside each other are followed, the low byte first or the high one, in binary or BCD. With no number shown: <i>Any value</i>, then Decreased, Increased or The same as it changes.</>
          : <>With a number on the screen (lives, energy, bombs): pick <i>The number shown is</i>, type it, and Search. Lose one, search for the new number, and so on. With no number (a bar, a clock): <i>Any value</i>, then Decreased, Increased or The same as it changes. A number that goes above 255 (a score, money) is in two bytes: pick 16 bits.</>}</p>}
      </>}
    </section>
  );

  /* ---- the code that writes the byte looked at ---- */
  const codePane = (
    <section className="cheat-pane" aria-label="The code that writes it">
      <h3>The code that writes {sel != null ? <span className="mono">{named(sel)}</span> : 'a byte'}</h3>
      <form className="cheat-form" aria-label="Address looked at" onSubmit={e => { e.preventDefault(); const a = g.host.valueOf(at.trim()); if (a == null || a > 0xffff) { setBad('The address is $hex, a number or a name of the program'); return; } setBad(null); setAt(''); select(a); }}>
        <input className="mono" aria-label="Address to look at" placeholder="$0a00 or a name" value={at} spellCheck={false} autoComplete="off" onChange={e => setAt(e.target.value)} onKeyDown={key} />
        <button className="btn small" type="submit" disabled={!at.trim()} title="Look at this address: what writes it, and what can be written over that">Look</button>
        {sel != null && <>
          <span className="cheat-now mono" title="Its value now">= {g.on ? <DebugValue text={h2(peek(sel))} label={`The byte at ${adr(sel)}`} max={0xff} parse={t => g.host.valueOf(hexTyped(t, 2))} onSet={x => g.pokeRam(sel, x)} /> : h2(peek(sel))} <span className="muted">{peek(sel)}</span></span>
          <button className="btn small primary" type="button" onClick={() => (pair ? hold2(pair) : hold(sel, null))} title={pair ? 'Make the cheat that holds the value: the best recipe for each instruction that counts its low byte down, and its high one' : 'Make the cheat that holds it: the best recipe for each instruction that counts it down'}>Unlimited</button>
          {g.on && looked && <button className="btn small" type="button" onClick={() => freeze(looked)} title={`Hold ${wide ? `the value (both bytes) at ${num(wide, cheatHitValue(wide, peek))}` : `it at ${peek(sel)}`}: written back each frame of the run`}>Freeze</button>}
          <button className={cx('btn small', stopOn && 'on')} type="button" aria-pressed={!!stopOn} onClick={() => g.host.onAccessStop({ start: sel, end: sel + 1 }, stopOn?.on ?? 'write')} title={stopOn ? 'The run stops at it (a watchpoint: the list of breakpoints has it): a click takes the stop away' : 'Stop the run before an instruction writes it (the debugger\'s stop on access): the instruction is then the one that runs next'}>Stop when written</button>
          <button className="btn small ghost" type="button" onClick={() => onMemory(sel)} title="Show it in Memory">Memory</button>
        </>}
      </form>
      {pair && wide && <p className="cheat-pair small" role="group" aria-label="The two bytes of the value">
        <span>A value of two bytes, <span className="mono">{h4(cheatHitValue(wide, peek))}</span> <span className="muted">{num(wide, cheatHitValue(wide, peek))}</span>:</span>
        <button className={cx('btn small', sel === pair.lo && 'on')} type="button" aria-pressed={sel === pair.lo} onClick={() => select(pair.lo, pair)} title="The code that writes its low byte: what takes a small amount from it is here">Low byte {adr(pair.lo)}</button>
        <button className={cx('btn small', sel === pair.hi && 'on')} type="button" aria-pressed={sel === pair.hi} onClick={() => select(pair.hi, pair)} title="The code that writes its high byte: the borrow from the low one, and what sets it">High byte {adr(pair.hi)}</button>
        <span className="muted">Unlimited and Freeze hold both.</span>
      </p>}
      {sel == null ? <p className="cheat-note small">Pick a byte the search has left, or a count found in the code, or type an address: the instructions that write it are listed here, each with what can be written over it so that the count stays.</p>
        : writers.length === 0 ? <p className="cheat-note small">No instruction that writes it is known yet. {g.on ? 'Play until it changes: the run notes each instruction that writes it, also one that writes through an index or a pointer.' : 'Start the game and play until it changes: the run notes each instruction that writes it.'}</p>
        : <ul className="cheat-writers" aria-label="Instructions that write it">
          {listed.map(w => {
            const offers = code ? cheatOffers(own, code, w.pc) : [];
            return (
              <li key={w.pc} className="cheat-writer">
                <div className="cheat-writer-head">
                  <button className="addr-link" title={`Show ${adr(w.pc)} in the listing (or in Memory, where the listing does not have it)`} onClick={() => onNavigate(w.pc)}>{adr(w.pc)}</button>
                  <code className="mono">{w.text}</code>
                  {w.ran != null && <span className="cheat-ran" title="Seen writing it in the run, this many times">ran ×{w.ran.toLocaleString('en-US')}</span>}
                  {w.indexed && <span className="muted small" title={w.ran != null ? 'It writes through an index or a pointer: it may write other bytes too' : 'Its index may reach the byte: it may be another table\'s. Not seen writing it in the run'}>indexed{w.ran == null ? ', maybe' : ''}</span>}
                </div>
                <ul className="cheat-offers">{offers.map((o, i) => offerBtn(o, sel, i))}</ul>
              </li>);
          })}
          {known.length > 0 && maybe.length > 0 && <li className="cheat-maybe"><button className="btn small ghost" aria-expanded={maybeOpen} onClick={() => setMaybeOpen(!maybeOpen)} title="Stores through an index (sta table,x) whose table is within 255 bytes below the byte: they may reach it, but none was seen writing it in the run">{maybeOpen ? 'Hide' : 'Show'} {maybe.length} indexed store{maybe.length === 1 ? '' : 's'} that may reach it</button></li>}
        </ul>}
    </section>
  );

  /* ---- what the code alone says ---- */
  const counters = scan?.counters ?? [], collisions = scan?.collisions ?? [];
  const scanPane = (
    <section className="cheat-pane" aria-label="Found in the code">
      <h3>Found in the code <span className="muted">· {scan ? `${scan.instructions.toLocaleString('en-US')} instructions read ${from === 'run' ? 'from the run\'s memory: what ran, and where it leads' : 'from the listing'}` : 'not read yet'}</span>
        <button className="btn small cheat-scan" onClick={() => { readCode(); }} title={g.on ? 'Read the code again from the memory as it is now: more of it is known the longer the game has run (a game unpacks and loads its code)' : 'Read the listing\'s code again'}>Scan again</button></h3>
      {collisions.length > 0 && <ul className="cheat-coll" aria-label="Collision reads">
        {collisions.map(c => (
          <li key={c.at}>
            <button className="addr-link" onClick={() => onNavigate(c.at)} title="Show it in the listing">{adr(c.at)}</button><code className="mono">{c.text}</code>
            <span className="muted small">{c.reg === 0xd01e ? 'sprite to sprite' : 'sprite to background'} collisions</span>
            {c.offer && <button className="btn small" onClick={() => useOffer(c.offer!, null)} title={c.offer.why}>{c.offer.title}</button>}
          </li>))}
      </ul>}
      {counters.length > 0 ? <table className="tbl cheat-counts" aria-label="Counts found in the code"><thead><tr><th>Address</th><th>What it looks like</th><th>Places</th><th /></tr></thead><tbody>
        {counters.slice(0, COUNTS_SHOWN).map(c => (
          <tr key={c.addr} className={cx(sel === c.addr && 'on', `s${c.score}`)} onClick={() => select(c.addr)}>
            <td className="mono"><button className="addr-link" onClick={e => { e.stopPropagation(); select(c.addr); }} title={`What writes ${named(c.addr)}`}>{adr(c.addr)}</button>{short(c.addr) !== adr(c.addr) && <span className="muted"> {short(c.addr)}</span>}</td>
            <td>{c.guess}{g.on && <span className="muted"> · now {peek(c.addr)}</span>}</td>
            <td className="mono">{c.sites.map(adr).join(' ')}</td>
            <td className="row-actions" onClick={e => e.stopPropagation()}><button className="btn small" onClick={() => hold(c.addr, c.sites)} title="Make the cheat that holds it: the best recipe for each place that counts it down">Unlimited</button></td>
          </tr>))}
      </tbody></table> : <p className="cheat-note small">{scan ? (from === 'run' ? 'No count found in the code that ran so far. Play on (lose a life), and scan again.' : 'No count found in the listing\'s code. A packed game has its code only when it runs: start it, play, and scan again.') : ''}</p>}
      {counters.length > COUNTS_SHOWN && <p className="muted small">The first {COUNTS_SHOWN} of {counters.length} are listed, the ones that look like lives first.</p>}
    </section>
  );

  /* ---- the project's cheats ---- */
  const stateOf = (c: Cheat): [string, string, 'ok' | 'warn' | 'off'] => {
    const s = cheatState(c, peek);
    if (!g.on) return cheatFreezes(c) ? ['in a run', 'A freeze holds the byte while the game runs in Mimir\'s debugger', 'off']
      : s === 'ready' ? ['the files have the code', 'The code it is written over is in the project\'s files as they are: it can be made a patch of them', 'off']
      : s === 'on' ? ['in the files', 'The files have its bytes already', 'ok']
      : ['not in the files', 'The code it is written over is not in the project\'s files as they are: the game unpacks or loads it. In a run it is written when the code is there', 'warn'];
    if (c.off) return ['off', 'Switched off: the game\'s own code is there', 'off'];
    return s === 'on' ? ['in the run', 'Its bytes are in the machine\'s memory', 'ok'] : s === 'held' ? ['held', 'The byte is written back to the value each frame', 'ok']
      : s === 'ready' ? ['being written', 'It is written as the run goes on', 'ok']
      : ['waiting for its code', 'The code it is written over is not in memory now (not unpacked or loaded yet, or another part is there): it is written as soon as the code is there', 'warn'];
  };
  /** the files have the code the cheat is written over, as it was: it can be written into them as a patch */
  const canPatch = (c: Cheat): boolean => c.pokes.every(p => p.was != null) && cheatRuns(c).every(r => r.was.every((b, i) => A.owner[r.start + i] >= 0 && A.mem[r.start + i] === b));
  const listPane = (
    <section className="cheat-pane" aria-label="Cheats of the project">
      <h3>Cheats <span className="muted">· kept in the project{cheats.length ? `, ${cheats.filter(c => !c.off).length} of ${cheats.length} on` : ''}</span>
        {cheats.length > 0 && <button className="btn small cheat-scan" onClick={() => onCopy(cheatsText(cheats), `Copied ${cheats.length} cheat${cheats.length === 1 ? '' : 's'} as POKEs`)} title="Copy them all as text: each one's name and its POKEs, as a magazine printed them and a freezer's POKE screen takes them">Copy as POKEs</button>}</h3>
      {cheats.length === 0 ? <p className="cheat-note small">None yet. A cheat made here is written into the game's memory while it runs in Mimir's debugger, and taken out again when it is switched off.</p>
        : <ul className="cheat-list">
          {cheats.map(c => {
            const [text, title, tone] = stateOf(c);
            return (
              <li key={c.id} className={cx('cheat-item', c.off && 'cheat-off')}>
                <input type="checkbox" className="switch" checked={!c.off} aria-label={`Cheat ${c.name}`} title={c.off ? 'Switch it on' : 'Switch it off: the game\'s own code comes back'} onChange={() => setCheat(c.id, `Cheat "${c.name}" ${c.off ? 'on' : 'off'}`, x => ({ ...x, off: x.off ? undefined : true }))} />
                <div className="cheat-item-main">
                  {renaming?.id === c.id
                    ? <input className="cheat-name-in" aria-label="Name of the cheat" autoFocus value={renaming.text} spellCheck={false} onFocus={e => e.target.select()} onChange={e => setRenaming({ id: c.id, text: e.target.value })} onBlur={() => setRenaming(null)}
                      onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') setRenaming(null); if (e.key === 'Enter') { const t = renaming.text.trim().slice(0, 120); if (t && t !== c.name) setCheat(c.id, `Rename cheat "${c.name}"`, x => ({ ...x, name: cheatName(cheats.filter(y => y.id !== c.id), t) })); setRenaming(null); } }} />
                    : <button className="cheat-name" title={`${c.how ? `${c.how}\n` : ''}Click to rename it`} onClick={() => setRenaming({ id: c.id, text: c.name })}>{c.name}</button>}
                  <span className={`cheat-state cheat-${tone}`} title={title}>{text}</span>
                  <div className="cheat-pokes mono">
                    {c.pokes.map((p, i) => <span key={i} className="cheat-poke"><button className="addr-link" onClick={() => (p.was != null ? onNavigate(p.at) : select(p.at))} title={p.was != null ? 'Show it in the listing' : 'Look at this byte'}>{adr(p.at)}</button>{p.was != null ? `: ${h2(p.was)} → ` : ' = '}
                      <DebugValue text={h2(p.value)} label={`The byte written at ${adr(p.at)}`} max={0xff} parse={t => g.host.valueOf(/^[0-9a-f]{1,2}$/i.test(t.trim()) ? `$${t.trim()}` : t)} onSet={x => setCheat(c.id, `Cheat "${c.name}": ${adr(p.at)} = $${h2(x)}`, y => ({ ...y, pokes: y.pokes.map((q, j) => (j === i ? { ...q, value: x } : q)) }))} /></span>)}
                  </div>
                </div>
                <div className="cheat-item-btns">
                  <button className="btn small" onClick={() => onCopy(cheatsText([c]), `Copied "${c.name}" as POKEs`)} title="Copy its POKEs">POKEs</button>
                  {canPatch(c) && <button className="btn small" onClick={() => onPatch(c)} title="Write it into the project's files as a patch (Explorer → Patches): the listing, the source and the built program then have it. It is taken out of this list">Make a patch</button>}
                  <button className="btn small ghost" aria-label={`Remove the cheat ${c.name}`} title="Remove the cheat: the game's own code comes back" onClick={() => onCheats(`Remove cheat "${c.name}"`, l => l.filter(x => x.id !== c.id))}>×</button>
                </div>
              </li>);
          })}
        </ul>}
    </section>
  );

  const whole = g.whole, status: ReactNode = !g.on
    ? <>The game is not running. Start it to search its memory as you play; the code the files have is scanned as it is.</>
    : !whole ? <>Running in Mimir's 6510, memory only: it has no screen, keyboard or joystick. For a game, Debug runs in the whole C64 (the arrow beside Debug).</>
    : g.busy ? <>The game is running in the whole C64. Play it on the C64 screen beside this (click it; <i>Joystick 2</i> in its head puts a joystick on the arrow keys and Right Ctrl). The memory is searched as it runs.</>
    : <>The run is stopped. Continue (Ctrl+Enter) to play on.</>;
  return (
    <div className="cheats" role="region" aria-label="Cheats">
      <header className="cheats-head">
        <Icon name="star" size={16} />
        <p className="small" role="status">{status}</p>
        {!g.on && <button className="btn small primary" disabled={!canStart} onClick={onStart} title="Start the game in Mimir's debugger and let it run, its screen beside this tab (Debug, and Continue)"><Icon name="play" size={13} />Start the game</button>}
        {g.on && !g.busy && <button className="btn small primary" onClick={g.cont} title="Go on playing (Ctrl+Enter)"><Icon name="play" size={13} />Continue</button>}
        {g.on && whole && <button className="btn small" onClick={markDebugScreen} title="A breakpoint on the picture, for what is seen on the screen and not found in memory: the digit of the lives, the bar of the energy. It shows the C64 screen with its Watch switch on: click the square there (8 × 8 pixels, a character), and play on. The run stops after the instruction that writes a byte the picture in the square is drawn from, in the routine that draws it; the value it draws is read just before, from where the game keeps it. The square is a row of the list of breakpoints (Ctrl+Alt+B)"><Icon name="target" size={13} />Watch a square of the screen</button>}
      </header>
      <div className="cheats-body">
        <div className="cheats-col">{searchPane}{scanPane}</div>
        <div className="cheats-col">{codePane}{listPane}</div>
      </div>
    </div>
  );
}
