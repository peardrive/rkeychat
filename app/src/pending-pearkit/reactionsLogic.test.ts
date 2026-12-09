import { describe, expect, it } from 'vitest';
import { BOX_EDGE, HEART, PILL_MAX, REACTION_SET, boxPlace, isHeart, pillReactions, pillSize } from './reactionsLogic';

describe('the pill of emoji', () => {
  it('with nothing used yet: the standard set, the heart first', () => {
    expect(pillReactions()).toEqual([...REACTION_SET]);
    expect(pillReactions()[0]).toBe(HEART);
  });

  it("the person's own come first, the standard set fills the rest, each emoji once", () => {
    const pill = pillReactions(['🎉', '👍', '🚀']);
    expect(pill.slice(0, 3)).toEqual(['🎉', '👍', '🚀']);
    expect(pill).toHaveLength(PILL_MAX);
    expect(pill.filter((c) => c === '👍')).toHaveLength(1);
  });

  it('a heart in any spelling is the one heart, and it is sent as the heart', () => {
    expect(pillReactions(['+', '❤', HEART]).filter(isHeart)).toEqual([HEART]);
  });

  it('holds 6 to 8, whatever is asked', () => {
    expect(pillReactions([], 3)).toHaveLength(6);
    expect(pillReactions([], 6)).toHaveLength(6);
    expect(pillReactions([], 40)).toHaveLength(8);
  });

  it('skips what is not an emoji at all', () => {
    expect(pillReactions(['', '  ', undefined as unknown as string, '🎉'])[0]).toBe('🎉');
  });
});

describe('where the pill goes', () => {
  const screen = { width: 390, height: 800 };
  const size = pillSize(8, true);

  it('fits a phone with eight emoji and the more button', () => {
    expect(size.width).toBeLessThanOrEqual(screen.width - 2 * BOX_EDGE);
  });

  it('below the button when asked, clear of the message above it', () => {
    const anchor = { x: 40, y: 300, width: 24, height: 24 };
    const p = boxPlace(anchor, size, screen, 'below');
    expect(p.above).toBe(false);
    expect(p.top).toBe(300 + 24 + 8);
  });

  it('above it when below would leave the window (the last message, over the composer)', () => {
    const anchor = { x: 40, y: 770, width: 24, height: 24 };
    const p = boxPlace(anchor, size, screen, 'below');
    expect(p.above).toBe(true);
    expect(p.top + size.height).toBeLessThanOrEqual(anchor.y);
  });

  it('above by default, below when there is no room above', () => {
    expect(boxPlace({ x: 40, y: 300, width: 24, height: 24 }, size, screen).above).toBe(true);
    expect(boxPlace({ x: 40, y: 20, width: 24, height: 24 }, size, screen).above).toBe(false);
  });

  it('never leaves the window sideways: a button at either edge', () => {
    const left = boxPlace({ x: 2, y: 300, width: 24, height: 24 }, size, screen, 'below');
    const right = boxPlace({ x: 380, y: 300, width: 24, height: 24 }, size, screen, 'below');
    expect(left.left).toBe(BOX_EDGE);
    expect(right.left + size.width).toBe(screen.width - BOX_EDGE);
  });
});
