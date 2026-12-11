/**
 * One of several things a person can say is true, as a card they tick: a square, a sentence, a line under it.
 *
 * ChoiceCard is one of a few (a radio). This is any number of several (a check box), and its sentence may run to
 * three lines, because what is ticked is a statement the person stands behind ("We spoke on a call, on a number I
 * already had"), not a name. `tag` is a small word at the right of the sentence ("proves the key").
 *
 * Staged here until it moves into PearKit.
 */
import React from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Icon, Text, cn, useTheme } from 'pearkit';
import type { IconName } from 'pearkit';

export interface CheckCardProps {
  title: string;
  description?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  tag?: string;
  className?: string;
  testID?: string;
}

export function CheckCard({ title, description, checked, onChange, disabled, tag, className, testID }: CheckCardProps) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!checked)}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={title}
      accessibilityState={{ checked, disabled: !!disabled }}
      testID={testID}
      className={cn(
        'w-full flex-row items-start gap-3 rounded-card border p-3',
        checked ? 'border-primary/60 bg-primary/[0.06]' : 'border-overlay/[0.07] bg-overlay/[0.04]',
        disabled && 'opacity-50',
        Platform.OS === 'web' && !disabled && 'cursor-pointer',
        className,
      )}
    >
      <View className={cn('mt-0.5 h-[22px] w-[22px] items-center justify-center rounded-md border-2', checked ? 'border-primary bg-primary' : 'border-overlay/25')}>
        {checked ? <Icon name={'check-solid' as IconName} size={14} color={theme.colors['primary-foreground']} emboss={false} /> : null}
      </View>
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="body-sm" numberOfLines={3} style={{ fontWeight: '600' }}>
          {title}
        </Text>
        {tag ? (
          <Text variant="micro" style={{ fontWeight: '800', letterSpacing: 0.4, textTransform: 'uppercase', color: theme.colors['primary-text'] }}>
            {tag}
          </Text>
        ) : null}
        {description ? (
          <Text variant="caption" tone="muted" className="leading-4">
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}
