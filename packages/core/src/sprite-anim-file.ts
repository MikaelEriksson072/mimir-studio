/* =====================================================================
 * An animation of sprites as a file (.msan, spec 10.12), for a program of one's own: the macro SpriteAnim (the template
 * "Sprite animation macro", asm-templates.ts) reads it when the program is assembled. It has the sprites of a picture of
 * sprites, or of the layers of sprites over a picture, eight at most: their graphics, each once, and for each frame which of
 * them each sprite has, its colour and where it is from the animation's corner; and the clips, the first of which is all the
 * frames. What is drawn in the picture under them is not in it.
 *
 * Everything in it has a fixed place or one that follows from the numbers in its first 32 bytes, as a macro has to find it:
 *
 *   0  "MIMIRSPA", 8 its version (1)
 *   9  the sprites: n            10  the frames: F (a word)     12  the steps: S (a word)
 *   14 the clips: C (a word)     16  the graphics: G (a word)   18  what is not the same in every frame: 1 colours, 2 places,
 *                                                                   4 which of the sprites are on
 *   19 $d025  20 $d026           21  the sprites that are multicolour, 22 twice as wide, 23 twice as high, 24 behind the
 *                                    picture: bit 0 is the first one's
 *   25 the corner's X: 24 is the screen's left edge, and left of 0 it is less than 0 (a word)   27 its Y, 50 is the
 *      screen's first line    28  four bytes that are 0
 *   32 S: each step's frame · S: how long it is shown, in fiftieths of a second (1-250)
 *      C: each clip's first step · C: its last · C: 1 when it is played once
 *      n × F: each sprite's graphics, by number · n × F: its colour
 *      n × 3 × F: its place from the corner: X (the low bytes, the high ones), Y
 *      F: the sprites that are on, a bit each
 *      G × 64: the graphics
 *      C times: the clip's name, its length first (UTF-8)
 * ===================================================================== */
export const SPRITE_ANIM_EXT = 'msan';
/** where its tables begin */
export const SPRITE_ANIM_HEAD = 32;
const MAGIC = 'MIMIRSPA', VERSION = 1;
/** the most steps, frames and graphics: what an index register counts, and a VIC bank has; the most clips */
export const SPRITE_ANIM_MOST = 256, SPRITE_ANIM_CLIPS = 255;
/** the longest a step is shown: a frame that is shown for longer is several */
export const SPRITE_ANIM_STEP = 250;

export interface SpriteAnimClip { name: string; first: number; last: number; once: boolean }
export interface SpriteAnim {
  sprites: number; frames: number;
  steps: readonly { frame: number; ticks: number }[];
  /** the first one is all the frames */
  clips: readonly SpriteAnimClip[];
  mc: readonly [number, number];
  multi: number; wide: number; tall: number; behind: number;
  /** the corner: 24, 50 is the screen's; left of 0 it is less than 0, and not the 503 the VIC has there: the macro adds to it */
  x: number; y: number;
  /** of each sprite, in each frame: its graphics, its colour, its place from the corner */
  shape: readonly Uint8Array[]; colour: readonly Uint8Array[]; dx: readonly Int16Array[]; dy: readonly Int16Array[];
  /** the sprites that are on in each frame, a bit each */
  on: Uint8Array;
  /** 64 bytes each */
  graphics: Uint8Array;
}

const changes = (t: ArrayLike<number>): boolean => { for (let i = 1; i < t.length; i++) if (t[i] !== t[0]) return true; return false; };
export function writeSpriteAnim(a: SpriteAnim): Uint8Array {
  const word = (v: number): number[] => [v & 255, (v >> 8) & 255], names = a.clips.map(c => new TextEncoder().encode(c.name).slice(0, 255));
  const flags = (a.colour.some(changes) ? 1 : 0) | ([...a.dx, ...a.dy].some(t => changes(t)) ? 2 : 0) | (changes(a.on) ? 4 : 0);
  return Uint8Array.from([
    ...[...MAGIC].map(c => c.charCodeAt(0)), VERSION, a.sprites, ...word(a.frames), ...word(a.steps.length), ...word(a.clips.length), ...word(a.graphics.length / 64), flags,
    ...a.mc, a.multi, a.wide, a.tall, a.behind, ...word(a.x), a.y, 0, 0, 0, 0,
    ...a.steps.map(s => s.frame), ...a.steps.map(s => s.ticks), ...a.clips.map(c => c.first), ...a.clips.map(c => c.last), ...a.clips.map(c => (c.once ? 1 : 0)),
    ...a.shape.flatMap(t => [...t]), ...a.colour.flatMap(t => [...t]),
    ...a.dx.flatMap((t, i) => [...[...t].map(v => v & 255), ...[...t].map(v => (v >> 8) & 255), ...[...a.dy[i]].map(v => v & 255)]),
    ...a.on, ...a.graphics, ...names.flatMap(n => [n.length, ...n]),
  ]);
}

/** what such a file says of itself, for the one who picks it: null when it is none, or is not whole */
export interface SpriteAnimInfo { sprites: number; frames: number; graphics: number; clips: SpriteAnimClip[]; /** how long each clip is, in fiftieths of a second */ ticks: number[]; x: number; y: number }
export function readSpriteAnim(b: Uint8Array): SpriteAnimInfo | null {
  if (b.length < SPRITE_ANIM_HEAD || [...MAGIC].some((c, i) => b[i] !== c.charCodeAt(0)) || b[8] !== VERSION) return null;
  const word = (i: number): number => b[i] | (b[i + 1] << 8), n = b[9], F = word(10), S = word(12), C = word(14), G = word(16);
  if (!n || n > 8 || !F || F > SPRITE_ANIM_MOST || !S || S > SPRITE_ANIM_MOST || !C || C > SPRITE_ANIM_CLIPS || !G || G > SPRITE_ANIM_MOST) return null;
  let p = SPRITE_ANIM_HEAD + S * 2 + C * 3 + n * F * 5 + F + G * 64;
  const at = SPRITE_ANIM_HEAD + S * 2, clips: SpriteAnimClip[] = [], ticks: number[] = [];
  for (let c = 0; c < C; c++) {
    if (p >= b.length || p + 1 + b[p] > b.length) return null;
    const first = b[at + c], last = b[at + C + c];
    if (first > last || last >= S) return null;
    clips.push({ name: new TextDecoder().decode(b.subarray(p + 1, p + 1 + b[p])), first, last, once: b[at + 2 * C + c] === 1 });
    ticks.push(b.subarray(SPRITE_ANIM_HEAD + S + first, SPRITE_ANIM_HEAD + S + last + 1).reduce((t, v) => t + v, 0));
    p += 1 + b[p];
  }
  return { sprites: n, frames: F, graphics: G, clips, ticks, x: (word(25) << 16) >> 16, y: b[27] };
}
