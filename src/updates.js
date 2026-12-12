// Updates — a newer rKeyChat reaches this computer through a Space, and one press puts it in place (Guy, 2026-11-25:
// "one main .dmg app in my Applications folder which we can continue to sign and update, one location, one main
// way to launch it"). The logic is pearkit's (`pearkit/updates`: the release record of ~/Anjou/_deliveries/AGENTS.md
// and the UpdateChannel), the same module PearDrive's updater grew into; this file is what rKeyChat adds:
//
//   the CHANNEL   a pearcore Space that mirrors ~/Anjou/_deliveries/rkeychat-desktop/ (its link and the release keys'
//                 public halves are baked in, src/release-channel.js; Settings can point at another, or at a local
//                 folder such as the PearDrive-synced deliveries folder itself). The Space holds the installers and,
//                 beside each, its `.release.json`, signed by the release key: a key of its own, kept in the company
//                 keys folder, that no device and no account of the app holds (or by the backup key, baked in beside
//                 it). A record from any other key is dropped, however it is worded.
//   READING       every `*.release.json` the Space lists is fetched (they are tiny), verified with rkey's ed25519 over
//                 the record's canonical JSON, and handed to the channel; the installer is fetched only when asked,
//                 then checked against the record's sha256 before anything else happens to it.
//   INSTALLING    the desktop app listens for 'update-install' on the App (electron/main.js) and runs pearkit's
//                 installUpdate: the new build is asked to load its native modules, the running bundle is kept under
//                 ~/.rkeychat/updates/previous.noindex/ (out of Spotlight's sight), the new one takes its place and
//                 opens. From a terminal daemon there is no app to swap: install() says where the file is.
//   PUBLISHING    `scripts/release.mjs` signs each record itself, with the release key, read by its path. This daemon
//                 never sees that key. What the daemon does, on the Mac the releases go out from, is carry the files:
//                 it registers the folder's files in the Space (POST /api/updates/publish) and, at start, registers
//                 the folder again, so a Mac that was off serves what it holds. (POST /api/updates/record signs with
//                 this device's key: for a channel of one's own, which only copies told that key will accept.)
//
// A phone runs no desktop build: on Bare this module is a stub that says so.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, renameSync, statSync, createReadStream } from 'node:fs'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { verifySig } from 'rkey'
import { dataDir } from './config.js'
import { loadSettings, saveSettings } from './glossary.js'
import { runningInfo, APP_ID, APP_NAME } from './version.js'
import { writeManifest } from './app-space.js'
import { addFileOnce } from './debug-notes.js'
import { decodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { RELEASE_KEYS, CHANNEL_LINK, RETIRED } from './release-channel.js'

/** The channel every build starts on (src/release-channel.js): rKeyChat's own deliveries folder as a Space, and the
 *  two keys whose records count: the release key (`publisher`, the one shown) and the backup. A copy on another
 *  channel changes them in Settings › Updates › Advanced. */
export const DEFAULT_CHANNEL = Object.freeze({
  name: APP_NAME,
  link: CHANNEL_LINK,
  publisher: RELEASE_KEYS[0] ?? null,
  publishers: RELEASE_KEYS
})

export const SPACE_NAME = APP_ID // the Space is named after the folder it mirrors

/**
 * The Space a publisher puts the channel in. A link is three things and nothing else: the Space's name, its owner's
 * key and its nonce. So a Space made again with the same three has the same link.
 *
 * When this device owns the Space of `channel` (the one every copy already out reads) that Space comes first: found
 * by its link, or, when this device no longer holds it, made again with the link's nonce. It was lost that way on
 * 2026-12-08: the sign-in clean-up left it, the next release made a new Space under a new link, and no copy but the
 * publisher's was ever offered an update. The Spaces made in its place (same name, this device's, another link) were
 * read by nobody else and are left.
 *
 * Any other device (a channel of its own) finds its Space by the topic it remembered or by name among its own, and
 * makes one when there is none. `me` is this device's key, 64 hex.
 */
export async function channelSpace (core, { me, publishTopic = null, channel = DEFAULT_CHANNEL } = {}) {
  const rules = { spaceName: SPACE_NAME, permissionRead: true, permissionBroadcast: false, broadcastWhitelist: [me] }
  const spaces = await core.space.list()
  const own = spaces.filter((s) => s.spaceName === SPACE_NAME && String(s.publicKey ?? '').toLowerCase() === me)
  let d = null
  try { d = decodeShareLink(channel.link) } catch {}
  if (d && d.spaceName === SPACE_NAME && String(d.publicKey ?? '').toLowerCase() === me) {
    let space = own.find((s) => s.sharelink === channel.link)
    const made = !space
    if (!space) space = await core.space.create({ ...rules, nonce: d.nonce })
    if (space.sharelink !== channel.link) throw new Error('the channel Space made again does not have the link the copies out read: nothing was published')
    const left = []
    for (const s of own) {
      if (s.sharelink === channel.link) continue
      try { await core.space.leave(s); left.push(s.topicHash) } catch (err) { console.error('[updates] a Space made in the channel\'s place could not be left:', err.message) }
    }
    return { space, made, again: made, left }
  }
  const found = (publishTopic && own.find((s) => s.topicHash === publishTopic)) || own[0]
  if (found) return { space: found, made: false, again: false, left: [] }
  return { space: await core.space.create(rules), made: true, again: false, left: [] }
}
const onPhone = typeof Bare !== 'undefined'
const FILE_WAIT = 20 * 60_000 // an installer is 400 MB
const RECORD_WAIT = 60_000 // a record is 1 KB: a minute means nobody is serving it
const KIT = 'pearkit/updates' // a computed specifier: the phone bundle never resolves it (desktop only)
export const loadKit = () => import(KIT)

const HEX64 = /^[0-9a-f]{64}$/
export const publisherRef = (p) => { const h = String(p || '').replace(/^ed25519:/, '').toLowerCase(); return HEX64.test(h) ? `ed25519:${h}` : null }
/** The key that owns the Space a link names (64 hex), or null for anything that is not a Space link. */
export const linkOwner = (link) => { try { const k = String(decodeShareLink(link).publicKey ?? '').toLowerCase(); return HEX64.test(k) ? k : null } catch { return null } }

/** Every record in a folder (the deliveries folder, or a Space's copy of it), parsed; files that are not JSON are skipped. */
export function readRecords (dir) {
  if (!dir || !existsSync(dir)) return []
  const out = []
  for (const n of readdirSync(dir)) {
    if (!n.endsWith('.release.json')) continue
    try { out.push(JSON.parse(readFileSync(join(dir, n), 'utf8'))) } catch {}
  }
  return out
}

/** sha256 of a file, streamed (an installer is hundreds of MB). */
export function sha256File (file) {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    createReadStream(file).on('data', (c) => h.update(c)).on('error', reject).on('end', () => resolve(h.digest('hex')))
  })
}

