/**
 * A key as a person can compare it: its start and its end, with the middle left out.
 *
 * Heard 2026-12-11, at the step where an account's key is replaced: "this is at least one of the scenarios where I
 * should actually see part of the key ... four or eight items at the start of the key, and then a dot, dot, dot,
 * and four or eight items at the end, or maybe six characters."
 *
 * Both ends, because a key made to look like another is cheap to match at one end and costly at both.
 * Pure, tested; `KeyText` draws it. Staged here until it moves into PearKit.
 */
export interface KeyEnds {
  /** The first characters. The whole key when it is too short to leave anything out. */
  start: string;
  /** The last characters. '' when the whole key is in `start`. */
  end: string;
}

/** The part after the kind of key ("bip340:", "ed25519:"), with no spaces. */
export const keyBody = (ref: string | null | undefined) => String(ref ?? '').trim().replace(/^[a-z0-9]+:/i, '').replace(/\s+/g, '');

/** `n` characters from each end. A key of `2n + 2` characters or fewer is given whole: nothing worth leaving out. */
export function keyEnds(ref: string | null | undefined, n = 6): KeyEnds {
  const body = keyBody(ref);
  const each = Math.max(2, Math.floor(n));
  if (body.length <= each * 2 + 2) return { start: body, end: '' };
  return { start: body.slice(0, each), end: body.slice(-each) };
}

/** The same in one line of text: "9c41d0…c3e81f". */
export function keyShort(ref: string | null | undefined, n = 6) {
  const { start, end } = keyEnds(ref, n);
  return end ? `${start}…${end}` : start;
}

/** A short code as it is read aloud: pairs of digits. "410793" is "41 07 93". */
export const codePairs = (code: string | null | undefined) => (String(code ?? '').replace(/\D/g, '').match(/\d{1,2}/g) ?? []).join(' ');
