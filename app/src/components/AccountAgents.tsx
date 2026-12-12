/**
 * The agents of an account's computers, as the Account page says them (docs/ROADMAP.md, "Getting an agent back, and
 * adding one in two or three steps").
 *
 * Heard 2026-12-12: "it looks like none of the agents came back to the conversations/projects". And the answers:
 * "bring old key back", "yes agents come back automatically, but notifies with an undo button", "lets let the warm
 * keys sign them in if they are part of the project (which they should be by default), with root able to ban or
 * override".
 *
 * - `AgentsFoundHere`: on a computer. The agents whose keys are still in their folders, each on its way back: found,
 *   waiting for the account key to see this computer, signing in, back. A line that is back can be undone; one that
 *   was taken out can be brought back.
 * - `AgentsSignedIn`: on the device that holds the account key. What its computers signed in, each with Undo (and
 *   Allow again), and which computers may do this at all.
 * - `AgentsBackNotice`: Home's standing line for the ones the account key has not looked at yet.
 * - `AgentsBackWatcher`: once in the app; says it when an agent comes back on this computer, with Undo.
 *
 * A daemon that says nothing of `agentsFound`, `agentNotices` or `signers` leaves every one of these away.
 */
import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { AgentMark, Button, DeviceMark, NoticeStrip, SettingsBlock, SettingsRow, StatusPill, Text, Toggle, deviceKind, useToast } from '../kit';
import { useStore } from '../store/context';
import { agoWords, foundAgentWords, foundAgentsLine, newNotices, noticeWords } from '../store/silence';
import type { AccountInfo, AgentNotice, FoundAgent } from '../types';

