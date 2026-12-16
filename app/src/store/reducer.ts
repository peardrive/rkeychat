/**
 * Pure app state. Everything the shell shows derives from here; pushes and API results arrive as actions.
 */
import type { AccountInfo, AgentState, Budget, ClaudeLoginState, Conversation, Device, DeviceCode, Knock, LoginAsk, OpenAsk, Participant, PendingRequest, Proposal, Reactions, Rec, RoomSnapshot, RoomSummary, SetupInfo, UpdatesState } from '../types';
import { mentions, pushFeed, withProposals, type FeedItem } from './feed';
import { askTitle } from './deviceCode';
import { nextTransfer, transferKey, withoutTransfer, type Transfer } from '../files';

export const convKey = (topic: string, conv: string) => `${topic}/${conv}`;

/** `stale`: records may have arrived that this copy never saw (a catch-up batch, a dropped stream); fetch it again when opened. */
export type Thread = { items: Rec[]; hasOlder: boolean; loaded: boolean; loadingOlder?: boolean; stale?: boolean };

/** A project asked of another device: shown as a "waiting on …" row until a room answers it (`topic`). */
export type PendingEntry = { id: string; name: string; asked: string; topic?: string; online?: boolean; via?: string; ts?: number };

export type RoomDetail = Pick<RoomSnapshot, 'charter' | 'seats' | 'folder' | 'app' | 'participants' | 'members' | 'gone' | 'olderDevices' | 'guests' | 'canWake' | 'newerRules' | 'reactions' | 'owner' | 'ownerDevice' | 'admitted' | 'autoCap' | 'budget' | 'closed' | 'silence'>;

export type State = {
  ready: boolean;
  connected: boolean;
  error: string | null;
  me: { device: string; ref?: string; human: string | null; canHost?: boolean; /** The account's root key, when this device holds it (only that device makes invitations). */ root?: string | null } | null;
  /** The owner's devices, this one first. */
  devices: Device[];
  /** Where this device stands with accounts; null until the daemon said (an older daemon never does). */
  account: AccountInfo | null;
  /** The home feed, newest first (feed.ts). */
  feed: FeedItem[];
  /** Projects another device was asked to create; `topic` is set once the room shows up. */
  pendingProjects: PendingEntry[];
  /** Deletions the owner's devices proposed and nobody settled (docs/removing-and-deleting.md). */
  proposals: Proposal[];
  roomOrder: string[];
  rooms: Record<string, RoomSummary>;
  details: Record<string, RoomDetail>;
  convs: Record<string, Conversation[]>;
  threads: Record<string, Thread>;
  activity: Record<string, Rec[]>;
  /** `${topic}/${conv}` → seat name → state */
  agents: Record<string, Record<string, AgentState>>;
  unread: Record<string, number>;
  selected: { topic: string | null; conv: string | null };
  /** First-run setup: what the device has and chose (null until fetched). */
  setup: SetupInfo | null;
  /** A Claude login in progress, as the daemon pushes it. */
  claudeLogin: ClaudeLoginState | null;
  /** The update channel (null until fetched; docs/updates.md). */
  updates: UpdatesState | null;
  /** Shared files coming down to this device, by `${topic}/${hash}` (files.ts): the files page draws its bars from it. */
  transfers: Record<string, Transfer>;
  /** How many times each room's list of files changed with no message to say so (a file of the sources folder): the files page loads again. */
  filesChanged: Record<string, number>;
  /** Invitations this device used and waits on (or was answered on), until dismissed. */
  knocks: Knock[];
  /** Devices knocking at the owner's projects (the same asks the feed shows), for the cards in a project. */
  asking: LoginAsk[];
  /** This device's own sign-in code, as the daemon pushes it (never the code itself); null when none was shown. */
  deviceCode: DeviceCode | null;
};

