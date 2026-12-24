// rKeyChat wire format. Everything rides inside pearcore SpaceMessage payloads
// as { app: 'rkeychat', v: 0, type, ... }. pearcore signs each envelope with
// the sending *device* key; chat messages and controls are additionally signed
// by their *author's* rKey-enrolled key, so they stay verifiable when relayed
// or replayed from history by any peer.

import { randomBytes } from 'node:crypto'
import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, verifySig } from 'rkey'

export const APP = 'rkeychat'
export const V = 0

// Scopes rKeyChat defines on top of rKey core.
export const SCOPES = {
  host: 'host', // a device allowed to carry room traffic (pearcore whitelist)
  chat: 'chat', // may post
  admin: 'admin', // a human: can steer budget/pause, un-addressed messages go to everyone
  agent: 'agent' // an AI participant
}

export const envelope = (type, body) => JSON.parse(JSON.stringify({ app: APP, v: V, type, ...body }))
export const isOurs = (payload) => payload && typeof payload === 'object' && payload.app === APP && payload.v === V

const newId = () => randomBytes(12).toString('hex')

// Conversations: a room holds many. A record's `conv` names the one it belongs to; records
// without one (everything before 2026-11-18) belong to the default conversation, MAIN. The
// field is signed like any other, and old daemons verify and store it unchanged (verifyBody
// covers every field), they just show every conversation as one.
export const MAIN = 'main'
export const isConvId = (s) => s === MAIN || /^[0-9a-f]{8,32}$/.test(String(s ?? ''))
export const newConvId = () => randomBytes(8).toString('hex')
// what goes into a signed body: nothing for the default conversation, so old records and new ones agree
const convField = (conv) => conv && conv !== MAIN ? String(conv) : undefined

// Strip undefined fields: pearcore's canonicalStringify writes them as a bare
// `undefined` (invalid JSON), and the receiver then silently drops the whole
// message. rKey's canonical() already ignores them, so signatures don't change.
export const clean = (obj) => JSON.parse(JSON.stringify(obj))


const HEX64 = /^[0-9a-f]{64}$/
const KEY_REF = /^[a-z0-9]+:[0-9a-f]{64}$/

// Canonical content hash of a signed record: used as the `prev` link in per-author per-room chains.
export const recordHash = (rec) => bytesToHex(digest('rkeychat-rec', rec))

// Validate the chain fields of a record:
//   - 'legacy': neither seq nor prev is present (pre-chain record)
//   - 'chained': seq is a positive integer; seq 1 has prev === null, seq > 1 has a 64-hex prev hash
//   - 'invalid': malformed seq or prev
export function validateChainFields (rec) {
  if (!rec || typeof rec !== 'object') return 'invalid'
  if (rec.seq === undefined && rec.prev === undefined) return 'legacy'
  if (!Number.isSafeInteger(rec.seq) || rec.seq < 1) return 'invalid'
  if (rec.seq === 1) return rec.prev === null ? 'chained' : 'invalid'
  return typeof rec.prev === 'string' && HEX64.test(rec.prev) ? 'chained' : 'invalid'
}

function chainBody (seq, prev) {
  if (seq === undefined) return {}
  if (!Number.isSafeInteger(seq) || seq < 1) throw new Error('seq must be a positive integer')
  if (seq === 1) return { seq: 1, prev: null }
  if (typeof prev !== 'string' || !HEX64.test(prev)) throw new Error('prev must be a 64-hex record hash for seq > 1')
  return { seq, prev }
}

async function signBody (domain, signer, body) {
  const full = clean({ ...body, author: signer.ref })
  return { ...full, sig: bytesToHex(await signer.sign(digest(domain, full))) }
}

function verifyBody (domain, obj) {
  if (!obj || typeof obj.sig !== 'string' || typeof obj.author !== 'string') return false
  const { sig, ...body } = obj
  return verifySig(obj.author, sig, digest(domain, body))
}

