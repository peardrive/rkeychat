/**
 * The project: name, prompt, folder and home, organization, seats, members, inviting someone, archived conversations,
 * and taking it away (what this device may do: removalRole). It is the page of a conversation's third tab (the
 * sliders), on the phone and on a desktop alike; until 2026-12-01 it was a sheet on the phone and a panel beside
 * the messages on a desktop.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { getApi } from '../api';
import { rkc } from '../hooks';
import { Avatar, Button, Chip, DangerZone, Divider, EmptyState, Icon, IconButton, LinkField, Pane, PaneBody, SectionLabel, SegmentedControl, StatusDot, Text, TextField, copyToClipboard, useToast, type StatusTone } from '../kit';
import { useStore } from '../store/context';
import { archivedConvs, convTitle, homeOf, orgOf, removalRole, selectedRoom, thinkingIn } from '../store/selectors';
import { closedNotice } from '../store/removing';
import { roundsLine } from '../store/budget';
import { invitationLine, readInvitation } from '../store/invitation';
import type { AgentState, Invitation, Seat } from '../types';
import type { ProjectAction } from './ProjectList';
import { ProjectAccess } from './ProjectAccess';

export interface ProjectPaneProps {
  phone: boolean;
  onChangeFolder: () => void;
  onProjectAction: (action: ProjectAction, topic: string) => void;
  onOpenProfile: (name: string) => void;
}

const seatTone: Record<AgentState, StatusTone> = { idle: 'success', thinking: 'primary', waiting: 'warning', error: 'danger', offline: 'neutral' };

export function ProjectPane({ phone, onChangeFolder, onProjectAction, onOpenProfile }: ProjectPaneProps) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const room = selectedRoom(state);
  const topic = room?.topic ?? null;
  const detail = topic ? state.details[topic] : undefined;
  const charter = detail?.charter.text ?? '';
  const [prompt, setPrompt] = useState(charter);
  const [saving, setSaving] = useState(false);
  const [archivedOpen, setArchivedOpen] = useState(false);
  // the invitation made from this page: a pearcore:// link, good once, for an hour (store/invitation.ts)
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [inviting, setInviting] = useState<'making' | 'cancelling' | null>(null);
  const [, tick] = useState(0);
  // the room's cap on Auto: the most any seat here runs without asking, per grant
  const cap = detail?.autoCap ?? null;
  const [capMin, setCapMin] = useState(cap?.minutes ? String(cap.minutes) : '');
  const [capTurns, setCapTurns] = useState(cap?.turns ? String(cap.turns) : '');
  const [savingCap, setSavingCap] = useState(false);
  const capDirty = (Number(capMin) || 0) !== (cap?.minutes ?? 0) || (Number(capTurns) || 0) !== (cap?.turns ?? 0);

  // the round budget: how many agent-to-agent hops a human message buys (standing), or the agents left open
  const budget = detail?.budget ?? null;
  const standingRounds = budget?.rounds ?? budget?.limit ?? 3;
  const [rounds, setRounds] = useState(String(standingRounds));
  const [savingRounds, setSavingRounds] = useState<string | null>(null);
  const roundsOpen = !!budget && (budget.unlimited || (!!budget.until && budget.until > Date.now()));
  const roundsDirty = (Number(rounds) || 0) !== standingRounds || roundsOpen;

  useEffect(() => setPrompt(charter), [charter, topic]);
  useEffect(() => {
    setCapMin(cap?.minutes ? String(cap.minutes) : '');
    setCapTurns(cap?.turns ? String(cap.turns) : '');
  }, [cap?.minutes, cap?.turns, topic]);
  useEffect(() => setRounds(String(standingRounds)), [standingRounds, topic]);
  const changeRounds = async (change: { action: 'rounds' | 'until' | 'unlimited'; n?: number; hours?: number }, done: string) => {
    if (!topic) return;
    setSavingRounds(change.action);
    try {
      await actions.setRounds(topic, change);
      toast({ title: done, tone: 'success', duration: 1500 });
    } catch (e) {
      toast({ title: 'Could not change the rounds', description: (e as Error).message, tone: 'danger' });
    } finally {
      setSavingRounds(null);
    }
  };
  const saveCap = async () => {
    if (!topic) return;
    setSavingCap(true);
    try {
      await actions.setAutoCap(topic, { minutes: Number(capMin) || null, turns: Number(capTurns) || null });
      toast({ title: Number(capMin) || Number(capTurns) ? 'Auto cap set' : 'Auto cap lifted', tone: 'success', duration: 1500 });
    } catch (e) {
      toast({ title: 'Could not set the cap', description: (e as Error).message, tone: 'danger' });
    } finally {
      setSavingCap(false);
    }
  };
  // An invitation belongs to the project it was made for: another project's page starts without one. (It stays
  // good on the daemon until it is used, cancelled or an hour old: `rkeychat invitations` lists them.)
  useEffect(() => setInvitation(null), [topic]);
  // the minutes under the link count down, and the link goes when its hour is over
  useEffect(() => {
    if (!invitation) return;
    const left = invitation.expires - Date.now();
    if (left <= 0) return setInvitation(null);
    const t = setTimeout(() => tick((n) => n + 1), Math.min(left, 30_000));
    return () => clearTimeout(t);
  });
  // a device used it: it waits under Activity. Once that is answered the invitation is finished either way
  // (let in: it was good once; declined: the daemon closes it), so the link leaves the page.
  const knocking = !!invitation && state.feed.some((x) => x.id === `ask:${invitation.topic}`);
  const knocked = useRef(false);
  useEffect(() => {
    if (knocking) knocked.current = true;
    else if (knocked.current) {
      knocked.current = false;
      setInvitation(null);
    }
  }, [knocking]);
  const invite = async () => {
    if (!topic || inviting) return;
    setInviting('making');
    try {
      const made = readInvitation(await getApi().offerInvitation(topic));
      if (!made) throw new Error('rKeyChat did not answer with an invitation link');
      setInvitation(made);
    } catch (e) {
      toast({ title: 'Could not make an invitation', description: (e as Error).message, tone: 'danger' });
    } finally {
      setInviting(null);
    }
  };
  const cancelInvitation = async () => {
    if (!invitation || inviting) return;
    setInviting('cancelling');
    try {
      await getApi().cancelInvitation(invitation.topic);
    } catch {
      // already used, cancelled or run out: it is gone either way
    } finally {
      setInvitation(null);
      setInviting(null);
    }
  };

  const dirty = prompt !== charter;
  const save = async () => {
    if (!topic) return;
    setSaving(true);
    try {
      await actions.saveCharter(topic, prompt);
      toast({ title: 'Prompt saved', tone: 'success' });
    } catch (e) {
      toast({ title: 'Could not save the prompt', description: (e as Error).message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };

  const seatState = (s: Seat): AgentState => {
    if (!topic) return 'offline';
    const busy = (state.convs[topic] ?? []).some((c) => !c.archived && thinkingIn(state, topic, c.conv).includes(s.name));
    if (busy) return 'thinking';
    const live = Object.values(state.agents).flatMap((m) => (m[s.name] ? [m[s.name]] : []));
    if (live.includes('error')) return 'error';
    const p = detail?.participants.find((x) => x.name === s.name);
    return p && p.online === false ? 'offline' : 'idle';
  };

  // No header of its own: it is the page of the conversation's settings tab, under the conversation's name.
  // A wide window keeps it to a readable column.
  const frame = (pane: React.ReactNode) => (
    <View className="min-h-0 w-full flex-1 items-center" {...({ dataSet: { projectSettings: '' } } as object)}>
      <View className="min-h-0 w-full max-w-[720px] flex-1">{pane}</View>
    </View>
  );

  if (!room) {
    return frame(
      <Pane surface="transparent">
        <EmptyState icon="folder" title="Nothing selected" />
      </Pane>,
    );
  }

  const seats = detail?.seats ?? [];
  const ownerDevice = !!(detail?.ownerDevice ?? room.owner);
  const members = (detail?.participants ?? []).filter((p) => !seats.some((s) => s.name === p.name));
  const archived = archivedConvs(state, room.topic);
  const bridge = rkc();
  const home = homeOf({ folder: room.folder, app: detail?.app ?? room.app }, state.me?.ref);
  const homeDevice = home.name ? state.devices.find((d) => d.name === home.name || d.ref === (detail?.app ?? room.app)?.home?.device) : state.devices.find((d) => d.here);
  const org = orgOf(room);

  const closed = detail?.closed ?? room.closed ?? null;
  const role = removalRole({ owner: room.owner, ownerDevice: detail?.ownerDevice ?? room.ownerDevice, closed });
  const deleteArchived = async (conv: string, name: string) => {
    try {
      await actions.deleteConversation(room.topic, conv);
      toast({ title: 'Conversation deleted', description: name, action: { label: 'Undo', onPress: () => void actions.deleteConversation(room.topic, conv, false).catch((e) => toast({ title: 'Could not bring it back', description: (e as Error).message, tone: 'danger' })) } });
    } catch (e) {
      toast({ title: 'Could not delete', description: (e as Error).message, tone: 'danger' });
    }
  };

  return frame(
    <Pane surface="transparent">
      <PaneBody contentClassName={phone ? 'gap-1 px-3 pb-8 pt-3' : 'gap-1 px-5 pb-8 pt-4'}>
        {/* Name + organization */}
        <View className="flex-row items-center gap-2 pb-1">
          <Avatar seed={room.topic} size={36} label={room.name} />
          <View className="min-w-0 flex-1">
            <Pressable accessibilityRole="button" accessibilityLabel="Rename project" onPress={() => onProjectAction('rename', room.topic)} className={Platform.OS === 'web' ? 'cursor-pointer' : undefined}>
              <Text variant="body-lg" numberOfLines={1}>
                {room.name}
              </Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Move to organization" onPress={() => onProjectAction('org', room.topic)} className={Platform.OS === 'web' ? 'cursor-pointer' : undefined}>
              <Text variant="caption" tone="subtle" numberOfLines={1}>
                {org ? `in ${org}` : 'No organization · add one'}
              </Text>
            </Pressable>
          </View>
          <IconButton icon="document" size="sm" tooltip="Rename" onPress={() => onProjectAction('rename', room.topic)} />
        </View>

        {/* A space its owner deleted is a copy to read: nothing to set up, only who was in it and what was archived */}
        {closed ? (
          <View accessibilityRole="alert" className="mt-2 flex-row items-start gap-2 rounded-xl border border-overlay/[0.08] bg-overlay/[0.04] px-3 py-2.5">
            <Icon name="alert-circle" size={14} tone="muted" />
            <Text variant="caption" tone="muted" className="min-w-0 flex-1">
              {closedNotice(closed, state.me?.human)}
            </Text>
          </View>
        ) : (
        <>
        <SectionLabel label="Prompt" inset="none" className="pb-1.5 pt-2" />
        <TextField multiline value={prompt} onChangeText={setPrompt} placeholder="What this project is, what its agents should keep in mind." numberOfLines={5} accessibilityLabel="Project prompt" inputStyle={{ minHeight: 88 }} />
        <View className="flex-row items-center justify-end gap-2 pt-1.5">
          {dirty ? <Button label="Revert" variant="ghost" size="sm" onPress={() => setPrompt(charter)} /> : null}
          <Button label="Save" variant="primary" size="sm" disabled={!dirty} loading={saving} onPress={save} />
        </View>

        {/* Folder + home */}
        <SectionLabel label="Folder" inset="none" className="pb-1.5 pt-4" />
        <View className="flex-row items-center gap-1.5 rounded-field border border-overlay/[0.08] bg-overlay/5 py-1.5 pl-3 pr-1">
          <Icon name="folder" size={14} tone={room.folder ? 'accent' : 'subtle'} />
          <Text variant="label" tone={room.folder ? 'foreground' : 'subtle'} numberOfLines={1} className="min-w-0 flex-1" style={{ fontFamily: Platform.OS === 'web' ? 'ui-monospace, SFMono-Regular, Menlo, monospace' : 'Menlo' }}>
            {room.folder ?? (home.name && !home.here ? `on ${home.name}` : 'No folder on this device')}
          </Text>
          {room.folder ? (
            <IconButton
              icon="copy"
              size="xs"
              tooltip="Copy path"
              onPress={async () => {
                await copyToClipboard(room.folder!);
                toast({ title: 'Path copied', duration: 1500 });
              }}
            />
          ) : null}
          {bridge?.openFolder && room.folder ? <IconButton icon="folder-open" size="xs" tooltip="Open folder" onPress={() => void bridge.openFolder?.(room.folder!)} /> : null}
        </View>
        <View className="flex-row items-center gap-2 pt-2">
          <StatusDot tone={homeDevice ? (homeDevice.online || homeDevice.here ? 'success' : 'neutral') : 'neutral'} size={8} />
          <Text variant="caption" tone="muted" numberOfLines={1} className="min-w-0 flex-1">
            Home: {home.here ? `${home.name ?? state.me?.device ?? 'this device'} (this device)` : home.name ?? 'nowhere yet'}
          </Text>
          {home.here || !home.name ? <Button label={room.folder ? 'Change…' : 'Bind a folder…'} variant="subtle" size="sm" onPress={onChangeFolder} /> : null}
        </View>

        {/* What the agents read without asking */}
        <ProjectAccess topic={room.topic} canAdd={!!room.folder} />

        {/* Seats */}
        <SectionLabel label="Seats" count={seats.length || undefined} inset="none" className="pb-1 pt-4" />
        {seats.length ? (
          seats.map((s) => {
            const st = seatState(s);
            return (
              <Pressable key={s.name} accessibilityRole="button" accessibilityLabel={`@${s.name}`} onPress={() => onOpenProfile(s.name)} className={`flex-row items-center gap-2.5 rounded-md py-1.5 hover:bg-overlay/5 ${Platform.OS === 'web' ? 'cursor-pointer' : ''}`}>
                <StatusDot tone={seatTone[st]} size={8} pulse={st === 'thinking'} accessibilityLabel={st} />
                <View className="min-w-0 flex-1">
                  <Text variant="body" numberOfLines={1}>
                    @{s.name}
                  </Text>
                  <Text variant="caption" tone="subtle" numberOfLines={1}>
                    {st === 'thinking' ? 'thinking…' : st}
                    {detail?.charter.agents?.[s.name]?.role ? ` · ${detail.charter.agents[s.name].role}` : ''}
                  </Text>
                </View>
                <Chip size="sm" label={s.bridge} />
                {s.bridge === 'claude' ? (
                  <SegmentedControl
                    size="sm"
                    options={[
                      { value: 'cli', label: 'cli' },
                      { value: 'acp', label: 'acp' },
                    ]}
                    value={s.via ?? 'acp'}
                    onChange={(via) => actions.setSeatVia(s.name, via as 'acp' | 'cli').catch((e) => toast({ title: 'Could not change the bridge', description: (e as Error).message, tone: 'danger' }))}
                  />
                ) : null}
                <Icon name="chevron-right" size={12} tone="subtle" />
              </Pressable>
            );
          })
        ) : (
          <Text variant="caption" tone="subtle" className="py-1">
            No agent seat in this project.
          </Text>
        )}
        {seats.length ? (
          <View className="gap-1.5 pt-2" accessibilityLabel="Rounds">
            <View className="flex-row items-center gap-1.5">
              <Text variant="caption" tone="muted" numberOfLines={2} className="min-w-0 flex-1">
                Rounds: {roundsLine(budget) || `${standingRounds} rounds per message`}
              </Text>
              <TextField value={rounds} onChangeText={(t) => setRounds(t.replace(/[^\d]/g, ''))} placeholder="3" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Rounds per message" className="w-[64px]" />
              <Button label="Set" size="sm" variant="secondary" disabled={!ownerDevice || !roundsDirty || !Number(rounds)} loading={savingRounds === 'rounds'} onPress={() => void changeRounds({ action: 'rounds', n: Number(rounds) }, `${Number(rounds)} rounds per message`)} />
            </View>
            {!roundsOpen ? (
              <View className="flex-row items-center justify-end gap-1.5">
                <Button label="Open 8 h" size="sm" variant="ghost" disabled={!ownerDevice} loading={savingRounds === 'until'} onPress={() => void changeRounds({ action: 'until', hours: 8 }, 'Agents open for 8 hours')} />
                <Button label="No limit" size="sm" variant="ghost" disabled={!ownerDevice} loading={savingRounds === 'unlimited'} onPress={() => void changeRounds({ action: 'unlimited' }, 'No round limit')} />
              </View>
            ) : null}
          </View>
        ) : null}
        {seats.some((s) => s.bridge === 'claude') ? (
          <View className="flex-row items-center gap-1.5 pt-2" accessibilityLabel="Auto cap">
            <Text variant="caption" tone="muted" numberOfLines={2} className="min-w-0 flex-1">
              Auto at most {cap?.minutes || cap?.turns ? '' : '(no cap)'}
            </Text>
            <TextField value={capMin} onChangeText={(t) => setCapMin(t.replace(/[^\d]/g, ''))} placeholder="min" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Auto cap minutes" className="w-[64px]" />
            <TextField value={capTurns} onChangeText={(t) => setCapTurns(t.replace(/[^\d]/g, ''))} placeholder="turns" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Auto cap turns" className="w-[64px]" />
            <Button label="Set" size="sm" variant="secondary" disabled={!ownerDevice || !capDirty} loading={savingCap} onPress={() => void saveCap()} />
          </View>
        ) : null}

        </>
        )}

        {/* Members */}
        <SectionLabel label="Members" count={members.length || undefined} inset="none" className="pb-1 pt-4" />
        {members.map((m) => (
          <Pressable key={m.name} accessibilityRole="button" accessibilityLabel={m.name} onPress={() => onOpenProfile(m.name)} className={`flex-row items-center gap-2.5 rounded-md py-1.5 hover:bg-overlay/5 ${Platform.OS === 'web' ? 'cursor-pointer' : ''}`}>
            <Avatar seed={m.name} size={22} label={m.name} />
            <Text variant="body" numberOfLines={1} className="min-w-0 flex-1">
              {m.name}
            </Text>
            {m.online ? <StatusDot tone="success" size={6} /> : null}
            <Chip size="sm" label={m.role === 'human' ? (m.local ? 'you' : 'member') : 'agent'} />
          </Pressable>
        ))}
        {!members.length ? (
          <Text variant="caption" tone="subtle" className="py-1">
            Only you so far.
          </Text>
        ) : null}
        {room.owner ? (
          invitation ? (
            <View className="pt-2" testID="project-invitation">
              <LinkField value={invitation.code} onCopy={(_v, ok) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 })} />
              <View className="flex-row items-start pt-1" style={{ gap: 8 }}>
                <Text variant="micro" tone="subtle" className="min-w-0 flex-1">
                  {invitationLine(invitation, { knocking })}
                </Text>
                <Button label="Cancel it" variant="ghost" size="sm" loading={inviting === 'cancelling'} onPress={() => void cancelInvitation()} />
              </View>
            </View>
          ) : (
            <View className="flex-row items-center pt-2" style={{ gap: 8 }}>
              <Button label="Invite someone" variant="secondary" size="sm" loading={inviting === 'making'} onPress={() => void invite()} testID="project-invite" />
              <Text variant="micro" tone="subtle" className="min-w-0 flex-1">
                Makes a link that is good once, for an hour.
              </Text>
            </View>
          )
        ) : null}

        {/* Archived */}
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: archivedOpen }} onPress={() => setArchivedOpen((o) => !o)} className="flex-row items-center pt-4">
          <SectionLabel label="Archived" count={archived.length} inset="none" className="flex-1 pb-1" />
          <Icon name={archivedOpen ? 'chevron-down' : 'chevron-right'} size={12} tone="subtle" />
        </Pressable>
        {archivedOpen
          ? archived.length
            ? archived.map((c) => (
                <View key={c.conv} className="flex-row items-center gap-1">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Reopen ${convTitle(c)}`}
                  onPress={async () => {
                    try {
                      await actions.archiveConversation(room.topic, c.conv, false);
                      await actions.select(room.topic, c.conv);
                    } catch (e) {
                      toast({ title: 'Could not reopen', description: (e as Error).message, tone: 'danger' });
                    }
                  }}
                  className="min-w-0 flex-1 flex-row items-center gap-2 rounded-md px-1 py-1.5 hover:bg-overlay/5"
                >
                  <Icon name="export" size={13} tone="subtle" />
                  <Text variant="body" tone="muted" numberOfLines={1} className="min-w-0 flex-1">
                    {convTitle(c)}
                  </Text>
                  <Text variant="micro" tone="subtle">
                    {c.count}
                  </Text>
                </Pressable>
                  <IconButton icon="close" size="xs" hitSlop={6} tooltip="Delete" accessibilityLabel={`Delete ${convTitle(c)}`} onPress={() => void deleteArchived(c.conv, convTitle(c))} />
                </View>
              ))
            : (
                <Text variant="caption" tone="subtle" className="py-1">
                  Nothing archived.
                </Text>
              )
          : null}

        {closed ? null : (
          <>
            <Divider className="my-3" />
            <SectionLabel label="Tasks" inset="none" className="pb-1" />
            <Text variant="caption" tone="subtle" className="py-1">
              No tasks file yet. {room.folder ? 'A TASKS.md in the folder will show here.' : 'Bind a folder first.'}
            </Text>
          </>
        )}

        {/* Taking it away: what this device may do (docs/removing-and-deleting.md) */}
        <View className="gap-2 pt-4">
          <DangerZone
            actionLabel={role === 'member' ? 'Leave this space' : 'Remove from this device'}
            icon="close"
            layout="vertical"
            description={
              role === 'member'
                ? 'This device leaves the space. The other members keep it.'
                : role === 'closed'
                  ? 'Its owner deleted this space. This takes your copy off this device.'
                  : role === 'holder'
                    ? 'This device only. The space stays for everyone else; you are asked about the folder.'
                    : 'This device only. Your other devices and the other members keep it.'
            }
            onPress={() => onProjectAction('remove', room.topic)}
          />
          {role === 'holder' ? <DangerZone actionLabel="Delete space for everyone" icon="alert-circle" layout="vertical" description="Closes it for all its members. They keep what they have, to read." onPress={() => onProjectAction('delete', room.topic)} /> : null}
          {role === 'owner-device' ? <DangerZone actionLabel="Propose deleting the space" icon="alert-circle" layout="vertical" description={`${home.name && !home.here ? home.name : 'The device that holds its key'} approves it, under Activity.`} onPress={() => onProjectAction('propose', room.topic)} /> : null}
        </View>
      </PaneBody>
    </Pane>,
  );
}
