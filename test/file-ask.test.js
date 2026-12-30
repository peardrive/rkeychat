// A fetch asks again while nobody has answered (src/file-ask.js).
//
// pearcore asks a device for a file's tree once and waits for the answer for as long as the download lives. On
// 2026-12-28 the one answer was lost on Guy's iPhone (dropped by the phone's own rate limit in the burst of its
// start), and the phone waited 90 s for a file of 3859 bytes, then gave up. Three tries, three failures.
//
// The tasks here are stand-ins with the surface of pearcore's SpaceDownloadTask.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { answered, downloadAsking } from '../src/file-ask.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** A download as pearcore gives it: `leafCount` null until some device answered with the file's tree. */
function fakeTask () {
  const t = {
    leafCount: null, percent: null, stopped: false, complete: null, error: null,
    getProgress: () => ({ percent: t.percent }),
    onComplete: (fn) => { t.complete = fn },
    onError: (fn) => { t.error = fn },
    stop: async () => { t.stopped = true }
  }
  return t
}

test('the first answer is lost: the fetch asks again and the file comes down', async () => {
  const tasks = []
  const asked = []
  const job = downloadAsking({
    begin: async () => {
      const t = fakeTask(); tasks.push(t)
      // the second ask is answered and the file arrives
      if (tasks.length === 2) setTimeout(() => { t.leafCount = 1; t.percent = 100; t.complete() }, 20)
      return t
    },
    stall: 2000,
    askAgain: 60,
    onAsk: (n) => asked.push(n)
  })
  assert.deepEqual(await job, { asks: 2 })
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].stopped, true, 'the download that got no answer was stopped before the next began')
  assert.deepEqual(asked, [2])
})

test('a download that was answered is left alone, however slowly its bytes come', async () => {
  const tasks = []
  const job = downloadAsking({
    begin: async () => { const t = fakeTask(); t.leafCount = 40; t.percent = 0; tasks.push(t); return t },
    stall: 2000,
    askAgain: 40
  })
  await sleep(200)
  assert.equal(tasks.length, 1)
  tasks[0].percent = 100; tasks[0].complete()
  assert.deepEqual(await job, { asks: 1 })
  assert.equal(tasks[0].stopped, false)
})

test('nobody ever answers: it asks several times, then gives up and says so, and leaves nothing running', async () => {
  const tasks = []
  await assert.rejects(
    downloadAsking({ begin: async () => { const t = fakeTask(); tasks.push(t); return t }, stall: 300, askAgain: 60 }),
    /^Error: nothing arrived for 0s$/
  )
  assert.ok(tasks.length >= 3 && tasks.length <= 6, `asked ${tasks.length} times`)
  assert.ok(tasks.every((t) => t.stopped), 'every download was stopped')
})

test('the download\'s own error ends the fetch; a word from a download that was put aside is not heard', async () => {
  const tasks = []
  const job = downloadAsking({ begin: async () => { const t = fakeTask(); tasks.push(t); return t }, stall: 2000, askAgain: 50 })
  await sleep(90)
  assert.equal(tasks.length, 2)
  tasks[0].error(new Error('from the one put aside'))
  tasks[0].complete()
  await sleep(10)
  tasks.at(-1).error('the device refused')
  await assert.rejects(job, /the device refused/)
})

test('the whole fetch has a limit', async () => {
  const t = fakeTask(); t.leafCount = 4; t.percent = 0
  const moving = setInterval(() => { t.percent++ }, 10)
  try {
    await assert.rejects(downloadAsking({ begin: async () => t, stall: 500, limit: 120, askAgain: 40 }), /download timed out/)
    assert.equal(t.stopped, true)
  } finally { clearInterval(moving) }
})

test('nobody to begin with says so', async () => {
  await assert.rejects(downloadAsking({ begin: async () => undefined, stall: 100 }), /nobody online has this file/)
})

test('answered: the tree is known, or bytes have arrived', () => {
  assert.equal(answered(null), false)
  assert.equal(answered(fakeTask()), false)
  assert.equal(answered({ ...fakeTask(), leafCount: 3 }), true)
  assert.equal(answered({ getProgress: () => ({ percent: 12 }), leafCount: null }), true)
  assert.equal(answered({ getProgress: () => ({ percent: null }) }), true, 'a task that does not say is not asked again')
})

test('pearcore says it the way this reads it: leafCount is null until the tree is known', () => {
  const src = readFileSync(new URL('../node_modules/pearcore/src/managers/files/components/download.js', import.meta.url), 'utf8')
  assert.match(src, /this\.leafCount = null;/)
  assert.match(src, /this\.leafCount = tree\.levels\[height\]\.length;/)
})

test('the room\'s fetch goes through it', () => {
  const src = readFileSync(new URL('../src/room.js', import.meta.url), 'utf8')
  assert.match(src, /downloadAsking\(\{[^}]*?begin: async \(\) => \{ if \(task\) await this\.#clearDownloads\(att\); return entry\.download\(att\.hash, dest\) \},\s+stall: FILE_STALL,\s+limit: FILE_LIMIT,/)
  // and before the first download, what pearcore holds or has running for that file is cleared (file-clear.js)
  assert.match(src, /const held = await this\.#clearDownloads\(att\)/)
})
