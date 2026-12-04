// Where new projects go on this device (Guy, 2026-11-29: "under Anjou, I can give access to the Anjou folder, and
// then when I start the project, like Leaf Note, I can designate that that's where it originates from ... have the
// no organization option by default go to ... a default folder ... prompt the user to choose a place for projects").
//
// This device keeps, in settings.json:
//   workspace        the default projects folder: projects with no organization, or one with no folder of its own
//   workspaceChosen  true once a person chose it (until then the app asks)
//   places           [{ path, orgs: [name, ...] }]: other folders projects may live in, each serving organizations
// A new project made by name gets a folder `<base>/<slug>`, base chosen by placeFor().
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'

const tilde = (p) => String(p ?? '').trim().replace(/^~(?=$|\/)/, homedir())
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()

export const DEFAULT_WORKSPACE = () => resolve(homedir(), 'rKeyChat')

/** One clean list: absolute paths, each once, organization names each once (in the order given). */
export function cleanPlaces (list) {
  const out = []
  for (const p of Array.isArray(list) ? list : []) {
    const path = tilde(typeof p === 'string' ? p : p?.path)
    if (!path || !path.startsWith('/')) continue
    const abs = resolve(path)
    const orgs = []
    for (const o of Array.isArray(p?.orgs) ? p.orgs : []) {
      const n = String(o ?? '').trim()
      if (n && !orgs.some((x) => same(x, n))) orgs.push(n)
    }
    const had = out.find((x) => x.path === abs)
    if (had) { for (const o of orgs) if (!had.orgs.some((x) => same(x, o))) had.orgs.push(o) } else out.push({ path: abs, orgs })
  }
  return out
}

/**
 * The folders an organization already uses on this device, learned from its projects (2026-12-03: Guy made a
 * project in Bitcoin Audible and was offered ~/rKeyChat, because no folder had been set for the organization in
 * Settings; "It's supposed to default into the organization folder"). For each organization, in this order:
 *   - the folder of a project named like the organization (the project "Bitcoin Audible" is that organization's home);
 *   - the folders that hold its projects (Leaf Note in ~/Anjou/leaf-note: ~/Anjou), most used first.
 * `projects`: [{ name, folder, org }] of the projects on this device. Never the home folder or the disk's top.
 */
export function learnedPlaces (projects = []) {
  const home = resolve(homedir())
  const ok = (p) => p && p !== '/' && p !== home && p.startsWith('/')
  const byOrg = new Map() // org (lower case) -> { org, homes: [], parents: Map(path -> count) }
  const entry = (org) => { const k = org.toLowerCase(); if (!byOrg.has(k)) byOrg.set(k, { org, homes: [], parents: new Map() }); return byOrg.get(k) }
  const orgs = new Set(projects.map((p) => String(p?.org ?? '').trim()).filter(Boolean))
  for (const p of projects) {
    const folder = p?.folder ? resolve(tilde(p.folder)) : null
    if (!folder) continue
    const org = String(p.org ?? '').trim()
    if (org && ok(dirname(folder))) { const e = entry(org); e.parents.set(dirname(folder), (e.parents.get(dirname(folder)) ?? 0) + 1) }
    // a project named like an organization is its home, whether or not the project says it belongs to it
    const named = String(p.name ?? '').trim()
    for (const o of [...orgs, named]) if (o && same(o, named) && ok(folder)) entry(orgs.has(o) ? o : named).homes.push(folder)
  }
  const out = []
  for (const { org, homes, parents } of byOrg.values()) {
    const paths = [...new Set([...homes, ...[...parents.entries()].sort((a, b) => b[1] - a[1]).map(([p]) => p)])]
    for (const path of paths) out.push({ path, orgs: [org], learned: true })
  }
  return out
}

/**
 * What this device offers for a project in `org` (or none): the folders set for the organization in Settings, then
 * the ones learned from its projects (learnedPlaces), then the default.
 */
export function placeOptions (org, { places = [], workspace, learned = [] } = {}) {
  const ws = resolve(tilde(workspace) || DEFAULT_WORKSPACE())
  const list = cleanPlaces(places)
  const forOrg = org ? list.filter((p) => p.orgs.some((o) => same(o, org))) : []
  const out = forOrg.map((p) => ({ path: p.path, orgs: p.orgs, default: false }))
  if (org) for (const p of learned) if (p.orgs.some((o) => same(o, org)) && !out.some((x) => x.path === p.path)) out.push({ path: p.path, orgs: p.orgs, default: false, learned: true })
  if (!out.some((p) => p.path === ws)) out.push({ path: ws, orgs: [], default: true })
  return out
}

/**
 * The folder a new project's own folder goes in. `place` (a path) must be one this device offers for `org` (an
 * organization's folder, or the default): a project never lands somewhere nobody connected. Without one: the
 * organization's first folder, else the default.
 */
export function placeFor ({ org, place } = {}, settings = {}) {
  const options = placeOptions(org, settings)
  if (place) {
    const want = resolve(tilde(place))
    const hit = options.find((p) => p.path === want)
    if (!hit) throw new Error(`${place} is not a projects folder${org ? ` for ${org}` : ''} on this device (Settings → Project folders)`)
    return hit.path
  }
  return options[0].path
}