// A chat message. `re` lists the messages this one answers; `depth` is how
// many agent hops it is from the last human message (humans are always 0).
// `via: 'voice'` marks a dictated message (signed, so agents can trust the flag).
// `att` lists attachments by content hash: [{ hash, mime, size, duration, peaks, transcript }].
export async function makeMessage (signer, { room, text, mentions = [], re = [], depth = 0, via, att, conv, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-msg', signer, { kind: 'msg', id: newId(), room, ts, text, mentions, re, depth, via, att, conv: convField(conv), ...chainBody(seq, prev) })
}

// A control: budget and pause changes. Only admins' controls count.
//   action: 'extend' (n) | 'unlimited' | 'until' (until: ms epoch) | 'pause' | 'resume' | 'reset'
//   with agent set: 'pause' | 'resume' | 'limit' (n) for that one agent
// 'source' (att = one file) says a file is in the project's sources folder on the device that signs it: it is in
// the space at that path, every device brings it down and puts it at the same path, and no message is posted
// (src/room.js scanSources). The latest record for a path is the file at that path. Anyone who may chat may add one.
// Besides the round controls: 'charter' (text = the room's purpose, order = which
// agent answers an open-floor message first, agents = per-agent rules for THIS room:
// { [name]: { role, wake, backupFor } } where wake is 'order' (in the turn order),
// 'mention' (only when named or replied to) or 'backup' (silent until backupFor is
// quiet past its window or offline, then plays its part)) and 'rename'.
// Conversations and apps: 'conv' (conv = its id; text = title; archived; runtime) describes one
// conversation of the room, latest record per field wins; 'app' (app = which app made this
// room, role = what the room is to it: 'chat' | 'project', name, icon) is the signed note
// PearDrive's "My Apps" asks for, so a space can say which app it belongs to. 'project' (name, home, text, org)
// asks one of the owner's devices to make a project; the answering room's 'app' note carries `request` (that
// record's id). 'close' (owner only) says the room is finished: the owner's devices drop it, a member's device keeps
// a read-only copy marked as deleted. 'propose' (what: 'delete', files) is one of the owner's devices asking the
// device that holds the room's key to do that; 'resolve' (proposal, choice: 'decline' | 'withdraw') settles one
// without doing it. 'conv' also carries `deleted` (the conversation leaves every list).
// Permissions (docs/project-agents.md "Asking a person"): an agent's 'ask' record (kind 'ask', below) is answered
// by an 'answer' control { ask: <the ask's id>, choice } from one of the owner's own keys only (account-gated).
export const ASK_CHOICES = ['allow_once', 'allow_always', 'reject_once', 'reject_always']
// 'contact': a small space for two people (Peers' "Just you two", 2026-12-08); an older device reads it as 'chat'
export const APP_ROLES = ['chat', 'project', 'contact']
export const WAKE_MODES = ['order', 'mention', 'backup']
export function cleanAgentRules (agents) {
  if (!agents || typeof agents !== 'object') return undefined
  const out = {}
  for (const [name, r] of Object.entries(agents).slice(0, 32)) {
    if (!r || typeof r !== 'object') continue
    const rule = {}
    if (r.role) rule.role = String(r.role).slice(0, 4000)
    if (WAKE_MODES.includes(r.wake) && r.wake !== 'order') rule.wake = r.wake
    if (rule.wake === 'backup' && r.backupFor) rule.backupFor = String(r.backupFor).slice(0, 80)
    if (Number(r.tokensPerDay) > 0) rule.tokensPerDay = Math.round(Number(r.tokensPerDay))
    if (rule.wake === 'backup' && !rule.backupFor) delete rule.wake
    if (Object.keys(rule).length) out[String(name).slice(0, 80)] = rule
  }
  return out
}
// A 'seat' control's payload: the settings asked for (a request from any of the owner's devices), or how the seat
// now runs (`applied: true`, written by the device that hosts it; it carries the providers that host has, names only).
const SEAT_STR = ['permissionMode', 'model', 'provider', 'via', 'dir']
function cleanSeat (seat) {
  if (seat === undefined) return undefined
  if (!seat || typeof seat !== 'object') return {}
  const out = {}
  for (const k of SEAT_STR) if (seat[k] !== undefined) out[k] = seat[k] === null ? null : String(seat[k]).slice(0, 200)
  if (seat.askMinutes !== undefined) out.askMinutes = seat.askMinutes === null ? null : Number(seat.askMinutes)
  if (seat.applied) out.applied = true
  // the host's first word on a seat in this room: the conversation draws it as "@name joined · Auto"
  if (seat.arrived) out.arrived = true
  if (Array.isArray(seat.providers)) out.providers = seat.providers.slice(0, 16).map((p) => ({ name: String(p?.name ?? '').slice(0, 24), hasToken: !!p?.hasToken }))
  if (seat.auto !== undefined) out.auto = seat.auto === null ? null : cleanAuto(seat.auto, { grant: true })
  return out
}

// An Auto grant or cap: { minutes, turns } (null = no limit); a host's echo of a seat's grant also says since when,
// how many turns it has used and which mode it goes back to.
const num = (v) => (v == null || v === '' ? null : Number(v))
function cleanAuto (auto, { grant = false } = {}) {
  if (!auto || typeof auto !== 'object') return { minutes: null, turns: null }
  const out = { minutes: num(auto.minutes), turns: num(auto.turns) }
  if (grant) {
    if (auto.since !== undefined) out.since = Number(auto.since)
    if (auto.used !== undefined) out.used = Number(auto.used)
    if (auto.back !== undefined) out.back = String(auto.back).slice(0, 24)
  }
  return out
}

// The file of a 'source' control: what a message's file attachment carries, and nothing else. One per record.
const cleanSourceAtt = (att) => {
  const a = Array.isArray(att) ? att[0] : null
  if (!a?.hash || !a.path) return undefined
  const px = (v) => Number(v) > 0 ? Math.round(Number(v)) : undefined
  return [{ hash: String(a.hash).slice(0, 128), kind: 'file', name: String(a.name ?? 'file').slice(0, 255), path: String(a.path).slice(0, 1024), mime: String(a.mime ?? 'application/octet-stream').slice(0, 120), size: Math.round(Number(a.size) || 0), w: px(a.w), h: px(a.h) }]
}

function cleanMove (m) {
  const st = m?.statement
  if (!st || typeof st !== 'object' || typeof m.sharelink !== 'string') return undefined
  const str = (v, n) => String(v ?? '').slice(0, n)
  return {
    statement: {
      v: 0, kind: 'takeover', room: str(st.room, 64),
      from: { root: str(st.from?.root, 140), seq: Math.round(Number(st.from?.seq)) || 0, head: str(st.from?.head, 140) },
      to: str(st.to, 140), space: str(st.space, 64), ts: Math.round(Number(st.ts)) || 0,
      retire: (Array.isArray(st.retire) ? st.retire : []).slice(0, 500).map((r) => str(r, 140)),
      sig: str(st.sig, 300)
    },
    sharelink: m.sharelink.slice(0, 2000)
  }
}

export async function makeControl (signer, { room, action, att, n, until, agent, style, text, order, agents, name, conv, archived, deleted, runtime, app, role, icon, home, org, request, ask, choice, seat, auto, rule, revoke, what, files, proposal, wake, out, move, follow, starts, to, card, device, person, chain, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-control', signer, {
    kind: 'control', id: newId(), room, ts, action, n, until, agent, style, ...chainBody(seq, prev),
    // a 'source': the one file a device found in the project's sources folder (its place in the space is its path)
    att: cleanSourceAtt(att),
    text: text === undefined ? undefined : String(text).slice(0, 8000),
    order: Array.isArray(order) ? order.map(String).slice(0, 32) : undefined,
    agents: cleanAgentRules(agents),
    name: name === undefined ? undefined : String(name).trim().slice(0, 80),
    // a 'conv' control names its conversation outright (MAIN included: the default one can be renamed)
    conv: conv === undefined ? undefined : String(conv).slice(0, 32),
    archived: archived === undefined ? undefined : !!archived,
    // a 'conv' control: the conversation is deleted (it leaves every list; false brings it back)
    deleted: deleted === undefined ? undefined : !!deleted,
    runtime: runtime === undefined ? undefined : runtime === null ? null : String(runtime).slice(0, 80),
    app: app === undefined ? undefined : String(app).slice(0, 40),
    role: role === undefined ? undefined : String(role).slice(0, 20),
    icon: icon === undefined ? undefined : String(icon).slice(0, 20000),
    // the device a project lives on: { device: <device key ref>, name: 'macbook' } (app and project controls)
    home: home === undefined ? undefined : home === null ? null : { device: String(home.device).slice(0, 140), name: String(home.name ?? '').slice(0, 80) },
    // the organization a project belongs to (a name people use: 'Bitcoin Audible'); null takes it out of one
    org: org === undefined ? undefined : org === null ? null : String(org).trim().slice(0, 80),
    // the 'project' request (its record id) an 'app' note answers: the device that asked matches the room by it
    request: request === undefined ? undefined : String(request).slice(0, 32),
    // an 'allow': whether the person `name` may wake the room's agents (the owner's own keys always may)
    wake: wake === undefined ? undefined : !!wake,
    // an 'answer': which ask, and what was chosen (one of ASK_CHOICES)
    ask: ask === undefined ? undefined : String(ask).slice(0, 32),
    choice: choice === undefined ? undefined : String(choice).slice(0, 16),
    // a 'seat' control (`agent` names the seat): the settings asked for, or how it now runs (seat-settings.js)
    seat: cleanSeat(seat),
    // an 'auto' control: the room's cap on Auto grants
    auto: auto === undefined ? undefined : cleanAuto(auto),
    // a 'grant' control: a rule the project's agents may use without asking (src/grants.js), or its withdrawal
    rule: rule === undefined ? undefined : String(rule).slice(0, 600),
    revoke: revoke ? true : undefined,
    // a 'propose' control: what one of the owner's devices asks the device holding the room's key to do ('delete';
    // `files`: and the project's folder on its home device); a 'resolve' names the proposal it settles
    what: what === undefined ? undefined : String(what).slice(0, 20),
    files: files === undefined ? undefined : !!files,
    proposal: proposal === undefined ? undefined : String(proposal).slice(0, 32),
    // a 'device-out' control: the device that signs out of the owner's account (its own key) and a number for
    // this sign-out, which the next sign-in names so that a late note does not put the device out again. `keep`:
    // its person asks the account to keep the agents that run on it (a wish; the account's device answers it)
    out: out === undefined ? undefined : { device: String(out?.device ?? '').slice(0, 140), id: String(out?.id ?? '').slice(0, 32), ...(out?.keep === true ? { keep: true } : {}) },
    // a 'takeover' control: the account moved to a new key (account-move.js). The statement the new key signed
    // and the link of the project's new space. The room checks the statement before it keeps the record.
    move: move === undefined ? undefined : cleanMove(move),
    // an 'app' note (2026-12-13, a project made anywhere): every computer of the account holds a folder of its own
    // (`follow`), and the device whose agent it starts with, chosen when it was made (`starts`)
    follow: follow === undefined ? undefined : !!follow,
    starts: starts === undefined ? undefined : starts === null ? null : { device: String(starts.device ?? '').slice(0, 140), name: String(starts.name ?? '').slice(0, 80), ...(starts.engine ? { engine: String(starts.engine).slice(0, 40) } : {}) },
    // an 'adopt' (a project a device made while the account's key was elsewhere) and its 'adopted' answer: the device
    // it is for, the project's card, the device and its person with their yes to the account's key, and the answer's
    // member list (account-gated: only the account's own keys write either)
    to: to === undefined ? undefined : String(to).slice(0, 140),
    card: card === undefined ? undefined : cleanCard(card),
    device: device === undefined ? undefined : { ref: String(device?.ref ?? '').slice(0, 140), name: String(device?.name ?? '').slice(0, 80), consent: String(device?.consent ?? '').slice(0, 400) },
    person: person === undefined ? undefined : { ref: String(person?.ref ?? '').slice(0, 140), name: String(person?.name ?? '').slice(0, 80), consent: String(person?.consent ?? '').slice(0, 400) },
    chain: chain === undefined ? undefined : (Array.isArray(chain) ? chain.slice(0, 200) : undefined)
  })
}

