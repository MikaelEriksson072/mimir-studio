/* Paint's MCP tools in the window (spec 13.11): core (mcp-paint.ts) reads what a client asks for, makes the picture it comes to
 * and writes the answers; here the picture is the one that is open in Paint, a change is one step of its Undo, what takes long is
 * done in Paint's own thread, and files go through the same dialogs as the tab's buttons. The picture is there whether the tab is
 * shown or not. The workspace (App.tsx) hands a call here with what it has of the window (`PntMcp`).
 *
 * A client is never given a place to write or read but the folder of the Assembler project that is open: where a file is, is the
 * user's to say in Windows' dialog, and a picture that is not saved goes only when they have answered Paint's own question. */
import {
  compile, convColors, LIBRARY_FOLDERS, liftRest, MCP_READ_ONLY, mcpPaintAnswer, mcpPaintDraw, mcpPaintEdit, mcpPaintKit, mcpPaintLook, mcpPaintNot, mcpPaintOrder, mcpPaintPicture, mcpPaintShow, mcpPaintWhere, mcpPaintWrong,
  PAINT_PALETTES, PAINT_TICKS, paintBytes, paintFileName, paintKind, paintView, pntFrameWord, playOrder, viewRgba, writePalette,
  type LibraryItem, type McpAnswer, type McpHeard, type McpPaintEnv, type McpPaintOrder, type McpPaintPlan, type McpPaintState, type PaintDoc, type Rgba, readSpriteAnim,
} from '@mimir/core';
import type { McpCallEvent } from '../../shared/mcp';
import { useLibrary } from '../store/library';
import type { McpPaintAsk, McpPaintShown } from '../store/mcp';
import { atFrame, atLayer, editPaint, loadPaint, paint, selectPaint, settlePaint, undoPaint, usePaint, usePaintPlay, whichPicture } from '../store/paint';
import { animText } from './anim-text';
import { mcpHear, mcpWhenGone } from './mcp-host';
import { framesOnly, oneFrame, paintWork } from './paint-adjust';
import { loadBrushes, putBrushes } from './paint-brushes';
import { useBrushes } from './paint-draw';
import { extOf, insteadOf, openPaintBytes, openPaintFile, openPaintThing, savePaint, savePaintAs, savePaintFile } from './paint-files';
import { addFilesAsFrames } from './paint-frames';
import { addPaintToLibrary } from './paint-library';
import { loadPalettes, putPalettes, usePalettes } from './paint-palettes';
import { startPaint, stopPaint } from './paint-play';
import { whenLetGo } from './paint-pointer';
import { fontsHere, textMask } from './paint-select';
import { isShowOut, makeShow, showNow } from './paint-show';
import { paletteToUltimate } from './paint-ultimate';
import { busyWith, docked, onlyLooking, pntUi, usePntAsk } from './paint-ui';
import { sight, sightOn } from './paint-view';
import { readPcPicture } from './picconv';
import { errorText } from './util';

/** what Paint opens of the library's and of a program's */
type Thing = Parameters<typeof openPaintThing>[0];
/** what the tools use of the window */
export interface PntMcp {
  access: 'read' | 'ask' | 'write';
  /** Paint's tab shown; `must`: though the client's own terminal is in view in another one, which is where the user types.
   *  Whether it is in view then */
  show: (must?: boolean) => boolean;
  /** the user asked in the dialog (McpApprove); false: they declined, or the client gave up */
  yes: (a: McpPaintAsk) => Promise<boolean>;
  /** graphics of the program that is open, named as an item of library_add; or why there are none */
  program: (item: Record<string, unknown>) => Promise<Thing | string>;
  /** the folder of the Assembler project that is open (null: none is) */
  folder: { read: (path: string) => Promise<{ bytes: Uint8Array; path: string } | null>; write: (files: { path: string; bytes: Uint8Array; isNew: boolean }[]) => Promise<void>; has: (path: string) => string | null } | null;
}
const no = (text: string): McpAnswer => ({ text, isError: true });
/** what Paint said in its notices while `f` ran: how a file went is said there */
async function hearing<T>(f: () => Promise<T>): Promise<{ got: T; said: McpHeard[] }> {
  const heard = mcpHear();
  let said: McpHeard[] = [];
  try { const got = await f(); said = heard(); return { got, said }; } finally { heard(); }
}
const words = (said: readonly McpHeard[], kind?: string): string => said.filter(m => !kind || m.kind === kind).map(m => m.msg).join('. ');
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
/** the picture as the tools are given it. (Where it plays, the frame it was begun from: which one is shown is chance) */
const now = (): McpPaintState => { const { doc, frame, layer, clip, sel } = paint(); return { doc, frame, layer, clip, sel }; };
const file = (): string | null => paint().path ?? paint().file;
const letGo = (): Promise<void> => new Promise(ok => whenLetGo(ok));

