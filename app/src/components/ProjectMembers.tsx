/**
 * The members of a project: who is here, and who is no longer here with the undo beside them
 * (docs/removing-and-deleting.md, "People"; the words and the rules are in store/people.ts).
 *
 * The owner removes a person from this project or from every project of theirs, and adds them back at any moment:
 * nothing here is final. A row nobody wants to see is taken off this device's list and can be shown again.
 */
import React, { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { getApi } from '../api';
import { Avatar, Button, Chip, Dialog, IconButton, MenuButton, SegmentedControl, StatusDot, Text, useToast } from '../kit';
import { BEHIND, addedBackToast, canAddBack, canRemove, goneLine, goneRows, membersHere, removeCopy, removedToast } from '../store/people';
import { useStore } from '../store/context';
import type { RoomDetail } from '../store/reducer';
import type { Gone } from '../types';
import { LineHeader } from './SettingLines';

export interface ProjectMembersProps {
  topic: string;
  roomName: string;
  detail: RoomDetail | null | undefined;
  /** This device holds the owner's key of the room: it may remove and add back. */
  owner: boolean;
  onOpenProfile: (name: string) => void;
  /** At the right of the heading (the history button). */
  trailing?: React.ReactNode;
  /** Under the people: knocks, then "+ Invite". */
  footer?: React.ReactNode;
  /** The people no longer here (behind the heading's history button). Default true. */
  showGone?: boolean;
}

type Where = 'here' | 'everywhere';

export function ProjectMembers({ topic, roomName, detail, owner, onOpenProfile, trailing, footer, showGone = true }: ProjectMembersProps) {
  const { toast } = useToast();
  const { actions } = useStore();
  const failed = (title: string) => (e: unknown) => toast({ title, description: (e as Error).message, tone: 'danger' });
  // people let in by an invitation: whether the owner lets them wake the agents (room.mayWake)
  const guests = detail?.guests ?? {};
  const allow = (name: string, wake: boolean) =>
    actions
      .allowMember(topic, name, wake)
      .then(() => toast({ title: wake ? `${name} can use the agents here` : `${name} no longer wakes the agents here`, description: wake ? 'What the agents do for them still asks you first.' : 'They can still talk here.', tone: 'success' }))
      .catch(failed(wake ? `Could not let ${name} use the agents` : 'Could not change it'));
  // people only: the agents have their own list above (ProjectPane)
  const members = membersHere(detail).filter((m) => m.role === 'human');
  const { listed, hidden } = goneRows(detail);
  const [removing, setRemoving] = useState<string | null>(null);
  const [backFor, setBackFor] = useState<Gone | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showHidden, setShowHidden] = useState(false);
  const web = Platform.OS === 'web';


  const addBack = async (name: string, everywhere: boolean) => {
    setBusy(name);
    try {
      toast({ ...addedBackToast(await getApi().addBackMember({ room: topic, name, everywhere })), tone: 'success' });
    } catch (e) {
      failed(`Could not add ${name} back`)(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (name: string, where: Where) => {
    const r = await getApi().removeMember({ room: topic, name, everywhere: where === 'everywhere' });
    toast({ ...removedToast(r), action: { label: 'Undo', onPress: () => void addBack(name, r.everywhere) } });
  };

  const hide = async (name: string, hide: boolean) => {
    try {
      await getApi().hideMember({ room: topic, name, hidden: hide });
      if (hide) toast({ title: `${name} is off this list`, description: 'Only on this device. Nothing else changes.', duration: 4000, action: { label: 'Undo', onPress: () => void getApi().hideMember({ room: topic, name, hidden: false }).catch(failed('Could not show them again')) } });
    } catch (e) {
      failed(hide ? 'Could not take them off the list' : 'Could not show them again')(e);
    }
  };

  const goneRow = (g: Gone) => (
    <View key={g.name} className="flex-row items-center gap-2.5 py-1.5" testID={`gone-${g.name}`}>
      <View style={{ opacity: 0.55 }}>
        <Avatar seed={g.name} size={22} label={g.name} />
      </View>
      <View className="min-w-0 flex-1">
        <Text variant="body" tone="muted" numberOfLines={1}>
          {g.name}
        </Text>
        <Text variant="micro" tone="subtle" numberOfLines={2}>
          {goneLine(g, { owner })}
        </Text>
      </View>
      {canAddBack(g, owner) ? (
        <Button label="Add back" size="sm" variant="secondary" loading={busy === g.name} onPress={() => (g.everywhere ? setBackFor(g) : void addBack(g.name, false))} accessibilityLabel={`Add ${g.name} back`} />
      ) : null}
      {g.hidden ? (
        <Button label="Show" size="sm" variant="ghost" onPress={() => void hide(g.name, false)} accessibilityLabel={`Show ${g.name} in the list again`} />
      ) : (
        <IconButton icon="close" size="xs" hitSlop={6} tooltip="Delete from this list" accessibilityLabel={`Delete ${g.name} from this list`} onPress={() => void hide(g.name, true)} />
      )}
    </View>
  );

  return (
    <>
      <LineHeader label="Members" trailing={trailing} />
      {detail?.newerRules ? (
        <Text variant="caption" tone="warning" className="pb-1" testID="members-behind">
          {BEHIND}
        </Text>
      ) : null}
      {members.map((m) => (
        <View key={m.name} className="flex-row items-center gap-1" testID={`member-${m.name}`}>
          <Pressable accessibilityRole="button" accessibilityLabel={m.name} onPress={() => onOpenProfile(m.name)} className={`min-w-0 flex-1 flex-row items-center gap-2.5 rounded-md py-1.5 hover:bg-overlay/5 ${web ? 'cursor-pointer' : ''}`}>
            <Avatar seed={m.name} size={22} label={m.name} />
            <Text variant="body" numberOfLines={1} className="min-w-0 flex-1">
              {m.name}
            </Text>
            {m.online ? <StatusDot tone="success" size={6} /> : null}
            {m.local ? (
              <Text variant="caption" tone="subtle">
                me
              </Text>
            ) : guests[m.name] ? (
              <Chip size="sm" label={guests[m.name]!.wake ? 'guest · agents' : 'guest'} />
            ) : null}
          </Pressable>
          {canRemove(m, owner) || (owner && guests[m.name]) ? (
            <MenuButton
              icon="more"
              size="xs"
              variant="ghost"
              align="right"
              width={250}
              accessibilityLabel={`More about ${m.name}`}
              items={[
                { key: 'profile', label: 'Open profile', icon: 'people', onSelect: () => onOpenProfile(m.name) },
                ...(owner && guests[m.name]
                  ? [guests[m.name]!.wake
                      ? { key: 'unwake', label: 'Stop letting them use the agents', icon: 'robot' as const, onSelect: () => void allow(m.name, false) }
                      : { key: 'wake', label: 'Let them use the agents', icon: 'robot' as const, onSelect: () => void allow(m.name, true) }]
                  : []),
                ...(canRemove(m, owner) ? [{ key: 'remove', label: 'Remove…', icon: 'close' as const, danger: true, onSelect: () => setRemoving(m.name) }] : []),
              ]}
            />
          ) : null}
        </View>
      ))}
      {footer}

      {showGone && (listed.length || hidden.length) ? (
        <View testID="members-gone">
          <LineHeader label="No longer here" count={listed.length || undefined} />
          {listed.map(goneRow)}
          {hidden.length ? (
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: showHidden }} onPress={() => setShowHidden((s) => !s)} className={`py-1 ${web ? 'cursor-pointer' : ''}`} testID="members-hidden-toggle">
              <Text variant="micro" tone="subtle">
                {showHidden ? 'Hide them again' : `${hidden.length} deleted from this list. Show`}
              </Text>
            </Pressable>
          ) : null}
          {showHidden ? hidden.map(goneRow) : null}
        </View>
      ) : null}

      <RemoveMemberDialog name={removing} roomName={roomName} onClose={() => setRemoving(null)} onSubmit={remove} />
      <Dialog
        open={!!backFor}
        onClose={() => setBackFor(null)}
        icon="people"
        title={backFor ? `Add ${backFor.name} back?` : ''}
        description={backFor ? `You removed ${backFor.name} from every project. Back in ${roomName} only, or in all of them?` : undefined}
        actions={
          <>
            <Button label={`Only ${roomName}`} variant="ghost" onPress={() => { const g = backFor; setBackFor(null); if (g) void addBack(g.name, false); }} />
            <Button label="Every project" variant="primary" onPress={() => { const g = backFor; setBackFor(null); if (g) void addBack(g.name, true); }} />
          </>
        }
      />
    </>
  );
}

/** Asks where: this project, or every project of mine. Says that it can be undone at any moment. */
function RemoveMemberDialog({ name, roomName, onClose, onSubmit }: { name: string | null; roomName: string; onClose: () => void; onSubmit: (name: string, where: Where) => Promise<void> }) {
  const [where, setWhere] = useState<Where>('here');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // the words are kept while the dialog closes
  const last = React.useRef<string | null>(null);
  if (name) last.current = name;
  React.useEffect(() => {
    if (name) {
      setWhere('here');
      setError(null);
      setBusy(false);
    }
  }, [name]);
  const who = last.current;
  const copy = who ? removeCopy(who, roomName) : null;
  const submit = async () => {
    if (!who) return;
    setBusy(true);
    try {
      await onSubmit(who, where);
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog open={!!name && !!copy} onClose={onClose} icon="alert-circle" title={copy?.title ?? ''} description={copy?.description} actions={<><Button label="Cancel" variant="ghost" onPress={onClose} /><Button label={copy?.confirm ?? 'Remove'} variant="danger" loading={busy} onPress={submit} testID="remove-member-confirm" /></>}>
      <View className="gap-2">
        <SegmentedControl options={copy?.where ?? []} value={where} onChange={(v) => setWhere(v as Where)} fullWidth accessibilityLabel="Where" />
        <Text variant="caption" tone="muted">
          {copy?.note(where)}
        </Text>
        {error ? (
          <Text variant="caption" tone="danger">
            {error}
          </Text>
        ) : null}
      </View>
    </Dialog>
  );
}
