// A room of the new model, read as a member list of the shape a room's chain gives (docs/rooms-on-spaces.md, "Two
// systems, one shape"). Guy, 2027-01-01: "Make sure we don't cause ourselves problems having 2 different systems".
//
// The new model keeps who is in as account trees (one rKey chain per account, for every room) and the space's own
// statements (rKey's Space: create, grant, remove, ban). rKeyChat's code that decides (who may post, who is the
// owner, who reads the space, who may wake an agent) reads a KeyState. So a room of the new model builds one, from
// the Directory, with the same shape a room's chain of today has:
//
//   the owner's account root                      scope *
//     the owner's keys (device:<d>, <name>@<d>)   as the owner's devices and person keys have always been enrolled
//     each other account's root (label: its name) bind, delegate, and what its role gives
//       that account's keys                       device:<d> carries the space; <name>@<d> writes as its role allows
//
// Nothing here signs or stores: it is worked out again whenever the Directory changes, and it is the same on every
// device that holds the same statements and trees.
import { KeyState, warmShapeOk, rank } from 'rkey'
import { SCOPES } from './proto.js'
import { DEVICE_PLAIN, DEVICE_WIDE, isDeviceLabel } from './device-signs.js'

const nameOfLabel = (label = '') => String(label).split('@')[0]

/**
 * What a role lets a person's or agent's key do, in rKeyChat's words. A person who may write carries `admin` as a
 * guest in a room today does: in rKeyChat that scope is the mark of a person (participantsList: admin → human), and
 * what only the owner may do is held by isOwnerKey, not by it (ACCOUNT_GATED). Found 2027-01-02 on the practice
 * proof: a guest without it was listed as an agent.
 */
export function scopesOfVerb (verb, { agent = false } = {}) {
  if (!verb || rank(verb) < rank('contribute')) return ['bind']
  return agent ? ['bind', SCOPES.chat, SCOPES.agent] : ['bind', SCOPES.chat, SCOPES.admin]
}

/** The name an account goes by: the name of the first person or agent key in its tree. */
export function nameOfAccount (chain) {
  for (const m of chain.state.members()) if (m.depth > 0 && m.label && !isDeviceLabel(m.label)) return nameOfLabel(m.label)
  // an account of one key (an agent whose session key is its account): the name its first entry gave it
  const g = chain.entries?.[0]?.op
  return (g?.label && g.label !== 'root' ? g.label : null) ?? chain.state.get(chain.root)?.label ?? null
}

// Why a key is not active in its account: its own removal, or the removal of a key above it (copied as it is, so
// `trustedAt` keeps what was signed before, as a room's chain does).
function revokedOf (state, ref) {
  for (const r of [ref, ...state.ancestors(ref)]) {
    const rv = state.get(r)?.revoked
    if (rv) return { ...rv }
  }
  return state.rootForked ? { reason: 'compromised', since: 0, ts: 0, forked: true } : null
}

/**
 * The room's member list, or null while the space has no owner this device knows (its create, or the owner's tree,
 * has not arrived).
 * @param {import('rkey').Directory} directory
 * @param {string} topic - the pearcore space's topic
 */
export function spaceState (directory, topic) {
  const space = directory.spaces.get(topic)
  if (!space) return null
  const st = space.state()
  const owner = st.owner
  const ownerChain = owner && directory.chains.get(owner)
  if (!ownerChain) return null
  const s = new KeyState(owner)
  const put = (ref, parent, label, scope, revoked, ts = 0) => s.nodes.set(ref, { ref, parent, label, scope, revoked, ts, gaps: [] })
  // an account's keys, each straight under `under`
  const keysOf = (chain, under, scopeFor) => {
    for (const m of chain.state.members()) {
      if (m.depth === 0 || !m.label || !warmShapeOk(chain.state, m.ref) || s.nodes.has(m.ref)) continue
      put(m.ref, under, m.label, scopeFor(m.label), revokedOf(chain.state, m.ref), m.ts ?? 0)
    }
  }
  s.nodes.get(owner).label = 'root'
  keysOf(ownerChain, owner, (label) => isDeviceLabel(label) ? DEVICE_WIDE : ['bind', SCOPES.chat, SCOPES.admin])

  // every account the space has ever let in: the ones in now, and those removed or banned (their history stays)
  const named = new Map() // account -> { verb, operatedBy }
  for (const x of space.all()) if (x.t === 'grant' && x.account !== owner && !named.has(x.account)) named.set(x.account, { verb: x.verb, operatedBy: x.operatedBy })
  for (const [account, g] of st.grants) named.set(account, { verb: g.verb, operatedBy: g.operatedBy })
  const endOf = (account) => {
    let ts = 0
    for (const x of space.all()) {
      if (x.t === 'ban' && x.account === account) ts = Math.max(ts, x.ts ?? 0)
      if (x.t === 'remove') { const g = space.statements.get(x.of); if (g?.account === account) ts = Math.max(ts, x.ts ?? 0) }
    }
    return ts
  }
  for (const [account, g] of named) {
    const chain = directory.chains.get(account)
    if (!chain || s.nodes.has(account)) continue
    const role = space.roleOf(account)
    const agent = !!g.operatedBy
    const verb = role ?? g.verb
    const scope = scopesOfVerb(verb, { agent })
    const out = role ? null : { reason: st.bans.has(account) ? 'banned' : 'removed', ts: endOf(account), by: owner }
    // An account with keys under it reads as an account root does in a room today (it carries `delegate`). An
    // account of one key writes itself, as a session key does: without `delegate`, or rKeyChat would take it for an
    // account whose every key is gone (participantsList; found 2027-01-02 on the practice proof, an agent added with
    // `rkeychat add`, whose key is its account).
    const alone = chain.state.members().every((m) => m.depth === 0)
    put(account, owner, nameOfAccount(chain) ?? account.slice(0, 16), alone ? ['bind', SCOPES.host, ...scope.slice(1)] : ['bind', 'delegate', SCOPES.host, ...scope.slice(1)], out ?? revokedOf(chain.state, account))
    const reads = !!verb && rank(verb) >= rank('serve')
    keysOf(chain, account, (label) => isDeviceLabel(label) ? (reads ? DEVICE_PLAIN : ['bind']) : scope)
  }
  return s
}
