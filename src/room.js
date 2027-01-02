// A room = one pearcore private space + one rKey account chain.
//
// Transport trust (who may carry traffic) is pearcore's whitelist, derived
// from the chain's 'host' keys. Author trust (who may speak) is checked per
// record against the chain. Only the device holding the root appends to the
// chain; everyone else merges the copies they receive.

import { EventEmitter } from 'node:events'
import * as fsSync from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { Chain, enroll, revoke, reinstate, consent, verifyConsent, RULES, createSpace, grant as grantStatement, remove as removeStatement, ban as banStatement } from 'rkey'
import { spaceState, nameOfAccount } from './space-state.js'
import { isLane, laneMessage } from './rkey-lane.js'
import { checkedList, helloSaid, OLD_LISTS } from './list-cost.js'
import { openKept, keepSeal } from './list-seal.js' // what the member lists cost a start (2026-12-30)
import { deleteFileRecord, getDownloadRecord, queryFileRegistryRecords, updateFileRegistryRecord } from 'pearcore/src/utils/files.utils.js'
import { clearDownloads } from './file-clear.js'
import { heldUnsaid } from './file-held.js'
import { SCOPES, MAIN, isConvId, newConvId, APP_ROLES, ASK_CHOICES, envelope, isOurs, makeMessage, makeControl, makeActivity, makeReaction, makeRedaction, makeInvite, makeAsk, verifyRecord, parseMentions } from './proto.js'
import { budget, addressedTo, replyDepth } from './turns.js'
import { windowOf } from './feed-window.js'
import { RoomSearch } from './search.js'
import { imageSize } from './image-size.js'
import { KEEP_AT_ONCE, KEEP_SOON, SOURCES, SOURCES_EVERY, SOURCES_MOST, SOURCE_AGAIN, SOURCE_SETTLE, fileAttachments, isInside, isSource, placedNames, sourceRel, waitsForTouch, walkSources, wantedFiles } from './file-keep.js'
import { cleanGrantRule, describeRule } from './grants.js'
import { oldRoomCode } from './old-room-code.js'
import { askUntilArrived, announceToAll } from './space-ask.js'
import { answered, downloadAsking } from './file-ask.js'
import { HEARD_SETTLE, STAMP_EVERY, heldBy, noHolderReason, noteHolders, readHolders } from './file-holders.js'
import { FOUND_EVERY, findAgain } from './file-found.js'
import { recordUpTo, sendToOne } from './space-tell.js'
import { MovedState, chainFileOf, leftBehindOf, makeLeftBehind, readBefore, verifyLeftBehind, verifyTakeover } from './account-move.js'
import { DEVICE_PLAIN, DEVICE_SIGNS, DEVICE_WIDE, deviceChildRefusal, isDeviceLabel, isTopKey, signsAgents } from './device-signs.js'

export { DEVICE_PLAIN, DEVICE_WIDE }

// record kinds the chat feed never shows as lines of their own (reactions and removals are applied to the
// messages they point at; invites are addressed to one device)
export const FEED_SKIP = ['react', 'redact', 'invite']
// controls only the owner's own keys may write (see #admits); 'close' ends the room for everyone; 'propose' and
// 'resolve' are one of the owner's devices asking for something only the device with the room's key may do
// The rKey rules a room's member list is written in. rKey's rules 3 (2027-01-01) added a key suite and the
// statements of account trees (moved, adopt); a room list uses none of them, so a device on rules 2 follows every
// room this version writes, and is not listed as older (olderDevices). Presence still says the rules this code knows.
export const ROOM_RULES = 2
// A room of the new model keeps its space's statements here (docs/rooms-on-spaces.md)
export const SPACE_FILE = 'space.json'
export const ACCOUNT_GATED = ['project', 'home', 'seat', 'auto', 'watch', 'close', 'answer', 'grant', 'propose', 'resolve', 'allow', 'device-out', 'takeover', 'adopt', 'adopted', 'agent-ask']
// The two ways a device leaves the owner's account: the owner takes it out, or it signs out by itself (and the
// device that holds the account key writes that down). In the record both are the root's plain removal of the
// owner's person on that device, so both are undone by a new sign-in and by nothing else; which of the two it was
// is remembered by the device that made the cut and by the device that left (docs/how-a-device-signs-in.md,
// "Leaving an account"). rKey knows three reasons for a removal and these add none.
export const DEVICE_REMOVED = 'removed'
export const SIGNED_OUT = 'signed out'
// telling a device that is out (Room.#tellOut): at most once per removal in this long, and said again after these waits
const TELL_OUT_EVERY = 30_000
const TELL_OUT_AGAIN = [5_000, 25_000]
// what a device may propose (docs/removing-and-deleting.md)
export const PROPOSALS = ['delete']
const PROPOSAL_TTL = 30 * 86_400_000

const edRef = (hex) => `ed25519:${hex}`
const PRESENCE_EVERY = 20_000
const PRESENCE_STALE = 60_000
const DEBUG = !!process.env.RKEYCHAT_DEBUG
const SYNC_EVERY = 60_000
const MIMES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', pdf: 'application/pdf', md: 'text/markdown', txt: 'text/plain', json: 'application/json', js: 'text/javascript', mjs: 'text/javascript', html: 'text/html', css: 'text/css', zip: 'application/zip' }
export const mimeOf = (name) => MIMES[extname(String(name)).slice(1).toLowerCase()] ?? 'application/octet-stream'
export const TURN_WINDOW = 45_000 // how long the next agent in line waits before taking an unclaimed turn
export const MAX_BLOB = 8 * 1024 * 1024 // one pearcore message; ~40 min of voice
const FILE_LIMIT = 60 * 60_000 // the most a fetch may take
const FILE_STALL = 90_000 // a fetch with nothing arriving for this long is given up and said so
const SAME_BYTES_MOST = 32 * 1024 ** 2 // two files of one name and size are compared byte for byte up to this size
const OWN_COPY_MOST = 1024 ** 3 // a shared file bigger than this is copied only where the disk can clone it
// Are these two files the same bytes? Past SAME_BYTES_MOST the same size is taken for it.
const sameFile = (a, b, size) => {
  try {
    const st = fsSync.statSync(a)
    if (!st.isFile() || st.size !== (size ?? fsSync.statSync(b).size)) return false
    return st.size > SAME_BYTES_MOST || fsSync.readFileSync(a).equals(fsSync.readFileSync(b))
  } catch { return false }
}
const FILE_LIST_WAIT = 20_000 // how long a fetch waits for the space's listing to show the file
// file-holders.js: how long a device is here before its word is in, and how far the disk may be behind. A practice
// proof names shorter ones (scripts/proof-file-nobody.mjs), as it does for the sign-in's wait.
const HOLDERS_SETTLE = Number(process.env.RKEYCHAT_HOLDERS_SETTLE_MS) || HEARD_SETTLE
const HOLDERS_EVERY = Number(process.env.RKEYCHAT_HOLDERS_EVERY_MS) || STAMP_EVERY
const RECENT = 48 * 3600_000 // history sync compares ids within this window
const ACT_RECENT = 6 * 3600_000 // ...and steps within this one
const ACT_BATCH = 400 // the newest steps a catch-up carries
const SIGN_ASK_EVERY = 30_000 // a computer asks for the right to sign its agents in at most this often
const SIGN_OFFER_LIFE = 60_000 // the account's half of that, kept for so long and never sent
const SIGN_NO_LASTS = 5 * 60_000 // a no from the account stands for so long before the computer asks again

// Where a file shared at chat/<name> is offered a second time, by a device that holds another version at that
// path too (Room.untangleFiles): a path made of the file's own hash, so it can hold nothing else.
const ownPathOf = (att) => { const m = /^\/chat\/([^/]+)$/.exec(att?.path ?? ''); return m && att.hash ? `/chat/~${String(att.hash).slice(0, 8)}/${m[1]}` : null }
export class Room extends EventEmitter {
  constructor ({ core, store, room, device, root = null, participants = {}, downloads = null, signers = null, book = null }) {
    super()
    // A room of the new model (docs/rooms-on-spaces.md): who is in is the space's statements and the account trees in
    // `book`, not a chain of its own. Fixed when the room is made; nothing turns one kind into the other.
    this.book = room.model === 'space' ? book : null
    if (room.model === 'space' && !book) throw new Error('a room of the new model needs the account book')
    // on the device with the account's key: whether a computer of the account may sign its agents in (Guy's switch,
    // per computer, in Settings). (ref, name) => boolean; none: every computer may
    this.maySign = typeof signers === 'function' ? signers : () => true
    this.signOffers = new Map() // device ref -> { rev, at }: the owner's half of giving a computer the right to sign
    this.signAsked = 0 // when this device last asked for that right
    this.signNo = 0 // when the account's device last said no
    // this device's rule for what comes down by itself (file-keep.js downloadRule); none: everything
    this.downloadRule = typeof downloads === 'function' ? downloads : () => null
    this.core = core
    this.store = store
    this.cfg = room // { name, topic, sharelink, root }
    this.device = device // rKey signer for this machine's pearcore key
    this.rootSigner = root // only on the owner device
    // name -> { signer, previous?, role, bridge?, account? }. In a room that hasn't
    // enrolled a re-minted session key yet, the previous key keeps signing.
    this.local = new Proxy(participants, {
      get: (t, name) => {
        const p = t[name]
        if (!p || typeof name !== 'string' || !p.previous) return p
        const s = this.state
        if (!s || s.isActive(p.signer.ref) || !s.isActive(p.previous.ref)) return p
        return { ...p, signer: p.previous }
      }
    })
    this.pending = store.readJSON('pending.json', [])
    this.presence = new Map() // deviceRef -> { ts, participants: [{ name, state }] }
    this.agentState = new Map() // name -> 'idle' | 'thinking' | ...
    this.agentConv = new Map() // name -> the conversation its current/last turn was in
    // name -> Set of record ids it chose not to answer; kept on disk so a restart doesn't re-offer them
    this.passed = new Map(Object.entries(store.readJSON('passed.json', {})).map(([n, ids]) => [n, new Set(ids)]))
    this.fetching = new Map()
    this.fileFailures = new Map() // hash → { n, at }: downloads the room started on its own that failed (file-keep.js)
    this.keeping = 0 // downloads the room is running on its own right now // root -> in-flight fetch
    // which devices hold which file, as far as this device was told: kept between starts, because pearcore's own
    // list is what was said since this start and cannot tell "its device is off" from "no device has it"
    // (file-holders.js, 2026-12-30)
    this.holders = readHolders(store.readJSON('file-holders.json', null))
    this.hereSince = new Map() // device key -> since when it is connected, this run
    this.foundTried = new Map() // file-found.js: the files of the folder already compared with a missing one
    this.foundAt = 0; this.foundFor = ''
    // A project whose account moved to a new key (account-move.js) keeps the member lists it moved from, oldest
    // first, each one frozen at the entry its takeover names. They are read; nothing is written past that entry.
    this.before = []
    const befores = Array.isArray(room.before) ? room.before : []
    befores.forEach((b, i) => {
      try {
        const ok = readBefore(b, befores[i + 1]?.root ?? room.root)
        if (ok.statement.room !== room.topic) throw new Error('its statement names another project')
        const kept = store.readJSON(chainFileOf(room, ok.root), null)
        const row = { ...ok, chain: null, retired: new Set(ok.statement.retire), at: ok.statement.ts, onDisk: kept?.length ?? 0 }
        if (kept) this.#takeOld(row, kept, chainFileOf(room, ok.root))
        this.before.push(row)
      } catch (err) { console.error(`[account] ${room.name}: a member list this project moved from cannot be used here (${err.message})`) }
    })
    if (this.book) {
      // its statements, kept in its own folder; the trees they name are in the book
      this.book.directory.addStatements(this.spaceTopic, room.creator, store.readJSON(SPACE_FILE, []))
      this.book.on('changed', () => this.emit('changed'))
    }
    const entries = this.book ? null : store.readJSON(chainFileOf(room, room.root), null)
    // a list this device checked and sealed is not checked again at every start (list-seal.js, 2026-12-30)
    this.chain = entries ? openKept(store, chainFileOf(room, room.root), entries) : null
    this.#tidyPending()
    // what this device was told about a move of the account, and what its person answered. Kept, never deleted.
    this.moves = store.readJSON('move.json', [])
    // the owner's statements that keys of the lists before stay behind (account-move.js, "leave behind")
    this.leftBehind = store.readJSON('left-behind.json', [])
  }

  get isOwner () { return !!this.rootSigner }
  // A room of the new model (docs/rooms-on-spaces.md)
  get spaceModel () { return !!this.book }

  // A way of changing members that is not yet written for a room of the new model refuses in words, never half works
  // (docs/rooms-on-spaces.md, point 3).
  #oldModelOnly (what) { if (this.book) throw new Error(`${what}: not yet in a room of the new model`) }

  // ---------- the new model: the space's statements ----------

  /** The space's statements this device holds. */
  spaceStatements () { return this.book?.directory.spaces.get(this.spaceTopic)?.all() ?? [] }

  /** Take statements and trees (from a peer, or signed here); keep what is new. @returns whether anything changed */
  takeSpace ({ statements = [], accounts = [] } = {}) {
    if (!this.book) return false
    let changed = false
    for (const entries of Array.isArray(accounts) ? accounts : []) {
      try { if (this.book.take(entries)) changed = true } catch (err) { if (DEBUG) console.error(`[${this.cfg.name}] a tree that does not check (${err.message})`) }
    }
    const n = this.book.directory.addStatements(this.spaceTopic, this.cfg.creator, Array.isArray(statements) ? statements : [])
    if (n) { this.store.writeJSON(SPACE_FILE, this.spaceStatements()); changed = true }
    if (changed) { this.#syncWhitelist().catch(() => {}); this.emit('changed') }
    return changed
  }

  /** Sign a statement of this space with this device's key (its account must be the owner or an admin for it to count). */
  async #signStatement (make, body) {
    const st = await make(this.device, { topic: this.spaceTopic, ...body })
    this.takeSpace({ statements: [st] })
    await this.#sendSpace()
    return st
  }

