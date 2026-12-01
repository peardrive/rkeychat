// Loaded before the app by `npm start` (scripts/start.sh: `electron -r electron/from-source.cjs .`), never by the
// shipped app.
//
// The one thing a run from source needs that the source does not have: pearcore's database module, better-sqlite3,
// compiled for the global Electron. node_modules holds the copy compiled for plain Node (the tests, `rkeychat start`
// and the phone bundle's checks use it) and it stays that way. The start compiles a second copy outside the repo,
// keeps it in the ignored .start/sqlite, and names its binary in RKEYCHAT_SQLITE_BINDING. better-sqlite3 finds its
// binary through the `bindings` module, so that one answer is replaced here; every other module asking `bindings`
// gets the real one.
const path = require('node:path')

const side = process.env.RKEYCHAT_SQLITE_BINDING
if (side) {
  const home = path.dirname(require.resolve('better-sqlite3/package.json'))
  const at = require.resolve('bindings', { paths: [home] })
  const real = require(at)
  let addon = null
  const fromStart = function bindings (opts) {
    const name = typeof opts === 'string' ? opts : opts && opts.bindings
    if (name === 'better_sqlite3.node') return addon || (addon = require(side))
    return real(opts)
  }
  Object.assign(fromStart, real)
  require.cache[at].exports = fromStart
}
