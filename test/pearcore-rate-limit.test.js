// pearcore's rate limit, in the copy this app carries (vendor/pearcore-…-rate.tgz): a hundred messages a second
// from one device, counted in a second that starts again.
//
// As it came (pearcore 156a268) the count was set back once, a second after the start, and never again. So every
// hundredth message from a device, at any pace, put that device in quarantine: what it sent in the next second was
// dropped without a word to either side. Measured 2026-12-10 at ten messages a second, a tenth of the limit:
// messages 101 to 110 and 211 to 220 were dropped. The phone's copy and PearDrive's already had the fix (a second
// per device, started again by the arrival time); the desktop's copy has it since that day.
//
// The clock is the test's own (Date is mocked), so 30 seconds of messages take no time.
import { test, mock } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ThrottleManager } from 'pearcore/src/managers/throttle.manager.js'
import { MAX_FREQUENCY_THROTTLE, MAX_QUARANTINE_TIME } from 'pearcore/src/constants/messages.constants.js'

const PEER = 'a'.repeat(64)
const OTHER = 'b'.repeat(64)
const manager = () => new ThrottleManager(null, { sessionManager: { getMessageConfig: () => ({ frequencyThrottle: MAX_FREQUENCY_THROTTLE, maxQuarantineTime: MAX_QUARANTINE_TIME }) } })
/** One message arrives: counted, then asked whether it is dropped (the order pearcore's message manager uses). */
const arrives = (t, peer) => { t.updateByFrequency(peer); return t.shouldBeThrottledByFrequency(peer) }

test('a device well under the limit is never dropped, however long it talks', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 })
  const m = manager()
  const dropped = []
  for (let i = 1; i <= 300; i++) { if (arrives(m, PEER)) dropped.push(i); t.mock.timers.tick(100) } // ten a second, for 30 s
  assert.deepEqual(dropped, [], 'as it came, messages 101-110 and 211-220 were dropped here')
})

test('the limit still holds: past a hundred in one second the rest of that burst is dropped, and only that device\'s', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 2_000_000 })
  const m = manager()
  const dropped = []
  for (let i = 1; i <= 150; i++) { if (arrives(m, PEER)) dropped.push(i); t.mock.timers.tick(2) } // 150 in 0.3 s
  assert.ok(dropped.length >= 40 && dropped[0] > MAX_FREQUENCY_THROTTLE - 1, `dropped ${dropped.length}, from message ${dropped[0]}`)
  assert.equal(arrives(m, OTHER), false, 'another device is heard meanwhile')
  t.mock.timers.tick(MAX_QUARANTINE_TIME + 1_000)
  assert.equal(arrives(m, PEER), false, 'and the device is heard again once it is quiet')
})

test('a dropped message is counted, and pearcore says so in the log: no drop is invisible', () => {
  const m = manager()
  assert.equal(m.noteDropped(PEER), 1)
  assert.equal(m.noteDropped(PEER), 2)
  const src = readFileSync(new URL('../node_modules/pearcore/src/managers/message.manager.js', import.meta.url), 'utf8')
  assert.match(src, /noteDropped\(publicKey\)[\s\S]{0,200}Message dropped: sender is throttled/)
})

test('package.json names the copy that carries the fix', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.match(pkg.dependencies.pearcore, /^file:vendor\/pearcore-156a268-resume-rate-files-paths\.tgz$/)
})
