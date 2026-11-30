// Removing, leaving, deleting and proposing (docs/removing-and-deleting.md; Guy's note 2026-11-30T16-43-12).
import { describe, expect, it } from 'vitest';
import { swipeOffset, swipeRest } from '../pending-pearkit/swipe';
import type { Conversation, Proposal, RoomSummary } from '../types';
import { proposalFeedItem, withProposals, type FeedItem } from './feed';
import { PROJECT_PANE, clampProjectWidth, readProjectWidth, writeProjectWidth } from './nav';
import { initialState, reducer, type Action, type State } from './reducer';
import { closedNotice, proposalCopy, removalCopy, removalDone } from './removing';
import { holdsFolder, removalRole } from './selectors';

const ME = 'rkey:studio';
const room = (r: Partial<RoomSummary> = {}): RoomSummary => ({ name: 'PearDrive', topic: 't1', owner: true, ownerDevice: true, admitted: true, folder: '/Users/guy/Anjou/peardrive', app: { app: 'rkeychat', role: 'project', name: 'PearDrive', org: 'Anjou', home: { device: ME, name: 'studio' } }, convs: [], ...r });
const onMac = { app: 'rkeychat', role: 'project', name: 'Notes', org: null, home: { device: 'rkey:macbook', name: 'macbook' } } as RoomSummary['app'];
const proposal = (p: Partial<Proposal> = {}): Proposal => ({ id: 'p1', topic: 't1', room: 'PearDrive', what: 'delete', files: false, by: 'guy', device: "Guy's iPhone", ts: 1000, mine: false, canApprove: true, folder: '/Users/guy/Anjou/peardrive', home: 'studio', ...p });

describe('what a device may do with a space', () => {
  it('the key holder, another of the owner\'s devices, a member, and a deleted space', () => {
    expect(removalRole(room())).toBe('holder');
    expect(removalRole(room({ owner: false, ownerDevice: true }))).toBe('owner-device');
    expect(removalRole(room({ owner: false, ownerDevice: false }))).toBe('member');
    expect(removalRole(room({ owner: false, ownerDevice: false, closed: { by: 'jeffrey', ts: 1 } }))).toBe('closed');
    // a space I deleted myself is closed too: there is nothing left to delete
    expect(removalRole(room({ closed: { by: 'guy', ts: 1 } }))).toBe('closed');
    expect(removalRole(null)).toBe('member');
  });
  it('only the device that holds the folder may put it in the Trash', () => {
    expect(holdsFolder(room(), ME)).toBe(true);
    expect(holdsFolder(room({ app: onMac }), ME)).toBe(false);
    expect(holdsFolder(room({ folder: null }), ME)).toBe(false);
  });
});

describe('the words of the question', () => {
  it('deleting for everyone says members keep what they have, and offers the folder only where it is', () => {
    const c = removalCopy('delete', room(), ME);
    expect(c.title).toBe('Delete PearDrive for everyone?');
    expect(c.description).toMatch(/keeps what they already have/);
    expect(c.description).toMatch(/cannot be undone/);
    expect(c.files?.label).toBe('Also move the folder to the Trash');
    expect(c.files?.description).toContain('/Users/guy/Anjou/peardrive');
    expect(c.folderNote).toBeNull();
    const far = removalCopy('delete', room({ app: onMac }), ME);
    expect(far.files).toBeNull();
    expect(far.folderNote).toBe('The folder stays on macbook.');
  });
  it('removing from the key holder warns that the owner key goes with it', () => {
    const c = removalCopy('remove', room(), ME);
    expect(c.title).toBe('Remove PearDrive from this device?');
    expect(c.description).toMatch(/holds its owner key/);
    expect(c.description).toMatch(/delete the space instead/);
    expect(c.confirm).toBe('Remove');
  });
  it('another of the owner\'s devices removes without that warning', () => {
    const c = removalCopy('remove', room({ owner: false, folder: null, app: onMac }), 'rkey:phone');
    expect(c.description).not.toMatch(/owner key/);
    expect(c.files).toBeNull();
    expect(c.folderNote).toBeNull(); // no folder on this device, nothing to say about one
  });
  it('a member leaves', () => {
    const c = removalCopy('remove', room({ owner: false, ownerDevice: false, folder: null, app: null }), ME);
    expect(c.title).toBe('Leave PearDrive?');
    expect(c.confirm).toBe('Leave');
    expect(c.role).toBe('member');
  });
  it('a deleted space is only removed', () => {
    const c = removalCopy('remove', room({ owner: false, ownerDevice: false, folder: null, app: null, closed: { by: 'jeffrey', ts: 1 } }), ME);
    expect(c.title).toBe('Remove PearDrive?');
    expect(c.description).toMatch(/owner deleted this space/);
  });
  it('a proposal names the device that decides, and may ask for the folder there', () => {
    const c = removalCopy('propose', room({ owner: false, app: { ...onMac!, name: 'PearDrive' } }), 'rkey:phone');
    expect(c.title).toBe('Propose deleting PearDrive?');
    expect(c.description).toMatch(/shows on macbook under Activity/);
    expect(c.description).toMatch(/not before/);
    expect(c.confirm).toBe('Propose');
    expect(c.files?.label).toBe('Also propose moving its folder to the Trash');
    expect(c.files?.description).toMatch(/It is decided there/);
  });
});

