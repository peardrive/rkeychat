/**
 * The words for a knock this device made (components/Invitations.tsx, WaitingKnocks): where it is for, and how it
 * stands. A knock waits until the owner answers, across restarts, or until the person stops asking.
 */
import type { Knock, LoginAsk } from '../types';

/** "Anjou › Memo by Anjou › General", as much of it as the owner's device said; before that, "an invitation". */
export function knockWhere(k: Pick<Knock, 'org' | 'roomName' | 'convTitle' | 'action'>): string {
  if (k.action === 'login') return 'Logging in this device';
  const parts = [k.org, k.roomName, k.convTitle].filter((x): x is string => !!x && !!x.trim());
  return parts.length ? parts.join(' › ') : 'An invitation';
}

/** The line under it. */
export function knockLine(k: Pick<Knock, 'status' | 'reason' | 'from' | 'joined' | 'roomName'>): string {
  if (k.status === 'joined') return `You're in${k.joined.length ? `: ${k.joined.join(', ')}` : ''}.`;
  if (k.status === 'refused') return k.reason ? `Not let in: ${k.reason}.` : 'Not let in.';
  return k.from ? `Waiting for ${k.from} to let you in. It keeps asking while the app is open.` : 'Looking for the owner. It keeps asking while the app is open.';
}

/** The owner's card: from which device, to join what (a title's own question mark is not followed by a stop). */
export function knockAskLine(a: Pick<LoginAsk, 'deviceName' | 'room' | 'convTitle'>): string {
  const where = a.convTitle && a.room ? `${a.room} › ${a.convTitle}` : a.room ?? 'this project';
  return `From ${a.deviceName}, to join ${where}${/[.?!]$/.test(where) ? '' : '.'} Compare the device name with what they tell you.`;
}
