/* Sources with labels that are counted (Kick Assembler's `!:`, 64tass's `-` and `+`) in and around blocks, and the bytes
 * the real assemblers write for them (Kick Assembler 5.25 and 64tass 1.57.2900, measured 2026-12-31). The built-in
 * assemblers are tested with them, and what asmFlow says of a source's jumps. The tests with the real ones run them too. */
import { asmFlow, asmLineAt, asmMacroAt, branchTarget, checkAsm, OPC, type Addr } from '../../src';

export type LabelLang = 'kickass' | '64tass';
export interface LabelCase { name: string; lang: LabelLang; text: string; hex: string }

const kick = (name: string, text: string, hex: string): LabelCase => ({ name, lang: 'kickass', text: `* = $1000\n${text.replace(/^\n|\n\s*$/g, '')}\n`, hex });
const tass = (name: string, text: string, hex: string): LabelCase => ({ name, lang: '64tass', text: `        * = $1000\n${text.replace(/^\n|\n\s*$/g, '')}\n`, hex });

export const LABEL_CASES: LabelCase[] = [
  kick('a macro with a label of its own, called in a loop', `
.macro M() {
!:  nop
    dex
    bne !-
}
!:  inx
    M()
    bne !-
`, 'e8eacad0fcd0f9'),
  kick('a scope with one of its own in a loop', `
!:  inx
    {
!:  dey
    bne !-
    }
    bne !-
`, 'e888d0fdd0fa'),
  kick('ahead past a scope that has one', `
    beq !+
    {
!:  nop
    }
!:  nop
`, 'f001eaea'),
  kick('from a scope to the ones around it', `
!:  inx
    {
    bne !-
    beq !+
    }
!:  nop
`, 'e8d0fdf000ea'),
  kick('the body of an .if is a scope', `
!:  inx
    .if (true) {
!:  dey
    }
    bne !-
`, 'e888d0fc'),
  kick('two back', `
!:  inx
!:  dey
    bne !--
    beq !-
`, 'e888d0fcf0fb'),
  kick('the rounds of a .for', `
!:  inx
    .for (var i=0;i<2;i++) {
!:  nop
    bne !-
    }
    bne !-
`, 'e8ead0fdead0fdd0f7'),
  kick('names are counted by themselves', `
!loop: inx
!:  dey
    bne !loop-
    bne !-
`, 'e888d0fcd0fb'),
  kick('a label before the branch on its line is before it', `
!:  bne !-
    rts
!:  bne !+
!:  rts
`, 'd0fe60d00060'),
  kick('two back from a scope: one in it, one around it', `
!:  inx
    {
!:  dey
    bne !--
    }
`, 'e888d0fc'),
  kick('two ahead from a scope: one in it, one around it', `
    {
    beq !++
!:  dey
    }
!:  inx
!:  iny
`, 'f00188e8c8'),
  kick('a scope\'s own that comes later is not behind', `
!:  inx
    {
    bne !-
!:  dey
    bne !-
    }
`, 'e8d0fd88d0fd'),
  kick('.pseudopc is no scope', `
!:  inx
.pseudopc $2000 {
!:  dey
    bne !-
}
    nop
!:  dex
.pseudopc $2000 {
    nop
}
    bne !-
`, 'e888d0fdeacaead0fc'),
  kick('a label\'s scope', `
!:  inx
b5: {
!:  dey
    bne !-
}
    bne !-
`, 'e888d0fdd0fa'),
  kick('on one line, and a scope opened on a line with code', `
a7: { ldx #3; !: dex; bne !- }
    { ldx #3
!:  dex; bne !-; beq !+; nop; !: rts }
`, 'a203cad0fda203cad0fdf001ea60'),
  kick('a scope in a scope is not looked into', `
!:  inx
    {
    {
!:  dey
    }
    bne !-
    }
`, 'e888d0fc'),
  kick('else', `
!:  inx
    .if (false) {
!:  nop
    bne !-
    } else {
!:  dey
    bne !-
    }
    bne !-
`, 'e888d0fdd0fa'),
  kick('a macro without its own goes on from where it is written, not where it is called', `
!:  inx
.macro N() {
    bne !-
}
    nop
!:  iny
    N()
.macro P() {
    beq !+
}
    P()
    nop
!:  rts
.for (var i=0;i<2;i++) {
    beq !+
    nop
!:  nop
}
`, 'e8eac8d0fbf001ea60f001eaeaf001eaea'),
  tass('a macro with a label of its own, called in a loop', `
wait    .macro
-       dey
        bne -
        .endm
-       inx
        #wait
        bne -
`, 'e888d0fdd0fa'),
  tass('a .proc with one of its own in a loop', `
        jsr p2
-       inx
p2      .proc
-       dey
        bne -
        .pend
        bne -
`, '200410e888d0fdd0fa'),
  tass('ahead past a .block that has one', `
        beq +
b3      .block
+       nop
        .bend
+       nop
`, 'f001eaea'),
  tass('from a .block to the ones around it', `
-       inx
b4      .block
        bne -
        beq +
        .bend
+       nop
`, 'e8d0fdf000ea'),
  tass('an .if is no namespace', `
-       inx
        .if 1
-       dey
        .fi
        bne -
`, 'e888d0fd'),
  tass('two back', `
-       inx
-       dey
        bne --
        beq -
`, 'e888d0fcf0fb'),
  tass('the rounds of a .for are no namespaces', `
-       inx
        .for i = 0, i < 2, i += 1
-       nop
        bne -
        .next
        bne -
`, 'e8ead0fdead0fdd0fb'),
  tass('two back from a .block that has one: the count starts again around it', `
-       iny
-       inx
b8      .block
-       dey
        bne --
        .bend
`, 'c8e888d0fb'),
  tass('two ahead from a .block that has one: the same', `
b9      .block
        beq ++
+       dey
        .bend
+       inx
+       iny
`, 'f00288e8c8'),
  tass('a label before the branch on its line is before it', `
-       bne -
        beq +
+       rts
`, 'd0fef00060'),
  tass('_names after their label', `
t11     .block
_l      inx
        bne _l
        .bend
_l      dex
        bne _l
t12
_l      dex
        bne _l
        bne _l
`, 'e8d0fdcad0fdcad0fdd0fb'),
  tass('_names go on after a block, and begin anew in one', `
a
_x      inx
b1      .block
c
_x      dex
        bne _x
        .bend
        bne _x
d       .block
        bne _x
_x      iny
e
        .bend
        bne _x
        jsr f
f       .proc
_x      dey
        bne _x
g
_x      nop
        bne _x
        .pend
        bne _x
m       .macro
_x      inx
        bne _x
h       nop
        .endm
        #m
        bne _x
        .if 1
j       nop
_x      iny
        .fi
        bne _x
`, 'e8cad0fdd0fad000c8d0f5200e1088d0fdead0fdd0eae8d0fdead0e4eac8d0fd'),
  tass('a label before a directive has no _names of its own', `
a
_x      inx
w       .word 1
        bne _x
v = 3
        bne _x
l       .logical $2000
        nop
        .here
        bne _x
r       .bfor i = 0, i < 2, i += 1
_x      dey
        bne _x
        .next
        bne _x
`, 'e80100d0fbd0f9ead0f688d0fd88d0fdd0ee'),
  tass('lines that are skipped are counted', `
-       iny
-       inx
mm      .macro
-       dex
        .endm
        bne --
        .if 0
-       dey
b       .block
-       dey
        .bend
        .fi
        bne ---
        .comment
- one of a list
        .endc
        bne ----
        beq +++
        .rept 0
+       nop
        .next
        .if 1
        nop
        .else
+       nop
        .fi
+       rts
`, 'c8e8d0fdd0fbd0f9f001ea60'),
  tass('.logical is no namespace', `
-       inx
        .logical $2000
-       dey
        bne -
        .here
        lda #0
`, 'e888d0fda900'),
  tass('a macro without its own: the ones where it is called', `
        nop
-       inx
n       .macro
        bne -
        .endm
-       iny
        #n
        nop
b1      .block
        #n
        .bend
`, 'eae8c8d0fdead0fa'),
  tass('.bfor and .brept are namespaces, .rept is none', `
-       inx
f1      .bfor i = 0, i < 2, i += 1
-       dex
        .next
        bne -
        .rept 2
-       dex
        .next
        bne -
        .brept 2
-       dex
        .next
        bne -
`, 'e8cacad0fbcacad0fdcacad0f9'),
  tass('.namespace is one, .segment, .weak and .page are none', `
-       inx
s1      .segment
-       dey
        .endm
        s1
        bne -
n1      .namespace
-       dey
        .endn
        bne -
        .weak
-       iny
        .endweak
        bne -
        .page
-       iny
        .endp
        bne -
`, 'e888d0fd88d0fac8d0fdc8d0fd'),
];

