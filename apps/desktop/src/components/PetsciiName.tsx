/* A C64 file's name drawn as the directory's listing shows it (spec 13.5u), with VICE's character ROM: the rows of a
 * disk with directory art in the file manager. Drawn in the row's own text colour, two pixels to the C64's one. */
import { memo, useEffect, useMemo, useState } from 'react';
import { dirArtNameCodes } from '@mimir/core';
import { charRom } from '../lib/charrom';
import { glyphPath } from '../lib/glyphpath';

/** VICE's character ROM while `on`; null: not asked for, on its way, or not found (Mimir's own letters have no graphics) */
export function useCharRom(on: boolean): Uint8Array | null {
  const [rom, setRom] = useState<Uint8Array | null>(null);
  useEffect(() => {
    if (!on || rom) return;
    let live = true;
    void charRom().then((r) => { if (live && r?.found) setRom(r.bytes); });
    return () => { live = false; };
  }, [on, rom]);
  return on ? rom : null;
}

export const PetsciiName = memo(function PetsciiName({ raw, glyphs }: { raw: Uint8Array; glyphs: Uint8Array }) {
  const d = useMemo(() => glyphPath(dirArtNameCodes(raw), glyphs), [raw, glyphs]);
  return <svg className="fm-petscii" width={256} height={16} viewBox="0 0 128 8" shapeRendering="crispEdges" aria-hidden="true"><path d={d} fill="currentColor" /></svg>;
});
