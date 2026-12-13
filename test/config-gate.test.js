// The config is never written blind (Guy, 2026-12-11: "is a file here? ... if we do, dear God, do not overwrite
// it"). On that day a test's guest device saved its config over the real one: this is that save, refused.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { saveConfig, loadConfig, newConfig, configRefusal } from '../src/config.js'

// each case in a folder of its own; the folder the test process was given is put back afterwards
const inFolder = (fn) => () => {
  const was = process.env.RKEYCHAT_DATA
  const dir = mkdtempSync(join(tmpdir(), 'rkc-config-gate-'))
  process.env.RKEYCHAT_DATA = dir
  try { fn(dir) } finally { process.env.RKEYCHAT_DATA = was; rmSync(dir, { recursive: true, force: true }) }
}
const withKey = (cfg, key = 'a'.repeat(64)) => ({ ...cfg, root: { suite: 'bip340', secretKey: key } })

test('the first save in an empty folder is written, readable by this user only', inFolder((dir) => {
  const cfg = newConfig({ name: 'studio' })
  saveConfig(cfg)
  assert.deepEqual(loadConfig(), cfg)
  assert.equal(statSync(join(dir, 'config.json')).mode & 0o777, 0o600)
  assert.equal(existsSync(join(dir, 'config.json.writing')), false)
  assert.equal(existsSync(join(dir, 'config-kept')), false) // nothing was replaced, nothing to keep
}))

test('the same device saves again: written, and the one before is kept', inFolder((dir) => {
  const cfg = withKey(newConfig({ name: 'studio' }))
  saveConfig(cfg)
  const first = readFileSync(join(dir, 'config.json'), 'utf8')
  cfg.rooms.push({ name: 'Lab', topic: 't1' })
  saveConfig(cfg)
  assert.equal(loadConfig().rooms.length, 1)
  assert.equal(readFileSync(join(dir, 'config-kept', 'previous.json'), 'utf8'), first)
  assert.equal(statSync(join(dir, 'config-kept', 'previous.json')).mode & 0o777, 0o600)
  // the first one replaced on a day is kept under the day, and stays the first
  const days = readdirSync(join(dir, 'config-kept')).filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n))
  assert.equal(days.length, 1)
  cfg.rooms.push({ name: 'Two', topic: 't2' })
  saveConfig(cfg)
  assert.equal(readFileSync(join(dir, 'config-kept', days[0]), 'utf8'), first)
  assert.equal(JSON.parse(readFileSync(join(dir, 'config-kept', 'previous.json'), 'utf8')).rooms.length, 1)
}))

test('a save that changes nothing writes nothing', inFolder((dir) => {
  const cfg = newConfig({ name: 'studio' })
  saveConfig(cfg)
  saveConfig(cfg)
  assert.equal(existsSync(join(dir, 'config-kept')), false)
}))

test("another device's config is refused, and the one there is left whole (2026-12-11)", inFolder((dir) => {
  const mine = withKey(newConfig({ name: 'macbook' }))
  mine.rooms.push({ name: 'Lab', topic: 't1' })
  saveConfig(mine)
  const before = readFileSync(join(dir, 'config.json'), 'utf8')
  const guest = newConfig({ name: 'guest' }) // what the test's guest device was: its own device account, no account key
  assert.throws(() => saveConfig(guest), /belongs to another device \(macbook; what was to be saved is guest\)/)
  assert.equal(readFileSync(join(dir, 'config.json'), 'utf8'), before)
  assert.equal(existsSync(join(dir, 'config.json.writing')), false)
}))

test('the account key is never dropped or swapped by a save', inFolder((dir) => {
  const mine = withKey(newConfig({ name: 'macbook' }))
  saveConfig(mine)
  const before = readFileSync(join(dir, 'config.json'), 'utf8')
  assert.throws(() => saveConfig({ ...mine, root: null }), /holds an account key and what was to be saved holds none/)
  assert.throws(() => saveConfig(withKey(mine, 'b'.repeat(64))), /holds another one/)
  assert.equal(readFileSync(join(dir, 'config.json'), 'utf8'), before)
  // a device with no account key yet gets its first one: that is the same device going forward
  const fresh = newConfig({ name: 'phone' })
  assert.equal(configRefusal(fresh, withKey(fresh)), null)
}))

