/**
 * Where a new project goes on a computer (Guy, 2026-11-29): an organization's own folder, one picked from those, or
 * the default projects folder. The same rules as the daemon's src/places.js, for the dialog to show before asking.
 */
import type { Place, PlacesInfo } from '../types';

const same = (a?: string | null, b?: string | null) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

export type PlaceOption = { path: string; orgs: string[]; default: boolean; learned?: boolean };

/**
 * The folders offered for a project in `org` (or none): that organization's folders from Settings, then the ones its
 * projects already live in (learned by the daemon), then the default.
 */
export function placeOptions(org: string | null | undefined, info: PlacesInfo | null): PlaceOption[] {
  if (!info) return [];
  const o = String(org ?? '').trim();
  const out: PlaceOption[] = o ? info.places.filter((p) => p.orgs.some((x) => same(x, o))).map((p) => ({ path: p.path, orgs: p.orgs, default: false })) : [];
  if (o) for (const p of info.learned ?? []) if (p.orgs.some((x) => same(x, o)) && !out.some((x) => x.path === p.path)) out.push({ path: p.path, orgs: p.orgs, default: false, learned: true });
  if (!out.some((p) => p.path === info.workspace)) out.push({ path: info.workspace, orgs: [], default: true });
  return out;
}

/** The one the dialog starts on, or keeps: the picked one while it is still offered, else the first. */
export function chosenPlace(options: PlaceOption[], picked: string | null): PlaceOption | null {
  return options.find((p) => p.path === picked) ?? options[0] ?? null;
}

/**
 * A folder chosen with "Choose a folder…": is it where the project's own folder goes (inside it), or the project's
 * folder itself? Inside when it already is a project's folder or one of the projects folders (2026-12-03: choosing
 * ~/Podcasts/Bitcoin Audible made "already a project" instead of a new folder in it named after the new project).
 */
export function insideByDefault(folder: string, projectFolders: (string | null | undefined)[], info: PlacesInfo | null): boolean {
  const f = folder.replace(/\/+$/, '');
  if (projectFolders.some((p) => p && p.replace(/\/+$/, '') === f)) return true;
  if (!info) return false;
  return f === info.workspace || info.places.some((p) => p.path === f) || (info.learned ?? []).some((p) => p.path === f);
}

/** `/Users/guy/Anjou` → `~/Anjou` (any home), for a line a person reads. */
export function homePath(p: string): string {
  return p.replace(/^\/(Users|home)\/[^/]+(?=\/|$)/, '~');
}

/** A folder's organizations after one is switched on or off. */
export function toggleOrg(place: Place, org: string): string[] {
  const has = place.orgs.some((x) => same(x, org));
  return has ? place.orgs.filter((x) => !same(x, org)) : [...place.orgs, org];
}
