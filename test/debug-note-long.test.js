// Guy, 2026-12-04: an 8-minute debug note did not save and was gone. The page sent the recording base64 inside the
// JSON, and the route took one pearcore message's size (8 MB); ~7.7 MB of audio became ~10 MB and was refused. A
// note's recording is a file in the notes space, not a message: it is now streamed to the note's folder as it is,
// of any length, and the steps follow (audioFile: true).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, createWriteStream, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const data = mkdtempSync(join(tmpdir(), 'rkc-longnote-'))
process.env.RKEYCHAT_DATA = data
const { DebugNotes } = await import('../src/debug-notes.js')

const app = {
  cfg: { deviceName: 'mac' },
  device: { ref: 'rkey:ab:' + 'ff'.repeat(32) },
  devices: () => [],
  core: { emitter: new EventEmitter(), space: { list: async () => [] }, managers: { sockets: { getConnectedSockets: () => [] } } }
}

test('a 20 MB recording streamed to the note folder is saved with its steps, nothing capped', async (t) => {
  t.after(() => rmSync(data, { recursive: true, force: true }))
  const notes = new DebugNotes(app)
  const id = '2026-12-04T19-00-00'
  const { file, name } = notes.audioPath(id, 'audio/webm;codecs=opus')
  assert.equal(name, 'note.webm')
  const MB = 1024 * 1024
  await pipeline(Readable.from((function * () { for (let i = 0; i < 20; i++) yield Buffer.alloc(MB, i) })()), createWriteStream(file))
  const saved = await notes.save({ id, audioFile: true, audioType: 'audio/webm', trace: [{ t: 0, kind: 'start' }], meta: { seconds: 480 } })
  assert.deepEqual(saved.files, ['note.webm', 'trace.jsonl', 'note.json'])
  assert.equal(statSync(file).size, 20 * MB)
  const n = JSON.parse(readFileSync(join(saved.dir, 'note.json'), 'utf8'))
  assert.equal(n.audio, 'note.webm')
  assert.equal(n.seconds, 480)
})

test('a note id is cleaned before it names a folder, and an empty one is refused', () => {
  const notes = new DebugNotes(app)
  assert.ok(notes.audioPath('../../etc/x', 'audio/ogg').file.endsWith(join('notes', 'etcx', 'note.ogg')))
  assert.throws(() => notes.audioPath('..', 'audio/webm'), /needs its id/)
  assert.throws(() => notes.audioPath('', 'audio/webm'), /needs its id/)
})
