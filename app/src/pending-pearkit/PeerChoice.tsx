/**
 * A peer you can put into a conversation: an agent or a person, as one raised chip (Guy, 2026-12-07: "it should
 * just be peers ... who's going to be in this conversation"). Staged here until it moves into PearKit.
 *
 * An agent's chip says where it runs ("· MacBook Pro", "· any device") and wears ONE badge beside its name, always
 * the same place, for whichever of its states matters now (Guy: "asleep and offline are totally different things
 * ... we should always just try to make it one little badge"):
 *   online  → PearKit's StatusDot, green and glowing (the peer list's dot)
 *   asleep  → "zz"; pressing the badge wakes it (`onWake`)
 *   waking  → a small spinner, until it answers
 *   offline → the same dot, grey
 * A person's chip is their avatar and name, with the online dot when it is known.
 */
import React from 'react';
import { ActivityIndicator, Platform, Pressable, View } from 'react-native';
import { Avatar, Icon, StatusDot, Text, cn, embossPad, useTheme } from 'pearkit';

export type AgentState = 'online' | 'asleep' | 'waking' | 'offline';

export function AgentBadge({ state, onWake }: { state: AgentState; onWake?: () => void }) {
  const theme = useTheme();
  if (state === 'waking') return <ActivityIndicator size="small" color={theme.colors.primary} style={{ transform: [{ scale: 0.6 }], width: 14, height: 14 }} accessibilityLabel="waking" />;
  if (state === 'asleep')
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Asleep: wake it" onPress={onWake} disabled={!onWake} hitSlop={8} className={cn(Platform.OS === 'web' && onWake && 'cursor-pointer')}>
        <Text variant="micro" weight="bold" tone="warning">
          zz
        </Text>
      </Pressable>
    );
  return <StatusDot tone={state === 'online' ? 'success' : 'neutral'} size={7} glow={state === 'online'} accessibilityLabel={state} />;
}

interface ChipShellProps {
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  accessibilityLabel: string;
  testID?: string;
  children: React.ReactNode;
}

function ChipShell({ selected, disabled, onPress, accessibilityLabel, testID, children }: ChipShellProps) {
  const theme = useTheme();
  const web = Platform.OS === 'web';
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ checked: !!selected, disabled: !!disabled }}
      aria-checked={!!selected}
      onPress={disabled ? undefined : onPress}
      testID={testID}
      className={cn('flex-row items-center rounded-full border-2 py-1 pl-1 pr-3', selected ? 'border-primary' : 'border-transparent', web && !disabled && 'cursor-pointer', disabled && 'opacity-40')}
      style={[{ gap: 7 }, embossPad(theme, { active: selected }, web)]}
    >
      {children}
    </Pressable>
  );
}

export interface AgentChipProps {
  name: string;
  /** Where it runs: a device's name, or "any device" for one that runs from an account. */
  where?: string;
  state: AgentState;
  onWake?: () => void;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function AgentChip({ name, where, state, onWake, selected, disabled, onPress, testID }: AgentChipProps) {
  return (
    <ChipShell selected={selected} disabled={disabled} onPress={onPress} accessibilityLabel={`${name}${where ? `, ${where}` : ''}, ${state}`} testID={testID}>
      <View className="items-center justify-center rounded-full bg-primary/20" style={{ width: 24, height: 24 }}>
        <Icon name="robot" size={14} tone="primary-text" emboss />
      </View>
      <Text variant="body-sm" weight="semibold" numberOfLines={1}>
        {name}
      </Text>
      <AgentBadge state={state} onWake={onWake} />
      {where ? (
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {where}
        </Text>
      ) : null}
    </ChipShell>
  );
}

export interface PersonChipProps {
  name: string;
  seed?: string;
  online?: boolean | null;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  testID?: string;
}

export function PersonChip({ name, seed, online = null, selected, disabled, onPress, testID }: PersonChipProps) {
  return (
    <ChipShell selected={selected} disabled={disabled} onPress={onPress} accessibilityLabel={name} testID={testID}>
      <Avatar seed={seed ?? `person:${name}`} size={24} label={name.slice(0, 1).toUpperCase()} />
      <Text variant="body-sm" weight="semibold" numberOfLines={1}>
        {name}
      </Text>
      {online !== null ? <StatusDot tone={online ? 'success' : 'neutral'} size={7} glow={!!online} /> : null}
    </ChipShell>
  );
}
