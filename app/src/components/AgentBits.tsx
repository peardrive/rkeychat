/**
 * Small pieces of the agents lists (project settings, an agent's page): the "visiting" tag, gold, with the mark of the
 * project the agent lives in (a dashed circle for one with no home). Guy, 2026-12-15: "Maybe a 'visiting' tag isn't
 * the worst".
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { getApi } from '../api';
import { Avatar, DismissPad, Text, useToast } from '../kit';
import { useStore } from '../store/context';
import { orderedRooms } from '../store/selectors';
import type { AgentWhere } from '../types';
import { AddLine, LineHeader, SettingLine } from './SettingLines';

export function VisitingTag({ home, homeName }: { home: string | 'none'; homeName?: string | null }) {
  return (
    <View className="ml-1.5 flex-row items-center gap-1 rounded-full bg-warning/15 py-px pl-1 pr-1.5" accessibilityLabel={home === 'none' ? 'visiting, no home' : `visiting from ${homeName ?? 'another project'}`}>
      {home === 'none' ? <View style={{ width: 10, height: 10 }} className="rounded-full border border-dashed border-warning/70" /> : <Avatar seed={home} size={10} label={homeName ?? ''} />}
      <Text variant="micro" weight="semibold" tone="warning">visiting</Text>
    </View>
  );
}

/**
 * An agent's page, for now (Guy, 2026-12-15: "the individual agent details only include the projects they are a part
 * of"): every project it is in, its home marked, a visitor tagged, Dismiss on each; + Add to a project. How it answers
 * and its place in a conversation wait for their own proposal.
 */
export function AgentProjects({ name }: { name: string }) {
  const { state } = useStore();
  const { toast } = useToast();
  const [where, setWhere] = useState<AgentWhere | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => getApi().agentWhere(name).then(setWhere).catch(() => setWhere(null)), [name]);
  useEffect(() => void load(), [load]);
  const failed = (title: string) => (e: unknown) => toast({ title, description: (e as Error).message, tone: 'danger' });
  const ins = where?.rooms ?? [];
  const homeTopic = where?.home ?? null;
  const dismiss = async (topic: string, roomName: string) => {
    setBusy(topic);
    try {
      await getApi().removeMember({ room: topic, name });
      await load();
      toast({ title: `@${name} left ${roomName}`, action: { label: 'Undo', onPress: () => void getApi().addBackMember({ room: topic, name, everywhere: false }).then(load).catch(failed('Could not bring it back')) } });
    } catch (e) {
      failed(`Could not dismiss @${name}`)(e);
    } finally {
      setBusy(null);
    }
  };
  const bring = async (topic: string, roomName: string) => {
    setBusy(topic);
    setAdding(false);
    try {
      if (where?.local || !where?.device) await getApi().addMember({ room: topic, name });
      else {
        const r = await getApi().addAgent({ home: where.device, agent: 'claude', name, projects: [topic], bring: true });
        if (r.asked) toast({ title: `@${name} joins ${roomName} when ${r.asked} reads it`, description: r.online ? undefined : `${r.asked} is off; it joins when it is back.` });
      }
      await load();
    } catch (e) {
      failed(`Could not bring @${name} in`)(e);
    } finally {
      setBusy(null);
    }
  };
  const others = orderedRooms(state).filter((r) => r.owner && !r.closed && !ins.some((x) => x.topic === r.topic));
  return (
    <View testID="agent-projects">
      <LineHeader label="In" count={ins.length || undefined} />
      {where && !ins.length ? <SettingLine faint mark={<View style={{ width: 22, height: 22 }} className="rounded-full border border-dashed border-overlay/30" />} title="Nowhere right now" /> : null}
      {ins.map((r) => {
        const mine = !!state.rooms[r.topic]?.owner;
        const home = homeTopic === r.topic;
        return (
          <SettingLine
            key={r.topic}
            testID={`agent-in-${r.name}`}
            mark={<Avatar seed={r.topic} size={22} label={r.name} />}
            title={
              <View className="min-w-0 flex-row items-center">
                <Text variant="body" numberOfLines={1} className="shrink">{r.name}</Text>
                {home ? <Text variant="micro" tone="subtle" weight="semibold" className="ml-1.5">home</Text> : homeTopic ? <VisitingTag home={homeTopic} homeName={homeTopic === 'none' ? null : state.rooms[homeTopic]?.name} /> : null}
              </View>
            }
            trailing={mine ? <DismissPad onPress={() => void dismiss(r.topic, r.name)} disabled={busy === r.topic} accessibilityLabel={`Dismiss @${name} from ${r.name}`} testID={`agent-dismiss-${r.name}`} /> : null}
          />
        );
      })}
      <AddLine label="Add to a project" onPress={() => setAdding((x) => !x)} disabled={!others.length} testID="agent-add-project" />
      {adding ? others.map((r) => <SettingLine key={r.topic} testID={`agent-bring-${r.name}`} mark={<Avatar seed={r.topic} size={22} label={r.name} />} title={r.name} onPress={() => void bring(r.topic, r.name)} />) : null}
    </View>
  );
}
