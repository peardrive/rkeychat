/**
 * The rule that keeps the line being written in sight (Guy, 2026-12-24: "the line I'm actively typing on is always
 * sitting at the bottom of the text box area completely visible. Only when I explicitly scroll should it go behind the
 * bottom bar and the fade transition area").
 *
 * The field's buttons float over its bottom and the words fade out above them, so the bottom of the box is not the
 * bottom of what can be read: a browser brings the cursor to the edge of the box, which is behind the buttons.
 * `caretShift` says how far the words have to move for the cursor's line to stand wholly in the clear part. No React
 * and no page here.
 */
export interface CaretLine {
  /** The top of the cursor's line, counted from the top of the field as it is seen (its scroll taken off). */
  y: number;
  /** The height of one line. */
  line: number;
  /** The field's height as drawn. */
  height: number;
  /** The clear part starts this far under the field's top. */
  top: number;
  /** The clear part ends this far over the field's bottom (the buttons and the fade). */
  bottom: number;
}

/** How far to scroll (down is positive) so the cursor's line is wholly in the clear part; 0 when it already is. */
export function caretShift({ y, line, height, top, bottom }: CaretLine): number {
  const floor = height - bottom;
  // a field with no room for one clear line (it is still growing): the line's bottom wins
  if (y + line > floor + 0.5) return y + line - floor;
  if (y < top - 0.5) return y - top;
  return 0;
}
