/**
 * In-memory daemon for `npm run dev:mock` (VITE_MOCK=1): two projects, one chat, a few conversations with
 * messages, one agent mid-turn. Simulated latency; a reply arrives a few seconds after each send.
 */
import { ApiError, type Api } from '../api';
import { openProposal } from '../proposals/registry';
import { currentScene } from './scene';
import type { EventHandlers, EventSink } from '../events';
import type { AccountInfo, KeyMove, MovePlan, Gone, Grant, AgentRule, AutoLimit, Budget, ClosedBy, DeviceCode, Knock, LoginAsk, Proposal, ClaudeLoginState, ClaudeStatus, Conversation, DebugNoteSync, Device, Downloads, EventName, OpenAsk, Events, FileEntry, PendingRequest, Provider, ProviderPreset, Rec, ReleaseInfo, RoomSnapshot, FoundAgent, Silence, RoomSummary, Seat, SetupInfo, StateResponse, UpdateJob, UpdateVersionInfo, UpdatesState } from '../types';

const LATENCY = 180;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let seq = 100;
const hex = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0') + Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
const id = () => `m${(seq++).toString(16).padStart(6, '0')}${hex().slice(0, 10)}`;

type MockRoom = {
  name: string;
  topic: string;
  folder: string | null;
  app: RoomSummary['app'];
  seats: Seat[];
  charter: { text: string; order: string[]; agents: Record<string, AgentRule> };
  org: string | null;
  files: FileEntry[];
  convs: Map<string, Conversation>;
  log: Rec[];
  reactions: Record<string, Record<string, string[]>>;
  participants: { name: string; role: 'human' | 'agent'; online: boolean; local: boolean; status?: string }[];
  /** Who is no longer here (removed by the owner, or left). */
  gone: Gone[];
  autoCap?: AutoLimit | null;
  budget?: Budget;
  /** false: somebody else's space (this device is a member of it). */
  mine?: boolean;
  /** Its owner deleted it: this copy is read-only. */
  closed?: ClosedBy | null;
  /** Why nobody answers here (the agents scenes): said in the snapshot, and nothing answers while it stands. */
  silence?: Silence | null;
};

const QUERY = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
/** ?holder=0: this device is one of the owner's but does not hold the spaces (a phone): it can only propose deleting one. */
const HOLDER = QUERY.get('holder') !== '0';
/** The conversations a list shows: a deleted one is in none. */
const liveConvs = (r: MockRoom) => [...r.convs.values()].filter((c) => !c.deleted);

const freshBudget = (): Budget => ({ paused: false, unlimited: false, until: null, rounds: 3, limit: 3, remaining: 3, agents: { paused: [], limits: {}, posts: {} } });

const mockGrants = new Map<string, Grant[]>();
const ME = 'guy';
/**
 * The practice scene (mock/scene.ts; Account, "Practice scenes"): the sides of moving an account to a new key.
 * Each scene is this page as ONE device of the story: the phone that takes the key, another device of the account,
 * a friend, the computer that lost the key.
 */
const SCENE = currentScene();
// the key is lost and this device (the phone) moves the account; 'cut': the same, and the move stops part way
const LOST_SCENE = SCENE === 'lost' || SCENE === 'cut';
const LOST_MAC = 'MacBook Pro 6';
// the agents (scenes 5 to 7): the computer that came back signs its agents in; the phone is told; nobody answers
const AGENT_SCENE = SCENE === 'agents' || SCENE === 'told' || SCENE === 'silent';
const DEVICE = LOST_SCENE || SCENE === 'told' ? 'Guy phone' : SCENE === 'sibling' ? 'mac-mini' : SCENE === 'macbook' || SCENE === 'agents' ? LOST_MAC : 'studio';
const HERE = 'rkey:studio';
// A touch device plays the phone: it cannot hold a project folder.
const TOUCH = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const lostMac: Device = { ref: 'ed25519:71f3a8c02d6e41aa', name: LOST_MAC, online: false, here: false, key: true };
const thePhone: Device = { ref: 'ed25519:5be2c7a1904f77c1', name: 'Guy phone', online: true, here: false };
const theMini: Device = { ref: 'ed25519:0d93e1b7a6c25f08', name: 'mac-mini', online: true, here: false, agents: ['kimi-mini'] };
// the computer called zorin runs two agents that are in a project in their own right
const theZorin: Device = { ref: 'rkey:zorin', name: 'zorin', online: false, here: false, agents: ['claude-zorin', 'kimi-zorin'] };
const DEVICES: Device[] =
  LOST_SCENE
    ? [{ ...thePhone, ref: HERE, here: true, canHost: false }, lostMac, theMini, theZorin]
    : SCENE === 'sibling'
      ? [{ ...theMini, ref: HERE, here: true, canHost: true }, lostMac, thePhone, theZorin]
      : SCENE === 'macbook'
        ? // alone until it is signed in again; the rest of the account comes with the yes
          [{ ref: HERE, name: LOST_MAC, online: true, here: true, canHost: true }]
        : SCENE === 'agents'
          ? // signed in again, under a new key of its own; the phone holds the account key
            [{ ref: HERE, name: LOST_MAC, online: true, here: true, canHost: true }, { ...thePhone, key: true }, theMini, theZorin]
          : SCENE === 'told'
            ? [{ ...thePhone, ref: HERE, here: true, canHost: false, key: true }, { ref: lostMac.ref, name: LOST_MAC, online: true, here: false, agents: ['peardrive', 'pearcast', 'house-manager'] }, theMini, theZorin]
        : [
            { ref: HERE, name: DEVICE, online: true, here: true, canHost: !TOUCH, key: true },
            { ref: 'rkey:macbook', name: 'macbook', online: true, here: false, agents: ['house-manager', 'library'] },
            theZorin,
          ];
let workspace = '/Users/me/rKeyChat';
let workspaceChosen = false;
let places: { path: string; orgs: string[]; exists?: boolean }[] = [{ path: '/Users/me/Anjou', orgs: ['Anjou'], exists: true }];
/** The folders each organization's projects already live in (the daemon's learnedPlaces, simplified): their parents. */
function learned(): { path: string; orgs: string[]; learned: true }[] {
  const out: { path: string; orgs: string[]; learned: true }[] = [];
  for (const r of rooms.values()) {
    const org = r.app?.org;
    if (!org || !r.folder) continue;
    const parent = r.folder.replace(/\/[^/]+\/?$/, '');
    if (parent && !out.some((p) => p.path === parent && p.orgs.includes(org))) out.push({ path: parent, orgs: [org], learned: true });
  }
  return out;
}
// projects asked of other devices: answered when a room's app note names the request
const requests: PendingRequest[] = [];
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';

const now = Date.now();
const min = (n: number) => now - n * 60_000;

/** Who writes as an agent. The agents scenes name each project's agent after its project; an agent added on the page joins. */
const AGENT_NAMES = new Set(['rkeychat', 'claude', 'hermes', 'pearcast-agent', 'peardrive', 'pearcast', 'house-manager', 'lessons']);
function msg(name: string, text: string, ts: number, conv: string, extra: Partial<Rec> = {}): Rec {
  return { id: id(), kind: 'msg', ts, name, human: !AGENT_NAMES.has(name), text, conv, re: [], ...extra };
}
function act(name: string, text: string, ts: number, conv: string): Rec {
  return { id: id(), kind: 'activity', ts, name, human: false, text, conv };
}

function room(opts: { name: string; folder: string | null; org?: string | null; home?: { device: string; name: string } | null; seats: Seat[]; charter: string; convs: { conv: string; title: string; archived?: boolean; runtime?: string | null; created: number }[]; log: Rec[] }): MockRoom {
  const convs = new Map<string, Conversation>();
  for (const c of opts.convs) convs.set(c.conv, { conv: c.conv, title: c.title, created: c.created, archived: !!c.archived, runtime: c.runtime ?? null, last: null, count: 0, busy: [] });
  const r: MockRoom = {
    name: opts.name,
    topic: hex() + hex() + hex() + hex(),
    folder: opts.folder,
    app: { app: 'rkeychat', role: opts.folder || opts.home ? 'project' : 'chat', name: opts.name, org: opts.org ?? null, home: opts.home === undefined ? (opts.folder ? { device: HERE, name: DEVICE } : null) : opts.home },
    org: opts.org ?? null,
    files: [],
    seats: opts.seats,
    charter: { text: opts.charter, order: opts.seats.map((s) => s.name), agents: Object.fromEntries(opts.seats.map((s) => [s.name, { role: 'Keeps the design system honest.', wake: 'order' as const, tokensPerDay: 200000 }])) },
    convs,
    log: opts.log.sort((a, b) => a.ts - b.ts),
    reactions: {},
    participants: [
      { name: ME, role: 'human', online: true, local: true },
      { name: 'jeffrey', role: 'human', online: false, local: false },
      ...opts.seats.map((s) => ({ name: s.name, role: 'agent' as const, online: true, local: true })),
    ],
    // one the owner removed, one who left, one already taken off the list
    gone: [
      { name: 'amir', role: 'human', how: 'removed', at: Date.now() - 2 * 86_400_000 },
      { name: 'sam', role: 'human', how: 'left', at: Date.now() - 9 * 86_400_000 },
      { name: 'old-laptop-bot', role: 'agent', how: 'removed', at: Date.now() - 40 * 86_400_000, hidden: true },
    ],
  };
  refreshConvs(r);
  return r;
}

function refreshConvs(r: MockRoom) {
  for (const c of r.convs.values()) {
    const msgs = r.log.filter((x) => x.kind === 'msg' && (x.conv ?? 'main') === c.conv && !x.redacted);
    const last = msgs[msgs.length - 1];
    c.last = last ? { ts: last.ts, name: last.name, text: last.text } : null;
    c.count = msgs.length;
  }
}

const peardrive = room({
  name: 'PearDrive',
  org: 'Anjou',
  folder: '/Users/me/Anjou/peardrive',
  seats: [{ name: 'rkeychat', bridge: 'claude', via: 'acp', dir: '/Users/me/Anjou/peardrive', permissionMode: 'acceptEdits', model: null, provider: null, askMinutes: null, providers: [{ name: 'ppq', hasToken: true }] }],
  charter:
    'PearDrive is the file sharing app on pearcore. Keep the design system (pear-ui/system) as the source of truth; prefer PearKit components over new markup. Ask before touching the sync engine.',
  convs: [
    { conv: 'main', title: 'General', created: min(5000) },
    { conv: 'a1b2c3d4e5f60718', title: 'Redesign the share row', created: min(300), runtime: 'acp' },
    { conv: 'b2c3d4e5f6071829', title: 'Why does sync stall on Zorin?', created: min(140) },
    { conv: 'c3d4e5f607182930', title: 'Old: icon export script', created: min(9000), archived: true },
    { conv: 'e5f60718293a4b5c', title: 'The long one', created: min(2000) },
  ],
  log: [
    msg(ME, 'Project is up. @rkeychat you are on PearDrive now.', min(4990), 'main'),
    // its agent arriving, as the one small line: "@rkeychat joined · Edits"
    { id: 'arrived000000000001', kind: 'control', action: 'seat', ts: min(4989), name: ME, device: DEVICE, human: true, text: '', conv: 'main', agent: 'rkeychat', seat: { applied: true, arrived: true, permissionMode: 'acceptEdits', via: 'acp', dir: '/Users/me/Anjou/peardrive' } },
    msg('rkeychat', 'Reading the folder. 212 files, the shell is in `src/renderer`, tests under `test/`. Ready.', min(4988), 'main'),
    // the seat asking for a permission its tool list does not settle: open, nine minutes left
    { id: 'ask0000000000000001', kind: 'ask', ts: min(1), name: 'rkeychat', human: false, text: '', conv: 'main', tool: 'Bash', what: 'npm run release -- --tag 0.4.0', input: 'npm run release -- --tag 0.4.0 && git push origin v0.4.0', rule: 'Bash(npm:*)', ruleLabel: 'run npm commands', options: [{ id: 'o1', kind: 'allow_once' }, { id: 'o2', kind: 'allow_always' }, { id: 'o3', kind: 'reject_once' }], expires: Date.now() + 9 * 60_000 },
    msg(ME, 'Can we make the share row match the Figma: thumbnail, name, meta line, status pill on the right?', min(299), 'a1b2c3d4e5f60718'),
    msg('rkeychat', 'Yes. PearKit already has `ShareRow` with exactly that layout. I will replace the custom row in `ShareList.tsx` and delete the old styles.\n\n- `ShareRow` takes `name`, `meta`, `thumbnail`, `status`, `progress`\n- the favourite star becomes `onFavorite`', min(297), 'a1b2c3d4e5f60718'),
    // a busy stretch, as a real agent leaves one (2026-12-08: "an entire page ... of just different updates"):
    // it folds into one line
    act('rkeychat', 'reading src/renderer/ShareRow.tsx', min(299.5), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'reading src/renderer/transfer.css', min(299.2), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'ran git status', min(298.9), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'ran npm run lint', min(298.4), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'edited src/renderer/ShareRow.tsx', min(297.8), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'edited src/renderer/transfer.css', min(297.3), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'edited src/renderer/ShareList.tsx', min(296), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'ran npm test: 48 passed', min(295), 'a1b2c3d4e5f60718'),
    // a code block whose one line is wider than a phone (Guy's note 2026-11-30T13-50-18: it showed cut off, and copying must give the whole command)
    msg('rkeychat', 'The pre-build check was refused. This is the command:\n\n```\ncd /Users/me/Anjou/leaf-note && /opt/homebrew/bin/node ../_publishing/lessons/check.mjs leaf-note --platform ios\n```\n\nRun it and send me what it prints.', min(296), 'a1b2c3d4e5f60718'),
    msg('rkeychat', 'Done: 1 file changed, 140 lines removed. Screenshot in `screens/share-row.png`. Want the progress bar to use the `transfer` gradient?', min(294), 'a1b2c3d4e5f60718'),
    msg(ME, 'Yes, the transfer gradient. And truncate long file names in the middle.', min(2), 'a1b2c3d4e5f60718'),
    act('rkeychat', 'reading src/renderer/ShareList.tsx', min(1), 'a1b2c3d4e5f60718'),
    msg('jeffrey', 'Sync sits at 98% on the Zorin box for a very long time, then finishes. Every time.', min(139), 'b2c3d4e5f6071829'),
    msg('rkeychat', 'That is the last block of the largest file waiting on a peer that went to sleep. `SyncEngine.finish()` only retries after 30 s. I can lower the retry to 5 s and log which peer it waits on.', min(137), 'b2c3d4e5f6071829'),
    msg(ME, 'Archived this one: the script lives in pearkit now.', min(8990), 'c3d4e5f607182930'),
    // a conversation taller than any screen and longer than one page of messages (PAGE): what scrolling, the keyboard,
    // arriving replies and older messages put in front are tested against
    ...Array.from({ length: 110 }, (_, i) =>
      i % 2
        ? msg('rkeychat', `Step ${i}: ${['checked the renderer', 'ran the tests', 'moved the row into PearKit', 'wrote the story'][i % 4]}, nothing else touched. Next?`, min(1990 - i * 3), 'e5f60718293a4b5c')
        : msg(ME, `Note ${i}: keep going, and show me the diff when the share row is in.`, min(1990 - i * 3), 'e5f60718293a4b5c'),
    ),
  ],
});
peardrive.convs.get('a1b2c3d4e5f60718')!.busy = ['rkeychat'];

const pearcast = room({
  name: 'pearcast',
  org: 'Anjou',
  folder: '/Users/me/Anjou/pearcast',
  seats: [{ name: 'rkeychat', bridge: 'claude', via: 'cli', dir: '/Users/me/Anjou/pearcast' }],
  charter: 'pearcast: the podcast editor. Audio first. Never touch the_editor/tool without a test.',
  convs: [
    { conv: 'main', title: 'General', created: min(20000) },
    { conv: 'd4e5f60718293a4b', title: 'Chapter markers from the transcript, a very long title that needs truncating in the sidebar', created: min(60) },
  ],
  log: [
    msg(ME, 'New project for pearcast.', min(19990), 'main'),
    msg('rkeychat', 'Here. The kit format is in `the_editor/tool/pearkit.py`; I will not confuse it with the UI library.', min(19988), 'main'),
    msg(ME, 'Can we create chapter markers from the transcript headings?', min(59), 'd4e5f60718293a4b'),
    msg('rkeychat', 'The transcript has `##` headings every few minutes. A marker per heading with its timestamp is a 40-line change in `markers.py`. Shall I?', min(58), 'd4e5f60718293a4b'),
  ],
});

const notes = room({
  name: 'Notes',
  folder: null,
  home: { device: 'rkey:macbook', name: 'macbook' },
  seats: [{ name: 'rkeychat', bridge: 'claude', via: 'acp', dir: null }],
  charter: 'Daily notes. Keep them short.',
  convs: [{ conv: 'main', title: 'General', created: min(3000) }],
  log: [msg(ME, 'Started this one from the phone; it lives on the MacBook.', min(2990), 'main')],
});

const family = room({
  name: 'Family',
  folder: null,
  seats: [],
  charter: '',
  convs: [{ conv: 'main', title: 'General', created: min(100000) }],
  log: [
    msg('jeffrey', 'Dinner Sunday?', min(400), 'main'),
    msg(ME, 'Yes. I will bring the bread.', min(395), 'main'),
    // links in a conversation (2026-12-11): an invitation that ran out, a bare web address, one of my own
    // invitations, another app's space, and an invitation that can still be used (the mock's readLink tells them)
    msg('jeffrey', 'The old one, from this morning: pearcore://9RanOutThisMorning4kQ7xZ2mW8vN3pL5tB6', min(200), 'main'),
    msg('jeffrey', 'Have you seen this? https://x.com/peardrive/status/1997000000000000000', min(26), 'main'),
    msg(ME, 'Good. And for Leaf Note, use this: pearcore://7MineLeafNote3hT5pR9cX2bV6nM8qL4wK1', min(20), 'main'),
    msg('jeffrey', 'The photos are in pearcore://5SpaceFamilyPhotos8dF2gH6jK9lQ3wE7r (see also https://en.wikipedia.org/wiki/Pear_(fruit)).', min(12), 'main'),
    msg('jeffrey', 'Here is the invitation to the bread project:\n\npearcore://4BreadProjectInvite7kJ2mW8xZ5vN3pL9tB6', min(4), 'main'),
  ],
});
family.participants = family.participants.filter((p) => p.role === 'human');
family.mine = false; // Jeffrey's space: this device is a member, so it can leave, not delete

// a contact's space: Peers' "Just you two" (2026-12-08); not a project, so the lists leave it out
const withJeffrey = room({
  name: `${ME} · jeffrey`,
  folder: null,
  seats: [],
  charter: '',
  convs: [{ conv: 'main', title: 'General', created: min(5000) }],
  log: [msg('jeffrey', 'Got your invite. Is this the new contacts thing?', min(30), 'main'), msg(ME, 'Yes: just the two of us.', min(28), 'main')],
});
withJeffrey.participants = [...withJeffrey.participants.filter((p) => p.role === 'human'), { name: 'jeffrey', role: 'human', online: false, local: false }];
withJeffrey.app = { ...withJeffrey.app!, role: 'contact' };

