import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CODE_COLOR_KEYS, CODE_PRESETS, codeColorsCss, codeColorsOf, codeColorVars, codeLook, codePaletteShown, codeSchemeName, copyToOwn, DEFAULT_CODE_COLORS, isDarkColor, isHexColor,
  MIMIR_DARK, MIMIR_LIGHT, OWN_SLOTS, setOwn } from '../src/lib/codecolors';

describe('code colours', () => {
  it('has ready schemes with every colour, and Mimir\'s as the theme\'s', () => {
    expect(CODE_PRESETS[0]).toMatchObject({ id: 'mimir', colors: null });
    expect(CODE_PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(CODE_PRESETS.map(p => p.id)).size).toBe(CODE_PRESETS.length);
    for (const p of CODE_PRESETS.slice(1)) for (const k of CODE_COLOR_KEYS) expect(isHexColor(p.colors![k]), `${p.id} ${k}`).toBe(true);
  });

  it('keeps Mimir\'s own colours as tokens.css has them', () => {
    const css = readFileSync(join(__dirname, '../src/styles/tokens.css'), 'utf8');
    const dark = css.slice(0, css.indexOf('@media'));
    const light = css.slice(css.indexOf(':root[data-theme="light"]'));
    const names: [keyof typeof MIMIR_DARK, string][] = [['mnemonic', 'syn-mn'], ['illegal', 'syn-ill'], ['comment', 'syn-comment'], ['label', 'syn-label'], ['number', 'syn-num'], ['string', 'syn-str'],
      ['directive', 'syn-dir'], ['hardware', 'syn-hw'], ['macro', 'syn-kw'], ['background', 'editor'], ['text', 'fg'], ['gutter', 'fg-3']];
    for (const [k, v] of names) {
      expect(dark).toContain(`--${v}: ${MIMIR_DARK[k]};`);
      expect(light).toContain(`--${v}: ${MIMIR_LIGHT[k]};`);
    }
  });

  it('reads a saved setting and makes it whole', () => {
    expect(codeColorsOf(null)).toEqual(DEFAULT_CODE_COLORS);
    expect(codeColorsOf({ scheme: 'nothing' }).scheme).toBe('mimir');
    expect(codeColorsOf({ scheme: 'own4' }).scheme).toBe('mimir');
    const cc = codeColorsOf({ scheme: 'own2', own: [null, { name: '  Mine ', colors: { comment: '#ABCDEF', label: 'red' }, themeBg: false }] });
    expect(cc.scheme).toBe('own2');
    expect(cc.own).toHaveLength(OWN_SLOTS);
    expect(cc.own[0]).toEqual(DEFAULT_CODE_COLORS.own[0]);
    expect(cc.own[1]).toMatchObject({ name: 'Mine', themeBg: false });
    expect(cc.own[1].colors.comment).toBe('#abcdef');
    expect(cc.own[1].colors.label).toBe(MIMIR_DARK.label);
    expect(codeColorsOf({ scheme: 'c64' }).scheme).toBe('c64');
    // the slots' first names, saved before they were called Custom
    expect(codeColorsOf({ scheme: 'own1', own: [{ name: 'Own 1' }, { name: 'Own 1' }, { name: 'Own 3' }] }).own.map(o => o.name)).toEqual(['Custom 1', 'Own 1', 'Custom 3']);
  });

  it('gives no variables for Mimir\'s scheme, and a ready one\'s with its background', () => {
    expect(codeColorsCss(codeLook(DEFAULT_CODE_COLORS))).toBe('');
    const c64 = CODE_PRESETS.find(p => p.id === 'c64')!.colors!;
    const v = codeColorVars(codeLook({ ...DEFAULT_CODE_COLORS, scheme: 'c64' }));
    expect(v).toMatchObject({ '--syn-mn': c64.mnemonic, '--syn-comment': c64.comment, '--code-fg': c64.text, '--code-punct': c64.text, '--code-bg': c64.background, '--code-gutter': c64.gutter });
    expect(codeColorsCss(codeLook({ ...DEFAULT_CODE_COLORS, scheme: 'c64' }))).toMatch(/^\.listing \{ --syn-mn: #ffffff;.* --code-bg: #352879; \}$/);
  });

  it('copies a scheme to an own slot, which is then used and can change', () => {
    let cc = copyToOwn(DEFAULT_CODE_COLORS, 'amber', 2, true);
    expect(cc.scheme).toBe('own3');
    expect(cc.own[2].colors).toEqual(CODE_PRESETS.find(p => p.id === 'amber')!.colors);
    expect(cc.own[2]).toMatchObject({ name: 'Custom 3', themeBg: false });
    cc = setOwn(cc, 2, { colors: { ...cc.own[2].colors, comment: '#123456' }, name: 'Late night' });
    expect(codeSchemeName(cc, 'own3')).toBe('Late night');
    expect(codeLook(cc).colors!.comment).toBe('#123456');
    // Mimir's copied: the theme's colours shown, the background the theme's
    const light = copyToOwn(cc, 'mimir', 0, false);
    expect(light.own[0]).toMatchObject({ colors: MIMIR_LIGHT, themeBg: true });
    expect(codeColorVars(codeLook(light))['--code-bg']).toBeUndefined();
    expect(codePaletteShown(light, 'mimir', true)).toEqual(MIMIR_DARK);
    // the other slots are as they were
    expect(light.own[2].name).toBe('Late night');
  });

  it('tells dark backgrounds from light ones', () => {
    expect(isDarkColor('#352879')).toBe(true);
    expect(isDarkColor('#faf6ea')).toBe(false);
    expect(isDarkColor(MIMIR_DARK.background)).toBe(true);
  });
});
