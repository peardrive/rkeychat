// Per-author, per-room append-only hash-linked message chains.
//
// Each device/client key writes one linear chain of the durable records it emits in a room
// (msg, control, react, redact, invite, ask). Each record carries signed `seq` (1, 2, ...)
// and `prev` (null for seq 1, or recordHash(previous record) for seq > 1).
//
// - Local writer heads are persisted atomically (msg-heads.json) before sending so a crash
//   never reuses a sequence number.
// - Two different validly signed records from the same key at the same seq in the same room
//   are a fork proof (msg-forks.json). Any peer receiving both entries distrusts that key
//   locally immediately and gossips the minimal proof (the two conflicting entries).
// - Signed chain pins (msg-pins.json) seal the last trusted (seq, hash) of a removed key so
//   catch-up history (hist-res) checks chain position instead of self-asserted timestamps.
//   Pins follow signing-tree hierarchy: only root, an ancestor strictly above the author, or
//   the author itself (normal self-departure) may sign; anything closer to the trunk wins.
//   Revoked keys fail closed during catch-up until a valid governing pin arrives.
// - Out-of-order entries whose prev has not arrived yet wait in an in-memory pending buffer
//   and drain in order once the gap fills; they are never treated as a fork.
// - Legacy records (without seq/prev) remain valid only before an author starts chaining;
//   once chained, live legacy records are refused unconditionally and pins whitelist exact
//   pre-chain legacy record IDs rather than timestamps.

import { recordHash, validateChainFields, verifyChainPin, makeForkProof, verifyForkProof } from './proto.js'

const HEADS_FILE = 'msg-heads.json'
const FORKS_FILE = 'msg-forks.json'
const PINS_FILE = 'msg-pins.json'
const MAX_PENDING_PER_AUTHOR = 500

export class MessageChains {
  constructor (store, roomTopic) {
    this.store = store
    this.room = roomTopic

    // Durable local writer heads: { [author]: { seq, hash, id } }
    const savedHeads = store.readJSON(HEADS_FILE, {})
    this.localHeads = savedHeads && typeof savedHeads === 'object' && !Array.isArray(savedHeads) ? { ...savedHeads } : {}

    // Durable fork proofs: Map<author, proof>
    this.forks = new Map()
    const savedForks = store.readJSON(FORKS_FILE, {})
    if (savedForks && typeof savedForks === 'object' && !Array.isArray(savedForks)) {
      for (const [author, proof] of Object.entries(savedForks)) {
        if (verifyForkProof(proof, { room: roomTopic }) && proof.author === author) {
          this.forks.set(author, proof)
        }
      }
    }

    // Durable signed chain pins: pin[]
    this.pins = []
    const savedPins = store.readJSON(PINS_FILE, [])
    if (Array.isArray(savedPins)) {
      for (const pin of savedPins) {
        if (verifyChainPin(pin, { room: roomTopic })) this.pins.push(pin)
      }
    }

    // In-memory indexes rebuilt from store.ordered
    this.bySeq = new Map() // author -> Map<seq, { id, hash, rec }>
    this.heads = new Map() // author -> { seq, hash, id } (contiguous verified tip from seq 1)
    this.legacyIds = new Map() // author -> Set<string> (admitted legacy record IDs)
    this.pending = new Map() // author -> Map<seq, { rec, live, quiet }>

    this.#rebuildFromStore()
  }

