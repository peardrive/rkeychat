/**
 * Peers: the third place in the phone's dock (Guy, 2026-12-08: "this is the screen where we deal with who is in what
 * group and how do we just connect directly to and talk directly to individual people").
 *
 * - The organizations at the top (PearKit's OrgTabs, as on Projects): All, then each organization.
 * - People, then Agents: one line each, the picture with its status dot and the name (Guy, 2026-12-08: "less is
 *   more"); a touch opens the profile. Each block's + (an embossed round button) starts AddPeerFlow: a person into
 *   an organization or as a contact, an agent on one of your devices.
 *
 * Not yet (roadmap): talking to one person directly, and the daemon's side of both + flows.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { SAFE_TOP } from '../hooks';
import { ALL_ORGS, AgentMark, Avatar, GlassBarButton, Icon, OrgTabs, Pane, PaneBody, PaneHeader, SettingsBlock, SettingsRow, StatusDot, Text } from '../kit';
import { useStore } from '../store/context';
import { inOrg, peersOf, type Peer } from '../store/peers';
import { allRooms, orgOf } from '../store/selectors';
import type { Participant, Person } from '../types';
import { DebugButton } from './DebugButton';
import { DockSpace } from './HomePage';
import { AddPeerFlow, type AddPeerKind } from './AddPeerFlow';

/**
 * A peer's picture with PearKit's status dot, always (Guy, 2026-12-08: "there should always be a little indicator to
 * show whether or not they're online or offline"): green with its glow online, grey offline, as PresenceRow draws it.
 */
function PeerFace({ peer }: { peer: Peer }) {
  return (
    <View className="relative" style={{ width: 34, height: 34 }}>
      {peer.agent ? <AgentMark size={34} accessibilityLabel={peer.name} /> : <Avatar seed={peer.name} size={34} label={peer.name.slice(0, 1).toUpperCase()} />}
      <View className="absolute -bottom-px -right-px items-center justify-center rounded-full border-2 border-pane" style={{ width: 15, height: 15 }}>
        <StatusDot tone={peer.online ? 'success' : 'neutral'} size={11} glow={peer.online} />
      </View>
    </View>
  );
}

const Empty = ({ text }: { text: string }) => (
  <Text variant="caption" tone="subtle" className="px-1 pb-3">
    {text}
  </Text>
);

/** The embossed + in a block's header: PearKit's raised round button with a filled glyph. */
function AddButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <View testID={testID}>
      <GlassBarButton icon={<Icon name="plus-solid" size={16} tone="foreground" emboss />} accessibilityLabel={label} onPress={onPress} />
    </View>
  );
}

export function PeersPage({ phone, onOpenProfile }: { phone: boolean; onOpenProfile: (name: string) => void }) {
  const { state } = useStore();
  const rooms = allRooms(state).filter((r) => !r.closed);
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
  const [adding, setAdding] = useState<AddPeerKind | null>(null);

  // one line: the picture with its dot and the name (Guy, 2026-12-08: "less is more ... as little as possible")
  const row = (p: Peer, i: number, list: Peer[]) => <SettingsRow key={p.name} label={p.name} icon={<PeerFace peer={p} />} onPress={() => onOpenProfile(p.name)} divider={i < list.length - 1} />;

  return (
    <Pane glow>
      <PaneHeader title="Peers" size={phone ? 'display' : 'title'} style={phone ? ({ paddingTop: `calc(16px + ${SAFE_TOP})` } as never) : undefined} dragRegion={!phone} actions={<DebugButton />} />
      <PaneBody contentClassName="gap-3 px-4 pb-8 pt-1">
        <View className="w-full max-w-[720px] gap-3 self-center" testID="peers-page">
          {orgs.length ? <OrgTabs items={orgs.map((o) => ({ key: o, name: o, count: inOrg(peers, o).length, avatar: { seed: `org:${o}` } }))} value={chosen ?? ALL_ORGS} onChange={setOrg} className="-mx-4" /> : null}

          <SettingsBlock icon={<Icon name="users-three-solid" size={18} tone="icon-strong" emboss />} title={chosen ? `People in ${chosen}` : 'People'} trailing={<AddButton label="Invite someone" onPress={() => setAdding('person')} testID="peers-add-person" />}>
            <View testID="peers-people">{humans.length ? humans.map(row) : <Empty text={chosen ? `No one in ${chosen} yet` : 'No one yet'} />}</View>
          </SettingsBlock>

          <SettingsBlock icon={<Icon name="robot-solid" size={18} tone="icon-strong" emboss />} title={chosen ? `Agents in ${chosen}` : 'Agents'} trailing={<AddButton label="Add an agent" onPress={() => setAdding('agent')} testID="peers-add-agent" />}>
            <View testID="peers-agents">{agents.length ? agents.map(row) : <Empty text={chosen ? `No agent in ${chosen} yet` : 'No agent yet'} />}</View>
          </SettingsBlock>
        </View>
        <DockSpace phone={phone} />
      </PaneBody>
      <AddPeerFlow kind={adding ?? 'person'} open={!!adding} org={chosen} onClose={() => setAdding(null)} />
    </Pane>
  );
}
