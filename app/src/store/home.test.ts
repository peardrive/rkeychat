import { describe, expect, it } from 'vitest';
import type { FeedItem } from './feed';
import { needsYou, notificationsOf } from './home';

const item = (id: string, kind: string, unread = true): FeedItem => ({ id, kind, ts: 0, title: id, unread } as unknown as FeedItem);

describe('Home: notifications (Activity folded into Home, 2026-12-07)', () => {
  const feed = [item('a', 'approval'), item('m', 'mention'), item('d', 'done'), item('m2', 'mention', false), item('n', 'project')];
  it('leaves out what "Needs you" already shows, keeps the rest in order', () => {
    expect(needsYou(feed).map((f) => f.id)).toEqual(['a', 'm']);
    expect(notificationsOf(feed).items.map((f) => f.id)).toEqual(['d', 'm2', 'n']);
  });
  it('shows the first n and counts the rest', () => {
    expect(notificationsOf(feed, 2)).toMatchObject({ more: 1 });
    expect(notificationsOf(feed, 2).items.map((f) => f.id)).toEqual(['d', 'm2']);
    expect(notificationsOf(feed, null).more).toBe(0);
  });
});
