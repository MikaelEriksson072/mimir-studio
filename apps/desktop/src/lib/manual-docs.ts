/* The user manual's files (lib/manual.ts): its parts and its pictures, bundled at build time. Only the manual's tab
 * and its Save as PDF… load this (lazily: the pictures are in it as data: URLs, made by electron.vite.config.ts's
 * ?dataurl, since the PDF's window loads nothing but its page). */
import { imageNames, manualParts, manualPrintPage } from './manual';

const mdFiles = import.meta.glob('../../../../docs/manual/[0-9][0-9]-*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const pngFiles = import.meta.glob('../../../../docs/manual/images/*.png', { query: '?dataurl', import: 'default', eager: true }) as Record<string, string>;

export const MANUAL_PARTS = manualParts(mdFiles);
/** the pictures as data: URLs, by their file's name */
export const MANUAL_IMAGES = imageNames(pngFiles);

export const MANUAL_PDF_NAME = 'Mimir Studio user manual.pdf';

/** the day as the title page says it: 16 December 2026 */
export const manualDate = (when: Date): string => when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** the manual as one page to print, made on `when` */
export const manualPdfPage = (when = new Date()): string => manualPrintPage(MANUAL_PARTS, MANUAL_IMAGES, manualDate(when));