test('a key this device made for itself while another holds the account\'s may move to its draft slot, and nowhere else', inFolder((dir) => {
  // 2026-12-13: the MacBook held such a key in the account's slot; it is kept, under its right name, in the same file
  const mine = withKey(newConfig({ name: 'macbook' }))
  saveConfig(mine)
  const { root, ...rest } = mine
  // a draft slot holding some other key is no way out for the account's
  assert.throws(() => saveConfig({ ...rest, draftKey: { suite: 'bip340', secretKey: 'c'.repeat(64) } }), /holds none/)
  saveConfig({ ...rest, draftKey: { ...root, was: 'root' } })
  assert.equal(loadConfig().draftKey.secretKey, root.secretKey, 'the key is still in the file')
  assert.equal(loadConfig().root ?? null, null)
}))

test('the refusal never carries a key in its words', inFolder(() => {
  const mine = withKey(newConfig({ name: 'macbook' }))
  saveConfig(mine)
  let said = ''
  try { saveConfig(withKey(newConfig({ name: 'guest' }), 'b'.repeat(64))) } catch (err) { said = err.message }
  assert.ok(said)
  for (const secret of [mine.pearcore.password, mine.root.secretKey, 'b'.repeat(64)]) assert.equal(said.includes(secret), false)
}))

test('a folder whose config is gone or unreadable is still its device\'s: the kept one decides', inFolder((dir) => {
  const mine = withKey(newConfig({ name: 'macbook' }))
  saveConfig(mine)
  mine.rooms.push({ name: 'Lab', topic: 't1' })
  saveConfig(mine) // now one is kept
  rmSync(join(dir, 'config.json'))
  assert.throws(() => saveConfig(newConfig({ name: 'guest' })), /belongs to another device/)
  writeFileSync(join(dir, 'config.json'), '{ cut off')
  assert.throws(() => saveConfig(newConfig({ name: 'guest' })), /belongs to another device/)
  // the same device may write itself back
  saveConfig(mine)
  assert.equal(loadConfig().deviceName, 'macbook')
}))

test('seven days of kept configs, no more', inFolder((dir) => {
  const cfg = newConfig({ name: 'studio' })
  saveConfig(cfg)
  const real = Date
  try {
    for (let d = 1; d <= 10; d++) {
      const at = new real(Date.UTC(2026, 0, d, 12)).getTime()
      globalThis.Date = class extends real { constructor (...a) { super(...(a.length ? a : [at])) } }
      cfg.rooms.push({ name: `r${d}`, topic: `t${d}` })
      saveConfig(cfg)
    }
  } finally { globalThis.Date = real }
  const days = readdirSync(join(dir, 'config-kept')).filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort()
  assert.deepEqual(days, ['2026-01-04.json', '2026-01-05.json', '2026-01-06.json', '2026-01-07.json', '2026-01-08.json', '2026-01-09.json', '2026-01-10.json'])
}))

// The other half (e4a64cc): a test started without test/setup.mjs has no data folder at all, rather than the real one.
test('under the test runner with no data folder named, there is no data folder: nothing is read or saved', async () => {
  const { spawnSync } = await import('node:child_process')
  const home = mkdtempSync(join(tmpdir(), 'rkc-config-home-')) // were the rule ever lost, this run still could not reach the real folder
  try {
    const env = { ...process.env, HOME: home, NODE_TEST_CONTEXT: 'child' }
    delete env.RKEYCHAT_DATA
    const code = "import('./src/config.js').then(async (c) => { try { c.saveConfig(c.newConfig({ name: 'guest' })); console.log('SAVED') } catch (e) { console.log('REFUSED ' + e.message) } })"
    const r = spawnSync(process.execPath, ['-e', code], { env, encoding: 'utf8', cwd: new URL('..', import.meta.url).pathname })
    assert.match(r.stdout, /^REFUSED a test may not use the real data folder/)
    assert.equal(existsSync(join(home, '.rkeychat')), false)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
