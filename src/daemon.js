// Boots pearcore for this device and runs every room it's in. Rooms can be
// created or joined while the daemon runs (GUI or CLI); no restart needed.

import { join, resolve, basename, dirname } from 'node:path'
import { cleanPlaces, learnedPlaces, placeFor } from './places.js'
import { trashFolder, trashRefusal } from './trash.js'

// after a sign-in, how long a record that still says "this device is out" is taken for an old one (see #leftAccount)
const SIGN_IN_GRACE = Number(process.env.RKEYCHAT_SIGN_IN_GRACE_MS) || 5 * 60_000
// practice proofs only (scripts/proof-drafts.mjs): the adoption as it was before 2026-12-13's fix, to show the clean-up
const OLD_ADOPT = !!process.env.RKEYCHAT_PRACTICE_OLD_ADOPT && process.env.RKEYCHAT_BOOTSTRAP?.startsWith('127.0.0.1')
// practice proofs only (scripts/proof-project-agent.mjs): a project's agent started as it was until 2026-12-21 (the
// mark before the agent, its name uncut), to show that the project it left without an agent gets one
const OLD_START = !!process.env.RKEYCHAT_PRACTICE_OLD_START && process.env.RKEYCHAT_BOOTSTRAP?.startsWith('127.0.0.1')

// can this device hold project folders and run seats? (the phone runs on Bare: no)
const canHost = () => typeof Bare === 'undefined'

