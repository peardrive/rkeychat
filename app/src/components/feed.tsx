/**
 * The store's feed items as PearKit `ActivityItem`s, and the dialog an approval opens: a device knocking, an
 * agent's permission, or a proposal to delete a space (approved only on the device that holds it).
 */
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Dialog, Text, Toggle, useToast, type ActivityItem } from '../kit';
import { useStore } from '../store/context';
import type { FeedItem } from '../store/feed';
import { proposalCopy } from '../store/removing';
import type { Proposal } from '../types';
import { ComesBackSwitch } from './LeaveAccount';

/** True for the feed lines that open the dialog rather than a conversation. */
export const opensDialog = (f: FeedItem | undefined | null) => !!f && (f.kind === 'approval' || !!f.proposal);

export function toActivityItems(feed: FeedItem[], grant: (topic: string) => void, answer?: (topic: string, ask: string, choice: string) => void, review?: (f: FeedItem) => void): ActivityItem[] {
  return feed.map((f) => ({
    id: f.id,
    ts: f.ts,
    kind: f.kind,
    title: f.title,
    detail: f.text,
    who: f.who ? { id: f.who, name: f.who, agent: f.whoAgent } : undefined,
    where: f.where,
    unread: f.unread,
    action: f.proposal ? (review ? { label: f.proposal.canApprove ? 'Review' : 'See', onPress: () => review(f) } : undefined) : f.kind === 'approval' && f.ask ? { label: 'Let in', onPress: () => grant(f.ask!.topic) } : f.kind === 'approval' && f.permission && answer ? { label: 'Allow once', onPress: () => answer(f.permission!.topic, f.permission!.id, 'allow_once') } : undefined,
  }));
}

export function ApprovalDialog({ item, onClose, onGrant, onDeny, onAnswer }: { item: FeedItem | null; onClose: () => void; onGrant: (topic: string, wake?: boolean, agents?: boolean, back?: boolean) => void; onDeny: (topic: string) => void; onAnswer?: (topic: string, ask: string, choice: string) => void }) {
  const ask = item?.ask;
  const perm = item?.permission;
  // A device that signs in is the device and its person. The agents that run on it come into every project of the
  // account only when the person who says yes says that too (2026-12-10; off each time the dialog opens).
  const [withAgents, setWithAgents] = useState(false);
  useEffect(() => setWithAgents(false), [item?.id]);
  const itsAgents = ask && ask.action !== 'room' ? (ask.names ?? []).filter((n) => n.role === 'agent').map((n) => n.name) : [];
  // A sign-in again: what was locked out with the device when it left comes back with it. Said before the yes.
  const comesBack = ask && ask.action !== 'room' ? (ask.comesBack ?? []) : [];
  const [back, setBack] = useState(true);
  useEffect(() => setBack(true), [item?.id]);
  if (item?.proposal) return <ProposalDialog proposal={item.proposal} onClose={onClose} />;
  if (perm) {
    const say = (choice: string) => { onAnswer?.(perm.topic, perm.id, choice); onClose(); };
    return (
      <Dialog
        open
        onClose={onClose}
        icon="robot"
        title={`${item?.who ?? 'An agent'} asks for ${perm.tool}`}
        description="Only your own devices can answer. The answer is signed with this device's key and goes into the conversation."
        actions={
          <>
            <Button label="Refuse" variant="danger" onPress={() => say('reject_once')} />
            {perm.always ? <Button label="Allow for this project" variant="secondary" onPress={() => say('allow_always')} /> : null}
            <Button label="Allow once" variant="primary" onPress={() => say('allow_once')} />
          </>
        }
      >
        <Text variant="body-sm" style={{ fontFamily: 'ui-monospace, Menlo, monospace' }}>
          {perm.what}
        </Text>
        {perm.always ? (
          <Text variant="caption" tone="muted" className="pt-2">
            For this project: {perm.always}
          </Text>
        ) : null}
      </Dialog>
    );
  }
  return (
    <Dialog
      open={!!ask}
      onClose={onClose}
      icon="alert-circle"
      title={item ? `${item.who ?? ''} ${item.title}`.trim() : ''}
      description={ask ? (ask.scanned ? `${ask.deviceName} showed its code and asks to be signed in to your account. Compare its name and key with its screen; a yes gives it every project you own.` : `${ask.deviceName} is knocking${ask.room ? ` at ${ask.room}` : ''}. Compare the device name with the other screen before letting it in.`) : undefined}
      actions={
        ask ? (
          <>
            <Button label="No" variant="danger" onPress={() => { onDeny(ask.topic); onClose(); }} />
            <Button label="Let in" variant={ask.action === 'room' ? 'secondary' : 'primary'} onPress={() => { onGrant(ask.topic, false, ask.action !== 'room' && withAgents, back); onClose(); }} />
            {ask.action === 'room' ? <Button label="Let in, with the agents" variant="primary" onPress={() => { onGrant(ask.topic, true); onClose(); }} /> : null}
          </>
        ) : null
      }
    >
      {ask ? (
        <View className="gap-1">
          <Text variant="caption" tone="muted">
            As: {ask.names?.map((n) => `${n.name} (${n.role})`).join(', ') || 'nobody named'}
          </Text>
          <Text variant="micro" tone="subtle" numberOfLines={1}>
            {ask.device}
          </Text>
          <ComesBackSwitch names={comesBack} value={back} onValueChange={setBack} />
          {itsAgents.length ? (
            <View className="pt-2" testID="approval-agents">
              <Toggle
                value={withAgents}
                onValueChange={setWithAgents}
                label={`Also put its ${itsAgents.length === 1 ? 'agent' : 'agents'} into every project`}
                description={`${itsAgents.join(', ')}. Off: the device and its person are signed in, and ${itsAgents.length === 1 ? 'the agent stays' : 'the agents stay'} in the projects ${itsAgents.length === 1 ? 'it is' : 'they are'} in already.`}
              />
            </View>
          ) : null}
        </View>
      ) : null}
    </Dialog>
  );
}

