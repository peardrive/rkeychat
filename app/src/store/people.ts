/**
 * The people of a project: who is here, who is no longer here, and the words of removing somebody and adding them
 * back (docs/removing-and-deleting.md, "People").
 *
 * Guy, 2026-12-02: "i want nothing to feel trapped or irrevocable in this system". So: the owner removes a person
 * from this project or from every project of theirs; the person stays in the list, marked, with Add back beside
 * them, and Add back works at once, as often as wanted. While removed, their keys cannot ask to come in again:
 * only the owner brings them back. A row nobody wants to see is taken off this device's list, which changes nothing
 * about the person and can be shown again.
 */
import type { AddedBack, Gone, Participant, RemovedEverywhere, RoomSnapshot, Seat } from '../types';

type Detail = Pick<RoomSnapshot, 'participants'> & { seats?: Seat[]; gone?: Gone[] };

/** A participant who is in the room now. A row without a status is from a daemon older than this list: it counts. */
export const isHere = (p: Pick<Participant, 'status'>): boolean => !p.status || p.status === 'active';

/** The Members list: everybody who is here and is not one of the project's own seats. */
export function membersHere(detail: Detail | null | undefined): Participant[] {
  const seats = detail?.seats ?? [];
  return (detail?.participants ?? []).filter((p) => isHere(p) && !seats.some((s) => s.name === p.name));
}

/** The people no longer here, newest first, in two piles: the ones listed and the ones taken off this device's list. */
export function goneRows(detail: Detail | null | undefined): { listed: Gone[]; hidden: Gone[] } {
  const here = new Set((detail?.participants ?? []).filter(isHere).map((p) => p.name));
  const all = (detail?.gone ?? []).filter((g) => !here.has(g.name)).sort((a, b) => b.at - a.at);
  return { listed: all.filter((g) => !g.hidden), hidden: all.filter((g) => g.hidden) };
}

/** Only a person the owner removed has an Add back; somebody who left is invited again, a stolen key never returns. */
export const canAddBack = (g: Pick<Gone, 'how'>, owner: boolean): boolean => owner && g.how === 'removed';

/** May this person be removed from here? The owner, about anybody but themselves. */
export const canRemove = (p: Pick<Participant, 'local' | 'role'>, owner: boolean): boolean => owner && !(p.local && p.role === 'human');

const DAY = 86_400_000;

/** "today", "yesterday", "3 days ago", then the date. */
export function whenWords(at: number, now = Date.now()): string {
  if (!at) return '';
  const days = Math.floor((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

/** The line under a name in "No longer here". */
export function goneLine(g: Gone, { owner, now = Date.now() }: { owner: boolean; now?: number }): string {
  const when = whenWords(g.at, now);
  const tail = when ? `, ${when}` : '';
  if (g.how === 'left') return `Left${tail}. Invite them to bring them back.`;
  if (g.how === 'compromised') return `A key of theirs was marked stolen${tail}. They join again with new keys, through an invitation.`;
  if (!owner) return `Removed by the owner${tail}.`;
  return g.everywhere ? `You removed them from every project${tail}.` : `You removed them${tail}.`;
}

export interface RemoveCopy {
  title: string;
  description: string;
  /** The two places a removal can reach. */
  where: { value: 'here' | 'everywhere'; label: string }[];
  /** What the chosen place means. */
  note: (where: 'here' | 'everywhere') => string;
  confirm: string;
}

/** The dialog that asks where. */
export function removeCopy(name: string, room: string): RemoveCopy {
  return {
    title: `Remove ${name}?`,
    description: `They stop receiving what is said from now on, and cannot ask to come back: only you add them back. You can do that at any moment.`,
    where: [
      { value: 'here', label: 'This project' },
      { value: 'everywhere', label: 'Every project of mine' },
    ],
    note: (where) => (where === 'everywhere' ? `Out of every project of yours they are in, and no invitation of yours lets them in until you add them back.` : `Only ${room}. They stay in your other projects.`),
    confirm: 'Remove',
  };
}

const list = (names: string[]): string => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/** What to say once somebody was removed. */
export function removedToast(r: { removed: string; rooms: string[]; everywhere: boolean }): { title: string; description?: string } {
  if (r.everywhere) return { title: `${r.removed} removed from every project`, description: r.rooms.length > 1 ? list(r.rooms) : undefined };
  return { title: `${r.removed} removed` };
}

/** What to say once somebody is back: where, and which devices will not see it until they update. */
export function addedBackToast(r: AddedBack): { title: string; description?: string } {
  const title = r.everywhere && r.rooms.length > 1 ? `${r.back} is back in ${list(r.rooms)}` : r.everywhere && !r.rooms.length ? `${r.back} is off the list` : `${r.back} is back`;
  const older = r.older ?? [];
  if (!older.length) return { title };
  return { title, description: `${list(older)} ${older.length === 1 ? 'runs' : 'run'} an older rKeyChat and will not see this until ${older.length === 1 ? 'it updates' : 'they update'}.` };
}

/** The line under a name in Settings, "Removed from every project". */
export function everywhereLine(e: Pick<RemovedEverywhere, 'at' | 'rooms'>, now = Date.now()): string {
  const when = whenWords(e.at, now);
  const head = when ? `Removed ${when}.` : 'Removed.';
  return e.rooms.length ? `${head} Out of ${list(e.rooms)}; no invitation of yours lets them in.` : `${head} In none of your projects now; no invitation of yours lets them in.`;
}

/** The people removed everywhere, as far as the loaded rooms say: the list in Settings is read again when it changes. */
export const everywhereKey = (details: Record<string, { gone?: Gone[] }>): string =>
  Object.values(details)
    .flatMap((d) => (d.gone ?? []).filter((g) => g.everywhere).map((g) => g.name))
    .sort()
    .join(',');

/** The note for a device that met a member statement it does not know. */
export const BEHIND = 'This device runs an older rKeyChat than the owner: update it to follow who is in this project.';
