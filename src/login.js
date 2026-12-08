// Logging a new device into an account, with nothing copied by hand.
//
// The device that already holds the account (A) makes a throwaway pearcore
// space just for this login and shows a QR: the account root, the display
// name, that space's link, and a one-time token. The new device (B) scans it,
// mints its keys, joins the login space and posts its join request there with
// the token. A checks the token, enrolls B under the root into every room A is
// in, answers with the rooms' cards, and tears the login space down. B joins
// the rooms and is admitted at once: it's already in every chain.
//
// What crosses the login space is public keys, consents and signed ops; the
// token is single-use and expires. The space itself is readable by anyone who
// holds its link for the few minutes it exists, which is why nothing secret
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
export const LOGIN = 'rkeychat-login'
export const PROOF = 'rkeychat-handover'

export function readLink (code) {
  const s = String(code ?? '').trim()
  const d = s.startsWith('pearcore://') || s.includes('://') ? decodeShareLink(s) : null
  if (!d) throw new Error("that isn't a pearcore link")
  const [kind] = String(d.spaceName ?? '').split(':')
  if (kind !== INVITE && kind !== LOGIN) throw new Error(`that link is for "${d.spaceName}", not an rKeyChat invitation`)
  return { action: kind === INVITE ? 'room' : 'login', sharelink: s, nonce: d.nonce, spaceName: d.spaceName }
}
export const isInvitation = (code) => { try { readLink(code); return true } catch { return false } }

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
    this.offers = new Map() // topic -> { space, expires, name, done, used, asked, request, room, roomName, conv… }
    this.claims = new Map() // topic -> { resolve, reject, … } while this device knocks
    // What this device is waiting to join (or was refused from), kept on disk: [{ topic, sharelink, action, status,
    // reason, at, roomName, org, convTitle, from }]. status: 'waiting' | 'refused' | 'joined'.
    this.knocksList = readJSON(join(dataDir(), 'knocks.json'), [])
    this.progress = null // what the running claim is doing, for the UI
    app.core.emitter.on('SpaceMessage', (e) => this.#onMessage(e).catch((err) => console.error('[login]', err.message)))
    if (process.env.RKEYCHAT_LOGIN_TRACE) app.core.emitter.on('SpaceMessage', (e) => { if (this.claims.size || this.offers.size) console.log(`[login] trace ${e.message.topic.slice(0, 8)} ${typeof e.content} ${e.content?.type ?? e.content?.app ?? String(e.content).slice(0, 30)} from ${Buffer.from(e.info?.publicKey ?? '').toString('hex').slice(0, 8)}`) })
  }

  // This pearcore instance holds rooms and login spaces, nothing else: anything that
  // isn't a room is a login space left behind by a daemon that stopped mid-login.
  // Never the one in use: leaving and rejoining the same topic in one process leaves
  // the swarm confused (seen as: the other side's answers never arrive).
  async #sweep (keep) {
    const rooms = new Set(this.app.cfg.rooms.map((r) => r.topic))
    for (const s of await this.app.core.space.list()) {
      if (rooms.has(s.topicHash) || s.topicHash === keep || this.offers.has(s.topicHash) || this.claims.has(s.topicHash)) continue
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
    const out = [...this.offers.entries()].map(([topic, o]) => ({ topic, expires: o.expires, name: o.name, nonce: o.nonce, room: o.room, roomName: o.roomName, org: o.org, conv: o.conv, convTitle: o.convTitle, used: o.used, asked: o.asked ?? null, request: o.request ?? null, granted: !!o.granted }))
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
      if (o.asked) this.app.emit('login-ask', { ...o.asked, topic })
    }
    this.#saveOffers()
    for (const k of this.knocksList.filter((x) => x.status === 'waiting')) this.#knock(k.sharelink).catch(() => {})
  }

  // Everything still open, so the host can see what is outstanding and kill it.
  pending () {
    const now = Date.now()
    return [...this.offers.entries()]
      .filter(([, o]) => o.expires > now || o.asked)
      .map(([topic, o]) => ({ topic, expires: o.expires, room: o.roomName, action: o.room ? 'room' : 'login', used: !!o.used }))
  }

  // Who is at the door. The host sees the device's name and the start of its key,
  // which is what can actually be compared against the other screen.
  asking () {
    return [...this.offers.entries()]
      .filter(([, o]) => o.asked && !o.granted)
      .map(([topic, o]) => ({ ...o.asked, topic, roomTopic: o.room, org: o.org, conv: o.conv, convTitle: o.convTitle }))
  }

  // Say yes. The device at the door is let in at once, on the request the person was shown: nothing waits for
  // another knock and nothing has to be scanned again. (Until 2026-12-02 a yes only set a mark and waited for the
  // request to come again, and a waiting device sent its request once: the yes never arrived, and the join gave
  // up after three minutes. Lesson an-approved-invitation-waited-for-a-request-sent-once.)
  // `wake`: the people let in may also wake the project's agents (Guy, 2026-12-04: a guest "can't act without my
  // approval OR if i give the user approval to use and wake the agent"). Without it they talk; the agents wait.
  async grant (topic, { wake = false } = {}) {
    const key = this.#offerKey(topic)
    const o = this.offers.get(key)
    if (!o?.asked) throw new Error('nobody is waiting on that invitation')
    o.granted = true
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
    return { granted: o.asked.deviceName, room: o.roomName, wake: !!wake }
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
      for (const { room } of owned) {
        // a login code says "this device is me"; a room invite says "this device may join this room", nothing more
        try { await room.approve(request, { asOwner: !o.room }); rooms.push(roomCard(room.cfg)) } catch (err) { why ??= err.message; console.error(`[login] ${room.cfg.name}:`, err.message) }
      }
      return { rooms, why }
    })()
    const { rooms, why } = await o.letIn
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

  // B: use an invitation. With `wait` (the CLI, a login on a new device) it resolves once the owner said yes and the
  // rooms are joined; without it (the app's "Join with key") it answers at once with the knock, which then waits
  // on disk until the owner answers or this device stops asking (knocks(), stopAsking()).
  async claim (code, { wait = true } = {}) {
    const { action, sharelink } = readLink(code)
    const done = this.#knock(sharelink)
    if (wait) return done
    done.catch(() => {})
    const k = this.knocksList.find((x) => x.sharelink === sharelink)
    return { waiting: true, action, knock: k ? this.#knockView(k) : null }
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
        const joined = []
        for (const r of rooms) {
          try {
            const inv = cardFrom(r)
            if (app.rooms.has(inv.topic)) { joined.push(inv.name); continue }
            await app.joinRoom(inv)
            joined.push(inv.name)
          } catch (err) { console.error('[login] join', err.message) }
        }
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
        app.core.space.leave(space).catch(() => {})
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
  async #becomeIfLogin (action, name) {
    if (action !== 'login' || !name) return
    const app = this.app
    if (app.cfg.participants[name]) return
    const { addParticipant, saveConfig } = await import('./config.js')
    const humans = Object.entries(app.cfg.participants).filter(([, p]) => p.role === 'human')
    if (humans.length && app.cfg.rooms.length) {
      throw new Error(`this device is already @${humans[0][0]} and is in ${app.cfg.rooms.length} room(s). Logging in as "${name}" would replace that identity — start from a fresh data directory, or remove the rooms first if that is really what you want.`)
    }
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
          this.app.emit('login-ask', { ...o.asked, topic, roomTopic: o.room, org: o.org, conv: o.conv, convTitle: o.convTitle })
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
      await this.#becomeIfLogin(c.action, content.name)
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
    clearTimeout(o.linger); clearTimeout(o.expiry)
    this.#saveOffers()
    try { await this.app.core.space.leave(o.space) } catch {}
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
