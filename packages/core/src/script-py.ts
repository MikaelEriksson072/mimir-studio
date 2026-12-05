/* =====================================================================
 * User scripts in Python (spec 10.3, UserScript.code 'py'): the same job as a script in JavaScript (script-js.ts), and
 * the same things given: mem, addr, pad, cpu, the disk, Sindri, Brokkr, the blocks, the debugger and the rest, every
 * one of them. The script is a Python module, run once, top to bottom, with those things as names it has from the
 * start (and as the module `mimir`, for `import mimir` and `from mimir import mem, addr`).
 *
 * Python is CPython 3.15 built for WebAssembly (Pyodide, PYODIDE_VERSION): it runs inside Mimir, in the scripts'
 * worker, with Python's standard library (struct, re, itertools, zlib, hashlib, json, …) and nothing installed on the
 * computer. Core does not load it: the one that runs scripts does (the worker in the app, a test in Node) and hands
 * it over with setPython; a run without it ends with an error that says so.
 *
 * What a script is given is JavaScript's own values; PY_PRELUDE (Python, below) puts each in a Python value that
 * behaves as Python's do:
 *
 *   mem, pad("pad1"), a file's bytes     bytes of Mimir's: mem[a] a number, mem[a:b] a copy as Python's `bytes`,
 *                                        mem[a] = v and mem[a:b] = data write them (a value is taken & 0xff, as a
 *                                        store on the C64 is); len, in, ==, iteration, find, index, count, hex,
 *                                        decode, bytes(mem), and JavaScript's own (subarray for a view, fill, set,
 *                                        indexOf)
 *   disk.files, blocks.all, …            lists of Mimir's: indexed, sliced and looped over as Python's, with
 *                                        JavaScript's methods too (map, filter, find)
 *   disk, cpu, a file, a block, …        things of Mimir's: members with a dot, or as a key (file["name"]); a name
 *                                        is JavaScript's (setWord, breakAt) or Python's way of writing it (set_word,
 *                                        break_at); a word of Python's takes a _ (live.continue_())
 *   cpu.call("name", a=1, x=2)           what is given by name is the call's last argument, { a: 1, x: 2 }; a dict
 *                                        is the same ({"a": 1}); bytes, lists and dicts go in as JavaScript's
 *                                        Uint8Array, array and object; a function (a def, a lambda) as a function,
 *                                        called with no more values than it takes
 *   null, undefined                      None
 *   an error of Mimir's                  a Python one: NameError (a name that is not the program's), ValueError (a
 *                                        value out of range), TypeError, RuntimeError
 *   print(...)                           Python's own, a line under Last run each
 *   str(thing), print(thing), f"{thing}" a thing of Mimir's that says what it is (a debug session, a check, a disk
 *                                        made, a cartridge: JavaScript's String(thing)) says it; any other is
 *                                        written as JavaScript's print writes it, which is what repr(thing) always is
 *   hex                                  Python's own ("0x1a2b"); Mimir's "$1a2b" is mimir.hex(value, digits)
 *   py(value)                            a value of Mimir's as plain Python, all the way down: bytes, list, dict
 *   return at the top                    ends the run there; a script that is called (scripts.call) gives what it
 *                                        returns, so one that ends with `return {"crc": crc}` is a library
 *
 * Settings are the lines at the left edge that give a name in capitals one value (`KEY = 0x77  # the key byte`,
 * script-params.ts). Nothing is checked before it runs but its scratchpads: a syntax error is said by the run, with
 * its line. An error that ends the run is said with the line of the script it came from.
 * ===================================================================== */
import { checkJs as _checked, runCode, type JsExtras, type ScriptEngine } from './script-js';
import type { ScriptEnv, ScriptRun } from './script';
import type { UserScript } from './types';
import { h2 } from './util/hex';