  async #sendSpace (on = null) {
    if (!this.book) return false
    const msg = laneMessage({ topic: this.spaceTopic, creator: this.cfg.creator, statements: this.spaceStatements(), accounts: this.book.treesFor(this.spaceTopic) })
    const space = await this.space(on ?? this.spaceTopic)
    if (!space) return false
    try { await this.core.messages.send(space, msg); return true } catch { return false }
  }

  /** The grant in force for an account here, if any. */
  grantOf (account) { return this.book?.directory.spaces.get(this.spaceTopic)?.state().grants.get(account) ?? null }
  // The project's own id: what its records name, where its store is. It never changes, whatever key the account has.
  get topic () { return this.cfg.topic }
  // The pearcore space the project is carried in now. After a move it is a new one (only the device that made a
  // space can change who reads it, and the device that made the first one is the one that was lost).
  get spaceTopic () { return this.cfg.space ?? this.cfg.topic }
  // ...and every space it is heard in: the one of now, then the ones from before a move.
  get topics () { return [this.spaceTopic, ...this.before.map((b) => b.space)] }

  // ---------- lifecycle ----------

  async start () {
    const { emitter } = this.core
    const ours = (topics) => Array.isArray(topics) && topics.some((t) => this.topics.includes(t))
    // a device connected, or said what it holds: files that had nobody to ask may have somebody now
    const met = (key) => { this.#hello(); this.announceFiles(); this.keepFilesSoon(); this.reofferFilesSoon(); this.#tellOut(key); this.#seen(); this.noteHoldersSoon() }
    // kept, so stop() can take them off again: a project whose account moved is closed and opened again in place
    this.onCore = {
      SpaceMessage: (e) => this.#onSpaceMessage(e).catch((err) => this.emit('error', err)),
      Connection: ({ topics, publicKey }) => { if (ours(topics)) met(publicKey) },
      SpaceHashList: ({ topics, message }) => { if (ours(topics)) met(message?.publicKey) },
      // a device said which files it holds. A file's message can arrive before that word does; the look that the
      // message started then finds nobody to ask, and nothing looked again until some device connected (found
      // 2026-12-11 in the practice proof of the account move: a file waited 90 s for the next device to sign in)
      SpaceFileEvent: ({ message }) => { if (message?.topic === this.spaceTopic) this.keepFilesSoon(KEEP_SOON / 3) },
      SpaceSync: () => this.#hello()
    }
    for (const [name, fn] of Object.entries(this.onCore)) emitter.on(name, fn)
    if (DEBUG) {
      emitter.on('Reject', (ctx) => console.error('[pearcore reject]', String(ctx?.fromPublicKey ?? '').slice(0, 8), String(ctx?.message?.topic ?? '').slice(0, 8), String(ctx?.reason ?? '').slice(0, 120)))
      const mm = this.core.managers.message
      if (!mm.__rkcTraced) {
        mm.__rkcTraced = true
        const orig = mm.handleIncomingMessage.bind(mm)
        mm.handleIncomingMessage = async (sock, data, info) => {
          try {
            const m = JSON.parse(Buffer.from(data).toString())
            console.error('[pearcore in]', m.type, Buffer.from(info.publicKey).toString('hex').slice(0, 8), `${data.length}B`)
            if (process.env.RKEYCHAT_CAPTURE && m.type === 'SpaceMessage') {
              const { writeFileSync, mkdirSync } = await import('node:fs')
              mkdirSync(process.env.RKEYCHAT_CAPTURE, { recursive: true })
              writeFileSync(`${process.env.RKEYCHAT_CAPTURE}/${Date.now()}-${data.length}.json`, Buffer.from(data))
            }
          } catch {}
          return orig(sock, data, info)
        }
      }
    }
    this.timer = setInterval(() => { this.#healSockets(); this.#sendPresence(); this.#deafCheck() }, PRESENCE_EVERY)
    this.timer.unref()
    // anti-entropy: even if a live message is lost, everything converges
    this.syncTimer = setInterval(() => this.#hello(), SYNC_EVERY)
    this.syncTimer.unref()
    // who may read the space follows the record. Only the device that made a space may change it (pearcore): the
    // owner's, or, for a project that began as a draft on a computer, that computer (2026-12-13)
    await this.#syncWhitelist().catch((err) => console.error(`[${this.cfg.name}] who may read this project could not be written (${err.message})`))
    this.applyRename()
    this.startedAt = Date.now()
    this.#hello()
    this.keepFilesSoon(KEEP_SOON * 3)
    this.reofferFilesSoon(KEEP_SOON * 3)
    // a project: its sources folder is looked at now and then, whatever the folder's own watch says (scanSources).
    // The timer runs for every room, because a room is given its folder after it has started; with no folder
    // there is nothing to look at and it does nothing
    this.sourcesEvery = setInterval(() => this.scanSourcesSoon(), SOURCES_EVERY); this.sourcesEvery.unref?.()
    // a room that was joined and whose rules have not arrived asks for them again by itself, until they are there
    // (space-ask.js). A room that has them, which is every room but one just joined, stops at the first look
    this.asking = askUntilArrived({
      has: () => this.space(),
      announce: () => announceToAll(this.core),
      onAsk: (n, heard) => console.error(`[${this.cfg.name}] its rules have not arrived: asked again (${n}), on ${heard} connection${heard === 1 ? '' : 's'}`),
      onArrived: (n) => { if (n) { console.error(`[${this.cfg.name}] its rules arrived after asking ${n} time${n === 1 ? '' : 's'}`); this.#hello() } }
    })
  }

  stop () {
    for (const [name, fn] of Object.entries(this.onCore ?? {})) this.core.emitter.removeListener?.(name, fn)
    this.onCore = null
    clearTimeout(this.helloTimer); clearTimeout(this.reofferTimer); clearTimeout(this.holdersTimer)
    this.#stop()
  }

  #stop () { this.asking?.stop(); clearInterval(this.timer); clearInterval(this.syncTimer); clearTimeout(this.keepTimer); clearInterval(this.sourcesEvery); clearTimeout(this.sourcesTimer); try { this.sourcesWatch?.close() } catch {} this.sourcesWatch = null; this.stopped = true; this._search?.close() }

  // this room's message search (search.js); its index opens on the first search, not at startup
  get search () { return (this._search ??= new RoomSearch(this)) }

  // Search results as the page shows them: newest first, with who wrote each.
  find (q, opts) {
    return this.search.find(q, opts).map((r) => { const rec = this.store.get(r.id); return { ...r, name: this.view(rec).name, conv: this.store.convOf(rec) } })
  }

  async space (topic = this.spaceTopic) {
    const list = await this.core.space.list()
    return list.find((s) => s.isSync && s.topicHash === topic) ?? null
  }

  // Where a message goes. A project whose account moved is heard in two places for a while: the space the move
  // made, and the one from before, where the devices and people that have not followed still are (#oldNeeded).
  // `on`: that one space only (an answer goes back where the question came from). Says whether it went out on the
  // space of now (or on `on`).
  async #send (type, body, { on = null } = {}) {
    const env = envelope(type, body)
    const to = async (topic, must) => {
      const space = await this.space(topic)
      if (!space) return false // not admitted yet
      try { await this.core.messages.send(space, env); return true } catch (err) { if (must) throw err; return false }
    }
    if (on) return to(on, false)
    const sent = await to(this.spaceTopic, true)
    if (DEBUG) console.error('[tx]', type, sent ? '' : '(no space)')
    if (this.before.length && this.#oldNeeded()) for (const b of this.before) await to(b.space, false)
    return sent
  }

  // Is somebody still only on a list this project moved from? A device of that list that the move did not retire
  // and that the list of now does not hold: it was off, its person has not answered yet, or it is another person's.
  #oldNeeded () {
    const mark = `${this.chain?.entries.length ?? 0}:${this.pending.length}:${this.before.map((b) => b.chain?.entries.length ?? 0).join(',')}`
    if (this.oldNeededAt === mark) return this.oldNeededIs
    const s = this.state
    let yes = false
    for (const b of this.before) {
      for (const m of b.chain?.state.members() ?? []) {
        if (m.depth === 0 || m.status !== 'active' || !m.label?.startsWith('device:') || b.retired.has(m.ref) || this.#left().has(m.ref) || m.ref === this.device.ref) continue
        if (!s?.isActive(m.ref)) { yes = true; break }
      }
      if (yes) break
    }
    this.oldNeededAt = mark
    this.oldNeededIs = yes
    return yes
  }

  // An old list, as this device holds it: only up to the entry the takeover names, and only when it is that list.
  // Returns whether the row's list grew.
  // `keptIn`: the file it was read from, at a start (its seal lies beside it: list-seal.js); else it was heard.
  #takeOld (row, entries, keptIn = null) {
    const place = keptIn ? 'disk' : 'heard'
    const upTo = entries.slice(0, row.statement.from.seq + 1)
    let chain = row.chain
    let grew = false
    if (!chain) {
      chain = keptIn ? openKept(this.store, keptIn, upTo) : checkedList(place, upTo.length, () => new Chain(upTo))
      if (chain.root !== row.root) throw new Error('the list kept for it is another one')
      grew = true
    } else {
      grew = checkedList(place, upTo.length, () => { if (OLD_LISTS) { try { new Chain(upTo) } catch {} } return chain.merge(upTo) }).result === 'advanced'
    }
    // the takeover names the entry it starts from: a list that has another entry in that place is not the one
    if (chain.seq === row.statement.from.seq && chain.head !== row.statement.from.head) throw new Error('the list kept for it does not end where the takeover says')
    row.chain = chain
    return grew
  }

  #hello () {
    clearTimeout(this.helloTimer)
    this.helloTimer = setTimeout(async () => {
      if (this.stopped) return
      helloSaid(this.before.filter((b) => b.chain).length + (this.chain ? 1 : 0))
      // the lists this project moved from go first: what was said under them is judged by them
      for (const b of this.before) if (b.chain) await this.#send('chain', { entries: b.chain.toJSON(), pending: [] })
      if (this.chain) await this.#send('chain', { entries: this.chain.toJSON(), pending: this.pending })
      if (this.book) await this.#sendSpace()
      if (this.leftBehind.length) await this.#send('left-behind', { statements: this.leftBehind })
      // this device's person said yes to a move: it asks to come along until the new list holds it
      const follow = await this.#followBody().catch((err) => { console.error(`[account] ${this.cfg.name}: could not ask to follow (${err.message})`); return null })
      if (follow) await this.#send('follow', follow)
      const since = Date.now() - RECENT
      // steps too (agent activity): a device that was away sees that an agent took its message and how far it got,
      // not only the answer at the end (2026-11-29: Leaf Note worked 15 minutes and the phone saw nothing)
      const actSince = Date.now() - ACT_RECENT
      await this.#send('hist-req', { since: Math.min(since, this.store.lastTs), have: this.store.since(since, Infinity).map((r) => r.id), actSince, actHave: this.store.activity.filter((r) => r.ts > actSince).map((r) => r.id) })
      await this.#sendPresence()
    }, 300)
  }

  // A device that was taken out while it was off comes back still listing this project: it is off the read list,
  // so nothing reached it, the record that says it is out included (space-tell.js). When such a device says it
  // holds this project, a device still in it sends it the record up to the statement that took it out, and
  // nothing written after.
  #tellOut (peerKey, again = 0) {
    const key = typeof peerKey === 'string' ? peerKey : peerKey ? Buffer.from(peerKey).toString('hex') : null
    if (!key || !this.chain || this.stopped) return
    const ref = edRef(key)
    const s = this.state
    if (!s?.can(this.device.ref, SCOPES.host) || s.isActive(ref)) return
    const members = this.members()
    const d = members.find((m) => m.ref === ref && m.label?.startsWith('device:'))
    if (!d) return // never a device of this project
    const dev = d.label.slice(7)
    const entries = recordUpTo(this.chain.toJSON(), [ref, ...members.filter((m) => m.device === dev).map((m) => m.ref)])
    if (!entries.length) return
    // Once per removal and half a minute: the mark is the length of what was told, so a device let back in and
    // removed again a moment later is told again at once, and it is written only when something was really sent.
    const told = (this.toldOut ??= new Map())
    const last = told.get(key)
    if (!again && last && last.n === entries.length && Date.now() - last.at < TELL_OUT_EVERY) return
    if (last?.busy) return
    told.set(key, { ...last, busy: true })
    this.space()
      .then((space) => sendToOne(this.core, space, envelope('chain', { entries, pending: [] }), key))
      .then((n) => {
        if (!n) { told.set(key, { ...last, busy: false }); return }
        told.set(key, { at: Date.now(), n: entries.length })
        if (!again) console.error(`[${this.cfg.name}] ${dev} is no longer in this project and still listed it: told it so`)
        // A device that has just started connects before its projects listen: what is said in that moment is
        // heard by nobody. So it is said again, twice, while that device is still connected and still out.
        if (again < TELL_OUT_AGAIN.length) { const t = setTimeout(() => this.#tellOut(key, again + 1), TELL_OUT_AGAIN[again]); t.unref?.() }
      })
      .catch(() => { told.set(key, { ...last, busy: false }) })
  }

  connections () {
    const swarm = this.core.managers.connection.swarmInstance
    if (!swarm || !this.state) return 0
    let n = 0
    const s = this.trust
    for (const c of swarm.connections) {
      if (c.destroyed || !c.remotePublicKey) continue
      if (s.can(edRef(Buffer.from(c.remotePublicKey).toString('hex')), SCOPES.host)) n++
    }
    return n
  }

  // A daemon can come up looking healthy and never hear the room again (seen
  // on the Mini: 17 minutes of silence after a peer restarted). If others are
  // expected but nothing has arrived for a while and we hold no connections,
  // refresh discovery so Hyperswarm looks for them again.
  #deafCheck () {
    const others = this.members().some((m) => m.status === 'active' && m.scope.includes(SCOPES.host) && m.ref !== this.device.ref)
    if (!others) return
    const quiet = Date.now() - (this.lastRx ?? this.startedAt ?? 0)
    if (quiet < 3 * PRESENCE_STALE || this.connections() > 0) return
    if (this.lastRefresh && Date.now() - this.lastRefresh < 2 * PRESENCE_STALE) return
    this.lastRefresh = Date.now()
    console.error(`[${this.cfg.name}] no traffic for ${Math.round(quiet / 1000)}s and no connections: refreshing discovery`)
    try {
      const cm = this.core.managers.connection
      const d = cm.discoveryMap?.[this.spaceTopic]
      if (d?.refresh) d.refresh({ server: true, client: true }).catch(() => {})
      else cm.join(this.spaceTopic).catch?.(() => {})
    } catch (err) { console.error('[deaf-check]', err.message) }
  }

  // Workaround for a pearcore bug: its SocketManager keeps one socket per peer,
  // and when Hyperswarm dedupes a double connection the record can be dropped
  // while the surviving connection stays open — pearcore then silently skips
  // that peer on send. Re-register live connections from known room devices.
  #healSockets () {
    const swarm = this.core.managers.connection.swarmInstance
    const sockets = this.core.managers.sockets
    if (!swarm || !this.state) return
    for (const conn of swarm.connections) {
      if (conn.destroyed || !conn.remotePublicKey) continue
      const key = Buffer.from(conn.remotePublicKey).toString('hex')
      const rec = sockets.peers.get(key)
      // healthy: the record points at this live connection (or another live one)
      if (rec && (rec.socket === conn || !rec.socket?.destroyed)) continue
      if (!this.trust.can(edRef(key), SCOPES.host)) continue
      if (DEBUG) console.error('[heal] re-registering orphaned socket for', key.slice(0, 8))
      sockets.addSocket(conn, key, [this.spaceTopic])
      this.#hello()
    }
  }

  // ---------- membership ----------

  // The list of now: the record and what is pending on it. Worked out once per change, never per question: every
  // pending statement is checked again when it is applied, signatures and all, and that is slow in plain JavaScript.
  // A computer with 36 statements pending in three projects asked this thousands of times a pass and answered nothing
  // else for half an hour (2026-12-13). Nobody changes the list it hands out; a change makes a new one.
  get state () {
    if (this.book) {
      const m = this.spaceMemo
      if (m && m.v === this.book.version && m.n === this.spaceStatements().length) return m.state
      const state = spaceState(this.book.directory, this.spaceTopic)
      this.spaceMemo = { v: this.book.version, n: this.spaceStatements().length, state }
      return state
    }
    const c = this.chain
    if (!c) return null
    const m = this.stateMemo
    if (m && m.chain === c && m.head === c.head && m.n === c.entries.length && m.pending === this.pending && m.p === this.pending.length) return m.state
    const state = c.view(this.pending).state
    this.stateMemo = { chain: c, head: c.head, n: c.entries.length, pending: this.pending, p: this.pending.length, state }
    return state
  }

  /** Take back statements this device signed that are still pending and that `wrong(op)` says should never have been
   *  made (they were never in the record). Returns how many went. */
  dropPending (wrong) {
    const keep = this.pending.filter((op) => !wrong(op))
    const gone = this.pending.length - keep.length
    if (!gone) return 0
    this.pending = keep
    this.store.writeJSON('pending.json', this.pending)
    this.emit('chain')
    return gone
  }

  // Whom this device believes when it READS: the list of now, and behind it the lists the project moved from
  // (account-move.js). Everything that writes the list goes on using `state`, the list of now alone.
  get trust () {
    const s = this.state
    if (!this.before.length) return s
    return new MovedState(s, this.before.map((b) => ({ state: b.chain?.state ?? null, at: b.at, retired: b.retired })), this.#left())
  }

  // The keys of the lists before that the owner left behind after the move: Map ref -> { ts, by }.
  #left () {
    const mark = `${this.leftBehind.length}:${this.cfg.root}`
    if (this.leftAt !== mark) { this.leftAt = mark; this.leftIs = leftBehindOf(this.leftBehind, { room: this.topic, root: this.cfg.root }) }
    return this.leftIs
  }

  /** The keys of a person or agent that is here only on a list this project moved from (it has not followed). */
  #waitingKeys (name) {
    if (!this.before.length) return []
    return this.membersAll().filter((m) => m.waiting && m.name === name && !isDeviceLabel(m.label)).map((m) => m.ref)
  }

  /** The owner leaves keys of the lists before behind (`on`), or takes that back. Signed, kept, sent to everyone. */
  async leaveBehind (keys, on = true) {
    this.#oldModelOnly('leaving keys behind after a move')
    if (!this.isOwner) throw new Error('only the room owner can remove others')
    const st = await makeLeftBehind(this.rootSigner, { room: this.topic, keys, on })
    this.#takeLeftBehind([st])
    await this.#send('left-behind', { statements: [st] })
    return st
  }

  // Statements from the owner, from this device or another: kept when they hold and are new.
  #takeLeftBehind (list) {
    const have = new Set(this.leftBehind.map((x) => x.sig))
    const fresh = (Array.isArray(list) ? list : []).slice(0, 200).filter((st) => st && !have.has(st.sig) && verifyLeftBehind(st, { room: this.topic, root: this.cfg.root }))
    if (!fresh.length) return 0
    this.leftBehind = [...this.leftBehind, ...fresh]
    this.store.writeJSON('left-behind.json', this.leftBehind)
    this.oldNeededAt = null
    this.emit('chain')
    this.emit('changed')
    return fresh.length
  }

  // The members of every list of this project: in a project that moved, the ones that have not followed yet are
  // marked `waiting`, and the keys the move left behind `retired`.
  membersAll () {
    if (!this.before.length) return this.members()
    return this.trust.members().filter((m) => m.depth > 0).map((m) => ({ ...m, name: nameOf(m.label), device: deviceOf(m.label) }))
  }

  members () {
    const s = this.state
    if (!s) return []
    return s.members().filter((m) => m.depth > 0).map((m) => ({ ...m, name: nameOf(m.label), device: deviceOf(m.label) }))
  }

  participantsList () {
    const now = Date.now()
    const online = new Set()
    for (const p of this.presence.values()) {
      if (now - p.ts < PRESENCE_STALE) p.participants.forEach((x) => online.add(x.name))
    }
    Object.keys(this.local).forEach((n) => online.add(n))
    // one row per account: its root and its device/session keys share a name
    const byName = new Map()
    for (const m of this.membersAll()) {
      // a device key that signs its agents in carries `chat` to give it; it is a computer, never a row of its own
      if (!m.scope.includes(SCOPES.chat) || isDeviceLabel(m.label)) continue
      const row = byName.get(m.name) ?? { name: m.name, ref: m.ref, status: 'revoked', role: m.scope.includes(SCOPES.admin) ? 'human' : 'agent', keys: [], devices: [], local: !!this.local[m.name], online: online.has(m.name), state: this.#stateOf(m.name), busy: this.#recentActivity(m.name) }
      row.keys.push({ ref: m.ref, device: m.device, status: m.status, reason: m.reason, parent: m.parent, account: !m.device && m.scope.includes('delegate'), revokedBy: m.revokedBy, revokedAt: m.revokedAt, ...(m.waiting ? { waiting: true } : {}), ...(m.retired ? { retired: true } : {}) })
      if (m.status === 'active') { row.status = 'active'; if (m.device && !row.devices.includes(m.device)) row.devices.push(m.device) }
      if (!m.device) row.ref = m.ref // the account root, if there is one
      byName.set(m.name, row)
    }
    // An account whose every key on a device is gone is not here: that is what leaving leaves behind (a person
    // who leaves takes their own keys out; the account the owner enrolled stays on record for their return).
    for (const row of byName.values()) {
      if (row.status === 'active' && row.keys.some((k) => k.account) && !row.keys.some((k) => k.status === 'active' && !k.account)) row.status = 'revoked'
    }
    return [...byName.values()]
  }

  // The people who are no longer in this room, one row per name: put out by the owner ('removed'), gone by their
  // own act ('left'), or a key marked stolen ('compromised'). The owner puts a removed one back with addBack; a
  // row a person does not want to see any more is hidden on this device (hideGone), and stays removed.
  gone () {
    const hidden = new Set(this.store.readJSON('hidden-members.json', []))
    const out = []
    for (const p of this.participantsList()) {
      if (p.status === 'active') continue
      const cut = p.keys.filter((k) => k.revokedBy) // the keys that were cut off themselves (not the ones under them)
      if (!cut.length) continue
      const how = cut.some((k) => k.reason === 'compromised') ? 'compromised' : cut.some((k) => k.revokedBy !== k.ref) ? 'removed' : 'left'
      out.push({ name: p.name, role: p.role, ref: p.ref, how, at: Math.max(...cut.map((k) => k.revokedAt ?? 0)), keys: p.keys.map((k) => k.ref), hidden: p.keys.every((k) => hidden.has(k.ref)) })
    }
    return out.sort((a, b) => b.at - a.at)
  }

  /** Hide a gone person from this device's lists (or show them again). Nothing about the room changes. */
  hideGone (name, hide = true) {
    const row = this.gone().find((g) => g.name === name)
    if (!row) throw new Error(`${name} is not in the removed list of this room`)
    const hidden = new Set(this.store.readJSON('hidden-members.json', []))
    for (const ref of row.keys) hide ? hidden.add(ref) : hidden.delete(ref)
    this.store.writeJSON('hidden-members.json', [...hidden])
    this.emit('changed')
    return { name, hidden: hide }
  }

  // Devices in this room that have not said they know the member rules this version writes (ROOM_RULES). A device
  // on older rules stops following who is in the room at the first statement it does not know, until it updates.
  olderDevices () {
    const known = this.store.readJSON('device-rules.json', {})
    return this.members()
      .filter((m) => m.status === 'active' && m.label?.startsWith('device:') && m.ref !== this.device.ref && !((known[m.ref] ?? 0) >= ROOM_RULES))
      .map((m) => m.label.slice(7))
  }

  // The seats as their hosts last described them: the newest `applied` 'seat' control per agent. This is how a
  // device that hosts no seat (a phone) knows a bot's mode, model and provider, and which providers its host has.
  // Only active agents count; a stale control for a seat that left the room is dropped.
  seatsFromLog () {
    const active = new Set(this.participantsList().filter((p) => p.role === 'agent' && p.status === 'active').map((p) => p.name))
    const out = new Map()
    for (const r of this.store.ordered) {
      if (r.kind !== 'control' || r.action !== 'seat' || !r.agent || !r.seat?.applied || !active.has(r.agent)) continue
      const s = r.seat
      out.set(r.agent, { name: r.agent, bridge: 'claude', via: s.via ?? 'acp', dir: s.dir ?? null, permissionMode: s.permissionMode ?? 'acceptEdits', auto: s.permissionMode === 'auto' ? (s.auto ?? null) : null, model: s.model ?? null, provider: s.provider ?? null, askMinutes: s.askMinutes ?? null, providers: s.providers ?? [], remote: true, ts: r.ts })
    }
    return [...out.values()]
  }

  // The room's cap on Auto: the newest 'auto' control (account-gated) as { minutes, turns }, or null when there is
  // none or both were emptied. A seat's own grant is clamped to it by its host (src/seat-settings.js autoState).
  autoCap () {
    let cap = null
    for (const r of this.store.ordered) {
      if (r.kind !== 'control' || r.action !== 'auto') continue
      const a = r.auto ?? {}
      cap = a.minutes == null && a.turns == null ? null : { minutes: a.minutes ?? null, turns: a.turns ?? null }
    }
    return cap
  }

  #stateOf (name) { return this.agentState.get(name) ?? this.#remoteState(name) ?? 'idle' }

  // an agent that reported activity in the last while is working, even between turns
  #recentActivity (name) {
    const a = this.store.activity
    for (let i = a.length - 1; i >= 0 && i >= a.length - 200; i--) {
      if (a[i].ts < Date.now() - 90_000) return null
      if (this.view(a[i]).name === name) return a[i].text
    }
    return null
  }

  #remoteState (name) {
    for (const p of this.presence.values()) {
      const x = p.participants.find((y) => y.name === name)
      if (x) return x.state
    }
    return null
  }

  names () { return this.participantsList().filter((p) => p.status === 'active').map((p) => p.name) }

  // Decorate a verified record with who wrote it, per the current chain.
  view (rec) {
    const s = this.trust
    const node = s?.get(rec.author)
    const scope = node ? s.scopeOf(rec.author) : []
    // `name` becomes the author's display name, which collides with a rename
    // control's own `name` (the room's new one). Keep that where a reader can
    // still find it, or a rename renders as "guy · rename" and says nothing.
    const roomName = rec.kind === 'control' && rec.action === 'rename' ? rec.name : undefined
    // a move's record carries the way into the new space: that stays in the daemon, a reader gets the two keys
    const move = rec.move ? { move: { from: rec.move.statement?.from?.root, to: rec.move.statement?.to, at: rec.move.statement?.ts } } : {}
    return { ...rec, ...move, name: node ? nameOf(node.label) : rec.author.slice(0, 16), device: node ? deviceOf(node.label) : '', human: scope.includes(SCOPES.admin), conv: this.store.convOf(rec), ...(roomName ? { roomName } : {}) }
  }

  // What admins removed: message ids and blocked content hashes.
  blocked () {
    const ids = new Map(); const hashes = new Set()
    for (const r of this.store.ordered) {
      if (r.kind !== 'redact') continue
      if (r.target) ids.set(r.target, r)
      for (const h of r.hashes ?? []) hashes.add(h)
      for (const h of r.unblock ?? []) hashes.delete(h) // applied in order, so a later lift wins
    }
    return { ids, hashes }
  }

  // The room's log as agents and the budget read it. With `conv`, one conversation's: its messages plus the
  // room-wide controls (store.inConv). Without, everything, as before conversations existed.
  log (conv) {
    const { ids } = this.blocked()
    return (conv ? this.store.inConv(conv) : this.store.ordered).map((r) => this.#viewLogged(r, ids))
  }

  // One window of what the feed shows (see feed-window.js): { log, hasOlder, hasNewer }, or null when the
  // named message is not in this room. Decorates only the records it returns. With `conv`, that conversation's
  // feed; the notes that describe conversations and the app ('conv'/'app' controls) are never feed lines.
  page ({ before, after, around, limit, conv } = {}, skip = FEED_SKIP) {
    const all = conv ? this.store.inConv(conv) : this.store.ordered
    // a seat's settings are never a line of the conversation (the shell's inThread) and a host writes them into every
    // room: left in, a run of them filled whole pages and the history behind them looked empty (2026-12-15). The one
    // that is a line: an agent's arrival (`seat.arrived`, written once: "@name joined · Auto")
    const list = all.filter((r) => !skip.includes(r.kind) && !(r.kind === 'control' && (r.action === 'conv' || r.action === 'app' || r.action === 'source' || (r.action === 'seat' && !r.seat?.arrived))))
    const w = windowOf(list, { before, after, around, limit })
    if (!w) return null
    const { ids } = this.blocked()
    const hidden = this.hiddenMessages()
    return {
      log: list.slice(w.start, w.end).map((r) => {
        const v = this.decorate(this.#viewLogged(r, ids), ids)
        return hidden.has(r.id) ? { ...v, hidden: true } : v
      }),
      hasOlder: w.hasOlder,
      hasNewer: w.hasNewer,
    }
  }

  // Messages deleted "for me" (PearKit Chat/USING.md, the owner's answer 2026-12-16: two kinds): gone from this
  // device's conversation only. Nothing about the room changes and nobody else is told; the record stays in the log,
  // so a reply that quotes it still finds it. Kept in hidden-messages.json, beside hidden-members.json.
  hiddenMessages () {
    return new Set(this.store.readJSON('hidden-messages.json', []))
  }

  hideMessage (target, hide = true) {
    const msg = this.store.get(target)
    if (!msg || msg.kind !== 'msg') throw new Error('no such message')
    const hidden = this.hiddenMessages()
    hide ? hidden.add(target) : hidden.delete(target)
    this.store.writeJSON('hidden-messages.json', [...hidden])
    this.emit('changed')
    return { id: target, hidden: hide }
  }

  // ---------- conversations ----------

  // Every conversation of this room, from the signed 'conv' notes and the messages: the default one
  // (MAIN, "General" unless renamed) first, then the rest in the order they were made. Each:
  // { conv, title, created, archived, runtime, last, count, busy }. Archived ones are included, flagged. A deleted
  // one (a 'conv' note with `deleted`) is left out, with its messages: they stay in the log, nothing shows them.
  // `deleted: true` in the options lists those too, flagged (to undo one).
  conversations ({ deleted = false } = {}) {
    const out = new Map()
    const ensure = (conv, ts) => {
      let c = out.get(conv)
      if (!c) { c = { conv, title: conv === MAIN ? 'General' : 'New conversation', created: ts, archived: false, runtime: null, last: null, count: 0, busy: [] }; out.set(conv, c) }
      return c
    }
    ensure(MAIN, this.store.ordered[0]?.ts ?? Date.now())
    const { ids } = this.blocked()
    for (const r of this.store.ordered) {
      if (r.kind === 'control' && r.action === 'conv' && isConvId(r.conv)) {
        const c = ensure(r.conv, r.ts)
        if (r.text !== undefined && String(r.text).trim()) c.title = String(r.text).trim().slice(0, 120)
        if (r.archived !== undefined) c.archived = !!r.archived
        if (r.deleted !== undefined && r.conv !== MAIN) c.deleted = !!r.deleted
        if (r.runtime !== undefined) c.runtime = r.runtime
        continue
      }
      if (r.kind !== 'msg' || ids.has(r.id)) continue
      const c = ensure(this.store.convOf(r), r.ts)
      c.count++
      const v = this.view(r)
      c.last = { ts: r.ts, name: v.name, text: r.text || (r.att?.some((a) => a.kind === 'file') ? `File: ${r.att.find((a) => a.kind === 'file').name}` : r.att?.length ? 'Voice memo' : '') }
    }
    for (const [name, conv] of this.agentConv) if (out.has(conv) && this.agentState.get(name) === 'thinking') out.get(conv).busy.push(name)
    return deleted ? [...out.values()] : [...out.values()].filter((c) => !c.deleted)
  }

  conversation (conv) { return this.conversations().find((c) => c.conv === conv) ?? null }

  // Which app this room belongs to and what it is to that app, from the latest signed 'app' note:
  // { app, role, name, icon } or null. (PearDrive files the space under that app.)
  appInfo () {
    let a = null
    for (const r of this.store.ordered) {
      if (r.kind !== 'control' || r.action !== 'app' || !r.app) continue
      // each note carries what it says; what it leaves out stays as it was (an 'org' change does not forget the home)
      a = { app: r.app, role: APP_ROLES.includes(r.role) ? r.role : (a?.role ?? 'chat'), name: r.name ?? a?.name ?? this.cfg.name, home: r.home !== undefined ? r.home : (a?.home ?? null), org: r.org !== undefined ? r.org : (a?.org ?? null), request: r.request !== undefined ? r.request : (a?.request ?? null), follow: r.follow !== undefined ? !!r.follow : (a?.follow ?? false), starts: r.starts !== undefined ? r.starts : (a?.starts ?? null), ...(r.icon ? { icon: r.icon } : a?.icon ? { icon: a.icon } : {}) }
    }
    return a
  }

  // The 'project' requests carried by this room (docs/projects-home-and-sync.md §1), oldest first. Each passed
  // the account gate, so each was signed by one of the owner's own devices.
  projectRequests () { return this.store.ordered.filter((r) => r.kind === 'control' && r.action === 'project') }

  // Has the owner closed this room? (A 'close' control; only the owner's keys pass the gate for it.)
  closed () { return this.store.ordered.some((r) => r.kind === 'control' && r.action === 'close') }
  // The close itself, viewed (who, from which device, when), or null.
  closedBy () { const r = this.store.ordered.find((x) => x.kind === 'control' && x.action === 'close'); return r ? this.view(r) : null }

  // What the owner's devices proposed and nobody settled (docs/removing-and-deleting.md), oldest first:
  // [{ id, what, files, by, device, author, ts }]. A proposal is settled by a 'resolve' naming it, by the thing
  // happening (the room closed), or by a month of silence.
  proposals (now = Date.now()) {
    if (this.closed()) return []
    const settled = new Set(this.store.ordered.filter((r) => r.kind === 'control' && r.action === 'resolve' && r.proposal).map((r) => r.proposal))
    return this.store.ordered
      .filter((r) => r.kind === 'control' && r.action === 'propose' && PROPOSALS.includes(r.what) && !settled.has(r.id) && now - r.ts < PROPOSAL_TTL)
      .map((r) => { const v = this.view(r); return { id: r.id, what: r.what, files: !!r.files, by: v.name, device: v.device, author: r.author, ts: r.ts } })
  }

  // The device a project's folder lives on (docs/projects-home-and-sync.md §1), or null for a chat.
  home () { return this.appInfo()?.home ?? null }
  get isHome () { return !!this.device && this.home()?.device === this.device.ref }

  // What a feed line needs from outside the window the page holds: the preview of the message a reply answers
  // (withQuote), and for a rename or a settings change, what it changed from (withBefore).
  decorate (v, ids = this.blocked().ids) { return this.withWaits(this.withBefore(this.withQuote(v, ids))) }

  // A file that is not on this device and does not come by itself is marked `waits` for the page: it says
  // "Not downloaded" and a touch brings it, instead of the page pulling it down by drawing it.
  withWaits (v) {
    if (!v?.att?.some((a) => this.waits(a))) return v
    return { ...v, att: v.att.map((a) => (this.waits(a) ? { ...a, waits: true } : a)) }
  }

  // Not here, and it stays that way until someone asks: this device's rule keeps it for a touch (file-keep.js),
  // or the owner of this device took it off.
  waits (att) {
    if (att?.kind !== 'file' || !att.hash || this.localFile(att.hash) || this.fetching.has(att.hash)) return false
    return this.store.removedFiles().has(att.hash) || waitsForTouch(att, this.downloadRule())
  }

  // A rename carries the room's name before it (`was`), and a settings change the settings before it
  // (`before`: { text, order, agents }), so the line can say what moved even when the earlier one is far
  // outside the window. Absent when there was no earlier one ("named this room", "set who answers first").
  withBefore (v) {
    if (v?.kind !== 'control' || (v.action !== 'rename' && v.action !== 'charter')) return v
    const all = this.store.ordered
    let i = all.findIndex((r) => r.id === v.id)
    while (--i >= 0) {
      const r = all[i]
      if (r.kind !== 'control' || r.action !== v.action) continue
      if (v.action === 'rename' && r.name) return { ...v, was: r.name }
      if (v.action === 'charter') return { ...v, before: { text: r.text ?? '', order: r.order ?? [], agents: r.agents ?? {} } }
    }
    return v
  }

  // When `name` last posted before the message `id` (the thinking overlay's look-back), or null.
  previousBy (id, name) {
    const all = this.store.ordered
    let i = all.findIndex((r) => r.id === id)
    while (--i >= 0) if (all[i].kind === 'msg' && this.view(all[i]).name === name) return all[i].ts
    return null
  }

  // A reply carries a short summary of the message it answers (`q`), so the page can show the quote even when
  // that message is outside the window it holds. `v` is a decorated record; returns it, with `q` when it has one.
  withQuote (v, ids = this.blocked().ids) {
    const id = v?.re?.[0]
    const r = id && this.store.get(id)
    if (!r) return v
    const q = this.view(r)
    const file = q.att?.find((a) => a.kind === 'file')
    const text = ids.has(r.id) ? '(removed)' : q.text || (file ? `File: ${file.name}` : q.att?.length ? 'Voice memo' : '')
    return { ...v, q: { id: r.id, name: q.name, text: text.slice(0, 160) } }
  }

  // The newest message that was not removed, as log() would show it, or null. With `conv`, in that conversation.
  lastMessage (conv) {
    const { ids } = this.blocked()
    const all = this.store.ordered
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i].kind === 'msg' && !ids.has(all[i].id) && (!conv || this.store.convOf(all[i]) === conv)) return this.view(all[i])
    }
    return null
  }

  #viewLogged (r, ids) {
    const v = this.view(r)
    const red = ids.get(r.id)
    if (!red || r.kind !== 'msg') return v
    return { ...v, text: '', att: undefined, mentions: [], redacted: { by: this.view(red).name, ts: red.ts } }
  }

  // The round budget: room-wide controls, and the human reset counted inside one conversation when given.
  budget (conv) { return budget(this.log(conv)) }

  // Is this record's author trusted to have written it? `live`: the record arrives now, as a fresh write (a peer's
  // 'rec', receive(), or this device's own write). A record's `ts` is written by its sender, and nothing links a
  // record to the member list it was written under, so a key that was removed can sign a brand-new record stamped
  // just before its revocation, and trustedAt(author, ts) would take it. A live record is therefore admitted only
  // if its author is active now, whatever `ts` says. History keeps trustedAt: a catch-up batch (hist-res) brings
  // records written earlier, and keys removed normally keep their history.
  #trustedAuthor (rec, live) {
    return live ? !!this.trust.isActive(rec.author) : this.trust.trustedAt(rec.author, rec.ts)
  }

  #admitReason (rec, { live = false } = {}) {
    if (!this.state) return 'no-chain'
    if (!verifyRecord(rec)) return 'bad-sig'
    if (rec.room !== this.topic) return 'wrong-room'
    if (!this.#trustedAuthor(rec, live)) return live ? 'not-active' : 'untrusted-at-ts'
    return this.#admits(rec, { live }) ? 'ok' : 'scope'
  }

  #admits (rec, { live = false } = {}) {
    if (!this.state || !verifyRecord(rec) || rec.room !== this.topic) return false
    // in a project that moved, what was signed under the list of before is judged by that list (account-move.js)
    const s = this.trust
    // live: the author must be active now (see #trustedAuthor: a backdated `ts` must not let a removed key in)
    if (!this.#trustedAuthor(rec, live)) return false
    // a computer's key signs agents in; it never writes in a conversation itself
    if (isDeviceLabel(s.get?.(rec.author)?.label)) return false
    // a file of the sources folder is anyone's to add who may write here, like a file in a message (the owner,
    // 2026-12-09: "they can all work from the same source and if there isn't one any can add it")
    const source = isSource(rec)
    const need = (rec.kind === 'control' && !source) || rec.kind === 'redact' || rec.kind === 'invite' ? SCOPES.admin : SCOPES.chat
    if (!s.scopeOf(rec.author).includes(need)) return false
    // ...one file, at a path inside the sources folder, and not one the room removed
    if (source && !(rec.att?.length === 1 && rec.att[0]?.kind === 'file' && rec.att[0].hash && sourceRel(rec.att[0].path) && !this.blocked().hashes.has(rec.att[0].hash))) return false
    // Account-gated controls (docs/projects-home-and-sync.md §4): making a project on a device, moving its home,
    // starting or configuring a seat, connecting a folder. Only the room owner's own keys may say so: the root,
    // or a key enrolled directly under it (the owner's devices). An admin member is not enough.
    // live: judged by the list of now, not by a list of before that the claimed `ts` could point back to
    if (rec.kind === 'control' && ACCOUNT_GATED.includes(rec.action) && !this.isOwnerKey(rec.author, live ? null : rec.ts)) return false
    // "the account moved to a new key": the statement is the new key's own, about this project, and about a list
    // this device knows. Being admitted moves nothing: each device asks its person (#onTakeover).
    if (rec.kind === 'control' && rec.action === 'takeover') {
      const st = rec.move?.statement
      if (!verifyTakeover(st) || st.room !== this.topic) return false
      if (st.from.root !== this.cfg.root && st.to !== this.cfg.root && !this.before.some((b) => b.root === st.from.root)) return false
    }
    // an answer names an ask this room holds, with one of the known choices; the first admitted answer wins
    if (rec.kind === 'control' && rec.action === 'answer') {
      const a = this.store.get(rec.ask)
      if (!a || a.kind !== 'ask' || !ASK_CHOICES.includes(rec.choice)) return false
    }
    // a hash the room removed can't come back in a new message
    if (rec.kind === 'msg' && (rec.att ?? []).some((a) => this.blocked().hashes.has(a.hash))) return false
    return true
  }

  // ---------- ingest ----------

  // A record handed in from outside the space transport (a test, another carrier): taken exactly as a peer's
  // would be. Returns 'ok' or why it was refused.
  receive (rec) {
    const why = this.#admitReason(rec, { live: true })
    if (why === 'ok') this.#ingest(rec, { live: true })
    return why
  }

  async #onSpaceMessage ({ message, content }) {
    // a project taken off this device is stopped and its folder is gone: what still arrives for it is not written
    if (!this.topics.includes(message.topic) || this.stopped) return
    // who is in a space of the new model: rKey's own message (rkey-lane.js), the same for every app
    if (this.book && isLane(content) && content.type === 'space' && content.topic === this.spaceTopic) { this.lastRx = Date.now(); this.takeSpace(content); return }
    if (!isOurs(content)) return
    this.lastRx = Date.now()
    const fromDevice = edRef(message.publicKey)
    // the space it came in on: an answer goes back there, and nowhere else
    const on = message.topic
    // On a space this project moved from, a key the move left behind (the lost device) is heard for one thing:
    // its member list, which is looked at and never merged past the takeover. Nothing is handed to it, and what
    // it says is not taken in: after the move nobody can tell whether it is the person or whoever found the key.
    if (on !== this.spaceTopic && content.type !== 'chain' && this.trust?.retired(fromDevice)) return this.#oldKeySpoke({ device: fromDevice })
    if (DEBUG) console.error('[rx]', content.type, 'from', message.publicKey.slice(0, 8), content.rec ? `${content.rec.kind} ${this.#admitReason(content.rec, { live: content.type === 'rec' })}` : '')
    switch (content.type) {
      case 'rec':
        // a fresh write from a peer: its author must be active now
        return this.#ingest(content.rec, { live: true })
      case 'hist-res': {
        // a catch-up batch (after a reconnect, a restart, a suspended phone): stored quietly (no wake-ups, no
        // per-record pushes), then one 'caught-up' so a page holding this room's threads loads them again
        let added = 0
        // history: judged by trustedAt(author, ts), so what a key removed since then wrote while it was in stays
        for (const r of content.records ?? []) if (this.#ingest(r, { quiet: true })) added++
        for (const r of Array.isArray(content.activity) ? content.activity : []) if (this.#ingestActivity(r)) added++
        if (added) {
          if (DEBUG) console.error(`[${this.cfg.name}] caught up ${added} record(s)`)
          this.emit('caught-up', { added })
        }
        return this.emit('changed')
      }
      case 'hist-req': {
        const have = new Set(Array.isArray(content.have) ? content.have : [])
        const records = this.store.since(Number(content.since) || 0, Infinity).filter((r) => !have.has(r.id)).slice(0, 1000)
        // a peer that asks for steps says since when and which it has (older peers don't: they get none)
        let activity = []
        if (Number.isFinite(content.actSince)) {
          const actHave = new Set(Array.isArray(content.actHave) ? content.actHave : [])
          activity = this.store.activity.filter((r) => r.ts > content.actSince && !actHave.has(r.id)).slice(-ACT_BATCH)
        }
        if (records.length || activity.length) await this.#send('hist-res', { records, ...(activity.length ? { activity } : {}) }, { on })
        return
      }
      case 'act': {
        if (this.#ingestActivity(content.rec)) {
          this.emit('activity', this.view(content.rec))
          this.#busyTick()
        }
        return
      }
      case 'blob':
        try { this.store.putBlob(Buffer.from(String(content.data), 'base64'), content.hash); this.emit('blob', content.hash) } catch {}
        return
      case 'blob-req':
        for (const h of (content.hashes ?? []).slice(0, 8)) if (this.store.hasBlob(h) && !this.blocked().hashes.has(h)) await this.#sendBlob(h, { on })
        return
      case 'chain':
        return this.#onChain(content.entries, content.pending)
      case 'op':
        // a device's agent comes as two statements (its account under the device's key, its key under the account)
        return this.#onPending(Array.isArray(content.ops) ? content.ops.slice(0, 20) : [content.op])
      case 'sign-ask':
        return this.#onSignAsk(fromDevice)
      case 'sign-offer':
        return this.#onSignOffer(content, fromDevice)
      case 'sign-yes':
        return this.#onSignYes(content, fromDevice)
      case 'sign-no':
        if (content.to === this.device.ref && fromDevice === this.#holderRef()) { this.signNo = Date.now(); this.emit('sign-no') }
        return
      case 'follow':
        return this.#onFollow(content, { on, from: fromDevice })
      case 'left-behind':
        return this.#takeLeftBehind(content.statements)
      case 'presence':
        if (this.trust?.can(fromDevice, SCOPES.host)) {
          // the first word of a device since it came: what it holds can be written down soon (file-holders.js)
          if ((this.presence.get(fromDevice)?.ts ?? 0) <= (this.hereSince.get(String(fromDevice).slice(8)) ?? Infinity)) this.noteHoldersSoon()
          this.presence.set(fromDevice, { ts: Date.now(), participants: content.participants ?? [] })
          this.#noteRules(fromDevice, content.rules)
          // `remote`: another device spoke (agents.js wakes on this, never on this device's own state changes)
          this.emit('presence', { remote: true })
        }
    }
  }

  // A step from another device, live or in a catch-up batch: kept when it is signed by a member of this room.
  #ingestActivity (rec) {
    const s = this.trust
    return !!(rec?.kind === 'activity' && rec.room === this.topic && s?.can(rec.author, SCOPES.chat) && !isDeviceLabel(s.get?.(rec.author)?.label) && verifyRecord(rec) && this.store.addActivity(rec))
  }

  #ingest (rec, { quiet = false, live = false } = {}) {
    if (this.store.has(rec?.id) || !this.#admits(rec, { live })) return false
    this.store.add(rec)
    if (rec.kind === 'control' && rec.action === 'rename') this.applyRename()
    if (rec.kind === 'control' && rec.action === 'takeover') this.#onTakeover(rec)
    if (rec.kind === 'invite' && rec.to === this.device.ref) this.emit('invite', { card: rec.card, code: rec.code, from: this.cfg.name })
    if (!quiet) this.emit('record', this.view(rec))
    // the owner ended the room: whoever holds it drops it (the daemon listens)
    if (rec.kind === 'control' && rec.action === 'close') this.emit('closed', this.view(rec))
    // a person answered an agent's ask: the waiting runner hears it (awaitAnswer)
    if (rec.kind === 'control' && rec.action === 'answer') this.emit('answer', this.view(rec))
    // one of the owner's devices changed a seat's settings (or its host said how it now runs): the host applies it
    if (rec.kind === 'control' && rec.action === 'seat' && rec.agent) this.emit('seat', this.view(rec))
    // a file was shared: it comes down to this device on its own (keepFiles), like every file of the room. A debug
    // note from a phone is among them: its files are fetched while the phone is awake, for a helper to read later.
    if ((rec.kind === 'msg' || isSource(rec)) && rec.att?.some((a) => a.kind === 'file')) this.keepFilesSoon(quiet ? KEEP_SOON : 1500)
    // a file of the sources folder: no message says so, the list of files does
    if (isSource(rec) && !quiet) this.emit('files', { path: rec.att[0].path })
    return true
  }

  // presence rows change when activity starts and when it goes quiet
  #busyTick () {
    this.emit('changed')
    clearTimeout(this.busyTimer)
    this.busyTimer = setTimeout(() => this.emit('changed'), 95_000)
    this.busyTimer.unref?.()
  }

  #onChain (entries, pending = []) {
    if (!Array.isArray(entries) || !entries.length) return
    // which list is it? The one of now, one this project moved from, or the one a move this device's person said
    // yes to is waiting for. Any other is not ours.
    const root = entries[0]?.root ?? entries[0]?.op?.root
    if (root !== this.cfg.root) {
      const b = this.before.find((x) => x.root === root)
      if (b) return this.#onOldChain(b, entries)
      const wish = this.moves.find((m) => m.answer === 'follow' && !m.done && m.statement.to === root)
      if (wish) return this.#onNewChain(wish, entries)
      return
    }
    if (!this.chain) {
      try {
        const c = checkedList('heard', entries.length, () => new Chain(entries))
        if (c.root !== this.cfg.root) return // not the account our invite named
        this.chain = c
      } catch { return }
    } else {
      // a list this device already holds costs no signature check, a longer one only its new entries (rkey 0.0.2,
      // 2026-12-30: the phone spent 19 s of a start checking lists it held)
      const r = checkedList('heard', entries.length, () => { if (OLD_LISTS) { try { new Chain(entries) } catch {} } return this.chain.merge(entries) })
      if (r.result === 'fork') this.emit('fork', r)
      // The record goes on with a kind of statement this version does not know: a newer rKeyChat wrote it, and
      // this device follows who is in the room only up to there. Said to the person, never passed over in silence.
      const next = entries[this.chain.entries.length]?.op?.t
      const newer = typeof next === 'string' && !KNOWN_STATEMENTS.includes(next) ? next : null
      if (newer !== this.newerRules) { this.newerRules = newer; if (newer) console.error(`[${this.cfg.name}] the member record holds "${newer}", which this version does not know: update rKeyChat to follow who is in this room`); this.emit('changed') }
      if (r.result !== 'advanced') return this.#onPending(pending)
    }
    this.store.writeJSON(chainFileOf(this.cfg, this.cfg.root), this.chain.toJSON())
    keepSeal(this.store, chainFileOf(this.cfg, this.cfg.root), this.chain)
    this.#tidyPending()
    this.#onPending(pending)
    // the device that made the space keeps who may read it, owner of the record or not (a project made as a draft)
    if (!this.isOwner) this.#syncWhitelist().catch(() => {})
    this.emit('chain')
  }

  // The signatures of the statements in the record, kept until the record changes.
  #chainSigs () {
    const c = this.chain
    if (this.sigsOf?.chain !== c || this.sigsOf.n !== (c?.entries.length ?? 0)) this.sigsOf = { chain: c, n: c?.entries.length ?? 0, set: new Set((c?.entries ?? []).map((e) => e.op?.sig).filter(Boolean)) }
    return this.sigsOf.set
  }

  // What is pending and is in the record now, or no longer holds on it, goes: a statement is honoured once.
  #tidyPending () {
    if (!this.chain || !this.pending.length) return false
    const inChain = this.#chainSigs()
    const keep = this.chain.view(this.pending.filter((p) => !inChain.has(p?.sig))).applied
    if (keep.length === this.pending.length) return false
    this.pending = keep
    this.store.writeJSON('pending.json', this.pending)
    return true
  }

  // A list this project moved from, arriving again. It is taken up to the entry the takeover names and no further.
  // An entry after that one means the old key is not lost, or somebody has it: said loudly, never merged.
  #onOldChain (b, entries) {
    const cap = b.statement.from.seq + 1
    if (entries.length > cap) {
      try { if (checkedList('heard', cap + 1, () => new Chain(entries.slice(0, cap + 1))).root === b.root) this.#oldKeySpoke({ root: b.root, seq: cap, ts: entries[cap]?.ts }) } catch {}
    }
    let grew = false
    try { grew = this.#takeOld(b, entries) } catch (err) { if (DEBUG) console.error(`[account] ${this.cfg.name}: an old member list was not taken (${err.message})`); return }
    if (!grew) return
    // the file is only ever written longer: what a device kept of the old list is never cut
    if (b.chain.entries.length >= b.onDisk) { this.store.writeJSON(chainFileOf(this.cfg, b.root), b.chain.toJSON()); b.onDisk = b.chain.entries.length }
    keepSeal(this.store, chainFileOf(this.cfg, b.root), b.chain)
    this.oldNeededAt = null
    this.#hello() // what was said under that list can be judged now: ask for it again
    this.emit('chain')
  }

  // The list of the new key, arriving at a device whose person said yes to the move. When it holds this device,
  // the device can go over: the daemon joins the new space and opens the project again under the new key.
  #onNewChain (wish, entries) {
    if (this.switching) return
    let c
    try { c = checkedList('heard', entries.length, () => new Chain(entries)) } catch { return }
    if (c.root !== wish.statement.to || !c.state.isActive(this.device.ref)) return
    this.switching = true
    this.emit('switch', { wish, entries: c.toJSON() })
  }

  // The key the account moved away from signed something after the move, or the device that was lost is speaking.
  // Kept in old-key.json (once each), logged, and told to the daemon. Nothing of it is taken in.
  #oldKeySpoke (what) {
    const id = what.device ? `device:${what.device}` : `${what.root}:${what.seq}`
    this.oldKeySeen ??= new Set(this.store.readJSON('old-key.json', []).map((x) => x.id))
    if (this.oldKeySeen.has(id)) return
    this.oldKeySeen.add(id)
    const row = { id, at: Date.now(), ...what }
    this.store.writeJSON('old-key.json', [...this.store.readJSON('old-key.json', []), row])
    console.error(`[account] ALARM ${this.cfg.name}: ${what.device ? 'the device this account moved away from is speaking' : 'the key this account moved away from signed a change to the member list after the move'}. Either the key was not lost, or somebody else has it. Nothing of it was taken in.`)
    this.emit('old-key', row)
  }

  // ---------- a move of the account, as this device sees it ----------

  // "This account moved to a new key" arrived (a takeover record, admitted like any record of the owner's). It
  // changes nothing by itself: it is kept in move.json and the daemon asks this device's person. Nothing follows
  // a move without that person's yes on this device.
  #onTakeover (rec) {
    const st = rec.move?.statement
    if (!st || this.cfg.root === st.to || st.from.root !== this.cfg.root) return
    if (this.before.some((b) => b.statement.sig === st.sig) || this.moves.some((m) => m.statement.sig === st.sig)) return
    const v = this.view(rec)
    this.moves.push({ statement: st, sharelink: rec.move.sharelink, answer: 'asked', at: rec.ts, by: rec.author, name: v.name, device: v.device })
    this.store.writeJSON('move.json', this.moves)
    if (this.rootSigner?.ref === st.from.root) console.error(`[account] ALARM ${this.cfg.name}: ${v.device || v.name} says this account moved to a new key, and the account key is on this device. If this was not you, refuse it and remove that device.`)
    this.emit('takeover', { to: st.to, from: st.from.root })
  }

  /** What this device's person said to a move: 'follow' (the device asks the new key to take it along, with what
   *  runs on it), 'refused' (it stays where it is), 'asked' (the answer is taken back: possible until the new list
   *  holds this device, not after). */
  answerMove (to, { answer, proofs = [] } = {}) {
    if (!['follow', 'refused', 'asked'].includes(answer)) throw new Error('the answer to a move is follow, refused or asked')
    const w = this.moves.find((m) => m.statement.to === to && !m.done)
    if (!w) throw new Error('no move is waiting for an answer here')
    w.answer = answer
    w.answeredAt = Date.now()
    w.proofs = (Array.isArray(proofs) ? proofs : []).filter((p) => ['code', 'call', 'person', 'channel'].includes(p))
    this.store.writeJSON('move.json', this.moves)
    this.followFor = null
    if (answer === 'follow') this.#hello()
    this.emit('takeover', { to, from: w.statement.from.root, answer })
    return w
  }

  /** The project went over to the new key on this device. */
  markMoved (sig) {
    const w = this.moves.find((m) => m.statement.sig === sig)
    if (!w || w.done) return
    w.done = Date.now()
    this.store.writeJSON('move.json', this.moves)
  }

  // What a device that said yes sends until the new list holds it: an ordinary join request, made for the new key.
  // The holder of the new key checks it against the list of before (#onFollow): only who was in comes along.
  async #followBody () {
    const w = this.moves.find((m) => m.answer === 'follow' && !m.done && m.statement.to !== this.cfg.root)
    const s = this.state
    if (!w || !s || !s.isActive(this.device.ref)) return null
    if (this.followFor?.sig === w.statement.sig) return this.followFor.body
    const label = s.get(this.device.ref)?.label ?? ''
    if (!label.startsWith('device:')) return null
    const participants = Object.fromEntries(Object.entries(this.local).filter(([, p]) => s.isActive(p.signer.ref)))
    const request = await joinRequest({ root: w.statement.to, deviceName: label.slice(7), device: this.device, participants })
    const body = { to: w.statement.to, request, proofs: w.proofs ?? [] }
    this.followFor = { sig: w.statement.sig, body }
    return body
  }

  // On the device that holds the new key: a device of the list of before asks to come along. It is let in with the
  // keys it had there, under the names and the standing they had there, and nothing else. A key the move left
  // behind is never let in this way.
  async #onFollow (content, { on, from }) {
    const old = this.before.at(-1)
    const os = old?.chain?.state
    if (!this.isOwner || !os || content?.to !== this.chain?.root) return
    const req = content.request
    if (!req?.device || req.device.ref !== from || !Array.isArray(req.participants) || req.participants.length > 200) return
    const was = (ref) => (typeof ref === 'string' && !old.retired.has(ref) && !this.#left().has(ref) && os.isActive(ref)) ? os.get(ref) : null
    const good = (ref, sig, after) => { try { return verifyConsent(this.chain.root, ref, sig, after) === true } catch { return false } }
    const dn = was(from)
    if (!dn?.label?.startsWith('device:') || !good(from, req.device.consent, req.device.after)) return
    const owner = ownerOf(old.chain)
    let asOwner = false
    const participants = []
    for (const p of req.participants) {
      const n = was(p?.ref)
      if (!n) continue
      const scope = os.scopeOf(p.ref)
      if (!scope.includes(SCOPES.chat) || !good(p.ref, p.consent, p.after)) continue
      const name = nameOf(n.label)
      const role = scope.includes(SCOPES.admin) ? 'human' : 'agent'
      const row = { ref: p.ref, name, role, consent: p.consent, after: p.after }
      if (n.parent !== old.root) {
        // a key under an account of its own (an agent, another person): the account comes along with it, as it was
        const a = p.account
        if (!a || a.ref !== n.parent || !was(a.ref) || a.enroll?.key !== p.ref || nameOf(a.enroll?.label) !== name || !good(a.ref, a.consent, a.after)) continue
        row.account = { ref: a.ref, consent: a.consent, after: a.after, enroll: a.enroll }
      } else if (role === 'human' && !scope.includes('delegate') && owner && name === owner) {
        asOwner = true // one of the owner's own devices: its person is the owner here too
      }
      participants.push(row)
    }
    const before = this.chain.entries.length
    const kept = this.chain.toJSON()
    try {
      await this.approve({ device: { ref: from, name: dn.label.slice(7), consent: req.device.consent, after: req.device.after }, participants }, { asOwner, addBack: false })
    } catch (err) {
      // a statement that does not hold stops the list half way: put it back as it was, nothing was written
      this.chain = new Chain(kept)
      console.error(`[account] ${this.cfg.name}: ${dn.label.slice(7)} asked to follow the move and was not taken (${err.message})`)
      return
    }
    await this.#syncWhitelist().catch(() => {})
    // the answer goes back where the question came from: the new list, which that device is waiting for
    await this.#send('chain', { entries: this.chain.toJSON(), pending: [] }, { on })
    if (this.chain.entries.length > before) {
      console.error(`[account] ${this.cfg.name}: ${dn.label.slice(7)} followed the move`)
      this.emit('followed', { device: from, name: dn.label.slice(7), owner: asOwner, proofs: Array.isArray(content.proofs) ? content.proofs.filter((x) => typeof x === 'string').slice(0, 8) : [] })
    }
  }

  /** The devices and people of the list this project moved from, and where each stands: 'moved' (the new list
   *  holds it), 'waiting' (it has not followed), 'retired' (the move left it behind). Empty when nothing moved. */
  movedMembers () {
    const old = this.before.at(-1)
    const os = old?.chain?.state
    const s = this.state
    if (!os) return []
    return os.members().filter((m) => m.depth > 0 && m.status === 'active').map((m) => ({
      ref: m.ref, name: nameOf(m.label), device: m.label?.startsWith('device:') ? m.label.slice(7) : deviceOf(m.label), isDevice: !!m.label?.startsWith('device:'), parent: m.parent,
      human: m.scope.includes(SCOPES.admin), state: old.retired.has(m.ref) || this.#left().has(m.ref) ? 'retired' : s?.isActive(m.ref) ? 'moved' : 'waiting'
    }))
  }

  #onPending (ops) {
    let changed = false
    if (!this.chain) return
    const inChain = this.#chainSigs()
    for (const op of ops ?? []) {
      // a statement already in the record is never played again: rKey keeps no count, so a computer's old "out"
      // would take an agent out once more after it was let in again
      if (!op?.sig || inChain.has(op.sig) || this.pending.some((p) => p.sig === op.sig)) continue
      // on top of what is pending already: an agent's key comes right after its account, signed by it
      const { applied } = this.chain.view([...this.pending, op])
      if (!applied.includes(op)) continue
      const why = deviceChildRefusal(op, this.chain.view(this.pending).state)
      if (why) { console.error(`[${this.cfg.name}] a computer's sign-in was not honoured: ${why}`); continue }
      this.pending.push(op)
      changed = true
    }
    if (!changed) return
    this.store.writeJSON('pending.json', this.pending)
    if (this.isOwner) this.#foldPending().catch((err) => this.emit('error', err))
    this.emit('chain')
  }

  // ---------- owner: chain writes ----------

  async #foldPending () {
    const ops = this.pending
    for (const op of ops) {
      try { await this.chain.append(op, this.rootSigner) } catch { continue }
      // an agent a computer signed in while the account switched that computer off: written, and banned at once,
      // so the record says who let it in and who took it out (Guy: "root able to ban or override")
      const dev = op.t === 'enroll' ? this.state.get(op.parent) : null
      if (isDeviceLabel(dev?.label) && !this.maySign(dev.ref, dev.label.slice(7))) {
        try {
          await this.chain.append(await revoke(this.rootSigner, { root: this.chain.root, key: op.key, reason: 'banned' }), this.rootSigner)
          this.#noticeMark(op.key, { bySwitch: true })
        } catch {}
      }
    }
    this.pending = this.pending.filter((p) => !ops.includes(p))
    this.#chainChanged()
  }

  #chainChanged () {
    this.store.writeJSON(chainFileOf(this.cfg, this.cfg.root), this.chain.toJSON())
    keepSeal(this.store, chainFileOf(this.cfg, this.cfg.root), this.chain)
    this.store.writeJSON('pending.json', this.pending)
    // a change of who may read that fails is said, and tried again by the next change or the next start; the
    // member list goes out all the same
    this.#syncWhitelist()
      .catch((err) => console.error(`[${this.cfg.name}] who may read this project could not be written (${err.message}): tried again at the next change`))
      .then(() => this.#send('chain', { entries: this.chain.toJSON(), pending: this.pending }))
      .catch(() => {})
    this.emit('chain')
  }

  // One change at a time. pearcore writes a space's rules in steps (the signed row, then the two lists, each emptied
  // and filled again): two changes running together leave every reader in the lists twice under a signature made
  // for once, and from then on every device refuses the space ("message has invalid space signature"). That is how
  // a device that followed a move never got the new space (2026-12-11: its approval changed the list, and the
  // follow asked for the same change in the same moment). The lists are also read again each time, so a space left
  // that way is put right by the next change, or the next start.
  #syncWhitelist () {
    const run = (this.listSync ?? Promise.resolve()).catch(() => {}).then(() => this.#syncWhitelistNow())
    this.listSync = run
    return run
  }

  async #syncWhitelistNow () {
    const space = await this.space()
    if (!space || !this.state) return
    // a space another device made: that device keeps it (a space that does not say who made it: the owner's rule)
    if (space.publicKey ? space.publicKey !== this.device.ref.slice(8) : !this.isOwner) return
    const hosts = this.members()
      .filter((m) => m.status === 'active' && m.scope.includes(SCOPES.host) && m.ref.startsWith('ed25519:'))
      .map((m) => m.ref.slice(8))
      .sort()
    const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
    if (same([...space.readWhitelist].sort(), hosts) && same([...space.broadcastWhitelist].sort(), hosts)) return
    await this.core.space.update(space, {
      permissionRead: false,
      permissionBroadcast: false,
      readWhitelist: hosts,
      broadcastWhitelist: hosts
    })
  }

  // request = { device: { ref, name, consent }, participants: [{ ref, name, role, consent }] }
  // `asOwner`: this request is the owner's own device logging in (the login handover, or the owner enrolling
  // their other devices), so a human named like the owner is the owner's device. Any other path (an invite to a
  // room, a pasted request code) may not take the owner's name: audit 2026-11-15, H1 — before this, any invite
  // let a stranger's daemon ask for { name: 'guy', role: 'human' } and be enrolled as the owner with admin.
  // `addBack`: the owner is adding these keys by their own hand (a seat of this device, a person brought over from
  // another room, a device of their own logging in): one the owner had removed here is put back as it was
  // (reinstate), not asked to consent again. Without it, a key the owner removed is passed over: an invitation
  // never brings back somebody the owner put out (the owner's Add back does).
  async approve (request, { asOwner = false, addBack = asOwner } = {}) {
    if (this.book) return this.#approveSpace(request, { asOwner })
    if (!this.isOwner) throw new Error('only the room owner can approve')
    const root = this.chain.root
    const asked = [request.device?.ref, ...(request.participants ?? []).flatMap((p) => [p.account?.ref, p.ref])].filter((ref) => ref && this.putOut(ref))
    const back = addBack ? asked : []
    for (const ref of back) await this.chain.append(await reinstate(this.rootSigner, { root, key: ref, after: this.state.get(ref).revoked.sig }), this.rootSigner)
    const out = new Set(addBack ? [] : asked)
    const taken = new Set(this.members().filter((m) => m.status !== 'revoked' && !m.device).map((m) => m.name))
    const ops = []
    const d = request.device
    // a device already in the room may roll its keys under the names it already holds here, and only those
    // (audit H1, second door: "rolling" used to lift the name check for every name)
    const held = new Set(d && this.state.isActive(d.ref) ? this.members().filter((m) => m.status !== 'revoked' && m.device === d.name).map((m) => m.name) : [])
    const rolling = (name) => held.has(name)
    if (d && !this.state.isActive(d.ref) && !this.#burned(d.ref) && !out.has(d.ref)) {
      // one of the owner's own computers signs its agents in itself (device-signs.js), unless the account says no
      const scope = asOwner && this.maySign(d.ref, d.name) ? DEVICE_WIDE : DEVICE_PLAIN
      ops.push(await enroll(this.rootSigner, { root, key: d.ref, consent: d.consent, consentAfter: d.after, scope, label: `device:${d.name}` }))
    }
    for (const p of request.participants ?? []) {
      if (this.state.isActive(p.ref)) continue
      if (this.#burned(p.ref)) continue // compromised or banned keys stay out; the rest of the request still counts
      if (out.has(p.ref) || out.has(p.account?.ref)) continue // and so do the ones the owner removed
      const name = String(p.name).toLowerCase()
      const role = p.role === 'human' ? SCOPES.admin : SCOPES.agent
      // the owner's own name arriving from another device is the owner's device: a key under
      // the owner's root, not a second account (that's how a phone becomes "you")
      const ownDevice = asOwner && p.role === 'human' && this.local[name]?.role === 'human'
      if (!ownDevice && p.role === 'human' && this.local[name]?.role === 'human' && p.account?.ref !== root) throw new Error(`name already in use: ${name} (that is the owner; a device logs in as the owner through the login code, not a room invite)`)
      const a = ownDevice ? null : p.account
      if (a && a.ref !== root) {
        // an account root: same account joining from another device is fine, a different account with a taken name is not
        const existing = this.state.get(a.ref)
        if (!existing && taken.has(name) && !rolling(name)) throw new Error(`name already in use: ${name}`)
        if (existing?.revoked && this.#burned(a.ref)) continue
        if (!existing || existing.revoked) ops.push(await enroll(this.rootSigner, { root, key: a.ref, consent: a.consent, consentAfter: a.after, scope: ['bind', SCOPES.chat, role, 'delegate'], label: name }))
        // the account enrolls its own session key (signed by it); a session key that is still on record under an
        // account that went and came back is in again with the account, and is not enrolled a second time
        const session = this.state.get(p.ref)
        if (a.enroll?.key === p.ref && (!session || session.revoked)) ops.push(a.enroll)
      } else {
        // a key under this room's own root: another device of the owner (label name@device), or a legacy key
        if (!ownDevice && a?.ref !== root && taken.has(name) && !rolling(name)) throw new Error(`name already in use: ${name}`)
        ops.push(await enroll(this.rootSigner, { root, key: p.ref, consent: p.consent, consentAfter: p.after, scope: ['bind', SCOPES.chat, role], label: d?.name ? `${name}@${d.name}` : name }))
      }
      taken.add(name)
    }
    for (const op of ops) await this.chain.append(op, this.rootSigner)
    this.#chainChanged()
    return ops.length + back.length
  }

  // A room of the new model lets somebody in (docs/rooms-on-spaces.md). The request carries the trees that hold its
  // keys (`accounts`: the person's, and each agent's). The owner's own device goes into the owner's tree, once, for
  // every room; anybody else's account is granted here: a person `contribute`, an agent `contribute` run by the
  // person who came with it. Signed by this device's key, which counts while its account is the owner or an admin.
  async #approveSpace (request, { asOwner = false } = {}) {
    const owner = this.state?.root ?? this.cfg.root
    for (const entries of Array.isArray(request.accounts) ? request.accounts : []) {
      try { this.book.take(entries) } catch (err) { throw new Error(`a tree in the request does not check (${err.message})`) }
    }
    const d = request.device
    let n = 0
    const people = (request.participants ?? []).slice().sort((a, b) => (a.role === 'human' ? 0 : 1) - (b.role === 'human' ? 0 : 1))
    let operator = null
    for (const p of people) {
      const name = String(p.name).toLowerCase()
      const ownDevice = asOwner && p.role === 'human' && this.local[name]?.role === 'human'
      if (ownDevice) {
        if (!this.rootSigner) throw new Error("only the device with the account's key signs a device into it")
        const tree = this.book.chain(owner)
        const add = async (key, c, after, scope, label) => {
          if (tree.state.isActive(key)) return
          await this.book.append(owner, await enroll(this.rootSigner, { root: owner, key, consent: c, consentAfter: after, scope, label }), this.rootSigner)
          n++
        }
        if (d) await add(d.ref, d.consent, d.after, ['device'], `device:${d.name}`)
        await add(p.ref, p.consent, p.after, ['person'], d?.name ? `${name}@${d.name}` : name)
        operator = owner
        continue
      }
      const account = this.book.accountOf(p.ref)
      if (!account) throw new Error(`${name} came without the tree that holds their key`)
      if (p.role === 'human') operator = account
      if (account === owner || this.grantOf(account)) continue
      if (this.book.directory.spaces.get(this.spaceTopic)?.state().bans.has(account)) continue // banned stays out
      await this.#signStatement(grantStatement, { account, verb: 'contribute', ...(p.role === 'human' ? {} : { operatedBy: operator ?? this.book.accountOf(this.device.ref) }) })
      n++
    }
    if (n) await this.#sendSpace()
    this.emit('changed')
    return n
  }

  // A room of the new model takes a person out: the grant their account holds is removed (or the account banned).
  // Their agents go with them (an agent is out when the account that runs it is). Their keys stay theirs: only this
  // space stops answering them.
  async #removeSpace (name, reason) {
    const row = this.members().find((m) => m.depth === 1 && m.name === name && !isDeviceLabel(m.label))
    if (!row) throw new Error(`nobody called ${name} in this room`)
    const account = row.ref
    if (reason === 'banned') await this.#signStatement(banStatement, { account })
    else {
      const g = this.grantOf(account)
      if (!g) throw new Error(`${name} is not in this room`)
      await this.#signStatement(removeStatement, { grant: g.id })
    }
    const keys = this.members().filter((m) => m.parent === account).map((m) => m.ref)
    return { revoked: [account], devices: keys.filter((r) => isDeviceLabel(this.state.get(r)?.label)), keys }
  }

  // A room of the new model signs an agent of this computer in: the agent's account is its own tree (its root, its
  // session key), and this room grants it `contribute`, run by this device's account. "The agents are just members
  // in this new space like anyone else" (Guy, 2027-01-01).
  async #signAgentInSpace (name, p) {
    const s = this.state
    if (!s) return 'waiting'
    if (s.isActive(p.signer.ref) && s.can(p.signer.ref, SCOPES.chat)) return 'back'
    const lead = p.account && p.account.ref !== p.signer.ref ? p.account : p.signer
    let tree = this.book.chain(lead.ref)
    if (!tree) {
      tree = await this.book.create(lead, { label: name })
      if (lead !== p.signer) await this.book.append(lead.ref, await enroll(lead, { root: lead.ref, key: p.signer.ref, consent: await consent(p.signer, lead.ref), scope: ['agent'], label: `${name}@${this.#deviceName()}` }), lead)
    }
    const operator = this.book.accountOf(this.device.ref)
    if (!operator) return 'waiting'
    const st = this.book.directory.spaces.get(this.spaceTopic)?.state()
    if (st?.bans.has(lead.ref)) return 'barred'
    const role = operator === st?.owner ? 'owner' : st?.roles.get(operator)
    if (role !== 'owner' && role !== 'admin') return 'waiting' // the owner or an admin lets it in
    if (!this.grantOf(lead.ref)) await this.#signStatement(grantStatement, { account: lead.ref, verb: 'contribute', operatedBy: operator })
    return 'signed'
  }

  // Bring a revoked account back: re-enroll its root with the consent it gave
  // before, then replay the enrollments it signed for its own session keys.
  async readopt (ref) {
    this.#oldModelOnly('bringing an account back')
    if (!this.isOwner) throw new Error('only the room owner can re-adopt')
    const root = this.chain.root
    const last = this.chain.entries.findLast((x) => x.op?.t === 'enroll' && x.op.key === ref)?.op
    if (!last) throw new Error('no enrollment on record for that key')
    const ops = []
    const node = this.state.get(ref)
    if (node?.revoked) {
      // a revoked key stays revoked (rKey); its orphaned children can be adopted under us directly
      const seen = new Set()
      for (const e of this.chain.entries) {
        const op = e.op
        if (op?.t !== 'enroll' || op.parent !== ref || seen.has(op.key)) continue
        seen.add(op.key)
        const child = this.state.get(op.key)
        if (child?.revoked || this.state.isActive(op.key)) continue
        ops.push(await enroll(this.rootSigner, { root, key: op.key, consent: op.consent, scope: op.scope.filter((s) => s !== 'delegate'), label: op.label }))
      }
      if (!ops.length) throw new Error('that key is revoked and has nothing to bring back')
    } else {
      ops.push(await enroll(this.rootSigner, { root, key: ref, consent: last.consent, scope: last.scope, label: last.label }))
      const seen = new Set()
      for (const e of this.chain.entries) {
        const op = e.op
        if (op?.t === 'enroll' && op.parent === ref && !seen.has(op.key)) { seen.add(op.key); ops.push(op) }
      }
    }
    for (const op of ops) await this.chain.append(op, this.rootSigner)
    this.#chainChanged()
    return ops.length
  }

  // compromised: never back. banned: not until the owner lifts it.
  #burned (ref) { const r = this.state?.get(ref)?.revoked; return !!r && (r.reason === 'compromised' || r.reason === 'banned') }

  /** This key was put out by somebody above it (the owner), not for being stolen: only the owner puts it back. */
  putOut (ref) { const r = this.state?.get(ref)?.revoked; return !!r && r.by !== ref && r.reason !== 'compromised' }

  // Remove a person: every top-level key with that name (what hangs under them goes with them), then the devices
  // that are left with nobody in the room. By name after a key roll means the old keys, unless it is a ban.
  async removePerson (name, reason = 'removed') {
    if (this.book) return this.#removeSpace(name, reason)
    if (!this.isOwner) throw new Error('only the room owner can remove others')
    const all = this.members(); const byRef = (ref) => all.find((x) => x.ref === ref)
    // a top key: under the root, or an agent's account a computer of the account signed in under its own key
    let tops = all.filter((x) => x.status === 'active' && x.name === name && isTopKey(x, byRef) && !isDeviceLabel(x.label))
    if (!tops.length) {
      // here only on a list this project moved from (it never followed the move): left behind, by a statement
      const waiting = this.#waitingKeys(name)
      if (!waiting.length) throw new Error(`nobody called ${name} in this room`)
      await this.leaveBehind(waiting, true)
      return { revoked: waiting, devices: [], keys: waiting }
    }
    if (reason !== 'banned' && tops.some((x) => x.scope.includes('delegate')) && tops.some((x) => !x.scope.includes('delegate'))) tops = tops.filter((x) => !x.scope.includes('delegate'))
    const before = new Set(this.members().filter((m) => m.status === 'active' && m.label?.startsWith('device:')).map((m) => m.ref))
    // every key that is this person here: what a later ask from them would carry
    const theirs = this.members().filter((m) => m.name === name && !m.label?.startsWith('device:')).map((m) => m.ref)
    for (const m of tops) await this.revoke(m.ref, reason)
    await this.pruneDevices(reason)
    const devices = [...before].filter((ref) => !this.state.isActive(ref))
    return { revoked: tops.map((m) => m.ref), devices, keys: [...theirs, ...devices] }
  }

  // Put a person the owner removed back, at once: their keys as they were, and the devices that went with them.
  // Nothing is asked of them (rKey reinstate). A person who left by themselves is invited again instead.
  async addBack (name) {
    this.#oldModelOnly('adding someone back')
    if (!this.isOwner) throw new Error('only the room owner can add someone back')
    const root = this.chain.root
    const cut = this.members().filter((m) => m.name === name && !m.label?.startsWith('device:') && m.revokedBy)
    const mine = cut.filter((m) => this.putOut(m.ref))
    const left = this.before.length ? this.membersAll().filter((m) => m.left && m.name === name && !isDeviceLabel(m.label)).map((m) => m.ref) : []
    if (!mine.length && left.length) {
      // left behind after the move: the undo of that statement; it is as it was, waiting to follow
      await this.leaveBehind(left, false)
      return { name, back: left, devices: [], older: [] }
    }
    if (!mine.length) {
      if (cut.some((m) => m.reason === 'compromised')) throw new Error(`${name}'s key was marked compromised: they join again with new keys, through an invitation`)
      if (cut.length) throw new Error(`${name} left by themselves: invite them again`)
      throw new Error(`${name} was not removed from this room`)
    }
    // only what the last removal took: an older key rolled away before it stays away
    const order = new Map(this.chain.entries.map((e, i) => [e.op?.sig, i]))
    const at = (m) => order.get(this.state.get(m.ref).revoked.sig) ?? -1
    const last = Math.max(...mine.map(at))
    let from = last
    while (from > 0 && this.chain.entries[from - 1].op?.t === 'revoke' && this.chain.entries[from - 1].op.by === root) from--
    const act = mine.filter((m) => at(m) >= from)
    for (const m of act) await this.chain.append(await reinstate(this.rootSigner, { root, key: m.ref, after: this.state.get(m.ref).revoked.sig }), this.rootSigner)
    const devices = await this.#unpruneDevices(name, from)
    // back in the room is back in the list
    const theirs = new Set(this.members().filter((m) => m.name === name).map((m) => m.ref))
    const hidden = this.store.readJSON('hidden-members.json', [])
    if (hidden.some((ref) => theirs.has(ref))) this.store.writeJSON('hidden-members.json', hidden.filter((ref) => !theirs.has(ref)))
    this.#chainChanged()
    return { name, back: act.map((m) => m.ref), devices, older: this.olderDevices() }
  }

  /** One key put back (the old `unban`): the same undo, for a single key. */
  async addBackKey (ref) {
    this.#oldModelOnly('adding a key back')
    if (!this.isOwner) throw new Error('only the room owner can add a key back')
    if (!this.putOut(ref)) throw new Error('that key was not removed by you')
    await this.chain.append(await reinstate(this.rootSigner, { root: this.chain.root, key: ref, after: this.state.get(ref).revoked.sig }), this.rootSigner)
    this.#chainChanged()
  }

  // The other half of pruneDevices: a device the owner's removal put out comes back when somebody in the room is
  // on it again (by the name@device labels), or, for keys without such a label, when it went in that same removal.
  async #unpruneDevices (name, from) {
    const members = this.members()
    const on = new Set(members.filter((m) => m.status === 'active' && m.scope.includes(SCOPES.chat) && m.device).map((m) => m.device))
    const labelled = members.some((m) => m.name === name && m.device)
    const order = new Map(this.chain.entries.map((e, i) => [e.op?.sig, i]))
    const out = []
    for (const d of members.filter((m) => m.label?.startsWith('device:') && m.status === 'revoked' && this.putOut(m.ref))) {
      const sameAct = (order.get(this.state.get(d.ref).revoked.sig) ?? -1) >= from
      if (!(on.has(d.label.slice(7)) || (!labelled && sameAct))) continue
      await this.chain.append(await reinstate(this.rootSigner, { root: this.chain.root, key: d.ref, after: this.state.get(d.ref).revoked.sig }), this.rootSigner)
      out.push(d.label.slice(7))
    }
    return out
  }

  async revoke (ref, reason = 'removed') {
    this.#oldModelOnly('taking a key out')
    if (!this.isOwner) throw new Error('only the room owner can revoke others')
    await this.chain.append(await revoke(this.rootSigner, { root: this.chain.root, key: ref, reason }), this.rootSigner)
    this.#chainChanged()
  }

  // A device whose every account in this room is gone must go too, or it keeps
  // reading: pearcore's read whitelist is the room's active host keys. Devices are
  // matched to accounts by the name@device labels and by what each device announced.
  async pruneDevices (reason = 'removed') {
    if (!this.isOwner) return 0
    const s = this.state
    const members = this.members()
    const activeChat = members.filter((m) => m.status === 'active' && m.scope.includes(SCOPES.chat) && !m.label?.startsWith('device:'))
    const hostedOn = new Map() // device name -> count of active accounts there
    for (const m of activeChat) if (m.device) hostedOn.set(m.device, (hostedOn.get(m.device) ?? 0) + 1)
    for (const [deviceRef, p] of this.presence) {
      for (const x of p.participants ?? []) if (activeChat.some((m) => m.name === x.name)) hostedOn.set(`ref:${deviceRef}`, (hostedOn.get(`ref:${deviceRef}`) ?? 0) + 1)
    }
    let n = 0
    for (const d of members.filter((m) => m.status === 'active' && m.label?.startsWith('device:') && m.ref !== this.device.ref)) {
      const name = d.label.slice(7)
      if (hostedOn.get(name) || hostedOn.get(`ref:${d.ref}`)) continue
      // legacy keys without a device label: keep the device if it announced them recently
      if (!activeChat.some((m) => m.device) && this.presence.has(d.ref)) continue
      await this.chain.append(await revoke(this.rootSigner, { root: this.chain.root, key: d.ref, reason }), this.rootSigner)
      n++
    }
    if (n) this.#chainChanged()
    return n
  }

  // ---------- a computer signs its own agents in (device-signs.js; docs/agents-coming-back.md) ----------

  // The device the account's key is on: the first device its root let in.
  #holderRef () {
    return this.chain?.entries.map((e) => e.op).find((o) => o?.t === 'enroll' && isDeviceLabel(o.label))?.key ?? null
  }

  /** This computer's name in the record, as its key is labelled. */
  #deviceName () { const l = this.state?.get(this.device.ref)?.label; return isDeviceLabel(l) ? l.slice(7) : null }

  /** Whether this computer's key may sign its agents in, in this project. */
  canSignAgents () { const s = this.state; return !!s?.isActive(this.device.ref) && signsAgents(s.scopeOf(this.device.ref)) }

  /** Ask the device with the account's key for the right to sign agents in: at most once in a while. */
  askSignRight () {
    const now = Date.now()
    if (this.isOwner || now - this.signAsked < SIGN_ASK_EVERY) return
    this.signAsked = now
    this.#send('sign-ask', {}).catch(() => {})
  }

  // The owner's side. The right is a wider key: rKey changes what a key may do only by taking it out and letting it
  // in again with the key's own fresh yes, anchored to that very taking-out. So the owner signs the "out" first and
  // keeps it to itself, asks the computer for its yes to it, and writes both together, or neither.
  async #onSignAsk (from) {
    if (!this.isOwner || !this.chain) return
    const s = this.state
    const d = s.get(from)
    if (!d || !s.isActive(from) || !isDeviceLabel(d.label)) return
    // only the owner's own computers sign agents in; a member's device is let in for its person, nothing more
    if (!this.ownDevices().some((x) => x.ref === from && !x.here)) return
    if (!this.maySign(from, d.label.slice(7))) return this.#send('sign-no', { to: from })
    if (signsAgents(s.scopeOf(from))) return this.#send('chain', { entries: this.chain.toJSON(), pending: this.pending })
    const now = Date.now()
    let held = this.signOffers.get(from)
    if (!held || now - held.at > SIGN_OFFER_LIFE) {
      held = { rev: await revoke(this.rootSigner, { root: this.chain.root, key: from, reason: 'removed' }), at: now }
      this.signOffers.set(from, held)
    }
    await this.#send('sign-offer', { to: from, after: held.rev.sig })
  }

  // The computer's side: its yes, anchored to the "out" it was shown. Only when it asked, and only to the device
  // with the account's key. Nothing else is signed: the yes says "I belong to this account, after that statement".
  async #onSignOffer (content, from) {
    if (this.isOwner || content?.to !== this.device.ref || typeof content.after !== 'string' || !this.chain) return
    if (from !== this.#holderRef() || Date.now() - this.signAsked > 2 * SIGN_OFFER_LIFE) return
    await this.#send('sign-yes', { to: from, after: content.after, consent: await consent(this.device, this.chain.root, { after: content.after }) })
  }

  async #onSignYes (content, from) {
    if (!this.isOwner || !this.chain) return
    const held = this.signOffers.get(from)
    if (!held || held.rev.sig !== content?.after || Date.now() - held.at > SIGN_OFFER_LIFE || typeof content.consent !== 'string') return
    this.signOffers.delete(from)
    const s = this.state
    const d = s.get(from)
    if (!d || !s.isActive(from) || signsAgents(s.scopeOf(from))) return
    if (!this.maySign(from, d.label.slice(7))) return this.#send('sign-no', { to: from })
    const root = this.chain.root
    const enr = await enroll(this.rootSigner, { root, key: from, consent: content.consent, consentAfter: held.rev.sig, scope: DEVICE_WIDE, label: d.label, ts: Math.max(Date.now(), held.rev.ts + 1) })
    if (this.chain.view([held.rev, enr]).applied.length !== 2) return
    const kept = this.chain.toJSON()
    try {
      await this.chain.append(held.rev, this.rootSigner)
      await this.chain.append(enr, this.rootSigner)
    } catch (err) {
      this.chain = new Chain(kept) // both or neither: the record is put back as it was
      console.error(`[${this.cfg.name}] ${d.label.slice(7)} was not given the right to sign its agents in (${err.message})`)
      return
    }
    console.log(`[${this.cfg.name}] ${d.label.slice(7)} may sign its agents in`)
    this.#chainChanged()
  }

  /**
   * Sign this computer's agent `name` into this project, as itself (its key, its account). Returns where it stands:
   * 'back' (it is in), 'signing' (said, not honoured yet), 'waiting' (this computer has not got the right yet, or the
   * project's record is not here), 'out' (this computer took it out: `again` brings it back), 'barred' (the account
   * took it out, or said no to this computer), 'unmatched' (no such agent here).
   */
  async signAgentIn (name, { again = false } = {}) {
    const p = this.local[name]
    if (!p?.signer || p.role !== 'agent') return 'unmatched'
    if (this.book) return this.#signAgentInSpace(name, p)
    const s = this.state
    if (!this.chain || !s) return 'waiting'
    const root = this.chain.root
    if (s.isActive(p.signer.ref) && s.can(p.signer.ref, SCOPES.chat)) return 'back'
    const account = p.account && p.account.ref !== p.signer.ref ? p.account : null
    const lead = account ?? p.signer // the key that hangs under a computer, or under the root
    const n = s.get(lead.ref)
    const ops = []
    if (n?.revoked) {
      const r = n.revoked
      if (r.reason === 'compromised' || r.reason === 'banned' || r.by === root) return 'barred'
      if (r.by === this.device.ref) {
        if (!again) return 'out'
        if (!this.canSignAgents()) return this.#waitForRight()
        ops.push(await reinstate(this.device, { root, key: lead.ref, after: r.sig }))
      } else if (r.by !== lead.ref) return 'barred' // taken out by some other key above it
    }
    if (!ops.length && (!n || n.revoked)) {
      // in for the first time, or after it left by itself: under this computer's key, with its own yes
      if (this.isOwner) return this.#ownerSignsIn(name, p)
      if (!this.canSignAgents()) return this.#waitForRight()
      const dn = this.#deviceName()
      const after = n?.revoked?.sig
      const c = await consent(lead, root, after ? { after } : {})
      ops.push(await enroll(this.device, { root, key: lead.ref, consent: c, consentAfter: after, scope: account ? [...DEVICE_SIGNS] : ['bind', SCOPES.chat, SCOPES.agent], label: account ? name : `${name}@${dn}` }))
    }
    if (account) {
      // the agent's own key, under its account: signed by the account, as always
      const sn = s.get(p.signer.ref)
      if (sn?.revoked && (sn.revoked.reason === 'compromised' || sn.revoked.reason === 'banned')) return 'barred'
      if (!sn || sn.revoked) {
        if (sn?.revoked && sn.revoked.by !== p.signer.ref) return 'barred'
        const after = sn?.revoked?.sig
        const dn = this.#deviceName() ?? 'device'
        const c = await consent(p.signer, root, after ? { after } : {})
        ops.push(await enroll(account, { root, key: p.signer.ref, consent: c, consentAfter: after, scope: ['bind', SCOPES.chat, SCOPES.agent], label: `${name}@${dn}` }))
      }
    }
    if (!ops.length) return this.isOwner ? this.#ownerSignsIn(name, p) : 'waiting'
    this.#onPending(ops)
    // said without waiting on the network: a peer that stopped reading (a phone put away mid-send) holds a send until
    // its connection drops, and the next agent's sign-in waited behind it (2026-12-12, the MacBook's agents stayed
    // "waiting" after the phone said yes). What is pending goes out again with every 'chain' this room sends.
    this.#send('op', { op: ops[0], ops }).catch(() => {})
    return this.state?.isActive(p.signer.ref) ? 'back' : 'signing'
  }

  #waitForRight () {
    this.askSignRight()
    return Date.now() - this.signNo < SIGN_NO_LASTS ? 'barred' : 'waiting'
  }

  // On the device with the account's key its agents are let in by the root, as they have always been.
  async #ownerSignsIn (name, p) {
    const req = await joinRequest({ root: this.chain.root, deviceName: this.#deviceName() ?? 'device', device: this.device, participants: { [name]: p }, state: this.state })
    try { await this.approve({ participants: req.participants }, { addBack: true }) } catch (err) { console.error(`[${this.cfg.name}] @${name} could not be let in again (${err.message})`) }
    return this.state?.isActive(p.signer.ref) ? 'back' : 'barred'
  }

  /**
   * This computer takes its agent out of this project: its own Undo. Signed by the key that let it in (this
   * computer's), so this computer can bring it back by itself; an agent the root let in leaves by its own key.
   * Its key file is not touched. Returns true when something was said.
   */
  async takeAgentOut (name) {
    this.#oldModelOnly('taking an agent out')
    const p = this.local[name]
    const s = this.state
    if (!p?.signer || !s || !this.chain) return false
    const account = p.account && s.get(p.account.ref) ? p.account : null
    const lead = account ?? p.signer
    const n = s.get(lead.ref)
    if (!n || n.revoked) return false
    if (n.parent === this.device.ref) {
      const op = await revoke(this.device, { root: this.chain.root, key: lead.ref })
      this.#onPending([op])
      this.#send('op', { op, ops: [op] }).catch(() => {}) // not waited on, as in signAgentIn
      return true
    }
    if (!s.isActive(p.signer.ref)) return false
    await this.leave(name)
    return true
  }

  // ---------- the account's side: the agents its computers signed in ----------

  #noticeMark (ref, patch) {
    const marks = this.store.readJSON('agent-notices.json', {})
    const next = { ...(marks[ref] ?? {}), ...patch }
    for (const k of Object.keys(next)) if (next[k] === false || next[k] == null) delete next[k]
    if (Object.keys(next).length) marks[ref] = next; else delete marks[ref]
    this.store.writeJSON('agent-notices.json', marks)
  }

  /**
   * On the device with the account's key: every agent a computer of the account signed in here, under that
   * computer's key. `state` 'in' (it is in: the notice with an Undo), 'out' (the account took it out: Allow again).
   * An agent its computer took out itself, or whose computer is out, is not listed: there is nothing to undo.
   */
  agentNotices () {
    if (!this.isOwner || !this.state) return []
    const s = this.state
    const root = this.chain.root
    const marks = this.store.readJSON('agent-notices.json', {})
    const out = []
    for (const m of this.members()) {
      const dev = s.get(m.parent)
      if (!isDeviceLabel(dev?.label) || isDeviceLabel(m.label)) continue
      const r = s.get(m.ref)?.revoked
      const state = !r && m.status === 'active' ? 'in' : r && r.by === root ? 'out' : null
      if (!state) continue
      out.push({ id: `${this.topic.slice(0, 16)}.${m.ref.slice(-16)}`, ref: m.ref, agent: m.name, project: this.cfg.name, by: dev.label.slice(7), byRef: dev.ref, at: r ? r.ts : m.ts, state, seen: !!marks[m.ref]?.seen, bySwitch: !!marks[m.ref]?.bySwitch })
    }
    return out
  }

  /** The account answers a notice: 'undo' bans that agent here, 'allow' lets it in again, 'seen' only marks it. */
  async agentNoticeAct (ref, act) {
    if (!this.isOwner) throw new Error('only the device with the account key answers for the account')
    const n = this.agentNotices().find((x) => x.ref === ref)
    if (!n) throw new Error('that agent was not signed in by a computer of the account here')
    if (act === 'seen') return this.#noticeMark(ref, { seen: true })
    if (act === 'undo') {
      if (n.state !== 'in') return
      await this.revoke(ref, 'banned') // the root's word: its computer cannot sign it in again until it is allowed
      return this.#noticeMark(ref, { seen: true, bySwitch: false })
    }
    if (act === 'allow') {
      if (n.state !== 'out') return
      await this.addBackKey(ref)
      return this.#noticeMark(ref, { seen: true, bySwitch: false })
    }
    throw new Error(`unknown answer: ${act}`)
  }

  /**
   * The switch for one computer was turned (the daemon keeps it): off bans every agent it signed in here and marks
   * them; on lets the marked ones in again. Its key keeps the right in the record: what it signs while switched off
   * is banned on sight (#foldPending), and "Remove device" is the hard stop. Returns how many changed.
   */
  async signerTurned (deviceRef) {
    if (!this.isOwner || !this.state) return 0
    const d = this.state.get(deviceRef)
    if (!isDeviceLabel(d?.label)) return 0
    const may = this.maySign(deviceRef, d.label.slice(7))
    let n = 0
    for (const x of this.agentNotices().filter((a) => a.byRef === deviceRef)) {
      if (!may && x.state === 'in') { await this.revoke(x.ref, 'banned'); this.#noticeMark(x.ref, { bySwitch: true }); n++ }
      if (may && x.state === 'out' && x.bySwitch) { await this.addBackKey(x.ref); this.#noticeMark(x.ref, { bySwitch: false }); n++ }
    }
    return n
  }

  // ---------- a device leaves the owner's account (docs/how-a-device-signs-in.md, "Leaving an account") ----------

  /** Who runs on the device with this key and is here beside the owner's person: an agent with its own key that
   *  was invited, one a sign-in brought along, a seat made on that device. Their names. */
  othersOn (ref) {
    const members = this.members()
    const d = members.find((m) => m.ref === ref && m.label?.startsWith('device:'))
    if (!d) return []
    return [...new Set(this.#onDevice(members, d.label.slice(7)).others.map((m) => m.name))]
  }

  /** Who the account locked out together with the device with this key, and who is still out: the agents and
   *  anybody else that ran on it and was in this room in their own right. Their names. The undo is keepOnDevice. */
  lockedOn (ref) { return [...new Set(this.#locked(ref).filter((m) => m.device).map((m) => m.name))] }

  // Guy, 2026-12-10: "if a device is getting removed from an account, it should be assumed that ALL access to the
  // chats should be removed ... 2 different communications from the same device should be treated the same
  // according to the device, not the kind of communication."
  //
  // What the root cut on that device after it last took the owner's person on it out, read from the record itself
  // (the place in the record, no clocks): those keys, an agent's own account that went with them, and the device's
  // key. A key the owner removed by hand before that is not part of it and stays out.
  #locked (ref) {
    if (!this.chain || !this.state) return []
    const members = this.members()
    const d = members.find((m) => m.ref === ref && m.label?.startsWith('device:'))
    if (!d) return []
    const dev = d.label.slice(7)
    const root = this.chain.root
    const owner = this.ownerName()
    const person = (m) => m.device === dev && m.parent === root && m.name === owner && m.scope.includes(SCOPES.admin) && !m.scope.includes('delegate')
    const persons = new Set(members.filter(person).map((m) => m.ref))
    let from = -1
    this.chain.entries.forEach((e, i) => { if (e.op?.t === 'revoke' && e.op.by === root && persons.has(e.op.key)) from = i })
    if (from < 0) return []
    const order = new Map(this.chain.entries.map((e, i) => [e.op?.sig, i]))
    const cut = (m) => { const r = this.state.get(m.ref)?.revoked; return !!r && r.by === root && r.reason === 'removed' && (order.get(r.sig) ?? -1) > from }
    const keys = members.filter((m) => m.device === dev && !person(m) && cut(m))
    if (!keys.length) return []
    const accounts = members.filter((m) => !m.device && !m.label?.startsWith('device:') && cut(m) && keys.some((k) => k.parent === m.ref))
    return [...accounts, ...keys, ...(cut(d) ? [d] : [])]
  }

  // "Let's keep the agents": the undo of that lock, at once and with nothing asked of the device (rKey reinstate).
  // The agents are back in this room and the device with them, as their host, here only. The owner's person on it
  // stays out: the device is not back in the account. Locking them again is removeDevice once more.
  async keepOnDevice (ref) {
    if (!this.isOwner) throw new Error('only the device that holds the account key lets the agents of a device back in')
    const root = this.chain.root
    const back = this.#locked(ref)
    for (const m of back) await this.chain.append(await reinstate(this.rootSigner, { root, key: m.ref, after: this.state.get(m.ref).revoked.sig }), this.rootSigner)
    if (back.length) this.#chainChanged()
    return [...new Set(back.filter((m) => m.device).map((m) => m.name))]
  }

  #onDevice (members, dev) {
    const root = this.chain.root
    const owner = this.ownerName()
    const on = members.filter((m) => m.status === 'active' && m.device === dev)
    const persons = on.filter((m) => m.parent === root && m.name === owner && m.scope.includes(SCOPES.admin) && !m.scope.includes('delegate'))
    return { persons, others: on.filter((m) => !persons.includes(m)) }
  }

  /** Is this key the owner's person ON the device with that key? (A device signs out only itself.) */
  personOn (ref, deviceRef) {
    const members = this.members()
    const m = members.find((x) => x.ref === ref)
    if (!m?.device || !this.isOwnerKey(ref)) return false
    return members.some((x) => x.ref === deviceRef && x.label === `device:${m.device}`)
  }

  // Take one of the owner's devices out of this room: the owner's person on that device, everybody else who runs
  // on it and is here in their own right (its agents, a seat made there), and the device's own key. A device that
  // leaves is treated as a device that may be in the wrong hands: everything from it stops at once. `agents:
  // false` is the owner's own word to keep the agents: they stay, and the device with them, here only. Only the
  // device that holds the room's key does this, and never to itself: nothing acts sideways.
  // Every cut is the root's, so nothing is lost and nothing waits: the device signs in again and approve(...,
  // { asOwner }) puts back exactly these keys. A device is matched to the names on it by its name in the labels
  // (`guy@zorin`, `device:zorin`), like everywhere else in this file.
  async removeDevice (ref, { agents = true } = {}) {
    this.#oldModelOnly('taking a device out')
    if (!this.isOwner) throw new Error('only the device that holds the account key removes a device')
    if (ref === this.device.ref) throw new Error('this device holds the account key: it is not removed from its own account')
    const none = { persons: [], agents: [], device: false, stays: [] }
    const root = this.chain.root
    const members = this.members()
    const d = members.find((m) => m.ref === ref && m.label?.startsWith('device:'))
    if (!d) return none
    const { persons, others } = this.#onDevice(members, d.label.slice(7))
    // not one of the owner's devices here (a guest's computer): this is not the tool for it
    const owner = this.ownerName()
    const was = members.some((m) => m.device === d.label.slice(7) && m.name === owner && m.parent === root && m.status === 'revoked' && m.revokedBy === root)
    if (!persons.length && !(agents && others.length && was)) return none
    const cut = [...persons, ...(agents ? others : [])]
    const off = async (key) => { if (this.state.isActive(key)) await this.chain.append(await revoke(this.rootSigner, { root, key, reason: 'removed' }), this.rootSigner) }
    for (const m of cut) await off(m.ref)
    // an agent's own account whose every key ran on this device goes with them
    if (agents) {
      for (const parent of new Set(others.map((m) => m.parent).filter((x) => x !== root))) {
        if (!this.members().some((m) => m.parent === parent && m.status === 'active')) await off(parent)
      }
    }
    const stays = agents ? [] : [...new Set(others.map((m) => m.name))]
    const device = d.status === 'active' && !stays.length
    if (device) await off(ref)
    // said once BEFORE the device is taken off the list of who may read: it learns from the record itself that
    // it is out, and takes the project off itself (the daemon's #leftAccount)
    await this.#send('chain', { entries: this.chain.toJSON(), pending: this.pending }).catch(() => {})
    this.#chainChanged()
    return { persons: persons.map((m) => m.ref), agents: agents ? [...new Set(others.map((m) => m.name))] : [], device, stays }
  }

  /** On a device that is not the room's holder: was this device's person, one of the owner's own keys, taken out
   *  of the owner's account here? { at }, read from the record the root signed, or null. (A key that left by its
   *  own cut, a guest the owner removed, a key called compromised: none of those is this.) */
  leftAccount () {
    const s = this.state
    if (!s || !this.chain || this.isOwner) return null
    const me = Object.values(this.local).find((p) => p.role === 'human')
    const n = me && s.get(me.signer.ref)
    const r = n?.revoked
    const root = this.chain.root
    if (!r || r.by !== root || r.reason !== 'removed' || n.parent !== root) return null
    if (!deviceOf(n.label) || nameOf(n.label) !== this.ownerName()) return null
    return { at: r.ts ?? 0 }
  }

  // A local participant or this device removes itself; works without the owner.
  async leave (name) {
    this.#oldModelOnly('leaving')
    const signer = name ? this.local[name]?.signer : this.device
    if (!signer) throw new Error(`no local key for ${name}`)
    const op = await revoke(signer, { root: this.chain.root, key: signer.ref })
    this.#onPending([op])
    await this.#send('op', { op })
  }

  // ---------- activity (people can watch it; agents never read it) ----------

  async activity (name, text, { claim, usage, conv } = {}) {
    const p = this.local[name]
    if (!p || !this.state?.can(p.signer.ref, SCOPES.chat)) return null
    const rec = await makeActivity(p.signer, { room: this.topic, text, claim, usage, conv })
    this.store.addActivity(rec)
    this.emit('activity', this.view(rec))
    this.#busyTick()
    await this.#send('act', { rec })
    return rec
  }

  // What each agent has actually spent, from the usage on its own activity records.
  // A wake is the unit: an agent pays for its whole context before it writes a word,
  // so this counts every token the runtime reported, not just output.
  spend (sinceMs = Date.now() - 24 * 3600_000) {
    const out = {}
    for (const r of this.store.activity) {
      const u = r.usage; if (!u) continue
      const name = this.view(r).name; if (!name) continue
      const e = out[name] ??= { wakes: 0, in: 0, out: 0, cacheRead: 0, cacheWrite: 0, total: 0, models: {} }
      if (r.ts < sinceMs) continue
      e.wakes++; e.in += u.in; e.out += u.out; e.cacheRead += u.cacheRead; e.cacheWrite += u.cacheWrite
      e.total += u.in + u.out + u.cacheRead + u.cacheWrite
      if (u.model) e.models[u.model] = (e.models[u.model] ?? 0) + 1
    }
    return out
  }

  // An agent is over budget when its measured day's spend passes the cap its room
  // rule sets. Over budget means not woken at all, so the next wake costs nothing,
  // which is the only control that actually stops the meter.
  overBudget (name) {
    const cap = Number(this.ruleFor(name).tokensPerDay) || 0
    if (!cap) return null
    const spent = this.spend()[name]?.total ?? 0
    return spent >= cap ? { cap, spent } : null
  }

  activityFor (name, limit = 300) {
    return this.store.activity.map((r) => this.view(r)).filter((r) => !name || r.name === name).slice(-limit)
  }

  // ---------- attachments ----------

  async #sendBlob (hash, opts) {
    const bytes = this.store.getBlob(hash)
    if (bytes && bytes.length <= MAX_BLOB) await this.#send('blob', { hash, data: bytes.toString('base64') }, opts)
  }

  // Ask peers for attachments we don't have yet (fetched on demand, not bulk-synced).
  async wantBlobs (hashes) {
    const missing = hashes.filter((h) => !this.store.hasBlob(h))
    if (missing.length) await this.#send('blob-req', { hashes: missing })
    return missing
  }

  // ---------- posting ----------

  async post (name, text, { re = [], via, att, conv } = {}) {
    const p = this.local[name]
    if (!p) throw new Error(`${name} is not hosted on this device`)
    if (this.closed()) throw new Error('the owner deleted this space; it can be read, not written')
    text = String(text ?? '').trim()
    // a reply stays in the conversation of what it answers; otherwise the one asked for, else the default
    conv = conv || (re.length ? this.store.convOf(this.store.get(re[0])) : MAIN)
    if (!isConvId(conv)) throw new Error('not a conversation id')
    // signed statements are integer-only: durations in ms, peaks 0-100
    att = Array.isArray(att) && att.length
      ? att.slice(0, 64).map((a) => ({ // 64 files in one message (Peers' "added 12 files"); receivers take any number
          hash: String(a.hash),
          kind: a.kind === 'file' ? 'file' : undefined,
          name: a.kind === 'file' ? String(a.name).slice(0, 255) : undefined,
          path: a.kind === 'file' ? String(a.path).slice(0, 1024) : undefined,
          mime: String(a.mime ?? 'application/octet-stream'),
          size: Math.round(Number(a.size) || 0),
          w: a.kind === 'file' && Number(a.w) > 0 ? Math.round(Number(a.w)) : undefined,
          h: a.kind === 'file' && Number(a.h) > 0 ? Math.round(Number(a.h)) : undefined,
          ms: a.ms != null ? Math.round(Number(a.ms)) : a.duration != null ? Math.round(Number(a.duration) * 1000) : undefined,
          peaks: Array.isArray(a.peaks) ? a.peaks.slice(0, 64).map((p) => Math.max(0, Math.min(100, Math.round(Number(p) <= 1 ? Number(p) * 100 : Number(p))))) : undefined,
          transcript: a.transcript ? String(a.transcript) : undefined
        }))
      : undefined
    if (!text && !att) throw new Error('empty message')
    for (const a of att ?? []) if (a.kind !== 'file' && !this.store.hasBlob(a.hash)) throw new Error('attachment not found on this device')
    if ((att ?? []).some((a) => this.blocked().hashes.has(a.hash))) throw new Error('that file was removed from this room by an admin')
    const triggers = re.map((id) => this.store.get(id)).filter(Boolean).map((r) => this.view(r))
    const human = p.role === 'human'
    // an agent speaking without answering anything continues the current thread
    const mirror = via === 'mirror' || via === 'note'
    const b = this.budget(conv)
    const depth = human || mirror ? 0 : triggers.length ? replyDepth(triggers) : b.used + 1
    if (!human && !mirror && !b.allows(depth, name)) throw new Error('not allowed to post right now (paused, limited, or out of rounds) — waiting for a human')
    const rec = await makeMessage(p.signer, {
      room: this.topic,
      text,
      mentions: parseMentions(text, this.names()),
      re: triggers.map((t) => t.id),
      depth,
      via: via === 'voice' || via === 'mirror' || via === 'note' ? via : undefined,
      att,
      conv
    })
    if (!this.#ingest(rec, { live: true })) throw new Error('your key is not an active chat member of this room')
    await this.#send('rec', { rec })
    // push attachment bytes to whoever's online now; anyone else asks later
    for (const a of att ?? []) await this.#sendBlob(a.hash)
    return this.view(rec)
  }

  // Tell a device that's in this room how to reach another room it has been added to: that room's card.
  async sendInvite (toDeviceRef, card) {
    const human = Object.entries(this.local).find(([, p]) => p.role === 'human')?.[1]
    if (!human) throw new Error('only a person can invite')
    const rec = await makeInvite(human.signer, { room: this.topic, to: toDeviceRef, card, code: oldRoomCode(card), name: card.name })
    if (!this.#ingest(rec, { live: true })) throw new Error('only the room\'s admins can send invites')
    await this.#send('rec', { rec })
    return rec
  }

  // The room's preferred message style for agents: 'concise' (default) or 'verbose'.
  style () {
    let st = 'concise'
    for (const r of this.store.ordered) if (r.kind === 'control' && r.action === 'style' && r.style) st = r.style
    return st
  }

  // The room's purpose (a standing prompt every agent gets) and the order in
  // which agents answer a message that names nobody. Latest admin record wins.
  charter () {
    let c = { text: '', order: [], agents: {} }
    for (const r of this.store.ordered) if (r.kind === 'control' && r.action === 'charter') c = { text: r.text ?? '', order: r.order ?? [], agents: r.agents ?? {} }
    return c
  }

  // This agent's rule in this room: { role, wake: 'order' | 'mention' | 'backup', backupFor }
  ruleFor (name) {
    const r = this.charter().agents?.[name] ?? {}
    return { role: r.role ?? '', wake: r.wake ?? 'order', backupFor: r.backupFor ?? null, tokensPerDay: Number(r.tokensPerDay) || 0 }
  }

  // A rename is a control record, so it reaches every member and survives
  // restarts. The config name follows the latest one.
  applyRename () {
    let name = null
    for (const r of this.store.ordered) if (r.kind === 'control' && r.action === 'rename' && r.name) name = r.name
    if (name && name !== this.cfg.name) { this.cfg.name = name; this.emit('renamed', name) }
  }

  // ---------- files, by hash, on pearcore's drive ----------
  // A shared file lives in this space at a virtual path (/chat/<name>) as a
  // signed provider record (path → Merkle root → who has it). Anyone in the
  // space fetches it by root from whoever is online; once fetched, this device
  // registers as a provider too, so files get more available as they spread.

  async #browser () {
    const space = (await this.core.space.list()).find((s) => s.topicHash === this.spaceTopic)
    if (!space) throw new Error('space not found')
    return this.core.drives.get(space)
  }

  // pearcore only sends its file list during a space sync, so a peer that
  // connects later never learns what we hold. Re-announce our own records
  // (already signed) through pearcore's broadcaster when someone connects.
  announceFiles () {
    try {
      const me = this.device.ref.slice(8)
      const files = this.core.managers.spaceFileList.get(this.spaceTopic)
      const b = this.core.managers.spaceFiles.fileEventBroadcaster
      let n = 0
      for (const [path, variants] of Object.entries(files)) {
        for (const [rootHash, v] of Object.entries(variants)) {
          const mine = v.peers?.[me]
          if (!mine) continue
          b.add('add', { topic: this.spaceTopic, path, publicKey: me, timestamp: mine.timestamp, rootHash, signature: mine.signature })
          n++
        }
      }
      if (DEBUG && n) console.error('[files] re-announced', n, 'records')
    } catch (err) { if (DEBUG) console.error('[files] announce failed', err.message) }
  }

  // Share a file that already exists on this device. Returns the attachment.
  // `at`: its path in the space (a file of the sources folder: 'sources/x/notes.md'); a file of a message is at chat/<name>.
  async shareFile (localPath, { name, at } = {}) {
    const { statSync } = await import('node:fs')
    const st = statSync(localPath)
    if (!st.isFile()) throw new Error('not a file')
    name = String(name ?? basename(localPath)).replace(/[\/\\]/g, '_').trim() || 'file'
    // what is shared is the file as it is now: the room keeps its own copy, so the original may go on changing
    const source = await this.#ownCopy(localPath, name, st)
    // A file of a message has a path of its own, chat/<tag>/<name>. Until 2026-12-24 it was chat/<name>, and a path
    // of a space holds one version for each device: a picture an agent made again under the same name was listed
    // in the first one's place, and a device that asked for either was sent the bytes of the first (Guy: "My bot
    // added some small files to the chat space and my phone can't seem to download them").
    const inSpace = at ? String(at).replace(/^\/+/, '') : `chat/${this.store.fileTag(source, st)}/${name}`
    const path = `/${inSpace}`
    const browser = await this.#browser()
    let root
    try {
      const entry = await browser.addFile(inSpace, source)
      root = await new Promise((resolve, reject) => {
        entry.onError(reject)
        entry.onComplete(() => resolve(entry.rootHash))
      })
    } catch (err) {
      // the same file on disk was shared before: reuse our existing record
      const me = this.device.ref.slice(8)
      const variants = this.core.managers.spaceFileList.get(this.spaceTopic)[path] ?? {}
      const mine = Object.entries(variants).filter(([, v]) => v.peers?.[me])
      // a path of the sources folder holds one version after another: which of them these bytes are is not known
      if (at && mine.length !== 1) throw err
      root = mine[0]?.[0]
      if (!root) throw err
    }
    if (!root) throw new Error('indexing produced no root')
    this.store.rememberFile(root, source)
    this.store.markFileRemoved(root, false) // shared again after being taken off this device: it is here
    // shared from inside the project's folder: that is where a seat reads it, no second copy is made of it
    if (isInside(this.cfg.folder, localPath)) this.store.rememberPlaced(root, resolve(localPath))
    const mime = mimeOf(name)
    // a picture says its shape, so a chat lays its gallery out before the bytes arrive (src/image-size.js)
    const dims = mime.startsWith('image/') ? imageSize(source) : null
    return { kind: 'file', hash: root, name, path, size: st.size, mime, ...(dims ? { w: dims.w, h: dims.h } : {}) }
  }

  // The room's own copy of a file shared from somewhere else on this device (2026-12-09: an agent shared
  // tweets.md from its project folder, wrote to it again twenty minutes later, and the shared one could never be
  // opened again, here or anywhere: the bytes behind its hash were gone). A clone where the disk makes one (APFS,
  // btrfs: no second set of bytes), else a copy. A file too big to copy that way is shared in place, as before,
  // and so is any file the copy fails for. A file already inside the room's folder (an upload) is its own copy.
  async #ownCopy (localPath, name, st) {
    if (isInside(`${this.store.dir}/files`, localPath)) return localPath
    const dir = this.store.sharedDir(localPath, st); const dest = `${dir}/${name}`
    try {
      if (fsSync.existsSync(dest) && fsSync.statSync(dest).size === st.size) return dest // shared before, unchanged
      const C = fsSync.constants ?? {}
      const big = st.size > OWN_COPY_MOST
      if (big && C.COPYFILE_FICLONE_FORCE == null) return localPath
      fsSync.mkdirSync(dir, { recursive: true })
      await fsSync.promises.copyFile(localPath, dest, big ? C.COPYFILE_FICLONE_FORCE : C.COPYFILE_FICLONE)
      return dest
    } catch (err) {
      try { fsSync.rmSync(dest, { force: true }); fsSync.rmdirSync(dir) } catch {}
      console.error(`[files] ${name}: shared in place, the room could not make its own copy (${err.message})`)
      return localPath
    }
  }

  // A shared file, in the project's folder (2026-12-09: a picture dropped into a project's conversation went to
  // the room's own files in the daemon's data folder, which no seat may read, and the seat answered that it could
  // not open it). A project puts every file shared in its conversations in `sources/` in its folder: dropped in
  // here, or come from another device. A clone where the disk makes one, so no second set of bytes; the room's own
  // copy is still the one that is shared, and this one is the person's and the seat's to work with. A file shared
  // from inside the folder is where it is. Answers its path, or null: a chat with no folder, a file not on this
  // device, a folder that is not here, a file too big to copy on a disk that cannot clone.
  placeInFolder (att, { own = false } = {}) {
    const folder = this.cfg.folder
    if (!folder || !att?.hash) return null
    const had = this.store.placedFiles()[att.hash]
    if (had && fsSync.existsSync(had)) return had
    // `own`: the room's own pass (placeShared). A copy the person deleted from the folder is not put back by it.
    if (had && own) return null
    const from = this.localFile(att.hash)
    if (!from) return null
    if (isInside(folder, from)) { this.store.rememberPlaced(att.hash, from); return from }
    // a file of the sources folder has its own place there: the path it was saved at on the device that added it
    const rel = sourceRel(att.path)
    if (rel) return this.#placeSource(att, rel, from, { own })
    try {
      if (!fsSync.existsSync(folder)) return null
      const dir = join(folder, SOURCES)
      const size = fsSync.statSync(from).size
      const same = (p) => sameFile(p, from, size)
      let dest = null
      for (const name of placedNames(att.name)) {
        const p = join(dir, name)
        if (!fsSync.existsSync(p)) { dest = p; break }
        if (same(p)) { this.store.rememberPlaced(att.hash, p); return p } // it is there already
      }
      if (!dest || !isInside(dir, dest)) return null
      const C = fsSync.constants ?? {}
      const big = size > OWN_COPY_MOST
      if (big && C.COPYFILE_FICLONE_FORCE == null) return null
      fsSync.mkdirSync(dir, { recursive: true })
      fsSync.copyFileSync(from, dest, big ? C.COPYFILE_FICLONE_FORCE : C.COPYFILE_FICLONE)
      this.store.rememberPlaced(att.hash, dest)
      this.#knownSource(dir, dest, att.hash) // the folder's watch knows it for a file of a conversation, not a new one
      console.log(`[files] ${att.name} is in the project's folder: ${dest}`)
      return dest
    } catch (err) {
      console.error(`[files] ${att.name}: not put in the project's folder (${err.message})`)
      return null
    }
  }

  // What the sources folder's watch remembers of a file this device put there itself.
  #knownSource (dir, dest, hash) {
    try {
      const st = fsSync.statSync(dest)
      this.store.rememberSource(dest.slice(dir.length + 1).split(/[\\/]/).join('/'), { hash, size: st.size, mtimeMs: st.mtimeMs })
    } catch {}
  }

  // A file another device added to the sources folder, put at the same path here. Only the newest for its path.
  // A file already there is replaced only when it is the earlier version this device shared or put there, untouched
  // since. Anything else at that path is the person's or the seat's own work: it is left, and the watch shares it,
  // which makes it the newest everywhere.
  #placeSource (att, rel, from, { own = false } = {}) {
    try {
      const folder = this.cfg.folder
      if (!fsSync.existsSync(folder)) return null
      if (this.sourceAt(att.path)?.hash !== att.hash) return null
      const dir = join(folder, SOURCES); const dest = join(dir, ...rel.split('/'))
      if (!isInside(dir, dest)) return null
      const size = fsSync.statSync(from).size
      const known = this.store.sourceIndex()[rel]
      let st = null
      try { st = fsSync.lstatSync(dest) } catch {}
      if (st) {
        if (!st.isFile()) return null
        const untouched = known && known.size === st.size && known.mtimeMs === st.mtimeMs
        if (!(untouched && known.hash !== att.hash)) {
          if ((untouched && known.hash === att.hash) || sameFile(dest, from, size)) {
            this.store.rememberSource(rel, { hash: att.hash, size: st.size, mtimeMs: st.mtimeMs })
            this.store.rememberPlaced(att.hash, dest)
            return dest
          }
          this.scanSourcesSoon()
          return null
        }
      } else if (own && known?.hash === att.hash) return null // the person deleted it from the folder: not put back
      const C = fsSync.constants ?? {}
      const big = size > OWN_COPY_MOST
      if (big && C.COPYFILE_FICLONE_FORCE == null) return null
      fsSync.mkdirSync(dirname(dest), { recursive: true })
      // written beside it under a hidden name (which the watch passes over), then moved over it in one step
      const part = join(dirname(dest), `.${basename(dest)}.part`)
      fsSync.rmSync(part, { force: true })
      fsSync.copyFileSync(from, part, big ? C.COPYFILE_FICLONE_FORCE : C.COPYFILE_FICLONE)
      fsSync.renameSync(part, dest)
      this.store.rememberPlaced(att.hash, dest)
      this.#knownSource(dir, dest, att.hash)
      console.log(`[files] sources/${rel} is in the project's folder${known && known.hash !== att.hash ? ' (a newer one, in place of the one before)' : ''}`)
      if (known && known.hash !== att.hash) this.#dropEarlier(known.hash, att.name)
      return dest
    } catch (err) {
      console.error(`[files] sources/${rel}: not put in the project's folder (${err.message})`)
      return null
    }
  }

  // An earlier version of a file of the sources folder, once a newer one is at its path: this device stops keeping
  // and offering it, unless a message carries the same file.
  #dropEarlier (hash, name) {
    this.store.forgetPlaced(hash)
    if (this.files().some((a) => a.hash === hash) || this.fetching.has(hash)) return
    this.removeLocalFile({ hash, name }).then(() => this.store.markFileRemoved(hash, false)).catch(() => {})
  }

  // ---------- the sources folder, watched ----------
  // The owner, 2026-12-09: "It should never, ever need an AI agent to do a core function of the app itself." A file
  // saved in <project folder>/sources/ by anyone or anything (the person in Finder, a seat, a script) is in the
  // space: this device shares it at the same path and says so with a signed 'source' record, which is not a
  // message, wakes nobody and costs nothing. Every device of the project then lists it under Files, brings it down
  // (keepFiles) and puts it at the same path in its own sources folder (placeInFolder). A file changed is shared
  // again and the newest is the file at that path. A file deleted from the folder stays in the space: this first
  // piece only collects.

  scanSourcesSoon (ms = 700) {
    if (this.stopped || !this.cfg.folder || this.sourcesTimer) return
    this.sourcesTimer = setTimeout(() => { this.sourcesTimer = null; this.scanSources().catch((err) => console.error(`[files] sources: ${err.message}`)) }, ms)
    this.sourcesTimer.unref?.()
  }

  // The folder tells the room when something in it changes; the look every SOURCES_EVERY covers a disk that does not.
  #watchSources (dir) {
    if (this.sourcesWatch && this.sourcesWatched !== dir) this.#unwatchSources() // the room was given another folder
    if (this.sourcesWatch || typeof fsSync.watch !== 'function') return
    try {
      const w = fsSync.watch(dir, { recursive: true, persistent: false }, () => this.scanSourcesSoon())
      w.on('error', () => { if (this.sourcesWatch === w) this.#unwatchSources(); else { try { w.close() } catch {} } })
      this.sourcesWatch = w; this.sourcesWatched = dir
    } catch (err) { if (DEBUG) console.error('[files] sources watch:', err.message) }
  }

  #unwatchSources () { try { this.sourcesWatch?.close() } catch {} this.sourcesWatch = null; this.sourcesWatched = null }

  // Who signs for a file found in the folder: the person of this device, else a seat that may write here.
  #sourceSigner () {
    const ok = (p) => p?.signer && this.state?.can(p.signer.ref, SCOPES.chat)
    const all = Object.values(this.local ?? {})
    return (all.find((p) => p.role === 'human' && ok(p)) ?? all.find(ok))?.signer ?? null
  }

  // One look at the folder. Resolves to { shared, waiting }: how many files went into the space, and whether some
  // are still being written (they are looked at again). Never throws for one file.
  async scanSources () {
    const folder = this.cfg.folder
    if (this.stopped || !folder) return { shared: 0, waiting: false }
    if (this.scanning) { this.scanAgain = true; return { shared: 0, waiting: true } }
    this.scanning = true
    let shared = 0; let waiting = false
    try {
      const dir = join(folder, SOURCES)
      // no sources folder (yet, or no longer): a watch on one that is gone would never speak again
      if (!fsSync.existsSync(dir)) { this.#unwatchSources(); return { shared, waiting } }
      this.#watchSources(dir)
      const signer = this.#sourceSigner()
      if (!signer) return { shared, waiting }
      const { files, over } = walkSources(fsSync, dir)
      if (over) {
        // more than a sources folder holds: nothing more is shared by itself, and it is said once
        if (!this.sourcesOver) console.error(`[files] ${dir} holds more than ${SOURCES_MOST} files: only the first ${SOURCES_MOST} are shared by themselves`)
        this.sourcesOver = true
      } else this.sourcesOver = false
      const index = this.store.sourceIndex()
      const placedAt = new Map(Object.entries(this.store.placedFiles()).map(([hash, at]) => [at, hash]))
      this.sourceShared ??= new Map(); this.sourceFailed ??= new Map()
      for (const f of files) {
        if (this.stopped) break
        const known = index[f.rel]
        if (known && known.size === f.size && known.mtimeMs === f.mtimeMs) continue
        if (this.sourceFailed.get(f.rel) === f.mtimeMs) continue
        if (!known && placedAt.has(f.abs)) {
          // a file of a conversation: the app put it here, or it was posted from here. Unless it changed since.
          const hash = placedAt.get(f.abs); const mine = this.localFile(hash)
          if (!mine || sameFile(f.abs, mine, f.size)) { this.store.rememberSource(f.rel, { hash, size: f.size, mtimeMs: f.mtimeMs }); continue }
        }
        const now = Date.now()
        if (now - f.mtimeMs < SOURCE_SETTLE || now - (this.sourceShared.get(f.rel) ?? 0) < SOURCE_AGAIN) { waiting = true; continue }
        try {
          const path = `/${SOURCES}/${f.rel}`
          if (!sourceRel(path)) continue // deeper than a path may be
          const att = await this.shareFile(f.abs, { at: `${SOURCES}/${f.rel}` })
          if (this.blocked().hashes.has(att.hash)) {
            // removed from the room by an admin: it stays the person's file, and is not offered again
            await this.removeLocalFile(att).catch(() => {})
          } else {
            const before = this.sourceAt(path)
            if (before?.hash !== att.hash) {
              const rec = await makeControl(signer, { room: this.topic, action: 'source', att: [att] })
              if (!this.#ingest(rec, { live: true })) throw new Error('the room did not take it')
              await this.#send('rec', { rec })
              shared++
              this.sourceShared.set(f.rel, Date.now())
              console.log(`[files] sources/${f.rel} is in the space (${att.size} B${before ? ', a newer one' : ''})`)
              if (before) this.#dropEarlier(before.hash, before.name)
            }
          }
          this.store.rememberSource(f.rel, { hash: att.hash, size: f.size, mtimeMs: f.mtimeMs })
        } catch (err) {
          this.sourceFailed.set(f.rel, f.mtimeMs)
          console.error(`[files] sources/${f.rel}: not shared (${err.message})`)
        }
      }
    } finally {
      this.scanning = false
      if (this.scanAgain || waiting) { this.scanAgain = false; this.scanSourcesSoon(waiting ? SOURCE_SETTLE : 700) }
    }
    return { shared, waiting }
  }

  // A file whose message is posted here, but which this device shared into another of its rooms: it belongs with
  // its message. (Until 2026-12-09 a seat's `rkeychat send --file` without --room shared the file into the
  // device's first room and posted the message where the seat was working: nobody in that project could get it.)
  // The other room stops offering it, unless a message of its own carries the same file.
  async takeFileFrom (other, att) {
    const from = other.localFile(att.hash)
    if (!from) return false
    const got = await this.shareFile(from, { name: att.name })
    if (got.hash !== att.hash) {
      await this.removeLocalFile(got).catch(() => {}); this.store.markFileRemoved(got.hash, false)
      throw new Error(`${att.name} changed on this device after it was shared: share it again`)
    }
    if (!other.files().some((a) => a.hash === att.hash)) { await other.removeLocalFile(att).catch(() => {}); other.store.markFileRemoved(att.hash, false) }
    console.log(`[files] ${att.name} moved to "${this.cfg.name}", where its message is (it was shared into "${other.cfg.name}")`)
    return true
  }

  // Where a shared file is on this device, if it is (our own, or fetched).
  localFile (root) {
    const p = this.store.fileIndex()[root]
    return p && fsSync.existsSync(p) ? p : null
  }

  // Everyone the space knows has this file right now.
  providersOf (att) {
    try {
      const list = this.core.managers?.spaceFileList?.get(this.spaceTopic) ?? {}
      const own = ownPathOf(att)
      return [...new Set([...Object.keys(list[att.path]?.[att.hash]?.peers ?? {}), ...Object.keys((own && list[own]?.[att.hash]?.peers) ?? {})])]
    } catch { return [] }
  }

  // The pearcore keys of the project's devices that are connected right now.
  connectedKeys () {
    const keys = new Set()
    try {
      const swarm = this.core.managers?.connection?.swarmInstance
      const s = this.state && this.trust
      if (!swarm || !s) return keys
      for (const c of swarm.connections ?? []) {
        if (c.destroyed || !c.remotePublicKey) continue
        const key = Buffer.from(c.remotePublicKey).toString('hex')
        if (s.can(edRef(key), SCOPES.host)) keys.add(key)
      }
    } catch {}
    return keys
  }

  // Since when each connected device is here, this run. Answers the connected keys.
  #seen (now = Date.now()) {
    const on = this.connectedKeys()
    for (const key of [...this.hereSince.keys()]) if (!on.has(key)) this.hereSince.delete(key)
    for (const key of on) if (!this.hereSince.has(key)) this.hereSince.set(key, now)
    return on
  }

  // Write down which devices hold which files, and which devices were here long enough to have said what they
  // hold (file-holders.js). A device's word is in when it has been connected for HOLDERS_SETTLE and was heard in
  // this project since it came. Never throws.
  noteHolders () {
    try {
      if (this.stopped || !this.state) return
      const now = Date.now()
      const on = this.#seen(now)
      const asked = [...on].filter((key) => now - this.hereSince.get(key) >= HOLDERS_SETTLE && (this.presence.get(edRef(key))?.ts ?? 0) > this.hereSince.get(key))
      const me = this.device.ref.slice(8)
      const dirty = noteHolders(this.holders, { files: this.files(), said: (att) => this.providersOf(att).filter((key) => key !== me), asked, now, every: HOLDERS_EVERY })
      if (dirty) this.store.writeJSON('file-holders.json', this.holders)
      // a device that came a moment ago: look again when it has had its time
      const waits = [...on].map((key) => HOLDERS_SETTLE - (now - this.hereSince.get(key))).filter((ms) => ms > 0)
      if (waits.length) this.noteHoldersSoon(Math.min(...waits) + HOLDERS_SETTLE / 12)
    } catch (err) { if (DEBUG) console.error('[files] who holds what:', err.message) }
  }

  noteHoldersSoon (ms = HOLDERS_SETTLE + HOLDERS_SETTLE / 12) {
    if (this.stopped || this.holdersTimer) return
    this.holdersTimer = setTimeout(() => { this.holdersTimer = null; this.noteHolders(); this.emit('files', {}) }, ms)
    this.holdersTimer.unref?.()
  }

  // The project's other devices, by pearcore key.
  #otherDevices () {
    return this.members()
      .filter((m) => m.status === 'active' && isDeviceLabel(m.label) && m.ref !== this.device.ref && typeof m.ref === 'string' && m.ref.startsWith('ed25519:'))
      .map((m) => ({ key: m.ref.slice(8), name: m.label.slice(7) }))
  }

  // Where a file that is not on this device stands (file-holders.js): null when a device that is on holds it, else
  // 'off' (its devices are off), 'unknown' (devices not heard from since it was last held) or 'nobody'.
  // `ts`: when it was shared. `look`: the answer for several files at once (heldLook), so the lists are read once.
  heldOf (att, ts, look = this.heldLook()) {
    try {
      return heldBy(this.holders, { hash: att.hash, ts }, { devices: look.devices, said: this.providersOf(att).filter((key) => key !== look.me), online: (key) => look.on.has(key), margin: HOLDERS_EVERY })
    } catch { return null }
  }

  heldLook () { return { on: this.#seen(), devices: this.#otherDevices(), me: this.device.ref.slice(8) } }

  // When a file was last shared in this project (the newest message or source record that carries it).
  sharedAt (hash) {
    let ts = 0
    for (const r of this.store.ordered) if (r.att?.length && r.ts > ts && r.att.some((a) => a.hash === hash)) ts = r.ts
    return ts
  }

  // The path to ask for a file at: its own one when a device offers it there (untangleFiles), else the message's.
  #askAt (att) {
    try {
      const own = ownPathOf(att)
      if (own && Object.keys(this.core.managers?.spaceFileList?.get(this.spaceTopic)?.[own]?.[att.hash]?.peers ?? {}).length) return own
    } catch {}
    return att.path
  }

  // Fetch a shared file from the space. Resolves to the local path.
  // `own`: the room is bringing it down by itself (keepFiles), so a file its owner took off this device stays off;
  // a person asking for it again lifts that.
  async fetchFile (att, { own = false } = {}) {
    const have = this.localFile(att.hash)
    if (have) return have
    if (this.blocked().hashes.has(att.hash)) throw new Error('that file was removed from this room by an admin')
    if (own && this.store.removedFiles().has(att.hash)) throw new Error('that file was removed from this device')
    if (!own) this.store.markFileRemoved(att.hash, false)
    if (this.fetching.has(att.hash)) return this.fetching.get(att.hash)
    const job = (async () => {
      const browser = await this.#browser()
      // the listing can lag the message by a few seconds on a device that just connected (the phone, 2026-11-25:
      // its first request for a picture came before the entry and the page gave up): wait a little for it
      let entry = await browser.getFile(this.#askAt(att))
      // why nobody can be asked, said as it is (2026-12-30: twelve files no device held any more answered "nobody
      // online has this file right now" at every touch, as if waiting would help). A file that every device of
      // the project was asked for and none holds is not waited for at all.
      const standing = () => (this.providersOf(att).length ? null : this.heldOf(att, this.sharedAt(att.hash)))
      const until = Date.now() + (standing()?.state === 'nobody' ? 0 : FILE_LIST_WAIT)
      while (!(entry && entry.exists) && Date.now() < until) {
        await new Promise((r) => setTimeout(r, 1000))
        entry = await browser.getFile(this.#askAt(att))
      }
      if (!entry || !entry.exists) throw new Error(noHolderReason(standing(), this.connections()))
      const dir = this.store.filePath(att.hash)
      fsSync.mkdirSync(dir, { recursive: true })
      const dest = `${dir}/${att.name}`
      // pearcore may hold the whole file already, or be bringing it down by itself (file-clear.js)
      const held = await this.#clearDownloads(att)
      if (held) {
        console.log(`[files] ${att.name}: already on this device (a download of before had ended), taken as here`)
        this.store.rememberFile(att.hash, held)
        this.#offerFetched(att, held)
        this.placeInFolder(att)
        this.emit('file', { hash: att.hash, path: held })
        return held
      }
      const providers = this.providersOf(att)
      console.log(`[files] fetching ${att.name} (${att.size ?? '?'} B) from ${providers.length} provider(s): ${providers.map((p) => p.slice(0, 8)).join(', ') || 'nobody listed'}`)
      this.emit('file-progress', { hash: att.hash, percent: 0 })
      let task = null
      const onProgress = () => { const p = task?.getProgress?.()?.percent; if (typeof p === 'number') this.emit('file-progress', { hash: att.hash, percent: p }) }
      const started = Date.now()
      let asks = 1
      try {
        // a fetch that gets nothing says so (2026-11-25: the phone waited for ever on pictures the Mac never sent, and
        // nothing was logged): a peer's refusal, the task's own error, or no progress for FILE_STALL. And while nobody
        // has answered, it asks again (file-ask.js; 2026-12-28: one answer lost at the phone's start, and pearcore
        // never asks a second time)
        ;({ asks } = await downloadAsking({
          // begun again: the one before is stopped but still in pearcore's list, with its record (file-clear.js)
          begin: async () => { if (task) await this.#clearDownloads(att); return entry.download(att.hash, dest) },
          stall: FILE_STALL,
          limit: FILE_LIMIT,
          onTask: (next, before) => { before?.offProgress?.(onProgress); task = next; next.onProgress?.(onProgress) },
          onAsk: (n, waited) => console.log(`[files] ${att.name}: no answer in ${Math.round(waited / 1000)}s, asking again (${n}) (${this.providersOf(att).length} provider(s) listed, ${this.connections()} peer(s) connected)`)
        }))
      } catch (err) {
        const where = /^nothing arrived/.test(err.message) ? ` (${this.providersOf(att).length} provider(s) listed, ${this.connections()} peer(s) connected${answered(task) ? '' : ', nobody answered'})` : ''
        if (where) err.message += where
        console.error(`[files] ${att.name}: ${err.message} (after ${Math.round((Date.now() - started) / 1000)}s)`)
        throw err
      } finally { task?.offProgress?.(onProgress) }
      console.log(`[files] fetched ${att.name} in ${Math.round((Date.now() - started) / 1000)}s${asks > 1 ? ` (asked ${asks} times)` : ''}`)
      this.store.rememberFile(att.hash, dest)
      // this device holds it now and says so (fire and forget)
      this.#offerFetched(att, dest)
      this.placeInFolder(att)
      this.emit('file', { hash: att.hash, path: dest })
      return dest
    })()
    this.fetching.set(att.hash, job)
    try { return await job } finally { this.fetching.delete(att.hash) }
  }

  // Before a download of this file begins: stop the ones pearcore has running for it and drop their records, and
  // answer the whole file's path when pearcore holds it already (file-clear.js). Never throws.
  async #clearDownloads (att) {
    try {
      const manager = this.core.managers?.spaceFiles
      const db = manager?.localFileRegistry?.db
      const space = await this.space()
      if (!db || !space) return null
      const { held, stopped, dropped } = await clearDownloads({
        manager,
        spaceId: space.id,
        rootHash: att.hash,
        wantSize: typeof att.size === 'number' ? att.size : null,
        rows: () => queryFileRegistryRecords(db, { spaceId: space.id, rootHash: att.hash }),
        pending: async (id) => !!(await getDownloadRecord(db, id)),
        drop: (id) => deleteFileRecord(db, id),
        size: (p) => { try { return fsSync.statSync(p).size } catch { return null } },
        remove: (p) => fsSync.rmSync(p, { force: true })
      })
      if (stopped || dropped) console.log(`[files] ${att.name}: ${dropped} download(s) of before dropped${stopped ? ` (${stopped} still running, stopped)` : ''}, so one download writes the file`)
      return held
    } catch (err) { console.error(`[files] ${att.name}: the downloads of before were not cleared (${err.message})`); return null }
  }

  // ---------- every file of the room, on this device ----------

  // The room's files, one per hash (a removed message's files are not among them): what came with a message, and
  // what is in the sources folder (of those, the newest for each path).
  files () {
    const { ids } = this.blocked()
    return fileAttachments(this.store.ordered.filter((r) => (r.kind === 'msg' || isSource(r)) && r.att?.length && !ids.has(r.id)))
  }

  // The file at a path of the sources folder: the newest one said to be there, or null.
  sourceAt (path) {
    const { ids } = this.blocked()
    let att = null
    for (const r of this.store.ordered) if (isSource(r) && !ids.has(r.id) && r.att?.[0]?.path === path) att = r.att[0]
    return att
  }

  // The app's own work, never a seat's: every file of a project's conversations that is on this device is in the
  // project's folder. It runs with the keep pass (at the start, after a new file, when a device connects), so a
  // file shared before this existed, or while nobody and no seat was there, is put there all the same. Never throws.
  placeShared () {
    if (this.stopped || !this.cfg.folder) return 0
    let n = 0
    try {
      if (!fsSync.existsSync(this.cfg.folder)) return 0
      const placed = this.store.placedFiles()
      const blocked = this.blocked().hashes
      for (const att of this.files()) {
        if (placed[att.hash] || blocked?.has?.(att.hash)) continue
        if (this.placeInFolder(att, { own: true })) n++
      }
    } catch (err) { if (DEBUG) console.error('[files] place:', err.message) }
    return n
  }

  // Tell the space that this device holds a file pearcore has a record of (`row`), at the record's own path. Pearcore
  // says so by itself for a file added here, and at its start for every record whose file is on disk; not for a file
  // that just came down, and not for one whose record was pointed at a new place. Answers false when it was said
  // already.
  async #offer (reg, row) {
    const me = this.device.ref.slice(8)
    const path = `${row.spacePath === '/' ? '' : row.spacePath}/${row.spaceFilename}`
    if (this.core.managers.spaceFileList.get(this.spaceTopic)?.[path]?.[row.rootHash]?.peers?.[me]) return false
    const { publicKey, secretKey } = reg.sessionManager.getCredentials()
    const event = { topic: this.spaceTopic, path, publicKey, secretKey, timestamp: Date.now(), rootHash: row.rootHash }
    const signed = await (reg.signedAdd ? reg.signedAdd(event) : reg.createSignedEvent(event))
    // the record as it is told to others: never the key it was signed with
    const record = { topic: signed.topic, path: signed.path, publicKey: signed.publicKey, timestamp: signed.timestamp, rootHash: signed.rootHash, signature: signed.signature }
    reg.spaceFileListManager.add(record)
    reg.fileEventBroadcaster.add('add', record)
    return true
  }

  // Files whose bytes are on this device and which pearcore's list does not name this device for are offered
  // again (file-held.js): by the record pearcore has of them, or, when it has none, as a file added anew. One pass
  // at a time; never throws. Answers how many were offered.
  async offerHeldFiles () {
    if (this.stopped || this.offeringHeld) return 0
    this.offeringHeld = true
    try {
      const reg = this.core.managers?.spaceFiles?.localFileRegistry
      const space = await this.space()
      if (!reg?.db || !space) return 0
      const me = this.device.ref.slice(8)
      const list = this.core.managers.spaceFileList.get(this.spaceTopic) ?? {}
      this.heldFailed ??= new Map()
      const todo = heldUnsaid(this.files(), {
        here: (h) => this.localFile(h),
        listed: (a) => [a.path, ownPathOf(a)].some((p) => p && list[p]?.[a.hash]?.peers?.[me]),
        blocked: this.blocked().hashes,
        removed: this.store.removedFiles(),
        failed: this.heldFailed
      })
      if (!todo.length) return 0
      const rows = await queryFileRegistryRecords(reg.db, { spaceId: space.id })
      let n = 0; let byRecord = 0
      let browser = null
      for (const { file: att, path: local } of todo) {
        if (this.stopped) break
        try {
          const mine = []
          for (const r of rows) if (r.rootHash === att.hash && fsSync.existsSync(r.fileSourcePath) && !(await getDownloadRecord(reg.db, r.id))) mine.push(r)
          const row = mine.find((r) => `${r.spacePath === '/' ? '' : r.spacePath}/${r.spaceFilename}` === att.path) ?? mine[0]
          if (row) { await this.#offer(reg, row); byRecord++ } else {
            browser ??= await this.#browser()
            const entry = await browser.addFile(att.path.slice(1), local)
            const root = await new Promise((resolve, reject) => { entry.onError(reject); entry.onComplete(() => resolve(entry.rootHash)) })
            if (root !== att.hash) throw new Error('the copy on this device is not the file that was shared')
          }
          n++
        } catch (err) {
          this.heldFailed.set(att.hash, Date.now())
          console.error(`[files] ${att.name}: held here, and not offered to the others (${err.message})`)
        }
      }
      if (n) {
        console.log(`[files] ${this.cfg.name}: ${n} file(s) held here were not said to be held: offered again (${byRecord} by the record pearcore has, ${n - byRecord} added anew)`)
        this.heldOffered = (this.heldOffered ?? 0) + n
        this.announceFiles()
        this.emit('files', {})
      }
      return n
    } catch (err) { console.error(`[files] ${this.cfg.name}: looking for files held and not said: ${err.message}`); return 0 } finally { this.offeringHeld = false }
  }

  // A file that just came down is held here: say so, where everyone looks for it (the file's own path in the space).
  // Until 2026-12-24 the copy was added a second time under its bare name, a path nobody asks at, so a device that
  // had fetched a file was not known to hold it until its next start. Never throws.
  async #offerFetched (att, dest) {
    try {
      const reg = this.core.managers?.spaceFiles?.localFileRegistry
      const space = await this.space()
      if (!reg?.db || !space) return
      for (const row of await queryFileRegistryRecords(reg.db, { spaceId: space.id, rootHash: att.hash })) {
        if (row.fileSourcePath === dest) await this.#offer(reg, row)
      }
    } catch (err) { console.error(`[files] ${att.name}: here, but not offered to others until the next start (${err.message})`) }
    await this.untangleFiles()
  }

  // Files shared before 2026-12-24 sit at chat/<name>, so two with one name and other bytes share a path, and a
  // path holds one version for each device: only the one said last is listed, the other can be had from nobody.
  // A device that holds two such versions offers each of them a second time at a path made of its own hash
  // (chat/~<hash>/<name>), where the others look first (#askAt). After the start and after every file that comes
  // down, one pass at a time; never throws. Answers how many were offered that way.
  untangleFiles () {
    const pass = (this.untangling ?? Promise.resolve()).then(() => this.#untangle()).catch((err) => { console.error('[files] two versions at one path:', err.message); return 0 })
    this.untangling = pass
    return pass
  }

  async #untangle () {
    if (this.stopped) return 0
    const reg = this.core.managers?.spaceFiles?.localFileRegistry
    const space = await this.space()
    if (!reg?.db || !space) return 0
    const rows = await queryFileRegistryRecords(reg.db, { spaceId: space.id })
    const at = new Set(rows.map((r) => `${r.spacePath}/${r.spaceFilename}`))
    const byName = new Map()
    for (const r of rows) if (r.spacePath === '/chat') byName.set(r.spaceFilename, [...(byName.get(r.spaceFilename) ?? []), r])
    let n = 0
    let browser = null
    for (const [name, group] of byName) {
      if (new Set(group.map((r) => r.rootHash)).size < 2) continue
      for (const row of group) {
        if (this.stopped) return n
        const own = `chat/~${row.rootHash.slice(0, 8)}/${name}`
        if (at.has(`/${own}`) || !fsSync.existsSync(row.fileSourcePath)) continue
        if (await getDownloadRecord(reg.db, row.id)) continue // still coming down
        try {
          browser ??= await this.#browser()
          const entry = await browser.addFile(own, row.fileSourcePath)
          const root = await new Promise((resolve, reject) => { entry.onError(reject); entry.onComplete(() => resolve(entry.rootHash)) })
          at.add(`/${own}`)
          if (root === row.rootHash) n++
          else console.error(`[files] ${name}: the copy on this device is not the version that was shared`)
        } catch (err) { console.error(`[files] ${name}: not offered at a path of its own (${err.message})`) }
      }
    }
    if (n) { console.log(`[files] ${this.cfg.name}: ${n} file(s) that shared a path with another version offered at a path of their own`); this.emit('files', {}) }
    return n
  }

  // The data folder moved (an iPhone after an install: its folder has a new path every time). The room's own index
  // finds its files again by itself (store.fileIndex); pearcore's record of each file this device offers still names
  // the old path, so pearcore answers "not accessible" for a file that is here, and at its start offered nothing
  // from that path. Each such record is pointed at where the file is now, and the file is offered again. Once per
  // start; never throws. Answers how many records were moved.
  async rehomeFiles () {
    if (this.stopped || this.rehomed != null) return 0
    this.rehomed = 0
    try {
      const reg = this.core.managers?.spaceFiles?.localFileRegistry
      const space = await this.space()
      if (!reg?.db || !space) { this.rehomed = null; return 0 } // not ready yet: the next look tries again
      const idx = this.store.fileIndex()
      for (const row of await queryFileRegistryRecords(reg.db, { spaceId: space.id })) {
        const here = idx[row.rootHash]
        if (!here || row.fileSourcePath === here || fsSync.existsSync(row.fileSourcePath) || !fsSync.existsSync(here)) continue
        await updateFileRegistryRecord(reg.db, row.id, { ...row, fileSourcePath: here })
        this.rehomed++
        try { await this.#offer(reg, row) } catch (err) { console.error(`[files] ${row.spaceFilename}: found again on this device, not offered until the next start (${err.message})`) }
      }
      if (this.rehomed) {
        console.log(`[files] ${this.cfg.name}: ${this.rehomed} file(s) found again where the data folder is now`)
        this.emit('files', {})
      }
    } catch (err) { console.error('[files] finding the files after the data folder moved:', err.message) }
    return this.rehomed ?? 0
  }

  // Look soon at what is missing: after a new file, when a device connects or says what it holds, at the start.
  keepFilesSoon (ms = KEEP_SOON) {
    if (this.stopped || this.keepTimer) return
    this.keepTimer = setTimeout(() => { this.keepTimer = null; this.keepFiles() }, ms)
    this.keepTimer.unref?.()
  }

  // A space only knows the files that were offered in it, and a move starts a new space. So each device offers
  // again, in the space of now, what it holds of the project's files: once per file and space (offered.json).
  reofferFilesSoon (ms = KEEP_SOON) {
    if (this.stopped || this.reofferTimer || !this.before.length) return
    this.reofferTimer = setTimeout(() => { this.reofferTimer = null; this.reofferFiles().catch((err) => { if (DEBUG) console.error('[files] offering again:', err.message) }) }, ms)
    this.reofferTimer.unref?.()
  }

  async reofferFiles () {
    if (this.stopped || !this.before.length || this.reoffering || !(await this.space())) return 0
    this.reoffering = true
    try {
      const done = this.store.readJSON('offered.json', {})
      const mine = new Set(done[this.spaceTopic] ?? [])
      const me = this.device.ref.slice(8)
      const blocked = this.blocked().hashes
      let browser = null
      let n = 0
      for (const att of this.files()) {
        if (this.stopped) break
        if (mine.has(att.hash) || blocked.has(att.hash)) continue
        const local = this.localFile(att.hash)
        if (!local) continue
        try {
          browser ??= await this.#browser()
          const entry = await browser.addFile(att.path.slice(1), local)
          const root = await new Promise((resolve, reject) => { entry.onError(reject); entry.onComplete(() => resolve(entry.rootHash)) })
          if (root !== att.hash) { console.error(`[files] ${att.name}: the copy on this device is not the file that was shared, so it is not offered in the new space`); continue }
        } catch (err) {
          // already offered there by this device: the space's own list says so
          if (!this.core.managers?.spaceFileList?.get(this.spaceTopic)?.[att.path]?.[att.hash]?.peers?.[me]) { if (DEBUG) console.error(`[files] ${att.name}: not offered again (${err.message})`); continue }
        }
        mine.add(att.hash)
        n++
      }
      if (n) {
        done[this.spaceTopic] = [...mine]
        this.store.writeJSON('offered.json', done)
        console.error(`[files] ${this.cfg.name}: ${n} file(s) offered again in the space the account's move made`)
        this.announceFiles()
        this.emit('files', {})
      }
      return n
    } finally { this.reoffering = false }
  }

  // Bring down what is not here, a few at a time (file-keep.js says which). Never throws.
  keepFiles () {
    if (this.stopped) return []
    this.rehomeFiles().then(() => { if (this.rehomed != null && !this.untangled) { this.untangled = true; this.untangleFiles() } })
    this.placeShared()
    this.scanSourcesSoon()
    this.offerHeldFiles()
    this.noteHolders()
    this.findAgain().catch((err) => { if (DEBUG) console.error('[files] looking in the folder:', err.message) })
    let wanted = []
    try {
      const rule = this.downloadRule()
      wanted = wantedFiles(this.files(), {
        here: (h) => !!this.localFile(h),
        blocked: this.blocked().hashes,
        removed: this.store.removedFiles(),
        fetching: (h) => this.fetching.has(h),
        providers: (a) => this.providersOf(a).length,
        failed: this.fileFailures,
        waits: (a) => waitsForTouch(a, rule),
      })
    } catch (err) { if (DEBUG) console.error('[files] keep:', err.message); return [] }
    const started = []
    for (const att of wanted) {
      if (this.keeping >= KEEP_AT_ONCE) break
      this.keeping++
      started.push(att)
      this.fetchFile(att, { own: true })
        .then(() => { this.fileFailures.delete(att.hash) })
        .catch(() => { const f = this.fileFailures.get(att.hash); this.fileFailures.set(att.hash, { n: (f?.n ?? 0) + 1, at: Date.now() }) })
        .finally(() => { this.keeping--; this.keepFilesSoon(500) })
    }
    return started
  }

  // A file of the project that no device that is on holds, found again in the project's folder (file-found.js,
  // Guy 2026-12-30: "get all of the old media/files/notes reattached to the space and downloadable"): the same
  // name, the same size and the same root, so it is the file that was shared, and this device offers it. Looked for
  // when the list of missing files or the folder changes, else every FOUND_EVERY. A file its owner took off this
  // device, or the project's owner deleted for everyone, is not looked for. Answers the files found.
  async findAgain ({ now = Date.now() } = {}) {
    const folder = this.cfg.folder
    if (this.stopped || this.finding || !folder || !this.state) return []
    const blocked = this.blocked().hashes; const removed = this.store.removedFiles()
    const on = this.connectedKeys()
    const wanted = this.files().filter((a) => a.size > 0 && !this.localFile(a.hash) && !blocked.has(a.hash) && !removed.has(a.hash) && !this.fetching.has(a.hash) && !this.providersOf(a).some((key) => on.has(key)))
    if (!wanted.length) { this.foundFor = ''; return [] }
    const what = `${folder}|${wanted.map((a) => a.hash).sort().join(',')}`
    if (what === this.foundFor && now - this.foundAt < FOUND_EVERY) return []
    this.finding = true
    const back = []
    try {
      this.foundFor = what; this.foundAt = now
      if (!fsSync.existsSync(folder)) return []
      const { found, over } = await findAgain({ fs: fsSync, dir: folder, wanted, tried: this.foundTried })
      if (over) console.error(`[files] ${this.cfg.name}: the project's folder is too big to look through whole for the ${wanted.length} file(s) no device holds`)
      const me = this.device.ref.slice(8)
      let browser = null
      for (const { att, path } of found) {
        if (this.stopped) break
        try {
          const st = fsSync.statSync(path)
          const source = await this.#ownCopy(path, att.name, st)
          // at the message's path, where every version of the app asks; at a path of its own when this device
          // already offers another file there (a path holds one version for each device: untangleFiles)
          const list = this.core.managers?.spaceFileList?.get(this.spaceTopic) ?? {}
          const taken = Object.entries(list[att.path] ?? {}).some(([root, v]) => root !== att.hash && v.peers?.[me])
          const at = (taken ? ownPathOf(att) ?? att.path : att.path).slice(1)
          browser ??= await this.#browser()
          try {
            const entry = await browser.addFile(at, source)
            const root = await new Promise((resolve, reject) => { entry.onError(reject); entry.onComplete(() => resolve(entry.rootHash)) })
            if (root !== att.hash) { console.error(`[files] ${att.name}: the file in the project's folder is not the one that was shared after all`); continue }
          } catch (err) {
            // offered there by this device already: the space's own list says so
            if (!this.core.managers?.spaceFileList?.get(this.spaceTopic)?.[`/${at}`]?.[att.hash]?.peers?.[me]) throw err
          }
          this.store.rememberFile(att.hash, source)
          this.store.rememberPlaced(att.hash, resolve(path))
          back.push(att)
          console.log(`[files] ${att.name}: no device held it, found again in the project's folder (${path.slice(folder.length + 1)}) and offered to the others`)
        } catch (err) { console.error(`[files] ${att.name}: found in the project's folder, not offered (${err.message})`) }
      }
      if (back.length) { this.announceFiles(); this.emit('files', {}); this.emit('file-found', { hashes: back.map((a) => a.hash) }) }
    } finally { this.finding = false }
    return back
  }

  // Take a file off this device: this device stops offering it, the room forgets where it was, and its bytes are
  // deleted when they are the room's own copy. An original shared from a folder of the person's is never touched.
  // The room does not bring it back on its own; asking for it again does (fetchFile).
  async removeLocalFile (att) {
    if (this.fetching.has(att.hash)) throw new Error('that file is still downloading')
    const path = this.store.fileIndex()[att.hash] ?? null
    this.store.markFileRemoved(att.hash)
    let offered = 0
    try {
      const space = (await this.core.space.list()).find((s) => s.topicHash === this.spaceTopic)
      const reg = this.core.managers?.spaceFiles?.localFileRegistry
      if (space && reg?.db) {
        for (const row of await queryFileRegistryRecords(reg.db, { spaceId: space.id, rootHash: att.hash })) { await reg.delete({ registryId: row.id }); offered++ }
      }
    } catch (err) { console.error(`[files] ${att.name}: still listed as held here (${err.message})`) }
    this.store.forgetFile(att.hash)
    let deleted = false
    const own = `${this.store.dir}/files`
    if (path && isInside(own, path)) {
      try { fsSync.rmSync(path, { force: true }); deleted = true } catch (err) { console.error(`[files] ${att.name}: ${err.message}`) }
      // its folder (files/<root>/, files/incoming/<id>/) when nothing else is in it
      try { const dir = dirname(path); if (isInside(own, dir) && fsSync.readdirSync(dir).length === 0) fsSync.rmdirSync(dir) } catch {}
    }
    console.log(`[files] ${att.name} taken off this device (${deleted ? 'its copy deleted' : path ? 'the original left where it is' : 'it was not here'}; ${offered} record(s) withdrawn)`)
    this.emit('file-removed', { hash: att.hash, deleted })
    return { hash: att.hash, removed: true, deleted, kept: !deleted && path ? path : null }
  }

  // Everything this room knows about a key: its enroll op (with the key's own
  // consent), so the same root can sign it into another room without asking again.
  enrollmentOf (name) {
    const s = this.state
    const e = this.chain?.entries.findLast((x) => x.op?.t === 'enroll' && nameOf(x.op.label) === name && !x.op.label.startsWith('device:') && s.isActive(x.op.key))
    if (!e) return null
    const deviceRef = [...this.presence.entries()].find(([, p]) => p.participants.some((x) => x.name === name))?.[0] ??
      this.chain.entries.filter((x) => x.op?.t === 'enroll' && x.op.label?.startsWith('device:') && s.isActive(x.op.key))
        .sort((a, b) => Math.abs(a.op.ts - e.op.ts) - Math.abs(b.op.ts - e.op.ts))[0]?.op.key
    const d = this.chain.entries.findLast((x) => x.op?.t === 'enroll' && x.op.key === deviceRef)?.op
    return { participant: e.op, device: d }
  }

  // Taking back something you posted is not the same act as banning a file from the
  // room. By default only the second blocks the attachment: withdrawing your own
  // message leaves its file shareable, because the usual reason is that the message
  // was wrong, not that the file is. `blockFiles` forces either way.
  async redact (name, target, reason, { blockFiles } = {}) {
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('only a person can remove messages')
    const msg = this.store.get(target)
    if (!msg || msg.kind !== 'msg') throw new Error('no such message')
    const mine = msg.author === p.signer.ref
    const block = blockFiles ?? !mine
    const hashes = block ? (msg.att ?? []).map((a) => a.hash) : []
    const rec = await makeRedaction(p.signer, { room: this.topic, target, hashes, reason })
    if (!this.#ingest(rec, { live: true })) throw new Error('only the room\'s admins can remove messages')
    await this.#send('rec', { rec })
    return rec
  }

  // Files deleted for everyone, by an admin (the owner): blocked in the room, so no device offers, fetches or places
  // them again (a copy in somebody's folder stays theirs), and this device's own copy goes. One record for all of
  // them. Undone one at a time with unblockFile. Guy, 2026-12-15: "this is my space ... I should be able to clear
  // any of this stuff".
  async deleteFiles (name, hashes) {
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('only a person can delete files')
    const known = this.files()
    const atts = [...new Set((Array.isArray(hashes) ? hashes : [hashes]).map(String))].map((h) => known.find((a) => a.hash === h || (h.length >= 16 && a.hash.startsWith(h)))).filter(Boolean)
    if (!atts.length) throw new Error('no such file in this room')
    if (atts.length > 64) throw new Error('at most 64 files at a time')
    const rec = await makeRedaction(p.signer, { room: this.topic, target: '', hashes: atts.map((a) => a.hash), reason: 'files deleted' })
    if (!this.#ingest(rec, { live: true })) throw new Error("only the room's admins can delete files")
    await this.#send('rec', { rec })
    for (const att of atts) if (this.localFile(att.hash) && !this.fetching.has(att.hash)) await this.removeLocalFile(att).catch(() => {})
    return { deleted: atts.map((a) => a.hash) }
  }

  // Lift a block put on a file earlier. Admin-only, like the block itself.
  async unblockFile (name, hash) {
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('only a person can unblock a file')
    const full = [...this.blocked().hashes].find((h) => h === hash || h.startsWith(hash))
    if (!full) throw new Error('that file is not blocked here')
    const rec = await makeRedaction(p.signer, { room: this.topic, target: '', unblock: [full], reason: 'unblock' })
    if (!this.#ingest(rec, { live: true })) throw new Error('only the room\'s admins can unblock a file')
    await this.#send('rec', { rec })
    return { unblocked: full }
  }

  async react (name, target, emoji, on = true) {
    const p = this.local[name]
    if (!p) throw new Error(`${name} is not hosted on this device`)
    if (!this.store.get(target)) throw new Error('no such message')
    const rec = await makeReaction(p.signer, { room: this.topic, target, emoji, on })
    if (!this.#ingest(rec, { live: true })) throw new Error('reaction rejected')
    await this.#send('rec', { rec })
    return this.view(rec)
  }

  // Current reactions per message: { msgId: { emoji: [names] } } (last toggle wins).
  reactions () {
    const state = new Map()
    for (const raw of this.store.ordered) {
      if (raw.kind !== 'react') continue
      const r = this.view(raw)
      const key = `${r.target}\u0000${r.emoji}\u0000${r.name}`
      if (r.on) state.set(key, r); else state.delete(key)
    }
    const out = {}
    for (const r of state.values()) {
      ((out[r.target] ??= {})[r.emoji] ??= []).push(r.name)
    }
    return out
  }

  async control (name, action, opts = {}) {
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('controls need a local human participant')
    const rec = await makeControl(p.signer, { room: this.topic, action, ...opts })
    if (!this.#ingest(rec, { live: true })) throw new Error('control rejected (not an admin?)')
    await this.#send('rec', { rec })
    return rec
  }

  // ---------- permissions asked of a person (docs/project-agents.md "Asking a person") ----------

  // An agent asks: a signed 'ask' record in the conversation. Returns the record, or null when the agent cannot
  // post here (no chat scope).
  async ask (name, { conv, tool, what, input, options, expires, rule, ruleLabel } = {}) {
    const p = this.local[name]
    if (!p || p.role !== 'agent' || !this.state?.can(p.signer.ref, SCOPES.chat)) return null
    const rec = await makeAsk(p.signer, { room: this.topic, conv, tool, what, input, options, expires, rule, ruleLabel })
    if (!this.#ingest(rec, { live: true })) return null
    await this.#send('rec', { rec })
    return rec
  }

  // A person answers: a signed 'answer' control. Only the owner's own keys are admitted (ACCOUNT_GATED); on a
  // member's device the control is refused here and everywhere else, so the error is immediate.
  async answer (name, askId, choice) {
    if (!ASK_CHOICES.includes(choice)) throw new Error(`choice must be one of ${ASK_CHOICES.join(', ')}`)
    const a = this.store.get(askId)
    if (!a || a.kind !== 'ask') throw new Error('no such ask in this room')
    if (this.answerOf(askId)) throw new Error('already answered')
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('answers need a local human participant')
    if (!this.isOwnerKey(p.signer.ref)) throw new Error('only the owner\'s own devices may answer an agent\'s ask')
    return this.control(name, 'answer', { ask: askId, choice })
  }

  // What the owner let this project's agents do without asking (src/grants.js): every 'grant' control and every ask
  // answered "for this project" (allow_always on an ask that carried a rule), in order, a later withdrawal winning.
  // Each: { rule, label, by, ts, from: 'ask' | 'settings' }. `dir` is the project folder on this device: a rule that
  // would open a forbidden place there is dropped.
  grants (dir = null) {
    const out = new Map()
    const asks = new Map()
    for (const r of this.store.ordered) {
      if (r.kind === 'ask' && r.rule) asks.set(r.id, r)
      if (r.kind !== 'control') continue
      if (r.action === 'grant' && r.rule) {
        const rule = cleanGrantRule(r.rule, dir)
        if (!rule) continue
        if (r.revoke) out.delete(rule)
        else out.set(rule, { rule, label: describeRule(rule), by: this.view(r).name, ts: r.ts, from: 'settings' })
      } else if (r.action === 'answer' && r.choice === 'allow_always' && asks.has(r.ask)) {
        if (this.answerOf(r.ask)?.id !== r.id) continue // only the first answer counts
        const rule = cleanGrantRule(asks.get(r.ask).rule, dir)
        if (rule) out.set(rule, { rule, label: describeRule(rule), by: this.view(r).name, ts: r.ts, from: 'ask' })
      }
    }
    return [...out.values()]
  }

  // The owner grants a rule, or withdraws one (a signed, account-gated 'grant' control).
  async grant (name, rule, { revoke = false, dir = null } = {}) {
    const clean = cleanGrantRule(rule, dir)
    if (!clean) throw new Error('that cannot be granted (a folder no agent reads, the home folder, or a shell)')
    const p = this.local[name]
    if (!p || p.role !== 'human') throw new Error('grants need a local human participant')
    if (!this.isOwnerKey(p.signer.ref)) throw new Error("only the owner's own devices may grant")
    return this.control(name, 'grant', { rule: clean, revoke })
  }

  // The first admitted answer to an ask (viewed: name and device of who answered), or null.
  answerOf (askId) {
    for (const r of this.store.ordered) if (r.kind === 'control' && r.action === 'answer' && r.ask === askId) return this.view(r)
    return null
  }

  // Asks nobody has answered and that have not lapsed, viewed, oldest first; within one conversation when given.
  openAsks (conv, now = Date.now()) {
    return this.store.ordered
      .filter((r) => r.kind === 'ask' && (!conv || this.store.convOf(r) === conv) && r.expires > now && !this.answerOf(r.id))
      .map((r) => this.view(r))
  }

  // Wait for an answer to one ask: the one already there, or the next one admitted; null after `ms`.
  awaitAnswer (askId, ms = 10 * 60_000) {
    const have = this.answerOf(askId)
    if (have) return Promise.resolve(have)
    return new Promise((resolve) => {
      const done = (v) => { clearTimeout(t); this.off('answer', on); resolve(v) }
      const on = (a) => { if (a.ask === askId) done(a) }
      const t = setTimeout(() => done(null), ms); t.unref?.()
      this.on('answer', on)
    })
  }

  // Is this key the room owner's own: the root, or a key enrolled directly under it (one of the owner's devices)?
  // `ts`: of a record. In a project that moved, what the owner's keys of before signed before the move is theirs.
  isOwnerKey (ref, ts = null) {
    if (ts != null) for (const b of this.before) if (b.chain && ts <= b.at && b.chain.state.get(ref)) return this.#ownerKeyIn(b.chain, b.chain.state, ownerOf(b.chain), ref)
    const s = this.state
    if (!s || (!this.chain && !this.book)) return false
    return this.#ownerKeyIn(this.chain ?? { root: s.root }, s, this.ownerName(), ref)
  }

  #ownerKeyIn (chain, s, owner, ref) {
    if (ref === chain.root) return true
    const n = s.get(ref)
    if (!n || n.parent !== chain.root || !s.isActive(ref)) return false
    const scope = s.scopeOf(ref)
    // a person on one of the owner's devices: admin, and not an account root of someone else (those carry delegate)
    if (!scope.includes(SCOPES.admin) || scope.includes('delegate')) return false
    // ...and the owner's name. A guest whose device had no account of its own (a fresh install that joins before it
    // makes anything) is enrolled straight under this root too, so the parent alone does not say it is the owner
    // (2026-12-04: such a guest passed this check, so it could answer the agents' asks and change seats). Nobody else
    // may take the owner's name in a room (approve refuses it), so the name settles it.
    return !owner || nameOf(n.label) === owner
  }

  // The owner's name here: the first person this room's own root enrolled, the one who made the room. The owner's
  // other devices come in under that name (approve, asOwner); an invitation may never use it.
  ownerName () {
    if (this.book) { const c = this.book.chain(this.state?.root); return c ? nameOfAccount(c) : null }
    const entries = this.chain?.entries ?? []
    if (this.ownerNameAt === entries.length) return this.ownerNameCached
    const name = this.chain ? ownerOf(this.chain) : null
    this.ownerNameAt = entries.length
    this.ownerNameCached = name
    return name
  }

  // Describe a conversation: a signed 'conv' note by a local human. Fields left undefined are unchanged.
  // `conv` absent: a new conversation (its id comes back in the record).
  // `deleted`: the conversation leaves every list (and comes back with deleted: false); never the main one.
  async setConversation (name, { conv, title, archived, runtime, deleted } = {}) {
    conv = conv ?? newConvId()
    if (!isConvId(conv)) throw new Error('not a conversation id')
    if (deleted !== undefined && conv === MAIN) throw new Error('the main conversation stays')
    const rec = await this.control(name, 'conv', { conv, text: title, archived, runtime, deleted })
    return this.conversations({ deleted: true }).find((c) => c.conv === conv) ?? { conv, title: title ?? 'New conversation', created: rec.ts, archived: !!archived, runtime: runtime ?? null, last: null, count: 0, busy: [] }
  }

  // Say which app this room belongs to and what it is to it (see proto.js 'app'). Owner-side, once per change.
  // ---------- who may wake the agents (Guy, 2026-12-04) ----------
  // The owner's own keys always may. Anyone else (a person let in by an invitation) talks in the room, and the agents
  // wait, until the owner says that person may use them: the newest 'allow' note naming them decides.
  async setAllow (name, who, { wake = false } = {}) { return this.control(name, 'allow', { name: who, wake: !!wake }) }

  // { name: true|false } from the 'allow' notes, newest wins
  allowed () {
    const out = {}
    for (const r of this.store.ordered) if (r.kind === 'control' && r.action === 'allow' && r.name) out[r.name] = !!r.wake
    return out
  }

  // May this record (a message) wake an agent? The owner's keys, the room's agents and those the owner allowed.
  mayWake (rec, allowed = this.allowed()) {
    if (!rec?.human) return true
    if (this.isOwnerKey(rec.author)) return true
    return !!allowed[this.view(rec).name]
  }

  // Is this one of the owner's own people (not a guest)? By name, for the page.
  isGuest (name) {
    const row = this.participantsList().find((p) => p.name === name)
    if (!row || row.role !== 'human') return false
    return !row.keys.some((k) => k.status === 'active' && this.isOwnerKey(k.ref))
  }

  // `follow`: every computer of the account holds a folder of its own for it (a project made anywhere, 2026-12-13);
  // `starts`: the device whose agent it starts with ({ device, name, engine }), chosen when it was made.
  async setApp (name, { app = 'rkeychat', role, title, icon, home, org, request, follow, starts } = {}) {
    if (role !== undefined && !APP_ROLES.includes(role)) throw new Error(`role must be one of ${APP_ROLES.join(', ')}`)
    return this.control(name, 'app', { app, role, name: title, icon, home, org, request, follow, starts })
  }

  // The owner ends the room: a signed 'close' control. The owner's own devices take the room off themselves; a
  // member's device keeps what it has, read-only, marked as deleted by its owner (daemon.js).
  async close (name) { return this.control(name, 'close') }

  // One of the owner's devices that does not hold the room's key asks for something only that device may do
  // (delete the space; `files`: and the project's folder on its home device). Account-gated.
  async propose (name, { what = 'delete', files = false } = {}) {
    if (!PROPOSALS.includes(what)) throw new Error(`nothing to propose called "${what}"`)
    const mine = this.local[name]?.signer.ref
    const had = this.proposals().find((p) => p.what === what && p.author === mine)
    if (had && had.files === !!files) return this.store.get(had.id)
    return this.control(name, 'propose', { what, files: !!files })
  }

  // Settle a proposal without doing it: 'decline' (the device asked says no) or 'withdraw' (the one that asked).
  async resolve (name, { proposal, choice = 'decline' } = {}) {
    if (!this.proposals().some((p) => p.id === proposal)) throw new Error('no such open proposal')
    return this.control(name, 'resolve', { proposal, choice: choice === 'withdraw' ? 'withdraw' : 'decline' })
  }

  // Ask one of the owner's devices to make a project (docs/projects-home-and-sync.md §1): a signed, account-gated
  // 'project' control carried by this room; the home device acts on it when it sees it.
  async requestProject (name, { title, home, prompt, org } = {}) {
    if (!home?.device) throw new Error('which device should hold the project?')
    return this.control(name, 'project', { name: title, home, text: prompt, org })
  }

  // The devices of this device's own person, as this room's chain knows them: [{ ref, name, online, here }].
  // Told by KEY, never by name. This device's person has to be in the room under its own key; another device is
  // theirs when a key of that name hangs under the same parent (the room's root for the owner's devices, the
  // person's account for a guest who has several).
  // Until 2026-12-10 the name alone decided. A computer whose person was called "guy" too, and which shared a room
  // with the owner as a guest (only its agents were members), listed the owner's MacBook and phone as its own: its
  // Account page read "Signed in on 3 devices" while no sign-in had ever been answered, and no project came.
  ownDevices () {
    const s = this.state
    if (!s) return []
    const [human, me] = Object.entries(this.local).find(([, p]) => p.role === 'human') ?? []
    const members = this.members().filter((m) => m.status !== 'revoked')
    const mine = me && members.find((m) => m.name === human && (m.ref === me.signer?.ref || m.ref === me.previous?.ref))
    if (!mine) return [] // someone of the same name is here; this device's person is not
    const names = new Set(members.filter((m) => m.name === human && m.device && m.parent === mine.parent).map((m) => m.device))
    const now = Date.now()
    return members.filter((m) => m.label?.startsWith('device:') && names.has(m.label.slice(7))).map((m) => {
      const p = this.presence.get(m.ref)
      // a device is online when its presence was heard lately; the window is wider than the room's own (a phone
      // asking about its Mac has often just reconnected and seen one presence, minutes old)
      return { ref: m.ref, name: m.label.slice(7), online: !!(p && now - p.ts < 5 * PRESENCE_STALE) || m.ref === this.device?.ref, here: m.ref === this.device?.ref }
    })
  }

  // Unanswered messages addressed to `name`, oldest first, since its last post. With `conv`, within that
  // conversation only: an agent's turn is one conversation at a time, and what it said elsewhere does not
  // count as having answered here.
  triggersFor (name, conv) {
    const log = this.log(conv)
    let lastOwn = -1
    log.forEach((r, i) => { if (r.kind === 'msg' && r.name === name) lastOwn = i })
    const answered = new Set(log.filter((r) => r.name === name).flatMap((r) => r.re ?? []))
    const passed = this.passed.get(name) ?? new Set()
    const byId = new Map(log.map((r) => [r.id, r]))
    // a person the owner has not let use the agents does not wake them (room.mayWake); their words are still read
    // when someone who may wakes the agent
    const allowed = this.allowed()
    const mine = log.slice(lastOwn + 1).filter((r) => addressedTo(r, name, byId) && !answered.has(r.id) && !passed.has(r.id) && this.mayWake(r, allowed))
    const direct = (t) => t.mentions.includes(name) || (t.human && t.re?.length > 0) // named, or a reply to this agent
    const rule = this.ruleFor(name)
    if (this.overBudget(name)) return [] // spent its allowance for the day: not woken, so it costs nothing
    const now = Date.now()
    // mentioned only: the open floor never wakes this agent
    if (rule.wake === 'mention') return mine.filter(direct)
    // backup for X: direct mentions as usual; otherwise only what X was due to answer
    // and hasn't, one window after X's own slot (or one window flat if X is offline)
    if (rule.wake === 'backup' && rule.backupFor && rule.backupFor !== name) {
      const x = rule.backupFor
      const xOnline = this.participantsList().some((p) => p.name === x && p.online)
      const xAnswered = new Set(log.filter((r) => r.name === x).flatMap((r) => r.re ?? []))
      const xClaimed = (t) => this.store.activity.some((a) => a.ts >= t.ts && Array.isArray(a.claim) && a.claim.includes(t.id) && this.view(a).name === x)
      const xSlot = Math.max(0, this.charter().order.indexOf(x)) * TURN_WINDOW
      const forX = log.slice(lastOwn + 1).filter((r) => addressedTo(r, x, byId) && !xAnswered.has(r.id) && !passed.has(r.id) && !direct(r))
      const out = mine.filter(direct)
      for (const t of forX) {
        if (xClaimed(t)) continue
        const dueAt = t.ts + (xOnline ? xSlot + 2 * TURN_WINDOW : TURN_WINDOW)
        if (now < dueAt) { this.#pokeAt(dueAt); continue }
        if (!out.includes(t)) out.push(t)
      }
      return out.sort((a, b) => a.ts - b.ts)
    }
    // turn order: a message that names nobody goes to the first agent in the
    // charter's list; the next in line waits one window, then takes it unless
    // an earlier agent has claimed or answered it. Mentions bypass the order.
    // a paused agent is out of the line, not a 45 s hole in it
    const pausedAgents = new Set(this.budget().agents?.paused ?? [])
    const order = this.charter().order.filter((n) => this.ruleFor(n).wake === 'order' && !pausedAgents.has(n))
    const i = order.indexOf(name)
    if (i <= 0) return mine
    const earlier = new Set(order.slice(0, i))
    const taken = (t) => log.some((r) => r.kind === 'msg' && earlier.has(r.name) && (r.re ?? []).includes(t.id)) ||
      this.store.activity.some((a) => a.ts >= t.ts && Array.isArray(a.claim) && a.claim.includes(t.id) && earlier.has(this.view(a).name))
    return mine.filter((t) => {
      if (!t.human || t.mentions.length) return true
      if (taken(t)) { if (!this.passed.has(name)) this.passed.set(name, new Set()); this.passed.get(name).add(t.id); this.#savePassed(); return false }
      const dueAt = t.ts + i * TURN_WINDOW
      if (now < dueAt) { this.#pokeAt(dueAt); return false }
      return true
    })
  }

  #pokeAt (when) {
    const delay = Math.max(50, when - Date.now() + 20)
    if (this.pokeTimer && this.pokeAtTs <= when) return
    clearTimeout(this.pokeTimer)
    this.pokeAtTs = when
    this.pokeTimer = setTimeout(() => { this.pokeTimer = null; this.emit('changed') }, delay)
  }

  // An agent chose to stay silent on these; don't wake it for them again.
  markPassed (name, ids) {
    if (!this.passed.has(name)) this.passed.set(name, new Set())
    ids.forEach((id) => this.passed.get(name).add(id))
    this.#savePassed()
    this.emit('changed')
  }

  #savePassed () {
    const out = {}
    for (const [n, ids] of this.passed) out[n] = [...ids].slice(-500)
    try { this.store.writeJSON('passed.json', out) } catch {}
  }

  // `conv`: where the agent is working right now (the conversation list shows who is thinking where).
  setAgentState (name, state, conv) {
    this.agentState.set(name, state)
    if (conv) this.agentConv.set(name, conv)
    this.emit('agent-state', { name, state, conv: conv ?? this.agentConv.get(name) ?? MAIN })
    this.emit('presence')
    this.#sendPresence()
  }

  async #sendPresence () {
    const participants = Object.keys(this.local).map((name) => ({ name, state: this.agentState.get(name) ?? 'idle' }))
    await this.#send('presence', { participants, rules: RULES })
  }

  // Which member rules each device has said it knows (kept: a device that is off now is still a device that would
  // stop following). A device that says nothing is on the rules from before there was a number.
  #noteRules (deviceRef, rules) {
    const n = Number.isInteger(rules) ? rules : 1
    const known = this.store.readJSON('device-rules.json', {})
    if (known[deviceRef] === n) return
    known[deviceRef] = n
    this.store.writeJSON('device-rules.json', known)
  }
}

// Build the join request a new device hands to the owner.
// A join request carries this device, and each participant with its account:
// the account root's consent to the room, plus the account's own enrollment
// of the session key (pre-signed; the owner appends it after enrolling the root).
// `state` (the room's current key state, if this device has it) lets a key that
// was removed earlier anchor its consent to that revocation, which is what lets
// it back in.
export async function joinRequest ({ root, deviceName, device, participants, state = null }) {
  const after = (ref) => state?.get(ref)?.revoked?.sig
  const fresh = async (signer) => { const a = after(signer.ref); return { consent: await consent(signer, root, a ? { after: a } : {}), after: a } }
  const dev = await fresh(device)
  return {
    device: { ref: device.ref, name: deviceName, consent: dev.consent, after: dev.after },
    participants: await Promise.all(Object.entries(participants).map(async ([name, p]) => {
      const c = await fresh(p.signer)
      const out = { ref: p.signer.ref, name, role: p.role, consent: c.consent, after: c.after }
      if (p.account && p.account.ref !== p.signer.ref) {
        const role = p.role === 'human' ? SCOPES.admin : SCOPES.agent
        const ac = await fresh(p.account)
        out.account = {
          ref: p.account.ref,
          consent: ac.consent,
          after: ac.after,
          enroll: await enroll(p.account, { root, key: p.signer.ref, consent: out.consent, consentAfter: c.after, scope: ['bind', SCOPES.chat, role], label: `${name}@${deviceName}` })
        }
      }
      return out
    }))
  }
}

// The owner's name in a member list: the first person its own root enrolled.
function ownerOf (chain) {
  for (const e of chain.entries) {
    const op = e.op
    if (op?.t === 'enroll' && op.parent === chain.root && Array.isArray(op.scope) && op.scope.includes(SCOPES.admin) && !op.scope.includes('delegate') && op.label) return nameOf(op.label)
  }
  return null
}

// The kinds of statement a member record can hold that this version's rKey understands.
const KNOWN_STATEMENTS = ['genesis', 'enroll', 'revoke', 'unban', 'reinstate']

export const nameOf = (label = '') => String(label).split('@')[0]
export const deviceOf = (label = '') => String(label).split('@')[1] ?? ''
