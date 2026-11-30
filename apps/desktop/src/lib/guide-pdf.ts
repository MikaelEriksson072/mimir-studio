/* Save as PDF… of the scripting guide (spec 10.3): its two files as one page to print (lib/guide.ts guidePrintPage),
 * and the name the save dialog suggests. The main process prints it (electron/main/print-pdf.ts). */
import guideMd from '../../../../docs/scripting.md?raw';
import apiMd from '../../../../docs/scripting-api.md?raw';
import { guidePrintPage } from './guide';

export const GUIDE_PDF_NAME = 'Mimir Studio scripting guide.pdf';

/** the day as the title page says it: 30 November 2026 */
export const guideDate = (when: Date): string => when.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** the guide and the API reference as one page to print, made on `when` */
export const guidePdfPage = (when = new Date()): string => guidePrintPage(guideMd, apiMd, guideDate(when));
