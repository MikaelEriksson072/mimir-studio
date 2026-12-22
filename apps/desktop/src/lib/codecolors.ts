/* The colours of the code (Settings → Code colours): the re-assembler's listing, the .asm source, the Assembler's
 * editor and the other code editors. A scheme is Mimir's own (the theme's colours, light or dark), one of the ready
 * ones, or one of three slots of the user's own. The listing takes them as CSS variables on .listing (codeColorsCss),
 * the Monaco editors in their theme (monaco/theme.ts). */

/** what has a colour of its own */
export const CODE_COLOR_KEYS = ['background', 'text', 'mnemonic', 'illegal', 'comment', 'label', 'number', 'string', 'directive', 'hardware', 'macro', 'gutter'] as const;
export type CodeColorKey = typeof CODE_COLOR_KEYS[number];
/** a colour for each, as `#rrggbb` */
export type CodePalette = Record<CodeColorKey, string>;

/** what Settings calls each, and what it is */
export const CODE_COLOR_LABELS: Record<CodeColorKey, [string, string]> = {
  background: ['Background', 'Behind the code'],
  text: ['Other text', 'Operands, punctuation and all the text that has no colour of its own'],
  mnemonic: ['Opcodes', 'lda, sta, jsr …'],
  illegal: ['Undocumented opcodes', 'lax, sax, dcp …'],
  comment: ['Comments', '// and ; comments, yours and Mimir\'s'],
  label: ['Labels', 'Names of addresses, where they are defined and used'],
  number: ['Numbers', '$d020, #0, %0101'],
  string: ['Strings', 'Text in quotes'],
  directive: ['Directives', '.byte, .text, * =, .if'],
  hardware: ['Hardware registers', 'VIC, SID and CIA registers and KERNAL routines by name'],
  macro: ['Macros and keywords', 'Macros, functions and the keywords of scripts'],
  gutter: ['Addresses and bytes', 'The listing\'s left columns and the line numbers'],
};

/** Mimir's own colours (tokens.css), dark and light: what an own slot starts from */
export const MIMIR_DARK: CodePalette = { background: '#14141a', text: '#dedde9', mnemonic: '#8cb4ff', illegal: '#ff9b73', comment: '#6f6d88', label: '#f0c674', number: '#e4a76a', string: '#9dd28a', directive: '#c49bff', hardware: '#4fd1c0', macro: '#ff8ccb', gutter: '#6d6b82' };
export const MIMIR_LIGHT: CodePalette = { background: '#fcfbff', text: '#1d1b2a', mnemonic: '#2356c4', illegal: '#c2410c', comment: '#8a879f', label: '#946200', number: '#b45309', string: '#3b7a1e', directive: '#7c3aed', hardware: '#0d7d71', macro: '#be185d', gutter: '#87849b' };

export interface CodePreset { id: string; name: string; colors: CodePalette | null }
/** the ready schemes; Mimir's (null) is the theme's, the others have their own background */
export const CODE_PRESETS: readonly CodePreset[] = [
  { id: 'mimir', name: 'Mimir (follows the theme)', colors: null },
  { id: 'c64', name: 'C64: light blue on blue', colors: { background: '#352879', text: '#b4acff', mnemonic: '#ffffff', illegal: '#ffa38f', comment: '#8d84d6', label: '#edf171', number: '#9ae29b', string: '#8ee4e8', directive: '#d6a6ff', hardware: '#7fe0d6', macro: '#ffb0e0', gutter: '#7d72c8' } },
  { id: 'green', name: 'Green screen', colors: { background: '#0a140c', text: '#6fdc7d', mnemonic: '#b6ffbe', illegal: '#ffd47a', comment: '#4a8a54', label: '#e0ff9a', number: '#8cf0a0', string: '#c2f5a0', directive: '#7fe0c8', hardware: '#59d9b0', macro: '#a8f0d0', gutter: '#3a7244' } },
  { id: 'amber', name: 'Amber screen', colors: { background: '#140d03', text: '#f2b44c', mnemonic: '#ffd88a', illegal: '#ff8a5c', comment: '#9a6e2e', label: '#ffe3a8', number: '#ffc870', string: '#f5d090', directive: '#e6a060', hardware: '#ffcf6e', macro: '#ffb07a', gutter: '#7e5a26' } },
  { id: 'midnight', name: 'Midnight blue', colors: { background: '#0d1626', text: '#d0d8e8', mnemonic: '#7cc4ff', illegal: '#ff9a7a', comment: '#62769a', label: '#ffd37a', number: '#f0a070', string: '#a6e09a', directive: '#c3a0ff', hardware: '#5ad6d0', macro: '#ff96c8', gutter: '#506482' } },
  { id: 'contrast', name: 'High contrast', colors: { background: '#000000', text: '#ffffff', mnemonic: '#5fd7ff', illegal: '#ff6e6e', comment: '#b0b0b0', label: '#ffe14d', number: '#ffa64d', string: '#7dff7d', directive: '#e08cff', hardware: '#4dffe1', macro: '#ff8cd9', gutter: '#a0a0a0' } },
  { id: 'paper', name: 'Paper (light)', colors: { background: '#faf6ea', text: '#2b2620', mnemonic: '#1f4fa8', illegal: '#b3261e', comment: '#857a66', label: '#8a5a00', number: '#9c4a10', string: '#2f6b1f', directive: '#6a35c2', hardware: '#0b6e6e', macro: '#a3165a', gutter: '#9a907a' } },
];

