/* The window a script is chosen in (spec 10.7, Skriptväljaren; components/ScriptPicker.tsx), without its drawing: the
 * scripts and templates as its rows (what each is called, what it does, how it is sorted: core's scriptCategory), the
 * rows a tab, a language, a category and a search leave, the counts beside the categories, and where the window
 * starts (the script chosen now, else where it was left). */
import { SCRIPT_CATEGORIES, SCRIPT_CATEGORY_LABEL, scriptBlockSpec, scriptCategory, scriptSortCompare, type ScriptCategory, type ScriptCode, type ScriptSort, type ScriptTemplate } from '@mimir/core';
import { scriptAbout } from './scriptdash';

/** what the window says of a script: what it does in a line, how it is sorted, and what it takes and gives as it
 *  declares them (frames: byte = 8; sprites: sprite[frames]) */
export interface ScriptPickInfo { about: string; sort: ScriptSort; takes: string[]; gives: string[] }
/** a row of the window: a script of the project or the library (the tab Your scripts) or a template (Templates).
 *  `key`: what the one who opened the window knows it by; `label`: what it was called in the lists before (a
 *  template's whole title); `note`: something to know of it there (it cannot go on with what the script before gives) */
export interface ScriptPick extends ScriptPickInfo {
  key: string; tab: PickTab; name: string; title: string; label: string; code: 'js' | 'py'; from: 'project' | 'library' | 'template'; note?: string;
}
export type PickTab = 'own' | 'template';
export type PickCategory = ScriptCategory | 'all';
/** what the window shows: the tab, the language of the templates, the category and what is typed in the search */
export interface PickView { tab: PickTab; code: 'js' | 'py'; category: PickCategory; query: string }

export const PICK_TAB_LABEL: Readonly<Record<PickTab, string>> = { own: 'Your scripts', template: 'Templates' };
export const pickCategoryLabel = (c: PickCategory): string => (c === 'all' ? 'All' : SCRIPT_CATEGORY_LABEL[c]);
export const codeWord = (c: ScriptCode | null | undefined): string => (c === 'py' ? 'Python' : 'JavaScript');

