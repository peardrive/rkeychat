/**
 * Someone or something, and where it stands, on one line that can be tapped to learn what that standing means and
 * what to do about it: a mark, a name, a word in a pill, and a small arrow when there is more behind it.
 *
 * Heard 2026-12-11: "I should be able to tap on that notice of waiting ... and it should give me a little thing of
 * instructions." A status a person cannot act on from where they read it is only half said.
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, StatusPill, Text, cn, useTheme } from 'pearkit';
import type { IconName } from 'pearkit';

export interface StatusRowProps {
  /** An avatar, a device mark. */
  mark?: React.ReactNode;
  label: string;
  /** The standing, in a word or three. */
  status: string;
  tone?: 'neutral' | 'primary' | 'success' | 'warning' | 'danger';
  /** A tick before the word: done, and nothing more is asked. */
  done?: boolean;
  /** Opens what the standing means. With it the row is a button and shows an arrow. */
  onPress?: () => void;
  className?: string;
  testID?: string;
}

export function StatusRow({ mark, label, status, tone = 'neutral', done, onPress, className, testID }: StatusRowProps) {
  const theme = useTheme();
  const Comp = onPress ? Pressable : View;
  return (
    <Comp
      onPress={onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}: ${status}` : undefined}
      testID={testID}
      className={cn('min-h-[44px] flex-row items-center gap-2.5 rounded-lg px-1.5 py-1', onPress && 'hover:bg-overlay/[0.04] active:bg-overlay/[0.08]', onPress && Platform.OS === 'web' && 'cursor-pointer', className)}
    >
      {mark}
      <Text variant="body-sm" className="min-w-0 flex-1" numberOfLines={1} style={{ fontWeight: '600' }}>
        {label}
      </Text>
      <View className="shrink-0 flex-row items-center gap-1">
        {done ? <Icon name={'check-circle-solid' as IconName} size={15} color={theme.colors.success} emboss={false} /> : null}
        <StatusPill label={status} tone={tone} size="sm" dot={!done} />
        {onPress ? <Icon name={'chevron-right' as IconName} size={13} tone="subtle" /> : null}
      </View>
    </Comp>
  );
}
