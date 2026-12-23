/**
 * Derived views of the state: projects vs chats, titles, unread totals, the open thread.
 */
import type { Conversation, Device, RoomSummary } from '../types';
import { convKey, type State } from './reducer';
import { previewWords } from '../pending-pearkit/links';

export const isProject = (r: RoomSummary) => !!r.folder || r.app?.role === 'project';

/** @deprecated round 2: everything is a project. Kept for the one test that documents the old split. */
export function groupRooms(rooms: RoomSummary[]): { projects: RoomSummary[]; chats: RoomSummary[] } {
  const projects: RoomSummary[] = [];
  const chats: RoomSummary[] = [];
  for (const r of rooms) (isProject(r) ? projects : chats).push(r);
  return { projects, chats };
}

export const orgOf = (r: Pick<RoomSummary, 'app'>) => (r.app?.org ?? '').trim() || null;

/** Projects grouped by organization: the ones without one first, then each organization by name. */
export function groupByOrg(rooms: RoomSummary[]): { ungrouped: RoomSummary[]; orgs: { name: string; rooms: RoomSummary[] }[] } {
  const ungrouped: RoomSummary[] = [];
  const byOrg = new Map<string, RoomSummary[]>();
  for (const r of rooms) {
    const org = orgOf(r);
    if (!org) ungrouped.push(r);
    else byOrg.set(org, [...(byOrg.get(org) ?? []), r]);
  }
  const orgs = [...byOrg.entries()].map(([name, rs]) => ({ name, rooms: rs })).sort((a, b) => a.name.localeCompare(b.name));
  return { ungrouped, orgs };
}

/** When a project last had a message (a person's or an agent's), in any conversation not archived; 0 if never. */
export const lastActivity = (s: Pick<State, 'convs'>, topic: string) => Math.max(0, ...(s.convs[topic] ?? []).filter((c) => !c.archived).map((c) => c.last?.ts ?? 0));

/**
 * The most recently active first (Guy, 2026-12-23: "the last one I or an agent sent a message in would be at the top
 * of its group"). Projects that never had a message keep the order they came in, after the others.
 */
export function byActivity(rooms: RoomSummary[], at: (topic: string) => number): RoomSummary[] {
  return rooms.map((r, i) => ({ r, i, t: at(r.topic) })).sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.r);
}

/** Every organization name in use, alphabetical. */
export const orgNames = (rooms: RoomSummary[]) => [...new Set(rooms.map(orgOf).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));

/** A contact's space: two people, made by Peers' "Just you two" (2026-12-08). Not a project: kept out of the lists. */
export const isContactRoom = (r: Pick<RoomSummary, 'app'>) => r.app?.role === 'contact';

/** Every room in order, the contacts' spaces too (Peers reads who is in each). */
export const allRooms = (s: State) => s.roomOrder.map((t) => s.rooms[t]).filter(Boolean);

/** The projects in order: every room but the contacts' spaces. */
export const orderedRooms = (s: State) => allRooms(s).filter((r) => !isContactRoom(r));

export function convTitle(c: Pick<Conversation, 'conv' | 'title' | 'last'> | null | undefined): string {
  if (!c) return '';
  const t = (c.title ?? '').trim();
  if (t) return t;
  if (c.conv === 'main') return 'General';
  const snippet = previewWords(c.last?.text ?? '').trim();
  return snippet ? snippet.slice(0, 40) : 'New conversation';
}

export const folderName = (folder: string | null | undefined) => (folder ? folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder : '');

export function visibleConvs(s: State, topic: string): Conversation[] {
  const list = s.convs[topic] ?? [];
  return list.filter((c) => !c.archived).sort((a, b) => (a.conv === 'main' ? -1 : b.conv === 'main' ? 1 : (b.last?.ts ?? b.created) - (a.last?.ts ?? a.created)));
}

/**
 * What this device may do to take a project away (docs/removing-and-deleting.md):
 * `holder` has the owner's key (it can delete the space for everyone); `owner-device` is another of the owner's
 * devices (it can propose that); a `member` can only leave; a `closed` space was deleted by its owner and what is
 * here is a copy to read.
 */
