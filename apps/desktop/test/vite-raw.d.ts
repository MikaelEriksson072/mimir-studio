// A file imported as its text (`?raw`, as Vite and Vitest read it): the tests reach renderer modules that do it
// (lib/guide-pdf.ts, the scripting guide's two files), checked here without the renderer's vite/client types.
declare module '*?raw' {
  const text: string;
  export default text;
}
