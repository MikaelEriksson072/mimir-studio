/* Paint (spec 10.12): the documents it draws, and all that is done with them. */
export * from './doc';
export { compile, flatten, matCels, obey, PAINT_RULES, paintChars, paintMatOf, paintPicture, pairOf, type Box, type Compiled, type LayerFit, type OverCel, type PaintRule } from './compile';
export { bitsOf, colourDistances, NO_CHAR, pictureCel, POP, UNSEEN } from './cells';
export { mixed, mixTable, paintView, viewRgba, type PaintView, type ViewHow } from './view';
export * from './draw';
export * from './select';
export * from './brush';
export * from './palette';
export * from './anim';
export * from './tools';
export * from './aids';
export * from './adjust';
export * from './from';
export * from './file';
export * from './gif';
export { layerMats, paintBytes, paintFileName, paintGif, paintPng, paintSaves, paintSheet, sharedCharset, type PaintSave, type PictureHow } from './export';
export { paintShow, type PaintShow, type ShowHow } from './show';
