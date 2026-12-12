#!/usr/bin/env node
/**
 * The key that signs rKeyChat's releases (Guy, 2026-12-12: "a new global key of its own for rkeychat releases kept
 * away from all of the internal app accounts and keys. i think its fair to make a backup key as well").
 *
 * It is a key for one thing. No device, no account and no project of the app holds it, and the running app never
 * reads it: the private half is a file in the company keys folder, opened by `scripts/release.mjs` by its path at
 * the moment of a release. The public halves, and the address of the channel's Space, are in
 * `src/release-channel.js`, which every copy carries.
 *
 *   node scripts/release-key.mjs make             the release key  → ~/Anjou/_keys/rkeychat-release.pem
 *   node scripts/release-key.mjs make --backup    the backup key   → ~/Anjou/_keys/rkeychat-release-backup.pem
 *                                                 (then move that file off this Mac)
 *   node scripts/release-key.mjs channel          asks the rKeyChat running on this Mac for the channel's Space
 *                                                 (made when there is none) and writes its link
 *   node scripts/release-key.mjs status           what is baked in, and whether each key file is there
 *   node scripts/release-key.mjs public [--backup | --key FILE]    the public half of a key file
 *
 * Rules this tool keeps:
 *   - It never writes over a key file. A second `make` is refused, and the file is opened so that the system itself
 *     refuses when something is there.
 *   - It prints and stores the public half only. The private half is never printed, logged or copied.
 *   - It makes no folder: the keys folder is there or the tool stops.
 *   - Making a key is the owner's act. An agent does not run `make`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const KEYS_DIR = path.join(os.homedir(), 'Anjou', '_keys')
export const KEY_FILE = path.join(KEYS_DIR, 'rkeychat-release.pem')
export const BACKUP_FILE = path.join(KEYS_DIR, 'rkeychat-release-backup.pem')
export const CHANNEL_FILE = path.join(ROOT, 'src', 'release-channel.js')

const KEY_RE = /^ed25519:[0-9a-f]{64}$/
const LINK_RE = /^pearcore:\/\/[A-Za-z0-9]+$/
const SLOTS = { RELEASE_KEY: KEY_RE, RELEASE_BACKUP_KEY: KEY_RE, CHANNEL_LINK: LINK_RE }
const short = (v) => (v ? `${String(v).slice(0, 20)}…` : 'none')

/** `ed25519:<64 hex>` of a key object (private or public): the form a release record's `publisher` has. */
export function publicOf (key) {
  const der = crypto.createPublicKey(key).export({ type: 'spki', format: 'der' })
  return `ed25519:${der.subarray(der.length - 32).toString('hex')}`
}

/**
 * Make an ed25519 key and write its private half to `file`, readable by its owner only. Refuses when anything is at
 * `file`, and when the folder is not there. Returns the public half.
 */
export function makeKey (file) {
  if (!fs.existsSync(path.dirname(file))) throw new Error(`no folder at ${path.dirname(file)}: this tool does not make it`)
  if (fs.existsSync(file)) throw new Error(`there is a key at ${file} already. It is not written over: a key that cannot be made again is never replaced by a tool`)
  const { privateKey } = crypto.generateKeyPairSync('ed25519')
  // 'wx': the system refuses if a file appeared in the meantime
  fs.writeFileSync(file, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 })
  const back = loadKey(file) // what is on the disk is what signs: proven before anything is told to anyone
  const probe = Buffer.from('rkeychat release key, first signature')
  if (!crypto.verify(null, probe, crypto.createPublicKey(privateKey), Buffer.from(back.sign(probe)))) throw new Error(`the key written to ${file} does not sign as the key that was made`)
  return { file, publisher: back.publisher }
}

/** The key in `file`, ready to sign: `{ publisher, sign(bytes) }`. The private half stays inside this function's object. */
export function loadKey (file) {
  if (!fs.existsSync(file)) throw new Error(`no release key at ${file}`)
  let key
  try { key = crypto.createPrivateKey(fs.readFileSync(file)) } catch { throw new Error(`${file} is not a private key this tool can read`) }
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`${file} is a ${key.asymmetricKeyType} key: a release key is ed25519`)
  return { publisher: publicOf(key), sign: (bytes) => crypto.sign(null, Buffer.from(bytes), key) }
}

/** What `src/release-channel.js` names today: { RELEASE_KEY, RELEASE_BACKUP_KEY, CHANNEL_LINK, retired: [{ link, publisher }] }. */
export function baked (file = CHANNEL_FILE) {
  const text = fs.readFileSync(file, 'utf8')
  const out = { retired: [] }
  for (const name of Object.keys(SLOTS)) {
    const m = [...text.matchAll(new RegExp(`^export const ${name} = (null|'([^']*)')$`, 'gm'))]
    if (m.length !== 1) throw new Error(`${path.basename(file)}: expected one line "export const ${name} = …", found ${m.length}`)
    out[name] = m[0][2] ?? null
  }
  for (const m of text.matchAll(/link: '(pearcore:\/\/[A-Za-z0-9]+)', publisher: '(ed25519:[0-9a-f]{64})'/g)) out.retired.push({ link: m[1], publisher: m[2] })
  return out
}

/**
 * Write public values into `src/release-channel.js`: `patch` is { RELEASE_KEY?, RELEASE_BACKUP_KEY?, CHANNEL_LINK? }.
 * Refuses a value of the wrong shape, a key or link of a channel that ended, and one key in both places. The file
 * is written beside and renamed.
 */
