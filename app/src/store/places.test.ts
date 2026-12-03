import { describe, expect, it } from 'vitest';
import { chosenPlace, homePath, insideByDefault, placeOptions, toggleOrg } from './places';
import type { PlacesInfo } from '../types';

const info: PlacesInfo = { workspace: '/Users/guy/rKeyChat', chosen: false, places: [{ path: '/Users/guy/Anjou', orgs: ['Anjou'], exists: true }, { path: '/Users/guy/BA', orgs: ['Bitcoin Audible', 'Anjou'], exists: true }] };

describe('where a new project goes', () => {
  it("an organization's folders first, then the default", () => {
    expect(placeOptions('anjou', info).map((p) => p.path)).toEqual(['/Users/guy/Anjou', '/Users/guy/BA', '/Users/guy/rKeyChat']);
    expect(placeOptions('Bitcoin Audible', info).map((p) => p.path)).toEqual(['/Users/guy/BA', '/Users/guy/rKeyChat']);
  });
  it('no organization, or one with no folder: only the default', () => {
    expect(placeOptions('', info)).toEqual([{ path: '/Users/guy/rKeyChat', orgs: [], default: true }]);
    expect(placeOptions('Leaf', info).map((p) => p.path)).toEqual(['/Users/guy/rKeyChat']);
  });
  it('a pick is kept while it is offered; another organization falls back to its first', () => {
    const anjou = placeOptions('Anjou', info);
    expect(chosenPlace(anjou, '/Users/guy/BA')?.path).toBe('/Users/guy/BA');
    expect(chosenPlace(placeOptions('Leaf', info), '/Users/guy/BA')?.path).toBe('/Users/guy/rKeyChat');
  });
  it('paths read from home, and organizations switch on and off', () => {
    expect(homePath('/Users/guy/Anjou/leaf-note')).toBe('~/Anjou/leaf-note');
    expect(homePath('/opt/x')).toBe('/opt/x');
    expect(toggleOrg(info.places[1], 'anjou')).toEqual(['Bitcoin Audible']);
    expect(toggleOrg(info.places[0], 'Leaf')).toEqual(['Anjou', 'Leaf']);
  });
});

describe('the folders an organization already uses (2026-12-03)', () => {
  const info: PlacesInfo = { workspace: '/Users/guy/rKeyChat', chosen: false, places: [], learned: [{ path: '/Users/guy/Podcasts/Bitcoin Audible', orgs: ['Bitcoin Audible'], learned: true }, { path: '/Users/guy/Podcasts', orgs: ['Bitcoin Audible'], learned: true }] };
  it('nothing set in Settings: the folders its projects live in come before the default', () => {
    expect(placeOptions('Bitcoin Audible', info).map((p) => p.path)).toEqual(['/Users/guy/Podcasts/Bitcoin Audible', '/Users/guy/Podcasts', '/Users/guy/rKeyChat']);
    expect(chosenPlace(placeOptions('Bitcoin Audible', info), null)?.path).toBe('/Users/guy/Podcasts/Bitcoin Audible');
    expect(placeOptions('Anjou', info).map((p) => p.path)).toEqual(['/Users/guy/rKeyChat']);
  });
  it('a chosen folder that already is a project, or a projects folder, is where the new one goes inside', () => {
    expect(insideByDefault('/Users/guy/Podcasts/Bitcoin Audible', ['/Users/guy/Podcasts/Bitcoin Audible'], info)).toBe(true);
    expect(insideByDefault('/Users/guy/Podcasts/', [], info)).toBe(true);
    expect(insideByDefault('/Users/guy/rKeyChat', [], info)).toBe(true);
    expect(insideByDefault('/Users/guy/code/my-app', ['/Users/guy/Podcasts/Bitcoin Audible'], info)).toBe(false);
  });
});
