/* The MCP terminal at the right in Paint (lib/paint-mcp.ts): one talks to the AI client there while what it draws is seen, and
 * changed by hand. */
import React, { useEffect, useRef, type ReactNode } from 'react';
import { paint, setPaint, usePaint } from '../../store/paint';
import { MCP_REST_MIN, MCP_WIDTH_MIN, usePntMcp } from '../../lib/paint-mcp';
import { focusTerminal, useTerm } from '../../lib/terminal';
import { Splitter } from '../Splitter';

export function PntMcp({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), own = usePaint(s => s.parts.mcp);
  useEffect(() => {
    // (the app's messages stand beside it, and not over the line that is typed in: paint.css)
    const el = box.current!, html = document.documentElement, seen = new ResizeObserver(() => { const room = el.parentElement!.clientWidth; html.style.setProperty('--pnt-mcp', `${el.offsetWidth}px`); if (room !== usePntMcp.getState().room) usePntMcp.setState({ room }); });
    html.classList.add('pnt-mcp-on');
    seen.observe(el); seen.observe(el.parentElement!);
    // (with nothing running in it yet there is nothing to type to: the client that starts takes the keys itself)
    if (usePntMcp.getState().asked && useTerm.getState().state === 'running') focusTerminal();
    usePntMcp.setState({ asked: false });
    return () => { seen.disconnect(); html.classList.remove('pnt-mcp-on'); html.style.removeProperty('--pnt-mcp'); };
  }, []);
  const size = (d: number): void => { const el = box.current!, most = el.parentElement!.clientWidth - MCP_REST_MIN; setPaint({ parts: { ...paint().parts, mcp: Math.max(MCP_WIDTH_MIN, Math.min(most, el.offsetWidth - d)) } }); };
  const reset = (): void => { const { mcp: _, ...parts } = paint().parts; setPaint({ parts }); };
  return (
    <>
      <Splitter dir="v" className="pnt-mcp-split" label="The width of the MCP terminal" title="Drag: the width of the terminal. Double-click: as it was" onDrag={size} onReset={reset} />
      <div className="pnt-mcp" ref={box} style={own ? { width: own } : undefined}>{children}</div>
    </>
  );
}
