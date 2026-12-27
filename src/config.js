// Device config at $RKEYCHAT_DATA (default ~/.rkeychat)/config.json.
// v0 keeps secret keys here in plaintext (chmod 600). The root key only
// exists on the owner device; it moves to a signer app / NFC card later.

import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync, statSync, renameSync, readdirSync, rmSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join, dirname } from 'node:path'
import { keepPath } from 'pearcore/src/utils/keptPath.utils.js'
import { randomBytes } from 'node:crypto'
import { generate, signerFromSecret } from 'rkey'

// A test never uses the real data folder. 2026-12-11: a test file run by itself (`node --test test/x.test.js`, so
// without test/setup.mjs, which `npm test` loads) saved its guest's config over the real one, and the account key
// with it. So the rule is here, where the folder is chosen, and not only in how the tests are started: under node's
// test runner, or in a *.test.js file, a data folder must be named.
const underTest = () => !!process.env.NODE_TEST_CONTEXT || /\.test\.m?js$/.test(process.argv?.[1] ?? '')
export const dataDir = () => {
  if (process.env.RKEYCHAT_DATA) return process.env.RKEYCHAT_DATA
  if (underTest()) throw new Error('a test may not use the real data folder: run it through `npm test` (test/setup.mjs gives it one of its own), or set RKEYCHAT_DATA')
  return join(homedir(), '.rkeychat')
}
const path = () => join(dataDir(), 'config.json')

export function loadConfig () {
  if (!existsSync(path())) return null
  return JSON.parse(readFileSync(path(), 'utf8'))
}

// The config is never written blind (Guy, 2026-12-11: "before writing anything anywhere, there needs to be a small
// gate that says, is a file here? ... if we do, dear God, do not overwrite it"). It is the one file that cannot be
// made again: the account key and this device's own keys are in it and nowhere else. So a save first reads what
// is there, and:
//  1. refuses when what is there is ANOTHER device's (another pearcore account, another account key): a save only
//     ever carries the same device forward. The file that was replaced on 2026-12-11 would have been refused here.
//  2. writes beside the file and renames over it, so a save that is cut off leaves the old one whole;
//  3. keeps what it replaces in `config-kept/`: the one before (`previous.json`) and the first of each day, seven
//     days back. Same folder, same rights (this user only) as the config itself.
// A folder whose config.json is gone but which kept one is still that device's: the same rule holds against the
// kept one, so a first-run cannot start a new device over a used folder.
const KEPT = 'config-kept'
const KEPT_DAYS = 7
const identityOf = (cfg) => ({
  core: cfg?.pearcore?.password ? `${cfg.pearcore.username}\n${cfg.pearcore.password}` : null,
  root: cfg?.root?.secretKey ?? null
})
const readOrNull = (file) => { try { return readFileSync(file, 'utf8') } catch { return null } }
const parseOrNull = (text) => { try { return text ? JSON.parse(text) : null } catch { return null } }
const writePrivate = (file, text) => { writeFileSync(file, text, { mode: 0o600 }); chmodSync(file, 0o600) }

/** Why a config may not replace the one that is there (null: it may). Told without a key in the words. */
export function configRefusal (there, next) {
  const a = identityOf(there); const b = identityOf(next)
  if (a.core && a.core !== b.core) return `the config in ${dataDir()} belongs to another device (${there.deviceName ?? 'unnamed'}; what was to be saved is ${next?.deviceName ?? 'unnamed'}${b.core ? '' : ', with no device account at all'})`
  // the one way a key leaves the account's slot: kept in the same file as this device's draft key, the key it made
  // for itself while another device holds the account's (daemon.js #draftSigner, 2026-12-13). Never lost.
  const keptAsDraft = !b.root && a.root && next?.draftKey?.secretKey === a.root
  if (a.root && a.root !== b.root && !keptAsDraft) return `the config in ${dataDir()} holds an account key and what was to be saved ${b.root ? 'holds another one' : 'holds none'}`
  return null
}

function keepConfig (text) {
  const dir = join(dataDir(), KEPT)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writePrivate(join(dir, 'previous.json'), text)
  const day = `${new Date().toISOString().slice(0, 10)}.json`
  if (existsSync(join(dir, day))) return
  writePrivate(join(dir, day), text)
  const days = readdirSync(dir).filter((n) => /^\d{4}-\d\d-\d\d\.json$/.test(n)).sort()
  for (const old of days.slice(0, -KEPT_DAYS)) rmSync(join(dir, old), { force: true })
}

