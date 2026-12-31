// A shared file that is on no device, found again in the project's folder.
//
// Guy, 2026-12-30: "please figure out how to get all of the old media/files/notes reattached to the space and
// downloadable". Files shared in place before 2026-12-09 (from an agent's own folder, by a device whose key is gone
// since the account's move) were offered by nobody, and two of them still lay in the folder they were shared from.
// A file is its bytes: its hash in the conversation is the root of pearcore's tree over them. So a device looks in
// the project's folder for a file of the same name and size, makes the tree, and when the root is the same it is the
// file that was shared and the device offers it (Room.findAgain). Nothing is asked of anybody.
//
// A look costs a walk of the folder, and a tree only for a file whose name and size already match.

import { generateMerkleTree } from 'pearcore/src/utils/merkleTree.utils.js'
import { createFileStream } from 'pearcore/src/utils/system.utils.js'

export const FOUND_EVERY = 10 * 60_000 // the folder is looked through at most this often while files are missing
export const FOUND_MOST = 30_000 // the most entries one look reads
export const FOUND_DEEP = 8 // folders inside folders, this deep
export const FOUND_TRIES = 4 // files of the right name and size compared for one missing file

const skips = (name) => name.startsWith('.') || name === 'node_modules'

/** The root of pearcore's tree over a file: what a shared file's `hash` is. */
export async function rootOf (path, size) {
  const stream = createFileStream(path)
  try { return (await generateMerkleTree({ stream, size })).rootHash } finally { stream.destroy?.() }
}

/**
 * The files of a folder that have the name and the size of a missing one.
 * @param {object} fs - node's fs (readdirSync, statSync)
 * @param {string} dir - the project's folder
 * @param {{ hash: string, name: string, size: number }[]} wanted - the files that are on no device
 * @returns {{ by: Map<string, { abs: string, size: number, mtimeMs: number }[]>, looked: number, over: boolean }}
 *   `by`: hash -> the files to compare, nearest the top of the folder first
 */
export function candidates (fs, dir, wanted, { most = FOUND_MOST, deep = FOUND_DEEP, tries = FOUND_TRIES } = {}) {
  const names = new Map() // name -> the missing files of that name
  for (const a of wanted ?? []) {
    if (!a?.hash || !a.name || !(a.size > 0)) continue
    if (!names.has(a.name)) names.set(a.name, [])
    names.get(a.name).push(a)
  }
  const by = new Map()
  let looked = 0; let over = false
  if (!names.size) return { by, looked, over }
  // a level at a time, so the copy nearest the top of the folder is the first one compared
  let level = [dir]
  for (let depth = 1; level.length && depth <= deep && !over; depth++) {
    const next = []
    for (const at of level) {
      let list = []
      try { list = fs.readdirSync(at, { withFileTypes: true }) } catch { continue }
      list.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      for (const e of list) {
        if (++looked > most) { over = true; break }
        if (skips(e.name) || e.isSymbolicLink()) continue
        const abs = `${at}/${e.name}`
        if (e.isDirectory()) { next.push(abs); continue }
        if (!e.isFile() || !names.has(e.name)) continue
        let st; try { st = fs.statSync(abs) } catch { continue }
        for (const a of names.get(e.name)) {
          if (a.size !== st.size) continue
          const row = by.get(a.hash) ?? []
          if (row.length < tries) { row.push({ abs, size: st.size, mtimeMs: st.mtimeMs }); by.set(a.hash, row) }
        }
      }
      if (over) break
    }
    level = next
  }
  return { by, looked, over }
}

/**
 * Which missing files are in the folder.
 * @param {object} o
 * @param {Map<string, string>} o.tried - "path:size:mtime" -> the root found there, kept between looks so a file is
 *   read once (changed in place)
 * @param {(path: string, size: number) => Promise<string>} [o.root]
 * @returns {Promise<{ found: { att: object, path: string }[], looked: number, over: boolean, read: number }>}
 */
export async function findAgain ({ fs, dir, wanted, tried = new Map(), root = rootOf, ...limits }) {
  const { by, looked, over } = candidates(fs, dir, wanted, limits)
  const found = []; let read = 0
  for (const att of wanted ?? []) {
    for (const c of by.get(att.hash) ?? []) {
      const key = `${c.abs}:${c.size}:${c.mtimeMs}`
      let r = tried.get(key)
      if (r === undefined) {
        try { r = await root(c.abs, c.size); read++ } catch { r = null }
        tried.set(key, r)
      }
      if (r === att.hash) { found.push({ att, path: c.abs }); break }
    }
  }
  return { found, looked, over, read }
}
