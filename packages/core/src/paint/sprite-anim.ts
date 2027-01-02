/* The animation of a picture's sprites (spec 10.12), worked out from its frames for the file the macro SpriteAnim plays
 * (sprite-anim-file.ts says what is in it). */
import { spriteY, type PaintDoc, type PaintLayer } from './doc';
import { playOrder } from './anim';
import { compile, pairOf } from './compile';
import { SPRITE_ANIM_CLIPS, SPRITE_ANIM_MOST, SPRITE_ANIM_STEP, type SpriteAnim, type SpriteAnimClip } from '../sprite-anim-file';

/** the layers of sprites an animation can be of, from the front */
export const animLayers = (d: PaintDoc): PaintLayer[] => d.layers.filter(l => l.sprites && l.visible).reverse();

/** The animation of a picture's sprites, or why there is none. `layer`: of this layer of sprites over the picture alone. */
export function spriteAnimOf(d: PaintDoc, layer?: string | null): SpriteAnim | { problem: string } {
  const layers = animLayers(d).filter(l => layer == null || l.id === layer), F = d.frames.length;
  if (!layers.length) return { problem: 'it has no sprites that are seen' };
  if (F > SPRITE_ANIM_MOST) return { problem: `it has ${F} frames: a sprite animation has ${SPRITE_ANIM_MOST} at most` };
  const made = d.frames.map((_, f) => { const c = compile(d, f); return layers.map(l => c.sprites.find(s => s.layer.id === l.id)!); });
  const some = (b: Uint8Array, k: number): boolean => { for (let i = k * 64; i < k * 64 + 63; i++) if (b[i]) return true; return false; };
  // --- the sprites that have something in one of the frames, from the front: the first ones are in front on a C64 too
  const used = layers.flatMap((l, i) => Array.from({ length: l.sprites!.cols * l.sprites!.rows }, (_, k) => ({ i, k, s: l.sprites!, row: Math.floor(k / l.sprites!.cols), col: k % l.sprites!.cols }))).filter(({ i, k }) => made.some(m => some(m[i].sprites, k)));
  if (!used.length) return { problem: 'there is nothing drawn in its sprites' };
  if (used.length > 8) return { problem: `it has ${used.length} sprites, and a C64 has eight: an animation for your own code cannot use one of them twice, as Program does` };
  const pairs = used.filter(u => u.s.mc).map(u => pairOf(d, layers[u.i], u.row)), mc = pairs[0] ?? [0, 0];
  if (pairs.some(p => p[0] !== mc[0] || p[1] !== mc[1])) return { problem: 'its multicolour sprites do not all share the same two colours, and $d025 and $d026 are the same for all of them' };
  // --- the corner: the first frame's, of all the layers
  const x0 = Math.min(...made[0].map(m => m.grid.x)), y0 = Math.min(...made[0].map(m => m.grid.y));
  // --- the frames
  const list: Uint8Array[] = [], at = new Map<string, number>(), table = (): Uint8Array[] => used.map(() => new Uint8Array(F)), places = (): Int16Array[] => used.map(() => new Int16Array(F)), shape = table(), colour = table(), dx = places(), dy = places(), on = new Uint8Array(F);
  for (let f = 0; f < F; f++) used.forEach(({ i, k, s, row, col }, n) => {
    const { sprites, grid } = made[f][i], bits = sprites.slice(k * 64, k * 64 + 64), own = bits[63] & 15;
    bits[63] = 0;
    dx[n][f] = grid.x + col * 24 * (s.wide ? 2 : 1) - x0; dy[n][f] = grid.y + row * 21 * (s.tall ? 2 : 1) - y0;
    if (!some(bits, 0)) {
      // (off in this frame: it keeps what it had, so that its tables have nothing new in them)
      shape[n][f] = f ? shape[n][f - 1] : 0; colour[n][f] = f ? colour[n][f - 1] : own;
      return;
    }
    const key = String.fromCharCode(...bits);
    let g = at.get(key);
    if (g == null) { g = list.length; list.push(bits); at.set(key, g); }
    shape[n][f] = g & 255; colour[n][f] = own; on[f] |= 1 << n;
  });
  // (one that is off in the first frames has the colour it gets when it comes)
  used.forEach((_, n) => { const first = on.findIndex(b => ((b >> n) & 1) === 1); for (let f = 0; f < first; f++) { shape[n][f] = shape[n][first]; colour[n][f] = colour[n][first]; } });
  if (list.length > SPRITE_ANIM_MOST) return { problem: `its sprites have ${list.length} different pictures, and the VIC sees ${SPRITE_ANIM_MOST} at most` };
  // --- the steps: a clip whose frames come so in those there are already has them there
  const steps: { frame: number; ticks: number }[] = [], clips: SpriteAnimClip[] = [];
  for (const c of [null, ...d.clips]) {
    const { frames, loop } = playOrder(d, c), mine = frames.flatMap(frame => { const t = Math.max(1, d.frames[frame].ticks), n = Math.ceil(t / SPRITE_ANIM_STEP); return Array.from({ length: n }, (_, i) => ({ frame, ticks: i < n - 1 ? SPRITE_ANIM_STEP : t - (n - 1) * SPRITE_ANIM_STEP })); });
    let first = steps.findIndex((_, i) => mine.every((m, k) => steps[i + k]?.frame === m.frame && steps[i + k].ticks === m.ticks));
    if (first < 0) { first = steps.length; steps.push(...mine); }
    clips.push({ name: c ? c.name : 'All the frames', first, last: first + mine.length - 1, once: !loop });
  }
  if (steps.length > SPRITE_ANIM_MOST) return { problem: `its frames and clips are ${steps.length} steps, and there is room for ${SPRITE_ANIM_MOST}: fewer clips that go backwards or there and back, or fewer frames` };
  if (clips.length > SPRITE_ANIM_CLIPS) return { problem: `it has ${d.clips.length} clips, and there is room for ${SPRITE_ANIM_CLIPS - 1}` };
  const bits = (is: (u: typeof used[number]) => boolean): number => used.reduce((n, u, i) => (is(u) ? n | 1 << i : n), 0), graphics = new Uint8Array(list.length * 64);
  list.forEach((b, i) => graphics.set(b, i * 64));
  return {
    sprites: used.length, frames: F, steps, clips, mc: [mc[0] & 15, mc[1] & 15], multi: bits(u => u.s.mc), wide: bits(u => u.s.wide), tall: bits(u => u.s.tall), behind: bits(u => u.s.behind),
    x: x0 + 24, y: spriteY(y0) & 255, shape, colour, dx, dy, on, graphics,
  };
}