// A project's card inside a record: its name, link, key and topic, nothing else
function cleanCard (c) {
  if (!c || typeof c !== 'object') return undefined
  return { name: String(c.name ?? '').slice(0, 200), sharelink: String(c.sharelink ?? '').slice(0, 2000), root: String(c.root ?? '').slice(0, 200), topic: String(c.topic ?? '').slice(0, 64), ...(c.space ? { space: String(c.space).slice(0, 64) } : {}) }
}

// An agent asks a person for a permission its seat's tool list does not settle (src/acp.js): which tool, what it
// would do (one line), the input in full (trimmed), the choices the agent offered, and when the question lapses.
// Signed by the agent; shown in the conversation; answered by an 'answer' control from the owner's keys.
export async function makeAsk (signer, { room, conv, tool, what, input, options = [], expires, rule, ruleLabel, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-ask', signer, {
    kind: 'ask', id: newId(), room, ts, conv: convField(conv), ...chainBody(seq, prev),
    tool: String(tool ?? '').slice(0, 40),
    what: String(what ?? '').replace(/\s+/g, ' ').slice(0, 200),
    input: input === undefined ? undefined : String(input).slice(0, 2000),
    options: (Array.isArray(options) ? options : []).slice(0, 8).map((o) => ({ id: String(o.id ?? o.optionId ?? '').slice(0, 64), kind: String(o.kind ?? '').slice(0, 16), name: o.name === undefined ? undefined : String(o.name).slice(0, 80) })),
    expires: Number(expires) || ts + 10 * 60_000,
    // what "Allow for this project" would grant (src/grants.js grantFor): the rule, and how the card words it
    rule: rule ? String(rule).slice(0, 600) : undefined,
    ruleLabel: rule && ruleLabel ? String(ruleLabel).slice(0, 200) : undefined
  })
}

