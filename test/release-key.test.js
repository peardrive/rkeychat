// The key that signs releases is a key of its own (Guy, 2026-12-12: "a new global key of its own for rkeychat
// releases kept away from all of the internal app accounts and keys. i think its fair to make a backup key as well").
//
// Until 2026-12-11 the only key whose release records counted was the MacBook's device key, in the MacBook's config.
// A test overwrote that config and the channel ended for every copy out (lesson
// the-key-that-signs-releases-lived-in-one-config). What is checked here:
//   - the key is a file made once and never written over, and only its public half leaves the tool;
//   - a copy takes a record signed by the release key or by the backup, and by nobody else;
//   - the channel that ended is not a setting any more, and its key signs nothing a copy takes;
//   - a default is never written into the settings, where it would outlive the version it came with;
//   - the release script signs nothing with a key the copies do not accept.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, readFileSync, writeFileSync, statSync, readdirSync, copyFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { generate } from 'rkey'
import { encodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { Updates, loadKit, linkOwner, writeChannelFile, SPACE_NAME } from '../src/updates.js'
import { RELEASE_KEY, RELEASE_BACKUP_KEY, RELEASE_KEYS, CHANNEL_LINK, RETIRED } from '../src/release-channel.js'
import { loadSettings, saveSettings } from '../src/glossary.js'
import { makeKey, loadKey, bake, baked, CHANNEL_FILE } from '../scripts/release-key.mjs'

const kit = await loadKit()
const HERE = fileURLToPath(new URL('..', import.meta.url))
const device = () => { const k = generate('ed25519'); return { ref: k.ref, sign: (m) => k.sign(m) } }
const record = (over = {}) => ({ app: 'rkeychat-desktop', channel: 'release', version: '0.3.1', build: '2026-11-25.1', commit: 'abc1234', os: 'mac', arch: 'arm64', ext: 'zip', file: 'rkeychat-desktop-0.3.1-mac-arm64.zip', size: 5, sha256: 'a'.repeat(64), notes: '', publishedAt: '2026-11-25T00:00:00.000Z', ...over })
function fakeApp (dev = device(), held = []) {
  const app = new EventEmitter()
  app.device = dev
  app.core = {
    space: { list: async () => [...held], join: async (link) => ({ topicHash: 'topic-of-' + link.slice(-8), sharelink: link, spaceName: SPACE_NAME }), create: async () => { throw new Error('this test makes no Space') } },
    managers: { spaceFileList: { get: () => ({}) }, sockets: { getConnectedSockets: () => [] }, spaceFiles: { downloadTasks: new Map() } },
    drives: { get: () => ({ getFile: async () => { throw new Error('nobody serves it') } }) }
  }
  return app
}
const withData = async (fn) => {
  const before = process.env.RKEYCHAT_DATA
  const data = mkdtempSync(join(tmpdir(), 'rkc-relkey-'))
  process.env.RKEYCHAT_DATA = data
  try { await fn(data) } finally { process.env.RKEYCHAT_DATA = before; rmSync(data, { recursive: true, force: true }) }
}

test('the key is made once: a file only its owner reads, never written over, and no folder is made for it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-keys-'))
  const file = join(dir, 'rkeychat-release.pem')
  const made = makeKey(file)
  assert.match(made.publisher, /^ed25519:[0-9a-f]{64}$/)
  assert.equal(statSync(file).mode & 0o777, 0o600)
  const bytes = readFileSync(file)
  assert.throws(() => makeKey(file), /already\. It is not written over/)
  assert.deepEqual(readFileSync(file), bytes, 'the second make left the file as it was')
  assert.equal(loadKey(file).publisher, made.publisher)
  assert.ok(!bytes.toString().includes(made.publisher.slice(8)), 'the public half is not what the file shows')
  assert.throws(() => makeKey(join(dir, 'no-such-folder', 'k.pem')), /this tool does not make it/)
  assert.ok(!existsSync(join(dir, 'no-such-folder')))
  assert.throws(() => loadKey(join(dir, 'missing.pem')), /no release key at/)
  writeFileSync(join(dir, 'junk.pem'), 'not a key')
  assert.throws(() => loadKey(join(dir, 'junk.pem')), /not a private key/)
  rmSync(dir, { recursive: true, force: true })
})

