/* A MIDI keyboard played in SidTracker (spec 10.10): its keys are notes as the computer's keys are, its pedal holds them,
 * and its wheels and knobs turn what the user has set them to (lib/tracker-turns.ts): as Mimir comes the pitch wheel
 * bends the notes and the modulation wheel sweeps the filter. A pad or a key that was taught to do something else
 * (lib/tracker-learn.ts) does that alone. A keyboard plugged in while the tracker is open is heard too. */
import { create } from 'zustand';
import { trkChannels } from '@mimir/core';
import { trk } from '../store/tracker';
import { handOff, handOn, onlyHeard, onLetGo, playKey, trackerIsSeen } from './tracker-keys';
import { controlName, controlOf, isTurned, knobAt, nextThing, paired, thingName, turnPairs, WHEELS } from './tracker-learn';
import { midiNote } from './tracker-notes';
import { holdRows, pressPad, pressScene, recordSet, stopAll, tap, toggleMute } from './tracker-perform';
import { setPairs, springBack, turnControl } from './tracker-turns';

export type MidiState = 'off' | 'asking' | 'none' | 'on' | 'refused';
/** whether MIDI is heard, the keyboards that are there, and when a note last came from one (for its light) */
export const useMidi = create<{ state: MidiState; inputs: string[]; heard: number }>(() => ({ state: 'off', inputs: [], heard: 0 }));
export type LearnPart = 'turn' | 'press';
/** The window where the controls are set: `open`: it is there; `part`: what it shows. The wheels and knobs do in it what they
 *  are set to: `knobs`: those that are listed, the ones that were set as it was opened and all that have been moved since.
 *  The pads and keys are taught in it, and are heard by it alone: `thing`: what the next one is to do (null: nothing is
 *  picked). `used`: the last control that was used, for its light; `says`: what was wrong with the last one. */
export const useLearn = create<{ open: boolean; part: LearnPart; knobs: readonly string[]; thing: string | null; used: string; count: number; says: string }>(() => ({ open: false, part: 'turn', knobs: [], thing: null, used: '', count: 0, says: '' }));

let access: MIDIAccess | null = null, wanted = false;
/** the notes that are down, those the pedal goes on holding, and the devices' channels with the pedal down */
const held = new Set<string>(), sustained = new Set<string>(), pedals = new Set<string>();
/** how hard each key is held, on a keyboard that says so of each */
const pressed = new Map<string, number>();
/** a controller's last value, for one that is a button: it is pressed as it comes over the middle */
const values = new Map<string, number>();
/** the hold buttons that are down, the last pressed last */
let holds: { on: string; rows: number }[] = [];
/** the control that was taught last, and has not been let alone since: what it goes on sending teaches nothing more */
let taught = '';

const HALF = 8192, STILL = 96;
/** where the pitch wheel is, -1 to 1, by its 14 bits: 0 for one that does not rest quite in its middle */
export const wheelAt = (v: number): number => { const by = v - HALF; return Math.abs(by) <= STILL ? 0 : Math.sign(by) * Math.min(1, (Math.abs(by) - STILL) / (HALF - 1 - STILL)); };

/** what a control was taught is done: pressed (`on`), or let go */
function doThing(does: string, on: boolean, control: string): void {
  const [what, a, b] = does.split(':'), n = Number(a), { song } = trk();
  if (what === 'hold') { holds = holds.filter(h => h.on !== control); if (on) holds.push({ on: control, rows: n }); holdRows(holds[holds.length - 1]?.rows ?? 0); return; }
  if (!on) return;
  if (what === 'pad') { if (n < trkChannels(song) && Number(b) < song.scenes.length) pressPad(n, Number(b)); }
  else if (what === 'scene') pressScene(n);
  else if (what === 'mute') toggleMute(n);
  else if (what === 'play') playKey();
  else if (what === 'stop') stopAll();
  // (the tempo is the song's, and one that is not seen is not changed)
  else if (what === 'tap') { if (trackerIsSeen()) tap(); }
  else if (what === 'record') recordSet();
}
/** a pad, a key or a button pressed while the window is open: it is taught what is picked, and the next thing is picked */
function teach(control: string, value: number): void {
  const { thing } = useLearn.getState(), known = trk().pairs.some(p => p.on === control);
  useLearn.setState(s => ({ used: control, count: s.count + 1 }));
  if (!thing || control === taught || value < 1 || (control[0] === 'c' && value < 64)) return;
  taught = control;
  setPairs(paired(trk().pairs, control, thing));
  const { song } = trk();
  useLearn.setState({ thing: nextThing(thing, trkChannels(song), song.scenes.length), says: known ? 'That control did something else before: now it does this alone' : '' });
}
/** a control that turns something, moved where a press is taught: that is why it is not */
function isKnob(control: string, does: string): void {
  const says = `${controlName(control)} is set to ${thingName(does, 0)}: take it away under Wheels and knobs first`;
  if (useLearn.getState().thing && useLearn.getState().says !== says) useLearn.setState({ says });
}
/** a knob moved while the window is open comes in its list */
function listed(control: string): void {
  const { knobs, count } = useLearn.getState();
  useLearn.setState({ used: control, count: count + 1, ...(knobs.includes(control) ? {} : { knobs: [...knobs, control] }) });
}
/** a knob gone from the list: it does nothing any more, and comes again as it is moved */
export const unlist = (control: string): void => useLearn.setState(s => ({ knobs: s.knobs.filter(k => k !== control) }));
/** the window opened, or closed: nothing is held over from before, and what is played on the device meanwhile is only heard */
export function learning(open: boolean, part = useLearn.getState().part): void {
  letAll(); onlyHeard(open); taught = '';
  useLearn.setState({ open, part, thing: null, says: '', knobs: open ? turnPairs(trk().pairs).slice(WHEELS.length).map(p => p.on) : [] });
}
/** the thing that is taught next, picked by hand: any control will do for it, the last one too */
export function learn(thing: string | null): void { taught = ''; useLearn.setState({ thing, says: '' }); }

