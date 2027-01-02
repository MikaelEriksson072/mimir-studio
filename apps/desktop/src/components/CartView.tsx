/* The tab Cartridge of an Assembler project (spec 10.7): what is in the cartridge the project is built as. Placements are
 * used where they lie in it, resources are brought to RAM when the program asks for them; beside the two lists the kind
 * of cartridge, its banks with what is in each, the macros and the names the sources use, and Mimir's routines. What it
 * all comes to is worked out in the Assembler tab (useCartWork.ts). */
import { useId, useMemo, useState, type DragEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import {
  cartBanks, cartCall, cartFileName, cartHasAddress, cartImport, cartIsSource, cartMacrosOf, cartOutputFile, cartOutputName, cartProfile, cartRunsInRam, cartStems, cartTitle, h2, h4,
  ASM_SOURCE, CART_ALIGNS, CART_ITEMS_MAX, CART_PROFILES, CART_PROGRAM, CART_ROLES, CART_ZP_BYTES,
  type AsmProjectInfo, type CartForm, type CartNote, type CartOf, type CartPlacement, type CartPlan, type CartPlanItem, type CartProfileKey, type CartProject, type CartResource, type CartRole, type CartWindow,
} from '@mimir/core';
import { useCart, type CartThen } from '../lib/cart-project';
import { Icon } from '../lib/icons';
import { cx, errorText, fmtBytes, store } from '../lib/util';
import { useAsmLink } from '../store/asmlink';
import { useUi } from '../store/ui';
import { HelpTip } from './HelpTip';
import { AddFiles, addrOf, base, Field, kindOf, numOf, Say, Told, useFieldKeys, useMoves, type Toast } from './PartsView';
import { loadColor } from './SpindleDisk';
import { stemOf } from './useParts';

export interface CartViewProps { dir: string; info: AsmProjectInfo; onInfo: (label: string, change: Partial<AsmProjectInfo>) => void; toast: Toast }

export function CartView({ dir, info, onInfo, toast }: CartViewProps) {
  const p = info.cart ?? null;
  return p ? <Told.Provider value={toast}><Work key={dir} p={p} dir={dir} info={info} onInfo={onInfo} toast={toast} /></Told.Provider> : <Begin />;
}

/* ---- a project that is a program ---- */
function Begin() {
  const main = useCart(s => s.main), acts = useCart(s => s.acts), [kind, setKind] = useState<CartProfileKey>('magicdesk'), [busy, setBusy] = useState(false), id = useId();
  const go = async () => { if (busy || !acts) return; setBusy(true); try { await acts.begin(kind); } finally { setBusy(false); } };
  return (
    <div className="spdl spdl-begin">
      <div className="spdl-begin-in">
        <h2>Build your program as a cartridge</h2>
        <p>A cartridge starts as the C64 is turned on, with nothing to load. Mimir puts your program in one, and the rest of what it needs in the cartridge's other banks: more code, levels, music, pictures. It starts in Mimir's C64, in VICE and on a real C64.</p>
        <fieldset className="apt"><legend>Which cartridge</legend>
          <div className="apt-three">{CART_PROFILES.map(x => (
            <label key={x.key} className={cx('apt-card', kind === x.key && 'on')}><input type="radio" name={id} checked={kind === x.key} onChange={() => setKind(x.key)} aria-label={`Cartridge: ${x.title}`} /><span><b>{x.title}</b><small>{x.text}</small></span></label>))}</div>
        </fieldset>
        <div className="spdl-begin-ways"><button className="btn primary" disabled={!main || !acts || busy} onClick={() => void go()}><Icon name="cartridge" />Make {main ? base(main) : 'my program'} a cartridge</button></div>
        <p className="muted small">The sources stay as they are: a program for $0801 is packed in the cartridge, which copies it to RAM and starts it, and one for $8000 runs where it lies. The kind can be changed afterwards, and Ctrl+Z makes the project a program again. New project makes one from the start, with a second bank to go on from.</p>
      </div>
    </div>
  );
}

/* ---- what the lists say ---- */
const ROLES: Record<CartRole, string> = { boot: 'Boot', code: 'Code', data: 'Data', asset: 'Asset' };
const ROLE_TEXT: Record<CartRole, string> = { boot: 'The C64 starts with this', code: 'Code that the program calls', data: 'Tables and other data', asset: 'Graphics, music and the like' };
const FORMS: Record<CartForm, string> = { payload: 'PRG payload', raw: 'Raw output', loader: 'PRG loader', wrapped: 'Wrapped PRG' };
const FORM_TEXT: Record<CartForm, string> = {
  payload: 'Its bytes without the load address, used where they lie in the cartridge', raw: 'All of the file\'s bytes, also a load address first in it, used where they lie in the cartridge',
  loader: 'The cartridge copies the program to RAM and starts it there', wrapped: 'The program is packed: the cartridge unpacks it to RAM and starts it there',
};
const GRAPHICS = /\.(koa|kla|art|ocp|64c|chr|fnt|spr|spd|ctm|map|sid|mchr|mspr|scr|col|bmp|png|gif)$/i;
const roleOf = (path: string): CartRole => (path === CART_PROGRAM || ASM_SOURCE.test(path) ? 'code' : GRAPHICS.test(path) ? 'asset' : 'data');
const span = (at: number, size: number): string => `$${h4(at)}–$${h4(at + size - 1)}`;
const kbText = (kb: number): string => (kb >= 1024 ? `${kb / 1024} MB` : `${kb} KB`);
/** the first place in RAM that nothing of the cartridge's is put in, from a whole page; null: there is none */
function roomInRam(size: number, taken: readonly (readonly [number, number])[]): number | null {
  for (const [lo, hi] of [[0x2000, 0x8000], [0xc000, 0xd000], [0x0800, 0x2000]] as const) {
    for (let a: number = lo; a + size <= hi;) { const hit = taken.find(([b, e]) => b < a + size && e > a); if (!hit) return a; a = (hit[1] + 0xff) & ~0xff; }
  }
  return null;
}
/** which of the plan's each of a list is: the list may have changed since the plan was made */
function match(now: readonly { name: string; path: string }[], of: readonly { name: string; path: string }[]): number[] {
  const taken = new Set<number>();
  const first = now.map((x, i) => { const same = (j: number) => !taken.has(j) && of[j]?.path === x.path && of[j]?.name === x.name, j = same(i) ? i : of.findIndex((_, k) => same(k)); if (j >= 0) taken.add(j); return j; });
  // (one that got another name is the one in its place)
  return first.map((j, i) => (j < 0 && now.length === of.length && !taken.has(i) ? i : j));
}

/* ---- a project that is one ---- */
type Pane = 'macros' | 'names' | 'runtime';
const PANES: [Pane, string][] = [['macros', 'Macros'], ['names', 'Names'], ['runtime', 'Runtime']];
type List = 'placements' | 'resources';

function Work({ p, dir, info, onInfo, toast }: CartViewProps & { p: CartProject }) {
  const st = useCart(), plan = st.plan, profile = cartProfile(p.profile), stems = useMemo(() => cartStems(p), [p]);
  const at = useMemo(() => ({ placements: match(p.placements, st.of?.placements ?? []), resources: match(p.resources, st.of?.resources ?? []) }), [p, st.of]);
  const [hot, setHot] = useState<string | null>(null), [pick, setPick] = useState<string | null>(null), lit = hot ?? pick;
  const [pane, setPane] = useState<Pane>(() => store.get<Pane>('kr.cart.pane', 'macros')), [adding, setAdding] = useState<List | null>(null);
  useFieldKeys();

  const set = (label: string, change: Partial<CartProject>) => onInfo(label, { cart: { ...p, ...change } });
  const setPlace = (label: string, i: number, change: Partial<CartPlacement>) => set(label, { placements: p.placements.map((x, k) => (k === i ? { ...x, ...change } : x)) });
  const setRes = (label: string, i: number, change: Partial<CartResource>) => set(label, { resources: p.resources.map((x, k) => (k === i ? { ...x, ...change } : x)) });
  const moved = <T extends { name: string }>(l: readonly T[], from: number, to: number): T[] => { const out = l.slice(); out.splice(to, 0, ...out.splice(from, 1)); return out; };
  const places = useMoves<HTMLOListElement>(p.placements, (from, to) => { set(`Move ${p.placements[from].name}`, { placements: moved(p.placements, from, to) }); setPick(`p${to}`); });
  const loads = useMoves<HTMLOListElement>(p.resources, (from, to) => { set(`Move ${p.resources[from].name}`, { resources: moved(p.resources, from, to) }); setPick(`r${to}`); });

  /* what is in RAM when the program runs, for a place that is free */
  const inRam = (): [number, number][] => {
    const own = plan?.routines, size = (path: string) => st.files.find(f => f.path === path)?.size ?? 0x1000;
    return [
      ...(plan ? [...plan.placements, ...plan.resources].flatMap((x): [number, number][] => (x.ram ? [[x.ram.at, x.ram.at + x.ram.size]] : [])) : []),
      ...p.resources.flatMap((x): [number, number][] => (x.at != null ? [[x.at, x.at + size(x.path)]] : [])), [own?.ram ?? p.routines, own ? own.ram + own.size : p.routines + 0x300],
    ];
  };
  const resource = (name: string, path: string, size: number, taken: [number, number][], whole = false): CartResource => {
    // (a file that does not say where it goes is put where there is room, and can be moved)
    const where = cartIsSource(path) || cartHasAddress(path) || !size ? null : roomInRam(size, taken);
    if (where != null) taken.push([where, where + size]);
    return { name, path, whole, packed: true, at: where, bank: null };
  };
  const placement = (name: string, path: string, boot: boolean): CartPlacement => ({ name, path, role: boot ? 'boot' : roleOf(path), form: 'payload', window: 'auto', bank: null, offset: null, align: 1 });
  const add = (list: List, files: { path: string; size: number }[]) => {
    if (!files.length) return;
    if (p.placements.length + p.resources.length + files.length > CART_ITEMS_MAX) { toast(`A cartridge has at most ${CART_ITEMS_MAX} things in it`, 'warn'); return; }
    const label = files.length === 1 ? `Add ${files[0].path ? cartFileName(files[0].path) : 'the program'} to the cartridge` : `Add ${files.length} files to the cartridge`, name = (x: string) => (x === CART_PROGRAM ? 'main' : stemOf(x));
    if (list === 'placements') { const boots = p.placements.some(x => x.role === 'boot'); set(label, { placements: [...p.placements, ...files.map((f, i) => placement(name(f.path), f.path, !boots && !i))] }); setPick(`p${p.placements.length}`); return; }
    const taken = inRam();
    set(label, { resources: [...p.resources, ...files.map(f => resource(name(f.path), f.path, f.size, taken))] }); setPick(`r${p.resources.length}`);
  };
  const sizeOf = (path: string): number => st.files.find(f => f.path === path)?.size ?? st.outputs.find(f => `>${f.name}` === path)?.size ?? 0;
  const toResource = (i: number) => { const x = p.placements[i]; set(`${x.name} is brought to RAM`, { placements: p.placements.filter((_, k) => k !== i), resources: [...p.resources, resource(x.name, x.path, sizeOf(x.path), inRam(), x.form === 'raw')] }); setPick(`r${p.resources.length}`); };
  const toPlacement = (i: number) => { const x = p.resources[i]; set(`${x.name} is used in the cartridge`, { resources: p.resources.filter((_, k) => k !== i), placements: [...p.placements, { ...placement(x.name, x.path, false), form: x.whole ? 'raw' : 'payload' }] }); setPick(`p${p.placements.length}`); };
  /** the role of a placement: the one that started the cartridge before is code then, where it lies */
  const setRole = (i: number, role: CartRole) => set(`${p.placements[i].name}: ${ROLES[role]}`, {
    placements: p.placements.map((x, k) => (k === i ? { ...x, role, ...(role !== 'boot' && cartRunsInRam(x) ? { form: 'payload' as const } : {}), ...(role === 'boot' ? { bank: null } : {}) } : role === 'boot' && x.role === 'boot' ? { ...x, role: 'code', ...(cartRunsInRam(x) ? { form: 'payload' as const } : {}) } : x)),
  });
  const rename = (list: List, i: number, t: string): boolean | string => {
    const v = t.trim().slice(0, 60), old = stems[list][i];
    if (!v) return 'it has a name';
    const next: CartProject = { ...p, [list]: p[list].map((x, k) => (k === i ? { ...x, name: v } : x)) }, now = cartStems(next)[list][i];
    if (now !== old && st.uses.some(u => u.startsWith(`${old}_`))) toast(`Its names in the sources begin with ${now}_ now: change ${old}_ there`, 'warn');
    onInfo(`Name it ${v}`, { cart: next });
    return true;
  };

  const goLine = (file: string, line: number) => { useUi.getState().set({ tab: 'asm' }); useAsmLink.getState().request('line', { at: file, line }); };
  const open = (path: string) => { const f = path === CART_PROGRAM ? st.main : path; if (f) goLine(f, 1); };
  /** put where the caret is in the Assembler: a macro's call (an argument can be a place to type in), or a name */
  const insert = (text: string, name: string, call: boolean) => {
    useUi.getState().set({ tab: 'asm' });
    useAsmLink.getState().request('insert', { insert: { text, call, own: true, block: false, lang: info.lang, name, macro: call ? name : null, library: '' } });
  };
  const callMacro = (name: string, args: string[]) => insert(cartCall(name, args, info.lang), name, true);
  /** the routines in other banks that can be called, and those of one of them */
  const routines = useMemo(() => [...st.names].flatMap(([n, x]) => (x.label != null && p.placements.some((y, i) => y.role === 'code' && stems.placements[i] === x.stem) ? [{ name: n, stem: x.stem }] : [])), [st.names, p, stems]);

  const notes = plan?.notes ?? [], errs = notes.filter(n => n.level === 'err').length, general = notes.filter(n => !n.of || n.of.list === 'mimir');
  const notesOf = (list: List, i: number): CartNote[] => { const k = at[list][i]; return k < 0 ? [] : notes.filter(n => n.of?.list === list && n.of.index === k); };
  const itemOf = (list: List, i: number): CartPlanItem | undefined => (at[list][i] < 0 ? undefined : plan?.[list][at[list][i]]);
  const S = profile.bankSize, banked = profile.banking != null;
  const rowKeys = (items: readonly { path: string }[]): string[] => { const seen = new Map<string, number>(); return items.map(x => { const n = seen.get(x.path) ?? 0; seen.set(x.path, n + 1); return `${x.path}\0${n}`; }); };
  const pKeys = rowKeys(p.placements), rKeys = rowKeys(p.resources);
  const build = (then: CartThen) => { void st.acts?.build(then); };

  const over = (e: DragEvent) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
  const drop = (e: DragEvent, list: List) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); e.stopPropagation();
    const files = [...e.dataTransfer.files];
    void (async () => {
      const read = await Promise.all(files.map(async f => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
      const paths = await st.acts?.takeIn(read) ?? [];
      add(list, paths.map((path, i) => ({ path, size: read[i]?.bytes.length ?? 0 })));
    })().catch((x: unknown) => toast(`The files were not taken in: ${errorText(x)}`, 'err'));
  };

  const head = (list: List, i: number, x: CartPlacement | CartResource, color: number, where: ReactNode, more: ReactNode, step: (i: number, by: 'up' | 'down', e: ReactMouseEvent) => void) => {
    const n = p[list].length, key = `${list[0]}${i}`, file = x.path === CART_PROGRAM && st.main ? st.main : cartFileName(x.path), code = cartIsSource(x.path);
    return {
      li: { className: cx('spdl-load', 'crtp-item', lit === key && 'lit', pick === key && 'on'), style: { ['--load' as string]: loadColor(color) }, onMouseEnter: () => setHot(key), onMouseLeave: () => setHot(null), onMouseDown: () => setPick(key) },
      head: (
        <div className="spdl-load-head">
          <span className="crtp-color" aria-hidden />
          <Field className="spdl-name" value={x.name} label={`Name of ${file}`} title={`In the sources its names begin with ${stems[list][i]}_`} take={t => rename(list, i, t)} />
          {code ? <button className="spdl-file-name" title={`${kindOf(x.path)}: open it`} onClick={() => open(x.path)}>{file}</button> : <span className="spdl-file-name" title={cartOutputFile(x.path) != null ? `${file}: ${kindOf(x.path)}` : x.path}>{file}</span>}
          <span className="crtp-at">{where}</span>
          <span className="spdl-tools">
            {more}
            <button className="icon-btn" title="Earlier in the list" aria-label={`Move ${x.name} up`} disabled={!i} data-move="up" onClick={e => step(i, 'up', e)}><Icon name="up" /></button>
            <button className="icon-btn" title="Later in the list" aria-label={`Move ${x.name} down`} disabled={i === n - 1} data-move="down" onClick={e => step(i, 'down', e)}><Icon name="down" /></button>
            <button className="icon-btn" title="Take it out of the cartridge (the file stays in the project)" aria-label={`Remove ${x.name}`} onClick={() => { set(`Take ${x.name} out of the cartridge`, { [list]: p[list].filter((_, k) => k !== i) }); setPick(null); setHot(null); }}><Icon name="trash" /></button>
          </span>
        </div>),
    };
  };
  const bankField = (x: CartPlacement | CartResource, q: CartPlanItem | undefined, take: (bank: number | null) => void, label = 'Bank') => (
    <label><span>{label}</span><Field value={x.bank != null ? String(x.bank) : ''} placeholder={q?.bank != null ? String(q.bank) : 'any'} width="4em" label={`${label} of ${x.name}`} title={x.bank == null ? 'Empty: where there is room, now as shown' : 'Empty: where there is room'}
      take={t => { if (!t.trim()) { take(null); return true; } const n = numOf(t), last = cartBanks(profile, p.size || profile.sizes[profile.sizes.length - 1]) - 1; if (n == null || n > last) return last ? `a bank from 0 to ${last}` : '0, or empty'; take(n); return true; }} /></label>
  );

  return (
    <div className="spdl crtp">
      <div className="spdl-bar-top">
        <span className="crtp-title"><Icon name="cartridge" /><b>{p.name}</b><span>{profile.title}{plan ? `, ${kbText(plan.kb)}` : ''}</span></span>
        <span className="grow" />
        {st.busy ? <span className="spdl-busy" role="status"><span className="spinner" />{st.busy}</span>
          : <span className={cx('spdl-state', errs ? 'bad' : plan?.ok ? 'ok' : '')} role="status">{!plan || plan.waits ? 'Reading the files…' : errs ? `${errs} thing${errs === 1 ? '' : 's'} to put right` : 'The cartridge is ready to build'}</span>}
        <button className="btn" disabled={!!st.busy} onClick={() => build('none')} title={`Build the program and its parts with the project's assembler, and write ${p.output} beside the program`}><Icon name="cartridge" />Build cartridge</button>
        <button className="btn primary" disabled={!!st.busy} onClick={() => build('mimir')} title="Build the cartridge and turn Mimir's C64 on with it, with the debugger beside it"><Icon name="play" />Run in Mimir</button>
        <button className="btn" disabled={!!st.busy} onClick={() => build('vice')} title="Build the cartridge and start it in VICE"><Icon name="play" />VICE</button>
        <button className="icon-btn" disabled={!!st.busy} onClick={() => void st.acts?.save()} title="Build the cartridge and save it elsewhere…" aria-label="Build the cartridge and save it elsewhere"><Icon name="download" /></button>
        <HelpTip label="How a cartridge works" align="right">
          <b>How it starts.</b> The C64 looks at $8000 as it is turned on. It finds your program there, and goes to it with nothing loaded and nothing typed.<br /><br />
          <b>Placements</b> are used where they lie: the C64 sees {S / 1024} KB of the cartridge at a time, from $8000{banked ? <>, a bank. <code>{cartCall('CartCall', ['PART2_BANK', 'PART2_show'], info.lang)}</code> calls a routine in another bank, and comes back</> : ''}.<br /><br />
          <b>Resources</b> are packed in the cartridge, wherever there is room. <code>{cartCall('CartLoad', ['LEVEL1_ID'], info.lang)}</code> unpacks one to RAM.<br /><br />
          <b>The names</b> and the macros are in {base(p.file)}, which Mimir writes as you change things here.
        </HelpTip>
      </div>

      <div className="spdl-cols">
        <div className="spdl-left">
          {!st.imported && st.main && <Say level="warn">{base(st.main)} does not import {base(p.file)}, where the names and the macros are. <button className="btn tiny" onClick={() => st.acts?.importMacros()}>Import it</button></Say>}
          {general.map((n, i) => <Say key={i} level={n.level}>{n.text}</Say>)}

          <section onDragOver={over} onDrop={e => drop(e, 'placements')} aria-label="Placements">
            <div className="spdl-head crtp-head"><h3>Placements</h3><small>the program, and what is used where it lies in the cartridge</small><span className="grow" /><button className="btn small" onClick={() => setAdding('placements')}><Icon name="plus" />Add placements…</button></div>
            <ol className="spdl-loads" ref={places.list}>
              {p.placements.map((x, i) => {
                const q = itemOf('placements', i), boot = x.role === 'boot', ram = cartRunsInRam(x), own = cartIsSource(x.path), called = routines.find(r => r.stem === stems.placements[i])?.name;
                const where = !q || q.waits ? 'reading…' : ram && q.ram ? <>RAM {span(q.ram.at, q.ram.size)}<small>{q.bank != null ? `${fmtBytes(q.size)}${q.packed ? ' packed' : ''} in the cartridge` : ''}</small></>
                  : q.at != null ? <>{banked ? `bank ${q.bank}, ` : ''}{span(q.at, q.size)}<small>{fmtBytes(q.size)}</small></> : q.size ? <small>{fmtBytes(q.size)}</small> : '';
                const h = head('placements', i, x, i, where, <>
                  {x.role === 'code' && banked && <button className="icon-btn" title={`Put the call of a routine in it where the caret is in the Assembler${called ? ` (${called})` : ''}`} aria-label={`Insert a call of ${x.name}`} onClick={() => callMacro('CartCall', [`${stems.placements[i]}_BANK`, called ?? `\${1:${stems.placements[i]}_routine}`])}><Icon name="codelib" /></button>}
                  {!boot && <button className="icon-btn" title="Make it a resource: packed, and brought to RAM when the program asks for it" aria-label={`Make ${x.name} a resource`} onClick={() => toResource(i)}><Icon name="chip" /></button>}
                </>, places.step);
                const wStart = x.window === 'romh' ? 0x2000 : 0, offAt = q?.at != null ? q.at - 0x8000 - wStart : -1;
                return (
                  <li key={pKeys[i]} {...h.li} aria-label={`Placement ${x.name}`}>
                    {h.head}
                    <div className="crtp-set">
                      <label><span>Role</span><select value={x.role} aria-label={`Role of ${x.name}`} title={ROLE_TEXT[x.role]} onChange={e => setRole(i, e.target.value as CartRole)}>{CART_ROLES.map(r => <option key={r} value={r} title={ROLE_TEXT[r]}>{ROLES[r]}</option>)}</select></label>
                      <label><span>Bytes</span><select value={x.form} aria-label={`Bytes of ${x.name}`} title={FORM_TEXT[x.form]} onChange={e => setPlace(`${x.name}: ${FORMS[e.target.value as CartForm]}`, i, { form: e.target.value as CartForm })}>
                        {(Object.keys(FORMS) as CartForm[]).filter(f => boot || f === 'payload' || f === 'raw' || f === x.form).map(f => <option key={f} value={f} title={FORM_TEXT[f]}>{FORMS[f]}</option>)}</select></label>
                      {!ram && (S === 0x4000 || x.window === 'romh') && <label><span>Window</span><select value={x.window} aria-label={`Window of ${x.name}`} title="Which half of the 16 KB the C64 sees it is in: ROML is $8000-$9FFF, ROMH is $A000-$BFFF" onChange={e => setPlace(`${x.name}: ${e.target.value}`, i, { window: e.target.value as CartWindow })}><option value="auto">Auto</option><option value="roml">ROML</option><option value="romh">ROMH</option></select></label>}
                      {((!ram && !boot && banked) || !!x.bank) && bankField(x, q, bank => setPlace(bank == null ? `${x.name} in any bank` : `${x.name} in bank ${bank}`, i, { bank }))}
                      {!ram && <label><span>Offset</span><Field value={x.offset != null ? `$${h4(x.offset)}` : ''} placeholder={offAt >= 0 ? `$${h4(offAt)}` : 'auto'} width="5em" label={`Offset of ${x.name}`} title={own ? 'How far into the window it lies. Empty: where the source is assembled to (* = $8000 is offset $0000)' : 'How far into the window it lies. Empty: where there is room'}
                        take={t => { if (!t.trim()) { setPlace(`${x.name} where it belongs`, i, { offset: null }); return true; } const n = addrOf(t), most = x.window === 'auto' ? S : 0x2000; if (n == null || n >= most) return `from $0000 to $${h4(most - 1)}`; setPlace(`${x.name} at offset $${h4(n)}`, i, { offset: n }); return true; }} /></label>}
                      {!ram && !boot && x.offset == null && !own && (q?.found ?? true) && <label><span>Align</span><select value={x.align} aria-label={`Align ${x.name}`} title="It begins at an address this goes into: 256 for a table in a page, 2048 for a charset" onChange={e => setPlace(`${x.name} aligned to ${e.target.value}`, i, { align: Number(e.target.value) })}>{CART_ALIGNS.map(a => <option key={a} value={a}>{a}</option>)}</select></label>}
                      {boot && <p>{ram ? `${FORM_TEXT[x.form]}.` : 'It runs where it lies, in bank 0.'}</p>}
                    </div>
                    {notesOf('placements', i).map((n, k) => <Say key={k} level={n.level}>{n.text}</Say>)}
                  </li>
                );
              })}
            </ol>
            {!p.placements.length && <p className="spdl-none">Nothing starts the cartridge yet. Add the program.</p>}
          </section>

          <section onDragOver={over} onDrop={e => drop(e, 'resources')} aria-label="Resources">
            <div className="spdl-head crtp-head"><h3>Resources</h3><small>brought to RAM when the program asks for them</small><span className="grow" /><button className="btn small" onClick={() => setAdding('resources')}><Icon name="plus" />Add resources…</button></div>
            <ol className="spdl-loads" ref={loads.list}>
              {p.resources.map((x, i) => {
                const q = itemOf('resources', i), own = cartIsSource(x.path), id = `${stems.resources[i]}_ID`;
                const where = !q || q.waits ? 'reading…' : <>{q.ram ? <>RAM {span(q.ram.at, q.ram.size)}</> : ''}<small>{q.bank != null ? `${banked ? `bank ${q.bank}, ` : ''}${fmtBytes(q.size)}${q.packed && q.ram ? ` packed, ${Math.round((100 * q.size) / q.ram.size)} %` : ''}` : ''}</small></>;
                const h = head('resources', i, x, p.placements.length + i, where, <>
                  <button className="icon-btn" title={`Put ${cartCall('CartLoad', [id], info.lang)} where the caret is in the Assembler`} aria-label={`Insert the call that loads ${x.name}`} onClick={() => callMacro('CartLoad', [id])}><Icon name="codelib" /></button>
                  <button className="icon-btn" title="Make it a placement: used where it lies in the cartridge" aria-label={`Make ${x.name} a placement`} onClick={() => toPlacement(i)}><Icon name="cartridge" /></button>
                </>, loads.step);
                return (
                  <li key={rKeys[i]} {...h.li} aria-label={`Resource ${x.name}`}>
                    {h.head}
                    <div className="crtp-set">
                      <label><span>In RAM at</span><Field value={x.at != null ? `$${h4(x.at)}` : ''} placeholder={q?.ram ? `$${h4(q.ram.at)}` : 'address'} width="5em" label={`Where in RAM ${x.name} is put`} title={own || cartHasAddress(x.path) ? 'Empty: where its load address says' : 'The file does not say where it goes'}
                        take={t => { if (!t.trim()) { setRes(`${x.name} where it says`, i, { at: null }); return true; } const n = addrOf(t); if (n == null) return 'an address, $0200 to $ffff'; setRes(`${x.name} at $${h4(n)}`, i, { at: n }); return true; }} /></label>
                      {q && !q.ram && !q.waits && x.at == null && !own && sizeOf(x.path) > 0 && <button className="btn tiny" title="The first place in RAM that nothing of the cartridge's is put in" onClick={() => { const n = roomInRam(sizeOf(x.path), inRam()); if (n == null) toast('No place in RAM is free of all the others: say yourself which it may write over', 'warn'); else setRes(`${x.name} at $${h4(n)}`, i, { at: n }); }}>Find a place</button>}
                      {(banked || !!x.bank) && bankField(x, q, bank => setRes(bank == null ? `${x.name} from any bank` : `${x.name} from bank ${bank}`, i, { bank }), 'From bank')}
                      <label className="check"><input type="checkbox" checked={x.packed} aria-label={`Pack ${x.name}`} onChange={e => setRes(e.target.checked ? `Pack ${x.name}` : `${x.name} as it is`, i, { packed: e.target.checked })} />Packed</label>
                      {!own && cartHasAddress(x.path) && !q?.tune && <label className="check" title="Its two first bytes are its load address: they are left out, unless they are wanted too"><input type="checkbox" checked={x.whole} aria-label={`The load address of ${x.name} too`} onChange={e => setRes(e.target.checked ? `All of ${x.name}` : `${x.name} without its load address`, i, { whole: e.target.checked })} />With its load address</label>}
                    </div>
                    {notesOf('resources', i).map((n, k) => <Say key={k} level={n.level}>{n.text}</Say>)}
                  </li>
                );
              })}
            </ol>
            {!p.resources.length && <p className="spdl-none">None yet. Levels, music and pictures go here: packed in the cartridge, and unpacked to RAM by <code>{cartCall('CartLoad', ['…'], info.lang)}</code>.</p>}
          </section>
        </div>

        <div className="spdl-right">
          <section aria-label="The cartridge">
            <h3>The cartridge</h3>
            <div className="crtp-set crtp-kind">
              <label><span>Type</span><select value={p.profile} aria-label="Type of cartridge" onChange={e => { const k = e.target.value as CartProfileKey; set(`A ${cartProfile(k).title} cartridge`, { profile: k, size: cartProfile(k).sizes.includes(p.size) && cartProfile(k).sizes.length > 1 ? p.size : 0 }); }}>{CART_PROFILES.map(x => <option key={x.key} value={x.key} title={x.text}>{x.title}</option>)}</select></label>
              {profile.sizes.length > 1 ? <label><span>Size</span><select value={p.size} aria-label="Size of the cartridge" onChange={e => set(Number(e.target.value) ? `${kbText(Number(e.target.value))}` : 'As large as it has to be', { size: Number(e.target.value) })}><option value={0}>Automatic{!p.size && plan ? ` (${kbText(plan.kb)})` : ''}</option>{profile.sizes.map(x => <option key={x} value={x}>{kbText(x)}</option>)}</select></label>
                : <label><span>Size</span><span className="crtp-fixed">{kbText(profile.sizes[0])}</span></label>}
              <label className="crtp-wide"><span>Name</span><Field value={p.name} label="The cartridge's name" title="What the .crt says it is called" take={t => { if (!t.trim()) return 'a name, up to 32 characters'; set(`Name the cartridge ${cartTitle(t)}`, { name: cartTitle(t) }); return true; }} /></label>
              <label><span>File</span><Field value={p.output} width="11em" label="The cartridge's file" title="Written beside the program when it is built" take={t => { if (!t.trim()) return 'a file name'; const n = cartOutputName(t); set(`The file ${n}`, { output: n }); return true; }} /></label>
              <label><span>Empty bytes</span><Field value={`$${h2(p.fill)}`} width="4em" label="What the empty bytes are" title="What is where nothing is: $FF is what an erased chip has" take={t => { const n = addrOf(t); if (n == null || n > 255) return 'a byte, $00 to $ff'; set(`Empty bytes $${h2(n)}`, { fill: n }); return true; }} /></label>
            </div>
            <p className="muted small">{profile.text}{profile.banking ? ` A bank is chosen with ${profile.banking}: the macros do it.` : ''}</p>
          </section>

          {plan && <Banks plan={plan} p={p} at={at} lit={lit} onHot={setHot} onPick={setPick} />}

          <div className="spdl-panes">
            <div className="spdl-tabs" role="tablist" aria-label="More of the cartridge">{PANES.map(([k, label]) => <button key={k} role="tab" aria-selected={pane === k} className={cx(pane === k && 'on')} onClick={() => { setPane(k); store.set('kr.cart.pane', k); }}>{label}</button>)}</div>
            {pane === 'macros' && plan && <Macros p={p} plan={plan} info={info} stems={stems} routines={routines} onInsert={callMacro} />}
            {pane === 'names' && <Names p={p} info={info} onInsert={n => insert(n, n, false)} />}
            {pane === 'runtime' && <Runtime p={p} plan={plan} set={set} />}
          </div>
          <div className="crtp-end"><button className="btn small badish" onClick={() => onInfo('Make it a program again', { cart: null })} title="The sources stay as they are; Ctrl+Z makes it a cartridge again">Make it a program again</button></div>
        </div>
      </div>
      {adding && <AddFiles title={adding === 'placements' ? 'Add placements' : 'Add resources'} text={adding === 'placements' ? `The program uses them where they lie in the cartridge: code, tables, characters. Each is at most ${S / 1024} KB, what the C64 sees at a time. A source is assembled by itself.` : 'The program brings them to RAM when it needs them. They are packed, and can be larger than a bank. A source is assembled by itself.'}
        from={{ files: st.files, outputs: st.outputs, main: st.main, takeIn: st.acts?.takeIn ?? null }} program={adding === 'placements' && !p.placements.some(x => x.path === CART_PROGRAM)} used={new Set([...p.placements, ...p.resources].map(x => x.path))} usedText="in the cartridge already" own={p.file} dir={dir} toast={toast}
        note={(_, size) => (adding === 'placements' && size > S ? 'larger than a bank: it can be a resource' : '')} onClose={() => setAdding(null)} onAdd={f => { add(adding, f); setAdding(null); }} />}
    </div>
  );
}

/* ---- the banks ---- */
interface At { placements: number[]; resources: number[] }
const OWN_KEY = 'own';
function Banks({ plan, p, at, lit, onHot, onPick }: { plan: CartPlan; p: CartProject; at: At; lit: string | null; onHot: (k: string | null) => void; onPick: (k: string | null) => void }) {
  const [spot, setSpot] = useState<string | null>(null), S = plan.profile.bankSize, used = plan.spans.reduce((n, s) => n + s.size, 0), all = plan.banks * S;
  const keyOf = (of: CartOf): { key: string; color: string } => {
    if (of.list === 'mimir') return { key: OWN_KEY, color: 'var(--fg-3)' };
    const i = at[of.list].indexOf(of.index);
    return i < 0 ? { key: '', color: 'var(--fg-3)' } : { key: `${of.list[0]}${i}`, color: loadColor(of.list === 'placements' ? i : p.placements.length + i) };
  };
  const rows = useMemo(() => { const out: CartPlan['spans'][] = Array.from({ length: plan.banks }, () => []); for (const s of plan.spans) out[s.bank]?.push(s); return out; }, [plan]);
  const say = (bank: number, offset: number, size: number, name: string) => `${plan.banks > 1 ? `Bank ${bank}, ` : ''}${span(0x8000 + offset, size)}: ${name}, ${size.toLocaleString('en-US')} byte${size === 1 ? '' : 's'}`;
  const shown = spot ?? (() => { const s = lit ? plan.spans.filter(x => keyOf(x.of).key === lit) : []; return s.length ? `${s[0].name}: ${s.length === 1 ? say(s[0].bank, s[0].offset, s[0].size, '').replace(/: , /, ', ') : plan.banks > 1 && s[0].bank !== s[s.length - 1].bank ? `banks ${s[0].bank} to ${s[s.length - 1].bank}` : `${s.length} pieces`}` : null; })();
  const columns = plan.banks > 32 ? 4 : plan.banks > 8 ? 2 : 1;
  return (
    <section className="crtp-banks-in" aria-label="The banks">
      <div className="spdl-disk-head"><h3>{plan.banks > 1 ? 'The banks' : 'What is in it'}</h3><span className="grow" /><small>{fmtBytes(used)} used, {fmtBytes(Math.max(0, all - used))} free{!p.size && plan.profile.sizes.length > 1 ? `; it grows by itself, to ${kbText(plan.profile.sizes[plan.profile.sizes.length - 1])}` : ''}</small></div>
      <div className={cx('crtp-banks', `c${columns}`)} role="img" aria-label={`${plan.banks} bank${plan.banks === 1 ? '' : 's'} of ${S / 1024} KB, ${fmtBytes(used)} used`} onMouseLeave={() => { setSpot(null); onHot(null); }}>
        {rows.map((spans, b) => (
          <div key={b} className={cx('crtp-bank', S === 0x4000 && 'two')}>
            <span>{b}</span>
            <div>{spans.map((s, i) => { const { key, color } = keyOf(s.of); return (
              <i key={i} className={cx(lit != null && lit !== key && 'dim')} style={{ left: `${(100 * s.offset) / S}%`, width: `${(100 * s.size) / S}%`, background: color }}
                onMouseEnter={() => { setSpot(say(s.bank, s.offset, s.size, s.name)); onHot(key === OWN_KEY || !key ? null : key); }} onClick={() => { if (key && key !== OWN_KEY) onPick(key); }} />); })}</div>
          </div>))}
      </div>
      <p className="spdl-spot">{shown ?? (S === 0x4000 ? `The left half${plan.banks > 1 ? ' of a bank' : ''} is at $8000 (ROML), the right half at $A000 (ROMH)` : `${plan.banks > 1 ? 'Each bank' : 'It'} is seen at $8000–$9FFF`)}</p>
    </section>
  );
}

/* ---- the macros ---- */
function Macros({ p, plan, info, stems, routines, onInsert }: { p: CartProject; plan: CartPlan; info: AsmProjectInfo; stems: { placements: string[]; resources: string[] }; routines: readonly { name: string; stem: string }[]; onInsert: (name: string, args: string[]) => void }) {
  const [open, setOpen] = useState<string | null>(null), [chosen, setChosen] = useState<Record<string, string>>({});
  const list = cartMacrosOf(p, plan), banks = p.placements.flatMap((x, i) => (x.role !== 'boot' ? [`${stems.placements[i]}_BANK`] : [])), ids = stems.resources.map(s => `${s}_ID`);
  /** what a macro's first argument can be chosen from, and the arguments for one of those */
  const choices: Record<string, { of: readonly string[]; args: (v: string) => string[] }> = {
    CartCall: { of: routines.map(r => r.name), args: v => [`${routines.find(r => r.name === v)!.stem}_BANK`, v] },
    CartBank: { of: banks, args: v => [v] }, CartLoad: { of: ids, args: v => [v] }, CartLoadTo: { of: ids, args: v => [v, '${1:address}'] },
  };
  if (!list.length) return <p className="muted small">This cartridge has no use for macros: it holds one program, which it copies to RAM and starts. With a resource or another placement in it there is something to load or to call.</p>;
  return (
    <div className="spdl-macros">
      <p className="muted small">Insert puts the call where the caret is in the Assembler. They come with <code>{cartImport(base(p.file), info.lang)}</code>, a file Mimir writes.</p>
      {list.map(m => {
        const c = choices[m.name], v = c?.of.length ? (c.of.includes(chosen[m.name]) ? chosen[m.name] : c.of[0]) : null;
        return (
          <div key={m.name} className={cx('spdl-macro', open === m.name && 'open')}>
            <div className="spdl-macro-row">
              <button className="spdl-macro-name" aria-expanded={open === m.name} onClick={() => setOpen(o => (o === m.name ? null : m.name))}><code>{m.name}</code><span>{m.title}</span></button>
              {v != null && <select aria-label={`What ${m.name} is for`} value={v} onChange={e => setChosen(x => ({ ...x, [m.name]: e.target.value }))}>{c.of.map(x => <option key={x} value={x}>{x}</option>)}</select>}
              <button className="btn tiny" aria-label={`Insert ${m.name}`} onClick={() => onInsert(m.name, v != null ? c.args(v) : m.args.map((a, i) => `\${${i + 1}:${a.name}}`))}>Insert</button>
            </div>
            {open === m.name && <div className="spdl-macro-more"><p>{m.text}</p>{m.args.length > 0 && <ul>{m.args.map(a => <li key={a.name}><code>{a.name}</code>: {a.text}</li>)}</ul>}</div>}
          </div>
        );
      })}
    </div>
  );
}

/* ---- the names ---- */
function Names({ p, info, onInsert }: { p: CartProject; info: AsmProjectInfo; onInsert: (name: string) => void }) {
  const names = useCart(s => s.names), [find, setFind] = useState(''), all = useMemo(() => [...names], [names]), q = find.trim().toLowerCase(), shown = all.filter(([n, x]) => !q || n.toLowerCase().includes(q) || x.text.toLowerCase().includes(q));
  if (!all.length) return <p className="muted small">What is added to the cartridge gets names here: its bank, its address, and the labels of a source of its own.</p>;
  return (
    <div className="crtp-names">
      <p className="muted small">What the sources can use, with <code>{cartImport(base(p.file), info.lang)}</code>. A click puts the name where the caret is in the Assembler.</p>
      {all.length > 12 && <input value={find} placeholder="Find a name" aria-label="Find a name" onChange={e => setFind(e.target.value)} />}
      <div>{shown.slice(0, 300).map(([n, x]) => <button key={n} onClick={() => onInsert(n)} aria-label={`Insert ${n}`}><code>{n}</code><code>{/_(BANK|ID|SIZE)$/.test(n) && x.label == null ? x.value : `$${h4(x.value)}`}</code><span>{x.text}</span></button>)}</div>
      {shown.length > 300 && <p className="muted small">and {shown.length - 300} more: type a part of the name</p>}
    </div>
  );
}

/* ---- Mimir's routines ---- */
function Runtime({ p, plan, set }: { p: CartProject; plan: CartPlan | null; set: (label: string, change: Partial<CartProject>) => void }) {
  const r = plan?.routines;
  return (
    <div className="spdl-set">
      <p className="muted small">{!r || !r.stays ? 'Mimir has nothing in this cartridge that stays in RAM: it has one bank to use, and nothing that is loaded.' : `Mimir's routines change the bank, call a routine in another one and load the resources. They are copied from bank 0 to RAM as the program starts${plan.inRam ? '' : ' (CartStart)'}, and stay there: ${r.size} bytes, ${span(r.ram, r.size)}.`}</p>
      <div className="crtp-set">
        <label><span>In RAM at</span><Field value={`$${h4(p.routines)}`} width="5em" label="Where Mimir's routines are in RAM" title="Where there is RAM whatever the cartridge shows: $0334-$7FFF or $C000-$CFFF" take={t => { const n = addrOf(t); if (n == null || n < 0x0200) return 'an address, $0334 to $7fff or $c000 to $cfff'; set(`The routines at $${h4(n)}`, { routines: n }); return true; }} /></label>
        <label><span>Zero page</span><Field value={`$${h2(p.zp)}`} width="4em" label="The routines' zero page" title={`${CART_ZP_BYTES} bytes from here on are used while a resource is loaded, free in between`} take={t => { const n = addrOf(t); if (n == null || n < 2 || n > 0x100 - CART_ZP_BYTES) return `from $02 to $${h2(0x100 - CART_ZP_BYTES)}`; set(`The routines' zero page at $${h2(n)}`, { zp: n }); return true; }} /></label>
      </div>
    </div>
  );
}
