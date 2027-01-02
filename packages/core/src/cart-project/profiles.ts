/* The cartridges an Assembler project can be built as (spec 10.7, Cartridge): for each, the .crt's hardware type, the
 * sizes it comes in, how much of it the C64 sees at a time and how a bank is chosen. All of them run in VICE and in
 * Mimir's C64 (packages/sindri/src/cart.ts). */
import { crtLayout, type CrtLayout } from '../c64/crt-layouts';

export type CartProfileKey = 'standard8' | 'standard16' | 'magicdesk' | 'easyflash' | 'ocean' | 'c64gs';

export interface CartProfile {
  key: CartProfileKey;
  title: string;
  /** what it is, for the one who chooses */
  text: string;
  /** the .crt's hardware type, and its structure's key in crt-layouts.ts */
  hw: number; layout: string;
  /** the sizes it comes in, in KB, the smallest first (not Ocean's 256 KB: on some of its boards the last 16 banks are
   *  seen at $a000 and not at $8000) */
  sizes: readonly number[];
  /** how much of it the C64 sees at a time, from $8000 (16 KB: ROML and ROMH) */
  bankSize: 0x2000 | 0x4000;
  /** how a program chooses a bank, in words; null: there is one bank */
  banking: string | null;
  /** a program can take it out of the C64's memory and bring it back */
  off: boolean;
}

export const CART_PROFILES: readonly CartProfile[] = [
  { key: 'standard8', title: 'Standard 8K', text: '8 KB at $8000-$9FFF, and nothing to switch. For a tool or a small game.', hw: 0, layout: 'normal', sizes: [8], bankSize: 0x2000, banking: null, off: false },
  { key: 'standard16', title: 'Standard 16K', text: '16 KB at $8000-$BFFF, and nothing to switch. BASIC is not there.', hw: 0, layout: 'normal', sizes: [16], bankSize: 0x4000, banking: null, off: false },
  { key: 'magicdesk', title: 'Magic Desk', text: 'Banks of 8 KB at $8000-$9FFF, from 32 KB to 1 MB. For a game of any size.', hw: 19, layout: 'md', sizes: [32, 64, 128, 256, 512, 1024], bankSize: 0x2000, banking: 'the bank\'s number, 0 to 127, written to $DE00; $80 takes the cartridge away', off: true },
  { key: 'easyflash', title: 'EasyFlash', text: '64 banks of 16 KB at $8000-$BFFF, 1 MB in all, and 256 bytes of RAM at $DF00.', hw: 32, layout: 'easy', sizes: [1024], bankSize: 0x4000, banking: 'the bank\'s number, 0 to 63, written to $DE00; $DE02 says how the cartridge is seen ($87: 16 KB, $04: not at all)', off: true },
  { key: 'ocean', title: 'Ocean', text: 'Banks of 8 KB at $8000-$9FFF, from 32 to 512 KB. No BASIC at 32 or 128 KB; BASIC at 512 KB.', hw: 5, layout: 'ocean', sizes: [32, 128, 512], bankSize: 0x2000, banking: 'the bank\'s number, 0 to 63, with $80 added, written to $DE00', off: false },
  { key: 'c64gs', title: 'C64 Games System', text: '64 banks of 8 KB at $8000-$9FFF, 512 KB in all. As the games for the C64GS.', hw: 15, layout: 'gs', sizes: [512], bankSize: 0x2000, banking: 'a write to $DE00 + the bank\'s number, 0 to 63', off: false },
];

export const cartProfile = (key: CartProfileKey): CartProfile => CART_PROFILES.find(p => p.key === key)!;
export const isCartProfile = (v: unknown): v is CartProfileKey => CART_PROFILES.some(p => p.key === v);

/** how many banks a size has */
export const cartBanks = (p: CartProfile, kb: number): number => (kb * 1024) / p.bankSize;
export const cartLayout = (p: CartProfile, kb: number): CrtLayout => crtLayout(p.layout, kb * 1024)!;
/** BASIC's ROM is there when the cartridge is ($a000-$bfff is not the cartridge's) */
export const cartHasBasic = (p: CartProfile, kb: number): boolean => cartLayout(p, kb).game === 1;
