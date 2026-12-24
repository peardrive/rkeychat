// An agent's `rkeychat` speaks in the agent's own room under its own name, or refuses (src/agent-env.js).
// 2026-12-23: a project's agent ran `rkeychat send --file PATH TEXT` with no --room and no --as; the picture went to
// the first room on the device under the person's name and woke the agent there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seatEnv, seatOptions, seatRefusal, personEnv, SEAT_ENV } from '../src/agent-env.js'
import { AcpProcess } from '../src/acp.js'

const OWN = { RKEYCHAT_ROOM: 'topic-of-my-room', RKEYCHAT_ROOM_NAME: 'My room', RKEYCHAT_AS: 'pearkit-design', RKEYCHAT_CONV: 'c-abc123' }

test('the device gives an agent its room, its name and its conversation', () => {
  assert.deepEqual(seatEnv({ room: 'topic-of-my-room', roomName: 'My room', name: 'pearkit-design', conv: 'c-abc123' }), OWN)
  assert.deepEqual(seatEnv({ room: 't', name: 'n' }), { RKEYCHAT_ROOM: 't', RKEYCHAT_AS: 'n' })
  assert.deepEqual(seatEnv(), {})
})

test('the flags left out are the agent\'s own; what is typed wins', () => {
  assert.deepEqual(seatOptions({}, OWN), { room: 'topic-of-my-room', as: 'pearkit-design', conv: 'c-abc123', agent: true })
  // another room typed: that room, still under its own name, and not in a conversation of its own room
  assert.deepEqual(seatOptions({ room: 'Lab' }, OWN), { room: 'Lab', as: 'pearkit-design', conv: undefined, agent: true })
  assert.deepEqual(seatOptions({ conv: 'c-other' }, OWN).conv, 'c-other')
  // its own room typed by the name it was told, and its own name: still its own conversation
  assert.deepEqual(seatOptions({ room: 'My room', as: 'pearkit-design' }, OWN), { room: 'My room', as: 'pearkit-design', conv: 'c-abc123', agent: true })
  assert.equal(seatOptions({ room: 'My room', as: 'someone-else' }, OWN).conv, undefined)
  // a person at a terminal: nothing is filled, nothing is an agent's
  assert.deepEqual(seatOptions({}, { HOME: '/x' }), { room: undefined, as: undefined, conv: undefined, agent: false })
  assert.deepEqual(seatOptions({ room: 'Lab', as: 'guy' }, {}), { room: 'Lab', as: 'guy', conv: undefined, agent: false })
})

test('in another agent\'s shell a command that speaks refuses until the room and the seat are named', () => {
  const shell = { CLAUDECODE: '1' }
  assert.match(seatRefusal('send', seatOptions({}, shell)), /run by an agent, name your room and your seat: rkeychat send --room "<your room>" --as <your name>/)
  assert.match(seatRefusal('send', seatOptions({ room: 'Lab' }, shell)), /name your room and your seat/)
  assert.match(seatRefusal('react', seatOptions({ as: 'claude' }, shell)), /name your room and your seat/)
  assert.equal(seatRefusal('send', seatOptions({ room: 'Lab', as: 'claude' }, shell)), null)
  // reading a room: the room is enough
  assert.match(seatRefusal('files', seatOptions({}, shell), { seat: false }), /name your room: rkeychat files --room/)
  assert.equal(seatRefusal('files', seatOptions({ room: 'Lab' }, shell), { seat: false }), null)
  // the agent this device started needs neither; a person is never refused
  assert.equal(seatRefusal('send', seatOptions({}, OWN)), null)
  assert.equal(seatRefusal('send', seatOptions({}, {})), null)
})

test('a proof run by an agent still plays a person', () => {
  assert.deepEqual(personEnv({ ...OWN, CLAUDECODE: '1', AI_AGENT: 'x', PATH: '/bin' }), { PATH: '/bin' })
})

// ---- the command itself, against a daemon that only writes down what it is asked ----

