import { describe, expect, it } from 'vitest';
import type { FeedItem } from './feed';
import { needsYou } from './home';

const item = (id: string, kind: string, unread = true): FeedItem => ({ id, kind, ts: 0, title: id, unread } as unknown as FeedItem);

describe("Home: the notifications are what needs you (2026-12-07)", () => {
  it('unread asks and mentions, in the feed\'s order; read ones and the rest of the feed stay out', () => {
    const feed = [item('a', 'approval'), item('m', 'mention'), item('d', 'done'), item('m2', 'mention', false), item('n', 'project')];
    expect(needsYou(feed).map((f) => f.id)).toEqual(['a', 'm']);
  });
});