/** a template's line of what it does, without what its list says already (a sprite block's, the Inspector's) */
export const shortAbout = (s: string): string => s.replace(/,? for an? (?:sprite|charset|bitmap|screen) block of the Assembler(?: \(the Inspector's Script\))?/, '').replace(/,? ?\(the Inspector keeps [^)]*\)/, '').trim();
/** a template's title in a list under its kind: "Sprite animation: spinning star" is Spinning star, "Sine table, for a
 *  script block" Sine table */
export const shortTitle = (s: string): string => { const t = s.replace(/^[^:]{1,40}:\s*/, '').replace(/,? for a script block$/, ''); return t ? t[0].toUpperCase() + t.slice(1) : s; };

/** a line of a script that declares something (@in, @out, @category): not part of what the script says it is for */
const DECLARES = /^\s*(?:\/\/|#|;)\s*@[A-Za-z]+\b/;
const INFO = new Map<string, ScriptPickInfo>();
/** what the window says of a script, read once for each text of it */
export function scriptPickInfo(s: { name: string; source: string; code?: ScriptCode | null }): ScriptPickInfo {
  const k = `${s.code ?? 'js'}:${s.name}:${s.source}`;
  let x = INFO.get(k);
  if (!x) {
    if (INFO.size > 600) INFO.clear();
    const spec = scriptBlockSpec(s.source, s.code);
    x = {
      about: spec.about || scriptAbout(s.source.split('\n').filter(l => !DECLARES.test(l)).join('\n')), sort: scriptCategory(s, spec),
      takes: spec.inputs.map(p => `${p.name}: ${p.typeText}${p.default != null && p.default.trim() ? ` = ${p.default.trim()}` : ''}`), gives: spec.outputs.map(p => `${p.name}: ${p.typeText}`),
    };
    INFO.set(k, x);
  }
  return x;
}
/** a script of the project or the library as a row (`key`: its name) */
export function ownPick(s: { name: string; code?: ScriptCode | null; from: 'project' | 'library' }, info: ScriptPickInfo, note?: string): ScriptPick {
  return { ...info, key: s.name, tab: 'own', name: s.name, title: s.name, label: s.name, code: s.code === 'py' ? 'py' : 'js', from: s.from, ...(note ? { note } : {}) };
}
/** a template as a row: called by its title without its kind (the category says that), `about` its own line */
export function templatePick(t: Pick<ScriptTemplate, 'name' | 'title' | 'about' | 'code'>, key: string, info: ScriptPickInfo): ScriptPick {
  return { ...info, about: shortAbout(t.about) || info.about, key, tab: 'template', name: t.name, title: shortTitle(t.title), label: t.title, code: t.code === 'py' ? 'py' : 'js', from: 'template' };
}

/** a row has every word typed, in what it is called, what it does or how it is sorted */
function hit(p: ScriptPick, words: readonly string[]): boolean {
  if (!words.length) return true;
  const text = `${p.title} ${p.name} ${p.label} ${p.about} ${p.sort.tag} ${SCRIPT_CATEGORY_LABEL[p.sort.category]} ${codeWord(p.code)} ${p.from}`.toLowerCase();
  return words.every(w => text.includes(w));
}
/** the rows a view leaves, in their order (category, what they do, name; the project's before the library's of the
 *  same name), in groups by category; and beside them how many each category and each tab has with what is typed
 *  (a template counts in its language only) */
export function pickList(items: readonly ScriptPick[], view: PickView): {
  rows: ScriptPick[]; groups: { category: ScriptCategory; rows: ScriptPick[] }[]; counts: Record<PickCategory, number>; tabs: Record<PickTab, number>;
} {
  const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (p: ScriptPick) => (p.tab === 'own' || p.code === view.code) && hit(p, words);
  const tabs: Record<PickTab, number> = { own: 0, template: 0 };
  const counts = { all: 0, sprite: 0, char: 0, bitmap: 0, screen: 0, other: 0 } as Record<PickCategory, number>;
  const inTab: ScriptPick[] = [];
  for (const p of items) {
    if (!shown(p)) continue;
    tabs[p.tab]++;
    if (p.tab !== view.tab) continue;
    counts.all++; counts[p.sort.category]++;
    inTab.push(p);
  }
  const rows = inTab.filter(p => view.category === 'all' || p.sort.category === view.category)
    .sort((a, b) => scriptSortCompare(a, b) || (a.from === b.from ? 0 : a.from === 'project' ? -1 : 1));
  const groups = SCRIPT_CATEGORIES.map(category => ({ category, rows: rows.filter(p => p.sort.category === category) })).filter(g => g.rows.length > 0);
  return { rows: groups.flatMap(g => g.rows), groups, counts, tabs };
}

/** every script the window offers is in one category (what a block of sprites offers is sprites), or there is none:
 *  there is nothing to choose between then, and the window leaves the categories out. Of all of them, both tabs and
 *  languages and whatever is typed, so that the categories do not come and go while the window is open. */
export const pickOneKind = (items: readonly ScriptPick[]): boolean => items.every(p => p.sort.category === items[0].sort.category);

/** Where the window starts: at the script chosen now (its tab, its language, every category), else where it was left
 *  (`last`), in a tab that has something (the templates' language too) and a category that has. */
export function pickStart(items: readonly ScriptPick[], current: string | null | undefined, last: Pick<PickView, 'tab' | 'code' | 'category'>): PickView {
  const now = current != null ? items.find(p => p.key === current) : undefined;
  if (now) return { tab: now.tab, code: now.tab === 'template' ? now.code : last.code, category: 'all', query: '' };
  const has = (tab: PickTab) => items.some(p => p.tab === tab);
  const tab: PickTab = has(last.tab) ? last.tab : has('own') ? 'own' : 'template';
  const tpl = items.filter(p => p.tab === 'template');
  const code = !tpl.length || tpl.some(p => p.code === last.code) ? last.code : tpl[0].code;
  const view: PickView = { tab, code, category: last.category, query: '' };
  return view.category !== 'all' && (pickOneKind(items) || !pickList(items, view).rows.length) ? { ...view, category: 'all' } : view;
}
