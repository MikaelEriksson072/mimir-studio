/* A C64 Ultimate on the network (spec 13.2i): the window's requests made into calls to the device. The address and
 * the network password are the app's settings, never the window's to give, except for `info` and `find`, which
 * Settings uses to try an address before it is saved. The device's web server sends no CORS headers (and the
 * window's content policy lets it ask no other host), so every call goes from here. Nothing is thrown: a call that
 * did not go through answers with why, in words. */
import { findUltimates, Ultimate, UltimateError } from '@mimir/core/node';
import type { ToolchainSettings } from '@mimir/core';
import type { UltimateRequest, UltimateResult } from '../../shared/ipc';

export async function ultimateCall(req: UltimateRequest, settings: ToolchainSettings): Promise<UltimateResult> {
  try {
    if (req.op === 'find') return { ok: true, found: await findUltimates(1500, settings.ultimateHost.trim() ? [settings.ultimateHost.trim().replace(/^https?:\/\//i, '').replace(/[:/].*$/, '')] : []) };
    const u = req.op === 'info' && req.host != null
      ? new Ultimate({ host: req.host, password: req.password ?? '' })
      : new Ultimate({ host: settings.ultimateHost, password: settings.ultimatePassword });
    switch (req.op) {
      case 'info': {
        const info = await u.info();
        return { ok: true, at: u.shown, info, drives: await u.drives().catch(() => []) };
      }
      case 'machine': await u.machine(req.cmd); return { ok: true, at: u.shown };
      case 'start': return { ok: true, at: u.shown, did: await u.start(req.start) };
      case 'play': if (req.kind === 'sid') await u.playSid(req.file, req.song); else await u.playMod(req.file); return { ok: true, at: u.shown };
      case 'mount': await u.mount(req.drive, req.image, req.type, req.mode); return { ok: true, at: u.shown, drives: await u.drives().catch(() => []) };
      case 'drive':
        if (req.cmd === 'eject') await u.eject(req.drive); else await u.drive(req.drive, req.cmd);
        return { ok: true, at: u.shown, drives: await u.drives().catch(() => []) };
      case 'read': return { ok: true, at: u.shown, bytes: await u.readRange(req.from, req.to, req.pause !== false) };
      case 'write': {
        for (const p of req.parts) await u.writeMem(p.address, p.bytes);
        return { ok: true, at: u.shown };
      }
      case 'type': return { ok: true, at: u.shown, typed: await u.type(req.text) };
    }
  } catch (e) {
    if (e instanceof UltimateError) return { ok: false, kind: e.kind, error: e.message };
    return { ok: false, kind: 'answer', error: e instanceof Error ? e.message : String(e) };
  }
}
