// Peers' invitations (2026-12-08): one link and one yes let a person into every project of an organization; the
// harness is invitation-yes.test.js's (two devices on a wire of event emitters, no network).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { generate } from 'rkey'
import { encodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { Login, LOOK_AGAIN } from '../src/login.js'
import { envelope } from '../src/proto.js'

const soon = (ms = 20) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await soon(10) } return fn() }
const TOPIC = 'c'.repeat(64)
const ROOM = { name: 'lab', sharelink: encodeShareLink({ spaceName: 'lab', publicKey: 'd'.repeat(64), nonce: 'e'.repeat(24) }), root: 'ed25519:' + '1'.repeat(64), topic: 'f'.repeat(64) }

/** A wire both devices are on. `cut(name)` drops everything that device sends from then on. */
function wire () {
  const ends = new Map(); const silent = new Set(); const sent = []
  return {
    sent,
    cut: (name) => silent.add(name),
    join (name, publicKey) {
      const emitter = new EventEmitter(); ends.set(name, emitter)
      return {
        emitter,
        send (space, content) {
          sent.push({ from: name, type: content.type })
          if (silent.has(name)) return Promise.resolve()
          for (const [other, e] of ends) if (other !== name) setImmediate(() => e.emit('SpaceMessage', { message: { topic: space.topicHash, publicKey, space }, content }))
          return Promise.resolve()
        }
      }
    }
  }
}

function device (net, name, { human, owns = null, managers = undefined } = {}) {
  const key = generate('ed25519'); const person = generate('ed25519'); const account = generate('bip340')
  const publicKey = (name === 'host' ? 'a' : 'b').repeat(64)
  const end = net.join(name, publicKey)
  const approved = []; const joined = []; const events = []
  const room = owns && { isOwner: true, topic: owns.topic, cfg: owns, state: null, approve: async (request, opts) => { approved.push({ request, opts }) } }
  const spaces = []
  const app = {
    device: key,
    cfg: { deviceName: name, root: owns ? { ref: owns.root } : null, rooms: [], participants: { [human]: { role: 'human' } } },
    participants: { [human]: { signer: person, role: 'human' } },
    rooms: new Map(room ? [[room.topic, { room }]] : []),
    find: (k) => (room && k === room.cfg.name ? { room } : null),
    // the owner's device holds the room's root; a guest's device has an account of its own (made when it first joins)
    root: () => (owns ? { ref: owns.root } : account),
    emit: (type, body) => events.push({ type, ...body }),
    joinRoom: async (card) => { joined.push(card) },
    core: {
      managers,
      emitter: end.emitter,
      messages: { send: end.send },
      space: {
        create: async ({ spaceName }) => { const s = { topicHash: TOPIC, sharelink: encodeShareLink({ spaceName, publicKey, nonce: '9'.repeat(24) }) }; spaces.push(s); return s },
        join: async (sharelink) => { const s = { topicHash: TOPIC, sharelink }; spaces.push(s); return s },
        list: async () => spaces,
        leave: async () => {}
      }
    }
  }
  return { app, login: new Login(app), approved, joined, events, key, person }
}

test('an organization invitation lets the person into every project of it, with one yes, as a guest', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  const guest = device(net, 'guest', { human: 'bob' })
  // the host owns two projects in "Anjou" and one elsewhere
  const second = { name: 'pearcast', sharelink: ROOM.sharelink, root: ROOM.root, topic: '7'.repeat(64) }
  const third = { name: 'family', sharelink: ROOM.sharelink, root: ROOM.root, topic: '8'.repeat(64) }
  const first = host.app.rooms.get(ROOM.topic).room
  first.appInfo = () => ({ org: 'Anjou' })
  for (const [cfg, org] of [[second, 'Anjou'], [third, null]]) {
    host.app.rooms.set(cfg.topic, { room: { isOwner: true, topic: cfg.topic, cfg, state: null, appInfo: () => ({ org }), approve: async (request, opts) => { host.approved.push({ request, opts, room: cfg.name }) } } })
  }

  const offer = await host.login.offer({ org: 'Anjou' })
  assert.equal(offer.action, 'org')
  assert.equal(offer.rooms, 2)
  const claim = guest.login.claim(offer.code)
  await until(() => host.events.find((e) => e.type === 'login-ask'))
  await host.login.grant(offer.topic)
  const done = await claim
  assert.deepEqual(done.joined.sort(), ['lab', 'pearcast'], 'both of the organization’s projects, not the third')
  assert.equal(host.approved.length, 2)
  assert.ok(host.approved.every((a) => a.opts.asOwner === false), 'an organization invitation makes nobody an owner')
})

test('an organization with no project of yours cannot be invited to', async () => {
  const net = wire()
  const host = device(net, 'host', { human: 'alice', owns: ROOM })
  await assert.rejects(host.login.offer({ org: 'Nowhere' }), /no project in "Nowhere"/)
})
