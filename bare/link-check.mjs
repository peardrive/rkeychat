// Run under Bare on the build machine, before the bundle is packed: load the daemon the way the phone does at start
// (app.js imports ./core/config.js, then ./core/daemon.js). ES modules are linked when they are imported, so a name
// the daemon imports from a module that Bare, a shim or a stub does not export fails HERE, with the same words the
// phone would show on its first screen ("The requested module … does not provide an export named …"), instead of
// after an install. Nothing is started: runDaemon is not called.
//   2026-11-22  ./acp.js stub missed ASK_TIMEOUT_MS
//   2026-11-30  node:child_process shim has no spawnSync (src/trash.js)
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
  Bare.exit(0)
} catch (err) {
  console.error(`link-check: the phone would not start:\n${err?.stack ?? err}`)
  Bare.exit(1)
}
