/* What the app says of the SIDs a whole C64 has and those its program's music is for (lib/c64-sids.ts, spec 13.2m). */
import { describe, expect, it } from 'vitest';
import { cartridgeSays, sidsNamed, sidsSay, tuneSidsText, viceSidSettings, viceStartSays, withoutSids } from '../src/lib/c64-sids';

describe('the SIDs in words', () => {
  it('names them where they are', () => {
    expect(sidsNamed([])).toBe('$D400 alone');
    expect(sidsNamed([0xd420])).toBe('$D400 and $D420');
    expect(sidsNamed([0xd420, 0xde00])).toBe('$D400, $D420 and $DE00');
  });

  it('says of a .sid that it is for more than one', () => {
    expect(tuneSidsText([{ address: 0xd400 }])).toBe('');
    expect(tuneSidsText([{ address: 0xd400 }, { address: 0xd500 }])).toBe('for two SIDs, $D400 and $D500');
    expect(tuneSidsText([{ address: 0xd400 }, { address: 0xd420 }, { address: 0xd440 }])).toBe('for three SIDs, $D400, $D420 and $D440');
  });

  it('says what the C64 has, what the music is for, and what comes at the next start', () => {
    // nothing runs: what the next start will have
    expect(sidsSay({ now: null, music: [] }, 'music')).toMatch(/\$D400 alone/);
    expect(sidsSay({ now: null, music: [0xd420] }, 'music')).toMatch(/\$D400 and \$D420/);
    // as the music says: both are there
    expect(sidsSay({ now: [0xd420], music: [0xd420] }, 'music')).toMatch(/first is heard to the left, the second to the right/);
    // it runs with one, and the music is for two
    expect(sidsSay({ now: [], music: [0xd420] }, 'one')).toMatch(/the music is for \$D400 and \$D420/);
    // picked while it runs: from the next start
    const later = sidsSay({ now: [0xd420], music: [0xd420] }, 'one');
    expect(later).toMatch(/^From the next start: \$D400 alone/); expect(later).toMatch(/The C64 that runs has \$D400 and \$D420/);
  });

  it('says how VICE is set for them, and where VICE has them at first when that is another place', () => {
    expect(viceSidSettings([])).toEqual({ extra: 0, at: [] });
    expect(viceSidSettings([0xd420])).toEqual({ extra: 1, at: [{ name: 'SID #2', address: '$D420', first: '$DE00' }] });
    expect(viceSidSettings([0xde00])).toEqual({ extra: 1, at: [{ name: 'SID #2', address: '$DE00', first: null }] });
    expect(viceSidSettings([0xd420, 0xdf00])).toEqual({ extra: 2, at: [{ name: 'SID #2', address: '$D420', first: '$DE00' }, { name: 'SID #3', address: '$DF00', first: null }] });
  });

  it('says what is heard without them, and which SIDs a VICE that Mimir starts has', () => {
    // up to $d7ff the first SID is there again; at $de00 a C64 has nothing
    for (const a of [0xd420, 0xd500, 0xd7e0]) expect(withoutSids([a])).toBe('all the voices play on one SID, and it sounds wrong');
    expect(withoutSids([0xde00])).toBe('what the second SID plays is not heard');
    expect(withoutSids([0xde00, 0xdf00])).toBe('what the other SIDs play is not heard');
    expect(withoutSids([0xd420, 0xde00])).toMatch(/^all the voices/);
    for (const args of ['', ' -warp ', '-sidenginemodel 256']) expect(viceStartSays([0xd420], args)).toBe('Started from here, VICE has them.');
    // the user's own arguments about extra SIDs decide
    for (const args of ['-sidextra 0', '-warp -sidextra 1 -sid2address 0xdf00']) expect(viceStartSays([0xd420], args)).toMatch(/your Extra VICE arguments say/);
  });

  it('says what a cartridge does with a SID where its register is, and nothing of one elsewhere', () => {
    for (const more of [[], [0xd420], [0xd7e0], [0xdf00], [0xd420, 0xdf20]]) expect(cartridgeSays(more)).toBeNull();
    for (const a of [0xde00, 0xde20, 0xdee0]) expect(cartridgeSays([0xd420, a])).toContain(`the music has a SID there ($${a.toString(16).toUpperCase()})`);
  });
});
