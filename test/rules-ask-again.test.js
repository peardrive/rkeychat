// A project that was joined and whose rules have not arrived asks again by itself (src/space-ask.js).
//
// Guy, 2026-12-10: "i added a project in the Bitcoin Audible organization i created on my macbook didn't sync or get
// added to my phone." The phone had joined it and said so once; nobody answered; nothing said it again until the
// phone reconnected eight minutes later. And the rule for the fix: "have that new code AUTOMATICALLY and properly
// download and sync the project": no person, no agent, nothing to press.
//
// The clock here is a list of waits the test runs by hand. The two-device run on a network of its own is
// docs/how-a-project-reaches-a-device.md.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { askUntilArrived, announceToAll, askDelay, ASK_STEPS } from '../src/space-ask.js'
import { generate } from 'rkey'

/** Timers the test fires itself: `next()` runs the one waiting and says how long it was to wait. */
function clock () {
  const waiting = []
  return {
    timers: { set: (fn, ms) => { const t = { fn, ms }; waiting.push(t); return t }, clear: (t) => { const i = waiting.indexOf(t); if (i >= 0) waiting.splice(i, 1) } },
    get pending () { return waiting.length },
    async next () { const t = waiting.shift(); await t.fn(); return t.ms }
  }
}

test('the waits grow and then hold: a few seconds, then longer, never more than ten minutes', () => {
  assert.equal(askDelay(0), 4_000)
  for (let i = 1; i < ASK_STEPS.length; i++) assert.ok(ASK_STEPS[i] > ASK_STEPS[i - 1])
  assert.equal(askDelay(999), 600_000)
  assert.equal(askDelay(-3), 4_000)
})

test('a room that has its rules never asks: one look, then nothing', async () => {
  const c = clock(); let asked = 0; const arrived = []
  askUntilArrived({ has: () => true, announce: () => { asked++; return 1 }, onArrived: (n) => arrived.push(n), timers: c.timers })
  assert.equal(await c.next(), 4_000)
  assert.equal(asked, 0)
  assert.deepEqual(arrived, [0])
  assert.equal(c.pending, 0)
})

test('a room without its rules asks again, at longer waits, and stops the moment they are there', async () => {
  const c = clock(); let there = false; const asks = []; const arrived = []
  askUntilArrived({ has: () => there, announce: () => 2, onAsk: (n, heard) => asks.push([n, heard]), onArrived: (n) => arrived.push(n), timers: c.timers })
  const waits = []
  for (let i = 0; i < 4; i++) waits.push(await c.next())
  assert.deepEqual(waits, [4_000, 8_000, 15_000, 30_000])
  assert.deepEqual(asks, [[1, 2], [2, 2], [3, 2], [4, 2]])
  there = true
  await c.next()
  assert.deepEqual(arrived, [4])
  assert.equal(asks.length, 4, 'no ask once the rules are there')
  assert.equal(c.pending, 0)
})

test('with nobody connected nothing is counted: the first ask that somebody hears is the first', async () => {
  const c = clock(); let heard = 0; const asks = []
  askUntilArrived({ has: () => false, announce: () => heard, onAsk: (n) => asks.push(n), timers: c.timers })
  assert.equal(await c.next(), 4_000)
  assert.equal(await c.next(), 4_000, 'the look-again keeps its first pace while nobody is there')
  assert.deepEqual(asks, [])
  heard = 1
  await c.next()
  assert.deepEqual(asks, [1])
})

test('a look or an ask that fails does not end the asking', async () => {
  const c = clock(); let n = 0
  askUntilArrived({ has: () => { throw new Error('the database is busy') }, announce: () => { n++; throw new Error('the connection closed') }, timers: c.timers })
  await c.next(); await c.next()
  assert.equal(n, 2)
  assert.equal(c.pending, 1)
})

test('stopping the room stops the asking', async () => {
  const c = clock(); let n = 0
  const a = askUntilArrived({ has: () => false, announce: () => { n++; return 1 }, timers: c.timers })
  await c.next()
  a.stop()
  assert.equal(c.pending, 0)
  assert.equal(n, 1)
})

// ---------- what is said, and to whom ----------

function fakeCore ({ connections, topics }) {
  const key = generate('ed25519')
  const hex = (ref) => ref.slice(ref.indexOf(':') + 1)
  const sent = []
  return {
    sent,
    managers: {
      connection: {
        swarmInstance: { connections: new Set(connections) },
        discoveryMap: Object.fromEntries(topics.map((t) => [t, {}])),
        sessionManager: { getCredentials: () => ({ publicKey: hex(key.ref), secretKey: Buffer.from(key.secretKey).toString('hex') }) },
        update: async () => { throw new Error('pearcore\'s own update is not what says it again') }
      },
      message: { sendMessageToSocket: async (message, socket) => { if (socket.broken) throw new Error('closed'); sent.push({ to: socket.name, message }) } }
    }
  }
}

test('the announcement goes on every live connection, also a second one to the same device, and never on a closed one', async () => {
  const peer = Buffer.alloc(32, 7)
  const first = { name: 'first', remotePublicKey: peer }
  const second = { name: 'second', remotePublicKey: peer } // both devices dialed: pearcore keeps one of the two on record
  const closed = { name: 'closed', remotePublicKey: Buffer.alloc(32, 9), destroyed: true }
  const topics = ['a'.repeat(64), 'b'.repeat(64)]
  const core = fakeCore({ connections: [first, second, closed], topics })
  const n = await announceToAll(core, { now: 1_000 })
  assert.equal(n, 2)
  assert.deepEqual(core.sent.map((s) => s.to).sort(), ['first', 'second'])
  const m = core.sent[0].message
  assert.equal(m.type, 'SpaceHashList')
  assert.deepEqual(m.payload, topics, 'it says every project this device holds, the new one among them')
  assert.ok(m.signature && m.nonce, 'signed, with a nonce of its own: a device that hears it twice answers twice')
})

test('several rooms asking in the same moment share one announcement; a later ask is a new one', async () => {
  const core = fakeCore({ connections: [{ name: 'one', remotePublicKey: Buffer.alloc(32, 1) }], topics: ['c'.repeat(64)] })
  assert.equal(await announceToAll(core, { now: 10_000 }), 1)
  assert.equal(await announceToAll(core, { now: 10_500 }), 1, 'the second room is told how many heard the first')
  assert.equal(core.sent.length, 1)
  assert.equal(await announceToAll(core, { now: 14_000 }), 1)
  assert.equal(core.sent.length, 2)
  assert.notEqual(core.sent[0].message.nonce, core.sent[1].message.nonce)
})

test('nobody connected: nothing is said and the answer is 0', async () => {
  const core = fakeCore({ connections: [], topics: ['d'.repeat(64)] })
  assert.equal(await announceToAll(core, { now: 1 }), 0)
  assert.equal(await announceToAll({ managers: { connection: { swarmInstance: null } } }), 0)
})
