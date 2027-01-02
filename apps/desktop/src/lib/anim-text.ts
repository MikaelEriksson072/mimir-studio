/* An animation of sprites that Paint exports (.msan, spec 10.12), in words: in Export there, and where the Assembler's template takes one. */
import type { SpriteAnimInfo } from '@mimir/core';

/** what an animation has: "4 sprites · 8 frames · 24 pictures, 1536 bytes · clips: 0 all the frames, 1 Walk" */
export const animText = (a: SpriteAnimInfo): string => {
  const n = (k: number, of: string) => `${k} ${of}${k === 1 ? '' : 's'}`;
  return `${n(a.sprites, 'sprite')} · ${n(a.frames, 'frame')} · ${n(a.graphics, 'picture')}, ${a.graphics * 64} bytes${a.clips.length > 1 ? ` · clips: 0 all the frames, ${a.clips.slice(1).map((c, i) => `${i + 1} ${c.name}`).join(', ')}` : ''}`;
};