describe('what was done, for the toast', () => {
  const del = removalCopy('delete', room(), ME);
  it('says where the folder went, or that it stayed', () => {
    expect(removalDone('delete', del, { trashed: '/Users/guy/.Trash/peardrive' })).toEqual({ title: 'Space deleted for everyone', description: 'The folder is in the Trash.', tone: 'success' });
    expect(removalDone('delete', del, { folder: '/x' })).toEqual({ title: 'Space deleted for everyone', description: 'The folder stays on disk.', tone: 'success' });
    expect(removalDone('remove', removalCopy('remove', room(), ME), {}).title).toBe('Removed from this device');
    expect(removalDone('remove', removalCopy('remove', room({ owner: false, ownerDevice: false }), ME), {}).title).toBe('You left the space');
  });
  it('a folder that could not be moved is a warning, never silence', () => {
    const d = removalDone('delete', del, { folderError: 'it holds ~/Anjou, which must stay' });
    expect(d.tone).toBe('warning');
    expect(d.description).toContain('it holds ~/Anjou');
  });
});

describe('a space its owner deleted', () => {
  it('says who and when, and that it can still be read', () => {
    const ts = new Date(2026, 10, 29, 12).getTime();
    const line = closedNotice({ by: 'jeffrey', ts }, 'guy');
    expect(line).toMatch(/^@jeffrey deleted this space on /);
    expect(line).toMatch(/29/);
    expect(line).toMatch(/can still be read; nothing new can be sent\.$/);
    expect(closedNotice({ by: 'guy', ts }, 'guy')).toMatch(/^You deleted this space/);
  });
});

describe('proposals', () => {
  it('the device that holds the space is asked; the one that proposed waits; the rest are told', () => {
    expect(proposalCopy(proposal({ files: true }))).toEqual({ title: 'Delete PearDrive?', description: "Guy's iPhone proposed deleting PearDrive for everyone and moving its folder to the Trash. Members keep what they have, to read. Nothing happens unless you approve it here." });
    const mine = proposalCopy(proposal({ mine: true, canApprove: false }));
    expect(mine.title).toBe('Waiting for studio');
    expect(mine.description).toMatch(/you can take it back/);
    expect(proposalCopy(proposal({ canApprove: false })).title).toBe('Proposed: delete PearDrive');
  });
  it('one to approve is an approval that needs you; one of mine is a waiting line', () => {
    const ask = proposalFeedItem(proposal({ files: true }), 'Anjou');
    expect(ask).toMatchObject({ id: 'proposal:p1', kind: 'approval', unread: true, who: "Guy's iPhone", title: 'proposed deleting PearDrive and its files', where: { org: 'Anjou', project: 'PearDrive' } });
    const wait = proposalFeedItem(proposal({ mine: true, canApprove: false }));
    expect(wait).toMatchObject({ kind: 'project', unread: false, title: 'Waiting for studio: deleting PearDrive' });
  });
  it('the feed follows the list: a new one appears once, an answered one goes', () => {
    const other: FeedItem = { id: 'x', kind: 'mention', ts: 5, title: 'mentioned you', unread: true };
    const one = withProposals([other], [proposal()]);
    expect(one.map((f) => f.id)).toEqual(['proposal:p1', 'x']);
    expect(withProposals(one, [proposal()])).toBe(one); // nothing new: the same list, no re-render
    const gone = withProposals(one, []);
    expect(gone.map((f) => f.id)).toEqual(['x']);
  });
  it('the reducer keeps them and feeds Activity', () => {
    const s1 = reducer(initialState, { type: 'proposals', proposals: [proposal()] });
    expect(s1.proposals).toHaveLength(1);
    expect(s1.feed[0]?.proposal?.id).toBe('p1');
    const s2 = reducer(s1, { type: 'proposals', proposals: [] });
    expect(s2.feed).toHaveLength(0);
  });
});

