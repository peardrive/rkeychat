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
// - Out-of-order entries whose prev has not arrived yet wait in an in-memory pending buffer
//   and drain in order once the gap fills; they are never treated as a fork.
// - Legacy records (without seq/prev) remain valid under a cut-over rule: once an author
//   writes a chained record, live legacy records and newer legacy records are refused.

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
    this.firstChainedTs = new Map() // author -> min ts of chained records
    this.legacyStats = new Map() // author -> { count, maxTs }
    this.pending = new Map() // author -> Map<seq, { rec, live, quiet }>

    this.#rebuildFromStore()
  }

  #rebuildFromStore () {
    for (const rec of this.store.ordered) {
      if (rec.room !== this.room) continue
      const kind = validateChainFields(rec)
      if (kind === 'legacy') {
        const st = this.legacyStats.get(rec.author) ?? { count: 0, maxTs: -Infinity }
        st.count++
        if (rec.ts > st.maxTs) st.maxTs = rec.ts
        this.legacyStats.set(rec.author, st)
      } else if (kind === 'chained') {
        let m = this.bySeq.get(rec.author)
        if (!m) { m = new Map(); this.bySeq.set(rec.author, m) }
        const hash = recordHash(rec)
        if (!m.has(rec.seq)) m.set(rec.seq, { id: rec.id, hash, rec })
        const first = this.firstChainedTs.get(rec.author)
        if (first === undefined || rec.ts < first) this.firstChainedTs.set(rec.author, rec.ts)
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

  // Snapshot the author's current verified chain state for signing a revocation pin.
  snapshotForPin (author) {
    const head = this.heads.get(author)
    const leg = this.legacyStats.get(author)
    return {
      seq: head?.seq ?? 0,
      hash: head?.hash ?? null,
      allowLegacy: (leg?.count ?? 0) > 0,
      legacyMaxTs: leg?.count ? leg.maxTs : undefined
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
    const dup = this.pins.some(
      (p) => p.author === pin.author && (p.revokeSig ?? '') === (pin.revokeSig ?? '') &&
        p.seq === pin.seq && p.hash === pin.hash && p.by === pin.by
    )
    if (dup) return false
    this.pins.push(pin)
    this.store.writeJSON(PINS_FILE, this.pins)
    return true
  }

  // Pick the governing pin for a specific revocation (fail-closed: prefer non-self-seal, then lowest seq).
  pinForRevoke (author, revokeSig) {
    const matches = revokeSig
      ? this.pins.filter((p) => p.author === author && p.revokeSig === revokeSig)
      : this.pins.filter((p) => p.author === author)
    if (!matches.length) return null
    const nonSelf = matches.filter((p) => p.by !== p.author)
    const pool = nonSelf.length ? nonSelf : matches
    return pool.reduce((best, p) => (p.seq < best.seq ? p : best), pool[0])
  }

  // ---------- admission & pending ----------

  // Pure chain check (no state mutation). Caller handles fork recording, pending parking, and store indexing.
  // Returns { status: 'admit' | 'pending' | 'dup' | 'fork' | 'reject', reason?, forkProof?, pinChecked? }.
  checkRecord (rec, { live = false, trust = null } = {}) {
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
    let pinChecked = false
    if (!live && trust) {
      const active = !!trust.isActive?.(rec.author)
      const node = trust.get?.(rec.author)
      if (!active) {
        const revokeSig = node?.revoked?.sig
        const pin = this.pinForRevoke(rec.author, revokeSig)
        if (pin) {
          if (kind === 'legacy') {
            if (!pin.allowLegacy) return { status: 'reject', reason: 'after-pin' }
            if (pin.legacyMaxTs !== undefined && rec.ts > pin.legacyMaxTs) return { status: 'reject', reason: 'after-pin' }
          } else {
            if (rec.seq > pin.seq) return { status: 'reject', reason: 'after-pin' }
            if (rec.seq === pin.seq && hash !== pin.hash) return { status: 'reject', reason: 'pin-mismatch' }
          }
          // If compromised with an explicit since cutoff, still honor since.
          if (node?.revoked?.reason === 'compromised' && node?.revoked?.since != null && rec.ts >= node.revoked.since) {
            return { status: 'reject', reason: 'untrusted-at-ts' }
          }
          pinChecked = !!node
        }
      } else {
        // Reinstated key: historical pins from earlier revocations still bound records claiming ts <= pin.ts.
        for (const pin of this.pinsFor(rec.author)) {
          if (rec.ts <= pin.ts) {
            if (kind === 'legacy') {
              if (!pin.allowLegacy) return { status: 'reject', reason: 'after-pin' }
              if (pin.legacyMaxTs !== undefined && rec.ts > pin.legacyMaxTs) return { status: 'reject', reason: 'after-pin' }
            } else {
              if (rec.seq > pin.seq) return { status: 'reject', reason: 'after-pin' }
              if (rec.seq === pin.seq && hash !== pin.hash) return { status: 'reject', reason: 'pin-mismatch' }
            }
          }
        }
      }
    }

    // 4. Legacy cut-over rule: once an author has chained records, no legacy record at or after their
    //    first chained record is accepted (live or history). Removed chained keys are further sealed by
    //    pin.allowLegacy === false so they cannot downgrade to backdated legacy records in history.
    if (kind === 'legacy') {
      if (this.hasChained(rec.author)) {
        const firstTs = this.firstChainedTs.get(rec.author)
        if (firstTs !== undefined && rec.ts >= firstTs) return { status: 'reject', reason: 'legacy-after-chain' }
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
      const st = this.legacyStats.get(rec.author) ?? { count: 0, maxTs: -Infinity }
      st.count++
      if (rec.ts > st.maxTs) st.maxTs = rec.ts
      this.legacyStats.set(rec.author, st)
      return
    }
    if (kind !== 'chained') return
    let m = this.bySeq.get(rec.author)
    if (!m) { m = new Map(); this.bySeq.set(rec.author, m) }
    const hash = recordHash(rec)
    m.set(rec.seq, { id: rec.id, hash, rec })
    const first = this.firstChainedTs.get(rec.author)
    if (first === undefined || rec.ts < first) this.firstChainedTs.set(rec.author, rec.ts)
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