export type RemovalRole = 'holder' | 'owner-device' | 'member' | 'closed';
export function removalRole(r: Pick<RoomSummary, 'owner' | 'ownerDevice' | 'closed'> | null | undefined): RemovalRole {
  if (r?.closed) return 'closed';
  if (r?.owner) return 'holder';
  if (r?.ownerDevice) return 'owner-device';
  return 'member';
}

/** True when this device holds the project's folder (so it is the one that can put it in the Trash). */
export const holdsFolder = (r: Pick<RoomSummary, 'folder' | 'app'> | null | undefined, me?: string | null) => !!r?.folder && homeOf(r as RoomSummary, me ?? undefined).here;

export const archivedConvs = (s: State, topic: string) => (s.convs[topic] ?? []).filter((c) => c.archived);

export const unreadIn = (s: State, topic: string, conv: string) => s.unread[convKey(topic, conv)] ?? 0;

export function unreadInRoom(s: State, topic: string): number {
  let n = 0;
  for (const c of s.convs[topic] ?? []) if (!c.archived) n += unreadIn(s, topic, c.conv);
  return n;
}

/** Seat names with a turn in flight in a conversation (daemon's `busy` or a live agent-state). */
export function thinkingIn(s: State, topic: string, conv: string): string[] {
  const live = s.agents[convKey(topic, conv)] ?? {};
  const names = new Set(Object.entries(live).filter(([, st]) => st === 'thinking' || st === 'waiting').map(([n]) => n));
  const c = (s.convs[topic] ?? []).find((x) => x.conv === conv);
  // `busy` from the server is the ground truth unless a later agent-state said idle.
  for (const n of c?.busy ?? []) if (live[n] === undefined) names.add(n);
  return [...names];
}

export const roomIsThinking = (s: State, topic: string) => (s.convs[topic] ?? []).some((c) => !c.archived && thinkingIn(s, topic, c.conv).length > 0);

export const selectedRoom = (s: State) => (s.selected.topic ? s.rooms[s.selected.topic] ?? null : null);
export const selectedConv = (s: State): Conversation | null => {
  const { topic, conv } = s.selected;
  if (!topic || !conv) return null;
  return (s.convs[topic] ?? []).find((c) => c.conv === conv) ?? null;
};
export const selectedThread = (s: State) => (s.selected.topic && s.selected.conv ? s.threads[convKey(s.selected.topic, s.selected.conv)] ?? null : null);

/** Where a project's folder lives. A room without a `home` note is at home wherever it has a folder. */
export function homeOf(room: Pick<RoomSummary, 'folder' | 'app'> | null | undefined, myRef: string | undefined): { name: string | null; here: boolean } {
  const home = room?.app?.home ?? null;
  if (!home) return { name: null, here: !!room?.folder };
  return { name: home.name, here: !!myRef && home.device === myRef };
}

/** This device first, then online ones, then offline, each group alphabetical. */
export function orderDevices(devices: Device[]): Device[] {
  return [...devices].sort((a, b) => Number(b.here) - Number(a.here) || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}

/** The folder name the home makes under its workspace root for a project name (the daemon's rule). */
export const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';

const agentSlug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
/**
 * Where an agent lives (Guy, 2026-12-15: "a 'home agent' ... some free floating, some visiting other projects"): the
 * project whose folder its seat works in, 'none' for an agent with a folder of its own (workspace/agents/<name>), or,
 * for an agent of another computer, the project named after it (agents are named after their project); null when that
 * cannot be told, and then it wears no tag.
 */
export function agentHome(state: State, name: string, dir?: string | null): string | 'none' | null {
  const rooms = Object.values(state.rooms);
  if (dir) {
    if (/\/agents\/[^/]+\/?$/.test(dir) && dir.replace(/\/$/, '').endsWith(`/${name}`)) return 'none';
    const r = rooms.find((x) => x.folder === dir);
    if (r) return r.topic;
  }
  return rooms.find((r) => agentSlug(r.name) === name)?.topic ?? null;
}