// somebody else's space, deleted by its owner: this device keeps a copy to read
const cabin = room({
  name: 'Cabin trip',
  folder: null,
  seats: [],
  charter: '',
  convs: [{ conv: 'main', title: 'General', created: min(90000) }],
  log: [msg('jeffrey', 'Booked: the 14th to the 17th. Bring boots.', min(80000), 'main'), msg(ME, 'I have the stove.', min(79990), 'main')],
});
cabin.participants = cabin.participants.filter((p) => p.role === 'human');
cabin.mine = false;
cabin.closed = { by: 'jeffrey', device: 'jeffreys-macbook', ts: min(1500) };

// The agents scenes: the project Guy typed into and heard nothing ("i tried typing in the house manager project"),
// and one whose agent lives on a computer that is off.
const house = room({
  name: 'House Manager',
  folder: '/Users/me/rKeyChat/house-manager',
  seats: [{ name: 'house-manager', bridge: 'claude', via: 'acp', dir: '/Users/me/rKeyChat/house-manager' }],
  charter: 'The house: repairs, bills, who to call. Keep the list of what is due.',
  convs: [
    { conv: 'main', title: 'General', created: min(30000) },
    { conv: 'boiler', title: 'The boiler', created: min(9000) },
  ],
  log: [
    msg(ME, 'The boiler man comes Thursday. Put it on the list.', min(8990), 'boiler'),
    msg('house-manager', 'On the list: Thursday, between 9 and 12. Last service was in March; the invoice is in `bills/2026-03-boiler.pdf`.', min(8985), 'boiler'),
    msg(ME, 'What is due this month?', min(4000), 'main'),
    msg('house-manager', 'Three things: the water bill on the 14th, the chimney sweep (not booked yet), the car inspection on the 28th.', min(3995), 'main'),
  ],
});
const lessons = room({
  name: 'Lessons',
  org: 'Anjou',
  folder: null,
  home: { device: theZorin.ref, name: theZorin.name },
  seats: [{ name: 'lessons', bridge: 'claude', via: 'acp', dir: null }],
  charter: 'What went wrong and what we learned, one entry each.',
  convs: [{ conv: 'main', title: 'General', created: min(40000) }],
  log: [msg(ME, 'Add the one about the config that was written over.', min(3100), 'main'), msg('lessons', 'Added: "a test run by itself overwrote the real config", with the check.', min(3090), 'main')],
});

const mockNotes: { id: string; startedAt?: string; seconds?: number; steps?: number; where?: Record<string, unknown>; audio?: string | null }[] = [
  { id: '2026-11-18T21-04-12', startedAt: new Date(min(1300)).toISOString(), seconds: 41, steps: 12, where: { page: 'conversation', project: 'PearDrive', conversation: 'Redesign the share row' }, audio: 'note.webm' },
  { id: '2026-11-19T09-40-03', startedAt: new Date(min(60)).toISOString(), seconds: 9, steps: 4, where: { page: 'home' }, audio: null },
];
const noteSavedAt = new Map<string, number>(); // when a note was saved here (the sync bubble's clock); older notes count as long fetched
// Made up (the hash of a sentence). Until 2026-12-30 a real device's public key stood here: the personal scan found it.
const MAC_KEY = '67d7e652e4e9ecb555427f2e679a3797c9e0447711b6b45e0041fc0557b201a2';
const following: string[] = [];
// the agents proposal (docs/PROPOSALS.md): its five projects, each with its own agent, and nothing else
const AGENTS_PROPOSAL = openProposal()?.id === 'agents';
const proposalRooms = AGENTS_PROPOSAL
  ? ([
      ['Library', 'library', 'Our books and papers: what is read, what to read next.'],
      ['MovieRoom', 'movieroom', 'MovieRoom by Anjou: the app, its design and its releases.'],
      ['Pearkit Studio', 'pearkit', 'The shared library of pieces every app uses.'],
      ['Marketing', 'marketing', 'How Anjou\'s apps are found: the words, the pictures, where they go.'],
      ['House Manager', 'house-manager', 'The house: repairs, bills, who to call.'],
      ['Musings', 'musings', 'Notes and half-thoughts.'],
    ] as const).map(([name, agent, charter], i) =>
      room({
        name,
        org: name === 'House Manager' || name === 'Musings' ? 'Home' : 'Anjou',
        folder: `/Users/me/rKeyChat/${slug(name)}`,
        seats: [{ name: agent, bridge: 'claude', via: 'acp', dir: `/Users/me/rKeyChat/${slug(name)}` }],
        charter,
        convs: [{ conv: 'main', title: 'General', created: min(9000 - i) }],
        log: [msg(ME, 'Where are we?', min(60 + i * 7), 'main'), msg(agent, 'Here, and ready.', min(59 + i * 7), 'main')],
      }),
    )
  : null;
// the messages proposal (registry `messages`): one project per example, its General the example, ahead of the usual ones
const MESSAGES_PROPOSAL = openProposal()?.id === 'messages' || openProposal()?.id === 'wide';
const messageRooms = MESSAGES_PROPOSAL
  ? [
      room({
        name: 'One agent',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/one-agent',
        seats: [{ name: 'claude', bridge: 'claude', via: 'acp', dir: '/Users/me/rKeyChat/one-agent' }],
        charter: 'One agent, a long run of answers.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg(ME, 'Why is the phone build twice the size it was last week?', min(60), 'main'),
          msg('claude', 'I compared the two bundles. Three things grew:\n\n1. **The speech model** is now packed inside the app (490 MB) instead of being fetched on first use.\n2. `sherpa-onnx-node` brings its prebuilt libraries for every platform, not only the phone.\n3. The fonts are in twice: once in `assets/` and once in the shell bundle.', min(58), 'main'),
          msg('claude', 'The first is the big one. The model can stay out of the bundle and be fetched the first time someone presses the mic:\n\n```\nnode scripts/fetch-model.mjs parakeet-v3 --into ~/.rkeychat/models\n```\n\nThat brings the app back to about 60 MB.', min(57), 'main'),
          msg('claude', 'For the second, a filter in the bundler keeps only `ios-arm64` and `android-arm64`. For the fonts, the shell can read them from `assets/` and the copy goes. I can do all three now and show you the sizes before and after.', min(56), 'main'),
          msg('claude', 'One question first: should the mic work offline from the very first launch? If yes, the model has to ship inside and the size stays.', min(55), 'main'),
        ],
      }),
      room({
        name: 'A crowd',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/a-crowd',
        seats: ['claude', 'hermes', 'rkeychat'].map((name) => ({ name, bridge: 'claude', via: 'acp', dir: '/Users/me/rKeyChat/a-crowd' })),
        charter: 'Three agents and two people.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg('jeffrey', 'The Zorin box missed last night\'s update again.', min(40), 'main'),
          msg('hermes', 'Its update check ran at 02:00 and found no channel. The channel holder was the MacBook, which was asleep.', min(39), 'main'),
          msg('rkeychat', 'The Mac Mini holds the channel too since Tuesday. Zorin only asks the MacBook: its list of holders is from before.', min(38), 'main'),
          msg(ME, 'So Zorin needs the new list. Who does it?', min(37), 'main'),
          msg('claude', 'I can: the list is in `deliveries/CURRENT.json`. I add the Mini there and Zorin reads it at its next check.', min(36), 'main'),
          msg('jeffrey', 'Do it. I\'ll leave the box on tonight.', min(35), 'main'),
          msg('hermes', 'I\'ll watch the 02:00 check and post what it finds.', min(34), 'main'),
          msg('claude', 'Done: the Mini is in the list.', min(30), 'main'),
        ],
      }),
      room({
        name: 'Mine among theirs',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/mine-among-theirs',
        seats: [{ name: 'claude', bridge: 'claude', via: 'acp', dir: '/Users/me/rKeyChat/mine-among-theirs' }],
        charter: 'Short replies between long answers.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg('claude', 'The dock now stays while you type. The field sits right on top of it, 8 px between them, and the page above shrinks by the keyboard\'s height instead of sliding up. On the iPhone the home bar keeps its 34 px under the dock.', min(30), 'main'),
          msg(ME, 'Good. Tighter.', min(29), 'main'),
          msg('claude', 'Down to 4 px between the field and the dock, and the dock\'s lift from 14 to 8. With the keyboard up the dock rides on top of it, so Files and Back stay one press away while you write.', min(27), 'main'),
          msg(ME, 'Yes', min(26), 'main'),
          msg(ME, 'and the send button glass too', min(26), 'main'),
          msg('claude', 'Send is now the same glass as the dock, tinted green when there is something to send. The add fan sits inside the field on the left and the mic where the paperclip was.', min(24), 'main'),
          msg(ME, 'Ship it to the dev page', min(2), 'main'),
        ],
      }),
    ]
  : null;
// the calm proposal (registry `calm`; Guy, 2026-12-19): one project per example. The agents' steps, the settled and
// the waiting permissions and the changes in a project are in the log as a real daemon leaves them, so each option
// has the same things to hide.
const CALM_PROPOSAL = openProposal()?.id === 'calm';
const sec = (m: number, s: number) => min(m) + s * 1000;
const askRec = (name: string, tool: string, what: string, input: string, ts: number, conv: string, rule?: { rule: string; label: string }): Rec => ({
  id: id(), kind: 'ask', ts, name, human: false, text: '', conv, tool, what, input,
  ...(rule ? { rule: rule.rule, ruleLabel: rule.label } : {}),
  options: [{ id: 'o1', kind: 'allow_once' }, ...(rule ? [{ id: 'o2', kind: 'allow_always' }] : []), { id: 'o3', kind: 'reject_once' }],
  expires: Date.now() + 10 * 60_000,
});
const answerRec = (ask: Rec, choice: string, ts: number): Rec => ({ id: id(), kind: 'control', action: 'answer', ts, name: ME, device: DEVICE, human: true, text: '', conv: ask.conv ?? 'main', ask: ask.id, choice });
const changeRec = (action: string, by: string, ts: number, agent?: string): Rec => ({ id: id(), kind: 'control', action, ts, name: by, human: true, text: '', conv: 'main', ...(agent ? { agent } : {}) });
const calmSeat = (name: string, dir: string): Seat => ({ name, bridge: 'claude', via: 'acp', dir });
/**
 * An agent arrives (Guy, 2026-12-24: "Starts in Auto mode. With one little indicator ... when the agent spawns with
 * its announcement and mode"): a new one starts in Auto, and its host says once how it runs, the `seat` control with
 * `arrived` that the conversation draws as "@name joined · Auto" (src/daemon.js, #arrives).
 */
const newSeat = (name: string, dir: string | null, via: Seat['via'] = 'acp'): Seat => ({ name, bridge: 'claude', via, dir, permissionMode: 'auto', auto: { since: Date.now(), minutes: null, turns: null, used: 0, back: 'acceptEdits' } });
const arrivedRec = (seat: Seat, ts: number): Rec => ({ id: id(), kind: 'control', action: 'seat', ts, name: ME, device: DEVICE, human: true, text: '', conv: 'main', agent: seat.name, seat: { applied: true, arrived: true, permissionMode: seat.permissionMode ?? 'acceptEdits', auto: seat.auto ?? null, via: seat.via, dir: seat.dir } });
function arrive(r: MockRoom, seat: Seat) {
  const rec = arrivedRec(seat, Date.now());
  r.log.push(rec);
  setTimeout(() => emit('record', { topic: r.topic, rec }), 60);
}
const calmRooms = CALM_PROPOSAL
  ? (() => {
      const podAsk = askRec('claude', 'Bash', 'pod install', 'cd ios && pod install --repo-update', sec(42, 14), 'main');
      const qa = room({
        name: 'Question and answer',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/question-and-answer',
        seats: [calmSeat('claude', '/Users/me/rKeyChat/question-and-answer')],
        charter: 'One agent. Questions and answers.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg(ME, 'Why did the phone build fail last night?', min(42), 'main'),
          act('claude', 'woken by guy', sec(42, 1), 'main'),
          act('claude', 'got a turn', sec(42, 1.5), 'main'),
          act('claude', 'Read: ios/build/last-build.log', sec(42, 3), 'main'),
          act('claude', 'Grep: "error:" in ios/build', sec(42, 8), 'main'),
          podAsk,
          answerRec(podAsk, 'allow_once', sec(42, 21)),
          act('claude', 'allowed Bash: pod install', sec(42, 22), 'main'),
          act('claude', 'WebFetch: https://developer.apple.com/documentation/xcode/build-settings-reference', sec(42, 37), 'main'),
          act('claude', 'answered', sec(42, 48), 'main'),
          msg('claude', 'The build stopped at the signing step: the speech library was built for iOS 17 and the app now asks for iOS 16.\n\nTwo ways out:\n\n1. Raise the app back to **iOS 17** (one line in the `Podfile`).\n2. Build the speech library again for iOS 16, about twenty minutes.\n\nThe first is safe: nobody in the test group is on iOS 16.', sec(42, 49), 'main'),
          msg(ME, 'Do the first, then run the tests.', min(30), 'main'),
          act('claude', 'woken by guy', sec(30, 1), 'main'),
          act('claude', 'Edit: ios/Podfile', sec(30, 4), 'main'),
          act('claude', 'Bash: npm test', sec(30, 9), 'main'),
          act('claude', 'Bash: npm run app:build', sec(30, 58), 'main'),
          act('claude', 'answered', sec(30, 96), 'main'),
          msg('claude', 'Done. The `Podfile` asks for iOS 17 again and all 214 tests pass.\n\n```\nplatform :ios, \'17.0\'\n```\n\nThe next phone build will get past signing.', sec(30, 97), 'main'),
          msg(ME, 'Good. How long does a whole phone build take now?', min(4), 'main'),
          msg('claude', 'About six and a half minutes on this Mac, most of it the archive step.', sec(4, 6), 'main'),
        ],
      });
      const work = room({
        name: 'An agent at work',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/an-agent-at-work',
        seats: [calmSeat('claude', '/Users/me/rKeyChat/an-agent-at-work')],
        charter: 'One agent, in the middle of a task.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg(ME, 'What changed in PearKit since the version we use?', min(26), 'main'),
          act('claude', 'woken by guy', sec(26, 1), 'main'),
          act('claude', 'Bash: git -C node_modules/pearkit log --oneline -5', sec(26, 3), 'main'),
          act('claude', 'WebFetch: https://github.com/peardrive/pearkit/compare/6445f40...develop', sec(26, 9), 'main'),
          act('claude', 'answered', sec(26, 30), 'main'),
          msg('claude', 'Two things since `6445f40`: the name line over a run of messages is now a look of its own row, and the emoji list learned to search. Nothing we use changed shape.', sec(26, 31), 'main'),
          msg(ME, 'Write the release notes for 0.3.28 and check that the tests still pass.', sec(0, -8), 'main'),
          act('claude', 'woken by guy', sec(0, -7), 'main'),
          act('claude', 'Read: docs/RELEASES.md', sec(0, -5), 'main'),
        ],
      });
      work.convs.get('main')!.busy = ['claude'];
      const waits = room({
        name: 'A permission waits',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/a-permission-waits',
        seats: [calmSeat('claude', '/Users/me/rKeyChat/a-permission-waits')],
        charter: 'One agent, waiting for a yes.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg(ME, 'The disk is nearly full. Clear out the old builds.', min(2), 'main'),
          act('claude', 'woken by guy', sec(2, 1), 'main'),
          act('claude', 'Read: _publishing/disk.md', sec(2, 3), 'main'),
          act('claude', 'Bash: du -sh dist/*', sec(2, 7), 'main'),
          askRec('claude', 'Bash', 'rm -rf dist/mac-arm64-0.3.2*', 'rm -rf dist/mac-arm64-0.3.24 dist/mac-arm64-0.3.25 dist/mac-arm64-0.3.26', sec(2, 12), 'main', { rule: 'Bash(rm:dist/*)', label: 'delete old builds in dist' }),
        ],
      });
      waits.convs.get('main')!.busy = ['claude'];
      const liked = msg(ME, 'So Zorin needs the new list. Who does it?', min(44), 'main');
      const offer = msg('claude', 'I can. The list is in `deliveries/CURRENT.json`; I add the Mini there and Zorin reads it at its next check:\n\n```json\n{ "holders": ["macbook", "mac-mini"] }\n```', min(43), 'main');
      const done = msg(
        'claude',
        'Done: the Mini is in the list.\n\nWhat I changed, so nobody has to look for it:\n\n- `deliveries/CURRENT.json` names both holders, the MacBook first.\n- The check on every box now tries each holder in turn and waits five seconds between them, instead of giving up after the first.\n- A box that finds no holder at all says so in its log with the names it tried, which is the line that was missing last night.\n\nNothing is released: this only changes where a box looks. The next check on Zorin is at 02:00.',
        sec(38, 52),
        'main',
      );
      const crowd = room({
        name: 'A crowd of five',
        org: 'Anjou',
        folder: '/Users/me/rKeyChat/a-crowd-of-five',
        seats: ['claude', 'hermes', 'rkeychat'].map((n) => calmSeat(n, '/Users/me/rKeyChat/a-crowd-of-five')),
        charter: 'Three agents and two people.',
        convs: [{ conv: 'main', title: 'General', created: min(900) }],
        log: [
          msg('jeffrey', 'The Zorin box missed last night\'s update again.', min(50), 'main'),
          act('hermes', 'woken by jeffrey', sec(50, 1), 'main'),
          act('hermes', 'Bash: ssh zorin journalctl -u rkeychat --since 02:00', sec(50, 4), 'main'),
          act('hermes', 'answered', sec(50, 19), 'main'),
          msg('hermes', 'Its update check ran at 02:00 and found no channel. The channel holder was the MacBook, which was asleep.', sec(50, 20), 'main'),
          changeRec('admit', ME, min(47), 'rkeychat'),
          msg('rkeychat', 'The Mac Mini holds the channel too since Tuesday. Zorin only asks the MacBook: its list of holders is from before.', min(46), 'main'),
          liked,
          offer,
          changeRec('pause', 'jeffrey', min(42), 'hermes'),
          // a seat's settings and a grant: no line in a calm conversation
          changeRec('grant', ME, min(41)),
          msg('jeffrey', 'Do it. I\'ll leave the box on tonight.', min(40), 'main', { re: [offer.id] }),
          act('claude', 'woken by jeffrey', sec(39, 1), 'main'),
          act('claude', 'Edit: deliveries/CURRENT.json', sec(39, 5), 'main'),
          act('claude', 'Edit: scripts/check-updates.mjs', sec(39, 21), 'main'),
          act('claude', 'Bash: node scripts/check-updates.mjs --dry-run', sec(39, 40), 'main'),
          act('claude', 'answered', sec(38, 51), 'main'),
          done,
          changeRec('resume', 'jeffrey', min(36), 'hermes'),
          msg('hermes', 'I\'ll watch the 02:00 check and post what it finds.', min(35), 'main'),
          changeRec('dismiss', ME, min(12), 'rkeychat'),
          msg(ME, 'Good. Tell me in the morning.', min(2), 'main'),
        ],
      });
      crowd.reactions[liked.id] = { '+': ['jeffrey'] };
      crowd.reactions[done.id] = { '+': [ME, 'jeffrey'], '🎉': ['jeffrey'] }; // emoji-ok: reaction content
      const empty = room({
        name: 'Empty and away',
        org: 'Anjou',
        folder: null,
        home: { device: 'rkey:mini', name: 'Mac Mini' },
        seats: [calmSeat('claude', '/Users/me/rKeyChat/empty-and-away')],
        charter: 'A new project whose agent runs on a computer that is off.',
        convs: [{ conv: 'main', title: 'General', created: min(3) }],
        log: [],
      });
      empty.silence = { why: 'away', agent: 'claude', device: 'Mac Mini', here: false, seen: min(190) };
      return [qa, work, waits, crowd, empty];
    })()
  : null;
