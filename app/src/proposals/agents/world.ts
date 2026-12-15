/**
 * The agents proposal's world: which of your agents and teams are in which project, shared by its options, set by
 * its examples. On the fake daemon only.
 *
 * Round 3 (Guy, 2026-12-15): "All just agents, many with a home project, some free floating, some visiting other
 * projects." An agent's home is chosen when it is made, or left blank; a project's own agent can be taken out, or
 * never made. A visitor leaves with "Bye" (back to where it was: nothing is deleted). And teams: several agents with
 * a prompt and context, brought into a project together and dismissed together; a team may have a home too (a
 * project, an organization) or none.
 */
import { useSyncExternalStore } from 'react';
import { openProposal } from '../registry';

export const PROJECTS = ['Library', 'MovieRoom', 'Pearkit Studio', 'Marketing', 'House Manager', 'Musings'] as const;
export type ProjectName = (typeof PROJECTS)[number];
export const ORG_OF: Record<string, string> = { Library: 'Anjou', MovieRoom: 'Anjou', 'Pearkit Studio': 'Anjou', Marketing: 'Anjou', 'House Manager': 'Home', Musings: 'Home' };
export const ORGS = ['Anjou', 'Home'];

/** Where an agent or a team lives: a project, an organization, or nowhere in particular. */
export type Home = { project: string } | { org: string } | null;
export const homeWord = (h: Home) => (!h ? 'no home' : 'project' in h ? h.project : h.org);

export interface WorldAgent {
  name: string;
  home: Home;
  device: string;
  role: string;
}
export interface Team {
  name: string;
  members: string[];
  prompt: string;
  home: Home;
}
const baseAgents = (): WorldAgent[] => [
  { name: 'library', home: { project: 'Library' }, device: 'MacBook', role: 'Librarian' },
  { name: 'movieroom', home: { project: 'MovieRoom' }, device: 'MacBook', role: 'Product lead' },
  { name: 'pearkit', home: { project: 'Pearkit Studio' }, device: 'Mac mini', role: 'Design system' },
  { name: 'marketing', home: { project: 'Marketing' }, device: 'Mac mini', role: 'Marketing' },
  { name: 'house-manager', home: { project: 'House Manager' }, device: 'MacBook', role: 'House manager' },
  { name: 'musings', home: { project: 'Musings' }, device: 'Zorin', role: 'Thinking partner' },
  { name: 'red-team', home: null, device: 'Mac mini', role: 'Red team' },
];
const baseTeams = (): Team[] => [
  { name: 'Launch crew', members: ['marketing', 'red-team', 'pearkit'], prompt: 'Get a release out: the words, the checks, the look.', home: { org: 'Anjou' } },
  { name: 'Critics', members: ['red-team', 'musings'], prompt: 'Find what is wrong with the plan before anyone else does.', home: null },
];
export let AGENTS: WorldAgent[] = baseAgents();
export let TEAMS: Team[] = baseTeams();
export const agentOf = (name: string) => AGENTS.find((a) => a.name === name) ?? { name, home: null, device: 'Mac mini', role: '' };
export const teamOf = (name: string) => TEAMS.find((t) => t.name === name)!;
export const isProject = (name: string): name is ProjectName => (PROJECTS as readonly string[]).includes(name);
export const homeProject = (a: string) => { const h = agentOf(a).home; return h && 'project' in h ? h.project : null; };
export const livesIn = (a: string, p: string) => homeProject(a) === p;

interface World {
  /** agents in a project on their own */
  mem: Record<string, string[]>;
  /** teams in a project */
  teams: Record<string, string[]>;
  /** `project:team` → members taken out of that team's visit */
  teamOut: Record<string, string[]>;
  /** `project:agent` asked in while its computer sleeps */
  wait: Record<string, true>;
  asleep: boolean;
  /** bumped when an agent or team is made, so every list draws again */
  made: number;
}

function seed(example: number): World {
  AGENTS = baseAgents();
  TEAMS = baseTeams();
  const mem: Record<string, string[]> = Object.fromEntries(PROJECTS.map((p) => [p, AGENTS.filter((a) => livesIn(a.name, p)).map((a) => a.name)]));
  const teams: Record<string, string[]> = Object.fromEntries(PROJECTS.map((p) => [p, []]));
  if (example === 1) mem.Library = ['library', 'house-manager', 'musings', 'pearkit', 'movieroom'];
  if (example === 4) teams.Library = [];
  if (example === 5) mem['House Manager'] = ['house-manager', 'musings'];
  mem.MovieRoom = [...mem.MovieRoom, 'red-team'];
  return { mem, teams, teamOut: {}, wait: {}, asleep: example === 5, made: 0 };
}

let world: World = seed(openProposal()?.id === 'agents' ? openProposal()!.example : 1);
const subs = new Set<() => void>();
const changed = () => {
  world = { ...world };
  subs.forEach((f) => f());
};
export function useWorld(): World {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => world, () => world);
}
export const resetWorld = (example: number) => {
  world = seed(example);
  changed();
};

