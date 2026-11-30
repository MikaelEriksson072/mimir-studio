/* The Assembler's Tests (spec 10.7), a tab of the output under the code: the tests of routines the sources' comments
 * write (@test, @with, @expect: asm-tests.ts), run in Mimir's 6510 after each check that assembles. Each test passed or
 * failed, with its routine's cycles, and for a failed one what was expected and what it got, on its line; Add a test
 * puts one in above the routine at the caret. With none yet, how to write one. */
import type { AsmTestResult } from '@mimir/core';
import { Icon } from '../lib/icons';
import { cx } from '../lib/util';

/** the tests' results, and whether they are of a check before the one now (the program does not assemble now) */
export interface AsmTestsView { results: AsmTestResult[]; stale: boolean }

export function TestsPane({ view, lang, onGo, onAdd }: { view: AsmTestsView | null; lang: '64tass' | 'kickass'; onGo: (file: string, line: number) => void; onAdd: () => void }) {
  const c = lang === '64tass' ? ';' : '//';
  const add = <button className="btn small" onClick={onAdd} title="Put a test in above the routine at the caret: its @test and @expect lines, to fill in"><Icon name="plus" size={12} />Add a test</button>;
  const results = view?.results ?? [];
  if (!results.length) return (
    <section className="scr-pane" aria-label="Tests">
      <div className="scr-pane-bar"><span className="muted small">No tests in the sources yet</span><span className="grow" />{add}</div>
      <div className="scr-pane-body asm-pane-scroll">
        <p className="small asm-out-p">A test calls a routine of the program in Mimir&apos;s 6510 and checks what it did, after each check that assembles. It is written in comments, so nothing of it goes into the program:</p>
        <pre className="asm-out-pre mono small tst-example">{`${c} @test "adds X to A" add A=$10 X=$20 C=0\n${c} @with $fb=$01,$02  ptr:w=table\n${c} @expect A=$30 C=0 $fd=$03 cycles<=20`}</pre>
        <p className="muted small asm-out-p">@test names the routine (a label of the program or an address), with a name in quotes before it if you like, and what to set first: A, X, Y, the flags C Z N V D I (0 or 1), memory ($fb=$01, name+1=…, several bytes $0400=1,2,3, a text &quot;ABC&quot; or scr&quot;ABC&quot; in screen codes, a word ptr:w=$1234). @with sets more. Each @expect line says what must hold when the routine has returned with its RTS, and cycles&lt;=n how long it may take (its JSR not counted). limit=n on the @test line lets it run more instructions than 100,000.</p>
      </div>
    </section>
  );
  const failed = results.filter(r => !r.ok).length, passed = results.length - failed;
  return (
    <section className="scr-pane asm-tests" aria-label="Tests">
      <div className="scr-pane-bar">
        <span className={cx('pill', failed ? 'lo' : 'hi')} role="status">{passed} passed{failed ? ` · ${failed} failed` : ''}</span>
        {view?.stale && <span className="muted small">The program does not assemble now: these are the tests of the last check that did.</span>}
        <span className="grow" />{add}
      </div>
      <div className="scr-pane-body asm-pane-scroll">
        <ul className="tst-list" aria-label="The tests">
          {results.map((r, i) => (
            <li key={i} className={cx('tst', r.ok ? 'ok' : 'bad')}>
              <button className="tst-head" onClick={() => onGo(r.test.file, r.test.line)} title={`Show ${r.test.file} line ${r.test.line}`}>
                <Icon name={r.ok ? 'check' : 'err'} size={13} />
                <span className="tst-name">{r.test.name}</span>
                {r.test.name !== r.test.routine && r.test.routine && <span className="mono muted small">{r.test.routine}</span>}
                <span className="grow" />
                {r.ok || r.cycles ? <span className="mono muted small">{r.cycles.toLocaleString('en-US')} cycles</span> : null}
                <span className="mono muted small">{r.test.file}:{r.test.line}</span>
              </button>
              {!r.ok && <ul className="tst-fails">{r.fails.map((f, k) => (
                <li key={k}><button className="asm-problem-go" onClick={() => onGo(r.test.file, f.line)} title={`Show ${r.test.file} line ${f.line}`}>
                  <span className="asm-problem-at mono">{f.line}</span><span className="asm-problem-msg">{f.msg}</span></button></li>))}</ul>}
            </li>))}
        </ul>
      </div>
    </section>
  );
}
