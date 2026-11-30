/* The scripting guide beside a script's code (spec 10.3): docs/scripting.md and the API reference docs/scripting-api.md
 * (made from what the editor suggests, lib/guide.ts), rendered locally with marked. A search through both, the
 * contents, Back, and the examples with Copy and New script. Where it goes is asked through the scripts store
 * (`openGuide`, `guideTo`, `guideGo`): Shift+F1 on a word of the code, the palette, a link of the page. It is beside
 * the code in the Scripts tab, or `wide` in a tab of its own in the editor (the contents always at its left, a wider
 * page); each opens the other at the place it is at. */
import { useEffect, useMemo, useRef, useState } from 'react';
import guideMd from '../../../../docs/scripting.md?raw';
import apiMd from '../../../../docs/scripting-api.md?raw';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { guideSections, renderGuide, searchGuide, searchSnippet, type GuideExample, type GuideSection } from '../lib/guide';
import { useScripts } from '../store/scripts';

type Doc = 'guide' | 'api';
const DOCS: Record<Doc, { md: string; title: string }> = { guide: { md: guideMd, title: 'Guide' }, api: { md: apiMd, title: 'API reference' } };
/** a place of the page: the document it is in and its id there */
interface Found extends GuideSection { doc: Doc }
/** where the guide is: the heading at the top of its page (or the last one above it) */
export type GuidePlace = { anchor: string; doc: Doc };
/** the last ask from outside that a guide went to: one shown again later (the tab, the panel) does not go there again */
let lastAsk = 0;