// Activity: what an agent is doing right now (reading, running, editing).
// Shown to people on request; never part of the conversation agents read.
// `claim` lists the message ids this agent is now answering (turn order: the
// next agent in line stands down when it sees an earlier one's claim).
// `usage` is what one wake of this agent actually cost, as reported by the runtime
// that spent it: { model, in, out, cacheRead, cacheWrite }. A wake is the unit of
// spend (an agent pays for its whole context before it writes a word), so this is
// what the caps in the room's charter are measured against.
export const cleanUsage = (u) => {
  if (!u || typeof u !== 'object') return undefined
  const n = (x) => Number.isFinite(Number(x)) && Number(x) >= 0 ? Math.round(Number(x)) : 0
  const out = { model: String(u.model ?? '').slice(0, 60), in: n(u.in), out: n(u.out), cacheRead: n(u.cacheRead), cacheWrite: n(u.cacheWrite) }
  return (out.in + out.out + out.cacheRead + out.cacheWrite) > 0 ? out : undefined
}
export async function makeActivity (signer, { room, text, claim, usage, conv, ts = Date.now() }) {
  return signBody('rkeychat-activity', signer, { kind: 'activity', id: newId(), room, ts, text: String(text).slice(0, 2000), claim: Array.isArray(claim) && claim.length ? claim.map(String).slice(0, 64) : undefined, usage: cleanUsage(usage), conv: convField(conv) })
}