test('a copy takes a record signed by the release key or by the backup, and by nobody else', async () => {
  await withData(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rkc-keys-'))
    const main = loadKey(makeKey(join(dir, 'main.pem')).file)
    const backup = loadKey(makeKey(join(dir, 'backup.pem')).file)
    const other = loadKey(makeKey(join(dir, 'other.pem')).file)
    const dev = device()
    const u = new Updates(fakeApp(dev), { kit, channel: { name: 'rKeyChat', link: 'pearcore://test', publisher: main.publisher, publishers: [main.publisher, backup.publisher] } })
    const byMain = await kit.signRelease(record(), main.sign, main.publisher)
    const byBackup = await kit.signRelease(record({ notes: 'the first key was lost' }), backup.sign, backup.publisher)
    const byOther = await kit.signRelease(record(), other.sign, other.publisher)
    const byDevice = await u.record(record())
    assert.deepEqual(u.accepts(), [main.publisher, backup.publisher])
    assert.equal(await u.verify(byMain), true, 'the release key (a file, signed by node) verifies with rkey')
    assert.equal(await u.verify(byBackup), true, 'the backup key')
    assert.equal(await u.verify(byOther), false, 'a key nobody baked in')
    assert.equal(await u.verify(byDevice), false, "this device's own key signs no release of rKeyChat")
    assert.equal(await u.verify({ ...byMain, notes: 'changed' }), false, 'a changed record')
    assert.equal(await u.verify({ ...byOther, publisher: main.publisher }), false, "another key's signature under the release key's name")
    // a person who named a key of their own takes that key's records, and not the default's
    u.save({ publisher: dev.ref })
    assert.deepEqual(u.accepts(), [dev.ref])
    assert.equal(await u.verify(byDevice), true)
    assert.equal(await u.verify(byMain), false)
    // a copy with no key baked in takes no release at all (never "anybody")
    const none = new Updates(fakeApp(), { kit, channel: { name: 'rKeyChat', link: null, publisher: null, publishers: [] } })
    saveSettings({ updates: {} })
    assert.deepEqual(none.accepts(), [])
    assert.equal(await none.verify(byMain), false)
    rmSync(dir, { recursive: true, force: true })
  })
})

test('the channel that ended is not a setting any more, and a default is never written into the settings', async () => {
  await withData(async () => {
    const old = RETIRED[0]
    const k1 = device().ref, k2 = device().ref
    const base = { name: 'rKeyChat', link: 'pearcore://thenewchannel', publisher: k1, publishers: [k1, k2] }
    const u = new Updates(fakeApp(), { kit, channel: base })
    // what the releasing Mac's settings held on 2026-12-11
    saveSettings({ updates: { link: old.link, publisher: old.publisher, name: 'rKeyChat', folder: null, publishFolder: '/deliveries/rkeychat-desktop', publishTopic: 'abc' } })
    assert.equal(u.cfg.link, base.link)
    assert.equal(u.cfg.publisher, k1)
    assert.equal(u.cfg.publishFolder, '/deliveries/rkeychat-desktop', 'what else it remembered is kept')
    assert.deepEqual(u.accepts(), [k1, k2])
    assert.equal(u.state().channel.isDefault, true)
    // a person cannot be talked into the retired key either
    u.save({ publisher: old.publisher })
    assert.deepEqual(u.accepts(), [k1, k2])
    // any save remembers what differs from the default, and only that
    u.save({ publishTopic: 'def' })
    const kept = loadSettings().updates
    assert.equal(kept.publishTopic, 'def')
    for (const k of ['link', 'publisher', 'name']) assert.ok(!(k in kept), `${k} is read from the version, not from the settings`)
    await u.setChannel({ reset: true })
    assert.ok(!('link' in loadSettings().updates) && !('publisher' in loadSettings().updates))
    u.save({ link: 'pearcore://achannelofmyown' })
    assert.equal(loadSettings().updates.link, 'pearcore://achannelofmyown')
  })
})

