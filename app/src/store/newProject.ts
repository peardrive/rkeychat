/**
 * What the new-project steps show and choose (Guy, 2026-12-07; components/NewProjectFlow.tsx): the projects already
 * in an organization (to see where it goes, and how they are named), where it lives by default, the agents and
 * people it can start with. Kept apart from the drawing so it can be tested.
 */
// straight from the staged files, not ../kit: kit pulls in React Native, and this module is tested without it
import { deviceKind, type DeviceChoice } from 'pearkit';
import type { AgentState } from 'pearkit';
import type { Device, Person, Provider, RoomSummary } from '../types';
import { orgOf } from './selectors';

/** The projects of one organization (null: the ones with none), in the order the lists show them. */
export function orgProjects(rooms: RoomSummary[], org: string | null): RoomSummary[] {
  return rooms.filter((r) => r.app?.role !== 'chat' && !r.closed && orgOf(r) === (org || null));
}

/** A name already used in that organization, in any case and spacing. */
export function nameTaken(rooms: RoomSummary[], org: string | null, name: string): RoomSummary | null {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!n) return null;
  return orgProjects(rooms, org).find((r) => r.name.trim().toLowerCase().replace(/\s+/g, ' ') === n) ?? null;
}

/** The devices a project can live on: every device of yours, this one only when it can hold a folder. */
export function deviceChoices(devices: Device[], canHostHere: boolean): DeviceChoice[] {
  return devices
    .filter((d) => !d.here || canHostHere)
    .map((d) => ({ key: d.ref, name: d.name, kind: deviceKind(d.name, { phone: d.here && !canHostHere }), online: d.here ? true : d.online, here: d.here }));
}

/**
 * Where a new project in this organization lives unless changed: the device most of its projects live on, else
 * this device when it can hold one, else the first computer online, else the first one at all.
 */
export function defaultHome(rooms: RoomSummary[], org: string | null, choices: DeviceChoice[], hereRef: string | null): string | null {
  const counts = new Map<string, number>();
  for (const r of orgProjects(rooms, org)) {
    const ref = r.app?.home?.device ?? (r.folder ? hereRef : null);
    if (ref && choices.some((c) => c.key === ref)) counts.set(ref, (counts.get(ref) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (best) return best;
  return (choices.find((c) => c.here) ?? choices.find((c) => c.online) ?? choices[0])?.key ?? null;
}

export interface AgentOption {
  key: string;
  name: string;
  where: string;
  state: AgentState;
  /** The seat's provider: null for the Claude login of the device it runs on. */
  provider: string | null;
}

/**
 * The agents a new project can start with. One seat per conversation today, so one is chosen. On this device:
 * the Claude login (when held) and every provider ready here ("any device": it runs from an account). On another
 * device: that device's own default, which it sets up when it makes the project.
 */
export function agentOptions(o: { home: DeviceChoice | null; claude: boolean; providers: Provider[] }): AgentOption[] {
  const h = o.home;
  if (!h) return [];
  const state: AgentState = h.online === false ? 'offline' : 'online';
  if (!h.here) return [{ key: 'home', name: 'Claude', where: h.name, state, provider: null }];
  const out: AgentOption[] = [];
  if (o.claude) out.push({ key: 'claude', name: 'Claude', where: h.name, state, provider: null });
  for (const p of o.providers) if (p.ready) out.push({ key: `p:${p.name}`, name: p.label ?? p.name, where: 'any device', state: 'online', provider: p.name });
  return out;
}

/** The agent chosen first: the device's own choice from setup, else the first there is. */
export function defaultAgent(options: AgentOption[], setupAgent: string | null): string | null {
  const want = setupAgent && setupAgent !== 'claude' ? `p:${setupAgent}` : 'claude';
  return (options.find((a) => a.key === want) ?? options[0])?.key ?? null;
}

/** People you can bring in: the ones in your other projects (a person only, never an agent). */
export function peopleOptions(known: Person[]): Person[] {
  return known.filter((p) => p.role === 'human').sort((a, b) => a.name.localeCompare(b.name));
}

/** The most letters a name may have (the daemon: src/project-requests.js SEAT_MAX, src/config.js addParticipant). */
export const SEAT_MAX = 32;

/**
 * Letters that can be a name, 32 at most with `tail` kept whole (2026-12-21: a project with a long name made an agent
 * name the computer refused, and the project stayed without its agent). The daemon's `seatName`, in the same words.
 */
export function seatName(s: string | null | undefined, tail = ''): string {
  const stem = String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^[^a-z0-9]+/, '').slice(0, SEAT_MAX - tail.length).replace(/[-_]+$/, '');
  return stem ? stem + tail : '';
}

/** A project's agent is named after its project ("House Manager" → house-manager), with a number when that name is taken there. */
export function agentNameFor(projectName: string, taken: string[]): string {
  const stem = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';
  const base = seatName(stem);
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(seatName(stem, `-${n}`))) n++;
  return seatName(stem, `-${n}`);
}

/**
 * An agent's name: the first word of its device, then the project ("MacBook Pro 6" + "MovieRoom" → macbook-movieroom),
 * with a number when that name is taken (Guy, 2026-12-13, note 2026-12-13T20-30-48: "the first little bit of the
 * device and then the dash of the project. And maybe a number"). A possessive ("Guy's") is not the device's word.
 */
export function deviceAgentName(deviceName: string | null | undefined, projectName: string, taken: string[]): string {
  const words = String(deviceName ?? '').toLowerCase().split(/[^a-z0-9']+/).filter((w) => w && !/'s?$/.test(w) && !/^\d+$/.test(w));
  const dev = (words[0] ?? '').replace(/[^a-z0-9]/g, '');
  const project = projectName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent';
  return agentNameFor(dev && !project.startsWith(dev) ? `${dev}-${project}` : project, taken);
}
