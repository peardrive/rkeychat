/**
 * The + on the Peers page (Guy, 2026-12-08), step by step like New project:
 *
 * - A person: "Invite a peer", the QR for a contact first, an organization, project or conversation as choices.
 * - An agent: "the same agent adding process ... where the agent lives, and what agent we're adding": the device it
 *   lives on, which agent, its name, the projects it joins.
 *
 * The daemon answers both (POST /api/peers/invite, POST /api/agents/add).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { getApi } from '../api';
import { ALL_ORGS, AgentChip, Button, Chip, DeviceCarousel, DeviceMark, Icon, KeyboardSheet, OrgTabs, PersonChip, ShareLinkCard, StepFlow, Text, TextField, cn, useToast, type DeviceChoice, type FlowStep } from '../kit';
import { useStore } from '../store/context';
import { readInvitation } from '../store/invitation';
import { agentOptions, defaultAgent, deviceChoices, agentNameFor } from '../store/newProject';
import { convTitle, orderDevices, orderedRooms, orgNames, orgOf } from '../store/selectors';
import type { Invitation, Provider } from '../types';

export type AddPeerKind = 'person' | 'agent';

/**
 * `project` (a topic), with `kind="agent"`: an agent for that one project (Guy, 2026-12-12: "in a mere 2-3 steps and
 * pressing a 'go' button"). The sheet opens on its answers already given (the computer the project lives on, this
 * account's usual agent, the project's own name) with Go under them; a tap on a line changes it.
 */
export function AddPeerFlow({ kind, open, org: startOrg, project, onClose }: { kind: AddPeerKind; open: boolean; org?: string | null; project?: string | null; onClose: () => void }) {
  return kind === 'person' ? <InvitePerson open={open} startOrg={startOrg ?? null} onClose={onClose} /> : <AddAgent open={open} startOrg={startOrg ?? null} project={project ?? null} onClose={onClose} />;
}

/** Open steps in order: `reached` is the furthest one opened, so going back and on again keeps the answers. */
function useSteps(open: boolean, first = 0) {
  const [step, setStep] = useState(first);
  const [reached, setReached] = useState(first);
  useEffect(() => {
    if (open) {
      setStep(first);
      setReached(first);
    }
  }, [open, first]);
  const next = (from: number, to = from + 1) => {
    const n = Math.max(to, from + 1);
    setReached((r) => Math.max(r, n));
    setStep(n);
  };
  return { step, setStep, reached, next };
}

/**
 * "Invite a peer" (Guy, 2026-12-08, a dev-page note): one sheet, one heading. The QR for a contact is the first thing
 * on it; under it, the narrower invitations as choices that start empty: Organization (none), Project (skip),
 * Conversation (skip). "I hit to add a contact, and then it pops up, and there's like a show QR ... and then there's
 * like a couple of options ... organization says none, project says skip, conversation says skip." The QR shows in
 * the same sheet, which closes with its X, a tap outside, or a pull down on its bar.
 */
