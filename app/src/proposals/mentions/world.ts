/**
 * The mentions proposal's world (docs/PROPOSALS.md; registry id 'mentions'): who can be named with @ in which
 * project, who is asleep, which teams are where, and the mentions of you waiting to be seen. On the fake daemon only.
 *
 * Guy, 2026-12-15: "the obvious pop up list when you hit the @ symbol to select the rooms members • a simple and
 * instant search filter on that pop up • a clear change in color or boldness or style ... on the text of the name to
 * show its actionable • Maybe have the name an actual button PearKit style in the middle of the message." People,
 * agents and teams are all named the same way: an agent that is not here is brought in as a visitor when the message
 * goes; a team wakes all of its agents; an agent whose computer sleeps answers when it wakes.
 */
import { useSyncExternalStore } from 'react';
import { openProposal } from '../registry';

export const ME = 'guy';
export type Kind = 'person' | 'agent' | 'team' | 'group' | 'project';
export type Home = { project: string } | { org: string } | null;
export const homeWord = (h: Home) => (!h ? 'no home' : 'project' in h ? h.project : h.org);

export interface Who {
  /** What follows the @ (or the #, for a project). */
  key: string;
  kind: Kind;
  /** As shown: "Jeffrey", "@marketing", "Launch crew". */
  name: string;
  role?: string;
  home?: Home;
  device?: string;
  members?: string[];
}

const PEOPLE: Who[] = [
  { key: 'guy', kind: 'person', name: 'Guy', role: 'you' },
  { key: 'jeffrey', kind: 'person', name: 'Jeffrey', role: 'Anjou' },
  { key: 'amir', kind: 'person', name: 'Amir', role: 'Anjou' },
  { key: 'sam', kind: 'person', name: 'Sam', role: 'guest' },
  { key: 'maya', kind: 'person', name: 'Maya', role: 'Anjou' },
];
const AGENTS: Who[] = [
  { key: 'movieroom', kind: 'agent', name: 'movieroom', role: 'Product lead', home: { project: 'MovieRoom' }, device: 'MacBook' },
  { key: 'marketing', kind: 'agent', name: 'marketing', role: 'Marketing', home: { project: 'Marketing' }, device: 'Mac mini' },
  { key: 'pearkit', kind: 'agent', name: 'pearkit', role: 'Design system', home: { project: 'Pearkit Studio' }, device: 'Mac mini' },
  { key: 'red-team', kind: 'agent', name: 'red-team', role: 'Red team', home: null, device: 'Mac mini' },
  { key: 'library', kind: 'agent', name: 'library', role: 'Librarian', home: { project: 'Library' }, device: 'MacBook' },
  { key: 'house-manager', kind: 'agent', name: 'house-manager', role: 'House manager', home: { project: 'House Manager' }, device: 'MacBook' },
  { key: 'musings', kind: 'agent', name: 'musings', role: 'Thinking partner', home: { project: 'Musings' }, device: 'Zorin' },
];
const TEAMS: Who[] = [
  { key: 'launch-crew', kind: 'team', name: 'Launch crew', role: 'Get a release out: the words, the checks, the look.', home: { org: 'Anjou' }, members: ['marketing', 'red-team', 'pearkit'] },
  { key: 'critics', kind: 'team', name: 'Critics', role: 'Find what is wrong with the plan first.', home: null, members: ['red-team', 'musings'] },
];
/** Everyone here at once: a person's word for "all of you". */
const GROUPS: Who[] = [
  { key: 'here', kind: 'group', name: 'everyone here', role: 'people and agents' },
  { key: 'agents', kind: 'group', name: 'every agent here', role: 'agents only' },
];
export const PROJECTS = ['MovieRoom', 'Library', 'Musings', 'House Manager', 'Marketing', 'Pearkit Studio'] as const;
export const ORG_OF: Record<string, string> = { MovieRoom: 'Anjou', Library: 'Anjou', Marketing: 'Anjou', 'Pearkit Studio': 'Anjou', 'House Manager': 'Home', Musings: 'Home' };
const PROJECT_WHO: Who[] = PROJECTS.map((p) => ({ key: p.toLowerCase().replace(/[^a-z0-9]+/g, '-'), kind: 'project', name: p, role: ORG_OF[p] }));

