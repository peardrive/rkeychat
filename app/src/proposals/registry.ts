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
      { n: 11, name: 'One list', kind: 'familiar', from: 'Your pick, 2026-12-15', why: 'Picked: agents and teams in one list, Dismiss (the bold wave) in sight on each, a tap opens the page. Built for agents; teams wait for the daemon.', newPiece: 'GroupBubble, DismissPad' },
    ],
  },
  {
    id: 'mentions',
    title: 'Mentions: @ people, agents, teams',
    asked: 'Guy, 2026-12-15: "the obvious pop up list when you hit the @ symbol ... a simple and instant search filter ... Maybe have the name an actual button PearKit style in the middle of the message"',
    where: 'Home › a project › the chat: the field, and the messages',
    examples: [
      { n: 1, title: 'A crowded room', task: 'MovieRoom: five people, three agents, a team. Find Maya with two letters; ask @movieroom.' },
      { n: 2, title: 'Only you', task: 'Musings has nobody else. Call @musings in from the @ list.' },
      { n: 3, title: 'Not here, asleep', task: 'In Library, name @house-manager: not here, its MacBook asleep. It comes when it wakes.' },
      { n: 4, title: 'Name a team', task: 'In MovieRoom, @launch-crew: the team comes in, its three agents answer.' },
      { n: 5, title: 'You were mentioned', task: 'Three mentions of you in other projects. Find them from here.' },
    ],
    options: [
      { n: 1, name: 'Your words', kind: 'familiar', from: 'Your description: iMessage and Slack\'s @ list', why: 'The @ opens who is here, filtered as you type; agents not here come after, as visitors. In the message the name is a small embossed button.', newPiece: 'MentionPill' },
      { n: 2, name: 'Slack', kind: 'analogue', from: 'Slack, Discord', why: 'Sections (here, bring in, everyone), Tab to finish, # for a project. Names are highlighted; your own in gold.' },
      { n: 3, name: 'Party', kind: 'creative', from: "A game's party screen: faces you call in", why: 'The @ opens a strip of faces: the party here, then who can be called in. In the message a name keeps its face.' },
      { n: 4, name: 'Addressed', kind: 'creative', from: 'A letter: the To on the envelope', why: 'Who you name goes on the envelope above the field, and only they answer. The message shows its To in front.' },
      { n: 5, name: 'Pings', kind: 'creative', from: "Apex Legends' pings: live, seen at a glance", why: 'Each name shows if it is awake or answering right now. Mentions of you elsewhere wait in a gold @ by the field.' },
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
  open = id ? { id, option: proposalById(id)?.options[0]?.n ?? 1, example: 1 } : null;
  save();
  const url = new URL(window.location.href);
  for (const k of ['proposal', 'option', 'example']) url.searchParams.delete(k);
  if (id) url.searchParams.set('proposal', id);
  window.location.replace(url.toString());
}