/** Why the picture is not to be changed now: what is seen in it is only tried, or a question about it waits for its answer.
 *  Null: nothing is in the way. */
function held(): string | null {
  if (usePntAsk.getState().ask) return 'Paint is asking the user what becomes of the picture that is open there: nothing was done. Ask them to answer it, then call again.';
  if (!onlyLooking()) return null;
  return `The user has ${{ adjust: 'Adjust and dither', effect: 'an effect', move: 'a movement' }[docked() as string] ?? 'something'} open beside the picture in Paint, and what is seen of it is only tried so far: nothing was done. Ask them to do it or to leave it (Esc), then call again.`;
}

/** what the engine needs of the window: fonts, pictures of this computer's, and Paint's thread */
function env(): McpPaintEnv {
  const w = paintWork();
  return {
    brushes: useBrushes.getState().own, palettes: usePalettes.getState().own, fonts: fontsHere().map(f => f.value),
    text: async (o, g) => await textMask(o, g) ?? { w: 0, h: 0, on: new Uint8Array(0) },
    decode: (bytes, svg) => readPcPicture(bytes, svg ? 'picture.svg' : 'picture'),
    inLayer: (img, d, f, layer, how) => w.inLayer(img, oneFrame(d, f), layer, 0, how),
    inMat: (img, d, how) => w.inMat(img, oneFrame(d, 0), how),
    adjusted: (d, f, layer, sel, how) => w.adjusted(oneFrame(d, f), 0, layer, sel, how),
    // (done here and not in the thread: what it does not change stays the same in the computer's memory, and in Undo)
    lift: (d, f) => Promise.resolve(liftRest(d, f)),
    backs: (d, f) => w.backs(oneFrame(d, f), 0),
    ext: (d, f) => w.ext(oneFrame(d, f), 0),
  };
}

// ---- what the dialog shows ----------------------------------------------------------------------------------------
/** the most frames of a change that are played in the dialog */
const SHOWN = 24;
const seen = (d: PaintDoc, f: number): Rgba => viewRgba(paintView(d, compile(d, f), { drawn: paint().view === 'drawn' }), d.palette);
/** The picture before and after, as the dialog that asks shows it: the frames that change, and of a small change the part of the
 *  picture it is in, larger. */
function shownOf(was: PaintDoc, plan: McpPaintPlan): McpPaintShown {
  const d = plan.doc, list = plan.frames.length ? plan.frames.slice(0, SHOWN) : [plan.frame], same = was.frames.length === d.frames.length, after = list.map(f => seen(d, f)), before = same ? list.map(f => seen(was, f)) : [seen(was, Math.min(paint().frame, was.frames.length - 1))];
  let part: McpPaintShown['part'] = null;
  const { width: w, height: h } = after[0];
  if (same && before.every((b, i) => b.width === after[i].width && b.height === after[i].height)) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    after.forEach((a, k) => { const p = new Uint32Array(a.data.buffer, a.data.byteOffset, w * h), q = new Uint32Array(before[k].data.buffer, before[k].data.byteOffset, w * h); for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) if (p[i] !== q[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } });
    if (x1 >= 0) {
      // (with a little around it, as wide as it is high in the picture, and never closer than four times)
      const k = Math.min(1, Math.max(0.25, (x1 - x0 + 17) / w, (y1 - y0 + 17) / h)), pw = Math.round(w * k), ph = Math.round(h * k), at = (lo: number, hi: number, n: number, all: number): number => Math.max(0, Math.min(all - n, Math.round((lo + hi + 1 - n) / 2)));
      if (k < 0.75) part = { x: at(x0, x1, pw, w), y: at(y0, y1, ph, h), w: pw, h: ph };
    }
  }
  return { before, after, ms: list.map(f => (d.frames[f]?.ticks ?? PAINT_TICKS) * 20), part, where: mcpPaintWhere(plan) };
}

