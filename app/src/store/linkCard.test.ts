/** What the block under a message says about a space link, and when a press on it asks to join. */
import { describe, expect, it } from 'vitest';
import { INVITATION_LASTS, linkAsk, linkCard, linkPress } from './linkCard';

const now = 1_800_000_000_000;
const theirs = { author: 'jeffrey', mine: false, ts: now - 5 * 60_000, now };
const mine = { ...theirs, author: 'guy', mine: true };

describe('an invitation somebody else posted', () => {
  it('says who posted it and offers to join, while it can still be good', () => {
    const card = linkCard({ kind: 'room' }, theirs);
    expect(card.title).toBe('Invitation to a project');
    expect(card.subtitle).toContain('From jeffrey.');
    expect(card.action).toBe('Join');
    expect(linkPress({ kind: 'room' }, theirs)).toBe('join');
  });

  it('an hour after the message it has run out: said, and not pressed', () => {
    const old = { ...theirs, ts: now - INVITATION_LASTS };
    expect(linkCard({ kind: 'room' }, old).subtitle).toContain('run out');
    expect(linkCard({ kind: 'room' }, old).action).toBeUndefined();
    expect(linkPress({ kind: 'room' }, old)).toBeNull();
  });

  it('once this device knocked with it, the block says how that stands and names the project', () => {
    const knock = { topic: 't', status: 'waiting' as const, reason: null, roomName: 'Memo by Anjou', org: 'Anjou', from: 'jeffrey' };
    expect(linkCard({ kind: 'room', knock }, theirs)).toMatchObject({ title: 'Invitation to Memo by Anjou', subtitle: expect.stringContaining('You knocked') });
    expect(linkCard({ kind: 'room', knock: { ...knock, status: 'joined' } }, theirs).subtitle).toContain('you are in');
    expect(linkCard({ kind: 'room', knock: { ...knock, status: 'refused' } }, theirs).subtitle).toContain('said no');
    expect(linkPress({ kind: 'room', knock }, theirs)).toBeNull();
  });
});

describe('an invitation of your own', () => {
  it('made on this device: the project by name, good until a time, never a Join', () => {
    const info = { kind: 'room' as const, mine: true, room: 'Leaf Note', expires: now + 20 * 60_000, used: false };
    const card = linkCard(info, mine);
    expect(card.title).toBe('Invitation to Leaf Note');
    expect(card.subtitle).toContain('Good once, until');
    expect(card.action).toBeUndefined();
    expect(linkPress(info, mine)).toBeNull();
    expect(linkCard({ ...info, used: true }, mine).subtitle).toContain('has been used');
    expect(linkCard({ ...info, expires: now - 1 }, mine).subtitle).toContain('run out');
  });

  it('posted from another of your devices: said, and not pressed', () => {
    expect(linkCard({ kind: 'room' }, mine).subtitle).toContain('You posted it');
    expect(linkPress({ kind: 'room' }, mine)).toBeNull();
  });
});

describe('the other kinds', () => {
  it("a new device's code asks before it is answered", () => {
    expect(linkCard({ kind: 'device' }, theirs)).toMatchObject({ title: "A new device's sign-in code", action: 'Answer' });
    expect(linkPress({ kind: 'device' }, theirs)).toBe('answer');
    expect(linkAsk('answer', 'jeffrey').description).toContain('only if that device is yours');
  });

  it('a sign-in link of the old direction is said and never pressed', () => {
    expect(linkCard({ kind: 'login' }, theirs).action).toBeUndefined();
    expect(linkPress({ kind: 'login' }, theirs)).toBeNull();
  });

  it("another app's space is named, and not pressed", () => {
    const card = linkCard({ kind: 'space', name: 'Family photos' }, theirs);
    expect(card.title).toBe('Space: Family photos');
    expect(card.action).toBeUndefined();
    expect(linkPress({ kind: 'space', name: 'Family photos' }, theirs)).toBeNull();
  });

  it('a link not read yet, and one that cannot be read', () => {
    expect(linkCard(undefined, theirs).subtitle).toBe('Reading it…');
    expect(linkPress(undefined, theirs)).toBeNull();
    expect(linkCard({ kind: 'unknown' }, theirs).title).toContain('cannot read');
  });

  it('the question before joining says the invitation is good once', () => {
    expect(linkAsk('join', 'jeffrey')).toMatchObject({ title: 'Join this project?', confirm: 'Join' });
    expect(linkAsk('join', 'jeffrey').description).toContain('good once');
  });
});
