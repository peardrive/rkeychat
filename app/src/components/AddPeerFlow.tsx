/**
 * The + on the Peers page (Guy, 2026-12-08), step by step like New project:
 *
 * - A person: "do you want to invite them to an organization? Oh, you do? What organization? And, if not, you just
 *   want to add them as a contact ... into a tiny little space that's just the two of you". Then the invitation as a
 *   QR code to scan, with the link to copy or share.
 * - An agent: "the same agent adding process ... where the agent lives, and what agent we're adding": the device it
 *   lives on, which agent, its name, the projects it joins.
 *
 * Both answer from the fake daemon only so far (api.invitePeer, api.addAgent); the daemon's side is on the roadmap.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { getApi } from '../api';
import { AgentChip, Avatar, Button, DeviceCarousel, DeviceMark, Dialog, KeyboardSheet, OrgTabs, PersonChip, ShareLinkCard, StartTiles, StepFlow, Text, TextField, useToast, type DeviceChoice, type FlowStep } from '../kit';
import { useStore } from '../store/context';
import { readInvitation } from '../store/invitation';
import { agentOptions, defaultAgent, deviceChoices } from '../store/newProject';
import { orderDevices, orderedRooms, orgNames, orgOf } from '../store/selectors';
import type { Invitation, Provider } from '../types';

export type AddPeerKind = 'person' | 'agent';

export function AddPeerFlow({ kind, open, org: startOrg, onClose }: { kind: AddPeerKind; open: boolean; org?: string | null; onClose: () => void }) {
  return kind === 'person' ? <InvitePerson open={open} startOrg={startOrg ?? null} onClose={onClose} /> : <AddAgent open={open} startOrg={startOrg ?? null} onClose={onClose} />;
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

function InvitePerson({ open, startOrg, onClose }: { open: boolean; startOrg: string | null; onClose: () => void }) {
  const { state } = useStore();
  const { toast } = useToast();
  const { width } = useWindowDimensions();
  const orgs = orgNames(orderedRooms(state));
  // null: not chosen yet; 'org' or 'contact'
  const [to, setTo] = useState<'org' | 'contact' | null>(startOrg ? 'org' : null);
  const [org, setOrg] = useState<string | null>(startOrg);
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const { step, setStep, next } = useSteps(open, startOrg ? 2 : 0);
  useEffect(() => {
    if (!open) return;
    setTo(startOrg ? 'org' : null);
    setOrg(startOrg);
    setInvitation(null);
    setBusy(false);
  }, [open, startOrg]);

  const make = async () => {
    setBusy(true);
    try {
      const made = readInvitation(await getApi().invitePeer({ org: to === 'org' ? org : null }));
      if (!made) throw new Error('rKeyChat did not answer with an invitation link');
      setInvitation(made);
    } catch (e) {
      toast({ title: 'Could not make the invitation', description: (e as Error).message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  const steps: FlowStep[] = [
    {
      key: 'to',
      title: 'Invite them',
      noCheck: true,
      summary: (
        <Text variant="body-sm" weight="semibold" numberOfLines={1}>
          {to === 'org' ? 'Into an organization' : 'As a contact'}
        </Text>
      ),
      content: (
        <StartTiles
          tiles={[
            { key: 'org', icon: 'group', title: 'Organization', subtitle: 'Every project', onPress: () => (setTo('org'), next(0)), testID: 'invite-to-org' },
            { key: 'contact', icon: 'people', title: 'Contact', subtitle: 'Just you two', onPress: () => (setTo('contact'), setOrg(null), next(0, 2)), testID: 'invite-contact' },
          ]}
        />
      ),
    },
    ...(to === 'contact'
      ? []
      : [
          {
            key: 'org',
            title: 'Organization',
            noCheck: true,
            summary: org ? (
              <>
                <Avatar seed={`org:${org}`} size={20} label={org.slice(0, 1)} />
                <Text variant="body-sm" weight="semibold" numberOfLines={1}>
                  {org}
                </Text>
              </>
            ) : null,
            content: orgs.length ? (
              <OrgTabs hideAll items={orgs.map((o) => ({ key: o, name: o, avatar: { seed: `org:${o}` } }))} value={org ?? ''} onChange={(o) => (setOrg(o), next(1))} />
            ) : (
              <Text variant="caption" tone="subtle">
                No organization yet: make one from New project, or invite them as a contact.
              </Text>
            ),
          } satisfies FlowStep,
        ]),
  ];
  const reviewAt = steps.length;

  return (
    <>
      <KeyboardSheet open={open && !invitation} onClose={onClose} title="Invite someone" testID="invite-person">
        <StepFlow
          steps={steps}
          active={Math.min(step, reviewAt)}
          onOpen={setStep}
          onNext={() => next(step)}
          final={<Button label="Make the invitation" variant="primary" loading={busy} disabled={!to || (to === 'org' && !org)} onPress={() => void make()} testID="invite-person-make" />}
        />
      </KeyboardSheet>
      <Dialog open={open && !!invitation} onClose={() => (setInvitation(null), onClose())} width={width < 640 ? undefined : 520}>
        {invitation ? (
          <View testID="invite-person-qr">
            <ShareLinkCard
              link={invitation.code}
              title={to === 'org' && org ? `Into ${org}` : 'A contact'}
              description={to === 'org' && org ? `They scan it with Join with key and come into every project of ${org}. Good once, for an hour.` : 'They scan it with Join with key: a space for the two of you. Good once, for an hour.'}
              layout={width < 640 ? 'vertical' : 'horizontal'}
              qrSize={width < 640 ? 200 : 148}
              onCopy={(_v, ok) => toast({ title: ok ? 'Invitation copied' : 'Could not copy; long-press the link', duration: 1500 })}
              secondaryAction={window.rkcMobile?.share ? { label: 'Share', icon: 'share', onPress: () => window.rkcMobile?.share?.(invitation.code) } : null}
            />
          </View>
        ) : null}
      </Dialog>
    </>
  );
}

function AddAgent({ open, startOrg, onClose }: { open: boolean; startOrg: string | null; onClose: () => void }) {
  const { state, actions } = useStore();
  const { toast } = useToast();
  const rooms = orderedRooms(state).filter((r) => !r.closed && r.owner);
  const [setup, setSetup] = useState<{ claude: boolean; providers: Provider[]; agent: string | null } | null>(null);
  const [homePick, setHomePick] = useState<string | null>(null);
  const [agentPick, setAgentPick] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [projects, setProjects] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const { step, setStep, next } = useSteps(open);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    if (!open) return;
    setHomePick(null);
    setAgentPick(null);
    setName('');
    setProjects(startOrg ? rooms.filter((r) => orgOf(r) === startOrg).map((r) => r.topic) : []);
    setBusy(false);
    actions.loadDevices().catch(() => {});
    getApi()
      .setup()
      .then((s) => setSetup({ claude: !!s.claude?.loggedIn, providers: s.providers ?? [], agent: s.agent ?? null }))
      .catch(() => setSetup({ claude: true, providers: [], agent: null }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, startOrg]);

  const devices = orderDevices(state.devices);
  const hereDev = devices.find((d) => d.here) ?? null;
  const canHostHere = hereDev ? hereDev.canHost !== false && state.me?.canHost !== false : state.me?.canHost !== false;
  const choices = useMemo(() => deviceChoices(devices, canHostHere), [devices, canHostHere]);
  const home = homePick && choices.some((c) => c.key === homePick) ? homePick : (choices.find((c) => c.online !== false)?.key ?? choices[0]?.key ?? null);
  const homeChoice: DeviceChoice | null = choices.find((c) => c.key === home) ?? null;
  const agents = useMemo(() => agentOptions({ home: homeChoice, claude: setup?.claude ?? true, providers: setup?.providers ?? [] }), [homeChoice, setup]);
  const agent = agentPick && agents.some((a) => a.key === agentPick) ? agentPick : defaultAgent(agents, setup?.agent ?? null);
  const chosen = agents.find((a) => a.key === agent);
  const suggested = `${(chosen?.name ?? 'agent').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${(homeChoice?.name ?? 'here').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const finalName = name.trim() || suggested;

  const add = async () => {
    if (!home || !agent) return;
    setBusy(true);
    try {
      const res = await getApi().addAgent({ home, agent, name: finalName, projects });
      toast({ title: `${res.name} added`, description: projects.length ? `In ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}` : 'In no project yet', tone: 'success' });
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
    {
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
    },
  ];

  return (
    <KeyboardSheet open={open} onClose={onClose} title="Add an agent" scrollRef={scroll} testID="add-agent">
      <StepFlow
        steps={steps}
        active={step}
        onOpen={setStep}
        onNext={() => next(step)}
        final={<Button label="Add agent" variant="primary" loading={busy} disabled={!homeChoice || !chosen} onPress={() => void add()} testID="add-agent-done" />}
      />
    </KeyboardSheet>
  );
}
