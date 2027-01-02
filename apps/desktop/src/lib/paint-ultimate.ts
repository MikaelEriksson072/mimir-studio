/* A palette given to a C64 Ultimate (spec 10.12, Egna färgpaletter): its file written in the device's folder for such files and
 * chosen in its settings. The main process asks the device (electron/main/ultimate.ts); here is what is said of how it went. */
import { ultimatePaletteFile, writePalette, type PaintPalette } from '@mimir/core';
import { errorText } from './util';

export async function paletteToUltimate(p: PaintPalette, keep: boolean): Promise<{ ok: boolean; text: string }> {
  const kr = window.kr;
  if (!kr) return { ok: false, text: 'Only the desktop app reaches a C64 Ultimate' };
  const file = ultimatePaletteFile(p.name);
  try {
    const r = await kr.ultimate({ op: 'palette', file, bytes: writePalette(p, 'vpl'), keep });
    if (!r.ok) return { ok: false, text: r.error };
    const had = r.palette!, where = `${had.folder}/${file}`;
    // (by hand: its file browser has the file, and its menu the two choices)
    const hand = `On the C64 Ultimate itself: go to ${where} in its file browser, press Return and choose Apply Palette, or Set as Default to keep it`;
    if (had.chosen) return { ok: true, text: `${r.at ?? 'The C64 Ultimate'} has it as ${where}, and it is chosen there${had.kept ? ' and kept' : keep ? `, but it could not be kept: ${had.problem ?? 'the device did not say why'}` : ' until it is turned off'}.` };
    return { ok: false, text: `The file is written as ${where}, but it could not be chosen from here: ${had.problem ?? 'the device has no such setting'}. ${hand}.` };
  } catch (e) { return { ok: false, text: errorText(e) }; }
}
