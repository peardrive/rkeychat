// Local persistence for one room: the rKey chain, pending ops, and the
// append-only log of signed records (messages + controls).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { join, sep, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { MAIN } from './proto.js'
import { keepPath, findPath, isKeptPath } from 'pearcore/src/utils/keptPath.utils.js'

const ACTIVITY_KEEP = 2000

export class RoomStore {
  // `roots`: the folders the app names, as they are in this run ({ data: <the data folder> }, kept-path.js). With
  // them, a path this store writes down is kept by the folder's name; without, it is written whole, as before.
  constructor (dir, { roots = null } = {}) {
    this.dir = dir
    this.roots = roots
    mkdirSync(dir, { recursive: true })
    this.logPath = join(dir, 'log.jsonl')
    this.records = new Map()
    this.ordered = []
    if (existsSync(this.logPath)) {
      for (const line of readFileSync(this.logPath, 'utf8').split('\n')) {
        if (!line.trim()) continue
        try { this.#index(JSON.parse(line)) } catch {}
      }
      this.#sort()
    }
  }

  #index (rec) {
    if (this.records.has(rec.id)) return false
    this.records.set(rec.id, rec)
    this.ordered.push(rec)
    return true
  }

  #sort () { this.ordered.sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : 1)) }

  has (id) { return this.records.has(id) }
  get (id) { return this.records.get(id) }

