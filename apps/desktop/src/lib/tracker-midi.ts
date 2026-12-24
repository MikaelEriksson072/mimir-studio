/* A MIDI keyboard played in SidTracker (spec 10.10): its keys are notes as the computer's keys are, its pitch wheel
 * bends the notes it plays, its modulation wheel sweeps the filter and its pedal holds the notes. A pad, a key or a knob
 * that was taught to do something else (lib/tracker-learn.ts) does that alone. A keyboard plugged in while the tracker is
 * open is heard too. */
import { create } from 'zustand';
import { trkChannels } from '@mimir/core';
import { setPref, trk } from '../store/tracker';
import { handOff, handOn, onLetGo } from './tracker-keys';
import { controlOf, isKnob, nextThing, paired, type TrkPair } from './tracker-learn';
import { midiNote } from './tracker-notes';
import { bendTo, holdRows, pressPad, pressScene, recordSet, setStays, stopAll, sweepOff, sweepTo, toggleMute, useLive } from './tracker-perform';

export type MidiState = 'off' | 'asking' | 'none' | 'on' | 'refused';
/** whether MIDI is heard, the keyboards that are there, and when a note last came from one (for its light) */
export const useMidi = create<{ state: MidiState; inputs: string[]; heard: number }>(() => ({ state: 'off', inputs: [], heard: 0 }));
/** The teaching of controls: `open`: its window is there, and controls are heard by it alone; `thing`: what the next one
 *  is to do (null: nothing is picked); `used`: the last control of a pair that was used, for its light; `says`: what was
 *  wrong with the last one. */
export const useLearn = create<{ open: boolean; thing: string | null; used: string; count: number; says: string }>(() => ({ open: false, thing: null, used: '', count: 0, says: '' }));

let access: MIDIAccess | null = null, wanted = false;
/** the notes that are down, those the pedal goes on holding, and the devices' channels with the pedal down */
const held = new Set<string>(), sustained = new Set<string>(), pedals = new Set<string>();
/** a controller's last value, for one that is a button: it is pressed as it comes over the middle */
const values = new Map<string, number>();
/** the hold buttons that are down, the last pressed last */
let holds: { on: string; rows: number }[] = [];
/** the control that was taught last, and has not been let alone since: what it goes on sending teaches nothing more */
let taught = '';

const HALF = 8192, STILL = 96, BEND = 2;
/** the semitones of the pitch wheel, 14 bits: two either way, and none for a wheel that does not rest quite in its middle */
export const bendOf = (v: number): number => { const by = v - HALF; return Math.abs(by) <= STILL ? 0 : BEND * Math.sign(by) * Math.min(1, (Math.abs(by) - STILL) / (HALF - 1 - STILL)); };

/** what a control was taught is done: pressed (`on`), or let go; `value`: how far a knob is turned, 0-1 */
function doThing(does: string, on: boolean, value: number, control: string): void {
  const [what, a, b] = does.split(':'), n = Number(a), { song } = trk();
  if (what === 'cutoff') { setStays(true); sweepTo(value); return; }
  // (with the filter let go it is only set, for when it is taken)
  if (what === 'resonance') { if (useLive.getState().sweeping) sweepTo(useLive.getState().x, value); else useLive.setState({ y: value }); return; }
  if (what === 'hold') { holds = holds.filter(h => h.on !== control); if (on) holds.push({ on: control, rows: n }); holdRows(holds[holds.length - 1]?.rows ?? 0); return; }
  if (!on) return;
  if (what === 'pad') { if (n < trkChannels(song) && Number(b) < song.scenes.length) pressPad(n, Number(b)); }
  else if (what === 'scene') pressScene(n);
  else if (what === 'mute') toggleMute(n);
  else if (what === 'stop') stopAll();
  else if (what === 'record') recordSet();
}
/** a control moved while its window is open: it is taught what is picked, and the next thing is picked */
function teach(control: string, knob: boolean, value: number): void {
  const { thing } = useLearn.getState(), known = trk().pairs.some(p => p.on === control);
  useLearn.setState(s => ({ used: control, count: s.count + 1 }));
  if (!thing || control === taught || (knob && value < 64 && !isKnob(thing))) return;
  if (isKnob(thing) && !knob) { useLearn.setState({ says: 'That was a key: the filter is moved by a knob, a slider or a wheel' }); return; }
  taught = control;
  setPairs(paired(trk().pairs, control, thing));
  const { song } = trk();
  useLearn.setState({ thing: nextThing(thing, trkChannels(song), song.scenes.length), says: known ? 'That control did something else before: now it does this alone' : '' });
}
export const setPairs = (pairs: readonly TrkPair[]): void => setPref('pairs', [...pairs]);
/** the window opened, or closed: nothing is held over from before */
export function learning(open: boolean): void { letAll(); taught = ''; useLearn.setState({ open, thing: null, says: '' }); }
/** the thing that is taught next, picked by hand: any control will do for it, the last one too */
export function learn(thing: string | null): void { taught = ''; useLearn.setState({ thing, says: '' }); }

