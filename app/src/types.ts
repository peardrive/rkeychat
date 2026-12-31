import type { FoldedAsk } from 'pearkit';

/**
 * Shapes from docs/projects-api.md plus the record fields the daemon already emits (src/room.js view()).
 * The contract is fixed; anything not in the document is typed loosely and read defensively.
 */

export type Conversation = {
  conv: string; // 'main' for the default
  title: string; // 'General' for main unless renamed
  created: number; // ms
  archived: boolean;
  runtime: string | null;
  last: { ts: number; name: string; text: string } | null;
  count: number;
  busy: string[]; // seat names with a turn in flight here
  /** Deleted (docs/removing-and-deleting.md): the daemon leaves these out of its lists; set on the answer to a delete. */
  deleted?: boolean;
};

export type ConvSummary = Pick<Conversation, 'conv' | 'title' | 'archived' | 'last' | 'count'>;

/** The signed app note; `home` is the device whose disk holds the folder (projects-home-and-sync.md §1). */
export type AppRecord = {
  app: 'rkeychat';
  role: 'project' | 'chat' | 'contact';
  name: string;
  icon?: string;
  home?: { device: string; name: string } | null;
  /** The organization the project belongs to (round 2): a grouping name signed by the owner. */
  org?: string | null;
  /** The `project` request (its record id) this room answers, when another device asked for it. */
  request?: string | null;
} | null;

/**
 * Where a file stands that is not on this device and that no device now on holds (the daemon's file-holders.js;
 * Guy, 2026-12-30: files no device had said "Not downloaded" and failed at every touch):
 *  - `off`: `devices` hold it and are off.
 *  - `unknown`: no device known to hold it is off, and `devices` have not said yet (not heard from since it was
 *    last held, or on and their list of files has not come).
 *  - `nobody`: every device of the project was asked, and none holds it.
 */
export type FileHeld = { state: 'off' | 'unknown' | 'nobody'; devices?: { name: string; at: number | null }[] };

/** A file shared in a room (`GET /api/files?room=`). `local`: the bytes are on this device. */
export type FileEntry = { hash: string; kind?: 'file'; name: string; path?: string; mime?: string; size?: number; by: string; ts: number; local: boolean; providers: number
  /** The daemon is downloading it right now (its progress comes as `file-progress`). */
  fetching?: boolean;
  /** A picture's size in px, when the daemon read it. */
  w?: number;
  h?: number;
  /** A file of the project's sources folder (no message brought it): its path inside that folder, `x/notes.md`. */
  source?: string;
  /** Not here and it does not come by itself: a touch brings it (see `Attachment.waits`). */
  waits?: boolean;
  /** Not here, and no device that is on holds it: where it stands. Left out when a touch can bring it down. */
  held?: FileHeld;
  /** The mock only. */
  url?: string;
};

/** `GET /api/people`: agents on this device and the people known from owned rooms. */
export type Person = { name: string; role: 'human' | 'agent'; local?: boolean; from?: string };

/** `GET /api/agents`: a seat hosted on this device. */
/** One agent across every project (GET /api/agents/where): `home` is the project it lives in, 'none' for no home, null when not known. */
export type AgentWhere = { name: string; home: string | 'none' | null; device: string | null; local: boolean; rooms: { name: string; topic: string }[] };

export type AgentInfo = {
  name: string;
  bridge: 'claude' | 'hermes' | 'stream';
  via: 'acp' | 'cli' | null;
  dir: string | null;
  ref?: string;
  permissionMode?: PermissionMode;
  model?: string | null;
  provider?: string | null;
  askMinutes?: number | null;
  /** One line: mode, model, where it runs. */
  run?: string;
  rooms: { name: string; topic: string; enrolled: boolean; state: AgentState; busy: boolean }[];
};

/** A device asking to log in or join (`login-ask` push); answered with /api/login/grant|deny. */
export type LoginAsk = { topic: string; device: string; deviceName: string; names: { name: string; role: string }[]; /** A sign-in again: the agents that were locked out with this device when it left the account and that a yes brings back, in the projects they were in. */ comesBack?: string[]; room?: string | null; action: 'room' | 'login'; /** The new device showed its own code and this device scanned or pasted it (docs/how-a-device-signs-in.md). */ scanned?: boolean; at: number; expires?: number; /** The project's topic, its organization and the conversation the invitation was made from. */ roomTopic?: string | null; org?: string | null; conv?: string | null; convTitle?: string | null };