/** One message of a MIDI keyboard (`from`: which one; `name`: what it is called). */
export function midiMessage(from: string, d: ArrayLike<number>, name = from): void {
  const what = d[0] & 0xf0, ch = d[0] & 15, src = `midi ${from} ${ch} ${d[1]}`, pedal = `${from} ${ch}`, { open, part } = useLearn.getState();
  const note = what === 0x90 || what === 0x80, down = what === 0x90 && d[2] > 0, control = what === 0xb0 && d[1] < 120;
  if (down) useMidi.setState(s => ({ heard: s.heard + 1 }));
  if (note || control) {
    const id = controlOf(name, note ? 'n' : 'c', ch, d[1]), was = values.get(id) ?? 0, value = note ? (down ? 127 : 0) : d[2];
    values.set(id, value);
    const p = trk().pairs.find(x => x.on === id), turns = !!p && isTurned(p.does), wheel = control && d[1] === 1 && !p;
    if (open && part === 'press' && !turns && !wheel) { teach(id, value); return; }
    if (open && part === 'press' && turns) isKnob(id, p.does);
    // (the pedal is no knob, and the modulation wheel is listed already)
    if (open && part === 'turn' && control && d[1] !== 64 && !wheel) listed(id);
    if (turns) { turnControl(id, knobAt(value)); return; }
    if (p) {
      const on = value >= 64;
      if (note || on !== was >= 64) { doThing(p.does, on, id); if (on) useLearn.setState(s => ({ used: id, count: s.count + 1 })); }
      return;
    }
  }
  if (down) {
    // (the pedal holds it from before: it is struck again)
    if (sustained.delete(src)) handOff(src);
    held.add(src); handOn(src, midiNote(d[1]));
  } else if (note) {
    held.delete(src);
    if (pressed.delete(src)) touched();
    if (pedals.has(pedal)) sustained.add(src); else handOff(src);
  }
  else if (what === 0xb0 && d[1] === 1) turnControl('w|mod', d[2] / 127);
  else if (what === 0xb0 && d[1] === 64) {
    if (d[2] >= 64) pedals.add(pedal);
    else { pedals.delete(pedal); for (const s of sustained) if (s.startsWith(`midi ${pedal} `)) { sustained.delete(s); handOff(s); } }
  }
  else if (what === 0xb0 && (d[1] === 120 || d[1] === 123)) letAll();
  else if (what === 0xe0) turnControl('w|pitch', wheelAt(d[1] | (d[2] << 7)));
  else if (what === 0xd0) turnControl('w|touch', d[1] / 127);
  else if (what === 0xa0) { pressed.set(src, d[2]); touched(); }
}
/** (of several keys the one held the hardest has it) */
const touched = (): void => turnControl('w|touch', Math.max(0, ...pressed.values()) / 127);
function letAll(): void {
  for (const s of [...held, ...sustained]) handOff(s);
  held.clear(); sustained.clear(); pedals.clear(); pressed.clear();
  if (holds.length) { holds = []; holdRows(0); }
  springBack();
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
    case 'on': return `Playing from ${s.inputs.join(', ')}. The pedal holds the notes; the button beside this one says what the wheels, knobs and pads do`;
    case 'none': return 'No MIDI keyboard is connected. Plug one in: it is found by itself';
    case 'refused': return 'Windows or Mimir did not let the tracker use MIDI';
    case 'asking': return 'Looking for MIDI keyboards';
    default: return 'Play with a MIDI keyboard';
  }
}
