import { describe, expect, it } from 'vitest';
import { invitationLine, isInvitationLink, minutesLeft, readInvitation } from './invitation';

const NOW = 1_000_000_000;
const offer = (x: Record<string, unknown> = {}) => ({ code: 'pearcore://3mJr7AoUXx2Wqd', topic: 'ab'.repeat(32), expires: NOW + 60 * 60_000, room: 'PearDrive', action: 'room', name: 'guy', qr: '<svg/>', ...x });

describe('an invitation is a link and nothing else', () => {
  it('takes a link with any prefix', () => {
    expect(isInvitationLink('pearcore://3mJr7AoUXx2Wqd')).toBe(true);
    expect(isInvitationLink('rkeychat://3mJr7AoUXx2Wqd')).toBe(true);
  });

  it('refuses anything that is not a link: a bare code, a name with a colon, nothing', () => {
    // the shape of the room codes shown here until 2026-12-02: a short tag, a dot, base64
    expect(isInvitationLink('abc1.eyJuIjoiUGVhckRyaXZlIn0')).toBe(false);
    expect(isInvitationLink('rkeychat-invite:ab12cd')).toBe(false);
    expect(isInvitationLink('pearcore:// spaced')).toBe(false);
    expect(isInvitationLink('')).toBe(false);
    expect(isInvitationLink(null)).toBe(false);
  });

  it('reads what the daemon answered, and keeps only what the page needs', () => {
    expect(readInvitation(offer(), NOW)).toEqual({ code: 'pearcore://3mJr7AoUXx2Wqd', topic: 'ab'.repeat(32), expires: NOW + 60 * 60_000, room: 'PearDrive', action: 'room' });
  });

  it('shows nothing when the answer holds no link, no end, or is already over', () => {
    expect(readInvitation(offer({ code: 'abc1.eyJuIjoiUGVhckRyaXZlIn0' }), NOW)).toBeNull();
    expect(readInvitation({ invite: 'abc1.eyJuIjoiUGVhckRyaXZlIn0', room: 'PearDrive' }, NOW)).toBeNull();
    expect(readInvitation(offer({ expires: NOW - 1 }), NOW)).toBeNull();
    expect(readInvitation(offer({ expires: undefined }), NOW)).toBeNull();
    expect(readInvitation(offer({ topic: '' }), NOW)).toBeNull();
    expect(readInvitation(null, NOW)).toBeNull();
  });
});

describe('how long it is good for', () => {
  const inv = readInvitation(offer(), NOW)!;

  it('counts down in whole minutes and ends at nothing', () => {
    expect(minutesLeft(inv, NOW)).toBe(60);
    expect(minutesLeft(inv, NOW + 30 * 60_000 + 1)).toBe(30);
    expect(minutesLeft(inv, NOW + 60 * 60_000 - 5)).toBe(1);
    expect(minutesLeft(inv, NOW + 60 * 60_000)).toBe(0);
    expect(minutesLeft(null, NOW)).toBe(0);
  });

  it('says it in words under the link', () => {
    expect(invitationLine(inv, { now: NOW })).toBe('Good once, for an hour. Send it to one person; you approve their device when it knocks.');
    expect(invitationLine(inv, { now: NOW + 48 * 60_000 })).toBe('Good once, for 12 minutes. Send it to one person; you approve their device when it knocks.');
    expect(invitationLine(inv, { now: NOW + 60 * 60_000 - 5 })).toBe('Good once, for a minute. Send it to one person; you approve their device when it knocks.');
    expect(invitationLine(inv, { now: NOW + 61 * 60_000 })).toBe('');
  });

  it('says so when a device has used it and waits', () => {
    expect(invitationLine(inv, { now: NOW, knocking: true })).toBe('A device has used it and is waiting: approve or decline it under Activity.');
  });
});
