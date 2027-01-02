// Inviting someone into a room, and signing a new device in to an account, with nothing copied by hand.
//
// Signing a device in (Guy, 2026-12-09: "the interaction for signing in a device is backward ... the linux should
// give a key that i can scan, which gives me their public key and connection space, which i sign and then return in
// a handshake inside that temporary space"). Step by step: docs/how-a-device-signs-in.md.
//
//   The NEW device (B) makes a throwaway pearcore space and shows its link as a QR code and a line of text
//   (`show`). The link holds B's public key, the space's name and a one-time number.
//   The device that holds the account (A) scans or pastes it (`add`), joins that space, and says who it is: the
//   account's root key and name, with the one-time number signed by the root.
//   B checks the signature, takes the account's name, and answers with its request: its device key and its
//   person's key, each with a signed consent to that root.
//   A shows its person the device's name and key, and on their yes enrolls B's keys under the root in every room
//   the account owns, then sends the rooms' cards. B joins the rooms and is admitted at once: it is in every chain.
//
// An invitation to a room runs the other way round (the owner makes the space, the guest uses the link): the guest
// is somebody else, and it is the owner's door.
//
// What crosses the throwaway space is public keys, consents and signed statements; the link is used once and
// expires. The space is readable by anyone who holds its link for the minutes it exists, which is why nothing secret
// travels through it.

