/**
 * The members of a project as one page: its people and its agents, in large rows.
 *
 * Guy, 2026-12-27 (debug note 21-36-20): "this button down here is where the peer list, the friends list, the members
 * list of the room or the project should live ... that should just be members, and it should just be peers ... the
 * peers list for just this conversation in a much cleaner and larger look. Kind of like we've changed how our
 * conversations or projects are listed in the main page with sizing and spacing."
 *
 * Shown only under the `layout` proposal, as the page of the conversation's 'members' place. A press on a row opens
 * that one's page; removing, allowing and the people who left stay on the project's settings.
 */
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { AgentMark, Avatar, Icon, StatusDot, Text, type StatusTone } from '../kit';
import { useChromeRoom } from '../chromeRoom';
import { useStore } from '../store/context';
import { isHere, membersHere } from '../store/people';
import { selectedRoom, thinkingIn } from '../store/selectors';

type Row = { name: string; agent: boolean; line: string; tone: StatusTone; pulse?: boolean };

export function ProjectPeers({ onOpenProfile, onAdd }: { onOpenProfile: (name: string) => void; onAdd?: (at: DOMRect) => void }) {
  const { state } = useStore();
  const room = selectedRoom(state);
  const chrome = useChromeRoom();
  if (!room) return null;
  const detail = state.details[room.topic];
  const me = state.me?.human;
  const silence = detail?.silence;
  const thinking = new Set(thinkingIn(state, room.topic, state.selected.conv ?? 'main'));
  const seats = detail?.seats ?? [];
  const here = state.devices.find((d) => d.here)?.name ?? state.me?.device ?? 'this device';

  const people: Row[] = membersHere(detail)
    .filter((p) => p.role === 'human')
    .map((p) => {
      const you = p.local || p.name === me;
      const on = you || p.online !== false;
      return { name: p.name, agent: false, line: [you ? 'you' : null, on ? 'here now' : 'away'].filter(Boolean).join(' · '), tone: on ? 'success' : 'neutral' };
    });
  const agentNames = [...new Set([...seats.map((s) => s.name), ...(detail?.participants ?? []).filter((p) => p.role === 'agent' && isHere(p)).map((p) => p.name)])];
  const agents: Row[] = agentNames.map((name) => {
    const p = detail?.participants.find((x) => x.name === name);
    const seat = seats.find((s) => s.name === name);
    const silent = silence?.why === 'away' && silence.agent === name;
    const away = silent || p?.online === false;
    const where = (silent ? silence?.device : null) ?? (seat ? here : state.devices.find((d) => d.agents?.includes(name))?.name ?? null);
    const busy = thinking.has(name) || !!p?.busy;
    return { name, agent: true, line: [where, away ? 'its computer is off' : busy ? 'working' : 'ready'].filter(Boolean).join(' · '), tone: away ? 'neutral' : busy ? 'primary' : 'success', pulse: busy && !away };
  });

  const row = (r: Row) => (
    <Pressable
      key={(r.agent ? '@' : '') + r.name}
      accessibilityRole="button"
      accessibilityLabel={r.agent ? `@${r.name}` : r.name}
      testID={`peer-${r.name}`}
      onPress={() => onOpenProfile(r.name)}
      className="flex-row items-center gap-3.5 rounded-2xl px-2 py-2.5 active:bg-overlay/[0.06]"
    >
      <View>
        {r.agent ? (
          <View className="items-center justify-center rounded-full bg-overlay/[0.07]" style={{ width: 48, height: 48 }}>
            <AgentMark size={30} accessibilityLabel={`@${r.name}`} />
          </View>
        ) : (
          <Avatar seed={r.name} size={48} label={r.name.slice(0, 1).toUpperCase()} />
        )}
        <View className="absolute -bottom-0.5 -right-0.5">
          <StatusDot tone={r.tone} size={12} pulse={r.pulse} accessibilityLabel={r.line} />
        </View>
      </View>
      <View className="min-w-0 flex-1">
        <Text variant="body-lg" weight="bold" numberOfLines={1} style={{ fontSize: 18, lineHeight: 23 }}>
          {r.agent ? `@${r.name}` : r.name}
        </Text>
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {r.line}
        </Text>
      </View>
      <Icon name="chevron-right" size={16} tone="subtle" />
    </Pressable>
  );

  const label = (words: string, n: number) => (
    <View className="flex-row items-center gap-2 px-2 pb-1 pt-4">
      <Text variant="caption" weight="bold" tone="subtle" style={{ letterSpacing: 0.6, textTransform: 'uppercase' } as never}>
        {words}
      </Text>
      <Text variant="caption" tone="subtle">
        {n}
      </Text>
    </View>
  );

  return (
    <ScrollView className="flex-1" contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }} testID="project-peers">
      <View style={{ height: chrome?.top ?? 0 }} />
      {label('People', people.length)}
      {people.map(row)}
      {label('Agents', agents.length)}
      {agents.map(row)}
      {onAdd ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add"
          testID="peers-add"
          onPress={(e) => onAdd(((e.currentTarget as unknown as HTMLElement).getBoundingClientRect?.() ?? new DOMRect(0, 0, 0, 0)) as DOMRect)}
          className="mt-1 flex-row items-center gap-3.5 rounded-2xl px-2 py-2.5 active:bg-overlay/[0.06]"
        >
          <View className="items-center justify-center rounded-full bg-overlay/[0.07]" style={{ width: 48, height: 48 }}>
            <Icon name="plus-solid" size={24} tone="primary" />
          </View>
          <Text variant="body-lg" weight="bold" tone="primary" style={{ fontSize: 18, lineHeight: 23 }}>
            Add
          </Text>
        </Pressable>
      ) : null}
      <View style={{ height: chrome?.bottom ?? 0 }} />
    </ScrollView>
  );
}