/** numbers that look like chance, the same for the same seed */
export function chance(seed: number): (n: number) => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return n => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s % n; };
}

/** A source with labels, branches and blocks put together by chance: `skip` leaves out branches (by their number), those
 *  that the assembler finds no label for. */
export function randomLabels(seed: number, lang: LabelLang, skip: ReadonlySet<number> = new Set()): { text: string; branches: { line: number; ref: string; macro: boolean }[] } {
  const rnd = chance(seed), pick = <T>(a: readonly T[]): T => a[rnd(a.length)], out: string[] = [], branches: { line: number; ref: string; macro: boolean }[] = [], T = lang === '64tass';
  let id = 0, count = 0;
  const branch = (macro: boolean) => {
    const ref = T ? pick(['-', '-', '--', '+', '+', '++', '---', 'a', 'b', '_x']) : pick(['!-', '!-', '!--', '!+', '!+', '!++', '!---', '!q-', '!q+', '!q--', 'a', 'b']);
    const text = `${pick(['bne', 'beq', 'bcc', 'jmp'])} ${ref}`;
    if (skip.has(count++)) return 'nop';
    branches.push({ line: out.length + 1, ref, macro });
    return text;
  };
  const code = (macro: boolean) => (rnd(2) ? branch(macro) : pick(['nop', 'inx', 'lda #1', 'sta $0400,x']));
  /** one block's lines; `names`: those it has labels of already */
  const block = (n: number, depth: number, macro: boolean) => {
    const names = new Set<string>();
    for (let i = 0; i < n; i++) {
      const k = rnd(100);
      if (k < 34) {
        const l = T ? pick(['-', '-', '+', '+', 'a', 'b', '_x']) : pick(['!:', '!:', '!:', '!q:', 'a:', 'b:']);
        if (/^[a_]|^b/.test(l)) {
          // (64tass: a name twice in a namespace is an error, and so is a `_x` twice after the same label)
          if (names.has(l)) { out.push(`        ${pick(['nop', 'iny'])}`); continue; }
          names.add(l);
          if (T && l !== '_x') names.delete('_x');
        }
        // (one alone has its code on the next line: every label's place is known by the line after it)
        if (rnd(3)) out.push(`${l.padEnd(8)}${code(macro)}`); else { out.push(l); out.push(`        ${code(macro)}`); }
      } else if (k < 84 || depth > 2) out.push(`        ${code(macro)}`);
      else if (T) {
        const what = depth ? 1 + rnd(6) : rnd(7), name = `s${id++}`;
        // (a macro is written before what calls it, and called right after; none in a block)
        if (what === 0) { out.push(`${name.padEnd(8)}.macro`); block(2 + rnd(5), depth + 1, true); out.push('        .endm', `        #${name}`); continue; }
        // (the names in these are the ones around them: none in them, so that none is there twice)
        const [open, close] = [['.block', '.bend'], ['.block', '.bend'], ['.if 1', '.fi'], [`.logical $${(0x3000 + id * 0x100).toString(16)}`, '.here'], ['.if 0', '.fi'], ['.block', '.bend']][what - 1];
        out.push(`${(what === 1 || what === 2 || what === 6 ? name : '').padEnd(8)}${open}`);
        if (open === '.block') block(2 + rnd(7), depth + 1, macro);
        else for (let q = 1 + rnd(5); q > 0; q--) out.push(rnd(2) ? `${pick(['-', '+']).padEnd(8)}${code(macro)}` : `        ${code(macro)}`);
        out.push(`        ${close}`);
      } else {
        // (a macro in a scope is an error)
        const what = depth ? 1 + rnd(8) : rnd(9), name = `s${id++}`;
        if (what === 0) { out.push(`.macro ${name}() {`); block(2 + rnd(5), depth + 1, true); out.push('}', `        ${name}()`); continue; }
        if (what === 1) { out.push(`        { ${code(macro)}; !: ${code(macro)}; !q: nop }`); continue; }
        if (what === 2) {
          out.push('        .if (false) {'); block(1 + rnd(4), depth + 1, macro); out.push('        } else {'); block(1 + rnd(5), depth + 1, macro); out.push('        }');
          continue;
        }
        if (what === 3) { out.push(`.pseudopc $${(0x3000 + id * 0x100).toString(16)} {`); for (let q = 1 + rnd(5); q > 0; q--) out.push(rnd(2) ? `!:      ${code(macro)}` : `        ${code(macro)}`); out.push('}'); continue; }
        out.push(what < 6 ? '        {' : what === 6 ? `${name}: {` : what === 7 ? '        .if (true) {' : '        .for (var i=0; i<2; i++) {');
        block(2 + rnd(7), depth + 1, macro);
        out.push('        }');
      }
    }
  };
  block(12 + rnd(24), 0, false);
  return { text: `${T ? '        ' : ''}* = $1000\n${out.join('\n')}\n`, branches: branches.map(b => ({ ...b, line: b.line + 1 })) };
}

