/**
 * The home feed: what needs you and what happened, built client-side from the daemon's pushes.
 */
import type { LoginAsk, Proposal } from '../types';

export type FeedKind = 'approval' | 'mention' | 'done' | 'error' | 'conversation' | 'project' | 'file' | 'publish';

export type FeedItem = {
  id: string;
  kind: FeedKind;
  ts: number;
  title: string;
  text?: string;
  /** Who did it (a seat, a person, a device). */
  who?: string;
  whoAgent?: boolean;
  /** The breadcrumb: organization › project › conversation. */
  where?: { org?: string; project: string; conversation?: string };
  topic?: string;
  conv?: string;
  unread: boolean;
  ask?: LoginAsk;
  /** An agent's ask for a permission: where the card is, and the ask's id (answered with /api/asks/answer). */
  permission?: { topic: string; conv: string; id: string; tool: string; what: string; expires: number; always?: string | null };
  /** One of the owner's devices proposed deleting a space: answered here when this device holds it, withdrawn where it was asked. */
  proposal?: Proposal;
};

/** The feed line of a proposal: an approval on the device that can do it, a waiting line on the one that asked. */
export function proposalFeedItem(p: Proposal, org?: string): FeedItem {
  const what = `deleting ${p.room}${p.files ? ' and its files' : ''}`;
  return {
    id: `proposal:${p.id}`,
    kind: p.canApprove ? 'approval' : 'project',
    ts: p.ts,
    title: p.canApprove ? `proposed ${what}` : `Waiting for ${p.home ?? 'the device that holds it'}: ${what}`,
    text: p.canApprove ? 'Nothing is deleted until you approve it here.' : 'Asked from this device. Approve it on the device that holds the space.',
    who: p.canApprove ? (p.device ?? p.by) : undefined,
    where: { org, project: p.room },
    topic: p.topic,
    unread: p.canApprove,
    proposal: p,
  };
}

/** The feed with exactly the open proposals in it: settled ones leave, new ones arrive, known ones keep their read mark. */
export function withProposals(feed: FeedItem[], proposals: Proposal[], orgOf: (topic: string) => string | undefined = () => undefined): FeedItem[] {
  const open = new Set(proposals.map((p) => `proposal:${p.id}`));
  let next = feed.filter((f) => !f.proposal || open.has(f.id));
  for (const p of proposals) {
    if (next.some((f) => f.id === `proposal:${p.id}`)) continue;
    next = pushFeed(next, proposalFeedItem(p, orgOf(p.topic)));
  }
  return next.length === feed.length && next.every((f, i) => f === feed[i]) ? feed : next;
}

export const FEED_MAX = 200;

/** Newest first, at most FEED_MAX, one item per id (a repeat replaces the old one in place of the newest). */
export function pushFeed(feed: FeedItem[], item: FeedItem): FeedItem[] {
  const rest = feed.filter((x) => x.id !== item.id);
  return [item, ...rest].slice(0, FEED_MAX);
}

export const feedUnread = (feed: FeedItem[]) => feed.filter((x) => x.unread).length;

/** `@name` anywhere in the text, as a word. */
export function mentions(text: string, name: string | null | undefined): boolean {
  if (!name) return false;
  const re = new RegExp(`(^|[^\\w])@${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i');
  return re.test(text ?? '');
}
