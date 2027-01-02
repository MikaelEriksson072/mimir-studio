/* Export (spec 10.12): a frame, or several, as what a C64's programs read, as a program that shows it, as its source, or as a
 * picture for this computer; and in the library. What the file will look like, and how large it is, is seen before it is saved. */
import React, { useEffect, useMemo, useState } from 'react';
import { compile, PAINT_MODES, paintBytes, paintFileName, paintKind, paintSaves, readSpriteAnim, showsFast, troubles, type PaintDoc } from '@mimir/core';
import { hasPaintBorder, setPaint, shownFrame, usePaint } from '../../store/paint';
import { framesOnly, oneFrame, paintWork } from '../../lib/paint-adjust';
import { framesToSave, pntDesktop, savePaintFile } from '../../lib/paint-files';
import { addPaintToLibrary } from '../../lib/paint-library';
import { isShowOut, makeShow, playedNow, showNow, type ShowOrder } from '../../lib/paint-show';
import { busyWith, closePnt, openPnt, pntUi } from '../../lib/paint-ui';
import { framePicture } from '../../lib/paint-view';
import { offerAnim } from '../../store/pictures';
import { animText } from '../../lib/anim-text';
import { Icon } from '../../lib/icons';
import { errorText } from '../../lib/util';
import { Cards, PntDialog, type Card } from './PntDialog';
import { Check, Num, Pic, Seg } from './PntParts';

