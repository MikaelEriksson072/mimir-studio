/* The scripts for a Python script (spec 10.3): another script's code run as a library, in Python and in JavaScript,
 * with its settings set and what it returns given back; where an error of a called script is; what a run asks to be
 * added; and what a JavaScript script may call. */
import { beforeAll, describe, expect, it } from 'vitest';
import { runJs, runPy, type ScriptEnv, type ScriptScriptsData, type UserScript } from '../src';
import { fromSource } from './helpers/programs';
import { loadPython } from './helpers/python';

const program = fromSource('p.prg', ['.pc = $0810', 'start: rts', 'data: .byte 1, 2, 3, 4'].join('\n'));
const env: ScriptEnv = { files: [program], names: new Map([['start', 0x0810], ['data', 0x0811]]) };
const py = (lines: string[]): UserScript => ({ id: 's', name: 'main', lang: 'kickass', code: 'py', source: lines.join('\n'), pads: [] });
const PYLIB = ['SCALE = 2      # what each byte is multiplied by', 'LOUD = False', 'ADD_ON = 0', 'def total(a, n):', '    return sum(mem[a:a + n]) * SCALE + ADD_ON', 'print("pylib loaded, scale", SCALE, LOUD)', 'return {"total": total, "scale": SCALE}'].join('\n');
const JSLIB = ['const scale = 2;      // what each byte is multiplied by', 'const sum = (a, n) => { let s = 0; for (let i = 0; i < n; i++) s += mem[a + i]; return s * scale; };', 'const each = (a, n, f) => { for (let i = 0; i < n; i++) f(mem[a + i], i); };', 'print("jslib loaded, scale " + scale);', 'return { sum, scale, each };'].join('\n');
const data = (): ScriptScriptsData => ({ self: 'main', scripts: [
  { name: 'main', lang: 'kickass', code: 'py', source: '# the one that runs' },
  { name: 'pylib', lang: 'kickass', code: 'py', source: PYLIB },
  { name: 'jslib', lang: 'kickass', code: 'js', source: JSLIB },
  { name: 'decrypt', lang: 'kickass', source: '.var key = $5a   // the key\n        rts' },
  { name: 'broken', lang: 'kickass', code: 'py', source: 'x = 1\ndef f():\n    raise ValueError(f"bad {x}")\nf()' },
  { name: 'jsbroken', lang: 'kickass', code: 'js', source: 'const x = 1;\nthrow new RangeError("bad " + x);' },
  { name: 'outer', lang: 'kickass', code: 'py', source: 'print("outer")\nreturn scripts.call("broken")' },
  { name: 'loop', lang: 'kickass', code: 'py', source: 'return scripts.call("loop")' },
], library: [{ name: 'shared', lang: 'kickass', code: 'py', source: 'N = 1   # a number\nreturn N + 1' }] });
const run = (lines: string[], d: ScriptScriptsData | null = data()) => runPy(env, py(lines), { scripts: d });

beforeAll(async () => { await loadPython(); });

