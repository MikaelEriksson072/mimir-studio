/* What the app says of the SIDs a whole C64 has and those its program's music is for (lib/c64-sids.ts, spec 13.2m). */
import { describe, expect, it } from 'vitest';
import { sidsNamed, sidsSay, tuneSidsText } from '../src/lib/c64-sids';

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
});
