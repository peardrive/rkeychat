/**
 * The top of an agent's page: its mark, its name, and right under the name the one setting that matters most, all in
 * the middle (Guy, 2026-12-21: "it's just like literally right underneath the name of the agent ... the first
 * dominant setting centered underneath the name"). Then one small line about that setting, where the agent is, and
 * its chips.
 *
 * PearKit's ProfileCard puts the picture at the left and has no place under the name; this is staged until it has.
 * `under` is drawn over what follows it (a ModePill opens downward), so the head stands above the rest of the page.
 */
import React, { type ReactNode } from 'react';
import { View } from 'react-native';
import { AgentMark, Chip, IconButton, Text } from '../kit';

type ChipProps = React.ComponentProps<typeof Chip>;
/** A small chip under the head, as ProfileCard's badges. */
export interface AgentBadge {
  label: string;
  tone?: ChipProps['tone'];
  icon?: ChipProps['icon'];
}

export interface AgentHeadProps {
  name: string;
  /** Right under the name: the mode pill. */
  under?: ReactNode;
  /** One small line under `under`: what the setting means now. */
  note?: string;
  /** Where it is and what answers: "Agent in Pearkit · runs on Mac Mini". */
  subtitle?: string;
  badges?: AgentBadge[];
  onEditName?: () => void;
}

export function AgentHead({ name, under, note, subtitle, badges, onEditName }: AgentHeadProps) {
  return (
    <View className="w-full items-center px-1 pb-3 pt-2" style={{ zIndex: 6, gap: 10 }} testID="agent-head">
      <AgentMark size={72} accessibilityLabel={`${name}, an agent`} />
      <View className="max-w-full flex-row items-center gap-1">
        <Text variant="display" numberOfLines={1} className="min-w-0 shrink text-center">
          {name}
        </Text>
        {onEditName ? <IconButton icon="edit" size="xs" tooltip="Change the name" onPress={onEditName} /> : null}
      </View>
      {under ? (
        <View className="w-full items-center" style={{ zIndex: 6, gap: 6 }}>
          {under}
          {note ? (
            <Text variant="caption" tone="muted" className="text-center" testID="agent-head-note">
              {note}
            </Text>
          ) : null}
        </View>
      ) : null}
      {subtitle ? (
        <Text variant="caption" tone="subtle" numberOfLines={2} className="text-center">
          {subtitle}
        </Text>
      ) : null}
      {badges?.length ? (
        <View className="flex-row flex-wrap justify-center gap-1.5">
          {badges.map((b, i) => (
            <Chip key={`${b.label}-${i}`} label={b.label} icon={b.icon} tone={b.tone ?? 'neutral'} selected size="sm" />
          ))}
        </View>
      ) : null}
    </View>
  );
}