export function ScriptGuide({ onClose, onCopy, onExample, onSavePdf = null, wide = false, onSwitch = null }: {
  onClose: () => void;
  /** in a tab of its own in the editor: the contents always at the left, a wider page */
  wide?: boolean;
  /** the guide shown the other way (in its tab, or beside the code) at the place it is at (null: not here) */
  onSwitch?: ((at: GuidePlace | null) => void) | null;
  /** the guide and the reference saved as a PDF (null: they cannot be here) */
  onSavePdf?: (() => Promise<void>) | null;
  onCopy: (text: string, what?: string) => void;
  /** an example added to the project as a new script (null: none can be added here) */
  onExample: ((x: GuideExample) => void) | null;
}) {
  // the pages, rendered once (they are files of this repository, bundled at build time)
  const pages = useMemo(() => ({ guide: renderGuide(DOCS.guide.md), api: renderGuide(DOCS.api.md) }), []);
  const sections = useMemo<Found[]>(() => [
    ...guideSections(DOCS.guide.md).map(s => ({ ...s, doc: 'guide' as const })),
    ...guideSections(DOCS.api.md).map(s => ({ ...s, doc: 'api' as const })),
  ], []);
  const contents = useMemo(() => sections.filter(s => s.level === 2 || s.level === 3), [sections]);
  const body = useRef<HTMLDivElement>(null);
  const docEl = useRef<Record<Doc, HTMLElement | null>>({ guide: null, api: null });
  const searchBox = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [showFound, setShowFound] = useState(false);
  const [toc, setToc] = useState(wide);
  const [open, setOpen] = useState<string | null>(null);
  const back = useRef<number[]>([]);
  const [canBack, setCanBack] = useState(false);
  const [saving, setSaving] = useState(false);
  const savePdf = () => {
    if (!onSavePdf || saving) return;
    setSaving(true);
    void onSavePdf().finally(() => setSaving(false));
  };
  const found = useMemo(() => (query.trim() ? searchGuide(sections, query) as Found[] : []), [sections, query]);

  /** the place with this id shown at the top, marked a moment (`quiet`: not marked, and no step for Back: where the
   *  guide was in its other view); whether there is one */
  const go = (id: string, doc?: Doc, quiet = false): boolean => {
    const root = body.current; if (!root) return false;
    const where = doc ? [docEl.current[doc]] : [docEl.current.guide, docEl.current.api];
    let el: Element | null = null;
    for (const d of where) { el = d?.querySelector(`[id="${CSS.escape(id)}"]`) ?? null; if (el) break; }
    if (!el) return false;
    if (!quiet) { back.current.push(root.scrollTop); setCanBack(true); }
    const mark = el.closest('tr, h1, h2, h3, h4, p, li, .gd-code') ?? el;
    // (a member's row with a little of the table above it, so that what it is a member of shows)
    const row = el.closest('tr'), top = (row ?? el).getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - (row ? 48 : 8);
    root.scrollTo({ top: Math.max(0, top) });
    if (!quiet) {
      mark.classList.remove('gd-flash'); void (mark as HTMLElement).offsetWidth; mark.classList.add('gd-flash');
      window.setTimeout(() => mark.classList.remove('gd-flash'), 1600);
    }
    if (!wide) setToc(false);
    setShowFound(false);
    return true;
  };
  /** the heading at the top of the page now, or the last one above it */
  const placeInView = (): GuidePlace | null => {
    const root = body.current; if (!root) return null;
    const top = root.getBoundingClientRect().top + 24;
    let at: GuidePlace | null = null;
    for (const doc of ['guide', 'api'] as const) {
      for (const h of docEl.current[doc]?.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id], h4[id]') ?? []) {
        if (h.getBoundingClientRect().top > top) return at;
        at = { anchor: h.id, doc };
      }
    }
    return at;
  };
  const goBack = () => {
    const root = body.current, top = back.current.pop();
    if (root && top != null) root.scrollTo({ top });
    setCanBack(back.current.length > 0);
  };
  const goFound = (s: Found) => { go(s.id, s.doc); };

  // asked from outside: Shift+F1 on a word, the palette, a link
  const asked = useScripts(s => s.guideGo);
  useEffect(() => {
    if (!asked || asked.n <= lastAsk) return;
    const id = requestAnimationFrame(() => {
      lastAsk = asked.n;
      if ('anchor' in asked) { if (go(asked.anchor, asked.doc, asked.quiet)) { setQuery(''); return; } }
      const words = 'search' in asked ? asked.search : asked.anchor;
      setQuery(words); setShowFound(true); if (!wide) setToc(false);
      searchBox.current?.focus();
    });
    return () => cancelAnimationFrame(id);
  }, [asked?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // a click on the page: a link goes to its place (another page's address opens outside), an example's button does
  // what it says
  const onPage = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const btn = t.closest<HTMLButtonElement>('button[data-act]');
    if (btn) {
      const which = btn.dataset.doc === 'api' ? pages.api : pages.guide, x = which.examples[Number(btn.dataset.x)];
      if (!x) return;
      if (btn.dataset.act === 'copy') onCopy(x.code, 'the example');
      else if (btn.dataset.act === 'new' && onExample) onExample(x);
      return;
    }
    const a = t.closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') ?? '';
    if (/^https:\/\//i.test(href)) { window.open(href, '_blank'); return; }
    const m = /^(?:\.\/)?(?:(scripting-api|scripting)\.md)?(?:#(.*))?$/.exec(href);
    if (!m) return;
    const doc: Doc | undefined = m[1] === 'scripting-api' ? 'api' : m[1] === 'scripting' ? 'guide' : undefined;
    if (m[2]) go(decodeURIComponent(m[2]), doc);
    else if (doc) { const el = docEl.current[doc], root = body.current; if (el && root) { back.current.push(root.scrollTop); setCanBack(true); root.scrollTo({ top: el.offsetTop - 4 }); } }
  };

  // the examples' buttons say which page they are of (both pages count their examples from 0)
  const html = useMemo(() => ({
    guide: pages.guide.html.replace(/data-x="/g, 'data-doc="guide" data-x="'),
    api: pages.api.html.replace(/data-x="/g, 'data-doc="api" data-x="'),
  }), [pages]);
  // without a way to add an example, its New script button is not there
  useEffect(() => { body.current?.classList.toggle('gd-no-new', !onExample); }, [onExample]);

  const contentsList = <nav className="gd-toc" aria-label="Contents of the scripting guide">
    {(['guide', 'api'] as const).map(doc => (
      <div key={doc} className="gd-toc-doc">
        <div className="gd-toc-title">{DOCS[doc].title}</div>
        {contents.filter(s => s.doc === doc && s.level === 2).map(s => {
          const kids = contents.slice(contents.indexOf(s) + 1);
          const end = kids.findIndex(k => k.level === 2 || k.doc !== doc);
          const sub = (end < 0 ? kids : kids.slice(0, end)).filter(k => k.level === 3);
          const key = `${doc}:${s.id}`;
          return <div key={key} className="gd-toc-item">
            <div className="gd-toc-row">
              {sub.length ? <button type="button" className="icon-btn gd-toc-fold" aria-label={open === key ? `Fold ${s.title}` : `Unfold ${s.title}`} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}><Icon name={open === key ? 'down' : 'right'} size={11} /></button> : <span className="gd-toc-fold" />}
              <a href={`#${s.id}`} onClick={e => { e.preventDefault(); go(s.id, doc); }}>{s.title}</a>
            </div>
            {open === key && sub.map(k => <a key={k.id} className="gd-toc-sub" href={`#${k.id}`} onClick={e => { e.preventDefault(); go(k.id, doc); }}>{k.title}</a>)}
          </div>;
        })}
      </div>
    ))}
  </nav>;

  return (
    <aside className={cx('gd', wide && 'gd-wide')} aria-label="Scripting guide">
      <div className="gd-head">
        <Icon name="guide" size={14} /><span className="gd-title">Scripting guide</span><span className="grow" />
        <button type="button" className="icon-btn" disabled={!canBack} onClick={goBack} aria-label="Back" title="Back to where the guide was before the last jump"><Icon name="left" size={14} /></button>
        <button type="button" className={cx('btn small gd-toc-btn', toc && 'on')} aria-pressed={toc} onClick={() => { setToc(!toc); setShowFound(false); }} title="The chapters of the guide and the API reference">Contents</button>
        {onSavePdf && <button type="button" className="btn small gd-pdf-btn" disabled={saving} aria-busy={saving} onClick={savePdf} aria-label="Save the guide as a PDF" title="Save the guide and the API reference as one PDF, where you choose"><Icon name="download" size={12} />{saving ? 'Saving…' : 'PDF'}</button>}
        {onSwitch && (wide
          ? <button type="button" className="icon-btn" onClick={() => onSwitch(placeInView())} aria-label="Show the guide beside the code" title="Show the guide beside the script editor again, at this place"><Icon name="shrink" size={14} /></button>
          : <button type="button" className="icon-btn" onClick={() => onSwitch(placeInView())} aria-label="Open the guide in a larger view" title="Open the guide in a tab of its own in the editor, larger, with its contents beside it, at this place"><Icon name="expand" size={14} /></button>)}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the guide" title={wide ? 'Close the guide\'s tab' : 'Close the guide (Shift+F1 on a word of the code opens it there)'}><Icon name="x" size={14} /></button>
      </div>
      <div className="gd-search">
        <Icon name="search" size={13} />
        <input ref={searchBox} type="search" aria-label="Search the scripting guide" placeholder="Search the guide and the API" value={query}
          onChange={e => { setQuery(e.target.value); setShowFound(true); if (!wide) setToc(false); }} onFocus={() => { if (query.trim()) setShowFound(true); }}
          onKeyDown={e => {
            if (e.key === 'Enter' && found[0]) { e.preventDefault(); goFound(found[0]); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (showFound && query) setShowFound(false); else setQuery(''); }
          }} />
        {query && <span className="gd-count" aria-live="polite">{found.length >= 40 ? '40+' : found.length} found</span>}
      </div>
      <div className="gd-main">
        {toc && (wide || !showFound) && contentsList}
        <div className="gd-pane">
        {showFound && query.trim() && <div className="gd-found" role="list" aria-label="Found in the scripting guide">
          {found.length ? found.map(s => (
            <button type="button" role="listitem" key={`${s.doc}:${s.id}`} className="gd-found-item" onClick={() => goFound(s)}>
              <span className="gd-found-title">{s.title}<span className="gd-found-doc">{s.doc === 'api' ? 'API' : 'Guide'}</span></span>
              <span className="gd-found-text">{searchSnippet(s, query)}</span>
            </button>
          )) : <p className="gd-none">Nothing in the guide or the API reference has <b>{query}</b>.</p>}
        </div>}
        <div className="gd-body" ref={body} onClick={onPage}>
          <article className="spec-body gd-doc" ref={el => { docEl.current.guide = el; }}><div dangerouslySetInnerHTML={{ __html: html.guide }} /></article>
          <article className="spec-body gd-doc gd-api" ref={el => { docEl.current.api = el; }}><div dangerouslySetInnerHTML={{ __html: html.api }} /></article>
        </div>
        </div>
      </div>
    </aside>
  );
}
