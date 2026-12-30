/* The tab Spindle of an Assembler project (spec 10.7): the program's parts as Linus Åkesson's loader loads them from a disk.
 * What each call of the loader brings is a list that is changed here; beside it the disk they make, sector by sector, and
 * what room is left; under that the C64's memory after each load, the macros the sources call the loader with, the
 * directory and the settings. What it all comes to is worked out in the Assembler tab (useSpindleWork.ts). */
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  directoryScreen, h2, h4, newSpindleSide, readSpinScript, spindleCall, spindleFileName, spindleHasAddress, spindleImport, spindleNames, spindleOutput, spindlePageProblem, spindlePicture, spindleRoom, spinLoadScript, ASM_SOURCE,
  SPINDLE_DIR_LINES, SPINDLE_LOADS_MAX, SPINDLE_MACROS, SPINDLE_PROGRAM, SPINDLE_SIDES_MAX,
  type AsmProjectInfo, type D64File, type SpindleFile, type SpindleLoad, type SpindleNote, type SpindlePlanFile, type SpindleProject, type SpindleSide,
} from '@mimir/core';
import { stopTimes, timeSpindle, useSpindle, type SpindleSideWork, type SpindleThen } from '../lib/spindle';
import { Icon } from '../lib/icons';
import { cx, errorText, fmtBytes, store } from '../lib/util';
import { useAsmLink } from '../store/asmlink';
import { useUi } from '../store/ui';
import { C64Screen, screenItems } from './C64Screen';
import { HelpTip } from './HelpTip';
import { Modal } from './Modal';
import { DiskGrid, DiskRoom, DiskRound, LoadMemory, loadColor, spotText, type Spot } from './SpindleDisk';

const kr = window.kr;
type Toast = (text: string, kind?: 'ok' | 'warn' | 'err' | 'info') => void;
/** `outDir`: the folder the assembler writes the programs in, beside each source */
export interface SpindleViewProps { dir: string; outDir: string; info: AsmProjectInfo; onInfo: (label: string, change: Partial<AsmProjectInfo>) => void; toast: Toast }

const PAL = 985248;
const secs = (cycles: number): string => `${(cycles / PAL).toFixed(cycles < PAL * 10 ? 1 : 0)} s`;
/** an address as it is typed ($2000, 2000, 0x2000); null: it is none */
const addrOf = (t: string): number | null => { const m = /^\s*(?:\$|0x)?([0-9a-f]{1,4})\s*$/i.exec(t); return m ? parseInt(m[1], 16) : null; };
/** a number: decimal, or hexadecimal with a $ */
const numOf = (t: string): number | null => { const m = /^\s*(?:(\d+)|(?:\$|0x)([0-9a-f]+))\s*$/i.exec(t); return m ? (m[1] ? Number(m[1]) : parseInt(m[2], 16)) : null; };
const base = (p: string): string => p.replace(/^.*\//, '');
const stem = (p: string): string => base(p).replace(/^>/, '').replace(/\.[^.]*$/, '') || 'Load';
/** the kind of a file in words */
const kindOf = (path: string): string => (path === SPINDLE_PROGRAM ? 'the main source, assembled' : spindleOutput(path) != null ? 'a file the sources write' : ASM_SOURCE.test(path) ? 'a source, assembled by itself' : '');

/** what a field says when it does not take what was typed */
const Told = createContext<Toast>(() => undefined);
/** A field whose text counts when it is left or Enter is pressed (Esc: as it was). `take` says whether it is one: true,
 *  what it has to be, or false when that was said already. */
function Field({ value, take, label, className, placeholder, title, width }: { value: string; take: (t: string) => boolean | string; label: string; className?: string; placeholder?: string; title?: string; width?: string }) {
  const [text, setText] = useState(value), [bad, setBad] = useState<string | null>(null), tell = useContext(Told);
  const esc = useRef(false);
  useEffect(() => { setText(value); setBad(null); }, [value]);
  const done = () => {
    if (esc.current) { esc.current = false; setText(value); setBad(null); return; }
    if (text === value || bad != null) return;
    const r = take(text);
    setBad(r === true ? null : r || 'It cannot be this');
    if (typeof r === 'string') tell(`${label}: ${r}. It is as it was (Esc shows it)`, 'warn');
  };
  return <input className={cx(className, bad != null && 'bad')} style={width ? { width } : undefined} value={text} aria-label={label} title={bad ?? title} placeholder={placeholder} spellCheck={false} aria-invalid={bad != null || undefined}
    onChange={e => { setText(e.target.value); setBad(null); }} onBlur={done}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done(); } else if (e.key === 'Escape') { e.stopPropagation(); esc.current = true; e.currentTarget.blur(); } }} />;
}

export function SpindleView({ dir, outDir, info, onInfo, toast }: SpindleViewProps) {
  const p = info.spindle ?? null;
  return p ? <Told.Provider value={toast}><Work key={dir} p={p} dir={dir} outDir={outDir} info={info} onInfo={onInfo} toast={toast} /></Told.Provider> : <Begin info={info} />;
}

/* ---- a project without it ---- */
function Begin({ info }: { info: AsmProjectInfo }) {
  const main = useSpindle(s => s.main), acts = useSpindle(s => s.acts), [busy, setBusy] = useState(false);
  const go = async (how: 'mine' | 'demo') => { if (busy || !acts) return; setBusy(true); try { await acts.begin(how); } finally { setBusy(false); } };
  return (
    <div className="spdl spdl-begin">
      <div className="spdl-begin-in">
        <h2>Load your program in parts</h2>
        <p>A C64 program can be larger than its memory: a demo of many parts, a game with many levels. <b>Spindle</b>, by Linus Åkesson, is a fast loader that brings the next part from the disk while the music and the picture go on. Mimir puts it in your project, makes the disk, and gives you macros to load with.</p>
        <ol>
          <li><b>You make a list</b> of what is loaded, and in what order.</li>
          <li><b>Mimir builds the disk</b> with everything packed on it, and shows where it lies and how much room is left.</li>
          <li><b>Your code says when</b>: <code>{spindleCall('SpindleLoad', [], info.lang)}</code> brings the next part.</li>
        </ol>
        <div className="spdl-begin-ways">
          <button className="btn primary" disabled={!main || !acts || busy} onClick={() => void go('mine')}><Icon name="plus" />Use Spindle with {main ? base(main) : 'my program'}</button>
          <button className="btn" disabled={!acts || busy} onClick={() => void go('demo')}><Icon name="doc" />Start with a working example</button>
        </div>
        <p className="muted small">The first makes {main ? <code>{base(main)}</code> : 'the main source'} the first load, and imports the macros in it. The example is two new sources, a part that loads another and goes back, and becomes the main file; yours are left as they are. Ctrl+Z takes either out of the project again.</p>
      </div>
    </div>
  );
}

