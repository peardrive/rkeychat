/**
 * Typed client for every route in docs/projects-api.md. With VITE_MOCK=1 the same interface is
 * served from an in-memory fixture (mock/), so the app runs without a daemon.
 */
import type { AgentWhere, LinkInfo, AccountInfo, KeyProof, MovePlan, DeviceAgents, DeviceRemoved, SignedOut, Downloads, Knock, AddDeviceAnswer, DeviceCode, AddedBack, RemovedEverywhere, Grant, GrantsInfo, PlacesInfo, AgentInfo, AutoLimit, Charter, ClaudeLoginState, ClaudeStatus, DebugNoteInfo, DebugSpaceInfo, DebugSyncInfo, OpenAsk, Conversation, Device, FileEntry, Invitation, LogPage, LoginAsk, PendingProject, PendingRequest, Person, Proposal, Provider, ProviderPreset, Rec, ReleaseInfo, RemoveResult, RoomSummary, SearchHit, Seat, SeatChange, SetupInfo, StateResponse, UpdatesState } from './types';
import { pageStalls, requestWords } from './debug/stalls';

export interface Api {
  state(room?: string | null, conv?: string | null): Promise<StateResponse>;
  rooms(): Promise<RoomSummary[]>;
  log(q: { room: string; conv?: string; limit?: number; before?: string; after?: string; around?: string }): Promise<LogPage>;
  convs(room: string): Promise<Conversation[]>;
  createConv(body: { room: string; title: string; runtime?: string | null; text?: string }): Promise<Conversation>;
  renameConv(body: { room: string; conv: string; title: string }): Promise<Conversation>;
  archiveConv(body: { room: string; conv: string; archived: boolean }): Promise<Conversation>;
  /** Delete a conversation (never the main one), or bring it back with `deleted: false`. */
  deleteConv(body: { room: string; conv: string; deleted?: boolean }): Promise<Conversation>;
  setConvRuntime(body: { room: string; conv: string; runtime: string | null }): Promise<Conversation>;
  send(body: { room: string; as: string; text: string; conv: string; re?: string[]; att?: SharedFile[]; via?: 'voice' }): Promise<Rec>;
  /** A file from this device into the room's files (POST /api/upload, the bytes as the body): what a message carries. */
  upload(room: string, file: Blob, name: string): Promise<SharedFile>;
  /** A file fetched from an address into the room's files (POST /api/upload-link). */
  uploadLink(room: string, url: string): Promise<SharedFile>;
  search(q: { q: string; room?: string; conv?: string; limit?: number }): Promise<{ results: SearchHit[] }>;
  activity(q: { room: string; conv?: string }): Promise<unknown>;
  /** `home` (a device ref or name) elsewhere → the daemon asks that device and answers `{ pending: true, … }`. */
  /** `home` another device: the project is made here at once and that device starts its agent when online (`starts`). */
  createProject(body: { folder?: string; inside?: boolean; name?: string; home?: string; prompt?: string; org?: string; place?: string; agent?: string; via?: 'acp' | 'cli' }): Promise<{ room: RoomSummary; seat: Seat | string | null; starts?: { name: string; online: boolean } | null } | PendingProject>;
  /** The projects this device asked other devices for that no room has answered yet (the "waiting on …" rows). */
  pendingProjects(): Promise<PendingRequest[]>;
  renameRoom(body: { room: string; name: string }): Promise<unknown>;
  setRoomOrg(body: { room: string; org: string | null }): Promise<RoomSummary>;
  /** Takes the room off this device; the folder on disk stays. */
  /**
   * Take a room off this device. `everyone`: delete the space for all (only the device that holds it). `files`:
   * also move this device's project folder to the Trash.
   */
  removeRoom(body: { room: string; everyone?: boolean; files?: boolean }): Promise<RemoveResult>;
  proposals(): Promise<Proposal[]>;
  /** From an owner's device that does not hold the space: ask the one that does to delete it. */
  proposeDelete(body: { room: string; files?: boolean }): Promise<{ proposed: string; room: string; files: boolean; asked: string | null }>;
  answerProposal(body: { room: string; id: string; choice: 'approve' | 'decline' | 'withdraw'; files?: boolean }): Promise<RemoveResult | { ok: boolean; choice: string }>;
  files(room: string): Promise<FileEntry[]>;
  fetchFile(body: { room: string; hash: string }): Promise<FileEntry & { path: string }>;
  /**
   * Take a shared file off this device. `deleted`: its bytes were the room's own copy and are gone; `kept`: the path
   * of an original shared from a folder of the person's, which is never touched. It is not downloaded again on its
   * own; `fetchFile` brings it back.
   */
  /** A file of one project shared into another of this device's (POST /api/files/share-to): the file as the other knows it. */
  shareTo(body: { from: string; to: string; hash: string }): Promise<SharedFile>;
  removeFile(body: { room: string; hash: string }): Promise<{ hash: string; removed: boolean; deleted: boolean; kept: string | null }>;
  /** Delete files for everyone (an admin: the owner's devices). They leave every device's list. */
  deleteFiles(body: { room: string; hashes: string[] }): Promise<{ deleted: string[] }>;
  /** Make an invitation to this room: a pearcore:// link, good once, for an hour. Only on the owner's device. */
  offerInvitation(room: string, conv?: string | null): Promise<Invitation>;
  /**
   * Signing a device in (docs/how-a-device-signs-in.md). The NEW device shows its own code (`showDeviceCode`); a device
   * that holds the account scans or pastes it (`addDevice`), is shown the new device's name and key, and says yes
   * (`loginGrant`) or no (`loginDeny`). Nothing is pasted on the new device.
   */
  showDeviceCode(): Promise<DeviceCode>;
  /** Where this device's code stands. */
  deviceCode(): Promise<DeviceCode>;
  /** Take this device's code away. */
  cancelDeviceCode(): Promise<DeviceCode>;
  /** A device answered (status 'confirm'): yes, that is my account and my device. Only now is anything signed and sent. */
  confirmDeviceCode(): Promise<DeviceCode>;
  /** A device answered: no, that is not mine. Nothing was signed; the code is finished. */
  refuseDeviceCode(): Promise<DeviceCode>;
  /** On the device that holds the account: answer a new device's code. `wait`: how long to wait for its request, ms. */
  addDevice(code: string, wait?: number): Promise<AddDeviceAnswer>;
  /** Bring every device of the account (known from its other rooms) into this room; the owner's device only. */
  bringDevices(room: string): Promise<{ added: unknown }>;
  /**
   * Peers' + (2026-12-08): an invitation for a person. Nothing chosen: a contact (a small space for the two of you,
   * made now); `org`: every project of that organization you own; `room` (and `conv`): that project.
   */
  invitePeer(body: { org?: string | null; room?: string | null; conv?: string | null }): Promise<Invitation>;
  /** A contact you already have, into every project of an organization you own, with no new invitation. */
  addToOrg(body: { name: string; org: string }): Promise<{ name: string; org: string; added: string[]; failed: { project: string; why: string }[] }>;
  /** Peers' + for agents: a new agent on this device, in the projects named. */
  /** On another computer: `asked` names it, and the agent joins when it has read the request (`online`: soon). */
  addAgent(body: { home: string; agent: string; name: string; projects: string[]; /** An agent of that device from another project, brought in under its own key (not a new one). */ bring?: boolean }): Promise<{ name: string; asked?: string; online?: boolean }>;
  /**
   * Agents coming back, and the account key being told (2026-12-12; drawn on the fake daemon first: the real one
   * answers "not found" until it is built, and the page asks only for what `account` and a project's `silence` name).
   * `agentBack`: on the computer an agent lives on, sign it into its project again under the key in its folder, or
   * (`undo`) take it out again. `agentNotice`: on the device that holds the account key, undo an agent another
   * device signed in, allow it again, or mark every notice seen. `agentSigner`: whether a computer of the account
   * may sign its own agents in. `agentStart`: start an agent that stopped, where it stood.
   */
  agentBack(body: { agent: string; undo?: boolean }): Promise<AccountInfo>;
  agentNotice(body: { id?: string; act: 'undo' | 'allow' | 'seen' }): Promise<AccountInfo>;
  agentSigner(body: { device: string; may: boolean }): Promise<AccountInfo>;
  agentStart(body: { room: string; agent: string }): Promise<{ started: string }>;
  /** Use an invitation (Join with key): answered at once; the knock then waits, across restarts, for the owner. */
  claimInvitation(code: string): Promise<{ waiting: boolean; action: 'room' | 'login'; knock: Knock | null } | AddDeviceAnswer>;
  /** What a pearcore link in a message is, read without using it: nothing is joined, asked or sent. */
  readLink(link: string): Promise<LinkInfo>;
  /** What this device is waiting to join, was refused from, or has just joined. */
  knocks(): Promise<{ knocks: Knock[] }>;
  /** "Stop asking", or take an answered knock off the list. */
  stopKnock(topic: string): Promise<unknown>;
  /** The owner lets a person who is not one of their own keys wake the project's agents, or stops letting them. */
  /** Add a person from your other projects to this one (`POST /api/rooms/add`). */
  addMember(b: { room: string; name: string }): Promise<unknown>;
  allowMember(b: { room: string; name: string; wake: boolean }): Promise<{ name: string; wake: boolean }>;
  /** Close an invitation before it is used or runs out. */
  cancelInvitation(topic: string): Promise<unknown>;
  /** The owner removes a person from this project, or from every project of theirs. */
  removeMember(b: { room: string; name: string; everywhere?: boolean }): Promise<{ removed: string; rooms: string[]; everywhere: boolean }>;
  /** The undo, at once. Without a room and with `everywhere`: from the list in Settings. */
  addBackMember(b: { room?: string; name: string; everywhere?: boolean; at?: number }): Promise<AddedBack>;
  /** Take a person who is no longer here off this device's list (or show them again). They stay as they are. */
  hideMember(b: { room: string; name: string; hidden: boolean }): Promise<{ name: string; hidden: boolean }>;
  removedEverywhere(): Promise<RemovedEverywhere[]>;
  people(): Promise<{ local: Person[]; known: Person[] }>;
  agents(): Promise<AgentInfo[]>;
  /** One agent across every project: where it is a member now, and its home (a topic, 'none', or null: not known). */
  agentWhere(name: string): Promise<AgentWhere>;
  loginAsks(): Promise<{ asking: LoginAsk[] }>;
  /** Agents waiting on a person for a permission (every room). */
  asks(): Promise<{ asks: OpenAsk[] }>;
  /** Answer one: a signed control only the owner's own devices may write. */
  answerAsk(body: { room: string; ask: string; choice: string }): Promise<Rec>;
  /** What a project's agents may read and run without asking, and the owner's changes to it (signed grants). */
  grants(room: string): Promise<GrantsInfo>;
  grant(body: { room: string; folder?: string; rule?: string; revoke?: boolean }): Promise<Rec & { grants: Grant[] }>;
  /** Let a knocking device in; `wake`: the people on it may also wake the project's agents. `agents`, for a device
   *  signing in to the account: the agents that run on it are put into every project too (without it, they are not). */
  /** `back: false`: the agents that were locked out with a device that signs in again stay out (`LoginAsk.comesBack`). */
  loginGrant(topic: string, wake?: boolean, agents?: boolean, back?: boolean): Promise<unknown>;
  loginDeny(topic: string): Promise<unknown>;
  debugNotes(): Promise<DebugSpaceInfo & { notes: DebugNoteInfo[] }>;
  /** Who is on the notes space and which reader has fetched which note. */
  debugSync(): Promise<DebugSyncInfo>;
  /** `audio` is base64 of the recording (≤ 8 MB), or null for a steps-only note. */
  /** The recording, streamed as it is to the note's folder (any length). A daemon older than this answers 404. */
  debugSaveNoteAudio(id: string, blob: Blob): Promise<{ id: string; file: string; bytes: number }>;
  debugSaveNote(body: { id: string; audio: string | null; audioType: string | null; audioFile?: boolean; trace: unknown[]; meta: Record<string, unknown> }): Promise<{ id: string; dir?: string; files?: string[]; shared?: boolean; sharelink?: string | null }>;
  /** Posts a saved note's files into a room's conversation. */
  debugShare(body: { id: string; room: string }): Promise<unknown>;
  /** Follow another device's notes space by its link: its notes are fetched whenever that device is heard from. */
  debugFollow(body: { link: string }): Promise<{ host: string; following: string[] }>;
  debugUnfollow(body: { host: string }): Promise<{ host: string; following: string[] }>;
  devices(): Promise<Device[]>;
  /** Where this device stands: holds an account key, signed in to one, or left it. */
  account(): Promise<AccountInfo>;
  /**
   * Moving the account to a new key (docs/moving-the-account-key.md; drawn on the fake daemon first, the real one
   * answers "not found" until it is built, and the page asks only when `account.canMove`).
   * `movePlan`: what a move would carry; nothing is written. `moveAccount`: make the new key on `to` (this device
   * when left out) and retire `retire`'s. `moveAnswer`: this device's own answer to a move another device made.
   * `keyChange`: this person's answer about ANOTHER person's new key: allow (with what was checked), refuse, or
   * back to held (`undo`).
   */
  movePlan(): Promise<MovePlan>;
  moveAccount(body: { to?: string; retire: string; carry?: boolean }): Promise<AccountInfo>;
  moveAnswer(body: { follow: boolean }): Promise<AccountInfo>;
  keyChange(body: { who: string; allow?: boolean; refuse?: boolean; undo?: boolean; proofs?: KeyProof[] }): Promise<AccountInfo>;
  /** This device leaves the account it is signed in to; its projects of that account go from it, the folders stay. */
  signOut(body?: { keepAgents?: boolean }): Promise<SignedOut>;
  /**
   * On the device that holds the account key: take a device out of the account (`device`: its key). Everything that
   * runs on it goes with it; `keepAgents` is the owner's word that its agents stay.
   */
  removeDevice(body: { device: string; keepAgents?: boolean }): Promise<DeviceRemoved>;
  /** The agents of a device that left (`device`: its name): `keep: true` lets them back in at once, `false` locks them out again. */
  deviceAgents(body: { device: string; keep: boolean }): Promise<DeviceAgents>;
  /** What comes down to this device by itself; a change is taken at once (what it lets through starts coming). */
  downloads(): Promise<Downloads>;
  setDownloads(body: Partial<Downloads>): Promise<Downloads>;
  workspace(): Promise<{ workspace: string }>;
  setWorkspace(body: { workspace: string }): Promise<{ workspace: string }>;
  /** This computer's project folders (src/places.js). */
  places(): Promise<PlacesInfo>;
  /** Add a folder, or set which organizations it serves. */
  setPlace(body: { path: string; orgs: string[] }): Promise<PlacesInfo>;
  removePlace(body: { path: string }): Promise<PlacesInfo>;
  bindFolder(body: { room: string; folder: string }): Promise<RoomSummary>;
  react(body: { room: string; as?: string; target: string; emoji: string; on?: boolean }): Promise<Rec>;
  /** Delete a message for everyone (`POST /api/redact`): your own, or any when you own the project. */
  redact(body: { room: string; target: string; reason?: string }): Promise<Rec>;
  /** Delete a message for me (`POST /api/messages/hide`): gone from this device only; `hidden: false` brings it back. */
  hideMessage(body: { room: string; target: string; hidden?: boolean }): Promise<{ id: string; hidden: boolean }>;
  charter(body: { room: string } & Charter): Promise<unknown>;
  setAgentVia(body: { name: string; via: 'acp' | 'cli' }): Promise<unknown>;
  /**
   * A seat's settings from the bot's profile: a signed `seat` control only the owner's own devices may write; the
   * device hosting the seat applies it and writes back how the seat now runs (the snapshot's seat row follows).
   */
  seatControl(body: { room: string; agent: string; seat: SeatChange }): Promise<Rec>;
  /** The room's cap on Auto: a signed `auto` control (owner's devices only); both fields empty lifts it. */
  autoCap(body: { room: string; auto: AutoLimit }): Promise<Rec>;
  /** The round budget: `rounds` (standing, 0 = default), `extend` (this exchange), `until` (hours), `unlimited`, `reset`. */
  rounds(body: { room: string; action: 'rounds' | 'extend' | 'until' | 'unlimited' | 'reset'; n?: number; hours?: number }): Promise<Rec>;
  /** An agent's posts per human message (0 = no limit). */
  agentLimit(body: { room: string; agent: string; n: number }): Promise<Rec>;
  providers(): Promise<{ providers: Provider[]; presets?: Record<string, ProviderPreset> }>;
  /** Add or change a provider; the token is written, never read back. Without `token`, the held one is kept. */
  setProvider(body: { name: string; baseUrl?: string; token?: string }): Promise<Provider>;
  removeProvider(body: { name: string }): Promise<{ removed: string }>;
  /** First-run setup: what this device has and chose (docs/first-run.md). */
  setup(): Promise<SetupInfo>;
  /** Save a choice: which agent new seats run on ('claude', a provider, null), and whether the flow is finished. */
  saveSetup(body: { agent?: string | null; done?: boolean }): Promise<SetupInfo>;
  /** The Claude login this computer holds, and a login in progress if one is. */
  claude(): Promise<ClaudeStatus & { login: ClaudeLoginState }>;
  /** Start a Claude login: the browser opens; the state is pushed as `claude` events. */
  claudeLogin(): Promise<ClaudeLoginState>;
  /** The code the browser showed, when the login waits for one. */
  claudeLoginCode(body: { code: string }): Promise<ClaudeLoginState>;
  claudeLoginCancel(): Promise<ClaudeLoginState>;
  claudeLogout(): Promise<ClaudeStatus>;
  /** In-app updates (docs/updates.md): where the channel stands, the versions on it, this copy's version. */
  updates(): Promise<UpdatesState>;
  /** Read the channel again. */
  updatesCheck(): Promise<UpdatesState>;
  /** Fetch an installer (the newest pending one without `id`); progress comes as `updates` events. */
  updatesDownload(body: { id?: string | null }): Promise<UpdatesState>;
  /** Download if needed, then the desktop app swaps itself and relaunches. */
  updatesInstall(body: { id?: string | null }): Promise<UpdatesState>;
  /** Where updates come from: a Space link + publisher key, a local folder, or back to the default. */
  updatesChannel(body: { link?: string | null; publisher?: string | null; folder?: string | null; reset?: boolean }): Promise<UpdatesState>;
  /** One release in full, signature included (the release window). */
  updatesRelease(id: string): Promise<ReleaseInfo>;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const qs = (q: Record<string, string | number | null | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** A file shared into a room (room.shareFile): put in a message's `att` to show it there. */
export type SharedFile = { kind: 'file'; hash: string; name: string; path: string; size: number; mime: string; w?: number; h?: number };

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const began = Date.now();
  let res: Response;
  let text: string;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    text = await res.text();
  } finally {
    // an answer that took long is a line of the debug note (debug/stalls.ts)
    pageStalls().request(requestWords(method, path), Date.now() - began);
  }
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const err = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : '';
    throw new ApiError(res.status, err || `${res.status} ${res.statusText}`);
  }
  return data as T;
}