export function saveConfig (cfg) {
  mkdirSync(dataDir(), { recursive: true })
  const file = path()
  const before = existsSync(file) ? readOrNull(file) : null
  // what this folder's device is: the config there, or (the file gone, or unreadable) the last one kept
  const there = parseOrNull(before) ?? parseOrNull(readOrNull(join(dataDir(), KEPT, 'previous.json')))
  const why = there ? configRefusal(there, cfg) : null
  if (why) throw new Error(`not saved, nothing was changed: ${why}. A config is only ever replaced by the same device's.`)
  const text = JSON.stringify(cfg, null, 2)
  if (before === text) return
  if (before) keepConfig(before)
  writePrivate(`${file}.writing`, text)
  renameSync(`${file}.writing`, file)
}

export function newConfig ({ name = hostname().split('.')[0].toLowerCase(), port = 4455 } = {}) {
  return {
    deviceName: name,
    port,
    pearcore: { username: 'rkeychat', password: randomBytes(24).toString('hex') },
    root: null, // { suite, secretKey } — this person's identity root (created with the first room)
    rooms: [], // [{ name, topic, sharelink, root, dir }]
    participants: {} // name -> { secretKey, suite, role: 'human'|'agent', bridge: { kind, ... } }
  }
}

// A config that cannot start a device: it parses, and this device's own keys are not in it. That is what was left
// on 2026-12-11 when a test's made-up config was saved over a real one: a name, no pearcore login, no rooms.
export const unusableConfig = (cfg) => !!cfg && typeof cfg === 'object' && !cfg.pearcore?.password

/**
 * A folder whose config lost its keys goes on as a NEW device (docs/moving-the-account-key.md, step 9). Explicit,
 * never automatic: the person asked for it (`rkeychat init`, the first-run page). Nothing is deleted:
 *  - a kept config that still has this device's keys stops it: putting that back is the better answer;
 *  - pearcore's database (its account is under the lost login, so it can never be opened again) is moved aside,
 *    beside where it was, under a dated name;
 *  - the projects' records (rooms/), the settings and every project folder stay exactly where they are: when this
 *    device is signed in again, each project finds its own records there;
 *  - the config that was there is kept by the save, like any other.
 * Comes back with the new config and what was found: { cfg, aside, records }.
 */
export function startAsNewDevice ({ name, port } = {}) {
  const there = loadConfig()
  if (!unusableConfig(there)) throw new Error('this device is already set up')
  const dir = dataDir()
  const kept = join(dir, KEPT)
  for (const f of existsSync(kept) ? readdirSync(kept).filter((n) => n.endsWith('.json')) : []) {
    if (!unusableConfig(parseOrNull(readOrNull(join(kept, f))) ?? {})) throw new Error(`a config with this device's keys was kept (${join(kept, f)}). Put it back as config.json instead of starting as a new device: nothing was changed`)
  }
  let at = Date.now(); try { at = Math.floor(statSync(path()).mtimeMs) } catch {}
  let records = 0
  try { records = readdirSync(join(dir, 'rooms')).filter((n) => existsSync(join(dir, 'rooms', n, 'log.jsonl'))).length } catch {}
  let aside = null
  if (existsSync(join(dir, 'pearcore'))) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    aside = join(dir, `pearcore-before-${stamp}`)
    if (existsSync(aside)) throw new Error(`${aside} is already there: nothing was changed`)
    renameSync(join(dir, 'pearcore'), aside)
  }
  const cfg = newConfig({ name, port })
  // kept by the data folder's name, not by where that folder is today (kept-path.js)
  cfg.before = { at, records, aside: aside && keepPath(aside, { data: dir }) }
  try { saveConfig(cfg) } catch (err) {
    if (aside) { try { renameSync(aside, join(dir, 'pearcore')) } catch {} } // put back: this start did not happen
    throw err
  }
  return { cfg, aside, records }
}

// v0.0.1 configs had a single `room`; move it into `rooms` in place.
export function migrate (cfg) {
  if (!cfg.rooms) cfg.rooms = []
  if (cfg.room) {
    cfg.rooms.push({ ...cfg.room, dir: 'room', ...(cfg.pendingJoin ? { pendingJoin: true } : {}) })
    delete cfg.room
    delete cfg.pendingJoin
    saveConfig(cfg)
  }
  return cfg
}

