/**
 * Is what was typed the name that was asked for? Letters and digits only, any capitals: "macbook pro 6",
 * "MacBook Pro 6" and "MacBookPro6" are the same name. A person typing a name to confirm an act is not being
 * tested on spaces. Pure, tested; `TypeToConfirm` uses it. Staged here until it moves into PearKit.
 */
const plain = (s: string | null | undefined) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

export function sameName(typed: string | null | undefined, name: string | null | undefined) {
  const want = plain(name);
  return want.length > 0 && plain(typed) === want;
}

/** How far along: nothing typed, on the way (what is typed starts the name), or off it. */
export function typedSoFar(typed: string | null | undefined, name: string | null | undefined): 'empty' | 'same' | 'on the way' | 'different' {
  const t = plain(typed);
  if (!t) return 'empty';
  if (sameName(typed, name)) return 'same';
  return plain(name).startsWith(t) ? 'on the way' : 'different';
}