describe('scripts in a Python script', () => {
  it('lists the project\'s scripts with their language and their settings', () => {
    const r = run([
      'print(",".join(scripts.names), len(scripts.all), scripts.self.name, scripts.self.code)',
      'l = scripts.find("PYLIB")', 'print(l.name, l.code, l.lines, str(l))',
      'print([(p.name, p.value, p.comment) for p in l.settings], l.setting("SCALE"), l.setting("nothing"))',
      'print(l.with_settings({"SCALE": 5, "LOUD": True}).split("\\n")[:2])',
      'print(any(t.code == "py" for t in scripts.templates), [s.code for s in scripts.library])',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints!.slice(0, 4)).toEqual([
      'main,pylib,jslib,decrypt,broken,jsbroken,outer,loop 8 main py',
      'pylib py 7 pylib (Python, 7 lines)',
      "[('SCALE', '2', 'what each byte is multiplied by'), ('LOUD', 'False', ''), ('ADD_ON', '0', '')] 2 None",
      "['SCALE = 5      # what each byte is multiplied by', 'LOUD = True']",
    ]);
    expect(r.prints![4]).toMatch(/^(True|False) \['py'\]$/);
  });

  it('runs a Python script as a library: the same mem and print, its settings set, what it returns given back', () => {
    const r = run([
      'lib = scripts.use("pylib")', 'print(type(lib).__name__, lib["scale"], lib["total"](addr("data"), 4))',
      'big = scripts.call("pylib", SCALE=10, LOUD=True, ADD_ON=5)', 'print(big["total"](addr("data"), 4), scripts.find("pylib").call({"SCALE": 3})["scale"], scripts.library[0].call())',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['pylib loaded, scale 2 False', 'dict 2 20', 'pylib loaded, scale 10 True', 'pylib loaded, scale 3 False', '105 3 2']);
  });

  it('runs a JavaScript script as a library too, and hands it a Python function', () => {
    const r = run([
      'lib = scripts.call("jslib", scale=3)', 'print(lib.scale, lib.sum(addr("data"), 4))',
      'seen = []', 'lib.each(addr("data"), 4, lambda b, i: seen.append(b * 10 + i))', 'print(seen)',
    ]);
    expect(r.error).toBeUndefined();
    expect(r.prints).toEqual(['jslib loaded, scale 3', '3 30', '[10, 21, 32, 43]']);
  });

  it('says where an error of a called script is, and what cannot be called', () => {
    const a = run(['print(1)', 'scripts.call("broken")']);
    expect(a.error).toEqual({ msg: 'ValueError: in the script "broken" (line 3): bad 1', line: 2 });
    const deep = run(['print(1)', '', 'scripts.call("outer")']);
    expect(deep.error).toEqual({ msg: 'ValueError: in the script "broken" (line 3): bad 1', line: 3 });
    expect(deep.prints).toEqual(['1', 'outer']);
    const j = run(['scripts.call("jsbroken")']);
    expect(j.error).toEqual({ msg: 'ValueError: in the script "jsbroken" (line 2): bad 1', line: 1 });
    const b = run(['for f in (lambda: scripts.call("decrypt"), lambda: scripts.call("nothing"), lambda: scripts.call("pylib", SPEED=1), lambda: scripts.call("loop")):',
      '    try:', '        f()', '    except Exception as e:', '        print(type(e).__name__, e)']);
    expect(b.error).toBeUndefined();
    expect(b.prints![0]).toMatch(/^TypeError scripts\.call: decrypt is written in assembler: a JavaScript or Python script's code can be run here/);
    expect(b.prints![1]).toBe('NameError scripts.call: "nothing" is not a script of the project (it has main, pylib, jslib, decrypt, broken, jsbroken, outer, loop)');
    expect(b.prints![2]).toBe('NameError scripts.call: pylib has no setting SPEED (it has SCALE, LOUD, ADD_ON)');
    expect(b.prints![3]).toMatch(/scripts call scripts 8 deep at most \(does loop call itself\?\)$/);
    // a caught error of a called script leaves the run going
    const c = run(['try:', '    scripts.call("broken")', 'except ValueError as e:', '    print("caught", e)', 'print("on")']);
    expect(c.error).toBeUndefined();
    expect(c.prints).toEqual(['caught bad 1', 'on']);
  });

  it('adds a script in its own language when none is said, and in the one that is', () => {
    const r = run(['scripts.add("helper", "print(1)")', 'scripts.add("helper_js", "print(1);", code="js")', 'scripts.add("helper_asm", "        rts", code="asm")', 'scripts.run("pylib")']);
    expect(r.error).toBeUndefined();
    expect(r.scripts?.map(q => [q.kind, 'name' in q ? q.name : '', 'code' in q ? q.code : undefined])).toEqual([['add', 'helper', 'py'], ['add', 'helper_js', 'js'], ['add', 'helper_asm', undefined], ['run', 'pylib', undefined]]);
  });

  it('is not called from a JavaScript script, which says so', () => {
    const r = runJs(env, { source: 'try { scripts.call("pylib"); } catch (e) { print(e.message); }', pads: [] }, { scripts: data() });
    expect(r.error).toBeUndefined();
    expect(r.prints![0]).toMatch(/^scripts\.call: pylib is written in Python/);
  });
});
