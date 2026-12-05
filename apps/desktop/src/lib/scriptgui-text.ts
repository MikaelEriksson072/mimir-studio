/* What a script's windows show as text and colour (spec 10.3, `gui`; components/ScriptWindows.tsx): a colour as the
 * script gave it, a number as its field writes it, a byte in a hex view's text column, and a menu item's key against
 * a key pressed. */
import { C64 } from './palette';

/** a colour as the script gave it: one of the C64's (0-15, "c7" in a palette) or "#rrggbb" */
export const guiColor = (c: unknown): string => (typeof c === 'number' ? C64[c & 15] : typeof c === 'string' && /^c\d+$/.test(c) ? C64[+c.slice(1) & 15] : typeof c === 'string' ? c : '#000000');

/** a number as its field shows it: `$5a` (with at least `digits`) or decimal */
export const guiNumberText = (v: unknown, hex: boolean, digits = 0): string => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '';
  if (!hex) return String(v);
  const n = Math.round(v);
  return `${n < 0 ? '-' : ''}$${Math.abs(n).toString(16).padStart(digits, '0')}`;
};

/** a byte as a hex view's text column shows it: as a screen code, as PETSCII (unshifted) or as ASCII; a dot for what
 *  is no letter, digit or sign */
export const guiByteChar = (b: number, as: string): string => {
  if (as === 'screen') return b === 0 ? '@' : b <= 26 ? String.fromCharCode(64 + b) : b >= 32 && b <= 63 ? String.fromCharCode(b) : '.';
  if (as === 'petscii') return b >= 0x20 && b <= 0x5f ? String.fromCharCode(b) : b >= 0xc1 && b <= 0xda ? String.fromCharCode(b - 0x80) : '.';
  return b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.';
};

/** a menu item's key ("Ctrl+S", "F5", "Shift+Del") against a key pressed */
export const guiKeyMatches = (key: string, e: { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey?: boolean }): boolean => {
  const parts = key.toLowerCase().split('+').map(p => p.trim()).filter(Boolean), k = parts.pop();
  if (!k) return false;
  const pressed = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase().replace(/^arrow/, '');
  return pressed === (k === 'esc' ? 'escape' : k === 'del' ? 'delete' : k === 'space' ? ' ' : k)
    && (e.ctrlKey || !!e.metaKey) === parts.includes('ctrl') && e.shiftKey === parts.includes('shift') && e.altKey === parts.includes('alt');
};
