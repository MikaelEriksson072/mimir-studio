/* Which of Paint's tools has the pointer (spec 10.12), and what it does with it. */
import { paint, settleFloat, usePaint, type PaintTool } from '../store/paint';
import { drawHands, type PaintHand } from './paint-draw';
import { isFloating } from './paint-float';
import { selectHands, textHand, useText } from './paint-select';

const hands: Partial<Record<PaintTool, PaintHand>> = { ...drawHands, ...selectHands, text: textHand };
export const handOf = (t: PaintTool): PaintHand | undefined => hands[t];
export const handNow = (): PaintHand | undefined => hands[paint().tool];
/* Another tool is taken, in whatever way: a curve that is being bent, the corners of a shape and a text are done as they are then.
 * What was taken out of the layer or pasted stays over it only for the tools that hold it, and for those that only look. */
const HOLDS: readonly PaintTool[] = ['select', 'lasso', 'wand', 'move', 'pick', 'hand', 'zoom'];
usePaint.subscribe((s, was) => { if (s.tool !== was.tool && !(HOLDS.includes(s.tool) && isFloating() && !useText.getState().at)) settleFloat(); });
