/**
 * A project's settings: the page of a conversation's third tab (the sliders), on the phone and on a desktop alike.
 *
 * One line each, agents first (Guy, 2026-12-13, note 2026-12-13T20-30-48: "crazy minimal ... after the prompt, we
 * should be looking at like two lines worth of stuff", "it literally might not even need to scroll at all"), the way
 * New project shows its answers:
 *
 *   name (a tap renames; its menu has the folder)
 *   Prompt
 *   Organization  ·  Access (what the agents read; + Add)
 *   Agents: two lines each, + Add agent (new, or one of yours from another project). Rounds and Auto behind the
 *     sliders at the right of the heading.
 *   Members: me, the others, a knock with Let in, + Invite (a single-use QR). Who left and the archived
 *     conversations behind the clock at the right of the heading.
 *   Danger zone: Remove from this device, Delete space for everyone (on a device without the key: sent to the
 *     device that holds it, for approval).
 *
 * No Folder section (the folder is where the agent lives, on its computer) and no Tasks.
 */
import React, { useEffect, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { getApi } from '../api';
import { rkc } from '../hooks';
import { AgentMark, Avatar, Button, Dialog, DismissPad, EmptyState, OptionsMenu, Icon, IconButton, MenuButton, NoticeStrip, Pane, PaneBody, SegmentedControl, StatusDot, Text, TextField, copyToClipboard, useToast, type MenuItem, type StatusTone } from '../kit';
import { useStore } from '../store/context';
import { agentHome, archivedConvs, convTitle, homeOf, orgOf, removalRole, selectedRoom, thinkingIn } from '../store/selectors';
import { closedNotice } from '../store/removing';
import { roundsLine } from '../store/budget';
import { isHere } from '../store/people';
import type { AgentState, Seat } from '../types';
import type { ProjectAction } from './ProjectList';
import { ProjectAccess } from './ProjectAccess';
import { ProjectMembers } from './ProjectMembers';
import { InviteButton, KnocksAt } from './Invitations';
import { SilenceStrip } from './SilenceStrip';
import { AddPeerFlow } from './AddPeerFlow';
import { VisitingTag } from './AgentBits';
import { useProposalOption } from '../proposals/registry';
import { useChromeRoom } from '../chromeRoom';
import { AGENT_OPTIONS } from '../proposals/agents/AgentsOptions';
import { isProject } from '../proposals/agents/world';
import { AddLine, LineHeader, SettingLine } from './SettingLines';

export interface ProjectPaneProps {
  phone: boolean;
  onChangeFolder: () => void;
  onProjectAction: (action: ProjectAction, topic: string) => void;
  onOpenProfile: (name: string) => void;
  /** Open the sign-in of the service the agents think with. */
  onSetup?: () => void;
}

const seatTone: Record<AgentState, StatusTone> = { idle: 'success', thinking: 'primary', waiting: 'warning', error: 'danger', offline: 'neutral' };
const stateWord: Record<AgentState, string> = { idle: 'online', thinking: 'thinking…', waiting: 'waiting', error: 'stopped', offline: 'offline' };

export function ProjectPane({ phone, onChangeFolder, onProjectAction, onOpenProfile, onSetup }: ProjectPaneProps) {
  const proposal = useProposalOption('agents');
  // bars that float over the page (the proposal `layout`): the page runs behind them and leaves them room
  const chrome = useChromeRoom();
  const { state, actions } = useStore();
  const { toast } = useToast();
  const room = selectedRoom(state);
  const topic = room?.topic ?? null;
  const detail = topic ? state.details[topic] : undefined;
  const charter = detail?.charter.text ?? '';
  const [prompt, setPrompt] = useState(charter);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(false);
  const [tuning, setTuning] = useState(false);
  const [addingAgent, setAddingAgent] = useState(false);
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
  const archived = archivedConvs(state, room.topic);
  const bridge = rkc();
  const home = homeOf({ folder: room.folder, app: detail?.app ?? room.app }, state.me?.ref);
  const org = orgOf(room);
  const hereDev = state.devices.find((d) => d.here);

  const closed = detail?.closed ?? room.closed ?? null;
  const role = removalRole({ owner: room.owner, ownerDevice: detail?.ownerDevice ?? room.ownerDevice, closed });
  const failed = (title: string) => (e: unknown) => toast({ title, description: (e as Error).message, tone: 'danger' });
  const deleteArchived = async (conv: string, name: string) => {
    try {
      await actions.deleteConversation(room.topic, conv);
      toast({ title: 'Conversation deleted', description: name, action: { label: 'Undo', onPress: () => void actions.deleteConversation(room.topic, conv, false).catch(failed('Could not bring it back')) } });
    } catch (e) {
      failed('Could not delete')(e);
    }
  };

  // the agents here: this device's seats, and the agents of the other devices that are in the project
  const agentNames = [...new Set([...seats.map((s) => s.name), ...(detail?.participants ?? []).filter((p) => p.role === 'agent' && isHere(p)).map((p) => p.name)])];
  const agentLine = (name: string) => {
    const seat = seats.find((s) => s.name === name);
    const p = detail?.participants.find((x) => x.name === name);
    const st: AgentState = seat ? seatState(seat) : p?.online === false ? 'offline' : p?.busy ? 'thinking' : 'idle';
    const dev = seat ? hereDev : state.devices.find((d) => d.agents?.includes(name));
    const where = seat ? (hereDev?.name ?? state.me?.device ?? 'this device') : dev?.name ?? null;
    const engine = seat ? (seat.provider ?? seat.bridge) : null;
    return { seat, st, where, engine };
  };
  const removeAgent = async (name: string) => {
    try {
      await getApi().removeMember({ room: room.topic, name });
      toast({ title: `@${name} left ${room.name}`, action: { label: 'Undo', onPress: () => void getApi().addBackMember({ room: room.topic, name, everywhere: false }).catch(failed('Could not bring it back')) } });
    } catch (e) {
      failed(`Could not remove @${name}`)(e);
    }
  };

  const folderMenu: MenuItem[] = [
    { key: 'rename', label: 'Rename', icon: 'edit', onSelect: () => onProjectAction('rename', room.topic) },
    ...(room.folder && bridge?.openFolder ? [{ key: 'open', label: 'Open folder', icon: 'folder-open' as const, onSelect: () => void bridge.openFolder?.(room.folder!) }] : []),
    ...(room.folder ? [{ key: 'copy', label: 'Copy folder path', icon: 'copy' as const, onSelect: () => void copyToClipboard(room.folder!).then(() => toast({ title: 'Path copied', duration: 1500 })) }] : []),
    ...(home.here || !home.name ? [{ key: 'folder', label: room.folder ? 'Change folder…' : 'Bind a folder…', icon: 'folder' as const, onSelect: onChangeFolder }] : []),
  ];

  return frame(
    <Pane surface="transparent">
      <PaneBody contentClassName={phone ? 'px-3 pb-8 pt-3' : 'px-5 pb-8 pt-4'}>
        {chrome ? <View style={{ height: chrome.top }} /> : null}
        {/* Name; its menu holds the folder (where the agent works, on its computer) */}
        <View className="flex-row items-center gap-2 pb-2">
          <Avatar seed={room.topic} size={36} label={room.name} />
          <Pressable accessibilityRole="button" accessibilityLabel="Rename project" onPress={() => onProjectAction('rename', room.topic)} className={`min-w-0 flex-1 ${Platform.OS === 'web' ? 'cursor-pointer' : ''}`}>
            <Text variant="body-lg" weight="bold" numberOfLines={1}>
              {room.name}
            </Text>
          </Pressable>
          <MenuButton icon="more" size="sm" variant="ghost" align="right" width={220} accessibilityLabel="More about this project" items={folderMenu} />
        </View>

        {/* A space its owner deleted is a copy to read: nothing to set up, only who was in it */}
        {closed ? (
          <NoticeStrip icon="alert-circle" title={closedNotice(closed, state.me?.human)} className="mt-2" />
        ) : (
          <>
            <TextField multiline value={prompt} onChangeText={setPrompt} placeholder="What this project is. Its agents read this first." numberOfLines={3} accessibilityLabel="Project prompt" inputStyle={{ minHeight: 64 }} testID="project-prompt" />
            {dirty ? (
              <View className="flex-row items-center justify-end gap-2 pt-1.5">
                <Button label="Revert" variant="ghost" size="sm" onPress={() => setPrompt(charter)} />
                <Button label="Save" variant="primary" size="sm" loading={saving} onPress={save} testID="project-prompt-save" />
              </View>
            ) : null}

            <View className="pt-2">
              <SettingLine
                mark={org ? <Avatar seed={`org:${org}`} size={22} label={org.slice(0, 1)} /> : <Icon name="globe" size={16} tone="icon" />}
                title="Organization"
                onPress={() => onProjectAction('org', room.topic)}
                testID="project-org"
                trailing={
                  <Pressable accessibilityRole="button" accessibilityLabel={`Organization: ${org ?? 'none'}`} onPress={() => onProjectAction('org', room.topic)} className="flex-row items-center gap-1.5 py-1.5">
                    <Text variant="body" tone={org ? 'foreground' : 'subtle'} numberOfLines={1}>
                      {org ?? 'None'}
                    </Text>
                    <Icon name="chevron-right" size={12} tone="subtle" />
                  </Pressable>
                }
              />
            </View>

            {/* What everyone's agents here read without asking */}
            <ProjectAccess topic={room.topic} canAdd={!!room.folder} />

            {/* Agents: two lines each, then + Add agent (or, with the agents proposal open, the option shown: docs/PROPOSALS.md) */}
            {proposal && isProject(room.name) ? React.createElement(AGENT_OPTIONS[proposal] ?? AGENT_OPTIONS[11], { project: room.name }) : (
              <>
            <LineHeader label="Agents" trailing={agentNames.length ? <IconButton icon="sliders-solid" size="xs" tooltip="Rounds and Auto" accessibilityLabel="Agent settings" onPress={() => setTuning(true)} /> : null} />
            {agentNames.length ? <SilenceStrip topic={room.topic} onSetup={onSetup} className="mb-1.5" /> : null}
            {agentNames.length ? (
              agentNames.map((name) => {
                const a = agentLine(name);
                const h = agentHome(state, name, a.seat?.dir);
                const visiting = h !== null && h !== room.topic;
                return (
                  <SettingLine
                    key={name}
                    testID={`agent-${name}`}
                    onPress={() => onOpenProfile(name)}
                    accessibilityLabel={`@${name}`}
                    mark={
                      <View>
                        <AgentMark size={24} accessibilityLabel={`@${name}`} />
                        <View className="absolute -bottom-0.5 -right-0.5">
                          <StatusDot tone={seatTone[a.st]} size={8} pulse={a.st === 'thinking'} accessibilityLabel={stateWord[a.st]} />
                        </View>
                      </View>
                    }
                    title={
                      <View className="min-w-0 flex-row items-center">
                        <Text variant="body" numberOfLines={1} className="shrink">@{name}</Text>
                        {visiting ? <VisitingTag home={h} homeName={h === 'none' ? null : state.rooms[h]?.name} /> : null}
                      </View>
                    }
                    detail={[a.where, a.engine, stateWord[a.st]].filter(Boolean).join(' · ')}
                    trailing={
                      <View className="flex-row items-center gap-2">
                        {/* Dismiss in sight, a quick tap (Guy, 2026-12-15); the pad holds the rest */}
                        {room.owner ? <DismissPad onPress={() => void removeAgent(name)} accessibilityLabel={`Dismiss @${name}`} testID={`dismiss-${name}`} /> : null}
                        <OptionsMenu
                          accessibilityLabel={`More about @${name}`}
                          width={230}
                          items={[
                            { key: 'profile', label: 'Its projects', icon: 'robot', onSelect: () => onOpenProfile(name) },
                            ...(a.seat?.bridge === 'claude'
                              ? [{ key: 'via', label: a.seat.via === 'cli' ? 'Run it through ACP' : 'Run it through the CLI', icon: 'refresh' as const, onSelect: () => void actions.setSeatVia(name, a.seat?.via === 'cli' ? 'acp' : 'cli').catch(failed('Could not change the bridge')) }]
                              : []),
                          ]}
                        />
                      </View>
                    }
                  />
                );
              })
            ) : (
              <SettingLine faint mark={<View style={{ opacity: 0.35 }}><AgentMark size={24} accessibilityLabel="No agents" /></View>} title="No agents" testID="no-agents" />
            )}
            <AddLine label="Add agent" onPress={() => setAddingAgent(true)} testID="project-add-agent" />
              </>
            )}
          </>
        )}

        {/* Members: me, the others, knocks, + Invite; who left and what was archived behind the clock */}
        <ProjectMembers
          topic={room.topic}
          roomName={room.name}
          detail={detail}
          owner={!!room.owner}
          onOpenProfile={onOpenProfile}
          showGone={history}
          trailing={<IconButton icon="clock" size="xs" tooltip={history ? 'Hide history' : 'History'} accessibilityLabel="History" accessibilityState={{ expanded: history }} onPress={() => setHistory((h) => !h)} testID="members-history" />}
          footer={
            room.owner && !closed ? (
              <>
                <KnocksAt topic={room.topic} />
                <InviteButton topic={room.topic} title="Single-use invite" render={(invite, making) => <AddLine label="Invite" onPress={invite} loading={making} testID="project-invite" />} />
              </>
            ) : null
          }
        />
        {history ? (
          <>
            <LineHeader label="Archived conversations" count={archived.length || undefined} />
            {archived.length ? (
              archived.map((c) => (
                <SettingLine
                  key={c.conv}
                  mark={<Icon name="export" size={14} tone="subtle" />}
                  title={convTitle(c)}
                  accessibilityLabel={`Reopen ${convTitle(c)}`}
                  onPress={() => void actions.archiveConversation(room.topic, c.conv, false).then(() => actions.select(room.topic, c.conv)).catch(failed('Could not reopen'))}
                  trailing={<IconButton icon="close" size="xs" hitSlop={6} tooltip="Delete" accessibilityLabel={`Delete ${convTitle(c)}`} onPress={() => void deleteArchived(c.conv, convTitle(c))} />}
                />
              ))
            ) : (
              <SettingLine faint title="None" />
            )}
          </>
        ) : null}

        {/* Danger zone: what this device may do (docs/removing-and-deleting.md); the dialogs say what each does */}
        <LineHeader label="Danger zone" />
        <View className="flex-row flex-wrap gap-2 pt-1">
          <Button label={role === 'member' ? 'Leave this space' : 'Remove from this device'} variant="secondary" size="sm" onPress={() => onProjectAction('remove', room.topic)} testID="project-remove" />
          {role === 'holder' ? <Button label="Delete space for everyone" variant="danger" size="sm" onPress={() => onProjectAction('delete', room.topic)} testID="project-delete" /> : null}
          {role === 'owner-device' ? <Button label="Delete space for everyone" variant="danger" size="sm" onPress={() => onProjectAction('propose', room.topic)} testID="project-delete" /> : null}
        </View>
        {/* the proposal bar floats over the bottom: room to scroll the last lines above it */}
        {proposal ? <View style={{ height: 96 }} /> : null}
        {chrome ? <View style={{ height: chrome.bottom }} /> : null}
      </PaneBody>

      <Dialog
        open={tuning}
        onClose={() => setTuning(false)}
        icon="sliders-solid"
        title="Agents here"
        actions={<Button label="Done" variant="primary" onPress={() => setTuning(false)} />}
      >
        <View className="gap-3">
          <View className="gap-1.5" accessibilityLabel="Rounds">
            <Text variant="caption" tone="muted">
              {roundsLine(budget) || `${standingRounds} rounds of agents answering agents per message`}
            </Text>
            <View className="flex-row items-center gap-1.5">
              <TextField value={rounds} onChangeText={(t) => setRounds(t.replace(/[^\d]/g, ''))} placeholder="3" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Rounds per message" className="w-[64px]" />
              <Button label="Set" size="sm" variant="secondary" disabled={!ownerDevice || !roundsDirty || !Number(rounds)} loading={savingRounds === 'rounds'} onPress={() => void changeRounds({ action: 'rounds', n: Number(rounds) }, `${Number(rounds)} rounds per message`)} />
              {!roundsOpen ? <Button label="Open 8 h" size="sm" variant="ghost" disabled={!ownerDevice} loading={savingRounds === 'until'} onPress={() => void changeRounds({ action: 'until', hours: 8 }, 'Agents open for 8 hours')} /> : null}
              {!roundsOpen ? <Button label="No limit" size="sm" variant="ghost" disabled={!ownerDevice} loading={savingRounds === 'unlimited'} onPress={() => void changeRounds({ action: 'unlimited' }, 'No round limit')} /> : null}
            </View>
          </View>
          {seats.some((s) => s.bridge === 'claude') ? (
            <View className="gap-1.5" accessibilityLabel="Auto cap">
              <Text variant="caption" tone="muted">
                Auto at most {cap?.minutes || cap?.turns ? '' : '(no cap)'}
              </Text>
              <View className="flex-row items-center gap-1.5">
                <TextField value={capMin} onChangeText={(t) => setCapMin(t.replace(/[^\d]/g, ''))} placeholder="min" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Auto cap minutes" className="w-[64px]" />
                <TextField value={capTurns} onChangeText={(t) => setCapTurns(t.replace(/[^\d]/g, ''))} placeholder="turns" keyboardType="numeric" size="sm" disabled={!ownerDevice} accessibilityLabel="Auto cap turns" className="w-[64px]" />
                <Button label="Set" size="sm" variant="secondary" disabled={!ownerDevice || !capDirty} loading={savingCap} onPress={() => void saveCap()} />
              </View>
            </View>
          ) : null}
        </View>
      </Dialog>
      <AddPeerFlow kind="agent" open={addingAgent} project={room.topic} onClose={() => setAddingAgent(false)} />
    </Pane>,
  );
}