function InvitePerson({ open, startOrg, onClose }: { open: boolean; startOrg: string | null; onClose: () => void }) {
  const { state } = useStore();
  const { toast } = useToast();
  const { width } = useWindowDimensions();
  const owned = orderedRooms(state).filter((r) => r.owner && !r.closed);
  const orgs = orgNames(owned);
  const [org, setOrg] = useState<string | null>(startOrg);
  const [project, setProject] = useState<string | null>(null);
  const [conv, setConv] = useState<string | null>(null);
  const [picking, setPicking] = useState<'org' | 'project' | 'conv' | null>(null);
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  useEffect(() => {
    if (!open) return;
    setOrg(startOrg);
    setProject(null);
    setConv(null);
    setPicking(null);
    setInvitation(null);
    setBusy(false);
  }, [open, startOrg]);

  const projects = owned.filter((r) => !org || orgOf(r) === org);
  const chosenProject = owned.find((r) => r.topic === project) ?? null;
  const convs = chosenProject ? chosenProject.convs.filter((c) => !c.archived) : [];
  const chosenConv = convs.find((c) => c.conv === conv) ?? null;
  const what = chosenConv ? `${chosenProject?.name} · ${convTitle(chosenConv)}` : chosenProject ? chosenProject.name : org ? `every project of ${org}` : 'a space for the two of you';

  const make = async () => {
    setBusy(true);
    try {
      const made = readInvitation(await getApi().invitePeer(chosenProject ? { room: chosenProject.topic, conv } : org ? { org } : {}));
      if (!made) throw new Error('rKeyChat did not answer with an invitation link');
      setInvitation(made);
      setPicking(null);
    } catch (e) {
      toast({ title: 'Could not make the invitation', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const choice = (key: 'org' | 'project' | 'conv', label: string, value: string | null, empty: string, disabled = false) => (
    <Pressable
      onPress={() => !disabled && setPicking(picking === key ? null : key)}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? empty}`}
      className={cn('flex-row items-center justify-between rounded-lg px-3 py-2.5', picking === key ? 'bg-overlay/[0.08]' : 'active:bg-overlay/[0.06]', disabled && 'opacity-40')}
      testID={`invite-${key}`}
    >
      <Text variant="body-sm" weight="semibold">
        {label}
      </Text>
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Text variant="body-sm" tone={value ? 'foreground' : 'subtle'} numberOfLines={1}>
          {value ?? empty}
        </Text>
        <Icon name={picking === key ? 'chevron-down' : 'chevron-right'} size={14} tone="icon" />
      </View>
    </Pressable>
  );

  return (
    <KeyboardSheet open={open} onClose={onClose} title="Invite a peer" testID="invite-person">
      {invitation ? (
        <View style={{ gap: 12 }} testID="invite-person-qr">
          <ShareLinkCard
            link={invitation.code}
            title={chosenProject || org ? `Into ${what}` : 'A contact'}
            description={`They scan it with Join with key${chosenProject || org ? '' : ': a space for the two of you'}. Good once, for an hour; you let them in when they knock.`}
            layout="vertical"
            qrSize={width < 640 ? 200 : 180}
            onCopy={(_v, ok) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 })}
            secondaryAction={window.rkcMobile?.share ? { label: 'Share', icon: 'share', onPress: () => window.rkcMobile?.share?.(invitation.code) } : null}
          />
          <Button label="Done" variant="secondary" onPress={onClose} className="self-stretch" testID="invite-person-done" />
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Button label="Show QR" icon={'qr-solid' as never} variant="primary" size="lg" loading={busy} onPress={() => void make()} className="self-stretch" testID="invite-person-make" />
          <Text variant="caption" tone="subtle" className="px-1">
            {`Invites them to ${what}.`}
          </Text>
          <View className="rounded-xl border border-overlay/10 p-1">
            {choice('org', 'Organization', org, 'None', !orgs.length)}
            {picking === 'org' ? (
              <View className="px-1 pb-2">
                <OrgTabs items={orgs.map((o) => ({ key: o, name: o, avatar: { seed: `org:${o}` } }))} value={org ?? ALL_ORGS} allLabel="None" onChange={(o) => (setOrg(o === ALL_ORGS ? null : o), setProject(null), setConv(null), setPicking(null))} />
              </View>
            ) : null}
            {choice('project', 'Project', chosenProject?.name ?? null, 'Skip', !projects.length)}
            {picking === 'project' ? (
              <View className="flex-row flex-wrap px-2 pb-2" style={{ gap: 6 }}>
                <Chip label="Skip" selected={!project} onPress={() => (setProject(null), setConv(null), setPicking(null))} />
                {projects.map((r) => (
                  <Chip key={r.topic} label={r.name} selected={project === r.topic} onPress={() => (setProject(r.topic), setConv(null), setPicking(null))} />
                ))}
              </View>
            ) : null}
            {choice('conv', 'Conversation', chosenConv ? convTitle(chosenConv) : null, 'Skip', !chosenProject)}
            {picking === 'conv' ? (
              <View className="flex-row flex-wrap px-2 pb-2" style={{ gap: 6 }}>
                <Chip label="Skip" selected={!conv} onPress={() => (setConv(null), setPicking(null))} />
                {convs.map((c) => (
                  <Chip key={c.conv} label={convTitle(c)} selected={conv === c.conv} onPress={() => (setConv(c.conv), setPicking(null))} />
                ))}
              </View>
            ) : null}
          </View>
        </View>
      )}
    </KeyboardSheet>
  );
}

function AddAgent({ open, startOrg, project, onClose }: { open: boolean; startOrg: string | null; project: string | null; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const rooms = orderedRooms(state).filter((r) => !r.closed && r.owner);
  // one project: the agent is for it, whoever holds the account key (its computer signs it in)
  const forRoom = project ? (state.rooms[project] ?? null) : null;
  const [setup, setSetup] = useState<{ claude: boolean; providers: Provider[]; agent: string | null } | null>(null);
  const [homePick, setHomePick] = useState<string | null>(null);
  const [agentPick, setAgentPick] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [projects, setProjects] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // for one project every answer is given already: the sheet opens on the review, with Go
  const { step, setStep, next } = useSteps(open, forRoom ? 3 : 0);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (!open) return;
    setHomePick(null);
    setAgentPick(null);
    setName('');
    setProjects(project ? [project] : startOrg ? rooms.filter((r) => orgOf(r) === startOrg).map((r) => r.topic) : []);
    setBusy(false);
    actions.loadDevices().catch(() => {});
    getApi()
      .setup()
      .then((s) => setSetup({ claude: !!s.claude?.loggedIn, providers: s.providers ?? [], agent: s.agent ?? null }))
      .catch(() => setSetup({ claude: true, providers: [], agent: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startOrg, project]);

  const devices = orderDevices(state.devices);
  const hereDev = devices.find((d) => d.here) ?? null;
  const canHostHere = hereDev ? hereDev.canHost !== false && state.me?.canHost !== false : state.me?.canHost !== false;
  const choices = useMemo(() => deviceChoices(devices, canHostHere), [devices, canHostHere]);
  // the computer the project's folder is on comes first: an agent there works in the folder itself
  const folderHome = forRoom ? (forRoom.app?.home?.device ?? (forRoom.folder ? (hereDev?.ref ?? null) : null)) : null;
  const usualHome = folderHome && choices.some((c) => c.key === folderHome) ? folderHome : (choices.find((c) => c.online !== false)?.key ?? choices[0]?.key ?? null);
  const home = homePick && choices.some((c) => c.key === homePick) ? homePick : usualHome;
  const homeChoice: DeviceChoice | null = choices.find((c) => c.key === home) ?? null;
  const agents = useMemo(() => agentOptions({ home: homeChoice, claude: setup?.claude ?? true, providers: setup?.providers ?? [] }), [homeChoice, setup]);
  const agent = agentPick && agents.some((a) => a.key === agentPick) ? agentPick : defaultAgent(agents, setup?.agent ?? null);
  const chosen = agents.find((a) => a.key === agent);
  const suggested = forRoom ? agentNameFor(forRoom.name, state.details[forRoom.topic]?.participants?.map((x) => x.name) ?? []) : `${(chosen?.name ?? 'agent').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${(homeChoice?.name ?? 'here').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const finalName = name.trim() || suggested;

  const add = async () => {
    if (!home || !agent) return;
    setBusy(true);
    try {
      const res = await getApi().addAgent({ home, agent, name: finalName, projects });
      if (res.asked) toast({ title: `${res.asked} is starting @${res.name}`, description: res.online ? 'It joins in a moment.' : `It joins when ${res.asked} is on.`, tone: 'success' });
      else toast({ title: forRoom ? `@${res.name} is in ${forRoom.name}` : `${res.name} added`, description: forRoom ? 'It answers there now.' : projects.length ? `In ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}` : 'In no project yet', tone: 'success' });
      onClose();
    } catch (e) {
      toast({ title: 'Could not add the agent', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const steps: FlowStep[] = [
    {
      key: 'home',
      title: 'Where it lives',
      canFinish: !!homeChoice,
      summary: homeChoice ? (
        <>
          <DeviceMark kind={homeChoice.kind} online={homeChoice.online} here={homeChoice.here} size={22} />
          <Text variant="body-sm" weight="semibold" numberOfLines={1}>
            {homeChoice.name}
          </Text>
        </>
      ) : null,
      content: choices.length ? (
        <DeviceCarousel items={choices} value={home ?? ''} onChange={setHomePick} testID="agent-home" />
      ) : (
        <Text variant="caption" tone="subtle">
          No device of yours can run an agent yet: open rKeyChat on one of your computers.
        </Text>
      ),
    },
    {
      key: 'agent',
      title: 'Which agent',
      canFinish: !!chosen,
      summary: chosen ? (
        <Text variant="body-sm" weight="semibold" numberOfLines={1}>
          {chosen.name}
        </Text>
      ) : null,
      content: (
        <View className="flex-row flex-wrap" style={{ gap: 6 }}>
          {agents.map((a) => (
            <AgentChip key={a.key} name={a.name} where={a.where} state={a.state} selected={agent === a.key} onPress={() => setAgentPick(a.key)} testID={`add-agent-${a.key}`} />
          ))}
        </View>
      ),
    },
    {
      key: 'name',
      title: 'Name',
      summary: (
        <Text variant="body-sm" weight="bold" numberOfLines={1}>
          {finalName}
        </Text>
      ),
      content: <TextField value={name} onChangeText={setName} placeholder={suggested} autoFocus onSubmitEditing={() => next(2)} testID="add-agent-name" />,
    },
    // for one project there is nothing to choose here
    ...(forRoom ? [] : [{
      key: 'projects',
      title: 'Projects',
      summary: (
        <Text variant="body-sm" weight="semibold" numberOfLines={1}>
          {projects.length ? rooms.filter((r) => projects.includes(r.topic)).map((r) => r.name).join(', ') : 'None yet'}
        </Text>
      ),
      content: rooms.length ? (
        <View className="flex-row flex-wrap" style={{ gap: 6 }}>
          {rooms.map((r) => (
            <PersonChip key={r.topic} name={r.name} selected={projects.includes(r.topic)} onPress={() => setProjects(projects.includes(r.topic) ? projects.filter((t) => t !== r.topic) : [...projects, r.topic])} testID={`add-agent-project-${r.name}`} />
          ))}
        </View>
      ) : (
        <Text variant="caption" tone="subtle">
          You own no project yet; it can join one later.
        </Text>
      ),
    }]),
  ];
  // where it will work, said before Go: in the project's folder, or beside it
  const inFolder = !!forRoom && !!folderHome && home === folderHome;

  return (
    <KeyboardSheet open={open} onClose={onClose} title={forRoom ? `Add an agent to ${forRoom.name}` : 'Add an agent'} scrollRef={scroll} testID="add-agent">
      <StepFlow
        steps={steps}
        active={step}
        onOpen={setStep}
        onNext={() => next(step)}
        final={<Button label={forRoom ? 'Go' : 'Add agent'} variant="primary" loading={busy} disabled={!homeChoice || !chosen} onPress={() => void add()} testID="add-agent-done" />}
      />
      {forRoom && homeChoice ? (
        <Text variant="micro" tone="subtle" className="px-3 pt-2" testID="add-agent-where">
          {inFolder
            ? `It works in this project's folder on ${homeChoice.name} and reads every conversation here.`
            : folderHome
              ? "It reads every conversation here. This project's folder is on another computer, so it does not see the files in it."
              : 'It reads every conversation here. This project has no folder yet.'}
        </Text>
      ) : null}
    </KeyboardSheet>
  );
}
