/* Spin's own load script (Spindle 3.1): the loads of a side written as spin.exe takes them, and such a script read. A
 * paragraph is a load, a line a file of it (name, address, offset, length: hexadecimal, + for decimal), `NN:` a number to
 * seek to. */
import { h2, h4 } from '../util/hex';
import type { SpindleFile, SpindleLoad, SpindlePlan, SpindleProject } from './project';
import { spindleHasAddress, spindleTitle } from './project';

/** The script of a side, the command that makes its disk, and the directory's lines for a file beside it when the project
 *  has them typed (`artName`: that file's name; spin itself would write DEMO). `nameOf`: a file's path from the script's folder (a source's
 *  is the program made from it). */
export function spinLoadScript(p: SpindleProject, side: number, plan: SpindlePlan, nameOf: (path: string) => string, script: string, image: string, artFile: string | null, artName: string): { script: string; command: string; art: string | null } {
  const s = p.sides[side], used = plan.loads.map(l => l.label), quote = (f: string) => (/[\s;#]/.test(f) ? `"${f}"` : f), // (a backslash counts only before a quotation mark, as Windows reads a command)
    said = (t: string) => `"${t.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
  const art = artFile ? null : `${(s.art?.trim() ? s.art.replace(/\r/g, '') : spindleTitle(s.title)).replace(/\n+$/, '')}\n`;
  const out = [`# The loads of ${s.title || 'the disk'}${p.sides.length > 1 ? `, side ${side + 1}` : ''}, for Spindle's spin. Written by Mimir.`];
  plan.loads.forEach((l, i) => {
    out.push('', `# ${i + 1}: ${l.name}`);
    if (used[i] != null) out.push(`${h2(used[i]!)}:`);
    for (const f of l.files) {
      // (the address and the offset as Mimir worked them out: a .sid's header and a load address are passed over)
      out.push(`${quote(nameOf(f.file.path)).padEnd(28)} ${h4(f.at ?? 0)} ${h4(f.skip)}${f.file.take != null ? ` ${h4(Math.min(f.file.take, 0xffff))}` : ''}`);
    }
  });
  const o = plan.disk?.options, args = ['spin', '-o', quote(image), '-t', said(o?.title ?? s.title), '-i', said(o?.id ?? s.id), '-e', h4(plan.entry ?? 0x0800), '-r', h2(p.resident), '-b', h2(p.buffer), '-z', h2(p.zp),
    '-a', quote(artFile ?? artName), ...(o?.dirEntry ? ['-d', h2(o.dirEntry)] : []), ...(p.tracks === 40 ? ['--40'] : []), ...(p.squeeze ? ['--squeeze'] : []), ...(p.errors ? ['-E', String(p.errors)] : []),
    ...(side && s.knock ? ['--my-magic', s.knock.toString(16).padStart(6, '0')] : []), ...(p.sides[side + 1]?.knock ? ['--next-magic', p.sides[side + 1].knock!.toString(16).padStart(6, '0')] : []), quote(script)];
  return { script: `${out.join('\n')}\n`, command: args.join(' '), art };
}

/** Loads read from a script; `pathOf`: the project's path of a name in it. `problems`: what could not be read, by line. */
export function readSpinScript(text: string, pathOf: (name: string) => string): { loads: SpindleLoad[]; problems: { line: number; text: string }[] } {
  const loads: SpindleLoad[] = [], problems: { line: number; text: string }[] = [];
  let open: SpindleLoad | null = null, label: number | null = null, labelAt = 0, name = '', ours = false;
  const lost = () => { if (label != null) problems.push({ line: labelAt, text: `the number ${h2(label)} is not kept: a load has one here` }); };
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (!l) { open = null; name = ''; return; }
    if (l[0] === '#' || l[0] === ';') { if (!open) { ours = /^[#;]\s*\d+:/.test(l); name = l.replace(/^[#;]\s*(\d+:\s*)?/, '').trim(); } return; }
    const m = l.match(/^(?:"([^"]*)"|(\S+))\s*(.*)$/);
    if (!m) { problems.push({ line: i + 1, text: 'no file name' }); return; }
    const file = m[1] ?? m[2];
    if (!m[3] && /^\$?[0-9a-f]+:$/i.test(file)) {
      const n = parseInt(file.replace(/[$:]/g, ''), 16);
      if (n > 63) problems.push({ line: i + 1, text: `${file} is no number from 00 to 3f` }); else { lost(); label = n; labelAt = i + 1; }
      open = null;
      return;
    }
    const nums = m[3] ? m[3].split(/\s+/).map(v => (/^\+\d+$/.test(v) ? Number(v.slice(1)) : /^(0x|\$)?[0-9a-f]+$/i.test(v) ? parseInt(v.replace(/^(0x|\$)/i, ''), 16) : NaN)) : [];
    if (nums.length > 3 || nums.some(Number.isNaN)) { problems.push({ line: i + 1, text: `"${m[3]}" is not an address, an offset and a length` }); return; }
    const [at = 0, skip = 0, take = 0] = nums;
    // (with no address, the first two bytes there are it: the same as a program's, when nothing is passed over)
    const f: SpindleFile = { path: pathOf(file), ...(at ? { at } : {}), ...(at || skip || !(spindleHasAddress(file) || /\.sid$/i.test(file)) ? { skip } : {}), ...(!at && !(/\.sid$/i.test(file) && !skip) && (skip || !spindleHasAddress(file)) ? { inside: true } : {}), ...(take ? { take } : {}) };
    if (!open) {
      // (one Mimir wrote, with the load's number, is as long as the tab takes them)
      const said = name && name.length <= (ours ? 60 : 40) && !/https?:/.test(name) ? name : '';
      open = { name: said || (loads.length ? file.replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '') : 'Program'), files: [], ...(label != null ? { label } : {}) };
      label = null; name = '';
      loads.push(open);
    }
    open.files.push(f);
  });
  lost();
  return { loads, problems };
}
