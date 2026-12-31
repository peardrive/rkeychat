// Run under Bare on the build machine, before the bundle is packed: load the daemon the way the phone does at start
// (app.js imports ./core/config.js, then ./core/daemon.js). ES modules are linked when they are imported, so a name
// the daemon imports from a module that Bare, a shim or a stub does not export fails HERE, with the same words the
// phone would show on its first screen ("The requested module … does not provide an export named …"), instead of
// after an install. Nothing is started: runDaemon is not called.
//   2026-11-22  ./acp.js stub missed ASK_TIMEOUT_MS
//   2026-11-30  node:child_process shim has no spawnSync (src/trash.js)
//   2026-12-30  no `performance` under Bare (src/list-cost.js): a global is not a link, so it is run here
import './globals.js'
import os from 'os'
import path from 'path'

// never the desktop app's ~/.rkeychat: a folder of its own that nothing else reads
process.env.RKEYCHAT_DATA = path.join(os.tmpdir(), 'rkeychat-link-check')
try {
  await import('./core/config.js')
  const m = await import('./core/daemon.js')
  if (typeof m.runDaemon !== 'function') throw new Error('core/daemon.js does not export runDaemon')
  console.log('link-check: the daemon loads under Bare')
  // What only runs, never links: a name Bare does not have as a global. 2026-12-30: the counters of the member
  // lists called performance.now(), which Bare has not; every project would have failed to open on the phone. And
  // the compiled signature check (sodium) must be on: off, the phone checks every signature in JavaScript, 2.3 ms
  // each, and nobody would see it but in /api/debug.
  const { checkedList, listCost } = await import('./core/list-cost.js')
  if (checkedList('disk', 1, () => 'ok') !== 'ok' || listCost().lists !== 1) throw new Error('the counters of the member lists do not count under Bare')
  const { startFastVerify } = await import('./core/fast-verify.js')
  const fast = startFastVerify()
  if (!fast.on) throw new Error(`the compiled signature check is off under Bare: ${fast.why}`)
  console.log(`link-check: the compiled signature check is on under Bare (${fast.msEach} ms each)`)
  // the compiled hash too (0.85 ms for one entry's id in JavaScript here, 0.006 ms compiled), and a list on disk
  // opened by its seal with no signature checked (list-seal.js, 2026-12-30)
  const { startFastHash } = await import('./core/fast-verify.js')
  const hash = startFastHash()
  if (!hash.on) throw new Error(`the compiled hash is off under Bare: ${hash.why}`)
  const { Chain, generate, sigCounts } = await import('rkey')
  const { openKept, keepSeal } = await import('./core/list-seal.js')
  const kept = new Map()
  const store = { readJSON: (name, fallback) => kept.has(name) ? JSON.parse(kept.get(name)) : fallback, writeJSON: (name, value) => { kept.set(name, JSON.stringify(value)) } }
  const list = await Chain.create(generate('bip340'), { label: 'link-check', ts: 1 })
  store.writeJSON('chain.json', list.toJSON()); keepSeal(store, 'chain.json', list)
  const at = sigCounts()
  const back = openKept(store, 'chain.json', store.readJSON('chain.json', null))
  const now = sigCounts()
  if (back.head !== list.head || now.bip340 !== at.bip340 || now.ed25519 !== at.ed25519 || !(now.held > at.held)) throw new Error('a sealed list is not opened by its seal under Bare')
  console.log('link-check: the compiled hash is on under Bare, and a sealed list opens with no signature checked')
  Bare.exit(0)
} catch (err) {
  console.error(`link-check: the phone would not start:\n${err?.stack ?? err}`)
  Bare.exit(1)
}
