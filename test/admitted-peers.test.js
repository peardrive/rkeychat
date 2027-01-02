// A device in one of this device's projects is never shut out by pearcore's rate limit (src/admitted-peers.js).
//
// The case is the one measured on Guy's iPhone, 2026-12-28: the phone had just started, the MacBook sent 110
// messages in one second (34 projects each saying where they stand) and 46 in the next, the answer to the phone's
// request for a file among them. The phone's pearcore dropped all 46, and the file never came down.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ThrottleManager } from 'pearcore/src/managers/throttle.manager.js'
import { MAX_FREQUENCY_THROTTLE, MAX_QUARANTINE_TIME } from 'pearcore/src/constants/messages.constants.js'
import { admittedKeys, exemptAdmitted } from '../src/admitted-peers.js'

const MAC = 'a'.repeat(64)
const STRANGER = 'b'.repeat(64)
const AGENT = 'c'.repeat(64)
const throttle = () => new ThrottleManager(null, { sessionManager: { getMessageConfig: () => ({ frequencyThrottle: MAX_FREQUENCY_THROTTLE, maxQuarantineTime: MAX_QUARANTINE_TIME }) } })
const room = (members) => ({ members: () => members })
const member = (key, status = 'active') => ({ ref: `ed25519:${key}`, status, scope: ['host'] })
/** One message arrives: counted, then asked whether it is dropped (the order pearcore's message manager uses). */
const arrives = (t, peer) => { t.updateByFrequency(peer); return t.shouldBeThrottledByFrequency(peer) }
/** The burst of the phone's start: 110 messages in the first second, 46 in the next; the 130th is the file's answer. */
const burst = (t, m, peer) => {
  const dropped = []
  for (let i = 1; i <= 110; i++) { if (arrives(m, peer)) dropped.push(i); t.mock.timers.tick(9) }
  for (let i = 111; i <= 156; i++) { if (arrives(m, peer)) dropped.push(i); t.mock.timers.tick(20) }
  return dropped
}

test('the burst of a start from a device in one of our projects: nothing is dropped, the file\'s answer arrives', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const m = throttle()
  const core = { managers: { throttle: m } }
  assert.equal(exemptAdmitted(core, () => [room([member(MAC)])]), true)
  assert.deepEqual(burst(t, m, MAC), [])
})

test('without it, that burst loses the file\'s answer (what happened on the phone)', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 })
  const dropped = burst(t, throttle(), MAC)
  assert.ok(dropped.includes(130), `dropped ${dropped.length}: ${dropped[0]}…${dropped.at(-1)}`)
})

test('a stranger is still held to the limit, in the same second', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 })
  const m = throttle()
  exemptAdmitted({ managers: { throttle: m } }, () => [room([member(MAC)])])
  assert.ok(burst(t, m, STRANGER).length >= 40)
  assert.equal(arrives(m, MAC), false)
})

test('who is admitted: the active devices of every room, and nobody else', () => {
  const rooms = [
    room([member(MAC), member(STRANGER, 'revoked'), { ref: 'label:someone', status: 'active' }]),
    room([member(AGENT)]),
    { members: () => { throw new Error('a room that is closing') } },
    null
  ]
  assert.deepEqual([...admittedKeys(rooms)].sort(), [MAC, AGENT])
})

test('a device that was removed is a stranger again at the next look', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 })
  const m = throttle()
  const members = [member(MAC)]
  exemptAdmitted({ managers: { throttle: m } }, () => [room(members)], { every: 5000 })
  assert.equal(m.isExempt(MAC), true)
  members[0] = member(MAC, 'revoked')
  assert.equal(m.isExempt(MAC), true, 'the list is kept for five seconds')
  t.mock.timers.tick(5001)
  assert.equal(m.isExempt(MAC), false)
})

test('a pearcore that has no such exemption is left as it is', () => {
  const old = { managers: { throttle: {} } }
  assert.equal(exemptAdmitted(old, () => []), false)
  assert.deepEqual(old.managers.throttle, {})
  assert.equal(exemptAdmitted({}, () => []), false)
})

test('the app sets it where every way of running passes: the App, made once per device', () => {
  const src = readFileSync(new URL('../src/daemon.js', import.meta.url), 'utf8')
  assert.match(src, /constructor \(\{ cfg, core, device(, book = null)? \}\)[\s\S]{0,600}exemptAdmitted\(core, \(\) => \[\.\.\.this\.rooms\.values\(\)\]\.map\(\(r\) => r\.room\)\)/)
})
