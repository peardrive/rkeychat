/**
 * The files page: where a shared file stands on this device, what PearKit's file views are told about it, and
 * how a download's progress reaches the page (the daemon's `file-progress`).
 */
import { describe, expect, it } from 'vitest';
import { bytesHere, documentFailure, downloadFailure, failureNote, fileMenu, fileOpens, fileStanding, fileViewItemOf, filesSummary, gridColumnsFor, heldCopy, heldStatus, nextTransfer, readFilesView, removeCopy, sourcePlace, transferKey } from './files';
import { initialState, reducer } from './store/reducer';
import type { FileEntry } from './types';

const file = (over: Partial<FileEntry> = {}): FileEntry => ({ hash: 'abc123', name: 'notes.pdf', mime: 'application/pdf', size: 1000, by: 'amir', ts: 1, local: false, providers: 1, ...over });

describe('a download as the daemon tells it', () => {
  it('keeps the last number, clamped', () => {
    expect(nextTransfer(undefined, { percent: 48 }, 10)).toEqual({ percent: 48, done: false, at: 10 });
    expect(nextTransfer(undefined, { percent: 140 }, 10).percent).toBe(100);
    expect(nextTransfer(undefined, { percent: -3 }, 10).percent).toBe(0);
    expect(nextTransfer(undefined, { percent: Number.NaN }, 10).percent).toBe(0);
  });
  it('is done when the daemon says so, and stays done when a late number comes', () => {
    const done = nextTransfer({ percent: 93, done: false, at: 5 }, { percent: 100, done: true }, 20);
    expect(done).toEqual({ percent: 100, done: true, at: 20 });
    expect(nextTransfer(done, { percent: 71 }, 30)).toBe(done);
  });
  it('lands in the store under its space and hash', () => {
    let s = reducer(initialState, { type: 'fileProgress', topic: 't1', hash: 'abc123', percent: 22, at: 100 });
    expect(s.transfers[transferKey('t1', 'abc123')]).toEqual({ percent: 22, done: false, at: 100 });
    s = reducer(s, { type: 'fileProgress', topic: 't1', hash: 'abc123', percent: 100, done: true, at: 200 });
    expect(s.transfers[transferKey('t1', 'abc123')]).toEqual({ percent: 100, done: true, at: 200 });
    // the same file in another space is another download
    expect(s.transfers[transferKey('t2', 'abc123')]).toBeUndefined();
  });
});

describe('where a file stands', () => {
  it('is here when its bytes are, or when its download just finished', () => {
    expect(fileStanding(file({ local: true }))).toBe('here');
    expect(fileStanding(file(), { transfer: { percent: 100, done: true, at: 5 }, listAt: 1 })).toBe('here');
  });
  it('is downloading while the list says so, while a download asked for here is unanswered, or on a number newer than the list', () => {
    expect(fileStanding(file({ fetching: true }))).toBe('downloading');
    expect(fileStanding(file(), { asked: true })).toBe('downloading');
    expect(fileStanding(file(), { transfer: { percent: 30, done: false, at: 50 }, listAt: 10 })).toBe('downloading');
  });
  it('does not keep a download on screen that the daemon gave up on', () => {
    // the number is older than a list that no longer has the file as fetching
    expect(fileStanding(file(), { transfer: { percent: 30, done: false, at: 50 }, listAt: 90 })).toBe('away');
  });
  it('is away when somebody online has it, offline when nobody does', () => {
    expect(fileStanding(file({ providers: 2 }))).toBe('away');
    expect(fileStanding(file({ providers: 0 }))).toBe('offline');
  });
  it('is failed after a download asked for here gave up, until it is asked for again', () => {
    expect(fileStanding(file(), { failed: 'nobody online has this file right now' })).toBe('failed');
    expect(fileStanding(file(), { failed: 'nobody online has this file right now', asked: true })).toBe('downloading');
  });
});