export const initialState: State = {
  ready: false,
  connected: false,
  error: null,
  me: null,
  devices: [],
  account: null,
  feed: [],
  knocks: [],
  asking: [],
  deviceCode: null,
  pendingProjects: [],
  proposals: [],
  roomOrder: [],
  rooms: {},
  details: {},
  convs: {},
  threads: {},
  activity: {},
  agents: {},
  unread: {},
  selected: { topic: null, conv: null },
  setup: null,
  claudeLogin: null,
  updates: null,
  transfers: {},
  filesChanged: {},
};

export type Action =
  | { type: 'init'; device: { name: string; ref?: string; human: string | null; canHost?: boolean; root?: string | null }; rooms: RoomSummary[]; current?: RoomSnapshot | null }
  | { type: 'devices'; devices: Device[] }
  | { type: 'account'; account: AccountInfo | null }
  | { type: 'pendingProject'; id: string; name: string; asked: string; online?: boolean }
  | { type: 'pendingDone'; id: string }
  /** The daemon's list of what this device still waits on; `hidden` are the ones the person dismissed. */
  | { type: 'pendingProjects'; list: PendingRequest[]; hidden?: string[] }
  | { type: 'feedAdd'; item: FeedItem }
  | { type: 'feedOpen'; id: string }
  | { type: 'feedOpenAll' }
  | { type: 'feedRemove'; id: string }
  /** The daemon's open asks at boot (agents waiting on a person): feed items for each. */
  | { type: 'asks'; asks: OpenAsk[] }
  | { type: 'loginAsk'; ask: LoginAsk }
  | { type: 'loginAsks'; asks: LoginAsk[] }
  | { type: 'knocks'; knocks: Knock[] }
  /** The daemon's open proposals, whole: the feed follows it. */
  | { type: 'proposals'; proposals: Proposal[] }
  /** The daemon's word on one download: how far it is, or that the file is here. */
  | { type: 'fileProgress'; topic: string; hash: string; percent: number; done?: boolean; at?: number }
  | { type: 'fileRemoved'; topic: string; hash: string }
  | { type: 'filesChanged'; topic: string }
  /** A conversation was deleted (here or elsewhere): it leaves the list. */
  | { type: 'convGone'; topic: string; conv: string }
  | { type: 'rooms'; rooms: RoomSummary[] }
  | { type: 'room'; snapshot: RoomSnapshot; conv?: string }
  | { type: 'convs'; topic: string; convs: Conversation[] }
  | { type: 'conv'; topic: string; conv: Conversation }
  | { type: 'select'; topic: string | null; conv: string | null }
  | { type: 'record'; topic: string; rec: Rec }
  | { type: 'budget'; topic: string; budget: Budget | null }
  | { type: 'log'; topic: string; conv: string; log: Rec[]; hasOlder: boolean; mode: 'replace' | 'older' }
  | { type: 'loadingOlder'; topic: string; conv: string; value: boolean }
  | { type: 'stale'; topic?: string }
  | { type: 'activity'; topic: string; rec: Rec }
  | { type: 'agentState'; topic: string; name: string; conv: string; state: AgentState }
  | { type: 'participants'; topic: string; participants: Participant[] }
  | { type: 'reactions'; topic: string; reactions: Reactions }
  /** A message was deleted: emptied in every thread of the project that holds it. */
  | { type: 'redacted'; topic: string; id: string; by: string; ts: number }
  | { type: 'hidden'; topic: string; id: string; hidden: boolean }
  | { type: 'sendPending'; topic: string; conv: string; rec: Rec }
  | { type: 'sendDone'; topic: string; conv: string; localId: string; rec: Rec }
  | { type: 'sendFailed'; topic: string; conv: string; localId: string }
  | { type: 'connected'; value: boolean }
  | { type: 'setup'; setup: SetupInfo }
  | { type: 'claudeLogin'; login: ClaudeLoginState }
  | { type: 'deviceCode'; code: DeviceCode }
  | { type: 'updates'; updates: UpdatesState }
  | { type: 'error'; error: string | null };

const MAX_ACTIVITY = 200;