test('the device that owns the channel\'s Space reads its own folder, whichever key signs', async () => {
  await withData(async () => {
    const dev = device(), me = dev.ref.slice(8)
    const link = encodeShareLink({ spaceName: SPACE_NAME, publicKey: me, nonce: '0123456789abcdef01234567' })
    assert.equal(linkOwner(link), me)
    assert.equal(linkOwner('pearcore://nothing'), null)
    assert.equal(linkOwner(null), null)
    const k1 = device().ref
    const folder = mkdtempSync(join(tmpdir(), 'rkc-deliv-'))
    const held = [{ spaceName: SPACE_NAME, publicKey: me, sharelink: link, topicHash: 'the-topic' }]
    const u = new Updates(fakeApp(dev, held), { kit, channel: { name: 'rKeyChat', link, publisher: k1, publishers: [k1] } })
    u.channel = u.makeChannel({ running: { version: '0.3.0', build: '2026-11-24.1' }, platform: { os: 'mac', arch: 'arm64' } })
    saveSettings({ updates: { publishFolder: folder } })
    assert.equal(u.state().channel.publisherIsMe, true)
    const source = await u.attach()
    assert.equal(source.describe().link, folder, 'its own folder, never its own Space')
    // the Space alone: found (nothing made, nothing registered), its link and topic remembered
    const made = await u.makeSpace()
    assert.deepEqual(made, { app: 'rkeychat-desktop', link, topic: 'the-topic', baked: true })
    assert.equal(loadSettings().updates.publishTopic, 'the-topic')
    // another device, same version: it is not where the channel goes out from
    const elsewhere = new Updates(fakeApp(), { kit, channel: { name: 'rKeyChat', link, publisher: k1, publishers: [k1] } })
    assert.equal(elsewhere.state().channel.publisherIsMe, false)
    rmSync(folder, { recursive: true, force: true })
  })
})

test('CHANNEL.json: written when there is none, replaced when it names the channel that ended, left when it names any other', () => {
  const folder = mkdtempSync(join(tmpdir(), 'rkc-deliv-'))
  const file = join(folder, 'CHANNEL.json')
  const now = { app: 'rkeychat-desktop', channel: 'release', name: 'rKeyChat', space: 'pearcore://thenewchannel', publisher: device().ref }
  assert.equal(writeChannelFile(folder, now), true)
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), now)
  assert.equal(writeChannelFile(folder, { ...now, space: 'pearcore://another' }), false, 'a channel file that is there is left')
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).space, now.space)
  writeFileSync(file, JSON.stringify({ app: 'rkeychat-desktop', channel: 'release', name: 'rKeyChat', space: RETIRED[0].link, publisher: RETIRED[0].publisher }))
  assert.equal(writeChannelFile(folder, now), true, 'the one of the channel that ended is replaced')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), now)
  assert.deepEqual(readdirSync(folder), ['CHANNEL.json'], 'nothing left beside it')
  writeFileSync(file, 'not json')
  assert.equal(writeChannelFile(folder, now), false, 'a file that cannot be read is not written over')
  rmSync(folder, { recursive: true, force: true })
})

