/* The palette (spec 10.12, Egna färgpaletter): which sixteen colours the picture is seen in, and the user's own ones: a colour
 * changed by itself, or all of them brighter, warmer and so on; from a picture or a palette's file; saved as one, and given to a
 * C64 Ultimate. The picture beside it changes with it. Mimir's two palettes stay as they are: changing one makes it the user's
 * own, under another name. */
import React, { useEffect, useRef, useState } from 'react';
import { byBrightness, colourName, convColors, hexColour, PALETTE_FORMATS, PALETTE_TONE, paletteFrom, paletteId, PAINT_PALETTES, PC_PICTURE_EXT, readPalette, rgbHex, tonedPalette, writePalette, type Colors16, type PaintPalette, type PaletteFormat, type PaletteTone } from '@mimir/core';
import { doPaint, paint, usePaint } from '../../store/paint';
import { pickPaintFiles, pntDesktop, savePaintFile, stemOf } from '../../lib/paint-files';
import { freePalette, laterPalettes, palettesOf, putPalettes, useLoadedPalettes, usePalettes } from '../../lib/paint-palettes';
import { closePnt, pntUi, usePntDialog } from '../../lib/paint-ui';
import { paletteToUltimate } from '../../lib/paint-ultimate';
import { readPcPicture } from '../../lib/picconv';
import { cx, errorText } from '../../lib/util';
import { Group, PntDock } from './PntDialog';
import { Check, Ico, NameField, Num, Sel } from './PntParts';

