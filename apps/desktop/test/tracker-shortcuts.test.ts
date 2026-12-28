import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { comboOf, shortcutsOf, type Shortcut } from '../src/lib/tracker-shortcuts';

const md = readFileSync(join(__dirname, '../../../docs/manual/17-sidtracker.md'), 'utf8').replace(/\r/g, '');
/** the keys a table of the manual's Keys has, each on its own (`Ctrl+PageUp` is Ctrl and PageUp) */
const keysIn = (title: string): Set<string> => {
  const text = md.split('\n## Keys\n')[1].split(`\n### ${title}\n`)[1].split('\n### ')[0];
  return new Set([...text.matchAll(/^\|(.*?)\|/gm)].flatMap(m => [...m[1].matchAll(/`([^`]+)`/g)].flatMap(k => (k[1] === '+' ? ['+'] : k[1].split('+')))));
};
const find = (view: 'edit' | 'roll' | 'live', what: string): Shortcut => shortcutsOf(view, 4).flatMap(g => g.keys).find(s => s.what === what)!;

describe('SidTracker\'s shortcuts', () => {
  it('press the key that is drawn', () => {
    expect(find('edit', 'undo / redo').caps[0].press).toEqual({ key: 'z', ctrl: true });
    expect(find('edit', 'save as').caps[0].press).toEqual({ key: 'S', ctrl: true, shift: true });
    expect(find('edit', 'play, stop').caps[0].press).toEqual({ key: ' ' });
    expect(find('edit', 'an octave down / up').caps[0].press).toEqual({ key: ',', code: 'Comma' });
    const up = find('edit', 'an octave up / down');
    expect(up.caps[0].press).toEqual({ key: 'ArrowUp', ctrl: true, shift: true });
    expect(comboOf(up, up.caps[0])).toBe('Ctrl+Shift+↑');
    expect(find('edit', 'the pattern a semitone up / down').caps.map(c => c.press!.key)).toEqual(['+', '-']);
  });
  it('have a key for each of the song\'s channels', () => {
    for (const n of [4, 7]) expect(shortcutsOf('live', n).find(g => g.title === 'Channels')!.keys.map(k => k.caps.length)).toEqual([n, n]);
    expect(find('live', 'mute a channel').caps[2].press).toEqual({ key: '3', code: 'Digit3', shift: true });
  });
  it.each([['edit', ['The patterns', 'The scenes']], ['roll', ['The piano roll', 'The patterns', 'The scenes']], ['live', ['The Live view']]] as const)('are in the manual (%s)', (view, titles) => {
    const has = new Set([...keysIn('In all views'), ...titles.flatMap(t => [...keysIn(t)])]);
    const name: Record<string, string> = { PgUp: 'PageUp', PgDn: 'PageDown', 'left of 1': '1', 'Z … M': 'Z', 'Q … P': 'Q' };
    const missing = shortcutsOf(view, 4).flatMap(g => g.keys).flatMap(s => s.caps.flatMap(c => (c.label === '+' ? ['+'] : c.label.split('+')).map(k => name[k] ?? k))).filter(k => !has.has(k) && !/^[23]$/.test(k));
    expect(missing).toEqual([]);
  });
  it('are named once in their group', () => {
    for (const view of ['edit', 'roll', 'live'] as const) for (const g of shortcutsOf(view, 7)) expect(new Set(g.keys.map(k => k.what)).size).toBe(g.keys.length);
  });
});
