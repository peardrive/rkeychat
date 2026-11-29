import { describe, expect, it } from 'vitest';
import { chosenPlace, homePath, placeOptions, toggleOrg } from './places';
import type { PlacesInfo } from '../types';

const info: PlacesInfo = { workspace: '/Users/me/rKeyChat', chosen: false, places: [{ path: '/Users/me/Anjou', orgs: ['Anjou'], exists: true }, { path: '/Users/me/BA', orgs: ['Bitcoin Audible', 'Anjou'], exists: true }] };

describe('where a new project goes', () => {
  it("an organization's folders first, then the default", () => {
    expect(placeOptions('anjou', info).map((p) => p.path)).toEqual(['/Users/me/Anjou', '/Users/me/BA', '/Users/me/rKeyChat']);
    expect(placeOptions('Bitcoin Audible', info).map((p) => p.path)).toEqual(['/Users/me/BA', '/Users/me/rKeyChat']);
  });
  it('no organization, or one with no folder: only the default', () => {
    expect(placeOptions('', info)).toEqual([{ path: '/Users/me/rKeyChat', orgs: [], default: true }]);
    expect(placeOptions('Leaf', info).map((p) => p.path)).toEqual(['/Users/me/rKeyChat']);
  });
  it('a pick is kept while it is offered; another organization falls back to its first', () => {
    const anjou = placeOptions('Anjou', info);
    expect(chosenPlace(anjou, '/Users/me/BA')?.path).toBe('/Users/me/BA');
    expect(chosenPlace(placeOptions('Leaf', info), '/Users/me/BA')?.path).toBe('/Users/me/rKeyChat');
  });
  it('paths read from home, and organizations switch on and off', () => {
    expect(homePath('/Users/me/Anjou/leaf-note')).toBe('~/Anjou/leaf-note');
    expect(homePath('/opt/x')).toBe('/opt/x');
    expect(toggleOrg(info.places[1], 'anjou')).toEqual(['Bitcoin Audible']);
    expect(toggleOrg(info.places[0], 'Leaf')).toEqual(['Anjou', 'Leaf']);
  });
});