export function bake (patch, file = CHANNEL_FILE) {
  const now = baked(file)
  const next = { ...now, ...patch }
  for (const [name, value] of Object.entries(patch)) {
    if (!SLOTS[name]) throw new Error(`${name} is not a line of ${path.basename(file)}`)
    if (!SLOTS[name].test(String(value))) throw new Error(`${name}: "${short(value)}" is not ${name === 'CHANNEL_LINK' ? 'a Space link (pearcore://…)' : 'ed25519:<64 hex>'}`)
    if (now.retired.some((old) => old.link === value || old.publisher === value)) throw new Error(`${name}: that is the ${name === 'CHANNEL_LINK' ? 'link' : 'key'} of a channel that ended`)
  }
  if (next.RELEASE_KEY && next.RELEASE_KEY === next.RELEASE_BACKUP_KEY) throw new Error('the backup key is the release key: a backup is another key')
  let text = fs.readFileSync(file, 'utf8')
  for (const [name, value] of Object.entries(patch)) text = text.replace(new RegExp(`^export const ${name} = (null|'[^']*')$`, 'm'), `export const ${name} = '${value}'`)
  fs.writeFileSync(`${file}.writing`, text)
  fs.renameSync(`${file}.writing`, file)
  return { before: now, after: baked(file) }
}

// ── the commands ────────────────────────────────────────────────────────────────────────────────────────────────
async function main (args) {
  const cmd = args[0]
  const flag = (name) => args.includes(`--${name}`)
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null }
  const tilde = (p) => p.replace(os.homedir(), '~')

  if (cmd === 'make') {
    const backup = flag('backup')
    const slot = backup ? 'RELEASE_BACKUP_KEY' : 'RELEASE_KEY'
    const what = backup ? 'backup key' : 'release key'
    const file = path.resolve(opt('to') || (backup ? BACKUP_FILE : KEY_FILE))
    const now = baked()
    if (now[slot] && !flag('replace')) {
      throw new Error(`src/release-channel.js already names a ${what} (${short(now[slot])}). Copies already out accept that one. ` +
        `If its file is lost and a new one is meant to take its place in the next version, say so: make ${backup ? '--backup ' : ''}--replace`)
    }
    const made = makeKey(file)
    bake({ [slot]: made.publisher })
    console.log(`The ${what} was made.`)
    console.log(`  private half   ${tilde(made.file)}   (readable by you only; never printed, never copied by this tool)`)
    console.log(`  public half    ${made.publisher}`)
    console.log('  written into   src/release-channel.js   (commit that file: the next version carries it)')
    if (backup) {
      console.log('')
      console.log('Now move that file off this Mac: a backup that sits beside the first key is lost with it.')
      console.log('A release signed with it, one day:  npm run release -- --key /where/it/is/rkeychat-release-backup.pem')
    } else if (!now.RELEASE_BACKUP_KEY) {
      console.log('')
      console.log('Next: node scripts/release-key.mjs make --backup')
    }
    return
  }

  if (cmd === 'channel') {
    const { loadConfig } = await import(path.join(ROOT, 'src', 'config.js'))
    const base = `http://127.0.0.1:${loadConfig()?.port ?? 4455}`
    let res
    try { res = await fetch(`${base}/api/updates/space`, { method: 'POST', signal: AbortSignal.timeout(120_000) }) } catch { throw new Error(`rKeyChat is not running on ${base}: open it first (the Space lives in its database)`) }
    if (res.status === 404) throw new Error('the rKeyChat running here is older than this tool: it has no way to make the Space alone. Open the test build of this source (npm start) and run this again')
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `${res.status} ${res.statusText}`)
    const now = baked()
    if (now.CHANNEL_LINK === data.link) { console.log(`The channel's Space is the one already written in src/release-channel.js (${short(data.link)}).`); return }
    if (now.CHANNEL_LINK && !flag('replace')) {
      throw new Error(`src/release-channel.js already names a channel (${short(now.CHANNEL_LINK)}) and this Mac's Space is another (${short(data.link)}). ` +
        'Copies already out read the first. If the first is gone for good: channel --replace')
    }
    bake({ CHANNEL_LINK: data.link })
    console.log("The channel's Space is on this Mac.")
    console.log(`  link           ${short(data.link)}`)
    console.log('  written into   src/release-channel.js   (commit that file: the next version carries it)')
    return
  }

  if (cmd === 'status') {
    const now = baked()
    const there = (f) => (fs.existsSync(f) ? 'there' : 'not there')
    console.log(`release key   baked in: ${short(now.RELEASE_KEY)}   file ${tilde(KEY_FILE)}: ${there(KEY_FILE)}`)
    console.log(`backup key    baked in: ${short(now.RELEASE_BACKUP_KEY)}   file ${tilde(BACKUP_FILE)}: ${fs.existsSync(BACKUP_FILE) ? 'still on this Mac (move it off)' : 'not on this Mac'}`)
    console.log(`channel       baked in: ${short(now.CHANNEL_LINK)}`)
    for (const [name, f] of [['release key', KEY_FILE], ['backup key', BACKUP_FILE]]) {
      if (!fs.existsSync(f)) continue
      const pub = loadKey(f).publisher
      const slot = name === 'release key' ? now.RELEASE_KEY : now.RELEASE_BACKUP_KEY
      if (pub !== slot) console.log(`NOTE: the ${name} file is not the ${name} baked in (${short(pub)} is in the file)`)
    }
    return
  }

  if (cmd === 'public') {
    console.log(loadKey(path.resolve(opt('key') || (flag('backup') ? BACKUP_FILE : KEY_FILE))).publisher)
    return
  }

  console.log('usage: node scripts/release-key.mjs make [--backup] | channel | status | public [--backup | --key FILE]')
  process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch((err) => { console.error(`REFUSED: ${err.message}`); process.exit(1) })
}