describe('what the file views are given', () => {
  it('a file that is here: the tick, its picture, and no word (nothing here is "Active": everything shared always is)', () => {
    const item = fileViewItemOf(file({ local: true, name: 'row.png', mime: 'image/png' }), { detail: '120 KB', thumbnail: 'blob:x' });
    expect(item).toMatchObject({ id: 'abc123', name: 'row.png', kind: 'image', here: true, detail: '120 KB', thumbnail: 'blob:x' });
    expect(item.status).toBeUndefined();
    expect(item.shortStatus).toBeUndefined();
    expect(JSON.stringify(item)).not.toMatch(/Active/);
    expect(item.download).toBeUndefined();
    expect(item.extra?.hash).toBe('abc123');
  });
  it('a file on its way: the same progress bar as PearDrive, with its number', () => {
    const item = fileViewItemOf(file({ fetching: true }), { transfer: { percent: 48, done: false, at: 5 } });
    expect(item.status).toBe('Downloading 48%');
    expect(item.download).toBeCloseTo(0.48);
    expect(item.bar).toBeTruthy();
    // asked for, nothing heard yet: the bar stands at nothing
    expect(fileViewItemOf(file(), { asked: true }).download).toBe(0);
  });
  it('never asks for the picture of a file that is not here (that would download it)', () => {
    expect(fileViewItemOf(file({ mime: 'image/png' }), { thumbnail: 'http://x/y.png' }).thumbnail).toBeUndefined();
  });
  it('a file that is not here says "Not downloaded", whoever has it; one nobody online has is dimmed', () => {
    const away = fileViewItemOf(file({ providers: 2 }));
    expect(away).toMatchObject({ status: 'Not downloaded', shortStatus: 'Not downloaded', dim: false });
    expect(away.here).toBeUndefined();
    expect(fileViewItemOf(file({ providers: 0 }))).toMatchObject({ status: 'Not downloaded', dim: true });
  });
  it('a failed download says why, in a few words', () => {
    expect(fileViewItemOf(file(), { failed: 'nobody online has this file right now (0 of 2)' }).status).toContain('Nobody online has it');
    expect(failureNote('nothing arrived for 90s')).toBe('Stalled, try again');
    expect(failureNote('download timed out after 60 min')).toBe('Stalled, try again');
    expect(failureNote('that file was removed from this room by an admin')).toBe('Removed by an admin');
    expect(failureNote('no such file in this room')).toBe('No longer shared');
    expect(failureNote(undefined)).toBe('Could not download');
  });
  it('takes the kind from the type first, then from the name', () => {
    expect(fileViewItemOf(file({ mime: 'video/mp4', name: 'a' })).kind).toBe('video');
    expect(fileViewItemOf(file({ mime: 'audio/mp4', name: 'a' })).kind).toBe('audio');
    expect(fileViewItemOf(file({ mime: undefined, name: 'photo.JPG' })).kind).toBe('image');
  });
});

describe('a touch on a file that is here', () => {
  it('opens it: media in the media viewer, words in the document viewer, anything else on the no-preview page', () => {
    expect(fileOpens(file({ name: 'row.png', mime: 'image/png' }), true)).toBe('media');
    expect(fileOpens(file({ name: 'app-spaces-standard.md', mime: 'text/markdown' }), false)).toBe('document');
    expect(fileOpens(file({ name: 'sync-trace.log', mime: 'text/plain' }), false)).toBe('document');
    expect(fileOpens(file({ name: 'old-build.zip', mime: 'application/zip' }), false)).toBe('none');
    expect(fileOpens(file({ name: 'notes.pdf', mime: 'application/pdf' }), false)).toBe('none');
  });
});

// Guy, memo 2027-01-01T21-04-00
describe("a file's menu", () => {
  const keys = (...a: Parameters<typeof fileMenu>) => fileMenu(...a).map((e) => e.key);
  it('what takes something away stands last: off this device, just above for everyone', () => {
    expect(keys('here', { owner: true })).toEqual(['open', 'forward', 'name', 'remove', 'delete']);
    expect(keys('here')).toEqual(['open', 'forward', 'name', 'remove']);
  });
  it('off this device is the warning colour, not red ("Red is just scary"); only for everyone is red', () => {
    const tones = Object.fromEntries(fileMenu('here', { owner: true, canSave: true, canSend: true }).map((e) => [e.key, e.tone]));
    expect(tones).toEqual({ open: undefined, save: undefined, send: undefined, forward: undefined, name: undefined, remove: 'caution', delete: 'danger' });
  });
  it('"Share to" is gone: forwarding inside the app says so, and the phone\'s own list is its own entry', () => {
    const phone = fileMenu('here', { canSend: true });
    expect(phone.map((e) => e.label)).toEqual(['Open', 'Save or send…', 'Forward to a space…', 'Copy its name', 'Remove from this device']);
    expect(fileMenu('here', { canSave: true }).map((e) => e.label)).toEqual(['Open', 'Save a copy', 'Forward to a space…', 'Copy its name', 'Remove from this device']);
    for (const e of fileMenu('here', { owner: true, canSave: true, canSend: true })) expect(e.label).not.toMatch(/share to/i);
  });
  it('a file that is not here can be neither sent, forwarded nor removed', () => {
    expect(keys('away', { owner: true, canSend: true, canSave: true })).toEqual(['download', 'name', 'delete']);
    expect(fileMenu('offline')[0]).toEqual({ key: 'download', label: 'Download to this device', disabled: true });
    expect(fileMenu('failed')[0]!.label).toBe('Try again');
    expect(keys('offline', { held: true })).toEqual(['where', 'name']);
    expect(keys('gone', { held: true, owner: true })).toEqual(['where', 'name', 'delete']);
    expect(keys('downloading')).toEqual(['name']);
  });
});