/** the Python a script is written in, and the build of it that Mimir runs (the npm package `pyodide`) */
export const PYTHON_VERSION = '3.15';
export const PYODIDE_VERSION = '315.0.0-alpha.3';
/** the files of the package that are loaded, for the one that ships them: the loader's module, the interpreter, the
 *  standard library and the list of packages */
export const PYODIDE_FILES = ['pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'] as const;

/** Python as it is loaded (Pyodide's API: what is used of it here) */
export interface PythonRuntime {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  runPython(code: string, options?: { globals?: any; filename?: string }): any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  toPy(value: unknown): any;
  version?: string;
}

/** what a script's `import js` gives in place of the worker's (or Node's) globals: nothing of them. Give it to
 *  loadPyodide as `jsglobals` */
export const pythonGlobals = (): Record<string, unknown> => ({ Object, Array });

let loaded: PythonRuntime | null = null;
/** Python, loaded by the one that runs scripts (null: it is not loaded any more) */
export function setPython(py: PythonRuntime | null): void { loaded = py; }
/** whether a Python script can run here */
export const pythonLoaded = (): boolean => !!loaded;

export const PY_PRELUDE = String.raw`# Mimir's side of a Python script's run (packages/core/src/script-py.ts): what the script is given is JavaScript's
# (the same things a JavaScript script has), and here each is put in a Python value that behaves as Python's do.
import ast, builtins, io, keyword, operator, sys, types
from pyodide.ffi import JsException, JsProxy, create_proxy, jsnull, to_js

_PLAIN = (int, float, str, bool, type(None))
_ERRORS = {'RangeError': ValueError, 'ReferenceError': NameError, 'TypeError': TypeError, 'SyntaxError': ValueError}
_tools = None      # JavaScript's helpers: get, has, set, keys, kind, show, text, object, u8
_proxies = []      # the Python functions JavaScript was handed in this run
_state = None      # the run going on: what its scripts are given


def _pyerr(e):
    """a JavaScript error as the Python one a script expects"""
    return _ERRORS.get(getattr(e, 'name', ''), RuntimeError)(getattr(e, 'message', None) or str(e))


def _jsname(name):
    """a Python name as JavaScript has it: set_word is setWord, continue_ is continue (a name in capitals, a setting, is left)"""
    if name.endswith('_') and keyword.iskeyword(name[:-1]):
        return name[:-1]
    if '_' in name.strip('_') and not name.isupper():
        head, *rest = name.split('_')
        return head + ''.join(p[:1].upper() + p[1:] for p in rest)
    return name


def _get(raw, name):
    try:
        v = _tools.get(raw, name)
        if v is not None or _tools.has(raw, name):
            return v
        alt = _jsname(name)
        if alt != name and _tools.has(raw, alt):
            return _tools.get(raw, alt)
    except JsException as e:
        raise _pyerr(e) from None
    raise AttributeError(f'it has no "{name}"' + _members(raw))


def _members(raw):
    try:
        names = [str(k) for k in _tools.keys(raw)]
    except Exception:
        return ''
    return f' (it has {", ".join(names[:40])}{" ..." if len(names) > 40 else ""})' if names else ''


def wrap(v):
    """a value from JavaScript as Python has it"""
    if v is jsnull:
        return None
    if not isinstance(v, JsProxy):
        return v
    kind = _tools.kind(v)
    if kind == 1:
        return Fn(v)
    if kind == 2:
        return Bytes(v)
    if kind == 3:
        return List(v)
    return Obj(v)


def _callback(fn):
    """a Python function for JavaScript to call: it is given Python's values, and no more of them than it takes"""
    most = None
    code = getattr(fn, '__code__', None)
    if code is not None and not code.co_flags & 0x04:
        most = code.co_argcount - (1 if getattr(fn, '__self__', None) is not None else 0)

    def call(*a):
        if most is not None and len(a) > most:
            a = a[:most]
        return unwrap(fn(*[wrap(x) for x in a]))
    p = create_proxy(call)
    _proxies.append(p)
    return p


def _options(d):
    return _tools.object(to_js([[str(k), unwrap(x)] for k, x in d.items()], depth=2))


def unwrap(v):
    """a Python value as JavaScript takes it: bytes are a Uint8Array, a list an array, a dict an object, a function a function"""
    if isinstance(v, _PLAIN):
        return v
    if isinstance(v, _Js):
        return v._js
    if isinstance(v, (bytes, bytearray, memoryview)):
        return _tools.u8(to_js(v))
    if isinstance(v, dict):
        return _options(v)
    if isinstance(v, (list, tuple, set, frozenset, range)):
        return to_js([unwrap(x) for x in v], depth=1)
    if isinstance(v, JsProxy):
        return v
    if callable(v):
        return _callback(v)
    return v


def py(v):
    """a value of Mimir's as plain Python: bytes, lists and dicts all the way down (a copy)"""
    if isinstance(v, Bytes):
        return bytes(v)
    if isinstance(v, List):
        return [py(x) for x in v]
    if isinstance(v, Fn):
        return v
    if isinstance(v, Obj):
        return {str(k): py(v[str(k)]) for k in _tools.keys(v._js)}
    if isinstance(v, (list, tuple)):
        return [py(x) for x in v]
    if isinstance(v, dict):
        return {k: py(x) for k, x in v.items()}
    return v


class _Js:
    __slots__ = ('_js',)

    def __init__(self, raw):
        object.__setattr__(self, '_js', raw)

    def __getattr__(self, name):
        if name.startswith('__') and name.endswith('__'):
            raise AttributeError(name)
        return wrap(_get(self._js, name))

    def __setattr__(self, name, value):
        raw = self._js
        try:
            alt = _jsname(name)
            _tools.set(raw, alt if alt != name and not _tools.has(raw, name) and _tools.has(raw, alt) else name, unwrap(value))
        except JsException as e:
            raise _pyerr(e) from None

    def __eq__(self, other):
        return isinstance(other, _Js) and self._js.js_id == other._js.js_id

    def __ne__(self, other):
        return not self.__eq__(other)

    def __hash__(self):
        return hash(self._js.js_id)

    def __str__(self):
        return str(_tools.text(self._js))

    def __repr__(self):
        return str(_tools.show(self._js))

    def __dir__(self):
        return [str(k) for k in _tools.keys(self._js)]


class Obj(_Js):
    """a thing of Mimir's: its members with a dot (disk.name) or as a key (disk["name"])"""
    __slots__ = ()

    def __getitem__(self, key):
        raw = self._js
        try:
            if isinstance(key, str):
                if _tools.has(raw, key):
                    return wrap(_tools.get(raw, key))
                if _tools.kind(raw) == 4:
                    return wrap(raw.get(key))
                raise KeyError(key)
            return wrap(raw.get(unwrap(key))) if _tools.kind(raw) == 4 else wrap(_tools.get(raw, key))
        except JsException as e:
            raise _pyerr(e) from None

    def __setitem__(self, key, value):
        try:
            _tools.set(self._js, key, unwrap(value))
        except JsException as e:
            raise _pyerr(e) from None

    def __contains__(self, key):
        return bool(_tools.has(self._js, key))

    def __iter__(self):
        raw = self._js
        if _tools.kind(raw) >= 4:
            return (wrap(x) for x in raw)
        return iter([str(k) for k in _tools.keys(raw)])


class Fn(Obj):
    """a function of Mimir's: called with Python's values; what is given by name (a=1) is its last argument's { a: 1 }"""
    __slots__ = ()

    def __call__(self, *args, **kw):
        try:
            a = [unwrap(x) for x in args]
            if kw:
                a.append(_options({_jsname(k): x for k, x in kw.items()}))
            r = self._js(*a)
        except JsException as e:
            raise _pyerr(e) from None
        return wrap(r)


class List(_Js):
    """a list of Mimir's (a JavaScript array): read as a Python list, with JavaScript's methods too (map, filter, find)"""
    __slots__ = ()

    def __len__(self):
        return self._js.length

    def __getitem__(self, i):
        raw = self._js
        n = raw.length
        if isinstance(i, slice):
            return [wrap(raw[k]) for k in range(*i.indices(n))]
        if i < 0:
            i += n
        if i < 0 or i >= n:
            raise IndexError(f'index {i} is outside the list (it has {n})')
        return wrap(raw[i])

    def __setitem__(self, i, value):
        raw = self._js
        n = raw.length
        if i < 0:
            i += n
        if i < 0 or i >= n:
            raise IndexError(f'index {i} is outside the list (it has {n})')
        raw[i] = unwrap(value)

    def __iter__(self):
        raw = self._js
        for k in range(raw.length):
            yield wrap(raw[k])

    def __contains__(self, x):
        return any(y == x for y in self)

    def __eq__(self, other):
        if isinstance(other, _Js):
            return self._js.js_id == other._js.js_id or (isinstance(other, List) and list(self) == list(other))
        return isinstance(other, (list, tuple)) and list(self) == list(other)

    __hash__ = _Js.__hash__

    def __add__(self, other):
        return list(self) + list(other)

    def __radd__(self, other):
        return list(other) + list(self)

    def append(self, x):
        self._js.push(unwrap(x))

    def extend(self, xs):
        for x in xs:
            self._js.push(unwrap(x))

    def index(self, x):
        for k, y in enumerate(self):
            if y == x:
                return k
        raise ValueError('it is not in the list')

    def count(self, x):
        return sum(1 for y in self if y == x)


def _bytes_of(v, what):
    if isinstance(v, Bytes):
        return v._js.to_bytes()
    if isinstance(v, (bytes, bytearray, memoryview)):
        return bytes(v)
    if isinstance(v, int):
        return bytes([v & 0xff])
    try:
        return bytes(int(x) & 0xff for x in v)
    except TypeError:
        raise TypeError(f'{what}: bytes are wanted (bytes, a list of numbers, or bytes of Mimir\'s)') from None


class Bytes(_Js):
    """bytes of Mimir's (a Uint8Array): mem, a scratchpad, a file. mem[a] is a number, mem[a:b] a copy as Python's bytes;
    mem[a] = v and mem[a:b] = data write them. A value is taken & 0xff, as a store on the C64."""
    __slots__ = ('_n',)

    def __init__(self, raw):
        object.__setattr__(self, '_js', raw)
        object.__setattr__(self, '_n', raw.length)

    def __len__(self):
        return self._n

    def __getitem__(self, i):
        if type(i) is not int:
            if isinstance(i, slice):
                start, stop, step = i.indices(self._n)
                if step == 1:
                    return self._js.subarray(start, max(start, stop)).to_bytes()
                return self._js.to_bytes()[i]
            i = operator.index(i)
        n = self._n
        if i < 0:
            i += n
        if i < 0 or i >= n:
            raise IndexError(f'index {i} is outside the bytes (there are {n})')
        return self._js[i]

    def __setitem__(self, i, value):
        if not isinstance(i, slice):
            i = operator.index(i)
            n = self._n
            if i < 0:
                i += n
            if i < 0 or i >= n:
                raise IndexError(f'index {i} is outside the bytes (there are {n})')
            self._js[i] = int(value) & 0xff
            return
        where = range(*i.indices(self._n))
        data = _bytes_of(value, 'mem[a:b] = data')
        if len(data) != len(where):
            raise ValueError(f'{len(data)} byte{"" if len(data) == 1 else "s"} do not go into the {len(where)} of the slice: memory does not change its size')
        if where.step == 1:
            if data:
                self._js.set(_tools.u8(to_js(data)), where.start)
        else:
            raw = self._js
            for k, b in zip(where, data):
                raw[k] = b

    def __iter__(self):
        return iter(self._js.to_bytes())

    def __bytes__(self):
        return self._js.to_bytes()

    def __buffer__(self, flags):
        return memoryview(self._js.to_bytes())

    def __contains__(self, x):
        return (bytes([x & 0xff]) if isinstance(x, int) else _bytes_of(x, 'in')) in self._js.to_bytes()

    def __eq__(self, other):
        if isinstance(other, Bytes):
            return self._js.js_id == other._js.js_id or self._js.to_bytes() == other._js.to_bytes()
        if isinstance(other, (bytes, bytearray, memoryview)):
            return self._js.to_bytes() == bytes(other)
        if isinstance(other, (list, tuple)):
            return list(self._js.to_bytes()) == list(other)
        return False

    __hash__ = _Js.__hash__

    def __add__(self, other):
        return self._js.to_bytes() + _bytes_of(other, '+')

    def __radd__(self, other):
        return _bytes_of(other, '+') + self._js.to_bytes()

    def __repr__(self):
        return f'<{self._n} bytes: {self}>'

    def tobytes(self):
        return self._js.to_bytes()

    def tolist(self):
        return list(self._js.to_bytes())

    def hex(self, *a):
        return self._js.to_bytes().hex(*a)

    def decode(self, *a, **kw):
        return self._js.to_bytes().decode(*a, **kw)

    def find(self, sub, *a):
        if callable(sub) and not isinstance(sub, Bytes):
            return wrap(self._js.find(unwrap(sub)))
        return self._js.to_bytes().find(sub if isinstance(sub, int) else _bytes_of(sub, 'find'), *a)

    def rfind(self, sub, *a):
        return self._js.to_bytes().rfind(sub if isinstance(sub, int) else _bytes_of(sub, 'rfind'), *a)

    def index(self, sub, *a):
        return self._js.to_bytes().index(sub if isinstance(sub, int) else _bytes_of(sub, 'index'), *a)

    def count(self, sub, *a):
        return self._js.to_bytes().count(sub if isinstance(sub, int) else _bytes_of(sub, 'count'), *a)

    def startswith(self, sub, *a):
        return self._js.to_bytes().startswith(_bytes_of(sub, 'startswith'), *a)

    def endswith(self, sub, *a):
        return self._js.to_bytes().endswith(_bytes_of(sub, 'endswith'), *a)


class _Return(BaseException):
    """a return at the script's top: the run ends there, with what it gives (a script that is called is a library)"""

    def __init__(self, value=None):
        self.value = value


class _TopReturn(ast.NodeTransformer):
    def visit_FunctionDef(self, node):
        return node
    visit_AsyncFunctionDef = visit_Lambda = visit_ClassDef = visit_FunctionDef

    def visit_Return(self, node):
        call = ast.Call(func=ast.Name(id='__mimir_return__', ctx=ast.Load()), args=[node.value] if node.value else [], keywords=[])
        return ast.fix_missing_locations(ast.copy_location(ast.Raise(exc=call, cause=None), node))


class _Out:
    """print's lines, each said to Mimir as it ends (emit None: what is written is dropped)"""

    def __init__(self, emit):
        self.emit, self.buf = emit, ''

    def write(self, s):
        if self.emit is None:
            return len(s)
        self.buf += str(s)
        while '\n' in self.buf:
            line, self.buf = self.buf.split('\n', 1)
            self.emit(line)
        return len(s)

    def flush(self):
        pass

    def end(self):
        if self.buf:
            self.emit(self.buf)
            self.buf = ''

    def isatty(self):
        return False


def _exec(source, filename, ns):
    tree = ast.parse(source, filename, 'exec')
    if 'return' in source:
        tree = _TopReturn().visit(tree)
    ns['__mimir_return__'] = _Return
    try:
        exec(compile(tree, filename, 'exec'), ns)
    except _Return as r:
        return r.value
    except SystemExit as e:
        if e.code not in (None, 0):
            raise RuntimeError(f'the script ended with exit({e.code!r})') from None
    return None


def _line(e, filename):
    line = None
    tb = e.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == filename:
            line = tb.tb_lineno
        tb = tb.tb_next
    if line is None and isinstance(e, SyntaxError) and e.filename == filename:
        line = e.lineno
    return line


def _message(e):
    text = e.msg if isinstance(e, SyntaxError) and e.msg else str(e)
    inside = getattr(e, '_mimir_in', '')
    return f'{type(e).__name__}: {inside}{text}' if text or inside else type(e).__name__


def run(given, source, tools, after=None):
    """Run a script's code with what Mimir gives it, and then after() (what is done in the windows the code left open is
    handled there, by the script's functions). Gives None, or the error that ended it: { msg, line }."""
    global _tools, _state
    _tools = tools
    base = {'__name__': '__main__', '__builtins__': builtins}
    for k in tools.keys(given):
        k = str(k)
        if k not in ('print', 'hex'):
            base[k] = wrap(tools.get(given, k))
    base['set_word'] = base.get('setWord')
    base['py'] = py
    mod = types.ModuleType('mimir')
    mod.__dict__.update({k: v for k, v in base.items() if not k.startswith('__')})
    mod.hex = wrap(tools.get(given, 'hex'))
    mod.print = print
    mod.__doc__ = 'What Mimir gives a script: mem, addr, pad, cpu, ... (the same as the names the script has without it), and mimir.hex(value, digits) for "$1a2b".'
    base['mimir'] = mod
    sys.modules['mimir'] = mod
    _state = base
    out = _Out(tools.get(given, 'print'))
    old = sys.stdout, sys.stderr, sys.stdin
    # (stderr is dropped: Python writes there the traceback of every error a function of the script's raised while
    # Mimir called it, also of one the script catches; an error that ends the run is said with its line. And there is
    # nobody to type: input() has nothing to read, an EOFError)
    sys.stdout, sys.stderr, sys.stdin = out, _Out(None), io.StringIO('')
    error = None
    try:
        _exec(source, '<script>', dict(base))
        if after is not None:
            after()
    except BaseException as e:
        line = _line(e, '<script>')
        error = {'msg': _message(e)}
        if line:
            error['line'] = line
    finally:
        out.end()
        sys.stdout, sys.stderr, sys.stdin = old
        _state = None
        for p in _proxies:
            try:
                p.destroy()
            except Exception:
                pass
        _proxies.clear()
        sys.modules.pop('mimir', None)
    return _options(error) if error else None


def call(name, source):
    """Another Python script's code run in this run (scripts.call): what it returns at its top is given back."""
    filename = f'<script "{name}">'
    try:
        return _exec(source, filename, dict(_state))
    except Exception as e:
        if not getattr(e, '_mimir_in', ''):
            line = _line(e, filename)
            e._mimir_in = f'in the script "{name}"{f" (line {line})" if line else ""}: '
        raise
`;