/* ---- a project with it ---- */
type Pane = 'memory' | 'macros' | 'directory' | 'settings';
const PANES: [Pane, string][] = [['memory', 'Memory'], ['macros', 'Macros'], ['directory', 'Directory'], ['settings', 'Settings']];

function Work({ p, dir, outDir, info, onInfo, toast }: SpindleViewProps & { p: SpindleProject }) {
  const st = useSpindle();
  const [sideNow, setSide] = useState(0), side = Math.min(sideNow, p.sides.length - 1), s = p.sides[side];
  const w: SpindleSideWork | undefined = st.sides[side]?.plan.loads.length === s.loads.length ? st.sides[side] : undefined;
  const plan = w?.plan, image = w?.made ?? w?.old ?? null, of = image?.of ?? [];
  const [pick, setPick] = useState<number | null>(null), [hot, setHot] = useState<number | null>(null), [spot, setSpot] = useState<Spot | null>(null);
  const lit = [hot, pick].find(i => i != null && i < s.loads.length) ?? null;
  const [grid, setGrid] = useState(() => store.get('kr.spindle.grid', false)), [pane, setPane] = useState<Pane>(() => store.get<Pane>('kr.spindle.pane', 'macros'));
  const [adding, setAdding] = useState<{ load: number | null } | null>(null), [script, setScript] = useState<{ script: string; command: string; art: string | null } | null>(null);
  const names = useMemo(() => spindleNames(st.sides.map(x => x.plan.loads.map((l, i) => ({ name: l.name || `Load ${i + 1}`, label: l.label, at: !l.files[0] || l.files[0].file.path === SPINDLE_PROGRAM ? null : l.files[0].at })))), [st.sides]);
  useEffect(() => { setPick(null); setHot(null); setSpot(null); }, [side]);
  // a key that builds or saves takes what is typed in a field too (a click on a button leaves the field first)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if ((/^F\d+$/.test(e.key) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's')) && at instanceof HTMLElement && at.closest('.spdl') && /^(INPUT|TEXTAREA)$/.test(at.tagName)) flushSync(() => at.blur());
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  // a load moved with its buttons keeps the focus, and a second press where the pointer stands still is for it too, not
  // for the load that came in its place
  const list = useRef<HTMLOListElement>(null), moved = useRef<{ to: number; by: 'up' | 'down' } | null>(null), pressed = useRef<{ at: number; by: 'up' | 'down'; x: number; y: number; t: number } | null>(null);
  useLayoutEffect(() => {
    const m = moved.current, row = m && list.current?.children[m.to];
    moved.current = null;
    if (!m || !(row instanceof HTMLElement)) return;
    const b = (by: string) => row.querySelector<HTMLButtonElement>(`button[data-move="${by}"]`);
    const mine = b(m.by);
    (mine && !mine.disabled ? mine : b(m.by === 'up' ? 'down' : 'up'))?.focus({ preventScroll: true });
  }, [s.loads]);
  const step = (i: number, by: 'up' | 'down', e: ReactMouseEvent) => {
    const w = pressed.current, still = e.detail > 0 && !!w && w.by === by && e.timeStamp - w.t < 2000 && Math.abs(e.clientX - w.x) < 4 && Math.abs(e.clientY - w.y) < 4;
    const at = still ? w.at : i, to = at + (by === 'up' ? -1 : 1), can = to >= 0 && to < s.loads.length;
    pressed.current = e.detail > 0 ? { at: can ? to : at, by, x: e.clientX, y: e.clientY, t: e.timeStamp } : null;
    if (can) { moved.current = { to, by }; move(at, to); }
  };

  const set = (label: string, next: SpindleProject) => onInfo(label, { spindle: next });
  const setS = (label: string, change: Partial<SpindleSide>) => set(label, { ...p, sides: p.sides.map((x, i) => (i === side ? tidy({ ...x, ...change }) : x)) });
  const setLoads = (label: string, loads: SpindleLoad[]) => setS(label, { loads });
  const setLoad = (label: string, i: number, change: Partial<SpindleLoad>) => setLoads(label, s.loads.map((l, k) => (k === i ? tidy({ ...l, ...change }) : l)));
  const setFile = (label: string, i: number, k: number, change: Partial<SpindleFile>) => setLoad(label, i, { files: s.loads[i].files.map((f, n) => (n === k ? tidy({ ...f, ...change }) : f)) });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= s.loads.length || from === to) return;
    const l = s.loads.slice(); l.splice(to, 0, ...l.splice(from, 1));
    setLoads(`Move the load ${s.loads[from].name}`, l); setPick(to);
  };
  /** files made loads of their own, or put in one */
  const add = (files: { path: string; size: number }[], into: number | null, each: boolean) => {
    const made = files.map(f => ({ name: stem(f.path), files: spindlePicture(f.path, f.size) ?? [{ path: f.path }] }));
    if (!made.length) return;
    if (into != null) { setLoad(`Add ${made.length === 1 ? base(files[0].path) : `${made.length} files`}`, into, { files: [...s.loads[into].files, ...made.flatMap(m => m.files)] }); return; }
    const next = each ? made : [{ name: made[0].name, files: made.flatMap(m => m.files) }];
    if (s.loads.length + next.length > SPINDLE_LOADS_MAX) { toast(`A side has at most ${SPINDLE_LOADS_MAX} loads`, 'warn'); return; }
    setLoads(next.length === 1 ? `Add the load ${next[0].name}` : `Add ${next.length} loads`, [...s.loads, ...next]); setPick(s.loads.length);
  };
  const goLine = (file: string, line: number) => { useUi.getState().set({ tab: 'asm' }); useAsmLink.getState().request('line', { at: file, line }); };
  /** a macro's call put where the caret is in the Assembler; an argument is a place to type in */
  const insert = (name: string, args: string[]) => {
    useUi.getState().set({ tab: 'asm' });
    useAsmLink.getState().request('insert', { insert: { text: spindleCall(name, args, info.lang), call: true, own: true, block: false, lang: info.lang, name, macro: name, library: '' } });
  };
  const build = (then: SpindleThen) => { void st.acts?.build(then); };

  const notes = plan?.notes ?? [], general = notes.filter(n => n.load == null), errs = notes.filter(n => n.level === 'err').length;
  const timed = st.times && image?.image && st.times.of === image.image ? st.times : null;
  const time = async () => {
    if (timed?.going) { stopTimes(); return; }
    if (!w?.made?.image || !plan?.ok || plan.entry == null) return;
    const roms = await kr?.c64Roms().catch(() => null);
    if (!roms?.drive) { toast('The loads are timed in Mimir\'s C64 with its 1541, which needs VICE\'s ROMs: set VICE in Settings → Toolchain', 'warn'); return; }
    timeSpindle(w.made.image, roms, p.resident, plan.entry, w.made.of);
  };
  const timeOf = (i: number) => { const k = of.indexOf(i); return k < 0 ? null : timed?.list[k]?.cycles ?? null; };
  const inOrder = st.sides.length === p.sides.length;

  const dropFiles = (e: DragEvent, into: number | null) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); e.stopPropagation();
    const list = [...e.dataTransfer.files];
    void (async () => {
      const read = await Promise.all(list.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const paths = await st.acts?.takeIn(read) ?? [];
      add(paths.map((path, i) => ({ path, size: read[i]?.bytes.length ?? 0 })), into, true);
    })().catch((x: unknown) => toast(`The files were not taken in: ${errorText(x)}`, 'err'));
  };
  const over = (e: DragEvent) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; } };
  const [drag, setDrag] = useState<number | null>(null), [land, setLand] = useState<number | null>(null);

  /** a load's file as it is in the folder when the program is built: a source's is in the output folder beside it */
  const madeAs = (x: string): string => {
    const by = (src: string, file: string) => `${src.slice(0, src.lastIndexOf('/') + 1)}${outDir}/${file}`, main = st.main ?? 'program.asm', wrote = spindleOutput(x);
    return x === SPINDLE_PROGRAM ? by(main, `${stem(main)}.prg`) : wrote != null ? by(main, wrote) : ASM_SOURCE.test(x) ? by(x, `${stem(x)}.prg`) : x;
  };
  const exportScript = () => {
    if (!plan) return;
    setScript(spinLoadScript(p, side, plan, madeAs, 'script.txt', `${stem(st.main ?? 'demo')}.d64`, s.artFile ?? null, 'dirart.txt'));
  };
  const importScript = async () => {
    const r = await kr?.assemblerPickData({ dir, kind: 'spindle' }).catch((e: unknown) => { toast(`The script was not read: ${errorText(e)}`, 'err'); return null; });
    if (!r) return;
    if (r.bytes.includes(0)) { toast(`${r.name} is not a text: a script for spin has a file name on each line`, 'warn'); return; }
    const at = r.inside?.includes('/') ? r.inside.slice(0, r.inside.lastIndexOf('/') + 1) : '', have = new Set(st.files.map(f => f.path));
    // (what the project builds itself is the source, not the file the last build left)
    const made = new Map([...(st.main ? [SPINDLE_PROGRAM] : []), ...st.files.filter(f => f.source && f.path !== st.main && f.path !== p.file).map(f => f.path), ...st.outputs.map(o => `>${o.name}`)].map(x => [madeAs(x).toLowerCase(), x]));
    // (from the script's folder, else from the project's, else the file of that name wherever it is)
    const tidy = (t: string) => { const out: string[] = []; for (const x of t.split('/')) { if (x === '..') out.pop(); else if (x && x !== '.' && !/:$/.test(x)) out.push(x); } return out.join('/'); };
    const pathOf = (n: string) => {
      const f = n.replace(/\\/g, '/'), full = tidy(`${at}${f}`) || n;
      for (const c of [full, tidy(f)]) { const own = made.get(c.toLowerCase()); if (own != null) return own; if (have.has(c)) return c; }
      const same = [...made].find(([k]) => base(k) === base(f).toLowerCase())?.[1];
      return same ?? [...have].find(x => base(x) === base(f)) ?? full;
    };
    const got = readSpinScript(new TextDecoder().decode(r.bytes), pathOf);
    if (!got.loads.length) { toast(`${r.name} has no loads in it${got.problems[0] ? ` (line ${got.problems[0].line}: ${got.problems[0].text})` : ''}`, 'warn'); return; }
    setLoads(`The loads of ${r.name}`, got.loads);
    toast(`${got.loads.length} loads from ${r.name}, in place of those there were (Ctrl+Z has them back)${got.problems.length ? `. Not read: line ${got.problems.map(x => x.line).slice(0, 4).join(', ')}: ${got.problems[0].text}` : ''}`, got.problems.length ? 'warn' : 'ok');
  };

  return (
    <div className="spdl">
      <div className="spdl-bar-top">
        <div className="spdl-sides" role="tablist" aria-label="The disk's sides">
          {p.sides.map((x, i) => <button key={i} role="tab" aria-selected={i === side} className={cx('spdl-side', i === side && 'on', st.sides[i]?.plan.notes.some(n => n.level === 'err') && 'bad')} onClick={() => setSide(i)}><Icon name="disk" size={13} />{p.sides.length > 1 ? `Side ${i + 1}: ` : ''}{x.title || 'No title'}</button>)}
          {p.sides.length < SPINDLE_SIDES_MAX && <button className="icon-btn" title="Another side or disk: the program asks for it when this one's loads are done" aria-label="Add a side" onClick={() => {
            const knock = 1 + Math.floor(Math.random() * 0xfffffe);
            set('Add a side', { ...p, sides: [...p.sides, newSpindleSide(s.title.replace(/ ?\d*$/, '').slice(0, 14) + ` ${p.sides.length + 1}`, p.sides.length + 1, [], knock)] }); setSide(p.sides.length);
          }}><Icon name="plus" /></button>}
        </div>
        <span className="grow" />
        {st.busy ? <span className="spdl-busy" role="status"><span className="spinner" />{st.busy}</span>
          : <span className={cx('spdl-state', errs || image?.over ? 'bad' : w?.made ? 'ok' : '')} role="status">{!plan || plan.waits ? 'Reading the files…' : errs ? `${errs} thing${errs === 1 ? '' : 's'} to put right` : image?.over ? 'The disk is full' : w?.made ? 'The disk is ready to build' : 'Working out the disk…'}</span>}
        <button className="btn" disabled={!!st.busy} onClick={() => build('none')} title="Build the program and its parts with the project's assembler, and write the disk in the folder out"><Icon name="disk" />Build disk</button>
        <button className="btn primary" disabled={!!st.busy} onClick={() => build('mimir')} title="Build the disk and load it in Mimir's C64, with the debugger beside it"><Icon name="play" />Run in Mimir</button>
        <button className="btn" disabled={!!st.busy} onClick={() => build('vice')} title="Build the disk and start it in VICE"><Icon name="play" />VICE</button>
        <HelpTip label="How Spindle works" align="right">
          <b>How it works.</b> The disk starts with LOAD"*",8,1 and RUN. A small boot program puts the loader in the C64 and in the drive, brings the first load and jumps to your program. From then on each <code>{spindleCall('SpindleLoad', [], info.lang)}</code> brings the next load in the list, unpacked, and returns.<br /><br />
          <b>What it asks of your code.</b> BASIC and the KERNAL are switched out ($01 is $35). Page ${h2(p.resident)} is the loader's; page ${h2(p.buffer)} and five bytes from ${h2(p.zp)} are used while it loads. Do not write $dd00: the VIC's bank is chosen with SpindleBank. Interrupts begin with SpindleIrqBegin and end with SpindleIrqEnd.<br /><br />
          <b>Colours.</b> The loader does not reach colour RAM: load them to memory and copy them with SpindleColours.
        </HelpTip>
      </div>

      <div className="spdl-cols">
        <section className="spdl-left" onDragOver={over} onDrop={e => dropFiles(e, null)} aria-label="The loads">
          {image && plan && <DiskRoom image={image} of={of} plan={plan} lit={lit} onHot={setHot} onPick={setPick} tracks={p.tracks} />}
          {!st.imported && st.main && <Say level="warn">{base(st.main)} does not import {base(p.file)}, where the macros are. <button className="btn tiny" onClick={() => st.acts?.importMacros()}>Import it</button></Say>}
          {general.map((n, i) => <Say key={i} level={n.level}>{n.text}</Say>)}
          {w?.made?.dosProblem && <Say level="warn">Not on the disk, of the files for DOS: {w.made.dosProblem}</Say>}

          <div className="spdl-head"><h3>What is loaded, in order</h3>
            <span className="grow" />
            <button className="btn small" onClick={() => void time()} disabled={!timed?.going && (!w?.made?.image || !plan?.ok)} title="Loads the whole disk in Mimir's C64 and 1541 and takes the time of each load, with nothing else going on in the C64">{timed?.going ? <><span className="spinner" />Stop</> : <><Icon name="metronome" />Time the loads</>}</button>
            <button className="btn small" onClick={() => setAdding({ load: null })}><Icon name="plus" />Add loads…</button>
          </div>
          {timed?.error && <Say level="warn">The loads were not timed: {timed.error}</Say>}
          <ol className="spdl-loads" ref={list}>
            {s.loads.map((l, i) => {
              const pl = plan?.loads[i], k = of.indexOf(i), size = k >= 0 ? image?.loads[k] : undefined, nm = inOrder ? names[side]?.[i] : undefined, t = timeOf(i), own = notes.filter(n => n.load === i);
              return (
                <li key={i} className={cx('spdl-load', lit === i && 'lit', pick === i && 'on', land === i && drag != null && drag !== i && (drag < i ? 'land-after' : 'land'))} style={{ ['--load' as string]: loadColor(i) }} aria-label={`Load ${i + 1}, ${l.name}`}
                  onMouseEnter={() => setHot(i)} onMouseLeave={() => setHot(null)} onMouseDown={() => setPick(i)}
                  onDragOver={e => { if (drag != null) { e.preventDefault(); setLand(i); } else over(e); }} onDrop={e => { if (drag != null) { e.preventDefault(); move(drag, i); setDrag(null); setLand(null); } else dropFiles(e, i); }}>
                  <div className="spdl-load-head">
                    <span className="spdl-n" draggable title="Drag it to another place in the order" onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-mimir-spindle', String(i)); setDrag(i); }} onDragEnd={() => { setDrag(null); setLand(null); }}>{i + 1}</span>
                    <Field className="spdl-name" value={l.name} label={`Name of load ${i + 1}`} title={nm?.load ? `In the sources: ${nm.load}${nm.at ? ` its number, ${nm.at} where its first file goes` : ', its number'}` : 'Its name'} take={x => { const v = x.trim().slice(0, 60); if (!v) return 'a load has a name'; setLoad(`Name the load ${v}`, i, { name: v }); return true; }} />
                    <span className="grow" />
                    {size && <span className="spdl-size" title={`${size.bytes.toLocaleString('en-US')} bytes, ${size.crunched.toLocaleString('en-US')} packed on the disk`}><b>{size.blocks}</b> block{size.blocks === 1 ? '' : 's'}<small>{fmtBytes(size.bytes)}{size.bytes ? ` → ${Math.round((100 * size.crunched) / size.bytes)} %` : ''}</small></span>}
                    {t != null && <span className="spdl-time" title={i ? 'How long the loader takes for it, with nothing else going on in the C64' : 'From RUN until the program starts'}>{secs(t)}</span>}
                    <span className="spdl-tools">
                      {i > 0 && <button className="icon-btn" title={`Put the call that loads it where the caret is in the Assembler${nm?.load ? '' : ' (the next load in order)'}`} aria-label={`Insert the call that loads ${l.name}`} onClick={() => (nm?.load ? insert('SpindleLoadPart', [nm.load]) : insert('SpindleLoad', []))}><Icon name="codelib" /></button>}
                      <button className="icon-btn" title="Earlier" aria-label={`Move ${l.name} up`} disabled={!i} data-move="up" onClick={e => step(i, 'up', e)}><Icon name="up" /></button>
                      <button className="icon-btn" title="Later" aria-label={`Move ${l.name} down`} disabled={i === s.loads.length - 1} data-move="down" onClick={e => step(i, 'down', e)}><Icon name="down" /></button>
                      <button className="icon-btn" title="Add files to this load: they come in the same call" aria-label={`Add files to ${l.name}`} onClick={() => setAdding({ load: i })}><Icon name="plus" /></button>
                      <button className="icon-btn" title="Take the load out of the list (the files stay in the project)" aria-label={`Remove ${l.name}`} onClick={() => { setLoads(`Remove the load ${l.name}`, s.loads.filter((_, n) => n !== i)); setPick(null); }}><Icon name="trash" /></button>
                    </span>
                  </div>
                  {l.files.map((f, n) => <FileRow key={`${n}:${f.path}`} f={f} pf={pl?.files[n]} notes={own.filter(x => x.file === n)} first={!i && !n} onSet={(what, c) => setFile(what, i, n, c)} onOpen={() => { const at = f.path === SPINDLE_PROGRAM ? st.main : ASM_SOURCE.test(f.path) ? f.path : null; if (at) goLine(at, 1); }}
                    onRoom={pl?.files[n] && plan ? () => { const b = pl.files[n], size2 = b.size || (st.files.find(x => x.path === f.path)?.size ?? st.outputs.find(x => x.name === spindleOutput(f.path))?.size ?? 0) - (f.skip ?? 0), room = spindleRoom(p, plan, Math.min(size2, f.take ?? size2)); if (room == null) toast('No place in memory is free of all the loads: say yourself which it may write over', 'warn'); else setFile(`${base(f.path)} at $${h4(room)}`, i, n, { at: room }); } : null}
                    onRemove={() => setLoad(`Take ${spindleFileName(f.path)} out of ${l.name}`, i, { files: l.files.filter((_, x) => x !== n) })} />)}
                  {own.filter(x => x.file == null).map((x, n) => <Say key={n} level={x.level}>{x.text}</Say>)}
                </li>
              );
            })}
          </ol>
          {!s.loads.length && <p className="spdl-none">No loads yet. Add the files of this side, or drop them here.</p>}
          {st.source.length > 0 && (
            <div className="spdl-source">
              <h3>In the sources</h3>
              {st.source.slice(0, 30).map((n, i) => <Say key={i} level="warn"><button className="spdl-line" onClick={() => goLine(n.file, n.line)}>{n.file}:{n.line}</button> {n.text}.</Say>)}
              {st.source.length > 30 && <p className="muted small">and {st.source.length - 30} more</p>}
            </div>
          )}
        </section>

        <section className="spdl-right">
          <div className="spdl-disk">
            <div className="spdl-disk-head">
              <h3>The disk</h3>{(st.making || w?.old) && <span className="spinner" title="The disk is being worked out" />}
              <div className="seg"><button className={cx(!grid && 'on')} aria-pressed={!grid} onClick={() => { setGrid(false); store.set('kr.spindle.grid', false); }}>Disk</button><button className={cx(grid && 'on')} aria-pressed={grid} onClick={() => { setGrid(true); store.set('kr.spindle.grid', true); }}>Tracks</button></div>
            </div>
            {image && plan ? <>
              {(() => { const q = { map: image.map, of, lit, onSpot: setSpot, onPick: setPick, label: `The disk ${s.title}: ${image.loads.length} loads, ${image.free} blocks free` }; return grid ? <DiskGrid {...q} /> : <DiskRound {...q} />; })()}
              <p className="spdl-spot">{spot ? spotText(spot, plan, of) : lit != null && of.includes(lit) ? (() => { const l = image.loads[of.indexOf(lit)]; return `Load ${lit + 1}, ${plan.loads[lit]?.name}: ${l.blocks ? `from track ${l.track}, sector ${l.sector}${l.lastTrack !== l.track ? `, to track ${l.lastTrack}` : ''}` : 'in the last block of the load before it'}`; })() : 'Point at a sector, or at a load in the list'}</p>
              <div className="spdl-legend"><span><i className="loader" />Spindle and the directory</span><span><i className="copy" />free, filled with copies</span><span><i className="free" />free</span>{image.map.some(t => t.some(x => x.use === 'dos')) && <span><i className="dos" />files for DOS</span>}</div>
            </> : <p className="spdl-none">The disk is shown when the first load has a file that can be read.</p>}
          </div>
          <div className="spdl-panes">
            <div className="spdl-tabs" role="tablist" aria-label="More of Spindle">{PANES.map(([k, label]) => <button key={k} role="tab" aria-selected={pane === k} className={cx(pane === k && 'on')} onClick={() => { setPane(k); store.set('kr.spindle.pane', k); }}>{label}</button>)}</div>
            {pane === 'memory' && (plan ? <><LoadMemory plan={plan} p={p} lit={lit} onHot={setHot} onPick={setPick} /><p className="muted small">A row is the memory after that load: what it brought, and paler what is left from the loads before. The thin marks are the loader's own pages.</p></> : null)}
            {pane === 'macros' && <Macros p={p} info={info} names={inOrder ? names : []} side={side} loads={s.loads} onInsert={insert} />}
            {pane === 'directory' && <Directory s={s} setS={setS} image={image?.image ?? null} dir={dir} />}
            {pane === 'settings' && <Settings p={p} s={s} side={side} set={set} setS={setS} onExport={exportScript} onImport={() => void importScript()} plan={w} toast={toast}
              onRemoveSide={() => { set(`Remove side ${side + 1}`, { ...p, sides: p.sides.filter((_, i) => i !== side).map((x, i) => { if (i) return x; const { knock: _k, ...rest } = x; return rest; }) }); setSide(0); }}
              onSave={() => void st.acts?.save(side)} onPutIn={st.debugging && p.sides.length > 1 ? () => st.acts?.putIn(side) : null}
              onRemove={() => onInfo('Take Spindle out of the project', { spindle: null })} />}
          </div>
        </section>
      </div>
      {adding && <AddFiles into={adding.load == null ? null : s.loads[adding.load]?.name ?? null} dir={dir} toast={toast} onClose={() => setAdding(null)} onAdd={(f, each) => { add(f, adding.load, each); setAdding(null); }} used={new Set(s.loads.flatMap(l => l.files.map(f => f.path)))} macros={p.file} />}
      {script && <Modal title="Spindle's own script" className="spdl-script" wide onClose={() => setScript(null)}>
        <div className="modal-body">
          <p>For Spindle's command line tool <code>spin</code>, version 3.1. It makes the same disk as Mimir does, byte for byte, but for files of DOS. The programs are taken as the project's assembler writes them in <code>{outDir}</code>: build first.</p>
          <label className="field"><span>script.txt</span><textarea readOnly value={script.script} rows={12} /></label>
          {script.art != null && <label className="field"><span>dirart.txt, the directory's lines</span><textarea readOnly value={script.art} rows={Math.min(6, script.art.split('\n').length)} /></label>}
          <label className="field"><span>The command</span><textarea readOnly value={script.command} rows={2} /></label>
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={() => void navigator.clipboard.writeText(script.command).then(() => toast('Copied the command', 'ok'))}><Icon name="copy" />Copy the command</button>
          {script.art != null && <button className="btn" onClick={() => void kr?.saveFile({ name: 'dirart.txt', bytes: new TextEncoder().encode(script.art!), title: 'Save the directory\'s lines' }).then(r => { if (r) toast(`Saved ${r.path}`, 'ok'); }, (e: unknown) => toast(`The directory's lines were not saved: ${errorText(e)}`, 'err'))}><Icon name="download" />Save dirart.txt…</button>}
          <button className="btn primary" onClick={() => void kr?.saveFile({ name: 'script.txt', bytes: new TextEncoder().encode(script.script), title: 'Save the script' }).then(r => { if (r) { toast(`Saved ${r.path}`, 'ok'); setScript(null); } }, (e: unknown) => toast(`The script was not saved: ${errorText(e)}`, 'err'))}><Icon name="download" />Save the script…</button>
        </div>
      </Modal>}
    </div>
  );
}

/** what is not set left out */
function tidy<T extends object>(o: T): T { return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T; }
const ICON = { err: 'err', warn: 'warn', info: 'hint' } as const;
const Say = ({ level, children }: { level: SpindleNote['level']; children: ReactNode }) => <div className={cx('spdl-say', level)}><Icon name={ICON[level]} size={13} /><span>{children}</span></div>;

function FileRow({ f, pf, notes, first, onSet, onOpen, onRoom, onRemove }: { f: SpindleFile; pf: SpindlePlanFile | undefined; notes: SpindleNote[]; first: boolean; onSet: (label: string, c: Partial<SpindleFile>) => void; onOpen: () => void; onRoom: (() => void) | null; onRemove: () => void }) {
  const main = useSpindle(s => s.main), [more, setMore] = useState<boolean | null>(null), name = f.path === SPINDLE_PROGRAM && main ? main : spindleFileName(f.path), code = f.path === SPINDLE_PROGRAM || ASM_SOURCE.test(f.path), part = f.take != null || (f.skip != null && (f.skip > 0 || spindleHasAddress(f.path))), open = more ?? part;
  return (
    <div className="spdl-file">
      <div className="spdl-file-row">
        {code ? <button className="spdl-file-name" title={`${kindOf(f.path)}: open it`} onClick={onOpen}>{name}</button> : <span className="spdl-file-name" title={spindleOutput(f.path) != null ? `${name}: ${kindOf(f.path)}` : f.path}>{name}</span>}
        <Field className={cx('spdl-at', f.at == null && 'auto')} value={f.at != null ? `$${h4(f.at)}` : ''} placeholder={pf?.at != null ? `$${h4(pf.at)}` : 'address'} label={`Address of ${name}`} width="4.6em"
          title={f.at != null ? 'Where it goes in memory (empty: where the file itself says)' : pf?.at != null ? 'Where the file says it goes. Another address is typed here' : 'Where it goes in memory: the file does not say'}
          take={t => { if (!t.trim()) { onSet(`${name} where it says`, { at: undefined }); return true; } const a = addrOf(t); if (a == null) return 'an address, $0200 to $ffff'; onSet(`${name} at $${h4(a)}`, { at: a }); return true; }} />
        <span className="spdl-span">{pf?.at != null && pf.end != null ? <>to ${h4(pf.end - 1)} <small>{fmtBytes(pf.size)}{part ? ' of it' : ''}</small></> : pf?.waits ? 'reading…' : ''}</span>
        <span className="spdl-tools">
          {pf && pf.at == null && !pf.waits && !code && onRoom && <button className="btn tiny" onClick={onRoom} title="The first place in memory that no load of this side uses">Find a place</button>}
          {!code && <button className={cx('icon-btn', (open || part) && 'on')} aria-expanded={open} title="Only a part of the file" aria-label={`Part of ${name}`} onClick={() => setMore(!open)}><Icon name="scissors" /></button>}
          {!first && <button className="icon-btn" title="Take it out of the load (the file stays in the project)" aria-label={`Take ${name} out`} onClick={onRemove}><Icon name="x" /></button>}
        </span>
      </div>
      {open && !code && (
        <div className="spdl-part">
          <label>Leave out the first <Field value={f.skip != null ? String(f.skip) : ''} placeholder={String(pf?.skip ?? 0)} label={`Bytes of ${name} to leave out`} width="5em" title="Empty: a load address or a .sid's header, when it has one" take={t => { if (!t.trim()) { onSet(`All of ${name}`, { skip: undefined }); return true; } const n = numOf(t); if (n == null || n > 0xffffff) return 'how many bytes, as 126 or $7e'; onSet(`${name} from byte ${n}`, { skip: n, ...(f.inside ? { inside: undefined, at: f.at ?? pf?.at ?? undefined } : {}) }); return true; }} /> bytes,</label>
          <label>take <Field value={f.take != null ? String(f.take) : ''} placeholder="all" label={`Bytes of ${name} to take`} width="5em" take={t => { if (!t.trim()) { onSet(`All of ${name}`, { take: undefined }); return true; } const n = numOf(t); if (!n || n > 0x10000) return 'how many bytes, 1 to 65536'; onSet(`${n} bytes of ${name}`, { take: n }); return true; }} /></label>
          {spindleHasAddress(f.path) && f.skip != null && f.at != null && f.skip < 2 && <span className="muted small">the first two are its load address</span>}
        </div>
      )}
      {notes.map((n, i) => <Say key={i} level={n.level}>{n.text}</Say>)}
    </div>
  );
}

/* ---- the macros ---- */
function Macros({ p, info, names, side, loads, onInsert }: { p: SpindleProject; info: AsmProjectInfo; names: ReturnType<typeof spindleNames>; side: number; loads: readonly SpindleLoad[]; onInsert: (name: string, args: string[]) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const known = (names[side] ?? []).flatMap((n, i) => (n.load ? [{ ...n, load: n.load, name: loads[i]?.name ?? '' }] : []));
  const [load, setLoad] = useState<string | null>(null), chosen = known.find(k => k.load === load)?.load ?? (known[1] ?? known[0])?.load ?? null;
  return (
    <div className="spdl-macros">
      <p className="muted small">Insert puts the call where the caret is in the Assembler. They come with <code>{spindleImport(base(p.file), info.lang)}</code>, a file Mimir writes.</p>
      {SPINDLE_MACROS.filter(m => !m.sides || p.sides.length > 1).map(m => {
        const forLoad = m.args[0]?.name === 'load';
        return (
          <div key={m.name} className={cx('spdl-macro', open === m.name && 'open')}>
            <div className="spdl-macro-row">
              <button className="spdl-macro-name" aria-expanded={open === m.name} onClick={() => setOpen(o => (o === m.name ? null : m.name))}><code>{m.name}</code><span>{m.title}</span></button>
              {forLoad && chosen && <select aria-label={`The load for ${m.name}`} value={chosen} onChange={e => setLoad(e.target.value)}>{known.map(k => <option key={k.load} value={k.load}>{k.load}</option>)}</select>}
              <button className="btn tiny" aria-label={`Insert ${m.name}`} onClick={() => onInsert(m.name, m.args.map((a, i) => (forLoad && chosen ? chosen : `\${${i + 1}:${a.name}}`)))}>Insert</button>
            </div>
            {open === m.name && <div className="spdl-macro-more"><p>{m.text}</p>{m.args.length > 0 && <ul>{m.args.map(a => <li key={a.name}><code>{a.name}</code>: {a.text}</li>)}</ul>}</div>}
          </div>
        );
      })}
      {known.some(k => k.at) && <div className="spdl-names"><h4>Where the loads go, by name</h4>{known.filter(k => k.at).map(k => <div key={k.load}><code>jmp {k.at}</code><span>{k.name}</span></div>)}</div>}
    </div>
  );
}

/* ---- the directory ---- */
function Directory({ s, setS, image, dir }: { s: SpindleSide; setS: (label: string, c: Partial<SpindleSide>) => void; image: Uint8Array | null; dir: string }) {
  const files = useSpindle(x => x.files), acts = useSpindle(x => x.acts), tell = useContext(Told);
  const [art, setArt] = useState(s.art ?? '');
  useEffect(() => setArt(s.art ?? ''), [s.art]);
  const screen = useMemo(() => (image ? directoryScreen(image) : null), [image]);
  const items = useMemo(() => (screen ? screenItems<D64File>(screen.rows, () => null, () => false) : []), [screen]);
  const lines = art.split('\n').length, canBe = files.filter(f => /\.(txt|seq|prg|d64|art|bin)$/i.test(f.path));
  return (
    <div className="spdl-dir">
      <div className="spdl-dir-set">
        <label className="field"><span>Its lines, at most {SPINDLE_DIR_LINES} of 16 characters</span>
          <textarea value={art} rows={7} disabled={!!s.artFile} placeholder={s.title || 'the title'} spellCheck={false} aria-label="The directory's lines" onChange={e => setArt(e.target.value)} onBlur={() => { if (art !== (s.art ?? '')) setS('The directory\'s lines', { art: art.trim() ? art : undefined }); }} /></label>
        <label className="field"><span>or from a file: a text, a saved screen, another disk</span>
          <select aria-label="A file with the directory's lines" value={s.artFile ?? ''} onChange={e => { void (async () => {
            let v = e.target.value;
            if (v === '…') { const r = await kr?.assemblerPickData({ dir, kind: 'spindle' }).catch((e: unknown) => { tell(`The file was not read: ${errorText(e)}`, 'err'); return null; }); if (!r) return; v = r.inside ?? (await acts?.takeIn([{ name: r.name, bytes: r.bytes }]))?.[0] ?? ''; }
            setS(v ? `The directory from ${base(v)}` : 'The directory as typed', { artFile: v || undefined, start: undefined });
          })(); }}><option value="">No: the lines above</option>{s.artFile && !canBe.some(f => f.path === s.artFile) && <option value={s.artFile}>{s.artFile}</option>}{canBe.map(f => <option key={f.path} value={f.path}>{f.path}</option>)}<option value="…">Another file…</option></select></label>
        <label className="field"><span>The line that starts the program</span><Field value={String((s.start ?? 0) + 1)} width="4em" label="The line that starts the program" title={'LOAD"*",8,1 takes the first line that is there: the others are only to be looked at'} take={t => { const n = numOf(t); const has = s.artFile ? SPINDLE_DIR_LINES : Math.max(1, (s.art ?? '').trimEnd().split('\n').length); if (!n || n > has) return has > 1 ? `a line from 1 to ${has}` : 'the directory has one line'; setS(`Line ${n} starts the program`, { start: n > 1 ? n - 1 : undefined }); return true; }} /></label>
        {!s.artFile && lines > SPINDLE_DIR_LINES && <Say level="err">{lines} lines: at most {SPINDLE_DIR_LINES}</Say>}
      </div>
      {screen && <div className="spdl-dir-screen"><C64Screen<D64File> rows={screen.rows} lower={screen.lower} cursor={screen.cursor} items={items} label="The directory as a C64 lists it" open={new Set()} onOpen={() => undefined} listKeys={() => false} titleOf={f => f.name} labelOf={f => f.name} nameOf={f => f.name} /></div>}
    </div>
  );
}

/* ---- the settings ---- */
function Settings({ p, s, side, set, setS, plan, onExport, onImport, onRemoveSide, onSave, onPutIn, onRemove, toast }: {
  p: SpindleProject; s: SpindleSide; side: number; set: (label: string, next: SpindleProject) => void; setS: (label: string, c: Partial<SpindleSide>) => void; plan: SpindleSideWork | undefined;
  onExport: () => void; onImport: () => void; onRemoveSide: () => void; onSave: () => void; onPutIn: (() => void) | null; onRemove: () => void; toast: Toast;
}) {
  const files = useSpindle(x => x.files), dos = s.dos ?? [];
  const page = (t: string, buffer: boolean): number | null => { const m = /^\s*(?:\$|0x)?([0-9a-f]{1,2})(?:00)?\s*$/i.exec(t), n = m ? parseInt(m[1], 16) : null; const bad = n == null ? 'a page from $02 to $ff' : spindlePageProblem(n, buffer); if (bad) { toast(`The page has to be ${bad}`, 'warn'); return null; } return n; };
  const from = plan?.plan.entryFrom, entry = plan?.plan.entry;
  return (
    <div className="spdl-set">
      <h4>{p.sides.length > 1 ? `Side ${side + 1}` : 'The disk'}</h4>
      <div className="spdl-set-row">
        <label className="field"><span>Title</span><Field value={s.title} width="12em" label="The disk's title" take={t => { if (!t.trim() || t.length > 16) return '1 to 16 characters'; setS(`Title ${t.trim()}`, { title: t.trim().toUpperCase() }); return true; }} /></label>
        <label className="field"><span>ID</span><Field value={s.id} width="3em" label="The disk's ID" take={t => { if (t.length > 2) return 'two characters'; setS(`ID ${t}`, { id: t.toUpperCase() }); return true; }} /></label>
        <label className="field"><span>The program starts at</span><Field value={s.entry != null ? `$${h4(s.entry)}` : ''} width="6em" placeholder={entry != null ? `$${h4(entry)}` : ''} label="Where the program starts" title={from === 'basic' ? 'Empty: where the SYS of its BASIC line goes' : from === 'program' ? 'Empty: its label start (or main), or its first byte' : 'Empty: the first file\'s first byte'} take={t => { if (!t.trim()) { setS('Start where the program says', { entry: undefined }); return true; } const a = addrOf(t); if (a == null) return 'an address, $0200 to $ffff'; setS(`Start at $${h4(a)}`, { entry: a }); return true; }} /></label>
      </div>
      <div className="spdl-set-dos"><span>Files for DOS on it too <HelpTip label="What files for DOS are">Files that can be loaded or read from BASIC, beside Spindle's: a note, a tune to give away. They take the sectors that are free.</HelpTip></span>
        {dos.map(f => <span key={f} className="spdl-chip">{base(f)}<button aria-label={`Take ${base(f)} off the disk`} onClick={() => setS(`Take ${base(f)} off the disk`, { dos: dos.length > 1 ? dos.filter(x => x !== f) : undefined })}><Icon name="x" size={10} /></button></span>)}
        <select aria-label="Put a file for DOS on the disk" value="" onChange={e => { if (e.target.value) setS(`Put ${base(e.target.value)} on the disk`, { dos: [...dos, e.target.value] }); }}><option value="">Add a file…</option>{files.filter(f => !dos.includes(f.path) && !f.source && f.size && f.size < 170000 && !/^out\//.test(f.path)).map(f => <option key={f.path} value={f.path}>{f.path}</option>)}</select>
      </div>
      <div className="spdl-set-acts"><button className="btn small" onClick={onSave}><Icon name="download" />Build and save it elsewhere…</button>{onPutIn && <button className="btn small" onClick={onPutIn}><Icon name="disk" />Put it in the drive of the C64 that runs</button>}{p.sides.length > 1 && <button className="btn small" onClick={onRemoveSide}><Icon name="trash" />Remove the side</button>}</div>

      <h4>The loader</h4>
      <div className="spdl-set-row">
        <label className="field"><span>Its page</span><Field value={`$${h2(p.resident)}00`} width="5em" label="The loader's page" title="256 bytes that stay in memory: no load and no code goes there" take={t => { const n = page(t, false); if (n == null) return false; set(`The loader at $${h2(n)}00`, { ...p, resident: n }); return true; }} /></label>
        <label className="field"><span>Its buffer</span><Field value={`$${h2(p.buffer)}00`} width="5em" label="The loader's buffer" title="256 bytes written while it loads, free in between" take={t => { const n = page(t, true); if (n == null) return false; set(`The buffer at $${h2(n)}00`, { ...p, buffer: n }); return true; }} /></label>
        <label className="field"><span>Zero page</span><Field value={`$${h2(p.zp)}`} width="4em" label="The loader's zero page" title="Five bytes from here on are used while it loads, free in between" take={t => { const n = addrOf(t); if (n == null || n < 2 || n > 0xfb) return 'from $02 to $fb'; set(`The loader's zero page at $${h2(n)}`, { ...p, zp: n }); return true; }} /></label>
      </div>
      <label className="check"><input type="checkbox" checked={p.tracks === 40} onChange={e => set(e.target.checked ? '40 tracks' : '35 tracks', { ...p, tracks: e.target.checked ? 40 : 35 })} />40 tracks <small className="muted">85 blocks more. Most drives read them, but not all programs that copy disks</small></label>
      <label className="check"><input type="checkbox" checked={p.squeeze} onChange={e => set(e.target.checked ? 'Squeeze the loads together' : 'Loads as they come', { ...p, squeeze: e.target.checked })} />Squeeze <small className="muted">loads share blocks where they can: more room, a little slower</small></label>
      <label className="check"><span>Read errors, to test with</span><Field value={String(p.errors)} width="3em" label="Read errors in a hundred" take={t => { const n = numOf(t); if (n == null || n > 99) return '0 to 99'; set(`${n} read errors in a hundred`, { ...p, errors: n }); return true; }} /><small className="muted">in a hundred reads: does the program wait well when a load takes longer?</small></label>

      <h4>Spindle's own tools</h4>
      <div className="spdl-set-acts"><button className="btn small" onClick={onImport}><Icon name="import" />Loads from a spin script…</button><button className="btn small" disabled={!plan} onClick={onExport}><Icon name="doc" />This side as a spin script…</button></div>
      <p className="muted small">Spindle 3.1 is by Linus Åkesson (linusakesson.net), under the MIT licence.</p>
      <button className="btn small badish" onClick={onRemove} title="The list goes, the sources stay; Ctrl+Z has it back">Take Spindle out of the project</button>
    </div>
  );
}

/* ---- files for a load ---- */
/** why a file cannot be one of a load's (null: it can) */
const notLoad = (path: string, size: number): string | null => (
  /^(.*\/)?out\//.test(path) ? 'it is in out, where the build writes'
    : ASM_SOURCE.test(path) ? (/\.asm$/i.test(path) ? null : 'a source has to be a .asm file to be built by itself')
      : /(\.(mimir|krproj|bat|sh|md|sym|vs|dbg|log|cmd|ps1|gitignore)|\.mimir\.json)$/i.test(path) ? 'it is nothing the C64 loads'
        : size ? null : 'it is empty');
function AddFiles({ into, dir, used, macros, onAdd, onClose, toast }: { into: string | null; dir: string; used: ReadonlySet<string>; macros: string; onAdd: (files: { path: string; size: number }[], each: boolean) => void; onClose: () => void; toast: Toast }) {
  const files = useSpindle(s => s.files), outputs = useSpindle(s => s.outputs), acts = useSpindle(s => s.acts), main = useSpindle(s => s.main);
  const [ticks, setTicks] = useState<string[]>([]), [find, setFind] = useState(''), [each, setEach] = useState(true);
  const all = useMemo(() => {
    const row = (path: string, size: number, what: string) => ({ path, size, what });
    const plain = files.filter(f => !f.source && !notLoad(f.path, f.size));
    return [
      ...(!used.has(SPINDLE_PROGRAM) && main ? [row(SPINDLE_PROGRAM, 0, kindOf(SPINDLE_PROGRAM))] : []),
      ...outputs.map(o => row(`>${o.name}`, o.size, kindOf('>'))),
      ...plain.map(f => row(f.path, f.size, spindlePicture(f.path, f.size) ? 'a picture: its bitmap and its screen each to a place of its own' : '')),
      ...files.filter(f => f.source && !notLoad(f.path, f.size) && f.path !== main && f.path !== macros).map(f => row(f.path, f.size, kindOf(f.path))),
    ];
  }, [files, outputs, main, macros, used]);
  const shown = all.filter(f => (f.path || main || '').toLowerCase().includes(find.trim().toLowerCase()));
  const tick = (x: string) => setTicks(t => (t.includes(x) ? t.filter(y => y !== x) : [...t, x]));
  const elsewhere = async () => {
    const r = await kr?.assemblerPickImport({ dir }).catch((e: unknown) => { toast(errorText(e), 'err'); return null; });
    if (!r) return;
    const why = (f: { name: string; inside: string | null; bytes: Uint8Array }) => (f.inside && f.inside === main ? 'it is the program: it is in the list by that name' : f.inside && f.inside === macros ? 'it has the macros, which the sources import' : notLoad(f.inside ?? f.name, f.bytes.length));
    const left = [...r.files.flatMap(f => { const w = why(f); return w ? [`${f.name}: ${w}`] : []; }), ...r.skipped.map(n => `${n}: it is too large`)];
    if (left.length) toast(`Not added: ${left.join('; ')}`, 'warn');
    const good = r.files.filter(f => !why(f)), mine = good.filter(f => f.inside), out = good.filter(f => !f.inside), copied = out.length ? await acts?.takeIn(out.map(f => ({ name: f.name, bytes: f.bytes }))) ?? [] : [];
    setTicks(t => [...new Set([...t, ...mine.map(f => f.inside!), ...copied])]);
  };
  const chosen = ticks.map(x => all.find(f => f.path === x)).filter(f => !!f);
  return (
    <Modal title={into != null ? `Add files to ${into}` : 'Add loads'} className="spdl-add" wide onClose={onClose}>
      <div className="modal-body">
        <p className="muted small">{into != null ? 'They come in the same call of the loader as the files that are in it.' : 'Files of the project. A source is assembled by itself, to a program of its own.'}</p>
        <div className="spdl-add-find"><input autoFocus value={find} placeholder="Find a file" aria-label="Find a file" onChange={e => setFind(e.target.value)} /><button className="btn small" onClick={() => void elsewhere()}><Icon name="folder" />From another folder…</button></div>
        <div className="spdl-add-list">
          {shown.map(f => <label key={f.path} className="spdl-add-row"><input type="checkbox" checked={ticks.includes(f.path)} onChange={() => tick(f.path)} /><span className="mono">{f.path === SPINDLE_PROGRAM ? main : spindleOutput(f.path) ?? f.path}</span><small>{[f.what, used.has(f.path) ? 'on the side already' : ''].filter(Boolean).join(', ')}</small><span className="n">{f.size && !ASM_SOURCE.test(f.path) ? fmtBytes(f.size) : ''}</span></label>)}
          {!shown.length && <p className="spdl-none">{all.length ? 'No file has that in its name.' : 'The project has no files for a load yet.'}</p>}
        </div>
        {into == null && chosen.length > 1 && <div className="spdl-add-how"><label className="check"><input type="radio" name="spdl-each" checked={each} onChange={() => setEach(true)} />A load each: a call of the loader for every file</label><label className="check"><input type="radio" name="spdl-each" checked={!each} onChange={() => setEach(false)} />One load: all of them in one call</label></div>}
      </div>
      <div className="modal-foot"><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={!chosen.length} onClick={() => onAdd(chosen, each)}>{chosen.length ? `Add ${chosen.length} file${chosen.length === 1 ? '' : 's'}` : 'Add'}</button></div>
    </Modal>
  );
}
