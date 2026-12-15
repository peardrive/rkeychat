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
    // round 3 (2026-12-15): "All just agents, many with a home project, some free floating, some visiting"; "Bye"
    // sends a visitor back; teams (several agents, a prompt, brought in and dismissed together). Round 2's 6 Voices,
    // 7 Contacts, 8 Voice + guests, 9 Crew, 10 Staff are recorded in docs/ROADMAP.md and left the code.
    examples: [
      { n: 1, title: 'Library is a mess', task: 'Four visitors in Library. Say bye to them; @library stays.' },
      { n: 2, title: 'Call in a team', task: 'Bring the Launch crew into MovieRoom for a release, then dismiss it.' },
      { n: 3, title: 'An agent with no home', task: 'Make @critic, home left blank, and put it in Library.' },
      { n: 4, title: 'Make a team', task: 'Make "Reviewers" with a prompt, bring it into Library, open it, drop one, dismiss.' },
      { n: 5, title: 'No agent, asleep', task: 'Musings without its agent; the MacBook asleep while you add one to House Manager.' },
      { n: 6, title: 'A team with a home', task: 'The Launch crew lives in Anjou: offered first in Anjou projects, not in House Manager.' },
    ],
    options: [
      { n: 1, name: 'Swipe', kind: 'familiar', from: 'iOS Mail · your pick of round 1', why: 'The base the others build on: one list, swipe to remove, the options pad for the rest.' },
      { n: 11, name: 'One list', kind: 'familiar', from: 'Your words, as close as I could', why: 'Agents and teams in one list. A visitor wears its tag and a small Bye. A team is a group bubble that opens like a project in the list.', newPiece: 'GroupBubble' },
      { n: 12, name: 'Huddle', kind: 'analogue', from: 'Slack huddles, FaceTime: who is in the call', why: 'Everyone here as faces in a strip; a team is one stacked bubble that opens into its faces. Tap a face for Bye.' },
      { n: 13, name: 'Tree', kind: 'creative', from: "Finder's outline, a game's party tree", why: 'Lives here, Visiting (by where each came from), Teams: three branches that fold. Swipe a branch to send all of it back at once.' },
      { n: 14, name: 'Call in', kind: 'creative', from: 'Calling in a squad: Overwatch, Destiny fireteams', why: 'Teams first, as big bubbles to call in. A team on a job shows since when, and "Done" dismisses it with thanks.' },
      { n: 15, name: 'Homes', kind: 'creative', from: 'Where people live: a house, a town, no fixed address', why: 'Every agent and team shows its home: a project, an organization, or none. What lives nearby is offered first.' },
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