type Rgb = readonly [number, number, number];
type Hsl = [number, number, number];
function toHsl([r, g, b]: Rgb): Hsl {
  const R = r / 255, G = g / 255, B = b / 255, hi = Math.max(R, G, B), lo = Math.min(R, G, B), l = (hi + lo) / 2, d = hi - lo;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1)), h = hi === R ? ((G - B) / d + 6) % 6 : hi === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h * 60, s * 100, l * 100];
}
function toRgb([h, s, l]: Hsl): Rgb {
  const S = s / 100, L = l / 100, a = S * Math.min(L, 1 - L), f = (n: number): number => { const k = (n + h / 30) % 12; return Math.round(255 * (L - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}
const TONES: readonly { key: keyof PaletteTone; label: string; what: string; max: number }[] = [
  { key: 'brightness', label: 'Brightness', what: 'All the colours lighter or darker', max: 1 }, { key: 'contrast', label: 'Contrast', what: 'Further apart in light, or nearer each other', max: 1 }, { key: 'saturation', label: 'Colour', what: 'More colour, or less: all the way down it is a black and white set', max: 1 },
  { key: 'gamma', label: 'Middle tones', what: 'Those between black and white lighter or darker', max: 1 }, { key: 'hue', label: 'Hue', what: 'All the colours turned round, as the knob for tint on an NTSC set', max: 0.5 }, { key: 'warmth', label: 'Warmth', what: 'Towards orange, or towards blue', max: 1 },
];
type Eye = { open: () => Promise<{ sRGBHex: string }> };

export function PntPalette() {
  const d = usePaint(s => s.doc), own = useLoadedPalettes(), why = usePalettes(s => s.why), read = usePalettes(s => s.ready), of = usePntDialog(s => s.of), { list, now: used } = palettesOf(own, d.palette, d.paletteName), rgb = convColors(d.palette) as unknown as Colors16;
  const [at, setAt] = useState(typeof of === 'number' && of < 16 ? of : paint().a < 16 ? paint().a : 2), [by, setBy] = useState<'hsl' | 'rgb'>('hsl'), [hsl, setHsl] = useState<Hsl | null>(null), [tone, setTone] = useState<PaletteTone>(PALETTE_TONE), [naming, setNaming] = useState(false), [format, setFormat] = useState<PaletteFormat>('vpl'), [keep, setKeep] = useState(false), [sending, setSending] = useState(false), [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  // (the one of the user's own that is changed with the picture's: it is it when it has its name and its colours)
  const linked = useRef<string | null>(own.find(p => p.name === d.paletteName && paletteId(p) === d.palette)?.name ?? null), toneFrom = useRef<Colors16 | null>(null), busy = useRef(false);
  const mine = own.find(p => p.name === linked.current) ?? null, builtIn = !used.own, called = used.name;
  useEffect(() => { if (read) linked.current ??= own.find(p => p.name === d.paletteName && paletteId(p) === d.palette)?.name ?? null; }, [read]);
  useEffect(() => { if (typeof of === 'number' && of < 16) setAt(of); }, [of]);
  useEffect(() => { setHsl(null); }, [at]);
  // (undone, or changed: the user's own goes along)
  useEffect(() => {
    if (!linked.current || d.paletteName !== linked.current) return;
    const all = usePalettes.getState().own, i = all.findIndex(p => p.name === linked.current);
    if (i >= 0 && paletteId(all[i]) !== d.palette) laterPalettes(all.map((p, k) => (k === i ? { ...p, rgb: convColors(d.palette) as unknown as Colors16 } : p)));
  }, [d.palette, d.paletteName]);
  const use = (p: PaintPalette | { id: string; name: string }, what: string, merge?: string): void => { const id = 'rgb' in p ? paletteId(p) : p.id, name = 'rgb' in p || !PAINT_PALETTES.some(x => x.id === id) ? p.name : ''; doPaint(what, s => (s.doc.palette === id && s.doc.paletteName === name ? null : { ...s.doc, palette: id as typeof s.doc.palette, paletteName: name }), merge ? { merge } : {}); };
  /** the sixteen changed: the user's own, made now when it is not one yet */
  const change = (to: Colors16, what: string, merge: string): void => {
    if (!linked.current) { const name = freePalette(builtIn ? `My ${called.replace(/ \(.*/, '')}` : d.paletteName || 'Own'); linked.current = name; laterPalettes([...usePalettes.getState().own, { name, rgb: to }]); }
    use({ name: linked.current, rgb: to }, what, `${merge}:${linked.current}`);
  };
  const one = (c: Rgb, from?: Hsl): void => { toneFrom.current = null; setTone(PALETTE_TONE); setHsl(from ?? null); const now = convColors(paint().doc.palette) as unknown as Colors16; change(now.map((v, i) => (i === at ? c : v)) as unknown as Colors16, `Change ${colourName(at)}`, `palette-${at}`); };
  const toned = (k: keyof PaletteTone, v: number): void => { toneFrom.current ??= convColors(paint().doc.palette) as unknown as Colors16; const t = { ...tone, [k]: v }; setTone(t); setHsl(null); change(tonedPalette(toneFrom.current, t), 'Change the palette', 'palette-tone'); };
  const take = (p: PaintPalette, said?: string): void => { const name = freePalette(p.name); linked.current = name; toneFrom.current = null; setTone(PALETTE_TONE); setHsl(null); void putPalettes([...usePalettes.getState().own, { name, rgb: p.rgb }]); use({ name, rgb: p.rgb }, `Use the palette ${name}`); if (said) pntUi.toast(said, 'ok'); };
  const pick = (key: string): void => { const p = list.find(x => x.key === key); if (!p) return; const mine = own.find(o => p.own && o.name === p.name) ?? null; linked.current = mine?.name ?? null; toneFrom.current = null; setTone(PALETTE_TONE); setHsl(null); use(mine ?? { id: p.id, name: p.name }, `Use the palette ${p.name}`); };
  const asked = async (f: () => Promise<void>): Promise<void> => { if (busy.current) return; busy.current = true; try { await f(); } catch (e) { pntUi.toast(errorText(e), 'err'); } finally { busy.current = false; } };
  const open = (): Promise<void> => asked(async () => {
    const [f] = await pickPaintFiles('Open a palette', 'Palettes', ['vpl', 'gpl', 'pal', 'act', 'hex', 'txt']);
    if (!f) return;
    const p = readPalette(f.name, f.bytes);
    if ('problem' in p) pntUi.toast(`${f.name} has no palette for a C64: ${p.problem}`, 'err'); else take(p, `The palette of ${f.name} is used now`);
  });
  const fromPicture = (): Promise<void> => asked(async () => {
    const [f] = await pickPaintFiles('Sixteen colours from a picture', 'Pictures', PC_PICTURE_EXT);
    if (!f) return;
    const img = await readPcPicture(f.bytes, f.name);
    if ('problem' in img) pntUi.toast(`${f.name} could not be read: ${img.problem}`, 'err'); else take({ name: stemOf(f.name).slice(0, 50), rgb: paletteFrom(img, rgb) }, `Sixteen colours of ${f.name}: convert it with them, and it is as near as it can be`);
  });
  const rename = (v: string | null): void => { setNaming(false); if (!v || !mine || v === mine.name) return; const i = own.findIndex(p => p.name === mine.name), name = freePalette(v, i); linked.current = name; void putPalettes(own.map((p, k) => (k === i ? { ...p, name } : p))); use({ ...mine, name }, 'Rename the palette'); };
  const drop = (): void => { if (!mine) return; linked.current = null; void putPalettes(own.filter(p => p.name !== mine.name)); pick('pepto'); pntUi.toast(`The palette ${mine.name} is deleted. Ctrl+Z gives the picture its colours back`, 'info'); };
  const save = (): Promise<void> => asked(async () => { const ext = format, r = await savePaintFile(`${called.replace(/ \(.*/, '').replace(/[<>:"/\\|?*]/g, '-')}.${ext}`, writePalette({ name: called.replace(/ \(.*/, ''), rgb }, format), 'Save the palette'); if (r) pntUi.toast(`Saved ${r.path ?? r.name}`, 'ok'); });
  const send = (): Promise<void> => asked(async () => { setSending(true); setSaid(null); try { setSaid(await paletteToUltimate({ name: called.replace(/ \(.*/, ''), rgb }, keep)); } finally { setSending(false); } });
  const c = rgb[at], H = hsl ?? toHsl(c), eye = (window as unknown as { EyeDropper?: new () => Eye }).EyeDropper;
  const slide = (i: 0 | 1 | 2, label: string, max: number, unit?: string) => <Num key={label} label={label} value={by === 'hsl' ? Math.round(H[i]) : c[i]} min={0} max={max} unit={unit} onChange={(v) => { if (by === 'hsl') { const n = [...H] as Hsl; n[i] = v; one(toRgb(n), n); } else { const n = [...c] as [number, number, number]; n[i] = Math.round(v); one(n); } }} />;
  return (
    <PntDock title="Palette" icon="palette" onLeave={closePnt} className="pnt-pald" foot={<><span className="pnt-note grow">{why ? <span className="bad">Your palettes could not be kept: {why}</span> : 'A C64\'s file has no palette: others see the picture in theirs.'}</span><button type="button" className="btn small primary" onClick={closePnt}>Done</button></>}>
      <div className="pnt-line">
        {naming && mine ? <NameField value={mine.name} max={50} label="The palette's name" onDone={rename} /> : <Sel label="Palette" hide width={168} value={used.key} of={list.map(p => ({ value: p.key, label: p.name }))} onChange={pick} />}
        <Ico icon="copy" size={14} label="Another palette of your own, like this one" onClick={() => take({ name: mine ? mine.name : `My ${called.replace(/ \(.*/, '')}`, rgb })} />
        <Ico icon="pencil" size={14} label="Rename it" off={!mine} onClick={() => setNaming(true)} />
        <Ico icon="trash" size={14} label="Delete it" off={!mine} onClick={drop} />
      </div>
      <div className="pnt-sixteen plain big" role="radiogroup" aria-label="The colour that is changed">
        {rgb.map((v, i) => <button key={i} type="button" role="radio" aria-checked={i === at} className={cx('pnt-sw', i === at && 'a')} style={{ background: rgbHex(v) }} title={`${colourName(i)} (${i}): ${rgbHex(v)}`} aria-label={colourName(i)} onClick={() => setAt(i)} />)}
      </div>
      <Group title={`${colourName(at).replace(/^./, x => x.toUpperCase())}, colour ${at}`}>
        <div className="pnt-line">
          <label className="pnt-colourbox" title="Your computer's own way to choose a colour"><input type="color" aria-label="The colour, chosen" value={rgbHex(c)} onChange={e => { const v = hexColour(e.target.value); if (v) one(v); }} /></label>
          <HexField value={rgbHex(c)} onDone={v => one(v)} />
          {eye && <Ico icon="pipette" size={14} label="A colour from anywhere on the screen" onClick={() => { void new eye().open().then(r => { const v = hexColour(r.sRGBHex); if (v) one(v); }, () => undefined); }} />}
          <span className="grow" />
          <span className="pnt-seg" role="radiogroup" aria-label="Set by">{(['hsl', 'rgb'] as const).map(v => <button key={v} type="button" role="radio" aria-checked={by === v} className={cx(by === v && 'on')} onClick={() => setBy(v)}>{v.toUpperCase()}</button>)}</span>
        </div>
        <div className="pnt-sliders">{by === 'hsl' ? [slide(0, 'Hue', 360, '°'), slide(1, 'Colour', 100, '%'), slide(2, 'Light', 100, '%')] : [slide(0, 'Red', 255), slide(1, 'Green', 255), slide(2, 'Blue', 255)]}</div>
      </Group>
      <Group title="All sixteen" tools={Object.values(tone).some(v => v) && <button type="button" className="pnt-link" onClick={() => { const from = toneFrom.current; toneFrom.current = null; setTone(PALETTE_TONE); if (from) change(from, 'Change the palette', 'palette-tone'); }}>as they were</button>}>
        <div className="pnt-sliders">{TONES.map(t => <Num key={t.key} label={t.label} title={t.what} value={tone[t.key]} min={-t.max} max={t.max} step={0.01} show={v => v * (t.key === 'hue' ? 360 : 100)} onChange={v => toned(t.key, v)} />)}</div>
        <div className="pnt-dark" title="From the darkest to the lightest: two that are next to each other are easily mixed, and hard to tell apart">{byBrightness(d.palette).map(i => <span key={i} style={{ background: rgbHex(rgb[i]) }} title={`${colourName(i)} (${i})`} />)}</div>
      </Group>
      <Group title="From">
        <div className="pnt-line"><button type="button" className="btn tiny" onClick={() => void fromPicture()} title="The sixteen colours a picture of this computer's has most of">A picture…</button><button type="button" className="btn tiny" onClick={() => void open()} title="A palette's file: VICE and C64 Ultimate (.vpl), GIMP (.gpl), Paint Shop Pro (.pal), Photoshop (.act), Lospec (.hex)">A palette file…</button></div>
      </Group>
      <Group title="Save it as">
        <div className="pnt-line"><Sel label="File" hide width={188} value={format} of={PALETTE_FORMATS} onChange={setFormat} /><button type="button" className="btn tiny" onClick={() => void save()}>Save…</button></div>
      </Group>
      {pntDesktop() && <Group title="C64 Ultimate">
        <p className="pnt-note">The palette is written to the C64 Ultimate as a .vpl file and chosen there, so that the real C64&apos;s picture has these colours.</p>
        <div className="pnt-line"><button type="button" className="btn tiny" disabled={sending} onClick={() => void send()}>{sending ? 'Sending…' : 'Send it'}</button><Check label="Keep it when it is turned off" on={keep} onChange={setKeep} title="The C64 Ultimate's settings are saved in it with this palette: all its settings as they are now" /></div>
        {said && <p className={cx('pnt-note', !said.ok && 'bad')} role="status">{said.text}</p>}
      </Group>}
    </PntDock>
  );
}
function HexField({ value, onDone }: { value: string; onDone: (c: Rgb) => void }) {
  // (what is typed is in a ref too: Esc leaves it, and the field is left with nothing typed)
  const [text, setText] = useState<string | null>(null), typed = useRef<string | null>(null), type = (t: string | null): void => { typed.current = t; setText(t); };
  const take = (): void => { const t = typed.current, v = t == null ? null : hexColour(t); type(null); if (v && rgbHex(v) !== value) onDone(v); };
  return <input className="pnt-n pnt-hex" aria-label="The colour as hex" value={text ?? value} maxLength={7} spellCheck={false} onFocus={e => e.target.select()} onChange={(e) => { type(e.target.value); const v = /^#?[0-9a-f]{6}$/i.test(e.target.value.trim()) ? hexColour(e.target.value.trim()) : null; if (v) onDone(v); }} onBlur={take} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); else if (e.key === 'Escape') { e.stopPropagation(); type(null); e.currentTarget.blur(); } }} />;
}
