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
import { resolve } from 'node:path'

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

/** What this device offers for a project in `org` (or none): its organization's folders first, then the default. */
export function placeOptions (org, { places = [], workspace } = {}) {
  const ws = resolve(tilde(workspace) || DEFAULT_WORKSPACE())
  const list = cleanPlaces(places)
  const forOrg = org ? list.filter((p) => p.orgs.some((o) => same(o, org))) : []
  const out = forOrg.map((p) => ({ path: p.path, orgs: p.orgs, default: false }))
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
