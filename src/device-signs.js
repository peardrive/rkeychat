// A computer of the account signs its own agents in (Guy, 2026-12-12: "lets let the warm keys sign them in if they
// are part of the project (which they should be by default), with root able to ban or override", and "I agree the
// devices own key is the signer. Otherwise the chain of approvals becomes harder to easily check").
//
// So a device's key (`device:<name>`) holds, besides `host`, the rights an agent's account needs (`chat`, `agent`)
// and `delegate`, and nothing a person has (`admin` never). It signs an agent's account in under itself, and the
// record then says, by its shape alone, which computer let that agent in: the agent's account hangs under that
// computer's key. The account's key (the root) is above every one of them: its ban takes any of them out, and its
// "allow again" puts it back.
//
// What a device key may sign is held here, once, and every device checks it: a device that signs another device
// key, a person, or a right it may not give is not honoured anywhere.
import { SCOPES } from './proto.js'

/** A device key the way a sign-in has always made it: it carries the project, nothing more. */
export const DEVICE_PLAIN = ['bind', SCOPES.host]
/** What a device key may give, to the agents it signs in. */
export const DEVICE_SIGNS = ['bind', SCOPES.chat, SCOPES.agent, 'delegate']
/** A device key that signs its agents in: carries the project, and may give what an agent needs. */
export const DEVICE_WIDE = ['bind', SCOPES.host, SCOPES.chat, SCOPES.agent, 'delegate']

export const isDeviceLabel = (label) => typeof label === 'string' && label.startsWith('device:')

/** True when the key with this scope (its own, as the record gives it) may sign agents in. */
export const signsAgents = (scope) => Array.isArray(scope) && DEVICE_SIGNS.every((s) => scope.includes(s))

/**
 * Why an enrollment signed by a device key is refused, or null when it may stand. `state` is rKey's view of the
 * record it would be added to. Statements of any other kind, and enrollments by any other key, are not looked at.
 */
export function deviceChildRefusal (op, state) {
  if (op?.t !== 'enroll' || !state) return null
  const parent = state.get(op.parent)
  if (!isDeviceLabel(parent?.label)) return null
  if (isDeviceLabel(op.label)) return 'a device does not sign another device in'
  if (!Array.isArray(op.scope) || op.scope.some((s) => !DEVICE_SIGNS.includes(s))) return 'a device gives an agent what an agent needs, nothing more'
  const name = String(op.label ?? '').split('@')[0]
  if (!name) return 'an agent has a name'
  for (const m of state.members()) {
    if (m.ref === op.key || m.parent === op.key || m.depth === 0) continue
    if (String(m.label ?? '').split('@')[0] !== name) continue
    if (m.scope.includes(SCOPES.admin)) return `${name} is a person here: a person signs in with the account's key`
    if (m.status === 'active') return `another ${name} is here already`
  }
  return null
}

/** True when this member is a top key of somebody: under the root, or signed in by a device. `byRef` finds a member. */
export const isTopKey = (m, byRef) => m.depth === 1 || isDeviceLabel(byRef(m.parent)?.label)
