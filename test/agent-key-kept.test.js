// An agent's key file is never written over (src/config.js: addParticipant, agentKeyAt, writeKeyFile).
//
// 2026-12-12: the MacBook lost its config. Every agent's folder was still on the disk, with the agent's key, its
// account and its place in every conversation in `<folder>/.rkeychat/agent.json`. The device had only forgotten
// them. Adding an agent in such a folder wrote a new key over the one that was there: "New project" on an old
// folder would have ended the agent it was meant to bring back.
//
// Run as `npm test`, or `node --import ./test/setup.mjs --test test/agent-key-kept.test.js`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addParticipant, agentKeyAt, agentKeyFileIn, agentLivingIn, agentSession, participantSigners, newIdentity } from '../src/config.js'

const bridge = { kind: 'claude', dir: '/nowhere' }
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-agent-key-'))
  return { dir, keyFile: join(dir, '.rkeychat', 'agent.json'), done: () => rmSync(dir, { recursive: true, force: true }) }
}
const device = () => ({ participants: {} }) // a config that knows no agent: a new device, or one that forgot

test('a first agent in a folder gets a key of its own, readable by its owner only', () => {
  const f = folder()
  try {
    const cfg = device()
    assert.equal(agentKeyAt(f.keyFile), null, 'nothing is there before')
    const p = addParticipant(cfg, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    assert.equal(statSync(f.keyFile).mode & 0o777, 0o600)
    assert.deepEqual(agentKeyAt(f.keyFile), { name: 'house-manager', suite: 'ed25519', ref: p.ref })
    assert.deepEqual(readdirSync(join(f.dir, '.rkeychat')), ['agent.json'], 'and nothing is left beside it')
    assert.equal(cfg.participants['house-manager'].secretKey, undefined, 'the config holds the pointer, not the key')
  } finally { f.done() }
})

test('a device that forgot the agent takes it back under the key that is in the folder', () => {
  const f = folder()
  try {
    const before = device()
    const first = addParticipant(before, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    agentSession(before.participants['house-manager'], 'topic-of-the-project', 'the-conversation-it-was-in')
    const bytes = readFileSync(f.keyFile)

    const after = device() // the config is gone; the folder is not
    const back = addParticipant(after, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    assert.equal(back.ref, first.ref, 'the same key')
    assert.ok(readFileSync(f.keyFile).equals(bytes), 'the file is as it was, to the byte')
    assert.equal(agentSession(after.participants['house-manager'], 'topic-of-the-project'), 'the-conversation-it-was-in', 'and it is where it was in the conversation')
    const signers = participantSigners(after)
    assert.equal(signers['house-manager'].signer.ref, first.ref, 'and it signs as itself')
  } finally { f.done() }
})

test('another name on that folder is refused, and the key stays', () => {
  const f = folder()
  try {
    addParticipant(device(), 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    const bytes = readFileSync(f.keyFile)
    const cfg = device()
    assert.throws(() => addParticipant(cfg, 'somebody-else', { role: 'agent', bridge, keyFile: f.keyFile }), /already holds the key of @house-manager/)
    assert.ok(readFileSync(f.keyFile).equals(bytes))
    assert.deepEqual(cfg.participants, {}, 'and the device was told nothing')
  } finally { f.done() }
})

test('a file that is there and is not a key is refused, and stays', () => {
  const f = folder()
  try {
    mkdirSync(join(f.dir, '.rkeychat'), { recursive: true })
    for (const text of ['not json at all', '{"name":"house-manager"}', '']) {
      writeFileSync(f.keyFile, text)
      const cfg = device()
      assert.throws(() => addParticipant(cfg, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile }), /not written over/)
      assert.equal(readFileSync(f.keyFile, 'utf8'), text)
      assert.deepEqual(cfg.participants, {})
    }
  } finally { f.done() }
})

test('writing where a conversation stands keeps the key, and leaves nothing beside the file', () => {
  const f = folder()
  try {
    const cfg = device()
    const p = addParticipant(cfg, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    for (let i = 0; i < 5; i++) agentSession(cfg.participants['house-manager'], `topic-${i}`, `session-${i}`)
    assert.equal(agentKeyAt(f.keyFile).ref, p.ref)
    assert.equal(agentSession(cfg.participants['house-manager'], 'topic-3'), 'session-3')
    assert.deepEqual(readdirSync(join(f.dir, '.rkeychat')), ['agent.json'])
    assert.equal(statSync(f.keyFile).mode & 0o777, 0o600)
  } finally { f.done() }
})

test('a key replaced on purpose keeps the file that was there', () => {
  const f = folder()
  try {
    const cfg = device()
    const first = addParticipant(cfg, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile }).ref
    const bytes = readFileSync(f.keyFile)
    const next = newIdentity(cfg, 'house-manager')
    assert.notEqual(next.session, first, 'a new key')
    assert.equal(agentKeyAt(f.keyFile).ref, next.session)
    const kept = readdirSync(join(f.dir, '.rkeychat', 'agent-kept'))
    assert.equal(kept.length, 1)
    const keptFile = join(f.dir, '.rkeychat', 'agent-kept', kept[0])
    assert.ok(readFileSync(keptFile).equals(bytes), 'the file before, to the byte')
    assert.equal(statSync(keptFile).mode & 0o777, 0o600)
  } finally { f.done() }
})

test('a project made of a folder takes the agent that lives there, or is refused before anything is made', () => {
  const f = folder()
  try {
    assert.equal(agentKeyFileIn(f.dir), f.keyFile)
    assert.equal(agentLivingIn(device(), f.dir), null, 'an empty folder: nobody lives there')
    const ref = addParticipant(device(), 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile }).ref

    // a device that forgot: the folder says who its agent is, whatever name the new project would have given it
    assert.deepEqual(agentLivingIn(device(), f.dir), { name: 'house-manager', ref })

    // a device that still knows this agent: the same one
    const knows = device()
    addParticipant(knows, 'house-manager', { role: 'agent', bridge, keyFile: f.keyFile })
    assert.deepEqual(agentLivingIn(knows, f.dir), { name: 'house-manager', ref })

    // a device with somebody else under that name: refused, in words, and the key stays
    const other = folder()
    try {
      const taken = device()
      addParticipant(taken, 'house-manager', { role: 'agent', bridge, keyFile: other.keyFile })
      const bytes = readFileSync(f.keyFile)
      assert.throws(() => agentLivingIn(taken, f.dir), /already has another @house-manager/)
      assert.ok(readFileSync(f.keyFile).equals(bytes))
    } finally { other.done() }
  } finally { f.done() }
})
