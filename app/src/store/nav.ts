/**
 * The four pages behind the dock, remembered across launches, and the organization filter of Projects.
 */
import type { RoomSummary } from '../types';
import { orgOf } from './selectors';

export type DockPage = 'home' | 'activity' | 'projects' | 'settings';
export const DOCK_PAGES: DockPage[] = ['home', 'activity', 'projects', 'settings'];
export const isDockPage = (v: unknown): v is DockPage => typeof v === 'string' && (DOCK_PAGES as string[]).includes(v);

const DOCK_KEY = 'rkc.app.dock';
const ORG_KEY = 'rkc.app.org-filter';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const ls = (): Store | null => (typeof localStorage !== 'undefined' ? localStorage : null);

export function readDock(store: Store | null = ls()): DockPage {
  const v = store?.getItem(DOCK_KEY);
  return isDockPage(v) ? v : 'home';
}
export function writeDock(page: DockPage, store: Store | null = ls()) {
  try {
    store?.setItem(DOCK_KEY, page);
  } catch {}
}

/**
 * The project panel beside a conversation: its width is dragged like the sidebar's and remembered. It never takes
 * so much that the conversation is left with less than `PROJECT_PANE.leave` beside it.
 */
const PROJECT_WIDTH_KEY = 'rkc.app.project-width';
export const PROJECT_PANE = { min: 280, max: 620, initial: 332, leave: 360 };

/** `beside`: the width of the conversation and the panel together (the window less the sidebar). */
export function clampProjectWidth(width: number, beside = Infinity): number {
  const w = Number.isFinite(width) ? width : PROJECT_PANE.initial;
  const most = Math.max(PROJECT_PANE.min, Math.min(PROJECT_PANE.max, beside - PROJECT_PANE.leave));
  return Math.round(Math.max(PROJECT_PANE.min, Math.min(most, w)));
}
export function readProjectWidth(store: Store | null = ls()): number {
  const v = Number(store?.getItem(PROJECT_WIDTH_KEY));
  return v > 0 ? clampProjectWidth(v) : PROJECT_PANE.initial;
}
export function writeProjectWidth(width: number, store: Store | null = ls()) {
  try {
    store?.setItem(PROJECT_WIDTH_KEY, String(Math.round(width)));
  } catch {}
}

/** `'all'`, an organization's name, or `'none'` for the projects without one. */
export type OrgFilter = 'all' | 'none' | string;

export function readOrgFilter(store: Store | null = ls()): OrgFilter {
  return store?.getItem(ORG_KEY) || 'all';
}
export function writeOrgFilter(f: OrgFilter, store: Store | null = ls()) {
  try {
    store?.setItem(ORG_KEY, f);
  } catch {}
}

export function filterByOrg(rooms: RoomSummary[], filter: OrgFilter): RoomSummary[] {
  if (filter === 'all') return rooms;
  if (filter === 'none') return rooms.filter((r) => !orgOf(r));
  return rooms.filter((r) => orgOf(r) === filter);
}

/** The tabs of Projects: All, then each organization, then "No organization" when some projects have none. */
export function orgTabs(rooms: RoomSummary[]): { key: OrgFilter; name: string; count?: number }[] {
  const counts = new Map<string, number>();
  let none = 0;
  for (const r of rooms) {
    const o = orgOf(r);
    if (o) counts.set(o, (counts.get(o) ?? 0) + 1);
    else none += 1;
  }
  const orgs = [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, count]) => ({ key: name, name, count }));
  return [{ key: 'all', name: 'All', count: rooms.length }, ...orgs, ...(none && orgs.length ? [{ key: 'none', name: 'No organization', count: none }] : [])];
}

/**
 * The tab to the left or right of `current`; stays put at the ends. (It served a sideways swipe on the phone's
 * project list until 2026-11-30: that swipe now shows a row's actions, and organizations are picked on their tabs.)
 */
export function neighbourTab(tabs: { key: OrgFilter }[], current: OrgFilter, direction: 1 | -1): OrgFilter {
  const i = Math.max(0, tabs.findIndex((t) => t.key === current));
  const j = Math.min(tabs.length - 1, Math.max(0, i + direction));
  return tabs[j]?.key ?? current;
}
