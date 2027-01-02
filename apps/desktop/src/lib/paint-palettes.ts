/* The C64's sixteen colours as the user wants them (spec 10.12, Egna färgpaletter): the palettes made in Paint or read from a
 * file, beside the two that Mimir comes with. They are kept in Paint's storage, and Convert picture has them in its list. */
import { useEffect } from 'react';
import { create } from 'zustand';
import { CONV_PALETTES, isConvPalette, paletteId, PAINT_PALETTES, type ConvPalette, type PaintPalette } from '@mimir/core';
import { keepPalettes, keptPalettes } from './paint-keep';

/** `why`: they could not be kept */
export const usePalettes = create<{ own: readonly PaintPalette[]; ready: boolean; why: string | null }>(() => ({ own: [], ready: false, why: null }));
let asked: Promise<void> | null = null, read = false;
/** those that are kept, with what was made before they were read; when they could not be, they are asked for again the next time */
export const loadPalettes = (): Promise<void> => asked ??= keptPalettes().then((own) => { read = true; usePalettes.setState(s => ({ own: [...own.filter(p => !s.own.some(x => x.name === p.name)), ...s.own], ready: true })); }, () => { asked = null; usePalettes.setState({ ready: true }); });
/** the user's own, read the first time they are asked for */
export function useLoadedPalettes(): readonly PaintPalette[] { useEffect(() => { void loadPalettes(); }, []); return usePalettes(s => s.own); }
/** all of the user's own, from now on (nothing is written over those that could not be read) */
export async function putPalettes(own: readonly PaintPalette[]): Promise<void> {
  usePalettes.setState({ own, ready: true });
  try { if (!read) { await loadPalettes(); if (!read) throw new Error('those that are kept cannot be read'); } await keepPalettes(usePalettes.getState().own); usePalettes.setState({ why: null }); } catch (e) { usePalettes.setState({ why: e instanceof Error ? e.message : String(e) }); }
}
let later = 0;
/** the same, written a moment after the last change (a slider that is moved) */
export function laterPalettes(own: readonly PaintPalette[]): void { usePalettes.setState({ own, ready: true }); window.clearTimeout(later); later = window.setTimeout(() => void putPalettes(usePalettes.getState().own), 400); }
/** a name that none of them has */
export function freePalette(name: string, but = -1): string {
  const own = usePalettes.getState().own.filter((_, i) => i !== but), has = (n: string) => own.some(p => p.name.toLowerCase() === n.toLowerCase()) || PAINT_PALETTES.some(p => p.name.toLowerCase() === n.toLowerCase());
  const stem = name.trim().slice(0, 50) || 'Own';
  if (!has(stem)) return stem;
  let n = 2; while (has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}
/** what a palette is called, when it is one of those there are */
export const paletteNameOf = (id: ConvPalette): string => paletteList(usePalettes.getState().own).find(p => p.id === id)?.name ?? '';
/** all the palettes, each with a name of its own in the list (two can have the same colours), and the one that a picture has */
export function palettesOf(own: readonly PaintPalette[], now: ConvPalette, called: string): { list: { key: string; id: ConvPalette; name: string; own: boolean }[]; now: { key: string; id: ConvPalette; name: string; own: boolean } } {
  const list = [...PAINT_PALETTES.map(p => ({ key: p.id as string, id: p.id as ConvPalette, name: CONV_PALETTES[p.id].label, own: false })), ...own.map(p => ({ key: `own:${p.name}`, id: paletteId(p), name: p.name, own: true }))], same = list.filter(p => p.id === now);
  const at = same.find(p => p.own && p.name === called) ?? same.find(p => !p.own) ?? same[0];
  if (at) return { list, now: at };
  const it = { key: 'its', id: now, name: called || 'Its own', own: true };
  return { list: [...list, it], now: it };
}
/** the palettes there are to choose from, and the one that is in use when it is none of them (a picture from somewhere else) */
export function paletteList(own: readonly PaintPalette[], now?: ConvPalette, called = ''): { id: ConvPalette; name: string; own: boolean }[] {
  const all = [...PAINT_PALETTES.map(p => ({ id: p.id as ConvPalette, name: CONV_PALETTES[p.id].label, own: false })), ...own.map(p => ({ id: paletteId(p), name: p.name, own: true }))], seen = new Set<string>();
  const list = all.filter(p => !seen.has(p.id) && seen.add(p.id));
  return now && isConvPalette(now) && !seen.has(now) ? [...list, { id: now, name: called || 'Its own', own: true }] : list;
}