// A reaction: an emoji on a message, toggled on or off. Never wakes anyone.
export async function makeReaction (signer, { room, target, emoji, on = true, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-react', signer, { kind: 'react', id: newId(), room, ts, target: String(target), emoji: String(emoji).slice(0, 16), on: !!on, ...chainBody(seq, prev) })
}

// Moderation: an admin removes a message from the room. Its attachments'
// hashes are blocked here too, so they can't be served or re-posted in this
// room. (Copies people already downloaded stay theirs.)
// `hashes` blocks those files in this room. `unblock` lifts a block applied earlier
// — banning a file by accident has to be recoverable, or it is a footgun. An old
// peer that doesn't know `unblock` simply keeps the block, which fails closed.
export async function makeRedaction (signer, { room, target, hashes = [], unblock, reason, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-redact', signer, {
    kind: 'redact', id: newId(), room, ts, target: String(target), hashes, reason,
    unblock: Array.isArray(unblock) && unblock.length ? unblock.map(String).slice(0, 64) : undefined,
    ...chainBody(seq, prev)
  })
}

// Word of another room, delivered through a room both sides already share: "your device
// has been signed into room X; here is how to reach it". Admin-only. `card` is that room's
// card (room-card.js). `code` is the same card packed the old way, for a device on a version
// that reads nothing else (old-room-code.js); it goes when that file goes.
export async function makeInvite (signer, { room, to, card, code, name, seq, prev, ts = Date.now() }) {
  return signBody('rkeychat-invite', signer, { kind: 'invite', id: newId(), room, ts, to, card, code, name, ...chainBody(seq, prev) })
}

export function verifyRecord (rec) {
  if (rec?.kind === 'invite') return verifyBody('rkeychat-invite', rec)
  if (rec?.kind === 'redact') return verifyBody('rkeychat-redact', rec)
  if (rec?.kind === 'react') return verifyBody('rkeychat-react', rec)
  if (rec?.kind === 'msg') return verifyBody('rkeychat-msg', rec)
  if (rec?.kind === 'control') return verifyBody('rkeychat-control', rec)
  if (rec?.kind === 'activity') return verifyBody('rkeychat-activity', rec)
  if (rec?.kind === 'ask') return verifyBody('rkeychat-ask', rec)
  return false
}

