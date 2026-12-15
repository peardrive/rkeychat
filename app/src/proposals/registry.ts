/**
 * Proposals on the live dev page (docs/PROPOSALS.md, Guy 2026-12-14: "I want to press the buttons, I want to scroll
 * through the layout. I want to see where the list or options live").
 *
 * A proposal is five (or more) working options of one element, drawn inside the real shell at the place they will
 * live, on the fake daemon. Opened from Account › Proposals or by a link (`?proposal=agents&option=2`), kept in this
 * browser like the practice scenes, because the dev page is opened from a Home Screen icon. The proposal bar switches
 * option and example without reloading; nothing real is read or written.
 */
import { useSyncExternalStore } from 'react';

export type OptionKind = 'familiar' | 'analogue' | 'creative';
export interface ProposalOption {
  n: number;
  name: string;
  kind: OptionKind;
  /** Where the idea comes from. */
  from: string;
  /** One or two sentences, shown in the bar's ⓘ. */
  why: string;
  /** A new PearKit piece this option needs, if any. */
  newPiece?: string;
}
export interface ProposalExample {
  n: number;
  title: string;
  /** The job, in one short line. */
  task: string;
}
export interface Proposal {
  id: string;
  title: string;
  /** Who asked, when. */
  asked: string;
  /** Where in the app it lives: the way to get there. */
  where: string;
  options: ProposalOption[];
  examples: ProposalExample[];
}

export const PROPOSALS: Proposal[] = [
  {
    id: 'agents',
    title: 'Your agents, in and out',
    asked: 'Guy, 2026-12-14: "I control the bots. The bots are mine ... in one step remove them or add them to a room"',
    where: 'Home › a project › its settings › Agents',
    // round 2 (2026-12-14): Guy took 1 ("with some caveats") and asked for five more, on how agents relate to the work.
    // Round 1's 2 Switches, 3 Board, 4 Party, 5 Web are recorded in docs/ROADMAP.md and left the code.
    examples: [
      { n: 1, title: 'Library is a mess', task: 'Library holds four agents of other projects. Back to one.' },
      { n: 2, title: 'Borrow PearKit', task: 'In MovieRoom: bring @pearkit in for a proposal, then out again.' },
      { n: 3, title: 'No agent at all', task: 'Musings is just your own notes: take its agent out, it stays a project.' },
      { n: 4, title: 'Red team everywhere', task: '@red-team, with no project of its own, into every Anjou project.' },
      { n: 5, title: 'Asleep', task: 'The MacBook sleeps. Bring @library into House Manager; take @musings out of it.' },
    ],
    options: [
      { n: 1, name: 'Swipe', kind: 'familiar', from: 'iOS Mail · your pick, with your changes', why: 'Any agent can go, its own project\'s too; a project may have none. Small round swipe buttons. No home or visiting: an agent is just in the projects it is in.' },
      { n: 6, name: 'Voices', kind: 'analogue', from: 'Slack channels and their apps · a project speaks', why: 'Projects first: every agent is a project\'s voice. Inviting one brings that project into the room; a stand-alone agent asks for a project to belong to.' },
      { n: 7, name: 'Contacts', kind: 'analogue', from: 'Your phone\'s contacts · people with a job', why: 'Agents stand alone, like people, each with a role. A project has members; you add an agent like adding a person. Its card lists its projects.' },
      { n: 8, name: 'Voice + guests', kind: 'creative', from: 'A podcast: the host and the guests', why: 'Both at once. Each project has one voice (or none) and guests with roles. A guest can be on every show.' },
      { n: 9, name: 'Crew', kind: 'creative', from: 'XCOM, Mass Effect: the crew and the missions', why: 'Agents are your crew, each with a class. Projects are missions. The crew room shows who is on which mission; tap to assign.', newPiece: 'CrewCard' },
      { n: 10, name: 'Staff', kind: 'creative', from: 'An org chart · Slack workspace apps', why: 'Agents belong to an organization. "Always here" puts one in all of its projects, the ones you make later too; any project can still add or drop one.' },
    ],
  },
];

const KEY = 'rkc.proposal';
type Open = { id: string; option: number; example: number } | null;

function read(): Open {
  if (typeof window === 'undefined') return null;
  try {
    const q = new URLSearchParams(window.location.search);
    const id = q.get('proposal') ?? JSON.parse(window.localStorage?.getItem(KEY) ?? 'null')?.id ?? null;
    const p = PROPOSALS.find((x) => x.id === id);
    if (!p) return null;
    const kept = JSON.parse(window.localStorage?.getItem(KEY) ?? 'null');
    const option = Number(q.get('option') ?? (kept?.id === id ? kept.option : 1)) || 1;
    const example = Number(q.get('example') ?? (kept?.id === id ? kept.example : 1)) || 1;
    return { id, option, example };
  } catch {
    return null;
  }
}

let open: Open = read();
const subs = new Set<() => void>();
function save() {
  try {
    if (open) window.localStorage.setItem(KEY, JSON.stringify(open));
    else window.localStorage.removeItem(KEY);
  } catch {
    /* a private window: the address carries it */
  }
  subs.forEach((f) => f());
}

/** The proposal open on this page, if any (read once at load; the mock seeds itself from it). */
export const openProposal = (): Open => open;
export const proposalById = (id: string | undefined | null) => PROPOSALS.find((p) => p.id === id) ?? null;

export function useProposal(): Open {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => open, () => open);
}
/** The option shown for proposal `id`, or null when it is not open. */
export function useProposalOption(id: string): number | null {
  const o = useProposal();
  return o?.id === id ? o.option : null;
}
export function setOption(option: number) {
  if (!open) return;
  open = { ...open, option };
  save();
}
export function setExample(example: number) {
  if (!open) return;
  open = { ...open, example };
  save();
}
/** Open (or close, with null) a proposal: the page loads again, so the fake daemon seeds its world. */
export function openProposalPage(id: string | null) {
  open = id ? { id, option: 1, example: 1 } : null;
  save();
  const url = new URL(window.location.href);
  for (const k of ['proposal', 'option', 'example']) url.searchParams.delete(k);
  if (id) url.searchParams.set('proposal', id);
  window.location.replace(url.toString());
}