describe('taking a file off this device', () => {
  it('asks first, and says when no other device online has it', () => {
    // the list counts this device among the holders of a file that is here
    const shared = removeCopy(file({ name: 'plan.md', local: true, providers: 3 }));
    expect(shared).toMatchObject({ title: 'Remove plan.md from this device?', confirm: 'Remove', last: false });
    expect(shared.description).toMatch(/downloaded again while another device has it/);
    const only = removeCopy(file({ name: 'plan.md', local: true, providers: 1 }));
    expect(only.last).toBe(true);
    expect(only.description).toMatch(/No other device online has this file right now/);
  });
  it('forgets the download that said it had arrived, so the page no longer shows it as here', () => {
    let s = reducer(initialState, { type: 'fileProgress', topic: 't1', hash: 'abc123', percent: 100, done: true, at: 200 });
    expect(fileStanding(file(), { transfer: s.transfers[transferKey('t1', 'abc123')], listAt: 1 })).toBe('here');
    s = reducer(s, { type: 'fileRemoved', topic: 't1', hash: 'abc123' });
    expect(s.transfers[transferKey('t1', 'abc123')]).toBeUndefined();
    expect(fileStanding(file(), { transfer: s.transfers[transferKey('t1', 'abc123')], listAt: 1 })).toBe('away');
    // a file that was never downloaded here: nothing changes
    expect(reducer(s, { type: 'fileRemoved', topic: 't1', hash: 'zzz' }).transfers).toBe(s.transfers);
  });
});

describe('the line over the files, the view and the grid', () => {
  it('counts the files and what is not here', () => {
    expect(filesSummary([])).toBe('0 files');
    expect(filesSummary(['here'])).toBe('1 file');
    expect(filesSummary(['here', 'away', 'offline'])).toBe('3 files · 2 not downloaded');
    expect(filesSummary(['here', 'downloading', 'downloading'])).toBe('3 files · 2 downloading');
    expect(filesSummary(['away', 'downloading'])).toBe('2 files · 2 not downloaded');
  });
  it('says what the files that are here take on this device', () => {
    const list = [{ size: 1000 }, { size: 500 }, { size: undefined }, { size: 9000 }];
    expect(bytesHere(list, ['here', 'here', 'here', 'away'])).toBe(1500);
    expect(filesSummary(['here', 'here'], '48 MB')).toBe('2 files · 48 MB on this device');
    expect(filesSummary(['here', 'away'], '48 MB')).toBe('2 files · 1 not downloaded · 48 MB on this device');
    // nothing is here: there is nothing to weigh
    expect(filesSummary(['away', 'offline'], '0 B')).toBe('2 files · 2 not downloaded');
  });
  it('remembers the view, and falls back to PearKit\'s default on anything else', () => {
    expect(readFilesView(() => 'grid')).toBe('grid');
    expect(readFilesView(() => 'expanded')).toBe('expanded');
    const fallback = readFilesView(() => null);
    expect(readFilesView(() => 'bogus')).toBe(fallback);
    expect(['list', 'expanded', 'grid']).toContain(fallback);
  });
  it('puts three to eight pictures across', () => {
    expect(gridColumnsFor(0)).toBe(3);
    expect(gridColumnsFor(390)).toBe(3);
    expect(gridColumnsFor(900)).toBe(6);
    expect(gridColumnsFor(4000)).toBe(8);
  });
});

describe("a file of the project's sources folder", () => {
  it('says where it sits, and a file a message brought says nothing', () => {
    expect(sourcePlace({ source: 'tweets.md' })).toBe('in sources');
    expect(sourcePlace({ source: 'threads/2026/tweets.md' })).toBe('in sources/threads/2026');
    expect(sourcePlace({})).toBeNull();
  });
  it('has the files page load its list again when the daemon says the list changed', () => {
    const one = reducer(initialState, { type: 'filesChanged', topic: 't' });
    const two = reducer(one, { type: 'filesChanged', topic: 't' });
    expect(one.filesChanged.t).toBe(1);
    expect(two.filesChanged.t).toBe(2);
    expect(two.filesChanged.other).toBeUndefined();
  });
});