/** Steps of one conversation, in time order, each once, the newest MAX_ACTIVITY: live ones and those a snapshot or a
 * catch-up brought, which can be older than what is already here. */
export function mergeActivity(list: Rec[], incoming: Rec[]): Rec[] {
  const seen = new Set(list.map((x) => x.id));
  const add = incoming.filter((x) => !seen.has(x.id) && (seen.add(x.id), true));
  if (!add.length) return list;
  return [...list, ...add].sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0)).slice(-MAX_ACTIVITY);
}

function detailOf(s: RoomSnapshot): RoomDetail {
  return {
    charter: s.charter ?? { text: '', order: [], agents: {} },
    seats: s.seats ?? [],
    autoCap: s.autoCap ?? null,
    budget: s.budget ?? null,
    folder: s.folder ?? null,
    app: s.app ?? null,
    participants: s.participants ?? [],
    members: s.members ?? [],
    gone: s.gone ?? [],
    olderDevices: s.olderDevices ?? [],
    guests: s.guests ?? {},
    canWake: s.canWake ?? true,
    newerRules: s.newerRules ?? null,
    reactions: s.reactions ?? {},
    owner: s.owner,
    ownerDevice: s.ownerDevice,
    admitted: s.admitted,
    closed: s.closed ?? null,
    silence: s.silence ?? null,
  };
}

/** Insert or replace a record by id, keeping the list sorted by ts (pending ones stay last). */
function upsert(items: Rec[], rec: Rec): Rec[] {
  const i = items.findIndex((x) => x.id === rec.id);
  if (i >= 0) {
    const next = items.slice();
    next[i] = { ...items[i], ...rec, pending: rec.pending };
    return next;
  }
  const next = items.slice();
  // Keep chronological order without disturbing optimistic sends at the tail.
  let at = next.length;
  while (at > 0 && !next[at - 1].pending && next[at - 1].ts > rec.ts) at -= 1;
  next.splice(at, 0, rec);
  return next;
}

function applyRooms(state: State, rooms: RoomSummary[], announce = false): State {
  const next: Record<string, RoomSummary> = {};
  for (const r of rooms) next[r.topic] = r;
  // A room that was not there before, once we are up: a new project (or chat) in the feed.
  let feed = state.feed;
  if (announce) {
    for (const r of rooms) {
      if (state.rooms[r.topic]) continue;
      const project = r.app?.role !== 'chat';
      feed = pushFeed(feed, { id: `room:${r.topic}`, kind: 'project', ts: Date.now(), title: `${project ? 'New project' : 'New chat'}: ${r.name}`, text: r.folder ?? undefined, where: { org: r.app?.org ?? undefined, project: r.name }, topic: r.topic, conv: 'main', unread: true });
    }
  }
  const convs = { ...state.convs };
  // A summary carries the conversation list too; use it where we have no full list yet.
  for (const r of rooms) {
    if (!convs[r.topic] && r.convs) {
      convs[r.topic] = r.convs.map((c) => ({ conv: c.conv, title: c.title, archived: !!c.archived, last: c.last ?? null, count: c.count ?? 0, created: 0, runtime: null, busy: [] }));
    }
  }
  // A project another device was asked for: the moment a room answers it (its app note names the request, or,
  // from an older daemon, a new room carries its name), remember where.
  const known = new Set(Object.keys(state.rooms));
  const pendingProjects = state.pendingProjects.length
    ? state.pendingProjects.map((p) => {
        if (p.topic) return p;
        const hit = rooms.find((r) => r.app?.request === p.id) ?? rooms.find((r) => !known.has(r.topic) && r.name === p.name);
        return hit ? { ...p, topic: hit.topic } : p;
      })
    : state.pendingProjects;
  // the room we were in has gone (closed by its owner, removed here): nothing is selected until the shell picks
  const selected = state.selected.topic && !next[state.selected.topic] ? { topic: null, conv: null } : state.selected;
  return { ...state, rooms: next, roomOrder: rooms.map((r) => r.topic), convs, pendingProjects, feed, selected };
}

