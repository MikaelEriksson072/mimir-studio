/* Paint's worker (spec 10.12): what takes longer than a frame of the screen does, off the UI thread: a picture adjusted or fitted
 * to a layer, the other modes and backgrounds tried, and pictures written for this computer. Each is given all it needs: the
 * document with the frames it is about. */
import * as Comlink from 'comlink';
import { adjusted, backsTried, extTried, liftRest, modesTried, paintGif, paintPng, paintSheet, paintShow, pictureInLayer, pictureInMat, sharedTried, type PaintDoc, type ShowHow } from '@mimir/core';

/** the program that shows some of the frames, or its source (core paint/show.ts) */
function show(d: PaintDoc, o: ShowHow, out: 'prg' | 'kickass' | '64tass'): { bytes: Uint8Array; notes: string[] } | { problem: string } {
  const r = paintShow(d, o);
  return 'problem' in r ? r : { bytes: out === 'prg' ? r.program() : new TextEncoder().encode(r.source(out)), notes: r.notes };
}

const api = { adjusted, backs: backsTried, modes: modesTried, shared: sharedTried, ext: extTried, lift: liftRest, inLayer: pictureInLayer, inMat: pictureInMat, png: paintPng, sheet: paintSheet, gif: paintGif, show };
export type PaintWork = typeof api;
Comlink.expose(api);