import { slug, seatName, requestsFor, requestOf, pendingProjectsOf } from './project-requests.js'
import { existsSync, readFileSync, readdirSync, appendFileSync, mkdirSync, rmSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { homedir } from 'node:os'
import { loadSettings, saveSettings } from './glossary.js'
import { DOWNLOAD_MODES, downloadRule } from './file-keep.js'
import { writeManifest } from './app-space.js'
import { EventEmitter } from 'node:events'
import { createCore } from 'pearcore/src/core.js'
import { Chain, generate, consent, enroll, signerFromSecret, createSpace } from 'rkey'
import { AccountBook } from './account-book.js'
import { SPACE_FILE } from './room.js'
import { loadConfig, saveConfig, dataDir, participantSigners, rootSigner, deviceSigner, migrate, addParticipant, agentKeyAt, agentKeyFileIn, agentLivingIn, readKeyFile, unusableConfig } from './config.js'
import { RoomStore } from './store.js'
import { keptRoots, findPath } from './kept-path.js'
import { Room, DEVICE_REMOVED, SIGNED_OUT, deviceOf } from './room.js'
import { AgentRunner, askSettings } from './agents.js'
import { parseTools, resolveTools, describeTools } from './tools.js'
import { providerSettings, checkPermissionMode, checkModel, checkProviderName, checkBaseUrl, checkAutoLimit, describeProviders, describeRun, MODE_WORDS, PERMISSION_MODES } from './seat-settings.js'
import { serve } from './server.js'
import { roomCard, readCard } from './room-card.js'
import { leaveSpace } from './space-ask.js'
import { makeTakeover, chainFileOf, keyCode } from './account-move.js'
import { cardFrom } from './old-room-code.js'
import { SCOPES } from './proto.js'
import { DEVICE_WIDE, isTopKey } from './device-signs.js'
import { agentKeyFacts, findAgentFolders, isAgentHome, roomsOfAgent, standingOf } from './agents-back.js'
import { Login } from './login.js'
import { exemptAdmitted } from './admitted-peers.js'
import { startFastVerify, startFastHash } from './fast-verify.js'
import { OLD_LISTS } from './list-cost.js'

const VIAS = ['cli', 'acp']
function checkVia (via) {
  via = String(via ?? 'cli').trim() || 'cli'
  if (!VIAS.includes(via)) throw new Error(`unknown via "${via}" (cli or acp)`)
  return via
}

const ENGINES = ['claude', 'hermes']
function checkEngine (engine) {
  if (engine == null || engine === '') return 'claude'
  engine = String(engine).trim().toLowerCase()
  if (!ENGINES.includes(engine)) throw new Error(`unknown engine "${engine}" (claude or hermes)`)
  return engine
}

async function openCore (cfg, { accessPolicy = null } = {}) {
  // RKEYCHAT_BOOTSTRAP ('host:port'): the one meeting point this copy is given. Only the practice profile of a test
  // build sets it (scripts/start.sh --practice, scripts/practice-network.mjs), so that copy never reaches the real network.
  // `roots`: pearcore keeps no whole path into the data folder either (kept-path.js): its records name the folder
  // `accessPolicy`: the account book's answers for the spaces of the new model (docs/rooms-on-spaces.md); every other
  // space is answered by pearcore's own read list, as before
  const core = await createCore({ rootPath: join(dataDir(), 'pearcore'), bootstrap: process.env.RKEYCHAT_BOOTSTRAP || null, roots: keptRoots(), accessPolicy })
  // pearcore (through c8633de) attaches its file-watcher handlers unbound, so the
  // first change to a shared file crashes the process. Bind them before it starts watching.
  const reg = core.managers?.spaceFiles?.localFileRegistry
  if (reg) for (const m of ['onChangeEvent', 'onDeleteEvent']) if (typeof reg[m] === 'function') reg[m] = reg[m].bind(reg)
  const accounts = await core.accounts.list()
  const { username, password } = cfg.pearcore
  if (!accounts.some((a) => a.username === username)) await core.accounts.create(username, password)
  const creds = await core.accounts.authenticate(username, password)
  return { core, device: deviceSigner(creds.secretKey) }
}

// The device a member list was started on: the first device its key let in (createRoom and a move both write the
// device that holds the key as the list's first entry). { name, ref } or null.
const holderOf = (chain) => { const op = chain?.entries.map((e) => e.op).find((o) => o?.t === 'enroll' && o.label?.startsWith('device:')); return op ? { name: op.label.slice(7), ref: op.key } : null }
const signerOf = (k) => signerFromSecret('bip340', k.secretKey)
// how lately a device must have been heard to count as here
const HEARD = 5 * 60_000
// how long a new project says "the agent is starting" before it says there is none
const STARTING = 3 * 60_000

// The agents running in one room, one runner each: a runner put in place of another stops the one it replaces (else
// both answer every message, 2026-12-13).
class Runners extends Map {
  set (name, runner) { const old = this.get(name); if (old && old !== runner) old.stop?.(); return super.set(name, runner) }
}


// Is this agent an active member of the room (signed in and not removed)? A seat's settings are written only there.
export function seatActiveIn (room, name) {
  return room.participantsList().some((p) => p.name === name && p.role === 'agent' && p.status === 'active')
}

export class App extends EventEmitter {
  constructor ({ cfg, core, device, book = null }) {
    super()
    // the account trees and the spaces of the new model this device knows (docs/rooms-on-spaces.md)
    this.book = book ?? new AccountBook()
    this.cfg = cfg
    this.core = core
    this.device = device
    this.rooms = new Map() // topic -> { room, runners: Map<name, AgentRunner> }
    // a device in one of our projects is never shut out by pearcore's rate limit (admitted-peers.js, 2026-12-28)
    exemptAdmitted(core, () => [...this.rooms.values()].map((r) => r.room))
    // signatures of devices and agents are checked by compiled code from here on, before any member list is read
    // (fast-verify.js, 2026-12-30: 2.3 ms a check on the phone in JavaScript, 0.04 ms compiled)
    if (!OLD_LISTS) { startFastVerify(); startFastHash() }
    this.inflight = new Set()
    if (Number(this.cfg.askMinutes) >= 1) askSettings.minutes = Number(this.cfg.askMinutes) // how long an agent's ask waits (docs/project-agents.md) // project request ids being made right now
    providerSettings.providers = this.cfg.providers ??= {} // where a seat's model is bought from (seat-settings.js)
    this.closing = new Set() // rooms this device is closing itself (their own 'close' must not re-enter removeRoom)
    this.agentErrors = new Map() // `${topic}/${name}` -> { error, at }: an agent that stopped, and why
    this.startErrors = new Map() // topic -> { error, at }: a project's agent that could not be started here, and why
    this.asksFailed = new Set() // requests for an agent that failed in this run: read again at the next start
    this.foundAgents = [] // the agents found in their folders, and where each stands (agentsComeBack)
  }

  // the local person who signs controls here, if any
  get human () { return Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0] ?? null }

  // a seat whose key file is gone is left out (said once); `rkeychat room remove NAME` takes its room and it off for good
  get participants () {
    return participantSigners(this.cfg, {
      onLost: (name, keyFile) => {
        this.#lost ??= new Set()
        if (this.#lost.has(name)) return
        this.#lost.add(name)
        console.warn(`[${name}] its key file is gone (${keyFile}): the seat is left out until the folder is back, or remove it`)
      }
    })
  }
  #lost

  // The one identity root for this person. Every room they create hangs off it.
  // (Software key for now; a Satochip / Keycard signer drops in here later.)
  //
  // A device of an account whose key is on another device never makes one of its own (2026-12-13: the MacBook, back
  // as a new device of the account the phone holds, made "The Flea Problem" and "Library" under a key it made without
  // a word, so no other device was let in and the phone never saw them). The one exception is the move of the
  // account itself, which makes the new key on purpose (`forMove`). A project such a device makes is a draft under
  // its own draft key, until the account's device signs it in (#askAdopt).
  root ({ forMove = false } = {}) {
    const elsewhere = forMove ? null : this.#keyElsewhere()
    if (elsewhere) throw Object.assign(new Error(`the account's key is on ${elsewhere}: this device does not make a key of its own`), { code: 'KEY_ELSEWHERE', holder: elsewhere })
    if (!this.cfg.root) {
      const k = this.nextRoot ?? generate('bip340')
      this.nextRoot = null
      this.cfg.root = { suite: 'bip340', secretKey: k.secretKey }
      saveConfig(this.cfg)
    }
    return rootSigner(this.cfg)
  }

  /** The device holding the key of the account this device is in, when that is another device; else null. */
  #keyElsewhere () {
    const acct = this.#accountRooms().find((room) => room.chain)
    if (!acct) return null
    if (this.cfg.root && rootSigner(this.cfg).ref === acct.chain.root) return null
    return holderOf(acct.chain)?.name ?? 'another device'
  }

  /** This device's own key for the projects it makes before the account's device has signed them in: one per
   *  device, named for what it is (never taken for the account's key). */
  #draftSigner () {
    if (!this.cfg.draftKey) {
      // a key this device made for itself while the account's is elsewhere (the one of 2026-12-13) is that key: kept,
      // under its right name, and the account's slot left empty, as on any device of the account
      const root = this.cfg.root
      if (root && this.#keyElsewhere()) {
        this.cfg.draftKey = { ...root, at: Date.now(), was: 'root' }
        delete this.cfg.root
      } else {
        const k = generate('bip340')
        this.cfg.draftKey = { suite: 'bip340', secretKey: k.secretKey, at: Date.now() }
      }
      try { saveConfig(this.cfg) } catch (err) {
        // not saved: the config in memory goes back to what is on the disk, or every later save is refused too
        delete this.cfg.draftKey
        if (root) this.cfg.root = root
        throw err
      }
      if (root && !this.cfg.root) console.log('[account] this device held a key of its own while another device holds the account\'s: it is kept as this device\'s draft key')
    }
    return signerFromSecret(this.cfg.draftKey.suite, this.cfg.draftKey.secretKey)
  }

  async init () {
    // Every room must have its pearcore space (or pending link) under it. A record can
    // go missing after the join (pearcore used to delete every pending link on any sync),
    // and a room without a space is deaf: it opens, but hears and sends nothing.
    const list = await this.core.space.list()
    for (const rcfg of this.cfg.rooms) {
      if (!list.some((s) => s.topicHash === (rcfg.space ?? rcfg.topic))) {
        try { await this.core.space.join(rcfg.sharelink); console.log(`[${rcfg.name}] re-joined its space`) } catch (err) { console.error(`[${rcfg.name}] couldn't join its space:`, err.message) }
      }
      if (rcfg.pendingJoin) { delete rcfg.pendingJoin; saveConfig(this.cfg) }
      await this.#open(rcfg)
    }
    // the agents this computer forgot come back by themselves, once the projects are open (src/agents-back.js)
    setTimeout(() => this.agentsComeBack().catch((err) => console.error('[agents]', err.message)), 4000).unref?.()
    // projects made here under a key that is not the account's: asked into the account
    setTimeout(() => this.#draftsFound().catch((err) => console.error('[account] drafts:', err.message)), 5000).unref?.()
  }

  async #open (rcfg) {
    // a draft (made here while the account's key is elsewhere) is owned here by this device's draft key
    const root = rcfg.draft ? this.#draftSigner() : this.cfg.root && rootSigner(this.cfg)
    const participants = this.participants
    const room = new Room({
      core: this.core,
      store: new RoomStore(join(dataDir(), rcfg.dir), { roots: keptRoots() }),
      room: rcfg,
      device: this.device,
      root: root && root.ref === rcfg.root ? root : null,
      participants,
      book: this.book,
      downloads: () => this.downloads(),
      // the account's switch, per computer: whether it may sign its agents in (cfg.signersOff, on this device only)
      signers: (ref) => !(this.cfg.signersOff ?? []).some((x) => x.ref === ref)
    })
    room.on('error', (err) => console.error(`[room ${rcfg.name}]`, err?.stack ?? err))
    room.on('agent-error', (e) => console.error(`[${rcfg.name} · ${e.name}]`, e.error))
    room.on('fork', (f) => console.error(`[${rcfg.name}] rKey chain FORK at seq`, f.seq))
    room.on('renamed', () => { saveConfig(this.cfg); this.emit('room-renamed', this.rooms.get(rcfg.topic)) })
    // an owner we already trust signed this device into another room: join it
    // another of the owner's devices asks this one to hold a project (docs/projects-home-and-sync.md §1):
    // the control is account-gated in #admits, so arriving here means the owner's own key signed it
    // a project made on another of the account's devices while the key was here elsewhere: signed in here
    // (#adopt), and the answer taken on the device that made it (#adopted). Account-gated, like 'project'.
    room.on('record', (rec) => {
      if (rec.kind !== 'control' || rec.to !== this.device.ref) return
      if (rec.action === 'adopt') this.#adopt(rec.id, room).catch((err) => console.error(`[account] "${rec.name}" could not be signed into the account: ${err.message}; tried again at the next start`))
      if (rec.action === 'adopted') this.#adopted(rec.id, room).catch((err) => console.error(`[account] the account's answer for a draft could not be taken: ${err.message}`))
      if (rec.action === 'agent-ask') this.#agentAsked(rec.id, room)
    })
    // a project made on another device of the account: this computer holds a folder for it, and starts its agent
    // when it was chosen (#follow)
    const follow = () => this.#follow(room).catch((err) => console.error(`[${rcfg.name}] ${err.message}`))
    room.on('record', (rec) => { if (rec.kind === 'control' && rec.action === 'app') follow() })
    room.on('chain', follow)
    room.on('record', (rec) => {
      if (rec.kind !== 'control' || rec.action !== 'project' || rec.home?.device !== this.device.ref) return
      // the event carries the viewed record (its `name` is the author); #projectRequested reads the signed one
      this.#projectRequested(rec.id, room)
    })
    // one of the owner's devices (the phone, mostly) changed a seat's settings from the bot's profile: the device
    // that hosts the seat applies them and writes back how the seat now runs (docs/project-agents.md "The bot's
    // settings"). Account-gated in #admits, like 'project'.
    room.on('seat', (rec) => this.#seatControl(rec, room))
    // a seat in Auto whose grant ran out (so many minutes or turns, its own or the room's cap): back to its old mode
    room.on('auto-over', ({ name, why }) => this.#autoOver(name, why))
    room.on('auto-turn', () => saveConfig(this.cfg)) // the turn count lives on the bridge object, which is the config's
    // once the chain is there (loaded from disk a moment after start, or when it first arrives): say how the seats
    // hosted here run, if the room's newest word on them is stale or missing
    const announce = () => { if (this.rooms.has(rcfg.topic) && room.state) this.#announceStaleSeats(room) }
    room.once('chain', () => setTimeout(announce, 2000).unref?.())
    setTimeout(announce, 3500).unref?.()
    // the owner deleted this space from another device: one of the owner's own devices takes it off itself; a
    // member's device keeps what it has, read-only (its seats stop), until the person removes it
    room.on('closed', (rec) => {
      if (this.closing.has(rcfg.topic)) return
      this.#roomClosed(room, `${rec.name}${rec.device ? `@${rec.device}` : ''}`)
    })
    // a proposal (or its answer) between the owner's devices: the pages show it under Activity
    room.on('record', (rec) => { if (rec.kind === 'control' && (rec.action === 'propose' || rec.action === 'resolve')) this.emit('proposals-changed') })
    // a device of the account signed out by itself: the device that holds the account key writes it down
    room.on('record', (rec) => { if (rec.kind === 'control' && rec.action === 'device-out') this.#deviceOutSaid(rec, room).catch((err) => console.error('[account]', err.message)) })
    // this device was taken out of the account (the record the root signed says so): the project goes from here
    room.on('chain', () => this.#leftAccount(room))
    // a member list that changed may let one of this computer's agents in (or the account's notices change)
    room.on('chain', () => this.#agentsSoon())
    room.on('presence', (e) => { if (e?.remote) this.#agentsSoon(15_000) })
    room.on('sign-no', () => this.#agentsSoon())
    // why an agent stopped, for the line above the field (piece 3): kept until it is started again or answers
    room.on('agent-error', ({ name, error }) => { this.agentErrors.set(`${rcfg.topic}/${name}`, { error, at: Date.now() }); room.emit('changed') })
    room.on('agent-state', ({ name, state }) => { if (state && state !== 'error' && state !== 'offline') this.agentErrors.delete(`${rcfg.topic}/${name}`) })
    room.on('invite', async ({ card, code, from }) => {
      try {
        const inv = cardFrom({ card, code })
        if (this.rooms.has(inv.topic) || inv.root !== rcfg.root) return
        // this device signed out and the account has not written it down yet: it takes no new project meanwhile
        if (this.cfg.signedOut && this.#ownersDevice(room)) return
        await this.joinRoom(inv)
        console.log(`joined "${inv.name}" (invited via "${from}")`)
      } catch (err) { console.error('[invite]', err.message) }
    })
    // a move of the account (docs/moving-the-account-key.md): asked here, followed here, or heard of on the mover
    room.on('takeover', () => this.emit('account-changed'))
    room.on('old-key', () => this.emit('account-changed'))
    room.on('switch', (sw) => { this.#switchRoom(room, sw).catch((err) => { room.switching = false; console.error(`[account] ${rcfg.name}: could not follow the move:`, err.message) }) })
    room.on('followed', (f) => this.#followed(room, f))
    await room.start()
    const runners = new Runners()
    for (const [name, p] of Object.entries(participants)) {
      if (p.role === 'agent') runners.set(name, new AgentRunner(room, name, p.bridge ?? { kind: 'stream' }))
    }
    this.rooms.set(rcfg.topic, { room, runners })
    // a config key that the room doesn't know is the silent way an agent goes deaf: say so
    const check = () => { for (const [name, p] of Object.entries(participants)) { const ref = room.local[name]?.signer.ref; if (room.state && ref && !room.state.isActive(ref)) console.error(`[${rcfg.name}] WARNING: ${name}'s key on this device (${ref.slice(0, 24)}…) is ${room.state.status(ref)} here; it can't post or be woken. Ask the owner for an invitation to "${rcfg.name}" and use it here: rkeychat room join LINK.`) } }
    room.on('chain', check); setTimeout(check, 3000).unref?.()
    // practice proofs only: 2026-12-13's mistake replayed, every agent of this computer signed into an adopted draft as
    // soon as this computer may sign agents in there (the MacBook already could)
    if (OLD_ADOPT && rcfg.draftWas) {
      const replay = () => {
        if (rcfg.draftWas.replayed || !room.canSignAgents()) return
        rcfg.draftWas.replayed = true
        for (const [name, p] of Object.entries(room.local)) if (p.role === 'agent') room.signAgentIn(name).catch(() => {})
      }
      room.on('chain', replay); setTimeout(replay, 3000).unref?.()
    }
    // the record read from disk at the start may already say this device was taken out of the account
    setTimeout(() => { if (this.rooms.get(rcfg.topic)?.room === room) this.#leftAccount(room) }, 3200).unref?.()
    this.emit('room-added', this.rooms.get(rcfg.topic))
    // what this room already holds for us: a close we missed, or project requests still to honour (one that
    // arrived while the daemon was down, or failed last time)
    setTimeout(() => {
      if (!this.rooms.has(rcfg.topic)) return
      if (room.closed() && !room.isOwner) { this.#roomClosed(room, 'its owner'); return }
      for (const r of requestsFor(room.projectRequests(), this.device.ref, { done: this.cfg.projectRequests ?? [], inflight: this.inflight })) this.#projectRequested(r.id, room)
      this.#follow(room).catch((err) => console.error(`[${rcfg.name}] ${err.message}`))
      this.#draftsIn(room)
      if (rcfg.draftWas && !OLD_ADOPT) this.#draftAgentsOnly(room, rcfg)
    }, 500).unref?.()
    // what came in a catch-up after a reconnect (stored quietly: no 'record' event for each)
    room.on('caught-up', () => { this.#draftsIn(room); this.#follow(room).catch((err) => console.error(`[${rcfg.name}] ${err.message}`)) })
    // a project this device moved to its own key, and the record that tells everybody is not in it (the device
    // was stopped between the two): it is made now
    await this.#tellMove(room).catch((err) => console.error(`[account] ${rcfg.name}: the move is made here and could not be said to the others (${err.message}): said at the next start`))
    return room
  }

  // "This account moved to a new key", said in a project this device moved: the record every other device and
  // person is asked by. Made once per move. The move is on this device's disk before it is said, so a device that
  // stops in between would hold a moved project nobody was told about: every opening of the project looks.
  async #tellMove (room) {
    const last = room.cfg.before?.at(-1)
    if (!last?.statement || !room.isOwner || last.statement.to !== room.cfg.root || !this.human) return false
    if (room.store.ordered.some((r) => r.kind === 'control' && r.action === 'takeover' && r.move?.statement?.sig === last.statement.sig)) return false
    await room.control(this.human, 'takeover', { move: { statement: last.statement, sharelink: room.cfg.sharelink } })
    return true
  }

  // A project agent: a Claude Code conversation that lives in `dir`, with its own key
  // in `dir/.rkeychat/agent.json`. Added live — no daemon restart — and signed into
  // every room this device owns right away; rooms owned elsewhere need an invitation
  // from their owner (rkeychat room join LINK) and the owner's yes, like any new key on this device.
  // A new agent starts in Auto (Guy, 2026-12-24: "Starts in Auto mode"): in Edits it stopped at its first web page,
  // search or command on a permission that waited a day unseen. Auto with no limit; a project's cap on Auto still
  // holds, and when it runs out the agent is in Edits. Its mode is said once where it arrives (#arrives).
  async addAgent ({ name, dir, permissionMode = 'auto', tools, model = null, via = 'cli', engine = 'claude', profile = null, rooms = null }) {
    name = String(name ?? '').trim().toLowerCase()
    permissionMode = checkPermissionMode(permissionMode ?? 'auto')
    model = checkModel(model)
    engine = checkEngine(engine)
    const cleanProfile = typeof profile === 'string' && profile.trim() ? profile.trim() : null
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)) throw new Error('an agent name is 1-40 characters: letters, digits, - and _')
    if (this.cfg.participants[name]) throw new Error(`there is already a participant called ${name} on this device`)
    dir = resolve(String(dir ?? '').trim() || process.cwd())
    if (!existsSync(dir)) throw new Error(`no such folder: ${dir}`)
    const keyFile = agentKeyFileIn(dir)
    // `tools` is what it may do without asking (src/tools.js): a preset name, or a list.
    // Unset means the lab preset; `none` is the old behaviour (ask, so headless: refuse).
    tools = parseTools(tools)
    if (tools !== undefined) resolveTools(tools, dir) // throws on an unknown preset, before anything is written
    // `via` is how the daemon drives the agent: `cli` (claude -p, stream-json) or `acp`
    // (the Agent Client Protocol adapter, src/acp.js). Hermes engine always uses ACP.
    via = engine === 'hermes' ? 'acp' : checkVia(via)
    const bridge = { kind: 'claude', dir, permissionMode, ...(permissionMode === 'auto' ? { auto: { since: Date.now(), ...checkAutoLimit(), used: 0, back: 'acceptEdits' } } : {}), ...(via === 'acp' ? { via } : {}), ...(engine !== 'claude' ? { engine } : {}), ...(cleanProfile ? { profile: cleanProfile } : {}), ...(tools !== undefined ? { tools } : {}), ...(model ? { model } : {}) }
    // the device's choice from setup (settings.agent): a provider's name puts every new seat on it; 'claude' or
    // nothing leaves the seat on this computer's login
    const chosen = loadSettings().agent
    if (chosen && chosen !== 'claude' && this.cfg.providers?.[chosen]) bridge.provider = chosen
    // the agent that already lives in this folder comes back under its own key (src/config.js, addParticipant)
    const kept = !!agentKeyAt(keyFile)
    addParticipant(this.cfg, name, { role: 'agent', bridge, keyFile })
    saveConfig(this.cfg)
    // the key is a secret: keep it out of the project's git history
    try {
      const gi = join(dir, '.gitignore')
      const cur = existsSync(gi) ? readFileSync(gi, 'utf8') : ''
      if (existsSync(join(dir, '.git')) && !/^\.rkeychat\/?$/m.test(cur)) appendFileSync(gi, `${cur && !cur.endsWith('\n') ? '\n' : ''}.rkeychat/\n`)
    } catch {}
    const p = this.participants[name]
    const enrolled = []
    // `rooms`: only these (a project's seat belongs to its project); default every room this device owns
    for (const { room, runners } of this.rooms.values()) {
      if (rooms && !rooms.includes(room.topic)) continue
      room.local[name] = p
      runners.set(name, new AgentRunner(room, name, bridge))
      if (room.isOwner) {
        try {
          await room.approve({ participants: [{ ref: p.signer.ref, name, role: 'agent', consent: await consent(p.signer, room.cfg.root) }] })
          enrolled.push(room.cfg.name)
        } catch (err) { console.error(`[${room.cfg.name}] could not enroll ${name}:`, err.message) }
      }
    }
    for (const { room } of this.rooms.values()) if (room.local[name] === p) this.#arrives(room, name)
    this.emit('agents-changed')
    return { name, dir, keyFile, ref: p.signer.ref, account: p.account?.ref ?? null, enrolled, kept, tools: describeTools(tools), via, engine, ...(cleanProfile ? { profile: cleanProfile } : {}) }
  }

  // How long an agent's ask waits for a person: per seat (its bridge), else the device default (config.json
  // askMinutes), else a day. Live: the runners read it on the next ask.
  setAskMinutes (name, minutes, { quiet = false } = {}) {
    const n = Number(minutes)
    if (!(n >= 1 && n <= 1440)) throw new Error('ask minutes must be between 1 and 1440 (a day)')
    if (name) {
      const raw = this.cfg.participants[name]
      if (!raw) throw new Error(`no agent ${name} on this device`)
      if (raw.bridge?.kind !== 'claude') throw new Error(`${name} is not a project agent`)
      raw.bridge.askMinutes = n
      for (const { runners } of this.rooms.values()) { const r = runners.get(name); if (r?.bridge) r.bridge.askMinutes = n }
    } else {
      this.cfg.askMinutes = n
      askSettings.minutes = n
    }
    saveConfig(this.cfg)
    if (name && !quiet) this.announceSeat(name)
    return { name: name ?? null, minutes: n, default: this.cfg.askMinutes ?? askSettings.minutes }
  }

  #claudeSeat (name) {
    const raw = this.cfg.participants[name]
    if (!raw) throw new Error(`no agent ${name} on this device`)
    if (raw.bridge?.kind !== 'claude') throw new Error(`${name} is not a project agent (its bridge is ${raw.bridge?.kind ?? 'stream'})`)
    return raw
  }

  // ---- a seat's settings, as the room sees them ----

  // Does this device host the seat (its folder and process are here)?
  #hosts (name) { const p = this.cfg.participants[name]; return !!(p && p.role === 'agent' && p.bridge?.kind === 'claude') }

  // How a seat runs, for the 'seat' control this device writes back and for the snapshot's seat rows.
  seatState (name) {
    const b = this.cfg.participants[name]?.bridge ?? {}
    return { permissionMode: b.permissionMode ?? 'acceptEdits', auto: b.permissionMode === 'auto' ? (b.auto ?? null) : null, model: b.model ?? null, provider: b.provider ?? null, askMinutes: b.askMinutes ?? null, via: b.via ?? 'cli', dir: b.dir ?? null, providers: describeProviders(this.cfg.providers).map(({ name, hasToken }) => ({ name, hasToken })) }
  }

  // A seat's Auto grant ran out: back to the mode it had, said in every room it sits in, and announced.
  #autoOver (name, why) {
    const raw = this.cfg.participants[name]
    if (!this.#hosts(name) || raw.bridge.permissionMode !== 'auto') return
    const b = raw.bridge.auto?.back
    const back = b && b !== 'auto' && PERMISSION_MODES.includes(b) ? b : 'default'
    this.setPermissionMode(name, back, { quiet: true })
    for (const { room } of this.rooms.values()) {
      if (room.local[name] && room.state) room.activity(name, `auto is over (${why}): back to ${MODE_WORDS[back].name}`).catch(() => {})
    }
    this.announceSeat(name)
  }

  // A 'seat' control arrived (the view: `name` is its author). A request for a seat hosted here is applied, then this
  // device writes back how the seat now runs (`applied: true`); echoes and other hosts' seats are left alone.
  // A request that cannot be honoured (a provider this host does not have) is said in the seat's activity.
  #seatControl (rec, room) {
    const name = rec.agent
    if (!this.#hosts(name) || !room.local[name] || rec.seat?.applied) return
    const s = rec.seat ?? {}
    try {
      if (s.via !== undefined) this.setAgentVia(name, s.via, { quiet: true })
      if (s.permissionMode !== undefined || s.auto !== undefined) this.setPermissionMode(name, s.permissionMode ?? 'auto', { quiet: true, auto: s.auto })
      if (s.model !== undefined || s.provider !== undefined) this.setAgentModel(name, { model: s.model, provider: s.provider }, { quiet: true })
      if (s.askMinutes !== undefined) this.setAskMinutes(name, s.askMinutes, { quiet: true })
    } catch (err) {
      room.activity(name, `could not change the settings ${rec.name}${rec.device ? ` (${rec.device})` : ''} asked for: ${err.message}`).catch(() => {})
    }
    this.announceSeat(name)
  }

  // Write how a seat hosted here runs into every room it sits in, signed by this device's human (one of the
  // owner's keys, or the control is not admitted anywhere and there is nothing to say).
  announceSeat (name) {
    if (!this.#hosts(name)) return
    const seat = { ...this.seatState(name), applied: true }
    for (const { room } of this.rooms.values()) this.#announceSeatIn(room, name, seat)
  }

  // An agent arrives in a project: how it runs, written once with `arrived`, which the conversation draws as its one
  // small line ("@name joined · Auto"; Guy, 2026-12-24: "one little indicator ... when the agent spawns with its
  // announcement and mode"). Where the owner has yet to let it in, it is said when that happens. Never from a start
  // or a settings change: those write the plain description, which draws nothing.
  #arrives (room, name) {
    const say = () => {
      if (!this.rooms.has(room.topic) || !room.local[name] || !this.#hosts(name)) return true // gone: nothing to say
      if (!room.state || !seatActiveIn(room, name)) return false
      this.#announceSeatIn(room, name, { ...this.seatState(name), applied: true, arrived: true })
      return true
    }
    if (say()) return
    const again = () => { if (say()) room.off('chain', again) }
    room.on('chain', again)
  }

  #announceSeatIn (room, name, seat = { ...this.seatState(name), applied: true }) {
    const human = this.human
    const h = human ? room.local[human] : null
    if (!room.local[name] || !h || !room.state || !room.isOwnerKey(h.signer.ref)) return
    // only where the agent is an active member: a seat that left a room (or was never let in) is not described
    // there. Without this every start wrote each such seat again into every room, because the check that something
    // is already said (seatsFromLog) counts active agents only; on 2026-12-15 Guy's rooms held hundreds of them and
    // every page of history was full of them, so the conversations opened empty.
    if (!seatActiveIn(room, name)) return
    room.control(human, 'seat', { agent: name, seat }).catch((err) => console.error(`[${room.cfg.name}] seat ${name}:`, err.message))
  }

  // At start: a seat whose room has no (or an older) description of how it runs gets one, so a phone that opens
  // the bot's profile sees the truth. Nothing is written when the newest description already matches. Only this
  // room is written: each room runs this for itself (2026-11-23: writing every room from every room's check put
  // six copies of the same control into each room at one start).
  #announceStaleSeats (room) {
    const known = new Map(room.seatsFromLog().map((s) => [s.name, s]))
    for (const name of Object.keys(this.cfg.participants)) {
      if (!this.#hosts(name) || !room.local[name] || !seatActiveIn(room, name)) continue
      const now = this.seatState(name)
      const k = known.get(name)
      const same = k && ['permissionMode', 'model', 'provider', 'askMinutes', 'via', 'dir'].every((f) => (k[f] ?? null) === (now[f] ?? null)) && JSON.stringify(k.providers) === JSON.stringify(now.providers) && JSON.stringify(k.auto ?? null) === JSON.stringify(now.auto ?? null)
      if (!same) this.#announceSeatIn(room, name, { ...now, applied: true })
    }
  }

  // The seat's permission mode (default = ask, acceptEdits, plan, auto; never bypass). Live: open ACP sessions
  // switch now; cli processes are retired and the next turn starts with the flag.
  // Auto takes a grant `{ minutes, turns }` (nothing = no limit) and remembers the mode to go back to when it runs
  // out; setting Auto again starts the clock and the count over.
  setPermissionMode (name, mode, { quiet = false, auto } = {}) {
    const raw = this.#claudeSeat(name)
    mode = checkPermissionMode(mode)
    const prev = raw.bridge.permissionMode ?? 'acceptEdits'
    if (mode === 'auto') raw.bridge.auto = { since: Date.now(), ...checkAutoLimit(auto), used: 0, back: prev === 'auto' ? (raw.bridge.auto?.back ?? 'default') : prev }
    else delete raw.bridge.auto
    raw.bridge.permissionMode = mode
    saveConfig(this.cfg)
    for (const { runners } of this.rooms.values()) runners.get(name)?.applyMode?.(mode)
    this.emit('agents-changed')
    if (!quiet) this.announceSeat(name)
    return { name, permissionMode: mode, auto: raw.bridge.auto ?? null, run: describeRun(raw.bridge) }
  }

  // The seat's model (null: the login's default) and provider (null: this computer's Claude login). A provider must
  // exist on this device before a seat may name it. A model change is live in ACP sessions; a provider change
  // retires the processes, since the environment is fixed at spawn.
  setAgentModel (name, { model, provider } = {}, { quiet = false } = {}) {
    const raw = this.#claudeSeat(name)
    if (model !== undefined) {
      const m = checkModel(model)
      if (m) raw.bridge.model = m; else delete raw.bridge.model
    }
    let providerChanged = false
    if (provider !== undefined) {
      const p = provider == null || provider === '' || provider === 'claude' ? null : checkProviderName(provider)
      if (p && !this.cfg.providers?.[p]) throw new Error(`no provider "${p}" on this device (rkeychat provider set ${p} URL)`)
      providerChanged = (raw.bridge.provider ?? null) !== p
      if (p) raw.bridge.provider = p; else delete raw.bridge.provider
    }
    saveConfig(this.cfg)
    for (const { runners } of this.rooms.values()) {
      const r = runners.get(name)
      if (!r) continue
      if (providerChanged) r.reconfigured?.()
      else if (model !== undefined) r.applyModel?.(raw.bridge.model ?? null)
    }
    this.emit('agents-changed')
    if (!quiet) this.announceSeat(name)
    return { name, model: raw.bridge.model ?? null, provider: raw.bridge.provider ?? null, run: describeRun(raw.bridge) }
  }

  // A provider on this device: a name, the base URL Claude Code is pointed at, and the token (kept, never shown).
  // Setting one again without a token keeps the token it has.
  setProvider (name, { baseUrl, token } = {}) {
    name = checkProviderName(name)
    const cur = this.cfg.providers?.[name] ?? {}
    const next = { baseUrl: baseUrl !== undefined ? checkBaseUrl(baseUrl) : cur.baseUrl, token: token ? String(token).trim() : cur.token }
    if (!next.baseUrl) throw new Error('a provider needs a base URL')
    this.cfg.providers ??= {}
    this.cfg.providers[name] = next
    providerSettings.providers = this.cfg.providers
    saveConfig(this.cfg)
    // seats on it were started with the old URL or token; every seat's description carries the provider list
    for (const [seat, p] of Object.entries(this.cfg.participants)) {
      if (p.bridge?.provider === name) for (const { runners } of this.rooms.values()) runners.get(seat)?.reconfigured?.()
      this.announceSeat(seat)
    }
    return describeProviders(this.cfg.providers).find((p) => p.name === name)
  }

  removeProvider (name) {
    name = checkProviderName(name)
    if (!this.cfg.providers?.[name]) throw new Error(`no provider "${name}" on this device`)
    const using = Object.entries(this.cfg.participants).filter(([, p]) => p.bridge?.provider === name).map(([n]) => n)
    if (using.length) throw new Error(`${using.map((n) => '@' + n).join(', ')} still run${using.length === 1 ? 's' : ''} on ${name}; put them back on the login first (rkeychat agent model NAME --provider claude)`)
    delete this.cfg.providers[name]
    providerSettings.providers = this.cfg.providers
    saveConfig(this.cfg)
    for (const seat of Object.keys(this.cfg.participants)) this.announceSeat(seat)
    return { removed: name }
  }

  providers () { return describeProviders(this.cfg.providers) }

  // Switch a project agent between the two ways of driving Claude Code. Live: its process
  // is retired (after its turn, if one is in flight); the next turn starts the other kind,
  // resuming the same conversation by session id.
  setAgentVia (name, via, { quiet = false } = {}) {
    const raw = this.cfg.participants[name]
    if (!raw) throw new Error(`no agent ${name} on this device`)
    if (raw.bridge?.kind !== 'claude') throw new Error(`${name} is not a project agent (its bridge is ${raw.bridge?.kind ?? 'stream'})`)
    via = checkVia(via)
    if (via === 'acp') raw.bridge.via = 'acp'; else delete raw.bridge.via
    saveConfig(this.cfg)
    for (const { runners } of this.rooms.values()) runners.get(name)?.reconfigured?.()
    this.emit('agents-changed')
    if (!quiet) this.announceSeat(name)
    return { name, via }
  }

  // Switch a project agent's ACP engine (claude | hermes) and optional Hermes profile. Live: retires the
  // process after any active turn; the next turn spawns the new ACP engine.
  setAgentEngine (name, engine, { profile = undefined, quiet = false } = {}) {
    const raw = this.cfg.participants[name]
    if (!raw) throw new Error(`no agent ${name} on this device`)
    if (raw.bridge?.kind !== 'claude') throw new Error(`${name} is not a project agent (its bridge is ${raw.bridge?.kind ?? 'stream'})`)
    engine = checkEngine(engine)
    if (engine === 'hermes') {
      raw.bridge.engine = 'hermes'
      raw.bridge.via = 'acp'
      if (profile !== undefined) {
        const clean = typeof profile === 'string' && profile.trim() ? profile.trim() : null
        if (clean) raw.bridge.profile = clean; else delete raw.bridge.profile
      }
    } else {
      delete raw.bridge.engine
      delete raw.bridge.profile
    }
    saveConfig(this.cfg)
    for (const { runners } of this.rooms.values()) runners.get(name)?.reconfigured?.()
    this.emit('agents-changed')
    if (!quiet) this.announceSeat(name)
    return { name, engine, via: raw.bridge.via ?? 'cli', profile: raw.bridge.profile ?? null }
  }

  // Change what a project agent may do without asking. Live: its process is retired (after
  // its turn, if one is in flight) and the next turn starts one with the new flags.
  setAgentTools (name, tools) {
    const raw = this.cfg.participants[name]
    if (!raw) throw new Error(`no agent ${name} on this device`)
    if (raw.bridge?.kind !== 'claude') throw new Error(`${name} is not a project agent (its bridge is ${raw.bridge?.kind ?? 'stream'}); tools apply to project agents only`)
    tools = parseTools(tools) ?? 'lab'
    resolveTools(tools, raw.bridge.dir)
    if (tools === 'lab') delete raw.bridge.tools; else raw.bridge.tools = tools
    saveConfig(this.cfg)
    // the runners hold the same bridge object (participantSigners passes it through), so
    // they already see the change; retire the processes that were started with the old flags
    for (const { runners } of this.rooms.values()) runners.get(name)?.reconfigured?.()
    this.emit('agents-changed')
    return { name, tools: describeTools(tools) }
  }

  agents () {
    return Object.entries(this.cfg.participants).filter(([, p]) => p.role === 'agent').map(([name, p]) => ({
      name, bridge: p.bridge?.kind ?? 'stream', engine: p.bridge?.kind === 'claude' ? (p.bridge.engine ?? 'claude') : null, profile: p.bridge?.profile ?? null, via: p.bridge?.kind === 'claude' ? (p.bridge.via ?? 'cli') : null, dir: p.bridge?.dir ?? null, keyFile: p.keyFile ?? null, ref: p.ref,
      tools: p.bridge?.kind === 'claude' ? describeTools(p.bridge.tools) : null,
      ...(p.bridge?.kind === 'claude' ? { permissionMode: p.bridge.permissionMode ?? 'acceptEdits', auto: p.bridge.permissionMode === 'auto' ? (p.bridge.auto ?? null) : null, model: p.bridge.model ?? null, provider: p.bridge.provider ?? null, askMinutes: p.bridge.askMinutes ?? null, run: describeRun(p.bridge) } : {}),
      sessions: p.keyFile ? (() => { try { return readKeyFile(p.keyFile).sessions ?? {} } catch { return {} } })() : {},
      rooms: [...this.rooms.values()].map(({ room, runners }) => ({ name: room.cfg.name, topic: room.topic, enrolled: !!(room.state && room.local[name] && room.state.isActive(room.local[name].signer.ref)), state: room.agentState.get(name) ?? 'idle', busy: !!runners.get(name)?.busy }))
    }))
  }

  // One agent across every project this device is in (Guy, 2026-12-15: "the projects they are a part of"): where it
  // is a member now, and its home: the project whose folder it works in, 'none' for an agent with a folder of its own
  // (workspace/agents/<name>), or, for an agent of another computer, the project named after it (agents are named
  // after their project); null when that cannot be told.
  agentWhere (name) {
    name = String(name ?? '')
    const rooms = [...this.rooms.values()].map(({ room }) => room)
    const dir = this.cfg.participants[name]?.role === 'agent' ? (this.cfg.participants[name].bridge?.dir ?? null) : null
    let home = null
    if (dir) home = isAgentHome(dir, name) ? 'none' : (rooms.find((r) => r.cfg.folder === dir)?.topic ?? null)
    if (!home) home = rooms.find((r) => seatName(r.cfg.name) === name)?.topic ?? null
    const device = this.cfg.participants[name] ? this.cfg.deviceName : (this.devices().find((d) => d.agents?.includes(name))?.name ?? null)
    const inRooms = rooms.filter((r) => r.participantsList().some((p) => p.name === name && p.role === 'agent' && p.status === 'active'))
    return { name, home, device, local: !!dir, rooms: inRooms.map((r) => ({ name: r.cfg.name, topic: r.topic })) }
  }

  find (key) {
    if (!key) return this.rooms.values().next().value ?? null
    return this.rooms.get(key) ?? [...this.rooms.values()].find((r) => r.room.cfg.name === key) ?? null
  }

  list () {
    return [...this.rooms.values()].map(({ room }) => {
      const active = room.participantsList().filter((p) => p.status === 'active')
      const l = room.lastMessage()
      return {
        name: room.cfg.name,
        topic: room.topic,
        owner: room.isOwner,
        // one of the owner's own devices (the phone too): it may propose what only the key holder can do
        ownerDevice: this.#ownersDevice(room),
        // the owner deleted the space: this copy is read-only ({ by, device, ts }), else null
        closed: (() => { const c = room.closedBy(); return c ? { by: c.name, device: c.device || null, ts: c.ts } : null })(),
        admitted: !!room.chain,
        members: active.length,
        people: active.map((p) => ({ name: p.name, role: p.role, online: p.online, local: p.local })),
        last: l ? { name: l.name, text: l.text || (l.att?.length ? 'Voice memo' : ''), ts: l.ts } : null,
        // projects and conversations (docs/projects-api.md)
        folder: room.cfg.folder ?? null,
        app: room.appInfo(),
        convs: room.conversations().map(({ conv, title, archived, last, count, busy }) => ({ conv, title, archived, last, count, busy }))
      }
    })
  }

  // A project: a room bound to a folder on this device, with its own seat (a project agent in that
  // folder, driven over ACP unless said otherwise) and the signed note that says what the room is.
  // One gesture from the shell: drop a folder, and the room, the chain, the seat and the note exist.
  async createProject ({ folder, name, agent, via = 'acp', engine = 'claude', profile = null, org, request } = {}) {
    if (!canHost()) throw new Error('this device cannot hold a project; pick one of your computers')
    folder = resolve(String(folder ?? '').trim())
    if (!folder || !existsSync(folder)) throw new Error(`no such folder: ${folder}`)
    const base = basename(folder)
    name = String(name ?? '').trim() || base
    if (this.cfg.rooms.some((r) => r.folder === folder)) throw new Error(`${folder} is already a project ("${this.cfg.rooms.find((r) => r.folder === folder).name}")`)
    // The agent that already lives in this folder (its key is there) is this project's agent, under its own name and
    // key. Looked at before anything is made: a folder whose agent cannot be taken leaves no half-made project.
    const lives = agentLivingIn(this.cfg, folder)
    const room = await this.createRoom(name)
    const rcfg = this.cfg.rooms.find((r) => r.topic === room.topic)
    rcfg.folder = folder
    ;(this.cfg.agentsStarted ??= []).push(room.topic) // its seat is made below, not by #follow
    saveConfig(this.cfg)
    this.#manifest(room, 'project').catch((err) => console.error(`[${name}] manifest:`, err.message))
    const human = Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0]
    // `request`: the 'project' control this answers, so the device that asked matches the room by id, not by name
    if (human) await room.setApp(human, { role: 'project', title: name, home: { device: this.device.ref, name: this.cfg.deviceName }, org: org ?? undefined, request: request ?? undefined, follow: true, starts: { device: this.device.ref, name: this.cfg.deviceName } }).catch((err) => console.error(`[${name}] app note:`, err.message))
    // the seat: named after the folder unless taken, in the folder, in this room only
    let seat = lives?.name || seatName(agent) || seatName(name) || 'agent'
    const isPerson = (n) => this.cfg.participants[n]?.role === 'human'
    if (!lives?.name && isPerson(seat)) seat = seatName(seat, '-bot')
    if (!lives?.name && this.cfg.participants[seat] && this.cfg.participants[seat].bridge?.dir !== folder) {
      const stem = seat; let i = 2; while (this.cfg.participants[seatName(stem, i)] || isPerson(seatName(stem, i))) i++
      seat = seatName(stem, i)
    }
    let seatInfo = null
    if (this.cfg.participants[seat]) {
      // the folder already has a seat on this device (e.g. rkeychat agent init was run there): sign it into the room
      const p = this.participants[seat]
      room.local[seat] = p
      this.rooms.get(room.topic).runners.set(seat, new AgentRunner(room, seat, p.bridge))
      await room.approve({ participants: [{ ref: p.signer.ref, name: seat, role: 'agent', consent: await consent(p.signer, room.cfg.root) }] }, { addBack: true })
      this.#arrives(room, seat)
      seatInfo = { name: seat, dir: folder, existing: true }
    } else {
      seatInfo = await this.addAgent({ name: seat, dir: folder, via, engine, profile, rooms: [room.topic] })
    }
    this.emit('rooms-changed')
    return { room: this.list().find((r) => r.topic === room.topic), seat: seatInfo }
  }

  // A project made on this device at once, whatever device it is (Guy, 2026-12-13: "why on earth is my phone having
  // to ask the MacBook to create a project? It should just be created and then synced to the MacBook as soon as it
  // comes online"). Nobody is waited on: the project is here now, and every computer of the account makes a folder of
  // its own for it when it is online (#follow). `starts`: the device whose agent it starts with, chosen in New project
  // ("automatic chosen at creation. That's the point of account devices"); that device starts it and signs it in
  // with its own key. On a computer that holds the account's key, or a device whose key is elsewhere (a draft), the
  // same. `home` stays the device that runs its agent, for the pages that read it.
  async newProject ({ name, org, prompt, starts, engine = 'claude' } = {}) {
    name = String(name ?? '').trim()
    if (!name) throw new Error('a project needs a name')
    const dev = starts ? this.devices().find((d) => d.ref === starts || d.name === starts) : null
    if (starts && !dev) throw new Error(`no device of yours called ${starts}`)
    const room = await this.createRoom(name)
    const human = this.human
    const s = dev ? { device: dev.ref, name: dev.name, engine } : null
    if (human) await room.setApp(human, { role: 'project', title: name, org: org ?? undefined, home: dev ? { device: dev.ref, name: dev.name } : null, follow: true, starts: s }).catch((err) => console.error(`[${name}] app note:`, err.message))
    if (prompt && human) await room.control(human, 'charter', { text: prompt }).catch(() => {})
    this.#manifest(room, 'project').catch((err) => console.error(`[${name}] manifest:`, err.message))
    await this.#follow(room).catch((err) => console.error(`[${name}] ${err.message}`))
    this.emit('rooms-changed')
    return { room: this.list().find((r) => r.topic === room.topic), seat: null, starts: s ? { name: s.name, online: !!dev.online || !!dev.here } : null }
  }

  // A project of this account that asks every computer to hold it: a folder here under the workspace (by its
  // organization, as if made here), once; and its agent, when it named this device, started and signed in here
  // with this device's own key, once. A phone holds no folder and runs no agent this way.
  async #follow (room) {
    if (!canHost() || room.closed()) return
    const info = room.appInfo()
    if (!info?.follow || info.role !== 'project') return
    if (!room.isOwner && !this.#ownersDevice(room)) return
    const rcfg = this.cfg.rooms.find((x) => x.topic === room.topic)
    if (!rcfg) return
    this.following ??= new Set()
    if (this.following.has(room.topic)) return
    this.following.add(room.topic)
    return this.#oneAtATime(room.topic, () => this.#followNow(room, rcfg, info))
  }

  // Agents start in a project one at a time: its own agent and one asked for (from the phone) at the same moment were
  // both @movieroom-by-anjou, one agent with two runners (2026-12-13).
  #oneAtATime (topic, fn) {
    this.starting ??= new Map()
    const run = (this.starting.get(topic) ?? Promise.resolve()).catch(() => {}).then(fn)
    this.starting.set(topic, run)
    return run
  }

  async #followNow (room, rcfg, info) {
    try {
      this.#projectFolder(room, rcfg, info)
      if (info.starts?.device !== this.device.ref) return
      const made = this.cfg.agentsStarted ??= []
      const lives = agentLivingIn(this.cfg, rcfg.folder)
      // Once per project: an agent taken out of its project is not started again by itself. "Started" means an agent
      // was made: its key is in the folder, or a seat of this device works there. A start that failed left the mark
      // without the agent (2026-12-21: a name too long was refused, and nothing ever tried again); that one starts now.
      const seated = Object.values(this.cfg.participants).some((p) => p.role === 'agent' && p.bridge?.dir === rcfg.folder)
      if (made.includes(room.topic) && (lives || seated)) return
      let seat = lives?.name || seatName(rcfg.name) || 'agent'
      if (OLD_START) { made.push(room.topic); saveConfig(this.cfg); seat = slug(rcfg.name) }
      if (!lives?.name) {
        const taken = (n) => !!this.cfg.participants[n]
        if (this.cfg.participants[seat]?.role === 'human') seat = seatName(seat, '-bot')
        let i = 2; const stem = seat; while (taken(seat)) seat = seatName(stem, i++)
        await this.addAgent({ name: seat, dir: rcfg.folder, via: 'acp', engine: info.starts.engine ?? 'claude', rooms: [room.topic] })
      } else if (this.rooms.get(room.topic)?.runners.has(seat) && room.state?.isActive(this.participants[seat]?.signer.ref)) {
        if (!made.includes(room.topic)) { made.push(room.topic); saveConfig(this.cfg) }
        console.log(`[project] "${rcfg.name}": @${seat} is here already, as asked`)
        return
      } else {
        const p = this.participants[seat]
        room.local[seat] = p
        this.rooms.get(room.topic)?.runners.set(seat, new AgentRunner(room, seat, p.bridge))
      }
      // the mark once the agent is made, never before: a start that fails is tried again the next time the project
      // is read (at the next start of the app at the latest)
      if (!made.includes(room.topic)) { made.push(room.topic); saveConfig(this.cfg) }
      const st = room.isOwner ? 'back' : await room.signAgentIn(seat)
      this.#startFailed(room, null)
      console.log(`[project] "${rcfg.name}": @${seat} started here (${st})`)
    } catch (err) {
      this.#startFailed(room, err)
      throw new Error(`the project's agent could not start: ${err.message}`)
    } finally { this.following.delete(room.topic) }
  }

  // A start that failed on this computer is said in the project (silenceOf), not only in the log; null: it worked.
  #startFailed (room, err) {
    if (err) this.startErrors.set(room.topic, { error: err.message, at: Date.now() })
    else if (!this.startErrors.delete(room.topic)) return
    room.emit('changed'); this.emit('rooms-changed')
  }

  // The project's folder on this computer, made under its organization's place the first time it is needed.
  #projectFolder (room, rcfg, info = room.appInfo()) {
    if (rcfg.folder) return rcfg.folder
    let base = this.workspace(); try { base = this.placeFor({ org: info?.org ?? undefined }) } catch {}
    const stem = slug(rcfg.name)
    let dir = join(base, stem); let i = 2
    while (this.isProjectFolder(dir)) dir = join(base, `${stem}-${i++}`)
    mkdirSync(dir, { recursive: true })
    rcfg.folder = dir
    saveConfig(this.cfg)
    console.log(`[project] "${rcfg.name}": its folder on this device is ${dir}`)
    room.emit('changed'); this.emit('rooms-changed')
    return dir
  }

  /** Ask another computer of the account to start an agent in a project (Guy, 2026-12-13: "it pings. And if those
   *  devices are online ... it boots up the seat and has that agent live"). A signed request in the project, for
   *  that device only; it starts the agent when it reads it, now or when it is next on. */
  async askAgent ({ topic, device, name, engine = 'claude', bring = false }) {
    const r = this.find(topic); if (!r) throw new Error(`no project "${topic}"`)
    const dev = this.devices().find((d) => d.ref === device || d.name === device)
    if (!dev) throw new Error(`no device of yours called ${device}`)
    const human = this.human; if (!human) throw new Error('no person on this device to ask')
    // an agent that exists is asked for by its own name, as it is; a new one gets a name that can be a name
    const seat = (bring && String(name ?? '').trim()) || seatName(name) || seatName(r.room.cfg.name) || 'agent'
    await r.room.control(human, 'agent-ask', { to: dev.ref, name: seat, starts: { device: dev.ref, name: dev.name, engine }, ...(bring ? { agent: seat } : {}) })
    return { name: seat, device: dev.name, online: !!dev.online || !!dev.here }
  }

  // The computer asked: the agent, in the project's own folder (another one's folder when an agent lives there
  // already), signed in by this computer's key. Once per request.
  #agentAsked (id, via) {
    if (!canHost()) return
    const rec = via.store.get(id)
    if (!rec || rec.kind !== 'control' || rec.action !== 'agent-ask' || rec.to !== this.device.ref) return
    const done = this.cfg.agentAsks ??= []
    if (done.includes(id) || this.inflight.has(id) || this.asksFailed.has(id)) return
    this.inflight.add(id)
    const go = async () => {
      const rcfg = this.cfg.rooms.find((x) => x.topic === via.topic)
      if (!rcfg) return
      done.push(id); saveConfig(this.cfg)
      const folder = this.#projectFolder(via, rcfg)
      const lives = agentLivingIn(this.cfg, folder)
      let seat = (rec.agent && this.cfg.participants[rec.agent] ? rec.agent : null) || seatName(rec.name) || seatName(rcfg.name) || 'agent'
      // the very agent asked for is here already (the project's own, started a moment before): that is the one
      if (this.cfg.participants[seat]?.role === 'agent' && via.state?.isActive(this.participants[seat]?.signer.ref)) {
        console.log(`[project] "${rcfg.name}": @${seat} is here already, as asked`)
        return
      }
      // an agent of this computer from another project, asked for by its name ("invite an existing agent", Guy,
      // 2026-12-13): the same agent, under its own key, signed in here; never a second one beside it
      // (the record names it as its `agent`: a field the signed control already has)
      if (this.cfg.participants[seat]?.role === 'agent' && rec.agent === seat) {
        // this room was opened before the agent was made: it learns of it here, as when an agent comes back
        via.local[seat] = this.participants[seat]
        const r = this.rooms.get(via.topic)
        if (r && !r.runners.has(seat)) r.runners.set(seat, new AgentRunner(via, seat, this.cfg.participants[seat].bridge ?? { kind: 'stream' }))
        const st = await via.signAgentIn(seat, { again: true })
        console.log(`[project] "${rcfg.name}": @${seat} brought here, as asked (${st})`)
        return
      }
      if (this.cfg.participants[seat]?.role === 'human') seat = seatName(seat, '-bot')
      const stem = seat; let i = 2; while (this.cfg.participants[seat]) seat = seatName(stem, `-${i++}`)
      const dir = lives ? join(this.placeFor({}), 'agents', seat) : folder
      mkdirSync(dir, { recursive: true })
      const engine = ENGINES.includes(rec.starts?.engine) ? rec.starts.engine : 'claude'
      await this.addAgent({ name: seat, dir, via: 'acp', engine, rooms: [via.topic] })
      const st = via.isOwner ? 'back' : await via.signAgentIn(seat)
      this.#startFailed(via, null)
      console.log(`[project] "${rcfg.name}": @${seat} started here, as asked (${st})`)
    }
    // a request that failed is not spent: it is read again at the next start, and said in the project meanwhile
    const failed = (err) => {
      this.asksFailed.add(id)
      const at = done.indexOf(id); if (at >= 0) { done.splice(at, 1); try { saveConfig(this.cfg) } catch {} }
      this.#startFailed(via, err)
      console.error(`[${via.cfg.name}] the agent asked for could not start: ${err.message}`)
    }
    this.#oneAtATime(via.topic, go).catch(failed).finally(() => this.inflight.delete(id))
  }

  // The space's manifest (.pearmeta/app.json + the icon): what this room is to rKeyChat, for PearDrive's "My Apps".
  async #manifest (room, kind) {
    const space = await room.space()
    if (!space) return
    const home = kind === 'project' ? { device: this.device.ref, name: this.cfg.deviceName } : null
    await writeManifest(this.core, space, { kind, name: room.cfg.name, home })
  }

  // What comes down to this device by itself (file-keep.js downloadRule): { mode, most }. A setting of the device;
  // a phone starts on "up to a size", a computer on "everything".
  downloads () { return (this._downloads ??= downloadRule(loadSettings().downloads, { phone: !canHost() })) }
  // Change it. Every room looks again at once: what the new rule lets through starts coming down.
  setDownloads ({ mode, most } = {}) {
    if (mode !== undefined && !DOWNLOAD_MODES.includes(mode)) throw new Error(`downloads: ${DOWNLOAD_MODES.join(', ')}`)
    if (most !== undefined && !(Number.isFinite(most) && most > 0)) throw new Error('downloads: a size in bytes')
    const now = this.downloads()
    const next = { mode: mode ?? now.mode, most: most === undefined ? now.most : Math.floor(most) }
    saveSettings({ downloads: next })
    this._downloads = null
    for (const { room } of this.rooms.values()) room.keepFilesSoon(200)
    return this.downloads()
  }

  // Where new projects go on this device when nobody names a folder: the workspace root (a setting).
  // Not ~/Projects: that is often a person's own folder of work (it is Guy's), and a tool must not drop folders into it unasked.
  workspace () { return resolve(String(loadSettings().workspace || join(homedir(), 'rKeyChat'))) }
  // where a new project's folder goes: the organization's folder, a chosen one, or the default (src/places.js)
  placeFor ({ org, place } = {}) { const s = loadSettings(); return placeFor({ org, place }, { places: s.places, workspace: this.workspace(), learned: this.learnedPlaces() }) }
  places () {
    const s = loadSettings()
    return { workspace: this.workspace(), chosen: !!s.workspaceChosen, places: cleanPlaces(s.places).map((p) => ({ ...p, exists: existsSync(p.path) })), learned: this.learnedPlaces() }
  }
  // the folders each organization's projects already live in on this device (src/places.js, learnedPlaces)
  learnedPlaces () {
    const projects = [...this.rooms.values()].map(({ room }) => ({ name: room.cfg.name, folder: room.cfg.folder ?? null, org: room.appInfo()?.org ?? null }))
    return learnedPlaces(projects).filter((p) => existsSync(p.path))
  }
  // The folder already belongs to a project here: the new one is made inside it, named after the new name
  // (2026-12-03: choosing ~/Podcasts/Bitcoin Audible for a new project in that organization said "already a project").
  isProjectFolder (folder) { const f = resolve(String(folder ?? '').trim()); return this.cfg.rooms.some((r) => r.folder === f) }

  // A 'project' control that names this device as home: make the folder under the workspace root and the
  // project, and answer with the room's app note (`request` = the control's id). A request is marked done only
  // once it has been answered, so one that fails is tried again (next record, next start). A name already in
  // use here is the answer: that room's note gains the request id, and the asker's wait ends on it.
  #projectRequested (id, via) {
    const req = requestOf(via.store.get(id))
    if (!req || req.home?.device !== this.device.ref) return
    const done = this.cfg.projectRequests ??= []
    if (done.includes(id) || this.inflight.has(id)) return
    this.inflight.add(id)
    const finish = () => { done.push(id); if (done.length > 200) done.splice(0, done.length - 200); saveConfig(this.cfg) }
    const human = this.human
    const run = async () => {
      // the requester's organization picks the folder here, as if it were made on this device
      let base = this.workspace(); try { base = this.placeFor({ org: req.org }) } catch {}
      const folder = join(base, slug(req.name))
      const existing = this.cfg.rooms.find((r) => r.folder === folder || r.name === req.name)
      if (existing) {
        const room = this.rooms.get(existing.topic)?.room
        if (room?.isOwner && human && room.appInfo()?.request !== id) await room.setApp(human, { request: id })
        console.log(`[project] "${req.name}" already exists here; answered the request from ${via.cfg.name} with it`)
        finish(); return
      }
      mkdirSync(folder, { recursive: true })
      const out = await this.createProject({ folder, name: req.name, org: req.org, request: id })
      if (req.text) { // the prompt the requester wrote, as the room's charter
        const room = this.rooms.get(out.room.topic)?.room
        if (room && human) await room.control(human, 'charter', { text: req.text }).catch(() => {})
      }
      finish()
      console.log(`[project] made "${req.name}" at ${folder}, asked from ${via.cfg.name}`)
    }
    run().catch((err) => console.error(`[project] "${req.name}" (asked from ${via.cfg.name}) failed: ${err.message}; it will be tried again`)).finally(() => this.inflight.delete(id))
  }

  // What this device asked other devices for and has not seen arrive (the shell shows the wait).
  pendingProjects () {
    const mine = Object.values(this.participants).filter((p) => p.role === 'human').map((p) => p.signer.ref)
    const rooms = [...this.rooms.values()].map(({ room }) => ({ name: room.cfg.name, requests: room.projectRequests(), answered: [room.appInfo()?.request].filter(Boolean), devices: room.ownDevices() }))
    return pendingProjectsOf(rooms, mine)
  }

  // The owner's devices, merged across the rooms this device is in: [{ ref, name, online, here, agents }].
  // `agents`: who else runs on that device and is in a project in their own right (what leaves with it).
  devices () {
    const out = new Map()
    for (const { room } of this.rooms.values()) for (const d of room.ownDevices()) {
      const cur = out.get(d.ref)
      const agents = [...new Set([...(cur?.agents ?? []), ...room.othersOn(d.ref)])].sort()
      out.set(d.ref, cur ? { ...cur, online: cur.online || d.online, agents } : { ...d, agents })
    }
    if (!out.has(this.device.ref)) out.set(this.device.ref, { ref: this.device.ref, name: this.cfg.deviceName, online: true, here: true, agents: [] })
    // a phone holds no folders and runs no seats: projects live on a computer
    for (const d of out.values()) if (d.here) d.canHost = canHost()
    return [...out.values()].sort((a, b) => (b.here - a.here) || (b.online - a.online) || a.name.localeCompare(b.name))
  }

  // Ask another of the owner's devices to make the project: a signed 'project' control through a room both are
  // in (the owner's human must be able to write controls there). Returns where it was asked.
  async requestProject ({ name, home, prompt, org } = {}) {
    name = String(name ?? '').trim(); if (!name) throw new Error('a project needs a name')
    const dev = this.devices().find((d) => d.ref === home || d.name === home)
    if (!dev) throw new Error(`not one of your devices: ${home}`)
    if (dev.here) throw new Error('that is this device; make the project here')
    const human = Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0]
    if (!human) throw new Error('only a person can ask for a project')
    const carrier = [...this.rooms.values()].map((r) => r.room).find((room) => room.chain && room.isOwnerKey(room.local[human]?.signer.ref) && room.ownDevices().some((d) => d.ref === dev.ref))
    if (!carrier) throw new Error(`no room shared with ${dev.name} where you can ask`)
    const rec = await carrier.requestProject(human, { title: name, home: { device: dev.ref, name: dev.name }, prompt, org })
    return { asked: dev.name, via: carrier.cfg.name, id: rec.id, online: dev.online }
  }

  // ---------- a project made on a computer while the account's key is on another device ----------
  //
  // Guy, 2026-12-13: "any account on the device should be able to create a space", and option (a) of that day: the
  // computer makes the project and works in it at once, under its own draft key; the device with the account's key
  // signs it into the account the next time it is online, and only then do the other devices see it. Nothing waits
  // but the others' copy. The answer is the project's member list under the account's key: that device, its person,
  // the computer (with the right to sign its agents in) and its person; the computer takes it in place of the
  // draft's, keeps the draft's beside it, and signs its agents in itself. The space, the records and the folder stay.

  /** The account's projects carry the asks: one where this person is in under the account's key. */
  #carrier () { return this.#accountRooms().find((room) => room.chain && !room.closed()) ?? null }

  async #askAdopt (room) {
    const rcfg = this.cfg.rooms.find((x) => x.topic === room.topic)
    if (!rcfg?.draft) return
    const carrier = this.#carrier()
    const human = this.human
    if (!carrier || !human) throw new Error('this device is in no project of the account yet')
    if (rcfg.draft.asked && carrier.store.get(rcfg.draft.asked)) return // asked already; the answer comes when it comes
    const holder = holderOf(carrier.chain)
    if (!holder) throw new Error('the account\'s device is not in the record')
    const r = carrier.chain.root
    const me = this.participants[human]
    const rec = await carrier.control(human, 'adopt', {
      name: rcfg.name,
      to: holder.ref,
      card: roomCard(rcfg),
      device: { ref: this.device.ref, name: this.cfg.deviceName, consent: await consent(this.device, r) },
      person: { ref: me.signer.ref, name: human, consent: await consent(me.signer, r) }
    })
    rcfg.draft = { ...rcfg.draft, asked: rec.id, holder: holder.name }
    saveConfig(this.cfg)
    console.log(`[account] "${rcfg.name}" was made here as a draft: ${holder.name} is asked to sign it into the account`)
  }

  // A draft to sign in, or the account's answer to one of ours, already in a project's record (it came while this
  // device was off, or in a catch-up)
  #draftsIn (room) {
    for (const r of room.store.ordered) {
      if (r.kind !== 'control' || r.to !== this.device.ref) continue
      if (r.action === 'adopt' && !(this.cfg.adopted ?? []).includes(r.id)) this.#adopt(r.id, room).catch((err) => console.error(`[account] "${r.name}" could not be signed into the account: ${err.message}`))
      if (r.action === 'adopted' && this.cfg.rooms.some((x) => x.draft?.asked === r.request)) this.#adopted(r.id, room).catch((err) => console.error(`[account] the account's answer for a draft could not be taken: ${err.message}`))
      if (r.action === 'agent-ask' && !(this.cfg.agentAsks ?? []).includes(r.id)) this.#agentAsked(r.id, room)
    }
  }

  // On the device with the account's key: the member list for the draft, under the account's key, and the project
  // joined here. Only for a device of this account, and its own person on it, as the account's record knows them.
  async #adopt (id, via) {
    const rec = via.store.get(id)
    if (!rec || rec.kind !== 'control' || rec.action !== 'adopt' || rec.to !== this.device.ref || !via.isOwner) return
    const done = this.cfg.adopted ??= []
    if (done.includes(id) || this.inflight.has(id)) return
    const card = readCard(rec.card)
    const s = via.state
    const dev = rec.device; const person = rec.person
    const theirs = via.ownDevices().some((d) => d.ref === dev?.ref && !d.here)
    if (!theirs || !s.isActive(person?.ref) || s.get(person.ref)?.label !== `${person.name}@${dev.name}`) throw new Error(`${dev?.name ?? 'that device'} is not one of this account's devices`)
    this.inflight.add(id)
    try {
      const root = this.root()
      const r = root.ref
      const chain = await Chain.create(root, { label: 'root' })
      const add = async (o) => chain.append(await enroll(root, { root: r, ...o }), root)
      await add({ key: this.device.ref, consent: await consent(this.device, r), scope: DEVICE_WIDE, label: `device:${this.cfg.deviceName}` })
      for (const [pname, p] of Object.entries(this.participants)) {
        if (p.role !== 'human') continue
        await add({ key: p.signer.ref, consent: await consent(p.signer, r), scope: ['bind', SCOPES.chat, SCOPES.admin], label: `${pname}@${this.cfg.deviceName}` })
      }
      await add({ key: dev.ref, consent: dev.consent, scope: DEVICE_WIDE, label: `device:${dev.name}` })
      await add({ key: person.ref, consent: person.consent, scope: ['bind', SCOPES.chat, SCOPES.admin], label: `${person.name}@${dev.name}` })
      const human = this.human
      await via.control(human, 'adopted', { request: id, to: dev.ref, name: card.name, chain: chain.toJSON() })
      // the project here: its list first, then the space (this device is let into it by the computer, which owns it)
      const next = { ...card, root: r }
      if (!this.rooms.has(next.topic)) {
        new RoomStore(join(dataDir(), `rooms/${next.topic.slice(0, 16)}`), { roots: keptRoots() }).writeJSON('chain.json', chain.toJSON())
        const { room } = await this.joinRoom(next)
        await this.enrollOwnDevices(room).catch((err) => console.error(`[${next.name}] couldn't add your other devices:`, err.message))
      }
      done.push(id); if (done.length > 200) done.splice(0, done.length - 200)
      saveConfig(this.cfg)
      console.log(`[account] "${card.name}", made on ${dev.name}, is signed into the account`)
    } finally { this.inflight.delete(id) }
  }

  // On the computer that made the draft: the account's list replaces the draft's (kept beside it, never removed).
  async #adopted (id, via) {
    const rec = via.store.get(id)
    if (!rec || rec.kind !== 'control' || rec.action !== 'adopted' || rec.to !== this.device.ref) return
    const rcfg = this.cfg.rooms.find((x) => x.draft?.asked === rec.request)
    if (!rcfg) return
    const chain = new Chain(rec.chain)
    const r = via.chain?.root
    if (!r || chain.root !== r) throw new Error('the answer is not under the account\'s key')
    if (!chain.state.isActive(this.device.ref) || !chain.state.isActive(this.participants[this.human]?.signer.ref)) throw new Error('the answer does not hold this device')
    const entry = this.rooms.get(rcfg.topic)
    const store = entry?.room.store ?? new RoomStore(join(dataDir(), rcfg.dir), { roots: keptRoots() })
    const draftChain = store.readJSON('chain.json', null)
    if (draftChain) store.writeJSON(`chain-draft-${String(rcfg.root).split(':')[1]?.slice(0, 16) ?? 'key'}.json`, draftChain)
    store.writeJSON('chain.json', chain.toJSON())
    rcfg.draftWas = { ...rcfg.draft, root: rcfg.root, adopted: Date.now() }
    delete rcfg.draft
    rcfg.root = r
    saveConfig(this.cfg)
    const room = await this.#reopen(rcfg.topic)
    console.log(`[account] "${rcfg.name}" is in the account now (signed in by ${holderOf(chain)?.name ?? 'the account\'s device'})`)
    // its own agents (the ones in the draft's record, the one living in its folder), signed in by this computer's own
    // key, as any agent of this computer; never every agent the computer has (2026-12-13: all 18 were, in three projects)
    const own = OLD_ADOPT ? new Set(Object.keys(room.local)) : this.#draftAgents(rcfg, draftChain ? [draftChain] : [])
    for (const name of own) if (room.local[name]?.role === 'agent') await room.signAgentIn(name).catch((err) => console.error(`[${rcfg.name}] @${name}: ${err.message}`))
  }

  // The agents of this computer that belong to a project that was a draft: those its own record held, and the one
  // that lives in its folder.
  #draftAgents (rcfg, draftChains) {
    const names = new Set()
    for (const entries of draftChains) {
      for (const e of Array.isArray(entries) ? entries : []) {
        const op = e?.op
        const n = op?.t === 'enroll' && typeof op.label === 'string' ? op.label.split('@')[0] : null
        if (n && this.cfg.participants[n]?.role === 'agent') names.add(n)
      }
    }
    const lives = rcfg.folder ? agentLivingIn(this.cfg, rcfg.folder) : null
    if (lives?.name && this.cfg.participants[lives.name]?.role === 'agent') names.add(lives.name)
    return names
  }

  // A project signed in from a draft before 2026-12-13's fix holds, pending, sign-ins of every agent of this computer:
  // they were never in its record and never will be. They go; its own agents stay.
  #draftAgentsOnly (room, rcfg) {
    let drafts = []
    try { drafts = readdirSync(room.store.dir).filter((f) => /^chain-draft-.*\.json$/.test(f)).map((f) => room.store.readJSON(f, [])) } catch {}
    const own = this.#draftAgents(rcfg, drafts)
    const gone = room.dropPending((op) => {
      const n = op?.t === 'enroll' && typeof op.label === 'string' ? op.label.split('@')[0] : null
      return !!n && this.cfg.participants[n]?.role === 'agent' && !own.has(n)
    })
    if (gone) console.log(`[account] "${rcfg.name}": ${gone} sign-in${gone === 1 ? '' : 's'} of agents of other projects taken back (never in its record)`)
    if (!rcfg.draftWas?.cleared) this.#strayAgentsOut(room, rcfg, own).catch((err) => console.error(`[${rcfg.name}] ${err.message}`))
  }

  // The same sign-ins, when the account's device had already let them into the record (2026-12-14: 15 agents of
  // other projects in each of Library, The Flea Problem and The Laundry Problem, every one of them woken by every
  // message). This computer takes them out with its own key, once per project, the first time this runs: an agent
  // added by hand afterwards stays.
  async #strayAgentsOut (room, rcfg, own) {
    const s = room.state
    if (!rcfg.draftWas || !s || !room.chain) return
    // every one of them was signed in by this computer before this ran for the first time (the last ones on
    // 2026-12-14 at 04:18, eight hours after the adoption: see roomsOfAgent's `knows` in #agentsComeBack)
    const names = new Set()
    for (const e of room.chain.entries ?? []) {
      const op = e?.op
      if (op?.t !== 'enroll' || op.parent !== this.device.ref || typeof op.label !== 'string') continue
      const n = op.label.split('@')[0]
      if (own.has(n) || this.cfg.participants[n]?.role !== 'agent' || !s.isActive(op.key)) continue
      names.add(n)
    }
    let out = 0
    for (const n of names) {
      const entry = this.rooms.get(room.topic)
      entry?.runners.get(n)?.stop(); entry?.runners.delete(n)
      if (await room.takeAgentOut(n).catch((err) => { console.error(`[${rcfg.name}] @${n}: ${err.message}`); return false })) out++
      delete room.local[n]
      // and the project is no longer written down as one of its own, or it would be signed in again
      const f = (this.cfg.agentsFound ?? []).find((x) => x.name === n)
      if (f) f.topics = f.topics.filter((t) => t !== room.topic)
    }
    if (out) console.log(`[account] "${rcfg.name}": ${out} agent${out === 1 ? '' : 's'} of other projects taken out (signed in by mistake when it was adopted); its own stay`)
    rcfg.draftWas.cleared = Date.now()
    saveConfig(this.cfg)
    if (out) this.emit('agents-changed')
  }

  // Projects this device owns under a key that is not the account's, while it is a device of an account whose key
  // is elsewhere (the two of 2026-12-13): drafts, asked into the account like any other. The key they were made
  // under becomes this device's draft key; the account's key slot is left empty, as on any device of the account.
  async #draftsFound () {
    const elsewhere = this.#keyElsewhere()
    if (!elsewhere) return
    if (!this.cfg.root && !this.cfg.draftKey) return // nothing was ever made here under a key of its own
    const draftRef = this.#draftSigner().ref
    for (const rcfg of this.cfg.rooms) {
      const room = this.rooms.get(rcfg.topic)?.room
      if (!room?.chain || rcfg.root !== draftRef || room.chain.root !== draftRef) continue
      if (!rcfg.draft) { rcfg.draft = { at: Date.now(), holder: elsewhere, found: true }; saveConfig(this.cfg) }
      await this.#askAdopt(room).catch((err) => console.error(`[${rcfg.name}] could not ask ${elsewhere} to sign it in: ${err.message}`))
    }
  }

  // ---------- leaving an account (docs/how-a-device-signs-in.md, "Leaving an account") ----------
  //
  // Guy, 2026-12-10: "lets go ahead and build the way to EXIT an account and then sign back in", and: "the device
  // itself can "sign out" or the main/warm key can also kick it out. leaving should work from both sides".
  //
  // Both ways end in the same record: the device that holds the account key cuts, in every project of the account,
  // the owner's person on that device and the device's own key (room.removeDevice). A device that signs out says so
  // in a signed note and takes the projects off itself; the account's device reads the note and makes the cut.
  // Because every cut is the root's, the way back is the sign-in itself and nothing else: no wait, no second
  // consent, the same keys put back (room.approve, asOwner).

  /** Where this device stands: { holdsKey, signedIn, name, rooms, out, agents } (`out`: it left, { at, why,
   *  account }; `agents`: the agents that run here in the projects of that account, see #agentsHere). */
  // ---------- the agents this computer forgot, back by themselves (src/agents-back.js, docs/agents-coming-back.md) ----------

  // Where agents' folders are looked for: the projects' own folders and the places new ones go, and, on the real
  // device, the person's home (three folders down). A practice profile or a test looks in its own folders only.
  #agentRoots () {
    const roots = new Set([this.workspace()])
    for (const p of this.places().places) roots.add(p.path)
    for (const p of this.learnedPlaces()) roots.add(p.path)
    for (const r of this.cfg.rooms) if (r.folder) { roots.add(r.folder); roots.add(dirname(r.folder)) }
    if (resolve(dataDir()) === resolve(join(homedir(), '.rkeychat'))) roots.add(homedir())
    return [...roots]
  }

  #agentsSoon (ms = 1500) {
    if (this.agentsTimer || !canHost()) return
    this.agentsTimer = setTimeout(() => { this.agentsTimer = null; this.agentsComeBack().catch((err) => console.error('[agents]', err.message)) }, ms)
    this.agentsTimer.unref?.()
  }

  /**
   * Find the agents this computer forgot, take them back under their own keys, and sign each into its projects
   * (Guy, 2026-12-12: "agents come back automatically, but notifies with an undo button"). Only an agent whose file
   * shows it has been in a conversation comes back by itself, as a Claude agent in its folder, run the way this
   * computer runs new ones; any other (a listener in a terminal, one that never spoke) is listed as found and left as
   * it is. No agent is started by surprise and no token is spent to do this. No key file is changed; the config
   * learns the agent again (and, as for any agent, a git folder's .gitignore keeps `.rkeychat/` out of its history).
   * One run at a time; a run asked for while one goes runs once more after it.
   */
  agentsComeBack ({ rescan = false } = {}) {
    if (!canHost()) return Promise.resolve(this.foundAgents)
    if (this.agentsRun) { this.agentsAgain = true; return this.agentsRun }
    this.agentsRun = this.#agentsComeBack({ rescan }).finally(() => {
      this.agentsRun = null
      if (this.agentsAgain) { this.agentsAgain = false; this.#agentsSoon() }
    })
    return this.agentsRun
  }

  #recordKnows (room, ref) {
    const n = room.chain?.state.get(ref)
    if (n) return !(n.revoked && n.revoked.by === this.device.ref)
    if (!room.before?.length || room.pending.some((op) => op?.t === 'enroll' && op.key === ref)) return false
    return room.membersAll().some((m) => m.ref === ref)
  }

  async #agentsComeBack ({ rescan }) {
    const rooms = [...this.rooms.values()].map(({ room }) => room).filter((r) => r.chain && !r.closed())
    // a project knows an agent when its record holds one of its keys: never a sign-in still waiting (2026-12-14: the
    // ones of 12-13's mistake were taken for "this agent belongs here", written down, and signed in for real), never
    // one this computer took out itself
    const views = rooms.map((r) => ({ topic: r.topic, folder: r.cfg.folder ?? null, knows: (ref) => this.#recordKnows(r, ref) }))
    if (rescan || !this.agentScan || Date.now() - this.agentScan.at > 10 * 60_000) {
      const rows = []
      for (const folder of findAgentFolders(this.#agentRoots())) {
        let facts
        try { facts = agentKeyFacts(agentKeyFileIn(folder)) } catch { continue }
        if (facts?.name) rows.push({ folder, facts })
      }
      this.agentScan = { at: Date.now(), rows }
    }
    const found = this.cfg.agentsFound ??= [] // { name, folder, topics, at }: the ones this brought back
    let changed = false
    const out = []
    for (const { folder, facts } of this.agentScan.rows) {
      const keyFile = agentKeyFileIn(folder)
      const known = Object.entries(this.cfg.participants).find(([, p]) => p.keyFile === keyFile)?.[0] ?? null
      const topics = roomsOfAgent(facts, folder, views)
      if (known) {
        // already here; one this brought back keeps its row, and learns of a project that came later
        const f = found.find((x) => x.name === known)
        if (f) { const more = topics.filter((t) => !f.topics.includes(t)); if (more.length) { f.topics.push(...more); changed = true } }
        continue
      }
      const taken = !!this.cfg.participants[facts.name]
      if (!facts.talked || !topics.length || taken) { out.push({ name: facts.name, folder, project: null, state: 'unmatched' }); continue }
      try {
        await this.addAgent({ name: facts.name, dir: folder, via: 'acp', rooms: topics })
      } catch (err) { console.error(`[agents] @${facts.name} in ${folder} could not be taken back (${err.message})`); out.push({ name: facts.name, folder, project: null, state: 'unmatched' }); continue }
      found.push({ name: facts.name, folder, topics, at: Date.now() })
      changed = true
      console.log(`[agents] @${facts.name} is back on this computer, under its own key, from ${folder}`)
      // its folder is its project's folder, when that is the one way to read it
      const room = topics.length === 1 ? this.rooms.get(topics[0])?.room : null
      if (room && !room.cfg.folder && !this.cfg.rooms.some((r) => r.folder === folder) && !isAgentHome(folder, facts.name)) {
        await this.setRoomFolder(room.topic, folder).catch((err) => console.error(`[agents] ${room.cfg.name}: its folder was not set (${err.message})`))
      }
    }
    // each one brought back, signed into its projects by this computer's own key
    for (const f of found) {
      const p = this.cfg.participants[f.name]
      if (!p) continue
      const states = []
      for (const topic of f.topics) {
        const r = this.rooms.get(topic)
        if (!r?.room.chain || !r.room.local[f.name]) continue
        if (p.back?.out) { states.push('out'); continue }
        states.push(await r.room.signAgentIn(f.name).catch((err) => { console.error(`[${r.room.cfg.name}] @${f.name}: ${err.message}`); return 'waiting' }))
      }
      const names = f.topics.map((t) => this.rooms.get(t)?.room.cfg.name).filter(Boolean)
      out.unshift({ name: f.name, folder: f.folder, project: names.length ? names[0] + (names.length > 1 ? ` and ${names.length - 1} more` : '') : null, state: standingOf(states) })
    }
    if (changed) saveConfig(this.cfg)
    const before = JSON.stringify(this.foundAgents)
    this.foundAgents = out
    if (before !== JSON.stringify(out)) this.emit('account-changed')
    return out
  }

  /**
   * This computer's own Undo for an agent it brought back (`undo`), and "Bring it back". The Undo takes it out of
   * its projects with this computer's key and stops it here; its key file stays as it is. Bring it back undoes that.
   */
  async agentBack (name, { undo = false } = {}) {
    const p = this.cfg.participants[name]
    if (!p || p.role !== 'agent') throw new Error(`no agent @${name} on this computer`)
    const f = (this.cfg.agentsFound ?? []).find((x) => x.name === name)
    const topics = f?.topics ?? [...this.rooms.values()].filter(({ room }) => room.state?.isActive(this.participants[name]?.signer.ref)).map(({ room }) => room.topic)
    if (undo) {
      for (const t of topics) {
        const r = this.rooms.get(t)
        if (!r) continue
        await r.room.takeAgentOut(name).catch((err) => console.error(`[${r.room.cfg.name}] @${name}: ${err.message}`))
        r.runners.get(name)?.stop(); r.runners.delete(name)
      }
      p.back = { at: Date.now(), out: true }
      saveConfig(this.cfg)
      console.log(`[agents] @${name} was taken out by this computer (its key stays in its folder)`)
    } else {
      delete p.back
      saveConfig(this.cfg)
      const signers = this.participants
      for (const t of topics) {
        const r = this.rooms.get(t)
        if (!r) continue
        r.room.local[name] = signers[name]
        if (!r.runners.has(name)) r.runners.set(name, new AgentRunner(r.room, name, p.bridge ?? { kind: 'stream' }))
        await r.room.signAgentIn(name, { again: true }).catch((err) => console.error(`[${r.room.cfg.name}] @${name}: ${err.message}`))
      }
    }
    this.emit('agents-changed')
    await this.agentsComeBack()
    return this.account()
  }

  /** Start an agent again in one project, after it stopped (piece 3: "Start again"). */
  agentStart (topic, name) {
    const r = this.rooms.get(topic)
    const p = this.cfg.participants[name]
    if (!r || !p || p.role !== 'agent') throw new Error(`no agent @${name} in that project on this computer`)
    r.runners.get(name)?.stop()
    r.runners.set(name, new AgentRunner(r.room, name, p.bridge ?? { kind: 'stream' }))
    this.agentErrors.delete(`${topic}/${name}`)
    r.room.setAgentState(name, 'idle')
    return { started: true }
  }

  #ownsAny () { return [...this.rooms.values()].some(({ room }) => room.isOwner) }

  // On the device with the account's key: the agents its computers signed in, every project at once.
  #notices () {
    const out = []
    for (const { room } of this.rooms.values()) if (room.isOwner) out.push(...room.agentNotices())
    return out.sort((a, b) => b.at - a.at)
  }

  /** The account answers a notice ('undo', 'allow', 'seen'); 'seen' without an id marks every new one seen. */
  async agentNotice (id, act) {
    const all = this.#notices()
    const which = id ? all.filter((n) => n.id === id) : act === 'seen' ? all.filter((n) => !n.seen) : []
    if (id && !which.length) throw new Error('no such notice')
    for (const n of which) {
      const room = [...this.rooms.values()].map((x) => x.room).find((r) => r.isOwner && r.cfg.name === n.project && r.topic.startsWith(n.id.split('.')[0]))
      await room?.agentNoticeAct(n.ref, act)
    }
    this.emit('account-changed')
    return this.account()
  }

  // The account's own computers, other than this one, by name: whether each may sign its agents in, and how many it has.
  #signers () {
    const byName = new Map()
    const notices = this.#notices()
    for (const { room } of this.rooms.values()) {
      if (!room.isOwner) continue
      for (const d of room.ownDevices()) if (!d.here && !byName.has(d.name)) byName.set(d.name, { device: d.name, ref: d.ref, may: room.maySign(d.ref, d.name) })
    }
    return [...byName.values()].map((d) => ({ device: d.device, may: d.may, agents: new Set(notices.filter((n) => n.by === d.device && n.state === 'in').map((n) => n.agent)).size }))
  }

  /** The switch for one of the account's computers (Guy: "with root able to ban or override"). */
  async agentSigner (device, may) {
    const rooms = [...this.rooms.values()].map((x) => x.room).filter((r) => r.isOwner)
    if (!rooms.length) throw new Error('only the device with the account key decides which computers sign their agents in')
    const ref = rooms.flatMap((r) => r.ownDevices()).find((d) => d.name === device && !d.here)?.ref
    if (!ref) throw new Error(`${device} is not one of your computers here`)
    const off = (this.cfg.signersOff ?? []).filter((x) => x.ref !== ref)
    if (!may) off.push({ ref, name: device, at: Date.now() })
    this.cfg.signersOff = off
    saveConfig(this.cfg)
    let n = 0
    for (const r of rooms) n += await r.signerTurned(ref).catch((err) => { console.error(`[${r.cfg.name}] ${device}: ${err.message}`); return 0 })
    console.log(`[agents] ${device} ${may ? 'may' : 'may not'} sign its agents in${n ? ` (${n} agent${n === 1 ? '' : 's'} ${may ? 'let in again' : 'taken out'})` : ''}`)
    this.emit('account-changed')
    return this.account()
  }

  /**
   * Why nobody answers in this project, for the line above the field (piece 3, app/src/store/silence.ts), or null
   * when an agent can answer. `signedOut()`: whether this computer's Claude is signed out.
   */
  silenceOf (topic, { signedOut = () => false } = {}) {
    const r = this.rooms.get(topic)
    if (!r?.room.state) return null
    const room = r.room
    const s = room.state
    const now = Date.now()
    const local = Object.entries(this.cfg.participants).filter(([name, p]) => p.role === 'agent' && room.local[name])
    const activeHere = local.filter(([name]) => { const ref = room.local[name]?.signer?.ref; return ref && s.isActive(ref) && s.can(ref, SCOPES.chat) })
    for (const [name, p] of activeHere) {
      const err = this.agentErrors.get(`${topic}/${name}`)
      if (p.bridge?.kind === 'claude' && !p.bridge.provider && p.bridge.engine !== 'hermes' && signedOut()) return { why: 'signed-out', agent: name, here: true, service: 'Claude' }
      if (err) return { why: 'stopped', agent: name, here: true, error: err.error }
    }
    if (activeHere.length) return null
    // an agent of another computer: there when its computer was heard lately
    const mine = new Set(local.map(([name]) => name))
    const others = room.participantsList().filter((x) => x.role === 'agent' && x.status === 'active' && !mine.has(x.name))
    if (others.length) {
      const devices = room.members().filter((m) => m.label?.startsWith('device:') && m.status === 'active')
      for (const a of others) {
        const on = devices.filter((d) => a.devices.includes(d.label.slice(7)))
        if (!on.length || on.some((d) => d.ref === this.device.ref || now - (room.presence.get(d.ref)?.ts ?? 0) < HEARD)) return null
      }
      const a = others[0]
      const d = devices.find((x) => a.devices.includes(x.label.slice(7)))
      return { why: 'away', agent: a.name, here: false, device: d?.label.slice(7) ?? null, seen: d ? room.presence.get(d.ref)?.ts ?? null : null }
    }
    // one of this computer's own, on its way back or taken out
    const f = this.foundAgents.find((x) => (this.cfg.agentsFound ?? []).some((y) => y.name === x.name && y.topics.includes(topic)))
    if (f) {
      const holder = this.#holder()?.name ?? null
      if (f.state === 'waiting' || f.state === 'signing' || f.state === 'found') return { why: 'waiting', agent: f.name, here: true, holder }
      if (f.state === 'out') return { why: 'forgotten', agent: f.name, here: true }
      if (f.state === 'barred') return { why: 'out', agent: f.name, here: false, device: holder }
    }
    // on the device with the account's key: one the account took out here
    if (room.isOwner) {
      const n = room.agentNotices().find((x) => x.state === 'out')
      if (n) return { why: 'out', agent: n.agent, here: true }
    }
    // a start that failed on this computer: said, with why
    const failed = this.startErrors.get(topic)
    if (failed) return { why: 'starting', here: true, device: this.cfg.deviceName, on: true, error: failed.error }
    // an agent is on its way: the project names the computer its agent starts on and none has been in it yet, or a
    // computer was asked for one (Add agent) that is not in yet. Said for the first minutes; after that, when that
    // computer is off ("starts when it is on"); else there is none.
    const agents = room.participantsList().filter((x) => x.role === 'agent')
    const info = room.appInfo()
    let want = null
    for (const x of room.store.ordered) {
      if (x.kind !== 'control') continue
      if (x.action === 'app' && x.starts?.device && info?.role === 'project' && !agents.length) want = { device: x.starts.device, name: x.starts.name ?? null, ts: x.ts ?? 0 }
      else if (x.action === 'agent-ask' && x.to && !agents.some((y) => y.name === x.name)) want = { device: x.to, name: x.starts?.name ?? null, ts: x.ts ?? 0 }
    }
    if (want) {
      const here = want.device === this.device.ref
      const on = here || now - (room.presence.get(want.device)?.ts ?? 0) < HEARD
      const name = here ? this.cfg.deviceName : want.name ?? this.devices().find((d) => d.ref === want.device)?.name ?? null
      if (!on) return { why: 'starting', here: false, device: name, on: false, seen: room.presence.get(want.device)?.ts ?? null }
      if (now - want.ts < STARTING) return { why: 'starting', here, device: name, on: true }
    }
    return { why: 'none' }
  }

  account () {
    const theirs = this.#accountRooms()
    // a device that signed out by itself may still hold a project for an agent of its own, with its person in the
    // record until the account's device has written the sign-out down: it is out all the same
    const signedIn = theirs.length > 0 && this.cfg.signedOut?.why !== SIGNED_OUT
    const out = signedIn ? null : this.cfg.signedOut ?? null
    const before = this.cfg.before ? { at: this.cfg.before.at, device: this.cfg.deviceName, folders: this.cfg.before.folders ?? null, records: this.cfg.before.records ?? 0 } : null
    return {
      holdsKey: [...this.rooms.values()].some(({ room }) => room.isOwner), signedIn, name: this.human, rooms: theirs.length, out, agents: this.#agentsHere(),
      // moving the account to a new key (docs/moving-the-account-key.md)
      canMove: !!this.human && theirs.some((room) => room.chain && !room.closed()),
      holder: this.#holder(),
      move: this.#moveView(),
      changes: this.#keyChanges(),
      before: before && !signedIn && !this.rooms.size ? before : null,
      found: before && this.rooms.size ? this.#found() : null,
      // the agents found in their folders and where each stands (piece 1); a block of the page only when there are some
      ...(this.foundAgents.length ? { agentsFound: { agents: this.foundAgents.map(({ name, folder, project, state }) => ({ name, folder, project, state })), waitsFor: this.foundAgents.some((a) => a.state === 'waiting') ? this.#holder()?.name ?? null : null } } : {}),
      // on the device with the account's key: what its computers signed in (piece 2), and the switch per computer
      ...(this.#ownsAny() ? { agentNotices: this.#notices().map(({ id, agent, project, by, at, state, seen }) => ({ id, agent, project, by, at, state, seen })), signers: this.#signers() } : {})
    }
  }

  /** The agents that run on this device, in the projects of an account another device holds: { here, locked, kept,
   *  rooms }. `here`: in a project while this device is in the account (or signed out and not yet heard there):
   *  the ones a sign-out asks about. Once this device is out: `locked`, out with it and waiting for the account's
   *  word; `kept`, the account said they stay. `rooms`: how many projects that is. */
  #agentsHere () {
    const here = new Set(); const locked = new Set(); const kept = new Set(); let rooms = 0
    for (const { room } of this.rooms.values()) {
      if (room.isOwner || !room.chain) continue
      const left = !!room.leftAccount()
      if (!left && !this.#ownersDevice(room)) continue
      const l = left ? room.lockedOn(this.device.ref) : []; const o = room.othersOn(this.device.ref)
      if (l.length || o.length) rooms++
      l.forEach((n) => locked.add(n)); o.forEach((n) => (left ? kept : here).add(n))
    }
    return { here: [...here].sort(), locked: [...locked].sort(), kept: [...kept].sort(), rooms }
  }

  // ---------- moving the account to a new key (docs/moving-the-account-key.md) ----------
  //
  // Guy, 2026-12-11: "kicking out the MacBook key as a part of this account, having my phone become the new root
  // key for the account, and then signing back in with my MacBook". The device that held the account key is lost;
  // a device that is in the account takes the account over with a key of its own. Per project: a new member list
  // under that key, in a new space (only the device that made a space can let anyone into it, and that device is
  // the lost one), with a signed statement that says where the new list takes over from the old one. Nothing is
  // deleted anywhere: the old list, the old space and every record stay, and what was said under the old list is
  // still read against it (room.trust). Every other device, and every other person, follows only by its own
  // person's yes (moveAnswer, keyChange).

  /** What a move would carry, read before anything is written: { holder, owned, conversations, files, guest,
   *  newKey, code, people, devices, agents }. The new key is the one this device already holds (it made a project
   *  of its own once), or one made now and kept in memory until the yes. */
  movePlan () {
    const { rooms, holder } = this.#moveRooms()
    const key = this.cfg.root ? rootSigner(this.cfg).ref : signerOf(this.nextRoot ??= generate('bip340')).ref
    const me = this.human
    const devices = new Map(); const people = new Set(); const here = new Set(); const wait = new Set(); const fresh = new Set()
    let conversations = 0; let files = 0; let seen = null; let online = false
    for (const room of rooms) {
      conversations += room.conversations().length
      files += room.files().length
      const p = room.presence.get(holder.ref)
      if (p) { seen = Math.max(seen ?? 0, p.ts); online ||= Date.now() - p.ts < HEARD }
      for (const m of room.members()) {
        if (m.status !== 'active') continue
        if (m.label?.startsWith('device:')) {
          const name = m.label.slice(7)
          if (name === holder.name || !room.ownDevices().some((d) => d.ref === m.ref)) continue
          const d = devices.get(name) ?? { name, online: false, here: m.ref === this.device.ref, agents: new Set() }
          const hp = room.presence.get(m.ref)
          d.online ||= d.here || !!(hp && Date.now() - hp.ts < HEARD)
          devices.set(name, d)
        } else if (m.name !== me && m.scope.includes(SCOPES.admin)) people.add(m.name)
        else if (m.name !== me && m.device) (m.device === holder.name ? fresh : m.device === this.cfg.deviceName ? here : wait).add(m.name)
      }
      for (const d of devices.values()) for (const n of room.othersOn(room.members().find((m) => m.label === `device:${d.name}`)?.ref)) d.agents.add(n)
    }
    const guest = [...this.rooms.values()].filter(({ room }) => !room.isOwner && !rooms.includes(room)).length
    return {
      holder: { name: holder.name, key: rooms[0].cfg.root, online, seen },
      owned: rooms.length, conversations, files, guest,
      newKey: key, code: keyCode(key),
      people: [...people].sort(),
      devices: [...devices.values()].map((d) => ({ name: d.name, online: d.online, ...(d.here ? { here: true } : {}), agents: [...d.agents].sort() })).sort((a, b) => (!!b.here - !!a.here) || a.name.localeCompare(b.name)),
      agents: { here: [...here].sort(), wait: [...wait].filter((n) => !here.has(n)).sort(), fresh: [...fresh].filter((n) => !here.has(n) && !wait.has(n)).sort() }
    }
  }

  // The projects of the account this device is in without holding its key, and the device that key is on: the one
  // the list was started on (createRoom writes that device as the list's first entry). `retire`: that device's name.
  #moveRooms (retire = null) {
    const all = this.#accountRooms().filter((room) => room.chain && !room.closed())
    if (!this.human || !all.length) throw new Error([...this.rooms.values()].some(({ room }) => room.isOwner) ? 'this device holds the account key: there is nothing to move' : 'this device is not in an account')
    const groups = new Map()
    for (const room of all) { const g = groups.get(room.cfg.root) ?? []; g.push(room); groups.set(room.cfg.root, g) }
    const found = [...groups.values()].map((rooms) => ({ rooms, holder: holderOf(rooms[0].chain) })).filter((g) => g.holder)
    const g = retire ? found.find((x) => x.holder.name === retire) : found.sort((a, b) => b.rooms.length - a.rooms.length)[0]
    if (!g) throw new Error(retire ? `the account key is not on ${retire}` : 'the device that holds the account key is not named in these projects')
    return g
  }

  /** Move the account to this device's key. `retire`: the name of the device the old key is on, said by the
   *  person (typed by hand on the page): the move is refused when the key is not there. Comes back with what moved. */
  async moveAccount ({ retire, to = null } = {}) {
    if (to && to !== this.cfg.deviceName) throw new Error('making the new key on another device is not built yet: start the move on the device that is to hold the key')
    if (!retire) throw new Error('which device is the lost key on? Its name is asked for, so a move is never made by a slip')
    const { rooms, holder } = this.#moveRooms(String(retire))
    if (this.moving) throw new Error('a move is being made on this device right now')
    this.moving = true
    try {
      const root = this.root({ forMove: true })
      // the key is read back from the disk before anybody is told (case 12: the save was cut off)
      if (loadConfig()?.root?.secretKey !== this.cfg.root.secretKey) throw new Error('the new account key could not be read back from this device: nothing was changed, nobody was told')
      const moved = []; const failed = []
      for (const room of rooms) {
        try { moved.push(await this.#moveRoom(room, root, holder)) } catch (err) { failed.push(room.cfg.name); console.error(`[account] ${room.cfg.name}: the move could not be made, the project stays on the old key:`, err.message) }
      }
      if (!moved.length) throw new Error(`no project could be moved (${failed.join(', ')}): nothing was changed`)
      console.log(`[account] this device now holds the account key: ${moved.length} project${moved.length === 1 ? '' : 's'} moved from the key on ${holder.name}${failed.length ? `; not moved: ${failed.join(', ')}` : ''}`)
      this.emit('account-changed'); this.emit('rooms-changed')
      return { moved, failed, from: holder.name, key: root.ref, code: keyCode(root.ref) }
    } finally { this.moving = false }
  }

  // One project: the new space, the statement, the new list with this device and what runs on it, the files on
  // disk, then the room opened again on them, and the record that tells everybody else.
  async #moveRoom (room, root, holder) {
    const topic = room.topic
    const rcfg = this.cfg.rooms.find((x) => x.topic === topic)
    const old = room.chain
    const r = root.ref
    if (old.root === r) throw new Error('already on this key')
    const all = old.state.members()
    // what does not come along: the old key, the lost device, everything that ran on it, and an account (an
    // agent's own) whose every key was there
    const retire = new Set([old.root, holder.ref])
    for (const m of all) if (m.depth > 0 && deviceOf(m.label) === holder.name) retire.add(m.ref)
    for (const m of all) {
      if (m.depth === 0 || retire.has(m.ref)) continue
      const under = all.filter((k) => k.parent === m.ref)
      if (under.length && under.every((k) => retire.has(k.ref))) retire.add(m.ref)
    }
    const me = this.device.ref.slice(8)
    const space = await this.core.space.create({ spaceName: `rkeychat:${rcfg.name}`, permissionRead: false, readWhitelist: [me], permissionBroadcast: false, broadcastWhitelist: [me] })
    const info = room.appInfo()
    const was = { ...rcfg }
    try {
      const statement = await makeTakeover(root, { room: topic, from: { root: old.root, seq: old.seq, head: old.head }, space: space.topicHash, retire: [...retire] })
      const chain = await Chain.create(root, { label: 'root' })
      await chain.append(await enroll(root, { root: r, key: this.device.ref, consent: await consent(this.device, r), scope: DEVICE_WIDE, label: `device:${this.cfg.deviceName}` }), root)
      for (const [pname, p] of Object.entries(this.participants)) {
        if (!old.state.isActive(p.signer.ref)) continue // in the new list: who was in the old one, nobody else
        const role = p.role === 'human' ? SCOPES.admin : SCOPES.agent
        if (p.account && p.account.ref !== r) {
          await chain.append(await enroll(root, { root: r, key: p.account.ref, consent: await consent(p.account, r), scope: ['bind', SCOPES.chat, role, 'delegate'], label: pname }), root)
          await chain.append(await enroll(p.account, { root: r, key: p.signer.ref, consent: await consent(p.signer, r), scope: ['bind', SCOPES.chat, role], label: `${pname}@${this.cfg.deviceName}` }), root)
        } else {
          await chain.append(await enroll(root, { root: r, key: p.signer.ref, consent: await consent(p.signer, r), scope: ['bind', SCOPES.chat, role], label: p.role === 'human' ? `${pname}@${this.cfg.deviceName}` : pname }), root)
        }
      }
      const next = { ...rcfg, sharelink: space.sharelink, root: r, space: space.topicHash, before: [...(rcfg.before ?? []), { root: rcfg.root, space: rcfg.space ?? rcfg.topic, sharelink: rcfg.sharelink, statement }] }
      // on disk first: the new list in a file of its own (the old one is never written over), what waited for the
      // old key set aside, then the config. A stop between two of these leaves the project on the old key, whole.
      room.store.writeJSON(chainFileOf(next, r), chain.toJSON())
      this.#pendingAside(room.store)
      Object.assign(rcfg, next)
      saveConfig(this.cfg)
    } catch (err) {
      // the project stays on the old key, whole. The space made for the move is empty and nobody was told of it:
      // it is left again, so that a second try does not leave one behind each time
      for (const k of Object.keys(rcfg)) delete rcfg[k]
      Object.assign(rcfg, was)
      await leaveSpace(this.core, space).catch(() => {})
      throw err
    }
    const now = await this.#reopen(topic) // opening it says the move to everybody else (#tellMove)
    const kind = rcfg.folder || info?.role === 'project' ? 'project' : 'chat'
    now.space().then((sp) => sp && writeManifest(this.core, sp, { kind, name: rcfg.name, home: rcfg.folder ? { device: this.device.ref, name: this.cfg.deviceName } : info?.home ?? null })).catch((err) => console.error(`[${rcfg.name}] manifest:`, err.message))
    console.log(`[account] ${rcfg.name}: moved to the key on this device (${retire.size} key${retire.size === 1 ? '' : 's'} of ${holder.name} left behind)`)
    return rcfg.name
  }

  // What waited for the old key's signature (a member's own leaving, not yet written down) belongs to the old
  // list: kept beside it, never dropped.
  #pendingAside (store) {
    const pend = store.readJSON('pending.json', [])
    if (pend.length) store.writeJSON('pending-before.json', [...store.readJSON('pending-before.json', []), ...pend])
    store.writeJSON('pending.json', [])
  }

  // Close a room and open it again from what is on disk (its list or its space changed under it).
  async #reopen (topic) {
    const r = this.rooms.get(topic)
    if (r) { for (const runner of r.runners.values()) runner.stop?.(); r.room.stop(); this.rooms.delete(topic) }
    const room = await this.#open(this.cfg.rooms.find((x) => x.topic === topic))
    this.emit('rooms-changed')
    return room
  }

  // This device's person said yes to a move, and the new list arrived with this device in it: the project goes
  // over to it here. Checked first: the link opens the space the signed statement names, nothing else.
  async #switchRoom (room, { wish, entries }) {
    const topic = room.topic
    const rcfg = this.cfg.rooms.find((x) => x.topic === topic)
    const st = wish.statement
    if (!rcfg || this.rooms.get(topic)?.room !== room || rcfg.root !== st.from.root) { room.switching = false; return }
    const has = async () => (await this.core.space.list()).some((s) => s.topicHash === st.space)
    if (!(await has())) await this.core.space.join(wish.sharelink)
    if (!(await has())) throw new Error('the link that came with the move does not open the space its statement names')
    const next = { ...rcfg, sharelink: wish.sharelink, root: st.to, space: st.space, before: [...(rcfg.before ?? []), { root: rcfg.root, space: rcfg.space ?? rcfg.topic, sharelink: rcfg.sharelink, statement: st }] }
    room.store.writeJSON(chainFileOf(next, st.to), entries)
    this.#pendingAside(room.store)
    Object.assign(rcfg, next)
    saveConfig(this.cfg)
    room.markMoved(st.sig)
    await this.#reopen(topic)
    console.log(`[account] ${rcfg.name}: this device followed the move to the key on ${wish.device || 'another device'}`)
    this.emit('account-changed')
  }

  // On the device that made the move: a device or a person followed in one project. What it said it checked is
  // kept with the project. One of the account's own devices is then let into the projects this device owned
  // before the move too (it follows the moved ones by itself, one by one).
  #followed (room, f) {
    try { room.store.writeJSON('followed.json', [...room.store.readJSON('followed.json', []).filter((x) => x.device !== f.device), { device: f.device, name: f.name, owner: !!f.owner, proofs: f.proofs ?? [], at: Date.now() }]) } catch {}
    this.emit('account-changed')
    if (!f.owner) return
    ;(async () => {
      for (const { room: target } of [...this.rooms.values()]) {
        if (!target.isOwner || target === room || target.movedMembers().some((m) => m.ref === f.device && m.state !== 'retired')) continue
        await this.enrollOwnDevices(target).catch((err) => console.error(`[${target.cfg.name}] couldn't add your other devices:`, err.message))
      }
    })()
  }

  /** This device's person answers a move another device of the account made: follow it (with what runs here), or
   *  "it was not me". `to`: the start of the new key, when two moves are waiting. */
  async moveAnswer ({ follow, to = null } = {}) {
    const hits = []
    for (const { room } of this.rooms.values()) for (const w of room.moves) if (!w.done && this.#ownersDevice(room) && (!to || w.statement.to.startsWith(to) || w.statement.to.split(':')[1].startsWith(to))) hits.push({ room, w })
    if (!hits.length) throw new Error('no move is waiting for an answer on this device')
    const key = hits.sort((a, b) => b.w.at - a.w.at)[0].w.statement.to
    if (follow && hits.some(({ room }) => room.isOwner)) throw new Error('the key this move leaves behind is on this device: it cannot follow. If the move was not yours, remove the device that made it; the key here still decides')
    for (const { room, w } of hits) if (w.statement.to === key) room.answerMove(key, { answer: follow ? 'follow' : 'refused' })
    console.log(`[account] this device ${follow ? 'follows the move of the account to a new key' : 'refused a move of the account: "it was not me"'}`)
    this.emit('account-changed')
    return this.account()
  }

  /** Another person's account moved to a new key. This device's person lets it in ({ allow, proofs }), refuses it,
   *  or takes the answer back ({ undo }) while the project has not gone over yet. */
  async keyChange ({ who, allow = false, refuse = false, undo = false, proofs = [] } = {}) {
    const hits = []
    for (const { room } of this.rooms.values()) for (const w of room.moves) if (w.name === who && !room.isOwner && !this.#ownersDevice(room)) hits.push({ room, w })
    if (!hits.length) throw new Error(`no new key of @${who} is waiting here`)
    const open = hits.filter(({ w }) => !w.done)
    if (undo && !open.length) throw new Error(`the projects of @${who} already went over to the new key on this device: taking that back is not built yet`)
    const answer = undo ? 'asked' : allow ? 'follow' : refuse ? 'refused' : null
    if (!answer) throw new Error('allow, refuse or undo')
    for (const { room, w } of open) room.answerMove(w.statement.to, { answer, proofs })
    console.log(`[account] the new key of @${who}: ${answer === 'follow' ? `let in (${proofs.length ? proofs.join(', ') : 'nothing checked'})` : answer === 'refused' ? 'refused' : 'the answer was taken back'}`)
    this.emit('account-changed')
    return this.account()
  }

  // The move as this device sees it, for the Account page: one it made, or one it was asked about.
  #moveView () {
    const rooms = [...this.rooms.values()].map((r) => r.room)
    const me = this.human
    const made = rooms.filter((room) => room.isOwner && room.before.length)
    const asked = rooms.flatMap((room) => (room.isOwner && room.before.length) || !this.#ownersDevice(room) ? [] : room.moves.map((w) => ({ room, w })))
    if (!made.length && !asked.length) return null
    let st, here, to, from, mine
    if (made.length) {
      st = made.map((room) => room.before.at(-1).statement).sort((a, b) => b.ts - a.ts)[0]
      mine = made.filter((room) => room.before.at(-1).statement.to === st.to)
      here = 'made'; to = this.cfg.deviceName; from = holderOf(mine[0].before.at(-1).chain)?.name ?? ''
    } else {
      const last = asked.sort((a, b) => b.w.at - a.w.at)[0].w
      st = last.statement
      const same = asked.filter(({ w }) => w.statement.to === st.to)
      mine = same.map(({ room }) => room)
      here = same.some(({ w }) => w.answer === 'asked') ? 'asked' : same.some(({ w }) => w.answer === 'refused') ? 'refused' : 'followed'
      to = last.device || ''
      const room = mine[0]
      from = holderOf(room.before.at(-1)?.chain ?? room.chain)?.name ?? ''
    }
    const devices = new Map(); const people = new Map(); let conversations = 0; let files = 0
    for (const room of mine) {
      conversations += room.conversations().length; files += room.files().length
      if (!room.before.length) continue
      const moved = room.movedMembers()
      const told = new Map(room.store.readJSON('followed.json', []).map((x) => [x.name, x]))
      const own = new Set(moved.filter((m) => !m.isDevice && m.human && m.name === me && m.parent === room.before.at(-1).root).map((m) => m.device))
      for (const m of moved) {
        if (m.state === 'retired') continue
        if (m.isDevice) {
          if (!own.has(m.device) || m.ref === this.device.ref) continue
          const p = room.presence.get(m.ref); const online = !!(p && Date.now() - p.ts < HEARD)
          const d = devices.get(m.device) ?? { name: m.device, online: false, state: 'moved', agents: new Set() }
          d.online ||= online
          if (m.state === 'waiting') d.state = 'asked'
          devices.set(m.device, d)
        } else if (m.human && m.name !== me) {
          const row = people.get(m.name) ?? { name: m.name, state: 'allowed' }
          if (m.state === 'waiting') row.state = 'waiting'
          const t = [...told.values()].find((x) => !x.owner && moved.some((k) => k.name === m.name && k.device === x.name))
          if (t?.proofs?.length) row.proofs = t.proofs
          people.set(m.name, row)
        }
      }
      for (const m of moved) if (!m.isDevice && !m.human && m.state !== 'retired' && devices.has(m.device)) devices.get(m.device).agents.add(m.name)
    }
    return {
      at: st.ts, to, from, oldKey: st.from.root, newKey: st.to, code: keyCode(st.to), here,
      devices: [...devices.values()].map((d) => ({ name: d.name, online: d.online, state: d.state === 'asked' && !d.online ? 'away' : d.state, agents: [...d.agents].sort() })),
      people: [...people.values()],
      // `left`: projects of the account still on the old key on the device that made the move (it was stopped
      // part way, or a project could not be moved): the same move, made again, takes them
      projects: { owned: mine.length, guest: 0, conversations, files, ...(here === 'made' ? { left: rooms.filter((room) => !room.isOwner && room.cfg.root === st.from.root && this.#ownersDevice(room) && room.chain && !room.closed()).length } : {}) }
    }
  }

  // Other people's accounts that moved to a new key, as they wait here: one line per new key.
  #keyChanges () {
    const out = new Map()
    for (const { room } of this.rooms.values()) {
      if (room.isOwner || this.#ownersDevice(room)) continue
      for (const w of room.moves) {
        const row = out.get(w.statement.to) ?? { who: w.name, at: w.at, device: w.device || '', oldKey: w.statement.from.root, newKey: w.statement.to, code: keyCode(w.statement.to), rooms: 0, state: 'allowed' }
        row.rooms++
        if (w.answer === 'refused') row.state = 'refused'
        else if (w.answer !== 'follow' && row.state !== 'refused') row.state = 'held'
        if (w.proofs?.length) row.proofs = w.proofs
        out.set(w.statement.to, row)
      }
    }
    return [...out.values()].sort((a, b) => b.at - a.at)
  }

  // The device the account key is on, as far as this device can read it: the one each list was started on.
  #holder () {
    const acct = this.#accountRooms().find((room) => room.chain)
    if (acct) {
      const h = holderOf(acct.chain)
      if (!h) return null
      const online = this.#accountRooms().some((room) => { const p = room.presence.get(h.ref); return !!(p && Date.now() - p.ts < HEARD) })
      return { name: h.name, here: false, online }
    }
    return [...this.rooms.values()].some(({ room }) => room.isOwner) ? { name: this.cfg.deviceName, here: true, online: true } : null
  }

  /** What a device that came back as a new one found on its own disk, once it is signed in again: per project the
   *  folder, the files of its conversations and how many of them are already here. */
  #found () {
    const b = this.cfg.before
    if (!b) return null
    const projects = []; let missingBytes = 0
    for (const { room } of this.rooms.values()) {
      const rcfg = this.cfg.rooms.find((x) => x.topic === room.topic)
      if (!rcfg?.foundHere) continue
      const files = room.files()
      const here = files.filter((a) => room.localFile(a.hash))
      for (const a of files) if (!room.localFile(a.hash)) missingBytes += Number(a.size) || 0
      projects.push({ name: rcfg.name, folder: rcfg.folder ?? null, files: files.length, here: here.length, checked: true })
    }
    return { state: 'done', projects, missingBytes, aside: (b.aside && findPath(b.aside, keptRoots())) ?? '' }
  }

  /** The projects this device holds as one of the owner's devices, without being the one that holds the key. */
  #accountRooms () { return [...this.rooms.values()].map((r) => r.room).filter((room) => !room.isOwner && this.#ownersDevice(room)) }

  // This device signs out: it says so (a signed note in every project of the account, so any device that is up
  // carries it to the one that holds the key), then takes those projects off itself. The folders stay. Nothing is
  // cut by this device: a key that removed itself could not be put back by a sign-in (rKey asks a new consent per
  // project for that), and the account's own cut can.
  //
  // Its agents: the account locks them out with the device (removeDevice). `keepAgents` is this person's wish that
  // they stay; it travels in the note and is answered on the device that holds the account key, nowhere else. The
  // projects the agents are in stay on this device, so that answer can reach it: locked until then.
  async signOut ({ wait = 2000, keepAgents = false } = {}) {
    const human = this.human
    const rooms = this.#accountRooms()
    if (!rooms.length || !human) throw new Error(this.cfg.root && [...this.rooms.values()].some(({ room }) => room.isOwner) ? 'this device holds the account key: there is nothing to sign out of here' : 'this device is not signed in to an account')
    const id = randomBytes(8).toString('hex')
    // kept, and given to the account at the next sign-in: a note that arrives late must not put this device out again
    this.cfg.outs = [...(this.cfg.outs ?? []), id].slice(-20)
    this.cfg.signedOut = { at: Date.now(), why: SIGNED_OUT, account: rooms[0].ownerName() ?? human }
    saveConfig(this.cfg)
    let told = 0
    for (const room of rooms) {
      // "told" counts the projects where another device of the account was connected to hear it
      const heard = room.ownDevices().some((d) => !d.here && d.online)
      try { await room.control(human, 'device-out', { out: { device: this.device.ref, id, ...(keepAgents ? { keep: true } : {}) } }); if (heard) told++ } catch (err) { console.error(`[${room.cfg.name}] sign out:`, err.message) }
    }
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait)) // a moment for the note to reach the devices that are up
    const left = []; const kept = []; const agents = new Set()
    for (const room of rooms) {
      // a project an agent of this device is in stays here: the agent is locked out of it by the account's cut,
      // and comes back the moment the account says "keep the agents"
      const here = [...room.othersOn(this.device.ref), ...room.lockedOn(this.device.ref)]
      if (here.length) { kept.push(room.cfg.name); here.forEach((n) => agents.add(n)); continue }
      try { await this.removeRoom(room.topic, { closed: true }); left.push(room.cfg.name) } catch (err) { console.error(`[${room.cfg.name}] sign out:`, err.message) }
    }
    // what this device was still asking for (a code it shows) goes as well
    await this.login?.unshow?.().catch(() => {})
    console.log(`[account] this device signed out of @${this.cfg.signedOut.account}: ${left.length} project(s) taken off it${kept.length ? `, ${kept.length} held for the agents that run here (${keepAgents ? 'asked to keep them' : 'locked'})` : ''}; said in ${told}`)
    this.emit('account-changed'); this.emit('rooms-changed')
    return { signedOut: true, account: this.cfg.signedOut.account, left, kept, told, agents: [...agents].sort(), asked: keepAgents && agents.size > 0 }
  }

  // A 'device-out' note arrived on the device that holds the account key. A device signs out only itself: the
  // note counts when its author is the owner's person ON the device it names. A note from a sign-out that a later
  // sign-in already left behind (its id came with that sign-in's request) is passed over.
  async #deviceOutSaid (rec, room) {
    const { device, id } = rec.out ?? {}
    if (!room.isOwner || !device || device === this.device.ref) return
    if (id && (this.cfg.voidedOuts ?? []).includes(id)) return
    if (!room.personOn(rec.author, device)) return
    // everything that runs on it goes with it, at once, whoever is or is not looking at this device. A wish to
    // keep its agents is shown to the owner here, and is theirs to grant (keepAgents).
    const r = await this.removeDevice(device, { why: SIGNED_OUT, asked: rec.out.keep === true })
    console.log(`[account] ${r.removed} signed out: taken out of ${r.rooms} project(s)${r.agents.length ? `, its agents locked out with it (${r.agents.join(', ')})${rec.out.keep === true ? '; it asks to keep them' : ''}` : ''}`)
  }

  /** A sign-in leaves the device's earlier sign-outs behind (login.js, when it lets a device in). */
  voidOuts (ids) {
    const list = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && /^[0-9a-f]{16}$/.test(x))
    if (!list.length) return
    this.cfg.voidedOuts = [...new Set([...(this.cfg.voidedOuts ?? []), ...list])].slice(-200)
    saveConfig(this.cfg)
  }

  // On the device that holds the account key: take another device out of the account, in every project the account
  // owns. `key`: the device's key, or its name when only one device has it.
  //
  // Guy, 2026-12-10: "we should consider a sign out as equal to a "key is compromised." It certainly won't be that
  // 99% of the time, but it needs to work for the 1% of the time too ... The act of signing out should trigger an
  // instance and total lockdown on that device's messages and agents. The user should be able to say "let's keep
  // the agents" and then it instantly unlocks activity from them."
  // So everything that runs on the device goes with it, in every project. `keepAgents` is the owner's own word that
  // the agents stay (and the device with them, in those projects only); keepAgents() says it afterwards, at any
  // time, and lockAgents() takes it back. It is written as a plain removal, not as rKey's "compromised": that one
  // is final for the key, and here nothing is.
  async removeDevice (key, { keepAgents = false, why = DEVICE_REMOVED, asked = false } = {}) {
    const { owned, ref, name } = this.#deviceOfAccount(key)
    if (ref === this.device.ref) throw new Error('this device holds the account key: it is not removed from its own account')
    let rooms = 0; const stays = new Map(); const gone = new Set()
    for (const room of owned) {
      try {
        const r = await room.removeDevice(ref, { agents: !keepAgents })
        if (r.persons.length || r.device || r.agents.length) rooms++
        r.agents.forEach((n) => gone.add(n))
        for (const n of r.stays) stays.set(n, [...(stays.get(n) ?? []), room.cfg.name])
      } catch (err) { console.error(`[${room.cfg.name}] remove ${name}:`, err.message) }
    }
    if (!rooms) throw new Error(`not one of your devices: ${name ?? key}`)
    // which device left, when and how: kept here, on the device that made the cut (a name, a date, and whether it
    // asked to keep its agents; who they are is read from the record)
    this.cfg.devicesOut = [...(this.cfg.devicesOut ?? []).filter((d) => d.ref !== ref), { ref, name, at: Date.now(), why, ...(asked && gone.size ? { asked: true } : {}) }].slice(-50)
    saveConfig(this.cfg)
    if (why === DEVICE_REMOVED) console.log(`[account] ${name} was removed from the account: ${rooms} project(s)${gone.size ? `, its agents locked out with it (${[...gone].join(', ')})` : ''}`)
    this.emit('account-changed'); this.emit('rooms-changed')
    return { removed: name, ref, rooms, why, agents: [...gone], stays: [...stays].map(([n, where]) => ({ name: n, rooms: where })) }
  }

  /** "Let's keep the agents" of a device that left: back in the projects they were locked out of, at once. */
  async keepAgents (key) {
    const { owned, ref, name } = this.#deviceOfAccount(key)
    const back = new Map()
    for (const room of owned) {
      try { for (const n of await room.keepOnDevice(ref)) back.set(n, [...(back.get(n) ?? []), room.cfg.name]) } catch (err) { console.error(`[${room.cfg.name}] keep the agents of ${name}:`, err.message) }
    }
    if (!back.size) throw new Error(`no agent of ${name} is locked out`)
    this.#answered(ref)
    console.log(`[account] the agents of ${name} are kept: ${[...back.keys()].join(', ')}`)
    this.emit('account-changed'); this.emit('rooms-changed')
    return { device: name, kept: [...back].map(([n, where]) => ({ name: n, rooms: where })) }
  }

  /** The other way: the agents of a device that left, kept until now, are locked out with it after all. */
  async lockAgents (key) {
    const { owned, ref, name } = this.#deviceOfAccount(key)
    if (owned.some((room) => room.ownDevices().some((d) => d.ref === ref))) throw new Error(`${name} is signed in to your account: remove the device, or take an agent out of a project by its name`)
    const gone = new Set()
    for (const room of owned) {
      try { (await room.removeDevice(ref)).agents.forEach((n) => gone.add(n)) } catch (err) { console.error(`[${room.cfg.name}] lock the agents of ${name}:`, err.message) }
    }
    if (!gone.size) throw new Error(`no agent of ${name} is in a project of yours`)
    this.#answered(ref)
    console.log(`[account] the agents of ${name} are locked out: ${[...gone].join(', ')}`)
    this.emit('account-changed'); this.emit('rooms-changed')
    return { device: name, locked: [...gone] }
  }

  // the wish a device left with its sign-out ("keep my agents") has its answer
  #answered (ref) {
    const d = (this.cfg.devicesOut ?? []).find((x) => x.ref === ref)
    if (d?.asked) { delete d.asked; saveConfig(this.cfg) }
  }

  // A device of this account, in or out, by its key or by its name when only one device has it.
  #deviceOfAccount (key) {
    const owned = [...this.rooms.values()].map((r) => r.room).filter((room) => room.isOwner && room.chain)
    if (!this.cfg.root || !owned.length) throw new Error('this is done on the device that holds the account key; this one does not')
    const known = new Map()
    for (const room of owned) for (const m of room.members()) if (m.label?.startsWith('device:')) known.set(m.ref, m.label.slice(7))
    let ref = known.has(key) ? key : null
    if (!ref) {
      const named = [...known].filter(([, n]) => n === key).map(([r]) => r)
      const mine = named.filter((r) => owned.some((room) => room.ownDevices().some((d) => d.ref === r)))
      const pick = mine.length ? mine : named
      if (pick.length > 1) throw new Error(`more than one device is called ${key}: name it by its key`)
      ref = pick[0] ?? null
    }
    if (!ref) throw new Error(`not one of your devices: ${key}`)
    return { owned, ref, name: known.get(ref) }
  }

  /** On the device that holds the account key: the devices that left the account and are not back, newest first:
   *  [{ name, at, why: 'removed' | 'signed out', locked, kept, asked }]. `locked`: the agents that went out with
   *  it; `kept`: the ones the owner let stay; `asked`: it signed out asking to keep them, and has no answer yet.
   *  The device comes back by signing in again; its agents by "keep the agents", with no wait either way. */
  /** The agents locked out with a device when it left the account, across the owned projects: who comes back
   *  with it when it signs in again (login.js #letIn). Names. */
  lockedWith (ref) {
    if (!ref) return []
    return [...new Set([...this.rooms.values()].map((r) => r.room).filter((room) => room.isOwner && room.chain).flatMap((room) => room.lockedOn(ref)))].sort()
  }

  devicesOut () {
    const inNow = new Set(this.devices().map((d) => d.ref))
    const owned = [...this.rooms.values()].map((r) => r.room).filter((room) => room.isOwner && room.chain)
    const names = (ref, what) => [...new Set(owned.flatMap((room) => room[what](ref)))].sort()
    return (this.cfg.devicesOut ?? []).filter((d) => !inNow.has(d.ref))
      .map(({ ref, name, at, why, asked }) => { const locked = names(ref, 'lockedOn'); return { name, at, why, locked, kept: names(ref, 'othersOn'), asked: !!asked && locked.length > 0 } })
      .sort((a, b) => b.at - a.at)
  }

  // The record of a project says this device's person was taken out of the account (the root's own cut, read from
  // the chain: nothing a device beside this one could have made up). The project goes from this device, as it does
  // when the owner deletes one; a project where an agent of this device is a member in its own right stays.
  #leftAccount (room) {
    const topic = room.topic
    if (!this.rooms.has(topic) || room.isOwner) return
    const out = room.leftAccount()
    if (!out) {
      // the newer record says this device is in again (it was read from disk a moment before the new one came)
      if (this.cfg.signedOut?.why === DEVICE_REMOVED && this.cfg.signedOut.topic === topic && this.#ownersDevice(room)) { delete this.cfg.signedOut; saveConfig(this.cfg); this.emit('account-changed') }
      return
    }
    // Just signed in: a device that has not heard of it yet can hand this one the older record first (a project
    // that was just joined takes the first record it is given, and the newer one a moment later). Look again then.
    const since = Date.now() - (this.cfg.signedInAt ?? 0)
    if (since >= 0 && since < SIGN_IN_GRACE) {
      const t = setTimeout(() => { if (this.rooms.get(topic)?.room === room) this.#leftAccount(room) }, SIGN_IN_GRACE - since + 1000); t.unref?.()
      return
    }
    if (!this.cfg.signedOut) {
      this.cfg.signedOut = { at: out.at || Date.now(), why: DEVICE_REMOVED, account: room.ownerName() ?? this.human, topic }
      saveConfig(this.cfg)
      console.log(`[account] this device was removed from @${this.cfg.signedOut.account} by the device that holds the account key`)
      this.emit('account-changed')
    }
    // a project an agent of this device is in stays here: kept by the account's word, or locked until it says so
    if (room.othersOn(this.device.ref).length || room.lockedOn(this.device.ref).length) { this.emit('account-changed'); return }
    if (this.leaving?.has(topic)) return
    this.leaving ??= new Set()
    this.leaving.add(topic)
    this.removeRoom(topic, { closed: true }).catch((err) => console.error(`[${room.cfg.name}] leaving the account:`, err.message)).finally(() => this.leaving.delete(topic))
  }

  // Is this device's person one of the room owner's own keys (the owner's computer, the owner's phone)?
  #ownersDevice (room) { const h = this.human; const p = h ? room.local[h] : null; return !!(p && room.isOwnerKey(p.signer.ref)) }

  // The owner deleted the space somewhere else (docs/removing-and-deleting.md): the owner's devices drop it; a
  // member's device keeps its copy, frozen: nothing more is written, its seats stop, the lists mark it.
  #roomClosed (room, by) {
    const topic = room.topic
    if (!this.rooms.has(topic)) return
    if (room.isOwner || this.#ownersDevice(room)) {
      console.log(`[${room.cfg.name}] deleted by ${by}: removing it here`)
      this.removeRoom(topic, { closed: true }).catch((err) => console.error(`[${room.cfg.name}] close:`, err.message))
      return
    }
    console.log(`[${room.cfg.name}] deleted by ${by}: kept here to read, nothing more is written`)
    for (const runner of this.rooms.get(topic).runners.values()) runner.stop?.()
    room.emit('changed'); this.emit('rooms-changed')
  }

  // The paths that must survive a folder going to the Trash: the other projects' folders, the folders projects
  // are made in, this app's data.
  #keepPaths (topic) {
    const s = loadSettings()
    return [dataDir(), this.workspace(), ...cleanPlaces(s.places).map((p) => p.path), ...this.cfg.rooms.filter((x) => x.topic !== topic && x.folder).map((x) => x.folder)]
  }

  // Take a room off this device: its seat (when it lives only here), its runners, its local records.
  //   default     this device only. A member's keys here leave the space (they self-revoke); the owner's device
  //               announces nothing, and the others keep the space.
  //   everyone    delete the space (a signed 'close'): only the device that holds the room's key. The owner's
  //               other devices drop it; members keep a read-only copy marked as deleted.
  //   closed      the owner already deleted it elsewhere: nothing to announce, nobody to leave.
  //   files       also move the project's folder on THIS device to the Trash (never another device's: a folder
  //               goes only when a person at its device says so). Refused before anything else happens when the
  //               folder is not one that may go (src/trash.js).
  async removeRoom (key, { closed = false, everyone = false, files = false } = {}) {
    const r = this.find(key)
    if (!r) throw new Error(`no room "${key}"`)
    const { room, runners } = r
    const topic = room.topic
    const human = this.human
    const folder = this.cfg.rooms.find((x) => x.topic === topic)?.folder ?? null
    if (files) {
      if (!folder) throw new Error('this project has no folder on this device')
      const no = trashRefusal(folder, { keep: this.#keepPaths(topic) })
      if (no) throw new Error(`the folder cannot go to the Trash: ${no}`)
    }
    if (everyone && !closed) {
      if (!(room.isOwner && room.chain && human && room.local[human])) throw new Error('only the device that holds this space can delete it for everyone; from here it can be proposed')
      this.closing.add(topic)
      try {
        await room.close(human)
        await new Promise((resolve) => setTimeout(resolve, 1500)) // a moment for the record to reach the peers that are online
      } finally { this.closing.delete(topic) }
    } else if (!closed && !room.isOwner && room.chain && !room.closed()) {
      for (const [name, p] of Object.entries(this.participants)) if (room.local[name] && room.state?.isActive(p.signer.ref)) await room.leave(name).catch(() => {})
      await room.leave().catch(() => {})
    }
    for (const runner of runners.values()) runner.stop?.()
    room.stop()
    this.rooms.delete(topic)
    const rcfg = this.cfg.rooms.find((x) => x.topic === topic)
    this.cfg.rooms = this.cfg.rooms.filter((x) => x.topic !== topic)
    // a seat made for this project (its folder is the room's) that sits in no other room goes too
    const seats = []
    for (const [name, p] of Object.entries(this.cfg.participants)) {
      if (p.role !== 'agent' || p.bridge?.kind !== 'claude' || !rcfg?.folder || p.bridge.dir !== rcfg.folder) continue
      const elsewhere = [...this.rooms.values()].some(({ room: o }) => o.local[name] && o.state?.isActive(this.participants[name]?.signer.ref))
      if (!elsewhere) { delete this.cfg.participants[name]; delete this.participants[name]; seats.push(name) }
    }
    saveConfig(this.cfg)
    if (rcfg?.dir) rmSync(join(dataDir(), rcfg.dir), { recursive: true, force: true })
    // the folder last: the space is gone whatever happens here, and a folder that would not move is said, not hidden
    let trashed = null; let folderError = null
    if (files && folder) { try { trashed = trashFolder(folder, { keep: this.#keepPaths(topic) }).trashed } catch (err) { folderError = err.message; console.error(`[${room.cfg.name}] folder:`, err.message) } }
    this.emit('rooms-changed'); this.emit('proposals-changed')
    return { removed: room.cfg.name, topic, seats, folder: rcfg?.folder ?? null, everyone: !!everyone && !closed, trashed, folderError }
  }

  // ---- proposals between the owner's devices (docs/removing-and-deleting.md) ----

  // Every open proposal in the rooms here, newest first: [{ id, topic, room, what, files, by, device, ts, mine,
  // canApprove, folder, home }]. `canApprove`: this device holds the room's key, so it is the one asked.
  proposals () {
    const out = []
    for (const { room } of this.rooms.values()) {
      const mine = this.human ? room.local[this.human]?.signer.ref : null
      for (const p of room.proposals()) out.push({ id: p.id, topic: room.topic, room: room.cfg.name, what: p.what, files: p.files, by: p.by, device: p.device, ts: p.ts, mine: p.author === mine, canApprove: room.isOwner, folder: room.isOwner ? (room.cfg.folder ?? null) : null, home: room.home()?.name ?? null })
    }
    return out.sort((a, b) => b.ts - a.ts)
  }

  // From one of the owner's devices that does not hold the room's key (the phone): ask the one that does to
  // delete the space, `files`: and the project's folder there. Nothing happens until a person there approves.
  async proposeDelete (key, { files = false } = {}) {
    const r = this.find(key); if (!r) throw new Error(`no room "${key}"`)
    const { room } = r
    if (room.isOwner) throw new Error('this device holds the space: it can delete it itself')
    if (!this.#ownersDevice(room)) throw new Error("only the owner's own devices can propose deleting a space")
    const rec = await room.propose(this.human, { what: 'delete', files })
    this.emit('proposals-changed')
    return { proposed: rec.id, room: room.cfg.name, files: !!files, asked: room.home()?.name ?? null }
  }

  // Answer a proposal. 'approve' (only on the device that holds the room's key) does it: the space is deleted for
  // everyone, and with `files` (the proposal's, unless the person here says otherwise) this device's folder goes
  // to the Trash. 'decline' and 'withdraw' settle it with a signed note.
  async answerProposal (key, id, { choice = 'approve', files } = {}) {
    const r = this.find(key); if (!r) throw new Error(`no room "${key}"`)
    const { room } = r
    const p = room.proposals().find((x) => x.id === id)
    if (!p) throw new Error('that proposal is no longer open')
    if (choice === 'approve') {
      if (!room.isOwner) throw new Error('only the device that holds this space can approve this')
      if (p.what !== 'delete') throw new Error(`nothing here approves "${p.what}"`)
      return this.removeRoom(room.topic, { everyone: true, files: (files ?? p.files) && !!room.cfg.folder })
    }
    await room.resolve(this.human, { proposal: id, choice: choice === 'withdraw' ? 'withdraw' : 'decline' })
    this.emit('proposals-changed')
    return { ok: true, choice }
  }

  // Let a person who is not one of the owner's own keys wake the project's agents, or stop letting them (Guy,
  // 2026-12-04). A signed 'allow' note, account-gated: only the owner's keys may write it (room.mayWake reads it).
  async setAllow (key, name, { wake = false } = {}) {
    const r = this.find(key); if (!r) throw new Error(`no room "${key}"`)
    if (!r.room.isOwner) throw new Error('only the owner can let someone use the agents')
    const human = Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0]
    await r.room.setAllow(human, String(name), { wake: !!wake })
    r.room.emit('changed')
    return { name: String(name), wake: !!wake }
  }

  // Put a room in an organization (or take it out: org null). Owner only; the note is signed and shared.
  async setRoomOrg (key, org) {
    const r = this.find(key); if (!r) throw new Error(`no room "${key}"`)
    if (!r.room.isOwner) throw new Error('only the owner can move a project between organizations')
    const human = Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0]
    await r.room.setApp(human, { org: org == null || String(org).trim() === '' ? null : String(org).trim() })
    r.room.emit('changed'); this.emit('rooms-changed')
    return this.list().find((x) => x.topic === r.room.topic)
  }

  // Bind (or rebind) a folder to a room on this device; the room becomes a project here.
  async setRoomFolder (topic, folder) {
    const r = this.rooms.get(topic)
    if (!r) throw new Error('no such room')
    folder = folder == null || folder === '' ? null : resolve(String(folder).trim())
    if (folder && !existsSync(folder)) throw new Error(`no such folder: ${folder}`)
    const rcfg = this.cfg.rooms.find((x) => x.topic === topic)
    rcfg.folder = folder ?? undefined
    if (!folder) delete rcfg.folder
    saveConfig(this.cfg)
    const human = Object.entries(this.cfg.participants).find(([, p]) => p.role === 'human')?.[0]
    if (human && r.room.isOwner) await r.room.setApp(human, { role: folder ? 'project' : 'chat', home: folder ? { device: this.device.ref, name: this.cfg.deviceName } : null }).catch(() => {})
    if (r.room.isOwner) this.#manifest(r.room, folder ? 'project' : 'chat').catch(() => {})
    // a file of the project that no device holds may lie in the folder it was just given (file-found.js)
    if (folder) r.room.keepFilesSoon(500)
    r.room.emit('changed')
    this.emit('rooms-changed')
    return this.list().find((x) => x.topic === topic)
  }

  // Create a room with just the people you pick. Local humans are always in;
  // local agents only if named; people from your other rooms get signed in
  // with the consent they already gave your root, then invited automatically.
  // This person's account tree (docs/rooms-on-spaces.md): the root, this device's key and the person's key here.
  // Made on the device with the account's key; on any other device it is the tree that device was signed into.
  async ownTree () {
    const root = this.cfg.root ? rootSigner(this.cfg) : null
    if (!root) return this.book.accountOf(this.device.ref) ? this.book.chain(this.book.accountOf(this.device.ref)) : null
    const r = root.ref
    const tree = this.book.chain(r) ?? await this.book.create(root)
    const add = async (signer, scope, label) => {
      if (tree.state.isActive(signer.ref)) return
      await this.book.append(r, await enroll(root, { root: r, key: signer.ref, consent: await consent(signer, r), scope, label }), root)
    }
    await add(this.device, ['device'], `device:${this.cfg.deviceName}`)
    const human = this.human
    const p = human && this.participants[human]
    if (p?.signer) await add(p.signer, ['person'], `${human}@${this.cfg.deviceName}`)
    return tree
  }

  /** The trees a request to join carries: this person's, and each agent's this device holds. */
  async accountTrees () {
    const own = await this.ownTree().catch(() => null)
    const out = own ? [own.toJSON()] : []
    for (const p of Object.values(this.participants)) {
      const lead = p.role === 'agent' && (p.account ?? p.signer)
      const t = lead && this.book.chain(lead.ref)
      if (t) out.push(t.toJSON())
    }
    return out
  }

  // A room of the new model: the pearcore space this device makes, its `create` statement signed by this device's key
  // (the key the space is named after), owned by this person's account. No chain of its own.
  async #createSpaceRoom (name, { members = [] } = {}) {
    if (this.#keyElsewhere()) throw new Error("a room of the new model is made on the device with the account's key, for now")
    const root = this.root()
    await this.ownTree()
    const space = await this.core.space.create({
      spaceName: `rkeychat:${name}`,
      permissionRead: false,
      readWhitelist: [this.device.ref.slice(8)],
      permissionBroadcast: false,
      broadcastWhitelist: [this.device.ref.slice(8)]
    })
    const rcfg = { name, topic: space.topicHash, sharelink: space.sharelink, root: root.ref, model: 'space', creator: this.device.ref, dir: `rooms/${space.topicHash.slice(0, 16)}` }
    const st = await createSpace(this.device, { topic: space.topicHash, owner: root.ref, name })
    new RoomStore(join(dataDir(), rcfg.dir), { roots: keptRoots() }).writeJSON(SPACE_FILE, [st])
    this.cfg.rooms.push(rcfg)
    saveConfig(this.cfg)
    const room = await this.#open(rcfg)
    this.#manifest(room, 'chat').catch((err) => console.error(`[${name}] manifest:`, err.message))
    for (const m of members) {
      if (this.participants[m]?.role !== 'agent') continue
      try { await room.signAgentIn(m) } catch (err) { console.error(`[${name}] couldn't sign ${m} in:`, err.message) }
    }
    return room
  }

  async createRoom (name, { members = [], model } = {}) {
    name = String(name ?? '').trim()
    if (!name) throw new Error('a room needs a name')
    if (this.cfg.rooms.some((r) => r.name === name)) throw new Error(`you already have a room called "${name}"`)
    if (model === 'space') return this.#createSpaceRoom(name, { members })
    if (model !== undefined && model !== null) throw new Error(`unknown kind of room "${model}"`)
    const elsewhere = this.#keyElsewhere()
    const root = elsewhere ? this.#draftSigner() : this.root()
    const r = root.ref
    const space = await this.core.space.create({
      spaceName: `rkeychat:${name}`,
      permissionRead: false,
      readWhitelist: [this.device.ref.slice(8)],
      permissionBroadcast: false,
      broadcastWhitelist: [this.device.ref.slice(8)]
    })
    const rcfg = { name, topic: space.topicHash, sharelink: space.sharelink, root: r, dir: `rooms/${space.topicHash.slice(0, 16)}` }
    if (elsewhere) rcfg.draft = { at: Date.now(), holder: elsewhere }

    const chain = await Chain.create(root, { label: 'root' })
    await chain.append(await enroll(root, { root: r, key: this.device.ref, consent: await consent(this.device, r), scope: DEVICE_WIDE, label: `device:${this.cfg.deviceName}` }), root)
    for (const [pname, p] of Object.entries(this.participants)) {
      if (p.role !== 'human' && !members.includes(pname)) continue
      const role = p.role === 'human' ? SCOPES.admin : SCOPES.agent
      if (p.account && p.account.ref !== r) {
        // an agent with its own root: enrolled under ours with delegate, then it enrolls its session key
        await chain.append(await enroll(root, { root: r, key: p.account.ref, consent: await consent(p.account, r), scope: ['bind', SCOPES.chat, role, 'delegate'], label: pname }), root)
        await chain.append(await enroll(p.account, { root: r, key: p.signer.ref, consent: await consent(p.signer, r), scope: ['bind', SCOPES.chat, role], label: `${pname}@${this.cfg.deviceName}` }), root)
      } else {
        // a key under our own root (a person's device key, or a legacy agent key)
        await chain.append(await enroll(root, { root: r, key: p.signer.ref, consent: await consent(p.signer, r), scope: ['bind', SCOPES.chat, role], label: p.role === 'human' ? `${pname}@${this.cfg.deviceName}` : pname }), root)
      }
    }
    new RoomStore(join(dataDir(), rcfg.dir), { roots: keptRoots() }).writeJSON('chain.json', chain.toJSON())
    this.cfg.rooms.push(rcfg)
    saveConfig(this.cfg)
    const room = await this.#open(rcfg)
    this.#manifest(room, 'chat').catch((err) => console.error(`[${name}] manifest:`, err.message))
    for (const m of members.filter((m) => !this.participants[m])) {
      try { await this.addMember(room.topic, m) } catch (err) { console.error(`[${name}] couldn't add ${m}:`, err.message) }
    }
    // your other devices are you: a room you make here is theirs too
    try { await this.enrollOwnDevices(room) } catch (err) { console.error(`[${name}] couldn't add your other devices:`, err.message) }
    if (rcfg.draft) this.#askAdopt(room).catch((err) => console.error(`[${name}] could not ask ${elsewhere} to sign it in: ${err.message}; asked again at the next start`))
    return room
  }

  // Every device of ours known from another room we own (its device key and the human's
  // session key on it, both under our root) gets enrolled into `target` and sent the
  // invite through a room it already shares with us. Nothing is asked of the device:
  // its consents are the ones it gave when it first joined. (Oct 1: a room made on the
  // Mac never appeared on the phone.)
  async enrollOwnDevices (target) {
    if (!target?.isOwner) return []
    const human = Object.entries(this.participants).find(([, p]) => p.role === 'human')?.[0]
    if (!human) return []
    const mine = new Set(target.members().filter((m) => m.status === 'active').map((m) => m.ref))
    const added = []
    for (const { room: source } of this.rooms.values()) {
      if (!source.isOwner || source === target || source.cfg.root !== target.cfg.root || !source.chain) continue
      const st = source.state
      const active = (op) => op && st.isActive(op.key)
      // the last enrollment of each device: a computer given the right to sign its agents in was let in again
      const last = new Map()
      for (const op of source.chain.entries.map((x) => x.op)) if (op?.t === 'enroll' && op.label?.startsWith('device:')) last.set(op.key, op)
      const devices = [...last.values()].filter((op) => active(op) && op.key !== this.device.ref && !mine.has(op.key))
      for (const d of devices) {
        const devName = d.label.replace(/^device:/, '')
        const session = source.chain.entries.map((x) => x.op).findLast((op) => op?.t === 'enroll' && op.label === `${human}@${devName}` && active(op) && op.parent === source.cfg.root)
        if (!session) continue
        try {
          await target.approve({ device: { ref: d.key, name: devName, consent: d.consent, after: d.consentAfter }, participants: [{ ref: session.key, name: human, role: 'human', consent: session.consent }] }, { asOwner: true })
          await source.sendInvite(d.key, roomCard(target.cfg))
          mine.add(d.key); added.push(devName)
        } catch (err) { console.error(`[${target.cfg.name}] ${devName}:`, err.message) }
      }
    }
    if (added.length) console.log(`[${target.cfg.name}] added your other device${added.length === 1 ? '' : 's'}: ${added.join(', ')}`)
    return added
  }

  // People you've approved anywhere, who could be added to other rooms you own.
  knownPeople () {
    const out = new Map()
    for (const { room } of this.rooms.values()) {
      if (!room.isOwner) continue
      for (const m of room.members()) {
        if (m.status !== 'active' || m.label?.startsWith('device:') || this.participants[m.name]) continue
        if (!out.has(m.name)) out.set(m.name, { name: m.name, role: m.scope.includes('admin') ? 'human' : 'agent', from: room.cfg.name })
      }
    }
    return [...out.values()]
  }

  // ---- removing a person, and adding them back (Guy, 2026-12-02: "i want nothing to feel trapped or irrevocable")
  //
  // A removal is a statement in one room's member record: it is "where" by itself. "Everywhere" is that same
  // removal made in every room of mine the person is in, plus a line in this device's config, so that the person's
  // keys cannot ask to join any room of mine and are not carried into another one by accident.
  // A person is their keys, never their name: another "bob" in another room is another person.

  /** The rooms I own in which one of these keys is somebody: [{ room, name }]. `gone`: where they were put out. */
  #roomsOf (keys, { gone = false } = {}) {
    const set = new Set(keys); const out = []
    for (const { room } of this.rooms.values()) {
      if (!room.isOwner || !room.chain) continue
      const all = room.members(); const byRef = (ref) => all.find((x) => x.ref === ref)
      const m = all.find((x) => set.has(x.ref) && !x.label?.startsWith('device:') && (gone ? room.putOut(x.ref) : x.status === 'active' && isTopKey(x, byRef)))
      if (m) out.push({ room, name: m.name })
    }
    return out
  }

  async removePerson (topic, name, { everywhere = false, reason = 'removed' } = {}) {
    const here = this.rooms.get(topic)?.room
    if (!here?.isOwner) throw new Error('only the room owner can remove someone')
    const first = await here.removePerson(name, reason)
    const keys = new Set(first.keys); const rooms = [here.cfg.name]
    if (everywhere) {
      for (const { room, name: theirName } of this.#roomsOf(first.keys)) {
        if (room === here) continue
        try { for (const k of (await room.removePerson(theirName, reason)).keys) keys.add(k); rooms.push(room.cfg.name) } catch (err) { console.error(`[${room.cfg.name}] could not remove ${theirName}:`, err.message) }
      }
      const list = (this.cfg.removedEverywhere ?? []).filter((e) => !e.keys.some((k) => keys.has(k)))
      this.cfg.removedEverywhere = [...list, { name, keys: [...keys], at: Date.now() }]
      saveConfig(this.cfg)
      this.#everywhereChanged()
    }
    this.emit('rooms-changed')
    return { removed: name, rooms, everywhere }
  }

  async addBack (topic, name, { everywhere = false } = {}) {
    const here = this.rooms.get(topic)?.room
    if (!here?.isOwner) throw new Error('only the room owner can add someone back')
    const keys = here.members().filter((m) => m.name === name).map((m) => m.ref)
    const first = await here.addBack(name)
    const rooms = [here.cfg.name]; const older = new Set(first.older)
    if (everywhere) {
      const entry = (this.cfg.removedEverywhere ?? []).find((e) => e.keys.some((k) => keys.includes(k)))
      const all = [...new Set([...keys, ...(entry?.keys ?? [])])]
      for (const { room, name: theirName } of this.#roomsOf(all, { gone: true })) {
        if (room === here) continue
        try { for (const d of (await room.addBack(theirName)).older) older.add(d); rooms.push(room.cfg.name) } catch (err) { console.error(`[${room.cfg.name}] could not add ${theirName} back:`, err.message) }
      }
      if (entry) { this.cfg.removedEverywhere = this.cfg.removedEverywhere.filter((e) => e !== entry); saveConfig(this.cfg); this.#everywhereChanged() }
    }
    this.emit('rooms-changed')
    return { back: name, rooms, everywhere, devices: first.devices, older: [...older] }
  }

  /**
   * The list of people removed everywhere changed: every room says so again. A room's page marks such a person
   * ("from every project"), and the room's own notice may have gone out before the list was saved.
   */
  #everywhereChanged () {
    for (const { room } of this.rooms.values()) if (room.isOwner) room.emit('changed')
  }

  /** The people removed from every room of mine: names and dates only (their keys stay in the config). */
  removedEverywhere () {
    return (this.cfg.removedEverywhere ?? []).map((e) => ({ name: e.name, at: e.at, rooms: this.#roomsOf(e.keys, { gone: true }).map((r) => r.room.cfg.name) }))
  }

  /**
   * The undo of "everywhere", said from the list itself (no room is open): back in every room of mine they were put
   * out of, and off the list. Somebody whose rooms are all gone is simply taken off the list.
   */
  async addBackEverywhere (name, at) {
    const entry = (this.cfg.removedEverywhere ?? []).find((e) => e.name === name && (at == null || e.at === at))
    if (!entry) throw new Error(`${name} is not on the list of people removed everywhere`)
    const rooms = []; const older = new Set()
    for (const { room, name: theirName } of this.#roomsOf(entry.keys, { gone: true })) {
      try { for (const d of (await room.addBack(theirName)).older) older.add(d); rooms.push(room.cfg.name) } catch (err) { console.error(`[${room.cfg.name}] could not add ${theirName} back:`, err.message) }
    }
    this.cfg.removedEverywhere = this.cfg.removedEverywhere.filter((e) => e !== entry)
    saveConfig(this.cfg)
    this.#everywhereChanged()
    this.emit('rooms-changed')
    return { back: name, rooms, everywhere: true, devices: [], older: [...older] }
  }

  /** One of these keys belongs to a person removed from every room of mine. */
  removedEverywhereHas (refs) {
    const set = new Set(refs.filter(Boolean))
    return (this.cfg.removedEverywhere ?? []).some((e) => e.keys.some((k) => set.has(k)))
  }

  // `skip`: rooms the person was added to a moment ago (Peers' add-to-org adds several in a row): their device has not
  // opened those yet, so a notice sent through one of them would reach nobody
  async addMember (topic, name, { skip = [] } = {}) {
    const target = this.rooms.get(topic)?.room
    if (!target?.isOwner) throw new Error('you can only add people to rooms you own')
    // removed from this room by me: adding them is the undo
    if (target.gone().some((g) => g.name === name && g.how === 'removed')) return { added: name, ...(await this.addBack(topic, name)) }
    const source = [...this.rooms.values()].map((r) => r.room).find((r) => r.isOwner && r !== target && !skip.includes(r.topic) && r.cfg.root === target.cfg.root && r.enrollmentOf(name))
    if (!source) throw new Error(`${name} isn't in any of your other rooms yet — invite them the usual way`)
    const { participant, device } = source.enrollmentOf(name)
    if (!device) throw new Error(`couldn't tell which device ${name} is on`)
    // rKey ops are bound to the root, not the room, so the account's own ops from the
    // source room are valid here too: its root enrollment and its session-key enrollment
    const role = participant.scope.includes('admin') ? 'human' : 'agent'
    const acct = source.chain.entries.find((x) => x.op?.t === 'enroll' && x.op.key === participant.parent)?.op
    const account = acct && acct.parent === source.cfg.root && acct.key !== source.cfg.root
      ? { ref: acct.key, consent: acct.consent, enroll: participant }
      : undefined
    await target.approve({
      device: { ref: device.key, name: device.label.replace(/^device:/, ''), consent: device.consent },
      participants: [{ ref: participant.key, name, role, consent: participant.consent, account }]
    }, { addBack: true })
    await source.sendInvite(device.key, roomCard(target.cfg))
    return { added: name, via: source.cfg.name }
  }

  // Open a room this device has been let into, from the room's card (room-card.js).
  async joinRoom (card) {
    const inv = readCard(card)
    if (this.rooms.has(inv.topic)) throw new Error(`already in "${inv.name}"`)
    const rcfg = { ...inv, dir: `rooms/${inv.topic.slice(0, 16)}` }
    // a device that came back as a new one (config.js startAsNewDevice) still holds this project's records
    if (this.cfg.before && existsSync(join(dataDir(), rcfg.dir, 'log.jsonl'))) rcfg.foundHere = true
    const list = await this.core.space.list()
    if (!list.some((s) => s.topicHash === (rcfg.space ?? rcfg.topic))) await this.core.space.join(rcfg.sharelink)
    this.cfg.rooms.push(rcfg)
    saveConfig(this.cfg)
    const room = await this.#open(rcfg)
    return { room }
  }
}

// Everything a daemon is, without owning the process: config → pearcore → rooms → HTTP.
// `rkeychat start` wraps it with a terminal (runDaemon); the desktop app (electron/main.js)
// hosts it in Electron's main process and calls `stop` on quit. EADDRINUSE comes back as
// a thrown error with `code` set, for the caller to explain in its own words.
export async function bootDaemon ({ createRoomName } = {}) {
  const loaded = loadConfig()
  if (!loaded) throw new Error('no config — run `rkeychat init` first')
  if (unusableConfig(loaded)) throw new Error(`the config in ${dataDir()} cannot start this device: its keys are not in it. Nothing was changed. To go on as a new device (the projects' records and folders here are kept, the old database is moved aside): rkeychat init --name NAME --human YOU, then sign in from a device of the account`)
  const cfg = migrate(loaded)
  const book = new AccountBook({ file: join(dataDir(), 'accounts.json') })
  const { core, device } = await openCore(cfg, { accessPolicy: book.directory.policy() })
  const app = new App({ cfg, core, device, book })
  await app.init()
  app.login = new Login(app)
  // knocks this device was waiting on, and the owner's open invitations, outlive a restart (src/login.js)
  app.login.resume().catch((err) => console.error('[login] resume:', err.message))
  if (createRoomName && !cfg.rooms.some((r) => r.name === createRoomName)) await app.createRoom(createRoomName)
  const server = await serve({ app })

  // a bug deep in pearcore must not take the whole chat down: log it loudly and carry on
  process.on('uncaughtException', (err) => console.error('[daemon] uncaught exception (kept running):', err?.stack ?? err))
  process.on('unhandledRejection', (err) => console.error('[daemon] unhandled rejection (kept running):', err?.stack ?? err))

  let stopped = false
  const stop = async () => {
    if (stopped) return; stopped = true
    server.close()
    for (const { room, runners } of app.rooms.values()) { for (const r of runners.values()) r.stop?.(); room.stop() }
    try { await core.accounts.logout() } catch {}
  }
  return { cfg, core, app, server, stop }
}

export async function runDaemon ({ createRoomName } = {}) {
  const { cfg, app, stop } = await bootDaemon({ createRoomName }).catch((err) => {
    if (err.code === 'EADDRINUSE') {
      const port = loadConfig()?.port ?? 4455
      console.error(`\n  rkeychat is already running on this device (port ${port}).\n  Open http://127.0.0.1:${port}, or use rkeychat commands in this terminal; they talk to the running daemon.\n`)
      process.exit(1)
    }
    throw err
  })

  console.log(`rkeychat · device ${cfg.deviceName} · ${app.rooms.size} room${app.rooms.size === 1 ? '' : 's'}`)
  console.log(`\n  open  http://127.0.0.1:${cfg.port}`)
  console.log('  this terminal is the daemon: leave it running (Ctrl-C stops it).')
  console.log('  run rkeychat commands from another tab, or next time use: rkeychat start --background\n')

  const shutdown = async () => { await stop(); process.exit(0) }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}
