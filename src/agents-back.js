// The agents a computer forgot, found again in their folders (Guy, 2026-12-12: "it looks like none of the agents came
// back to the conversations/projects ... how do we spin these back up", and his answers: "bring old key back", and
// "agents come back automatically, but notifies with an undo button").
//
// An agent is its folder: `<folder>/.rkeychat/agent.json` holds its key, its account and where it stands in every
// conversation it was in (src/config.js). A device that lost its config (or is the same computer as a new device,
// after a move of the account) forgot which folders those were. This finds them, says which project each belongs to,
// and from what the file itself shows, nothing else: its key, its account, the projects its conversations were in.
//
// Only what is public is read out of the file here (`agentKeyFacts`): names, keys' public halves, project ids. The
// secret halves stay where they are, read only by config.js when the agent runs.
//
// Nothing is written into a folder by this module, and no file is ever moved, renamed or removed.
import { existsSync, readdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { agentKeyFileIn, readKeyFile } from './config.js'

const SKIP = new Set(['node_modules', 'Library', 'Applications', 'dist', 'build', 'target', 'vendor', 'Pods', 'DerivedData'])

/**
 * What an agent's key file says of itself, the public part: `{ name, ref, account, previous, topics, talked }`.
 * `topics`: the projects its conversations were in. `talked`: whether it has been in any conversation at all.
 * Null when there is no file; throws when the file is there and is not an agent's key.
 */
export function agentKeyFacts (keyFile) {
  if (!existsSync(keyFile)) return null
  const data = readKeyFile(keyFile)
  if (!data || typeof data.ref !== 'string' || typeof data.secretKey !== 'string') throw new Error(`${keyFile} is not an agent's key`)
  const sessions = data.sessions && typeof data.sessions === 'object' ? Object.keys(data.sessions) : []
  const topics = [...new Set(sessions.map((k) => k.split('/')[0]).filter(Boolean))]
  return {
    name: typeof data.name === 'string' ? data.name.toLowerCase() : null,
    ref: data.ref,
    account: typeof data.root?.ref === 'string' ? data.root.ref : null,
    previous: typeof data.previous?.ref === 'string' ? data.previous.ref : null,
    topics,
    talked: sessions.length > 0
  }
}

/**
 * The folders under `roots` that hold an agent's key, at most `depth` folders down, looking at no more than `most`
 * folders in all. Dot-folders, dependency and build folders, and the system's own are passed over. Paths, deduped.
 */
export function findAgentFolders (roots, { depth = 3, most = 6000 } = {}) {
  const found = new Set()
  const seen = new Set()
  let looked = 0
  const walk = (dir, left) => {
    if (looked >= most || seen.has(dir)) return
    seen.add(dir)
    looked++
    if (existsSync(agentKeyFileIn(dir))) found.add(dir)
    if (left <= 0) return
    let names
    try { names = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const d of names) {
      if (!d.isDirectory() || d.name.startsWith('.') || SKIP.has(d.name)) continue
      walk(join(dir, d.name), left - 1)
    }
  }
  for (const r of roots) if (r && existsSync(r)) walk(r, depth)
  return [...found]
}

/** A folder made for an agent alone (`…/agents/<name>`), never a project's own folder. */
export const isAgentHome = (folder, name) => basename(dirname(folder)) === 'agents' && basename(folder) === name

/**
 * Which of `rooms` an agent belongs to: a conversation of the project is in its file, or the project's record (now
 * or before a move) knows one of its keys, or the project's folder on this device is the agent's folder.
 * `rooms`: [{ topic, folder, knows(ref) }]. Returns the topics.
 */
export function roomsOfAgent (facts, folder, rooms) {
  const keys = [facts.ref, facts.account, facts.previous].filter(Boolean)
  return rooms.filter((r) => facts.topics.includes(r.topic) || keys.some((k) => r.knows(k)) || (r.folder && r.folder === folder)).map((r) => r.topic)
}

/** One agent's standing across its projects, in one word, for the list (app/src/types.ts, FoundAgent.state). */
export function standingOf (states) {
  if (!states.length) return 'unmatched'
  if (states.includes('waiting')) return 'waiting'
  if (states.includes('signing')) return 'signing'
  if (states.includes('back')) return 'back'
  if (states.includes('out')) return 'out'
  if (states.every((s) => s === 'barred')) return 'barred'
  return 'found'
}