/** Throws unless `file` has the bytes `record` names (size first, then the hash). */
export async function checkInstaller (file, record) {
  if (!existsSync(file)) throw new Error(`${basename(file)} is not here`)
  const size = statSync(file).size
  if (size !== record.size) throw new Error(`${basename(file)} is ${size} bytes, the release record says ${record.size}`)
  const sum = await sha256File(file)
  if (sum !== record.sha256) throw new Error(`${basename(file)} does not hash to what its release record says: not installed`)
  return true
}

export class Updates extends EventEmitter {
  constructor (app, { kit = null, channel = DEFAULT_CHANNEL } = {}) {
    super()
    this.app = app
    this.kit = kit
    this.base = channel // what is baked in: { name, link, publisher, publishers } (a test passes its own)
    this.channel = null
    this.space = null
    this.dir = join(dataDir(), 'updates')
    this.timer = null
    this.attaching = null
  }

  /**
   * The channel this copy reads, from settings.json over the baked-in default. A channel that ended (RETIRED) is not
   * a setting any more: a copy that remembered its link or its key reads the default again.
   */
  get cfg () {
    const s = { ...(loadSettings().updates ?? {}) }
    for (const old of RETIRED) {
      if (s.link === old.link) delete s.link
      if (s.publisher && publisherRef(s.publisher) === old.publisher) delete s.publisher
    }
    return { link: this.base.link, publisher: this.base.publisher, name: this.base.name, folder: null, publishFolder: null, publishTopic: null, ...s }
  }