export function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'init': {
      let s = applyRooms({ ...state, ready: true, error: null, me: { device: action.device.name, ref: action.device.ref, human: action.device.human, canHost: action.device.canHost, root: action.device.root ?? null } }, action.rooms);
      if (action.current) s = reducer(s, { type: 'room', snapshot: action.current });
      return s;
    }
    case 'rooms':
      return applyRooms(state, action.rooms, state.ready);
    case 'devices':
      return { ...state, devices: action.devices };
    case 'account':
      return { ...state, account: action.account };
    case 'pendingProject':
      return { ...state, pendingProjects: [...state.pendingProjects.filter((p) => p.id !== action.id), { id: action.id, name: action.name, asked: action.asked, online: action.online, ts: Date.now() }] };
    case 'pendingDone':
      return { ...state, pendingProjects: state.pendingProjects.filter((p) => p.id !== action.id) };
    case 'pendingProjects': {
      // the daemon's list is the truth across restarts; what already arrived here (topic set) stays until opened
      const hidden = new Set(action.hidden ?? []);
      const arrived = state.pendingProjects.filter((p) => p.topic);
      const fresh = action.list.filter((p) => !hidden.has(p.id) && !arrived.some((a) => a.id === p.id)).map((p) => ({ id: p.id, name: p.name, asked: p.asked, online: p.online, via: p.via, ts: p.ts }));
      return { ...state, pendingProjects: [...arrived, ...fresh] };
    }
    // every record push carries the room's budget after it (a human message resets the rounds, a control changes them)
    case 'budget': {
      const d = state.details[action.topic];
      return d ? { ...state, details: { ...state.details, [action.topic]: { ...d, budget: action.budget } } } : state;
    }
    case 'room': {
      const snap = action.snapshot;
      const topic = snap.topic;
      const details = { ...state.details, [topic]: detailOf(snap) };
      const convs = snap.convs ? { ...state.convs, [topic]: snap.convs } : state.convs;
      const rooms = state.rooms[topic]
        ? { ...state.rooms, [topic]: { ...state.rooms[topic], name: snap.name, folder: snap.folder ?? null, app: snap.app ?? null, convs: snap.convs ?? state.rooms[topic].convs } }
        : state.rooms;
      let threads = state.threads;
      if (snap.log && action.conv !== undefined) {
        // The snapshot's log is the page of one conversation: only trust it when we know which.
        threads = { ...threads, [convKey(topic, action.conv)]: { items: snap.log.map((r) => ({ ...r, conv: r.conv ?? 'main' })), hasOlder: !!snap.hasOlder, loaded: true } };
      }
      // the steps that came with it: kept beside the live ones, so a page that was away sees how far the agent got
      let activity = state.activity;
      if (snap.activity?.length && action.conv !== undefined) {
        const key = convKey(topic, action.conv);
        activity = { ...activity, [key]: mergeActivity(activity[key] ?? [], snap.activity.map((r) => ({ ...r, conv: r.conv ?? 'main' }))) };
      }
      return { ...state, details, convs, rooms, threads, activity };
    }
    case 'convs': {
      const prev = state.convs[action.topic];
      let feed = state.feed;
      if (prev && state.ready) {
        const seen = new Set(prev.map((c) => c.conv));
        for (const c of action.convs) {
          if (seen.has(c.conv) || c.archived || c.conv === 'main') continue;
          const r = state.rooms[action.topic];
          feed = pushFeed(feed, { id: `conv:${action.topic}/${c.conv}`, kind: 'conversation', ts: c.created || Date.now(), title: `New conversation: ${c.title || 'untitled'}`, where: { org: r?.app?.org ?? undefined, project: r?.name ?? '' }, topic: action.topic, conv: c.conv, unread: true });
        }
      }
      // a conversation that left the list (deleted on some device): its "new conversation" line goes with it
      const kept = new Set(action.convs.map((c) => c.conv));
      if (prev?.some((c) => !kept.has(c.conv))) feed = feed.filter((f) => f.kind !== 'conversation' || f.topic !== action.topic || !f.conv || kept.has(f.conv));
      return { ...state, convs: { ...state.convs, [action.topic]: action.convs }, feed };
    }
    case 'proposals':
      return { ...state, proposals: action.proposals, feed: withProposals(state.feed, action.proposals, (t) => state.rooms[t]?.app?.org ?? undefined) };
    case 'convGone': {
      const list = state.convs[action.topic];
      if (!list?.some((c) => c.conv === action.conv)) return state;
      const selected = state.selected.topic === action.topic && state.selected.conv === action.conv ? { topic: action.topic, conv: 'main' } : state.selected;
      return { ...state, convs: { ...state.convs, [action.topic]: list.filter((c) => c.conv !== action.conv) }, feed: state.feed.filter((f) => f.id !== `conv:${action.topic}/${action.conv}`), selected };
    }
    case 'conv': {
      if (action.conv.deleted) return reducer(state, { type: 'convGone', topic: action.topic, conv: action.conv.conv });
      const list = state.convs[action.topic] ?? [];
      const i = list.findIndex((c) => c.conv === action.conv.conv);
      const next = i >= 0 ? list.map((c, j) => (j === i ? action.conv : c)) : [...list, action.conv];
      return { ...state, convs: { ...state.convs, [action.topic]: next } };
    }
    case 'select': {
      const unread = { ...state.unread };
      if (action.topic && action.conv) delete unread[convKey(action.topic, action.conv)];
      return { ...state, selected: { topic: action.topic, conv: action.conv }, unread };
    }
    case 'asks': {
      let feed = state.feed;
      for (const a of action.asks) feed = pushFeed(feed, askFeedItem(state, a.topic, { ...a, conv: a.conv ?? 'main' }));
      return { ...state, feed };
    }
    case 'filesChanged':
      return { ...state, filesChanged: { ...state.filesChanged, [action.topic]: (state.filesChanged[action.topic] ?? 0) + 1 } };
    case 'fileRemoved':
      return { ...state, transfers: withoutTransfer(state.transfers, action.topic, action.hash) };
    case 'fileProgress':
      return { ...state, transfers: { ...state.transfers, [transferKey(action.topic, action.hash)]: nextTransfer(state.transfers[transferKey(action.topic, action.hash)], action, action.at) } };
    case 'record': {
      const rec = { ...action.rec, conv: action.rec.conv ?? 'main' };
      if (rec.kind === 'activity') return reducer(state, { type: 'activity', topic: action.topic, rec });
      // an agent asking a person: in the thread (the card), and in Needs you; the answer: in the thread (the card
      // learns its outcome), and the ask leaves Needs you
      // a seat's settings (the request, and the host's word on how the bot now runs) read as lines in the thread
      if (rec.kind === 'ask' || (rec.kind === 'control' && (rec.action === 'answer' || rec.action === 'seat' || rec.action === 'auto'))) {
        // an answer is a room-wide control (no conversation of its own): it goes to the thread that holds its ask, or
        // the card in any conversation but General never learnt it was answered and kept its buttons (2026-12-08)
        const askConv = rec.kind === 'control' && rec.action === 'answer' && !action.rec.conv
          ? Object.entries(state.threads).find(([k, t]) => k.startsWith(`${action.topic}/`) && t.items.some((x) => x.id === rec.ask))?.[0]
          : undefined;
        const key = askConv ?? convKey(action.topic, rec.conv!);
        const thread = state.threads[key];
        const threads = thread ? { ...state.threads, [key]: { ...thread, items: upsert(thread.items, rec) } } : state.threads;
        let feed = state.feed;
        if (rec.kind === 'ask') feed = pushFeed(feed, askFeedItem(state, action.topic, rec));
        else if (rec.action === 'answer') feed = feed.filter((f) => f.id !== `perm:${rec.ask}`);
        return { ...state, threads, feed };
      }
      if (rec.kind !== 'msg') return state; // other controls, reactions and redactions arrive folded into room/convs pushes
      const key = convKey(action.topic, rec.conv!);
      const thread = state.threads[key];
      const threads = thread ? { ...state.threads, [key]: { ...thread, items: upsert(thread.items, { ...rec, pending: false }) } } : state.threads;
      const open = state.selected.topic === action.topic && state.selected.conv === rec.conv;
      const mine = !!state.me?.human && rec.name === state.me.human;
      const known = !!thread?.items.some((x) => x.id === rec.id);
      const unread = open || mine || known ? state.unread : { ...state.unread, [key]: (state.unread[key] ?? 0) + 1 };
      let feed = state.feed;
      if (!mine && !known && state.ready) {
        const r = state.rooms[action.topic];
        const convTitle = (state.convs[action.topic] ?? []).find((c) => c.conv === rec.conv)?.title || (rec.conv === 'main' ? 'General' : '');
        const where = { org: r?.app?.org ?? undefined, project: r?.name ?? '', conversation: convTitle || undefined };
        const files = (rec.att ?? []).filter((a) => a.kind === 'file');
        if (mentions(rec.text, state.me?.human)) feed = pushFeed(feed, { id: `mention:${rec.id}`, kind: 'mention', ts: rec.ts, title: 'mentioned you', text: rec.text, who: rec.name, whoAgent: !rec.human, where, topic: action.topic, conv: rec.conv, unread: true });
        for (const f of files) feed = pushFeed(feed, { id: `file:${rec.id}:${f.hash}`, kind: 'file', ts: rec.ts, title: `shared ${f.name ?? 'a file'}`, text: undefined, who: rec.name, whoAgent: !rec.human, where, topic: action.topic, conv: rec.conv, unread: true });
      }
      return { ...state, threads, unread, feed };
    }
    case 'log': {
      const key = convKey(action.topic, action.conv);
      const prev = state.threads[key];
      const incoming = action.log.map((r) => ({ ...r, conv: r.conv ?? action.conv }));
      if (action.mode === 'older' && prev) {
        const seen = new Set(prev.items.map((x) => x.id));
        const items = [...incoming.filter((x) => !seen.has(x.id)), ...prev.items];
        return { ...state, threads: { ...state.threads, [key]: { items, hasOlder: action.hasOlder, loaded: true, loadingOlder: false } } };
      }
      // Replace, but keep optimistic sends that have not been confirmed yet.
      const pending = prev?.items.filter((x) => x.pending && !incoming.some((y) => y.id === x.id)) ?? [];
      return { ...state, threads: { ...state.threads, [key]: { items: [...incoming, ...pending], hasOlder: action.hasOlder, loaded: true, loadingOlder: false } } };
    }
    case 'stale': {
      // every thread of one room (or of all rooms) is to be fetched again the next time it is opened
      const threads: Record<string, Thread> = {};
      for (const [key, t] of Object.entries(state.threads)) threads[key] = !action.topic || key.startsWith(`${action.topic}/`) ? { ...t, stale: true } : t;
      return { ...state, threads };
    }
    case 'loadingOlder': {
      const key = convKey(action.topic, action.conv);
      const prev = state.threads[key];
      if (!prev) return state;
      return { ...state, threads: { ...state.threads, [key]: { ...prev, loadingOlder: action.value } } };
    }
    case 'activity': {
      const rec = { ...action.rec, conv: action.rec.conv ?? 'main' };
      const key = convKey(action.topic, rec.conv!);
      const list = state.activity[key] ?? [];
      if (list.some((x) => x.id === rec.id)) return state;
      const next = mergeActivity(list, [rec]);
      // Activity means the seat is at work; mark it thinking until the daemon says otherwise.
      const agents = { ...state.agents, [key]: { ...(state.agents[key] ?? {}), [rec.name]: (state.agents[key]?.[rec.name] ?? 'thinking') as AgentState } };
      return { ...state, activity: { ...state.activity, [key]: next }, agents };
    }
    case 'agentState': {
      const key = convKey(action.topic, action.conv || 'main');
      const was = state.agents[key]?.[action.name];
      let feed = state.feed;
      if (state.ready) {
        const r = state.rooms[action.topic];
        const title = (state.convs[action.topic] ?? []).find((c) => c.conv === (action.conv || 'main'))?.title || 'General';
        const where = { org: r?.app?.org ?? undefined, project: r?.name ?? '', conversation: title };
        if (action.state === 'idle' && (was === 'thinking' || was === 'waiting')) feed = pushFeed(feed, { id: `done:${key}:${action.name}:${Date.now()}`, kind: 'done', ts: Date.now(), title: 'finished', who: action.name, whoAgent: true, where, topic: action.topic, conv: action.conv || 'main', unread: true });
        // one notice per agent and conversation while it is unread: an agent that fails again and again must not
        // fill Activity (2026-12-03: hundreds of "hit an error" from one agent that could not start)
        const errorId = `error:${key}:${action.name}:`;
        const repeat = action.state === 'error' && feed.some((x) => x.kind === 'error' && x.unread && x.id.startsWith(errorId));
        if (action.state === 'error' && !repeat) feed = pushFeed(feed, { id: `error:${key}:${action.name}:${Date.now()}`, kind: 'error', ts: Date.now(), title: 'hit an error', who: action.name, whoAgent: true, where, topic: action.topic, conv: action.conv || 'main', unread: true });
      }
      return { ...state, feed, agents: { ...state.agents, [key]: { ...(state.agents[key] ?? {}), [action.name]: action.state } } };
    }
    case 'feedAdd':
      return { ...state, feed: pushFeed(state.feed, action.item) };
    case 'feedOpen':
      return { ...state, feed: state.feed.map((x) => (x.id === action.id && x.unread ? { ...x, unread: false } : x)) };
    case 'feedOpenAll':
      return state.feed.some((x) => x.unread && x.kind !== 'approval') ? { ...state, feed: state.feed.map((x) => (x.kind === 'approval' ? x : { ...x, unread: false })) } : state;
    case 'feedRemove':
      if (action.id.startsWith('ask:')) state = { ...state, asking: state.asking.filter((x) => `ask:${x.topic}` !== action.id) };
      return { ...state, feed: state.feed.filter((x) => x.id !== action.id) };
    case 'setup':
      return { ...state, setup: action.setup };
    case 'claudeLogin':
      return { ...state, claudeLogin: action.login };
    case 'deviceCode':
      return { ...state, deviceCode: action.code.status === 'none' ? null : action.code };
    case 'updates':
      return { ...state, updates: action.updates };
    case 'loginAsk': {
      const a = action.ask;
      state = { ...state, asking: [...state.asking.filter((x) => x.topic !== a.topic), a] };
      const who = a.names?.map((n) => n.name).join(', ') || 'somebody';
      return { ...state, feed: pushFeed(state.feed, { id: `ask:${a.topic}`, kind: 'approval', ts: a.at || Date.now(), title: askTitle(a), text: `as ${who}`, who: a.deviceName, unread: true, ask: a }) };
    }
    case 'knocks':
      return { ...state, knocks: action.knocks };
    case 'loginAsks': {
      state = { ...state, asking: action.asks };
      // only the login asks are measured against this list: an agent's ask and a proposal are approvals too
      let feed = state.feed.filter((x) => !x.id.startsWith('ask:') || action.asks.some((a) => a.topic === x.ask?.topic));
      for (const a of action.asks) {
        if (feed.some((x) => x.id === `ask:${a.topic}`)) continue;
        const who = a.names?.map((n) => n.name).join(', ') || 'somebody';
        feed = pushFeed(feed, { id: `ask:${a.topic}`, kind: 'approval', ts: a.at || Date.now(), title: askTitle(a), text: `as ${who}`, who: a.deviceName, unread: true, ask: a });
      }
      return { ...state, feed };
    }
    case 'participants': {
      const d = state.details[action.topic];
      if (!d) return state;
      return { ...state, details: { ...state.details, [action.topic]: { ...d, participants: action.participants } } };
    }
    case 'redacted': {
      let changed = false;
      const threads = { ...state.threads };
      for (const [key, thread] of Object.entries(state.threads)) {
        if (!key.startsWith(`${action.topic}/`) || !thread.items.some((r) => r.id === action.id)) continue;
        changed = true;
        threads[key] = { ...thread, items: thread.items.map((r) => (r.id === action.id ? { ...r, text: '', att: [], redacted: { by: action.by, ts: action.ts } } : r)) };
      }
      return changed ? { ...state, threads } : state;
    }
    case 'hidden': {
      let changed = false;
      const threads = { ...state.threads };
      for (const [key, thread] of Object.entries(state.threads)) {
        if (!key.startsWith(`${action.topic}/`) || !thread.items.some((r) => r.id === action.id)) continue;
        changed = true;
        threads[key] = { ...thread, items: thread.items.map((r) => (r.id === action.id ? { ...r, hidden: action.hidden || undefined } : r)) };
      }
      return changed ? { ...state, threads } : state;
    }
    case 'reactions': {
      const d = state.details[action.topic];
      if (!d) return state;
      return { ...state, details: { ...state.details, [action.topic]: { ...d, reactions: action.reactions } } };
    }
    case 'sendPending': {
      const key = convKey(action.topic, action.conv);
      const thread = state.threads[key] ?? { items: [], hasOlder: false, loaded: true };
      return { ...state, threads: { ...state.threads, [key]: { ...thread, items: [...thread.items, { ...action.rec, conv: action.conv, pending: true }] } } };
    }
    case 'sendDone': {
      const key = convKey(action.topic, action.conv);
      const thread = state.threads[key];
      if (!thread) return state;
      const rec = { ...action.rec, conv: action.rec.conv ?? action.conv, pending: false };
      const withoutLocal = thread.items.filter((x) => x.id !== action.localId);
      return { ...state, threads: { ...state.threads, [key]: { ...thread, items: upsert(withoutLocal, rec) } } };
    }
    case 'sendFailed': {
      const key = convKey(action.topic, action.conv);
      const thread = state.threads[key];
      if (!thread) return state;
      // The text goes back to the composer (the caller does that); the bubble disappears.
      return { ...state, threads: { ...state.threads, [key]: { ...thread, items: thread.items.filter((x) => x.id !== action.localId) } } };
    }
    case 'connected':
      return state.connected === action.value ? state : { ...state, connected: action.value };
    case 'error':
      return { ...state, error: action.error };
    default:
      return state;
  }
}

/** The Needs-you item for an agent's ask. */
function askFeedItem(state: State, topic: string, rec: Rec): FeedItem {
  const r = state.rooms[topic];
  const convTitle = (state.convs[topic] ?? []).find((c) => c.conv === rec.conv)?.title || (rec.conv === 'main' ? 'General' : '');
  return {
    id: `perm:${rec.id}`,
    kind: 'approval',
    ts: rec.ts,
    title: `asks for ${rec.tool ?? 'a tool'}`,
    text: rec.what,
    who: rec.name,
    whoAgent: true,
    where: { org: r?.app?.org ?? undefined, project: r?.name ?? '', conversation: convTitle || undefined },
    topic,
    conv: rec.conv,
    unread: true,
    permission: { topic, conv: rec.conv ?? 'main', id: rec.id, tool: rec.tool ?? '', what: rec.what ?? '', expires: rec.expires ?? 0, always: rec.rule ? (rec.ruleLabel ?? rec.rule) : null },
  };
}