/** randomLabels' source without the branches the assembler finds no label for, or that are too far from it; `lost`: the
 *  ones without a label that are alone on their line, as they were in it */
export function wholeLabels(seed: number, lang: LabelLang): { text: string; lost: { text: string; line: number; ref: string }[] } {
  const skip = new Set<number>(), lost: { text: string; line: number; ref: string }[] = [];
  for (let round = 0; round < 40; round++) {
    const { text, branches } = randomLabels(seed, lang, skip), c = checkAsm({ 'm.asm': text }, 'm.asm', lang), bad = new Set(c.problems.map(p => p.line));
    if (!bad.size) return { text, lost };
    // (by their numbers among all: those left out before are counted too)
    const numbers: number[] = [];
    for (let n = 0, k = 0; k < branches.length; n++) if (!skip.has(n)) { numbers.push(n); k++; }
    let more = false;
    branches.forEach((b, i) => { if (bad.has(b.line)) { more = true; skip.add(numbers[i]); if (branches.filter(x => x.line === b.line).length === 1 && c.problems.some(p => p.line === b.line && /symbol/i.test(p.msg))) lost.push({ text, line: b.line, ref: b.ref }); } });
    if (!more) throw new Error(`seed ${seed}: ${c.problems[0].line}: ${c.problems[0].msg}\n${text}`);
  }
  throw new Error(`seed ${seed}: does not assemble`);
}

