/**
 * The words of taking a project away (docs/removing-and-deleting.md). One place, so the menu, the dialog, the
 * project pane and the notice in a deleted space say the same thing, and so the tests can read it.
 *
 * Three things can be asked for: `remove` (this device lets go; for a member that is leaving), `delete` (the space
 * closes for everyone: only the device that holds the owner's key) and `propose` (another of the owner's devices
 * asks that one to delete). The folder is only ever moved to the Trash, only on the device that holds it, and only
 * when a person there said so.
 */
import type { ClosedBy, Proposal, RoomSummary } from '../types';
import { homeOf, removalRole, type RemovalRole } from './selectors';

export type RemoveMode = 'remove' | 'delete' | 'propose';

export interface RemovalCopy {
  role: RemovalRole;
  title: string;
  description: string;
  /** The confirming button. */
  confirm: string;
  /** The switch for the folder, when this device may decide about it. Null: no switch. */
  files: { label: string; description: string } | null;
  /** What happens to the folder when there is no switch (it is elsewhere, or there is none). */
  folderNote: string | null;
  /** The most important things it does, as points (deleting for everyone). */
  points?: string[];
  /** The project's name, typed as the yes (deleting for everyone). */
  typeName?: string;
}

type RoomLike = Pick<RoomSummary, 'name' | 'folder' | 'app' | 'owner' | 'ownerDevice' | 'closed'>;

export function removalCopy(mode: RemoveMode, room: RoomLike, myRef?: string | null): RemovalCopy {
  const role = removalRole(room);
  const home = homeOf(room, myRef ?? undefined);
  const here = !!room.folder && home.here;
  const elsewhere = home.name && !home.here ? home.name : null;
  const trash = here ? { label: 'Also move the folder to the Trash', description: `${room.folder}. It can be put back from the Trash.` } : null;
  const stays = room.folder && !here ? `The folder stays on ${elsewhere ?? 'the device that holds it'}.` : null;

  if (mode === 'delete') {
    return {
      role,
      title: `Delete ${room.name} for everyone?`,
      description: '',
      points: ['It closes for every member and on all your devices: nobody can send to it again.', 'Each keeps what they already have, to read. This cannot be undone.'],
      typeName: room.name,
      confirm: 'Delete space',
      files: trash,
      folderNote: stays,
    };
  }
  if (mode === 'propose') {
    const where = elsewhere ?? 'the device that holds its key';
    return {
      role,
      title: `Delete ${room.name} for everyone?`,
      description: `This device does not hold its key, so it is sent to ${where} for approval, under Activity. Nothing happens before.`,
      confirm: 'Send for approval',
      files: room.folder && !here ? { label: 'Also propose moving its folder to the Trash', description: `${room.folder}, on ${where}. It is decided there.` } : trash,
      folderNote: null,
    };
  }
  if (role === 'closed') {
    return { role, title: `Remove ${room.name}?`, description: 'Its owner deleted this space. Removing it takes your copy of the conversations off this device.', confirm: 'Remove', files: trash, folderNote: stays };
  }
  if (role === 'member') {
    return { role, title: `Leave ${room.name}?`, description: 'It goes from this device, and this device leaves the space. The other members keep it, and you can be invited back.', confirm: 'Leave', files: trash, folderNote: stays };
  }
  if (role === 'holder') {
    return {
      role,
      title: `Remove ${room.name} from this device?`,
      description: 'Only this device: the space stays for everyone else. This device holds its owner key, so after this nobody can invite or delete it; to end it for everyone, delete the space instead.',
      confirm: 'Remove',
      files: trash,
      folderNote: stays,
    };
  }
  return { role, title: `Remove ${room.name} from this device?`, description: 'Only this device: the space stays for everyone else.', confirm: 'Remove', files: trash, folderNote: stays };
}

const day = (ts: number) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/** The line in place of the composer in a space its owner deleted. */
export function closedNotice(closed: ClosedBy, me?: string | null): string {
  const who = closed.by === me ? 'You' : `@${closed.by}`;
  return `${who} deleted this space on ${day(closed.ts)}. What was here can still be read; nothing new can be sent.`;
}

/** What a proposal says in its dialog, for the device that can approve it, the one that made it, and any other. */
export function proposalCopy(p: Proposal): { title: string; description: string } {
  const what = `deleting ${p.room} for everyone${p.files ? ' and moving its folder to the Trash' : ''}`;
  if (p.canApprove) return { title: `Delete ${p.room}?`, description: `${p.device ?? `@${p.by}`} proposed ${what}. Members keep what they have, to read. Nothing happens unless you approve it here.` };
  if (p.mine) return { title: `Waiting for ${p.home ?? 'the main device'}`, description: `This device proposed ${what}. It happens when it is approved on ${p.home ?? 'the device that holds the space'}; until then you can take it back.` };
  return { title: `Proposed: delete ${p.room}`, description: `${p.device ?? `@${p.by}`} proposed ${what}. It is decided on ${p.home ?? 'the device that holds the space'}.` };
}

/** What a removal did, for the toast. */
export function removalDone(mode: RemoveMode, copy: RemovalCopy, res: { trashed?: string | null; folderError?: string | null; folder?: string | null }): { title: string; description?: string; tone: 'success' | 'warning' } {
  const title = mode === 'delete' ? 'Space deleted for everyone' : copy.role === 'member' ? 'You left the space' : 'Removed from this device';
  if (res.folderError) return { title, description: `The folder was not moved to the Trash: ${res.folderError}`, tone: 'warning' };
  if (res.trashed) return { title, description: 'The folder is in the Trash.', tone: 'success' };
  return { title, description: res.folder ? 'The folder stays on disk.' : undefined, tone: 'success' };
}
