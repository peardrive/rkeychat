/**
 * "Forward to a space…" (was "Share to…" until 2027-01-01): a file of this project into another project or conversation, through the forward window (`ForwardSheet`, staged for PearKit). The
 * daemon gives the other project its own registration of the file (POST /api/files/share-to: added there, never
 * moved from here), then a message carries it into the conversation that was picked. Rules: `../shareTo.ts`.
 */
import React, { useMemo } from 'react';
import { ForwardSheet, useToast, type ShareTarget } from '../kit';
import { getApi, type SharedFile } from '../api';
import { sharePlacesOf, sharedWords } from '../shareTo';
import { useStore } from '../store/context';

export type ShareFile = { hash: string; name: string };

export function ShareFilesTo({ open, onClose, from, conv, files }: { open: boolean; onClose: () => void; from: string | null; conv?: string | null; files: ShareFile[] }) {
  const { state } = useStore();
  const { toast } = useToast();
  const places = useMemo(() => (open && from ? sharePlacesOf(state, { topic: from, conv }) : []), [open, from, conv, state.rooms, state.convs]);
  const share = async (target: ShareTarget, note: string) => {
    const me = state.me?.human;
    if (!me || !from) throw new Error('No human on this device to post as.');
    const att: SharedFile[] = [];
    for (const f of files) {
      try {
        att.push(await getApi().shareTo({ from, to: target.place.id, hash: f.hash }));
      } catch (e) {
        throw new Error(`${f.name}: ${(e as Error).message}`);
      }
    }
    const fromName = state.rooms[from]?.name;
    await getApi().send({ room: target.place.id, as: me, conv: target.inside?.id ?? 'main', text: note || sharedWords(files.map((f) => f.name), target.place.id === from ? null : fromName), att });
    toast({ title: `Forwarded to ${target.inside ? `${target.place.name} · ${target.inside.name}` : target.place.name}`, duration: 2200 });
  };
  return <ForwardSheet open={open && files.length > 0} onClose={onClose} files={files.map((f) => f.name)} places={places} onForward={share} />;
}
