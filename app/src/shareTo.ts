/**
 * Sharing a file of one project into another (Guy, 2026-12-25: "I should be able to take the registration of the
 * file and just post it directly into any other chat or group or space ... only if the space is gated or has a
 * particular policy or permissions should that be restricted"). The rules, without the window: which places PearKit's
 * `ShareToSheet` is given, and the words of the message that carries the file there.
 */
import type { SharePlace } from 'pearkit';
import { byActivity, convTitle, lastActivity, orgOf } from './store/selectors';
import type { State } from './store/reducer';

/**
 * Every project of this device, the most recently active first, under its organization, with its conversations
 * inside. A project that cannot be written to is listed with the reason, and cannot be picked. `here`: the
 * conversation the file is in, which is not a place to share it to.
 */
export function sharePlacesOf(s: Pick<State, 'rooms' | 'convs'>, here?: { topic: string; conv?: string | null }): SharePlace[] {
  return byActivity(Object.values(s.rooms), (t) => lastActivity(s, t)).map((r) => {
    const convs = (s.convs[r.topic] ?? r.convs ?? []).filter((c) => !c.archived);
    const closed = r.closed ? 'Its owner deleted this space: it can be read, not written.' : !r.admitted ? 'You have not been let in yet.' : undefined;
    return {
      id: r.topic,
      name: r.name,
      group: orgOf(r) ?? undefined,
      closed,
      places: (convs.length ? convs : [{ conv: 'main', title: '', last: null }]).map((c) => ({
        id: c.conv,
        name: convTitle(c as never),
        closed: here && here.topic === r.topic && here.conv === c.conv ? 'It is here.' : undefined,
      })),
    };
  });
}

/** What the message says when the person wrote nothing: what came, and from where. */
export function sharedWords(names: readonly string[], fromName: string | null | undefined): string {
  const what = names.length === 1 ? names[0]! : `${names.length} files`;
  return fromName ? `Shared ${what} from ${fromName}` : `Shared ${what}`;
}