// the layout proposal (registry `layout`; Guy, 2026-12-27, his phone notes of that evening): one project per example.
// A conversation long enough to run behind the floating bars, a project with nobody in it yet, a crowded one with a
// long name, and one whose people and agent are away.
const LAYOUT_PROPOSAL = openProposal()?.id === 'layout';
const layoutRooms = LAYOUT_PROPOSAL
  ? (() => {
      const dir = '/Users/me/rKeyChat/house-manager';
      const talk: [string, string][] = [
        [ME, 'What is left on the list for the house this week?'],
        ['claude', 'Four things:\n\n1. The furnace filter (it is three weeks late).\n2. The gutter over the back door.\n3. The water bill, due Friday.\n4. A date for the chimney sweep.'],
        [ME, 'Put the filter on Saturday morning. Which size was it again?'],
        ['claude', 'A **16 x 25 x 1**. There are two in the garage, on the shelf over the paint.'],
        ['jeffrey', 'I can do the gutter on Sunday if the ladder is back.'],
        [ME, 'The ladder is at my dad\'s. I will get it Friday.'],
        ['claude', 'Noted: ladder back Friday, gutter Sunday with Jeffrey. I moved both onto the calendar.'],
        [ME, 'And the water bill?'],
        ['claude', 'It is $84.12 this month, a little under last month. I can pay it from the house account on Thursday, the day before it is due.'],
        [ME, 'Do that.'],
        ['claude', 'It is scheduled for Thursday at 9:00.'],
        ['jeffrey', 'The sweep says he has the 14th or the 21st, mornings only.'],
        [ME, 'The 14th.'],
        ['claude', 'The 14th, 8:30 to 10:00. He asks that the fireplace is not used the day before.'],
        [ME, 'Add a reminder for the 13th then.'],
        ['claude', 'Done: "No fire today, the sweep comes tomorrow", on the 13th at 7:00.'],
        ['jeffrey', 'While we are at it: the porch light is out again.'],
        ['claude', 'That is the third bulb since October. It may be the fixture and not the bulb: the last two were both the same brand, bought together.'],
        [ME, 'Order a new fixture, the same one as the side door.'],
        ['claude', 'Ordered. It arrives Wednesday. I put "porch light" on Sunday beside the gutter, since the ladder will be out.'],
        [ME, 'Good. Anything from the garden?'],
        ['claude', 'Only the hose: it should come in before the first hard frost, which the forecast puts on Tuesday night.'],
        [ME, 'I will do it tonight.'],
        ['claude', 'Then the week is: hose tonight, bill Thursday, ladder Friday, filter Saturday, gutter and porch light Sunday.'],
      ];
      const busy = room({
        name: 'House Manager',
        org: 'Home',
        folder: dir,
        seats: [calmSeat('claude', dir)],
        charter: 'Keeps the house running: the list, the bills, the dates.',
        convs: [{ conv: 'main', title: 'General', created: min(4000) }],
        log: talk.map(([who, text], i) => msg(who, text, min(60 - i * 2), 'main')),
      });
      const alone = room({
        name: 'Only you',
        org: 'Home',
        folder: null,
        home: null,
        seats: [],
        charter: 'A project with nobody in it yet.',
        convs: [{ conv: 'main', title: 'General', created: min(2) }],
        log: [],
      });
      alone.participants = [{ name: ME, role: 'human', online: true, local: true }];
      alone.gone = [];
      const fullDir = '/Users/me/rKeyChat/winter-cabin';
      const full = room({
        name: 'Winter cabin renovation and budget 2027',
        org: 'Family',
        folder: fullDir,
        seats: ['claude', 'hermes', 'ledger', 'surveyor'].map((n) => calmSeat(n, fullDir)),
        charter: 'Everybody who has a say in the cabin, and the agents that keep its numbers.',
        convs: [{ conv: 'main', title: 'Everything about the roof before the snow', created: min(9000) }],
        log: [
          msg('maria', 'The roofer can start the first week of March.', min(200), 'main'),
          msg('ledger', 'With his quote the roof is at 62% of its budget. The windows are still open.', min(198), 'main'),
          msg(ME, 'Can the windows wait a year?', min(190), 'main'),
          msg('surveyor', 'The north ones cannot: two frames are soft. The south side can wait.', min(188), 'main'),
          msg('dad', 'I would rather do them all at once.', min(120), 'main'),
          msg('hermes', 'All at once is 9,400 more this year and saves one scaffold, about 1,100.', min(118), 'main'),
          msg('jeffrey', 'North now, south next year. I can help with the frames.', min(90), 'main'),
          msg('claude', 'Two for "north now", one for "all at once". Sam and Amira have not said.', min(88), 'main'),
        ],
      });
      full.participants = [
        { name: ME, role: 'human', online: true, local: true },
        ...['jeffrey', 'maria', 'dad', 'sam', 'amira', 'tomas'].map((name, i) => ({ name, role: 'human' as const, online: i % 2 === 0, local: false })),
        ...full.seats.map((s, i) => ({ name: s.name, role: 'agent' as const, online: true, local: true, busy: i === 1 })),
      ];
      full.gone = [];
      const awayDir = '/Users/me/rKeyChat/someone-away';
      const away = room({
        name: 'Someone away',
        org: 'Home',
        folder: null,
        home: { device: 'rkey:mini', name: 'Mac Mini' },
        seats: [calmSeat('claude', awayDir)],
        charter: 'A project whose agent runs on a computer that is off.',
        convs: [{ conv: 'main', title: 'General', created: min(3000) }],
        log: [
          msg(ME, 'Is the backup of the photos finished?', min(400), 'main'),
          msg('claude', 'Yes: 41,203 pictures, checked against the phone. The next one runs on Sunday.', min(399), 'main'),
          msg('jeffrey', 'I will be off until Monday, call if the Mini acts up.', min(240), 'main'),
          msg(ME, 'Did Sunday\'s backup run?', min(12), 'main'),
        ],
      });
      away.silence = { why: 'away', agent: 'claude', device: 'Mac Mini', here: false, seen: min(190) };
      away.participants = away.participants.map((p) => (p.role === 'agent' ? { ...p, online: false, local: false } : p));
      return [busy, alone, full, away];
    })()
  : null;
const rooms = new Map<string, MockRoom>((proposalRooms ?? [...(messageRooms ?? []), ...(calmRooms ?? []), ...(layoutRooms ?? []), peardrive, pearcast, notes, family, withJeffrey, cabin, ...(AGENT_SCENE ? [house] : []), ...(SCENE === 'silent' ? [lessons] : [])]).map((r) => [r.topic, r]));
// (the computer whose keys are gone: its projects are not open on it until it is signed in again; kept here for then)
const roomsBefore = [...rooms.values()];
if (currentScene() === 'macbook') rooms.clear();
// ?proposal=1: the phone proposed deleting pearcast and its files; this device holds it and answers
let mockProposals: Proposal[] = QUERY.get('proposal') === '1' && HOLDER ? [{ id: 'p0001', topic: pearcast.topic, room: pearcast.name, what: 'delete', files: true, by: ME, device: "Guy's iPhone", ts: min(4), mine: false, canApprove: true, folder: pearcast.folder, home: DEVICE }] : [];
peardrive.reactions[peardrive.log[6].id] = { '👍': [ME] }; // emoji-ok: a reaction