export const awake = (a: string) => !(world.asleep && agentOf(a).device === 'MacBook');
export const waits = (w: World, p: string, a: string) => !!w.wait[`${p}:${a}`];
/** The agents a team brought into a project, less the ones taken out of its visit. */
export const teamHere = (w: World, p: string, t: string) => teamOf(t).members.filter((a) => !(w.teamOut[`${p}:${t}`] ?? []).includes(a));
/** Agents here on their own (and on their way), not counting the teams'. */
export const solo = (w: World, p: string) => [...(w.mem[p] ?? []), ...Object.keys(w.wait).filter((k) => k.startsWith(`${p}:`)).map((k) => k.slice(p.length + 1))];
export const teamsIn = (w: World, p: string) => w.teams[p] ?? [];
/** Everyone who will answer in a project. */
export const everyone = (w: World, p: string) => [...new Set([...solo(w, p), ...teamsIn(w, p).flatMap((t) => teamHere(w, p, t))])];
export const isIn = (w: World, p: string, a: string) => everyone(w, p).includes(a);
export const projectsOf = (w: World, a: string) => PROJECTS.filter((p) => isIn(w, p, a));
export const visitorsHere = (w: World, p: string) => solo(w, p).filter((a) => !livesIn(a, p));

const later = () => new Promise((r) => setTimeout(r, 200));

export async function bringIn(p: string, a: string) {
  await later();
  if ((world.mem[p] ?? []).includes(a)) return 'in';
  if (!awake(a)) {
    world.wait = { ...world.wait, [`${p}:${a}`]: true };
    changed();
    return 'waits';
  }
  world.mem = { ...world.mem, [p]: [...(world.mem[p] ?? []), a] };
  changed();
  return 'in';
}
/** Out of a project: on its own, and out of any team's visit there. Nothing is deleted. Returns the undo. */
export function takeOut(p: string, names: string[]): () => void {
  const before = { mem: world.mem, wait: world.wait, teamOut: world.teamOut };
  world.mem = { ...world.mem, [p]: (world.mem[p] ?? []).filter((x) => !names.includes(x)) };
  world.wait = Object.fromEntries(Object.entries(world.wait).filter(([k]) => !names.some((n) => k === `${p}:${n}`))) as Record<string, true>;
  const teamOut = { ...world.teamOut };
  for (const t of world.teams[p] ?? []) {
    const k = `${p}:${t}`;
    const drop = names.filter((n) => teamOf(t).members.includes(n));
    if (drop.length) teamOut[k] = [...new Set([...(teamOut[k] ?? []), ...drop])];
  }
  world.teamOut = teamOut;
  changed();
  return () => {
    Object.assign(world, before);
    changed();
  };
}
/** A team in: all of its agents, as one. */
export async function bringTeam(p: string, t: string) {
  await later();
  if ((world.teams[p] ?? []).includes(t)) return;
  world.teams = { ...world.teams, [p]: [...(world.teams[p] ?? []), t] };
  const teamOut = { ...world.teamOut };
  delete teamOut[`${p}:${t}`];
  world.teamOut = teamOut;
  changed();
}
/** Dismissed: the team leaves together; an agent that was here on its own stays. Returns the undo. */
export function dismissTeam(p: string, t: string): () => void {
  const before = { teams: world.teams, teamOut: world.teamOut };
  world.teams = { ...world.teams, [p]: (world.teams[p] ?? []).filter((x) => x !== t) };
  changed();
  return () => {
    Object.assign(world, before);
    changed();
  };
}
export function makeAgent(a: { name: string; home: Home; role?: string }) {
  const name = a.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!name) return null;
  if (!AGENTS.some((x) => x.name === name)) AGENTS = [...AGENTS, { name, home: a.home, device: 'Mac mini', role: a.role ?? '' }];
  if (a.home && 'project' in a.home && !(world.mem[a.home.project] ?? []).includes(name)) world.mem = { ...world.mem, [a.home.project]: [...world.mem[a.home.project], name] };
  world.made++;
  changed();
  return name;
}
export function makeTeam(t: Team) {
  if (!t.name.trim() || TEAMS.some((x) => x.name === t.name.trim())) return null;
  TEAMS = [...TEAMS, { ...t, name: t.name.trim() }];
  world.made++;
  changed();
  return t.name.trim();
}
export function setAsleep(asleep: boolean) {
  world.asleep = asleep;
  if (!asleep) {
    const mem = { ...world.mem };
    for (const k of Object.keys(world.wait)) {
      const i = k.lastIndexOf(':');
      const [p, a] = [k.slice(0, i), k.slice(i + 1)];
      if (!mem[p].includes(a)) mem[p] = [...mem[p], a];
    }
    world.mem = mem;
    world.wait = {};
  }
  changed();
}
export const isAsleep = () => world.asleep;