const NAMES: string[] = [];
for (const o of OPC) NAMES[o.op] = o.mn.toLowerCase();

/** Every jump of a source against the program it makes: `right` go to the label asmFlow says; `wrong` do not; `silent`:
 *  those it says no label for, with the line they go to; `guessed`: those it says it only guesses, and how many of them
 *  are right; `unused`: in code that is not assembled. */
export function jumpsAgainst(text: string, lang: LabelLang): { right: number; wrong: string[]; silent: { line: number; ref: string; to: number }[]; guessed: { all: number; right: number }; unused: number } {
  const c = checkAsm({ 'm.asm': text }, 'm.asm', lang), m = c.asm, lines = text.split('\n'), flow = asmFlow(lines, lang);
  /** the addresses each line writes to: its own, and a macro's lines in it */
  const own = new Map<number, Addr[]>(), inMacro = new Map<number, Addr[]>();
  const put = (w: Map<number, Addr[]>, l: number, a: Addr) => { const x = w.get(l); if (x) x.push(a); else w.set(l, [a]); };
  for (let a = 0; a < 0x10000; a++) if (m.starts[a] && m.written[a]) { const l = m.macroLines?.[a]; if (l) put(inMacro, l, a); if (m.lines[a]) put(own, m.lines[a], a); }
  /** the first line from `l` on that writes something */
  const next = (l: number) => { while (l <= lines.length && !own.has(l) && !inMacro.has(l)) l++; return l; };
  const out = { right: 0, wrong: [] as string[], silent: [] as { line: number; ref: string; to: number }[], guessed: { all: 0, right: 0 }, unused: 0 }, seen = new Map<string, number>();
  for (const j of flow.jumps) {
    const key = `${j.line} ${j.mn}`, k = seen.get(key) ?? 0, from = inMacro.get(j.line) ?? own.get(j.line) ?? [];
    seen.set(key, k + 1);
    const a = from.filter(x => NAMES[m.mem[x]] === j.mn)[k];
    if (a == null) { out.unused++; continue; }
    let t = j.mn === 'jmp' ? m.mem[a + 1] | (m.mem[a + 2] << 8) : branchTarget(m.mem, a);
    // (code that runs somewhere else than where it is: the first such block that has the place)
    const b = j.mn === 'jmp' && !m.written[t] ? m.moved?.find(x => t >= x.run && t < x.run + x.len && (a >= x.at && a < x.at + x.len)) ?? m.moved?.find(x => t >= x.run && t < x.run + x.len) : undefined;
    if (b) t = b.at + t - b.run;
    const to = asmMacroAt(c, t)?.line ?? asmLineAt(c, t)?.line ?? 0;
    if (!j.to) { out.silent.push({ line: j.line, ref: j.ref, to }); continue; }
    // (a label with nothing after it that writes: the end of the program)
    const good = next(j.to.line) === to || (to === 0 && next(j.to.line) > lines.length);
    if (j.maybe) { out.guessed.all++; if (good) out.guessed.right++; } else if (good) out.right++;
    else out.wrong.push(`${j.line}: ${j.mn} ${j.ref} to ${j.to.name} on ${j.to.line}, the program to ${to} ($${t.toString(16)})`);
  }
  return out;
}
