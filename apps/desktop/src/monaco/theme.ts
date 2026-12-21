/* Monaco theme built from the CSS design tokens, so the editor follows the light/dark switch, and from the code colours
 * of Settings → Code colours (lib/codecolors.ts) when a scheme other than Mimir's is picked. Monaco has one theme for
 * all its editors: the Assembler's, the .asm source's, the drive code's and the scripts' take the same colours. */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { cssVar } from '../lib/util';
import { codeLook, isDarkColor, type CodeColorKey } from '../lib/codecolors';
import { useUi } from '../store/ui';

/** the last editor's Monaco and theme, so a change of the code colours draws them again */
let last: { monaco: typeof Monaco; dark: boolean } | null = null;

export function applyMonacoTheme(monaco: typeof Monaco, dark: boolean): void {
  last = { monaco, dark };
  const look = codeLook(useUi.getState().codeColors);
  const p = look.colors;
  const own = !!p && !look.themeBg;
  const hex6 = (v: string) => v.replace('#', '');
  const c = (n: string, k?: CodeColorKey) => hex6(p && k ? p[k] : cssVar(n));
  const hx = (n: string) => {
    const v = cssVar(n);
    const m = v.match(/rgba?\(([^)]+)\)/);
    if (!m) return v;
    const [r, g, b, a = 1] = m[1].split(',').map(x => parseFloat(x));
    return '#' + [r, g, b, Math.round(a * 255)].map(x => Math.round(x).toString(16).padStart(2, '0')).join('');
  };
  const bg = own ? p.background : hx('--editor');
  const base = own ? (isDarkColor(p.background) ? 'vs-dark' : 'vs') : dark ? 'vs-dark' : 'vs';
  monaco.editor.defineTheme('mimir', {
    base, inherit: true,
    rules: [
      // (a scheme of its own also gives the text with no colour of its own and the scripts' keywords theirs)
      ...(p ? [{ token: '', foreground: hex6(p.text) }, { token: 'keyword', foreground: hex6(p.macro) }, { token: 'delimiter', foreground: hex6(p.text) }, { token: 'type', foreground: hex6(p.hardware) }] : []),
      { token: 'comment', foreground: c('--syn-comment', 'comment'), fontStyle: 'italic' },
      { token: 'keyword.mnemonic', foreground: c('--syn-mn', 'mnemonic') }, { token: 'keyword.illegal', foreground: c('--syn-ill', 'illegal') },
      { token: 'keyword.directive', foreground: c('--syn-dir', 'directive') }, { token: 'keyword.preproc', foreground: c('--syn-dir', 'directive') },
      { token: 'keyword.macro', foreground: c('--syn-kw', 'macro') }, { token: 'variable.member', foreground: c('--syn-kw', 'macro') },
      { token: 'label.def', foreground: c('--syn-label', 'label'), fontStyle: 'bold' }, { token: 'identifier', foreground: c('--syn-label', 'label') },
      { token: 'type.hardware', foreground: c('--syn-hw', 'hardware') }, { token: 'number', foreground: c('--syn-num', 'number') },
      { token: 'number.hex', foreground: c('--syn-num', 'number') }, { token: 'number.binary', foreground: c('--syn-num', 'number') },
      { token: 'string', foreground: c('--syn-str', 'string') }, { token: 'operator', foreground: c('--fg-2', 'text') },
      { token: 'operator.immediate', foreground: c('--syn-num', 'number') },
    ],
    colors: {
      'editor.background': bg, 'editor.foreground': p ? p.text : hx('--fg'), 'editorLineNumber.foreground': p ? p.gutter : hx('--fg-3'),
      'editorLineNumber.activeForeground': p ? p.text : hx('--fg-2'), 'editor.lineHighlightBackground': hx('--row-hover'),
      'editor.selectionBackground': hx('--sel-strong'), 'editorGutter.background': bg,
      'editorWidget.background': hx('--panel'), 'editorHoverWidget.background': hx('--panel'), 'editorHoverWidget.border': hx('--line'),
      'scrollbarSlider.background': hx('--scroll'), 'minimap.background': bg,
      // (what comes next at the caret, asmSuggest: lighter than a comment, which is as slanted, on the selection's tint,
      // so that it is seen and still is not what was typed)
      'editorGhostText.foreground': p ? p.comment : hx('--fg-2'), 'editorGhostText.background': hx('--sel'),
    },
  });
  monaco.editor.setTheme('mimir');
}

// the code colours changed (Settings → Save settings): the editors open take them at once
useUi.subscribe((s, prev) => { if (s.codeColors !== prev.codeColors && last) applyMonacoTheme(last.monaco, last.dark); });