/**
 * An invitation this device used and is waiting on (`GET /api/login/knocks`, `knocks` push). It waits, across
 * restarts, until the owner says yes ('joined') or no ('refused'), or the person presses "Stop asking".
 */
/** A pearcore link in a message, read without using it (`POST /api/link/read`; src/login.js, `Login.describe`). */
export type LinkInfo = {
  /** room: an invitation to a project. device: a new device's sign-in code. login: the old direction. space: any other pearcore space. */
  kind: 'room' | 'device' | 'login' | 'space' | 'unknown';
  /** The space's name, for a space that is not one of rKeyChat's own links. */
  name?: string;
  /** This device made the invitation: the project it is for, until when, and whether it was used. */
  mine?: boolean;
  room?: string | null;
  expires?: number;
  used?: boolean;
  /** This device already knocked with it: how that stands. */
  knock?: { topic: string; status: 'waiting' | 'refused' | 'joined'; reason: string | null; roomName: string | null; org: string | null; from: string | null };
};
export type Knock = { topic: string; action: 'room' | 'login'; status: 'waiting' | 'refused' | 'joined'; reason: string | null; at: number; roomName: string | null; org: string | null; convTitle: string | null; from: string | null; joined: string[] };

/**
 * An invitation (`POST /api/login/offer`): a pearcore:// link for one room, good once, until `expires`, approved by
 * the owner when a device uses it. `topic` names it for cancel, grant and deny. It is the only link or code a person
 * is given (docs/links.md).
 */
export type Invitation = { code: string; topic: string; expires: number; room: string | null; action: 'room' | 'login' };

/**
 * This device's own sign-in code (`POST /api/login/show`, `GET /api/login/show`, `device-code` push), shown on a NEW
 * device: a pearcore:// link and its QR, which a device that holds the account scans or pastes (Account › Add a
 * device). 'waiting': nobody used it yet. 'confirm': an account's device answered (`by`, for `account`): THIS
 * device's person is shown who, and nothing is signed until they say yes (`confirmDeviceCode`) or no
 * (`refuseDeviceCode`). 'asked': they said yes; that device has this device's request and its person has not answered. 'joined': signed in, with the projects that came. 'failed': `reason`.
 * The pushed event never carries the code (docs/how-a-device-signs-in.md).
 */
export type DeviceCode = {
  status: 'none' | 'waiting' | 'confirm' | 'asked' | 'joining' | 'joined' | 'failed';
  code?: string;
  qr?: string;
  topic?: string;
  expires?: number;
  reason?: string | null;
  /** The account that answered, and the device it answered from. Their NAMES are what that device said. */
  account?: string | null;
  by?: string | null;
  /** Public keys, to compare with the other screen: the account key signed the code's one-time number, the device key signed the answer. */
  accountKey?: string | null;
  byKey?: string | null;
  joined?: string[] | null;
  device?: { name: string; ref: string };
};

/**
 * The account's device answered a new device's code (`POST /api/login/add`). `ask`: the new device's request, to say
 * yes or no to (grant / deny with `topic`). `waiting`: the new device has not answered yet; the ask arrives as a
 * `login-ask`. `added`: it was already let in.
 */
export type AddDeviceAnswer = {
  topic: string;
  action: 'device';
  ask?: LoginAsk;
  waiting?: boolean;
  /** The new device heard the answer: its own person is shown who answered and says yes there first. */
  seen?: boolean;
  /** What the new device shows about THIS one (public keys), so the two screens can be compared. */
  self?: { account: string; accountKey: string; device: string; deviceKey: string };
  added?: string;
  rooms?: number;
};

/** A saved debug note (`GET /api/debug/notes` → notes[]): note.json plus where it is. */
export type DebugNoteInfo = { id: string; startedAt?: string; seconds?: number; steps?: number; app?: string; where?: Record<string, unknown>; noAudio?: string; audio?: string | null; dir?: string; from?: string };
export type DebugSpaceInfo = { dir: string; sharelink: string | null; topic?: string | null; count: number; error?: string; /** The other devices whose notes this one follows (fetched whenever they are heard from). */ following?: string[] };
/** Where one of this device's notes stands with its readers (`GET /api/debug/sync` → notes[id]). */
export type DebugNoteSync = { files: number; state: 'local' | 'fetching' | 'fetched'; by: Record<string, { name: string | null; got: number; of: number }> };
/** The notes space as seen from this device: who is on it, who has fetched what (the bubble and the dot). */
export type DebugSyncInfo = { connected: boolean; peers: number; readers: { key: string; name: string | null }[]; notes: Record<string, DebugNoteSync> };