// ---- the picture changed ------------------------------------------------------------------------------------------
/** the pictures that clients made: who, and what the step is called in Undo. The last of them can be taken back by its client */
const makers = new WeakMap<PaintDoc, { client: string; what: string }>();
/** what changes the picture is done one call after the other, in the order they came: each is made of the picture as the one before
 *  it left it */
let turn: Promise<unknown> = Promise.resolve();
const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const r = turn.then(f, f); turn = r.catch(() => undefined); return r; };
const GIVEN_UP = 'The call was given up before the change was made: nothing was changed.';
/** the picture that the tab was shown for */
let shownFor: unknown = null;
/** Paint shown after a change: when the user was asked about it, and otherwise once for each picture, for a client that draws does it in
 *  many calls, and the user goes where they like meanwhile */
const comeTo = (app: PntMcp): void => { const p = whichPicture(); if (app.access === 'ask' || shownFor !== p) app.show(); shownFor = p; };
/** whether the client gave a call up, and what is then done beside that */
interface Call { gone: boolean; then: () => void }

/** paint_draw and paint_edit */
async function change(e: McpCallEvent, app: PntMcp, call: Call): Promise<McpAnswer> {
  const of = e.tool === 'paint_edit' ? mcpPaintEdit : mcpPaintDraw;
  for (let tries = 1; ; tries++) {
    if (app.access !== 'read') {
      await letGo();
      const why = held();
      if (why) return no(why);
      // (what floats over the picture is put down in it, as with every command)
      settlePaint();
    }
    const st = now(), picture = whichPicture(), plan = await of(st, e.args, env());
    if ('problems' in plan) return mcpPaintWrong(plan.problems);
    if (!plan.lines.length) return mcpPaintAnswer(plan, 'done', st.doc);
    if (app.access === 'read') return mcpPaintAnswer(plan, 'readonly', st.doc);
    if (app.access === 'ask' && !await app.yes({ picture: st.doc.name, reason: plan.reason, plan, shown: plan.doc === st.doc ? null : shownOf(st.doc, plan) })) return mcpPaintAnswer(plan, 'declined', st.doc);
    await letGo();
    if (call.gone) return no(GIVEN_UP);
    const late = held();
    if (late) return no(late);
    settlePaint();
    // (drawn in meanwhile: made once more of the picture as it is now, where nobody has been shown what it comes to)
    if (paint().doc !== st.doc || picture !== whichPicture()) { if (app.access === 'write' && picture === whichPicture() && tries < 5) continue; return mcpPaintAnswer(plan, 'changed', st.doc); }
    return make(e, app, st.doc, plan);
  }
}
async function make(e: McpCallEvent, app: PntMcp, was: PaintDoc, plan: McpPaintPlan): Promise<McpAnswer> {
  const n = plan.lines.length, d = plan.doc, what = `MCP: ${plural(n, 'change')} by ${e.client}`, { brushes: b, palettes: p } = plan;
  if (d !== was) {
    // (a selection is of the picture's size: it goes with that)
    editPaint(what, d, { frame: plan.frame, layer: plan.layer, ...(d.w !== was.w || d.h !== was.h ? { sel: null } : {}) });
    makers.set(d, { client: e.client, what });
  }
  if (plan.clip !== paint().clip) usePaint.setState({ clip: plan.clip, marked: null });
  if (b.length) await putBrushes([...useBrushes.getState().own, ...b]);
  // (one of that name is the user's own, changed)
  if (p.length) await putPalettes([...usePalettes.getState().own.filter(x => !p.some(q => q.name.toLowerCase() === x.name.toLowerCase())), ...p]);
  comeTo(app);
  pntUi.toast(d === was ? `${e.client} made ${[b.length === 1 ? 'a brush' : b.length ? `${b.length} brushes` : '', p.length === 1 ? 'a palette' : p.length ? `${p.length} palettes` : ''].filter(Boolean).join(' and ')} in Paint over MCP` : `${e.client} made ${plural(n, 'change')} to the picture in Paint over MCP: Ctrl+Z there undoes ${n === 1 ? 'it' : 'them'}`, 'ok', 'mcp-paint');
  return mcpPaintAnswer(plan, 'done', was);
}
/** what the step is called in which a client selected something */
const selectedBy = (client: string): string => `MCP: selected by ${client}`;
/** paint_edit's undo: what the client did last taken back, while nothing has been done after it */
async function undo(e: McpCallEvent, app: PntMcp): Promise<McpAnswer> {
  if (app.access === 'read') return no(mcpPaintNot('readonly'));
  await letGo();
  const why = held();
  if (why) return no(why);
  settlePaint();
  /** how many steps of the picture's are to be undone for it; or why it cannot be */
  const mine = (): number | string => {
    const { doc, past } = paint(), made = makers.get(doc);
    let n = 1;
    while (past.at(-n)?.what === selectedBy(e.client)) n++;
    const last = past.at(-n);
    if (!last) return 'There is nothing to undo in Paint.';
    return made?.client === e.client && made.what === last.what ? n : `The last thing done in Paint is not yours: "${last.what}". The user can undo it (Ctrl+Z there), and paint_draw and paint_edit can change what it left.`;
  };
  const n = mine();
  if (typeof n === 'string') return no(n);
  const { doc } = paint(), { reason } = (e.args ?? {}) as { reason?: unknown };
  if (app.access === 'ask' && !await app.yes({ picture: doc.name, reason: typeof reason === 'string' ? reason.replace(/\s+/g, ' ').trim().slice(0, 500) : '', text: `take back its own last change to "${doc.name}" in Paint. (Ctrl+Y there makes it again.)`, yes: 'Undo it' })) return no(mcpPaintNot('declined'));
  await letGo();
  if (paint().doc !== doc || mine() !== n) return no(mcpPaintNot('changed'));
  for (let i = 0; i < n; i++) undoPaint();
  comeTo(app);
  pntUi.toast(`${e.client} took its last change in Paint back over MCP: Ctrl+Y there makes it again`, 'ok', 'mcp-paint');
  const look = (e.args as { picture?: unknown } | null)?.picture === false ? null : mcpPaintLook(now(), {});
  return { text: ['Undone: the picture is as it was before your last change.', ...(look ? [look.text.split('\n')[0]] : [])].join('\n'), ...(look?.image ? { image: look.image } : {}) };
}

