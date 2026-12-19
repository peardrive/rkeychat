// Moving an account to a new key (docs/moving-the-account-key.md).
//
// The account key is the one key that writes who is in a project. When the device that held it is lost, nothing
// can add or remove anyone again. The move starts a new member list for the same project under a new key, and
// says where it takes over from the old one. This file holds the three things every device needs to agree on:
//
//   1. the takeover statement: "list <new key> takes over project <room> from list <old key> at entry <seq>",
//      signed by the new key;
//   2. where each list is kept on disk (the old list is never written over);
//   3. the rule for whom a device trusts once a project has two lists (MovedState).
//
// The move only adds. Nothing here deletes a record, a key, a list or a file.
//
// Why a new pearcore space as well as a new list: a space's read list can only be changed by the device that
// made the space. The lost device made the old ones, so no device that comes later could ever be let into them.
// The statement names the new space; the old one stays in use, read-only in effect, until everyone has followed.

import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, verifySig } from 'rkey'

const DOMAIN = 'rkeychat-takeover'
const HEX64 = /^[0-9a-f]{64}$/
const isRef = (s) => typeof s === 'string' && /^[a-z0-9]+:[0-9a-f]{64}$/.test(s)

/** Sign the statement with the new account key. `from`: { root, seq, head } of the list taken over. `retire`: the
 *  keys of the old list that do not come along (the old account key and what was on the lost device). */
export async function makeTakeover (rootSigner, { room, from, space, retire = [], ts = Date.now() }) {
  const body = { v: 0, kind: 'takeover', room, from: { root: from.root, seq: from.seq, head: from.head }, to: rootSigner.ref, space, ts, retire: [...new Set(retire)].sort() }
  return { ...body, sig: bytesToHex(await rootSigner.sign(digest(DOMAIN, body))) }
}

/** Is this a well-formed statement, signed by the key it names as the new one? It says nothing about whether that
 *  key should be followed: that is a person's answer, on each device. */
export function verifyTakeover (st) {
  if (!st || typeof st !== 'object' || st.v !== 0 || st.kind !== 'takeover') return false
  if (typeof st.room !== 'string' || !HEX64.test(st.room) || typeof st.space !== 'string' || !HEX64.test(st.space)) return false
  if (!isRef(st.to) || !st.from || !isRef(st.from.root) || st.to === st.from.root) return false
  if (!Number.isSafeInteger(st.from.seq) || st.from.seq < 0 || typeof st.from.head !== 'string') return false
  if (!Number.isSafeInteger(st.ts) || !Array.isArray(st.retire) || st.retire.length > 500 || !st.retire.every(isRef)) return false
  if (typeof st.sig !== 'string') return false
  const { sig, ...body } = st
  try { return verifySig(st.to, sig, digest(DOMAIN, body)) } catch { return false }
}

// A key the move did not retire, and that has not followed, can still be put out by the account's owner: a member
// list this project moved from is never written again, so the owner says it in a statement of its own, signed by
// the key of the list of now ("leave behind"). `on: false` is the undo. The newest statement about a key is the
// one that holds. What the key signed before the statement stays good: its old messages are still its messages.
const LEFT_DOMAIN = 'rkeychat-left-behind'

/** Sign "these keys of the lists before stay behind" (`on`), or its undo, with the key of the list of now. */
export async function makeLeftBehind (rootSigner, { room, keys, on = true, ts = Date.now() }) {
  const body = { v: 0, kind: 'left-behind', room, by: rootSigner.ref, keys: [...new Set(keys)].sort(), on: !!on, ts }
  return { ...body, sig: bytesToHex(await rootSigner.sign(digest(LEFT_DOMAIN, body))) }
}

/** Is this a well-formed leave-behind statement for `room`, signed by `root` (the key of the list of now)? */
export function verifyLeftBehind (st, { room, root }) {
  if (!st || typeof st !== 'object' || st.v !== 0 || st.kind !== 'left-behind' || st.room !== room || st.by !== root) return false
  if (!Array.isArray(st.keys) || !st.keys.length || st.keys.length > 200 || !st.keys.every(isRef) || typeof st.on !== 'boolean') return false
  if (!Number.isSafeInteger(st.ts) || typeof st.sig !== 'string') return false
  const { sig, ...body } = st
  try { return verifySig(st.by, sig, digest(LEFT_DOMAIN, body)) } catch { return false }
}

/** The keys left behind now, from the statements that hold: Map ref -> { ts, by }. The newest statement about a
 *  key decides (an undo takes it off). */
export function leftBehindOf (statements, { room, root }) {
  const last = new Map()
  for (const st of statements ?? []) {
    if (!verifyLeftBehind(st, { room, root })) continue
    for (const k of st.keys) { const had = last.get(k); if (!had || st.ts > had.ts || (st.ts === had.ts && st.sig > had.sig)) last.set(k, st) }
  }
  const out = new Map()
  for (const [k, st] of last) if (st.on) out.set(k, { ts: st.ts, by: st.by })
  return out
}

/** A `before` entry of a room's config or card, checked: { root, space, statement } (+ sharelink where it is known).
 *  `next` is the root that took over from it. Throws on anything else. */
