/* A cartridge project worked out off the window's thread (spec 10.7, Cartridge; lib/cart-project.ts): what is where, what is
 * wrong with it, and the .crt. It stays: what it has packed once is not packed again. */
import { cartPacker, cartPlan, type CartBytes, type CartPlan, type CartProject } from '@mimir/core';

/** `files`: what each path of the project is read as */
export interface CartAsk { n: number; p: CartProject; files: [string, CartBytes][] }
export type CartTold = { n: number; plan: CartPlan } | { n: number; error: string };

const post = (m: CartTold, move: Transferable[] = []) => (self as unknown as { postMessage(m: unknown, move: Transferable[]): void }).postMessage(m, move);
const pack = cartPacker();

self.onmessage = (e: MessageEvent<CartAsk>) => {
  const d = e.data, files = new Map(d.files);
  try {
    const plan = cartPlan(d.p, path => files.get(path) ?? null, pack);
    post({ n: d.n, plan }, plan.image ? [plan.image.buffer] : []);
  } catch (x) { post({ n: d.n, error: x instanceof Error ? x.message : String(x) }); }
};