const bytesText = (n: number): string => (n < 10240 ? `${n.toLocaleString('en')} bytes` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const PC = { png: { label: 'PNG', what: 'the frame as it is seen', ext: 'png' }, sheet: { label: 'PNG of all the frames', what: 'side by side on one sheet', ext: 'png' }, gif: { label: 'Animated GIF', what: 'the frames, each as long as it is shown', ext: 'gif' } } as const;
type PcWay = keyof typeof PC;
const isPc = (id: string): id is PcWay => id in PC;
/** the sprites' animation, which has all the frames and the clips */
const isAnim = (id: string): boolean => id === 'anim' || id.startsWith('anim:');
/** what several frames of are a file each, or one */
const takesMany = (id: string): boolean => id !== 'sheet' && id !== 'gif' && id !== 'paint' && id !== 'library' && !isAnim(id) && !isShowOut(id);

/** what was made, and how it was asked for: when that is changed it is made anew */
interface Made { key: string; doc: PaintDoc; bytes: Uint8Array[]; url: string | null; notes: string[] }
interface How { scale: number; border: boolean; clear: boolean; across: number; loop: boolean }
async function make(d: PaintDoc, id: string, frames: readonly number[], o: How, order: ShowOrder): Promise<{ bytes: Uint8Array[]; notes?: string[] }> {
  const w = paintWork(), all = frames.map((_, i) => i);
  if (isShowOut(id)) { const m = await makeShow(d, order, id); return { bytes: [m.bytes], notes: m.notes }; }
  if (id === 'png') return { bytes: await Promise.all(frames.map(f => w.png(oneFrame(d, f), 0, o))) };
  if (id === 'sheet') return { bytes: [await w.sheet(framesOnly(d, frames), all, o)] };
  if (id === 'gif') return { bytes: [await w.gif(framesOnly(d, frames), all, o)] };
  if (isAnim(id)) {
    const bytes = paintBytes(d, 0, id);
    return { bytes: [bytes], notes: [`${animText(readSpriteAnim(bytes)!)}.`, 'In the Assembler, Macros and code → Templates → Sprite animation macro plays it from your own code.'] };
  }
  return { bytes: id === 'paint' ? [paintBytes(d, 0, 'paint')] : frames.map(f => paintBytes(d, f, id)) };
}
/** what a program does with this picture, as its card says it */
const showText = (d: PaintDoc): string => `RUN shows it${!d.mat && d.layers.some(l => l.sprites && l.visible) ? ' with its sprites' : ''}${d.frames.length > 1 ? ' and plays it' : ''}, until a key is pressed`;

export function PntExport() {
  const st = usePaint(), d = st.doc, now = shownFrame(), several = framesToSave(), many = d.frames.length > 1, [which, setWhich] = useState<'one' | 'all'>('one'), [moving, setMoving] = useState(true), [got, setGot] = useState<Made | null>(null), [why, setWhy] = useState<string | null>(null), [wanted, setWanted] = useState(false);
  const saves = paintSaves(d), list: (Card<string> & { ext: string })[] = [
    ...saves.filter(s => s.id !== 'paint').map((s, i) => ({ value: s.id, label: s.label, what: s.what, ext: s.ext, ...(i ? {} : { head: 'For the C64' }) })),
    { value: 'prg', label: 'Program', what: showText(d), ext: 'prg' },
    { value: 'kickass', label: 'Source for Kick Assembler', what: 'of that program, with the graphics in it, to build on', ext: 'asm' },
    { value: '64tass', label: 'Source for 64tass', what: 'the same for the other assembler', ext: 'asm' },
    { value: 'png', label: PC.png.label, what: PC.png.what, ext: 'png', head: 'For this computer' },
    ...(many ? [{ value: 'gif', label: PC.gif.label, what: PC.gif.what, ext: 'gif' }, { value: 'sheet', label: PC.sheet.label, what: PC.sheet.what, ext: 'png' }] : []),
    ...saves.filter(s => s.id === 'paint').map(s => ({ value: s.id, label: 'Paint\'s own file', what: s.what, ext: s.ext, head: 'To go on with' })),
    ...(pntDesktop() ? [{ value: 'library', label: 'The library', what: 'for your programs: Insert block has it from there', ext: '' }] : []),
  ], id = list.some(l => l.value === st.save) ? st.save : 'c64', it = list.find(l => l.value === id)!;
  const show = isShowOut(id), played = playedNow(), plays = show && many && moving && played.frames.length > 1, canFast = plays && showsFast(d), order: ShowOrder = plays ? { ...played, fast: canFast && st.fast } : { frames: [now], loop: true };
  const pc = isPc(id), frames = id === 'sheet' || id === 'gif' || (takesMany(id) && which === 'all') ? several : [now], border = hasPaintBorder(d), how = { scale: st.scale, border: st.withBorder && border, clear: st.clear, across: st.across, loop: st.loop };
  const key = JSON.stringify([id, frames, how, show && order]), made = got && got.key === key && got.doc === d ? got : null, still = useMemo(() => framePicture(d, frames[0]), [d, frames[0]]);
  useEffect(() => {
    let here = true, url: string | null = null;
    setGot(null); setWhy(null);
    if (id === 'library') return;
    const t = window.setTimeout(() => {
      make(d, id, frames, how, order).then(({ bytes, notes }) => {
        if (!here) return;
        url = pc ? URL.createObjectURL(new Blob([bytes[0].slice()], { type: id === 'gif' ? 'image/gif' : 'image/png' })) : null;
        setGot({ key, doc: d, bytes, url, notes: notes ?? [] });
      }, (e: unknown) => { if (here) { setWhy(errorText(e)); setWanted(false); } });
    }, 120);
    return () => { here = false; window.clearTimeout(t); if (url) URL.revokeObjectURL(url); };
  }, [key, d]);
  const c = compile(d, frames[0]), bad = id === 'library' || !pc ? troubles(d, c) : [];
  const save = (): void => {
    if (id === 'library') { closePnt(); void addPaintToLibrary(); return; }
    // (asked for before it is made: it is saved as soon as it is)
    if (!made) { setWanted(!why); return; }
    const name = paintFileName(d, it.ext, show ? (many && order.frames.length === 1 ? now : null) : id === 'paint' || isAnim(id) || frames.length === 1 && (!many || id === 'sheet') || id === 'gif' || id === 'sheet' ? null : frames.length > 1 ? 0 : now);
    closePnt();
    void busyWith('Saving…', () => savePaintFile(name, made.bytes[0], `Export ${it.label}`, null, undefined, made.bytes.slice(1))).then((r) => {
      if (r && isAnim(id)) offerAnim({ file: r.name, bytes: made.bytes[0], from: 'exported', where: (r.path ?? '').split(/[\\/]/).slice(-2, -1)[0] ?? '' });
      if (r) pntUi.toast(made.bytes.length > 1 ? `Saved ${made.bytes.length} files beside ${r.path ?? r.name}` : `Saved ${r.path ?? r.name}${isAnim(id) ? '. The Assembler\'s template Sprite animation macro plays it' : ''}`, 'ok');
    }, (e: unknown) => pntUi.toast(`It was not saved: ${errorText(e)}`, 'err'));
  };
  useEffect(() => { if (wanted && made) { setWanted(false); save(); } }, [wanted, made]);
  const all = made?.bytes.reduce((n, b) => n + b.length, 0) ?? 0;
  return (
    <PntDialog title="Export" className="pnt-export" onClose={closePnt} onDone={save}>
      <div className="modal-body pnt-split2">
        <Cards label="What it is saved as" value={id} of={list} onChange={v => setPaint({ save: v })} onTwice={save} />
        <div className="pnt-form">
          <div className="pnt-exppic">{made?.url ? <img src={made.url} alt={`The ${it.label} as it is saved`} /> : <Pic of={still} label={`Frame ${frames[0] + 1}`} />}</div>
          {many && takesMany(id) && <Seg label="Frames" value={which} of={[{ value: 'one', label: `Frame ${now + 1}` }, { value: 'all', label: several.length === 1 ? 'The marked frame' : `Frames ${several[0] + 1} to ${several[several.length - 1] + 1}, a file each` }]} onChange={setWhich} />}
          {many && show && played.frames.length > 1 && <Seg label="What it shows" value={moving ? 'all' : 'one'} of={[{ value: 'all', label: `The animation, ${new Set(played.frames).size} frames` }, { value: 'one', label: `Frame ${now + 1} alone` }]} onChange={v => setMoving(v === 'all')} />}
          {canFast && <Seg label="How a frame comes" value={st.fast ? 'fast' : 'small'} of={[{ value: 'small', label: 'Small: what is new is written' }, { value: 'fast', label: 'Fast: all at once' }]} onChange={v => setPaint({ fast: v === 'fast' })} />}
          {many && (id === 'gif' || id === 'sheet') && <p className="pnt-note">Frames {several[0] + 1} to {several[several.length - 1] + 1}: {st.marked ? 'those that are marked' : st.clip >= 0 ? `the clip ${d.clips[st.clip]?.name}` : 'all of them'}.</p>}
          {pc && <div className="pnt-line"><Num label="Times as large" value={st.scale} min={1} max={8} onChange={v => setPaint({ scale: Math.round(v) })} />{id === 'sheet' && <Num label="In a row" value={st.across} min={1} max={64} slider={false} onChange={v => setPaint({ across: Math.round(v) })} />}</div>}
          {pc && <div className="pnt-line">{border && <Check label="With the border" on={st.withBorder} onChange={withBorder => setPaint({ withBorder })} />}<Check label="See-through where nothing is drawn" on={st.clear} onChange={clear => setPaint({ clear })} />{id === 'gif' && <Check label="Round and round" on={st.loop} onChange={loop => setPaint({ loop })} />}</div>}
          {id !== 'library' && <p className="pnt-note">{why ? <span className="bad">{why}</span> : !made ? 'Making it…' : `${made.bytes.length > 1 ? `${made.bytes.length} files, ` : ''}${bytesText(all)}${pc ? '' : loadText(made.bytes[0], id)}`}</p>}
          {made?.notes.map(n => <p key={n} className="pnt-note pnt-told">{n}</p>)}
          {id === 'library' && <p className="pnt-note">Frame {now + 1} is kept under Library\{paintKind(d) === 'sprites' ? 'Sprites' : paintKind(d) === 'chars' ? 'Characters' : 'Bitmaps'}{!d.mat && d.layers.some(l => l.sprites) ? ', and its sprites beside it' : ''}.</p>}
          {bad.length > 0 && <p className="pnt-note bad">{bad.join('; ')}: {bad.length === 1 ? 'that is' : 'they are'} saved as the C64 shows {bad.length === 1 ? 'it' : 'them'} now. <button type="button" className="pnt-link" onClick={() => openPnt('fix')}>Put it right…</button></p>}
          {PAINT_MODES[d.mode].fields === 2 && id === 'c64' && <p className="pnt-note">Two pictures that the program shows in turn: it flickers on a C64.</p>}
        </div>
      </div>
      <div className="modal-foot">{show && pntDesktop() && <><button type="button" className="btn" disabled={!made} title="The program started in VICE (F5 in Paint)" onClick={() => { closePnt(); void showNow('vice', order); }}><Icon name="play" size={14} />Show in VICE</button><button type="button" className="btn" disabled={!made} title="The program sent to the C64 Ultimate over the network and started there (Alt+F5 in Paint)" onClick={() => { closePnt(); void showNow('ultimate', order); }}>On the C64 Ultimate</button></>}<span className="grow" /><button type="button" className="btn" onClick={closePnt}>Cancel</button><button type="button" className="btn primary" disabled={id !== 'library' && !made} onClick={save}>{id === 'library' ? 'Add to the library' : 'Save…'}</button></div>
    </PntDialog>
  );
}
/** where a C64's file is loaded */
const loadText = (b: Uint8Array, id: string): string => ((id === 'c64' || id === 'prg') && b.length > 2 && !(b[0] === 0x4d && b[1] === 0x49) ? `, loads at $${(b[0] | (b[1] << 8)).toString(16).padStart(4, '0')}` : '');