interface Entry {
  run(given: unknown, source: string, tools: unknown, after: () => void): { msg: string; line?: number } | null | undefined;
  call(name: string, source: string): unknown;
}
const entries = new WeakMap<object, Entry>();
/** the prelude's run and call in a Python that is loaded (read once into a namespace of its own) */
function entryOf(py: PythonRuntime): Entry {
  let e = entries.get(py);
  if (!e) {
    const ns = py.toPy({});
    py.runPython(PY_PRELUDE, { globals: ns, filename: '<mimir>' });
    e = { run: ns.get('run'), call: ns.get('call') };
    entries.set(py, e);
  }
  return e;
}

/** what the prelude does in JavaScript: a member read (a function with the thing it is of), asked for and set, the
 *  members a thing has, what kind of value it is (1 a function, 2 bytes, 3 a list, 4 a Map, 5 another thing to loop
 *  over, 0 any other), and a value as print writes it */
const shown = (show: (v: unknown) => string) => (v: unknown): string => {
  if (typeof v === 'function') return `<function ${v.name.replace(/^bound /, '') || 'of Mimir\'s'}>`;
  try { return show(v); } catch { return v instanceof Uint8Array ? Array.from(v.subarray(0, 64), b => h2(b)).join(' ') : String(v); }
};
const toolsFor = (show: (v: unknown) => string) => ({
  get: (o: Record<PropertyKey, unknown> | null | undefined, k: PropertyKey): unknown => { const v = o == null ? undefined : o[k]; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(o) : v; },
  has: (o: unknown, k: PropertyKey): boolean => o != null && k in Object(o),
  set: (o: Record<PropertyKey, unknown>, k: PropertyKey, v: unknown): void => { o[k] = v; },
  keys: (o: object): string[] => {
    const out = new Set(Object.keys(o));
    for (let p = Object.getPrototypeOf(o) as object | null; p && p !== Object.prototype && p !== Function.prototype && p !== Array.prototype; p = Object.getPrototypeOf(p) as object | null)
      for (const k of Object.getOwnPropertyNames(p)) if (k !== 'constructor') out.add(k);
    return [...out];
  },
  kind: (v: unknown): number => (typeof v === 'function' ? 1 : v instanceof Uint8Array ? 2 : Array.isArray(v) || (ArrayBuffer.isView(v) && !(v instanceof DataView)) ? 3
    : v instanceof Map ? 4 : v != null && typeof (v as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function' ? 5 : 0),
  show: shown(show),
  // (str(thing): a thing that says what it is, with a toString of its own (a session, a check, a disk), says it;
  // any other is as print writes it)
  text: (v: unknown): string => {
    if (typeof v === 'object' && v !== null && !Array.isArray(v) && !ArrayBuffer.isView(v) && typeof (v as { toString?: unknown }).toString === 'function' && v.toString !== Object.prototype.toString) {
      try { return String(v); } catch { /* as print writes it */ }
    }
    return shown(show)(v);
  },
  object: (pairs: Iterable<readonly [PropertyKey, unknown]>): Record<PropertyKey, unknown> => Object.fromEntries(pairs) as Record<PropertyKey, unknown>,
  u8: (v: ArrayBufferView): Uint8Array => (v instanceof Uint8Array ? v : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)),
});

/** Python's engine in a Python that is loaded: the script is a module, run by the prelude; it calls Python scripts,
 *  and JavaScript ones (their code run as JavaScript's engine runs it, with what this run is given). */
export function pythonEngine(py: PythonRuntime): ScriptEngine {
  return {
    code: 'py', calls: ['py', 'js'],
    run(given, source, show, after) {
      const e = entryOf(py).run(given, source, toolsFor(show), after);
      return e ? { msg: String(e.msg), ...(e.line ? { line: Number(e.line) } : {}) } : undefined;
    },
    call: (name, source, code, js) => (code === 'js' ? js(name, source) : entryOf(py).call(name, source)),
  };
}

/** the engine of a run where Python is not loaded: the run ends at once, with why */
const NO_PYTHON: ScriptEngine = {
  code: 'py', calls: [],
  run: () => ({ msg: `Python is not loaded here: a Python script runs where Python ${PYTHON_VERSION} (Pyodide ${PYODIDE_VERSION}) has been loaded and handed over (setPython)` }),
  call: () => { throw new Error('Python is not loaded here'); },
};

/** A Python script checked: as a JavaScript one, its scratchpads are all there is to check before it runs. */
export const checkPy = _checked;

/**
 * Run a Python script to its end, in `py` (the Python handed over with setPython when left out), given what a
 * JavaScript script is given. A run that raises ends with 'error', what was raised and its line; what it changed
 * until then is still its result.
 */
export function runPy(env: ScriptEnv, script: Pick<UserScript, 'source' | 'pads' | 'init'>, extras: JsExtras = {}, py: PythonRuntime | null = loaded): ScriptRun {
  return runCode(env, script, extras, py ? pythonEngine(py) : NO_PYTHON);
}