  /** Only what differs from the default is remembered: a default written into the settings would outlive the version it came with. */
  save (patch) {
    const next = { ...this.cfg, ...patch }
    if (next.link === this.base.link) delete next.link
    if (!next.publisher || this.base.publishers.includes(publisherRef(next.publisher))) delete next.publisher
    if (next.name === this.base.name) delete next.name
    saveSettings({ updates: next })
  }

  /**
   * The keys whose records this copy takes. On the default channel: the release key and the backup, either one.
   * A person who named a key of their own (Settings › Updates › Advanced) takes that key's records and nobody else's.
   * Never a key that was retired, and never "anybody": with no key there is no release.
   */
  accepts () {
    const own = publisherRef(this.cfg.publisher)
    const keys = own && !this.base.publishers.includes(own) ? [own] : [...this.base.publishers]
    return keys.filter((k) => !RETIRED.some((old) => old.publisher === k))
  }

  /** rkey verifies the ed25519 signature over the record's canonical bytes, under a key this copy takes records from. */
  verify = async (record) => {
    const by = publisherRef(record?.publisher)
    if (!by || !this.accepts().includes(by)) return false
    return this.kit.verifyRelease(record, (bytes, sigHex, keyHex) => verifySig(`ed25519:${keyHex}`, sigHex, bytes), by)
  }