// ---- shown to the user --------------------------------------------------------------------------------------------
async function play(e: McpCallEvent, app: PntMcp): Promise<McpAnswer> {
  await letGo();
  const why = held();
  if (why) return no(why);
  const st = now(), r = mcpPaintShow(st, e.args), d = st.doc;
  if ('problems' in r) return mcpPaintWrong(r.problems);
  if (r.do === 'stop') { const was = usePaintPlay.getState().on; stopPaint(); return { text: was ? `Stopped at frame ${paint().frame + 1}.` : 'Nothing was playing.' }; }
  const see = (there: boolean): string => (there ? '' : ' The user is in the terminal of the MCP tab, and sees it when they go to Paint.');
  if (r.clip != null && r.clip !== st.clip) { stopPaint(true); usePaint.setState({ clip: r.clip, marked: null }); }
  if (r.do === 'play') {
    const clip = d.clips[paint().clip] ?? null, o = playOrder(d, clip), { loop } = paint(), ticks = o.frames.reduce((n, f) => n + d.frames[f].ticks, 0);
    const there = app.show();
    startPaint();
    return { text: `"${d.name}" plays to the user: ${clip ? `the clip "${clip.name}", ` : ''}${pntFrameWord([...new Set(o.frames)])}, ${(ticks / 50).toFixed(1)} seconds, ${loop && o.loop ? 'round and round until it is stopped ("stop")' : 'once'}.${see(there)}` };
  }
  stopPaint(true);
  if (r.frame != null) atFrame(r.frame);
  if (r.layer) atLayer(r.layer);
  if (r.sel !== undefined) selectPaint(r.sel, selectedBy(e.client));
  const there = app.show();
  if (r.sel && there) {
    // (the tab has to have its size for the view to be moved)
    for (let i = 0; i < 40 && !sight().w; i++) await new Promise((ok) => { setTimeout(ok, 25); });
    sightOn({ x: r.sel.x - 8, y: r.sel.y - 8, w: r.sel.w + 16, h: r.sel.h + 16 });
  }
  return { text: `Shown to the user in Paint: ${r.text}.${see(there)}` };
}