const get = <T>(path: string, q: Record<string, string | number | null | undefined> = {}) => request<T>('GET', `/api/${path}${qs(q)}`);
const post = <T>(path: string, body: unknown) => request<T>('POST', `/api/${path}`, body);

export const httpApi: Api = {
  state: (room, conv) => get('state', { room, conv }),
  rooms: () => get('rooms'),
  log: (q) => get('log', q),
  convs: (room) => get('convs', { room }),
  createConv: (b) => post('convs', b),
  renameConv: (b) => post('convs/rename', b),
  archiveConv: (b) => post('convs/archive', b),
  deleteConv: (b) => post('convs/delete', b),
  setConvRuntime: (b) => post('convs/runtime', b),
  send: (b) => post('send', b),
  upload: async (room, file, name) => {
    const began = Date.now();
    const res = await fetch(`/api/upload${qs({ room, name })}`, { method: 'POST', body: file }).finally(() => pageStalls().request(`POST /api/upload (${Math.round(file.size / 1024)} KB)`, Date.now() - began));
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, String((data as { error?: string }).error ?? res.statusText));
    return data as SharedFile;
  },
  uploadLink: (room, url) => post('upload-link', { room, url }),
  search: (q) => get('search', q),
  activity: (q) => get('activity', q),
  createProject: (b) => post('projects', b),
  pendingProjects: () => get('projects/pending'),
  bindFolder: (b) => post('rooms/folder', b),
  devices: () => get('devices'),
  downloads: async () => (await get<{ downloads: Downloads }>('settings')).downloads,
  setDownloads: async (b) => (await post<{ downloads: Downloads }>('settings', { downloads: b })).downloads,
  workspace: () => get('workspace'),
  setWorkspace: (b) => post('workspace', b),
  places: () => get('places'),
  setPlace: (b) => post('places', b),
  removePlace: (b) => post('places/remove', b),
  react: (b) => post('react', b),
  redact: (b) => post('redact', b),
  hideMessage: (b) => post('messages/hide', b),
  charter: ({ room, text, order, agents }) => post('control', { room, action: 'charter', text, order, agents }),
  renameRoom: ({ room, name }) => post('control', { room, action: 'rename', name }),
  setRoomOrg: (b) => post('rooms/org', b),
  removeRoom: (b) => post('rooms/remove', b),
  proposals: () => get('proposals'),
  proposeDelete: (b) => post('rooms/propose', { ...b, what: 'delete' }),
  answerProposal: (b) => post('proposals/answer', b),
  files: (room) => get('files', { room }),
  fetchFile: (b) => post('fetch', b),
  shareTo: (b) => post('files/share-to', b),
  removeFile: (b) => post('files/remove', b),
  deleteFiles: (b) => post('files/delete', b),
  offerInvitation: (room, conv) => post('login/offer', { room, conv: conv ?? undefined }),
  showDeviceCode: () => post('login/show', {}),
  deviceCode: () => get('login/show'),
  cancelDeviceCode: () => post('login/show/cancel', {}),
  confirmDeviceCode: () => post('login/show/confirm', {}),
  refuseDeviceCode: () => post('login/show/refuse', {}),
  addDevice: (code, wait) => post('login/add', { code, wait }),
  bringDevices: (room) => post('rooms/devices', { room }),
  invitePeer: (b) => post('peers/invite', b),
  addToOrg: (b) => post('peers/add-to-org', b),
  addAgent: (b) => post('agents/add', b),
  agentBack: (b) => post('agents/back', b),
  agentNotice: (b) => post('agents/notice', b),
  agentSigner: (b) => post('agents/signer', b),
  agentStart: (b) => post('agents/start', b),
  claimInvitation: (code) => post('login/claim', { code, wait: false }),
  readLink: (link) => post('link/read', { link }),
  knocks: () => get('login/knocks'),
  stopKnock: (topic) => post('login/stop', { topic }),
  addMember: (b) => post('rooms/add', b),
  allowMember: (b) => post('members/allow', b),
  cancelInvitation: (topic) => post('login/cancel', { topic }),
  removeMember: (b) => post('members/remove', b),
  addBackMember: (b) => post('members/add-back', b),
  hideMember: (b) => post('members/hide', b),
  removedEverywhere: () => get('members/removed-everywhere'),
  people: () => get('people'),
  agents: () => get('agents'),
  agentWhere: (name) => get('agents/where', { name }),
  loginAsks: () => get('login/pending'),
  asks: () => get('asks'),
  answerAsk: (b) => post('asks/answer', b),
  grants: (room) => get('grants', { room }),
  grant: (b) => post('grants', b),
  loginGrant: (topic, wake, agents, back) => post('login/grant', { topic, wake: !!wake, agents: !!agents, back: back !== false }),
  account: () => get('account'),
  movePlan: () => get('account/move/plan'),
  moveAccount: (b) => post('account/move', b),
  moveAnswer: (b) => post('account/move/answer', b),
  keyChange: (b) => post('account/key-change', b),
  signOut: (b) => post('account/signout', b ?? {}),
  removeDevice: (b) => post('devices/remove', b),
  deviceAgents: (b) => post('devices/agents', b),
  loginDeny: (topic) => post('login/deny', { topic }),
  debugNotes: () => get('debug/notes'),
  debugSync: () => get('debug/sync'),
  debugSaveNoteAudio: async (id, blob) => {
    const res = await fetch(`/api/debug/note-audio${qs({ id, type: blob.type || 'audio/webm' })}`, { method: 'POST', body: blob });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || `${res.status} ${res.statusText}`);
    return data as { id: string; file: string; bytes: number };
  },
  debugSaveNote: (b) => post('debug/note', b),
  debugShare: (b) => post('debug/share', b),
  debugFollow: (b) => post('debug/follow', b),
  debugUnfollow: (b) => post('debug/unfollow', b),
  setAgentVia: (b) => post('agents/via', b),
  seatControl: ({ room, agent, seat }) => post('control', { room, action: 'seat', agent, seat }),
  autoCap: ({ room, auto }) => post('control', { room, action: 'auto', auto }),
  rounds: (b) => post('control', b),
  agentLimit: ({ room, agent, n }) => post('control', { room, action: 'limit', agent, n }),
  providers: () => get('providers'),
  setProvider: (b) => post('providers', b),
  removeProvider: (b) => post('providers/remove', b),
  setup: () => get('setup'),
  saveSetup: (b) => post('setup', b),
  claude: () => get('claude'),
  claudeLogin: () => post('claude/login', {}),
  claudeLoginCode: (b) => post('claude/login/code', b),
  claudeLoginCancel: () => post('claude/login/cancel', {}),
  claudeLogout: () => post('claude/logout', {}),
  updates: () => get('updates'),
  updatesCheck: () => post('updates/check', {}),
  updatesDownload: (b) => post('updates/download', b),
  updatesInstall: (b) => post('updates/install', b),
  updatesChannel: (b) => post('updates/channel', b),
  updatesRelease: (id) => get('updates/release', { id }),
};

export const MOCK = import.meta.env?.VITE_MOCK === '1';

let api: Api = httpApi;
/** Swap the implementation (the mock does this at startup; tests may too). */
export function setApi(next: Api) {
  api = next;
}
export function getApi(): Api {
  return api;
}
