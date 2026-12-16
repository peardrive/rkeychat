/**
 * The store: one reducer, one context, and the actions that talk to the daemon. Pushes from
 * /api/events are dispatched straight into the reducer.
 */
import { quietSelect } from './nav';
import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { getApi, type SharedFile } from '../api';
import { connectEvents } from '../events';
import type { AccountInfo, AgentRule, AutoLimit, Conversation, Device, DeviceAgents, DeviceRemoved, PendingProject, RemoveResult, RoomSummary, SeatChange, SignedOut } from '../types';
import { convKey, initialState, reducer, type Action, type State } from './reducer';
import { catchUp, HIDDEN_GAP_MS, LATE_LOOKS } from './gap';
import type { Seat } from '../types';

const SELECTED_KEY = 'rkc.app.selected';
const HIDDEN_PENDING_KEY = 'rkc.app.pending-hidden';
const PAGE = 60;

function readHiddenPending(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_PENDING_KEY) ?? '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}
function hidePending(id: string) {
  try {
    localStorage.setItem(HIDDEN_PENDING_KEY, JSON.stringify([...new Set([...readHiddenPending(), id])].slice(-50)));
  } catch {}
}

export interface Actions {
  /** Re-fetch everything; resolves with the room list (the reducer's state may not have rendered yet). */
  reload(): Promise<RoomSummary[]>;
  select(topic: string | null, conv: string | null): Promise<void>;
  loadOlder(topic: string, conv: string): Promise<void>;
  /** `voice`: the words were spoken (signed `via: 'voice'`, so the agents read them as dictated, src/agents.js). */
  send(topic: string, conv: string, text: string, re?: string[], voice?: boolean): Promise<void>;
  /**
   * Files into the conversation, as one message (Guy, 2026-12-08: "it should just show a little message in the chat
   * that Guy added 4 files ... with little thumbnails or icons"): each file uploaded (or fetched from its address),
   * then one message carries them all, with the words if any. Answers which could not be added.
   */
  sendFiles(topic: string, conv: string, items: { file?: Blob; name?: string; url?: string }[], text?: string): Promise<{ added: number; failed: string[] }>;
  createConversation(topic: string, title?: string, text?: string): Promise<Conversation>;
  renameConversation(topic: string, conv: string, title: string): Promise<void>;
  archiveConversation(topic: string, conv: string, archived: boolean): Promise<void>;
  /** Delete a conversation for everyone in the project (never the main one); `deleted: false` brings it back. */
  deleteConversation(topic: string, conv: string, deleted?: boolean): Promise<void>;
  setRuntime(topic: string, conv: string, runtime: string | null): Promise<void>;
  /** Returns the new room and the name of its project seat. */
  createProject(opts: { folder?: string; inside?: boolean; name?: string; home?: string; prompt?: string; org?: string; place?: string }): Promise<{ room: RoomSummary; seat: string | null; starts?: { name: string; online: boolean } | null } | PendingProject>;
  renameRoom(topic: string, name: string): Promise<void>;
  setRoomOrg(topic: string, org: string | null): Promise<void>;
  /**
   * Take a project off this device. `everyone`: delete the space for all (the device that holds it only).
   * `files`: also move this device's folder to the Trash. Resolves with what happened to the folder.
   */
  removeRoom(topic: string, opts?: { everyone?: boolean; files?: boolean }): Promise<RemoveResult>;
  /** From an owner's device that does not hold the space: ask the one that does to delete it. */
  proposeDelete(topic: string, files: boolean): Promise<{ asked: string | null }>;
  /** Approve (here, when this device holds the space), decline, or withdraw a proposal. */
  answerProposal(topic: string, id: string, choice: 'approve' | 'decline' | 'withdraw', files?: boolean): Promise<RemoveResult | null>;
  loadProposals(): Promise<void>;
  /** Change one agent's rule in a room's charter (role, wake, backupFor, tokensPerDay), keeping the rest. */
  saveAgentRule(topic: string, name: string, rule: AgentRule): Promise<void>;
  /** Let a knocking device in; `wake`: its people may also wake the project's agents; `agents`: a device signing in
   *  brings the agents that run on it into every project (off unless the person says so). */
  loginGrant(topic: string, wake?: boolean, agents?: boolean, back?: boolean): Promise<{ granted?: string; rooms?: number | null } | null>;
  /** Join with key: knock with an invitation (the knock then waits in `state.knocks`). */
  claimInvitation(code: string): Promise<{ device: boolean }>;
  /** "Stop asking", or take an answered knock off the list. */
  stopKnock(topic: string): Promise<void>;
  /** Let a guest wake the project's agents, or stop letting them. */
  allowMember(topic: string, name: string, wake: boolean): Promise<void>;
  loginDeny(topic: string): Promise<void>;
  /** Answer an agent's ask (allow_once | allow_always | reject_once | reject_always); only the owner's devices can. */
  answerAsk(topic: string, ask: string, choice: string): Promise<void>;
  /** Open a feed item: mark it read and go to its conversation. */
  openFeedItem(id: string): Promise<void>;
  loadDevices(): Promise<Device[]>;
  /** Where this device stands with accounts (null from a daemon that does not know the question). */
  loadAccount(): Promise<AccountInfo | null>;
  /** This device signs out of the account it is signed in to. */
  signOut(keepAgents?: boolean): Promise<SignedOut>;
  /** On the device that holds the account key: take a device out of the account. */
  removeDevice(ref: string, keepAgents?: boolean): Promise<DeviceRemoved>;
  /** The agents of a device that left: keep them (back in at once) or lock them out again. */
  deviceAgents(device: string, keep: boolean): Promise<DeviceAgents>;
  /** The projects this device asked other devices for and still waits on (the daemon's list). */
  loadPending(): Promise<void>;
  /** Stop showing a wait (the request stays in the room; a later answer still opens the project). */
  dismissPending(id: string): void;
  bindFolder(topic: string, folder: string): Promise<void>;
  saveCharter(topic: string, text: string): Promise<void>;
  setSeatVia(name: string, via: 'acp' | 'cli'): Promise<void>;
  /**
   * The bot's settings from its profile (permission mode, never bypass; model and provider; how long an ask waits):
   * a signed `seat` control the seat's host applies, from any of the owner's devices.
   */
  setSeat(topic: string, name: string, change: SeatChange): Promise<void>;
  /** The room's cap on Auto grants; the snapshot that follows carries it. */
  setAutoCap(topic: string, auto: AutoLimit): Promise<void>;
  setRounds(topic: string, change: { action: 'rounds' | 'extend' | 'until' | 'unlimited' | 'reset'; n?: number; hours?: number }): Promise<void>;
  setAgentLimit(topic: string, agent: string, n: number): Promise<void>;
  react(topic: string, target: string, emoji: string, on: boolean): Promise<void>;
  /** Re-fetch the first-run setup (after a provider or login changed). */
  refreshSetup(): Promise<void>;
  /** Save a setup choice; the daemon answers with the whole setup, which lands in the store. */
  saveSetup(patch: { agent?: string | null; done?: boolean }): Promise<void>;
  /** Where the update channel stands (docs/updates.md). */
  refreshUpdates(): Promise<void>;
  /** Read the channel again. */
  checkUpdates(): Promise<void>;
  /** Download the newest version (or `id`) and let the desktop app swap itself; the notice follows the pushed state. */
  installUpdate(id?: string | null): Promise<void>;
}