/** An agent's rule in a room's charter. */
export type AgentRule = { role?: string; wake?: 'order' | 'mention' | 'backup'; backupFor?: string | null; tokensPerDay?: number };

/** One of the owner's own devices (`GET /api/devices`); this one first, with `here: true`. */
export type Device = {
  ref: string;
  name: string;
  online: boolean;
  here: boolean;
  /** On the `here` entry: can this device hold a project folder (false on a phone). */
  canHost?: boolean;
  /** Who else runs on that device and is in a project in their own right: its agents. They leave with it. */
  agents?: string[];
  /**
   * It holds the account key: the top of the account's tree. Said only by a daemon that knows (the account key's
   * holder signs a note saying so; docs/moving-the-account-key.md, piece 1). Absent: not known, never "no".
   */
  key?: boolean;
};

/**
 * `GET /api/account`: where this device stands with accounts (docs/how-a-device-signs-in.md, "Leaving an account").
 * `holdsKey`: it holds an account key (it adds and removes devices). `signedIn`: it is a device of an account whose
 * key another device holds. `out`: it left that account, by signing out or by being removed there. `left`: on the
 * device that holds the key, the devices that left and are not back (a name and a date; the way back is a sign-in).
 * `agents`: the agents that run on THIS device in the projects of that account. `here`: in while the device is in
 * (a sign-out asks about them); once it is out, `locked`: out with it until the account says "keep the agents",
 * `kept`: the account said so.
 */
export type AccountInfo = {
  holdsKey: boolean;
  signedIn: boolean;
  name: string | null;
  rooms: number;
  out: { at: number; why: 'signed out' | 'removed'; account: string } | null;
  agents?: { here: string[]; locked: string[]; kept: string[]; rooms: number } | null;
  left: DeviceLeft[];
  /**
   * Moving the account to a new key (docs/moving-the-account-key.md). Every field is absent on a daemon that cannot
   * do it yet, and the page then draws none of it. `canMove`: this device may start a move. `holder`: the device the
   * account key is on, when that is known. `move`: a move that was made, and where everything stands with it.
   * `changes`: OTHER people's accounts that moved to a new key, held back here until this person decides.
   * `before`: this device was in an account and its key file is gone; what is still on it. `found`: after it signed
   * in again, what it found on its own disk.
   */
  canMove?: boolean;
  holder?: { name: string; here: boolean; online: boolean } | null;
  move?: KeyMove | null;
  changes?: KeyChange[];
  /** `folders`: null when this device cannot count them (which folder held which project was in the file it lost). */
  before?: { at: number; device: string; folders: number | null; records: number } | null;
  found?: FoundHere | null;
  /**
   * Agents (2026-12-12; drawn on the fake daemon's practice scenes, absent on a daemon that does not say).
   * `agentsFound`: on a computer that forgot its agents, the ones whose keys are still in their folders, and how
   * each stands on its way back. `agentNotices`: on the device that holds the account key, the agents another
   * device of the account signed in by itself, each with its undo. `signers`: the account's computers that may
   * sign their own agents in, which the account key can stop.
   */
  agentsFound?: AgentsFound | null;
  agentNotices?: AgentNotice[];
  signers?: AgentSigner[];
};
/**
 * An agent whose key is in a folder on this computer. `found`: seen, nothing done yet. `waiting`: this computer may
 * not sign agents in yet (`AgentsFound.waitsFor` gives it that right once). `signing`: being signed in. `back`: in
 * its project again, under the key it had. `out`: taken out again here (the undo), until "Bring back". `barred`:
 * the account key took it out; only that device lets it in again. `unmatched`: no project of this account knows the
 * key, so nothing is done with it and the file stays as it is.
 */
export type FoundAgent = { name: string; folder: string; project: string | null; state: 'found' | 'waiting' | 'signing' | 'back' | 'out' | 'barred' | 'unmatched' };
/** `waitsFor`: the device that holds the account key, when this computer still waits for the right to sign its agents in. */
export type AgentsFound = { agents: FoundAgent[]; waitsFor: string | null };
/**
 * Told to the device that holds the account key: `by` (a device of the account) signed `agent` into `project`.
 * `in`: it is in. `out`: this device undid it, and `by` cannot sign it in again until "Allow again".
 */
