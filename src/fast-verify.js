// The compiled check of an ed25519 signature (sodium), given to rkey in place of its JavaScript one.
//
// Guy, 2026-12-30 (phone debug note 19-14-48): "run some tests and figure out why there is a delay". The phone runs
// JavaScript without a compiler: one signature check takes 2.3 ms there (noble) and 0.04 ms in sodium, which both
// the computer and the phone already hold (pearcore's own, through hypercore-crypto). The phone's start spent 19 s
// checking member lists. Guy the same day: "yes build 1 and 5 with the faster signatures".
//
// It can only say yes sooner: rkey takes sodium's yes and judges everything else itself, as before (rkey's
// keys.js), so what counts as a valid signature is the same on every device. Before it is given to rkey it is
// tried here on a key made for the try: a good signature, the same over other words, a changed signature, another
// key. One wrong answer, or a library that does not load, and it stays off: the app then runs as it always did, and
// says so in GET /api/debug.
//
// Only ed25519 (devices, agents, consents). The account's key is bip340 and has no compiled check here: about six
// signatures in ten of a member list are of that kind (counted on the MacBook's 69 lists, 2026-12-30).

import sodium from 'hypercore-crypto'
import { generate, parseRef, useFastVerify } from 'rkey'
import { clockMs } from './list-cost.js' // the phone has no `performance`

const state = { on: false, why: 'not started', msEach: null }

/** @returns {{ on: boolean, why: string | null, msEach: number | null }} for GET /api/debug */
export function fastVerifyState () { return { ...state } }

const sodiumVerify = (sig, msg, publicKey) => sodium.verify(msg, sig, publicKey)

/**
 * Try the compiled check, and give it to rkey when every answer is right.
 * @param {object} [o]
 * @param {(sig: Uint8Array, msg: Uint8Array, publicKey: Uint8Array) => boolean} [o.verify] - a test names its own
 * @returns {{ on: boolean, why: string | null, msEach: number | null }}
 */
export function startFastVerify ({ verify = sodiumVerify, rounds = 50 } = {}) {
  useFastVerify(null)
  state.on = false; state.msEach = null
  try {
    const key = generate('ed25519')
    const msg = new TextEncoder().encode(`rkeychat: the compiled check, tried ${Date.now()}`)
    const sig = key.sign(msg)
    if (!(sig instanceof Uint8Array)) throw new Error('the key made for the try did not sign at once')
    const publicKey = parseRef(key.ref).publicKey
    const otherWords = Uint8Array.from(msg); otherWords[0] ^= 1
    const changed = Uint8Array.from(sig); changed[7] ^= 1
    const otherKey = parseRef(generate('ed25519').ref).publicKey
    if (verify(sig, msg, publicKey) !== true) throw new Error('it refused a good signature')
    if (verify(sig, otherWords, publicKey) !== false) throw new Error('it took a signature over other words')
    if (verify(changed, msg, publicKey) !== false) throw new Error('it took a changed signature')
    if (verify(sig, msg, otherKey) !== false) throw new Error('it took a signature of another key')
    const t = clockMs()
    for (let i = 0; i < rounds; i++) if (verify(sig, msg, publicKey) !== true) throw new Error('it changed its answer')
    state.msEach = Math.round((clockMs() - t) / rounds * 1000) / 1000
    useFastVerify(verify)
    state.on = true; state.why = null
  } catch (err) {
    state.on = false; state.why = err?.message ?? String(err)
    console.error(`[keys] the compiled signature check is off (${state.why}): signatures are checked in JavaScript, as before`)
  }
  return fastVerifyState()
}