export const ALL: Who[] = [...PEOPLE, ...AGENTS, ...TEAMS, ...GROUPS];
const BY_KEY = new Map(ALL.map((w) => [w.key, w]));
const PROJECT_BY_KEY = new Map(PROJECT_WHO.map((w) => [w.key, w]));
export const whoOf = (key: string) => BY_KEY.get(key.toLowerCase()) ?? null;
export const projectOf = (key: string) => PROJECT_BY_KEY.get(key.toLowerCase()) ?? null;
export const projectWho = () => PROJECT_WHO;
export const agentKeys = new Set(AGENTS.map((a) => a.key));

export interface Pinged {
  id: string;
  project: string;
  from: string;
  text: string;
  ts: number;
  seen: boolean;
}

interface World {
  /** who is in each project: people, agents, teams (by key) */
  here: Record<string, string[]>;
  asleep: boolean;
  /** mentions of you in other projects, newest last */
  inbox: Pinged[];
  /** a team's agents answering after a mention, so the pills can show it live */
  example: number;
  /** bumped when an example asks the chat to be shown (the bar's navigator opens a project's settings) */
  showChat: number;
}

function seed(example: number): World {
  const here: Record<string, string[]> = {
    MovieRoom: ['guy', 'jeffrey', 'amir', 'sam', 'maya', 'movieroom', 'marketing', 'pearkit', 'launch-crew'],
    Library: ['guy', 'jeffrey', 'library'],
    Musings: ['guy'],
    'House Manager': ['guy', 'house-manager'],
    Marketing: ['guy', 'amir', 'marketing'],
    'Pearkit Studio': ['guy', 'pearkit'],
  };
  if (example === 4) here.MovieRoom = here.MovieRoom.filter((k) => k !== 'launch-crew');
  const t = Date.now();
  const inbox: Pinged[] =
    example === 5
      ? [
          { id: 'p1', project: 'Library', from: 'jeffrey', text: '@guy which edition do you want for the shelf?', ts: t - 40 * 60_000, seen: false },
          { id: 'p2', project: 'Marketing', from: 'marketing', text: 'Draft is up. @guy the headline needs your yes.', ts: t - 12 * 60_000, seen: false },
          { id: 'p3', project: 'House Manager', from: 'house-manager', text: '@guy the boiler man moved to Friday.', ts: t - 3 * 60_000, seen: false },
        ]
      : [];
  return { here, asleep: example === 3, inbox, example, showChat: 0 };
}

let world: World = seed(openProposal()?.id === 'mentions' ? openProposal()!.example : 1);
const subs = new Set<() => void>();
const changed = () => {
  world = { ...world };
  subs.forEach((f) => f());
};
export function useMentionsWorld(): World {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => world, () => world);
}
export const mentionsWorld = () => world;
export function resetMentions(example: number) {
  world = { ...seed(example), showChat: world.showChat + 1 };
  changed();
}

export const awake = (key: string) => !(world.asleep && whoOf(key)?.device === 'MacBook');
export const isHere = (project: string, key: string) => {
  const w = whoOf(key);
  if (!w) return false;
  if (w.kind === 'group') return true;
  if ((world.here[project] ?? []).includes(key)) return true;
  // an agent that came with a team is here too
  return w.kind === 'agent' && (world.here[project] ?? []).some((k) => whoOf(k)?.members?.includes(key));
};
export const livesIn = (key: string, project: string) => {
  const h = whoOf(key)?.home;
  return !!h && 'project' in h && h.project === project;
};
export const visiting = (project: string, key: string) => whoOf(key)?.kind === 'agent' && isHere(project, key) && !livesIn(key, project);

