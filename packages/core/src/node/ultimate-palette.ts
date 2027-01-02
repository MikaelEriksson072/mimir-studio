/* A palette given to a C64 Ultimate (spec 10.12, Egna färgpaletter). The device reads palettes of its picture from .vpl files
 * (VICE's kind) in the folder `data` of its own flash, and its setting Palette Definition names the one it uses: the file is
 * written over FTP, and the setting over its REST API (https://1541u-documentation.readthedocs.io: Custom palettes, API calls).
 * The setting's group is called U64 or C64U Specific Settings as the device is; it is looked for by what its name has in it. */
import { ftpJoin, type FtpClient } from './ftp';
import type { Ultimate } from './ultimate';

export interface UltimatePaletteSet {
  /** the folder the file was written in */
  folder: string;
  /** the device says that it uses it now */
  chosen: boolean;
  /** and its settings are saved with it */
  kept: boolean;
  /** why one of the two is not so */
  problem?: string;
}
const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** the setting that names the palette, and its group */
async function paletteItem(u: Ultimate): Promise<{ category: string; item: string } | null> {
  const all = await u.configCategories(), first = all.filter(c => /specific/i.test(c));
  for (const category of [...first, ...all.filter(c => !first.includes(c) && /video|u64|hdmi/i.test(c))]) {
    const item = Object.keys(await u.config(category)).find(k => /palette/i.test(k));
    if (item) return { category, item };
  }
  return null;
}
/** The file written and chosen; `keep`: the device's settings saved, so that it is used when it is turned on again. */
export async function ultimateSetPalette(u: Ultimate, ftp: Pick<FtpClient, 'list' | 'mkdir' | 'write'>, file: string, bytes: Uint8Array, keep: boolean): Promise<UltimatePaletteSet> {
  const flash = (await ftp.list('/')).find(e => e.dir && /^flash$/i.test(e.name));
  if (!flash) throw new Error('The C64 Ultimate shows no folder Flash over FTP, where its palettes are kept: its firmware may be from before 3.10');
  const root = ftpJoin('/', flash.name), data = (await ftp.list(root)).find(e => e.dir && /^data$/i.test(e.name));
  const folder = ftpJoin(root, data?.name ?? 'data');
  if (!data) await ftp.mkdir(folder);
  await ftp.write(ftpJoin(folder, file), bytes);
  try {
    const at = await paletteItem(u);
    if (!at) return { folder, chosen: false, kept: false, problem: 'its settings have none for a palette (firmware 3.10 or later has it)' };
    await u.setConfig(at.category, at.item, file);
    const now = (await u.config(at.category))[at.item];
    if (String(now).toLowerCase() !== file.toLowerCase()) return { folder, chosen: false, kept: false, problem: `it says that its palette is ${now ? String(now) : 'its own'}` };
    if (!keep) return { folder, chosen: true, kept: false };
    try { await u.keepConfig(); return { folder, chosen: true, kept: true }; } catch (e) { return { folder, chosen: true, kept: false, problem: said(e) }; }
  } catch (e) { return { folder, chosen: false, kept: false, problem: said(e) }; }
}
