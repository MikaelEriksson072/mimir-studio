/* New project, an Assembler project (spec 10.7): what it is to be built as. A program, as it always was; or a cartridge, of
 * a kind that is chosen here, with the program running in it or copied to RAM. What the project has in it when it is made
 * follows from that (core's cartFoundation). Another type is another row of TYPES, with its own choices under it. */
import { useId } from 'react';
import { CART_FILES, CART_HOMES, CART_PROFILES, cartProfile, type CartHome, type CartProfileKey } from '@mimir/core';
import { Icon, type IconName } from '../lib/icons';
import { cx } from '../lib/util';

export interface AsmProjectType { type: 'program' | 'cartridge'; /** the cartridge: its kind, and where the program runs */ profile: CartProfileKey; home: CartHome }
export const ASM_PROGRAM: AsmProjectType = { type: 'program', profile: 'magicdesk', home: 'rom' };

const TYPES: readonly { key: AsmProjectType['type']; icon: IconName; title: string; text: string }[] = [
  { key: 'program', icon: 'code', title: 'Program', text: 'A PRG that is loaded and started with RUN' },
  { key: 'cartridge', icon: 'cartridge', title: 'Cartridge', text: 'A CRT that starts as the C64 is turned on' },
];

/** the files a new project of this type has, beside its project file, and what they come to */
export function typeMakes(t: AsmProjectType): string {
  if (t.type === 'program') return 'an empty program to start from (its BASIC line and a start that returns)';
  const p = cartProfile(t.profile), a = `${/^[AEIOU]/.test(p.title) ? 'an' : 'a'} ${p.title} cartridge`;
  return t.home === 'ram' ? `a program that ${a} copies to RAM and starts, with a second part that it loads from the cartridge`
    : p.banking ? `a program that runs in ${a}, with a second part in another bank` : `a program that runs in ${a}`;
}
export const typeFiles = (t: AsmProjectType): string[] =>
  (t.type === 'program' ? ['main.asm'] : [CART_FILES.main, ...(t.home === 'ram' || cartProfile(t.profile).banking ? [CART_FILES.part] : []), CART_FILES.include]);

export function AsmTypePicker({ value, onChange }: { value: AsmProjectType; onChange: (t: AsmProjectType) => void }) {
  const id = useId();
  const card = (group: string, label: string, on: boolean, pick: () => void, title: string, text: string, icon?: IconName) => (
    <label key={title} className={cx('apt-card', on && 'on')}>
      <input type="radio" name={`${id}${group}`} checked={on} onChange={pick} aria-label={`${label}: ${title}`} />
      {icon && <Icon name={icon} size={18} />}
      <span><b>{title}</b><small>{text}</small></span>
    </label>
  );
  return (
    <>
      <fieldset className="apt"><legend>Type of project</legend>
        <div className="apt-two">{TYPES.map(t => card('type', 'Type of project', value.type === t.key, () => onChange({ ...value, type: t.key }), t.title, t.text, t.icon))}</div>
      </fieldset>
      {value.type === 'cartridge' && <>
        <fieldset className="apt"><legend>Cartridge</legend>
          <div className="apt-three">{CART_PROFILES.map(p => card('kind', 'Cartridge', value.profile === p.key, () => onChange({ ...value, profile: p.key }), p.title, p.text))}</div>
        </fieldset>
        <fieldset className="apt"><legend>The program runs</legend>
          <div className="apt-two">{CART_HOMES.map(h => card('home', 'The program runs', value.home === h.key, () => onChange({ ...value, home: h.key }), h.title, h.text))}</div>
        </fieldset>
      </>}
    </>
  );
}
