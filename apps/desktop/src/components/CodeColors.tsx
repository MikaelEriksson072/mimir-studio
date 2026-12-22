/* Settings → Code colours: the colours of the scheme picked, a sample of code drawn in them, and for an own slot its
 * name and a field for each colour (a picker and its #rrggbb). A ready scheme cannot be changed: its colours are copied
 * into an own slot, which can. lib/codecolors.ts has the schemes. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CODE_COLOR_KEYS, CODE_COLOR_LABELS, codeColorVars, codeLook, codePaletteShown, codeSchemeName, copyToOwn, isHexColor, isOwnScheme, OWN_SLOTS, setOwn, slotName,
  type CodeColorKey, type CodeColors } from '../lib/codecolors';

/** a colour as #rrggbb, typed or picked; what is typed is kept until it is a colour */
function HexField({ value, label, disabled, onChange }: { value: string; label: string; disabled: boolean; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  const bad = !isHexColor(draft);
  return <span className="cc-field">
    <input type="color" className="cc-pick" aria-label={`${label}: pick a colour`} value={value} disabled={disabled} onChange={e => onChange(e.target.value.toLowerCase())} />
    <input className={`mono cc-hex${bad ? ' bad' : ''}`} aria-label={`${label} as #rrggbb`} value={draft} disabled={disabled} spellCheck={false} maxLength={7}
      onChange={e => { const v = e.target.value.trim(); setDraft(v); if (isHexColor(v)) onChange(v.toLowerCase()); }}
      onBlur={() => setDraft(value)} />
  </span>;
}

/** a few lines of code in the scheme's colours, as the listing draws them */
function Sample({ vars }: { vars: Record<string, string> }) {
  const row = (adr: string, hex: string, lbl: string, code: ReactNode, cmt?: string) => (
    <div className="cc-line"><span className="cc-adr">{adr}</span><span className="cc-bytes">{hex}</span><span className="cc-lbl">{lbl ? <><span className="syn-label def">{lbl}</span><span className="syn-p">:</span></> : null}</span>
      <span className="cc-code">{code}</span>{cmt && <span className="syn-comment"> // {cmt}</span>}</div>);
  const p = (t: string) => <span className="syn-p">{t}</span>;
  const n = (t: string) => <span className="syn-num">{t}</span>;
  const mn = (t: string) => <span className="syn-mn">{t}</span>;
  return <div className="cc-sample" style={vars as CSSProperties} aria-label="A sample in these colours">
    <div className="cc-line"><span className="cc-adr" /><span className="cc-bytes" /><span className="cc-lbl" /><span className="cc-code"><span className="syn-kw">BasicUpstart2</span>{p('(')}<span className="syn-label">start</span>{p(')')}</span></div>
    {row('$0810', 'a9 0e', 'start', <>{mn('lda')} {p('#')}{n('$0e')}</>, 'blue')}
    {row('$0812', '8d 20 d0', '', <>{mn('sta')} <span className="syn-hw">VIC_BORDER_COLOR</span></>)}
    {row('$0815', 'a2 00', '', <>{mn('ldx')} {p('#')}{n('0')}</>)}
    {row('$0817', 'bd 26 08', 'loop', <>{mn('lda')} <span className="syn-label">text</span>{p(',')}x</>)}
    {row('$081a', 'f0 06', '', <>{mn('beq')} <span className="syn-label">done</span></>)}
    {row('$081c', '20 d2 ff', '', <>{mn('jsr')} <span className="syn-hw">CHROUT</span></>)}
    {row('$081f', 'd0 f6', '', <>{mn('bne')} <span className="syn-label">loop</span></>)}
    {row('$0821', 'a7 fb', 'done', <><span className="syn-ill">lax</span> {n('$fb')}</>, 'illegal')}
    {row('$0823', '60', '', mn('rts'))}
    {row('$0824', '48 49 00', 'text', <><span className="syn-dir">.text</span> <span className="syn-str">"HI"</span>{p(', ')}<span className="syn-dir">.byte</span> {n('0')}</>)}
  </div>;
}

export function CodeColorsEditor({ value: cc, dark, onChange }: { value: CodeColors; dark: boolean; onChange: (cc: CodeColors) => void }) {
  const id = cc.scheme, own = isOwnScheme(id), slot = own ? +id.slice(3) - 1 : -1;
  const look = codeLook(cc, id);
  const pal = codePaletteShown(cc, id, dark);
  const themeBg = !look.colors || look.themeBg;
  // (Mimir's sample is the theme's: no variables; an own slot with the theme's background has none for it)
  const vars = codeColorVars(look);
  const put = (k: CodeColorKey, v: string) => onChange(setOwn(cc, slot, { colors: { ...pal, [k]: v } }));
  return <div className="cc-wrap">
    {own && <div className="cc-name field"><label htmlFor="cc-name">Name of this slot</label>
      <input id="cc-name" value={cc.own[slot].name} maxLength={40} spellCheck={false} onChange={e => onChange(setOwn(cc, slot, { name: e.target.value }))}
        onBlur={e => { if (!e.target.value.trim()) onChange(setOwn(cc, slot, { name: slotName(slot) })); }} /></div>}
    <div className="cc-body">
      <div className="cc-list" role="group" aria-label={`The colours of ${codeSchemeName(cc, id)}`}>
        {CODE_COLOR_KEYS.map(k => {
          const [label, what] = CODE_COLOR_LABELS[k];
          return <div key={k} className="cc-row">
            <span className="cc-key"><b>{label}</b><small>{what}</small></span>
            {k === 'background' && own && <label className="check cc-theme-bg" title="The background of the window's theme, dark or light, instead of this colour">
              <input type="checkbox" checked={cc.own[slot].themeBg} onChange={e => onChange(setOwn(cc, slot, { themeBg: e.target.checked }))} /><span>The theme's</span></label>}
            <HexField value={pal[k]} label={label} disabled={!own || (k === 'background' && themeBg)} onChange={v => put(k, v)} />
          </div>;
        })}
      </div>
      <Sample vars={vars} />
    </div>
    <div className="cc-copy">
      <span>{own ? 'Copy these colours to' : 'To change them, copy them to'}</span>
      {Array.from({ length: OWN_SLOTS }, (_, i) => i).filter(i => i !== slot).map(i => (
        <button key={i} type="button" className="btn small" title={`Put these colours in ${cc.own[i].name} (its colours now are replaced) and use it`}
          onClick={() => onChange(copyToOwn(cc, id, i, dark))}>{cc.own[i].name}</button>))}
    </div>
    {!own && <p className="set-note">A ready scheme stays as it is. {look.colors ? 'Its background is its own.' : 'Mimir\'s colours are the theme\'s: dark or light, as the theme in General is; copied to a slot, the ones shown here are copied.'}</p>}
    {own && <p className="set-note">A colour changed shows in the sample at once; Save settings gives it to the listing and the editors.</p>}
  </div>;
}
