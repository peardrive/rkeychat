/**
 * "New project" as four steps and a review (Guy, 2026-12-07, after docs/design/new-project-options.html):
 *
 *  1. Organization: the organizations as round icons (OrgTabs, the same row as Home's), "None" first, + last.
 *     A tap chooses and moves on.
 *  2. Name: the projects already in that organization, as the sidebar draws them (closed; a chevron opens one), with
 *     an empty first row to type the new name into. So it is plain where it goes and how the others are named
 *     ("crap, I already did read 952").
 *  3. Home base: the device its folder and its agent live on, one wide card to flip through. The organization's
 *     usual device first.
 *  4. Peers: who is in it. The agents (one per conversation today), then people from your other projects.
 *  Then the review: one bright line per answer, and Create in the bottom-right corner.
 *
 * An offline home base does not stop anything: Create says so in one line, and the request waits for it.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { getApi } from '../api';
import { ALL_ORGS, AgentChip, AgentMark, Avatar, Button, DeviceCarousel, DeviceMark, Dialog, Icon, KeyboardSheet, OrgTabs, PersonChip, SidebarGroupRow, SidebarThreadItem, StepFlow, Text, TextField, type DeviceChoice, type FlowStep } from '../kit';
import { useStore } from '../store/context';
import { agentOptions, defaultAgent, defaultHome, deviceChoices, nameTaken, orgProjects, peopleOptions } from '../store/newProject';
import { convTitle, orderDevices, orderedRooms, orgNames } from '../store/selectors';
import type { Person, Provider } from '../types';
import type { NewProjectSubmit } from './NewProjectDialog';

export interface NewProjectFlowProps {
  open: boolean;
  prefill?: { name?: string; org?: string };
  onClose: () => void;
  onCreate: (p: NewProjectSubmit) => Promise<void>;
}

export function NewProjectFlow({ open, prefill, onClose, onCreate }: NewProjectFlowProps) {
  const { state, actions } = useStore();
  const rooms = orderedRooms(state);
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [org, setOrg] = useState<string | null>(null);
  const [addingOrg, setAddingOrg] = useState(false);
  const [newOrg, setNewOrg] = useState('');
  const [name, setName] = useState('');
  const [openRow, setOpenRow] = useState<string | null>(null);
  // a device or agent picked by hand; until then (and when it is gone) the usual one is shown, worked out each time
  const [homePick, setHomePick] = useState<string | null>(null);
  // undefined: the usual agent; null: none
  const [agentPick, setAgentPick] = useState<string | null | undefined>(undefined);
  const [people, setPeople] = useState<string[]>([]);
  const [setup, setSetup] = useState<{ claude: boolean; providers: Provider[]; agent: string | null } | null>(null);
  const [known, setKnown] = useState<Person[]>([]);
  const [offlineAsk, setOfflineAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<Record<number, number>>({});

  // where to begin: a fresh form each time it opens; an organization given (from "New organization") skips step 1
  useEffect(() => {
    if (!open) return;
    const o = prefill?.org?.trim() || null;
    setOrg(o);
    setStep(o ? 1 : 0);
    setReached(o ? 1 : 0);
    setAddingOrg(false);
    setNewOrg('');
    setName(prefill?.name ?? '');
    setOpenRow(null);
    setHomePick(null);
    setAgentPick(undefined);
    setPeople([]);
    setError(null);
    setBusy(false);
    actions.loadDevices().catch(() => {});
    getApi()
      .setup()
      .then((s) => setSetup({ claude: !!s.claude?.loggedIn, providers: s.providers ?? [], agent: s.agent ?? null }))
      .catch(() => setSetup({ claude: true, providers: [], agent: null }));
    getApi()
      .people()
      .then((p) => setKnown(p.known ?? []))
      .catch(() => setKnown([]));
  }, [open, prefill, actions]);

  const devices = orderDevices(state.devices);
  const hereDev = devices.find((d) => d.here) ?? null;
  const canHostHere = hereDev ? hereDev.canHost !== false && state.me?.canHost !== false : state.me?.canHost !== false;
  const choices = useMemo(() => deviceChoices(devices, canHostHere), [devices, canHostHere]);
  // the organization's usual device, until a device is picked by hand
  const usual = defaultHome(rooms, org, choices, hereDev?.ref ?? null);
  const home = homePick && choices.some((c) => c.key === homePick) ? homePick : usual;
  const homeChoice: DeviceChoice | null = choices.find((c) => c.key === home) ?? null;
  const agents = useMemo(() => agentOptions({ home: homeChoice, claude: setup?.claude ?? true, providers: setup?.providers ?? [] }), [homeChoice, setup]);
  // the agent follows the home base: the device's own choice, unless one was picked that is still there
  const agent = agentPick === null ? null : agentPick && agents.some((a) => a.key === agentPick) ? agentPick : defaultAgent(agents, setup?.agent ?? null);
  const peopleHere = peopleOptions(known);
  const remote = !!homeChoice && !homeChoice.here;
  const taken = nameTaken(rooms, org, name);
  const projects = orgProjects(rooms, org);
  const orgs = orgNames(rooms);
  if (org && !orgs.includes(org)) orgs.push(org);

  const next = useCallback(
    (from: number) => {
      const to = Math.max(from + 1, reached);
      setReached(to);
      setStep(to);
    },
    [reached],
  );
  // bring the open step to the top of what is visible
  useEffect(() => {
    const y = tops.current[step];
    if (y != null) setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: true }), 30);
  }, [step]);

  const pickOrg = (key: string) => {
    setOrg(key === ALL_ORGS ? null : key);
    setAddingOrg(false);
    next(0);
  };
  const finishName = () => {
    if (!name.trim() || taken) return;
    next(1);
  };

  const create = async (confirmed = false) => {
    if (!homeChoice || !name.trim() || taken) return;
    if (remote && homeChoice.online === false && !confirmed) return setOfflineAsk(true);
    setOfflineAsk(false);
    setBusy(true);
    setError(null);
    const a = agents.find((x) => x.key === agent) ?? null;
    try {
      await onCreate({
        name: name.trim(),
        org: org ?? undefined,
        home: remote ? homeChoice.key : undefined,
        provider: !remote && a ? a.provider : undefined,
        people: !remote && people.length ? people : undefined,
      });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const orgLabel = (o: string | null) => (
    <>
      {o ? <Avatar seed={`org:${o}`} size={20} label={o.slice(0, 1)} /> : <Icon name="globe" size={16} tone="icon" />}
      <Text variant="body-sm" weight="semibold" numberOfLines={1}>
        {o ?? 'None'}
      </Text>
    </>
  );

  const chosenAgent = agents.find((x) => x.key === agent);
  const steps: FlowStep[] = [
    {
      key: 'org',
      title: 'Organization',
      noCheck: !addingOrg,
      canFinish: !!newOrg.trim(),
      summary: orgLabel(org),
      content: (
        <View style={{ gap: 8 }}>
          <OrgTabs
            items={orgs.map((o) => ({ key: o, name: o, avatar: { seed: `org:${o}` } }))}
            value={org ?? (step === 0 && reached === 0 ? '' : ALL_ORGS)}
            onChange={pickOrg}
            onAdd={() => setAddingOrg(true)}
            allLabel="None"
          />
          {addingOrg ? (
            <TextField value={newOrg} onChangeText={setNewOrg} placeholder="New organization" autoFocus onSubmitEditing={() => newOrg.trim() && pickOrg(newOrg.trim())} testID="new-org-name" />
          ) : null}
        </View>
      ),
    },
    {
      key: 'name',
      title: 'Name',
      canFinish: !!name.trim() && !taken,
      summary: (
        <Text variant="body-sm" weight="bold" numberOfLines={1}>
          {name.trim()}
        </Text>
      ),
      content: (
        <View className="overflow-hidden rounded-lg border border-overlay/10" testID="org-context">
          <View className="flex-row items-center border-b border-overlay/10 px-2 py-1.5" style={{ gap: 8 }}>
            <Icon name="add" size={18} tone="primary-text" />
            <View className="min-w-0 flex-1">
              <TextField value={name} onChangeText={setName} placeholder={org ? `New project in ${org}` : 'New project'} autoFocus onSubmitEditing={finishName} error={taken ? `Already a project${org ? ` in ${org}` : ''}` : undefined} testID="new-project-name" />
            </View>
          </View>
          <ScrollView style={{ maxHeight: 232 }} nestedScrollEnabled showsVerticalScrollIndicator>
            {projects.length ? (
              projects.map((r) => (
                <View key={r.topic}>
                  <SidebarGroupRow seed={r.topic} title={r.name} subtitle={r.app?.home?.name ?? undefined} open={openRow === r.topic} onToggle={() => setOpenRow(openRow === r.topic ? null : r.topic)} />
                  {openRow === r.topic ? r.convs.filter((c) => !c.archived).slice(0, 8).map((c) => <SidebarThreadItem key={c.conv} title={convTitle(c)} />) : null}
                </View>
              ))
            ) : (
              <Text variant="caption" tone="subtle" className="px-3 py-3">
                The first project {org ? `in ${org}` : 'without an organization'}.
              </Text>
            )}
          </ScrollView>
        </View>
      ),
    },
    {
      key: 'home',
      title: 'Home base',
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
        <DeviceCarousel
          items={choices}
          value={home ?? ''}
          onChange={setHomePick}
          testID="home-base"
        />
      ) : (
        <Text variant="caption" tone="subtle">
          No device of yours can hold a project yet: open rKeyChat on one of your computers.
        </Text>
      ),
    },
    {
      key: 'peers',
      title: 'Peers',
      // the agent the project gets by itself is shown before Create, by name and by where it runs; a tap on the line
      // changes it (Guy, 2026-12-12: "it should show during the process with the option to change it before hitting accept")
      summary: (
        <View className="min-w-0 flex-1 flex-row items-center gap-2" testID="new-project-agent-line">
          <View style={{ opacity: chosenAgent ? 1 : 0.4 }}>
            <AgentMark size={20} accessibilityLabel={chosenAgent ? chosenAgent.name : 'No agent'} />
          </View>
          <Text variant="body-sm" weight="semibold" numberOfLines={1} className="min-w-0 shrink">
            {chosenAgent ? `${chosenAgent.name} · ${chosenAgent.where}` : 'No agent'}
            {people.length ? `, ${people.join(', ')}` : ''}
          </Text>
          {chosenAgent ? null : (
            <Text variant="caption" tone="subtle" numberOfLines={1} className="min-w-0 shrink">
              nobody answers here until one is added
            </Text>
          )}
        </View>
      ),
      content: (
        <View style={{ gap: 12 }}>
          <Text variant="caption" tone="muted">
            {chosenAgent ? `Its agent: ${chosenAgent.name}, which this account uses by default. Touch it to start with none, or pick another.` : 'Its agent: none. People can still write here; nothing answers until an agent is added.'}
          </Text>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {agents.map((a) => (
              <AgentChip key={a.key} name={a.name} where={a.where} state={a.state} selected={agent === a.key} onPress={() => setAgentPick(agent === a.key ? null : a.key)} testID={`agent-${a.key}`} />
            ))}
          </View>
          {peopleHere.length ? (
            <Text variant="caption" tone="muted">
              People
            </Text>
          ) : null}
          {peopleHere.length ? (
            <View className="flex-row flex-wrap" style={{ gap: 6 }}>
              {peopleHere.map((p) => (
                <PersonChip key={p.name} name={p.name} disabled={remote} selected={people.includes(p.name)} onPress={() => setPeople(people.includes(p.name) ? people.filter((x) => x !== p.name) : [...people, p.name])} testID={`person-${p.name}`} />
              ))}
            </View>
          ) : null}
          {remote && peopleHere.length ? (
            <Text variant="caption" tone="subtle">
              People are added once {homeChoice?.name} has made it.
            </Text>
          ) : null}
        </View>
      ),
    },
  ];

  return (
    <>
      <KeyboardSheet open={open} onClose={onClose} title="New project" scrollRef={scroll} testID="new-project">
        <StepFlow
          steps={steps}
          active={step}
          onOpen={setStep}
          onNext={() => (step === 0 && addingOrg ? pickOrg(newOrg.trim()) : next(step))}
          onStepLayout={(i, y) => (tops.current[i] = y)}
          final={<Button label="Create" variant="primary" loading={busy} disabled={!name.trim() || !!taken || !homeChoice} onPress={() => void create()} testID="new-project-create" />}
        />
        {error ? (
          <Text variant="caption" tone="danger" className="px-1 pt-2">
            {error}
          </Text>
        ) : null}
      </KeyboardSheet>
      <Dialog
        open={offlineAsk}
        onClose={() => setOfflineAsk(false)}
        title={`${homeChoice?.name ?? 'That device'} is offline`}
        description="It makes the project and syncs everything when it reconnects."
        actions={
          <>
            <Button label="Cancel" variant="ghost" onPress={() => setOfflineAsk(false)} />
            <Button label="OK" variant="primary" onPress={() => void create(true)} testID="offline-ok" />
          </>
        }
      />
    </>
  );
}
