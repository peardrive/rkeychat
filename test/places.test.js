// Where a new project goes (Guy, 2026-11-29): an organization's own folder, one picked from those, or the default.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { cleanPlaces, placeOptions, placeFor, learnedPlaces } from '../src/places.js'

const settings = { workspace: '/Users/guy/Projects-rkc', places: [{ path: '/Users/guy/Anjou', orgs: ['Anjou'] }, { path: '/Users/guy/BA', orgs: ['Bitcoin Audible', 'anjou'] }] }

test('a project in an organization goes to that organization\'s first folder', () => {
  assert.equal(placeFor({ org: 'Anjou' }, settings), '/Users/guy/Anjou')
  assert.equal(placeFor({ org: 'bitcoin audible' }, settings), '/Users/guy/BA', 'names match whatever the case')
})

test('no organization, or one with no folder: the default folder', () => {
  assert.equal(placeFor({}, settings), '/Users/guy/Projects-rkc')
  assert.equal(placeFor({ org: 'Leaf' }, settings), '/Users/guy/Projects-rkc')
  assert.equal(placeFor({}, {}), `${homedir()}/rKeyChat`, 'nothing chosen yet: ~/rKeyChat')
})

test('the choices for an organization: its folders first, then the default', () => {
  assert.deepEqual(placeOptions('Anjou', settings).map((p) => [p.path, p.default]), [['/Users/guy/Anjou', false], ['/Users/guy/BA', false], ['/Users/guy/Projects-rkc', true]])
  assert.deepEqual(placeOptions(null, settings).map((p) => p.path), ['/Users/guy/Projects-rkc'])
})

test('a chosen folder must be one offered for that organization, never any path', () => {
  assert.equal(placeFor({ org: 'Anjou', place: '/Users/guy/BA' }, settings), '/Users/guy/BA')
  assert.equal(placeFor({ org: 'Anjou', place: '/Users/guy/Projects-rkc/' }, settings), '/Users/guy/Projects-rkc', 'the default is always allowed')
  assert.throws(() => placeFor({ org: 'Bitcoin Audible', place: '/Users/guy/Anjou' }, settings), /not a projects folder for Bitcoin Audible/)
  assert.throws(() => placeFor({ place: '/etc' }, settings), /not a projects folder/)
})

test('the list is cleaned: absolute paths once, ~ expanded, organizations once', () => {
  assert.deepEqual(cleanPlaces([{ path: '~/Anjou', orgs: ['Anjou', 'anjou', ' '] }, { path: `${homedir()}/Anjou/`, orgs: ['BA'] }, { path: 'relative' }, null]),
    [{ path: `${homedir()}/Anjou`, orgs: ['Anjou', 'BA'] }])
})

// 2026-12-03: Guy made a project in Bitcoin Audible; nothing was set for that organization in Settings, so it was
// offered ~/rKeyChat. The folders an organization's projects already live in are offered next.
const projects = [
  { name: 'Bitcoin Audible', folder: '/Users/guy/Podcasts/Bitcoin Audible', org: null },
  { name: '_Show Tools', folder: '/Users/guy/Podcasts/_Show Tools', org: 'Bitcoin Audible' },
  { name: 'Leaf Note by Anjou', folder: '/Users/guy/Anjou/leaf-note', org: 'Anjou' },
  { name: 'Memo by Anjou', folder: '/Users/guy/Anjou/memo-by-anjou', org: 'Anjou' },
  { name: 'Scheduler', folder: '/Users/guy/rKeyChat/scheduler', org: null },
  { name: 'Odd', folder: homedir() + '/odd', org: 'Loose' }
]

test('an organization with no folder in Settings: the folders its projects live in, the one named like it first', () => {
  const learned = learnedPlaces(projects)
  const ws = '/Users/guy/rKeyChat'
  assert.deepEqual(placeOptions('Bitcoin Audible', { workspace: ws, learned }).map((p) => p.path), ['/Users/guy/Podcasts/Bitcoin Audible', '/Users/guy/Podcasts', ws])
  assert.deepEqual(placeOptions('anjou', { workspace: ws, learned }).map((p) => p.path), ['/Users/guy/Anjou', ws])
  assert.equal(placeFor({ org: 'Bitcoin Audible' }, { workspace: ws, learned }), '/Users/guy/Podcasts/Bitcoin Audible')
  // never the home folder itself (Odd lives right in it)
  assert.deepEqual(placeOptions('Loose', { workspace: ws, learned }).map((p) => p.path), [ws])
  // no organization: only the default
  assert.deepEqual(placeOptions(null, { workspace: ws, learned }).map((p) => p.path), [ws])
})

test('a folder set in Settings comes before the learned ones, and a learned folder may be chosen', () => {
  const learned = learnedPlaces(projects)
  const settings = { workspace: '/Users/guy/rKeyChat', places: [{ path: '/Users/guy/BA', orgs: ['Bitcoin Audible'] }], learned }
  assert.deepEqual(placeOptions('Bitcoin Audible', settings).map((p) => p.path), ['/Users/guy/BA', '/Users/guy/Podcasts/Bitcoin Audible', '/Users/guy/Podcasts', '/Users/guy/rKeyChat'])
  assert.equal(placeFor({ org: 'Bitcoin Audible', place: '/Users/guy/Podcasts' }, settings), '/Users/guy/Podcasts')
  assert.throws(() => placeFor({ org: 'Anjou', place: '/Users/guy/Podcasts' }, settings))
})
