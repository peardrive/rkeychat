/** Sharing a file into another project: the places offered, and the words that go with it. */
import { describe, expect, it } from 'vitest';
import { sharePlacesOf, sharedWords } from './shareTo';
import type { RoomSummary } from './types';

const room = (name: string, over: Partial<RoomSummary> = {}): RoomSummary => ({ name, topic: `t-${name}`, owner: true, admitted: true, folder: null, app: null, convs: [], ...over });
const conv = (id: string, title: string, ts: number, archived = false) => ({ conv: id, title, archived, count: 1, last: { ts, text: 'x' } }) as never;

describe('the places a file can be shared to', () => {
  const rooms = [room('quiet'), room('busy', { app: { app: 'rkeychat', role: 'project', name: 'busy', org: 'Anjou' } }), room('gone', { closed: { by: 'guy', ts: 1 } }), room('waiting', { admitted: false })];
  const convs = { 't-busy': [conv('main', '', 50), conv('c2', 'Design', 90), conv('c3', 'Old', 10, true)], 't-quiet': [conv('main', '', 5)] };
  const places = sharePlacesOf({ rooms: Object.fromEntries(rooms.map((r) => [r.topic, r])), convs } as never, { topic: 't-busy', conv: 'c2' });

  it('every project, the most recently active first, under its organization', () => {
    expect(places.map((p) => p.name)).toEqual(['busy', 'quiet', 'gone', 'waiting']);
    expect(places[0]!.group).toBe('Anjou');
    expect(places[1]!.group).toBeUndefined();
  });
  it('its conversations inside, without the archived ones', () => {
    expect(places[0]!.places!.map((c) => c.name)).toEqual(['General', 'Design']);
    // a project whose conversations are not loaded still has its main one
    expect(places[2]!.places!.map((c) => c.id)).toEqual(['main']);
  });
  it('the conversation the file is in is not offered; the others of that project are', () => {
    expect(places[0]!.places![1]!.closed).toBe('It is here.');
    expect(places[0]!.places![0]!.closed).toBeUndefined();
    expect(places[0]!.closed).toBeUndefined();
  });
  it('a project that cannot be written to is listed with its reason', () => {
    expect(places[2]!.closed).toMatch(/deleted this space/);
    expect(places[3]!.closed).toMatch(/not been let in/);
    expect(places[1]!.closed).toBeUndefined();
  });
});

describe('the words that go with it', () => {
  it('say what came and from where', () => {
    expect(sharedWords(['plan.html'], 'PearDrive')).toBe('Shared plan.html from PearDrive');
    expect(sharedWords(['a', 'b'], 'PearDrive')).toBe('Shared 2 files from PearDrive');
    expect(sharedWords(['a'], null)).toBe('Shared a');
  });
});
