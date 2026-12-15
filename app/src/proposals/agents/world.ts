/**
 * The agents proposal's world: which of your agents is in which project, shared by its options, set by its examples.
 * On the fake daemon only; the build wires these to the daemon's sign-in and take-out.
 *
 * Round 2 (Guy, 2026-12-14): any agent can be taken out, its own project's included; a project may have none. And
 * the open question of how agents relate to the work: a project's voice, a stand-alone contact with a role, or both.
 * So an agent here has a role, and a home project or none (@red-team), and an organization can keep an agent in all
 * of its projects ("always here").
 */
import { useSyncExternalStore } from 'react';
import { openProposal } from '../registry';

export const PROJECTS = ['Library', 'MovieRoom', 'Pearkit Studio', 'Marketing', 'House Manager', 'Musings'] as const;
export type ProjectName = (typeof PROJECTS)[number];
export const ORG_OF: Record<string, string> = { Library: 'Anjou', MovieRoom: 'Anjou', 'Pearkit Studio': 'Anjou', Marketing: 'Anjou', 'House Manager': 'Home', Musings: 'Home' };
export const ORGS = ['Anjou', 'Home'];

export interface WorldAgent {
  name: string;
  /** The project it was made for, or none: it stands alone. */
  home: ProjectName | null;
  device: string;
  role: string;
  /** A PearKit icon for its role (the crew's class). */
  icon: string;
}
export const AGENTS: WorldAgent[] = [
  { name: 'library', home: 'Library', device: 'MacBook', role: 'Librarian', icon: 'document-solid' },
  { name: 'movieroom', home: 'MovieRoom', device: 'MacBook', role: 'Product lead', icon: 'video-solid' },
  { name: 'pearkit', home: 'Pearkit Studio', device: 'Mac mini', role: 'Design system', icon: 'grid-solid' },
  { name: 'marketing', home: 'Marketing', device: 'Mac mini', role: 'Marketing', icon: 'globe-solid' },
  { name: 'house-manager', home: 'House Manager', device: 'MacBook', role: 'House manager', icon: 'house-solid' },
  { name: 'musings', home: 'Musings', device: 'Zorin', role: 'Thinking partner', icon: 'lightning-solid' },
  { name: 'red-team', home: null, device: 'Mac mini', role: 'Red team', icon: 'warning-solid' },
];
export const agentOf = (name: string) => AGENTS.find((a) => a.name === name)!;
export const isProject = (name: string): name is ProjectName => (PROJECTS as readonly string[]).includes(name);
export const voiceOf = (p: string) => AGENTS.find((a) => a.home === p) ?? null;

interface World {
  mem: Record<string, string[]>;
  /** `project:agent` asked in while its computer sleeps */
  wait: Record<string, true>;
  /** an organization's agents that are in all of its projects */
  always: Record<string, string[]>;
  asleep: boolean;
}

function seed(example: number): World {
  const mem: Record<string, string[]> = Object.fromEntries(PROJECTS.map((p) => [p, voiceOf(p) ? [voiceOf(p)!.name] : []]));
  if (example === 1) mem.Library = ['library', 'house-manager', 'musings', 'pearkit', 'movieroom'];
  if (example === 5) mem['House Manager'] = ['house-manager', 'musings'];
  mem.MovieRoom = [...mem.MovieRoom, 'red-team'];
  return { mem, wait: {}, always: { Anjou: [], Home: [] }, asleep: example === 5 };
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
export const isIn = (w: World, p: string, a: string) => (w.mem[p] ?? []).includes(a);
export const waits = (w: World, p: string, a: string) => !!w.wait[`${p}:${a}`];
/** Who is listed in a project: in, then on the way. */
export const listed = (w: World, p: string) => [...(w.mem[p] ?? []), ...Object.keys(w.wait).filter((k) => k.startsWith(`${p}:`)).map((k) => k.slice(p.length + 1))];
export const projectsOf = (w: World, a: string) => PROJECTS.filter((p) => isIn(w, p, a) || waits(w, p, a));
export const visitors = (w: World, p: string) => (w.mem[p] ?? []).filter((a) => agentOf(a).home !== p);
export const isAlways = (w: World, a: string, org: string) => (w.always[org] ?? []).includes(a);

const later = () => new Promise((r) => setTimeout(r, 220));

/** In: at once when its computer is awake; otherwise it waits, gold, and joins when it wakes. */
export async function bringIn(p: string, a: string) {
  await later();
  if (isIn(world, p, a)) return 'in';
  if (!awake(a)) {
    world.wait = { ...world.wait, [`${p}:${a}`]: true };
    changed();
    return 'waits';
  }
  world.mem = { ...world.mem, [p]: [...(world.mem[p] ?? []), a] };
  changed();
  return 'in';
}
/** Out: at once, whatever sleeps, its own project's agent too. Returns the undo. */
export function takeOut(p: string, names: string[]): () => void {
  const before = { mem: world.mem, wait: world.wait };
  world.mem = { ...world.mem, [p]: (world.mem[p] ?? []).filter((x) => !names.includes(x)) };
  world.wait = Object.fromEntries(Object.entries(world.wait).filter(([k]) => !names.some((n) => k === `${p}:${n}`))) as Record<string, true>;
  changed();
  return () => {
    world.mem = before.mem;
    world.wait = before.wait;
    changed();
  };
}
/** In every project of an organization (and the ones made later), or not any more. */
export function setAlways(a: string, org: string, on: boolean): () => void {
  const before = { mem: world.mem, always: world.always, wait: world.wait };
  world.always = { ...world.always, [org]: on ? [...new Set([...(world.always[org] ?? []), a])] : (world.always[org] ?? []).filter((x) => x !== a) };
  const mem = { ...world.mem };
  const wait = { ...world.wait };
  for (const p of PROJECTS.filter((x) => ORG_OF[x] === org)) {
    if (on && !mem[p].includes(a)) {
      if (awake(a)) mem[p] = [...mem[p], a];
      else wait[`${p}:${a}`] = true;
    }
    if (!on && agentOf(a).home !== p) mem[p] = mem[p].filter((x) => x !== a);
  }
  world.mem = mem;
  world.wait = wait;
  changed();
  return () => {
    world.mem = before.mem;
    world.always = before.always;
    world.wait = before.wait;
    changed();
  };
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
