// The sign-in's clean-up leaves only the Spaces the sign-in made. Until 2026-12-09 it left every Space that was not a
// room, and so deleted the update channel on the publisher's Mac each time an invitation was made: no other copy was
// ever offered an update (lesson the-update-channel-was-swept-away-by-the-sign-in-cleanup).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isSignInSpace, INVITE, LOGIN, DEVICE } from '../src/login.js'
import { SPACE_NAME } from '../src/updates.js'

test('a sign-in Space is known by its name', () => {
  for (const kind of [INVITE, LOGIN, DEVICE]) assert.equal(isSignInSpace(`${kind}:a1b2c3`), true, kind)
})

test('the update channel, the debug notes and a room are not sign-in Spaces', () => {
  assert.equal(isSignInSpace(SPACE_NAME), false, 'the update channel')
  for (const name of ['rkeychat-desktop', 'rkeychat-mobile', 'rKeyChat Lab', 'notes', 'rkeychat-debug-notes', '', null, undefined,
    `${INVITE}`, `${INVITE}:`, `${INVITE}:xyz123`, `${INVITE}:a1b2c3:more`, `x${INVITE}:a1b2c3`]) {
    assert.equal(isSignInSpace(name), false, String(name))
  }
})

test('the sweep asks the name before it leaves anything', () => {
  const src = readFileSync(new URL('../src/login.js', import.meta.url), 'utf8')
  const body = src.slice(src.indexOf('async #sweep (keep)'), src.indexOf('// A: make an invitation'))
  assert.ok(body.includes('space.leave('), 'the sweep is where it was')
  assert.ok(body.indexOf('if (!isSignInSpace(s.spaceName)) continue') > 0 && body.indexOf('if (!isSignInSpace(s.spaceName)) continue') < body.indexOf('space.leave('), 'the name is asked first')
})
