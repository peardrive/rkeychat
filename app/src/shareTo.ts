/**
 * Sharing a file of one project into another (Guy, 2026-12-25: "I should be able to take the registration of the
 * file and just post it directly into any other chat or group or space ... only if the space is gated or has a
 * particular policy or permissions should that be restricted"). The rules, without the window: which places the
 * forward window (`ForwardSheet`) is given, and the words of the message that carries the file there.
 */
import type { SharePlace } from 'pearkit';
import { byActivity, convTitle, groupByOrg, isContactRoom, lastActivity } from './store/selectors';
import type { RoomSummary } from './types';
import type { State } from './store/reducer';

/** The heading over the conversations with one person or one agent: they come after the spaces, as in the app. */
export const PEOPLE_HEADING = 'People and agents';

/**
 * Every space of this device in the order of the app's own list (Guy, memo 2027-01-01T21-04-00: "the rules that
 * we've created ... for sorting through agents and other spaces"): the spaces with no organization first, then each
 * organization by name, then the conversations with one person or agent; inside each, the most recently active
 * first, and what cannot be written to last, with the reason (it cannot be picked). Each with its conversations
 * inside. `here`: the conversation the file is in, which is not a place to forward it to.
 */
export function sharePlacesOf(s: Pick<State, 'rooms' | 'convs'>, here?: { topic: string; conv?: string | null }): SharePlace[] {
  const active = byActivity(Object.values(s.rooms), (t) => lastActivity(s, t));
  const shut = (r: RoomSummary) => (r.closed ? 'Its owner deleted this space: it can be read, not written.' : !r.admitted ? 'You have not been let in yet.' : undefined);
  const openFirst = (rooms: RoomSummary[]) => [...rooms.filter((r) => !shut(r)), ...rooms.filter((r) => shut(r))];
  const { ungrouped, orgs } = groupByOrg(active.filter((r) => !isContactRoom(r)));
  const place = (r: RoomSummary, group: string | undefined): SharePlace => {
    const convs = (s.convs[r.topic] ?? r.convs ?? []).filter((c) => !c.archived);
    return {
      id: r.topic,
      name: r.name,
      group,
      closed: shut(r),
      places: (convs.length ? convs : [{ conv: 'main', title: '', last: null }]).map((c) => ({
        id: c.conv,
        name: convTitle(c as never),
        closed: here && here.topic === r.topic && here.conv === c.conv ? 'It is here.' : undefined,
      })),
    };
  };
  return [
    ...openFirst(ungrouped).map((r) => place(r, undefined)),
    ...orgs.flatMap((o) => openFirst(o.rooms).map((r) => place(r, o.name))),
    ...openFirst(active.filter(isContactRoom)).map((r) => place(r, PEOPLE_HEADING)),
  ];
}

/** What the message says when the person wrote nothing: what came, and from where. */
export function sharedWords(names: readonly string[], fromName: string | null | undefined): string {
  const what = names.length === 1 ? names[0]! : `${names.length} files`;
  return fromName ? `Shared ${what} from ${fromName}` : `Shared ${what}`;
}
