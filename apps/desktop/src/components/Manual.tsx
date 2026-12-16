/* The user manual in a tab of its own in the editor (docs/manual, lib/manual.ts): its parts one after the other, the
 * contents at the left (each part, a click unfolds its chapters), a search through it all, Back, the pictures larger
 * at a click, and Save as PDF. A link to the scripting guide opens the guide's tab there. Where it was is kept while
 * the app runs, so that the tab shown again is where it was left. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';
import { renderManual, manualSections, type ManualSection } from '../lib/manual';
import { searchGuide, searchSnippet } from '../lib/guide';
import { MANUAL_IMAGES, MANUAL_PARTS } from '../lib/manual-docs';

/** where the manual's page was when its tab was closed or left (the next one opens there) */
let lastTop = 0;
/** the last ask from outside (a place to go to) that a manual went to */
let lastAsk = 0;

export interface ManualAsk { n: number; anchor?: string; search?: string }

export function Manual({ onClose, onSavePdf = null, onGuide, ask = null }: {
  onClose: () => void;
  /** the manual saved as a PDF (null: it cannot be here) */
  onSavePdf?: (() => Promise<void>) | null;
  /** the scripting guide's tab, at an anchor of the guide or its API reference ('' its top) */
  onGuide: (doc: 'guide' | 'api', anchor: string) => void;
  /** a place to show (the palette, a link from elsewhere): an id of the manual, or words to search for */
  ask?: ManualAsk | null;
}) {
  const pages = useMemo(() => renderManual(MANUAL_PARTS, MANUAL_IMAGES), []);
  const sections = useMemo(() => manualSections(MANUAL_PARTS), []);
  const body = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [showFound, setShowFound] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [current, setCurrent] = useState<string>(pages[0]?.num ?? '');
  const back = useRef<number[]>([]);
  const [canBack, setCanBack] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState<{ src: string; alt: string } | null>(null);
  const found = useMemo(() => (query.trim() ? searchGuide(sections, query) as ManualSection[] : []), [sections, query]);

  const savePdf = () => {
    if (!onSavePdf || saving) return;
    setSaving(true);
    void onSavePdf().finally(() => setSaving(false));
  };

  /** the place with this id at the top, marked a moment; whether there is one */
  const go = (id: string, quiet = false): boolean => {
    const root = body.current; if (!root) return false;
    const el = root.querySelector<HTMLElement>(`[id="${CSS.escape(id)}"]`);
    if (!el) return false;
    if (!quiet) { back.current.push(root.scrollTop); setCanBack(true); }
    root.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 8) });
    if (!quiet) {
      el.classList.remove('gd-flash'); void el.offsetWidth; el.classList.add('gd-flash');
      window.setTimeout(() => el.classList.remove('gd-flash'), 1600);
    }
    setShowFound(false);
    return true;
  };
  const goBack = () => {
    const root = body.current, top = back.current.pop();
    if (root && top != null) root.scrollTo({ top });
    setCanBack(back.current.length > 0);
  };

  // where it was left, and the part at the top of the page as it scrolls (lit in the contents)
  useEffect(() => {
    const root = body.current; if (!root) return;
    root.scrollTop = lastTop;
    const onScroll = () => {
      lastTop = root.scrollTop;
      const top = root.getBoundingClientRect().top + 40;
      let at = pages[0]?.num ?? '';
      for (const el of root.querySelectorAll<HTMLElement>('.mn-part')) { if (el.getBoundingClientRect().top > top) break; at = el.dataset.num ?? at; }
      setCurrent(c => (c === at ? c : at));
    };
    onScroll();
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, [pages]);

  // asked from outside: a place, or words to look for
  useEffect(() => {
    if (!ask || ask.n <= lastAsk) return;
    const id = requestAnimationFrame(() => {
      lastAsk = ask.n;
      if (ask.anchor && go(ask.anchor)) return;
      if (ask.search) { setQuery(ask.search); setShowFound(true); searchBox.current?.focus(); }
    });
    return () => cancelAnimationFrame(id);
  }, [ask?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc closes a picture shown larger
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setZoom(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoom]);

  // a click on the page: a link goes to its place (the scripting guide's tab, a page outside), a picture is shown larger
  const onPage = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const img = t.closest<HTMLImageElement>('img.mn-img');
    if (img) { setZoom({ src: img.src, alt: img.alt }); return; }
    const a = t.closest<HTMLAnchorElement>('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href') ?? '';
    if (a.dataset.guide) { onGuide(a.dataset.guide === 'api' ? 'api' : 'guide', a.dataset.anchor ?? ''); return; }
    if (/^https:\/\//i.test(href)) { window.open(href, '_blank'); return; }
    if (href.startsWith('#') && href.length > 1) go(decodeURIComponent(href.slice(1)));
  };

  return (
    <aside className="gd gd-wide mn" aria-label="User manual">
      <div className="gd-head">
        <Icon name="help" size={14} /><span className="gd-title">User manual</span><span className="grow" />
        <button type="button" className="icon-btn" disabled={!canBack} onClick={goBack} aria-label="Back" title="Back to where the manual was before the last jump"><Icon name="left" size={14} /></button>
        {onSavePdf && <button type="button" className="btn small gd-pdf-btn" disabled={saving} aria-busy={saving} onClick={savePdf} aria-label="Save the manual as a PDF" title="Save the whole manual, with its pictures, as one PDF, where you choose"><Icon name="download" size={12} />{saving ? 'Saving…' : 'PDF'}</button>}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close the manual" title="Close the manual's tab"><Icon name="x" size={14} /></button>
      </div>
      <div className="gd-search">
        <Icon name="search" size={13} />
        <input ref={searchBox} type="search" aria-label="Search the user manual" placeholder="Search the manual" value={query}
          onChange={e => { setQuery(e.target.value); setShowFound(true); }} onFocus={() => { if (query.trim()) setShowFound(true); }}
          onKeyDown={e => {
            if (e.key === 'Enter' && found[0]) { e.preventDefault(); go(found[0].id); }
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (showFound && query) setShowFound(false); else setQuery(''); }
          }} />
        {query && <span className="gd-count" aria-live="polite">{found.length >= 40 ? '40+' : found.length} found</span>}
      </div>
      <div className="gd-main">
        <nav className="gd-toc mn-toc" aria-label="Contents of the user manual">
          {pages.map(p => {
            const chapters = sections.filter(s => s.num === p.num && s.level === 2);
            const key = p.num;
            return <div key={key} className={cx('gd-toc-item', current === p.num && 'mn-toc-here')}>
              <div className="gd-toc-row">
                {chapters.length ? <button type="button" className="icon-btn gd-toc-fold" aria-label={open === key ? `Fold ${p.title}` : `Unfold ${p.title}`} aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}><Icon name={open === key ? 'down' : 'right'} size={11} /></button> : <span className="gd-toc-fold" />}
                <a href={`#m${p.num}`} onClick={e => { e.preventDefault(); go(`m${p.num}`); setOpen(key); }}><span className="mn-toc-num">{Number(p.num)}</span>{p.title}</a>
              </div>
              {open === key && chapters.map(c => <a key={c.id} className="gd-toc-sub" href={`#${c.id}`} onClick={e => { e.preventDefault(); go(c.id); }}>{c.title}</a>)}
            </div>;
          })}
        </nav>
        <div className="gd-pane">
          {showFound && query.trim() && <div className="gd-found" role="list" aria-label="Found in the user manual">
            {found.length ? found.map(s => (
              <button type="button" role="listitem" key={s.id} className="gd-found-item" onClick={() => go(s.id)}>
                <span className="gd-found-title">{s.title}<span className="gd-found-doc">{pages.find(p => p.num === s.num)?.title ?? ''}</span></span>
                <span className="gd-found-text">{searchSnippet(s, query)}</span>
              </button>
            )) : <p className="gd-none">Nothing in the manual has <b>{query}</b>.</p>}
          </div>}
          <div className="gd-body" ref={body} onClick={onPage}>
            {pages.map(p => (
              <article key={p.num} className="spec-body gd-doc mn-part" data-num={p.num} aria-label={p.title}>
                <div dangerouslySetInnerHTML={{ __html: p.html }} />
              </article>
            ))}
          </div>
        </div>
      </div>
      {zoom && <div className="mn-zoom" role="dialog" aria-label={`Picture: ${zoom.alt}`} onClick={() => setZoom(null)}>
        <img src={zoom.src} alt={zoom.alt} />
        <div className="mn-zoom-cap">{zoom.alt}<span> · a click or Esc closes it</span></div>
      </div>}
    </aside>
  );
}
