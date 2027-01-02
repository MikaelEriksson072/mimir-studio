/* A cartridge in the Assembler tab (spec 10.7, Cartridge): what the project's cartridge comes to as its sources are typed
 * (lib/cart-project.ts has it for the tab Cartridge), the file with its names and macros kept as it is, and the .crt built
 * with the project's assembler. */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ASM_SOURCE, cartBetween, cartC64, cartFileText, cartFront, cartIsHere, cartLabelsOf, cartMacrosOf, cartNames, cartNamesIn, cartParts, cartPaths, cartSpaces, cartStems, cartUses, newCart, spindleCheck,
  CART_FILE_MARK, CART_FILES, CART_PROGRAM, type AsmCheck, type CartBytes, type CartPlan, type CartProfileKey, type CartProject,
} from '@mimir/core';
import { cartGone, makeCart, useCart, type CartThen } from '../lib/cart-project';
import { errorText } from '../lib/util';
import { firstOf, folderOf, importsFile, later, takeFiles, useParts, type PartsBuilt, type PartsDebug, type PartsWorkIn } from './useParts';

const kr = window.kr;

export interface CartWorkIn extends PartsWorkIn<CartThen, PartsBuilt> { cart: CartProject | null }

export function useCartWork(o: CartWorkIn) {
  const now = useRef(o); now.current = o;
  const { cart, quiet, lang, check, loaded, main } = o;
  const paths = useMemo(() => (cart ? cartPaths(cart) : []), [cart]);
  // (the files that are in it, and the sources among them assembled)
  const { entryOf, raw, parts, reader, now: partsRef, fresh, good } = useParts(o, paths);
  const readerRef = useRef(reader); readerRef.current = reader;
  const planOf = (p: CartProject, read: ReturnType<typeof reader>): Promise<CartPlan> =>
    makeCart(p, [...new Set([...p.placements, ...p.resources].map(x => x.path))].map((path): [string, CartBytes] => [path, read(path)]));

  // what it comes to, worked out in the worker each time something of it has changed; `of`: what it was worked out of
  const given = useMemo(() => ({ cart, check, parts, raw, entryOf, main, quiet, loaded }), [cart, check, parts, raw, entryOf, main, quiet, loaded]);
  const givenRef = useRef(given); givenRef.current = given;
  const [done, setDone] = useState<{ of: typeof given; plan: CartPlan } | null>(null);
  const doneRef = useRef(done); doneRef.current = done;
  const round = useRef(0);
  useEffect(() => {
    const n = ++round.current, p = given.cart;
    if (!p) { setDone(null); useCart.setState({ plan: null, of: null, making: false }); return; }
    if (!given.loaded) return;
    useCart.setState({ making: true });
    // (its sources are still those of the texts before: asked when they have been assembled)
    if (!fresh()) return;
    void (async () => {
      await later(20);
      if (n !== round.current) return;
      try {
        const plan = await planOf(p, readerRef.current());
        if (n !== round.current) return;
        setDone({ of: given, plan });
        useCart.setState({ plan, of: p, making: false });
      } catch (e) { if (n === round.current) { useCart.setState({ making: false }); now.current.toast(`The cartridge was not worked out: ${errorText(e)}`, 'err'); } }
    })();
  }, [given]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- the file with the names and the macros ---- */
  const checkOf = (path: string): AsmCheck | null => (path === CART_PROGRAM ? now.current.check : partsRef.current[path]?.check ?? null);
  const stems = useMemo(() => { if (!cart) return []; const s = cartStems(cart); return [...s.placements, ...s.resources]; }, [cart]);
  const uses = useMemo(() => (cart ? cartUses(Object.entries(quiet).filter(([p]) => ASM_SOURCE.test(p) && p !== cart.file).map(([, t]) => t), stems) : new Set<string>()), [cart, quiet, stems]);
  const usesRef = useRef(uses); usesRef.current = uses;
  useEffect(() => { useCart.setState({ uses: [...uses] }); }, [uses]);
  /** the text it is to have; null: that is not known now (a plan of what there was before, a file that is read) */
  const wanted = (): string | null => {
    const d = doneRef.current, n = now.current;
    if (!n.cart || !d || d.of !== givenRef.current || d.plan.waits || !fresh()) return null;
    return cartFileText(n.cart, d.plan, { checkOf, uses: usesRef.current, was: (n.textNow(n.cart.file) ?? '').replace(/\r\n/g, '\n'), lang: n.lang });
  };
  /** the file is as the cartridge says (a file kept with CR and LF is the same) */
  const sameFile = (): boolean => { const t = wanted(), n = now.current; return t != null && n.textNow(n.cart!.file)?.replace(/\r\n/g, '\n') === t; };
  const writing = useRef(false);
  useEffect(() => {
    const p = now.current;
    if (!cart || o.debugging || writing.current) return;
    const t = wanted();
    if (t == null || p.textNow(cart.file)?.replace(/\r\n/g, '\n') === t) return;
    if (entryOf.has(cart.file) || cart.file in quiet) { p.putText(cart.file, t); return; }
    writing.current = true;
    void p.change({ dir: p.dir, op: 'file', path: cart.file, text: t }).finally(() => { writing.current = false; });
  }, [done, o.debugging, entryOf, quiet]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- what the tab Cartridge shows beside it, and the names the editor suggests ---- */
  // (nothing to import: a program that is copied to RAM with nothing else in the cartridge has no use for any of it)
  const needs = !!cart && !!done && done.of.cart === cart && cartMacrosOf(cart, done.plan).length > 0;
  const imported = !needs || !main || importsFile(quiet, main, cart.file);
  useEffect(() => {
    useCart.setState({ files: o.files.filter(f => !f.dir).map(f => ({ path: f.path, size: f.size, source: ASM_SOURCE.test(f.path) })), main, imported, debugging: o.debugging });
  }, [o.files, main, imported, o.debugging]);
  useEffect(() => {
    const rom = (cart?.placements ?? []).flatMap(x => { const p = x.role !== 'boot' && x.path !== CART_PROGRAM ? parts[x.path] : null; return p?.ok ? [p.check] : []; }), was = useCart.getState().rom;
    if (rom.length !== was.length || rom.some((c, i) => c !== was[i])) useCart.setState({ rom });
  }, [cart, parts]);
  const outputs = check?.ok ? check.asm.files : undefined;
  useEffect(() => { useCart.setState({ outputs: (outputs ?? []).filter(f => f.bytes && f.type !== 'd64').map(f => ({ name: f.name, size: f.bytes!.length })) }); }, [outputs]);
  useEffect(() => {
    const p = done?.of.cart;
    if (!p || p !== cart) { if (!cart) useCart.setState({ names: new Map() }); return; }
    const labels = cartLabelsOf(p, done.plan, checkOf, cartNamesIn(now.current.textNow(p.file) ?? ''), { boot: false });
    useCart.setState({ names: cartNames(p, done.plan, labels) });
  }, [done, cart]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- the cartridge built ---- */
  /** it is worked out of all the files as they are now, and the file with the names is written: what the assembler reads
   *  next is all of the same cartridge (twice in a row: what one source changes the others are worked out from again) */
  const settled = async (): Promise<boolean> => {
    for (let i = 0, good = 0; i < 400; i++) {
      const n = now.current, d = doneRef.current;
      const all = n.loaded && n.texts === n.quiet && !!d && d.of === givenRef.current && !d.plan.waits && fresh() && (n.debugging || sameFile());
      good = all ? good + 1 : 0;
      if (good === 2) return true;
      await later(40);
    }
    return false;
  };
  const wrong = (plan: CartPlan): string => plan.notes.find(x => x.level === 'err')?.text ?? 'a file of it is still being read';
  /** what stops it from being made, said: with the build when there was one */
  const no = (text: string, built: boolean): null => { if (built) now.current.failed(text); now.current.toast(text, 'err'); return null; };
  const busy = (t: string | null) => useCart.setState({ busy: t });
  /** the sources built with the project's assembler, and the cartridge made of them written beside the program; null: it
   *  was not (said why) */
  const buildCart = async (start = false): Promise<PartsBuilt | null> => {
    if (!now.current.cart || useCart.getState().busy) return null;
    // (while it is debugged the sources stand still, and so does the file with the names)
    if (now.current.debugging && (start || !sameFile())) {
      if (!start) { now.current.toast('Stop debugging first: the cartridge has changed, and the file with its names is written when the Debug is over', 'warn'); return null; }
      now.current.stopDebug();
      for (let i = 0; i < 50 && now.current.debugging; i++) await later(20);
    }
    busy('Building the program…');
    try {
      if (!await settled()) return no('The cartridge is not made: a file of it is still being read', false);
      const b = await now.current.doBuild();
      if (!b) return null;
      const p = now.current.cart, built: Record<string, Uint8Array> = {};
      if (!p) return null;
      if (/\.prg$/i.test(b.prgPath)) built[CART_PROGRAM] = b.prg;
      else return no('The cartridge is not made: the main source builds a disk or a cartridge of its own, and it is to build a program', true);
      for (const path of cartPaths(p).filter(x => ASM_SOURCE.test(x))) {
        busy(`Building ${path}…`);
        const prg = await now.current.buildPart(path);
        if (!prg) return null;
        built[path] = prg;
      }
      busy('Making the cartridge…');
      if (!await settled()) return no('The cartridge is not made: a file of it is still being read', true);
      const plan = await planOf(p, readerRef.current(built)), n = now.current;
      if (!plan.ok || !plan.image) return no(`The cartridge is not made: ${wrong(plan)}`, true);
      // (beside the program: in the folder the assembler writes in, when that is in the project's)
      const root = `${n.dir.replace(/\\/g, '/').replace(/\/+$/, '')}/`, prg = b.prgPath.replace(/\\/g, '/');
      const path = `${prg.toLowerCase().startsWith(root.toLowerCase()) ? folderOf(prg.slice(root.length)) : `${folderOf(b.main)}out/`}${p.output}`;
      try { await kr!.assemblerWrite({ dir: n.dir, path, bytes: plan.image }); } catch (e) { return no(`${path} was not written: ${errorText(e)}`, true); }
      await n.relist();
      useCart.setState({ built: path });
      return { full: `${root}${path}`.replace(/\//g, '\\'), path, bytes: plan.image, name: p.output, vsPath: b.vsPath };
    } catch (e) { return no(`The cartridge is not made: ${errorText(e)}`, true); } finally { busy(null); }
  };

  const acts = {
    build: async (then: CartThen) => {
      const crt = then === 'debug' ? null : await buildCart(then !== 'none');
      if (!crt && then !== 'debug') return;
      if (then === 'none') { now.current.toast(`Made ${crt!.path}: ${Math.round(crt!.bytes.length / 1024)} KB`, 'ok'); return; }
      await now.current.start(then, crt);
    },
    begin: async (profile: CartProfileKey) => {
      const n = now.current;
      if (n.debugging) { n.toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); return; }
      if (!n.main) { n.toast('There is no main source yet: + in the file list makes one', 'warn'); return; }
      // (a file of the name that is somebody else's is left alone)
      const has = (p: string) => n.files.some(f => f.path.toLowerCase() === p.toLowerCase()), at = folderOf(n.main);
      let file = `${at}${CART_FILES.include}`;
      for (let i = 2; has(file) && !(n.textNow(file) ?? '').includes(CART_FILE_MARK); i++) file = `${at}${CART_FILES.include.replace('.', `${i}.`)}`;
      // (a program for $8000 runs where it lies; any other is copied to where it was made for)
      const prg = n.check?.ok ? n.check.asm.prg : null, load = prg ? prg[0] | (prg[1] << 8) : 0x0801;
      n.onInfo('Make it a cartridge', { main: n.main, cart: newCart(n.name, file, profile, load >= 0x8000 && load < 0xa000 ? 'payload' : 'wrapped') });
    },
    takeIn: (list: readonly { name: string; bytes: Uint8Array }[]) => takeFiles(now.current, list),
    importMacros: () => { const n = now.current; if (n.debugging) n.toast('Stop debugging first: the code cannot change while it is debugged', 'warn'); else if (n.cart) n.importInto(n.cart.file); },
    save: async () => {
      const crt = await buildCart();
      if (!crt) return;
      try {
        const s = await kr!.saveFile({ name: crt.name, bytes: crt.bytes, title: 'Save the cartridge' });
        if (s) now.current.toast(`Saved ${s.path}`, 'ok');
      } catch (e) { now.current.toast(`The cartridge was not saved: ${errorText(e)}`, 'err'); }
    },
  };
  const actsRef = useRef(acts); actsRef.current = acts;
  useEffect(() => {
    const a = () => actsRef.current;
    useCart.setState({ acts: { build: t => a().build(t), begin: p => a().begin(p), takeIn: f => a().takeIn(f), importMacros: () => a().importMacros(), save: () => a().save() } });
    return cartGone;
  }, []);

  return {
    build: buildCart,
    /** for the debugger: the cartridge as Mimir assembles it, and its sources */
    forDebug: async (): Promise<PartsDebug | null> => {
      if (!await settled()) { now.current.toast('A file of the cartridge is still being read', 'warn'); return null; }
      const n = now.current, c = n.check, plan = doneRef.current!.plan;
      if (!c?.ok) { n.toast(`The program does not assemble in Mimir${c ? `: ${firstOf(c)}` : ''}`, 'warn'); return null; }
      if (!plan.ok || !plan.image) { n.toast(`The cartridge is not made: ${wrong(plan)}`, 'err'); return null; }
      const list = cartParts(plan, n.cart!, checkOf), crt = plan.image, all = list.map(x => x.check), spaces = cartSpaces(list, plan.profile.bankSize);
      return {
        check: spindleCheck(all[0] ?? c, all.slice(1)), all: all.length ? all : [c],
        machine: (x, m) => cartC64(x, crt, plan, list, m, spaces),
        // (the C64 stands at the first instruction in the cartridge: of a program that is copied to RAM the one that does)
        atStart: m => m.cpu.pc === plan.entry && (!list.length || cartIsHere(list[0], m, m.cpu.pc) || (!plan.inRam && list.some(p => p.bank === 0 && cartIsHere(p, m, m.cpu.pc)))),
        isHere: (x, m, pc) => { const p = list.find(y => y.check === x); return p ? cartIsHere(p, m, pc) : list.some(y => cartIsHere(y, m, pc)); },
        front: m => cartFront(list, m, m.cpu.pc),
        between: pc => cartBetween(plan, pc),
        keptAt: spaces.at, program: spaces.program,
      };
    },
    /** the sources beside the program as they are assembled now, for the lines it does not have */
    parts: good,
  };
}