/** Who the @ list offers in a project: here first (people, agents, teams, everyone), then what could be brought. */
export function candidates(project: string, query: string): { here: Who[]; bring: Who[] } {
  const q = query.toLowerCase();
  const score = (w: Who) => {
    const k = w.key;
    const n = w.name.toLowerCase();
    if (!q) return 1;
    if (k.startsWith(q) || n.startsWith(q)) return 3;
    if (n.split(/[\s-]/).some((p) => p.startsWith(q)) || k.split('-').some((p) => p.startsWith(q))) return 2;
    return k.includes(q) || n.includes(q) ? 1 : 0;
  };
  const kindOrder: Record<Kind, number> = { person: 0, agent: 1, team: 2, group: 3, project: 4 };
  const sort = (l: Who[]) => l.map((w) => [w, score(w)] as const).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || kindOrder[a[0].kind] - kindOrder[b[0].kind]).map(([w]) => w);
  const members = ALL.filter((w) => w.key !== ME && w.kind !== 'group' && isHere(project, w.key));
  const groups = members.length ? GROUPS : [];
  const bring = ALL.filter((w) => (w.kind === 'agent' || w.kind === 'team') && !isHere(project, w.key));
  // the nearest first: what lives in this project's organization
  const near = (w: Who) => (w.home && ('org' in w.home ? w.home.org : ORG_OF[w.home.project]) === ORG_OF[project] ? 0 : 1);
  return { here: sort([...members, ...groups]), bring: sort(bring).sort((a, b) => (q ? 0 : near(a) - near(b))) };
}
export const projectsMatching = (query: string) => PROJECT_WHO.filter((p) => !query || p.key.includes(query.toLowerCase()) || p.name.toLowerCase().includes(query.toLowerCase()));

/** The names in a message, in order: @key and #project, only the ones that are someone. */
export function mentionsIn(text: string): { key: string; at: number; len: number; hash: boolean }[] {
  const out: { key: string; at: number; len: number; hash: boolean }[] = [];
  const re = /(^|[^\w@#])([@#])([a-z0-9][a-z0-9-]*)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const hash = m[2] === '#';
    const key = m[3].toLowerCase().replace(/-+$/, '');
    if (hash ? !projectOf(key) : !whoOf(key)) continue;
    out.push({ key, at: m.index + m[1].length, len: key.length + 1, hash });
  }
  return out;
}

/** Bring an agent or a team in (as a visitor). Returns what to tell. */
export function bringIn(project: string, key: string): string {
  const w = whoOf(key);
  if (!w || isHere(project, key)) return '';
  world.here = { ...world.here, [project]: [...(world.here[project] ?? []), key] };
  changed();
  if (w.kind === 'team') return `${w.name} is in ${project}`;
  return awake(key) ? `@${key} is visiting ${project}` : `@${key} joins ${project} when the ${w.device} wakes`;
}
export function sendBack(project: string, key: string) {
  world.here = { ...world.here, [project]: (world.here[project] ?? []).filter((k) => k !== key) };
  changed();
}

/**
 * A message went in a project (the fake daemon calls this): the agents and teams named that were not here come in as
 * visitors, and the agents that answer are returned (a team: each of its agents; everyone: every agent here; an
 * agent whose computer sleeps answers later, not now).
 */
export function messageSent(project: string, text: string, only?: string[]): { answer: string[]; came: string[] } {
  const named = (only ?? mentionsIn(text).filter((m) => !m.hash).map((m) => m.key)).filter((k, i, a) => a.indexOf(k) === i);
  const came: string[] = [];
  for (const k of named) {
    const w = whoOf(k);
    if (w && (w.kind === 'agent' || w.kind === 'team') && !isHere(project, k)) {
      bringIn(project, k);
      came.push(k);
    }
  }
  const agentsHere = AGENTS.filter((a) => isHere(project, a.key)).map((a) => a.key);
  const answer = new Set<string>();
  for (const k of named) {
    const w = whoOf(k);
    if (!w) continue;
    if (w.kind === 'agent') answer.add(k);
    if (w.kind === 'team') w.members!.forEach((a) => answer.add(a));
    if (w.key === 'agents' || w.key === 'here') agentsHere.forEach((a) => answer.add(a));
  }
  // nobody named: the project's own agent answers, as it does today
  if (!named.length) agentsHere.filter((a) => livesIn(a, project)).forEach((a) => answer.add(a));
  return { answer: [...answer].filter(awake), came };
}

export function seeMention(id: string) {
  world.inbox = world.inbox.map((p) => (p.id === id ? { ...p, seen: true } : p));
  changed();
}
export function setAsleep(asleep: boolean) {
  world.asleep = asleep;
  changed();
}
/** The chat was asked for and shown. */
export function chatShown() {
  world.showChat = 0;
}

/** Where the composer is: the list and the cards put a name into it. */
let inserter: ((text: string) => void) | null = null;
export const setMentionInserter = (f: ((text: string) => void) | null) => (inserter = f);
export const insertMention = (text: string) => inserter?.(text);
