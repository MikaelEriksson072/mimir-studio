// The types of c64-out.worklet.js, which the sound output loads as it is (plain JavaScript): for the unit tests.
export const LEAD: number;
export const AHEAD: number;
export const BEND: number;
export class C64Stream {
  constructor(rate: number);
  readonly rate: number;
  dry: number;
  over: number;
  readonly waiting: number;
  push(s: Float32Array, right?: Float32Array): void;
  rest(): void;
  fill(out: Float32Array, right?: Float32Array | null): boolean;
}
