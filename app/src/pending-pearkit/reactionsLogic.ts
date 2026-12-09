/**
 * Staged here until rKeyChat moves to PearKit develop: the rules of PearKit's emoji-reaction tool (its branch
 * feat/emoji-reactions, `reactionsLogic.ts`, 2026-12-09), the part rKeyChat uses: which emoji fill the pill and where
 * the pill goes. No screen in here, so it is tested without React Native.
 *
 * Two things differ from PearKit's, to settle at the move:
 * - the heart is sent as the heart. PearKit sends it as '+' (the old "like"); a copy of rKeyChat already on a
 *   phone would show that as a plus sign.
 * - the pill may be asked to open below its button (`prefer`). Under a message, above would cover the words being
 *   answered (the owner, 2026-12-09: "maybe in this case it makes sense for it to pop out below it").
 */

/** The heart as it is shown and, here, sent. */
export const HEART = '❤️'; // emoji-ok: reaction content

/** The standard set, in order: heart, laughing, thinking, fire, thumbs up, thumbs down, surprised, sad. */
export const REACTION_SET: readonly string[] = [HEART, '😂', '🤔', '🔥', '👍', '👎', '😮', '😢']; // emoji-ok: reaction content

/** How many emoji the pill holds, at most. */
export const PILL_MAX = 8;

const HEARTS = new Set(['+', HEART, '❤']); // emoji-ok: reaction content

/** Whether `c` is the heart, in any of its spellings ('+' is PearDrive's like). */
export function isHeart(c: string): boolean {
  return HEARTS.has(c);
}

/**
 * The pill: the person's own most recent or most used first (the app keeps them), then the standard set to fill it,
 * each emoji once, any heart as the one heart, `max` long (6 to 8).
 */
export function pillReactions(recent: readonly string[] = [], max = PILL_MAX): string[] {
  const size = Math.min(PILL_MAX, Math.max(6, Math.floor(max) || PILL_MAX));
  const out: string[] = [];
  for (const c of [...recent, ...REACTION_SET]) {
    if (typeof c !== 'string' || !c.trim()) continue;
    const key = isHeart(c.trim()) ? HEART : c.trim();
    if (!out.includes(key)) out.push(key);
    if (out.length >= size) break;
  }
  return out;
}

/** A rectangle in window coordinates. */
export interface ReactionAnchor {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const BOX_EDGE = 8;
export const BOX_GAP = 8;

/**
 * Where the pill goes: centred on the button, on the side asked for (above, as a rule), on the other side when
 * there is no room there, kept inside the window.
 */
export function boxPlace(
  anchor: ReactionAnchor,
  size: { width: number; height: number },
  screen: { width: number; height: number },
  prefer: 'above' | 'below' = 'above',
): { left: number; top: number; above: boolean } {
  const centre = anchor.x + anchor.width / 2 - size.width / 2;
  const left = Math.round(Math.max(BOX_EDGE, Math.min(screen.width - size.width - BOX_EDGE, centre)));
  const upTop = anchor.y - size.height - BOX_GAP;
  const downTop = anchor.y + anchor.height + BOX_GAP;
  const roomAbove = upTop >= BOX_EDGE;
  const roomBelow = downTop + size.height <= screen.height - BOX_EDGE;
  const above = prefer === 'above' ? roomAbove || !roomBelow : !roomBelow && roomAbove;
  const top = above ? upTop : Math.min(downTop, screen.height - size.height - BOX_EDGE);
  return { left, top: Math.round(Math.max(BOX_EDGE, top)), above };
}

/** The pill's width for `count` emoji, with or without the "more" button at its end. */
export const PILL_CELL = 34;
export const PILL_PAD = 5;
export const PILL_GAP = 2;
export function pillSize(count: number, more: boolean): { width: number; height: number } {
  return {
    width: PILL_PAD * 2 + count * PILL_CELL + Math.max(0, count - 1) * PILL_GAP + (more ? PILL_GAP + 30 : 0) + 2,
    height: PILL_PAD * 2 + PILL_CELL + 2,
  };
}