describe('a file the daemon could not hand over', () => {
  it('says why in a person\'s words', () => {
    expect(documentFailure(404, 'removed from this device')).toMatch(/removed from this device\. Download it again/);
    expect(documentFailure(404)).toMatch(/nobody online has it/);
    expect(documentFailure(410)).toMatch(/by an admin/);
    expect(documentFailure(500)).toBe('Could not open it (500).');
  });
});

// Guy, 2026-12-30: "There's a ton from "Claude-studio" that still aren't responding or available on mobile". Twelve
// files were on no device, and each said "Not downloaded" and failed at every touch.
describe('a file no device that is on holds', () => {
  const nobody = file({ providers: 0, held: { state: 'nobody' } });
  const off = file({ providers: 0, held: { state: 'off', devices: [{ name: 'zorin', at: 5 }] } });
  const unknown = file({ providers: 0, held: { state: 'unknown', devices: [{ name: 'mini', at: null }, { name: 'zorin', at: 2 }] } });

  it('is gone when no device holds it, even after a try that failed; offline when its device is off or was not heard from', () => {
    expect(fileStanding(nobody)).toBe('gone');
    expect(fileStanding(nobody, { failed: 'no device holds this file any more' })).toBe('gone');
    expect(fileStanding(off)).toBe('offline');
    expect(fileStanding(unknown)).toBe('offline');
    // the list is believed first: here, or on its way
    expect(fileStanding({ ...nobody, local: true })).toBe('here');
    expect(fileStanding({ ...nobody, fetching: true })).toBe('downloading');
  });

  it('says where it is on its row, not "Not downloaded"', () => {
    expect(fileViewItemOf(nobody)).toMatchObject({ status: 'Not found', shortStatus: 'Not found', dim: true });
    expect(fileViewItemOf(off)).toMatchObject({ status: 'On zorin, offline', shortStatus: 'Offline', dim: true });
    expect(fileViewItemOf(unknown)).toMatchObject({ status: 'Offline', shortStatus: 'Offline', dim: true });
    expect(heldStatus({ state: 'off', devices: [{ name: 'zorin', at: 1 }, { name: 'mini', at: 1 }] })?.status).toBe('On zorin and mini, offline');
    expect(heldStatus(undefined)).toBeNull();
    // a file somebody online has says what it always said
    expect(fileViewItemOf(file({ providers: 1 }))).toMatchObject({ status: 'Not downloaded', dim: false });
  });

  it('a touch says it in full: who shared it and when, and only the owner may take it off the list', () => {
    const mine = heldCopy(nobody, { when: 'Dec 2', owner: true })!;
    expect(mine.title).toBe('Not found');
    expect(mine.description).toContain('amir shared it, Dec 2.');
    expect(mine.description).toContain('You can take it off the list for everyone.');
    expect(mine.canDelete).toBe(true);
    const theirs = heldCopy(nobody, { when: 'Dec 2' })!;
    expect(theirs.canDelete).toBe(false);
    expect(theirs.description).toContain("The project's owner can take it off the list.");
    // a file that a device may still have is never offered for deleting from here
    expect(heldCopy(off, { owner: true })).toMatchObject({ title: 'On zorin, offline', canDelete: false });
    expect(heldCopy(unknown, { owner: true })).toMatchObject({ title: 'Offline', canDelete: false });
    expect(heldCopy(unknown, { owner: true })!.description).toContain('Not heard from yet: mini and zorin.');
    expect(heldCopy(file({ providers: 2 }))).toBeNull();
  });

  it('the line over the files counts them apart from what can be downloaded', () => {
    expect(filesSummary(['here', 'away', 'gone', 'gone'], '2 MB')).toBe('4 files · 1 not downloaded · 2 not found · 2 MB on this device');
    expect(filesSummary(['gone'])).toBe('1 file · 1 not found');
  });

  it("the daemon's reasons, in a toast and on the document page", () => {
    expect(downloadFailure('a.md', 'no device holds this file any more')).toEqual({ title: 'a.md: not found', description: 'No device of this project has it any more.' });
    expect(downloadFailure('a.md', 'the device that has this file is off (zorin)')).toEqual({ title: 'a.md: offline', description: 'It is on zorin, which is offline.' });
    expect(downloadFailure('a.md', 'nobody online has this file right now (2 peer(s) connected)')).toEqual({ title: 'Could not download a.md', description: 'Nobody online has it' });
    expect(failureNote('no device holds this file any more')).toBe('Not found');
    expect(failureNote('the device that has this file is off (zorin)')).toBe('Offline');
    expect(documentFailure(404, 'no device holds this file any more')).toBe('Not found: no device has this file any more.');
    expect(documentFailure(404, 'the device that has this file is off (zorin)')).toBe('Offline: the device that has this file is not on.');
  });
});
