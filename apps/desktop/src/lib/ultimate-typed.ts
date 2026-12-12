/* What is typed in the C64 Ultimate window's address and byte fields (spec 13.2i): no window, no store, so that
 * the unit tests read it. */
/** an address as typed: `$c000`, `c000`, `0xc000` hex; `49152` with a `+` or `#` before it, or five digits, decimal */
export function typedAddress(t: string): number | null {
  const s = t.trim().toLowerCase();
  let v: number;
  if (/^[+#]\d{1,5}$/.test(s)) v = parseInt(s.slice(1), 10);
  else if (/^(\$|0x)?[0-9a-f]{1,4}$/.test(s)) v = parseInt(s.replace(/^(\$|0x)/, ''), 16);
  else if (/^\d{5}$/.test(s)) v = parseInt(s, 10);
  else return null;
  return v >= 0 && v <= 0xffff ? v : null;
}

/** bytes as typed: hex pairs with or without spaces, commas or `$` between them (`a9 00 8d 20 d0`, `$a9,$00`) */
export function typedBytes(t: string): Uint8Array | null {
  const s = t.replace(/[\s,$]|0x/gi, '');
  if (!s || s.length % 2 || !/^[0-9a-f]+$/i.test(s)) return null;
  return Uint8Array.from(s.match(/../g)!.map(x => parseInt(x, 16)));
}
