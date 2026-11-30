// Putting a project's folder in the Trash (docs/removing-and-deleting.md). Never a delete: the folder is moved to
// where the system keeps what a person threw away, so it can be put back. Only the device that holds the folder
// does it, and only when a person at that device said so.
import { existsSync, mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'

const within = (child, parent) => child === parent || child.startsWith(parent.endsWith(sep) ? parent : parent + sep)
// the folders of a home a person did not make for one project
const HOME_FOLDERS = ['applications', 'desktop', 'documents', 'downloads', 'library', 'movies', 'music', 'pictures', 'public', 'projects', 'rkeychat']

/**
 * Why this folder must not be thrown away, or null when it may be. `keep`: paths that must survive (the other
 * projects' folders, the folders projects are made in, the app's own data): the folder may be none of them nor
 * hold one. Also refused: the home folder and anything above it, its standing folders (Documents, Desktop, …),
 * hidden folders directly in it, and anything less than three levels deep outside it.
 */
export function trashRefusal (folder, { home = homedir(), keep = [] } = {}) {
  if (!folder || typeof folder !== 'string' || !folder.startsWith(sep)) return 'not a folder path'
  const f = resolve(folder); const h = resolve(home)
  if (within(h, f)) return 'that is your home folder, or holds it'
  for (const k of keep) {
    if (!k) continue
    const kk = resolve(String(k))
    if (kk === f) return `${f} is also used for something else (another project, or a folder projects are made in)`
    if (within(kk, f)) return `${f} holds ${kk}, which must stay`
  }
  if (within(f, h)) {
    const rest = f.slice(h.length + 1).split(sep)
    if (rest.length === 1 && (HOME_FOLDERS.includes(rest[0].toLowerCase()) || rest[0].startsWith('.'))) return `${f} is one of your home's own folders`
  } else if (f.split(sep).filter(Boolean).length < 3) return `${f} is too close to the top of the disk`
  return null
}

// a free name in the trash folder: "notes", then "notes 14.03.22", then with a counter
function freeName (dir, name, now = new Date()) {
  if (!existsSync(join(dir, name))) return name
  const t = [now.getHours(), now.getMinutes(), now.getSeconds()].map((n) => String(n).padStart(2, '0')).join('.')
  let out = `${name} ${t}`
  for (let i = 2; existsSync(join(dir, out)); i++) out = `${name} ${t} ${i}`
  return out
}

/**
 * Move a folder to the Trash. Returns { trashed: <where it is now> }. Throws with the reason when it cannot (the
 * folder is then untouched). `platform` and `home` are parameters for the tests.
 */
export function trashFolder (folder, { home = homedir(), platform = process.platform, keep = [] } = {}) {
  const f = resolve(String(folder ?? ''))
  const no = trashRefusal(f, { home, keep })
  if (no) throw new Error(`not moved to the Trash: ${no}`)
  if (!existsSync(f)) throw new Error(`no such folder: ${f}`)
  if (!statSync(f).isDirectory()) throw new Error(`${f} is not a folder`)
  if (platform === 'darwin') {
    const dir = join(home, '.Trash')
    mkdirSync(dir, { recursive: true })
    const to = join(dir, freeName(dir, basename(f)))
    try { renameSync(f, to) } catch (err) {
      throw new Error(err.code === 'EXDEV' ? `${f} is on another disk than the Trash; move it there in Finder` : `could not move ${f} to the Trash: ${err.message}`)
    }
    return { trashed: to }
  }
  if (platform === 'linux') {
    // the desktop's own tool first (it handles other disks); else the Trash folder the desktops share
    const gio = home === homedir() ? spawnSync('gio', ['trash', f], { stdio: 'ignore' }) : { status: 1 }
    if (gio.status === 0 && !existsSync(f)) return { trashed: 'the Trash' }
    const base = join(process.env.XDG_DATA_HOME && home === homedir() ? process.env.XDG_DATA_HOME : join(home, '.local', 'share'), 'Trash')
    mkdirSync(join(base, 'files'), { recursive: true }); mkdirSync(join(base, 'info'), { recursive: true })
    const name = freeName(join(base, 'files'), basename(f))
    const to = join(base, 'files', name)
    try { renameSync(f, to) } catch (err) {
      throw new Error(err.code === 'EXDEV' ? `${f} is on another disk than the Trash; move it there by hand` : `could not move ${f} to the Trash: ${err.message}`)
    }
    writeFileSync(join(base, 'info', `${name}.trashinfo`), `[Trash Info]\nPath=${encodeURI(f)}\nDeletionDate=${new Date().toISOString().slice(0, 19)}\n`)
    return { trashed: to }
  }
  throw new Error(`moving a folder to the Trash is not set up on ${platform}; the folder is untouched`)
}