// ---- files --------------------------------------------------------------------------------------------------------
/** what is exported, each of its files' bytes */
async function bytesOf(d: PaintDoc, o: McpPaintOrder & { do: 'export' }): Promise<{ bytes: Uint8Array[]; notes: string[] }> {
  const w = paintWork(), { frames } = o.how, all = frames.map((_, i) => i);
  if (isShowOut(o.as)) { const m = await makeShow(d, { frames, loop: o.how.loop, fast: o.how.fast }, o.as); return { bytes: [m.bytes], notes: m.notes }; }
  if (o.as === 'sheet') return { bytes: [await w.sheet(framesOnly(d, frames), all, o.how)], notes: [] };
  if (o.as === 'gif') return { bytes: [await w.gif(framesOnly(d, frames), all, o.how)], notes: [] };
  const bytes: Uint8Array[] = [];
  for (const f of frames) { if (o.as === 'png') bytes.push(await w.png(oneFrame(d, f), 0, o.how)); else for (const id of o.ids) bytes.push(paintBytes(d, f, id)); }
  // (what its clips are called by in the program)
  return { bytes, notes: o.as === 'animation' ? [animText(readSpriteAnim(bytes[0])!)] : [] };
}
/** a file in the library by its name there, or its file's; else why there is none */
async function ofLibrary(name: string): Promise<LibraryItem | string> {
  if (!useLibrary.getState().listing) await useLibrary.getState().load();
  const { listing, error } = useLibrary.getState();
  if (!listing) return `Mimir could not read its library${error ? `: ${error}` : ''}.`;
  const all = listing.items.filter(i => i.kind === 'bitmaps' || i.kind === 'chars' || i.kind === 'sprites'), k = name.toLowerCase().replace(/\\/g, '/'), at = (i: LibraryItem): string => `${LIBRARY_FOLDERS[i.kind]}/${i.file}`, line = (i: LibraryItem): string => `"${i.name}" (${at(i)})`;
  const same = all.filter(i => i.name.toLowerCase() === k || i.file.toLowerCase() === k || at(i).toLowerCase() === k);
  if (same.length === 1) return same[0];
  if (same.length) return `The library has ${same.length} called "${name}". Give the file instead: ${same.slice(0, 20).map(at).join(', ')}.`;
  const near = all.filter(i => k.split(/\s+/).some(w => w.length > 2 && `${i.name} ${i.file}`.toLowerCase().includes(w)));
  return `The library has no picture, characters or sprites called "${name}". ${near.length ? `Like it: ${near.slice(0, 20).map(line).join(', ')}.` : all.length ? `It has ${all.slice(0, 30).map(line).join(', ')}${all.length > 30 ? ` and ${all.length - 30} more` : ''}.` : 'It has none at all.'}`;
}
async function files(e: McpCallEvent, app: PntMcp, call: Call): Promise<McpAnswer> {
  if (app.access === 'read') return no(mcpPaintNot('readonly'));
  await letGo();
  const why = held();
  if (why) return no(why);
  const o = mcpPaintOrder(now(), e.args, usePalettes.getState().own);
  if ('problems' in o) return mcpPaintWrong(o.problems);
  settlePaint();
  const { doc: d, dirty, path } = paint(), { reason: r } = (e.args ?? {}) as { reason?: unknown }, reason = typeof r === 'string' ? r.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
  /** asked first in the dialog, where nothing else asks the user */
  const ask = async (text: string, yes: string): Promise<boolean> => app.access === 'write' || app.yes({ reason, text, yes, picture: d.name });
  /** another picture in place of this one: one that is not saved Paint asks about itself, and that is the question */
  const other = async (what: string, open: () => Promise<boolean>, done: string): Promise<McpAnswer> => {
    if (dirty) pntUi.toast(`${e.client} asks to open ${what} in Paint`, 'info');
    else if (!await ask(`open ${what} in Paint. "${d.name}", which is open there now, ${path ? `is saved in ${path}` : 'has nothing that is not saved'}.`, 'Open it')) return no(mcpPaintNot('declined'));
    app.show(dirty);
    const was = whichPicture(), { got, said } = await hearing(open);
    if (got && whichPicture() !== was) return { text: `${done}\n${mcpPaintPicture(now(), {}, { file: file(), dirty: paint().dirty, playing: false }).text}` };
    if (got) return { text: 'It is a picture of this computer\'s, and no C64\'s: Convert picture is open with it in Mimir, where the user sets how it is made. Ask them to say when it is done. (paint_draw\'s picture puts one you have yourself in a layer.)' };
    const bad = words(said, 'err');
    return no(bad ? `${bad}.` : `The user kept the picture that is open, "${d.name}": nothing was changed.`);
  };
  // (given up while Paint asks what becomes of the picture that is there: it stays)
  call.then = () => { usePntAsk.getState().ask?.answer('cancel'); };
  try {
    switch (o.do) {
      case 'new': return await other('a new picture', () => insteadOf('a new picture', o.doc), `A new picture is open: ${o.text}. paint_draw draws in it.`);
      case 'open': {
        if (o.from === 'user') {
          app.show(true);
          pntUi.toast(`${e.client} asks you to choose the picture to open`, 'info');
          const was = whichPicture(), { got, said } = await hearing(openPaintFile);
          if (whichPicture() !== was) return { text: `The user opened ${paint().file ?? paint().doc.name}.\n${mcpPaintPicture(now(), {}, { file: file(), dirty: paint().dirty, playing: false }).text}` };
          if (got) return { text: 'The user picked a picture of this computer\'s: Convert picture is open with it in Mimir, where they set how it is made a C64\'s. Ask them to say when it is done.' };
          return no(`No picture was opened: ${words(said, 'err') || 'the user chose none'}. "${d.name}" is open still.`);
        }
        if (o.from === 'assembler') {
          if (!app.folder) return no('No Assembler project is open in Mimir: its files are what from: "assembler" opens. Nothing was opened.');
          const f = await app.folder.read(o.name);
          if (!f) return no(`The Assembler project has no file ${o.name}, or it could not be read (asm_read lists its files). Nothing was opened.`);
          return await other(o.name, () => openPaintBytes(o.name.replace(/^.*[\\/]/, ''), f.bytes, f.path), `${o.name} is open: paint_file save writes it there again.`);
        }
        const it = o.from === 'library' ? await ofLibrary(o.name) : await app.program(o.item ?? {});
        if (typeof it === 'string') return no(it);
        return await other(`${it.name}, from ${o.from === 'library' ? 'the library' : 'the program'}`, () => openPaintThing(it), `${it.name} is open in Paint, as a picture of its own: ${o.from === 'library' ? 'the library\'s file' : 'the program'} stays as it is.`);
      }
      case 'frames': {
        app.show(true);
        pntUi.toast(`${e.client} asks you to choose files that become frames`, 'info');
        const was = d.frames.length, { said } = await hearing(addFilesAsFrames), n = paint().doc.frames.length - was;
        return n > 0 ? { text: `${words(said)}. The picture has ${paint().doc.frames.length} frames.` } : no(`No frames were added: ${words(said, 'err') || words(said, 'warn') || 'the user chose no files'}.`);
      }
      case 'save': case 'save_as': {
        const there = o.do === 'save' ? path : null;
        if (there && !dirty) return { text: `"${d.name}" is saved already, in ${there}.` };
        if (there) { if (!await ask(`save "${d.name}" over its file, ${there}.`, 'Save')) return no(mcpPaintNot('declined')); } else pntUi.toast(`${e.client} asks you to choose where the picture is saved`, 'info');
        const { got, said } = await hearing(o.do === 'save' ? savePaint : savePaintAs);
        return got ? { text: `${words(said, 'ok') || `Saved "${paint().doc.name}"`}.` } : no(`The picture was not saved: ${words(said, 'err') || 'the user chose no place for it'}.`);
      }
      case 'export': {
        if (o.file && !app.folder) return no('file: no Assembler project is open in Mimir, and its folder is the only one a client can name a file in. Leave file out, and the user chooses where. Nothing was exported.');
        const { bytes, notes } = await busyWith('Exporting…', () => bytesOf(d, o)), more = notes.length ? ` Worth knowing: ${notes.join('. ')}.` : '', several = bytes.length > 1, size = bytes.reduce((n, b) => n + b.length, 0), what = `${o.label}${several ? `, ${bytes.length} files` : ''} (${size.toLocaleString('en')} bytes)`;
        if (o.file) {
          const ext = extOf(o.file), stem = o.file.slice(0, -ext.length - 1), pad = String(bytes.length).length, list = bytes.map((b, i) => { const p = several ? `${stem}-${String(i + 1).padStart(pad, '0')}.${ext}` : o.file, had = app.folder!.has(p); return { path: had ?? p, bytes: b, isNew: !had }; }), had = list.filter(f => !f.isNew).map(f => f.path);
          if (had.length && !o.replace) return no(`The Assembler project has ${had.slice(0, 6).join(', ')} already: give replace: true to write over ${had.length === 1 ? 'it' : 'them'}, or another name. Nothing was written.`);
          if (!await ask(`write "${d.name}" as ${what} in the Assembler project: ${list.slice(0, 6).map(f => f.path).join(', ')}${list.length > 6 ? ` and ${list.length - 6} more` : ''}${had.length ? `, over ${had.length === 1 ? 'the file that is' : `${had.length} files that are`} there` : ''}.`, 'Write')) return no(mcpPaintNot('declined'));
          const { said } = await hearing(() => app.folder!.write(list)), bad = said.filter(s => s.kind === 'err' || s.kind === 'warn');
          return bad.length ? no(`${words(bad)}.`) : { text: `Written in the Assembler project, ${what}: ${list.map(f => f.path).join(', ')}.${more}` };
        }
        const f = o.how.frames, many = d.frames.length > 1, one = ['gif', 'sheet', 'animation'].includes(o.as) || (isShowOut(o.as) && f.length > 1), name = paintFileName(d, o.ext, !many && !several ? null : one ? null : several ? 0 : f[0]);
        pntUi.toast(`${e.client} asks you to choose where the picture is exported, as ${o.label}`, 'info');
        const saved = await savePaintFile(name, bytes[0], `Export as ${o.label}`, null, undefined, bytes.slice(1));
        return saved ? { text: `Exported as ${what}: ${saved.path ?? saved.name}${several ? ' and those after it' : ''}.${more}` } : no('The picture was not exported: the user chose no place for it.');
      }
      case 'library': {
        if (!await ask(`add ${d.frames.length > 1 ? `frame ${paint().frame + 1} of ` : ''}"${d.name}" to your library in Mimir, as ${paintKind(d) === 'picture' ? 'a picture' : paintKind(d) === 'chars' ? 'characters' : 'sprites'}. It can be removed again in the Library tab.`, 'Add')) return no(mcpPaintNot('declined'));
        const { said } = await hearing(addPaintToLibrary), bad = words(said, 'err');
        return bad ? no(`${bad}.`) : { text: `${words(said) || 'Added to the library'}.` };
      }
      case 'vice': case 'ultimate': {
        if (o.do === 'ultimate' && !await ask(`show "${d.name}" on your C64 Ultimate. What runs on it now is ended.`, 'Show it')) return no(mcpPaintNot('declined'));
        const { said } = await hearing(() => showNow(o.do as 'vice' | 'ultimate', { frames: o.how.frames, loop: o.how.loop, fast: o.how.fast })), ok = said.some(s => s.kind === 'ok');
        return ok ? { text: `${words(said)}.` } : no(`${words(said) || 'The picture was not shown'}.`);
      }
      case 'palette': {
        const p = { name: (d.paletteName || PAINT_PALETTES.find(x => x.id === d.palette)?.name || 'Palette').replace(/ \(.*/, ''), rgb: convColors(d.palette) };
        if (o.to === 'ultimate') {
          if (!await ask(`send the palette "${p.name}" to your C64 Ultimate, and choose it there${o.keep ? ', to be kept when it is turned off' : ' until it is turned off'}.`, 'Send it')) return no(mcpPaintNot('declined'));
          const s = await paletteToUltimate(p, o.keep);
          return s.ok ? { text: s.text } : no(s.text);
        }
        pntUi.toast(`${e.client} asks you to choose where the palette is saved`, 'info');
        const saved = await savePaintFile(`${p.name.replace(/[<>:"/\\|?*]/g, '-')}.${o.to}`, writePalette(p, o.to), 'Save the palette');
        return saved ? { text: `Saved the palette "${p.name}" in ${saved.path ?? saved.name}.` } : no('The palette was not saved: the user chose no place for it.');
      }
    }
  } catch (x) { return no(`It was not done: ${errorText(x)}.`); }
}

/** a tool of Paint's an AI client called, answered */
export async function mcpPaint(e: McpCallEvent, app: PntMcp): Promise<McpAnswer> {
  // (the picture that was open the last time is looked for first: it is the one the client is to see)
  await Promise.all([loadPaint(), loadBrushes(), loadPalettes()]);
  switch (e.tool) {
    case 'paint_picture': return mcpPaintPicture(now(), e.args, { file: file(), dirty: paint().dirty, playing: usePaintPlay.getState().on });
    case 'paint_look': return mcpPaintLook(now(), e.args);
    case 'paint_kit': return mcpPaintKit(e.args, now(), env());
    case 'paint_play': return app.access === 'read' ? no(MCP_READ_ONLY) : inTurn(() => play(e, app));
  }
  if (!['paint_draw', 'paint_edit', 'paint_file'].includes(e.tool)) return no(`Mimir has no tool "${e.tool.slice(0, 64)}"`);
  const call: Call = { gone: false, then: () => undefined }, off = mcpWhenGone(e.id, () => { call.gone = true; call.then(); });
  try {
    return await inTurn(() => {
      if (call.gone) return Promise.resolve(no(GIVEN_UP));
      const a = (e.args ?? {}) as { undo?: unknown; steps?: unknown };
      if (e.tool === 'paint_edit' && a.undo === true) return a.steps == null ? undo(e, app) : Promise.resolve(no('undo: true is given alone: what is changed after it is another call. Nothing was done.'));
      return e.tool === 'paint_file' ? files(e, app, call) : change(e, app, call);
    });
  } finally { off(); }
}