const summary = (r: MockRoom): RoomSummary => ({
  name: r.name,
  topic: r.topic,
  owner: r.mine !== false && HOLDER,
  admitted: true,
  folder: r.folder,
  app: r.app,
  convs: liveConvs(r).map(({ conv, title, archived, last, count }) => ({ conv, title, archived, last, count })),
  ownerDevice: r.mine !== false,
  closed: r.closed ?? null,
});
// a picture with real bytes for the tiles and the viewer: a small PNG drawn on a canvas (react-native-web's image
// loader does not take an SVG data URL)
const PIC = (hue: number, w = 640, h = 480): string => {
  if (typeof document === 'undefined') return '';
  const c = document.createElement('canvas');
  c.width = Math.round(w / 4);
  c.height = Math.round(h / 4);
  const g = c.getContext('2d');
  if (!g) return '';
  g.fillStyle = `hsl(${hue} 45% 38%)`;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = `hsl(${hue + 40} 70% 72%)`;
  g.beginPath();
  g.arc(c.width / 2, c.height / 2, Math.min(c.width, c.height) / 4, 0, Math.PI * 2);
  g.fill();
  return c.toDataURL('image/png');
};
// documents, to open in the reader: a standard in Markdown, a log and a sheet as text
const WORDS = (type: string, text: string) => `data:${type};charset=utf-8,${encodeURIComponent(text)}`;
if (layoutRooms) {
  // the Files page of the busy example: enough tiles to run behind the bars
  layoutRooms[0].files = [
    { hash: 'aa01c2d4e5b6a7c8d9e0f1a2b3c4d501', kind: 'file', name: 'furnace-filter.png', mime: 'image/png', size: 2_250_000, by: ME, ts: min(55), local: true, providers: 2, w: 1200, h: 900, url: PIC(30, 1200, 900) },
    { hash: 'aa02c2d4e5b6a7c8d9e0f1a2b3c4d502', kind: 'file', name: 'gutter-back-door.png', mime: 'image/png', size: 3_100_000, by: 'jeffrey', ts: min(50), local: true, providers: 2, w: 1200, h: 900, url: PIC(110, 1200, 900) },
    { hash: 'aa03c2d4e5b6a7c8d9e0f1a2b3c4d503', kind: 'file', name: 'porch-light.png', mime: 'image/png', size: 1_900_000, by: 'jeffrey', ts: min(24), local: true, providers: 2, w: 900, h: 1200, url: PIC(200, 900, 1200) },
    { hash: 'aa04c2d4e5b6a7c8d9e0f1a2b3c4d504', kind: 'file', name: 'water-bill-december.pdf', mime: 'application/pdf', size: 48_000, by: 'claude', ts: min(44), local: true, providers: 2, url: 'data:application/pdf;base64,JVBERi0=' },
    { hash: 'aa05c2d4e5b6a7c8d9e0f1a2b3c4d505', kind: 'file', name: 'chimney-sweep-quote.pdf', mime: 'application/pdf', size: 31_000, by: 'jeffrey', ts: min(36), local: true, providers: 2, url: 'data:application/pdf;base64,JVBERi0=' },
    { hash: 'aa06c2d4e5b6a7c8d9e0f1a2b3c4d506', kind: 'file', name: 'garden-hose.png', mime: 'image/png', size: 2_700_000, by: ME, ts: min(18), local: true, providers: 2, w: 1200, h: 900, url: PIC(280, 1200, 900) },
    { hash: 'aa07c2d4e5b6a7c8d9e0f1a2b3c4d507', kind: 'file', name: 'side-door-fixture.png', mime: 'image/png', size: 2_050_000, by: ME, ts: min(22), local: true, providers: 2, w: 1200, h: 900, url: PIC(340, 1200, 900) },
    { hash: 'aa08c2d4e5b6a7c8d9e0f1a2b3c4d508', kind: 'file', name: 'the-week.md', mime: 'text/markdown', size: 420, by: 'claude', ts: min(14), local: true, providers: 2, url: WORDS('text/markdown', '# The week\n\n- hose tonight\n- bill Thursday\n- ladder Friday\n- filter Saturday\n- gutter and porch light Sunday\n') },
  ];
}
const STANDARD_MD = `# App spaces: the standard

Every app keeps what it shares in **one space per project**. A space is a pearcore space: the files in it reach
every device that joined, and nothing is paused or stopped by hand.

## What goes where

- \`chat/\`: files shared in a conversation
- \`notes/\`: debug notes, one folder per recording
- \`releases/\`: builds, each with its record

## Rules

1. A file shared in a conversation comes down to every device on its own.
2. A device may remove its copy; the others keep theirs.
3. Nothing secret goes in a space that is shared outside the team.

> A file is shared because it is needed in the conversation. It should open with one touch.

\`\`\`js
const space = await core.space.create({ spaceName: 'rkeychat:PearDrive' })
await drive.addFile('chat/plan.md', '/Users/me/Anjou/plan.md')
\`\`\`

See [the roadmap](https://example.com/roadmap) for what is next.
`;
const TRACE_LOG = Array.from({ length: 60 }, (_, i) => `2026-11-30T09:${String(10 + (i % 50)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}Z [sync] peer zorin ${i % 9 === 4 ? 'slow: 41 kB/s, retry in 5 s' : `chunk ${i * 16}..${i * 16 + 15} ok (${(1.2 + (i % 5) / 10).toFixed(1)} MB/s)`}`).join('\n');
// a shared web page: it opens as the page it is, its button works and its link to a place on the page goes there
// (DocumentViewer, kind `page`; Guy, 2026-12-25: such a link turned the page black)
const COUNTER_HTML = `<!doctype html><html><head><style>body{font:18px system-ui;margin:0;padding:32px;background:#f6f3ea;color:#222}button{font:inherit;padding:14px 22px;border-radius:14px;border:0;background:#2f6f3e;color:#fff}#n{font-size:64px;font-weight:700;margin:24px 0}</style></head><body><p><a id="jump" href="#end">Jump to the end</a></p><h1>Sync speeds</h1><p>A page shared in the conversation. Press the button.</p><div id="n">0</div><button id="b">Add one</button><script>let n=0;document.getElementById('b').onclick=()=>{document.getElementById('n').textContent=String(++n)}</script><div style="height:1400px"></div><h2 id="end">The end of the page</h2></body></html>`;
const SPEEDS_CSV = 'device,direction,mbps\nmacbook,up,38.2\nmacbook,down,41.0\nzorin,up,4.1\nzorin,down,6.3\nmini,up,35.9\nmini,down,40.2\n';
peardrive.files = [
  { hash: '9f8e7d6c5b4a39281706f5e4d3c2b1a0', kind: 'file', name: 'app-spaces-standard.md', mime: 'text/markdown', size: STANDARD_MD.length, by: 'guy', ts: min(30), local: true, providers: 3, url: WORDS('text/markdown', STANDARD_MD) },
  { hash: 'a1f9c2d4e5b6a7c8d9e0f1a2b3c4d5e6', kind: 'file', name: 'share-row.png', mime: 'image/png', size: 184320, by: 'rkeychat', ts: min(294), local: true, providers: 2, w: 1280, h: 800, url: PIC(90, 1280, 800) },
  { hash: '7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d', kind: 'file', name: 'sync-speeds.html', mime: 'text/html', size: COUNTER_HTML.length, by: 'rkeychat', ts: min(20), local: true, providers: 2, url: WORDS('text/html', COUNTER_HTML) },
  { hash: 'b2e8d3c5f6a7b8c9d0e1f2a3b4c5d6e7', kind: 'file', name: 'sync-trace.log', mime: 'text/plain', size: TRACE_LOG.length, by: 'jeffrey', ts: min(138), local: true, providers: 2, url: WORDS('text/plain', TRACE_LOG) },
  // the gallery's pictures and its pdf, here; a recording on its way (the page shows its bar); a zip nobody online
  // has; a video and a sheet still on the other devices
  { hash: 'c3e1a2b4d5f60718293a4b5c6d7e8f90', kind: 'file', name: 'row-a.png', mime: 'image/png', size: 120_000, by: 'rkeychat', ts: min(293), local: true, providers: 2, w: 800, h: 600, url: PIC(20, 800, 600) },
  { hash: 'd4f2b3c5e6071829304b5c6d7e8f9a01', kind: 'file', name: 'row-b.png', mime: 'image/png', size: 130_000, by: 'rkeychat', ts: min(293), local: true, providers: 2, w: 800, h: 600, url: PIC(200, 800, 600) },
  { hash: 'f6b4d5e708192a3b4c5d6e7f8a9b0c23', kind: 'file', name: 'measurements.pdf', mime: 'application/pdf', size: 48_000, by: 'rkeychat', ts: min(292), local: true, providers: 2, url: 'data:application/pdf;base64,JVBERi0=' },
  { hash: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', kind: 'file', name: 'standup-2026-11-30.m4a', mime: 'audio/mp4', size: 18_400_000, by: 'jeffrey', ts: min(64), local: false, providers: 1, fetching: true },
  { hash: '1b2c3d4e5f60718293a4b5c6d7e8f9a0', kind: 'file', name: 'walkthrough.mp4', mime: 'video/mp4', size: 212_000_000, by: 'amir', ts: min(52), local: false, providers: 2 },
  { hash: '2c3d4e5f60718293a4b5c6d7e8f9a0b1', kind: 'file', name: 'transfer-speeds.csv', mime: 'text/csv', size: SPEEDS_CSV.length, by: 'amir', ts: min(47), local: false, providers: 2, url: WORDS('text/csv', SPEEDS_CSV) },
  // saved in the project's sources folder (by a person or a seat): in the space with no message, and its row says where
  { hash: '4e5f60718293a4b5c6d7e8f9a0b1c2d3', kind: 'file', name: 'tweets.md', path: '/sources/threads/tweets.md', source: 'threads/tweets.md', mime: 'text/markdown', size: STANDARD_MD.length, by: 'rkeychat', ts: min(12), local: true, providers: 2, url: WORDS('text/markdown', STANDARD_MD) },
  // files no device that is on holds, each saying where it stands (the daemon's file-holders.js, 2026-12-30): one
  // that no device holds at all, one on a device that is off, one that a device not heard from may still have
  { hash: '3d4e5f60718293a4b5c6d7e8f9a0b1c2', kind: 'file', name: 'old-build.zip', mime: 'application/zip', size: 96_300_000, by: 'jeffrey', ts: min(2900), local: false, providers: 0, held: { state: 'nobody' } },
  { hash: '5f60718293a4b5c6d7e8f9a0b1c2d3e4', kind: 'file', name: 'interview-raw.wav', mime: 'audio/wav', size: 311_000_000, by: 'amir', ts: min(1500), local: false, providers: 0, held: { state: 'off', devices: [{ name: 'zorin', at: Date.now() - 26 * 3_600_000 }] } },
  { hash: '60718293a4b5c6d7e8f9a0b1c2d3e4f5', kind: 'file', name: 'field-notes.md', mime: 'text/markdown', size: 9_639, by: 'claude-studio', ts: min(30000), local: false, providers: 0, held: { state: 'unknown', devices: [{ name: 'mini', at: null }] } },
];
/** Like the daemon's `noHolderReason`: why a file nobody online has cannot be had, in the daemon's words. */
const noHolder = (f: FileEntry) =>
  f.held?.state === 'nobody' ? 'no device holds this file any more'
    : f.held?.state === 'off' ? `the device that has this file is off (${(f.held.devices ?? []).map((d) => d.name).join(', ')})`
      : 'nobody online has this file right now (2 peer(s) connected)';
/** The recording that is on its way when the app opens: the daemon says how far it is. */
const ON_ITS_WAY = { hash: '0a1b2c3d4e5f60718293a4b5c6d7e8f9', percent: 48 };
// the message that shared a picture, found by its words (an index moved once when the ask was added, and the picture
// landed on an activity line nobody could see, 2026-11-25)
const shared = peardrive.log.find((r) => r.kind === 'msg' && r.text?.startsWith('Done: 1 file changed'))!;
shared.att = [{ hash: 'a1f9c2d4e5b6a7c8d9e0f1a2b3c4d5e6', kind: 'file', name: 'share-row.png', mime: 'image/png', size: 184320, w: 1280, h: 800, url: PIC(90, 1280, 800) }];
// three pictures and a file in one message, right after it: the gallery
peardrive.log.splice(peardrive.log.indexOf(shared) + 1, 0, msg('rkeychat', 'Three looks for the row, and the measurements.', shared.ts + 30_000, shared.conv ?? 'main', { att: [
  { hash: 'c3e1a2b4d5f60718293a4b5c6d7e8f90', kind: 'file', name: 'row-a.png', mime: 'image/png', size: 120_000, w: 800, h: 600, url: PIC(20, 800, 600) },
  { hash: 'd4f2b3c5e6071829304b5c6d7e8f9a01', kind: 'file', name: 'row-b.png', mime: 'image/png', size: 130_000, w: 800, h: 600, url: PIC(200, 800, 600) },
  { hash: 'e5a3c4d6f708192a3b4c5d6e7f8a9b12', kind: 'file', name: 'row-c.png', mime: 'image/png', size: 110_000, w: 600, h: 800, url: PIC(300, 600, 800) },
  { hash: 'f6b4d5e708192a3b4c5d6e7f8a9b0c23', kind: 'file', name: 'measurements.pdf', mime: 'application/pdf', size: 48_000, url: 'data:application/pdf;base64,JVBERi0=' },
] }));

// a film from another device, in the conversation: bigger than this device takes by itself, so its chip says
// "Not downloaded" and a touch brings it (Settings › Downloads changes the rule)
peardrive.log.splice(peardrive.log.indexOf(shared) + 2, 0, msg('amir', 'The walkthrough of the new share row, start to end.', shared.ts + 60_000, shared.conv ?? 'main', { att: [
  { hash: '1b2c3d4e5f60718293a4b5c6d7e8f9a0', kind: 'file', name: 'walkthrough.mp4', mime: 'video/mp4', size: 212_000_000 },
] }));

/** What comes down to this device by itself. The fake device starts as a phone does: up to 50 MB. */
let downloads: Downloads = { mode: 'size', most: 50 * 1024 * 1024 };
/** Like the daemon's `room.waits`: not here, not on its way, and the rule keeps it for a touch. */
const waits = (f: { local?: boolean; fetching?: boolean; size?: number }) => !f.local && !f.fetching && (downloads.mode === 'touch' || (downloads.mode === 'size' && (f.size ?? 0) > downloads.most));
/** A record as the page gets it: its files that wait are marked. */
function decorate(r: MockRoom, rec: Rec): Rec {
  if (!rec.att?.some((a) => a.kind === 'file')) return rec;
  return { ...rec, att: rec.att.map((a) => {
    const f = r.files.find((x) => x.hash === a.hash);
    return f && waits(f) ? { ...a, waits: true } : a;
  }) };
}

const PAGE = 40;
function page(r: MockRoom, conv: string, opts: { limit?: number; before?: string } = {}) {
  const all = r.log.filter((x) => (x.conv ?? 'main') === conv);
  let end = all.length;
  if (opts.before) {
    const i = all.findIndex((x) => x.id === opts.before);
    if (i >= 0) end = i;
  }
  const limit = opts.limit ?? PAGE;
  const start = Math.max(0, end - limit);
  return { log: all.slice(start, end).map((x) => decorate(r, x)), hasOlder: start > 0, hasNewer: end < all.length };
}

/** The people removed from every project (the daemon keeps their keys; a page is given names and dates). */
const removedEverywhere: { name: string; at: number }[] = [];

function snapshot(r: MockRoom, conv = 'main'): RoomSnapshot {
  refreshConvs(r);
  const p = page(r, conv);
  return {
    name: r.name,
    topic: r.topic,
    owner: r.mine !== false && HOLDER,
    ownerDevice: r.mine !== false,
    admitted: true,
    participants: r.participants,
    gone: r.gone.map((g) => ({ ...g, everywhere: removedEverywhere.some((e) => e.name === g.name) })),
    olderDevices: r.mine !== false && HOLDER ? ['iPhone'] : [],
    newerRules: QUERY.get('behind') === '1' ? 'reinstate' : null,
    members: r.participants.map((x) => ({ name: x.name, scope: x.role === 'human' ? ['chat', 'admin'] : ['chat', 'agent'] })),
    reactions: r.reactions,
    charter: r.charter,
    log: p.log,
    hasOlder: p.hasOlder,
    convs: liveConvs(r),
    closed: r.closed ?? null,
    folder: r.folder,
    app: r.app,
    seats: r.seats,
    autoCap: r.autoCap ?? null,
    budget: r.budget ?? (r.budget = freshBudget()),
    // why nobody answers here, when the fake daemon has a reason (the agents scenes, an agent on its way)
    silence: r.silence ?? null,
  };
}

/* ───────────── the bus ───────────── */

const listeners = new Set<EventHandlers>();
// Invitations this device used, and devices knocking at the owner's projects (the GUI tests make one knock with
// globalThis.__mockKnock(roomTopic), as a device using an invitation would).
/** ?signin=waiting: a computer that asked to be signed in to an account and has no answer yet. It is alone on its Account page. */
const SIGNIN_WAITING = QUERY.get('signin') === 'waiting';
/**
 * Leaving an account, on the Account page:
 *   ?signin=member   this device is signed in to an account whose key another device holds (it can sign out)
 *   ?signin=out      it signed out
 *   ?signin=removed  the device that holds the account key removed it
 *   ?signin=kept     removed, and the account said "keep the agents" that run here
 * With none of them this device holds the account key: each other device has "Remove", and one device already left
 * (asking to keep its agent, which is locked out with it until the answer).
 * The agent that runs on this device is "rkeychat": in while the device is in, locked out when it leaves.
 */
const SIGNIN = QUERY.get('signin');
const NOT_KEY_HOLDER = SIGNIN_WAITING || SIGNIN === 'member' || SIGNIN === 'out' || SIGNIN === 'removed' || SIGNIN === 'kept' || LOST_SCENE || SCENE === 'sibling' || SCENE === 'macbook' || SCENE === 'agents';
// a device of an account whose key is elsewhere: the two scenes that start signed in
const SCENE_MEMBER = LOST_SCENE || SCENE === 'sibling';
// the computer that came back, signed in again: the phone holds the key now
const BACK_MEMBER = SCENE === 'agents';
// whole keys (64 characters), so the page can show a key by its two ends as it will with real ones
const OLD_KEY = 'bip340:9c41d07be25a11f04b7d3e9a60c85f12d7a94e03b6c1587fe2a0d4396bc3e81f';
const NEW_KEY = 'bip340:e27a05b3c8d944127f60a1d5938b2ce4401fd96a7c35e8b21d0f64a97b5c2d08';
const NEW_CODE = '410793';
/**
 * What a move carries, counted from what this fake device really holds: the projects it owns with their
 * conversations and files, and the projects other people own. (Heard 2026-12-11, of a hard-coded six: "there are
 * way, way more than six. I have all sorts of conversations and stuff in here.")
 */
const carried = () => {
  const all = [...rooms.values()];
  const mine = all.filter((r) => r.mine !== false);
  return { owned: mine.length, guest: all.length - mine.length, conversations: mine.reduce((n, r) => n + liveConvs(r).length, 0), files: mine.reduce((n, r) => n + r.files.length, 0) };
};
/** The move as another device of the account hears of it: made on the phone, a few minutes ago. */
const moveMade = (here: KeyMove['here']): KeyMove => ({
  at: Date.now() - 4 * 60_000,
  to: 'Guy phone',
  from: LOST_MAC,
  oldKey: OLD_KEY,
  newKey: NEW_KEY,
  code: NEW_CODE,
  here,
  devices: [{ name: 'mac-mini', online: true, state: 'asked', agents: ['kimi-mini'] }, { name: 'zorin', online: false, state: 'away', agents: ['claude-zorin', 'kimi-zorin'] }],
  people: [{ name: 'jeffrey', state: 'waiting' }, { name: 'amir', state: 'waiting' }, { name: 'sam', state: 'waiting' }],
  projects: carried(),
});
const AGENTS_HERE = ['rkeychat'];
let mockAccount: AccountInfo = {
  holdsKey: !NOT_KEY_HOLDER,
  signedIn: SIGNIN === 'member' || SCENE_MEMBER || BACK_MEMBER,
  name: 'guy',
  rooms: SIGNIN === 'member' || SCENE_MEMBER ? 6 : BACK_MEMBER ? 7 : 0,
  out: SIGNIN === 'out' ? { at: Date.now() - 2 * 3_600_000, why: 'signed out', account: 'guy' } : SIGNIN === 'removed' || SIGNIN === 'kept' ? { at: Date.now() - 26 * 3_600_000, why: 'removed', account: 'guy' } : null,
  agents:
    SIGNIN === 'member' || LOST_SCENE
      ? { here: AGENTS_HERE, locked: [], kept: [], rooms: 1 }
      : SCENE === 'sibling'
        ? { here: ['kimi-mini'], locked: [], kept: [], rooms: 2 }
      : SIGNIN === 'out' || SIGNIN === 'removed'
        ? { here: [], locked: AGENTS_HERE, kept: [], rooms: 1 }
        : SIGNIN === 'kept'
          ? { here: [], locked: [], kept: AGENTS_HERE, rooms: 1 }
          : { here: [], locked: [], kept: [], rooms: 0 },
  left: NOT_KEY_HOLDER || SCENE === 'told' ? [] : [{ name: 'mac-mini', at: Date.now() - 3 * 86_400_000, why: 'signed out', locked: ['hermes-mini'], kept: [], asked: true }],
  // moving the account to a new key: the fake daemon can, the real one cannot yet
  canMove: true,
  holder: SCENE_MEMBER ? { name: LOST_MAC, here: false, online: false } : BACK_MEMBER ? { name: 'Guy phone', here: false, online: true } : SCENE === 'macbook' || NOT_KEY_HOLDER ? null : { name: DEVICE, here: true, online: true },
  move: SCENE === 'sibling' ? moveMade('asked') : null,
  changes: SCENE === 'friend' ? [{ who: 'jeffrey', at: Date.now() - 25 * 60_000, device: "Jeffrey's iPhone", oldKey: 'bip340:3aa0c94e17b2d0556e08c1f4a2975bd3c06e81fa4d27b9350a8e6c1f92d47be6', newKey: 'bip340:b81f6d20a4e37c195d02e7f8361ac4b9e0752d1c8f64a30b97e5d2c14f6a83d5', code: '582146', rooms: 2, state: 'held' }] : [],
  // the computer whose key file is gone: what is still on it
  before: SCENE === 'macbook' ? { at: new Date(new Date().setHours(10, 3, 0, 0)).getTime(), device: LOST_MAC, folders: 6, records: 6 } : null,
  found: null,
};
// the timers of a scene that plays by itself (another device answering, a friend verifying, the disk being read)
const sceneTimers: ReturnType<typeof setTimeout>[] = [];
// ?pace=0.5: a scene's own waiting, at half its length (the tests do not sit through twelve seconds)
const PACE = Math.min(1, Math.max(0.05, Number(QUERY.get('pace')) || 1));
const later = (ms: number, fn: () => void) => void sceneTimers.push(setTimeout(fn, ms * PACE));
/** What a move would carry, as the phone reads it before anything is written. */
const movePlan = (): MovePlan => ({
  holder: { name: LOST_MAC, key: OLD_KEY, online: false, seen: Date.now() - 26 * 3_600_000 },
  ...carried(),
  // made for this look and kept in memory only: written and announced at the yes, thrown away if the move is left
  newKey: NEW_KEY,
  code: NEW_CODE,
  people: ['jeffrey', 'amir', 'sam'],
  devices: DEVICES.filter((d) => d.name !== LOST_MAC).map((d) => ({ name: d.name, online: d.online, here: d.here, agents: d.here ? AGENTS_HERE : d.agents })),
  agents: { here: AGENTS_HERE, wait: ['kimi-mini', 'claude-zorin', 'kimi-zorin'], fresh: ['claude-macbook'] },
});
/** The computer that came back reads its own disk: each project's folder found, its files checked by their hashes. */
function readDisk() {
  const found = [...rooms.values()].map((r, i) => {
    const files = 40 + ((i * 37) % 90);
    return { name: r.name, folder: r.folder ?? null, files, here: i === 1 ? files - 17 : files, checked: false };
  });
  mockAccount = { ...mockAccount, found: { state: 'checking', projects: found, missingBytes: 0, aside: '~/.rkeychat/kept-2026-12-11/pearcore' } };
  tellAccount();
  found.forEach((_, i) =>
    later(1500 + i * 1300, () => {
      const f = mockAccount.found;
      if (!f) return;
      const projects = f.projects.map((p, j) => (j === i ? { ...p, checked: true } : p));
      const done = projects.every((p) => p.checked);
      mockAccount = { ...mockAccount, found: { ...f, projects, state: done ? 'done' : 'checking', missingBytes: done ? 212 * 1024 * 1024 : 0 } };
      tellAccount();
    }),
  );
}
const tellAccount = () => setTimeout(() => emit('account', { ...mockAccount, left: [...mockAccount.left] }), 30);

// ── the agents (scenes 5 to 7) ──────────────────────────────────────────────────────────────────────────────────
/** An agent taken off its project, kept to be seated again as it was: the key in the folder, in the fake daemon. */
const benched = new Map<string, { r: MockRoom; seat: Seat }>();
/**
 * A project goes silent. With `keep` its agent stays on the list (stopped, signed out, its computer off); without,
 * the agent is off the project (forgotten, waiting, taken out) until it is seated again.
 */
function bench(r: MockRoom, silence: Silence, keep = false) {
  const seat = r.seats.find((x) => x.name === silence.agent) ?? r.seats[0];
  if (seat && keep) r.participants = r.participants.map((x) => (x.name === seat.name ? { ...x, online: false } : x));
  else if (seat) {
    benched.set(seat.name, { r, seat });
    r.seats = r.seats.filter((x) => x !== seat);
    r.participants = r.participants.filter((x) => x.name !== seat.name);
  }
  r.silence = silence;
  if (listeners.size) emit('room', snapshot(r));
}
function seatAgain(name: string): MockRoom | null {
  const b = benched.get(name);
  if (!b) return null;
  benched.delete(name);
  b.r.seats = [b.seat, ...b.r.seats];
  b.r.participants = [...b.r.participants.filter((x) => x.name !== name), { name, role: 'agent', online: true, local: true }];
  b.r.silence = null;
  emit('room', snapshot(b.r));
  return b.r;
}
const setFound = (name: string, state: FoundAgent['state']) => {
  const f = mockAccount.agentsFound;
  if (!f) return;
  const agents = f.agents.map((a) => (a.name === name ? { ...a, state } : a));
  const here = agents.filter((a) => a.state === 'back').map((a) => a.name);
  mockAccount = { ...mockAccount, agentsFound: { ...f, agents }, agents: { here, locked: [], kept: [], rooms: here.length } };
  tellAccount();
};
/** This computer signs one of its agents in again, under the key in its folder: a moment of signing, then it is back. */
function signAgentIn(name: string, ms: number) {
  setFound(name, 'signing');
  later(ms, () => {
    seatAgain(name);
    setFound(name, 'back');
  });
}
/** A project's agent, named after its project (as the real ones are), wherever the fake daemon wrote its name. */
function renameAgent(r: MockRoom, to: string) {
  const from = r.seats[0]?.name;
  if (!from || from === to) return;
  r.seats = r.seats.map((x) => (x.name === from ? { ...x, name: to } : x));
  r.charter = { ...r.charter, order: r.charter.order.map((n) => (n === from ? to : n)), agents: Object.fromEntries(Object.entries(r.charter.agents).map(([k, v]) => [k === from ? to : k, v])) };
  r.participants = r.participants.map((x) => (x.name === from ? { ...x, name: to } : x));
  for (const x of r.log) {
    if (x.name === from) x.name = to;
    if (typeof x.text === 'string') x.text = x.text.split(`@${from}`).join(`@${to}`);
  }
  refreshConvs(r);
}
/** The service an agent thinks with was signed in on this computer: every agent that waited for it answers again. */
function serviceSignedIn() {
  for (const r of rooms.values()) {
    if (r.silence?.why !== 'signed-out') continue;
    const agent = r.silence.agent;
    r.silence = null;
    r.participants = r.participants.map((x) => (x.name === agent ? { ...x, online: true } : x));
    emit('room', snapshot(r));
  }
}
if (AGENT_SCENE) {
  renameAgent(peardrive, 'peardrive');
  renameAgent(pearcast, 'pearcast');
}
if (SCENE === 'agents') {
  // Scene 5. The keys are in the folders. The computer waits, once, for the phone to see it; then each agent is
  // signed in by this computer and is back, as itself, with an undo.
  const mine: [MockRoom, string][] = [[peardrive, 'peardrive'], [pearcast, 'pearcast'], [house, 'house-manager']];
  for (const [r, agent] of mine) bench(r, { why: 'waiting', agent, device: LOST_MAC, here: true, holder: 'Guy phone' });
  mockAccount = {
    ...mockAccount,
    agentsFound: {
      waitsFor: 'Guy phone',
      agents: [
        ...mine.map(([r, agent]): FoundAgent => ({ name: agent, folder: r.folder ?? '', project: r.name, state: 'waiting' })),
        // a key no project of this account knows: nothing is done with it, and the file stays
        { name: 'old-experiment', folder: '/Users/me/rKeyChat/old-experiment', project: null, state: 'unmatched' },
      ],
    },
  };
  later(12_000, () => {
    const f = mockAccount.agentsFound;
    if (!f) return;
    mockAccount = { ...mockAccount, agentsFound: { ...f, waitsFor: null } };
    tellAccount();
    mine.forEach(([, agent], i) => later(900 + i * 2600, () => benched.has(agent) && signAgentIn(agent, 1500)));
  });
}
if (SCENE === 'told') {
  // Scene 6. The phone holds the key and no folder; the MacBook signed its three agents in two minutes ago.
  for (const r of [peardrive, pearcast, house]) {
    r.app = r.app ? { ...r.app, home: { device: lostMac.ref, name: LOST_MAC } } : r.app;
    r.folder = null;
    r.seats = r.seats.map((x) => ({ ...x, dir: null }));
    r.participants = r.participants.map((x) => (x.role === 'agent' ? { ...x, local: false } : x));
  }
  mockAccount = {
    ...mockAccount,
    agentNotices: [
      { id: 'n1', agent: 'peardrive', project: peardrive.name, by: LOST_MAC, at: Date.now() - 150_000, state: 'in' },
      { id: 'n2', agent: 'pearcast', project: pearcast.name, by: LOST_MAC, at: Date.now() - 140_000, state: 'in' },
      { id: 'n3', agent: 'house-manager', project: house.name, by: LOST_MAC, at: Date.now() - 130_000, state: 'in' },
    ],
    signers: [
      { device: LOST_MAC, may: true, agents: 3 },
      { device: 'mac-mini', may: true, agents: 1 },
      { device: 'zorin', may: true, agents: 2 },
    ],
  };
}
if (SCENE === 'silent') {
  // Scene 7. Five projects, each silent for another reason.
  bench(peardrive, { why: 'stopped', agent: 'peardrive', device: DEVICE, here: true, error: 'Claude Code process exited with code 1' }, true);
  bench(pearcast, { why: 'signed-out', agent: 'pearcast', device: DEVICE, here: true, service: 'Claude' }, true);
  bench(notes, { why: 'none' });
  benched.delete('rkeychat'); // Notes has no agent at all: there is none to bring back
  bench(house, { why: 'forgotten', agent: 'house-manager', device: DEVICE, here: true });
  bench(lessons, { why: 'away', agent: 'lessons', device: 'zorin', here: false, seen: Date.now() - 2 * 86_400_000 }, true);
}
// which knock each used invitation link started, so the block under its message says how it stands
const mockKnockLinks = new Map<string, string>();
let mockKnocks: Knock[] = SIGNIN_WAITING ? [{ topic: 'knock-login-1', action: 'login', status: 'waiting', reason: null, at: Date.now() - 36 * 3_600_000, roomName: null, org: null, convTitle: null, from: null, joined: [] }] : [];
let mockAsking: LoginAsk[] = [];
// this device's own sign-in code (Account › Sign this device in)
let mockCode: DeviceCode = { status: 'none' };
/** This device's code moved on: keep it, and push it the way the daemon does (never with the code itself). */
function tellCode(patch: Partial<DeviceCode>) {
  mockCode = { ...mockCode, ...patch };
  const { code: _code, ...pushed } = mockCode;
  emit('device-code', pushed);
}
const mockCodeTimers: ReturnType<typeof setTimeout>[] = [];
(globalThis as { __mockKnock?: (topic: string, conv?: string) => void }).__mockKnock = (topic: string, conv = 'main') => {
  const r = rooms.get(topic) ?? [...rooms.values()][0];
  const title = r?.convs.get(conv)?.title ?? 'General';
  const a: LoginAsk = { topic: hex() + hex(), device: 'ed25519:' + hex(), deviceName: "Jeff's laptop", names: [{ name: 'jeff', role: 'human' }], room: r?.name ?? null, action: 'room', at: Date.now(), roomTopic: r?.topic ?? null, org: null, conv, convTitle: title };
  mockAsking.push(a);
  emit('login-ask', a);
};

function emit<K extends EventName>(name: K, data: Events[K]) {
  for (const h of listeners) (h[name] as ((d: Events[K]) => void) | undefined)?.(data);
}

export function mockEventSource(handlers: EventHandlers): EventSink {
  listeners.add(handlers);
  setTimeout(() => handlers.onOpen?.(false), 20);
  // The seat in the PearDrive redesign conversation is already thinking.
  setTimeout(() => emit('agent-state', { topic: peardrive.topic, name: 'rkeychat', conv: 'a1b2c3d4e5f60718', state: 'thinking' }), 400);
  // A recording is being downloaded: the files page shows its bar.
  setTimeout(() => emit('file-progress', { topic: peardrive.topic, hash: ON_ITS_WAY.hash, percent: ON_ITS_WAY.percent }), 300);
  // Someone at the door, and a mention, so the home feed has something to show.
  // (a device that is not signed in itself has nobody asking it)
  if (!SIGNIN_WAITING && !SCENE) {
    const ask: LoginAsk = { topic: 'ask-1', device: 'rkey:phone2', deviceName: 'guy-phone', names: [{ name: 'guy', role: 'human' }], room: null, action: 'login', at: Date.now() };
    setTimeout(() => { mockAsking.push(ask); emit('login-ask', ask); }, 900);
    if (SIGNIN === 'agents') {
      const back: LoginAsk = { topic: 'ask-agents', device: 'rkey:mini', deviceName: 'mac-mini', names: [{ name: 'guy', role: 'human' }, { name: 'kimi-mini', role: 'agent' }, { name: 'claude-mini', role: 'agent' }, { name: 'hermes-mini', role: 'agent' }], comesBack: ['hermes-mini'], room: null, action: 'login', scanned: true, at: Date.now() - 4 * 60_000 };
      setTimeout(() => { mockAsking.push(back); emit('login-ask', back); }, 950);
    }
  }
  setTimeout(() => {
    const m = msg('rkeychat', '@guy the Zorin fix is in: retry at 5 s, the slow peer is logged. Want a release?', Date.now(), 'b2c3d4e5f6071829');
    peardrive.log.push(m);
    emit('record', { topic: peardrive.topic, rec: m });
    refreshConvs(peardrive);
    emit('convs', { topic: peardrive.topic, convs: liveConvs(peardrive) });
  }, 1400);
  return {
    close() {
      listeners.delete(handlers);
    },
    connected: true,
  };
}

const find = (key: string) => {
  const r = rooms.get(key) ?? [...rooms.values()].find((x) => x.name === key);
  if (!r) throw Object.assign(new Error(`no such room: ${key}`), { status: 404 });
  return r;
};

function pushConvs(r: MockRoom) {
  refreshConvs(r);
  emit('convs', { topic: r.topic, convs: liveConvs(r) });
}

async function reply(r: MockRoom, conv: string, text: string, who?: string) {
  const seat = who ? { name: who } : r.seats[0];
  if (!seat) return;
  await sleep(900);
  emit('agent-state', { topic: r.topic, name: seat.name, conv, state: 'thinking' });
  r.convs.get(conv)!.busy = [seat.name];
  pushConvs(r);
  await sleep(1400);
  const a = act(seat.name, `reading ${r.folder ? r.folder.split('/').pop() : 'the room'}`, Date.now(), conv);
  r.log.push(a);
  emit('activity', { topic: r.topic, rec: a });
  await sleep(1800);
  const m = msg(seat.name, text, Date.now(), conv);
  r.log.push(m);
  emit('record', { topic: r.topic, rec: m });
  emit('agent-state', { topic: r.topic, name: seat.name, conv, state: 'idle' });
  r.convs.get(conv)!.busy = [];
  pushConvs(r);
}

/* ───────────── the calm proposal: an agent that works in steps ───────────── */

const calmRoom = (name: string) => (calmRooms ?? []).find((r) => r.name === name) ?? null;
const calmBusy = new Set<string>();
/** One stretch of work: the steps, each after its wait, then the answer. Nothing starts while one runs in the room. */
async function calmWork(r: MockRoom, conv: string, steps: [wait: number, text: string][], answer: string | null, who = r.seats[0]?.name) {
  if (!who || calmBusy.has(r.topic)) return;
  calmBusy.add(r.topic);
  emit('agent-state', { topic: r.topic, name: who, conv, state: 'thinking' });
  r.convs.get(conv)!.busy = [who];
  pushConvs(r);
  for (const [wait, text] of steps) {
    await sleep(wait);
    const a = act(who, text, Date.now(), conv);
    r.log.push(a);
    emit('activity', { topic: r.topic, rec: a });
  }
  calmBusy.delete(r.topic);
  if (answer == null) return; // it stops at a permission: still busy, waiting
  await sleep(900);
  const m = msg(who, answer, Date.now(), conv);
  r.log.push(m);
  emit('record', { topic: r.topic, rec: m });
  emit('agent-state', { topic: r.topic, name: who, conv, state: 'idle' });
  r.convs.get(conv)!.busy = [];
  pushConvs(r);
}
const calmSay = (r: MockRoom, text: string) => {
  const m = msg(ME, text, Date.now(), 'main');
  r.log.push(m);
  emit('record', { topic: r.topic, rec: m });
  pushConvs(r);
};
const RELEASE_STEPS: [number, string][] = [
  [1600, 'Grep: "0.3.27" in docs'],
  [1900, 'WebFetch: https://github.com/peardrive/rkeychat/releases/tag/v0.3.27-projects.1'],
  [2600, 'Edit: docs/RELEASES.md'],
  [2200, 'Bash: npm test'],
  [3400, 'Bash: npm run app:build'],
];
const RELEASE_ANSWER = 'The notes for **0.3.28** are in `docs/RELEASES.md`: the calm conversation, the bigger words and the line on the field. All 214 tests pass and the shell builds.';
let calmWorked = false;
/** Example 2: the agent is in the middle of a task when the conversation opens; pressed again, it is given another. */
function calmPlayWork() {
  const r = calmRoom('An agent at work');
  if (!r || calmBusy.has(r.topic)) return;
  if (calmWorked) calmSay(r, 'Now the same for the phone app, 0.3.23.');
  const again = calmWorked;
  calmWorked = true;
  void calmWork(r, 'main', again ? [[900, 'woken by guy'], [900, 'Read: docs/RELEASES.md'], ...RELEASE_STEPS] : RELEASE_STEPS, again ? 'Done for the phone too: **0.3.23** has its notes, and its 61 tests pass.' : RELEASE_ANSWER);
}
/** Example 3, pressed again once the first request is settled: the agent asks for something else. */
function calmPlayAsk() {
  const r = calmRoom('A permission waits');
  if (!r || calmBusy.has(r.topic)) return;
  const open = r.log.some((x) => x.kind === 'ask' && !r.log.some((y) => y.kind === 'control' && y.action === 'answer' && y.ask === x.id));
  if (open) return;
  calmSay(r, 'And the old simulators?');
  void calmWork(r, 'main', [[900, 'woken by guy'], [1300, 'Bash: xcrun simctl list devices unavailable']], null).then(() => {
    const a = askRec('claude', 'Bash', 'xcrun simctl delete unavailable', 'xcrun simctl delete unavailable', Date.now(), 'main');
    r.log.push(a);
    emit('record', { topic: r.topic, rec: a });
  });
}
/** After a request is answered in the calm proposal: the agent goes on, or says it will not. */
function calmAnswered(r: MockRoom, a: Rec, choice: string) {
  const conv = a.conv ?? 'main';
  if (choice.startsWith('reject')) return void calmWork(r, conv, [], 'Understood, I will not run it. Nothing was deleted.', a.name);
  void calmWork(r, conv, [[700, `allowed ${a.tool}: ${a.what}`], [1900, 'Bash: df -h /']], /simctl/.test(a.what ?? '') ? 'The unavailable simulators are gone: 9 GB more.' : 'Done. Three old builds are gone and the disk has **14 GB** free. The newest build and the released one are kept.', a.name);
}
if (CALM_PROPOSAL && typeof window !== 'undefined') {
  window.addEventListener('rkc-proposal-example', (e) => {
    const d = (e as CustomEvent<{ id: string; n: number }>).detail;
    if (d?.id !== 'calm') return;
    if (d.n === 2) setTimeout(calmPlayWork, 1200);
    if (d.n === 3) setTimeout(calmPlayAsk, 1200);
  });
}
/** A question in a calm project: answered after a few steps, as a real agent answers. */
function calmReply(r: MockRoom, conv: string, text: string) {
  const short = text.replace(/\s+/g, ' ').slice(0, 60);
  void calmWork(
    r,
    conv,
    [[700, `woken by ${ME}`], [1100, 'Read: README.md'], [1500, `Grep: "${short.split(' ').slice(0, 2).join(' ')}"`], [1700, 'WebFetch: https://docs.pears.com/'], [1900, 'Bash: npm test']],
    `Here is what I found for "${short}".\n\nIt took four steps: hold this answer and open **Details** to see them.`,
  );
}

export const mockApi: Api = {
  async state(key, conv) {
    await sleep(LATENCY);
    const r = key ? find(key) : null;
    // the calm proposal, example 2: the agent goes on working once its conversation is open
    if (CALM_PROPOSAL && r && r.name === 'An agent at work' && !calmWorked) setTimeout(calmPlayWork, 1500);
    return {
      device: { name: DEVICE, ref: HERE, root: LOST_SCENE ? NEW_KEY : mockAccount.holdsKey ? 'rkey:guy' : null, canHost: DEVICES[0].canHost, participants: [{ name: ME, role: 'human', ref: 'rkey:guy' }, { name: 'rkeychat', role: 'agent', ref: 'rkey:rkeychat', bridge: 'claude' }] },
      rooms: [...rooms.values()].map(summary),
      canTranscribe: false,
      current: r ? snapshot(r, conv ?? 'main') : null,
    } satisfies StateResponse;
  },
  async rooms() {
    await sleep(LATENCY);
    return [...rooms.values()].map(summary);
  },
  async log({ room: key, conv = 'main', limit, before }) {
    await sleep(LATENCY + 200);
    return page(find(key), conv, { limit, before });
  },
  async convs(key) {
    await sleep(LATENCY);
    return liveConvs(find(key));
  },
  async createConv({ room: key, title, runtime, text }) {
    await sleep(LATENCY);
    const r = find(key);
    const c: Conversation = { conv: hex(), title: title || 'New conversation', created: Date.now(), archived: false, runtime: runtime ?? null, last: null, count: 0, busy: [] };
    r.convs.set(c.conv, c);
    if (text) {
      const m = msg(ME, text, Date.now(), c.conv);
      r.log.push(m);
      setTimeout(() => emit('record', { topic: r.topic, rec: m }), 50);
    }
    setTimeout(() => pushConvs(r), 80);
    return c;
  },
  async renameConv({ room: key, conv, title }) {
    await sleep(LATENCY);
    const r = find(key);
    const c = r.convs.get(conv)!;
    c.title = title;
    setTimeout(() => pushConvs(r), 50);
    return c;
  },
  async archiveConv({ room: key, conv, archived }) {
    await sleep(LATENCY);
    const r = find(key);
    const c = r.convs.get(conv)!;
    c.archived = archived;
    setTimeout(() => pushConvs(r), 50);
    return c;
  },
  async deleteConv({ room: key, conv, deleted = true }) {
    await sleep(LATENCY);
    const r = find(key);
    if (conv === 'main') throw new ApiError(400, 'the main conversation stays');
    const c = r.convs.get(conv)!;
    c.deleted = deleted;
    c.archived = deleted;
    setTimeout(() => pushConvs(r), 50);
    return { ...c };
  },
  async setConvRuntime({ room: key, conv, runtime }) {
    await sleep(LATENCY);
    const r = find(key);
    const c = r.convs.get(conv)!;
    c.runtime = runtime;
    setTimeout(() => pushConvs(r), 50);
    return c;
  },
  async send({ room: key, as, text, conv, re, att }) {
    await sleep(LATENCY + 120);
    const r = find(key);
    if (r.closed) throw new ApiError(400, 'the owner deleted this space; it can be read, not written');
    const m = msg(as, text, Date.now(), conv || 'main', { re: re ?? [], ...(att?.length ? { att: att as never } : {}) });
    r.log.push(m);
    if (att?.length) {
      r.files.push(...att.map((a): FileEntry => ({ hash: a.hash, kind: 'file', name: a.name, path: a.path, size: a.size, mime: a.mime, by: as, ts: m.ts, local: true, providers: 1, ...((a as { url?: string }).url ? { url: (a as { url?: string }).url } : {}) })));
      setTimeout(() => emit('record', { topic: r.topic, rec: m }), 60);
      return m;
    }
    setTimeout(() => {
      emit('record', { topic: r.topic, rec: m });
      pushConvs(r);
    }, 60);
    if (CALM_PROPOSAL && !r.silence && calmRooms?.includes(r)) calmReply(r, conv || 'main', text);
    else if (!r.silence && (/@\w+/.test(text) || r.seats.length)) void reply(r, conv || 'main', `On it. (mock reply to: "${text.slice(0, 60)}")\n\nThis is **Markdown**: a list,\n\n- one\n- two\n\nand \`code\`.`);
    return m;
  },
  // the add-files window: a picked file becomes a shared file at once; a picture keeps its look (an object URL)
  async upload(room, file, name) {
    await sleep(LATENCY);
    find(room);
    const mime = file.type || 'application/octet-stream';
    return { kind: 'file', hash: hex() + hex(), name, path: `/chat/${name}`, size: file.size, mime, ...(mime.startsWith('image/') ? { url: URL.createObjectURL(file) } : {}) } as never;
  },
  async uploadLink(room, url) {
    await sleep(LATENCY + 300);
    find(room);
    const name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() ?? 'download');
    return { kind: 'file', hash: hex() + hex(), name, path: `/chat/${name}`, size: 1024 * 200, mime: /\.(png|jpe?g|gif|webp)$/i.test(name) ? 'image/png' : 'application/octet-stream' } as never;
  },
  async search({ q, room: key }) {
    await sleep(LATENCY);
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const results = [];
    for (const r of key ? [find(key)] : rooms.values()) {
      for (const x of r.log) {
        if (x.kind !== 'msg') continue;
        if (words.every((w) => x.text.toLowerCase().includes(w))) results.push({ id: x.id, ts: x.ts, name: x.name, snippet: x.text.slice(0, 120), topic: r.topic, room: r.name, conv: x.conv });
      }
    }
    return { results: results.sort((a, b) => b.ts - a.ts) };
  },
  async activity() {
    await sleep(LATENCY);
    return [];
  },
  async createProject({ folder, inside, name, home, prompt, org, via, place }) {
    await sleep(LATENCY * 3);
    const dev = home ? DEVICES.find((d) => d.ref === home || d.name === home) : DEVICES[0];
    if (!dev) throw Object.assign(new Error(`no such device: ${home}`), { status: 404 });
    if (!name && !folder) throw Object.assign(new Error('a project needs a name'), { status: 400 });
    const base = folder ? folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder : '';
    const make = (where: Device, dir: string | null) =>
      room({
        name: name || base,
        folder: dir,
        org: org ?? null,
        home: { device: where.ref, name: where.name },
        seats: [newSeat('rkeychat', dir, via ?? 'acp')],
        charter: prompt ?? '',
        convs: [{ conv: 'main', title: 'General', created: Date.now() }],
        log: [],
      });
    if (!dev.here) {
      // Its agent on another device (2026-12-13): the project is made here at once; that device's agent joins when it
      // is online (3 s here; an offline one never, here)
      const r = make(dev, null);
      r.seats = [];
      // on its way, said as that (2026-12-21); a device that is off starts it when it is on
      r.silence = { why: 'starting', here: false, device: dev.name, on: dev.online !== false, seen: dev.online ? null : Date.now() - 190 * 60_000 };
      rooms.set(r.topic, r);
      setTimeout(() => emit('rooms', [...rooms.values()].map(summary)), 50);
      if (dev.online) {
        setTimeout(() => {
          const seat = slug(name || base).slice(0, 32).replace(/-+$/, '') || 'agent';
          r.seats = [newSeat(seat, null)];
          r.participants = [...r.participants.filter((x) => x.name !== seat), { name: seat, role: 'agent', online: true, local: false }];
          r.silence = null;
          arrive(r, r.seats[0]!);
          emit('rooms', [...rooms.values()].map(summary));
          emit('room', snapshot(r));
        }, 3000);
      }
      return { room: summary(r), seat: null, starts: { name: dev.name, online: dev.online } };
    }
    const forOrg = org ? [...places, ...learned()].find((p) => p.orgs.some((o) => o.toLowerCase() === org.toLowerCase())) : null;
    const baseDir = place ?? forOrg?.path ?? workspace;
    // like the daemon: a folder that already is a project's is where the new one goes, never a second project
    const into = folder && (inside || [...rooms.values()].some((x) => x.folder === folder));
    if (into && !name) throw Object.assign(new Error('a project needs a name'), { status: 400 });
    const dir = folder ? (into ? `${folder.replace(/\/+$/, '')}/${slug(name ?? '')}` : folder) : `${baseDir}/${slug(name || base)}`;
    if ([...rooms.values()].some((x) => x.folder === dir)) throw Object.assign(new Error(`${dir} is already a project`), { status: 400 });
    const r = make(dev, dir);
    r.log.push(arrivedRec(r.seats[0]!, Date.now()));
    rooms.set(r.topic, r);
    setTimeout(() => emit('rooms', [...rooms.values()].map(summary)), 50);
    return { room: summary(r), seat: 'rkeychat' };
  },
  async devices() {
    await sleep(LATENCY);
    return SIGNIN_WAITING || mockAccount.out ? DEVICES.filter((d) => d.here) : DEVICES.map((d) => ({ ...d }));
  },
  async account() {
    await sleep(LATENCY);
    return { ...mockAccount, left: [...mockAccount.left] };
  },
  async movePlan() {
    await sleep(LATENCY * 2);
    if (mockAccount.holdsKey) throw new ApiError(400, 'this device holds the account key: there is nothing to move');
    if (!mockAccount.signedIn) throw new ApiError(400, 'this device is not in an account');
    return movePlan();
  },
  // The new key is made on `to` (this device when left out). Nothing is deleted: the old lists stay, the device
  // that held the old key is listed as retired. The other devices and the other people answer in their own time;
  // here one device and one person answer by themselves after a while, so the page is seen moving.
  async moveAccount({ to, retire }) {
    await sleep(1400);
    // the move was made on this device and cut off before it reached every project: asked again, it takes the rest
    if (mockAccount.move?.here === 'made' && mockAccount.move.projects.left) {
      const m = mockAccount.move;
      mockAccount = { ...mockAccount, signedIn: false, holder: { name: m.to, here: true, online: true }, move: { ...m, projects: { ...m.projects, owned: m.projects.owned + (m.projects.left ?? 0), left: 0 } } };
      tellAccount();
      return { ...mockAccount, left: [...mockAccount.left] };
    }
    if (mockAccount.holdsKey) throw new ApiError(400, 'this device holds the account key: there is nothing to move');
    if (retire !== LOST_MAC) throw new ApiError(400, `the account key is not on ${retire}`);
    const target = DEVICES.find((d) => (to ? d.name === to : d.here));
    if (!target) throw new ApiError(400, `not one of your devices: ${to}`);
    if (!target.online) throw new ApiError(400, `${target.name} is offline: a key can only be made on a device that is here to make it`);
    const gone = DEVICES.findIndex((d) => d.name === LOST_MAC);
    if (gone >= 0) DEVICES.splice(gone, 1);
    for (const d of DEVICES) d.key = d === target;
    const others = DEVICES.filter((d) => d !== target && !d.here);
    mockAccount = {
      ...mockAccount,
      holdsKey: target.here,
      signedIn: !target.here,
      holder: { name: target.name, here: target.here, online: true },
      move: { ...moveMade(target.here ? 'made' : 'followed'), at: Date.now(), to: target.name, devices: others.map((d) => ({ name: d.name, online: d.online, state: d.online ? ('asked' as const) : ('away' as const), agents: d.agents })) },
    };
    // 'cut': one project could not be moved. It is still under the old key, so this device is still in that account
    if (SCENE === 'cut' && mockAccount.move) {
      const c = carried();
      mockAccount = { ...mockAccount, signedIn: true, holder: { name: LOST_MAC, here: false, online: false }, move: { ...mockAccount.move, projects: { ...c, owned: c.owned - 1, left: 1 } } };
    }
    tellAccount();
    const patch = (fn: (m: KeyMove) => KeyMove) => { if (mockAccount.move) { mockAccount = { ...mockAccount, move: fn(mockAccount.move) }; tellAccount(); } };
    later(9000, () => patch((m) => ({ ...m, devices: m.devices.map((d) => (d.state === 'asked' ? { ...d, state: 'moved' as const } : d)) })));
    later(17000, () => patch((m) => ({ ...m, people: m.people.map((x) => (x.name === 'jeffrey' ? { ...x, state: 'allowed' as const, proofs: ['code', 'call'] } : x)) })));
    return { ...mockAccount, left: [...mockAccount.left] };
  },
  // Another device of the account made the move; this is this device's own answer, given by its person.
  async moveAnswer({ follow }) {
    await sleep(LATENCY * 4);
    const m = mockAccount.move;
    if (!m || (m.here !== 'asked' && m.here !== 'refused' && m.here !== 'followed')) throw new ApiError(400, 'no move is waiting for an answer on this device');
    if (follow) {
      const gone = DEVICES.findIndex((d) => d.name === m.from);
      if (gone >= 0) DEVICES.splice(gone, 1);
      for (const d of DEVICES) d.key = d.name === m.to;
      mockAccount = { ...mockAccount, holder: { name: m.to, here: false, online: true }, move: { ...m, here: 'followed', devices: m.devices.map((d) => (d.name === DEVICE ? { ...d, state: 'moved' as const } : d)) } };
    } else {
      if (!DEVICES.some((d) => d.name === m.from)) DEVICES.splice(1, 0, lostMac);
      for (const d of DEVICES) d.key = d.name === m.from;
      mockAccount = { ...mockAccount, holder: { name: m.from, here: false, online: false }, move: { ...m, here: 'refused', devices: m.devices.map((d) => (d.name === DEVICE ? { ...d, state: 'refused' as const } : d)) } };
    }
    tellAccount();
    return { ...mockAccount, left: [...mockAccount.left] };
  },
  // Another person's account moved to a new key: this person's own answer. Allowed, refused, or held again.
  async keyChange({ who, allow, refuse, undo, proofs }) {
    await sleep(LATENCY * 3);
    const c = (mockAccount.changes ?? []).find((x) => x.who === who);
    if (!c) throw new ApiError(400, `no new key of @${who} is waiting here`);
    const next = undo ? { ...c, state: 'held' as const, proofs: [] } : allow ? { ...c, state: 'allowed' as const, proofs: proofs ?? [] } : refuse ? { ...c, state: 'refused' as const, proofs: [] } : c;
    mockAccount = { ...mockAccount, changes: (mockAccount.changes ?? []).map((x) => (x.who === who ? next : x)) };
    tellAccount();
    return { ...mockAccount, left: [...mockAccount.left] };
  },
  async signOut({ keepAgents } = {}) {
    await sleep(LATENCY * 4);
    if (!mockAccount.signedIn) throw new ApiError(400, 'this device is not signed in to an account');
    const left = [...rooms.values()].map((r) => r.name);
    rooms.clear();
    // everything that runs here is locked out with the device; a wish to keep the agents is answered on the account's device
    const agents = mockAccount.agents?.here ?? [];
    mockAccount = { ...mockAccount, signedIn: false, rooms: 0, out: { at: Date.now(), why: 'signed out', account: 'guy' }, agents: { here: [], locked: agents, kept: [], rooms: agents.length ? 1 : 0 } };
    setTimeout(() => emit('rooms', []), 30);
    tellAccount();
    return { signedOut: true as const, account: 'guy', left, kept: agents.length ? ['rKeyChat Lab'] : [], told: left.length, agents, asked: !!keepAgents && agents.length > 0 };
  },
  async deviceAgents({ device, keep }) {
    await sleep(LATENCY * 2);
    if (!mockAccount.holdsKey) throw new ApiError(400, 'this is done on the device that holds the account key; this one does not');
    const d = mockAccount.left.find((x) => x.name === device);
    if (!d) throw new ApiError(400, `not one of your devices: ${device}`);
    const from = keep ? (d.locked ?? []) : (d.kept ?? []);
    if (!from.length) throw new ApiError(400, keep ? `no agent of ${device} is locked out` : `no agent of ${device} is in a project of yours`);
    mockAccount = { ...mockAccount, left: mockAccount.left.map((x) => (x.name === device ? { ...x, locked: keep ? [] : from, kept: keep ? from : [], asked: false } : x)) };
    tellAccount();
    return keep ? { device, kept: from.map((name) => ({ name, rooms: ['rKeyChat Lab'] })) } : { device, locked: from };
  },
  async removeDevice({ device, keepAgents }) {
    await sleep(LATENCY * 3);
    if (!mockAccount.holdsKey) throw new ApiError(400, 'a device is removed from the device that holds the account key; this one does not');
    const i = DEVICES.findIndex((d) => d.ref === device || d.name === device);
    if (i < 0) throw new ApiError(400, `not one of your devices: ${device}`);
    if (DEVICES[i].here) throw new ApiError(400, 'this device holds the account key: it is not removed from its own account');
    const [d] = DEVICES.splice(i, 1);
    // everything that runs on it goes with it, unless the owner said to keep its agents
    const runs = d.agents ?? [];
    mockAccount = { ...mockAccount, left: [{ name: d.name, at: Date.now(), why: 'removed', locked: keepAgents ? [] : runs, kept: keepAgents ? runs : [], asked: false }, ...mockAccount.left.filter((x) => x.name !== d.name)] };
    tellAccount();
    return { removed: d.name, rooms: rooms.size, why: 'removed', agents: keepAgents ? [] : runs, stays: keepAgents ? runs.map((name) => ({ name, rooms: ['rKeyChat Lab'] })) : [] };
  },
  async pendingProjects() {
    await sleep(LATENCY);
    const answered = new Set([...rooms.values()].map((r) => r.app?.request).filter(Boolean));
    return requests.filter((p) => !answered.has(p.id));
  },
  async renameRoom({ room: key, name }) {
    await sleep(LATENCY);
    const r = find(key);
    r.name = name;
    if (r.app) r.app = { ...r.app, name };
    setTimeout(() => emit('rooms', [...rooms.values()].map(summary)), 50);
    return { ok: true };
  },
  async setRoomOrg({ room: key, org }) {
    await sleep(LATENCY);
    const r = find(key);
    r.org = org && org.trim() ? org.trim() : null;
    if (r.app) r.app = { ...r.app, org: r.org };
    setTimeout(() => emit('rooms', [...rooms.values()].map(summary)), 50);
    return summary(r);
  },
  async removeRoom({ room: key, everyone, files }) {
    await sleep(LATENCY);
    const r = find(key);
    if (everyone && !(r.mine !== false && HOLDER)) throw new ApiError(400, 'only the device that holds this space can delete it for everyone; from here it can be proposed');
    if (files && !r.folder) throw new ApiError(400, 'this project has no folder on this device');
    rooms.delete(r.topic);
    mockProposals = mockProposals.filter((p) => p.topic !== r.topic);
    setTimeout(() => { emit('rooms', [...rooms.values()].map(summary)); emit('proposals', mockProposals); }, 50);
    return { removed: true, topic: r.topic, seats: r.seats.map((s) => s.name), folder: r.folder, everyone: !!everyone, trashed: files && r.folder ? `/Users/me/.Trash/${r.folder.split('/').pop()}` : null, folderError: null };
  },
  async proposals() {
    await sleep(LATENCY);
    return mockProposals;
  },
  async proposeDelete({ room: key, files }) {
    await sleep(LATENCY);
    const r = find(key);
    if (r.mine !== false && HOLDER) throw new ApiError(400, 'this device holds the space: it can delete it itself');
    if (r.mine === false) throw new ApiError(400, "only the owner's own devices can propose deleting a space");
    const home = r.app?.home?.name ?? 'macbook';
    const had = mockProposals.find((p) => p.topic === r.topic && p.files === !!files);
    const p: Proposal = had ?? { id: `p${id().slice(1, 9)}`, topic: r.topic, room: r.name, what: 'delete', files: !!files, by: ME, device: DEVICE, ts: Date.now(), mine: true, canApprove: false, folder: null, home };
    if (!had) mockProposals = [p, ...mockProposals];
    setTimeout(() => emit('proposals', mockProposals), 50);
    return { proposed: p.id, room: r.name, files: !!files, asked: home };
  },
  async answerProposal({ room: key, id: pid, choice, files }) {
    await sleep(LATENCY);
    const p = mockProposals.find((x) => x.id === pid);
    if (!p) throw new ApiError(400, 'that proposal is no longer open');
    if (choice === 'approve') return mockApi.removeRoom({ room: key, everyone: true, files: (files ?? p.files) && !!find(key).folder });
    mockProposals = mockProposals.filter((x) => x.id !== pid);
    setTimeout(() => emit('proposals', mockProposals), 50);
    return { ok: true, choice };
  },
  async files(key) {
    await sleep(LATENCY);
    return [...find(key).files].sort((a, b) => b.ts - a.ts).map((f) => (waits(f) ? { ...f, waits: true } : f));
  },
  // like the daemon: says how far it is while it downloads, answers when the file is here, and gives the reason
  // when nobody online has it
  async fetchFile({ room: key, hash }) {
    const r = find(key);
    const f = r.files.find((x) => x.hash.startsWith(hash));
    if (!f) throw Object.assign(new Error('no such file in this room'), { status: 404 });
    if (!f.local && f.providers === 0) {
      // a file no device holds answers at once: there is nobody to wait for
      if (f.held?.state !== 'nobody') await sleep(LATENCY * 2);
      throw new ApiError(504, noHolder(f));
    }
    if (!f.local) {
      f.fetching = true;
      for (const percent of [4, 22, 47, 71, 93]) {
        emit('file-progress', { topic: r.topic, hash: f.hash, percent });
        await sleep(LATENCY * 1.5);
      }
      f.local = true;
      f.fetching = false;
      f.providers += 1; // this device holds it now
      emit('file-progress', { topic: r.topic, hash: f.hash, percent: 100, done: true });
    }
    return { ...f, path: `/Users/me/.rkeychat/cache/${f.hash.slice(0, 12)}-${f.name}` };
  },
  // like the daemon: the other project gets the file as its own (added there, never moved); one nobody holds fails
  async shareTo({ from, to, hash }) {
    await sleep(LATENCY + 200);
    const f = find(from).files.find((x) => x.hash.startsWith(hash));
    if (!f) throw Object.assign(new Error('no such file in that room'), { status: 404 });
    const dst = find(to);
    if (dst.closed) throw new ApiError(403, 'that space was deleted by its owner: nothing can be shared into it');
    if (!f.local && f.providers === 0) throw new ApiError(409, `it is not on this device, and it could not be brought down (${noHolder(f)})`);
    return { kind: 'file', hash: f.hash, name: f.name, path: f.path, size: f.size ?? 0, mime: f.mime ?? 'application/octet-stream', ...((f as { url?: string }).url ? { url: (f as { url?: string }).url } : {}) } as never;
  },
  // like the daemon: the copy on this device goes, the others keep theirs
  async removeFile({ room: key, hash }) {
    await sleep(LATENCY);
    const r = find(key);
    const f = r.files.find((x) => x.hash.startsWith(hash));
    if (!f) throw Object.assign(new Error('no such file in this room'), { status: 404 });
    if (f.fetching) throw new ApiError(400, 'that file is still downloading');
    f.local = false;
    f.providers = Math.max(0, f.providers - 1);
    emit('file-removed', { topic: r.topic, hash: f.hash });
    return { hash: f.hash, removed: true, deleted: true, kept: null };
  },
  // like the daemon: gone for everyone, from every list (only the project's owner may)
  async deleteFiles({ room: key, hashes }) {
    await sleep(LATENCY);
    const r = find(key);
    if (!(r.mine !== false && HOLDER)) throw new ApiError(403, "only the room's admins can delete files");
    const gone = r.files.filter((f) => hashes.some((h) => f.hash.startsWith(h)));
    if (!gone.length) throw new ApiError(404, 'no such file in this room');
    r.files = r.files.filter((f) => !gone.includes(f));
    setTimeout(() => emit('files', { topic: r.topic }), 50);
    return { deleted: gone.map((f) => f.hash) };
  },
  // Signing a device in (docs/how-a-device-signs-in.md). This device shows its code: a device of the account answers
  // after three seconds; this device's person is asked (yes or no); after a yes the other device says yes four
  // seconds later. So the whole of it can be watched, and pressed, on the dev page.
  async showDeviceCode() {
    await sleep(LATENCY);
    if (mockCode.status === 'waiting' || mockCode.status === 'confirm' || mockCode.status === 'asked') return { ...mockCode };
    for (const t of mockCodeTimers.splice(0)) clearTimeout(t);
    mockCode = { status: 'waiting', code: `pearcore://3mJr7AoUXx2WqdLoGiN${hex().replace(/[0-9]/g, 'K')}`, topic: hex() + hex() + hex() + hex(), expires: Date.now() + 60 * 60_000, reason: null, account: null, by: null, joined: null, device: { name: DEVICE, ref: 'ed25519:' + hex() + hex() } };
    // (the computer that comes back is answered by the phone, which holds the account's new key)
    mockCodeTimers.push(setTimeout(() => tellCode(SCENE === 'macbook' ? { status: 'confirm', account: ME, by: 'Guy phone', accountKey: NEW_KEY, byKey: thePhone.ref } : { status: 'confirm', account: ME, by: 'macbook', accountKey: 'bip340:9c41d07be25a' + hex(), byKey: 'ed25519:71f3a8c02d6e' + hex() }), 3000));
    return { ...mockCode };
  },
  async confirmDeviceCode() {
    await sleep(LATENCY);
    if (mockCode.status !== 'confirm') throw new ApiError(400, "no device has answered this device's code");
    tellCode({ status: 'asked' });
    mockCodeTimers.push(setTimeout(() => {
      if (SCENE === 'macbook') {
        // signed in again, as a new device under the new key: the account's projects come back, and it reads its disk
        for (const r of roomsBefore) rooms.set(r.topic, r);
        DEVICES.push({ ...thePhone, key: true }, theMini, theZorin);
        mockAccount = { ...mockAccount, signedIn: true, rooms: rooms.size, before: null, holder: { name: 'Guy phone', here: false, online: true }, move: { ...moveMade('followed'), devices: [{ name: 'mac-mini', online: true, state: 'moved', agents: ['kimi-mini'] }, { name: 'zorin', online: false, state: 'away', agents: ['claude-zorin', 'kimi-zorin'] }] } };
        emit('rooms', [...rooms.values()].map(summary));
        readDisk();
      }
      tellCode({ status: 'joined', joined: [...rooms.values()].map((r) => r.name) });
    }, 4000));
    const { code: _code, ...v } = mockCode;
    return v;
  },
  async refuseDeviceCode() {
    await sleep(LATENCY);
    if (mockCode.status !== 'confirm') throw new ApiError(400, 'no device is waiting for an answer here');
    for (const t of mockCodeTimers.splice(0)) clearTimeout(t);
    tellCode({ status: 'failed', reason: `you said no to ${mockCode.by}` });
    const { code: _code, ...v } = mockCode;
    return v;
  },
  async deviceCode() {
    await sleep(LATENCY / 2);
    return { ...mockCode };
  },
  async cancelDeviceCode() {
    await sleep(LATENCY);
    for (const t of mockCodeTimers.splice(0)) clearTimeout(t);
    mockCode = { status: 'none' };
    emit('device-code', mockCode);
    return { ...mockCode };
  },
  // The account's device answers a new device's code. The new device asks its own person first (`seen`), so the
  // request to say yes or no to comes a moment later, as an event. A code with "bob" in it is a device that is
  // already somebody else (it refuses); one with "slow" has not heard the answer yet; one with "nope" is a new
  // device whose person says no.
  async addDevice(code) {
    await sleep(LATENCY * 2);
    if (!/^pearcore:\/\//.test(code.trim())) throw new ApiError(400, "that isn't a pearcore link");
    if (/bob/i.test(code)) throw new ApiError(400, 'this device is already @bob and is in 1 room(s). Logging in as "guy" would replace that identity');
    const topic = hex() + hex() + hex() + hex();
    const ask: LoginAsk = { topic, device: 'ed25519:4665a6ec194a' + hex(), deviceName: 'thinkpad', names: [{ name: ME, role: 'human' }], room: null, action: 'login', scanned: true, at: Date.now() };
    const arrive = () => {
      mockAsking.push(ask);
      emit('login-ask', ask);
    };
    const self = { account: ME, accountKey: 'bip340:9c41d07be25a' + hex(), device: DEVICE, deviceKey: 'ed25519:5be2c7a1904f' + hex() };
    if (/nope/i.test(code)) return { topic, action: 'device', waiting: true, seen: true, self };
    setTimeout(arrive, /slow/i.test(code) ? 3000 : 1800);
    return { topic, action: 'device', waiting: true, seen: !/slow/i.test(code), self };
  },
  async invitePeer({ org }) {
    await sleep(LATENCY);
    return { code: `pearcore://3mJr7AoUXx2WqdLoGiN${hex().replace(/[0-9]/g, 'P')}`, topic: hex() + hex() + hex() + hex(), expires: Date.now() + 60 * 60_000, room: null, roomName: org ?? null, action: org ? 'org' : 'contact' } as never;
  },
  async addToOrg({ name, org }) {
    await sleep(LATENCY);
    return { name, org, added: [`${org} projects`], failed: [] };
  },
  async addAgent({ name, projects, home }) {
    await sleep(LATENCY + 500);
    // another computer: asked, and its agent comes a moment later (the daemon's 'agent-ask')
    const dev = home && home !== 'here' ? DEVICES.find((d) => (d.ref === home || d.name === home) && !d.here) : null;
    if (dev) {
      // asked: said at once as on its way (or as waiting for a computer that is off), never as "no agent"
      for (const topic of projects) {
        const r = rooms.get(topic);
        if (!r || r.seats.length) continue;
        r.silence = { why: 'starting', here: false, device: dev.name, on: dev.online !== false, seen: dev.online ? null : Date.now() - 190 * 60_000 };
        setTimeout(() => emit('room', snapshot(r)), 40);
      }
      if (dev.online !== false) setTimeout(() => void this.addAgent({ name, projects, home: 'here', agent: 'claude' }), 3000);
      return { name, asked: dev.name, online: dev.online !== false };
    }
    AGENT_NAMES.add(name);
    // the agent is in each project it was given, and answers there
    for (const topic of projects) {
      const r = rooms.get(topic);
      if (!r || r.seats.some((x) => x.name === name)) continue;
      const seat = newSeat(name, r.folder);
      r.seats = [...r.seats, seat];
      arrive(r, seat);
      r.participants = [...r.participants.filter((x) => x.name !== name), { name, role: 'agent', online: true, local: true }];
      r.charter = { ...r.charter, order: [...r.charter.order.filter((n) => n !== name), name], agents: { ...r.charter.agents, [name]: { wake: 'order' } } };
      r.silence = null;
      setTimeout(() => emit('room', snapshot(r)), 40);
    }
    return { name };
  },
  async agentBack({ agent, undo }) {
    await sleep(LATENCY);
    if (undo) {
      const r = [...rooms.values()].find((x) => x.seats.some((seat) => seat.name === agent));
      if (!r) throw new ApiError(404, `@${agent} is in no project on this computer`);
      bench(r, { why: 'forgotten', agent, device: DEVICE, here: true });
      setFound(agent, 'out');
      return mockAccount;
    }
    if (!benched.has(agent)) throw new ApiError(404, `no key of @${agent} was found on this computer`);
    signAgentIn(agent, 1500);
    return mockAccount;
  },
  async agentNotice({ id: noticeId, act: what }) {
    await sleep(LATENCY);
    const notices = mockAccount.agentNotices ?? [];
    if (what === 'seen') {
      mockAccount = { ...mockAccount, agentNotices: notices.map((n) => ({ ...n, seen: true })) };
      tellAccount();
      return mockAccount;
    }
    const n = notices.find((x) => x.id === noticeId);
    if (!n) throw new ApiError(404, 'no such notice');
    const r = [...rooms.values()].find((x) => x.name === n.project);
    if (what === 'undo') {
      // the account key takes it out, and the computer that signed it in cannot do so again until it is allowed
      if (r) bench(r, { why: 'out', agent: n.agent, device: DEVICE, here: true });
    } else {
      seatAgain(n.agent);
    }
    mockAccount = { ...mockAccount, agentNotices: notices.map((x) => (x.id === n.id ? { ...x, state: what === 'undo' ? 'out' : 'in', seen: true } : x)) };
    tellAccount();
    return mockAccount;
  },
  async agentSigner({ device, may }) {
    await sleep(LATENCY);
    mockAccount = { ...mockAccount, signers: (mockAccount.signers ?? []).map((x) => (x.device === device ? { ...x, may } : x)) };
    tellAccount();
    return mockAccount;
  },
  async agentStart({ room: key, agent }) {
    await sleep(LATENCY + 900);
    const r = find(key);
    if (r.silence?.why !== 'stopped' || r.silence.agent !== agent) throw new ApiError(400, `@${agent} is not stopped here`);
    r.silence = null;
    r.participants = r.participants.map((x) => (x.name === agent ? { ...x, online: true } : x));
    emit('room', snapshot(r));
    return { started: agent };
  },
  async bringDevices(key) {
    await sleep(LATENCY);
    find(key);
    return { added: [] };
  },
  async offerInvitation(key) {
    await sleep(LATENCY);
    const r = find(key);
    // the shape of the real thing: a pearcore link (base58 after the prefix), an hour, a topic to cancel it by
    return { code: `pearcore://3mJr7AoUXx2Wqd${(hex() + hex() + hex()).replace(/[0-9]/g, 'K')}`, topic: hex() + hex() + hex() + hex(), expires: Date.now() + 60 * 60_000, room: r.name, action: 'room' };
  },
  async cancelInvitation(topic) {
    await sleep(LATENCY);
    return { cancelled: topic };
  },
  // What a pearcore link in a message is, as the daemon reads it (Login.describe). The mock tells by the letters
  // after the prefix: …Space… another app's space, …Device… a new device's code, …Mine… an invitation made here,
  // …Bad… not a whole link; any other is an invitation, which says how its knock stands once it was used.
  async readLink(link) {
    await sleep(LATENCY);
    const l = link.trim();
    if (!/^pearcore:\/\/\w{8,}/.test(l) || /Bad/.test(l)) return { kind: 'unknown' };
    if (/Space/.test(l)) return { kind: 'space', name: 'Family photos' };
    if (/Device/.test(l)) return { kind: 'device' };
    if (/Mine/.test(l)) return { kind: 'room', mine: true, room: 'Leaf Note', expires: now + 42 * 60_000, used: false };
    const k = mockKnockLinks.get(l);
    const knock = k ? mockKnocks.find((x) => x.topic === k) : undefined;
    return knock ? { kind: 'room', knock: { topic: knock.topic, status: knock.status, reason: knock.reason, roomName: knock.roomName, org: knock.org, from: knock.from } } : { kind: 'room' };
  },
  // Join with key: a pearcore link knocks and waits, as on the daemon; "Stop asking" takes it away
  async claimInvitation(code) {
    await sleep(LATENCY);
    if (!/^pearcore:\/\//.test(code.trim())) throw new ApiError(400, "that isn't a pearcore link");
    const k: Knock = { topic: hex() + hex(), action: 'room', status: 'waiting', reason: null, at: Date.now(), roomName: 'Memo by Anjou', org: 'Anjou', convTitle: 'General', from: 'jeffrey', joined: [] };
    mockKnocks.push(k);
    mockKnockLinks.set(code.trim(), k.topic);
    emit('knocks', { knocks: [...mockKnocks], asking: [...mockAsking] });
    return { waiting: true, action: 'room', knock: k };
  },
  async knocks() {
    await sleep(LATENCY);
    return { knocks: [...mockKnocks] };
  },
  async stopKnock(topic) {
    await sleep(LATENCY);
    mockKnocks = mockKnocks.filter((k) => k.topic !== topic);
    emit('knocks', { knocks: [...mockKnocks], asking: [...mockAsking] });
    return { stopped: topic };
  },
  // an agent of yours into another project (a visitor): in at once, like the daemon's own sign-in of a local agent
  async addMember({ room: key, name }) {
    await sleep(LATENCY);
    const r = find(key);
    const p = r.participants.find((x) => x.name === name);
    if (p) p.status = 'active';
    else r.participants.push({ name, role: 'agent', online: true, local: false, status: 'active' });
    r.gone = r.gone.filter((g) => g.name !== name);
    emit('room', snapshot(r));
    return { added: name };
  },
  async agentWhere(name) {
    await sleep(LATENCY);
    const slug = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
    const all = [...rooms.values()];
    const seat = all.find((r) => r.seats.some((x) => x.name === name));
    const home = all.find((r) => slug(r.name) === name)?.topic ?? (seat && seat.seats.find((x) => x.name === name)?.dir?.includes('/agents/') ? 'none' : seat?.topic ?? null);
    return { name, home, device: seat ? DEVICE : null, local: !!seat, rooms: all.filter((r) => r.participants.some((x) => x.name === name && x.role === 'agent' && x.status !== 'revoked')).map((r) => ({ name: r.name, topic: r.topic })) };
  },
  async allowMember({ name, wake }) {
    await sleep(LATENCY);
    return { name, wake };
  },
  // like the daemon: the removal is at once, the person stays in the list with the undo beside them
  async removeMember({ room: key, name, everywhere = false }) {
    await sleep(LATENCY);
    const here = find(key);
    if (here.mine === false || !HOLDER) throw new ApiError(400, 'only the room owner can remove someone');
    if (name === ME) throw new ApiError(400, 'that is you: a device of yours is removed under Settings, Devices');
    const out: string[] = [];
    for (const r of everywhere ? [...rooms.values()].filter((x) => x.mine !== false) : [here]) {
      const p = r.participants.find((x) => x.name === name && x.status !== 'revoked');
      if (!p) {
        if (r === here) throw new ApiError(400, `nobody called ${name} in this room`);
        continue;
      }
      p.status = 'revoked';
      p.online = false;
      r.gone = [{ name, role: p.role, how: 'removed', at: Date.now() }, ...r.gone.filter((g) => g.name !== name)];
      out.push(r.name);
      emit('room', snapshot(r));
    }
    if (everywhere) {
      if (!removedEverywhere.some((e) => e.name === name)) removedEverywhere.push({ name, at: Date.now() });
      for (const r of rooms.values()) emit('room', snapshot(r)); // like the daemon: every room says again who is out everywhere
    }
    return { removed: name, rooms: out, everywhere };
  },
  async addBackMember({ room: key, name, everywhere = false }) {
    await sleep(LATENCY);
    const here = key ? find(key) : null;
    const g = here?.gone.find((x) => x.name === name);
    if (here && !g) throw new ApiError(400, `${name} was not removed from this room`);
    if (g && g.how === 'left') throw new ApiError(400, `${name} left by themselves: invite them again`);
    const back: string[] = [];
    for (const r of everywhere ? [...rooms.values()].filter((x) => x.mine !== false) : here ? [here] : []) {
      if (!r.gone.some((x) => x.name === name && x.how === 'removed')) continue;
      r.gone = r.gone.filter((x) => x.name !== name);
      const p = r.participants.find((x) => x.name === name);
      if (p) p.status = 'active';
      else r.participants.push({ name, role: 'human', online: false, local: false, status: 'active' });
      back.push(r.name);
      emit('room', snapshot(r));
    }
    if (everywhere) {
      const i = removedEverywhere.findIndex((e) => e.name === name);
      if (i >= 0) removedEverywhere.splice(i, 1);
      for (const r of rooms.values()) emit('room', snapshot(r));
    }
    return { back: name, rooms: back, everywhere, devices: [], older: back.length ? ['iPhone'] : [] };
  },
  async hideMember({ room: key, name, hidden }) {
    await sleep(LATENCY);
    const r = find(key);
    const g = r.gone.find((x) => x.name === name);
    if (!g) throw new ApiError(400, `${name} is not in the removed list of this room`);
    g.hidden = hidden;
    emit('room', snapshot(r));
    return { name, hidden };
  },
  async removedEverywhere() {
    await sleep(LATENCY);
    return removedEverywhere.map((e) => ({ ...e, rooms: [...rooms.values()].filter((r) => r.gone.some((g) => g.name === e.name && g.how === 'removed')).map((r) => r.name) }));
  },
  async people() {
    await sleep(LATENCY);
    return { local: [{ name: 'rkeychat', role: 'agent', local: true }], known: [{ name: 'jeffrey', role: 'human', from: 'Family' }, { name: 'kimi-mini', role: 'agent', from: 'PearDrive' }] };
  },
  async agents() {
    await sleep(LATENCY);
    return [{ name: 'rkeychat', bridge: 'claude', via: 'acp', dir: '/Users/me/Anjou/peardrive', rooms: [...rooms.values()].filter((r) => r.seats.length).map((r) => ({ name: r.name, topic: r.topic, enrolled: true, state: 'idle' as const, busy: false })) }];
  },
  async asks() {
    await sleep(LATENCY);
    const asks: OpenAsk[] = [];
    for (const r of rooms.values()) for (const x of r.log) if (x.kind === 'ask' && (x.expires ?? 0) > Date.now() && !r.log.some((y) => y.kind === 'control' && y.action === 'answer' && y.ask === x.id)) asks.push({ ...x, topic: r.topic, room: r.name } as OpenAsk);
    return { asks };
  },
  async answerAsk({ room: key, ask, choice }) {
    await sleep(LATENCY);
    const r = find(key);
    const a = r.log.find((x) => x.kind === 'ask' && x.id === ask);
    if (!a) throw new Error('no such ask in this room');
    if (r.log.some((y) => y.kind === 'control' && y.action === 'answer' && y.ask === ask)) throw new Error('already answered');
    const rec: Rec = { id: id(), kind: 'control', action: 'answer', ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: a.conv ?? 'main', ask, choice };
    r.log.push(rec);
    setTimeout(() => emit('record', { topic: r.topic, rec }), 60);
    if (CALM_PROPOSAL && calmRooms?.includes(r)) setTimeout(() => calmAnswered(r, a, choice), 400);
    return rec;
  },
  async grants(key) {
    await sleep(LATENCY);
    const r = find(key);
    const g = mockGrants.get(r.topic) ?? [];
    return { folder: r.folder ?? null, beside: r.folder ? r.folder.replace(/\/[^/]+$/, '') : null, home: '/Users/me', grants: g, owner: true };
  },
  async grant({ room: key, folder, rule, revoke }) {
    await sleep(LATENCY);
    const r = find(key);
    const home = '/Users/me';
    const f = folder ? folder.replace(/^~(?=\/|$)/, home) : null;
    if (f && (f === home || /\/_[^/]*(\/|$)/.test(f) || /\/\.ssh(\/|$)/.test(f))) throw new Error(`${folder}: not a folder a grant can open`);
    const ruleOf = rule ?? `Read(/${f}/**)`;
    const list = (mockGrants.get(r.topic) ?? []).filter((g) => g.rule !== ruleOf);
    if (!revoke) list.push({ rule: ruleOf, label: f ? `read anything in ${f.replace(home, '~')}` : ruleOf, by: ME, ts: Date.now(), from: 'settings' });
    mockGrants.set(r.topic, list);
    const rec: Rec = { id: id(), kind: 'control', action: 'grant', ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: 'main', rule: ruleOf, revoke: revoke || undefined };
    return { ...rec, grants: list };
  },
  async loginAsks() {
    await sleep(LATENCY);
    return { asking: [...mockAsking] };
  },
  async loginGrant(topic) {
    await sleep(LATENCY);
    const a = mockAsking.find((x) => x.topic === topic);
    mockAsking = mockAsking.filter((x) => x.topic !== topic);
    // a device signed in is a device of the account from then on
    if (a?.scanned && !DEVICES.some((d) => d.name === a.deviceName)) DEVICES.push({ ref: a.device, name: a.deviceName, online: true, here: false });
    // and one that had left is back
    if (a && mockAccount.left.some((x) => x.name === a.deviceName)) { mockAccount = { ...mockAccount, left: mockAccount.left.filter((x) => x.name !== a.deviceName) }; tellAccount(); }
    return { granted: a?.deviceName ?? 'guy-phone', rooms: a?.room ? undefined : rooms.size };
  },
  async debugNotes() {
    await sleep(LATENCY);
    return { dir: '/Users/me/.rkeychat/debug', sharelink: 'peardrive://debug-notes-7e9558905c031c7a647a', topic: 'debug', count: mockNotes.length, notes: [...mockNotes].reverse() };
  },
  async debugSaveNoteAudio(id, blob) {
    await sleep(LATENCY);
    return { id, file: 'note.webm', bytes: blob.size };
  },
  async debugSaveNote({ id, audio, audioFile, trace, meta }) {
    await sleep(LATENCY * 2);
    mockNotes.push({ id, ...(meta as object), steps: trace.length, audio: audio || audioFile ? 'note.webm' : null });
    noteSavedAt.set(id, Date.now());
    return { id, files: ['trace.jsonl', 'note.json'], shared: true, sharelink: 'peardrive://debug-notes-7e9558905c031c7a647a' };
  },
  // The Mac is on the notes space; a note just saved is fetched over about three seconds (the bubble's states)
  async debugFollow({ link }) {
    await sleep(LATENCY);
    if (!/^pearcore:\/\//.test(link)) throw new ApiError(400, "that isn't a pearcore link");
    const host = `device-${following.length + 1}`;
    following.push(host);
    return { host, following: [...following] };
  },
  async debugUnfollow({ host }) {
    await sleep(LATENCY);
    const i = following.indexOf(host);
    if (i < 0) throw new ApiError(400, `not following ${host}`);
    following.splice(i, 1);
    return { host, following: [...following] };
  },
  async debugSync() {
    await sleep(LATENCY / 2);
    const notes: Record<string, DebugNoteSync> = {};
    for (const n of mockNotes) {
      const age = Date.now() - (noteSavedAt.get(n.id) ?? 0);
      const files = n.audio ? 3 : 2;
      const got = age < 1200 ? -1 : age < 2200 ? 1 : age < 3200 ? files - 1 : files;
      notes[n.id] = got < 0 ? { files, state: 'local', by: {} } : { files, state: got >= files ? 'fetched' : 'fetching', by: { [MAC_KEY]: { name: 'macbook', got, of: files } } };
    }
    return { connected: true, peers: 1, readers: [{ key: MAC_KEY, name: 'macbook' }], notes };
  },
  async debugShare({ id }) {
    await sleep(LATENCY);
    return { ok: true, id };
  },
  async loginDeny(topic) {
    await sleep(LATENCY);
    mockAsking = mockAsking.filter((a) => a.topic !== topic);
    return { denied: 'guy-phone' };
  },
  async downloads() {
    await sleep(LATENCY);
    return { ...downloads };
  },
  // like the daemon: the rule is taken at once, and what it now lets through starts coming down
  async setDownloads(patch) {
    await sleep(LATENCY);
    downloads = { ...downloads, ...patch };
    for (const r of rooms.values()) for (const f of r.files) if (!f.local && !f.fetching && f.providers > 0 && !waits(f)) void mockApi.fetchFile({ room: r.topic, hash: f.hash }).catch(() => {});
    return { ...downloads };
  },
  async workspace() {
    await sleep(LATENCY);
    return { workspace };
  },
  async setWorkspace({ workspace: w }) {
    await sleep(LATENCY);
    workspace = w.replace(/^~(?=$|\/)/, '/Users/me');
    workspaceChosen = true;
    return { workspace };
  },
  async places() {
    await sleep(LATENCY);
    return { workspace, chosen: workspaceChosen, places: places.map((p) => ({ ...p })), learned: learned() };
  },
  async setPlace({ path, orgs }) {
    await sleep(LATENCY);
    const abs = path.replace(/^~(?=$|\/)/, '/Users/me').replace(/\/+$/, '');
    if (!abs.startsWith('/')) throw Object.assign(new Error('an absolute folder path'), { status: 400 });
    places = [...places.filter((p) => p.path !== abs), { path: abs, orgs, exists: true }];
    return { workspace, chosen: workspaceChosen, places: places.map((p) => ({ ...p })) };
  },
  async removePlace({ path }) {
    await sleep(LATENCY);
    places = places.filter((p) => p.path !== path);
    return { workspace, chosen: workspaceChosen, places: places.map((p) => ({ ...p })) };
  },
  async bindFolder({ room: key, folder }) {
    await sleep(LATENCY);
    const r = find(key);
    r.folder = folder;
    r.app = { app: 'rkeychat', role: 'project', name: r.name };
    setTimeout(() => {
      emit('room', snapshot(r));
      emit('rooms', [...rooms.values()].map(summary));
    }, 50);
    return summary(r);
  },
  async react({ room: key, as = ME, target, emoji, on = true }) {
    await sleep(LATENCY);
    const r = find(key);
    const names = new Set(r.reactions[target]?.[emoji] ?? []);
    if (on) names.add(as);
    else names.delete(as);
    r.reactions[target] = { ...(r.reactions[target] ?? {}), [emoji]: [...names] };
    if (!names.size) delete r.reactions[target][emoji];
    setTimeout(() => emit('room', snapshot(r)), 50);
    return { id: id(), kind: 'react', ts: Date.now(), name: as, text: emoji };
  },
  // a message deleted for everyone: emptied, and every page told (the daemon's 'redact' push and a room push)
  async redact({ room: key, target }) {
    await sleep(LATENCY);
    const r = find(key);
    const m = r.log.find((x) => x.id === target && x.kind === 'msg');
    if (!m) throw new ApiError(404, 'no such message');
    if (m.name !== ME && !(r.mine !== false && HOLDER)) throw new ApiError(403, "only the room's admins can remove messages");
    const ts = Date.now();
    m.redacted = { by: ME, ts };
    m.text = '';
    m.att = [];
    setTimeout(() => {
      emit('redact', { topic: r.topic, id: target, by: ME, ts });
      emit('room', snapshot(r));
    }, 50);
    return { id: id(), kind: 'redact', ts, name: ME, text: '' };
  },
  // a message deleted for me: marked on this device only, nothing sent to the room (the daemon's hidden-messages.json)
  async hideMessage({ room: key, target, hidden }) {
    await sleep(LATENCY);
    const r = find(key);
    const m = r.log.find((x) => x.id === target && x.kind === 'msg');
    if (!m) throw new ApiError(404, 'no such message');
    m.hidden = hidden === false ? undefined : true;
    return { id: target, hidden: hidden !== false };
  },
  async charter({ room: key, text, order, agents }) {
    await sleep(LATENCY);
    const r = find(key);
    r.charter = { text, order, agents };
    setTimeout(() => emit('room', snapshot(r)), 50);
    return { ok: true };
  },
  async setAgentVia({ name, via }) {
    await sleep(LATENCY);
    for (const r of rooms.values()) for (const s of r.seats) if (s.name === name) s.via = via;
    for (const r of rooms.values()) if (r.seats.some((s) => s.name === name)) emit('room', snapshot(r));
    return { ok: true };
  },
  // the bot's settings: the request lands in the log, the "host" applies it and its echo refreshes the snapshot
  async seatControl({ room: key, agent, seat }) {
    await sleep(LATENCY);
    const r = find(key);
    const s = r.seats.find((x) => x.name === agent);
    if (!s) throw new ApiError(400, 'which seat?');
    if (seat.permissionMode === ('bypassPermissions' as never)) throw new ApiError(400, 'bypassPermissions is never used for a seat');
    if (seat.provider && !mockProviders.some((p) => p.name === seat.provider)) throw new ApiError(400, `no provider "${seat.provider}" on this device`);
    const req: Rec = { id: id(), kind: 'control', action: 'seat', ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: 'main', agent, seat: { ...seat } };
    r.log.push(req);
    emit('record', { topic: r.topic, rec: req });
    const change = { ...seat };
    delete change.applied;
    delete change.auto;
    const prev = s.permissionMode ?? 'acceptEdits';
    Object.assign(s, change);
    // Auto takes a grant and remembers the mode to go back to; leaving Auto drops it
    if (seat.permissionMode === 'auto' || seat.auto !== undefined) {
      s.permissionMode = 'auto';
      s.auto = { since: Date.now(), minutes: seat.auto?.minutes ?? null, turns: seat.auto?.turns ?? null, used: 0, back: prev === 'auto' ? s.auto?.back ?? 'default' : prev };
    } else if (seat.permissionMode !== undefined) s.auto = null;
    s.providers = mockProviders.map(({ name, hasToken }) => ({ name, hasToken }));
    const echo: Rec = { id: id(), kind: 'control', action: 'seat', ts: Date.now() + 1, name: ME, device: DEVICE, human: true, text: '', conv: 'main', agent, seat: { applied: true, permissionMode: s.permissionMode, auto: s.auto ?? null, model: s.model ?? null, provider: s.provider ?? null, askMinutes: s.askMinutes ?? null, via: s.via ?? 'acp', dir: s.dir, providers: s.providers } };
    r.log.push(echo);
    setTimeout(() => {
      emit('record', { topic: r.topic, rec: echo });
      emit('room', snapshot(r));
    }, 60);
    return req;
  },
  async autoCap({ room: key, auto }) {
    await sleep(LATENCY);
    const r = find(key);
    const cap = { minutes: auto.minutes || null, turns: auto.turns || null };
    r.autoCap = cap.minutes == null && cap.turns == null ? null : cap;
    const rec: Rec = { id: id(), kind: 'control', action: 'auto', ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: 'main', auto: cap };
    r.log.push(rec);
    emit('record', { topic: r.topic, rec });
    setTimeout(() => emit('room', snapshot(r)), 40);
    return rec;
  },
  // the round budget, as src/turns.js would compute it from the controls
  async rounds({ room: key, action, n, hours }) {
    await sleep(LATENCY);
    const r = find(key);
    const b = (r.budget ??= freshBudget());
    const used = b.limit - (b.remaining ?? b.limit);
    if (action === 'rounds') {
      if (!Number.isInteger(Number(n)) || Number(n) < 0 || Number(n) > 1000) throw new ApiError(400, 'rounds: a whole number, 1 to 1000 (0 puts the default back)');
      b.rounds = Math.max(1, Number(n) || 3);
      b.limit = b.rounds;
      b.unlimited = false;
      b.until = null;
    } else if (action === 'extend') b.limit += Math.max(1, Number(n) || 1);
    else if (action === 'unlimited') b.unlimited = true;
    else if (action === 'until') b.until = Date.now() + (Number(hours) || 8) * 3600_000;
    else if (action === 'reset') Object.assign(b, { rounds: 3, limit: 3, unlimited: false, until: null });
    b.remaining = b.unlimited || (b.until && b.until > Date.now()) ? null : Math.max(0, b.limit - used);
    const rec: Rec = { id: id(), kind: 'control', action, ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: 'main', n: action === 'rounds' || action === 'extend' ? Number(n) || 0 : undefined, until: b.until ?? undefined } as Rec;
    r.log.push(rec);
    emit('record', { topic: r.topic, rec, budget: b });
    setTimeout(() => emit('room', snapshot(r)), 40);
    return rec;
  },
  async agentLimit({ room: key, agent, n }) {
    await sleep(LATENCY);
    const r = find(key);
    if (!r.seats.some((s) => s.name === agent)) throw new ApiError(400, 'which agent?');
    const b = (r.budget ??= freshBudget());
    if (Number(n) > 0) b.agents.limits[agent] = Number(n);
    else delete b.agents.limits[agent];
    const rec: Rec = { id: id(), kind: 'control', action: 'limit', ts: Date.now(), name: ME, device: DEVICE, human: true, text: '', conv: 'main', agent, n: Number(n) || 0 } as Rec;
    r.log.push(rec);
    emit('record', { topic: r.topic, rec, budget: b });
    setTimeout(() => emit('room', snapshot(r)), 40);
    return rec;
  },
  async providers() {
    await sleep(LATENCY);
    return { providers: mockProviders.map((p) => ({ ...p })), presets: PRESETS };
  },
  async setProvider({ name, baseUrl, token }) {
    await sleep(LATENCY);
    const cur = mockProviders.find((p) => p.name === name);
    const preset = PRESETS[name] ? name : Object.keys(PRESETS).find((k) => PRESETS[k].baseUrl === (baseUrl ?? cur?.baseUrl)) ?? null;
    const hasToken = !!token || !!cur?.hasToken;
    const next: Provider = { name, baseUrl: baseUrl ?? cur?.baseUrl ?? null, hasToken, preset, label: preset ? PRESETS[preset].label : name, ready: hasToken || (!!preset && PRESETS[preset].key === 'none') };
    if (cur) Object.assign(cur, next);
    else mockProviders.push(next);
    return { ...next };
  },
  async setup() {
    await sleep(LATENCY);
    return setupInfo();
  },
  async saveSetup({ agent, done }) {
    await sleep(LATENCY);
    if (agent !== undefined) {
      if (agent && agent !== 'claude' && !mockProviders.some((p) => p.name === agent)) throw new ApiError(400, `no provider "${agent}" on this device`);
      setup.agent = agent || null;
    }
    if (done !== undefined) setup.done = done;
    const info = setupInfo();
    setTimeout(() => emit('setup', info), 10);
    return info;
  },
  async claude() {
    await sleep(LATENCY);
    return { ...claudeStatus, login: { ...claudeLogin } };
  },
  async claudeLogin() {
    await sleep(LATENCY);
    if (claudeLogin.running) return { ...claudeLogin };
    // the CLI: the browser URL is known at once, then it waits for the code the page shows
    claudeLogin = { running: true, url: null, waitingForCode: false, error: null, done: false };
    setTimeout(() => { claudeLogin = { ...claudeLogin, url: 'https://claude.com/cai/oauth/authorize?code=true&state=mock' }; emit('claude', { ...claudeLogin }); }, 250);
    setTimeout(() => { if (claudeLogin.running) { claudeLogin = { ...claudeLogin, waitingForCode: true }; emit('claude', { ...claudeLogin }); } }, 500);
    return { ...claudeLogin };
  },
  async claudeLoginCode({ code }) {
    await sleep(LATENCY);
    if (!claudeLogin.running) throw new ApiError(400, 'no login is in progress; start one first');
    const ok = code.trim().length >= 4;
    claudeLogin = { running: false, url: null, waitingForCode: false, error: ok ? null : 'Error: invalid code', done: ok };
    if (ok) claudeStatus = { loggedIn: true, method: 'claude.ai', email: 'ben@example.com', plan: 'pro' };
    if (ok) serviceSignedIn();
    setTimeout(() => { emit('claude', { ...claudeLogin }); emit('setup', setupInfo()); }, 10);
    return { ...claudeLogin };
  },
  async claudeLoginCancel() {
    claudeLogin = { running: false, url: null, waitingForCode: false, error: null, done: false };
    setTimeout(() => emit('claude', { ...claudeLogin }), 10);
    return { ...claudeLogin };
  },
  async claudeLogout() {
    await sleep(LATENCY);
    claudeStatus = { loggedIn: false, method: 'none' };
    setTimeout(() => emit('setup', setupInfo()), 10);
    return { ...claudeStatus };
  },
  async updates() {
    await sleep(LATENCY);
    return updatesState();
  },
  async updatesCheck() {
    await sleep(LATENCY * 2);
    return updatesState();
  },
  async updatesDownload({ id }) {
    await sleep(LATENCY);
    return mockDownload(id);
  },
  async updatesInstall({ id }) {
    await sleep(LATENCY);
    const s = await mockDownload(id);
    if (s.job.state !== 'ready') return s;
    updJob = { ...updJob, state: 'installing' };
    setTimeout(() => emit('updates', updatesState()), 10);
    return updatesState();
  },
  async updatesChannel({ reset }) {
    await sleep(LATENCY);
    if (reset) updJob = { state: 'idle' };
    return updatesState();
  },
  async updatesRelease(id) {
    await sleep(LATENCY);
    const v = mockVersions.find((x) => x.id === id);
    if (!v) throw new ApiError(404, 'no such release');
    const r: ReleaseInfo = { app: 'rkeychat-desktop', channel: 'release', version: v.version, build: v.build, commit: 'abc1234', os: 'mac', arch: 'arm64', ext: 'zip', file: v.file, size: v.size ?? 0, sha256: v.id.padEnd(64, '0'), notes: v.notes, publishedAt: new Date(v.at).toISOString(), publisher: MOCK_PUBLISHER, sig: 'ab'.repeat(64), verified: true, signedBy: MOCK_PUBLISHER };
    return r;
  },
  async removeProvider({ name }) {
    await sleep(LATENCY);
    const i = mockProviders.findIndex((p) => p.name === name);
    if (i < 0) throw new ApiError(400, `no provider "${name}" on this device`);
    mockProviders.splice(i, 1);
    return { removed: name };
  },
};

// ---- in-app updates (docs/updates.md): this copy is 0.3.1; 0.3.2 waits on the channel unless ?updates=none ----
const UPDATES_NONE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('updates') === 'none';
const MOCK_PUBLISHER = 'ed25519:' + '5a'.repeat(32);
const RUNNING = { version: '0.3.1', build: '2026-11-25.1', commit: 'abc1234', from: '/Applications/rKeyChat.app', source: false, desktop: true };
const mockVersions: UpdateVersionInfo[] = [
  { id: 'r032', version: '0.3.2', build: '2026-11-25.2', at: now - 2 * 3600_000, size: 412_556_924, notes: 'Updates arrive through the channel and install with one press; the previous copy is kept for the way back.', file: 'rkeychat-desktop-0.3.2-mac-arm64.zip' },
  { id: 'r031', version: '0.3.1', build: '2026-11-25.1', at: now - 26 * 3600_000, size: 412_120_311, notes: 'The first build on the update channel.', file: 'rkeychat-desktop-0.3.1-mac-arm64.zip' },
  { id: 'r030', version: '0.3.0', build: '2026-11-24.1', at: now - 50 * 3600_000, size: 411_837_611, notes: 'First run: name, Connect your AI, where projects live.', file: 'rkeychat-desktop-0.3.0-mac-arm64.zip' },
];
let updJob: UpdateJob = { state: 'idle' };
function updatesState(): UpdatesState {
  const versions = UPDATES_NONE ? mockVersions.slice(1) : mockVersions;
  const pending = versions.filter((v) => v.version > RUNNING.version);
  const status = updJob.state === 'installing' ? 'installing' : updJob.state === 'downloading' ? 'downloading' : pending.length ? 'available' : 'up-to-date';
  return {
    app: 'rkeychat-desktop', appName: 'rKeyChat', running: RUNNING, platform: { os: 'mac', arch: 'arm64' }, status,
    latest: versions[0] ?? null, available: pending.length > 0, behind: pending.length, progress: updJob.state === 'downloading' ? updJob.progress ?? null : null,
    error: updJob.state === 'error' ? updJob.error ?? 'failed' : null, canInstall: true, versions, pending, job: { ...updJob },
    channel: { name: 'rKeyChat', publisher: MOCK_PUBLISHER, link: 'pearcore://mock-channel', folder: null, connected: true, isDefault: true, publisherIsMe: false, peers: 1 },
    rejected: 0, checkedAt: now, refused: null, phone: DEVICES[0].canHost === false,
  };
}
async function mockDownload(id?: string | null): Promise<UpdatesState> {
  const rel = id ? mockVersions.find((v) => v.id === id) : updatesState().pending[0];
  if (!rel) throw new ApiError(400, 'no newer version for this computer');
  if (updJob.state === 'ready' && updJob.id === rel.id) return updatesState();
  updJob = { state: 'downloading', id: rel.id, version: rel.version, progress: 0 };
  emit('updates', updatesState());
  for (let i = 1; i <= 6; i++) {
    await sleep(180);
    updJob = { ...updJob, progress: i / 6 };
    emit('updates', updatesState());
  }
  updJob = { state: 'ready', id: rel.id, version: rel.version, path: `/tmp/${rel.file}`, progress: 1 };
  emit('updates', updatesState());
  return updatesState();
}

const PRESETS: Record<string, ProviderPreset> = {
  ppq: { label: 'PPQ', baseUrl: 'https://api.ppq.ai', key: 'required', keyUrl: 'https://ppq.ai/api-docs', blurb: 'Pay per question, no account needed. Paste a PPQ API key.' },
  openrouter: { label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api', key: 'required', keyUrl: 'https://openrouter.ai/settings/keys', blurb: 'One key for many models. Paste an OpenRouter API key.' },
  llamacpp: { label: 'llama.cpp', baseUrl: 'http://127.0.0.1:8080', key: 'none', blurb: 'A model running on this computer with llama-server. No key.' },
};
// `?setup=fresh` (or localStorage rkc.mock.setup=fresh): a computer that was just installed, nothing connected yet
const FRESH = typeof window !== 'undefined' && (new URLSearchParams(window.location.search).get('setup') === 'fresh' || localStorage.getItem('rkc.mock.setup') === 'fresh');
const mockProviders: Provider[] = FRESH ? [] : [{ name: 'ppq', baseUrl: 'https://api.ppq.ai', hasToken: true, preset: 'ppq', label: 'PPQ', ready: true }];
let claudeStatus: ClaudeStatus = FRESH || currentScene() === 'silent' ? { loggedIn: false, method: 'none' } : { loggedIn: true, method: 'claude.ai', email: 'guy@example.com', plan: 'max' };
let claudeLogin: ClaudeLoginState = { running: false, url: null, waitingForCode: false, error: null, done: false };
const setup = { agent: FRESH ? null : ('claude' as string | null), done: !FRESH };
function setupInfo(): SetupInfo {
  const agent = setup.agent;
  const connected = agent && agent !== 'claude' ? mockProviders.some((p) => p.name === agent && p.ready) : claudeStatus.loggedIn;
  return { name: ME, device: DEVICE, canHost: DEVICES[0].canHost !== false, claude: { ...claudeStatus }, providers: mockProviders.map((p) => ({ ...p })), presets: PRESETS, agent, connected: !!connected, workspace, workspaceSet: !FRESH, done: setup.done };
}