/** one of the user's own: its name, its colours, and whether the background is the theme's instead of its own */
export interface OwnScheme { name: string; colors: CodePalette; themeBg: boolean }
/** the setting: the scheme used (a preset's id, or own1 … own3) and the own slots */
export interface CodeColors { scheme: string; own: OwnScheme[] }
export const OWN_SLOTS = 3;
export const ownId = (i: number): string => `own${i + 1}`;
const ownIndex = (id: string): number => { const m = /^own([1-9])$/.exec(id); return m && +m[1] <= OWN_SLOTS ? +m[1] - 1 : -1; };

/** the name a slot has until it is given one */
export const slotName = (i: number): string => `Custom ${i + 1}`;
const freshOwn = (i: number): OwnScheme => ({ name: slotName(i), colors: { ...MIMIR_DARK }, themeBg: true });
export const DEFAULT_CODE_COLORS: CodeColors = { scheme: 'mimir', own: Array.from({ length: OWN_SLOTS }, (_, i) => freshOwn(i)) };

export const isHexColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** The setting as it was saved, made whole: a colour that is not `#rrggbb` is Mimir's dark one, a scheme that is not
 *  there is Mimir's, the slots are three. */
export function codeColorsOf(saved: unknown): CodeColors {
  const o = (saved && typeof saved === 'object' ? saved : {}) as Partial<{ scheme: unknown; own: unknown }>;
  const ownIn = Array.isArray(o.own) ? o.own : [];
  const own = Array.from({ length: OWN_SLOTS }, (_, i): OwnScheme => {
    const x = ownIn[i] as Partial<{ name: unknown; colors: unknown; themeBg: unknown }> | undefined;
    if (!x || typeof x !== 'object') return freshOwn(i);
    const c = (x.colors && typeof x.colors === 'object' ? x.colors : {}) as Record<string, unknown>;
    const colors = Object.fromEntries(CODE_COLOR_KEYS.map(k => [k, isHexColor(c[k]) ? c[k].toLowerCase() : MIMIR_DARK[k]])) as CodePalette;
    // (the slots were called Own 1 … at first: a saved name that is still that one is the slot's name now)
    const given = typeof x.name === 'string' ? x.name.trim().slice(0, 40) : '';
    const name = given && given !== `Own ${i + 1}` ? given : slotName(i);
    return { name, colors, themeBg: x.themeBg !== false };
  });
  const scheme = typeof o.scheme === 'string' && (CODE_PRESETS.some(p => p.id === o.scheme) || ownIndex(o.scheme) >= 0) ? o.scheme : 'mimir';
  return { scheme, own };
}

/** what a scheme draws with: its colours (null: the theme's, Mimir's) and whether the background stays the theme's */
export interface CodeLook { colors: CodePalette | null; themeBg: boolean }
export function codeLook(cc: CodeColors, id = cc.scheme): CodeLook {
  const i = ownIndex(id);
  if (i >= 0) { const o = cc.own[i] ?? freshOwn(i); return { colors: o.colors, themeBg: o.themeBg }; }
  return { colors: CODE_PRESETS.find(p => p.id === id)?.colors ?? null, themeBg: false };
}
/** the scheme's name, as Settings lists it */
export function codeSchemeName(cc: CodeColors, id: string): string {
  const i = ownIndex(id);
  return i >= 0 ? (cc.own[i]?.name ?? slotName(i)) : CODE_PRESETS.find(p => p.id === id)?.name ?? id;
}
export const isOwnScheme = (id: string): boolean => ownIndex(id) >= 0;
/** the colours a scheme shows, Mimir's those of the theme */
export function codePaletteShown(cc: CodeColors, id: string, dark: boolean): CodePalette {
  return codeLook(cc, id).colors ?? (dark ? MIMIR_DARK : MIMIR_LIGHT);
}
/** `id`'s colours put in own slot `slot` (which keeps its name), and that slot made the scheme used */
export function copyToOwn(cc: CodeColors, id: string, slot: number, dark: boolean): CodeColors {
  const look = codeLook(cc, id);
  const own = cc.own.map((o, i) => (i === slot ? { ...o, colors: { ...codePaletteShown(cc, id, dark) }, themeBg: look.colors ? look.themeBg : true } : o));
  return { scheme: ownId(slot), own };
}
/** an own slot changed */
export function setOwn(cc: CodeColors, slot: number, patch: Partial<OwnScheme>): CodeColors {
  return { ...cc, own: cc.own.map((o, i) => (i === slot ? { ...o, ...patch } : o)) };
}

/** the CSS variables of a scheme, for the listing and Settings' sample (none for Mimir's: the theme's stay) */
export function codeColorVars(look: CodeLook): Record<string, string> {
  const c = look.colors;
  if (!c) return {};
  const v: Record<string, string> = {
    '--syn-mn': c.mnemonic, '--syn-ill': c.illegal, '--syn-comment': c.comment, '--syn-label': c.label, '--syn-num': c.number,
    '--syn-str': c.string, '--syn-dir': c.directive, '--syn-hw': c.hardware, '--syn-kw': c.macro,
    '--code-fg': c.text, '--code-punct': c.text, '--code-gutter': c.gutter, '--code-note': c.comment,
  };
  if (!look.themeBg) v['--code-bg'] = c.background;
  return v;
}
/** the stylesheet that gives the listing the scheme's colours ('' for Mimir's) */
export function codeColorsCss(look: CodeLook): string {
  const v = codeColorVars(look);
  const body = Object.entries(v).map(([k, x]) => `${k}: ${x};`).join(' ');
  return body ? `.listing { ${body} }` : '';
}
/** a colour is dark (the Monaco editor's base theme follows its background) */
export function isDarkColor(hex: string): boolean {
  if (!isHexColor(hex)) return true;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
}
