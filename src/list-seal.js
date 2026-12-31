// A member list on this device's disk, read without checking its signatures a second time.
//
// Guy, 2026-12-30 (phone debug note 19-14-48: "run some tests and figure out why there is a delay"; then "Yes on
// all counts"). Every list kept on disk was checked whole at every start: about 2200 signatures over 69 lists on
// his devices, six in ten of the account's kind of key (bip340), which has no compiled check. On the phone, which
// runs JavaScript without a compiler, that was seconds before the page answered.
//
// Beside each list file lies its seal (rkey's `chain.seal()`: the rules it was checked by, its length, the id of
// its last entry). A list that matches its seal goes through every rule again but not through its signatures
// (rkey's `Chain.sealed`). Anything else is checked whole, as before, and sealed then: no seal yet (the first start
// after this change, or a list written by a part of the app that does not seal), a file cut short or damaged, a
// list longer than its seal (the app stopped between the two writes), other rules. A seal says only "this device
// checked a list of this length that ends here", which stays true whatever is in the file: a seal that is behind
// or ahead of its list costs one whole check and nothing else, and so does deleting one.
//
// What it rests on: the seal lies in the folder that holds this device's own keys. Who can write a false seal
// there can already sign as the device. A seal is never sent and never taken from another device.

import { Chain } from 'rkey'
import { checkedList, OLD_LISTS } from './list-cost.js'

const seals = { opened: 0, whole: 0 } // lists opened by their seal, and lists checked whole from disk

/** The file a list's seal is kept in: `chain.json` -> `seal-chain.json` (never a name that reads as a list's). */
export const sealFileOf = (file) => `seal-${file}`

/** @returns {{ opened: number, whole: number }} for GET /api/debug */
export function sealCounts () { return { ...seals } }

/**
 * Open a list read from disk.
 * @param {{ readJSON: Function, writeJSON: Function }} store - the room's store
 * @param {string} file - the list's file (the seal lies beside it)
 * @param {object[]} entries - the list, or the part of the file that is the list
 * @returns {Chain} throws, as `new Chain` does, when the list does not stand
 */
export function openKept (store, file, entries) {
  if (!OLD_LISTS) {
    const seal = store.readJSON(sealFileOf(file), null)
    if (seal) {
      try {
        const chain = checkedList('disk', entries.length, () => Chain.sealed(entries, seal))
        seals.opened++
        return chain
      } catch {} // not the sealed list: the whole check decides
    }
  }
  const chain = checkedList('disk', entries.length, () => new Chain(entries))
  seals.whole++
  if (!OLD_LISTS) keepSeal(store, file, chain)
  return chain
}

/** Seal a list that was just written to `file`. Never throws: without a seal the next start checks it whole. */
export function keepSeal (store, file, chain) {
  if (OLD_LISTS || !chain) return
  try { store.writeJSON(sealFileOf(file), chain.seal()) } catch {}
}
