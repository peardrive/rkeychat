// The account trees this device knows, and the spaces of the new model it is in (docs/rooms-on-spaces.md).
//
// One book per device, for every room of the new model: an account is one tree for every room (its root, its
// devices' keys, its person's key on each device), so a device signed in once is in every space that account is in.
// The book holds rKey's Directory, which is also what pearcore asks (createCore({ accessPolicy })) for the spaces
// it knows; for every other space pearcore's own read list answers, as before.
//
// Kept on disk: `accounts.json` (every tree, as its entries) beside config.json. The spaces' statements are kept
// by each room in its own folder (space.json). Only public keys, consents and signatures are in either.
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { Chain, Directory } from 'rkey'

export class AccountBook extends EventEmitter {
  /** @param {{ file?: string | null }} opts - where the trees are kept; none: in memory only (tests) */
  constructor ({ file = null } = {}) {
    super()
    this.file = file
    this.directory = new Directory()
    this.version = 0 // raised at every change: a room's member list is worked out again after it
    this.forks = [] // fork proofs met, kept for the record: { root, key, seq }
    if (file && existsSync(file)) {
      let kept = {}
      try { kept = JSON.parse(readFileSync(file, 'utf8')) } catch (err) { console.error(`[accounts] ${file} could not be read (${err.message}): the trees are asked for again`) }
      for (const entries of Object.values(kept)) {
        try { this.directory.setAccount(new Chain(entries)) } catch (err) { console.error(`[accounts] a kept tree does not check (${err.message}); left out`) }
      }
    }
  }

  chain (root) { return this.directory.chains.get(root) ?? null }
  accountOf (ref) { return this.directory.accountOf(ref) }

  /**
   * Take a tree from a peer, or one made here. Checked whole by rKey; a tree this device holds only grows.
   * A fork (two entries one key signed at one place) signs that key out, everywhere, at once (v3.3 §3.2).
   * @returns {boolean} whether anything changed
   */
  take (entries) {
    if (!Array.isArray(entries) || !entries.length) return false
    const root = entries[0]?.op?.root ?? entries[0]?.root
    const have = root && this.chain(root)
    if (!have) {
      const chain = new Chain(entries) // throws when it does not check
      this.directory.setAccount(chain)
      this.#changed()
      return true
    }
    const r = have.merge(entries)
    if (r.result === 'advanced') { this.directory.setAccount(have); this.#changed(); return true }
    if (r.result === 'fork') {
      try {
        const p = have.state.markForked({ a: r.ours, b: r.theirs })
        this.forks.push({ root: p.root, key: p.key, seq: p.seq })
        this.directory.setAccount(have)
        this.#changed()
        this.emit('fork', p)
        return true
      } catch { return false } // not the same key twice: a copy that is simply not ours
    }
    return false
  }

  /** Write a statement into a tree this device signs for (its root, or a key with the right to). */
  async append (root, op, signer) {
    const chain = this.chain(root)
    if (!chain) throw new Error('this device holds no such account')
    await chain.append(op, signer)
    this.directory.setAccount(chain)
    this.#changed()
    return chain
  }

  /** A new tree, made here: its root signs its first entry. */
  async create (rootSigner, opts = { label: 'root' }) {
    if (this.chain(rootSigner.ref)) return this.chain(rootSigner.ref)
    const chain = await Chain.create(rootSigner, opts)
    this.directory.setAccount(chain)
    this.#changed()
    return chain
  }

  /** The trees a space's statements name, and the trees of its owner, to send with them. */
  treesFor (topic) {
    const space = this.directory.spaces.get(topic)
    if (!space) return []
    const want = new Set()
    const st = space.state()
    if (st.owner) want.add(st.owner)
    for (const x of space.all()) {
      if (x.account) want.add(x.account)
      if (x.operatedBy) want.add(x.operatedBy)
      const by = this.accountOf(x.by)
      if (by) want.add(by)
    }
    return [...want].map((r) => this.chain(r)).filter(Boolean).map((c) => c.toJSON())
  }

  #changed () {
    this.version++
    if (this.file) {
      const out = {}
      for (const [root, chain] of this.directory.chains) out[root] = chain.toJSON()
      try { writeFileSync(`${this.file}.tmp`, JSON.stringify(out)); renameSync(`${this.file}.tmp`, this.file) } catch (err) { console.error(`[accounts] could not be written (${err.message})`) }
    }
    this.emit('changed')
  }
}
