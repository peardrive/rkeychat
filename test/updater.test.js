// Where an update may be installed (electron/updater.js): the shipped app's own bundle, and nowhere in a test build.
// The same four questions the lessons check asks (source-run-never-updates-itself), plus the start script's mark.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installedAt, fromSource, NOT_INSTALLED_HERE } from '../electron/updater.js'
import { runningInfo } from '../src/version.js'

const mac = (o) => installedAt({ platform: 'darwin', defaultApp: false, env: {}, ...o })

test('the shipped app is given its own bundle', () => {
  assert.equal(mac({ execPath: '/Applications/rKeyChat.app/Contents/MacOS/rKeyChat' }), '/Applications/rKeyChat.app')
})

test('a test build is given no place to install an update: not the global Electron, not `electron .`, not the mark, not the Beta launcher', () => {
  assert.equal(mac({ execPath: '/opt/homebrew/lib/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron' }), null)
  assert.equal(mac({ execPath: '/Applications/rKeyChat.app/Contents/MacOS/rKeyChat', defaultApp: true }), null)
  assert.equal(mac({ execPath: '/Applications/rKeyChat.app/Contents/MacOS/rKeyChat', env: { RKEYCHAT_FROM_SOURCE: 'projects, abc1234' } }), null)
  const dir = mkdtempSync(join(tmpdir(), 'rkc-beta-'))
  try {
    const beta = join(dir, 'rKeyChat Beta.app')
    mkdirSync(join(beta, 'Contents', 'Resources'), { recursive: true })
    writeFileSync(join(beta, 'Contents', 'Resources', 'test-build.json'), '{}')
    assert.equal(mac({ execPath: join(beta, 'Contents', 'MacOS', 'Electron') }), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Linux: the AppImage when there is one, nothing from source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-appimage-'))
  try {
    const img = join(dir, 'rKeyChat.AppImage'); writeFileSync(img, '')
    assert.equal(installedAt({ platform: 'linux', defaultApp: false, execPath: '/tmp/.mount/rkeychat', env: { APPIMAGE: img } }), img)
    assert.equal(installedAt({ platform: 'linux', defaultApp: false, execPath: '/usr/bin/electron', env: {} }), null)
    assert.equal(installedAt({ platform: 'linux', defaultApp: true, execPath: '/usr/bin/electron', env: { APPIMAGE: img } }), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the mark: the start script sets it, the running copy reports it, Install says what a test build is', () => {
  assert.equal(fromSource({}), null)
  assert.equal(fromSource({ RKEYCHAT_FROM_SOURCE: 'projects, abc1234' }), 'projects, abc1234')
  const before = { m: process.env.RKEYCHAT_FROM_SOURCE, p: process.env.RKEYCHAT_PRACTICE }
  try {
    delete process.env.RKEYCHAT_FROM_SOURCE; delete process.env.RKEYCHAT_PRACTICE
    assert.equal(runningInfo().mark, null)
    process.env.RKEYCHAT_FROM_SOURCE = 'projects, abc1234'; process.env.RKEYCHAT_PRACTICE = 'one'
    const r = runningInfo()
    assert.equal(r.mark, 'projects, abc1234'); assert.equal(r.practice, 'one')
  } finally {
    for (const [k, v] of [['RKEYCHAT_FROM_SOURCE', before.m], ['RKEYCHAT_PRACTICE', before.p]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
  assert.match(NOT_INSTALLED_HERE('/x/rKeyChat.zip'), /test build.*nothing is installed into it.*\/x\/rKeyChat\.zip/)
})

test('the window code asks this file, not pearkit, where an update goes; `npm start` is one plain command and nothing else runs the source in a window', () => {
  const main = readFileSync(new URL('../electron/main.js', import.meta.url), 'utf8')
  assert.match(main, /import \{ installedAt, fromSource, NOT_INSTALLED_HERE \} from '\.\/updater\.js'/)
  assert.doesNotMatch(main, /import \{[^}]*\binstalledAt\b[^}]*\} from 'pearkit\/electron'/)
  assert.match(main, /if \(!installedAt\(\)\) return reject\(new Error\(NOT_INSTALLED_HERE\(file\)\)\)/)
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.scripts.start, 'bash scripts/start.sh')
  for (const [name, cmd] of Object.entries(pkg.scripts)) if (name !== 'start') assert.doesNotMatch(cmd, /(^|\s)electron\s+\./, `"${name}" runs the app from source beside npm start`)
})
