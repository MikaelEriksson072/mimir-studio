/* A page printed as a PDF: the scripting guide's Save as PDF… (spec 10.3). The renderer makes the HTML (lib/guide.ts
 * guidePrintPage); it is written to a folder of its own in the temp folder and printed by Chromium (printToPDF) in a
 * hidden window that cannot do anything else: sandboxed, no script, no preload, in a session of its own that loads
 * nothing but that one file, with no window it may open or page it may go to. The folder goes when it is done. */
import { app, BrowserWindow, session } from 'electron';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** the session of the printing windows (in memory: no `persist:`), and the files they may load now (a print each) */
const PARTITION = 'mimir-print';
const allowed = new Set<string>();
let ready = false;

function printSession() {
  const ses = session.fromPartition(PARTITION);
  if (!ready) {
    ready = true;
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    ses.webRequest.onBeforeRequest((d, callback) => callback({ cancel: !allowed.has(d.url.split('#')[0]) }));
  }
  return ses;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** How many pages a PDF Chromium made has (its /Type /Page objects). */
export const pdfPages = (pdf: Uint8Array): number => (Buffer.from(pdf).toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;

/**
 * The HTML as a PDF: A4, the page number and `footer` at the foot of each page, the headings as the PDF's outline
 * (its bookmarks) and the links inside it working.
 */
export async function htmlToPdf(html: string, footer: string): Promise<Buffer> {
  const dir = await mkdtemp(join(app.getPath('temp'), 'mimir-print-'));
  const file = join(dir, 'page.html');
  const url = pathToFileURL(file).href;
  let win: BrowserWindow | null = null;
  try {
    await writeFile(file, html, 'utf8');
    allowed.add(url);
    win = new BrowserWindow({
      show: false, width: 900, height: 1200,
      webPreferences: { session: printSession(), javascript: false, contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false },
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', e => e.preventDefault());
    await win.loadURL(url);
    return await win.webContents.printToPDF({
      pageSize: 'A4', printBackground: true,
      // (inches: the foot of the page holds the page number)
      margins: { top: 0.6, bottom: 0.75, left: 0.65, right: 0.65 },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: `<div style="width:100%;padding:0 0.65in;font:7.5px 'Segoe UI',sans-serif;color:#6a7482;display:flex;justify-content:space-between"><span>${esc(footer)}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
      generateTaggedPDF: true, generateDocumentOutline: true,
    });
  } finally {
    allowed.delete(url);
    if (win && !win.isDestroyed()) win.destroy();
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