export type AgentNotice = { id: string; agent: string; project: string; by: string; at: number; state: 'in' | 'out'; seen?: boolean };
/** A computer of the account and whether it may sign its own agents into the projects it is in. */
export type AgentSigner = { device: string; may: boolean; agents: number };
/**
 * Why nobody answers in a project, when nobody does (`RoomSnapshot.silence`; null or absent: an agent answers, or
 * the daemon does not say). The conversation says it above the field with the one thing to do about it.
 *   none        no agent in this project
 *   forgotten   its key is in the project's folder on this computer, which no longer runs it
 *   away        it runs on `device`, which is off (`seen`: when it was last on)
 *   waiting     `device` has signed it in and waits, once, for `holder` (the account key) to see that computer
 *   signed-out  the service it thinks with (`service`: "Claude") is signed out on `device`
 *   stopped     it stopped on `device` with `error`
 *   out         the account key took it out (`device`: the device that holds that key); only there is it let in again
 * `here`: `device` is this one, so the fix is one press away.
 */
export type Silence = {
  why: 'none' | 'starting' | 'forgotten' | 'away' | 'waiting' | 'signed-out' | 'stopped' | 'out';
  agent?: string;
  device?: string | null;
  here?: boolean;
  /** `starting`: the computer that starts the agent is on (false: it starts when that computer is on again). */
  on?: boolean;
  seen?: number | null;
  holder?: string;
  service?: string;
  error?: string;
};
/** What a person did to know a new account key is their friend's. Only `code` proves the KEY; the rest prove the person. */
export type KeyProof = 'code' | 'call' | 'person' | 'channel';
/** One of the account's other devices after a move: it followed, is asked, was off, or said "it was not me". */
export type MoveDevice = { name: string; online: boolean; state: 'moved' | 'asked' | 'away' | 'refused'; agents?: string[] };
/**
 * A move of the account to a new key. `to`: the device the new key was made on. `from`: the device whose key is
 * retired. `code`: the new key's short code, the thing every other device and person compares. `here`: this device
 * made the move, is asked about it, followed it, or said "it was not me". Keys are named by their start only.
 */
export type KeyMove = {
  at: number;
  to: string;
  from: string;
  oldKey: string;
  newKey: string;
  code: string;
  here: 'made' | 'asked' | 'followed' | 'refused';
  devices: MoveDevice[];
  people: { name: string; state: 'waiting' | 'allowed' | 'refused'; proofs?: KeyProof[] }[];
  /** `left`: on the device that made the move, projects it has not reached (it was stopped part way): made again, the move takes them. */
  projects: { owned: number; guest: number; conversations?: number; files?: number; left?: number };
};
/** `GET /api/account/move/plan`: what a move would carry, read before anything is written. */
export type MovePlan = {
  holder: { name: string; key: string; online: boolean; seen: number | null };
  /** Projects this account owns, and the conversations and files in them: all carried, none copied or lost. */
  owned: number;
  conversations: number;
  files: number;
  /** Projects other people own that this account is in. */
  guest: number;
  /**
   * The new key as this device would hold it, and its short code. It is made for this look and kept in memory
   * only, so the person sees the key before they say yes to it; it is written and announced at the yes, and thrown
   * away if the move is left. Empty when the key will be made on another device.
   */
  newKey: string;
  code: string;
  people: string[];
  devices: { name: string; online: boolean; here?: boolean; agents?: string[] }[];
  /** The agents: `here` come at once, `wait` come with their device's yes, `fresh` had their key in the lost file. */
  agents: { here: string[]; wait: string[]; fresh: string[] };
};
/** Another person's account that moved to a new key: held back here until allowed, with what was checked. */
export type KeyChange = {
  who: string;
  at: number;
  device: string;
  oldKey: string;
  newKey: string;
  code: string;
  rooms: number;
  state: 'held' | 'allowed' | 'refused';
  proofs?: KeyProof[];
};
/** What a device that signed in again found on its own disk: folders matched to projects, files checked by hash. */
export type FoundHere = {
  state: 'checking' | 'done';
  projects: { name: string; folder: string | null; files: number; here: number; checked: boolean }[];
  missingBytes: number;
  /** Where the old database was moved to: kept, never deleted. */
  aside: string;
};
/**
 * A device that left the account. `locked`: its agents, out with it. `kept`: the ones the owner let stay.
 * `asked`: it signed out asking to keep its agents and has no answer yet.
 */
export type DeviceLeft = { name: string; at: number; why: 'signed out' | 'removed'; locked?: string[]; kept?: string[]; asked?: boolean };
/** `POST /api/devices/remove`: what went (`agents`: locked out with it), and the agents the owner said to keep. */
export type DeviceRemoved = { removed: string; rooms: number; why: string; agents: string[]; stays: { name: string; rooms: string[] }[] };
/**
 * `POST /api/account/signout`: the projects taken off this device; `kept`: the ones held, closed, for the agents
 * that run here (`agents`), until the account answers. `asked`: the account was asked to keep them.
 */
