// 2026-12-08, 0.3.19: the desktop froze (typing took five seconds to show). The main process was at 100%: an agent's
// state change emits 'presence', and since the always-ready change every 'presence' woke every agent, whose check set
// a state again. A device's own presence must not wake its agents; another device's wakes them at most once in two
// seconds (a CPU profile showed setAgentState → emit → poke → #offer → setAgentState, 93% of the time).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { AgentRunner } from '../src/agents.js'

function fakeRoom () {
  const room = new EventEmitter()
  Object.assign(room, {
    topic: 't1', cfg: { name: 'Lab' }, local: {}, state: null, agentState: new Map(),
    conversations: () => [{ conv: 'main', archived: false }],
    setAgentState: (name, state) => { room.agentState.set(name, state); room.emit('agent-state', { name, state }); room.emit('presence') }
  })
  return room
}

test("an agent's own presence does not wake it; another device's wakes it once, after a pause", async () => {
  const room = fakeRoom()
  const runner = new AgentRunner(room, 'claude', { kind: 'claude', via: 'acp', dir: '/tmp' })
  let pokes = 0
  runner.poke = () => { pokes++ }
  try {
    for (let i = 0; i < 100; i++) room.setAgentState('claude', i % 2 ? 'thinking' : 'idle')
    assert.equal(pokes, 0, 'this device’s own state changes wake nobody')
    for (let i = 0; i < 100; i++) room.emit('presence', { remote: true })
    assert.equal(pokes, 0, 'not at once')
    await new Promise((r) => setTimeout(r, 2200))
    assert.equal(pokes, 1, 'once, for a hundred visits')
  } finally {
    runner.stop()
  }
})