async function withDaemon (fn) {
  const asked = []
  const server = createServer((req, res) => {
    let body = ''
    req.on('data', (d) => { body += d })
    req.on('end', () => {
      asked.push({ path: req.url, body: body ? JSON.parse(body) : null })
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify(req.url.startsWith('/api/share') ? { hash: 'h', kind: 'file', name: 'a.txt', size: 1 } : { id: 'm1', name: 'x', text: 't', ts: 1, room: 'r', roomName: 'r' }))
    })
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const data = mkdtempSync(join(tmpdir(), 'rkc-agent-env-'))
  const run = (extra, ...args) => new Promise((resolve) => {
    const env = { ...personEnv(process.env), RKEYCHAT_DATA: data, RKEYCHAT_PORT: String(server.address().port), ...extra }
    execFile(process.execPath, [new URL('../bin/rkeychat.js', import.meta.url).pathname, ...args], { env, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr }))
  })
  try { await fn({ run, asked, data }) } finally { server.close() }
}

test('rkeychat send in the agent\'s own shell goes to its room, under its name, in its conversation', async () => {
  await withDaemon(async ({ run, asked, data }) => {
    const file = join(data, 'a.txt'); writeFileSync(file, 'x')
    const r = await run(OWN, 'send', '--file', file, 'the', 'new', 'design')
    assert.equal(r.code, 0, r.stderr)
    assert.deepEqual(asked.map((a) => a.path), ['/api/share', '/api/send'])
    assert.equal(asked[0].body.room, OWN.RKEYCHAT_ROOM)
    assert.equal(asked[0].body.as, OWN.RKEYCHAT_AS)
    assert.deepEqual([asked[1].body.room, asked[1].body.as, asked[1].body.conv, asked[1].body.text], [OWN.RKEYCHAT_ROOM, OWN.RKEYCHAT_AS, OWN.RKEYCHAT_CONV, 'the new design'])
  })
})

test('rkeychat send, react, files and get in another agent\'s shell refuse before anything is asked of the daemon', async () => {
  await withDaemon(async ({ run, asked }) => {
    for (const args of [['send', 'hello'], ['send', '--room', 'Lab', 'hello'], ['react', '+1'], ['files'], ['get', 'abcdef']]) {
      const r = await run({ CLAUDECODE: '1' }, ...args)
      assert.equal(r.code, 1, args.join(' '))
      assert.match(r.stderr, /run by an agent, name your room/, args.join(' '))
    }
    assert.equal(asked.length, 0)
    // both named: it goes, as typed
    const ok = await run({ CLAUDECODE: '1' }, 'send', '--room', 'Lab', '--as', 'claude', 'hello')
    assert.equal(ok.code, 0, ok.stderr)
    assert.deepEqual([asked[0].body.room, asked[0].body.as], ['Lab', 'claude'])
  })
})

test('a person at a terminal is asked nothing more than before', async () => {
  await withDaemon(async ({ run, asked }) => {
    const r = await run({}, 'send', 'hello')
    assert.equal(r.code, 0, r.stderr)
    assert.deepEqual(asked[0].body, { text: 'hello', pass: false })
  })
})

test('a command that manages the device takes nothing from the agent\'s seat', async () => {
  await withDaemon(async ({ run, asked }) => {
    await run(OWN, 'devices')
    assert.equal(asked[0].path, '/api/rooms/devices')
    assert.equal(asked[0].body?.room, undefined)
  })
})

// ---- the bridge: the agent's process is started with them ----

test('an agent started by this device carries its room, its name and its conversation', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-agent-env-seat-'))
  const out = join(dir, 'env.json')
  const script = join(dir, 'agent.mjs')
  writeFileSync(script, `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(out)}, JSON.stringify(Object.fromEntries(${JSON.stringify(Object.values(SEAT_ENV))}.map((k) => [k, process.env[k]]))))\n`)
  const room = { topic: 'topic-of-my-room', cfg: { name: 'My room' }, activity: async () => {}, setAgentState: () => {} }
  const p = new AcpProcess({ name: 'pearkit-design', room, conv: 'c-abc123', participant: {}, bridge: { kind: 'claude', via: 'acp', dir, command: process.execPath, args: [script] }, onActivity: () => {} })
  // the stand-in speaks no protocol and exits: the turn fails, and what it was started with is on disk
  await p.prompt('hello', { human: true }).catch(() => {})
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), OWN)
})
