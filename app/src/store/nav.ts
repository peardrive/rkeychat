/**
 * The four pages behind the dock, remembered across launches, and the organization filter of Projects.
 *
 * 2026-12-07 (Guy): Activity folded into Home ("combine the notifications and the home page into one"), and the
 * fourth place is the account: Home, Projects, Settings, Account. A remembered 'activity' opens Home.
 */
import type { RoomSummary } from '../types';
import { orgOf } from './selectors';

export type DockPage = 'home' | 'projects' | 'peers' | 'settings' | 'account';
export const DOCK_PAGES: DockPage[] = ['home', 'projects', 'peers', 'settings', 'account'];
/**
 * The phone's dock (Guy, 2026-12-08): the bell (Home, what needs you), the chats (Projects), Peers, and you (the
 * account, with the settings under it). 'settings' stays a page for the desktop, which shows it in the middle.
 */
export const PHONE_DOCK: DockPage[] = ['home', 'projects', 'peers', 'account'];
export const isDockPage = (v: unknown): v is DockPage => typeof v === 'string' && (DOCK_PAGES as string[]).includes(v);

const DOCK_KEY = 'rkc.app.dock';
const ORG_KEY = 'rkc.app.org-filter';

type Store = { getItem(k: string): string | null; setItem(k: string, v: string): void };
const ls = (): Store | null => (typeof localStorage !== 'undefined' ? localStorage : null);

export function readDock(store: Store | null = ls(), phone = false): DockPage {
  const v = store?.getItem(DOCK_KEY);
  if (!isDockPage(v)) return 'home';
  // the phone has no Settings place any more: its settings are under the account
  return phone && v === 'settings' ? 'account' : v;
}
export function writeDock(page: DockPage, store: Store | null = ls()) {
  try {
    store?.setItem(DOCK_KEY, page);
  } catch {}
}

/**
 * The three places of a conversation, drawn as folder tabs above its page (icons only; the names are what a screen
 * reader says). The project's settings were a panel beside the messages until 2026-12-01; they are the third tab now.
 */
/**
 * 'members' is a place only under the `layout` proposal (Guy, 2026-12-27: "that should just be members, and it should
 * just be peers"): the people and agents of the project, where the dock's settings button was.
 */
export type ConversationTab = 'chat' | 'files' | 'settings' | 'members';
export const CONVERSATION_TABS = [
  { key: 'chat', label: 'Chat', icon: 'chat-solid' },
  { key: 'files', label: 'Files', icon: 'files-solid' },
  { key: 'settings', label: 'Project settings', icon: 'sliders-solid' },
] as const satisfies readonly { key: ConversationTab; label: string; icon: string }[];

/** ⌘I, and the phone's way in: the settings when they are not shown, back to the chat when they are. */
export const toggleSettingsTab = (tab: ConversationTab): ConversationTab => (tab === 'settings' ? 'chat' : 'settings');

/**
 * The way a person came through a conversation's tabs, the messages first and the tab shown last, and so where Back
 * goes (Guy, 2026-12-24: "going to those tabs and then hitting back should go back to the previous tab first before
 * going back to the main chat list ... I naturally hit back trying to return to where I was in the messages").
 * A tab is in the trail once: going to one already passed cuts the trail back to it, and the messages are always
 * its start, so Back never takes more than two presses to reach them.
 */
export type TabTrail = readonly ConversationTab[];
export const TAB_TRAIL_START: TabTrail = ['chat'];
export const tabShown = (trail: TabTrail): ConversationTab => trail[trail.length - 1] ?? 'chat';
export function tabTrailTo(trail: TabTrail, to: ConversationTab): TabTrail {
  if (to === 'chat') return TAB_TRAIL_START;
  const at = trail.indexOf(to);
  if (at === trail.length - 1 && at >= 0) return trail;
  return at >= 0 ? trail.slice(0, at + 1) : [...(trail.length ? trail : TAB_TRAIL_START), to];
}
/** Back inside a conversation: the trail without its last tab, or null on the messages: leave the conversation. */
export const tabTrailBack = (trail: TabTrail): TabTrail | null => (trail.length > 1 ? trail.slice(0, -1) : null);

/** What a debug note calls the page a conversation's tab shows. */
export const conversationPageName = (tab: ConversationTab): 'conversation' | 'files' | 'project' => (tab === 'files' ? 'files' : tab === 'settings' || tab === 'members' ? 'project' : 'conversation');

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

/**
 * A selection the shell must not bring to the front: General, chosen because the conversation that was open was
 * deleted (Guy's note 2026-12-15: "after I delete a conversation, it certainly shouldn't go back to general. It should
 * stay right there in the screen"). Set just before the select; the shell reads it once.
 */
export const quietSelect = { next: false };