export function parseMentions (text, names) {
  const found = new Set()
  for (const m of String(text).matchAll(/@([a-z0-9][a-z0-9_-]*)/gi)) {
    const n = m[1].toLowerCase()
    if (names.includes(n)) found.add(n)
    if (n === 'all' || n === 'everyone') names.forEach((x) => found.add(x))
  }
  return [...found]
}

// A signed chain pin: seals the last trusted position (seq + hash) of an author's message chain in a room,
// written by the revoker on removal or by a retiring key on leave(). Stored and synced alongside the rKey
// chain without modifying upstream rKey.
const PIN_DOMAIN = 'rkeychat-chain-pin'

export async function makeChainPin (signer, { room, author, seq = 0, hash = null, allowLegacy = false, legacyIds, revokeSig, ts = Date.now() }) {
  if (!Number.isSafeInteger(seq) || seq < 0) throw new Error('pin seq must be a non-negative integer')
  if (seq === 0 && hash !== null) throw new Error('pin hash must be null when seq is 0')
  if (seq > 0 && (typeof hash !== 'string' || !HEX64.test(hash))) throw new Error('pin hash must be a 64-hex hash when seq > 0')
  const normLegacyIds = allowLegacy && Array.isArray(legacyIds)
    ? [...new Set(legacyIds.map((x) => String(x)).filter((x) => x.length > 0 && x.length <= 64))].sort()
    : undefined
  const body = clean({
    v: 0,
    kind: 'chain-pin',
    room: String(room),
    author: String(author),
    by: signer.ref,
    seq,
    hash: seq === 0 ? null : hash,
    allowLegacy: !!allowLegacy,
    legacyIds: allowLegacy && normLegacyIds?.length ? normLegacyIds : undefined,
    revokeSig: revokeSig ? String(revokeSig).slice(0, 300) : undefined,
    ts: Math.round(Number(ts)) || Date.now()
  })
  return { ...body, sig: bytesToHex(await signer.sign(digest(PIN_DOMAIN, body))) }
}

export function verifyChainPin (pin, { room } = {}) {
  if (!pin || typeof pin !== 'object' || pin.v !== 0 || pin.kind !== 'chain-pin') return false
  if (typeof pin.room !== 'string' || (room && pin.room !== room)) return false
  if (!KEY_REF.test(String(pin.author ?? '')) || !KEY_REF.test(String(pin.by ?? ''))) return false
  if (!Number.isSafeInteger(pin.seq) || pin.seq < 0) return false
  if (pin.seq === 0 ? pin.hash !== null : !(typeof pin.hash === 'string' && HEX64.test(pin.hash))) return false
  if (typeof pin.allowLegacy !== 'boolean') return false
  if (pin.legacyIds !== undefined) {
    if (!Array.isArray(pin.legacyIds) || pin.legacyIds.length > 10000) return false
    if (!pin.legacyIds.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 64)) return false
  }
  if (pin.revokeSig !== undefined && (typeof pin.revokeSig !== 'string' || !pin.revokeSig.length)) return false
  if (!Number.isSafeInteger(pin.ts) || typeof pin.sig !== 'string') return false
  const { sig, ...body } = pin
  try { return verifySig(pin.by, sig, digest(PIN_DOMAIN, body)) } catch { return false }
}

// A minimal fork proof: two different validly signed entries from the same author key at the same seq in the same room.
export function makeForkProof (a, b) {
  const ha = recordHash(a)
  const hb = recordHash(b)
  const entries = ha <= hb ? [a, b] : [b, a]
  return { author: a.author, room: a.room, seq: a.seq, entries }
}

export function verifyForkProof (proof, { room } = {}) {
  if (!proof || typeof proof !== 'object') return false
  if (!Array.isArray(proof.entries) || proof.entries.length !== 2) return false
  const [a, b] = proof.entries
  if (!verifyRecord(a) || !verifyRecord(b)) return false
  if (validateChainFields(a) !== 'chained' || validateChainFields(b) !== 'chained') return false
  if (a.room !== b.room || (room && a.room !== room)) return false
  if (a.author !== b.author || a.seq !== b.seq) return false
  if (proof.room !== a.room || proof.author !== a.author || proof.seq !== a.seq) return false
  return recordHash(a) !== recordHash(b)
}
