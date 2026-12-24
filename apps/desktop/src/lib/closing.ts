/* The window is to close (its X, Alt+F4, File → Exit): the main process asks the page first (electron/main/closing.ts).
 * The workspace saves the project's last change and asks about work in no project; elsewhere (the start screen, the
 * workspace not there yet) the window closes at once. */
const kr = typeof window !== 'undefined' ? window.kr : undefined;

let handler: (() => void) | null = null;

/** `h` runs when the window is to close, in place of closing it, until the function returned is called. It answers
 *  with `holdClose` at once, and with `closeWindow` once the window may close */
export function whenClosing(h: () => void): () => void {
  handler = h;
  return () => { if (handler === h) handler = null; };
}

/** what is still to be kept when the window closes (SidTracker's song, which is kept a moment after each change) */
const last: (() => Promise<unknown>)[] = [];
/** `f` runs before the window closes, whatever closes it; it is waited for, but not long: the main process closes the
 *  window of a page that does not answer (CLOSE_ANSWER_MS) */
export function beforeClosing(f: () => Promise<unknown>): void { last.push(f); }

/** what would be gone when the window closes: its name, why it is not kept, and how it is saved in a file (false: it was not) */
export interface Unkept {
  what: string; why: string; save: () => Promise<boolean>;
  /** it is a set's sound, not a song; and what is done when the user lets it go (then the others are asked about) */
  sound?: boolean; drop?: () => void;
}
const asks: (() => Promise<Unkept | null>)[] = [];
/** `f` says what would be gone, null when nothing would: the workspace asks about it before it closes the window */
export function askClosing(f: () => Promise<Unkept | null>): void { asks.push(f); }
export async function unkeptNow(): Promise<Unkept | null> {
  for (const f of asks) { const u = await f().catch(() => null); if (u) return u; }
  return null;
}

/** the window closes now */
export function closeWindow(): void {
  const answer = () => { void kr?.answerClose({ close: true }).catch(() => null); };
  if (!last.length) { answer(); return; }
  void Promise.race([Promise.all(last.map(f => f().catch(() => null))), new Promise(r => { setTimeout(r, 1500); })]).then(answer);
}

/** the window waits: the page saves, or asks the user, and answers again */
export function holdClose(): void {
  void kr?.answerClose({ close: false }).catch(() => null);
}

kr?.onCloseAsked(() => {
  if (!handler) { closeWindow(); return; }
  try { handler(); } catch { closeWindow(); }
});
