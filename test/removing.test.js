// Removing and deleting (docs/removing-and-deleting.md), after Guy's note of 2026-11-30 ("I just need a universal
// delete"): a deleted conversation leaves every list and can come back; one of the owner's devices that does not
// hold the space proposes its deletion, and only the owner's keys may; a deleted space refuses new messages; a
// folder goes to the Trash, never away, and never one that holds something else.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chain, generate, consent, enroll } from 'rkey'
import { RoomStore } from '../src/store.js'
import { Room } from '../src/room.js'
import { MAIN, SCOPES, makeControl, verifyRecord } from '../src/proto.js'
import { trashFolder, trashRefusal } from '../src/trash.js'

const core = { space: { list: async () => [] }, messages: { send: async () => {} } }

// As in project-requests.test.js: a room owned here (root, the macbook, "guy" on it), the owner's phone key under
// the root too, and "jeff", a member with his own account root and a key under it.
async function ownedRoom () {
  const root = generate('bip340'); const r = root.ref
  const device = generate('ed25519'); const phoneDev = generate('ed25519')
  const guy = generate('ed25519'); const phone = generate('ed25519')
  const jeffAccount = generate('bip340'); const jeff = generate('ed25519')
  const chain = await Chain.create(root, { label: 'root' })
  const add = async (by, o) => chain.append(await enroll(by, { root: r, ...o }), root)
  await add(root, { key: device.ref, consent: await consent(device, r), scope: ['bind', SCOPES.host], label: 'device:macbook' })
  await add(root, { key: phoneDev.ref, consent: await consent(phoneDev, r), scope: ['bind', SCOPES.host], label: 'device:phone' })
  await add(root, { key: guy.ref, consent: await consent(guy, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@macbook' })
  await add(root, { key: phone.ref, consent: await consent(phone, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'guy@phone' })
  await add(root, { key: jeffAccount.ref, consent: await consent(jeffAccount, r), scope: ['bind', SCOPES.chat, SCOPES.admin, 'delegate'], label: 'jeff' })
  await add(jeffAccount, { key: jeff.ref, consent: await consent(jeff, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: 'jeff@laptop' })
  const dir = mkdtempSync(join(tmpdir(), 'rkc-rm-'))
  const store = new RoomStore(dir)
  store.writeJSON('chain.json', chain.toJSON())
  const room = new Room({ core, store, room: { name: 'space', topic: 'feedcafe', root: r }, device, root, participants: { guy: { signer: guy, role: 'human' } } })
  room.chain = new Chain(chain.toJSON())
  return { room, guy, phone, jeff, device, done: () => { room.stop(); rmSync(dir, { recursive: true, force: true }) } }
}

test('a deleted conversation leaves every list, its messages do not bring it back, and it can be undone', async () => {
  const { room, done } = await ownedRoom()
  try {
    const a = await room.setConversation('guy', { title: 'Keep' })
    const b = await room.setConversation('guy', { title: 'New conversation' })
    await room.post('guy', 'something said in it', { conv: b.conv })
    assert.deepEqual(room.conversations().map((c) => c.title), ['General', 'Keep', 'New conversation'])

    const gone = await room.setConversation('guy', { conv: b.conv, deleted: true, archived: true })
    assert.equal(gone.deleted, true)
    assert.deepEqual(room.conversations().map((c) => c.title), ['General', 'Keep'], 'not in the list, though its message is still in the log')
    assert.equal(room.conversation(b.conv), null)
    assert.equal(room.conversations({ deleted: true }).find((c) => c.conv === b.conv).count, 1, 'nothing was erased')
    const note = room.store.ordered.findLast((r) => r.action === 'conv')
    assert.equal(note.deleted, true); assert.equal(note.archived, true, 'archived in the same note: an older version hides it too')
    assert.equal(verifyRecord(note), true)

    const back = await room.setConversation('guy', { conv: b.conv, deleted: false, archived: false })
    assert.equal(back.deleted, false)
    assert.deepEqual(room.conversations().map((c) => [c.title, c.archived]), [['General', false], ['Keep', false], ['New conversation', false]])
    assert.equal(a.conv !== b.conv, true)

    await assert.rejects(room.setConversation('guy', { conv: MAIN, deleted: true }), /main conversation stays/)
  } finally { done() }
})

test('a deletion is proposed by the owner\'s other device only, and settled by an answer or by the deletion', async () => {
  const { room, phone, jeff, done } = await ownedRoom()
  try {
    // the phone's proposal arrives as a signed record
    const p = await makeControl(phone, { room: room.topic, action: 'propose', what: 'delete', files: true })
    assert.equal(room.receive(p), 'ok')
    assert.deepEqual(room.proposals().map((x) => [x.id, x.what, x.files, x.by, x.device]), [[p.id, 'delete', true, 'guy', 'phone']])
    // a member, admin or not, cannot propose it (account-gated), nor settle the owner's
    const j = await makeControl(jeff, { room: room.topic, action: 'propose', what: 'delete', files: true })
    assert.notEqual(room.receive(j), 'ok')
    const jr = await makeControl(jeff, { room: room.topic, action: 'resolve', proposal: p.id, choice: 'decline' })
    assert.notEqual(room.receive(jr), 'ok')
    assert.equal(room.proposals().length, 1)
    // something nobody knows how to do is not a proposal
    assert.equal(room.receive(await makeControl(phone, { room: room.topic, action: 'propose', what: 'format-disk' })), 'ok')
    assert.equal(room.proposals().length, 1)
    // a month of silence ends it
    assert.equal(room.proposals(p.ts + 31 * 86_400_000).length, 0)

    // the desktop says no: settled
    await room.resolve('guy', { proposal: p.id, choice: 'decline' })
    assert.deepEqual(room.proposals(), [])
    await assert.rejects(room.resolve('guy', { proposal: p.id }), /no such open proposal/)

    // asked again; this time the space is deleted: nothing is left to answer
    const again = await makeControl(phone, { room: room.topic, action: 'propose', what: 'delete' })
    assert.equal(room.receive(again), 'ok')
    assert.equal(room.proposals()[0].files, false)
    await room.close('guy')
    assert.deepEqual(room.proposals(), [])
  } finally { done() }
})

test('proposing twice the same thing from one device writes one record', async () => {
  const { room, done } = await ownedRoom()
  try {
    const a = await room.propose('guy', { what: 'delete', files: true })
    const b = await room.propose('guy', { what: 'delete', files: true })
    assert.equal(a.id, b.id)
    const c = await room.propose('guy', { what: 'delete', files: false })
    assert.notEqual(c.id, a.id, 'a different ask is a new one')
    await assert.rejects(room.propose('guy', { what: 'rename' }), /nothing to propose/)
  } finally { done() }
})

test('a deleted space says who deleted it and takes no new message', async () => {
  const { room, done } = await ownedRoom()
  try {
    assert.equal(room.closed(), false); assert.equal(room.closedBy(), null)
    await room.post('guy', 'before')
    await room.close('guy')
    assert.equal(room.closed(), true)
    const by = room.closedBy()
    assert.equal(by.name, 'guy'); assert.equal(by.device, 'macbook')
    await assert.rejects(room.post('guy', 'after'), /owner deleted this space/)
    assert.equal(room.conversations()[0].count, 1, 'what was said stays readable')
  } finally { done() }
})

test('a folder that holds or is something else never goes to the Trash', () => {
  const home = '/Users/guy'
  const ok = (f, keep = []) => trashRefusal(f, { home, keep })
  assert.equal(ok('/Users/guy/rKeyChat/scheduler'), null)
  assert.equal(ok('/Users/guy/Anjou/leaf-note', ['/Users/guy/Anjou', '/Users/guy/Anjou/rKeyChat']), null, 'a project beside others, in a folder projects are made in')
  assert.equal(ok('/Users/guy/my-notes'), null, 'a project folder directly in the home')
  assert.match(ok('/Users/guy'), /home folder/)
  assert.match(ok('/Users'), /home folder/)
  assert.match(ok('/'), /home folder/)
  assert.match(ok('/Users/guy/Documents'), /home's own folders/)
  assert.match(ok('/Users/guy/Projects'), /home's own folders/)
  assert.match(ok('/Users/guy/.rkeychat'), /home's own folders/)
  assert.match(ok('/Users/guy/Anjou', ['/Users/guy/Anjou']), /also used for something else/)
  assert.match(ok('/Users/guy/Anjou', ['/Users/guy/Anjou/rKeyChat']), /holds \/Users\/guy\/Anjou\/rKeyChat/)
  assert.match(ok('/Volumes/Work'), /too close to the top/)
  assert.equal(ok('/Volumes/Work/projects/notes'), null)
  assert.match(ok('relative/path'), /not a folder path/)
  assert.match(ok(''), /not a folder path/)
})

test('the folder is moved to the Trash, whole, under a free name', () => {
  const home = mkdtempSync(join(tmpdir(), 'rkc-home-'))
  try {
    const make = () => { const f = join(home, 'work', 'notes'); mkdirSync(f, { recursive: true }); writeFileSync(join(f, 'a.txt'), 'kept'); return f }
    // a Mac
    const one = trashFolder(make(), { home, platform: 'darwin' })
    assert.equal(one.trashed, join(home, '.Trash', 'notes'))
    assert.equal(readFileSync(join(one.trashed, 'a.txt'), 'utf8'), 'kept')
    assert.equal(existsSync(join(home, 'work', 'notes')), false)
    const two = trashFolder(make(), { home, platform: 'darwin' })
    assert.notEqual(two.trashed, one.trashed, 'a second one of the same name does not replace the first')
    assert.equal(existsSync(join(one.trashed, 'a.txt')) && existsSync(join(two.trashed, 'a.txt')), true)
    // Linux: the Trash the desktops share, with its record of where the folder was
    const three = trashFolder(make(), { home, platform: 'linux' })
    assert.equal(three.trashed, join(home, '.local', 'share', 'Trash', 'files', 'notes'))
    assert.match(readFileSync(join(home, '.local', 'share', 'Trash', 'info', 'notes.trashinfo'), 'utf8'), /Path=.*work\/notes/)
    // refused: untouched
    const kept = make()
    assert.throws(() => trashFolder(kept, { home, platform: 'darwin', keep: [join(kept, 'inner')] }), /not moved to the Trash/)
    assert.throws(() => trashFolder(kept, { home, platform: 'win32' }), /not set up on win32/)
    assert.equal(existsSync(join(kept, 'a.txt')), true)
    assert.throws(() => trashFolder(join(home, 'work', 'nothing-here'), { home, platform: 'darwin' }), /no such folder/)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
