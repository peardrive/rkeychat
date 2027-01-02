// How a device is let into an rKeyChat room through an invitation: the kinds of link, reading one, and the proof that
// the device holding a key also holds the link's one-time number. The handover itself (handover-hi, handover-hello,
// login-req, login-ok) is described in login.js, which runs it in rKeyChat.
//
// Kept apart from login.js so another app joins a room through the same handover from the same file, never a copy
// (pearcast, 2027-01-02: docs/rooms-on-spaces.md, point 5). It is packed with proto.js for such an app by
// scripts/pack-protocol.mjs. It needs rKey and pearcore's link reader, nothing of rKeyChat's.
import { bytesToHex } from '@noble/hashes/utils.js'
import { digest, verifySig } from 'rkey'
import { decodeShareLink } from 'pearcore/src/utils/sharelink.utils.js'

// An invitation is a bare pearcore sharelink (login.js explains why). The nonce is the challenge: pearcore's
// handover space is public-read, so a peer that learned the topic some other way could knock on it; the requester
// therefore proves it holds the nonce by signing it.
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
// Proof that the holder of a key also holds the nonce from the link. Domain-separated
// and bound to this space, so it cannot be lifted into another one.
export const proofBody = (topic, nonce) => ({ topic, nonce })
export const signProof = async (signer, topic, nonce) => bytesToHex(await signer.sign(digest(PROOF, proofBody(topic, nonce))))
export const checkProof = (ref, sig, topic, nonce) => {
  try { return verifySig(ref, sig, digest(PROOF, proofBody(topic, nonce))) } catch { return false }
}

