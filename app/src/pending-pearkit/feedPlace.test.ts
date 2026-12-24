import { describe, expect, it } from 'vitest';
import { AT_END_PX, feedAtEnd, feedFromEnd, feedGrowth, feedTop, settleFeed, type FeedSizes } from './feedPlace';

/** A phone: a window of 658 over a conversation of 3845, the writing field covering 80 of the bottom. */
const open: FeedSizes = { box: 658, content: 3845, inset: 80 };
const KEYBOARD = 336;
const typing: FeedSizes = { ...open, box: open.box - KEYBOARD };

/** One change of size as the list lives it: settle, then stand where the rule says. */
function step(fromEnd: number, was: FeedSizes | null, now: FeedSizes, why = {}) {
  const next = settleFeed(fromEnd, was, now, why);
  return { fromEnd: next, top: feedTop(next, now) };
}

describe('where a conversation stands', () => {
  it('the offset and the place are each other turned around', () => {
    for (const fromEnd of [0, 12, 300, 3187]) expect(feedFromEnd(feedTop(fromEnd, open), open)).toBe(fromEnd);
    expect(feedTop(0, open)).toBe(3187);
    expect(feedTop(99999, open)).toBe(0); // never past the top
    expect(feedFromEnd(99999, open)).toBe(0); // never past the end
  });

  it('opens at the end, and comes back to the page where it was', () => {
    expect(step(0, null, open)).toEqual({ fromEnd: 0, top: 3187 });
    expect(step(300, null, open)).toEqual({ fromEnd: 300, top: 2887 });
  });

  it('Guy, 2026-12-24: in and out of the writing field, as often as one likes, and the place is the same', () => {
    for (const start of [0, 11, 300, 1500]) {
      let at = start;
      for (let i = 0; i < 5; i++) {
        at = step(at, open, typing).fromEnd; // the keyboard comes
        expect(at).toBe(start);
        at = step(at, typing, open).fromEnd; // and goes
        expect(at).toBe(start);
      }
    }
  });

  it('the keyboard sliding in over many frames ends where one step ends', () => {
    let was = open;
    let at = 300;
    for (let i = 1; i <= 6; i++) {
      const now = { ...open, box: open.box - (KEYBOARD * i) / 6 };
      at = settleFeed(at, was, now);
      was = now;
    }
    expect(at).toBe(300);
    expect(feedTop(at, was)).toBe(3845 - 322 - 300);
  });

  it('the writing field growing by a line moves the conversation with it', () => {
    const taller = { ...open, inset: 104, content: open.content + 24 };
    expect(feedGrowth(open, taller)).toBe(0);
    expect(step(0, open, taller)).toEqual({ fromEnd: 0, top: 3187 + 24 });
    expect(step(300, open, taller)).toEqual({ fromEnd: 300, top: 2887 + 24 });
  });

  it('a new message at the end takes along the one who is at the end, and only them', () => {
    const more = { ...open, content: open.content + 90 };
    expect(step(0, open, more)).toEqual({ fromEnd: 0, top: 3187 + 90 });
    expect(step(AT_END_PX, open, more).fromEnd).toBe(0);
    // reading further up: what they read stays put
    expect(step(300, open, more)).toEqual({ fromEnd: 390, top: 2887 });
  });

  it('my own message goes to the end from anywhere', () => {
    const more = { ...open, content: open.content + 90 };
    expect(step(1500, open, more, { toEnd: true })).toEqual({ fromEnd: 0, top: 3187 + 90 });
  });

  it('older messages put in front do not move what is read', () => {
    const older = { ...open, content: open.content + 2000 };
    const at = step(2900, open, older, { above: true });
    expect(at.fromEnd).toBe(2900);
    expect(at.top - feedTop(2900, open)).toBe(2000); // the same lines, 2000 further down the scroll
  });

  it('a change the list cannot place: where the browser left the reader is the place', () => {
    const picture = { ...open, content: open.content + 200 };
    // the browser held the line in place by itself (it moved the offset by the picture's height)
    expect(settleFeed(300, open, { ...picture, top: 2887 + 200 })).toBe(300);
    // or it did not: the offset is the same, the reader is 200 further from the end
    expect(settleFeed(300, open, { ...picture, top: 2887 })).toBe(500);
    // at the end one stays at the end whatever the browser did
    expect(settleFeed(0, open, { ...picture, top: 3187 })).toBe(0);
  });

  it('a conversation shorter than its window has one place', () => {
    const short: FeedSizes = { box: 658, content: 658, inset: 80 };
    const shortTyping: FeedSizes = { box: 322, content: 500, inset: 80 }; // it no longer fits
    expect(step(0, short, shortTyping)).toEqual({ fromEnd: 0, top: 178 });
    expect(step(0, shortTyping, short)).toEqual({ fromEnd: 0, top: 0 });
    // one that fits both ways: its height follows the window's, which is nobody's new message
    expect(settleFeed(200, { box: 658, content: 658, inset: 0 }, { box: 600, content: 600, inset: 0 })).toBe(200);
  });

  it('at the end means within a few lines of it', () => {
    expect(feedAtEnd(0)).toBe(true);
    expect(feedAtEnd(AT_END_PX)).toBe(true);
    expect(feedAtEnd(AT_END_PX + 1)).toBe(false);
  });
});