export function readBefore (b, next) {
  if (!b || typeof b !== 'object' || !isRef(b.root) || typeof b.space !== 'string' || !HEX64.test(b.space)) throw new Error('that is not a list a project moved from')
  if (!verifyTakeover(b.statement) || b.statement.from.root !== b.root || (next && b.statement.to !== next)) throw new Error('the statement of a moved project does not hold')
  const out = { root: b.root, space: b.space, statement: b.statement }
  if (typeof b.sharelink === 'string' && b.sharelink.includes('://') && b.sharelink.length <= 2000) out.sharelink = b.sharelink
  return out
}

/** The file a room keeps the list of `root` in. The oldest list a device knows of stays in chain.json, where it
 *  always was; a list that took over gets a file of its own, so the old one is never written over. */
export function chainFileOf (rcfg, root) {
  const oldest = rcfg.before?.[0]?.root ?? rcfg.root
  return root === oldest ? 'chain.json' : `chain-${String(root).split(':')[1].slice(0, 16)}.json`
}

/** A key as a person compares it: six digits made from the whole key, the same on every device. */
export function keyCode (ref) {
  const d = digest('rkeychat-key-code', { key: String(ref) })
  const n = ((d[0] << 24) | (d[1] << 16) | (d[2] << 8) | d[3]) >>> 0
  return String(n % 1_000_000).padStart(6, '0')
}

/**
 * Whom a device trusts in a project that moved: the new list, and behind it the lists it took over from.
 *
 *   - a key the new list knows: the new list decides (what it signed before the takeover is judged by the list
 *     of that time);
 *   - a key only an old list knows, and that was not retired: a member that has not followed yet. It is still
 *     heard, as it was;
 *   - a retired key (the lost account key, the lost device): what it signed up to the takeover stays good, nothing
 *     after it does.
 *
 * `olds`: oldest first, [{ state, at, retired: Set }] (`state`: that list's rKey state, frozen at the takeover).
 * `left`: the keys the owner left behind after the move (leftBehindOf): out from that moment, what they signed
 * before it still good.
 * It answers the questions rKey's own state answers, so the places that only read can use either.
 */
export class MovedState {
  constructor (now, olds, left = new Map()) {
    this.now = now ?? null
    this.olds = olds.filter((o) => o.state)
    this.left = left
    this.root = now?.root ?? null
  }

  #oldOf (ref) { for (let i = this.olds.length - 1; i >= 0; i--) if (this.olds[i].state.get(ref)) return this.olds[i]; return null }

  get (ref) { return this.now?.get(ref) ?? this.#oldOf(ref)?.state.get(ref) }

  ancestors (ref) {
    if (this.now?.get(ref)) return this.now.ancestors(ref)
    const o = this.#oldOf(ref)
    if (!o) return []
    const ancs = o.state.ancestors(ref)
    return this.now?.root && !ancs.includes(this.now.root) ? [...ancs, this.now.root] : ancs
  }

  isAncestor (a, b) { return this.ancestors(b).includes(a) }

  /** Is this key one the move left behind on purpose? */
  retired (ref) { return !this.now?.get(ref) && !!this.#oldOf(ref)?.retired.has(ref) }

  scopeOf (ref) {
    if (this.now?.get(ref)) return this.now.scopeOf(ref)
    return this.#oldOf(ref)?.state.scopeOf(ref) ?? []
  }

  isActive (ref) {
    if (this.now?.get(ref)) return this.now.isActive(ref)
    const o = this.#oldOf(ref)
    return !!o && !o.retired.has(ref) && !this.left.has(ref) && o.state.isActive(ref)
  }

  can (ref, scope) {
    if (!this.isActive(ref)) return false
    const s = this.scopeOf(ref)
    return s.includes('*') || s.includes(scope)
  }

  status (ref) {
    if (this.now?.get(ref)) return this.now.status(ref)
    const o = this.#oldOf(ref)
    if (!o) return 'unknown'
    if (o.retired.has(ref)) return 'retired'
    const st = o.state.status(ref)
    return st === 'active' && this.left.has(ref) ? 'revoked' : st
  }

  trustedAt (ref, ts) {
    // what was signed while an old list was the list: that list's word
    for (const o of this.olds) if (ts <= o.at && o.state.get(ref)) return o.state.trustedAt(ref, ts)
    if (this.now?.get(ref)) return this.now.trustedAt(ref, ts)
    const o = this.#oldOf(ref)
    const left = this.left.get(ref)
    return !!o && !o.retired.has(ref) && (!left || ts <= left.ts) && o.state.trustedAt(ref, ts)
  }

  /** The members of every list, the new one first: a key the new list knows is listed once, as the new list has it;
   *  one only an old list knows is marked `waiting` (it has not followed) or `retired`. */
  members () {
    const out = new Map()
    for (const m of this.now?.members() ?? []) out.set(m.ref, m)
    for (let i = this.olds.length - 1; i >= 0; i--) {
      const o = this.olds[i]
      for (const m of o.state.members()) {
        if (out.has(m.ref) || m.depth === 0) continue
        const left = m.status === 'active' && !o.retired.has(m.ref) ? this.left.get(m.ref) : null
        if (left) { out.set(m.ref, { ...m, status: 'revoked', reason: 'removed', revokedBy: left.by, revokedAt: left.ts, left: true }); continue }
        out.set(m.ref, o.retired.has(m.ref) ? { ...m, status: m.status === 'active' ? 'retired' : m.status, retired: true } : { ...m, waiting: m.status === 'active' })
      }
    }
    return [...out.values()]
  }
}