/** One act on an agent, said when it fails; the account comes back by itself (the daemon tells it). */
function useAct() {
  const { toast } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (key: string, what: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await what();
      if (done) toast({ title: done, tone: 'success' });
    } catch (e) {
      toast({ title: 'That did not work', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(null);
    }
  };
  return { busy, act };
}

const folderName = (folder: string) => folder.replace(/\/+$/, '').split('/').pop() || folder;

/** On a computer: the agents whose keys are still here, and where each one is on its way back. */
export function AgentsFoundHere({ account }: { account: AccountInfo | null }) {
  const found = account?.agentsFound ?? null;
  const { busy, act } = useAct();
  if (!found || !found.agents.length) return null;
  const line = (a: FoundAgent) => {
    if (a.state === 'unmatched') return `in ${folderName(a.folder)} · no project of this account is bound to that folder; its key stays where it is`;
    if (a.state === 'barred') return `${a.project} · the account key does not let this computer sign it in`;
    return `${a.project ?? 'no project'} · its key is in ${folderName(a.folder)}`;
  };
  return (
    <SettingsBlock icon={<AgentMark size={18} />} title="Agents found on this computer">
      {/* under the title, not beside it: a phone has no room for both on one line */}
      <Text variant="caption" tone="muted" className="px-1 pb-1" testID="agents-found-line">
        {foundAgentsLine(found.agents, found.waitsFor)}
      </Text>
      <View testID="agents-found">
        {found.agents.map((a, i) => {
          const w = foundAgentWords(a, found.waitsFor);
          return (
            <SettingsRow
              key={a.name}
              label={`@${a.name}`}
              hint={line(a)}
              icon={<View style={{ opacity: a.state === 'back' || a.state === 'signing' ? 1 : 0.5 }}><AgentMark size={34} accessibilityLabel={`@${a.name}`} /></View>}
              control={
                <View className="flex-row items-center gap-2">
                  <StatusPill label={w.status} tone={w.tone} size="sm" />
                  {a.state === 'back' ? <Button label="Undo" size="sm" variant="secondary" loading={busy === a.name} onPress={() => void act(a.name, () => getApi().agentBack({ agent: a.name, undo: true }), `@${a.name} was taken out again`)} testID={`agent-undo-${a.name}`} /> : null}
                  {a.state === 'out' ? <Button label="Bring back" size="sm" variant="primary" loading={busy === a.name} onPress={() => void act(a.name, () => getApi().agentBack({ agent: a.name }))} testID={`agent-back-${a.name}`} /> : null}
                </View>
              }
              divider={i < found.agents.length - 1}
            />
          );
        })}
      </View>
      <Text variant="micro" tone="subtle" className="px-1 pb-3 pt-2" testID="agents-found-note">
        {found.waitsFor
          ? `Each comes back as itself, under the key it had, with its place in every conversation. This computer signs them in by itself once ${found.waitsFor} has seen it.`
          : 'Each comes back as itself, under the key it had, with its place in every conversation. Nothing is made new and nothing is written over.'}
      </Text>
    </SettingsBlock>
  );
}

/** On the device that holds the account key: what its computers signed in, and which of them may. */
export function AgentsSignedIn({ account }: { account: AccountInfo | null }) {
  const notices = account?.agentNotices ?? null;
  const signers = account?.signers ?? null;
  const { busy, act } = useAct();
  // looked at: Home stops saying it
  const fresh = newNotices(notices ?? undefined).length;
  useEffect(() => {
    if (!fresh) return;
    const t = setTimeout(() => void getApi().agentNotice({ act: 'seen' }).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [fresh]);
  if (!notices?.length && !signers?.length) return null;
  const standing = (notices ?? []).filter((n) => n.state === 'in').length;
  const noticeLine = (n: AgentNotice) => (n.state === 'in' ? `${n.project} · signed in by ${n.by}${agoWords(n.at) ? `, ${agoWords(n.at)}` : ''}` : `${n.project} · you took it out. ${n.by} cannot sign it in again until you allow it`);
  return (
    <SettingsBlock icon={<AgentMark size={18} />} title="Agents your computers signed in">
      <Text variant="caption" tone="muted" className="px-1 pb-1" testID="agent-notices-line">
        {notices?.length ? `${standing} in · each can be undone` : 'none yet'}
      </Text>
      {notices?.length ? (
        <View testID="agent-notices">
          {notices.map((n, i) => (
            <SettingsRow
              key={n.id}
              label={`@${n.agent}`}
              hint={noticeLine(n)}
              icon={<View style={{ opacity: n.state === 'in' ? 1 : 0.45 }}><AgentMark size={34} accessibilityLabel={`@${n.agent}`} /></View>}
              control={
                n.state === 'in' ? (
                  <Button label="Undo" size="sm" variant="secondary" loading={busy === n.id} onPress={() => void act(n.id, () => getApi().agentNotice({ id: n.id, act: 'undo' }), `@${n.agent} was taken out of ${n.project}`)} testID={`notice-undo-${n.agent}`} />
                ) : (
                  <Button label="Allow again" size="sm" variant="primary" loading={busy === n.id} onPress={() => void act(n.id, () => getApi().agentNotice({ id: n.id, act: 'allow' }), `@${n.agent} is allowed again`)} testID={`notice-allow-${n.agent}`} />
                )
              }
              divider={i < notices.length - 1 || !!signers?.length}
            />
          ))}
        </View>
      ) : null}
      {signers?.length ? (
        <View testID="agent-signers">
          <Text variant="caption" tone="muted" className="px-1 pb-1 pt-3">
            Computers that may sign their agents in
          </Text>
          {signers.map((s, i) => (
            <SettingsRow
              key={s.device}
              label={s.device}
              hint={s.may ? `${s.agents} ${s.agents === 1 ? 'agent' : 'agents'} in, in the projects this computer is in` : 'its agents wait for your yes, one by one'}
              icon={<DeviceMark kind={deviceKind(s.device)} online={null} size={34} />}
              control={<Toggle value={s.may} disabled={busy === s.device} onValueChange={(may) => void act(s.device, () => getApi().agentSigner({ device: s.device, may }))} accessibilityLabel={`${s.device} may sign its agents in`} />}
              divider={i < signers.length - 1}
            />
          ))}
        </View>
      ) : null}
      <Text variant="micro" tone="subtle" className="px-1 pb-3 pt-2">
        A computer signs an agent only into a project that computer is in. Agents already in stay until you undo them. Only this device, which holds the account key, can undo or forbid.
      </Text>
    </SettingsBlock>
  );
}

/** Home's standing line: agents the computers signed in that the account key has not looked at yet. */
export function AgentsBackNotice({ onReview }: { size?: 'wide'; onReview?: () => void }) {
  const { state } = useStore();
  const { busy, act } = useAct();
  const fresh = newNotices(state.account?.agentNotices);
  const words = noticeWords(fresh);
  if (!words) return null;
  const one = words.one;
  return (
    <NoticeStrip
      testID="agents-back"
      mark={<AgentMark size={30} />}
      title={words.title}
      detail={words.detail}
      action={
        one
          ? { label: 'Undo', loading: busy === one.id, testID: 'agents-back-undo', onPress: () => void act(one.id, () => getApi().agentNotice({ id: one.id, act: 'undo' }), `@${one.agent} was taken out of ${one.project}`) }
          : onReview
            ? { label: 'Review', testID: 'agents-back-review', onPress: onReview }
            : undefined
      }
    />
  );
}

/** Once in the app: an agent that comes back on this computer is said, with its Undo (Guy: "notifies with an undo button"). */
export function AgentsBackWatcher() {
  const { state } = useStore();
  const { toast } = useToast();
  const found = state.account?.agentsFound?.agents;
  const was = useRef<Record<string, FoundAgent['state']> | null>(null);
  useEffect(() => {
    if (!found) return;
    const before = was.current;
    was.current = Object.fromEntries(found.map((a) => [a.name, a.state]));
    if (!before) return; // what was back before this page opened is not news
    for (const a of found) {
      if (a.state !== 'back' || before[a.name] === 'back' || before[a.name] === undefined) continue;
      toast({
        title: `@${a.name} is back${a.project ? ` in ${a.project}` : ''}`,
        description: 'Under the key it had. It answers there again.',
        tone: 'success',
        duration: 9000,
        action: { label: 'Undo', onPress: () => void getApi().agentBack({ agent: a.name, undo: true }).catch((e) => toast({ title: 'Could not undo', description: (e as Error).message, tone: 'danger' })) },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);
  return null;
}