import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { dataDir } from './config.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, verifySig } from 'rkey'
import { envelope, isOurs } from './proto.js'
import { joinRequest } from './room.js'
import { roomCard } from './room-card.js'
import { oldRoomCode, cardFrom, cardsAnswered } from './old-room-code.js'
import { decodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'
import { leaveSpace } from './space-ask.js'

// How long an invitation can be USED. Long enough to send someone the link and let them get to it; short enough
// that one you forgot about dies by itself. It is used-once whatever happens, and the host can cancel any of them
// early. Once used, the knock waits for the owner's answer for as long as it takes (Guy, 2026-12-04: "Link is good
// once, but always requires approval"; the waiting device keeps "Waiting to join" until a yes, a no or "Stop asking").
const TTL = 60 * 60_000
// How often a waiting device knocks again: quickly while the link is fresh, then calmly for as long as it waits.
export const KNOCK_FAST = 3_000
export const KNOCK_CALM = 30_000
const FAST_FOR = 60_000
// Seconds after an invitation is used at which the network is asked again, while nobody has been found on it.
export const LOOK_AGAIN = [4, 10, 20, 40, 80, 130]
// What a device hears when the owner removed it, or everybody on it, and it asks to come back.
export const REMOVED = (room) => `the owner removed you from "${room}": only they can add you back`
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const unb64 = (s) => JSON.parse(Buffer.from(s, 'base64url').toString())

// An invitation is a **bare pearcore sharelink**. Nothing of ours rides on the wire.
//
// Everything we used to wrap around it is already there or can wait:
//   what the scan is for  -> the space NAME, which we choose (invite: / login:)
//   the one-time secret   -> the NONCE, which is fresh per space and unguessable
//   who is inviting, the room's name, the account root -> sent in band once they join
//
// The nonce is the challenge. pearcore's handover space is public-read, so a peer
// that learned the topic some other way could knock on it; the requester therefore
// proves it holds the nonce by signing it. That is not an extra secret — it is the
// one already in the link, used rather than taken on trust.
export const INVITE = 'rkeychat-invite'
export const LOGIN = 'rkeychat-login' // the old direction (the account's device made the link): still read, never made by the app
export const DEVICE = 'rkeychat-device' // a new device's own sign-in code
export const PROOF = 'rkeychat-handover'

export function readLink (code) {
  const s = String(code ?? '').trim()
  const d = s.startsWith('pearcore://') || s.includes('://') ? decodeShareLink(s) : null
  if (!d) throw new Error("that isn't a pearcore link")
  const [kind] = String(d.spaceName ?? '').split(':')
  if (kind !== INVITE && kind !== LOGIN && kind !== DEVICE) throw new Error(`that link is for "${d.spaceName}", not an rKeyChat invitation`)
  return { action: kind === INVITE ? 'room' : kind === DEVICE ? 'device' : 'login', sharelink: s, nonce: d.nonce, spaceName: d.spaceName, publicKey: String(d.publicKey ?? '').toLowerCase() }
}
// the bare key inside a key reference ("ed25519:ab12…" -> "ab12…"): a device's rKey key is its pearcore key
const keyHex = (ref) => { const r = String(ref ?? ''); return r.slice(r.indexOf(':') + 1).toLowerCase() }
// Is this Space one the sign-in made (an invitation's, a device's code)? By its name: `<kind>:<six hex>`. The sweep
// leaves only these. Every other Space this device holds is somebody's work: a room, the update channel, the debug
// notes, and whatever comes later. (Until 2026-12-09 the sweep left "anything that is not a room", written before the
// update channel was a Space: each invitation made on the publisher's Mac deleted the channel, and the next release
// made a new one under a link no installed copy knew.)
export const isSignInSpace = (spaceName) => {
  const [kind, tail, ...more] = String(spaceName ?? '').split(':')
  return (kind === INVITE || kind === LOGIN || kind === DEVICE) && /^[0-9a-f]{6}$/.test(tail ?? '') && !more.length
}

export const isInvitation = (code) => { try { readLink(code); return true } catch { return false } }

// What a pearcore link is, read from the link alone: nothing is joined, asked or sent. A conversation draws a block
// under a message that holds one, and the block says what a tap would do before the tap (Guy, 2026-12-11: "it should
// show up as ... a block, where you actually pull the information from it to show like what it is").
//   room | device | login   one of the three links rKeyChat makes (readLink)
//   space                   any other pearcore space, with its name: another app's, or one rKeyChat cannot open yet
//   unknown                 not a link pearcore can read
// The link holds its space's name, a key and a number good once; an invitation's space is a throwaway
// (`rkeychat-invite:ab12cd`), so the link alone never says which project it is for. `Login.describe` adds what this
// device knows by itself.
export function describeLink (code) {
  const s = String(code ?? '').trim()
  let d = null
  try { d = s.includes('://') ? decodeShareLink(s) : null } catch {}
  if (!d || typeof d.spaceName !== 'string') return { kind: 'unknown' }
  const [kind] = d.spaceName.split(':')
  if (kind === INVITE) return { kind: 'room', nonce: d.nonce }
  if (kind === DEVICE) return { kind: 'device', nonce: d.nonce }
  if (kind === LOGIN) return { kind: 'login', nonce: d.nonce }
  return { kind: 'space', name: d.spaceName }
}

// Proof that the holder of a key also holds the nonce from the link. Domain-separated
// and bound to this space, so it cannot be lifted into another one.
export const proofBody = (topic, nonce) => ({ topic, nonce })
export const signProof = async (signer, topic, nonce) => bytesToHex(await signer.sign(digest(PROOF, proofBody(topic, nonce))))
export const checkProof = (ref, sig, topic, nonce) => {
  try { return verifySig(ref, sig, digest(PROOF, proofBody(topic, nonce))) } catch { return false }
}

export class Login {
  constructor (app) {
    this.app = app
    // 'ask' (default) means nothing is granted until the host says so. 'auto' is the
    // old behaviour, kept only because a scripted test wants it.
    this.approve = process.env.RKEYCHAT_AUTO_APPROVE === '1' ? 'auto' : 'ask'
    // with the automatic yes (a test, a box nobody sits at): do the device's agents come into every project too?
    this.agentsToo = process.env.RKEYCHAT_LOGIN_AGENTS === '1'
    this.offers = new Map() // topic -> { space, expires, name, done, used, asked, request, room, roomName, conv… }
    this.claims = new Map() // topic -> { resolve, reject, … } while this device knocks
    // What this device is waiting to join (or was refused from), kept on disk: [{ topic, sharelink, action, status,
    // reason, at, roomName, org, convTitle, from }]. status: 'waiting' | 'refused' | 'joined'.
    this.knocksList = readJSON(join(dataDir(), 'knocks.json'), [])
    this.progress = null // what the running claim is doing, for the UI
    this.shown = null // this device's own sign-in code, while it shows one (show)
    app.core.emitter.on('SpaceMessage', (e) => this.#onMessage(e).catch((err) => console.error('[login]', err.message)))
    if (process.env.RKEYCHAT_LOGIN_TRACE) app.core.emitter.on('SpaceMessage', (e) => { if (this.claims.size || this.offers.size) console.log(`[login] trace ${e.message.topic.slice(0, 8)} ${typeof e.content} ${e.content?.type ?? e.content?.app ?? String(e.content).slice(0, 30)} from ${Buffer.from(e.info?.publicKey ?? '').toString('hex').slice(0, 8)}`) })
  }

  // A sign-in Space left behind by a daemon that stopped mid-login is left for good. Only those: by their name
  // (isSignInSpace), never "whatever is not a room". Never the one in use: leaving and rejoining the same topic in
  // one process leaves the swarm confused (seen as: the other side's answers never arrive).
  async #sweep (keep) {
    const rooms = new Set(this.app.cfg.rooms.map((r) => r.topic))
    for (const s of await this.app.core.space.list()) {
      if (!isSignInSpace(s.spaceName)) continue
      if (rooms.has(s.topicHash) || s.topicHash === keep || s.topicHash === this.shown?.topic || this.offers.has(s.topicHash) || this.claims.has(s.topicHash)) continue
      try { await this.app.core.space.leave(s) } catch {}
    }
  }

  // A: make an invitation. Returns a bare pearcore link.
  //
  // An hour by default: long enough to send someone the link and let them get to it,
  // short enough that a forgotten one dies on its own. It is used-once regardless,
  // and the host can see and cancel every live one (`pending`, `cancel`).
  //
  // Peers' invitations (Guy, 2026-12-08): `org` lets the person into every project of that organization this device
  // owns, with one link and one yes; `contact` first makes a small space for the two of you and invites to it. Both
  // are room invitations underneath: the same approval, the same checks, for more than one room or a new one.
  async offer ({ room: roomKey, conv = null, org = null, contact = false, ttl = TTL } = {}) {
    const cfg = this.app.cfg
    const [name] = Object.entries(cfg.participants).find(([, p]) => p.role === 'human') ?? []
    if (!name) throw new Error('this device has no account to invite anyone with')
    if (!cfg.root) throw new Error('only the device that holds the account root can hand out invitations')
    let rooms = null
    if (org) {
      rooms = [...this.app.rooms.values()].map((r) => r.room).filter((r) => r.isOwner && !r.closedBy?.() && (r.appInfo?.()?.org ?? null) === org)
      if (!rooms.length) throw new Error(`you own no project in "${org}" to invite anyone to`)
    }
    if (contact && !roomKey) {
      const made = await this.app.createRoom(`${name} · new contact ${randomBytes(2).toString('hex')}`)
      const r = made.room ?? made
      await r.setApp(name, { role: 'contact', title: r.cfg.name }).catch((err) => console.error('[login] contact app note', err.message))
      roomKey = r.cfg.name
    }
    let room = rooms ? rooms[0] : null
    if (!room && roomKey) {
      room = this.app.find(roomKey)?.room
      if (!room) throw new Error(`no room called "${roomKey}" on this device`)
      if (!room.isOwner) throw new Error(`you don't own "${room.cfg.name}", so you can't invite to it`)
    }
    const kind = room ? INVITE : LOGIN
    const space = await this.app.core.space.create({
      spaceName: `${kind}:${randomBytes(3).toString('hex')}`,
      permissionRead: true,
      permissionBroadcast: true
    })
    const expires = Date.now() + ttl
    const convo = room && conv ? room.conversation?.(conv) : null
    this.offers.set(space.topicHash, {
      space, expires, name, done: false, used: null,
      nonce: decodeShareLink(space.sharelink).nonce,
      room: room?.topic ?? null, roomName: org ?? room?.cfg.name ?? null,
      org: org ?? room?.appInfo?.()?.org ?? null, conv: convo ? convo.conv : null, convTitle: convo ? convo.title : null,
      ...(rooms ? { rooms: rooms.map((r) => r.topic) } : {}),
      ...(contact ? { contact: true } : {})
    })
    this.#sweep(space.topicHash).catch(() => {})
    this.#armExpiry(space.topicHash)
    this.#saveOffers()
    return { code: space.sharelink, expires, name, room: org ?? room?.cfg.name ?? null, action: org ? 'org' : contact ? 'contact' : room ? 'room' : 'login', topic: space.topicHash, ...(rooms ? { rooms: rooms.length } : {}) }
  }

  // An invitation nobody used dies at its hour. One that was used waits for its answer: no clock closes it.
  #armExpiry (topic) {
    const o = this.offers.get(topic)
    if (!o) return
    clearTimeout(o.expiry)
    o.expiry = setTimeout(() => { if (!this.offers.get(topic)?.asked) this.#close(topic) }, Math.max(0, o.expires - Date.now()))
    o.expiry.unref?.()
  }

  // The owner's open invitations, kept on disk so a knock outlives a restart of the owner's app.
  #saveOffers () {
    const out = [...this.offers.entries()].map(([topic, o]) => ({ topic, expires: o.expires, name: o.name, nonce: o.nonce, room: o.room, roomName: o.roomName, org: o.org, conv: o.conv, convTitle: o.convTitle, used: o.used, asked: o.asked ?? null, request: o.request ?? null, granted: !!o.granted, ...(o.scanned ? { scanned: true, host: o.host } : {}) }))
    writeJSON(join(dataDir(), 'invitations.json'), out)
  }

  #saveKnocks () { writeJSON(join(dataDir(), 'knocks.json'), this.knocksList) }

  // After a restart: the owner's invitations come back (their spaces are still in pearcore), and every knock this
  // device was waiting on starts knocking again.
  async resume () {
    const saved = readJSON(join(dataDir(), 'invitations.json'), [])
    const spaces = await this.app.core.space.list().catch(() => [])
    for (const o of saved) {
      const space = spaces.find((x) => x.topicHash === o.topic)
      if (!space || o.granted || (!o.asked && o.expires < Date.now())) continue
      const { topic, ...rest } = o
      this.offers.set(topic, { ...rest, space, done: !!o.used })
      this.#armExpiry(topic)
      if (o.asked) this.app.emit('login-ask', { ...o.asked, topic, comesBack: this.#comesBack(o) })
      else if (o.scanned) this.#hail(topic)
    }
    this.#saveOffers()
    for (const k of this.knocksList.filter((x) => x.status === 'waiting')) this.#knock(k.sharelink).catch(() => {})
  }

  // Everything still open, so the host can see what is outstanding and kill it.
  pending () {
    const now = Date.now()
    return [...this.offers.entries()]
      .filter(([, o]) => o.expires > now || o.asked)
      .map(([topic, o]) => ({ topic, expires: o.expires, room: o.roomName, action: o.room ? 'room' : o.scanned ? 'device' : 'login', used: !!o.used }))
  }

  // Who is at the door. The host sees the device's name and the start of its key,
  // which is what can actually be compared against the other screen.
  asking () {
    return [...this.offers.entries()]
      .filter(([, o]) => o.asked && !o.granted)
      .map(([topic, o]) => ({ ...o.asked, topic, roomTopic: o.room, org: o.org, conv: o.conv, convTitle: o.convTitle, comesBack: this.#comesBack(o) }))
  }

  // Who a yes to this sign-in brings back by itself: the agents that were locked out with the device when it left
  // the account (#letIn). Read when it is shown, so the one who says yes sees it before the yes. Names.
  #comesBack (o) { return o.room || !o.asked ? [] : (this.app.lockedWith?.(o.asked.device) ?? []) }

  // Say yes. The device at the door is let in at once, on the request the person was shown: nothing waits for
  // another knock and nothing has to be scanned again. (Until 2026-12-02 a yes only set a mark and waited for the
  // request to come again, and a waiting device sent its request once: the yes never arrived, and the join gave
  // up after three minutes. Lesson an-approved-invitation-waited-for-a-request-sent-once.)
  // `wake`: the people let in may also wake the project's agents (Guy, 2026-12-04: a guest "can't act without my
  // approval OR if i give the user approval to use and wake the agent"). Without it they talk; the agents wait.
  // `back`: a device that signs in again brings back the agents that were locked out with it (#letIn). `false` is
  // the word of the one who says yes that they stay out.
  async grant (topic, { wake = false, agents = false, back = true } = {}) {
    const key = this.#offerKey(topic)
    const o = this.offers.get(key)
    if (!o?.asked) throw new Error('nobody is waiting on that invitation')
    o.granted = true
    o.agents = !!agents
    o.back = back !== false
    let why = null
    if (o.request) try { why = await this.#letIn(key, o, o.asked.device, o.request) } catch (err) { console.error('[login]', err.message) }
    this.#saveOffers()
    // the room refused what its owner approved: the owner is told as plainly as the waiting device
    if (why) throw new Error(`${o.asked.deviceName} was not let in: ${why}`)
    if (o.room) {
      const humans = (o.request?.participants ?? []).filter((p) => p.role === 'human').map((p) => String(p.name))
      for (const topic of o.rooms ?? [o.room]) {
        for (const n of humans) await this.app.setAllow?.(topic, n, { wake: !!wake }).catch((err) => console.error('[login] allow', err.message))
      }
      // a contact's space is named for the two of you once you know who came
      if (o.contact && humans[0]) {
        const room = this.app.rooms.get(o.room)?.room
        await room?.control(o.name, 'rename', { name: `${o.name} · ${humans[0]}` }).catch((err) => console.error('[login] contact name', err.message))
      }
      this.app.emit('knocks', {})
    }
    return { granted: o.asked.deviceName, room: o.roomName, wake: !!wake, ...(o.scanned ? { rooms: o.letInRooms ?? 0 } : {}) }
  }

  // Sign the device into what the invitation is for, and tell it where the rooms are. Answers with the reason
  // when it could not be done (the waiting device has been told), with nothing when it was.
  async #letIn (topic, o, device, request) {
    const owned = [...this.app.rooms.values()].filter(({ room }) => room.isOwner && (o.rooms ? o.rooms.includes(room.topic) : (!o.room || room.topic === o.room)))
    if (o.room && !owned.length) { await this.#refuse(o, 'that room is gone'); return 'that room is gone' }
    const first = !o.used
    o.used = device // before anything is awaited: from here on the invitation is this device's and nobody else's
    o.done = true
    // The request may come several times (the waiting device repeats it until it is answered): it is signed in
    // once, and every repeat gets the same answer.
    o.letIn ??= (async () => {
      const rooms = []; let why = null
      // A device signing in to the account is the device and its person. The agents that run on it are their own
      // keys (Guy, 2026-12-10: "we can leave the agents as their own keys for now"): they go into every project of
      // the account only when the person who says yes says so (`agents`), and stay where they already are otherwise.
      if (!o.room) {
        if (!(o.agents ?? this.agentsToo)) request = { ...request, participants: (request.participants ?? []).filter((p) => p.role === 'human') }
        // an earlier sign-out of this device is behind it now
        this.app.voidOuts?.(request.outs)
      }
      for (const { room } of owned) {
        // a login code says "this device is me"; a room invite says "this device may join this room", nothing more
        try {
          await room.approve(request, { asOwner: !o.room }); rooms.push(roomCard(room.cfg))
          // What was locked out WITH the device comes back with it (Guy, 2026-12-10: a device's communications are
          // "treated the same according to the device, not the kind of communication"): its agents were put out
          // because the device left, and the yes to the device is the owner's word that it is theirs again. They are
          // back in the projects they were in, nowhere else; an agent the owner removed by hand before stays out.
          // The one who says yes is told who that is beforehand (#comesBack) and can say they stay out (`back`).
          if (!o.room && o.back !== false && request.device?.ref) {
            const back = await room.keepOnDevice(request.device.ref)
            if (back.length) console.log(`[login] ${room.cfg.name}: ${back.join(', ')} back in with ${request.device.name ?? 'the device'}`)
          }
        } catch (err) { why ??= err.message; console.error(`[login] ${room.cfg.name}:`, err.message) }
      }
      return { rooms, why }
    })()
    const { rooms, why } = await o.letIn
    o.letInRooms = rooms.length
    // A short grace for the same device to ask again and be answered again, then the space is gone for good.
    clearTimeout(o.linger)
    o.linger = setTimeout(() => this.#close(topic), 30_000)
    o.linger.unref?.()
    // The owner said yes and the room said no (a key removed less than an hour ago, a name already taken): the
    // waiting device is told why, in the room's own words, and is not told it is in.
    if (!rooms.length && why) {
      if (first) console.log(`[login] ${request?.device?.name ?? 'a device'} was not let in: ${why}`)
      await this.#refuse(o, why)
      return why
    }
    // `rooms` is what this version reads; `invites` is the same cards packed the old way, for a device on a
    // version that reads nothing else (old-room-code.js), and goes when that file goes
    await this.app.core.messages.send(o.space, envelope('login-ok', { rooms, invites: rooms.map(oldRoomCode), name: o.name }))
    if (first) {
      const who = request?.device?.name ?? 'a device'
      console.log(o.room ? `[login] ${who} was let into ${o.roomName}` : `[login] ${who} logged in to ${rooms.length} room(s)`)
      this.app.emit('login', { device: who, rooms: rooms.length, room: o.roomName ?? null })
    }
    return null
  }

  async deny (topic) {
    const key = this.#offerKey(topic)
    const o = this.offers.get(key)
    await this.#refuse(o, `${o.name ?? 'the owner'} said no`)
    await this.#close(key)
    this.app.emit('knocks', {})
    return { denied: o.asked?.deviceName ?? 'the device' }
  }

  #offerKey (topic) {
    if (this.offers.has(topic)) return topic
    const hit = [...this.offers.keys()].find((t) => t.startsWith(String(topic ?? '')))
    if (!hit) throw new Error('no such invitation (it may have expired already)')
    return hit
  }

  async cancel (topic) {
    const key = this.#offerKey(topic)
    await this.#close(key)
    return { cancelled: key }
  }

  // ---- signing a device in to an account: the new device shows a code, the account's device answers it ----

  // B, the new device: make this device's sign-in code. A throwaway space of this device's own; its link holds this
  // device's public key, the space's name and a one-time number. Nothing happens until an account's device uses it.
  async show ({ ttl = TTL } = {}) {
    const app = this.app
    const live = this.shown && !['joined', 'failed'].includes(this.shown.status) && this.shown.expires > Date.now()
    if (live) return this.shownView()
    await this.unshow()
    const space = await app.core.space.create({ spaceName: `${DEVICE}:${randomBytes(3).toString('hex')}`, permissionRead: true, permissionBroadcast: true })
    const sh = this.shown = { topic: space.topicHash, space, sharelink: space.sharelink, nonce: decodeShareLink(space.sharelink).nonce, expires: Date.now() + ttl, at: Date.now(), status: 'waiting', reason: null, account: null, root: null, by: null, byDevice: null, joined: [] }
    this.#sweep(space.topicHash).catch(() => {})
    sh.expiry = setTimeout(() => { if (this.shown === sh && (sh.status === 'waiting' || sh.status === 'confirm')) this.unshow({ reason: 'that code has expired' }).catch(() => {}) }, ttl)
    sh.expiry.unref?.()
    console.log('[login] this device shows its sign-in code')
    app.emit('device-code', this.shownView())
    return this.shownView()
  }

  // What this device's sign-in code is doing: 'none' | 'waiting' (nobody used it yet) | 'confirm' (an account's
  // device answered: THIS device's person is shown who, and nothing is signed until they say yes) | 'asked' (they
  // said yes; the account's device has the request and its person has not answered) | 'joined' | 'failed' (with the
  // reason). `accountKey` and `byKey` are public keys, to compare with the other device's screen: the account key
  // signed the code's one-time number, and the device key signed the message it came in.
  shownView () {
    const sh = this.shown
    if (!sh) return { status: 'none' }
    return { status: sh.status, code: sh.sharelink, topic: sh.topic, expires: sh.expires, reason: sh.reason, account: sh.account, accountKey: sh.root, by: sh.byDevice, byKey: sh.by ? `ed25519:${sh.by}` : null, joined: sh.joined, device: { name: this.app.cfg.deviceName, ref: this.app.device.ref } }
  }

  // Take the code away (Cancel, a new one asked for, or its hour is over). A device already signed in stays signed in.
  // An account's device that had answered is told, so it stops waiting (and does not hand rooms to a device that left).
  // This device is in the account (again): it is no longer a device that left, and for a few minutes a record that
  // still says it is out is taken for an old one (daemon.js #leftAccount).
  async #signedIn () {
    const app = this.app
    delete app.cfg.signedOut
    app.cfg.signedInAt = Date.now()
    ;(await import('./config.js')).saveConfig(app.cfg)
    app.emit('account-changed')
  }

  async unshow ({ reason = 'the new device took its code away' } = {}) {
    const sh = this.shown
    if (!sh) return { status: 'none' }
    this.shown = null
    clearTimeout(sh.expiry); clearTimeout(sh.again)
    if (sh.by && (sh.status === 'confirm' || sh.status === 'asked')) {
      try { await this.app.core.messages.send(sh.space, envelope('device-refused', { to: sh.by, reason })) } catch {}
    }
    try { await leaveSpace(this.app.core, sh.space) } catch {}
    this.app.emit('device-code', { status: 'none' })
    return { status: 'none' }
  }

  // B: this device's own person looked at who answered (the account's name and key, the device and its key) and says
  // yes. Only now does this device take the account's name, sign its consents and send its request
  // (Guy, 2026-12-09: "check the details before signing the opposite side of the handshake. Don't trust, verify").
  async confirm () {
    const sh = this.shown
    if (!sh || sh.status !== 'confirm') throw new Error(sh?.status === 'asked' ? 'already confirmed: the other device has the request' : 'no device has answered this device\'s code')
    if (sh.confirming) return this.shownView()
    sh.confirming = true
    const app = this.app
    const say = (type, body) => app.core.messages.send(sh.space, envelope(type, body)).catch(() => {})
    try {
      await this.#becomeIfLogin('login', sh.account)
      // The request: this device's key and the key of every name that lives on it (its person, its agents), each
      // with a consent to that root, signed by the key itself. The account's person sees those names before a yes.
      sh.request = await joinRequest({ root: sh.root, deviceName: app.cfg.deviceName, device: app.device, participants: app.participants, state: null })
      // the sign-outs this device made before: a note of one of them that arrives late must not put it out again
      if (app.cfg.outs?.length) sh.request.outs = [...app.cfg.outs]
    } catch (err) {
      sh.confirming = false
      this.#setShown({ status: 'failed', reason: err.message })
      await say('device-refused', { to: sh.by, reason: err.message })
      return this.shownView()
    }
    if (this.shown !== sh) return this.shownView()
    console.log(`[login] confirmed here: the request goes to ${sh.byDevice} for @${sh.account}, waiting for their yes`)
    this.#setShown({ status: 'asked' })
    // the request is said again until it is answered: quickly at first, then calmly
    const started = Date.now()
    const again = () => {
      if (this.shown !== sh || sh.status !== 'asked') return
      say('device-req', { to: sh.by, request: sh.request })
      sh.again = setTimeout(again, Date.now() - started < FAST_FOR ? KNOCK_FAST : KNOCK_CALM)
      sh.again.unref?.()
    }
    again()
    return this.shownView()
  }

  // B: this device's own person says that is not their account (or not their device). Nothing was signed; the
  // answering device is told, and the code is finished (a new one is shown for another try).
  async refuse () {
    const sh = this.shown
    if (!sh || sh.status !== 'confirm') throw new Error('no device is waiting for an answer here')
    const reason = 'the person at the new device said no'
    console.log(`[login] this device's person said no to ${sh.byDevice} (@${sh.account}): nothing was signed`)
    clearTimeout(sh.expiry)
    this.#setShown({ status: 'failed', reason: `you said no to ${sh.byDevice}` })
    try { await this.app.core.messages.send(sh.space, envelope('device-refused', { to: sh.by, reason })) } catch {}
    const t = setTimeout(() => leaveSpace(this.app.core, sh.space).catch(() => {}), 2000)
    t.unref?.()
    return this.shownView()
  }

  #setShown (patch) {
    if (!this.shown) return
    Object.assign(this.shown, patch)
    this.app.emit('device-code', this.shownView())
  }

  // A, the device that holds the account: answer a new device's code (scanned or pasted). Joins the new device's
  // space and says who the account is; the new device's request then comes back and this device's person is asked
  // (`login-ask`, `asking`), exactly as for a knock. Waits up to `wait` ms for that request, so the caller can show
  // it at once; after that it goes on by itself and the ask arrives as an event.
  async add (code, { wait = 20_000 } = {}) {
    const { action, sharelink, nonce, publicKey } = readLink(code)
    if (action !== 'device') throw new Error("that is an invitation, not a new device's sign-in code")
    const app = this.app
    const cfg = app.cfg
    const [name] = Object.entries(cfg.participants).find(([, p]) => p.role === 'human') ?? []
    if (!name) throw new Error('this device has no account to add a device to')
    if (!cfg.root) throw new Error('a device is added from the device that holds the account key; this one does not')
    if (publicKey && publicKey === keyHex(app.device.ref)) throw new Error("that is this device's own code: scan it from the device that holds the account")
    // a code the new device already said no to (or took away) is over: say so at once instead of calling into an
    // empty space for twenty seconds. Kept in memory, by the code's one-time number, for as long as a code lives.
    const over = this.overCodes?.get(nonce)
    if (over && over.until > Date.now()) throw new Error(`that code is over (${over.why}). Show a new code on the new device.`)
    let space = (await app.core.space.list()).find((s) => s.sharelink === sharelink)
    if (!space) {
      try { space = await app.core.space.join(sharelink) } catch (err) { throw new Error(`couldn't reach the new device's space: ${err.message}`) }
    }
    const topic = space.topicHash
    let o = this.offers.get(topic)
    if (!o) {
      o = { space, expires: Date.now() + TTL, name, done: false, used: null, nonce, room: null, roomName: null, org: null, conv: null, convTitle: null, scanned: true, host: publicKey }
      this.offers.set(topic, o)
      this.#sweep(topic).catch(() => {})
      this.#armExpiry(topic)
      this.#saveOffers()
      console.log(`[login] answering a new device's code (${topic.slice(0, 8)})`)
      this.#hail(topic)
    }
    // what the new device shows its person about this one, so the two screens can be compared (public keys)
    const self = { account: name, accountKey: app.root().ref, device: cfg.deviceName, deviceKey: app.device.ref }
    const end = Date.now() + wait
    while (Date.now() < end && this.offers.get(topic) === o) {
      if (o.refusedWhy) break
      if (o.asked) return { topic, action: 'device', ask: { ...o.asked, topic, comesBack: this.#comesBack(o) } }
      // the new device heard the answer: its own person is looking at who answered, which takes as long as it takes
      if (o.seen) return { topic, action: 'device', waiting: true, seen: true, self }
      if (o.done) return { topic, action: 'device', added: o.addedName ?? 'the device', rooms: o.letInRooms ?? 0 }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    if (o.refusedWhy) throw new Error(o.refusedWhy)
    return { topic, action: 'device', waiting: true, seen: !!o.seen, self }
  }

  // Say who the account is, in the new device's space, until that device answers: the root key, the account's name,
  // and the code's one-time number signed BY THE ROOT (so the new device knows whoever speaks holds that root and
  // saw its code). Quickly while the code is fresh, then calmly.
  #hail (topic) {
    const o = this.offers.get(topic)
    if (!o?.scanned) return
    const app = this.app
    const started = Date.now()
    const hi = async () => {
      const root = app.root()
      o.proof ??= await signProof(root, topic, o.nonce)
      await app.core.messages.send(o.space, envelope('device-hi', { proof: o.proof, root: root.ref, name: o.name, device: app.device.ref, deviceName: app.cfg.deviceName }))
    }
    const again = () => {
      if (this.offers.get(topic) !== o || o.seen || o.asked || o.done || o.refusedWhy) return
      hi().catch((err) => console.error('[login] answering the code:', err.message))
      o.hail = setTimeout(again, Date.now() - started < FAST_FOR ? KNOCK_FAST : KNOCK_CALM)
      o.hail.unref?.()
    }
    o.looks = LOOK_AGAIN.map((sec) => { const t = setTimeout(() => { if (this.offers.get(topic) === o && !o.asked && !o.done && !this.#peers(topic)) this.#lookAgain(topic) }, sec * 1000); t.unref?.(); return t })
    again()
  }

  async #joinRooms (rooms) {
    const app = this.app
    const joined = []
    for (const r of rooms) {
      try {
        const inv = cardFrom(r)
        if (app.rooms.has(inv.topic)) { joined.push(inv.name); continue }
        await app.joinRoom(inv)
        joined.push(inv.name)
      } catch (err) { console.error('[login] join', err.message) }
    }
    return joined
  }

  // B: an account's device spoke in this device's sign-in space.
  async #onShown (sh, { message, content }) {
    const app = this.app
    const topic = sh.topic
    const from = String(message.publicKey ?? '').toLowerCase()
    const say = (type, body) => app.core.messages.send(sh.space, envelope(type, body)).catch(() => {})
    if (content.type === 'device-hi') {
      if (sh.status === 'joined' || sh.status === 'failed') return
      const root = String(content.root ?? '')
      // The code's one-time number, signed by the root the speaker says it is. Someone who found the space some other
      // way never saw the number; someone who saw the code but does not hold that root cannot sign as it.
      if (!root || !checkProof(root, String(content.proof ?? ''), topic, sh.nonce)) {
        console.log(`[login] ${topic.slice(0, 8)}: an answer to this device's code without the root's signature: ignored`)
        return
      }
      // Used once: the first account to answer has it. That account's device may say it again (a lost request).
      // (everything said in the space reaches everyone in it, so each answer names the device it is for)
      if (sh.root && (sh.root !== root || sh.by !== from)) return say('device-refused', { to: from, reason: 'that code has already been used' })
      if (!sh.root && Date.now() > sh.expires) return say('device-refused', { to: from, reason: 'that code has expired' })
      if (!sh.root) {
        const name = String(content.name ?? '').trim()
        // a device that is already somebody, with rooms, does not become someone else: both sides are told why
        // (looked at now, changed by nothing: this device takes the name only after its own person's yes)
        const why = this.#loginRefusal(name)
        if (why) {
          this.#setShown({ status: 'failed', reason: why })
          return say('device-refused', { to: from, reason: why })
        }
        Object.assign(sh, { root, by: from, account: name, byDevice: String(content.deviceName ?? 'another device').slice(0, 80) })
        // Nothing is signed and nothing is sent back yet. This device's own person is shown who answered (the
        // account's name and key, the device and its key) and says yes or no: confirm(), refuse().
        console.log(`[login] ${sh.byDevice} answered this device's code for @${name}: waiting for the yes HERE before anything is signed`)
        this.#setShown({ status: 'confirm' })
        return say('device-seen', { to: from })
      }
      // the same device says it again (it has not heard back): tell it where this stands
      if (sh.status === 'confirm') say('device-seen', { to: from })
      if (sh.status === 'asked') say('device-req', { to: from, request: sh.request })
      return
    }
    // from here on only the account's device that was answered is heard
    if (!sh.by || from !== sh.by || (sh.status !== 'asked' && sh.status !== 'confirm')) return
    if (content.type === 'login-refused') {
      clearTimeout(sh.again)
      console.log(`[login] not signed in: ${String(content.reason ?? 'the other device refused')}`)
      this.#setShown({ status: 'failed', reason: String(content.reason ?? 'the other device refused') })
      leaveSpace(app.core, sh.space).catch(() => {})
      return
    }
    // a yes counts only for a request this device's person let go out
    if (content.type === 'login-ok' && sh.status === 'asked') {
      clearTimeout(sh.again)
      sh.status = 'joining'
      // only rooms of the account this device signed in to
      const rooms = cardsAnswered(content).filter((r) => { try { return cardFrom(r).root === sh.root } catch { return false } })
      const joined = await this.#joinRooms(rooms)
      console.log(`[login] this device is signed in to @${sh.account}: ${joined.length} room(s)`)
      await this.#signedIn()
      this.#setShown({ status: 'joined', joined })
      clearTimeout(sh.expiry)
      app.emit('rooms-changed')
      // the space has done its job
      const t = setTimeout(() => leaveSpace(app.core, sh.space).catch(() => {}), 5000)
      t.unref?.()
    }
  }

  // A: the new device answered in its own space (the one this device joined from its code).
  async #onScanned (topic, o, { message, content }) {
    if (content.type !== 'device-req' && content.type !== 'device-refused' && content.type !== 'device-seen') return
    // The code names the key that made the space: only the device that showed the code is heard in it.
    if (String(message.publicKey ?? '').toLowerCase() !== o.host) {
      console.log(`[login] ${topic.slice(0, 8)}: a request from ${String(message.publicKey).slice(0, 8)} but the code says ${String(o.host).slice(0, 8)}: ignored`)
      return
    }
    // The space is open to whoever holds the code, and what is said in it reaches all of them: an answer meant for
    // another device (a second account that scanned the same code) is not this one's.
    if (String(content.to ?? '').toLowerCase() !== keyHex(this.app.device.ref)) return
    // it heard this device and is asking its own person: nothing more to say until its request comes
    if (content.type === 'device-seen') {
      if (!o.seen) { o.seen = true; clearTimeout(o.hail); console.log(`[login] ${topic.slice(0, 8)}: the new device shows who answered and waits for its person's yes`) }
      return
    }
    if (content.type === 'device-refused') {
      o.refusedWhy = String(content.reason ?? 'the new device refused')
      console.log(`[login] the new device refused: ${o.refusedWhy}`)
      if (o.nonce) {
        this.overCodes ??= new Map()
        for (const [n, v] of this.overCodes) if (v.until <= Date.now()) this.overCodes.delete(n)
        this.overCodes.set(o.nonce, { why: o.refusedWhy, until: Date.now() + TTL })
      }
      const t = setTimeout(() => this.#close(topic), 2000); t.unref?.()
      return
    }
    const request = content.request
    const device = String(request?.device?.ref ?? '')
    if (!device) return
    // The key that asks to be signed in is the key in the code: a device's rKey key is its pearcore key.
    if (keyHex(device) !== o.host) {
      console.log(`[login] ${topic.slice(0, 8)}: the request is for another key than the code's: refused`)
      return this.#refuse(o, 'the request is not for the device that showed the code')
    }
    clearTimeout(o.hail)
    if (this.approve !== 'auto' && !o.granted) {
      if (!o.asked) {
        const names = (request?.participants ?? []).map((p) => ({ name: String(p.name ?? '?').slice(0, 80), role: p.role === 'human' ? 'human' : 'agent' }))
        o.asked = { device, deviceName: String(request?.device?.name ?? 'a device').slice(0, 80), names, room: null, action: 'login', scanned: true, at: Date.now() }
        o.request = request
        this.#saveOffers()
        this.app.emit('login-ask', { ...o.asked, topic, roomTopic: null, org: null, conv: null, convTitle: null, comesBack: this.#comesBack(o) })
        console.log(`[login] ${o.asked.deviceName} (${device.slice(8, 20)}…) showed its code and asks to sign in as ${names.map((n) => `${n.name} (${n.role})`).join(', ') || 'nobody'}: waiting for you`)
      }
      return
    }
    if (o.asked && device !== o.asked.device) return this.#refuse(o, 'that code has already been used')
    o.addedName = String(request?.device?.name ?? 'the device')
    return this.#letIn(topic, o, device, o.asked ? o.request : request)
  }

  // B: use an invitation. With `wait` (the CLI, a login on a new device) it resolves once the owner said yes and the
  // rooms are joined; without it (the app's "Join with key") it answers at once with the knock, which then waits
  // on disk until the owner answers or this device stops asking (knocks(), stopAsking()).
  async claim (code, { wait = true } = {}) {
    const { action, sharelink } = readLink(code)
    // a new device's sign-in code, pasted or scanned where invitations go: this device is the one that answers it
    if (action === 'device') return this.add(code)
    const done = this.#knock(sharelink)
    if (wait) return done
    done.catch(() => {})
    const k = this.knocksList.find((x) => x.sharelink === sharelink)
    return { waiting: true, action, knock: k ? this.#knockView(k) : null }
  }

  // A link as this device sees it, without using it (describeLink, above): an invitation made here says which
  // project it is for and whether it was used; one this device already knocked with says how that stands.
  // Nothing secret goes to the page: no nonce, no link.
  describe (code) {
    const { nonce, ...d } = describeLink(code)
    if (d.kind === 'unknown' || d.kind === 'space') return d
    for (const o of this.offers.values()) {
      if (nonce && o.nonce === nonce) return { ...d, mine: true, room: o.roomName ?? null, expires: o.expires, used: !!o.used }
    }
    const s = String(code).trim()
    const k = this.knocksList.find((x) => x.sharelink === s)
    return k ? { ...d, knock: { topic: k.topic, status: k.status, reason: k.reason ?? null, roomName: k.roomName ?? null, org: k.org ?? null, from: k.from ?? null } } : d
  }

  // What this device is waiting to join, was refused from, or has just joined (until dismissed).
  knocks () { return this.knocksList.map((k) => this.#knockView(k)) }
  #knockView (k) { return { topic: k.topic, action: k.action, status: k.status, reason: k.reason ?? null, at: k.at, roomName: k.roomName ?? null, org: k.org ?? null, convTitle: k.convTitle ?? null, from: k.from ?? null, joined: k.joined ?? [] } }

  // "Stop asking", or take an answered knock off the list.
  async stopAsking (topic) {
    const k = this.knocksList.find((x) => x.topic === topic || x.topic.startsWith(String(topic ?? '')))
    if (!k) throw new Error('no such knock')
    this.knocksList = this.knocksList.filter((x) => x !== k)
    this.#saveKnocks()
    const c = this.claims.get(k.topic)
    if (c) c.reject(new Error('stopped asking'))
    this.app.emit('knocks', {})
    return { stopped: k.topic }
  }

  #setKnock (sharelink, patch) {
    const k = this.knocksList.find((x) => x.sharelink === sharelink)
    if (!k) return null
    Object.assign(k, patch)
    this.#saveKnocks()
    this.app.emit('knocks', {})
    return k
  }

  async #knock (sharelink) {
    const { action, nonce } = readLink(sharelink)
    const app = this.app
    const step = (text) => { this.progress = { text, at: Date.now() }; console.log('[login]', text); app.emit('login-progress', this.progress) }
    step(action === 'room' ? 'joining the handover space' : 'joining the login space')
    // a retry, or a relaunch mid-join: reuse what we have rather than leave and rejoin
    let space = (await app.core.space.list()).find((s2) => s2.sharelink === sharelink)
    if (!space) {
      try { space = await app.core.space.join(sharelink) } catch (err) { throw new Error(`couldn't join the handover space: ${err.message}`) }
    }
    const topic = space.topicHash
    if (this.claims.has(topic)) return this.claims.get(topic).done
    // the knock is on disk from here: a restart of this device picks it up again (resume)
    let k = this.knocksList.find((x) => x.sharelink === sharelink)
    if (!k) { k = { topic, sharelink, action, status: 'waiting', at: Date.now() }; this.knocksList.push(k) } else Object.assign(k, { topic, status: 'waiting', reason: null })
    this.#saveKnocks()
    app.emit('knocks', {})
    clearTimeout(this.leaving?.get(topic))
    this.#sweep(topic).catch(() => {})
    const proof = await signProof(app.device, topic, nonce)

    let claim
    const answer = new Promise((resolve, reject) => {
      claim = { resolve, reject, proof, nonce, action, sharelink, sent: false, host: decodeShareLink(sharelink).publicKey }
      this.claims.set(topic, claim)
    })
    // Keep knocking until the host answers: the connection may still be forming, the host may not be looking yet,
    // or not be online at all. `hi` carries the proof; everything we need to build the request comes back in
    // `hello`. Quickly while the link is fresh, then calmly, for as long as this device waits.
    const hi = () => app.core.messages.send(space, envelope('handover-hi', { proof, device: app.device.ref })).catch(() => {})
    const started = Date.now()
    let timer = null
    const again = () => { hi(); if (Date.now() - started > (LOOK_AGAIN.at(-1) + 10) * 1000 && !this.#peers(topic)) this.#lookAgain(topic); timer = setTimeout(again, Date.now() - started < FAST_FOR ? KNOCK_FAST : KNOCK_CALM); timer.unref?.() }
    // Finding the other device takes two steps that do not wait for one another: each device says "I am on this
    // topic" and asks who else is. A link used the moment it was made is asked for before the owner's notice has
    // landed on the network (2026-12-02), so while nobody is here, ask again.
    const looks = LOOK_AGAIN.map((sec) => { const t = setTimeout(() => { if (!this.#peers(topic)) this.#lookAgain(topic) }, sec * 1000); t.unref?.(); return t })
    hi()
    timer = setTimeout(again, KNOCK_FAST); timer.unref?.()
    const done = (async () => {
      try {
        const { rooms, name } = await answer
        step(`approved; joining ${rooms.length} room${rooms.length === 1 ? '' : 's'}`)
        const joined = await this.#joinRooms(rooms)
        if (action === 'login') await this.#signedIn()
        this.#setKnock(sharelink, { status: 'joined', joined, reason: null })
        return { name, joined, action }
      } catch (err) {
        if (err.message !== 'stopped asking') { step(`failed: ${err.message}`); this.#setKnock(sharelink, { status: 'refused', reason: err.message }) }
        throw err
      } finally {
        clearTimeout(timer)
        for (const t of looks) clearTimeout(t)
        this.claims.delete(topic)
        this.progress = null
        // The handover space has done its job. Leave promptly: the conversation continues inside the real room
        // now, and this link is finished with.
        // (by its topic: the instance kept from the join names a row that a joined room's link has by now)
        leaveSpace(app.core, topic).catch(() => {})
      }
    })()
    claim.done = done
    return done
  }

  // Take the account's name only for a login. A room invitation must leave the
  // scanner's identity and its other rooms exactly as they were.
  //
  // This used to delete the device's human participant outright and mint a fresh
  // key in its place — silently, with no record anywhere. A device that already
  // had rooms would quietly stop being the key those rooms knew, which looks from
  // the outside like keys re-minting themselves. Nothing here discards key
  // material any more: an existing person is kept as `previous` (which the signer
  // code already understands and keeps honouring), and a device that is already
  // somebody with rooms refuses rather than overwriting them.
  // Why this device cannot take the name `name` (it is already somebody else, with rooms), or null. Changes nothing.
  #loginRefusal (name) {
    const app = this.app
    if (!name || app.cfg.participants[name]) return null
    const humans = Object.entries(app.cfg.participants).filter(([, p]) => p.role === 'human')
    if (humans.length && app.cfg.rooms.length) return `this device is already @${humans[0][0]} and is in ${app.cfg.rooms.length} room(s). Logging in as "${name}" would replace that identity — start from a fresh data directory, or remove the rooms first if that is really what you want.`
    return null
  }

  async #becomeIfLogin (action, name) {
    if (action !== 'login' || !name) return
    const app = this.app
    if (app.cfg.participants[name]) return
    const { addParticipant, saveConfig } = await import('./config.js')
    const humans = Object.entries(app.cfg.participants).filter(([, p]) => p.role === 'human')
    const why = this.#loginRefusal(name)
    if (why) throw new Error(why)
    for (const [n, p] of humans) {
      console.log(`[login] this device was @${n}; keeping that key as previous so its old signatures stay readable`)
      delete app.cfg.participants[n]
      app.cfg.replaced ??= []
      app.cfg.replaced.push({ name: n, suite: p.suite, secretKey: p.secretKey, ref: p.ref, at: Date.now() })
    }
    const made = addParticipant(app.cfg, name, { role: 'human' })
    console.log(`[login] this device is now @${name} (${made.ref.slice(0, 20)}…)`)
    saveConfig(app.cfg)
  }

  // Ask the network once more who is on a topic, and say once more that this device is. It touches no connection.
  #lookAgain (topic) {
    try {
      const d = this.app.core.managers?.connection?.discoveryMap?.[topic]
      if (d?.refresh) { console.log('[login] nobody here yet: asking the network again'); d.refresh({ client: true, server: true }).catch(() => {}) }
    } catch {}
  }

  // peers we hold a connection to; with a topic, only those that announced that space
  #peers (topic) {
    const sockets = this.app.core.managers?.sockets
    if (!sockets) return 0
    try { return sockets.getConnectedSockets(topic ? { topics: [topic] } : {}).length } catch { return 0 }
  }

  async #onMessage ({ message, content }) {
    const topic = message.topic
    if (!isOurs(content)) return
    const o = this.offers.get(topic)
    const c = this.claims.get(topic)

    // ---- signing a device in: this device shows a code (B), or answered another device's code (A)
    if (this.shown?.topic === topic) return this.#onShown(this.shown, { message, content })
    if (o?.scanned) return this.#onScanned(topic, o, { message, content })

    // ---- host side
    if (o && (content.type === 'handover-hi' || content.type === 'login-req')) {
      const device = String(content.device ?? content.request?.device?.ref ?? '')
      // The nonce from the link, signed by the asking key. A peer that found the
      // topic some other way cannot produce this, because it never saw the link.
      if (!device || !checkProof(device, String(content.proof ?? ''), topic, o.nonce)) {
        console.log(`[login] ${topic.slice(0, 8)}: knock without the link's nonce — ignored`)
        return
      }
      if (Date.now() > o.expires && !o.asked) return this.#refuse(o, 'that invitation has expired')
      // Used once. The device that used it may still be retrying (a lost answer, an
      // app restarted mid-join), so it is answered again; anyone else is told plainly
      // that the invitation is spent rather than left hanging.
      if (o.used && o.used !== device) return this.#refuse(o, 'that invitation has already been used')

      if (content.type === 'handover-hi') {
        await this.app.core.messages.send(o.space, envelope('handover-hello', {
          action: o.room ? 'room' : 'login',
          root: this.app.root().ref,
          name: o.name,
          roomName: o.roomName,
          org: o.org ?? null,
          convTitle: o.convTitle ?? null
        }))
        return
      }

      // Whoever the owner removed cannot ask to come back: the owner adds them back by hand, or not at all (Guy,
      // 2026-12-02). The owner is not asked, and the device is told plainly. Names the owner did not remove, on a
      // device the owner did not remove, are still shown to the owner without the removed ones.
      const request = o.room ? this.#withoutRemoved(o, content.request, device) : content.request
      if (request === null) { console.log(`[login] a device the owner removed asked to join "${o.roomName}": refused, the owner was not asked`); return this.#refuse(o, REMOVED(o.roomName)) }

      // The host decides. A link is a bearer credential — whoever photographed the
      // screen holds it — so the only thing tying an invitation to the person it was
      // meant for is someone looking at this and saying yes.
      if (this.approve !== 'auto' && !o.granted) {
        if (!o.asked) {
          // what the request asks for, by name and role: the person approving must see it (audit H1)
          const names = (request?.participants ?? []).map((p) => ({ name: String(p.name ?? '?').slice(0, 80), role: p.role === 'human' ? 'human' : 'agent' }))
          o.asked = { device, deviceName: request?.device?.name ?? 'a device', names, room: o.roomName, action: o.room ? 'room' : 'login', at: Date.now() }
          o.request = request // what the yes will be given to: the request these names were read from
          this.#saveOffers()
          this.app.emit('login-ask', { ...o.asked, topic, roomTopic: o.room, org: o.org, conv: o.conv, convTitle: o.convTitle, comesBack: this.#comesBack(o) })
          console.log(`[login] ${o.asked.deviceName} (${device.slice(8, 20)}…) wants ${o.roomName ? `into "${o.roomName}"` : 'to log in'} as ${names.map((n) => `${n.name} (${n.role})`).join(', ') || 'nobody'} — waiting for you`)
        }
        return // nothing is granted until the host grants it
      }
      // The yes was given to one device, for the request its person was shown. A request that comes again from
      // that device (a lost answer, an app restarted mid-join) is answered with that same one; another device
      // holding the same link is told the invitation is taken.
      if (o.asked && device !== o.asked.device) return this.#refuse(o, 'that invitation has already been used')
      return this.#letIn(topic, o, device, o.asked ? o.request : request)
    }

    // ---- joining side
    if (!c) return
    if (content.type === 'handover-hello') {
      // The link names the key that made this space. Anyone else on it offering to be
      // the host is trying to get us to consent to *their* root, so they are ignored.
      if (String(message.publicKey ?? '').toLowerCase() !== String(c.host ?? '').toLowerCase()) {
        if (!c.sent) console.log(`[login] hello from ${String(message.publicKey).slice(0, 8)} but the link says ${String(c.host).slice(0, 8)} — ignored`)
        return
      }
      if (c.sent) {
        // The host has the request and its person has not answered yet. Each knock it answers takes the same
        // request to it again, so a yes given in between goes through whichever version the host runs.
        if (c.again) c.again()
        return
      }
      c.sent = true
      // what the knock is for, as the owner's device describes it: shown while it waits
      this.#setKnock(c.sharelink, { roomName: content.roomName ?? null, org: content.org ?? null, convTitle: content.convTitle ?? null, from: content.name ?? null })
      // a device that is already somebody, with rooms, does not become someone else: say so (until 2026-12-09 this
      // threw into the log and the join waited for ever)
      try { await this.#becomeIfLogin(c.action, content.name) } catch (err) { this.claims.delete(topic); c.reject(err); return }
      // A device that already holds this room is coming back to it: a seat added since, keys made again, or a key
      // the owner removed. A removed key's consent has to say "after" what removed it, and only the room's own
      // record knows that, so the request is built on it. (This is what the pasted join request used to do.)
      // A person joins someone else's room as an account of their own (their own root, which enrolls this device's
      // key), never as a key straight under the owner's root, which is how the owner's own devices look. A device
      // makes its root when it makes its first room; one that joins first makes it now (2026-12-04).
      if (c.action === 'room' && typeof this.app.root === 'function') {
        const account = this.app.root()
        for (const p of Object.values(this.app.participants ?? {})) if (p.role === 'human' && !p.account) p.account = account
      }
      const held = [...this.app.rooms.values()].map((r) => r.room).filter((r) => r.cfg.root === content.root && r.cfg.name === content.roomName)
      const request = await joinRequest({
        root: content.root,
        deviceName: this.app.cfg.deviceName,
        device: this.app.device,
        participants: this.app.participants,
        state: held.length === 1 ? held[0].state : null
      })
      // the trees that hold this device's keys go with it: a room of the new model lets an account in, not keys
      // (docs/rooms-on-spaces.md); a room of today takes no notice of them
      if (typeof this.app.accountTrees === 'function') request.accounts = await this.app.accountTrees().catch(() => [])
      const space = this.offers.get(topic)?.space ?? message.space ?? await this.#spaceFor(topic)
      c.again = () => this.app.core.messages.send(space, envelope('login-req', { proof: c.proof, device: this.app.device.ref, request })).catch(() => {})
      c.again()
      return
    }
    if (content.type === 'login-refused') {
      this.claims.delete(topic)
      c.reject(new Error(String(content.reason ?? 'the other device refused')))
      return
    }
    if (content.type === 'login-ok') {
      this.claims.delete(topic)
      c.resolve({ rooms: cardsAnswered(content), name: content.name })
    }
  }

  async #spaceFor (topic) {
    return (await this.app.core.space.list()).find((s) => s.topicHash === topic)
  }

  // Say no out loud. Silence looks identical to "still connecting", and leaves the
  // other side knocking for three minutes before giving up.
  // A request to join a room, without the people its owner removed (from that room, or from every room of theirs).
  // Null when nothing is left to ask for: the device itself was removed, or everybody on it was.
  #withoutRemoved (o, request, device) {
    const room = this.app.rooms.get(o.room)?.room
    const out = (ref) => !!ref && (!!room?.putOut?.(ref) || !!this.app.removedEverywhereHas?.([ref]))
    if (out(device) || out(request?.device?.ref)) return null
    if (!request) return request
    const all = request.participants ?? []
    const left = all.filter((p) => !out(p.ref) && !out(p.account?.ref))
    if (all.length && !left.length) return null
    if (left.length !== all.length) console.log(`[login] ${all.length - left.length} removed name${all.length - left.length === 1 ? '' : 's'} left out of a request for "${o.roomName}"`)
    return left.length === all.length ? request : { ...request, participants: left }
  }

  async #refuse (o, reason) {
    try { await this.app.core.messages.send(o.space, envelope('login-refused', { reason })) } catch {}
  }

  async #close (topic) {
    const o = this.offers.get(topic)
    if (!o) return
    this.offers.delete(topic)
    clearTimeout(o.linger); clearTimeout(o.expiry); clearTimeout(o.hail)
    for (const t of o.looks ?? []) clearTimeout(t)
    this.#saveOffers()
    try { await leaveSpace(this.app.core, o.space) } catch {}
  }

  claiming () {
    return this.progress
  }
}

function readJSON (path, fallback) {
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return fallback }
}

function writeJSON (path, value) {
  try { writeFileSync(path + '.tmp', JSON.stringify(value, null, 1)); renameSync(path + '.tmp', path) } catch (err) { console.error('[login] could not save', path, err.message) }
}