describe('a deleted conversation', () => {
  const conv = (c: Partial<Conversation> & { conv: string }): Conversation => ({ title: '', created: 1, archived: false, runtime: null, last: null, count: 0, busy: [], ...c });
  const run = (actions: Action[], from: State = initialState) => actions.reduce(reducer, from);
  const booted = run([
    { type: 'init', device: { name: 'studio', human: 'guy' }, rooms: [room({ convs: [] })] },
    { type: 'convs', topic: 't1', convs: [conv({ conv: 'main', title: 'General' }), conv({ conv: 'c2', title: 'Second' })] },
    { type: 'select', topic: 't1', conv: 'c2' },
  ]);
  it('leaves the list, and the open one falls back to General', () => {
    const s = reducer(booted, { type: 'convGone', topic: 't1', conv: 'c2' });
    expect(s.convs.t1.map((c) => c.conv)).toEqual(['main']);
    expect(s.selected).toEqual({ topic: 't1', conv: 'main' });
  });
  it('one deleted on another device arrives as a conversation marked deleted', () => {
    const s = reducer(booted, { type: 'conv', topic: 't1', conv: conv({ conv: 'c2', title: 'Second', deleted: true }) });
    expect(s.convs.t1.map((c) => c.conv)).toEqual(['main']);
  });
  it('one that is not there changes nothing', () => {
    expect(reducer(booted, { type: 'convGone', topic: 't1', conv: 'nope' })).toBe(booted);
  });
  it('undo brings it back as it was', () => {
    const gone = reducer(booted, { type: 'convGone', topic: 't1', conv: 'c2' });
    const back = reducer(gone, { type: 'conv', topic: 't1', conv: conv({ conv: 'c2', title: 'Second' }) });
    expect(back.convs.t1.map((c) => c.conv)).toEqual(['main', 'c2']);
  });
});

describe('a row that slides under a finger', () => {
  const W = 204; // three actions
  it('follows the finger, never past its actions nor right of closed', () => {
    expect(swipeOffset(0, -50, W)).toBe(-50);
    expect(swipeOffset(0, -500, W)).toBe(-W);
    expect(swipeOffset(0, 40, W)).toBe(0);
    expect(swipeOffset(-W, 60, W)).toBe(-W + 60); // dragging an open row back
  });
  it('rests open past a third of the way, closed before it', () => {
    expect(swipeRest(-W / 3 - 1, W)).toBe(-W);
    expect(swipeRest(-W / 3 + 1, W)).toBe(0);
  });
  it('a quick flick decides whatever the distance', () => {
    expect(swipeRest(-10, W, -0.5)).toBe(-W);
    expect(swipeRest(-W + 5, W, 0.5)).toBe(0);
  });
});

describe('the project panel\'s width', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('stays between its narrowest and widest', () => {
    expect(clampProjectWidth(100)).toBe(PROJECT_PANE.min);
    expect(clampProjectWidth(5000)).toBe(PROJECT_PANE.max);
    expect(clampProjectWidth(400.4)).toBe(400);
    expect(clampProjectWidth(Number.NaN)).toBe(PROJECT_PANE.initial);
  });
  it('leaves the conversation room in a small window, and is never narrower than its least', () => {
    expect(clampProjectWidth(600, 800)).toBe(800 - PROJECT_PANE.leave);
    expect(clampProjectWidth(600, 500)).toBe(PROJECT_PANE.min);
  });
  it('is remembered', () => {
    const s = mem();
    expect(readProjectWidth(s)).toBe(PROJECT_PANE.initial);
    writeProjectWidth(412.6, s);
    expect(readProjectWidth(s)).toBe(413);
    s.setItem('rkc.app.project-width', 'bogus');
    expect(readProjectWidth(s)).toBe(PROJECT_PANE.initial);
    expect(readProjectWidth(null)).toBe(PROJECT_PANE.initial);
  });
});
