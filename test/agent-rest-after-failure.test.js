// 2026-12-03: the Mac app was moved into another folder while it ran. The program its agents are started with was
// no longer there, so every start failed at once. Each try wrote "woken by …" to the room, the line was a change,
// the change woke the agent again: 42,000 tries, a daemon at 100% CPU that stopped answering, and the page listed
// "hit an error" hundreds of times. A failed turn now rests (5 s, doubling to five minutes); only something new
// from a person ends the rest early, once.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { AgentRunner, REST_FIRST } from '../src/agents.js'
import { AcpProcess, MOVED } from '../src/acp.js'

function fakeRoom () {
  const room = new EventEmitter()
  const me = 'pear-key'
  let msgs = [{ id: 'm1', kind: 'msg', name: 'guy', human: true, text: 'look at these links', ts: 1, mentions: [] }]
  Object.assign(room, {
    topic: 't1',
    cfg: { name: 'Bitcoin Audible' },
    local: { pear: { signer: { ref: me } } },
    state: { isActive: () => true, status: () => 'active' },
    agentState: new Map(),
    conversations: () => [{ conv: 'main', archived: false }],
    triggersFor: () => msgs.map((m) => ({ ...m })),
    budget: () => ({ allows: () => true, describe: () => '', remaining: Infinity, limit: Infinity }),
    log: () => msgs,
    participantsList: () => [],
    conversation: () => null,
    charter: () => ({ text: '', order: [] }),
    ruleFor: () => ({}),
    style: () => 'brief',
    tries: 0,
    lines: 0,
    // like the real room: a line written is a change (#busyTick)
    activity: async () => { room.lines++; room.emit('changed'); return {} },
    setAgentState: (name, state) => { room.agentState.set(name, state); room.emit('agent-state', { name, state }) },
    say: (m) => { msgs = [...msgs, m]; room.emit('record') }
  })
  return room
}

const settle = () => new Promise((r) => setTimeout(r, 200))

test('an agent that cannot start rests after a failure instead of trying again on every change', async () => {
  const room = fakeRoom()
  const runner = new AgentRunner(room, 'pear', { kind: 'claude', via: 'acp', dir: '/tmp' })
  const errors = []
  room.on('agent-error', (e) => errors.push(e))
  // the process fails at once, like a program that is gone
  const orig = AcpProcess.prototype.prompt
  AcpProcess.prototype.prompt = function () { room.tries++; return Promise.reject(new Error('spawn ENOENT')) }
  try {
    runner.poke()
    await settle()
    for (let i = 0; i < 50; i++) room.emit('changed')
    await settle()
    assert.equal(room.tries, 1, `tried ${room.tries} times: ${errors.map((e) => e.error).join(' / ')}`)
    assert.equal(errors.length, 1)
    assert.equal(room.agentState.get('pear'), 'error')
    // a person says something new: one more try at once, and again a rest
    room.say({ id: 'm2', kind: 'msg', name: 'guy', human: true, text: 'hello?', ts: 2, mentions: [] })
    await settle()
    for (let i = 0; i < 50; i++) room.emit('changed')
    await settle()
    assert.equal(room.tries, 2, `tried ${room.tries} times after the person spoke`)
    const t = runner.turns.get('main')
    assert.ok(t.restUntil - Date.now() > REST_FIRST, 'the second failure rests longer than the first')
  } finally {
    AcpProcess.prototype.prompt = orig
    runner.stop()
  }
})

test('a seat whose program is gone says to reopen the app, not "spawn … ENOENT"', async () => {
  const p = new AcpProcess({ name: 'pear', room: { topic: 't1' }, bridge: { kind: 'claude', via: 'acp', dir: '/tmp' } })
  const real = process.execPath
  Object.defineProperty(process, 'execPath', { value: '/nowhere/rKeyChat Beta.app/Contents/MacOS/Electron', configurable: true, writable: true })
  try {
    await assert.rejects(p.prompt('hi'), (err) => err.message === MOVED('/nowhere/rKeyChat Beta.app/Contents/MacOS/Electron'))
  } finally {
    Object.defineProperty(process, 'execPath', { value: real, configurable: true, writable: true })
    p.stop()
  }
})
