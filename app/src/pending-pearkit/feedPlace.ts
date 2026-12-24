/**
 * Where a conversation stands in its window: the one rule (Guy, 2026-12-24: "the chat shoots way up the message
 * history when I go in and out of the text field ... we need one universal function for going back and forth and the
 * position of the message feed in relation to the text field should be perfectly consistent").
 *
 * The place is one number, `fromEnd`: how far the bottom edge of what is seen is from the end of the conversation.
 * 0 is the newest message against the writing field. Only two things change it: the person's own scroll, and
 * `settleFeed` below, asked after every change of size. `feedTop` turns it back into a scroll offset. Nothing else
 * moves the list.
 *
 *  - The window changes (the keyboard comes or goes, the dock slides, a pane is resized), or what lies over the
 *    bottom of the list changes (the writing field grows by a line): `fromEnd` stays. What sat against the field
 *    still sits against it.
 *  - The conversation grows or shrinks while the person is at its end (within `AT_END_PX`): they stay at the end.
 *  - It grows above what they read (older messages put in front): `fromEnd` stays, so nothing they see moves.
 *  - It grows below what they read (a new message, the line that says who is at work): `fromEnd` grows by as much,
 *    so nothing they see moves.
 *  - It changes somewhere the list cannot know (a picture arriving above): where the browser left the list is the
 *    place, since a browser that holds what is read in place does it better than a guess.
 *
 * No React here. Staged for PearKit's Chat (its MessageList kept four separate numbers, heard of each change late,
 * and counted a window that grew twice: once by the browser, once by itself).
 */

/** What the list measures of itself, in px. */
export interface FeedSizes {
  /** The height of the window the conversation scrolls in. */
  box: number;
  /** The whole height of what scrolls, the room left for `inset` included. */
  content: number;
  /** How much of the bottom of the window something lying over it covers (a writing field); the list ends with as much room. */
  inset: number;
}

/** Why the sizes changed, when the list knows. */
export interface FeedWhy {
  /** The change is above what the person reads: older messages were put in front. */
  above?: boolean;
  /** Go to the end whatever the place was: the person's own message was posted. */
  toEnd?: boolean;
}

/** How close to the end (px) counts as being at it: there, a growing conversation takes the person along. */
export const AT_END_PX = 40;

/** The scroll offset that puts the bottom edge `fromEnd` from the end. Never past either end. */
export function feedTop(fromEnd: number, s: FeedSizes): number {
  return Math.max(0, s.content - s.box - Math.max(0, fromEnd));
}

/** How far the bottom edge is from the end at the scroll offset `top`. */
export function feedFromEnd(top: number, s: FeedSizes): number {
  return Math.max(0, s.content - s.box - top);
}

/** How much the conversation itself grew between two measures: the room left for what lies over it is not counted. */
export function feedGrowth(was: FeedSizes, now: FeedSizes): number {
  return now.content - now.inset - (was.content - was.inset);
}

/**
 * The place after a change of size. `was` is what the list measured before (null: it was not on the page, or never
 * measured: the place it had is the place it gets back). `now.top`: the scroll offset the list was found at.
 */
export function settleFeed(fromEnd: number, was: FeedSizes | null, now: FeedSizes & { top?: number }, why: FeedWhy = {}): number {
  if (why.toEnd) return 0;
  if (!was) return Math.max(0, fromEnd);
  const grew = feedGrowth(was, now);
  // a conversation shorter than its window fills it: its height follows the window's, which is no growth
  const filled = was.content <= was.box && now.content <= now.box;
  if (!grew || filled || why.above) return Math.max(0, fromEnd);
  if (fromEnd <= AT_END_PX) return 0;
  // only the conversation changed: the list is where the person reads (a browser may have held their line in place)
  if (now.top !== undefined && now.box === was.box && now.inset === was.inset) return feedFromEnd(now.top, now);
  return Math.max(0, fromEnd + grew);
}

/** Whether a person at `fromEnd` is at the end of the conversation. */
export const feedAtEnd = (fromEnd: number): boolean => fromEnd <= AT_END_PX;