export type SignedOut = { signedOut: true; account: string; left: string[]; kept: string[]; told: number; agents?: string[]; asked?: boolean };
/** `POST /api/devices/agents`: the agents of a device that left, let back in (`kept`) or locked out again (`locked`). */
export type DeviceAgents = { device: string; kept?: { name: string; rooms: string[] }[]; locked?: string[] };

/** `POST /api/projects` when another device is asked to create the project. */
export type PendingProject = { pending: true; asked: string; via: string; id: string; online: boolean };

/** `GET /api/projects/pending`: a project this device asked another device for, not yet seen to arrive. */
export type PendingRequest = { id: string; name: string; asked: string; home: string | null; via: string; ts: number; online: boolean };

/** Claude Code's permission modes a seat may run in; `bypassPermissions` is never one (the daemon refuses it). */
export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto';
/**
 * The room's round budget (src/turns.js): `rounds` is the standing number a human message resets to, `limit` the
 * current exchange's (extend tops it up), `remaining` what is left of it (null when open), `until`/`unlimited`
 * the open states, and per agent the pauses, post limits and posts so far.
 */
export type Budget = {
  paused: boolean;
  unlimited: boolean;
  until: number | null;
  /** Missing from a daemon older than 2026-11-23. */
  rounds?: number;
  limit: number;
  used?: number;
  remaining: number | null;
  agents: { paused: string[]; limits: Record<string, number>; posts: Record<string, number> };
};

/** How long Auto may run: so many minutes, so many turns; null is no limit. A room's cap has the same shape. */
export type AutoLimit = { minutes: number | null; turns: number | null };
/** A seat's Auto grant as its host reports it: the limit, since when, turns used, and the mode it goes back to. */
export type AutoGrant = AutoLimit & { since?: number; used?: number; back?: PermissionMode };
export type Seat = {
  name: string;
  bridge: 'claude' | 'hermes' | 'stream';
  via: 'acp' | 'cli' | null;
  dir: string | null;
  /** The bot's settings (claude seats only), changed from its profile. */
  permissionMode?: PermissionMode;
  /** In Auto: the grant (null = no limit, runs until switched); otherwise null. */
  auto?: AutoGrant | null;
  /** null: the login's own default model. */
  model?: string | null;
  /** null: this computer's Claude login; else a provider named in `GET /api/providers`. */
  provider?: string | null;
  /** null: the device default. */
  askMinutes?: number | null;
  /** The providers the seat's host has (names, and whether a key is held); the token never travels. */
  providers?: { name: string; hasToken: boolean }[];
  /** Hosted on another device; what we know is what its host last wrote in a `seat` control. */
  remote?: boolean;
};

/** A `seat` control's payload: what one of the owner's devices asks for, or (`applied`) how the host says it runs. */
export type SeatChange = Partial<Pick<Seat, 'permissionMode' | 'auto' | 'model' | 'provider' | 'askMinutes' | 'via' | 'dir' | 'providers'>> & { applied?: boolean; /** The host's first word on an agent in this project: the conversation's one small line, "@name joined · Auto". */ arrived?: boolean };

/** `GET /api/providers`: where a seat's model is bought when not from the login. The token is never sent. */
export type Provider = { name: string; baseUrl: string | null; hasToken: boolean; /** The preset it matches (ppq, openrouter, llamacpp) or null for one of the person's own. */ preset?: string | null; label?: string; /** A seat can run on it now: a key is held, or the preset needs none. */ ready?: boolean };
/** A provider the setup flow offers by name (`GET /api/providers` → `presets`). */
export type ProviderPreset = { label: string; baseUrl: string; key: 'required' | 'none'; keyUrl?: string; blurb?: string };

/** The Claude login this computer holds, as the Claude CLI reports it; `available: false` on a phone. */
export type ClaudeStatus = { loggedIn: boolean; available?: boolean; method?: string | null; email?: string | null; plan?: string | null; expires?: string | null; error?: string };
/** A login in progress (`POST /api/claude/login`; pushed as `claude`). */
export type ClaudeLoginState = { running: boolean; url: string | null; waitingForCode: boolean; error: string | null; done: boolean };