/** One message of a MIDI keyboard (`from`: which one; `name`: what it is called). */
export function midiMessage(from: string, d: ArrayLike<number>, name = from): void {
  const what = d[0] & 0xf0, ch = d[0] & 15, src = `midi ${from} ${ch} ${d[1]}`, pedal = `${from} ${ch}`;
  const note = what === 0x90 || what === 0x80, down = what === 0x90 && d[2] > 0, control = what === 0xb0 && d[1] < 120;
  if (down) useMidi.setState(s => ({ heard: s.heard + 1 }));
  if (note || control) {
    const id = controlOf(name, note ? 'n' : 'c', ch, d[1]), was = values.get(id) ?? 0, value = note ? (down ? 127 : 0) : d[2];
    values.set(id, value);
    if (useLearn.getState().open) { if (down || control) teach(id, control, value); return; }
    const p = trk().pairs.find(x => x.on === id);
    if (p) {
      const on = value >= 64;
      if (isKnob(p.does)) doThing(p.does, on, value / 127, id);
      else if (note || on !== was >= 64) { doThing(p.does, on, 0, id); if (on) useLearn.setState(s => ({ used: id, count: s.count + 1 })); }
      return;
    }
  }
  if (down) {
    // (the pedal holds it from before: it is struck again)
    if (sustained.delete(src)) handOff(src);
    held.add(src); handOn(src, midiNote(d[1]));
  } else if (note) { held.delete(src); if (pedals.has(pedal)) sustained.add(src); else handOff(src); }
  // (the modulation wheel all the way back lets the filter go)
  else if (what === 0xb0 && d[1] === 1) { if (d[2]) sweepTo(d[2] / 127); else sweepOff(true); }
  else if (what === 0xb0 && d[1] === 64) {
    if (d[2] >= 64) pedals.add(pedal);
    else { pedals.delete(pedal); for (const s of sustained) if (s.startsWith(`midi ${pedal} `)) { sustained.delete(s); handOff(s); } }
  }
  else if (what === 0xb0 && (d[1] === 120 || d[1] === 123)) letAll();
  else if (what === 0xe0) bendTo(bendOf(d[1] | (d[2] << 7)));
}
function letAll(): void {
  for (const s of [...held, ...sustained]) handOff(s);
  held.clear(); sustained.clear(); pedals.clear();
  if (holds.length) { holds = []; holdRows(0); }
  bendTo(0);
}
// (all is let go by hand: the pedal has nothing to let go later)
onLetGo(() => { sustained.clear(); holds = []; });

function listen(): void {
  if (!access) return;
  const inputs = [...access.inputs.values()].filter(i => i.state === 'connected');
  for (const i of access.inputs.values()) i.onmidimessage = wanted ? e => { if (e.data) midiMessage(i.id, e.data, i.name ?? 'MIDI keyboard'); } : null;
  useMidi.setState({ state: !wanted ? 'off' : inputs.length ? 'on' : 'none', inputs: inputs.map(i => i.name ?? 'MIDI keyboard') });
}
/** MIDI heard or not, as the setting has it. */
export async function setMidi(on: boolean): Promise<void> {
  wanted = on;
  if (!on) { letAll(); listen(); useMidi.setState({ state: 'off' }); return; }
  if (access) { listen(); return; }
  if (!navigator.requestMIDIAccess) { useMidi.setState({ state: 'refused' }); return; }
  useMidi.setState({ state: 'asking' });
  try {
    access = await navigator.requestMIDIAccess({ sysex: false });
    // (a keyboard pulled out with keys down is not heard letting them go)
    access.onstatechange = e => { if (e.port?.state === 'disconnected') { letAll(); values.clear(); } listen(); };
    listen();
  } catch { useMidi.setState({ state: 'refused' }); }
}
/** what the state of it means, in words */
export function midiWords(s: { state: MidiState; inputs: string[] }): string {
  switch (s.state) {
    case 'on': return `Playing from ${s.inputs.join(', ')}. The pitch wheel bends the notes, the modulation wheel sweeps the filter, the pedal holds the notes`;
    case 'none': return 'No MIDI keyboard is connected. Plug one in: it is found by itself';
    case 'refused': return 'Windows or Mimir did not let the tracker use MIDI';
    case 'asking': return 'Looking for MIDI keyboards';
    default: return 'Play with a MIDI keyboard';
  }
}
