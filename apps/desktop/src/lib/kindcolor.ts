/* The colour of a kind of block, the same where a block is made (Insert block's kinds) and where one is changed (the
 * Inspector's Block): a CSS colour of the theme (tokens.css), put in the custom property --kind of what shows the
 * kind, and the colours of the steps of a block's scripts in series (AsmGfxScript.tsx), spec 10.7 (Färg och steg). */
import type { CSSProperties } from 'react';

const KIND: Record<string, string> = {
  sprite: 'var(--bm-pink)', charset: 'var(--bm-amber)', bitmap: 'var(--bm-blue)', screen: 'var(--bm-teal)', music: 'var(--bm-green)',
  data: 'var(--bm-violet)', table: 'var(--bm-orange)', words: 'var(--bm-orange)', lohi: 'var(--bm-orange)', text: 'var(--bm-red)',
  fill: 'var(--fg-2)', code: 'var(--g-code)', basic: 'var(--g-basic)', script: 'var(--accent)', comment: 'var(--syn-comment)',
};
/** the colour of a kind of block (a block's type, or a kind of Insert block); one it does not know is grey */
export const kindColor = (kind: string | null | undefined): string => KIND[kind ?? 'code'] ?? 'var(--fg-3)';
/** --kind set to a kind's colour, for `style` */
export const kindStyle = (kind: string | null | undefined): CSSProperties => ({ '--kind': kindColor(kind) }) as CSSProperties;

/** the colours of the scripts of a series, in the order they run (they start again after the last) */
export const STEP_COLORS: readonly string[] = ['var(--accent)', 'var(--bm-teal)', 'var(--bm-amber)', 'var(--bm-pink)', 'var(--bm-green)', 'var(--bm-blue)', 'var(--bm-orange)'];
/** the colour of the step `k` (0 the first) */
export const stepColor = (k: number): string => STEP_COLORS[((k % STEP_COLORS.length) + STEP_COLORS.length) % STEP_COLORS.length];

/** what an input's type is, for its colour: a truth value, a number, a text, graphics, a table of numbers (null: none) */
export function typeTone(type: string): 'bool' | 'num' | 'text' | 'gfx' | 'table' | null {
  const t = type.trim().toLowerCase();
  if (!t) return null;
  if (/^(sprite|char|bitmap|screen)/.test(t)) return 'gfx';
  if (/^\w+\[[^\]]*\]/.test(t) && !/^text/.test(t)) return 'table';
  if (/^bool/.test(t)) return 'bool';
  if (/^(text|string|str)\b/.test(t)) return 'text';
  if (/^(s?byte|s?word|number|int|float|num)/.test(t)) return 'num';
  return null;
}