/** `GET /api/setup`: what this device has, so the shell knows which first-run step is left. */
export type SetupInfo = {
  name: string | null;
  device: string;
  canHost: boolean;
  claude: ClaudeStatus;
  providers: Provider[];
  presets: Record<string, ProviderPreset>;
  /** The device's choice for new seats: 'claude' (the login), a provider's name, or null (nothing chosen). */
  agent: string | null;
  /** An agent can run now: the chosen provider is ready, or the login is held. */
  connected: boolean;
  workspace: string;
  workspaceSet: boolean;
  /** The first-run flow was finished or skipped. */
  done: boolean;
};

export type ProjectInfo = { folder: string | null; app: AppRecord; seats: Seat[] };

export type RoomSummary = {
  name: string;
  topic: string;
  owner: boolean;
  admitted: boolean;
  folder: string | null;
  app: AppRecord;
  convs: ConvSummary[];
  unread?: number;
  /** This device's human key is one of the owner's own (the phone included). */
  ownerDevice?: boolean;
  /** The owner deleted this space: this copy can be read, not written. */
  closed?: ClosedBy | null;
};

/** Who deleted a space, from which device, when. */
export type ClosedBy = { by: string; device?: string | null; ts: number };

/**
 * One of the owner's devices asked the device that holds the space to delete it (and, with `files`, the project's
 * folder there). `mine`: this device asked; `canApprove`: this device holds the space. `folder`: the folder here,
 * when this device can approve.
 */
export type Proposal = { id: string; topic: string; room: string; what: 'delete'; files: boolean; by: string; device?: string | null; ts: number; mine: boolean; canApprove: boolean; folder?: string | null; home?: string | null };

/** What removing a room answered: `trashed` is where its folder went, `folderError` why it stayed. */
export type RemoveResult = { removed: boolean; topic: string; seats?: string[]; folder?: string | null; everyone?: boolean; trashed?: string | null; folderError?: string | null };

export type Attachment = {
  hash: string;
  kind?: 'file';
  name?: string;
  path?: string;
  mime?: string;
  size?: number;
  ms?: number;
  peaks?: number[];
  /** A picture's size in px (the daemon reads it when the file is shared). */
  w?: number;
  h?: number;
  /**
   * Not on this device, and it does not come by itself (this device's rule keeps it for a touch, or it was taken
   * off this device): the page says "Not downloaded", and a touch brings it.
   */
  waits?: boolean;
  /** The mock only: where the bytes are, when not on the daemon. */
  url?: string;
};

/**
 * What comes down to this device by itself (`GET /api/settings`, `downloads`): everything, files up to `most`
 * bytes (a bigger one waits for a touch), or only what is touched.
 */
export type Downloads = { mode: 'all' | 'size' | 'touch'; most: number };

/** A record as the daemon's view() hands it to the page (msg, activity, control…). */
export type Rec = {
  id: string;
  kind: 'msg' | 'activity' | 'control' | 'react' | 'redact' | 'invite' | string;
  ts: number;
  name: string; // display name of the author
  author?: string; // key ref
  device?: string;
  human?: boolean;
  text: string;
  re?: string[];
  conv?: string;
  att?: Attachment[];
  via?: string;
  redacted?: { by: string; ts: number };
  /** Deleted for me: gone from this device's conversation only (POST /api/messages/hide). */
  hidden?: boolean;
  action?: string;
  /** budget controls: rounds / extend / limit take `n`; until carries the time */
  n?: number;
  until?: number;
  mentions?: string[];
  /** An `ask` (an agent asking a person for a permission): the tool, what it would do, the whole input, when it lapses. */
  tool?: string;
  what?: string;
  input?: string;
  options?: { id: string; kind: string; name?: string }[];
  expires?: number;
  /** An ask's standing yes ("Allow for this project"): the rule it would grant and how the card words it. A `grant`
   * control's rule, with `revoke` when it withdraws one. */
  rule?: string;
  ruleLabel?: string;
  revoke?: boolean;
  /** An `answer` control: which ask, and the choice (allow_once | allow_always | reject_once | reject_always). */
  ask?: string;
  choice?: string;
  /** A `seat` control: which seat, and the settings asked for or applied. */
  agent?: string;
  seat?: SeatChange;
  /** An `auto` control: the room's cap on Auto grants (both null lifts it). */
  auto?: AutoLimit;
  /** Local only: an optimistic send that the daemon has not confirmed yet. */
  pending?: boolean;
  /** Local only (a `fold` record the shell makes): the asks of one stretch of work, folded into one block. */
  fold?: { asks: FoldedAsk[]; steps: number; items?: { id: string; kind: 'step' | 'ask' | 'note'; text: string; status?: FoldedAsk['status']; by?: string | null }[]; live?: string | null };
};

