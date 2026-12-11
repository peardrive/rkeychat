/**
 * What the block under a message says about a space link, and what a press on it does (Guy, 2026-12-11: a link
 * "should show up as ... a block, where you actually pull the information from it to show like what it is ... And if
 * it's a room invite link, it will ask you, do you want to join this room or a space?").
 *
 * The daemon reads the link without using it (`POST /api/link/read`, `Login.describe`). A link holds very little:
 * its kind, and for another app's space its name. An invitation never says which project it is for (its space is a
 * throwaway), so the block says who posted it and how long it is good for; the project's name is there only on the
 * device that made the invitation, or after this device has knocked with it.
 */
import type { LinkCard } from '../pending-pearkit/LinkBlock';
import type { LinkInfo } from '../types';

/** An invitation can be used for an hour (docs/links.md, "The rule"). */
export const INVITATION_LASTS = 60 * 60_000;

export interface LinkSeen {
  /** Who posted the message. */
  author: string;
  /** The person using the app posted it. */
  mine: boolean;
  /** When it was posted. */
  ts: number;
  now: number;
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** What a press on the block does: nothing, or ask before knocking / answering. */
export type LinkPress = 'join' | 'answer' | null;

export function linkPress(info: LinkInfo | undefined, seen: LinkSeen): LinkPress {
  if (!info) return null;
  if (info.kind === 'device') return info.knock ? null : 'answer';
  if (info.kind !== 'room') return null;
  if (info.mine || seen.mine || info.knock) return null;
  return seen.now - seen.ts < INVITATION_LASTS ? 'join' : null;
}

export function linkCard(info: LinkInfo | undefined, seen: LinkSeen): LinkCard {
  if (!info) return { icon: 'link', title: 'pearcore link', subtitle: 'Reading it…' };
  const from = seen.mine ? 'You posted it.' : `From ${seen.author}.`;
  switch (info.kind) {
    case 'room': {
      if (info.mine) {
        const title = info.room ? `Invitation to ${info.room}` : 'Invitation to a project';
        if (info.used) return { icon: 'link', title, subtitle: 'You made it. It has been used: an invitation is good once.' };
        if ((info.expires ?? 0) <= seen.now) return { icon: 'link', title, subtitle: 'You made it. It has run out: an invitation lasts an hour.' };
        return { icon: 'link', title, subtitle: `You made it. Good once, until ${clock(info.expires!)}.` };
      }
      if (info.knock) {
        const title = info.knock.roomName ? `Invitation to ${info.knock.roomName}` : 'Invitation to a project';
        if (info.knock.status === 'joined') return { icon: 'link', title, subtitle: 'You used it, and you are in.' };
        if (info.knock.status === 'refused') return { icon: 'link', title, subtitle: `You used it. ${info.knock.reason ? `The answer: ${info.knock.reason}.` : 'The owner said no.'}` };
        return { icon: 'link', title, subtitle: 'You knocked. It waits under Home until the owner lets you in.' };
      }
      const title = 'Invitation to a project';
      if (seen.mine) return { icon: 'link', title, subtitle: 'You posted it. Good once, for an hour after it was made.' };
      if (seen.now - seen.ts >= INVITATION_LASTS) return { icon: 'link', title, subtitle: `${from} It has run out: an invitation lasts an hour. Ask for a new one.` };
      return { icon: 'link', title, subtitle: `${from} Good once, for an hour after it was made.`, action: 'Join' };
    }
    case 'device':
      if (info.knock) return { icon: 'scan-barcode', title: "A new device's sign-in code", subtitle: 'You answered it. Look under Home (Needs you).' };
      return { icon: 'scan-barcode', title: "A new device's sign-in code", subtitle: `${from} It asks to be signed in to your account: answer only if that device is yours.`, action: 'Answer' };
    case 'login':
      // the old direction (the account's device made the link): said, never used from a conversation
      return { icon: 'scan-barcode', title: 'A sign-in link from an older rKeyChat', subtitle: `${from} It would sign a device in to the account that made it. rKeyChat does not use it from a conversation.` };
    case 'space':
      return { icon: 'folder', title: info.name ? `Space: ${info.name}` : 'A pearcore space', subtitle: `${from} A space from another app. rKeyChat cannot open it yet.` };
    default:
      return { icon: 'link', title: 'A link rKeyChat cannot read', subtitle: 'It starts like a pearcore link and is not a whole one.' };
  }
}

/** The words of the question before a press does anything. */
export function linkAsk(press: Exclude<LinkPress, null>, author: string): { title: string; description: string; confirm: string } {
  if (press === 'join')
    return {
      title: 'Join this project?',
      description: `${author} posted an invitation. This device knocks with it, and the project's owner is asked to let you in. It waits under Home until they answer. An invitation is good once: whoever uses it first has used it.`,
      confirm: 'Join',
    };
  return {
    title: "Answer this device's code?",
    description: `${author} posted a device's sign-in code. Answering starts signing that device in to your account. Nothing is granted yet: you compare the keys and say yes or no under Home (Needs you). Do it only if that device is yours.`,
    confirm: 'Answer',
  };
}