// A participant's secrets live in one of two places. Device agents and people keep them
// in config.json. A *project agent* (bridge kind `claude`) keeps them in the project
// folder — `<dir>/.rkeychat/agent.json` — so the folder is the identity: its key, its
// account root, and the Claude Code session id per room all travel with the project.
// config.json then holds only the pointer (`keyFile`) and the public ref.
const keyCache = new Map() // keyFile -> { mtimeMs, data }
export function readKeyFile (file) {
  const st = statSync(file)
  const hit = keyCache.get(file)
  if (hit && hit.mtimeMs === st.mtimeMs) return hit.data
  const data = JSON.parse(readFileSync(file, 'utf8'))
  keyCache.set(file, { mtimeMs: st.mtimeMs, data })
  return data
}
// Written beside and renamed: a stop half way leaves the file that was there, never half of a key.
export function writeKeyFile (file, data) {
  mkdirSync(dirname(file), { recursive: true })
  const beside = `${file}.writing`
  writeFileSync(beside, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
  chmodSync(beside, 0o600)
  renameSync(beside, file)
  keyCache.delete(file)
}
// The file as it is, kept beside it before the key in it is replaced: `<folder>/.rkeychat/agent-kept/<when>.json`.
// Only for a change of the key itself (newIdentity); where a conversation stands is written often and keeps nothing.
// Kept files are never removed by this app: a key that cannot be made again is not tidied away.
function keepKeyFile (file) {
  const text = readOrNull(file)
  if (text === null) return null
  const dir = join(dirname(file), 'agent-kept')
  mkdirSync(dir, { recursive: true })
  const kept = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
  writeFileSync(kept, text, { mode: 0o600, flag: 'wx' })
  chmodSync(kept, 0o600)
  return kept
}
// The agent that already lives in a folder: `{ name, suite, ref }` of the key file there, or null when there is
// none. A file that is there and cannot be read as a key is an error, never "nothing there": the one who asked is
// told, and the file stays as it is. Nothing secret is returned.
export function agentKeyAt (keyFile) {
  if (!keyFile || !existsSync(keyFile)) return null
  let data
  try { data = readKeyFile(keyFile) } catch { data = null }
  if (!data || typeof data.secretKey !== 'string' || typeof data.ref !== 'string' || !data.suite) throw new Error(`${keyFile} is there and is not an agent's key this app can read. It is not written over`)
  return { name: typeof data.name === 'string' ? data.name : null, suite: data.suite, ref: data.ref }
}
// The secret-bearing view of a participant, wherever the secrets are kept.
const secretsOf = (p) => p.keyFile ? { ...p, ...readKeyFile(p.keyFile), bridge: p.bridge, role: p.role, keyFile: p.keyFile } : p

// Where a project agent's key is, by the folder it lives in.
export const agentKeyFileIn = (folder) => join(folder, '.rkeychat', 'agent.json')
// The agent that lives in `folder`, for a device about to make a project of that folder: `{ name, ref }`, or null
// when no agent lives there. It throws, before anything is made, when that agent cannot be taken on this device:
// the file cannot be read as a key, or this device already has somebody else under that name.
export function agentLivingIn (cfg, folder) {
  const keyFile = agentKeyFileIn(folder)
  const kept = agentKeyAt(keyFile)
  if (!kept) return null
  const here = kept.name ? cfg.participants?.[kept.name] : null
  if (here && here.keyFile !== keyFile) throw new Error(`the agent that lives in ${folder} is @${kept.name}, and this device already has another @${kept.name}. Its key is not written over: choose another folder, or remove the other @${kept.name} from this device first`)
  return { name: kept.name, ref: kept.ref }
}
export function addParticipant (cfg, name, { role = 'agent', bridge = { kind: 'stream' }, keyFile = null } = {}) {
  name = String(name).toLowerCase()
  if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) throw new Error('names are lowercase letters, digits, - and _')
  if (cfg.participants[name]) throw new Error(`participant ${name} already exists on this device`)
  if (keyFile) {
    // The folder is the agent (its key, its account, its place in every conversation), and that file cannot be made
    // again. So a key that is already there is the agent that comes back, under its own name; it is never written
    // over (2026-12-12: the MacBook lost its config, the agents' folders were all still there, and a "New project"
    // on one of them would have replaced the key).
    const kept = agentKeyAt(keyFile)
    if (kept) {
      if (kept.name && kept.name !== name) throw new Error(`that folder already holds the key of @${kept.name}. It is not written over: add the agent under that name, or choose another folder`)
      cfg.participants[name] = { suite: kept.suite, ref: kept.ref, role, bridge, keyFile }
      return cfg.participants[name]
    }
  }
  const k = generate('ed25519')
  if (keyFile) {
    // a project agent is an account of its own from day one, so it can be enrolled on
    // any device with its own consent and revoked without touching anything else
    const r = generate('ed25519')
    writeKeyFile(keyFile, { name, suite: 'ed25519', secretKey: k.secretKey, ref: k.ref, root: { suite: 'ed25519', secretKey: r.secretKey, ref: r.ref }, sessions: {}, created: new Date().toISOString() })
    cfg.participants[name] = { suite: 'ed25519', ref: k.ref, role, bridge, keyFile }
  } else {
    cfg.participants[name] = { suite: 'ed25519', secretKey: k.secretKey, ref: k.ref, role, bridge }
  }
  return cfg.participants[name]
}