/** One thing the owner let a project's agents do without asking (`GET /api/grants`). */
export type Grant = { rule: string; label: string; by: string; ts: number; from: 'ask' | 'settings' };
/** `GET /api/grants`: the project's folder, the folder beside it (readable by the preset), and the grants. */
export type GrantsInfo = { folder: string | null; beside: string | null; home?: string; grants: Grant[]; owner: boolean };

/** `GET /api/asks`: an open ask, with its room. */
export type OpenAsk = Rec & { topic: string; room: string; tool: string; what: string; expires: number };

export type Participant = {
  name: string;
  role: 'human' | 'agent';
  ref?: string;
  status?: string;
  local?: boolean;
  online?: boolean;
  state?: string;
  busy?: boolean;
  devices?: string[];
};

export type Member = { name: string; device?: string; ref?: string; scope?: string[]; status?: string; depth?: number };

/**
 * Somebody who is no longer in a room (docs/removing-and-deleting.md, "People"): the owner removed them
 * (`removed`: the owner adds them back, at any moment), they left (`left`: they are invited again), or a key of
 * theirs was marked stolen (`compromised`: new keys, a new invitation). `hidden`: taken off this device's list.
 */
export type Gone = { name: string; role: 'human' | 'agent'; ref?: string; how: 'removed' | 'left' | 'compromised'; at: number; hidden?: boolean; everywhere?: boolean };

/** A person removed from every project of the owner: a name, a date and the projects, never a key. */
export type RemovedEverywhere = { name: string; at: number; rooms: string[] };

/** What the daemon answers when the owner adds somebody back. `older`: devices that will not follow it until they update. */
export type AddedBack = { back: string; rooms: string[]; everywhere: boolean; devices?: string[]; older?: string[] };

export type Charter = { text: string; order: string[]; agents: Record<string, AgentRule> };

/** Reactions as the daemon keeps them: { msgId: { emoji: [names] } }. */
export type Reactions = Record<string, Record<string, string[]>>;

export type RoomSnapshot = {
  name: string;
  topic: string;
  /** This device holds the room's root key. */
  owner: boolean;
  /** This device's human key is one of the owner's own (the phone included): it may answer an agent's ask. */
  ownerDevice?: boolean;
  root?: string | null;
  /** The owner deleted this space (a member's copy stays, read-only). */
  closed?: ClosedBy | null;
  admitted: boolean;
  participants: Participant[];
  members: Member[];
  /** Who is no longer here, newest first. */
  gone?: Gone[];
  /** Devices in this room that run older rules: they will not follow an Add back until they update (owner only). */
  olderDevices?: string[];
  /** The people let in by an invitation, and whether the owner lets each wake the agents. */
  guests?: Record<string, { wake: boolean }>;
  /** Whether this device's person may wake the agents (false only for a guest the owner has not allowed). */
  canWake?: boolean;
  /** This device met a kind of member statement it does not know: it is behind and should update. */
  newerRules?: string | null;
  reactions: Reactions;
  charter: Charter;
  style?: unknown;
  budget?: Budget | null;
  spend?: unknown;
  connections?: unknown;
  log: Rec[];
  hasOlder: boolean;
  /** The steps of this conversation over the page (newest 300): what an agent did while this page was away. */
  activity?: Rec[];
  // projects branch
  convs: Conversation[];
  folder: string | null;
  app: AppRecord;
  seats: Seat[];
  /** The most Auto any seat gets in this room, or null. */
  autoCap?: AutoLimit | null;
  /** Why nobody answers here, when nobody does. Absent on a daemon that does not say. */
  silence?: Silence | null;
};

export type DeviceInfo = {
  name: string;
  ref: string;
  root: string | null;
  participants: { name: string; role: 'human' | 'agent'; ref: string; bridge?: string }[];
  /** True when the daemon runs inside the desktop app (window.rkc is the folder picker then). */
  desktop?: boolean;
  /** False on a phone: projects must be homed on one of the owner's computers. */
  canHost?: boolean;
  /** The running copy: version, build, commit, where it runs from. */
  version?: RunningVersion;
};

export type StateResponse = {
  device: DeviceInfo;
  rooms: RoomSummary[];
  canTranscribe?: boolean;
  current: RoomSnapshot | null;
};

export type LogPage = { log: Rec[]; hasOlder: boolean; hasNewer?: boolean };

export type SearchHit = { id: string; ts: number; name: string; snippet: string; topic?: string; room?: string; conv?: string };

export type AgentState = 'idle' | 'thinking' | 'waiting' | 'error' | 'offline';

/* ───────────── push events (SSE) ───────────── */

