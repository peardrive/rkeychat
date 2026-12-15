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
    examples: [
      { n: 1, title: 'Library is a mess', task: 'Library holds four agents of other projects. Back to @library alone.' },
      { n: 2, title: 'Borrow PearKit', task: 'In MovieRoom: bring @pearkit in to check a proposal.' },
      { n: 3, title: 'Send it back', task: '@pearkit is visiting MovieRoom. Thank it and take it out.' },
      { n: 4, title: 'Two projects', task: 'Put @house-manager into Musings as well, for good.' },
      { n: 5, title: 'Asleep', task: 'The MacBook sleeps. Bring @movieroom into Library; take @musings out of House Manager.' },
    ],
    options: [
      { n: 1, name: 'Swipe', kind: 'familiar', from: 'iOS Mail, Messages', why: 'Slide an agent left for its projects or to send it back. Select takes several out at once. The ⋯ does the same for those who never swipe.' },
      { n: 2, name: 'Switches', kind: 'analogue', from: 'Spotify "Add to playlist", AirDrop', why: 'Tap an agent: every project with a switch. That sheet is the agent page. A project with visitors offers "Only its own agent".' },
      { n: 3, name: 'Board', kind: 'creative', from: 'Trello, the iOS Home Screen', why: 'All projects as cards with their agents on them. Drag a face onto a card, or off to the red zone. Tap, then tap, does the same.', newPiece: 'DragFace' },
      { n: 4, name: 'Party', kind: 'creative', from: 'Game party and summon screens', why: 'Home agents wear a green ribbon, guests a gold one. Summon into an empty slot; "Thanks, send back" flies a guest home.', newPiece: 'PartySlot' },
      { n: 5, name: 'Web', kind: 'creative', from: "Tailscale's map, mind maps", why: 'Agents on the left, projects on the right, a line for each. Tap an agent, then a project, to draw or cut a line.', newPiece: 'LinkWeb' },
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
