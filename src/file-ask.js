// One fetch of a shared file, asked again while nobody has answered.
//
// pearcore asks a device for a file's tree once and then waits for the answer for as long as the download lives:
// an ask that got no answer is never made again. Found 2026-12-28 on Guy's iPhone ("Things are getting instantly
// posted and then not being retrieved"): the Mac's answer came 754 ms after the phone's own rate limit had shut the
// Mac out for a second (136 messages in one second, the burst of a start), was dropped with 45 others, and the phone
// then waited 90 s for a file of 3859 bytes and gave up. So: while a download does not know its tree yet, it is
// stopped and begun again every ASK_AGAIN, which makes a new ask. Once the tree is known the bytes are on their way
// and only the long wait (`stall`) applies, as before.
//
// No pearcore in here: `begin` starts a download and gives its task (pearcore's SpaceDownloadTask: `leafCount` is
// null until the tree is known, `getProgress()`, `onComplete`, `onError`, `stop`).

export const ASK_AGAIN = 15_000

/** Does this download know its file's tree (somebody answered, or it was kept from an earlier try)? */
export const answered = (task) => {
  if (!task) return false
  const p = task.getProgress?.()?.percent
  if (typeof p === 'number' && p > 0) return true
  return !('leafCount' in task) || task.leafCount != null // a task that does not say is taken to have been answered
}

/**
 * Run one download to its end.
 * @param {object} o
 * @param {() => Promise<object>} o.begin - starts a download, resolves to its task
 * @param {number} o.stall - give up when nothing has arrived for this long (ms)
 * @param {number} [o.limit] - the most the whole fetch may take (ms)
 * @param {number} [o.askAgain] - begin again when nobody has answered for this long (ms)
 * @param {(task: object, before: object|null) => void} [o.onTask] - a task was begun (the first, and each one after)
 * @param {(asks: number, waitedMs: number) => void} [o.onAsk] - nobody answered: asked again
 * @returns {Promise<{ asks: number }>} resolves when the file is complete; rejects with the reason it is not
 */
export async function downloadAsking ({ begin, stall, limit, askAgain = ASK_AGAIN, onTask, onAsk }) {
  let task = null
  let asks = 0
  let done = false
  let tick = null
  let timer = null
  let swapping = false
  const started = Date.now()
  let lastMove = started
  let lastPct = -1
  let askedAt = started

  return new Promise((resolve, reject) => {
    const finish = (fn) => {
      if (done) return
      done = true
      clearInterval(tick); clearTimeout(timer)
      fn()
    }
    const fail = (err) => finish(() => {
      const t = task
      Promise.resolve().then(() => t?.stop?.()).catch(() => {}).then(() => reject(err instanceof Error ? err : new Error(String(err))))
    })
    const start = async () => {
      const before = task
      const next = await begin()
      if (!next) throw new Error('nobody online has this file right now')
      if (done) { try { await next.stop?.() } catch {} return }
      task = next
      asks++
      askedAt = Date.now()
      onTask?.(next, before)
      next.onComplete?.(() => { if (task === next) finish(() => resolve({ asks })) })
      next.onError?.((e) => { if (task === next) fail(e) })
    }
    const again = async () => {
      if (swapping || done) return
      swapping = true
      try {
        const waited = Date.now() - askedAt
        try { await task?.stop?.() } catch {}
        if (done) return
        await start()
        if (!done) onAsk?.(asks, waited)
      } catch (err) { fail(err) } finally { swapping = false }
    }

    if (limit) { timer = setTimeout(() => fail(new Error(`download timed out after ${Math.round(limit / 60000)} min`)), limit); timer.unref?.() }
    tick = setInterval(() => {
      if (done || swapping || !task) return
      const now = Date.now()
      const p = task.getProgress?.()?.percent
      if (typeof p === 'number' && p !== lastPct) { lastPct = p; lastMove = now }
      if (now - lastMove > stall) return fail(new Error(`nothing arrived for ${Math.round(stall / 1000)}s`))
      if (askAgain > 0 && !answered(task) && now - askedAt >= askAgain) again()
    }, Math.min(1000, Math.max(10, Math.floor((askAgain || 1000) / 4))))
    tick.unref?.()
    start().catch(fail)
  })
}
