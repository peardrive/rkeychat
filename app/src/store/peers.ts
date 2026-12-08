/**
 * The Peers page's list (Guy, 2026-12-08: "this button, I want to be peers ... a list of peers ... organizations at
 * the top ... the entire list of contacts or friends ... exactly who is in each organization ... where we add new
 * people to an organization"): everyone seen in a project, with the organizations and projects they are in.
 */
import type { Participant, Person, RoomSummary } from '../types';
import { isHere } from './people';
import { orgOf } from './selectors';

export type Peer = { name: string; agent: boolean; online: boolean; orgs: string[]; projects: string[] };

/**
 * `rooms`: the projects; `participants`: who is in each, by topic (the ones not known yet are left out);
 * `people`: the people and local agents the daemon knows, who may be in no project yet. Me left out.
 * Online first, then by name.
 */
export function peersOf(rooms: RoomSummary[], participants: Record<string, Participant[] | undefined>, people: { local: Person[]; known: Person[] } | null, me?: string | null): Peer[] {
  const m = new Map<string, { agent: boolean; online: boolean; orgs: Set<string>; projects: Set<string> }>();
  const get = (name: string, agent: boolean) => {
    let p = m.get(name);
    if (!p) m.set(name, (p = { agent, online: false, orgs: new Set(), projects: new Set() }));
    return p;
  };
  for (const r of rooms) {
    for (const p of participants[r.topic] ?? []) {
      if (!isHere(p) || p.name === me) continue;
      const peer = get(p.name, p.role === 'agent');
      peer.online ||= !!p.online || !!p.local;
      peer.projects.add(r.name);
      const org = orgOf(r);
      if (org) peer.orgs.add(org);
    }
  }
  for (const p of [...(people?.local ?? []), ...(people?.known ?? [])]) {
    if (p.name === me) continue;
    const peer = get(p.name, p.role === 'agent');
    peer.online ||= !!p.local;
  }
  return [...m.entries()]
    .map(([name, p]) => ({ name, agent: p.agent, online: p.online, orgs: [...p.orgs].sort(), projects: [...p.projects].sort() }))
    .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
}

/** Who is in an organization: in at least one of its projects. */
export const inOrg = (peers: Peer[], org: string) => peers.filter((p) => p.orgs.includes(org));