/**
 * A proposal to delete a space. On the device that holds the space: approve (with the folder switch, off unless the
 * proposer asked for the files too) or decline. On the device that made it: wait, or take it back.
 */
function ProposalDialog({ proposal: p, onClose }: { proposal: Proposal; onClose: () => void }) {
  const { actions } = useStore();
  const { toast } = useToast();
  const [files, setFiles] = useState(p.files);
  const [busy, setBusy] = useState<string | null>(null);
  const copy = proposalCopy(p);
  const say = async (choice: 'approve' | 'decline' | 'withdraw') => {
    setBusy(choice);
    try {
      const res = await actions.answerProposal(p.topic, p.id, choice, choice === 'approve' ? files : undefined);
      if (choice === 'approve') {
        toast(res?.folderError ? { title: 'Space deleted for everyone', description: `The folder was not moved to the Trash: ${res.folderError}`, tone: 'warning' } : { title: 'Space deleted for everyone', description: res?.trashed ? 'The folder is in the Trash.' : undefined, tone: 'success' });
      } else toast({ title: choice === 'decline' ? 'Declined' : 'Proposal taken back', description: `${p.room} stays as it is.` });
      onClose();
    } catch (e) {
      toast({ title: 'Could not answer', description: (e as Error).message, tone: 'danger' });
      setBusy(null);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      icon="alert-circle"
      title={copy.title}
      description={copy.description}
      actions={
        p.canApprove ? (
          <>
            <Button label="Decline" variant="ghost" loading={busy === 'decline'} disabled={!!busy} onPress={() => void say('decline')} />
            <Button label="Approve and delete" variant="danger" loading={busy === 'approve'} disabled={!!busy} onPress={() => void say('approve')} />
          </>
        ) : p.mine ? (
          <>
            <Button label="Close" variant="ghost" onPress={onClose} />
            <Button label="Take it back" variant="secondary" loading={busy === 'withdraw'} onPress={() => void say('withdraw')} />
          </>
        ) : (
          <Button label="Close" variant="ghost" onPress={onClose} />
        )
      }
    >
      {p.canApprove && p.folder ? <Toggle value={files} onValueChange={setFiles} label="Move the folder to the Trash" description={`${p.folder}. It can be put back from the Trash.`} /> : null}
    </Dialog>
  );
}