  // Returns true if the record was new.
  add (rec) {
    if (!this.#index(rec)) return false
    appendFileSync(this.logPath, JSON.stringify(rec) + '\n')
    const n = this.ordered.length
    if (n > 1 && this.ordered[n - 2].ts > rec.ts) this.#sort()
    return true
  }

  since (ts, limit = 500) {
    return this.ordered.filter((r) => r.ts > ts).slice(0, limit)
  }

  // Which conversation a record belongs to. Messages, activity and 'conv' controls say so
  // themselves (absent: the default, MAIN). A reaction or a removal belongs where its target
  // is. Room-wide controls (budget, pause, charter, rename…) belong to no conversation and
  // are reported as MAIN so that old readers see them where they always did.
  convOf (rec) {
    if (!rec) return MAIN
    if (rec.conv) return rec.conv
    if ((rec.kind === 'react' || rec.kind === 'redact') && rec.target) {
      const t = this.records.get(rec.target)
      if (t && t.id !== rec.id) return this.convOf(t)
    }
    return MAIN
  }

  // The records of one conversation, in order. Room-wide controls (no `conv`, and not the
  // 'conv'/'app' notes) are included in every conversation: the budget and the charter apply
  // everywhere. The default conversation also carries the 'conv'/'app' notes themselves.
  inConv (conv) {
    return this.ordered.filter((r) => this.#belongs(r, conv))
  }

  #belongs (r, conv) {
    if (r.kind === 'control') {
      if (r.action === 'conv' || r.action === 'app') return conv === MAIN // notes about conversations live in the default one
      if (!r.conv) return true // a room-wide control: in every conversation
      return r.conv === conv
    }
    return this.convOf(r) === conv
  }

  get lastTs () { return this.ordered.at(-1)?.ts ?? 0 }

  // Agent activity lives beside the log, never in it: capped, local-first.
  get activity () {
    if (!this._activity) {
      this._activity = []
      const p = join(this.dir, 'activity.jsonl')
      if (existsSync(p)) {
        for (const line of readFileSync(p, 'utf8').split('\n').slice(-ACTIVITY_KEEP)) {
          try { if (line.trim()) this._activity.push(JSON.parse(line)) } catch {}
        }
        // steps caught up from another device are appended late: readers expect them in time order
        this._activity.sort((x, y) => x.ts - y.ts)
      }
    }
    return this._activity
  }
  addActivity (rec) {
    const a = this.activity
    if (a.some((x) => x.id === rec.id)) return false
    // in time order: a late step (a catch-up) goes where it belongs, not at the end
    let i = a.length
    while (i > 0 && a[i - 1].ts > rec.ts) i--
    a.splice(i, 0, rec)
    if (a.length > ACTIVITY_KEEP * 1.5) {
      this._activity = a.slice(-ACTIVITY_KEEP)
      writeFileSync(join(this.dir, 'activity.jsonl'), this._activity.map((x) => JSON.stringify(x)).join('\n') + '\n')
    } else appendFileSync(join(this.dir, 'activity.jsonl'), JSON.stringify(rec) + '\n')
    return true
  }

  // Content-addressed attachments (voice memos, later any file): blobs/<sha256>.
  blobPath (hash) { return join(this.dir, 'blobs', hash) }
  // files shared by hash (pearcore roots) land in files/<root>/<name>
  filePath (root) { return join(this.dir, 'files', String(root).replace(/[^0-9a-f]/g, '')) }
  // where the room keeps its own copy of a file shared from elsewhere on this device: one folder per state of the
  // original (its path, its size, when it last changed), so the same file shared again unchanged is the same copy
  // A few letters that stand for one file as it is now (where it is, its size, when it was written): the folder of
  // its path in the space (room.shareFile).
  fileTag (localPath, st) {
    return createHash('sha256').update(`${localPath}\n${st.size}\n${Math.round(st.mtimeMs)}`).digest('hex').slice(0, 8)
  }
  sharedDir (localPath, st) {
    return join(this.dir, 'files', 'shared', createHash('sha256').update(`${localPath}\n${st.size}\n${Math.round(st.mtimeMs)}`).digest('hex').slice(0, 24))
  }
  // root -> local path, for files we shared from elsewhere on disk or fetched (files/index.json).
  //
  // What is written down is never a whole path into the data folder: that folder moves (on an iPhone it has a new
  // path after every install; 2026-12-24: the phone said two files it had shared itself were "Not downloaded" and
  // asked the network for them, while their bytes sat in the room's folder). The file holds `@data/rooms/<room>/
  // files/...` (kept-path.js), read back against the data folder as it is in this run; in memory the paths are whole,
  // so nothing else in the app changes. A file outside the data folder (a project's own folder) keeps its whole path.
  //
  // An index written before that rule holds whole paths: one that leads nowhere is looked for under the room's
  // folder as it is now (`rehomed` lists those, for the room to tell pearcore: room.rehomeFiles), and the index is
  // written again in the kept form the first time it is read. A version of the app from before the rule reads a kept
  // entry as a path that leads nowhere and finds the file the same way, by the room's folder.
  fileIndex () {
    if (!this._files) {
      let raw = {}
      try { raw = JSON.parse(readFileSync(join(this.dir, 'files', 'index.json'), 'utf8')) } catch {}
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) raw = {}
      this._files = {}; this.rehomed = []
      let rewrite = false
      for (const [root, p] of Object.entries(raw)) {
        if (typeof p !== 'string' || !p) continue
        if (isKeptPath(p)) {
          // a folder nobody named in this run (a script, a tool): the file is looked for under the room's folder;
          // failing that the entry stays as it is written, and the file counts as not here
          this._files[root] = findPath(p, this.roots) ?? this.#moved(p) ?? p
          continue
        }
        const here = existsSync(p) ? null : this.#moved(p)
        if (here) this.rehomed.push({ root, from: p, to: here })
        this._files[root] = here ?? p
        if (here || keepPath(here ?? p, this.roots) !== p) rewrite = true
      }
      if (rewrite) { try { this.#saveFileIndex() } catch {} }
    }
    return this._files
  }
  // a whole path into the room's folder as it was named before the data folder moved: the same file, here
  #moved (p) {
    const mark = `${sep}${basename(this.dir)}${sep}`
    const at = p.lastIndexOf(mark)
    if (at < 0) return null
    const here = join(this.dir, p.slice(at + mark.length))
    return here !== p && existsSync(here) ? here : null
  }
  #saveFileIndex () {
    mkdirSync(join(this.dir, 'files'), { recursive: true })
    const kept = {}
    for (const [root, p] of Object.entries(this._files)) kept[root] = keepPath(p, this.roots)
    this.writeJSON(join('files', 'index.json'), kept)
  }
  rememberFile (root, path) {
    this.fileIndex()[root] = path
    this.#saveFileIndex()
  }
  // the index no longer knows the file; answers where it was
  forgetFile (root) {
    const idx = this.fileIndex(); const had = idx[root] ?? null
    if (had == null) return null
    delete idx[root]
    this.#saveFileIndex()
    return had
  }
  // root -> where the file is inside the project's folder (files/placed.json): the copy a seat and the person work
  // with (room.placeInFolder), or the original when it was shared from inside the folder
  placedFiles () {
    if (!this._placed) { const map = this.readJSON(join('files', 'placed.json'), {}); this._placed = map && typeof map === 'object' && !Array.isArray(map) ? map : {} }
    return this._placed
  }
  forgetPlaced (root) {
    const map = this.placedFiles()
    if (!(root in map)) return
    delete map[root]
    writeFileSync(join(this.dir, 'files', 'placed.json'), JSON.stringify(map, null, 2))
  }