const StoreContext = createContext<{ state: State; dispatch: React.Dispatch<Action>; actions: Actions } | null>(null);

function readSelected(): { topic: string; conv: string } | null {
  try {
    const raw = localStorage.getItem(SELECTED_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  stateRef.current = state;

  const actions = useMemo<Actions>(() => {
    const api = () => getApi();

    const openThread = async (topic: string, conv: string) => {
      const res = await api().state(topic, conv);
      if (res.current) dispatch({ type: 'room', snapshot: res.current, conv });
    };

    const a: Actions = {
      async reload() {
        try {
          const sel = stateRef.current.selected;
          const res = await api().state(sel.topic, sel.conv);
          const human = res.device.participants.find((p) => p.role === 'human')?.name ?? null;
          dispatch({ type: 'init', device: { name: res.device.name, ref: res.device.ref, human, canHost: res.device.canHost, root: res.device.root }, rooms: res.rooms, current: null });
          if (res.current && sel.conv) dispatch({ type: 'room', snapshot: res.current, conv: sel.conv });
          else if (res.current) dispatch({ type: 'room', snapshot: res.current });
          return res.rooms;
        } catch (e) {
          dispatch({ type: 'error', error: (e as Error).message });
          return [];
        }
      },
      async select(topic, conv) {
        dispatch({ type: 'select', topic, conv });
        try {
          if (topic && conv) localStorage.setItem(SELECTED_KEY, JSON.stringify({ topic, conv }));
        } catch {}
        if (!topic || !conv) return;
        const s = stateRef.current;
        const thread = s.threads[convKey(topic, conv)];
        if (!s.details[topic] || !thread?.loaded || thread.stale) await openThread(topic, conv);
      },
      async loadOlder(topic, conv) {
        const key = convKey(topic, conv);
        const thread = stateRef.current.threads[key];
        if (!thread || !thread.hasOlder || thread.loadingOlder) return;
        const first = thread.items.find((x) => !x.pending);
        if (!first) return;
        dispatch({ type: 'loadingOlder', topic, conv, value: true });
        try {
          const page = await api().log({ room: topic, conv, before: first.id, limit: PAGE });
          dispatch({ type: 'log', topic, conv, log: page.log, hasOlder: page.hasOlder, mode: 'older' });
        } catch (e) {
          dispatch({ type: 'loadingOlder', topic, conv, value: false });
          throw e;
        }
      },
      async send(topic, conv, text, re, voice) {
        const me = stateRef.current.me?.human;
        if (!me) throw new Error('No human on this device to post as.');
        const localId = `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
        dispatch({ type: 'sendPending', topic, conv, rec: { id: localId, kind: 'msg', ts: Date.now(), name: me, human: true, text, re: re ?? [], conv } });
        try {
          const rec = await api().send({ room: topic, as: me, text, conv, re, ...(voice ? { via: 'voice' as const } : {}) });
          dispatch({ type: 'sendDone', topic, conv, localId, rec });
        } catch (e) {
          dispatch({ type: 'sendFailed', topic, conv, localId });
          throw e;
        }
      },
      async sendFiles(topic, conv, items, text = '') {
        const me = stateRef.current.me?.human;
        if (!me) throw new Error('No human on this device to post as.');
        const att: SharedFile[] = [];
        const failed: string[] = [];
        for (const it of items) {
          try {
            if (it.url) att.push(await api().uploadLink(topic, it.url));
            else if (it.file) att.push(await api().upload(topic, it.file, it.name ?? (it.file as File).name ?? 'file'));
          } catch (e) {
            failed.push(`${it.name ?? it.url ?? 'a file'}: ${(e as Error).message}`);
          }
        }
        if (!att.length) return { added: 0, failed };
        // no words: the message says what happened ("Added 4 files"); 64 files to a message (the daemon's limit), more go
        // as several messages, the words with the first
        const words = text.trim() || `Added ${att.length} ${att.length === 1 ? 'file' : 'files'}`;
        for (let i = 0; i < att.length; i += 64) {
          const rec = await api().send({ room: topic, as: me, text: i === 0 ? words : '', conv, att: att.slice(i, i + 64) });
          dispatch({ type: 'record', topic, rec: { ...rec, conv } });
        }
        return { added: att.length, failed };
      },
      async createConversation(topic, title = 'New conversation', text) {
        const c = await api().createConv({ room: topic, title, text });
        dispatch({ type: 'conv', topic, conv: c });
        dispatch({ type: 'log', topic, conv: c.conv, log: [], hasOlder: false, mode: 'replace' });
        await a.select(topic, c.conv);
        return c;
      },
      async renameConversation(topic, conv, title) {
        const c = await api().renameConv({ room: topic, conv, title });
        dispatch({ type: 'conv', topic, conv: c });
      },
      async archiveConversation(topic, conv, archived) {
        const c = await api().archiveConv({ room: topic, conv, archived });
        dispatch({ type: 'conv', topic, conv: c });
      },
      async deleteConversation(topic, conv, deleted = true) {
        const c = await api().deleteConv({ room: topic, conv, deleted });
        if (deleted) {
          const wasOpen = stateRef.current.selected.topic === topic && stateRef.current.selected.conv === conv;
          dispatch({ type: 'convGone', topic, conv });
          if (wasOpen) {
            quietSelect.next = true; // General is selected, not opened: the screen stays where it is
            await a.select(topic, 'main');
          }
        } else dispatch({ type: 'conv', topic, conv: { ...c, deleted: false, archived: false } });
      },
      async setRuntime(topic, conv, runtime) {
        const c = await api().setConvRuntime({ room: topic, conv, runtime });
        dispatch({ type: 'conv', topic, conv: c });
      },
      async loadDevices() {
        const devices = await api().devices();
        dispatch({ type: 'devices', devices });
        return devices;
      },
      async loadAccount() {
        const account = await api().account().catch(() => null);
        dispatch({ type: 'account', account });
        return account;
      },
      async signOut(keepAgents) {
        const r = await api().signOut({ keepAgents: !!keepAgents });
        await a.reload();
        await Promise.all([a.loadDevices().catch(() => {}), a.loadAccount()]);
        return r;
      },
      async removeDevice(ref, keepAgents) {
        const r = await api().removeDevice({ device: ref, keepAgents: !!keepAgents });
        await Promise.all([a.loadDevices().catch(() => {}), a.loadAccount()]);
        return r;
      },
      async deviceAgents(device, keep) {
        const r = await api().deviceAgents({ device, keep });
        await Promise.all([a.loadDevices().catch(() => {}), a.loadAccount()]);
        return r;
      },
      async loadPending() {
        const list = await api().pendingProjects();
        dispatch({ type: 'pendingProjects', list, hidden: readHiddenPending() });
      },
      dismissPending(id) {
        hidePending(id);
        dispatch({ type: 'pendingDone', id });
      },
      async createProject(opts) {
        const res = await api().createProject(opts);
        if ('pending' in res && res.pending) {
          dispatch({ type: 'pendingProject', id: res.id, name: opts.name ?? '', asked: res.asked, online: res.online });
          return res;
        }
        const { room, seat, starts } = res as { room: RoomSummary; seat: Seat | string | null; starts?: { name: string; online: boolean } | null };
        const rooms = await api().rooms();
        dispatch({ type: 'rooms', rooms: rooms.some((r) => r.topic === room.topic) ? rooms : [...rooms, room] });
        await a.select(room.topic, 'main');
        // made here at once; with no seat here, its agent comes from the device chosen for it (`starts`)
        return { room, seat: seat == null ? null : typeof seat === 'string' ? seat : seat.name, starts: starts ?? null };
      },
      async bindFolder(topic, folder) {
        await api().bindFolder({ room: topic, folder });
        const rooms = await api().rooms();
        dispatch({ type: 'rooms', rooms });
        const sel = stateRef.current.selected;
        await openThread(topic, sel.topic === topic && sel.conv ? sel.conv : 'main');
      },
      async renameRoom(topic, name) {
        await api().renameRoom({ room: topic, name });
        dispatch({ type: 'rooms', rooms: await api().rooms() });
      },
      async setRoomOrg(topic, org) {
        await api().setRoomOrg({ room: topic, org });
        dispatch({ type: 'rooms', rooms: await api().rooms() });
      },
      async removeRoom(topic, opts = {}) {
        const res = await api().removeRoom({ room: topic, ...opts });
        const rooms = await api().rooms();
        dispatch({ type: 'rooms', rooms });
        if (stateRef.current.selected.topic === topic) await a.select(null, null);
        a.loadProposals().catch(() => {});
        return res;
      },
      async proposeDelete(topic, files) {
        const res = await api().proposeDelete({ room: topic, files });
        await a.loadProposals();
        return { asked: res.asked };
      },
      async answerProposal(topic, id, choice, files) {
        const res = await api().answerProposal({ room: topic, id, choice, files });
        dispatch({ type: 'feedRemove', id: `proposal:${id}` });
        if (choice === 'approve') {
          dispatch({ type: 'rooms', rooms: await api().rooms() });
          if (stateRef.current.selected.topic === topic) await a.select(null, null);
        }
        await a.loadProposals().catch(() => {});
        return 'removed' in res ? res : null;
      },
      async loadProposals() {
        dispatch({ type: 'proposals', proposals: await api().proposals() });
      },
      async saveAgentRule(topic, name, rule) {
        const d = stateRef.current.details[topic];
        const agents = { ...(d?.charter.agents ?? {}), [name]: { ...(d?.charter.agents?.[name] ?? {}), ...rule } };
        await api().charter({ room: topic, text: d?.charter.text ?? '', order: d?.charter.order ?? [], agents });
        const sel = stateRef.current.selected;
        await openThread(topic, sel.topic === topic && sel.conv ? sel.conv : 'main');
      },
      async loginGrant(topic, wake, agents, back) {
        const r = (await api().loginGrant(topic, wake, agents, back)) as { granted?: string; rooms?: number | null } | null;
        dispatch({ type: 'feedRemove', id: `ask:${topic}` });
        return r;
      },
      async claimInvitation(code) {
        // a new device's sign-in code pasted where invitations go: this device answers it, and its person is asked
        const answer = await api().claimInvitation(code.trim());
        if (answer.action === 'device') {
          const asks = await api().loginAsks();
          dispatch({ type: 'loginAsks', asks: asks.asking ?? [] });
          return { device: true };
        }
        const r = await api().knocks();
        dispatch({ type: 'knocks', knocks: r.knocks ?? [] });
        return { device: false };
      },
      async stopKnock(topic) {
        await api().stopKnock(topic);
        const r = await api().knocks();
        dispatch({ type: 'knocks', knocks: r.knocks ?? [] });
      },
      async allowMember(topic, name, wake) {
        await api().allowMember({ room: topic, name, wake });
      },
      async loginDeny(topic) {
        await api().loginDeny(topic);
        dispatch({ type: 'feedRemove', id: `ask:${topic}` });
      },
      async answerAsk(topic, ask, choice) {
        const rec = await api().answerAsk({ room: topic, ask, choice });
        dispatch({ type: 'record', topic, rec }); // the card learns its outcome at once; the push repeats it harmlessly
        dispatch({ type: 'feedRemove', id: `perm:${ask}` });
      },
      async openFeedItem(id) {
        const item = stateRef.current.feed.find((x) => x.id === id);
        if (!item) return;
        dispatch({ type: 'feedOpen', id });
        if (item.topic) await a.select(item.topic, item.conv ?? 'main');
      },
      async saveCharter(topic, text) {
        const d = stateRef.current.details[topic];
        await api().charter({ room: topic, text, order: d?.charter.order ?? [], agents: d?.charter.agents ?? {} });
        const sel = stateRef.current.selected;
        await openThread(topic, sel.topic === topic && sel.conv ? sel.conv : 'main');
      },
      async setSeatVia(name, via) {
        await api().setAgentVia({ name, via });
        const sel = stateRef.current.selected;
        if (sel.topic && sel.conv) await openThread(sel.topic, sel.conv);
      },
      // the host's echo (a `seat` control, `applied`) brings a fresh room snapshot, whose seat rows the profile reads
      async setSeat(topic, name, change) {
        await api().seatControl({ room: topic, agent: name, seat: change });
      },
      async setAutoCap(topic, auto) {
        await api().autoCap({ room: topic, auto });
      },
      async setRounds(topic, change) {
        await api().rounds({ room: topic, ...change });
      },
      async setAgentLimit(topic, agent, n) {
        await api().agentLimit({ room: topic, agent, n });
      },
      async react(topic, target, emoji, on) {
        await api().react({ room: topic, target, emoji, on });
      },
      async refreshSetup() {
        try {
          dispatch({ type: 'setup', setup: await api().setup() });
        } catch {}
      },
      async saveSetup(patch) {
        dispatch({ type: 'setup', setup: await api().saveSetup(patch) });
      },
      async refreshUpdates() {
        try {
          dispatch({ type: 'updates', updates: await api().updates() });
        } catch {}
      },
      async checkUpdates() {
        dispatch({ type: 'updates', updates: await api().updatesCheck() });
      },
      async installUpdate(id) {
        try {
          dispatch({ type: 'updates', updates: await api().updatesInstall({ id: id ?? null }) });
        } catch (e) {
          // the daemon pushed the job's error state already; the Updates block shows it with Try again
          await a.refreshUpdates();
          throw e;
        }
      },
    };
    return a;
  }, []);

  // Boot: state, then the event stream.
  useEffect(() => {
    let alive = true;
    (async () => {
      // Use the fetched list, not stateRef: the dispatch above has not necessarily rendered yet.
      const rooms = await actions.reload();
      if (!alive) return;
      const remembered = readSelected();
      const first = rooms[0]?.topic;
      if (remembered && rooms.some((r) => r.topic === remembered.topic)) await actions.select(remembered.topic, remembered.conv);
      else if (first) await actions.select(first, 'main');
      actions.loadDevices().catch(() => {});
      actions.loadAccount().catch(() => {});
      actions.loadPending().catch(() => {});
      actions.loadProposals().catch(() => {});
      void actions.refreshSetup();
      void actions.refreshUpdates();
      getApi()
        .loginAsks()
        .then((r) => dispatch({ type: 'loginAsks', asks: r.asking ?? [] }))
        .catch(() => {});
      getApi()
        .knocks()
        .then((r) => dispatch({ type: 'knocks', knocks: r.knocks ?? [] }))
        .catch(() => {});
      getApi()
        .asks()
        .then((r) => dispatch({ type: 'asks', asks: r.asks ?? [] }))
        .catch(() => {});
    })();

    const sink = connectEvents({
      onOpen: (reconnect) => {
        dispatch({ type: 'connected', value: true });
        if (reconnect) {
          // pushes were lost while the stream was down: the open thread loads again too, not only the room list
          catchUp(stateRef.current.selected, dispatch, actions.select);
          void actions.reload();
        }
      },
      // records arrived in a catch-up batch: the open thread loads again now, the room's others when opened
      resync: ({ topic }) => {
        catchUp(stateRef.current.selected, dispatch, actions.select, topic);
      },
      onDrop: () => dispatch({ type: 'connected', value: false }),
      record: ({ topic, rec, budget }) => {
        dispatch({ type: 'record', topic, rec });
        if (budget !== undefined) dispatch({ type: 'budget', topic, budget: budget ?? null });
      },
      convs: ({ topic, convs }) => dispatch({ type: 'convs', topic, convs }),
      room: (snapshot) => dispatch({ type: 'room', snapshot }),
      rooms: (rooms) => {
        dispatch({ type: 'rooms', rooms });
        // a room arrived or went: what we wait on may have been answered
        actions.loadPending().catch(() => {});
      },
      participants: ({ topic, participants }) => {
        dispatch({ type: 'participants', topic, participants });
        // Presence changed somewhere: the devices' online flags follow it.
        actions.loadDevices().catch(() => {});
      },
      'login-ask': (ask) => dispatch({ type: 'loginAsk', ask }),
      // this device left an account or came back to one, or one of the account's devices did
      account: (account) => {
        dispatch({ type: 'account', account });
        actions.loadDevices().catch(() => {});
      },
      'device-code': (code) => {
        dispatch({ type: 'deviceCode', code });
        // signed in: this device has a new name and the account's projects
        if (code.status === 'joined') void actions.reload().then(() => { actions.loadDevices().catch(() => {}); actions.loadAccount().catch(() => {}); });
      },
      knocks: ({ knocks, asking }) => {
        dispatch({ type: 'knocks', knocks: knocks ?? [] });
        dispatch({ type: 'loginAsks', asks: asking ?? [] });
      },
      proposals: (proposals) => dispatch({ type: 'proposals', proposals }),
      'file-progress': ({ topic, hash, percent, done }) => dispatch({ type: 'fileProgress', topic, hash, percent, done, at: Date.now() }),
      'file-removed': ({ topic, hash }) => dispatch({ type: 'fileRemoved', topic, hash }),
      files: ({ topic }) => dispatch({ type: 'filesChanged', topic }),
      setup: (setup) => dispatch({ type: 'setup', setup }),
      updates: (updates) => dispatch({ type: 'updates', updates }),
      claude: (login) => {
        dispatch({ type: 'claudeLogin', login });
        // a finished login changes whether an agent can run: the setup says so
        if (login.done || (!login.running && !login.error)) void actions.refreshSetup();
      },
      activity: ({ topic, rec }) => dispatch({ type: 'activity', topic, rec }),
      reactions: ({ topic, reactions }) => dispatch({ type: 'reactions', topic, reactions }),
      redact: ({ topic, id, by, ts }) => dispatch({ type: 'redacted', topic, id, by, ts }),
      'agent-state': ({ topic, name, conv, state }) => dispatch({ type: 'agentState', topic, name, conv, state }),
      'agent-error': ({ topic, name, conv, error }) => {
        dispatch({ type: 'agentState', topic, name, conv: conv ?? 'main', state: 'error' });
        console.warn('[agent-error]', name, error);
      },
    });
    // Back from the background (the phone slept, the window was hidden): the page was frozen and the stream may
    // look open while what was pushed meanwhile never reached it. Load the open thread and the rooms again.
    let hiddenAt = 0;
    const later: ReturnType<typeof setTimeout>[] = [];
    const onVisible = () => {
      if (typeof document === 'undefined') return;
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= HIDDEN_GAP_MS) {
        catchUp(stateRef.current.selected, dispatch, actions.select);
        void actions.reload();
        // the stream may be dead without saying so: open it again. And what the other devices kept for us arrives a
        // few seconds later still (the daemon meets them again, then catches up): look again then (2026-12-08: the
        // Leaf Note reply was on the phone, but the open conversation never showed it)
        sink.restart?.();
        for (const ms of LATE_LOOKS) later.push(setTimeout(() => catchUp(stateRef.current.selected, dispatch, actions.select), ms));
      }
      hiddenAt = 0;
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      for (const t of later) clearTimeout(t);
      sink.close();
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
    };
  }, [actions]);

  // A project asked of another device has arrived: open it.
  useEffect(() => {
    const arrived = state.pendingProjects.find((p) => p.topic);
    if (!arrived?.topic) return;
    dispatch({ type: 'pendingDone', id: arrived.id });
    void actions.select(arrived.topic, 'main');
  }, [state.pendingProjects, actions]);

  // The conversation we were in was deleted on another device: back to the project's main one.
  useEffect(() => {
    const { topic, conv } = state.selected;
    if (!state.ready || !topic || !conv || conv === 'main') return;
    const list = state.convs[topic];
    if (list && !list.some((c) => c.conv === conv)) void actions.select(topic, 'main');
  }, [state.ready, state.selected, state.convs, actions]);

  // The room we were in went away (its owner closed it): land on the first one left.
  useEffect(() => {
    if (!state.ready || state.selected.topic || !state.roomOrder.length) return;
    void actions.select(state.roomOrder[0], 'main');
  }, [state.ready, state.selected.topic, state.roomOrder, actions]);

  const value = useMemo(() => ({ state, dispatch, actions }), [state, actions]);
  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore outside StoreProvider');
  return ctx;
}