  #rebuildFromStore () {
    for (const rec of this.store.ordered) {
      if (rec.room !== this.room) continue
      const kind = validateChainFields(rec)
      if (kind === 'legacy') {
        let ids = this.legacyIds.get(rec.author)
        if (!ids) { ids = new Set(); this.legacyIds.set(rec.author, ids) }
        if (rec.id) ids.add(rec.id)
      } else if (kind === 'chained') {
        let m = this.bySeq.get(rec.author)
        if (!m) { m = new Map(); this.bySeq.set(rec.author, m) }
        const hash = recordHash(rec)
        if (!m.has(rec.seq)) m.set(rec.seq, { id: rec.id, hash, rec })
      }
    }
    // Compute contiguous verified head for each author starting from seq 1
    for (const [author, m] of this.bySeq) {
      let seq = 1
      let prev = null
      let head = null
      while (m.has(seq)) {
        const entry = m.get(seq)
        if (entry.rec.prev !== prev) break
        head = { seq, hash: entry.hash, id: entry.id }
        prev = entry.hash
        seq++
      }
      if (head) this.heads.set(author, head)
    }
  }

  hasChained (author) {
    return (this.bySeq.get(author)?.size ?? 0) > 0 || !!this.localHeads[author]
  }

  headOf (author) {
    return this.heads.get(author) ?? null
  }

  // Next { seq, prev } for a local writer key in this room.
  // Uses the max of durable localHeads and observed contiguous head so a crash never reuses a seq.
  nextFor (author) {
    const local = this.localHeads[author]
    const obs = this.heads.get(author)
    let best = null
    if (local && obs) best = local.seq >= obs.seq ? local : obs
    else best = local || obs
    if (!best) return { seq: 1, prev: null }
    return { seq: best.seq + 1, prev: best.hash }
  }

  // Persist local writer head durably BEFORE sending the record over the wire.
  commitLocal (rec) {
    if (validateChainFields(rec) !== 'chained') return
    const hash = recordHash(rec)
    const cur = this.localHeads[rec.author]
    if (!cur || rec.seq >= cur.seq) {
      this.localHeads[rec.author] = { seq: rec.seq, hash, id: rec.id }
      this.store.writeJSON(HEADS_FILE, this.localHeads)
    }
  }

  // Snapshot the author's current verified chain state (or a specific trusted cutoff seq)
  // for signing a revocation pin. Pass { upToSeq: 0 } to drop all history (e.g. compromise).
  snapshotForPin (author, { upToSeq } = {}) {
    if (upToSeq !== undefined) {
      if (!Number.isSafeInteger(upToSeq) || upToSeq < 0) throw new Error('upToSeq must be a non-negative integer')
      if (upToSeq === 0) return { seq: 0, hash: null, allowLegacy: false }
      const head = this.heads.get(author)
      const entry = this.bySeq.get(author)?.get(upToSeq)
      if (!head || upToSeq > head.seq || !entry) {
        throw new Error(`no verified record at seq ${upToSeq} for ${author}`)
      }
      const leg = this.legacyIds.get(author)
      const allowLegacy = (leg?.size ?? 0) > 0
      return {
        seq: upToSeq,
        hash: entry.hash,
        allowLegacy,
        legacyIds: allowLegacy ? [...leg].sort() : undefined
      }
    }
    const head = this.heads.get(author)
    const leg = this.legacyIds.get(author)
    const allowLegacy = (leg?.size ?? 0) > 0
    return {
      seq: head?.seq ?? 0,
      hash: head?.hash ?? null,
      allowLegacy,
      legacyIds: allowLegacy ? [...leg].sort() : undefined
    }
  }

  // ---------- forks ----------

  isForked (author) { return this.forks.has(author) }
  forkOf (author) { return this.forks.get(author) ?? null }
  allForkProofs () { return [...this.forks.values()] }

  // Record a verified fork proof durably. Returns the proof if it is new (or earlier than what we had), else null.
  addForkProof (proof) {
    if (!verifyForkProof(proof, { room: this.room })) return null
    const existing = this.forks.get(proof.author)
    if (existing && existing.seq <= proof.seq) return null
    this.forks.set(proof.author, proof)
    const obj = {}
    for (const [k, v] of this.forks) obj[k] = v
    this.store.writeJSON(FORKS_FILE, obj)
    return proof
  }

  // ---------- pins ----------

  allPins () { return [...this.pins] }
  pinsFor (author) { return this.pins.filter((p) => p.author === author) }

  addPin (pin, isAuthorizedSigner) {
    if (!verifyChainPin(pin, { room: this.room })) return false
    if (typeof isAuthorizedSigner === 'function' && !isAuthorizedSigner(pin)) return false
    const legacyKey = (p) => Array.isArray(p.legacyIds) ? p.legacyIds.join(',') : ''
    const dup = this.pins.some(
      (p) => p.author === pin.author && (p.revokeSig ?? '') === (pin.revokeSig ?? '') &&
        p.seq === pin.seq && p.hash === pin.hash && p.by === pin.by &&
        p.allowLegacy === pin.allowLegacy && legacyKey(p) === legacyKey(pin)
    )
    if (dup) return false
    this.pins.push(pin)
    this.store.writeJSON(PINS_FILE, this.pins)
    return true
  }

  // Pick the governing pin for a revocation with trunk-first precedence:
  // 1. Only authorized signers (signerDepth !== null) are considered.
  // 2. If allowSelf is false (revoked by a key above author), self-signed pins are excluded.
  // 3. Anything closer to the root of the signing tree (lower depth) overrides anything below it.
  // 4. At the same depth, lowest seq wins (fail-closed); ties prefer no legacy / fewer legacyIds.
  pinForRevoke (author, revokeSigs, { allowSelf = true, signerDepth = null } = {}) {
    const sigSet = new Set(
      Array.isArray(revokeSigs) ? revokeSigs.filter(Boolean)
        : revokeSigs instanceof Set ? [...revokeSigs].filter(Boolean)
        : revokeSigs ? [revokeSigs] : []
    )
    const candidates = []
    for (const p of this.pins) {
      if (p.author !== author) continue
      if (sigSet.size > 0 && p.revokeSig && !sigSet.has(p.revokeSig)) continue
      if (sigSet.size > 0 && !p.revokeSig && p.by === p.author) continue
      if (!allowSelf && p.by === p.author) continue
      const depth = typeof signerDepth === 'function' ? signerDepth(p) : (p.by === p.author ? 1 : 0)
      if (depth === null || depth === undefined || depth < 0) continue
      candidates.push({ pin: p, depth })
    }
    if (!candidates.length) return null
    candidates.sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth
      if (a.pin.seq !== b.pin.seq) return a.pin.seq - b.pin.seq
      const la = a.pin.allowLegacy ? (a.pin.legacyIds?.length ?? 1) : 0
      const lb = b.pin.allowLegacy ? (b.pin.legacyIds?.length ?? 1) : 0
      return la - lb
    })
    return candidates[0].pin
  }

  // ---------- admission & pending ----------

  // Pure chain check (no state mutation). Caller handles fork recording, pending parking, and store indexing.
  // Returns { status: 'admit' | 'pending' | 'dup' | 'fork' | 'reject', reason?, forkProof?, pinChecked? }.
  checkRecord (rec, { live = false, trust = null, signerDepth = null } = {}) {
    const kind = validateChainFields(rec)
    if (kind === 'invalid') return { status: 'reject', reason: 'bad-chain' }

    const hash = kind === 'chained' ? recordHash(rec) : null

    // 1. Check against already-seen entries at the same seq (stored OR pending) for duplicate or fork.
    if (kind === 'chained') {
      const stored = this.bySeq.get(rec.author)?.get(rec.seq)
      if (stored) {
        if (stored.hash === hash) return { status: 'dup' }
        return { status: 'fork', reason: 'fork', forkProof: makeForkProof(stored.rec, rec) }
      }
      const pend = this.pending.get(rec.author)?.get(rec.seq)
      if (pend) {
        if (recordHash(pend.rec) === hash) return { status: 'dup' }
        return { status: 'fork', reason: 'fork', forkProof: makeForkProof(pend.rec, rec) }
      }
    }

    // 2. Existing fork distrust: locally distrusted key cannot write live, and cannot add history at/after forkSeq.
    const existingFork = this.forks.get(rec.author)
    if (existingFork) {
      if (live || kind === 'legacy' || rec.seq >= existingFork.seq) {
        return { status: 'reject', reason: 'forked' }
      }
    }

    // 3. Pin check (for history / catch-up batches, including post-reinstatement historical pins).
    //    Strictly chain-based (seq + hash, or exact legacyIds) — never uses sender timestamps.
    let pinChecked = false
    if (!live && trust) {
      const active = !!trust.isActive?.(rec.author)
      const node = trust.get?.(rec.author)
      if (!active) {
        if (!node) return { status: 'reject', reason: 'unknown-author' }
        const chainRefs = [rec.author, ...(trust.ancestors?.(rec.author) ?? [])]
        const chainNodes = chainRefs.map((r) => trust.get?.(r)).filter(Boolean)
        const revokeSigs = chainNodes.map((n) => n.revoked?.sig).filter(Boolean)
        const revokedAbove = chainNodes.some((n) => n.revoked && n.revoked.by !== rec.author) ||
          !!trust.retired?.(rec.author) || !!trust.left?.has?.(rec.author)
        const pin = this.pinForRevoke(rec.author, revokeSigs, { allowSelf: !revokedAbove, signerDepth })
        // Fail closed: do not admit new catch-up history for a revoked key until a valid governing pin arrives.
        if (!pin) return { status: 'reject', reason: 'missing-pin' }
        if (kind === 'legacy') {
          if (!pin.allowLegacy || !Array.isArray(pin.legacyIds) || !pin.legacyIds.includes(rec.id)) {
            return { status: 'reject', reason: 'after-pin' }
          }
        } else {
          if (rec.seq > pin.seq) return { status: 'reject', reason: 'after-pin' }
          if (rec.seq === pin.seq && hash !== pin.hash) return { status: 'reject', reason: 'pin-mismatch' }
        }
        pinChecked = true
      } else {
        // Reinstated key: historical pins anchor chain positions strictly by seq and hash (no ts check).
        for (const pin of this.pinsFor(rec.author)) {
          if (typeof signerDepth === 'function') {
            const d = signerDepth(pin)
            if (d === null || d === undefined || d < 0) continue
          }
          if (kind === 'legacy') {
            if (!pin.allowLegacy || !Array.isArray(pin.legacyIds) || !pin.legacyIds.includes(rec.id)) {
              return { status: 'reject', reason: 'after-pin' }
            }
          } else {
            if (pin.seq > 0 && rec.seq === pin.seq && hash !== pin.hash) {
              return { status: 'reject', reason: 'pin-mismatch' }
            }
          }
        }
      }
    }

    // 4. Legacy cut-over rule (timestamp-independent): once an author has chained records,
    //    all live legacy records are rejected, and unpinned history legacy records are rejected.
    if (kind === 'legacy') {
      if (this.hasChained(rec.author) && (live || !pinChecked)) {
        return { status: 'reject', reason: 'legacy-after-chain' }
      }
      return { status: 'admit', pinChecked }
    }

    // 5. Chain continuity check for chained records.
    const head = this.heads.get(rec.author)
    const expectedSeq = head ? head.seq + 1 : 1
    if (rec.seq === expectedSeq) {
      const expectedPrev = expectedSeq === 1 ? null : head.hash
      if (rec.prev !== expectedPrev) return { status: 'reject', reason: 'bad-prev' }
      return { status: 'admit', pinChecked }
    }
    if (rec.seq > expectedSeq) {
      return { status: 'pending', pinChecked }
    }
    return { status: 'reject', reason: 'bad-chain' }
  }

  // Index a newly admitted record into the in-memory chain maps.
  indexAdmitted (rec) {
    const kind = validateChainFields(rec)
    if (kind === 'legacy') {
      let ids = this.legacyIds.get(rec.author)
      if (!ids) { ids = new Set(); this.legacyIds.set(rec.author, ids) }
      if (rec.id) ids.add(rec.id)
      return
    }
    if (kind !== 'chained') return
    let m = this.bySeq.get(rec.author)
    if (!m) { m = new Map(); this.bySeq.set(rec.author, m) }
    const hash = recordHash(rec)
    m.set(rec.seq, { id: rec.id, hash, rec })
    const head = this.heads.get(rec.author)
    if (rec.seq === (head?.seq ?? 0) + 1) {
      this.heads.set(rec.author, { seq: rec.seq, hash, id: rec.id })
    }
    this.pending.get(rec.author)?.delete(rec.seq)
  }

  // Park an out-of-order chained record until its predecessors arrive.
  parkPending (rec, { live = false, quiet = false } = {}) {
    if (validateChainFields(rec) !== 'chained') return false
    let m = this.pending.get(rec.author)
    if (!m) { m = new Map(); this.pending.set(rec.author, m) }
    if (m.has(rec.seq) || m.size >= MAX_PENDING_PER_AUTHOR) return false
    m.set(rec.seq, { rec, live, quiet })
    return true
  }

  // Pop the next contiguous pending record for an author if ready, else null.
  takeReadyPending (author) {
    const m = this.pending.get(author)
    if (!m || !m.size) return null
    const nextSeq = (this.heads.get(author)?.seq ?? 0) + 1
    const item = m.get(nextSeq)
    if (!item) return null
    m.delete(nextSeq)
    if (!m.size) this.pending.delete(author)
    return item
  }

  pendingCount (author) {
    if (author) return this.pending.get(author)?.size ?? 0
    let n = 0
    for (const m of this.pending.values()) n += m.size
    return n
  }
}
