// A space is left by what it is now, never by the instance kept from when it was joined (src/space-ask.js,
// leaveSpace).
//
// Found 2026-12-11, in the practice proof of the account move: a guest who came in by an invitation never got
// the project. Their device said "its rules have not arrived: asked again" for ever, and every device of the owner
// was told "space is not found". The guest's database held no link for the project at all.
//
// The cause: pearcore's instance of a space carries the number of its row, and `leave` deletes the row with that
// number. A joined space is a link first (one table) and a space once its rules arrive (another table); the link's
// row goes then, and the database gives its number to the next link. The guest joined the invitation's space
// (link 2), was approved (link 2 gone), joined the project (link 2 again), and then left the invitation's space
// with the instance from the start: "delete link 2". The project's link went; the invitation's space stayed.
//
// The pearcore here is a small stand-in that numbers its rows the way the database does (the highest number + 1).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leaveSpace } from '../src/space-ask.js'

function fakeCore () {
  const links = new Map(); const spaces = new Map()
  const next = (table) => Math.max(0, ...table.keys()) + 1
  const instance = (id, type, topicHash) => ({ id, type, topicHash, get isSync () { return type === 'space' } })
  return {
    links, spaces,
    space: {
      async join (topicHash) { const id = next(links); links.set(id, topicHash); return instance(id, 'sharelink', topicHash) },
      async create (topicHash) { const id = next(spaces); spaces.set(id, topicHash); return instance(id, 'space', topicHash) },
      async list () { return [...[...spaces].map(([id, t]) => instance(id, 'space', t)), ...[...links].map(([id, t]) => instance(id, 'sharelink', t))] },
      async leave (s) { (s.isSync ? spaces : links).delete(s.id) }
    },
    /** the rules of a joined space arrive: its link becomes a space */
    arrive (topicHash) { for (const [id, t] of links) if (t === topicHash) { links.delete(id); spaces.set(next(spaces), t) } },
    has: (topicHash) => [...links.values(), ...spaces.values()].includes(topicHash)
  }
}

test('what went wrong: leaving with the instance kept from the join deletes the link joined after it', async () => {
  const core = fakeCore()
  await core.space.join('update-channel')
  const invitation = await core.space.join('invitation')
  core.arrive('invitation')
  await core.space.join('project')
  await core.space.leave(invitation) // what login.js did until 2026-12-11
  assert.equal(core.has('project'), false, 'the project\'s link is gone')
  assert.equal(core.has('invitation'), true, 'and the invitation\'s space is still there')
})

test('leaveSpace leaves the invitation and keeps the project, with the kept instance or with the topic', async () => {
  for (const by of ['instance', 'topic']) {
    const core = fakeCore()
    await core.space.join('update-channel')
    const invitation = await core.space.join('invitation')
    core.arrive('invitation')
    await core.space.join('project')
    assert.equal(await leaveSpace(core, by === 'instance' ? invitation : 'invitation'), true)
    assert.equal(core.has('invitation'), false, `${by}: the invitation is left`)
    assert.equal(core.has('project'), true, `${by}: the project's link is still there`)
    assert.equal(core.has('update-channel'), true)
  }
})

test('a space made here and left twice: the second leave takes nothing that came after', async () => {
  const core = fakeCore()
  const shown = await core.space.create('sign-in')
  assert.equal(await leaveSpace(core, shown), true)
  await core.space.create('a-project') // gets the row number the sign-in space had
  assert.equal(await leaveSpace(core, shown), false, 'nothing to leave the second time')
  assert.equal(core.has('a-project'), true)
})

test('nothing to leave: no topic, an unknown topic', async () => {
  const core = fakeCore()
  await core.space.join('project')
  assert.equal(await leaveSpace(core, null), false)
  assert.equal(await leaveSpace(core, {}), false)
  assert.equal(await leaveSpace(core, 'never-joined'), false)
  assert.equal(core.has('project'), true)
})
