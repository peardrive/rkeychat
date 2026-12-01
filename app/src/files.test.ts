/**
 * The files page: where a shared file stands on this device, what PearKit's file views are told about it, and
 * how a download's progress reaches the page (the daemon's `file-progress`).
 */
import { describe, expect, it } from 'vitest';
import { failureNote, fileStanding, fileViewItemOf, filesSummary, gridColumnsFor, nextTransfer, readFilesView, transferKey } from './files';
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
  it('a file that is here: PearKit\'s word for it, and its picture', () => {
    const item = fileViewItemOf(file({ local: true, name: 'row.png', mime: 'image/png' }), { detail: '120 KB', thumbnail: 'blob:x' });
    expect(item).toMatchObject({ id: 'abc123', name: 'row.png', kind: 'image', status: 'Active', detail: '120 KB', thumbnail: 'blob:x' });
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
  it('a file that is not here says so; one nobody has is dimmed', () => {
    expect(fileViewItemOf(file({ providers: 2 }))).toMatchObject({ status: 'Not downloaded', shortStatus: 'Not here' });
    expect(fileViewItemOf(file({ providers: 0 }))).toMatchObject({ status: 'Unavailable', dim: true });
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

describe('the line over the files, the view and the grid', () => {
  it('counts the files and what is not here', () => {
    expect(filesSummary([])).toBe('0 files');
    expect(filesSummary(['here'])).toBe('1 file');
    expect(filesSummary(['here', 'away', 'offline'])).toBe('3 files · 2 not on this device');
    expect(filesSummary(['here', 'downloading', 'downloading'])).toBe('3 files · 2 downloading');
    expect(filesSummary(['away', 'downloading'])).toBe('2 files · 2 not on this device');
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
