import { describe, expect, it } from 'vitest';
import { BEHIND, everywhereKey, everywhereLine, addedBackToast, canAddBack, canRemove, goneLine, goneRows, isHere, membersHere, removeCopy, removedToast, whenWords } from './people';
import type { Gone, Participant, Seat } from '../types';

const p = (name: string, o: Partial<Participant> = {}): Participant => ({ name, role: 'human', status: 'active', ...o });
const g = (name: string, o: Partial<Gone> = {}): Gone => ({ name, role: 'human', how: 'removed', at: 1_000, ...o });
const NOW = new Date(2026, 11, 2, 15, 0).getTime();

describe('who is here', () => {
  it('lists only the people who are in the room now, and never a seat of the project', () => {
    const detail = { participants: [p('guy', { local: true }), p('jeffrey'), p('bob', { status: 'revoked' }), p('rkeychat', { role: 'agent' })], seats: [{ name: 'rkeychat' } as Seat] };
    expect(membersHere(detail).map((x) => x.name)).toEqual(['guy', 'jeffrey']);
  });
  it('counts a row without a status (an older daemon) as here', () => {
    expect(isHere({})).toBe(true);
    expect(isHere({ status: 'revoked' })).toBe(false);
    expect(isHere({ status: 'compromised' })).toBe(false);
  });
  it('is empty for a room not loaded yet', () => {
    expect(membersHere(null)).toEqual([]);
    expect(goneRows(undefined)).toEqual({ listed: [], hidden: [] });
  });
});

describe('who is no longer here', () => {
  it('newest first, the ones taken off the list apart', () => {
    const detail = { participants: [p('guy')], gone: [g('old', { at: 5 }), g('bob', { at: 50 }), g('carol', { at: 20, hidden: true })] };
    const r = goneRows(detail);
    expect(r.listed.map((x) => x.name)).toEqual(['bob', 'old']);
    expect(r.hidden.map((x) => x.name)).toEqual(['carol']);
  });
  it('never lists somebody who is here again under the same name', () => {
    expect(goneRows({ participants: [p('bob')], gone: [g('bob')] }).listed).toEqual([]);
  });
  it('Add back is the owner\'s, and only for somebody the owner removed', () => {
    expect(canAddBack(g('bob'), true)).toBe(true);
    expect(canAddBack(g('bob'), false)).toBe(false);
    expect(canAddBack(g('bob', { how: 'left' }), true)).toBe(false);
    expect(canAddBack(g('bob', { how: 'compromised' }), true)).toBe(false);
  });
  it('the owner removes anybody but themselves; a member removes nobody', () => {
    expect(canRemove(p('jeffrey'), true)).toBe(true);
    expect(canRemove(p('kimi', { role: 'agent', local: true }), true)).toBe(true);
    expect(canRemove(p('guy', { local: true }), true)).toBe(false);
    expect(canRemove(p('jeffrey'), false)).toBe(false);
  });
});

describe('the words', () => {
  it('says when in plain words', () => {
    expect(whenWords(NOW - 60_000, NOW)).toBe('today');
    expect(whenWords(NOW - 20 * 3_600_000, NOW)).toBe('yesterday');
    expect(whenWords(NOW - 3 * 86_400_000, NOW)).toBe('3 days ago');
    expect(whenWords(new Date(2026, 9, 28).getTime(), NOW)).toMatch(/28/);
    expect(whenWords(0, NOW)).toBe('');
  });
  it('says who did it and what brings them back', () => {
    expect(goneLine(g('bob', { at: NOW - 1000 }), { owner: true, now: NOW })).toBe('You removed them, today.');
    expect(goneLine(g('bob', { at: NOW - 1000, everywhere: true }), { owner: true, now: NOW })).toBe('You removed them from every project, today.');
    expect(goneLine(g('bob', { at: NOW - 1000 }), { owner: false, now: NOW })).toBe('Removed by the owner, today.');
    expect(goneLine(g('bob', { at: NOW - 1000, how: 'left' }), { owner: true, now: NOW })).toBe('Left, today. Invite them to bring them back.');
    expect(goneLine(g('bob', { at: NOW - 1000, how: 'compromised' }), { owner: true, now: NOW })).toMatch(/stolen, today\. They join again with new keys/);
  });
  it('the dialog asks where, and says that nothing about it is final', () => {
    const c = removeCopy('jeffrey', 'Family');
    expect(c.title).toBe('Remove jeffrey?');
    expect(c.where.map((w) => w.value)).toEqual(['here', 'everywhere']);
    expect(c.description).toMatch(/cannot ask to come back/);
    expect(c.description).toMatch(/at any moment/);
    expect(c.note('here')).toBe('Only Family. They stay in your other projects.');
    expect(c.note('everywhere')).toMatch(/every project of yours/);
    // no wait is promised or threatened anywhere
    expect(JSON.stringify([c, c.note('here'), c.note('everywhere')])).not.toMatch(/hour|wait|too soon|permanent|cannot be undone/i);
  });
  it('says where somebody was removed from', () => {
    expect(removedToast({ removed: 'bob', rooms: ['Family'], everywhere: false })).toEqual({ title: 'bob removed' });
    expect(removedToast({ removed: 'bob', rooms: ['Family', 'Lab', 'Work'], everywhere: true })).toEqual({ title: 'bob removed from every project', description: 'Family, Lab and Work' });
  });
  it('says who is back, and which devices will not see it yet', () => {
    expect(addedBackToast({ back: 'bob', rooms: ['Family'], everywhere: false })).toEqual({ title: 'bob is back' });
    expect(addedBackToast({ back: 'bob', rooms: ['Family', 'Lab'], everywhere: true }).title).toBe('bob is back in Family and Lab');
    expect(addedBackToast({ back: 'bob', rooms: [], everywhere: true }).title).toBe('bob is off the list');
    expect(addedBackToast({ back: 'bob', rooms: ['Family'], everywhere: false, older: ['iPhone'] }).description).toBe('iPhone runs an older rKeyChat and will not see this until it updates.');
    expect(addedBackToast({ back: 'bob', rooms: ['Family'], everywhere: false, older: ['iPhone', 'Mini'] }).description).toBe('iPhone and Mini run an older rKeyChat and will not see this until they update.');
  });
  it('the list in Settings says since when and out of where', () => {
    expect(everywhereLine({ at: NOW - 1000, rooms: ['Family', 'Lab'] }, NOW)).toBe('Removed today. Out of Family and Lab; no invitation of yours lets them in.');
    expect(everywhereLine({ at: NOW - 1000, rooms: [] }, NOW)).toMatch(/In none of your projects now/);
    expect(everywhereKey({ a: { gone: [g('bob', { everywhere: true }), g('amir')] }, b: { gone: [g('al', { everywhere: true })] }, c: {} })).toBe('al,bob');
  });
  it('tells a device that is behind to update', () => {
    expect(BEHIND).toMatch(/update/);
  });
});
