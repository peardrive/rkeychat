/** Sharing a file into another project: the places offered, and the words that go with it. */
import { describe, expect, it } from 'vitest';
import { PEOPLE_HEADING, sharePlacesOf, sharedWords } from './shareTo';
import type { RoomSummary } from './types';

const room = (name: string, over: Partial<RoomSummary> = {}): RoomSummary => ({ name, topic: `t-${name}`, owner: true, admitted: true, folder: null, app: null, convs: [], ...over });
const conv = (id: string, title: string, ts: number, archived = false) => ({ conv: id, title, archived, count: 1, last: { ts, text: 'x' } }) as never;

describe('the places a file can be shared to', () => {
  const rooms = [room('quiet'), room('busy', { app: { app: 'rkeychat', role: 'project', name: 'busy', org: 'Anjou' } }), room('gone', { closed: { by: 'guy', ts: 1 } }), room('waiting', { admitted: false }), room('guy · claude', { app: { app: 'rkeychat', role: 'contact', name: 'guy · claude' } })];
  const convs = { 't-busy': [conv('main', '', 50), conv('c2', 'Design', 90), conv('c3', 'Old', 10, true)], 't-quiet': [conv('main', '', 5)] };
  const places = sharePlacesOf({ rooms: Object.fromEntries(rooms.map((r) => [r.topic, r])), convs } as never, { topic: 't-busy', conv: 'c2' });

  const at = (name: string) => places.find((p) => p.name === name)!;

  // Guy, memo 2027-01-01T21-04-00: the window was "a big list of all the various spaces and agents"; it follows the
  // order of the app's own list
  it('the spaces with no organization, then each organization, then the people and agents', () => {
    expect(places.map((p) => [p.name, p.group])).toEqual([
      ['quiet', undefined],
      ['gone', undefined],
      ['waiting', undefined],
      ['busy', 'Anjou'],
      ['guy · claude', PEOPLE_HEADING],
    ]);
  });
  it('inside a heading the most recently active first, and what cannot be written to last', () => {
    const more = sharePlacesOf({
      rooms: Object.fromEntries([room('shut', { closed: { by: 'guy', ts: 1 } }), room('old'), room('new')].map((r) => [r.topic, r])),
      convs: { 't-shut': [conv('main', '', 99)], 't-old': [conv('main', '', 5)], 't-new': [conv('main', '', 50)] },
    } as never);
    expect(more.map((p) => p.name)).toEqual(['new', 'old', 'shut']);
  });
  it('its conversations inside, without the archived ones', () => {
    expect(at('busy').places!.map((c) => c.name)).toEqual(['General', 'Design']);
    // a project whose conversations are not loaded still has its main one
    expect(at('gone').places!.map((c) => c.id)).toEqual(['main']);
  });
  it('the conversation the file is in is not offered; the others of that project are', () => {
    expect(at('busy').places![1]!.closed).toBe('It is here.');
    expect(at('busy').places![0]!.closed).toBeUndefined();
    expect(at('busy').closed).toBeUndefined();
  });
  it('a project that cannot be written to is listed with its reason', () => {
    expect(at('gone').closed).toMatch(/deleted this space/);
    expect(at('waiting').closed).toMatch(/not been let in/);
    expect(at('quiet').closed).toBeUndefined();
  });
});

describe('the words that go with it', () => {
  it('say what came and from where', () => {
    expect(sharedWords(['plan.html'], 'PearDrive')).toBe('Shared plan.html from PearDrive');
    expect(sharedWords(['a', 'b'], 'PearDrive')).toBe('Shared 2 files from PearDrive');
    expect(sharedWords(['a'], null)).toBe('Shared a');
  });
});
