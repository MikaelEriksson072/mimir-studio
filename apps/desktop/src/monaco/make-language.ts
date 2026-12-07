/* Monarch definition for makefiles (spec 10.7: the Assembler's Makefile, *.make, *.mk): `#` comments, make's directives
 * (ifeq … endif, include, define … endef, export, .PHONY), a rule's targets, a variable's name where it is set (=, :=,
 * ::=, ?=, +=, !=), variables and automatic variables where they are used ($(OUT), ${MAIN}, $@, $<), make's functions
 * ($(subst …), $(wildcard …)), the @ - + before a command, strings. A rule's commands start with a tab: the editor
 * puts a tab there (the model's insertSpaces is off for a makefile). */
import type * as Monaco from 'monaco-editor/esm/vs/editor/editor.api';
import { MAKE_SOURCE } from '../lib/assembler';

export const MAKEFILE = 'makefile';

const FUNCTIONS = ['subst', 'patsubst', 'strip', 'findstring', 'filter', 'filter-out', 'sort', 'word', 'wordlist', 'words', 'firstword', 'lastword', 'dir', 'notdir',
  'suffix', 'basename', 'addsuffix', 'addprefix', 'join', 'wildcard', 'realpath', 'abspath', 'error', 'warning', 'info', 'shell', 'origin', 'flavor', 'foreach', 'if', 'or',
  'and', 'call', 'eval', 'file', 'value', 'let', 'intcmp'];

export function registerMakefile(monaco: typeof Monaco): void {
  monaco.languages.register({ id: MAKEFILE, aliases: ['Makefile', 'make'], filenames: ['Makefile', 'makefile', 'GNUmakefile'], extensions: ['.make', '.mk', '.mak'] });
  monaco.languages.setLanguageConfiguration(MAKEFILE, {
    comments: { lineComment: '#' }, brackets: [['(', ')'], ['{', '}']],
    autoClosingPairs: [{ open: '(', close: ')' }, { open: '{', close: '}' }, { open: '"', close: '"', notIn: ['string', 'comment'] }],
  });
  monaco.languages.setMonarchTokensProvider(MAKEFILE, {
    functions: FUNCTIONS,
    tokenizer: {
      root: [
        // a rule's command: the @ (quiet), - (errors go on) and + before it
        [/^(\t+)([@+-]+)/, ['', 'operator']],
        [/^\t/, ''],
        [/#.*$/, 'comment'],
        [/^ *-?(ifn?eq|ifn?def|else|endif|s?include|define|endef|export|unexport|override|private|vpath|undefine)\b/, 'keyword.directive'],
        // a variable set: its name and how (=, :=, ::=, ?=, +=, !=)
        [/^( *)([^\s:#=$()]+)( *)(::?=|\?=|\+=|!=|=)/, ['', 'identifier', '', 'operator']],
        // make's own targets (.PHONY, .SUFFIXES …) and a rule's targets
        [/^(\.[A-Z_]+)( *)(::?)(?!=)/, ['keyword.directive', '', 'operator']],
        [/^([^\s:#=][^:#=]*?)( *)(::?)(?!=)/, ['label.def', '', 'operator']],
        { include: '@vars' },
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'[^']*'/, 'string'],
        [/[|;]/, 'operator'],
        [/\\$/, 'operator'],
      ],
      vars: [
        [/\$\$/, 'operator'],
        [/\$[@<^?*+|%]/, 'variable.member'],
        // a function: its name
        [/(\$[({])([a-z-]+)(?=\s)/, ['variable.member', { cases: { '@functions': 'keyword.macro', '@default': 'variable.member' } }]],
        // a variable (and a substitution in it: $(SRC:.asm=.prg))
        [/\$[({][\w.@<^?*%+-]+(:[^)}]*)?[)}]/, 'variable.member'],
        [/\$\w/, 'variable.member'],
      ],
    },
  });
  // a command after spaces (make stops there: "missing separator"): a tab in place of the spaces, on that line or on
  // every such line of the file
  monaco.languages.registerCodeActionProvider(MAKEFILE, {
    provideCodeActions(model, _range, ctx) {
      const tab = (line: number): Monaco.languages.IWorkspaceTextEdit => ({
        resource: model.uri, versionId: model.getVersionId(),
        textEdit: { range: new monaco.Range(line, 1, line, (model.getLineContent(line).match(/^ +/)?.[0].length ?? 0) + 1), text: '\t' },
      });
      const all = monaco.editor.getModelMarkers({ resource: model.uri }).filter(m => m.source === MAKE_SOURCE);
      const actions: Monaco.languages.CodeAction[] = ctx.markers.filter(m => m.source === MAKE_SOURCE).map(m => ({
        title: 'Put a tab in place of the spaces', kind: 'quickfix', diagnostics: [m], isPreferred: true, edit: { edits: [tab(m.startLineNumber)] },
      }));
      if (actions.length && all.length > 1) actions.push({ title: `Put a tab in place of the spaces on all ${all.length} lines`, kind: 'quickfix', diagnostics: all, edit: { edits: all.map(m => tab(m.startLineNumber)) } });
      return { actions, dispose() { } };
    },
  }, { providedCodeActionKinds: ['quickfix'] });
}
