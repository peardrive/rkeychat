/**
 * The arithmetic of a row that slides under a finger (SwipeRow), apart from the component so it can be tested
 * without a page.
 */

/** How far a finger must travel sideways before the row follows it, and how much more sideways than down. */
export const SWIPE_SLOP = 10;

/**
 * Where a row rests when the finger lifts: open (−width) or closed (0). It opens past a third of the way, or on a
 * quick flick left; a flick right closes it wherever it is.
 */
export function swipeRest(offset: number, width: number, velocity = 0): number {
  if (velocity < -0.35) return -width;
  if (velocity > 0.35) return 0;
  return offset < -width / 3 ? -width : 0;
}

/** The row's offset for a finger `dx` from where it started, from a rest of `base`: never past its actions, never right of closed. */
export const swipeOffset = (base: number, dx: number, width: number) => Math.max(-width, Math.min(0, base + dx));