// A project agent whose key file is gone (its folder deleted or on a drive that is not here) is left out, and
// `onLost(name, keyFile)` is told; the daemon must not die at start for one seat (2026-11-23: a test project
// made in a temp folder took the whole daemon down when the folder was cleared).
export function participantSigners (cfg, { onLost } = {}) {
  const out = {}
  for (const [name, raw] of Object.entries(cfg.participants)) {
    let p
    try { p = secretsOf(raw) } catch (err) {
      if (err?.code === 'ENOENT' && raw.keyFile) { onLost?.(name, raw.keyFile); continue }
      throw err
    }
    out[name] = { signer: signerFromSecret(p.suite, p.secretKey), previous: p.previous ? signerFromSecret(p.previous.suite, p.previous.secretKey) : null, role: p.role, bridge: p.bridge, keyFile: p.keyFile ?? null, account: accountSigner(cfg, name) }
  }
  return out
}

// Every participant is an account: a person's account is this device's root
// (one root, many devices); an agent's account is its own root, minted on the
// device that hosts it. The participant key is the session key under it.
export function accountSigner (cfg, name) {
  const raw = cfg.participants[name]
  if (!raw) return null
  if (raw.role === 'human') return rootSigner(cfg)
  const p = secretsOf(raw)
  return p.root ? signerFromSecret(p.root.suite, p.root.secretKey) : null
}

// Mint (or re-mint) an identity: a fresh root for an agent, plus a fresh
// session key for the participant, so old keys can be revoked cleanly.
export function newIdentity (cfg, name) {
  const raw = cfg.participants[name]
  if (!raw) throw new Error(`no participant ${name} on this device`)
  const p = secretsOf(raw)
  if (p.role === 'human') {
    if (!cfg.root) { const r = generate('bip340'); cfg.root = { suite: 'bip340', secretKey: r.secretKey } }
  } else {
    const r = generate('ed25519')
    p.root = { suite: 'ed25519', secretKey: r.secretKey, ref: r.ref }
  }
  const k = generate('ed25519')
  // the old session key stays usable in rooms that haven't enrolled the new one yet
  p.previous = { suite: p.suite, secretKey: p.secretKey, ref: p.ref }
  Object.assign(p, { suite: 'ed25519', secretKey: k.secretKey, ref: k.ref })
  if (raw.keyFile) {
    const { bridge, role, keyFile, ...secrets } = p
    keepKeyFile(raw.keyFile) // the account key in it is replaced and is nowhere else: the file before stays
    writeKeyFile(raw.keyFile, secrets)
    raw.ref = k.ref
  } else Object.assign(raw, p)
  return { account: accountSigner(cfg, name).ref, session: k.ref }
}

// The per-room Claude Code session of a project agent, remembered in its key file so a
// daemon restart resumes the same conversation (and `claude --resume <id>` from the
// project folder opens it by hand).
// Where a seat keeps a conversation's session id: the room topic for the default conversation (as before
// conversations existed), `topic/conv` for the others.
export const sessionKeyOf = (topic, conv) => conv && conv !== 'main' ? `${topic}/${conv}` : topic

export function agentSession (p, topic, sessionId) {
  if (!p.keyFile) return null
  const data = readKeyFile(p.keyFile)
  if (sessionId === undefined) return data.sessions?.[topic] ?? null
  data.sessions = { ...(data.sessions ?? {}), [topic]: sessionId }
  writeKeyFile(p.keyFile, data)
  return sessionId
}

export function rootSigner (cfg) {
  return cfg.root ? signerFromSecret(cfg.root.suite, cfg.root.secretKey) : null
}

// pearcore's account secret is Hyperswarm's 64-byte (seed || publicKey); the
// rKey ed25519 signer wants the 32-byte seed.
export function deviceSigner (pearcoreSecretHex) {
  return signerFromSecret('ed25519', pearcoreSecretHex.slice(0, 64))
}