  /** Is this the device the channel goes out from: it owns the channel's Space, or the channel's key is its own? */
  #mine (cfg = this.cfg) {
    const me = this.app.device.ref
    return (!!cfg.publisher && publisherRef(cfg.publisher) === me) || (!!cfg.link && linkOwner(cfg.link) === me.slice(8))
  }

  async start () {
    if (onPhone) return
    this.kit ??= await loadKit()
    mkdirSync(this.dir, { recursive: true })
    this.channel = this.makeChannel()
    await this.attach().catch((err) => console.error('[updates] channel:', err.message))
    if (this.cfg.publishFolder) this.registerFolder().catch((err) => console.error('[updates] registering the deliveries folder:', err.message))
    this.timer = setInterval(() => this.check().catch(() => {}), 10 * 60_000)
    this.timer.unref?.()
    this.check().catch(() => {})
  }

  /** The pearkit channel for this copy (tests pass another running version or platform). */
  makeChannel ({ running = runningInfo(), platform = this.kit.hostPlatform() } = {}) {
    return new this.kit.UpdateChannel({
      app: APP_ID,
      running,
      platform,
      source: null,
      install: (file, record) => this.installHook(file, record),
      onChange: (s) => this.emit('change', s),
      refused: () => this.#failedStart(),
      refuse: (version, reason) => this.noteFailedStart({ version, reason, refused: true })
    })
  }

  stop () { clearInterval(this.timer); this.timer = null }

  /** Point the channel at what the settings say: a local folder first (a machine with the deliveries folder synced), else the Space. */
  async attach () {
    if (this.attaching) return this.attaching
    this.attaching = (async () => {
      const cfg = this.cfg
      let source = null
      if (cfg.folder) source = this.#folderSource(cfg.folder)
      // the publisher reads the folder it publishes: its own Space lists its own files, and fetching them from
      // itself waits for ever (2026-11-25, the first check on the publishing Mac hung on its own record)
      else if (cfg.publishFolder && existsSync(cfg.publishFolder) && this.#mine(cfg)) source = this.#folderSource(cfg.publishFolder)
      else if (cfg.link && this.accepts().length) source = await this.#spaceSource(cfg.link)
      this.channel.setSource(source)
      return source
    })().finally(() => { this.attaching = null })
    return this.attaching
  }

  // ── sources ───────────────────────────────────────────────────────────────────────────────────────────────────
  #describe (where) { const c = this.cfg; return { name: c.name || this.base.name, publisher: c.publisher || '', link: where } }

  // a folder on this disk (the PearDrive-synced ~/Anjou/_deliveries/rkeychat-desktop on an agent box)
  #folderSource (dir) {
    return {
      records: async () => readRecords(dir),
      verify: this.verify,
      fetch: async (record) => { const f = join(dir, record.file); await checkInstaller(f, record); return f },
      describe: () => this.#describe(dir)
    }
  }

  // the channel Space: joined once, listed on every sync, records fetched as they appear
  async #spaceSource (link) {
    const core = this.app.core
    const spaces = await core.space.list()
    let space = spaces.find((s) => s.sharelink === link)
    if (!space) {
      console.log('[updates] joining the update channel')
      space = await core.space.join(link)
    }
    this.space = space
    return {
      records: () => this.#spaceRecords(space),
      verify: this.verify,
      fetch: (record, onProgress) => this.#spaceFetch(space, record, onProgress),
      describe: () => this.#describe(link)
    }
  }

  #listing (topic) { return Object.entries(this.app.core.managers.spaceFileList.get(topic) ?? {}) }
  #peersOn (topic) { try { return this.app.core.managers.sockets.getConnectedSockets({ topics: [topic] }).length } catch { return 0 } }
  // the newest variant of a path, by its providers' timestamps
  static newestRoot (variants) {
    const newest = (v) => Math.max(0, ...Object.values(v?.peers ?? {}).map((p) => Number(p.timestamp) || 0))
    return Object.entries(variants ?? {}).sort((a, b) => newest(b[1]) - newest(a[1]))[0]?.[0] ?? null
  }

  async #spaceRecords (space) {
    const dir = join(this.dir, 'records'); mkdirSync(dir, { recursive: true })
    const out = []
    for (const [path, variants] of this.#listing(space.topicHash)) {
      const name = path.replace(/^\//, '')
      if (name.includes('/') || !name.endsWith('.release.json')) continue
      const root = Updates.newestRoot(variants)
      if (!root) continue
      const dest = join(dir, `${root}.json`) // one copy per content hash: a record never changes under its name
      if (!existsSync(dest)) {
        if (!this.#peersOn(space.topicHash)) continue // nobody to fetch it from right now: next check
        try { await this.#download(space, path, root, dest, null, RECORD_WAIT) } catch (err) { console.error(`[updates] ${name}: ${err.message}`); continue }
      }
      try { out.push(JSON.parse(readFileSync(dest, 'utf8'))) } catch {}
    }
    return out
  }

  async #spaceFetch (space, record, onProgress) {
    const dir = join(this.dir, 'downloads'); mkdirSync(dir, { recursive: true })
    const dest = join(dir, record.file)
    if (existsSync(dest)) { try { await checkInstaller(dest, record); return dest } catch {} }
    const path = `/${record.file}`
    const variants = this.#listing(space.topicHash).find(([p]) => p === path)?.[1]
    const root = Updates.newestRoot(variants)
    if (!root) throw new Error(`${record.file} is not in the channel Space yet (${this.#peersOn(space.topicHash)} of its peers connected)`)
    await this.#download(space, path, root, dest, onProgress)
    await checkInstaller(dest, record)
    return dest
  }

  // one file out of the Space, with pearcore's refusal and silence handled the way debug-notes.js handles them
  async #download (space, path, root, dest, onProgress = null, wait = FILE_WAIT) {
    const topic = space.topicHash
    const entry = await this.app.core.drives.get(space).getFile(path)
    const task = await entry.download(root, dest)
    try {
      await new Promise((resolve, reject) => {
        let done = false
        const finish = (fn) => { if (done) return; done = true; clearInterval(tick); clearTimeout(t); fn() }
        const t = setTimeout(() => finish(() => reject(new Error(`timed out fetching ${basename(path)} after ${Math.round(wait / 1000)}s (${this.#peersOn(topic)} of its peers connected). Is the publisher's rKeyChat open?`))), wait); t.unref?.()
        const tick = setInterval(() => {
          if (!onProgress) return
          try { const p = task.getProgress?.(); if (p && typeof p.percent === 'number') onProgress(p.percent, 100) } catch {}
        }, 500); tick.unref?.()
        task.onComplete(() => finish(resolve)); task.onError?.((e) => finish(() => reject(e instanceof Error ? e : new Error(String(e)))))
      })
    } catch (err) {
      try { await task.stop?.() } catch {}
      try { const m = this.app.core.managers.spaceFiles?.downloadTasks; if (m) for (const [k, v] of m) if (v === task) m.delete(k) } catch {}
      throw err
    }
    onProgress?.(100, 100)
    return dest
  }

  // ── installing ────────────────────────────────────────────────────────────────────────────────────────────────
  // The desktop app (electron/main.js) listens on the App for 'update-install' and does the swap; it resolves once
  // the helper runs (and quits), rejects with what went wrong (an `unfit` build among them).
  async installHook (file, record) {
    if (!this.app.listenerCount('update-install')) throw new Error(`the new version is at ${file}; installing it needs the desktop app (this daemon runs in a terminal)`)
    await new Promise((resolve, reject) => this.app.emit('update-install', { path: file, version: record.version, id: record.sha256, resolve, reject }))
  }

  // A build that was installed here and whose daemon did not start (electron/main.js writes it before going back),
  // or one that was fetched and did not load (`refused`): the channel does not offer that version again.
  #failedFile () { return join(this.dir, 'failed-start.json') }
  #failedStart () { try { const f = JSON.parse(readFileSync(this.#failedFile(), 'utf8')); return f?.version ? f : null } catch { return null } }
  noteFailedStart ({ version, reason, refused = false }) {
    try {
      mkdirSync(this.dir, { recursive: true })
      writeFileSync(this.#failedFile(), JSON.stringify({ version: String(version || ''), reason: String(reason || '').slice(0, 400), refused: !!refused, at: Date.now() }))
      return true
    } catch { return false }
  }

  // ── what the page and the CLI ask ─────────────────────────────────────────────────────────────────────────────
  state () {
    const running = runningInfo()
    if (!this.channel) {
      return { app: APP_ID, appName: APP_NAME, running, platform: null, status: 'no-channel', latest: null, available: false, behind: 0, progress: null, error: null, canInstall: false, versions: [], pending: [], job: { state: 'idle' }, channel: { name: this.base.name, publisher: '', link: '', connected: false, isDefault: true, publisherIsMe: false }, rejected: 0, checkedAt: null, refused: null, phone: onPhone }
    }
    const s = this.channel.state()
    const cfg = this.cfg
    return {
      ...s,
      appName: APP_NAME,
      running,
      channel: {
        ...s.channel,
        link: cfg.folder || cfg.link || '',
        folder: cfg.folder || null,
        publisher: cfg.publisher || '',
        isDefault: !cfg.folder && cfg.link === this.base.link && (!cfg.publisher || this.base.publishers.includes(publisherRef(cfg.publisher))),
        publisherIsMe: this.#mine(cfg),
        peers: this.space ? this.#peersOn(this.space.topicHash) : null
      },
      phone: false
    }
  }

  async check () { if (!this.channel) return this.state(); await this.channel.check(); return this.state() }
  async download (id) { if (!this.channel) throw new Error('no update channel on a phone'); await this.channel.download(id || undefined); return this.state() }
  async install (id) { if (!this.channel) throw new Error('no update channel on a phone'); await this.channel.install(id || undefined); return this.state() }
  release (id) { const r = this.channel?.release(String(id || '')); return r ? { ...r, verified: true, signedBy: r.publisher } : null }
  failInstall (err) { this.channel?.failInstall(err) }

  /** The person changes where updates come from: a Space link + publisher, a local folder, or back to the default. */
  async setChannel ({ link, publisher, folder, reset = false } = {}) {
    if (reset) this.save({ link: this.base.link, publisher: this.base.publisher, folder: null, name: this.base.name })
    else {
      const patch = {}
      if (folder !== undefined) { if (folder && !existsSync(String(folder))) throw new Error(`no folder at ${folder}`); patch.folder = folder ? String(folder) : null }
      if (link !== undefined) { if (link && !/^pearcore:\/\//.test(String(link))) throw new Error('that is not a Space link (pearcore://…)'); patch.link = link ? String(link).trim() : null }
      if (publisher !== undefined) { const ref = publisherRef(publisher); if (publisher && !ref) throw new Error('the publisher key is ed25519:<64 hex>'); patch.publisher = ref }
      this.save(patch)
    }
    if (this.channel) { await this.attach(); await this.channel.check() }
    return this.state()
  }

  // ── publishing (the Mac the releases go out from) ─────────────────────────────────────────────────────────────
  /**
   * Sign a release record with this device's key: the record comes back with `publisher` and `sig`. For a channel of
   * one's own. rKeyChat's releases are not signed here: scripts/release.mjs signs them with the release key.
   */
  async record (record) {
    this.kit ??= await loadKit()
    const { sig, publisher, ...rest } = record ?? {}
    return this.kit.signRelease(rest, (bytes) => this.app.device.sign(bytes), this.app.device.ref)
  }

  /** The channel Space this device publishes (channelSpace, above): readable by anyone with the link, written by this device. */
  async #publishSpace () {
    const core = this.app.core
    const { space, made, again, left } = await channelSpace(core, { me: this.app.device.ref.slice(8), publishTopic: this.cfg.publishTopic, channel: this.base })
    if (again) console.log('[updates] the channel Space was not on this device: made again under the link every copy reads')
    if (left.length) console.log(`[updates] left ${left.length} Space(s) made in the channel's place (${left.map((t) => t.slice(0, 8)).join(', ')})`)
    if (made) { try { await writeManifest(core, space, { kind: 'updates', name: `${APP_NAME} updates` }) } catch (err) { console.error('[updates] manifest:', err.message) } }
    return space
  }

  /** Register every installer and record of a deliveries folder in the channel Space (a file already there is left). */
  async registerFolder (folder = this.cfg.publishFolder) {
    if (!folder || !existsSync(folder)) throw new Error(`no deliveries folder at ${folder}`)
    this.kit ??= await loadKit()
    const space = await this.#publishSpace()
    const drive = this.app.core.drives.get(space)
    const names = readdirSync(folder).filter((n) => this.kit.parseInstallerName(n) || (n.endsWith('.release.json') && this.kit.parseInstallerName(n.slice(0, -'.release.json'.length))))
    const registered = []
    for (const n of names) {
      try { await addFileOnce(drive, n, join(folder, n)); registered.push(n) } catch (err) { console.error(`[updates] ${n}: ${err.message}`) }
    }
    return { topic: space.topicHash, link: space.sharelink, registered }
  }

  /**
   * The channel's Space alone, on the device the releases go out from: found, or made when there is none. Nothing is
   * registered in it. This is the step before the first ship under a new channel: its link is baked into that
   * version (`node scripts/release-key.mjs channel`).
   */
  async makeSpace () {
    const space = await this.#publishSpace()
    this.save({ publishTopic: space.topicHash, link: space.sharelink })
    return { app: APP_ID, link: space.sharelink, topic: space.topicHash, baked: space.sharelink === this.base.link }
  }

  /**
   * This device carries the channel for `folder`: the Space exists, the settings remember it, CHANNEL.json sits in
   * the folder for people and check.mjs, and every installer and record in the folder is in the Space. The records
   * were signed before this, by the release key (scripts/release.mjs): this device's key signs nothing here.
   */
  async publish ({ folder } = {}) {
    folder = folder || this.cfg.publishFolder || join(process.env.HOME || '', 'Anjou', '_deliveries', APP_ID)
    if (!existsSync(folder)) throw new Error(`no deliveries folder at ${folder}`)
    const space = await this.#publishSpace()
    this.save({ publishFolder: folder, publishTopic: space.topicHash, link: space.sharelink })
    const publisher = this.cfg.publisher || ''
    writeChannelFile(folder, { app: APP_ID, channel: 'release', name: APP_NAME, space: space.sharelink, publisher })
    const r = await this.registerFolder(folder)
    if (this.channel && !this.channel.source) await this.attach()
    this.channel?.check().catch(() => {})
    return { app: APP_ID, folder, link: space.sharelink, publisher, publishers: this.accepts(), topic: space.topicHash, registered: r.registered, peers: this.#peersOn(space.topicHash) }
  }
}

/**
 * CHANNEL.json in a deliveries folder says which Space and which key that folder's releases go out under. Written
 * when there is none. One that names a channel that ended (RETIRED: its link and key are kept in
 * src/release-channel.js, so nothing is lost with it) is replaced, beside and renamed. Any other is left as it is:
 * scripts/release.mjs refuses a release whose Space is not the one it names.
 */
export function writeChannelFile (folder, channel) {
  const file = join(folder, 'CHANNEL.json')
  let there = null
  try { there = JSON.parse(readFileSync(file, 'utf8')) } catch {}
  if (existsSync(file) && !(there && RETIRED.some((old) => old.link === there.space))) return false
  writeFileSync(`${file}.writing`, JSON.stringify(channel, null, 2) + '\n')
  renameSync(`${file}.writing`, file)
  return true
}