export type Events = {
  record: { topic: string; rec: Rec; budget?: Budget | null };
  convs: { topic: string; convs: Conversation[] };
  room: RoomSnapshot;
  rooms: RoomSummary[];
  participants: { topic: string; participants: Participant[] };
  activity: { topic: string; rec: Rec };
  /** The whole room's reactions map after a react record (the daemon does not re-push `room` for it). */
  reactions: { topic: string; reactions: Reactions };
  'login-ask': LoginAsk;
  /** This device's own sign-in code changed state (never the code itself). */
  'device-code': DeviceCode;
  account: AccountInfo;
  knocks: { knocks: Knock[]; asking: LoginAsk[] };
  'agent-state': { topic: string; name: string; conv: string; state: AgentState };
  'agent-error': { topic: string; name: string; conv?: string; error: string };
  /** A Claude login in progress changed (the URL is known, a code is wanted, it finished). */
  claude: ClaudeLoginState;
  /** The device's setup changed (a choice saved, the flow finished). */
  setup: SetupInfo;
  /** The update channel moved: a version arrived, a download progressed, the swap began. */
  updates: UpdatesState;
  /** Records came into a room in a catch-up batch (after a reconnect or a restart): its threads are to be loaded again. */
  resync: { topic: string; added: number };
  /** The open proposals changed (one was made, settled, or its space was deleted). */
  proposals: Proposal[];
  /** A shared file is coming down to this device: 0 to 100, then once more with `done` when it is here. */
  'file-progress': { topic: string; hash: string; percent: number; done?: boolean };
  /** A file was taken off this device (its bytes stay with whoever else has them). */
  'file-removed': { topic: string; hash: string };
  /** A message was deleted (redacted) here or on another device: emptied wherever a page holds it. */
  redact: { topic: string; id: string; by: string; ts: number };
  /** The room's list of files changed with no message to say so (a file saved in the project's sources folder). */
  files: { topic: string };
};

export type EventName = keyof Events;

/* ───────────── in-app updates (docs/updates.md; pearkit/updates) ───────────── */

/** What the running copy says about itself (src/version.js). */
// mark: a test build (`npm start`) names its branch and commit; practice: the practice profile it opened, if any
export type RunningVersion = { version: string; build: string | null; commit: string | null; from: string; source: boolean; desktop: boolean; mark?: string | null; practice?: string | null };

export type UpdateVersionInfo = { id: string; version: string; build: string; at: number; size: number | null; notes: string; file: string };

export type UpdateJob = { state: 'idle' | 'downloading' | 'ready' | 'installing' | 'error'; id?: string; version?: string; path?: string; progress?: number | null; error?: string };

export type UpdatesStatus = 'starting' | 'no-channel' | 'connecting' | 'up-to-date' | 'available' | 'downloading' | 'installing' | 'none-posted';

/** `GET /api/updates`: pearkit's UpdateChannel state plus what rKeyChat adds (the app name, the running copy, the channel's whereabouts). */
export type UpdatesState = {
  app: string;
  appName: string;
  running: RunningVersion;
  platform: { os: string; arch: string } | null;
  status: UpdatesStatus;
  latest: UpdateVersionInfo | null;
  available: boolean;
  behind: number;
  progress: number | null;
  error: string | null;
  canInstall: boolean;
  versions: UpdateVersionInfo[];
  pending: UpdateVersionInfo[];
  job: UpdateJob;
  channel: { name?: string; publisher: string; link: string; folder?: string | null; connected: boolean; isDefault: boolean; publisherIsMe: boolean; peers?: number | null };
  rejected: number;
  checkedAt: number | null;
  refused: { version: string; reason: string } | null;
  /** A phone: no desktop build to update. */
  phone: boolean;
};

/** One release in full (`GET /api/updates/release?id=`): the signed record as published. */
export type ReleaseInfo = { app: string; channel: string; version: string; build: string; commit?: string; os: string; arch: string; ext: string; file: string; size: number; sha256: string; notes?: string; publishedAt: string; publisher: string; sig?: string; verified: boolean; signedBy: string };

/** A folder on a computer that projects may live in, and the organizations it serves (Settings → Project folders). */
export type Place = { path: string; orgs: string[]; exists?: boolean; learned?: boolean };
/** This computer's project folders: the default (`workspace`, chosen by a person or not yet) and the others. */
/** `learned`: the folders each organization's projects already live in on this device (the daemon's learnedPlaces). */
export type PlacesInfo = { workspace: string; chosen: boolean; places: Place[]; learned?: Place[] };
