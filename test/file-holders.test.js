// Where a file that is not on this device stands: its devices are off, a device was not heard from, or no device
// holds it any more (Guy, 2026-12-30: "There's a ton from "Claude-studio" that still aren't responding or available
// on mobile": twelve files no device held answered "nobody online has this file right now" at every touch).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HEARD_SETTLE, STAMP_EVERY, emptyHolders, heldBy, noHolderReason, noteHolders, readHolders } from '../src/file-holders.js'

const DAY = 86_400_000
const T0 = 1_800_000_000_000
const file = { hash: 'aa', ts: T0 }
const mac = { key: 'k-mac', name: 'MacBook' }
const mini = { key: 'k-mini', name: 'Mac mini' }
const none = () => []
const on = (...keys) => (key) => keys.includes(key)

test('a device that is on and lists the file: nothing to say, a touch brings it down', () => {
  const kept = emptyHolders()
  assert.equal(heldBy(kept, file, { devices: [mac], said: ['k-mac'], online: on('k-mac') }), null)
})

test('the holder is remembered after a restart, and the file says its device is off', () => {
  const kept = emptyHolders()
  assert.equal(noteHolders(kept, { files: [file], said: () => ['k-mini'], asked: ['k-mini'], now: T0 + 1000 }), true)
  // the app starts again: pearcore's own list is empty, the Mini is off
  const again = readHolders(JSON.parse(JSON.stringify(kept)))
  const held = heldBy(again, file, { devices: [mac, mini], said: [], online: on('k-mac') })
  assert.equal(held.state, 'off')
  assert.deepEqual(held.devices, [{ name: 'Mac mini', at: T0 + 1000 }])
  assert.match(noHolderReason(held, 1), /is off \(Mac mini\)/)
})

test('nobody listed says nothing by itself: a device that was not heard from may hold it', () => {
  const kept = emptyHolders()
  // the Mac was asked after the file was shared and has none; the Mini was never heard from
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY })
  const held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on('k-mac') })
  assert.equal(held.state, 'unknown')
  assert.deepEqual(held.devices.map((d) => d.name), ['Mac mini'])
  assert.match(noHolderReason(held, 1), /nobody online has this file right now \(1 peer/)
})

test('every device asked after the file was shared, none holds it: no device holds it any more', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY })
  noteHolders(kept, { files: [file], said: none, asked: ['k-mini'], now: T0 + 2 * DAY })
  // both are off now: what they said stands
  const held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on() })
  assert.deepEqual(held, { state: 'nobody' })
  assert.equal(noHolderReason(held, 0), 'no device holds this file any more')
})

test('a device asked before the file was shared was not asked about it', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [], said: none, asked: ['k-mac', 'k-mini'], now: T0 - DAY })
  const held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on() })
  assert.equal(held.state, 'unknown')
  assert.equal(held.devices.length, 2)
})

test('a device asked while another still held the file may have taken it since: asked again first', () => {
  const kept = emptyHolders()
  // the Mini held it on day 1, when the Mac was asked and had none
  noteHolders(kept, { files: [file], said: () => ['k-mini'], asked: ['k-mac', 'k-mini'], now: T0 + DAY })
  // day 2: the Mini says it no longer holds it; the Mac is off
  noteHolders(kept, { files: [file], said: none, asked: ['k-mini'], now: T0 + 2 * DAY })
  let held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on('k-mini') })
  assert.equal(held.state, 'unknown', 'the Mac was last asked while the Mini held it')
  assert.deepEqual(held.devices.map((d) => d.name), ['MacBook'])
  // day 3: the Mac is asked, has none
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + 3 * DAY })
  held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on('k-mac') })
  assert.equal(held.state, 'nobody')
})

test('a holder that is connected but not yet asked keeps its place; one that is asked and lists nothing loses it', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: () => ['k-mini'], asked: ['k-mini'], now: T0 + 1000 })
  noteHolders(kept, { files: [file], said: none, asked: [], now: T0 + 2000 }) // just connected: its word is not in
  assert.ok(kept.holders.aa['k-mini'])
  noteHolders(kept, { files: [file], said: none, asked: ['k-mini'], now: T0 + 3000 + HEARD_SETTLE })
  assert.equal(kept.holders.aa, undefined)
})

// 2026-12-30: a device that is on, held the file and has not sent its list yet (pearcore sends it once, after the
// project's sync) was counted as off, and when it was the only one, the file could be called "on no device".
test('a holder that is on and does not list the file yet has not said: never "off", never "no device"', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: () => ['k-mini'], asked: ['k-mini', 'k-mac'], now: T0 + 1000 })
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY }) // the Mini just came: not asked
  const held = heldBy(kept, file, { devices: [mac, mini], said: [], online: on('k-mac', 'k-mini') })
  assert.equal(held.state, 'unknown')
  assert.deepEqual(held.devices.map((d) => d.name), ['Mac mini'])
  // with the Mini off it is the Mini's, which is off
  assert.equal(heldBy(kept, file, { devices: [mac, mini], said: [], online: on('k-mac') }).state, 'off')
})

test('a holder that is no longer a device of the project is nobody to wait for', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: () => ['k-gone'], asked: ['k-gone'], now: T0 + 1000 })
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY })
  // k-gone left the project (the account's move): the Mac is the only device, it was asked since
  assert.deepEqual(heldBy(kept, file, { devices: [mac], said: [], online: on('k-mac') }), { state: 'nobody' })
})

test('the file found again: it is listed, and what was kept is no longer said', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY })
  assert.equal(heldBy(kept, file, { devices: [mac], said: [], online: on('k-mac') }).state, 'nobody')
  assert.equal(heldBy(kept, file, { devices: [mac], said: ['k-mac'], online: on('k-mac') }), null)
})

test('the disk is written when something changed, not for a date that moved a little', () => {
  const kept = emptyHolders()
  const look = (now) => noteHolders(kept, { files: [file], said: () => ['k-mac'], asked: ['k-mac'], now })
  assert.equal(look(T0), true)
  assert.equal(look(T0 + 20_000), false)
  assert.equal(look(T0 + 40_000), false)
  assert.equal(kept.asked['k-mac'], T0 + 40_000, 'what is in memory is exact')
  assert.equal(look(T0 + STAMP_EVERY + 1), true)
  // a file that is no longer among the project's files is forgotten
  assert.equal(noteHolders(kept, { files: [], said: none, asked: [], now: T0 + STAMP_EVERY + 2 }), true)
  assert.deepEqual(kept.holders, {}); assert.deepEqual(kept.last, {})
})

test('a "no" said in the holder\'s last minutes does not count: the disk may be that far behind', () => {
  const kept = emptyHolders()
  noteHolders(kept, { files: [file], said: () => ['k-gone'], asked: ['k-gone'], now: T0 + DAY })
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY + STAMP_EVERY - 1 })
  assert.equal(heldBy(kept, file, { devices: [mac], said: [], online: on('k-mac') }).state, 'unknown')
  noteHolders(kept, { files: [file], said: none, asked: ['k-mac'], now: T0 + DAY + STAMP_EVERY + 1 })
  assert.equal(heldBy(kept, file, { devices: [mac], said: [], online: on('k-mac') }).state, 'nobody')
})

test('what is read from the disk is never trusted to have its shape', () => {
  for (const bad of [null, undefined, 3, 'x', [], { holders: [], last: 'no', asked: null }]) {
    const kept = readHolders(bad)
    assert.deepEqual(kept, emptyHolders())
    assert.equal(heldBy(kept, file, { devices: [], said: [], online: on() }).state, 'nobody')
  }
})
