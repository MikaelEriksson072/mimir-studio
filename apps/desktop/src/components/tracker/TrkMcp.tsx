/* The MCP terminal at the right in SidTracker (lib/tracker-mcp.ts): one talks to the AI client there while the song it
 * makes is seen, heard and changed by hand. */
import React, { useEffect, useRef, type ReactNode } from 'react';
import { setPref, trk, useTracker } from '../../store/tracker';
import { focusTerminal, useTerm } from '../../lib/terminal';
import { MCP_REST_MIN, MCP_WIDTH_MIN, useTrkMcp } from '../../lib/tracker-mcp';
import { Splitter } from '../Splitter';

export function TrkMcp({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), own = useTracker(s => s.sizes.mcp);
  useEffect(() => {
    const el = box.current!, seen = new ResizeObserver(() => { const width = el.offsetWidth, rest = el.parentElement!.clientWidth - width, was = useTrkMcp.getState(); if (width !== was.width || rest !== was.rest) useTrkMcp.setState({ width, rest }); });
    seen.observe(el); seen.observe(el.parentElement!);
    // (with nothing running in it yet there is nothing to type to: the client that starts takes the keys itself)
    if (useTrkMcp.getState().asked && useTerm.getState().state === 'running') focusTerminal();
    useTrkMcp.setState({ asked: false });
    return () => seen.disconnect();
  }, []);
  const size = (d: number) => {
    const el = box.current!, most = el.parentElement!.clientWidth - MCP_REST_MIN;
    setPref('sizes', { ...trk().sizes, mcp: Math.max(MCP_WIDTH_MIN, Math.min(most, el.offsetWidth - d)) });
  };
  const reset = () => { const { mcp: _, ...sizes } = trk().sizes; setPref('sizes', sizes); };
  return (
    <>
      <Splitter dir="v" className="trk-mcp-split" label="The width of the MCP terminal" title="Drag: the width of the terminal (double-click: as it was)" onDrag={size} onReset={reset} />
      <div className="trk-mcp" ref={box} style={own ? { width: own } : undefined}>{children}</div>
    </>
  );
}
