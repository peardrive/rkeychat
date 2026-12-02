/**
 * An invitation: the one thing a person is ever given to send to someone else (docs/links.md).
 *
 * It is a link, `pearcore://…`, made on the owner's device for one room, good once and for an hour, and nobody is
 * let in until the owner approves the device that used it. The project's page makes one on a press; it never shows
 * anything that is not such a link.
 */
import type { Invitation } from '../types';

/** A link, whatever its prefix: `word://` and then something. Nothing else is ever shown as an invitation. */
export const isInvitationLink = (s: unknown): s is string => typeof s === 'string' && /^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(s);

/** What the daemon answered, as an invitation; null when it is not one (no link, no end, already over). */
export function readInvitation(r: unknown, now = Date.now()): Invitation | null {
  const o = r as Partial<Invitation> | null;
  if (!o || !isInvitationLink(o.code) || typeof o.topic !== 'string' || !o.topic) return null;
  if (typeof o.expires !== 'number' || o.expires <= now) return null;
  return { code: o.code, topic: o.topic, expires: o.expires, room: o.room ?? null, action: o.action === 'login' ? 'login' : 'room' };
}

/** How long it is still good for, rounded up, never less than a minute while it lives; 0 when it is over. */
export function minutesLeft(inv: Pick<Invitation, 'expires'> | null, now = Date.now()): number {
  if (!inv || inv.expires <= now) return 0;
  return Math.max(1, Math.ceil((inv.expires - now) / 60_000));
}

/** The line under the link. `knocking`: a device has used it and waits for the owner's answer. */
export function invitationLine(inv: Invitation | null, { now = Date.now(), knocking = false }: { now?: number; knocking?: boolean } = {}): string {
  const m = minutesLeft(inv, now);
  if (!m) return '';
  if (knocking) return 'A device has used it and is waiting: approve or decline it under Activity.';
  const left = m >= 60 ? 'an hour' : m === 1 ? 'a minute' : `${m} minutes`;
  return `Good once, for ${left}. Send it to one person; you approve their device when it knocks.`;
}
