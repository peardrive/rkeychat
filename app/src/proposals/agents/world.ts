/**
 * The agents proposal's world: which of your agents is in which project, shared by its five options, set by its
 * five examples. On the fake daemon only; the build wires these to the daemon's sign-in and take-out (the "bring"
 * path and removeMember).
 */
import { useSyncExternalStore } from 'react';
import { openProposal } from '../registry';

export const PROJECTS = ['Library', 'MovieRoom', 'Pearkit Studio', 'House Manager', 'Musings'] as const;
export type ProjectName = (typeof PROJECTS)[number];
export interface WorldAgent {
  name: string;
  home: ProjectName;
  device: string;
}
export const AGENTS: WorldAgent[] = [
  { name: 'library', home: 'Library', device: 'MacBook' },
  { name: 'movieroom', home: 'MovieRoom', device: 'MacBook' },
  { name: 'pearkit', home: 'Pearkit Studio', device: 'Mac mini' },
  { name: 'house-manager', home: 'House Manager', device: 'MacBook' },
  { name: 'musings', home: 'Musings', device: 'Zorin' },
];
export const agentOf = (name: string) => AGENTS.find((a) => a.name === name)!;
export const isProject = (name: string): name is ProjectName => (PROJECTS as readonly string[]).includes(name);

interface World {
  mem: Record<string, string[]>;
  /** `project:agent` asked in while its computer sleeps */
  wait: Record<string, true>;
  asleep: boolean;
}

function seed(example: number): World {
  const mem: Record<string, string[]> = Object.fromEntries(PROJECTS.map((p) => [p, [AGENTS.find((a) => a.home === p)!.name]]));
  if (example === 1) mem.Library = ['library', 'house-manager', 'musings', 'pearkit', 'movieroom'];
  if (example === 3) mem.MovieRoom = ['movieroom', 'pearkit'];
  if (example === 5) mem['House Manager'] = ['house-manager', 'musings'];
  return { mem, wait: {}, asleep: example === 5 };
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
/** Out: at once, whatever sleeps. Returns the undo. */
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
export function setAsleep(asleep: boolean) {
  world.asleep = asleep;
  if (!asleep) {
    // what waited joins
    const mem = { ...world.mem };
    for (const k of Object.keys(world.wait)) {
      const [p, a] = [k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1)];
      if (!mem[p].includes(a)) mem[p] = [...mem[p], a];
    }
    world.mem = mem;
    world.wait = {};
  }
  changed();
}
export const isAsleep = () => world.asleep;
