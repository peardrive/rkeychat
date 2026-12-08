/**
 * Peers: the third place in the phone's dock (Guy, 2026-12-08: "this is the screen where we deal with who is in what
 * group and how do we just connect directly to and talk directly to individual people").
 *
 * - The organizations at the top (PearKit's OrgTabs, as on Projects): All, then each organization.
 * - All: everyone you share a project with, and the people and agents this device knows; online first.
 * - An organization: who is in it (in at least one of its projects), and adding someone: an invitation to each of
 *   its projects you own, one per project they should see.
 * - A touch on someone opens their profile.
 *
 * Not yet (roadmap): talking to one person directly (there is no one-to-one conversation yet), and adding someone to
 * every project of an organization in one step.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { SAFE_TOP } from '../hooks';
import { ALL_ORGS, Avatar, EmptyState, OrgTabs, Pane, PaneBody, PaneHeader, SettingsBlock, SettingsRow, Text } from '../kit';
import { useStore } from '../store/context';
import { inOrg, peersOf, type Peer } from '../store/peers';
import { orderedRooms, orgOf } from '../store/selectors';
import type { Participant, Person } from '../types';
import { DebugButton } from './DebugButton';
import { DockSpace } from './HomePage';
import { InviteButton } from './Invitations';

/** A peer's picture with a green dot when online, as PresenceRow draws it. */
function PeerFace({ peer }: { peer: Peer }) {
  return (
    <View className="relative">
      <Avatar seed={`person:${peer.name}`} size={34} label={peer.name.slice(0, 1).toUpperCase()} />
      {peer.online ? <View className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-pane bg-success" /> : null}
    </View>
  );
}

export function PeersPage({ phone, onOpenProfile }: { phone: boolean; onOpenProfile: (name: string) => void }) {
  const { state } = useStore();
  const rooms = orderedRooms(state).filter((r) => !r.closed);
  const [org, setOrg] = useState<string>(ALL_ORGS);
  const [people, setPeople] = useState<{ local: Person[]; known: Person[] } | null>(null);
  // who is in each project: what the store has, and the rest asked for once (a project not opened yet has no details)
  const [fetched, setFetched] = useState<Record<string, Participant[]>>({});
  useEffect(() => {
    getApi().people().then(setPeople).catch(() => {});
  }, []);
  const topics = rooms.map((r) => r.topic).join(' ');
  useEffect(() => {
    let live = true;
    for (const r of rooms) {
      if (state.details[r.topic] || fetched[r.topic]) continue;
      getApi()
        .state(r.topic)
        .then((res) => {
          const parts = (res.current as { participants?: Participant[] } | null)?.participants;
          if (live && parts) setFetched((f) => ({ ...f, [r.topic]: parts }));
        })
        .catch(() => {});
    }
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics]);

  const participants = useMemo(() => {
    const out: Record<string, Participant[] | undefined> = { ...fetched };
    for (const [t, d] of Object.entries(state.details)) out[t] = d.participants;
    return out;
  }, [fetched, state.details]);
  const peers = useMemo(() => peersOf(rooms, participants, people, state.me?.human), [rooms, participants, people, state.me?.human]);

  const orgs = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rooms) {
      const o = orgOf(r);
      if (o) m.set(o, (m.get(o) ?? 0) + 1);
    }
    return [...m.keys()].sort((a, b) => a.localeCompare(b));
  }, [rooms]);
  const chosen = org !== ALL_ORGS && orgs.includes(org) ? org : null;
  const shown = chosen ? inOrg(peers, chosen) : peers;
  const humans = shown.filter((p) => !p.agent);
  const agents = shown.filter((p) => p.agent);
  const orgProjects = chosen ? rooms.filter((r) => orgOf(r) === chosen) : [];
  const ownProjects = orgProjects.filter((r) => r.owner);

  const row = (p: Peer, i: number, list: Peer[]) => (
    <SettingsRow
      key={p.name}
      label={p.name}
      hint={[p.online ? 'Online' : 'Offline', chosen ? `${p.projects.filter((n) => orgProjects.some((r) => r.name === n)).length} of ${orgProjects.length} projects` : p.orgs.length ? p.orgs.join(', ') : p.projects.length ? `${p.projects.length} ${p.projects.length === 1 ? 'project' : 'projects'}` : 'no shared project yet'].join(' · ')}
      icon={<PeerFace peer={p} />}
      onPress={() => onOpenProfile(p.name)}
      divider={i < list.length - 1}
    />
  );

  return (
    <Pane glow>
      <PaneHeader title="Peers" size={phone ? 'display' : 'title'} style={phone ? ({ paddingTop: `calc(16px + ${SAFE_TOP})` } as never) : undefined} dragRegion={!phone} actions={<DebugButton />} />
      <PaneBody contentClassName="gap-3 px-4 pb-8 pt-1">
        <View className="w-full max-w-[720px] gap-3 self-center" testID="peers-page">
          {orgs.length ? <OrgTabs items={orgs.map((o) => ({ key: o, name: o, count: inOrg(peers, o).length, avatar: { seed: `org:${o}` } }))} value={chosen ?? ALL_ORGS} onChange={setOrg} className="-mx-4" /> : null}

          {shown.length === 0 ? (
            <EmptyState icon="people" title={chosen ? `No one in ${chosen} yet` : 'No peers yet'} description={chosen ? 'Invite someone to one of its projects below.' : 'Everyone you share a project with shows here.'} className="py-6" />
          ) : null}

          {humans.length ? (
            <SettingsBlock icon="people" title={chosen ? `People in ${chosen}` : 'People'} description={`${humans.filter((p) => p.online).length} of ${humans.length} online`}>
              <View testID="peers-people">{humans.map(row)}</View>
            </SettingsBlock>
          ) : null}

          {agents.length ? (
            <SettingsBlock icon="robot" title={chosen ? `Agents in ${chosen}` : 'Agents'} description={`${agents.filter((p) => p.online).length} of ${agents.length} awake`}>
              <View testID="peers-agents">{agents.map(row)}</View>
            </SettingsBlock>
          ) : null}

          {chosen ? (
            <SettingsBlock icon="add" title={`Add someone to ${chosen}`} description="an invitation per project they should see">
              <View testID="peers-add">
                {ownProjects.length ? (
                  ownProjects.map((r, i) => <SettingsRow key={r.topic} label={r.name} control={<InviteButton topic={r.topic} hint={false} />} divider={i < ownProjects.length - 1} />)
                ) : (
                  <Text variant="caption" tone="subtle" className="px-1 pb-3">
                    You own none of its projects; their owners invite people.
                  </Text>
                )}
              </View>
            </SettingsBlock>
          ) : null}
        </View>
        <DockSpace phone={phone} />
      </PaneBody>
    </Pane>
  );
}