  // path inside the sources folder -> { hash, size, mtimeMs }: the file as it was when this device shared it or
  // put it there (files/sources.json). A file that still looks like that is not looked at again.
  sourceIndex () {
    if (!this._sources) { const map = this.readJSON(join('files', 'sources.json'), {}); this._sources = map && typeof map === 'object' && !Array.isArray(map) ? map : {} }
    return this._sources
  }

  rememberSource (rel, entry) {
    const map = this.sourceIndex()
    const had = map[rel]
    if (had && had.hash === entry.hash && had.size === entry.size && had.mtimeMs === entry.mtimeMs) return
    map[rel] = { hash: entry.hash, size: entry.size, mtimeMs: entry.mtimeMs }
    mkdirSync(join(this.dir, 'files'), { recursive: true })
    writeFileSync(join(this.dir, 'files', 'sources.json'), JSON.stringify(map, null, 2))
  }

  rememberPlaced (root, path) {
    const map = this.placedFiles()
    if (map[root] === path) return
    map[root] = path
    mkdirSync(join(this.dir, 'files'), { recursive: true })
    writeFileSync(join(this.dir, 'files', 'placed.json'), JSON.stringify(map, null, 2))
  }
  // files the owner of this device took off it (files/removed.json): the room does not bring them back on its own
  removedFiles () {
    if (!this._removed) { const list = this.readJSON(join('files', 'removed.json'), []); this._removed = new Set(Array.isArray(list) ? list : []) }
    return this._removed
  }
  markFileRemoved (root, removed = true) {
    const set = this.removedFiles()
    if (set.has(root) === !!removed) return
    if (removed) set.add(root); else set.delete(root)
    mkdirSync(join(this.dir, 'files'), { recursive: true })
    this.writeJSON(join('files', 'removed.json'), [...set])
  }
  hasBlob (hash) { return /^[0-9a-f]{64}$/.test(hash) && existsSync(this.blobPath(hash)) }
  putBlob (bytes, expected) {
    const hash = createHash('sha256').update(bytes).digest('hex')
    if (expected && hash !== expected) throw new Error('blob does not match its hash')
    mkdirSync(join(this.dir, 'blobs'), { recursive: true })
    if (!existsSync(this.blobPath(hash))) writeFileSync(this.blobPath(hash), bytes)
    return hash
  }
  getBlob (hash) { return this.hasBlob(hash) ? readFileSync(this.blobPath(hash)) : null }

  readJSON (name, fallback) {
    const p = join(this.dir, name)
    if (!existsSync(p)) return fallback
    try { return JSON.parse(readFileSync(p, 'utf8')) } catch { return fallback }
  }

  writeJSON (name, value) {
    const p = join(this.dir, name)
    writeFileSync(p + '.tmp', JSON.stringify(value, null, 1))
    renameSync(p + '.tmp', p)
  }
}
