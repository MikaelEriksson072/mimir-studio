/* Python for the tests: Pyodide (the build of CPython 3.15 the app runs) loaded once in Node and handed to core. */
import { loadPyodide } from 'pyodide';
import { pythonGlobals, setPython, type PythonRuntime } from '../../src';

let loading: Promise<PythonRuntime> | null = null;
/** Python loaded and handed over (setPython): Python scripts run after this. */
export function loadPython(): Promise<PythonRuntime> {
  loading ??= loadPyodide({ jsglobals: pythonGlobals() }).then(py => { setPython(py as unknown as PythonRuntime); return py as unknown as PythonRuntime; });
  return loading;
}
