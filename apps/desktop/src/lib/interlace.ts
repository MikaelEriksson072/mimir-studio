/* The two frames of an interlaced C64 picture in turn (spec 10.6, Verklig storlek): how long each is held on a display
 * that is not a C64's. A PAL C64 shows 50 frames a second and a display here 60, 120 or 144: a frame changed when 20 ms
 * have gone would be held for two of its refreshes now and one then, and the picture would pulse a few times a second,
 * which it does not on a C64. So each frame is held for the same whole number of refreshes, the one that comes nearest
 * the C64's rate. Pure: the view gives it the time of each refresh. */

/** a PAL C64's frames a second: its clock by the cycles of a frame */
export const PAL_FRAMES = 985248 / (63 * 312);

/** how many refreshes of a display with `hz` a second each frame is held for: as near a C64's rate as whole ones come */
export function refreshesPerFrame(hz: number): number {
  if (!(hz > PAL_FRAMES)) return 1;
  const n = Math.floor(hz / PAL_FRAMES), off = (k: number) => Math.abs(Math.log(hz / k / PAL_FRAMES));
  return off(n) <= off(n + 1) ? n : n + 1;
}

/** the refreshes the display's rate is measured over, and the longest time between two that is one of them (longer: the
 *  window was hidden, or busy) */
const MEASURED = 31, GAP_MS = 100;

/** Which of the two frames is shown, asked once a refresh with its time (requestAnimationFrame's), and how many frames
 *  a second that makes (0: not measured yet). A refresh that was missed holds a frame longer, and the turns go on. */
export function interlaceClock(): (t: number) => { frame: 0 | 1; rate: number } {
  const gaps: number[] = [];
  let last: number | null = null, held = 0, each = 1, rate = 0, frame: 0 | 1 = 0;
  return (t) => {
    const gap = last == null ? 0 : t - last;
    last = t;
    if (gap > 0 && gap < GAP_MS) {
      gaps.push(gap);
      if (gaps.length > MEASURED) gaps.shift();
      const hz = 1000 / [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
      each = refreshesPerFrame(hz);
      rate = hz / each;
    }
    if (held >= each) { frame = frame ? 0 : 1; held = 0; }
    held++;
    return { frame, rate };
  };
}