test('the public halves are written into the channel file by the tool, and nothing else gets in', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-bake-'))
  const file = join(dir, 'release-channel.js')
  copyFileSync(CHANNEL_FILE, file)
  // start from an empty one, whatever the real file holds today
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^export const (RELEASE_KEY|RELEASE_BACKUP_KEY|CHANNEL_LINK) = .*$/gm, 'export const $1 = null'))
  assert.deepEqual({ ...baked(file), retired: undefined }, { RELEASE_KEY: null, RELEASE_BACKUP_KEY: null, CHANNEL_LINK: null, retired: undefined })
  assert.deepEqual(baked(file).retired, RETIRED.map(({ link, publisher }) => ({ link, publisher })))
  const k1 = device().ref, k2 = device().ref
  bake({ RELEASE_KEY: k1 }, file)
  assert.throws(() => bake({ RELEASE_BACKUP_KEY: k1 }, file), /a backup is another key/)
  bake({ RELEASE_BACKUP_KEY: k2 }, file)
  assert.throws(() => bake({ RELEASE_KEY: RETIRED[0].publisher }, file), /a channel that ended/)
  assert.throws(() => bake({ CHANNEL_LINK: RETIRED[0].link }, file), /a channel that ended/)
  assert.throws(() => bake({ RELEASE_KEY: "x'; process.exit(1) //" }, file), /is not ed25519/)
  assert.throws(() => bake({ CHANNEL_LINK: 'https://example.com' }, file), /not a Space link/)
  assert.throws(() => bake({ SOMETHING: k1 }, file), /is not a line/)
  bake({ CHANNEL_LINK: 'pearcore://ThEnEwChAnNeL123' }, file)
  const m = await import(pathToFileURL(file).href)
  assert.deepEqual([...m.RELEASE_KEYS], [k1, k2])
  assert.equal(m.CHANNEL_LINK, 'pearcore://ThEnEwChAnNeL123')
  assert.deepEqual(readdirSync(dir), ['release-channel.js'])
  rmSync(dir, { recursive: true, force: true })
})

test('what this version has baked in: keys of the right shape, two different ones, none of a channel that ended', () => {
  for (const k of RELEASE_KEYS) assert.match(k, /^ed25519:[0-9a-f]{64}$/)
  assert.equal(new Set(RELEASE_KEYS).size, RELEASE_KEYS.length)
  assert.deepEqual([...RELEASE_KEYS], [RELEASE_KEY, RELEASE_BACKUP_KEY].filter(Boolean))
  for (const old of RETIRED) { assert.ok(!RELEASE_KEYS.includes(old.publisher)); assert.notEqual(CHANNEL_LINK, old.link) }
  if (CHANNEL_LINK !== null) assert.match(CHANNEL_LINK, /^pearcore:\/\/[A-Za-z0-9]+$/)
  // a version with a channel has its key: an address every copy reads and no key to believe would be a dead channel again
  if (CHANNEL_LINK !== null) assert.ok(RELEASE_KEY, 'a channel is baked in without a release key')
  const text = readFileSync(CHANNEL_FILE, 'utf8')
  assert.ok(!/PRIVATE KEY/.test(text))
})

test('the release script signs nothing with a key the copies do not accept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rkc-rel-'))
  const data = join(dir, 'data'), folder = join(dir, 'rkeychat-mobile')
  mkdirSync(data); mkdirSync(folder)
  writeFileSync(join(folder, 'rkeychat-mobile-0.0.1-ios-arm64.ipa'), 'an installer')
  const stranger = makeKey(join(dir, 'stranger.pem'))
  const r = spawnSync(process.execPath, [join(HERE, 'scripts', 'release.mjs'), '--app', 'rkeychat-mobile', '--version', '0.0.1', '--build', '2026-12-12.1', '--commit', 'abc1234', '--folder', folder, '--key', stranger.file], { cwd: HERE, encoding: 'utf8', env: { ...process.env, RKEYCHAT_DATA: data } })
  assert.equal(r.status, 5, r.stderr)
  assert.match(r.stderr, /REFUSED/)
  assert.deepEqual(readdirSync(folder), ['rkeychat-mobile-0.0.1-ios-arm64.ipa'], 'no record was written')
  // and with no key file at all
  const none = spawnSync(process.execPath, [join(HERE, 'scripts', 'release.mjs'), '--app', 'rkeychat-mobile', '--version', '0.0.1', '--build', '2026-12-12.1', '--commit', 'abc1234', '--folder', folder, '--key', join(dir, 'missing.pem')], { cwd: HERE, encoding: 'utf8', env: { ...process.env, RKEYCHAT_DATA: data } })
  assert.equal(none.status, 5, none.stderr)
  assert.deepEqual(readdirSync(folder), ['rkeychat-mobile-0.0.1-ios-arm64.ipa'])
  rmSync(dir, { recursive: true, force: true })
})
