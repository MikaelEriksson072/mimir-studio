import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the line the run stands at is lit after a Pause (spec 10.7, Pausen visar raden): the CSS animations
 *  `pc-flash` (a row of the listing or the live code) and `pc-flash-band` (a line in the code's editor) take
 *  PC_FLASH_MS, and the light is let go a little after them. */
export const PC_FLASH_MS = 1600;

/**
 * A Pause lights the line the run stands at for a moment, so the eye finds it (spec 10.7, Pausen visar raden). The
 * debugger calls `flash(pc)` after its Pause has stopped the run there, and `clear()` as the run stops in any other
 * way (a step, a breakpoint, a run back that ends); `lit(pc)` holds while the light lasts and the run still stands at
 * `pc` (the PC set by hand elsewhere: not lit). The line has the class `pc-flash` while it is lit; a run going on in
 * between takes it away (the views mark no line while it runs), so the next Pause lights it anew.
 */
export function usePcFlash(): { flash: (pc: number) => void; clear: () => void; lit: (pc: number | null | undefined) => boolean } {
  const [at, setAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimer = () => { if (timer.current != null) { clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => stopTimer, []);
  const flash = useCallback((pc: number) => {
    stopTimer();
    setAt(pc);
    timer.current = setTimeout(() => { timer.current = null; setAt(null); }, PC_FLASH_MS + 150);
  }, []);
  const clear = useCallback(() => { stopTimer(); setAt(null); }, []);
  const lit = (pc: number | null | undefined) => at != null && pc === at;
  return { flash, clear, lit };
}
