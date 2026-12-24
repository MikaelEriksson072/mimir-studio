/* A drawing in a picture of the Assembler's editor (components/AsmPictures.tsx) while its button is held. The lines over
 * the blocks (Copy…, Delete…, a script's Run again: monaco/providers.ts) take a row each and come a moment after a
 * change; one that came during a drag moved the picture down under the pointer, and the rest of the drag missed it. They
 * stay as they are while a drawing is made, and are asked for again when the button is let go. */

let on = false;
const ended = new Set<() => void>();

export const asmDrawing = {
  get on(): boolean { return on; },
  start(): void { on = true; },
  /** the button let go (or the picture gone): nothing when no drawing was made */
  end(): void { if (!on) return; on = false; for (const f of [...ended]) f(); },
  /** `f` is called each time a drawing ends */
  onEnd(f: () => void): () => void { ended.add(f); return () => { ended.delete(f); }; },
};
