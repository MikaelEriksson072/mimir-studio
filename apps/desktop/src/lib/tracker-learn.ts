/* What the pads, keys and knobs of a MIDI device do in SidTracker (spec 10.10), as the user taught it: pairs of a thing
 * that can be done (a pad by its place in the grid, a scene, a mute, the filter) and the control that does it. A control
 * does one thing, and a thing is done by one control. Pure: lib/tracker-midi.ts hears them and does the things. */
import { noteName } from '@mimir/core';
import { trkChannelName } from './tracker-ui';

/** `on`: the control, as controlOf has it; `does`: the thing: pad:<channel>:<scene>, scene:<n>, mute:<channel>,
 *  hold:<rows>, stop, record, cutoff, resonance */
export interface TrkPair { on: string; does: string }
export const HOLDS = [1, 2, 4, 8] as const;
/** what is turned, not pressed */
export const isKnob = (thing: string): boolean => thing === 'cutoff' || thing === 'resonance';
const THING = /^(pad:[0-6]:\d{1,3}|scene:\d{1,3}|mute:[0-6]|hold:[1248]|stop|record|cutoff|resonance)$/, CONTROL = /^[nc]\|\d{1,2}\|\d{1,3}\|/;
const MOST = 300;

/** a control by its device's name (a device has another id each time it is plugged in): a key or a controller of a MIDI channel */
export const controlOf = (device: string, kind: 'n' | 'c', channel: number, number: number): string => `${kind}|${channel}|${number}|${device}`;
export function controlParts(on: string): { kind: 'n' | 'c'; channel: number; number: number; device: string } {
  const [kind, channel, number, ...device] = on.split('|');
  return { kind: kind === 'c' ? 'c' : 'n', channel: Number(channel), number: Number(number), device: device.join('|') };
}
/** what a control is called, short: C-3, or CC 20 */
export const controlName = (on: string): string => { const c = controlParts(on); return c.kind === 'c' ? `CC ${c.number}` : c.number >= 12 && c.number < 108 ? noteName(c.number - 11) : `Note ${c.number}`; };
/** and all of it, for its tooltip */
export const controlWords = (on: string): string => { const c = controlParts(on); return `${c.kind === 'c' ? 'controller' : 'note'} ${c.number}, MIDI channel ${c.channel + 1}, ${c.device}`; };
/** the pairs as they were kept, what is none left out */
export function tidyPairs(v: unknown): TrkPair[] {
  let out: TrkPair[] = [];
  for (const x of (Array.isArray(v) ? v : []) as Partial<TrkPair>[]) if (x && typeof x.on === 'string' && typeof x.does === 'string' && x.on.length < 300 && CONTROL.test(x.on) && THING.test(x.does)) out = paired(out, x.on, x.does);
  return out.slice(0, MOST);
}
/** a pair made: the control does nothing else any more, and nothing else does the thing */
export const paired = (all: readonly TrkPair[], on: string, does: string): TrkPair[] => [...all.filter(p => p.on !== on && p.does !== does), { on, does }];
export const doneBy = (all: readonly TrkPair[], does: string): string | null => all.find(p => p.does === does)?.on ?? null;

/** the thing in words (`channels`: how many the song has) */
export function thingName(does: string, channels: number): string {
  const [what, a, b] = does.split(':'), n = Number(a), ch = () => (n < channels ? trkChannelName(n, channels) : `Channel ${n + 1}`);
  switch (what) {
    case 'pad': return `${ch()}, scene ${Number(b) + 1}`;
    case 'scene': return `Scene ${n + 1}`;
    case 'mute': return `Mute ${ch().toLowerCase()}`;
    case 'hold': return `Hold ${n} ${n === 1 ? 'row' : 'rows'}`;
    case 'stop': return 'Stop all';
    case 'record': return 'Record the set';
    case 'cutoff': return 'Filter cutoff';
    default: return 'Filter resonance';
  }
}
/** the order they are listed in */
const ORDER = ['pad', 'scene', 'mute', 'stop', 'record', 'hold', 'cutoff', 'resonance'];
export const listedPairs = (all: readonly TrkPair[]): TrkPair[] => {
  const key = (p: TrkPair) => { const [what, a = 0, b = 0] = p.does.split(':'); return ORDER.indexOf(what) * 1e6 + (what === 'pad' ? Number(b) * 10 + Number(a) : Number(a)); };
  return [...all].sort((x, y) => key(x) - key(y));
};
/** The thing that is taught after this one, so that a row of pads is taught by pressing them in turn: the next pad (after
 *  the last of a scene the first of the next scene), scene, mute or hold; null: there is none. */
export function nextThing(does: string, channels: number, scenes: number): string | null {
  const [what, a, b] = does.split(':'), n = Number(a), s = Number(b);
  if (what === 'pad') return n + 1 < channels ? `pad:${n + 1}:${s}` : s + 1 < scenes ? `pad:0:${s + 1}` : null;
  if (what === 'scene') return n + 1 < scenes ? `scene:${n + 1}` : null;
  if (what === 'mute') return n + 1 < channels ? `mute:${n + 1}` : null;
  if (what === 'hold') return n < 8 ? `hold:${n * 2}` : null;
  return null;
}
